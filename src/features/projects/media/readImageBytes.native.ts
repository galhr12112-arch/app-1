import { File } from 'expo-file-system';

/** Reads a local image (file:// URI from the picker) into memory for upload. */
export function readImageBytes(uri: string): Promise<ArrayBuffer> {
  return new File(uri).arrayBuffer();
}
