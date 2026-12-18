/**
 * Quality control for commercials. Pure analysis functions over measurements taken from the
 * loaded 3D product, the planned camera path and the decoded output video, so each check can
 * be tested on its own. A 'fail' blocks presenting the result as a finished commercial.
 */
import type { ProductBounds } from './types';

export type QcLevel = 'pass' | 'warn' | 'fail';
export interface QcCheck {
  id: string;
  label: string;
  level: QcLevel;
  detail: string;
}
export interface QcReport {
  ok: boolean;
  checks: QcCheck[];
}

export const report = (checks: QcCheck[]): QcReport => ({ ok: !checks.some((c) => c.level === 'fail'), checks });

// ---------- Product geometry ----------

export interface GeometryInfo {
  form: string;
  bounds: ProductBounds;
  triangles: number;
  hasTexture: boolean;
  textureSize: number;
  /** Reconstruction metadata from the GLB (free engines write it). */
  reconstruction?: { method?: 'relief' | 'generated' | 'import' | string; thicknessRatio?: number; reprojection?: { applied?: boolean } } | null;
  /** Width / height of the product in the source photo, when known. */
  photoAspect?: number | null;
}

/** Smallest / largest extent: a photo card is ~0.03, a bottle ~0.35+, a box ~0.5. */
export const flatness = (b: ProductBounds) => Math.min(b.width, b.height, b.depth) / Math.max(b.width, b.height, b.depth);

export function checkGeometry(g: GeometryInfo): QcCheck[] {
  const checks: QcCheck[] = [];
  const f = flatness(g.bounds);
  if (g.form === 'card') {
    checks.push({ id: 'flat', label: '3D depth', level: 'fail', detail: 'The product is a flat photo card (no real depth). Build a 3D model from the photo first, or choose a 3D product shape.' });
  } else if (f < 0.08) {
    checks.push({ id: 'flat', label: '3D depth', level: 'fail', detail: `The product is paper-thin (depth is ${Math.round(f * 100)}% of its size). Rebuild the model with a rounder shape or use the 360° engine.` });
  } else if (f < 0.15) {
    checks.push({ id: 'flat', label: '3D depth', level: 'warn', detail: `The product is quite thin (${Math.round(f * 100)}% of its size); side views will show it.` });
  } else {
    checks.push({ id: 'flat', label: '3D depth', level: 'pass', detail: `Real volume: ${dims(g.bounds)}.` });
  }
  const method = g.reconstruction?.method;
  if (method === 'relief') {
    checks.push({ id: 'hidden', label: 'Hidden sides', level: 'warn', detail: 'Made from one photo on this device: the back and hidden sides are inferred (smooth, colours only). Keep camera moves mostly in front, or use the 360° engine for a full model.' });
  } else if (method === 'generated') {
    checks.push({ id: 'hidden', label: 'Hidden sides', level: 'warn', detail: 'Made from one photo by an AI 3D model: the back is generated and may not match the real product (text there is not readable). Keeping shots on the photographed side avoids showing it.' });
  }
  if (!g.hasTexture && g.form === 'model') checks.push({ id: 'texture', label: 'Textures', level: 'warn', detail: 'The model has no texture; it will render in a single colour.' });
  else if (g.hasTexture && g.textureSize > 0 && g.textureSize < 256) checks.push({ id: 'texture', label: 'Textures', level: 'warn', detail: `The texture is only ${g.textureSize} px; close-ups will look soft.` });
  else checks.push({ id: 'texture', label: 'Textures', level: 'pass', detail: g.hasTexture ? `Textured (${g.textureSize} px).` : 'Studio material.' });
  if (g.form === 'model' && g.triangles < 300) checks.push({ id: 'mesh', label: 'Geometry detail', level: 'warn', detail: `Very simple mesh (${g.triangles} triangles).` });
  if (g.photoAspect && g.photoAspect > 0) {
    const modelAspect = g.bounds.width / g.bounds.height;
    const diff = Math.abs(Math.log(modelAspect / g.photoAspect));
    if (diff > Math.log(1.25)) checks.push({ id: 'proportions', label: 'Proportions', level: 'warn', detail: `The model is ${modelAspect > g.photoAspect ? 'wider' : 'taller'} than the product in the photo (${modelAspect.toFixed(2)} vs ${g.photoAspect.toFixed(2)} width/height).` });
    else checks.push({ id: 'proportions', label: 'Proportions', level: 'pass', detail: 'Matches the photo.' });
  }
  return checks;
}

