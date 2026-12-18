/**
 * Builds a closed 3D body from a product cut-out mask and an estimated depth map (one photo).
 *
 * The volume comes from inflating the silhouette (a Poisson solve gives round cross-sections),
 * scaled by a shape profile (round / soft / boxy / flat, chosen from how well the depth estimate
 * matches) and modulated by the depth estimate for surface detail. The front carries the photo;
 * the back is inferred (smooth volume, colours without text), because one photo cannot show it.
 * A thin rim and side walls make the shell watertight.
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

export type ReliefShape = 'auto' | 'round' | 'soft' | 'boxy' | 'flat';
export type ResolvedShape = Exclude<ReliefShape, 'auto'>;

export interface ReliefOptions {
  /** Vertices along the longer side of the product's bounding box. */
  resolution?: number;
  /**
   * Cross-section of the hidden volume. 'auto' picks one from how well the AI depth estimate
   * agrees with a rounded body; the others force it (bottles/jars: round, boxes: boxy, …).
   */
  shape?: ReliefShape;
  /** How much the AI depth estimate shapes the front, 0..1 (the rest is the inflated volume). */
  depthWeight?: number;
}

export interface ReliefMetrics {
  /** Front-to-back depth divided by the longer of width and height. */
  thicknessRatio: number;
  /** Width, height and depth of the mesh in scene units (longer side of the outline = 1). */
  size: [number, number, number];
  shape: ResolvedShape;
  /** Correlation between the AI depth estimate and the inflated volume, -1..1. */
  depthAgreement: number;
  triangles: number;
}

export interface ReliefMesh {
  positions: Float32Array;
  normals: Float32Array;
  /**
   * UVs into a two-panel texture atlas: the left half is the photo (front, observed), the right
   * half is the inferred back (see buildBackTexture). Both halves share the crop's pixel grid.
   */
  uvs: Float32Array;
  indices: Uint32Array;
  /** Pixel rectangle of the source image the mesh (and its UVs) cover. */
  crop: { x: number; y: number; width: number; height: number };
  /** Number of grid quads inside the silhouette (one side). */
  quads: number;
  metrics: ReliefMetrics;
}

export class ReliefError extends Error {}

const MASK_THRESHOLD = 0.5;

/**
 * Cross-section profiles. `depth` scales the inflated volume (1 = circular cross-section for a
 * constant-width part, like a bottle body), `power` < 1 flattens the faces towards a box.
 */
const SHAPES: Record<ResolvedShape, { depth: number; power: number }> = {
  round: { depth: 1, power: 1 },
  soft: { depth: 0.78, power: 0.8 },
  boxy: { depth: 0.62, power: 0.45 },
  flat: { depth: 0.3, power: 0.5 },
};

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

/**
 * Solves ∇²h = −2 inside the silhouette with h = 0 outside (successive over-relaxation).
 * √h is then the height of a body inflated from the outline: for a part of constant width 2a it
 * is exactly a circular cross-section of radius a, and it adapts smoothly to any outline.
 */
export function inflateSilhouette(inside: Uint8Array, gw: number, gh: number, iterations?: number): Float32Array {
  const h = new Float32Array(gw * gh);
  const omega = 2 / (1 + Math.sin(Math.PI / Math.max(gw, gh)));
  const iters = iterations ?? Math.round(2.5 * Math.max(gw, gh));
  const cells: number[] = [];
  for (let i = 0; i < inside.length; i++) if (inside[i]) cells.push(i);
  // Initial guess: the distance-field dome is already close, so SOR converges in fewer sweeps.
  const d = distanceToEdge(inside, gw, gh);
  for (const i of cells) h[i] = d[i] * d[i] * 0.5;
  const at = (i: number, x: number, y: number) => (x < 0 || y < 0 || x >= gw || y >= gh ? 0 : h[i]);
  for (let it = 0; it < iters; it++) {
    for (const i of cells) {
      const x = i % gw;
      const y = (i - x) / gw;
      const sum = at(i - 1, x - 1, y) + at(i + 1, x + 1, y) + at(i - gw, x, y - 1) + at(i + gw, x, y + 1);
      h[i] += omega * ((sum + 2) / 4 - h[i]);
    }
  }
  for (let i = 0; i < h.length; i++) if (h[i] < 0) h[i] = 0;
  return h;
}

