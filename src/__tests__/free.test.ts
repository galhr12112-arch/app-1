import { isGlb, readGlb, replaceGlbImage, writeGlb } from '@/features/free/glb';
import { isHfToken } from '@/features/free/hfToken';
import { buildBackTexture, buildReliefMesh, chooseShape, distanceToEdge, inflateSilhouette, largestComponent, maskBounds, ReliefError } from '@/features/free/relief';
import { classifySpaceError, IMAGE, space3DCall, spaceVideoCall, videoSizeFor } from '@/features/free/spaces';

jest.mock('@react-native-async-storage/async-storage', () => ({ getItem: jest.fn(), setItem: jest.fn(), removeItem: jest.fn() }));

/** An ellipse "product" with a depth bump, plus a stray speck the builder must drop. */
function scene(w = 120, h = 200) {
  const mask = new Float32Array(w * h);
  const depth = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = (x - w / 2) / (w * 0.35);
      const dy = (y - h / 2) / (h * 0.42);
      const r = dx * dx + dy * dy;
      mask[y * w + x] = r < 1 ? 1 : 0;
      depth[y * w + x] = Math.max(0, 1 - r) * 10 + 3;
    }
  }
  mask[2 * w + 2] = 1; // speck
  return { width: w, height: h, mask, depth };
}

describe('relief mesh', () => {
  it('finds the mask bounds and keeps the largest region', () => {
    const s = scene();
    const b = maskBounds(s.mask, s.width, s.height)!;
    expect(b.minX).toBe(2); // the speck counts for the bounds
    const inside = new Uint8Array([1, 0, 0, 0, 1, 1, 0, 1, 1]);
    expect(Array.from(largestComponent(inside, 3, 3))).toEqual([0, 0, 0, 0, 1, 1, 0, 1, 1]);
  });

  it('computes distance to the outline', () => {
    const inside = new Uint8Array(25).fill(1);
    const d = distanceToEdge(inside, 5, 5);
    expect(d[12]).toBeCloseTo(3, 5); // centre of a 5×5 block surrounded by outside
    expect(d[0]).toBe(1);
  });

  it('builds a closed, consistently wound shell', () => {
    const mesh = buildReliefMesh(scene(), { resolution: 60 });
    const { positions, indices, normals, uvs } = mesh;
    expect(indices.length % 3).toBe(0);
    expect(normals.length).toBe(positions.length);
    expect(uvs.length / 2).toBe(positions.length / 3);
    for (let i = 0; i < indices.length; i++) expect(indices[i]).toBeLessThan(positions.length / 3);

    // Weld by position, then every directed edge must appear exactly once and its reverse once.
    const key = (i: number) => `${positions[i * 3].toFixed(5)},${positions[i * 3 + 1].toFixed(5)},${positions[i * 3 + 2].toFixed(5)}`;
    const edges = new Map<string, number>();
    for (let t = 0; t < indices.length; t += 3) {
      const tri = [key(indices[t]), key(indices[t + 1]), key(indices[t + 2])];
      if (tri[0] === tri[1] || tri[1] === tri[2] || tri[0] === tri[2]) continue; // degenerate
      for (let e = 0; e < 3; e++) {
        const k = `${tri[e]}>${tri[(e + 1) % 3]}`;
        edges.set(k, (edges.get(k) ?? 0) + 1);
      }
    }
    let open = 0;
    for (const [k, n] of edges) {
      const [a, b] = k.split('>');
      expect(n).toBe(1);
      if (!edges.has(`${b}>${a}`)) open++;
    }
    expect(open).toBe(0);

    // Size: longer side normalised to ~1, centred, front in +z, back mirrored.
    let minY = Infinity;
    let maxY = -Infinity;
    let maxZ = -Infinity;
    let minZ = Infinity;
    for (let i = 0; i < positions.length; i += 3) {
      minY = Math.min(minY, positions[i + 1]);
      maxY = Math.max(maxY, positions[i + 1]);
      maxZ = Math.max(maxZ, positions[i + 2]);
      minZ = Math.min(minZ, positions[i + 2]);
    }
    expect(maxY - minY).toBeGreaterThan(0.85);
    expect(maxY - minY).toBeLessThanOrEqual(1.0001);
    expect(maxZ).toBeGreaterThan(0.08);
    // The back is the inferred smooth volume: real depth, but without the front's depth detail.
    expect(minZ).toBeLessThan(-0.08);
    expect(-minZ).toBeLessThanOrEqual(maxZ * 1.05);
    // UVs: front in the left half of the atlas, back in the right half.
    let left = 0;
    let right = 0;
    for (let v = 0; v < uvs.length; v += 2) {
      expect(uvs[v]).toBeGreaterThanOrEqual(0);
      expect(uvs[v]).toBeLessThanOrEqual(1);
      if (uvs[v] <= 0.5) left++;
      else right++;
    }
    expect(right).toBeGreaterThan(0);
    expect(left).toBeGreaterThan(right); // front + walls
  });

  it('inflates a strip into a circular cross-section', () => {
    // A 9-cell-wide horizontal strip: √h across it should follow √(a² − x²) with a ≈ 5 cells.
    const gw = 60;
    const gh = 11;
    const inside = new Uint8Array(gw * gh);
    for (let y = 1; y < gh - 1; y++) for (let x = 1; x < gw - 1; x++) inside[y * gw + x] = 1;
    const h = inflateSilhouette(inside, gw, gh, 2000);
    const mid = (row: number) => Math.sqrt(h[row * gw + 30]);
    expect(mid(5)).toBeCloseTo(5, 0); // centre: radius of a 10-cell span (outline cells at 0 and 10)
    expect(mid(5)).toBeGreaterThan(mid(3));
    expect(mid(3)).toBeCloseTo(Math.sqrt(25 - 4), 0);
  });

  it('gives round products real depth and flat ones a slim body', () => {
    const round = buildReliefMesh(scene(), { resolution: 80, shape: 'round' });
    const flat = buildReliefMesh(scene(), { resolution: 80, shape: 'flat' });
    // The ellipse is half as wide as it is tall, so a round body is about 0.5 of the height deep.
    expect(round.metrics.thicknessRatio).toBeGreaterThan(0.42);
    expect(flat.metrics.thicknessRatio).toBeLessThan(round.metrics.thicknessRatio * 0.5);
    expect(round.metrics.shape).toBe('round');
    // The test depth bump matches a rounded body, so auto picks a rounded profile.
    const auto = buildReliefMesh(scene(), { resolution: 80 });
    expect(auto.metrics.depthAgreement).toBeGreaterThan(0.6);
    expect(auto.metrics.shape).toBe('round');
    expect(chooseShape(0.1)).toBe('boxy');
  });

  it('infers a back panel without the front text', () => {
    // 20×10 crop: a white product with a black "text" stripe in the middle of row 5 only.
    const w = 20;
    const h = 10;
    const front = new Uint8ClampedArray(w * h * 4);
    const mask = new Float32Array(w * h).fill(1);
    for (let i = 0; i < w * h; i++) front.set([240, 240, 240, 255], i * 4);
    for (let x = 8; x < 12; x++) front.set([0, 0, 0, 255], (5 * w + x) * 4);
    const back = buildBackTexture(front, mask, w, h);
    expect(back[(5 * w + 10) * 4]).toBeGreaterThan(200); // the stripe is not copied
    expect(back[3]).toBe(255);
  });

  it('puts the depth bump forward (nearer = larger z)', () => {
    const s = scene();
    const flat = { ...s, depth: new Float32Array(s.width * s.height).fill(1) };
    const bumped = buildReliefMesh(s, { resolution: 60, depthWeight: 1 });
    const even = buildReliefMesh(flat, { resolution: 60, depthWeight: 1 });
    const maxZ = (m: { positions: Float32Array }) => Math.max(...Array.from(m.positions).filter((_, i) => i % 3 === 2));
    expect(maxZ(bumped)).toBeGreaterThan(0.1);
    expect(maxZ(even)).toBeGreaterThan(0);
  });

  it('rejects photos without a product', () => {
    const w = 50;
    expect(() => buildReliefMesh({ width: w, height: w, mask: new Float32Array(w * w), depth: new Float32Array(w * w) })).toThrow(ReliefError);
  });
});

