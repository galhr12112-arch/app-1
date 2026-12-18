/**
 * Builds a closed "2.5D relief" mesh from a product cut-out mask and an estimated depth map.
 *
 * The front surface follows the AI depth estimate inside the product silhouette, rounded towards
 * the outline so the edges read as a solid object. The back is a mirror of the front (a single
 * photo shows only one side), and side walls stitch the two halves into a watertight shell.
 * Pure TypeScript with no DOM, so it runs in the AI page, in tests and anywhere else.
 */

export interface ReliefInput {
  /** Source size in pixels. */
  width: number;
  height: number;
  /** Foreground probability per pixel, 0..1, row-major (width × height). */
  mask: ArrayLike<number>;
  /** Relative depth per pixel, larger = nearer the camera (any range), row-major. */
  depth: ArrayLike<number>;
}

export interface ReliefOptions {
  /** Vertices along the longer side of the product's bounding box. */
  resolution?: number;
  /** Total front-to-back thickness relative to the product's longer side. */
  thickness?: number;
  /** How strongly the depth estimate shapes the front, 0..1 (the rest is a rounded dome). */
  depthWeight?: number;
}

export interface ReliefMesh {
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  indices: Uint32Array;
  /** Pixel rectangle of the source image the mesh (and its UVs) cover. */
  crop: { x: number; y: number; width: number; height: number };
  /** Number of grid quads inside the silhouette (one side). */
  quads: number;
}

export class ReliefError extends Error {}

const MASK_THRESHOLD = 0.5;

function bilinear(src: ArrayLike<number>, w: number, h: number, x: number, y: number): number {
  const x0 = Math.max(0, Math.min(w - 1, Math.floor(x)));
  const y0 = Math.max(0, Math.min(h - 1, Math.floor(y)));
  const x1 = Math.min(w - 1, x0 + 1);
  const y1 = Math.min(h - 1, y0 + 1);
  const fx = Math.max(0, Math.min(1, x - x0));
  const fy = Math.max(0, Math.min(1, y - y0));
  const a = src[y0 * w + x0] * (1 - fx) + src[y0 * w + x1] * fx;
  const b = src[y1 * w + x0] * (1 - fx) + src[y1 * w + x1] * fx;
  return a * (1 - fy) + b * fy;
}

/** Bounding box of mask pixels above the threshold, or null when the mask is empty. */
export function maskBounds(mask: ArrayLike<number>, w: number, h: number) {
  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (mask[y * w + x] > MASK_THRESHOLD) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  return maxX < 0 ? null : { minX, minY, maxX, maxY };
}

/** Keeps only the largest 4-connected region of `inside` (drops specks the cut-out left behind). */
export function largestComponent(inside: Uint8Array, gw: number, gh: number): Uint8Array {
  const label = new Int32Array(gw * gh).fill(-1);
  const stack: number[] = [];
  let best = -1;
  let bestSize = 0;
  let next = 0;
  for (let start = 0; start < inside.length; start++) {
    if (!inside[start] || label[start] >= 0) continue;
    const id = next++;
    let size = 0;
    label[start] = id;
    stack.push(start);
    while (stack.length) {
      const i = stack.pop()!;
      size++;
      const x = i % gw;
      const y = (i - x) / gw;
      const nb = [x > 0 ? i - 1 : -1, x < gw - 1 ? i + 1 : -1, y > 0 ? i - gw : -1, y < gh - 1 ? i + gw : -1];
      for (const n of nb) {
        if (n >= 0 && inside[n] && label[n] < 0) {
          label[n] = id;
          stack.push(n);
        }
      }
    }
    if (size > bestSize) {
      bestSize = size;
      best = id;
    }
  }
  const out = new Uint8Array(inside.length);
  for (let i = 0; i < out.length; i++) out[i] = label[i] === best ? 1 : 0;
  return out;
}

/** Chamfer distance (in grid cells) from each inside cell to the nearest outside cell. */
export function distanceToEdge(inside: Uint8Array, gw: number, gh: number): Float32Array {
  const INF = 1e9;
  const d = new Float32Array(gw * gh);
  for (let i = 0; i < d.length; i++) d[i] = inside[i] ? INF : 0;
  const D = Math.SQRT2;
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= gw || y >= gh ? 0 : d[y * gw + x]);
  for (let y = 0; y < gh; y++) {
    for (let x = 0; x < gw; x++) {
      const i = y * gw + x;
      if (!d[i]) continue;
      d[i] = Math.min(d[i], at(x - 1, y) + 1, at(x, y - 1) + 1, at(x - 1, y - 1) + D, at(x + 1, y - 1) + D);
    }
  }
  for (let y = gh - 1; y >= 0; y--) {
    for (let x = gw - 1; x >= 0; x--) {
      const i = y * gw + x;
      if (!d[i]) continue;
      d[i] = Math.min(d[i], at(x + 1, y) + 1, at(x, y + 1) + 1, at(x + 1, y + 1) + D, at(x - 1, y + 1) + D);
    }
  }
  return d;
}

