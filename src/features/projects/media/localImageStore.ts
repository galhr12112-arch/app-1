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

export async function deleteProjectMedia(_projectId: string): Promise<void> {
  // Images live inside the project record on web; removing the record removes them.
}

export async function deleteAllMedia(): Promise<void> {}