describe('GLB writer', () => {
  it('writes a valid binary glTF with texture', () => {
    const mesh = buildReliefMesh(scene(), { resolution: 40 });
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
    const glb = writeGlb(mesh, { bytes: jpeg, mimeType: 'image/jpeg' }, { extras: { spin3d: { method: 'relief' } } });
    expect(isGlb(glb)).toBe(true);
    const dv = new DataView(glb.buffer);
    expect(dv.getUint32(8, true)).toBe(glb.byteLength);
    const jsonLen = dv.getUint32(12, true);
    expect(jsonLen % 4).toBe(0);
    const json = JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + jsonLen)));
    expect(json.asset.version).toBe('2.0');
    expect(json.asset.extras.spin3d.method).toBe('relief');
    expect(json.accessors[0].count).toBe(mesh.positions.length / 3);
    expect(json.accessors[3].count).toBe(mesh.indices.length);
    expect(json.images[0].mimeType).toBe('image/jpeg');
    const binLen = dv.getUint32(20 + jsonLen, true);
    expect(dv.getUint32(24 + jsonLen, true)).toBe(0x004e4942);
    expect(binLen).toBe(json.buffers[0].byteLength);
    for (const v of json.bufferViews) expect(v.byteOffset + v.byteLength).toBeLessThanOrEqual(binLen);
    // Image bytes land where the buffer view says.
    const img = json.bufferViews[json.images[0].bufferView];
    const binStart = 28 + jsonLen;
    expect(Array.from(glb.subarray(binStart + img.byteOffset, binStart + img.byteOffset + img.byteLength))).toEqual(Array.from(jpeg));
  });

  it('detects non-GLB data', () => {
    expect(isGlb(new TextEncoder().encode('<html>not a model</html>'))).toBe(false);
  });
});

