import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';

/** Longest side sent to image-to-3D providers (they work at ~512–1024 px internally). */
export const SOURCE_MAX_SIDE = 1024;

/** Crops (and downsizes) a photo into a JPEG ready for upload. */
export async function cropToJpeg(uri: string, rect: { originX: number; originY: number; width: number; height: number }) {
  const ctx = ImageManipulator.manipulate(uri).crop(rect);
  const side = Math.max(rect.width, rect.height);
  if (side > SOURCE_MAX_SIDE) ctx.resize(rect.width >= rect.height ? { width: SOURCE_MAX_SIDE } : { height: SOURCE_MAX_SIDE });
  const image = await ctx.renderAsync();
  const result = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.9 });
  return { uri: result.uri, width: result.width, height: result.height };
}
