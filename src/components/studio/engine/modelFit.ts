/** Pure helpers for placing an arbitrary GLB on the turntable (testable without WebGL). */
export interface Bounds {
  min: [number, number, number];
  max: [number, number, number];
}

export const MODEL_TARGET_HEIGHT = 1.6;
export const MODEL_TARGET_WIDTH = 1.7;

/**
 * Uniform scale + offset that keep the model's proportions, fit it inside the studio frame,
 * centre it on the turntable and stand it on the floor.
 */
export function fitModel(b: Bounds): { scale: number; offset: [number, number, number] } {
  const size = [b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]];
  if (size.some((s) => !Number.isFinite(s)) || size.every((s) => s <= 0)) return { scale: 1, offset: [0, 0, 0] };
  const height = Math.max(size[1], 1e-6);
  const width = Math.max(size[0], size[2], 1e-6);
  const scale = Math.min(MODEL_TARGET_HEIGHT / height, MODEL_TARGET_WIDTH / width);
  const cx = (b.min[0] + b.max[0]) / 2;
  const cz = (b.min[2] + b.max[2]) / 2;
  return { scale, offset: [-cx, -b.min[1], -cz] };
}