function percentile(values: number[], q: number): number {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.round(q * (s.length - 1))))];
}

export function buildReliefMesh(input: ReliefInput, options: ReliefOptions = {}): ReliefMesh {
  const { width: W, height: H, mask, depth } = input;
  if (mask.length < W * H || depth.length < W * H) throw new ReliefError('Mask and depth must cover the whole image.');
  const resolution = Math.max(16, Math.min(320, Math.round(options.resolution ?? 160)));
  const thickness = options.thickness ?? 0.3;
  const depthWeight = Math.max(0, Math.min(1, options.depthWeight ?? 0.55));

  const b = maskBounds(mask, W, H);
  if (!b) throw new ReliefError('No product was found in the photo. Try a photo with a clear subject.');
  const pad = Math.ceil(Math.max(b.maxX - b.minX, b.maxY - b.minY) * 0.02) + 1;
  const cx = Math.max(0, b.minX - pad);
  const cy = Math.max(0, b.minY - pad);
  const cw = Math.min(W - 1, b.maxX + pad) - cx + 1;
  const ch = Math.min(H - 1, b.maxY + pad) - cy + 1;
  const longest = Math.max(cw, ch);
  if (longest < 8) throw new ReliefError('The product is too small in the photo. Crop closer to it.');

  // Vertex grid over the crop.
  const step = longest / (resolution - 1);
  const gw = Math.max(2, Math.round((cw - 1) / step) + 1);
  const gh = Math.max(2, Math.round((ch - 1) / step) + 1);
  const n = gw * gh;
  const px = (gx: number) => cx + (gx * (cw - 1)) / (gw - 1);
  const py = (gy: number) => cy + (gy * (ch - 1)) / (gh - 1);

  let inside: Uint8Array = new Uint8Array(n);
  const rawDepth = new Float32Array(n);
  for (let gy = 0; gy < gh; gy++) {
    for (let gx = 0; gx < gw; gx++) {
      const i = gy * gw + gx;
      inside[i] = bilinear(mask, W, H, px(gx), py(gy)) > MASK_THRESHOLD ? 1 : 0;
      rawDepth[i] = bilinear(depth, W, H, px(gx), py(gy));
    }
  }
  inside = largestComponent(inside, gw, gh);

  // Quads whose four corners are inside the silhouette.
  const quadIn = (x: number, y: number) => inside[y * gw + x] && inside[y * gw + x + 1] && inside[(y + 1) * gw + x] && inside[(y + 1) * gw + x + 1];
  let quads = 0;
  for (let y = 0; y < gh - 1; y++) for (let x = 0; x < gw - 1; x++) if (quadIn(x, y)) quads++;
  if (quads < 8) throw new ReliefError('The product outline is too thin to build a 3D shape. Try another photo.');

  // Normalise depth within the product (robust to outliers).
  const insideDepth: number[] = [];
  for (let i = 0; i < n; i++) if (inside[i]) insideDepth.push(rawDepth[i]);
  const lo = percentile(insideDepth, 0.04);
  const hi = percentile(insideDepth, 0.96);
  const span = hi - lo > 1e-6 ? hi - lo : 1;

  // Rounded dome from the distance to the outline, and the final front height.
  const dist = distanceToEdge(inside, gw, gh);
  let maxDist = 0;
  for (let i = 0; i < n; i++) if (dist[i] > maxDist) maxDist = dist[i];
  const radius = Math.max(2, Math.min(maxDist, Math.max(gw, gh) * 0.18));
  let z = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    if (!inside[i]) continue;
    const t = Math.min(1, dist[i] / radius);
    const dome = Math.sqrt(Math.max(0, 1 - (1 - t) * (1 - t)));
    const d = Math.max(0, Math.min(1, (rawDepth[i] - lo) / span));
    z[i] = dome * (1 - depthWeight + depthWeight * d);
  }
  // Smooth the surface (depth maps are noisy at grid scale), keeping the outline pinned.
  for (let pass = 0; pass < 3; pass++) {
    const s = new Float32Array(n);
    for (let y = 0; y < gh; y++) {
      for (let x = 0; x < gw; x++) {
        const i = y * gw + x;
        if (!inside[i]) continue;
        let sum = 0;
        let cnt = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx;
            const yy = y + dy;
            if (xx < 0 || yy < 0 || xx >= gw || yy >= gh) continue;
            const j = yy * gw + xx;
            sum += inside[j] ? z[j] : 0;
            cnt++;
          }
        }
        s[i] = sum / cnt;
      }
    }
    z = s;
  }
  const half = thickness / 2;
  const minHalf = thickness * 0.015;

  // World coordinates: longer side = 1, centred, y up.
  const scale = 1 / (longest - 1);
  const wx = (gx: number) => (px(gx) - cx - (cw - 1) / 2) * scale;
  const wy = (gy: number) => -(py(gy) - cy - (ch - 1) / 2) * scale;

  // Front and back vertices for every inside grid point.
  const vid = new Int32Array(n).fill(-1);
  let vcount = 0;
  for (let i = 0; i < n; i++) if (inside[i]) vid[i] = vcount++;

  // Boundary edges: edges of inside quads used by exactly one inside quad.
  const edges: [number, number][] = [];
  for (let y = 0; y < gh - 1; y++) {
    for (let x = 0; x < gw - 1; x++) {
      if (!quadIn(x, y)) continue;
      const a = y * gw + x;
      const bq = a + 1;
      const c = a + gw + 1;
      const d = a + gw;
      // Counter-clockwise as seen from the front (+z) with y up: a(top-left) → d(bottom-left) → c → b.
      if (y === 0 || !quadIn(x, y - 1)) edges.push([bq, a]); // top edge
      if (x === 0 || !quadIn(x - 1, y)) edges.push([a, d]); // left edge
      if (y === gh - 2 || !quadIn(x, y + 1)) edges.push([d, c]); // bottom edge
      if (x === gw - 2 || !quadIn(x + 1, y)) edges.push([c, bq]); // right edge
    }
  }

  const total = vcount * 2 + edges.length * 4;
  const positions = new Float32Array(total * 3);
  const uvs = new Float32Array(total * 2);
  const indices = new Uint32Array(quads * 12 + edges.length * 6);
  const uOf = (i: number) => (px(i % gw) - cx + 0.5) / cw;
  const vOf = (i: number) => (py(Math.floor(i / gw)) - cy + 0.5) / ch;
  const zOf = (i: number) => minHalf + (half - minHalf) * z[i];

  for (let i = 0; i < n; i++) {
    const v = vid[i];
    if (v < 0) continue;
    const x = wx(i % gw);
    const y = wy(Math.floor(i / gw));
    const zz = zOf(i);
    positions.set([x, y, zz], v * 3);
    positions.set([x, y, -zz], (v + vcount) * 3);
    uvs.set([uOf(i), vOf(i)], v * 2);
    uvs.set([uOf(i), vOf(i)], (v + vcount) * 2);
  }

  let k = 0;
  for (let y = 0; y < gh - 1; y++) {
    for (let x = 0; x < gw - 1; x++) {
      if (!quadIn(x, y)) continue;
      const a = vid[y * gw + x];
      const bq = vid[y * gw + x + 1];
      const c = vid[(y + 1) * gw + x + 1];
      const d = vid[(y + 1) * gw + x];
      // Front (faces +z): a, d, c / a, c, b.
      indices.set([a, d, c, a, c, bq], k);
      k += 6;
      // Back (faces −z): reversed winding.
      indices.set([a + vcount, c + vcount, d + vcount, a + vcount, bq + vcount, c + vcount], k);
      k += 6;
    }
  }

  let base = vcount * 2;
  for (const [p, q] of edges) {
    const pf = [wx(p % gw), wy(Math.floor(p / gw)), zOf(p)];
    const qf = [wx(q % gw), wy(Math.floor(q / gw)), zOf(q)];
    positions.set([pf[0], pf[1], pf[2], qf[0], qf[1], qf[2], qf[0], qf[1], -qf[2], pf[0], pf[1], -pf[2]], base * 3);
    uvs.set([uOf(p), vOf(p), uOf(q), vOf(q), uOf(q), vOf(q), uOf(p), vOf(p)], base * 2);
    // Edge p→q runs counter-clockwise around the outline seen from the front, so the outward
    // wall is p_front → p_back → q_back / p_front → q_back → q_front.
    indices.set([base, base + 3, base + 2, base, base + 2, base + 1], k);
    k += 6;
    base += 4;
  }

  return { positions, normals: computeNormals(positions, indices), uvs, indices, crop: { x: cx, y: cy, width: cw, height: ch }, quads };
}

/** Area-weighted smooth vertex normals. */
export function computeNormals(positions: Float32Array, indices: Uint32Array): Float32Array {
  const normals = new Float32Array(positions.length);
  for (let t = 0; t < indices.length; t += 3) {
    const a = indices[t] * 3;
    const b = indices[t + 1] * 3;
    const c = indices[t + 2] * 3;
    const ux = positions[b] - positions[a];
    const uy = positions[b + 1] - positions[a + 1];
    const uz = positions[b + 2] - positions[a + 2];
    const vx = positions[c] - positions[a];
    const vy = positions[c + 1] - positions[a + 1];
    const vz = positions[c + 2] - positions[a + 2];
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    for (const v of [a, b, c]) {
      normals[v] += nx;
      normals[v + 1] += ny;
      normals[v + 2] += nz;
    }
  }
  for (let i = 0; i < normals.length; i += 3) {
    const l = Math.hypot(normals[i], normals[i + 1], normals[i + 2]) || 1;
    normals[i] /= l;
    normals[i + 1] /= l;
    normals[i + 2] /= l;
  }
  return normals;
}