/** Separable box blur restricted to inside cells (outside cells neither give nor take). */
function blurInside(v: Float32Array, inside: Uint8Array, gw: number, gh: number, radius: number): Float32Array {
  let cur = v;
  for (const horizontal of [true, false]) {
    const out = new Float32Array(cur.length);
    for (let y = 0; y < gh; y++) {
      for (let x = 0; x < gw; x++) {
        const i = y * gw + x;
        if (!inside[i]) continue;
        let sum = 0;
        let n = 0;
        for (let k = -radius; k <= radius; k++) {
          const xx = horizontal ? x + k : x;
          const yy = horizontal ? y : y + k;
          if (xx < 0 || yy < 0 || xx >= gw || yy >= gh) continue;
          const j = yy * gw + xx;
          if (!inside[j]) continue;
          sum += cur[j];
          n++;
        }
        out[i] = n ? sum / n : cur[i];
      }
    }
    cur = out;
  }
  return cur;
}

function correlation(a: Float32Array, b: Float32Array, inside: Uint8Array): number {
  let n = 0;
  let ma = 0;
  let mb = 0;
  for (let i = 0; i < inside.length; i++) if (inside[i]) {
      n++;
      ma += a[i];
      mb += b[i];
    }
  if (n < 2) return 0;
  ma /= n;
  mb /= n;
  let sab = 0;
  let saa = 0;
  let sbb = 0;
  for (let i = 0; i < inside.length; i++) {
    if (!inside[i]) continue;
    sab += (a[i] - ma) * (b[i] - mb);
    saa += (a[i] - ma) ** 2;
    sbb += (b[i] - mb) ** 2;
  }
  return saa > 0 && sbb > 0 ? sab / Math.sqrt(saa * sbb) : 0;
}

/** Picks a cross-section from how well the depth estimate agrees with a rounded body. */
export function chooseShape(agreement: number): ResolvedShape {
  if (agreement >= 0.6) return 'round';
  if (agreement >= 0.35) return 'soft';
  return 'boxy';
}

/**
 * Builds a closed 3D body from a product cut-out and an AI depth estimate.
 *
 * 1. Segmentation: the cut-out mask, cleaned to its largest region, outlined with sub-pixel
 *    precision so edges are smooth instead of stair-stepped.
 * 2. Volume: the silhouette is inflated (Poisson), giving real side surfaces and a rounded
 *    cross-section whose depth follows the product's width everywhere (neck vs body of a bottle).
 * 3. Depth: the AI depth estimate shapes the front on top of that volume (protruding parts such
 *    as a pump, a lens or a toe come forward).
 * 4. Back: a single photo does not show it, so it is a smooth mirror of the inferred volume
 *    without the depth detail, textured with colours carried over from the front but no text
 *    or logos (see buildBackTexture). It is labelled as inferred in the model's metadata.
 */
