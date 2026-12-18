/** Minimal binary glTF 2.0 (GLB) writer for a single textured triangle mesh. */

export interface GlbMesh {
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  indices: Uint32Array;
}

export interface GlbTexture {
  bytes: Uint8Array;
  mimeType: 'image/jpeg' | 'image/png';
}

export interface GlbOptions {
  roughness?: number;
  metalness?: number;
  /** Written to asset.generator. */
  generator?: string;
  /** Free-form extras on the asset (e.g. how the model was made). */
  extras?: Record<string, unknown>;
}

const align4 = (n: number) => (n + 3) & ~3;

function minMax(a: Float32Array, comps: number) {
  const min = new Array<number>(comps).fill(Infinity);
  const max = new Array<number>(comps).fill(-Infinity);
  for (let i = 0; i < a.length; i += comps) {
    for (let c = 0; c < comps; c++) {
      const v = a[i + c];
      if (v < min[c]) min[c] = v;
      if (v > max[c]) max[c] = v;
    }
  }
  return { min, max };
}

export function writeGlb(mesh: GlbMesh, texture: GlbTexture | null, options: GlbOptions = {}): Uint8Array {
  const count = mesh.positions.length / 3;
  const parts: Uint8Array[] = [];
  const views: { buffer: 0; byteOffset: number; byteLength: number; target?: number }[] = [];
  let offset = 0;
  const push = (bytes: Uint8Array, target?: number) => {
    const view = { buffer: 0 as const, byteOffset: offset, byteLength: bytes.byteLength, ...(target ? { target } : {}) };
    views.push(view);
    parts.push(bytes);
    const padded = align4(bytes.byteLength);
    if (padded > bytes.byteLength) parts.push(new Uint8Array(padded - bytes.byteLength));
    offset += padded;
    return views.length - 1;
  };
  const u8 = (a: ArrayBufferView) => new Uint8Array(a.buffer, a.byteOffset, a.byteLength);

  const ARRAY_BUFFER = 34962;
  const ELEMENT_ARRAY_BUFFER = 34963;
  const pos = push(u8(mesh.positions), ARRAY_BUFFER);
  const nor = push(u8(mesh.normals), ARRAY_BUFFER);
  const uv = push(u8(mesh.uvs), ARRAY_BUFFER);
  const idx = push(u8(mesh.indices), ELEMENT_ARRAY_BUFFER);
  const img = texture ? push(texture.bytes) : -1;

  const { min, max } = minMax(mesh.positions, 3);
  const FLOAT = 5126;
  const UINT = 5125;
  const json = {
    asset: { version: '2.0', generator: options.generator ?? 'SPIN3D', ...(options.extras ? { extras: options.extras } : {}) },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0, name: 'Product' }],
    meshes: [{ name: 'Product', primitives: [{ attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2 }, indices: 3, material: 0, mode: 4 }] }],
    materials: [
      {
        name: 'Product',
        pbrMetallicRoughness: {
          baseColorFactor: [1, 1, 1, 1],
          metallicFactor: options.metalness ?? 0,
          roughnessFactor: options.roughness ?? 0.55,
          ...(texture ? { baseColorTexture: { index: 0 } } : {}),
        },
      },
    ],
    ...(texture
      ? {
          textures: [{ source: 0, sampler: 0 }],
          samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 33071, wrapT: 33071 }],
          images: [{ bufferView: img, mimeType: texture.mimeType }],
        }
      : {}),
    accessors: [
      { bufferView: pos, componentType: FLOAT, count, type: 'VEC3', min, max },
      { bufferView: nor, componentType: FLOAT, count, type: 'VEC3' },
      { bufferView: uv, componentType: FLOAT, count, type: 'VEC2' },
      { bufferView: idx, componentType: UINT, count: mesh.indices.length, type: 'SCALAR' },
    ],
    bufferViews: views,
    buffers: [{ byteLength: offset }],
  };

  let jsonBytes = new TextEncoder().encode(JSON.stringify(json));
  const jsonLen = align4(jsonBytes.byteLength);
  if (jsonLen > jsonBytes.byteLength) {
    const padded = new Uint8Array(jsonLen).fill(0x20);
    padded.set(jsonBytes);
    jsonBytes = padded;
  }
  const total = 12 + 8 + jsonLen + 8 + offset;
  const out = new Uint8Array(total);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true); // 'glTF'
  dv.setUint32(4, 2, true);
  dv.setUint32(8, total, true);
  dv.setUint32(12, jsonLen, true);
  dv.setUint32(16, 0x4e4f534a, true); // 'JSON'
  out.set(jsonBytes, 20);
  let p = 20 + jsonLen;
  dv.setUint32(p, offset, true);
  dv.setUint32(p + 4, 0x004e4942, true); // 'BIN\0'
  p += 8;
  for (const part of parts) {
    out.set(part, p);
    p += part.byteLength;
  }
  return out;
}

