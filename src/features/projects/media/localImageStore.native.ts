import { Directory, File, Paths } from 'expo-file-system';

import { extensionForMime } from '../validation';
import type { PickedImage } from '../types';

/**
 * On-device media storage (iOS/Android).
 *
 * Paths are stored RELATIVE to the document directory because the absolute app
 * container path changes between iOS app updates.
 */
const ROOT = 'projects';

function projectDir(projectId: string): Directory {
  return new Directory(Paths.document, ROOT, projectId);
}

export async function saveProjectImage(projectId: string, image: PickedImage): Promise<string> {
  const dir = projectDir(projectId);
  dir.create({ intermediates: true, idempotent: true });
  const name = `source-${Date.now()}.${extensionForMime(image.mimeType)}`;
  const target = new File(dir, name);
  // Copy first: if this fails, the previous photo is still intact and referenced.
  await new File(image.uri).copy(target);
  // Only now remove older source photos so a replaced image does not leak disk space.
  for (const entry of dir.list()) {
    if (entry instanceof File && entry.name.startsWith('source-') && entry.name !== name) {
      try {
        entry.delete();
      } catch {
        // Best effort: a leftover file is harmless.
      }
    }
  }
  return `${ROOT}/${projectId}/${name}`;
}

export function resolveImageUri(path: string | null): string | null {
  if (!path) return null;
  const file = new File(Paths.document, path);
  return file.exists ? file.uri : null;
}

export async function deleteProjectMedia(projectId: string): Promise<void> {
  const dir = projectDir(projectId);
  if (dir.exists) dir.delete();
}

export async function deleteAllMedia(): Promise<void> {
  const dir = new Directory(Paths.document, ROOT);
  if (dir.exists) dir.delete();
}
