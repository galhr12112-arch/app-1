import AsyncStorage from '@react-native-async-storage/async-storage';
import { randomUUID } from 'expo-crypto';

import { parseAssets, type ProjectAssets } from './assets';
import {
  deleteAllMedia,
  deleteProjectFile,
  deleteProjectMedia,
  resolveFileUri,
  resolveImageUri,
  saveProjectFile,
  saveProjectImage,
} from './media/localImageStore';
import { PROJECT_FILE_NAME, type CreateProjectInput, type PickedImage, type Project, type ProjectFileInput, type ProjectRepository } from './types';

export const LOCAL_PROJECTS_KEY = 'spin3d.local.projects.v1';

type StoredProject = Omit<Project, 'sourceImageUri' | 'assets'> & { assets?: unknown };

/**
 * Projects stored on this device only: records in AsyncStorage, photos in the
 * app's document directory. Used when the user continues without an account.
 */
export class LocalProjectRepository implements ProjectRepository {
  readonly kind = 'local' as const;
  /** Serialises read-modify-write cycles so rapid actions cannot overwrite each other. */
  private queue: Promise<unknown> = Promise.resolve();

  private async read(): Promise<StoredProject[]> {
    const raw = await AsyncStorage.getItem(LOCAL_PROJECTS_KEY);
    if (!raw) return [];
    try {
      const parsed: unknown = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as StoredProject[]) : [];
    } catch {
      return [];
    }
  }

  private async write(items: StoredProject[]): Promise<void> {
    await AsyncStorage.setItem(LOCAL_PROJECTS_KEY, JSON.stringify(items));
  }

  private mutate<T>(fn: (items: StoredProject[]) => Promise<{ items: StoredProject[]; result: T }>) {
    const run = this.queue.then(async () => {
      const { items, result } = await fn(await this.read());
      await this.write(items);
      return result;
    });
    this.queue = run.catch(() => undefined);
    return run;
  }

  private hydrate(p: StoredProject): Project {
    return { ...p, scene: p.scene ?? null, assets: parseAssets(p.assets), sourceImageUri: resolveImageUri(p.sourceImagePath) };
  }

  async list(): Promise<Project[]> {
    await this.queue;
    return (await this.read()).map((p) => this.hydrate(p));
  }

  create(input: CreateProjectInput): Promise<Project> {
    return this.mutate(async (items) => {
      const id = randomUUID();
      const now = new Date().toISOString();
      const sourceImagePath = input.image ? await saveProjectImage(id, input.image) : null;
      const project: StoredProject = {
        id,
        name: input.name,
        status: sourceImagePath ? 'photo_added' : 'draft',
        sourceImagePath,
        scene: null,
        createdAt: now,
        updatedAt: now,
      };
      return { items: [project, ...items], result: this.hydrate(project) };
    });
  }

  rename(id: string, name: string): Promise<Project> {
    return this.update(id, async (p) => ({ ...p, name }));
  }

  setSourceImage(id: string, image: PickedImage): Promise<Project> {
    return this.update(id, async (p) => ({
      ...p,
      sourceImagePath: await saveProjectImage(id, image),
      status: 'photo_added',
    }));
  }

  saveScene(id: string, scene: unknown): Promise<Project> {
    return this.update(id, async (p) => ({ ...p, scene }));
  }

  saveAssets(id: string, assets: ProjectAssets): Promise<Project> {
    return this.update(id, async (p) => ({ ...p, assets }));
  }

  async putFile(projectId: string, file: ProjectFileInput): Promise<string> {
    if (!PROJECT_FILE_NAME.test(file.name)) throw new Error('Invalid file name.');
    return saveProjectFile(projectId, file.name, file);
  }

  fileUrl(path: string): Promise<string | null> {
    return resolveFileUri(path);
  }

  removeFile(path: string): Promise<void> {
    return deleteProjectFile(path);
  }

  private update(id: string, fn: (p: StoredProject) => Promise<StoredProject>): Promise<Project> {
    return this.mutate(async (items) => {
      const index = items.findIndex((p) => p.id === id);
      if (index === -1) throw new Error('This project no longer exists.');
      const next = { ...(await fn(items[index])), updatedAt: new Date().toISOString() };
      const copy = [...items];
      copy[index] = next;
      return { items: copy, result: this.hydrate(next) };
    });
  }

  remove(id: string): Promise<void> {
    return this.mutate(async (items) => {
      await deleteProjectMedia(id);
      return { items: items.filter((p) => p.id !== id), result: undefined };
    });
  }

  removeAll(): Promise<void> {
    return this.mutate(async () => {
      await deleteAllMedia();
      return { items: [], result: undefined };
    });
  }
}
