/** Web: downloads the MP4 (fetched to a blob first so cross-origin signed URLs work). */
export async function exportVideo(uri: string, fileName: string): Promise<'downloaded'> {
  const res = await fetch(uri);
  if (!res.ok) throw new Error(`Could not download the video (HTTP ${res.status}).`);
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
  return 'downloaded';
}

export const canSaveToPhotos = false;
export async function saveToPhotos(_uri: string, _fileName: string): Promise<void> {
  throw new Error('Saving to Photos is available in the mobile app. Use Download instead.');
}
