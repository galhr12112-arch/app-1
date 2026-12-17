/**
 * Project lifecycle. Phase 1 only produces `draft` and `photo_added`.
 * `generating`, `complete` and `failed` are reserved for the 3D pipeline (Phase 2+)
 * and are already allowed by the database constraint so no migration is needed later.
 */
import type { ProjectAssets } from './assets';

export type ProjectStatus = 'draft' | 'photo_added' | 'generating' | 'complete' | 'failed';

export interface Project {
  id: string;
  name: string;
  status: ProjectStatus;
  /** Storage key of the source photo (relative path on device, object path in the cloud). */
  sourceImagePath: string | null;
  /** URI that can be rendered right now (file://, data:, or a signed https URL). */
  sourceImageUri: string | null;
  /** Saved studio scene (untrusted JSON; validate with parseScene before use). */
  scene: unknown;
  /** Models and videos made for this project (validated). */
  assets: ProjectAssets;
  createdAt: string;
  updatedAt: string;
}

export interface PickedImage {
  uri: string;
  mimeType: string;
  width: number;
  height: number;
}

export interface CreateProjectInput {
  name: string;
  image?: PickedImage | null;
}

/** Storage-agnostic contract. Local and Supabase implementations both satisfy it. */
export interface ProjectRepository {
  readonly kind: 'local' | 'cloud';
  list(): Promise<Project[]>;
  create(input: CreateProjectInput): Promise<Project>;
  rename(id: string, name: string): Promise<Project>;
  setSourceImage(id: string, image: PickedImage): Promise<Project>;
  /** Persists the studio scene document for a project. */
  saveScene(id: string, scene: unknown): Promise<Project>;
  /** Replaces the project's asset list. */
  saveAssets(id: string, assets: ProjectAssets): Promise<Project>;
  /**
   * Stores a binary file in project storage and returns its storage path.
   * `name` is a safe file name such as `model-<id>.glb`.
   */
  putFile(projectId: string, file: ProjectFileInput): Promise<string>;
  /** A URL the app can load right now (file://, blob:, or a signed https URL). */
  fileUrl(path: string): Promise<string | null>;
  removeFile(path: string): Promise<void>;
  remove(id: string): Promise<void>;
  /** Removes every project owned by the current user/device. */
  removeAll(): Promise<void>;
}

export interface ProjectFileInput {
  name: string;
  mimeType: string;
  /** Either a readable URI (file://, blob:, data:) or raw bytes. */
  uri?: string;
  bytes?: ArrayBuffer;
}

/** File names allowed in project storage. */
export const PROJECT_FILE_NAME = /^[a-z][\w-]{0,100}\.(glb|gltf|mp4|jpe?g|png|webp)$/i;