/** True when the bytes start with a binary glTF header whose length matches. */
export function isGlb(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 20) return false;
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return dv.getUint32(0, true) === 0x46546c67 && dv.getUint32(4, true) === 2 && dv.getUint32(8, true) <= bytes.byteLength;
}

export interface GlbDocument {
  json: Record<string, unknown> & {
    bufferViews?: { buffer: number; byteOffset?: number; byteLength: number; byteStride?: number; target?: number }[];
    buffers?: { byteLength: number; uri?: string }[];
    images?: { bufferView?: number; mimeType?: string; uri?: string }[];
    materials?: Record<string, unknown>[];
  };
  bin: Uint8Array;
}

/** Splits a GLB into its JSON and binary chunks. */
export function readGlb(bytes: Uint8Array): GlbDocument {
  if (!isGlb(bytes)) throw new Error('Not a binary glTF file.');
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const jsonLen = dv.getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + jsonLen)));
  let bin: Uint8Array = new Uint8Array(0);
  const binHeader = 20 + jsonLen;
  if (binHeader + 8 <= bytes.byteLength && dv.getUint32(binHeader + 4, true) === 0x004e4942) {
    const binLen = dv.getUint32(binHeader, true);
    bin = bytes.subarray(binHeader + 8, binHeader + 8 + binLen);
  }
  return { json, bin };
}

/** Writes a GLB from JSON and a binary chunk (buffer 0). */
export function writeGlbDocument(doc: GlbDocument): Uint8Array {
  let jsonBytes = new TextEncoder().encode(JSON.stringify(doc.json));
  const jsonLen = align4(jsonBytes.byteLength);
  if (jsonLen > jsonBytes.byteLength) {
    const padded = new Uint8Array(jsonLen).fill(0x20);
    padded.set(jsonBytes);
    jsonBytes = padded;
  }
  const binLen = align4(doc.bin.byteLength);
  const total = 12 + 8 + jsonLen + (binLen ? 8 + binLen : 0);
  const out = new Uint8Array(total);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true);
  dv.setUint32(4, 2, true);
  dv.setUint32(8, total, true);
  dv.setUint32(12, jsonLen, true);
  dv.setUint32(16, 0x4e4f534a, true);
  out.set(jsonBytes, 20);
  if (binLen) {
    const p = 20 + jsonLen;
    dv.setUint32(p, binLen, true);
    dv.setUint32(p + 4, 0x004e4942, true);
    out.set(doc.bin, p + 8);
  }
  return out;
}

/**
 * Replaces one embedded image (and optionally patches materials) by rebuilding buffer 0 with
 * every buffer view copied over, so accessors and other images stay valid.
 */
export function replaceGlbImage(
  bytes: Uint8Array,
  imageIndex: number,
  image: { bytes: Uint8Array; mimeType: 'image/jpeg' | 'image/png' },
  patchMaterial?: (material: Record<string, unknown>, index: number) => void,
): Uint8Array {
  const doc = readGlb(bytes);
  const views = doc.json.bufferViews ?? [];
  const img = doc.json.images?.[imageIndex];
  if (!img || img.bufferView === undefined) throw new Error('The model has no embedded image to replace.');
  const parts: Uint8Array[] = [];
  let offset = 0;
  const newViews = views.map((v, i) => {
    const data = i === img.bufferView ? image.bytes : doc.bin.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength);
    const view = { ...v, byteOffset: offset, byteLength: data.byteLength };
    parts.push(data);
    const padded = align4(data.byteLength);
    if (padded > data.byteLength) parts.push(new Uint8Array(padded - data.byteLength));
    offset += padded;
    return view;
  });
  const bin = new Uint8Array(offset);
  let p = 0;
  for (const part of parts) {
    bin.set(part, p);
    p += part.byteLength;
  }
  img.mimeType = image.mimeType;
  doc.json.bufferViews = newViews;
  doc.json.buffers = [{ byteLength: offset }];
  doc.json.materials?.forEach((m, i) => patchMaterial?.(m, i));
  return writeGlbDocument({ json: doc.json, bin });
}
