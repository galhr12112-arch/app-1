/** A crop rectangle in displayed (layout) pixels. */
export interface Box {
  x: number;
  y: number;
  size: number;
}

export const MIN_BOX = 48;

/** Keeps a square box inside the displayed image bounds. */
export function clampBox(b: Box, w: number, h: number): Box {
  const size = Math.max(Math.min(MIN_BOX, w, h), Math.min(b.size, w, h));
  return { size, x: Math.min(Math.max(0, b.x), w - size), y: Math.min(Math.max(0, b.y), h - size) };
}

/** Largest centred square. */
export const initialBox = (w: number, h: number): Box => {
  const size = Math.min(w, h) * 0.9;
  return { size, x: (w - size) / 2, y: (h - size) / 2 };
};

/** Converts a displayed box to integer source-image pixels for the cropper. */
export function toImageRect(b: Box, displayW: number, imageW: number, imageH: number) {
  const s = imageW / displayW;
  const originX = Math.max(0, Math.round(b.x * s));
  const originY = Math.max(0, Math.round(b.y * s));
  const side = Math.round(b.size * s);
  return { originX, originY, width: Math.min(side, imageW - originX), height: Math.min(side, imageH - originY) };
}