const dims = (b: ProductBounds) => {
  const s = Math.max(b.width, b.height, b.depth);
  return `${Math.round((b.width / s) * 100)} × ${Math.round((b.height / s) * 100)} × ${Math.round((b.depth / s) * 100)} (W × H × D)`;
};

// ---------- Camera path ----------

export interface CameraSample {
  t: number;
  shot: number;
  detail: boolean;
  /** Camera inside the product's (slightly enlarged) bounding box. */
  inside: boolean;
  /** Fraction of the product's bounding box corners inside the frame. */
  inFrame: number;
  /** Focus point projected inside the frame. */
  focusInFrame: boolean;
}

export function checkCameraPath(samples: CameraSample[]): QcCheck[] {
  const inside = samples.filter((s) => s.inside);
  const lost = samples.filter((s) => (s.detail ? !s.focusInFrame : s.inFrame < 0.25));
  return [
    inside.length
      ? { id: 'clipping', label: 'Camera clipping', level: 'fail', detail: `The camera passes inside the product at ${inside[0].t.toFixed(1)} s (shot ${inside[0].shot + 1}).` }
      : { id: 'clipping', label: 'Camera clipping', level: 'pass', detail: 'The camera stays outside the product.' },
    lost.length > samples.length * 0.05
      ? { id: 'framing', label: 'Framing', level: 'warn', detail: `The product is mostly out of frame around ${lost[0].t.toFixed(1)} s.` }
      : { id: 'framing', label: 'Framing', level: 'pass', detail: 'The product stays in frame.' },
  ];
}

// ---------- Rendered frames ----------

export interface FrameStat {
  t: number;
  /** Mean luma 0..1, its standard deviation, fraction of clipped and crushed pixels. */
  mean: number;
  std: number;
  clipped: number;
  crushed: number;
  /** Mean absolute difference to the previous analysed frame (0..1). */
  diff: number;
}

/** Luma statistics for a small RGBA frame. */
export function frameStat(rgba: ArrayLike<number>, t: number, previous: ArrayLike<number> | null): FrameStat {
  const n = rgba.length / 4;
  let sum = 0;
  let sq = 0;
  let clipped = 0;
  let crushed = 0;
  let diff = 0;
  for (let i = 0; i < n; i++) {
    const y = (0.2126 * rgba[i * 4] + 0.7152 * rgba[i * 4 + 1] + 0.0722 * rgba[i * 4 + 2]) / 255;
    sum += y;
    sq += y * y;
    if (y > 0.985) clipped++;
    if (y < 0.02) crushed++;
    if (previous) diff += (Math.abs(rgba[i * 4] - previous[i * 4]) + Math.abs(rgba[i * 4 + 1] - previous[i * 4 + 1]) + Math.abs(rgba[i * 4 + 2] - previous[i * 4 + 2])) / (3 * 255);
  }
  const mean = sum / n;
  return { t, mean, std: Math.sqrt(Math.max(0, sq / n - mean * mean)), clipped: clipped / n, crushed: crushed / n, diff: previous ? diff / n : 1 };
}

/**
 * Black, frozen and repeated frames, and exposure. `intentionalDark` marks times inside dips to
 * black, which are allowed to be dark. Frames are sampled every `step` seconds.
 */