export function buildReliefMesh(input: ReliefInput, options: ReliefOptions = {}): ReliefMesh {
  const { width: W, height: H, mask, depth } = input;
  if (mask.length < W * H || depth.length < W * H) throw new ReliefError('Mask and depth must cover the whole image.');
  const resolution = Math.max(16, Math.min(320, Math.round(options.resolution ?? 160)));
  const depthWeight = Math.max(0, Math.min(1, options.depthWeight ?? 0.35));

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

  const quadIn = (x: number, y: number) => inside[y * gw + x] && inside[y * gw + x + 1] && inside[(y + 1) * gw + x] && inside[(y + 1) * gw + x + 1];
  let quads = 0;
  for (let y = 0; y < gh - 1; y++) for (let x = 0; x < gw - 1; x++) if (quadIn(x, y)) quads++;
  if (quads < 8) throw new ReliefError('The product outline is too thin to build a 3D shape. Try another photo.');

  // --- Volume from the silhouette -------------------------------------------------------
  const h = inflateSilhouette(inside, gw, gh);
  const inflate = new Float32Array(n); // height in grid cells
  let maxInflate = 0;
  for (let i = 0; i < n; i++) {
    inflate[i] = Math.sqrt(h[i]);
    if (inflate[i] > maxInflate) maxInflate = inflate[i];
  }
  if (maxInflate <= 0) throw new ReliefError('Could not build a 3D shape from this photo.');

  // --- Depth estimate, normalised within the product (robust to outliers) -------------------
  const insideDepth: number[] = [];
  for (let i = 0; i < n; i++) if (inside[i]) insideDepth.push(rawDepth[i]);
  const lo = percentile(insideDepth, 0.03);
  const hi = percentile(insideDepth, 0.97);
  const span = hi - lo > 1e-6 ? hi - lo : 1;
  let dNorm: Float32Array = new Float32Array(n);
  for (let i = 0; i < n; i++) if (inside[i]) dNorm[i] = Math.max(0, Math.min(1, (rawDepth[i] - lo) / span));
  dNorm = blurInside(dNorm, inside, gw, gh, 1); // depth maps are noisy at grid scale

  const agreement = correlation(dNorm, inflate, inside);
  const shape: ResolvedShape = !options.shape || options.shape === 'auto' ? chooseShape(agreement) : options.shape;
  const profile = SHAPES[shape];

  // Front height (grid cells): inflated volume reshaped by the profile, plus the depth estimate
  // (only as strong as the volume allows near the outline, so edges stay closed).
  const front = new Float32Array(n);
  const back = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    if (!inside[i]) continue;
    const s = inflate[i] / maxInflate; // 0 at the outline … 1 at the thickest point
    const body = maxInflate * profile.depth * Math.pow(s, profile.power);
    const taper = Math.min(1, s / 0.35);
    const fromDepth = maxInflate * profile.depth * dNorm[i] * taper;
    // A flat depth map (no information) keeps half the volume; nearer parts come forward.
    front[i] = body * (1 - 0.5 * depthWeight) + fromDepth * depthWeight;
    back[i] = body;
  }
  const smoothFront = blurInside(front, inside, gw, gh, 1);
  for (let i = 0; i < n; i++) front[i] = smoothFront[i];

  // --- Topology ------------------------------------------------------------------------------
  const vid = new Int32Array(n).fill(-1);
  let vcount = 0;
  for (let i = 0; i < n; i++) if (inside[i]) vid[i] = vcount++;

  // Outline: vertices on edges used by exactly one inside quad. Front and back meet there.
  // Edges are oriented counter-clockwise as seen from the front (+z) with y up.
  const outline = new Uint8Array(n);
  const edges: [number, number][] = [];
  for (let y = 0; y < gh - 1; y++) {
    for (let x = 0; x < gw - 1; x++) {
      if (!quadIn(x, y)) continue;
      const a = y * gw + x;
      const bq = a + 1;
      const c = a + gw + 1;
      const d = a + gw;
      const mark = (p: number, q: number) => (edges.push([p, q]), (outline[p] = 1), (outline[q] = 1));
      if (y === 0 || !quadIn(x, y - 1)) mark(bq, a);
      if (x === 0 || !quadIn(x - 1, y)) mark(a, d);
      if (y === gh - 2 || !quadIn(x, y + 1)) mark(d, c);
      if (x === gw - 2 || !quadIn(x + 1, y)) mark(c, bq);
    }
  }

  // Sub-pixel outline: slide each outline vertex outwards (away from the volume's ridge) to
  // where the cut-out mask crosses 0.5, at most ~1.5 grid cells.
  const posPx = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    posPx[i * 2] = px(i % gw);
    posPx[i * 2 + 1] = py(Math.floor(i / gw));
  }
  for (let i = 0; i < n; i++) {
    if (!outline[i] || !inside[i]) continue;
    const x = i % gw;
    const y = Math.floor(i / gw);
    const hv = (xx: number, yy: number) => (xx < 0 || yy < 0 || xx >= gw || yy >= gh ? 0 : h[yy * gw + xx]);
    let dx = hv(x - 1, y) - hv(x + 1, y);
    let dy = hv(x, y - 1) - hv(x, y + 1);
    const len = Math.hypot(dx, dy);
    if (len < 1e-6) continue;
    dx /= len;
    dy /= len;
    const sx = posPx[i * 2];
    const sy = posPx[i * 2 + 1];
    const maxT = step * 1.5;
    let t = 0;
    const inc = Math.max(0.25, step / 8);
    while (t + inc <= maxT) {
      const m = bilinear(mask, W, H, sx + dx * (t + inc), sy + dy * (t + inc));
      if (m < MASK_THRESHOLD) break;
      t += inc;
    }
    posPx[i * 2] = Math.max(cx, Math.min(cx + cw - 1, sx + dx * t));
    posPx[i * 2 + 1] = Math.max(cy, Math.min(cy + ch - 1, sy + dy * t));
    // A thin rim (closed by side walls below) keeps the shell manifold where parts are thin.
    front[i] *= 0.5;
    back[i] *= 0.5;
  }

  // World coordinates: longer side of the crop = 1, centred, y up, front towards +z.
  const scale = 1 / (longest - 1);
  const cellToWorld = step * scale;
  const wx = (i: number) => (posPx[i * 2] - cx - (cw - 1) / 2) * scale;
  const wy = (i: number) => -(posPx[i * 2 + 1] - cy - (ch - 1) / 2) * scale;
  const uOf = (i: number) => (posPx[i * 2] - cx + 0.5) / cw;
  const vOf = (i: number) => (posPx[i * 2 + 1] - cy + 0.5) / ch;

  const total = vcount * 2 + edges.length * 4;
  const positions = new Float32Array(total * 3);
  const uvs = new Float32Array(total * 2);
  const indices = new Uint32Array(quads * 12 + edges.length * 6);
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < n; i++) {
    const v = vid[i];
    if (v < 0) continue;
    const x = wx(i);
    const y = wy(i);
    const zf = front[i] * cellToWorld;
    const zb = -back[i] * cellToWorld;
    positions.set([x, y, zf], v * 3);
    positions.set([x, y, zb], (v + vcount) * 3);
    // Atlas: front (photo) in the left half, inferred back in the right half.
    uvs.set([uOf(i) * 0.5, vOf(i)], v * 2);
    uvs.set([0.5 + uOf(i) * 0.5, vOf(i)], (v + vcount) * 2);
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
    minZ = Math.min(minZ, zb);
    maxZ = Math.max(maxZ, zf);
  }

  let k = 0;
  for (let y = 0; y < gh - 1; y++) {
    for (let x = 0; x < gw - 1; x++) {
      if (!quadIn(x, y)) continue;
      const a = vid[y * gw + x];
      const bq = vid[y * gw + x + 1];
      const c = vid[(y + 1) * gw + x + 1];
      const d = vid[(y + 1) * gw + x];
      indices.set([a, d, c, a, c, bq], k); // front, faces +z
      k += 6;
      indices.set([a + vcount, c + vcount, d + vcount, a + vcount, bq + vcount, c + vcount], k); // back, faces −z
      k += 6;
    }
  }

  // Side walls along the rim, textured with the photo's outline pixels.
  const wallStart = vcount * 2;
  let base = wallStart;
  for (const [p, q] of edges) {
    const pf = [wx(p), wy(p), front[p] * cellToWorld];
    const qf = [wx(q), wy(q), front[q] * cellToWorld];
    positions.set([pf[0], pf[1], pf[2], qf[0], qf[1], qf[2], qf[0], qf[1], -back[q] * cellToWorld, pf[0], pf[1], -back[p] * cellToWorld], base * 3);
    uvs.set([uOf(p) * 0.5, vOf(p), uOf(q) * 0.5, vOf(q), uOf(q) * 0.5, vOf(q), uOf(p) * 0.5, vOf(p)], base * 2);
    indices.set([base, base + 3, base + 2, base, base + 2, base + 1], k);
    k += 6;
    base += 4;
  }

  const normals = computeNormals(positions, indices);
  // The rim has separate front, back and wall vertices (different texture panels): give them one
  // shared outward normal so the silhouette shades smoothly instead of showing a crease.
  const rimNormal = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    if (!outline[i] || vid[i] < 0) continue;
    const f = vid[i] * 3;
    const bk = (vid[i] + vcount) * 3;
    rimNormal[i * 3] = normals[f] + normals[bk];
    rimNormal[i * 3 + 1] = normals[f + 1] + normals[bk + 1];
    rimNormal[i * 3 + 2] = normals[f + 2] + normals[bk + 2];
  }
  base = wallStart;
  for (const [p, q] of edges) {
    // Add the wall's own outward direction so thin rims point the right way.
    const ex = wx(q) - wx(p);
    const ey = wy(q) - wy(p);
    const el = Math.hypot(ex, ey) || 1;
    for (const g of [p, q]) {
      rimNormal[g * 3] += (ey / el) * 0.5;
      rimNormal[g * 3 + 1] += (-ex / el) * 0.5;
    }
    base += 4;
  }
  for (let i = 0; i < n; i++) {
    if (!outline[i] || vid[i] < 0) continue;
    const l = Math.hypot(rimNormal[i * 3], rimNormal[i * 3 + 1], rimNormal[i * 3 + 2]) || 1;
    for (let c = 0; c < 3; c++) rimNormal[i * 3 + c] /= l;
    normals.set(rimNormal.subarray(i * 3, i * 3 + 3), vid[i] * 3);
    normals.set(rimNormal.subarray(i * 3, i * 3 + 3), (vid[i] + vcount) * 3);
  }
  base = wallStart;
  for (const [p, q] of edges) {
    for (const [slot, g] of [[0, p], [1, q], [2, q], [3, p]] as const) normals.set(rimNormal.subarray(g * 3, g * 3 + 3), (base + slot) * 3);
    base += 4;
  }

  const size: [number, number, number] = [maxX - minX, maxY - minY, maxZ - minZ];
  return {
    positions,
    normals,
    uvs,
    indices,
    crop: { x: cx, y: cy, width: cw, height: ch },
    quads,
    metrics: {
      thicknessRatio: size[2] / Math.max(size[0], size[1]),
      size,
      shape,
      depthAgreement: agreement,
      triangles: indices.length / 3,
    },
  };
}

