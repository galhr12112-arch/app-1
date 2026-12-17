import type { SupabaseClient } from '@supabase/supabase-js';

import { config } from '@/lib/config';

import { parseAssets, type ProjectAssets } from './assets';
import { readImageBytes } from './media/readImageBytes';
import { extensionForMime } from './validation';
import {
  PROJECT_FILE_NAME,
  type CreateProjectInput,
  type PickedImage,
  type Project,
  type ProjectFileInput,
  type ProjectRepository,
  type ProjectStatus,
} from './types';

/** Row shape of public.projects (see supabase/migrations). */
interface ProjectRow {
  id: string;
  user_id: string;
  name: string;
  status: ProjectStatus;
  source_image_path: string | null;
  scene: unknown;
  assets: unknown;
  created_at: string;
  updated_at: string;
}

const COLUMNS = 'id,user_id,name,status,source_image_path,scene,assets,created_at,updated_at';
const SIGNED_URL_TTL_SECONDS = 60 * 60;
/** Lists are re-fetched (and URLs re-signed) this often, comfortably before the TTL. */
export const SIGNED_URL_REFRESH_MS = 45 * 60 * 1000;

/**
 * Supabase-backed projects. Rows live in public.projects, photos in the private
 * `project-media` bucket under `<user_id>/<project_id>/…`. RLS restricts both to the owner.
 */
export class CloudProjectRepository implements ProjectRepository {
  readonly kind = 'cloud' as const;

  constructor(
    private readonly client: SupabaseClient,
    private readonly userId: string,
  ) {}

  private get bucket() {
    return this.client.storage.from(config.storageBucket);
  }

  private async toProjects(rows: ProjectRow[]): Promise<Project[]> {
    const paths = rows.map((r) => r.source_image_path).filter((p): p is string => !!p);
    const urls = new Map<string, string>();
    if (paths.length > 0) {
      const { data, error } = await this.bucket.createSignedUrls(paths, SIGNED_URL_TTL_SECONDS);
      if (error) throw error;
      for (const item of data ?? []) {
        if (item.path && item.signedUrl) urls.set(item.path, item.signedUrl);
      }
    }
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      status: r.status,
      sourceImagePath: r.source_image_path,
      sourceImageUri: r.source_image_path ? (urls.get(r.source_image_path) ?? null) : null,
      scene: r.scene ?? null,
      assets: parseAssets(r.assets),
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    }));
  }

  private async one(row: ProjectRow): Promise<Project> {
    const [project] = await this.toProjects([row]);
    return project;
  }

  private async upload(projectId: string, image: PickedImage): Promise<string> {
    const path = `${this.userId}/${projectId}/source-${Date.now()}.${extensionForMime(image.mimeType)}`;
    const bytes = await readImageBytes(image.uri);
    const { error } = await this.bucket.upload(path, bytes, {
      contentType: image.mimeType,
      upsert: false,
    });
    if (error) throw error;
    return path;
  }

  private async removeFolder(projectId: string): Promise<void> {
    const prefix = `${this.userId}/${projectId}`;
    const { data } = await this.bucket.list(prefix);
    const files = (data ?? []).map((f) => `${prefix}/${f.name}`);
    if (files.length > 0) await this.bucket.remove(files);
  }

  async list(): Promise<Project[]> {
    const { data, error } = await this.client
      .from('projects')
      .select(COLUMNS)
      .order('updated_at', { ascending: false });
    if (error) throw error;
    return this.toProjects((data ?? []) as ProjectRow[]);
  }

  async create(input: CreateProjectInput): Promise<Project> {
    const { data, error } = await this.client
      .from('projects')
      .insert({ name: input.name, user_id: this.userId, status: 'draft' })
      .select(COLUMNS)
      .single();
    if (error) throw error;
    const row = data as ProjectRow;
    if (!input.image) return this.one(row);
    try {
      return await this.setSourceImage(row.id, input.image);
    } catch (e) {
      // Keep the project; surface the upload failure so the user can retry in the studio.
      console.warn('Photo upload failed for new project', e);
      return this.one(row);
    }
  }

  async rename(id: string, name: string): Promise<Project> {
    const { data, error } = await this.client
      .from('projects')
      .update({ name })
      .eq('id', id)
      .select(COLUMNS)
      .single();
    if (error) throw error;
    return this.one(data as ProjectRow);
  }

  async setSourceImage(id: string, image: PickedImage): Promise<Project> {
    const { data: existing } = await this.client
      .from('projects')
      .select('source_image_path')
      .eq('id', id)
      .single();
    const path = await this.upload(id, image);
    const { data, error } = await this.client
      .from('projects')
      .update({ source_image_path: path, status: 'photo_added' })
      .eq('id', id)
      .select(COLUMNS)
      .single();
    if (error) {
      await this.bucket.remove([path]);
      throw error;
    }
    const previous = (existing as { source_image_path: string | null } | null)?.source_image_path;
    if (previous && previous !== path) await this.bucket.remove([previous]);
    return this.one(data as ProjectRow);
  }

  async saveScene(id: string, scene: unknown): Promise<Project> {
    const { data, error } = await this.client
      .from('projects')
      .update({ scene })
      .eq('id', id)
      .select(COLUMNS)
      .single();
    if (error) throw error;
    return this.one(data as ProjectRow);
  }

  async saveAssets(id: string, assets: ProjectAssets): Promise<Project> {
    const { data, error } = await this.client.from('projects').update({ assets }).eq('id', id).select(COLUMNS).single();
    if (error) throw error;
    return this.one(data as ProjectRow);
  }

  async putFile(projectId: string, file: ProjectFileInput): Promise<string> {
    if (!PROJECT_FILE_NAME.test(file.name)) throw new Error('Invalid file name.');
    const path = `${this.userId}/${projectId}/${file.name}`;
    const bytes = file.bytes ?? (file.uri ? await readImageBytes(file.uri) : null);
    if (!bytes) throw new Error('Nothing to upload.');
    const { error } = await this.bucket.upload(path, bytes, { contentType: file.mimeType, upsert: true });
    if (error) throw error;
    return path;
  }

  private urlCache = new Map<string, { url: string; at: number }>();

  async fileUrl(path: string): Promise<string | null> {
    const hit = this.urlCache.get(path);
    if (hit && Date.now() - hit.at < SIGNED_URL_REFRESH_MS) return hit.url;
    const { data, error } = await this.bucket.createSignedUrl(path, SIGNED_URL_TTL_SECONDS);
    if (error || !data?.signedUrl) return null;
    this.urlCache.set(path, { url: data.signedUrl, at: Date.now() });
    return data.signedUrl;
  }

  async removeFile(path: string): Promise<void> {
    if (!path.startsWith(`${this.userId}/`)) return;
    await this.bucket.remove([path]);
    this.urlCache.delete(path);
  }

  async remove(id: string): Promise<void> {
    await this.removeFolder(id);
    const { error } = await this.client.from('projects').delete().eq('id', id);
    if (error) throw error;
  }

  async removeAll(): Promise<void> {
    const { data, error } = await this.client.from('projects').select('id');
    if (error) throw error;
    for (const row of (data ?? []) as { id: string }[]) await this.remove(row.id);
  }
}