export function checkFrames(stats: FrameStat[], intentionalDark: (t: number) => boolean, step: number): QcCheck[] {
  const checks: QcCheck[] = [];
  const black = stats.filter((s) => s.mean < 0.025 && s.std < 0.02 && !intentionalDark(s.t));
  checks.push(
    black.length
      ? { id: 'black', label: 'Black frames', level: 'fail', detail: `${black.length} unexpected black frame(s), first at ${black[0].t.toFixed(2)} s.` }
      : { id: 'black', label: 'Black frames', level: 'pass', detail: 'None (apart from intended fades).' },
  );
  // Frozen: a run of near-identical frames longer than 0.5 s.
  let run = 0;
  let worst = 0;
  let at = 0;
  for (const s of stats.slice(1)) {
    if (s.diff < 0.0008 && !intentionalDark(s.t)) {
      run += step;
      if (run > worst) {
        worst = run;
        at = s.t;
      }
    } else run = 0;
  }
  checks.push(
    worst >= 0.5
      ? { id: 'frozen', label: 'Continuous motion', level: 'fail', detail: `The picture freezes for ${worst.toFixed(1)} s around ${at.toFixed(1)} s.` }
      : { id: 'frozen', label: 'Continuous motion', level: 'pass', detail: 'Every sampled frame moves.' },
  );
  const lit = stats.filter((s) => !intentionalDark(s.t));
  const mean = lit.reduce((a, s) => a + s.mean, 0) / Math.max(1, lit.length);
  const clipped = lit.reduce((a, s) => a + s.clipped, 0) / Math.max(1, lit.length);
  const contrast = lit.reduce((a, s) => a + s.std, 0) / Math.max(1, lit.length);
  if (mean < 0.05) checks.push({ id: 'exposure', label: 'Lighting', level: 'fail', detail: 'The video is almost black.' });
  else if (mean > 0.93 || clipped > 0.3) checks.push({ id: 'exposure', label: 'Lighting', level: 'warn', detail: 'Large areas are overexposed.' });
  else if (contrast < 0.035) checks.push({ id: 'exposure', label: 'Lighting', level: 'warn', detail: 'Very flat lighting (low contrast).' });
  else checks.push({ id: 'exposure', label: 'Lighting', level: 'pass', detail: `Balanced (average brightness ${Math.round(mean * 100)}%, contrast ${Math.round(contrast * 100)}%).` });
  return checks;
}

// ---------- Encoded file ----------

export interface VideoFacts {
  width: number;
  height: number;
  frames: number;
  duration: number;
  fps: number;
}

export function checkVideo(actual: VideoFacts, expected: { width: number; height: number; frames: number; duration: number }): QcCheck[] {
  const sizeOk = actual.width === expected.width && actual.height === expected.height;
  const ratioOk = Math.abs(actual.width / actual.height - expected.width / expected.height) < 0.01;
  const framesOk = Math.abs(actual.frames - expected.frames) <= 1;
  const durOk = Math.abs(actual.duration - expected.duration) <= 2 / Math.max(1, actual.fps);
  return [
    { id: 'aspect', label: 'Aspect ratio', level: ratioOk ? 'pass' : 'fail', detail: ratioOk ? `${actual.width} × ${actual.height}` : `Expected ${expected.width} × ${expected.height}, got ${actual.width} × ${actual.height}.` },
    ...(sizeOk || !ratioOk ? [] : [{ id: 'size', label: 'Resolution', level: 'warn' as const, detail: `Encoded at ${actual.width} × ${actual.height} instead of ${expected.width} × ${expected.height}.` }]),
    { id: 'frames', label: 'All frames present', level: framesOk ? 'pass' : 'fail', detail: framesOk ? `${actual.frames} frames at ${Math.round(actual.fps)} fps.` : `Expected ${expected.frames} frames, the file has ${actual.frames}.` },
    { id: 'duration', label: 'Duration', level: durOk ? 'pass' : 'fail', detail: `${actual.duration.toFixed(2)} s${durOk ? '' : ` (expected ${expected.duration.toFixed(2)} s)`}.` },
  ];
}