/**
 * Inferred back panel for the texture atlas. The back of the product is not in the photo, so it
 * gets no text or logos: each row takes the product's dominant colour in that row (median, so a
 * label's text does not tint it), blended towards the colour at the outline near the edges so
 * the seam with the front is invisible.
 *
 * `front` is RGBA for the crop (background already filled), `mask` the crop's foreground (0..1).
 */
export function buildBackTexture(front: Uint8ClampedArray, mask: ArrayLike<number>, width: number, height: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(front.length);
  const rowColor = new Float32Array(height * 3);
  const has = new Uint8Array(height);
  const channel: number[][] = [[], [], []];
  for (let y = 0; y < height; y++) {
    channel[0].length = channel[1].length = channel[2].length = 0;
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (mask[i] <= MASK_THRESHOLD) continue;
      for (let c = 0; c < 3; c++) channel[c].push(front[i * 4 + c]);
    }
    if (!channel[0].length) continue;
    has[y] = 1;
    for (let c = 0; c < 3; c++) rowColor[y * 3 + c] = percentile(channel[c], 0.5);
  }
  // Fill empty rows from their neighbours, then smooth vertically (a few % of the height).
  let lastRow = -1;
  for (let y = 0; y < height; y++) {
    if (has[y]) {
      if (lastRow < 0) for (let k = 0; k < y; k++) for (let c = 0; c < 3; c++) rowColor[k * 3 + c] = rowColor[y * 3 + c];
      lastRow = y;
    } else if (lastRow >= 0) for (let c = 0; c < 3; c++) rowColor[y * 3 + c] = rowColor[lastRow * 3 + c];
  }
  const r = Math.max(1, Math.round(height * 0.02));
  const smooth = new Float32Array(rowColor.length);
  for (let y = 0; y < height; y++) {
    let n = 0;
    for (let k = -r; k <= r; k++) {
      const yy = Math.max(0, Math.min(height - 1, y + k));
      for (let c = 0; c < 3; c++) smooth[y * 3 + c] += rowColor[yy * 3 + c];
      n++;
    }
    for (let c = 0; c < 3; c++) smooth[y * 3 + c] /= n;
  }
  for (let y = 0; y < height; y++) {
    // Outline colours of this row (first and last product pixel).
    let first = -1;
    let last = -1;
    for (let x = 0; x < width; x++) if (mask[y * width + x] > MASK_THRESHOLD) {
        if (first < 0) first = x;
        last = x;
      }
    const half = first >= 0 ? Math.max(1, (last - first) / 2) : 1;
    const edgeBand = Math.max(2, half * 0.25);
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4;
      let wEdge = 0;
      let edge = o;
      if (first >= 0) {
        const dl = Math.abs(x - first);
        const dr = Math.abs(last - x);
        const ex = dl < dr ? first : last;
        edge = (y * width + ex) * 4;
        wEdge = Math.max(0, 1 - Math.min(dl, dr) / edgeBand);
      }
      for (let c = 0; c < 3; c++) out[o + c] = smooth[y * 3 + c] * (1 - wEdge) + front[edge + c] * wEdge;
      out[o + 3] = 255;
    }
  }
  return out;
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

