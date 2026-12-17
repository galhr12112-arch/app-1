import { Directory, File, Paths } from 'expo-file-system';
import { Asset, requestPermissionsAsync } from 'expo-media-library';
import * as Sharing from 'expo-sharing';

/** Makes sure we have a local file (cloud videos are signed https URLs). */
async function localCopy(uri: string, fileName: string): Promise<string> {
  if (uri.startsWith('file:')) return uri;
  const dir = new Directory(Paths.cache, 'exports');
  dir.create({ intermediates: true, idempotent: true });
  const file = await File.downloadFileAsync(uri, new File(dir, fileName), { idempotent: true });
  return file.uri;
}

/** Opens the system share sheet (TikTok, Instagram, Messages, Files…). */
export async function exportVideo(uri: string, fileName: string): Promise<'shared'> {
  if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing is not available on this device.');
  const local = await localCopy(uri, fileName);
  await Sharing.shareAsync(local, { mimeType: 'video/mp4', UTI: 'public.mpeg-4', dialogTitle: 'Share video' });
  return 'shared';
}

export const canSaveToPhotos = true;
export async function saveToPhotos(uri: string, fileName: string): Promise<void> {
  const perm = await requestPermissionsAsync(true);
  if (!perm.granted) throw new Error('Photo library access is off for SPIN3D. Enable it in Settings to save videos.');
  await Asset.create(await localCopy(uri, fileName));
}