describe('free Spaces', () => {
  it('builds calls with the image placeholder', () => {
    const t = space3DCall({ engine: 'trellis2', detail: 'standard' });
    expect(t.space).toBe('microsoft/TRELLIS.2');
    expect((t.args as Record<string, unknown>).image).toBe(IMAGE);
    expect((t.args as Record<string, unknown>).resolution).toBe('512');
    expect((space3DCall({ engine: 'trellis2', detail: 'high' }).args as Record<string, unknown>).resolution).toBe('1024');
    const sf = space3DCall({ engine: 'sf3d', detail: 'standard' });
    expect(Array.isArray(sf.args) && sf.args[0]).toBe(IMAGE);
    expect(sf.pick([{ url: 'a' }, { url: 'b.glb' }])?.url).toBe('b.glb');
    const hy = space3DCall({ engine: 'hunyuan3d2', detail: 'standard' });
    expect(hy.pick([{ url: 'white.glb' }, { url: 'textured.glb' }])?.url).toBe('textured.glb');
    expect(hy.pick([{ url: 'white.glb' }, null])?.url).toBe('white.glb');
  });

  it('builds the LTX-Video call and sizes', () => {
    const v = spaceVideoCall({ image: 'x', prompt: 'spin', width: 384, height: 704, seconds: 9, token: null });
    const a = v.args as Record<string, unknown>;
    expect(a.duration_ui).toBe(5);
    expect(a.mode).toBe('image-to-video');
    expect(v.pick([{ video: { url: 'v.mp4' }, subtitles: null }, 42])?.url).toBe('v.mp4');
    expect(videoSizeFor(9 / 16)).toEqual({ width: 384, height: 704 });
    expect(videoSizeFor(16 / 9)).toEqual({ width: 704, height: 384 });
    expect(videoSizeFor(1)).toEqual({ width: 512, height: 512 });
  });

  it('classifies Space errors honestly', () => {
    const q = classifySpaceError('You have exceeded your ZeroGPU quota (120s requested vs. -60s left). Try again in 0:05:00. Authenticate…', false);
    expect(q.code).toBe('quota');
    expect(q.message).toContain('0:05:00');
    expect(q.message).toContain('token');
    expect(classifySpaceError('You have exceeded your ZeroGPU runs limit.', true).message).toContain('your Hugging Face account');
    expect(classifySpaceError('Could not resolve app config', false).code).toBe('unavailable');
    expect(classifySpaceError('Space is sleeping', false).code).toBe('busy');
    expect(classifySpaceError('CUDA out of memory', false).code).toBe('failed');
  });

  it('validates Hugging Face tokens', () => {
    expect(isHfToken('hf_abcdefghijklmnopqrstuvwxyz12')).toBe(true);
    expect(isHfToken('sk-123')).toBe(false);
    expect(isHfToken('hf_short')).toBe(false);
  });
});

describe('GLB patching', () => {
  it('replaces the texture and patches materials without breaking buffers', () => {
    const mesh = buildReliefMesh(scene(), { resolution: 30 });
    const glb = writeGlb(mesh, { bytes: new Uint8Array([0xff, 0xd8, 1, 2, 3]), mimeType: 'image/jpeg' });
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 9, 9, 9, 9, 9, 9, 9]);
    const out = replaceGlbImage(glb, 0, { bytes: png, mimeType: 'image/png' }, (m) => {
      (m.pbrMetallicRoughness as Record<string, unknown>).metallicFactor = 0;
    });
    expect(isGlb(out)).toBe(true);
    const doc = readGlb(out);
    const view = doc.json.bufferViews![doc.json.images![0].bufferView!];
    expect(Array.from(doc.bin.subarray(view.byteOffset!, view.byteOffset! + view.byteLength))).toEqual(Array.from(png));
    expect(doc.json.images![0].mimeType).toBe('image/png');
    expect((doc.json.materials![0].pbrMetallicRoughness as Record<string, unknown>).metallicFactor).toBe(0);
    // Geometry survived: positions are byte-identical.
    const before = readGlb(glb);
    const pv0 = before.json.bufferViews![0];
    const pv1 = doc.json.bufferViews![0];
    expect(Array.from(doc.bin.subarray(pv1.byteOffset!, pv1.byteOffset! + pv1.byteLength))).toEqual(Array.from(before.bin.subarray(pv0.byteOffset!, pv0.byteOffset! + pv0.byteLength)));
  });
});