export interface MaskRefinement {
  mask: Float32Array;
  /** Pixels added by filling enclosed holes that do not look like the backdrop. */
  filledHoles: number;
  /** Pixels added from the backdrop colour key (parts the cut-out model missed). */
  addedFromKey: number;
  /** True when the photo has a plain backdrop (typical product shot). */
  plainBackdrop: boolean;
}

/**
 * Repairs the AI cut-out using the photo itself:
 * - enclosed holes are filled unless they look like the backdrop (a white label on a white
 *   product is product; the gap inside a bag's handle shows the backdrop and stays open);
 * - on a plain backdrop, parts that clearly differ from it and touch the product (a metal cap,
 *   a dark pump) are added, except below the product, where reflections and shadows sit.
 */
export function refineMask(mask: ArrayLike<number>, rgba: ArrayLike<number>, W: number, H: number): MaskRefinement {
  const out = new Float32Array(W * H);
  for (let i = 0; i < out.length; i++) out[i] = mask[i];
  const n = W * H;

  // Backdrop colour from a 2% frame around the photo.
  const frame = Math.max(1, Math.round(Math.min(W, H) * 0.02));
  const samples: number[][] = [[], [], []];
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (x >= frame && y >= frame && x < W - frame && y < H - frame) continue;
      if (mask[y * W + x] > MASK_THRESHOLD) continue;
      for (let c = 0; c < 3; c++) samples[c].push(rgba[(y * W + x) * 4 + c]);
    }
  }
  const bg = samples.map((s) => percentile(s, 0.5));
  const spread = samples[0].length ? samples.map((s, c) => percentile(s.map((v) => Math.abs(v - bg[c])), 0.9)).reduce((a, b) => Math.max(a, b), 0) : 255;
  const plainBackdrop = samples[0].length > 0 && spread < 18;
  const dist = (i: number) => Math.max(Math.abs(rgba[i * 4] - bg[0]), Math.abs(rgba[i * 4 + 1] - bg[1]), Math.abs(rgba[i * 4 + 2] - bg[2]));

  // Product rows (to keep reflections/shadows below it out of the key).
  let bottom = -1;
  for (let i = 0; i < n; i++) if (mask[i] > MASK_THRESHOLD) bottom = Math.floor(i / W);

  // 1. Enclosed holes: background components that do not touch the image border.
  const label = new Int32Array(n).fill(-1);
  const stack: number[] = [];
  let filledHoles = 0;
  let next = 0;
  for (let s = 0; s < n; s++) {
    if (out[s] > MASK_THRESHOLD || label[s] >= 0) continue;
    const id = next++;
    const members: number[] = [];
    let border = false;
    label[s] = id;
    stack.push(s);
    while (stack.length) {
      const i = stack.pop()!;
      members.push(i);
      const x = i % W;
      const y = (i - x) / W;
      if (x === 0 || y === 0 || x === W - 1 || y === H - 1) border = true;
      const nb = [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, y > 0 ? i - W : -1, y < H - 1 ? i + W : -1];
      for (const j of nb) if (j >= 0 && label[j] < 0 && out[j] <= MASK_THRESHOLD) {
          label[j] = id;
          stack.push(j);
        }
    }
    if (border) continue;
    // A hole showing the backdrop has the backdrop's colour almost everywhere.
    let like = 0;
    for (const i of members) if (dist(i) < 24) like++;
    const looksLikeBackdrop = like / members.length > 0.85;
    if (!looksLikeBackdrop) {
      for (const i of members) out[i] = 1;
      filledHoles += members.length;
    }
  }

  // 2. Backdrop key: on a plain backdrop, add clearly non-backdrop pixels connected to the product.
  let addedFromKey = 0;
  if (plainBackdrop && bottom >= 0) {
    const seen = new Uint8Array(n);
    for (let i = 0; i < n; i++) if (out[i] > MASK_THRESHOLD) seen[i] = 1;
    for (let i = 0; i < n; i++) if (seen[i] === 1) stack.push(i);
    while (stack.length) {
      const i = stack.pop()!;
      const x = i % W;
      const y = (i - x) / W;
      const nb = [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, y > 0 ? i - W : -1, y < H - 1 ? i + W : -1];
      for (const j of nb) {
        if (j < 0 || seen[j]) continue;
        if (Math.floor(j / W) > bottom || dist(j) < 40) continue;
        seen[j] = 2;
        out[j] = 1;
        addedFromKey++;
        stack.push(j);
      }
    }
  }
  return { mask: out, filledHoles, addedFromKey, plainBackdrop };
}

