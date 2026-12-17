import type { PickedImage } from '../types';

/**
 * Web implementation of on-device media storage.
 *
 * Browsers give the picker result as a short-lived blob: URL, so the photo is
 * downscaled and stored as a JPEG data URL alongside the project record.
 * This keeps the browser preview functional; iOS/Android use real files
 * (see localImageStore.native.ts).
 */
const MAX_EDGE = 1600;

export async function saveProjectImage(_projectId: string, image: PickedImage): Promise<string> {
  const img = await loadImage(image.uri);
  const scale = Math.min(1, MAX_EDGE / Math.max(img.naturalWidth, img.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(img.naturalWidth * scale);
  canvas.height = Math.round(img.naturalHeight * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not process the image in this browser.');
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.85);
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('That file could not be read as an image.'));
    img.src = src;
  });
}

export function resolveImageUri(path: string | null): string | null {
  return path;
}

export async function deleteProjectMedia(projectId: string): Promise<void> {
  // Photos live inside the project record on web; larger files live in IndexedDB.
  await idbDeletePrefix(`${projectId}/`);
}

export async function deleteAllMedia(): Promise<void> {
  await idbDeletePrefix('');
}

// ---------------------------------------------------------------------------
// Larger files (GLB models, MP4 videos) on web: IndexedDB, keyed "<projectId>/<name>".
// Stored paths look like "idb:<projectId>/<name>".
// ---------------------------------------------------------------------------
const DB_NAME = 'spin3d-files';
const STORE = 'files';
let dbPromise: Promise<IDBDatabase> | null = null;
const objectUrls = new Map<string, string>();

function db(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') return Promise.reject(new Error('This browser cannot store files offline.'));
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Could not open file storage.'));
  });
  return dbPromise;
}

function tx<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return db().then(
    (d) =>
      new Promise<T>((resolve, reject) => {
        const t = d.transaction(STORE, mode);
        const req = run(t.objectStore(STORE));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error ?? new Error('File storage failed.'));
      }),
  );
}

export async function saveProjectFile(projectId: string, name: string, input: { uri?: string; bytes?: ArrayBuffer; mimeType?: string }): Promise<string> {
  let blob: Blob;
  if (input.bytes) blob = new Blob([input.bytes], { type: input.mimeType ?? 'application/octet-stream' });
  else if (input.uri) {
    const res = await fetch(input.uri);
    if (!res.ok) throw new Error('Could not read the file.');
    blob = await res.blob();
  } else throw new Error('Nothing to save.');
  const key = `${projectId}/${name}`;
  await tx('readwrite', (s) => s.put(blob, key));
  const old = objectUrls.get(key);
  if (old) URL.revokeObjectURL(old);
  objectUrls.delete(key);
  return `idb:${key}`;
}

export async function resolveFileUri(path: string): Promise<string | null> {
  if (!path.startsWith('idb:')) return path;
  const key = path.slice(4);
  const cached = objectUrls.get(key);
  if (cached) return cached;
  const blob = await tx<Blob | undefined>('readonly', (s) => s.get(key) as IDBRequest<Blob | undefined>);
  if (!blob) return null;
  const url = URL.createObjectURL(blob);
  objectUrls.set(key, url);
  return url;
}

export async function deleteProjectFile(path: string): Promise<void> {
  if (!path.startsWith('idb:')) return;
  const key = path.slice(4);
  await tx('readwrite', (s) => s.delete(key));
}

async function idbDeletePrefix(prefix: string): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  const keys = await tx<IDBValidKey[]>('readonly', (s) => s.getAllKeys());
  for (const k of keys) if (typeof k === 'string' && k.startsWith(prefix)) await tx('readwrite', (s) => s.delete(k));
}
