/** Reads a picked image (blob: or data: URL in the browser) into memory for upload. */
export async function readImageBytes(uri: string): Promise<ArrayBuffer> {
  const res = await fetch(uri);
  if (!res.ok) throw new Error('Could not read the selected image.');
  return res.arrayBuffer();
}