/**
 * Softens the photo's outline band vertically: at grazing angles the sides of the body show a
 * few outline pixels stretched over the depth, and their row-to-row noise reads as streaks.
 */
export function smoothOutlineBand(rgba: Uint8ClampedArray, mask: ArrayLike<number>, W: number, H: number): void {
  const r = Math.max(1, Math.round(H * 0.012));
  const blurred = new Float32Array(W * H * 3);
  for (let x = 0; x < W; x++) {
    for (let y = 0; y < H; y++) {
      let n = 0;
      const acc = [0, 0, 0];
      for (let k = -r; k <= r; k++) {
        const yy = y + k;
        if (yy < 0 || yy >= H || mask[yy * W + x] <= MASK_THRESHOLD) continue;
        for (let c = 0; c < 3; c++) acc[c] += rgba[(yy * W + x) * 4 + c];
        n++;
      }
      for (let c = 0; c < 3; c++) blurred[(y * W + x) * 3 + c] = n ? acc[c] / n : rgba[(y * W + x) * 4 + c];
    }
  }
  for (let y = 0; y < H; y++) {
    let first = -1;
    let last = -1;
    for (let x = 0; x < W; x++) if (mask[y * W + x] > MASK_THRESHOLD) {
        if (first < 0) first = x;
        last = x;
      }
    if (first < 0) continue;
    const band = Math.max(2, (last - first) * 0.04);
    for (let x = first; x <= last; x++) {
      const t = Math.min(x - first, last - x) / band;
      if (t >= 1) continue;
      const w = 1 - t * t * (3 - 2 * t);
      const o = (y * W + x) * 4;
      for (let c = 0; c < 3; c++) rgba[o + c] = rgba[o + c] * (1 - w) + blurred[(y * W + x) * 3 + c] * w;
    }
  }
}

/**
 * Product mask from a plain backdrop alone: flood fill from the photo's border over pixels
 * close to the backdrop colour; everything else (largest region, holes filled) is product.
 * Returns null when the backdrop is not plain enough to trust.
 */
export function backdropMask(rgba: ArrayLike<number>, W: number, H: number, tolerance?: number): Float32Array | null {
  const n = W * H;
  const frame = Math.max(1, Math.round(Math.min(W, H) * 0.02));
  const samples: number[][] = [[], [], []];
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (x >= frame && y >= frame && x < W - frame && y < H - frame) continue;
      for (let c = 0; c < 3; c++) samples[c].push(rgba[(y * W + x) * 4 + c]);
    }
  }
  const bg = samples.map((s) => percentile(s, 0.5));
  const spread = samples.map((s, c) => percentile(s.map((v) => Math.abs(v - bg[c])), 0.9)).reduce((a, b) => Math.max(a, b), 0);
  if (spread >= 18) return null;
  // Tight on clean studio backdrops (pure white), looser when the backdrop is noisy.
  const tol = tolerance ?? Math.max(8, spread * 2.5 + 6);
  const isBg = new Uint8Array(n);
  const stack: number[] = [];
  const seed = (i: number) => {
    isBg[i] = 1;
    stack.push(i);
  };
  const near = (i: number) => Math.max(Math.abs(rgba[i * 4] - bg[0]), Math.abs(rgba[i * 4 + 1] - bg[1]), Math.abs(rgba[i * 4 + 2] - bg[2])) < tol;
  for (let x = 0; x < W; x++) for (const y of [0, H - 1]) if (near(y * W + x) && !isBg[y * W + x]) seed(y * W + x);
  for (let y = 0; y < H; y++) for (const x of [0, W - 1]) if (near(y * W + x) && !isBg[y * W + x]) seed(y * W + x);
  while (stack.length) {
    const i = stack.pop()!;
    const x = i % W;
    const y = (i - x) / W;
    const nb = [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, y > 0 ? i - W : -1, y < H - 1 ? i + W : -1];
    for (const j of nb) if (j >= 0 && !isBg[j] && near(j)) seed(j);
  }
  // Keep every substantial region (a pump or cap can be separated from the body where the
  // product is nearly the backdrop's colour), drop specks.
  const label = new Int32Array(n).fill(-1);
  const sizes: number[] = [];
  for (let st = 0; st < n; st++) {
    if (isBg[st] || label[st] >= 0) continue;
    const id = sizes.length;
    let size = 0;
    label[st] = id;
    stack.push(st);
    while (stack.length) {
      const i = stack.pop()!;
      size++;
      const x = i % W;
      const y = (i - x) / W;
      const nb = [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, y > 0 ? i - W : -1, y < H - 1 ? i + W : -1];
      for (const j of nb) if (j >= 0 && !isBg[j] && label[j] < 0) {
          label[j] = id;
          stack.push(j);
        }
    }
    sizes.push(size);
  }
  const largest = Math.max(0, ...sizes);
  if (largest < n * 0.01) return null;
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) if (label[i] >= 0 && sizes[label[i]] >= largest * 0.02) out[i] = 1;
  return out;
}
