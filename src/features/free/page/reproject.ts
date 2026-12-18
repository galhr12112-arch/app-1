/**
 * Sharpens a generated 3D model's front with the original photo.
 *
 * Image-to-3D models (TRELLIS) rebuild the texture at a few hundred pixels, so labels and logos
 * come out blurred. The model's front view matches the photo, so every surface point that faces
 * the camera and is visible from the front can take its colour straight from the full-resolution
 * photo. Surfaces facing away keep the model's own (generated) texture, with a soft blend in
 * between. Runs in the free-AI page (WebGL); nothing leaves the device.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

import { replaceGlbImage } from '../glb';
import { backdropMask, maskBounds } from '../relief';

export interface ReprojectResult {
  glb: Uint8Array;
  /** Overlap of the model's front silhouette and the photo's product outline, 0..1. */
  iou: number;
  applied: boolean;
  reason?: string;
}

const MAX_TEX = 2048;

const BAKE_VERTEX = /* glsl */ `
uniform mat4 modelMatrixFixed;
uniform mat3 normalMatrixFixed;
varying vec3 vPos;
varying vec3 vNormal;
varying vec2 vUv;
void main() {
  vUv = uv;
  vPos = (modelMatrixFixed * vec4(position, 1.0)).xyz;
  vNormal = normalize(normalMatrixFixed * normal);
  // Rasterise in texture space: one fragment per texel of the model's texture.
  gl_Position = vec4(uv * 2.0 - 1.0, 0.0, 1.0);
}`;

const BAKE_FRAGMENT = /* glsl */ `
#include <packing>
uniform sampler2D original;
uniform sampler2D photo;
uniform sampler2D photoMask;
uniform sampler2D frontDepth;
uniform vec3 boxMin;
uniform vec3 boxSize;
uniform vec4 photoRect; // x, y, w, h in photo uv (y down)
varying vec3 vPos;
varying vec3 vNormal;
varying vec2 vUv;
void main() {
  vec4 base = texture2D(original, vUv);
  vec2 ndc = (vPos.xy - boxMin.xy) / boxSize.xy;          // 0..1 across the front view
  float depthHere = (boxMin.z + boxSize.z - vPos.z) / boxSize.z; // 0 = nearest to the front camera
  float visibleDepth = unpackRGBAToDepth(texture2D(frontDepth, ndc));
  float visible = step(depthHere, visibleDepth + 0.015);
  float facing = smoothstep(0.3, 0.75, normalize(vNormal).z);
  vec2 puv = vec2(photoRect.x + ndc.x * photoRect.z, photoRect.y + (1.0 - ndc.y) * photoRect.w);
  float inMask = texture2D(photoMask, puv).r;
  float w = visible * facing * smoothstep(0.5, 1.0, inMask);
  vec3 photoColor = texture2D(photo, puv).rgb;
  gl_FragColor = vec4(mix(base.rgb, photoColor, w), 1.0);
}`;

function imageCanvas(src: CanvasImageSource, w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  c.getContext('2d')!.drawImage(src, 0, 0, w, h);
  return c;
}

export async function reprojectPhoto(glbBytes: Uint8Array, photo: Blob): Promise<ReprojectResult> {
  const gltf = await new GLTFLoader().parseAsync(glbBytes.slice().buffer as ArrayBuffer, '');
  gltf.scene.updateMatrixWorld(true);
  const meshes: THREE.Mesh[] = [];
  gltf.scene.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
  });
  const textured = meshes.filter((m) => (m.material as THREE.MeshStandardMaterial).map);
  if (textured.length !== 1) return { glb: glbBytes, iou: 0, applied: false, reason: 'The model does not have exactly one textured mesh.' };
  const mesh = textured[0];
  // Some generators (TRELLIS) ship no vertex normals; the bake needs them to know what faces the camera.
  if (!mesh.geometry.attributes.normal) mesh.geometry.computeVertexNormals();
  const originalMap = (mesh.material as THREE.MeshStandardMaterial).map!;
  const texImage = originalMap.image as { width: number; height: number };

  // Photo and its product outline (plain backdrops only).
  const bmp = await createImageBitmap(photo);
  const analysisScale = Math.min(1, 768 / Math.max(bmp.width, bmp.height));
  const aw = Math.max(1, Math.round(bmp.width * analysisScale));
  const ah = Math.max(1, Math.round(bmp.height * analysisScale));
  const small = imageCanvas(bmp, aw, ah);
  const rgba = small.getContext('2d')!.getImageData(0, 0, aw, ah).data;
  const mask = backdropMask(rgba, aw, ah);
  if (!mask) {
    bmp.close();
    return { glb: glbBytes, iou: 0, applied: false, reason: 'The photo has no plain backdrop, so the front could not be aligned.' };
  }
  const b = maskBounds(mask, aw, ah)!;
  const rect = { x: b.minX / aw, y: b.minY / ah, w: (b.maxX - b.minX + 1) / aw, h: (b.maxY - b.minY + 1) / ah };

  // Front (+z) orthographic view fitted to the model's bounds.
  const box = new THREE.Box3().setFromObject(mesh);
  const size = box.getSize(new THREE.Vector3());
  const cam = new THREE.OrthographicCamera(box.min.x, box.max.x, box.max.y, box.min.y, 0, size.z);
  cam.position.set(0, 0, box.max.z);
  cam.lookAt(0, 0, box.max.z - 1);
  cam.updateMatrixWorld(true);

  const renderer = new THREE.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true });
  try {
    renderer.setPixelRatio(1);
    const scene = new THREE.Scene();
    const proxy = new THREE.Mesh<THREE.BufferGeometry, THREE.Material>(mesh.geometry, new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide }));
    proxy.matrixAutoUpdate = false;
    proxy.matrix.copy(mesh.matrixWorld);
    scene.add(proxy);

    // 1. Silhouette check: does the model's front outline match the photo's?
    const sw = 256;
    const sh = Math.max(16, Math.round((sw * size.y) / Math.max(1e-6, size.x)));
    const silRT = new THREE.WebGLRenderTarget(sw, sh);
    const depthMaterial = proxy.material;
    const flat = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide });
    proxy.material = flat;
    renderer.setRenderTarget(silRT);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderer.render(scene, cam);
    proxy.material = depthMaterial;
    flat.dispose();
    const sil = new Uint8Array(sw * sh * 4);
    renderer.readRenderTargetPixels(silRT, 0, 0, sw, sh, sil);
    // Search a small range of scales and offsets for the best overlap: the model's framing can
    // differ slightly from the photo's (perspective, padding).
    const bw = b.maxX - b.minX + 1;
    const bh = b.maxY - b.minY + 1;
    const overlap = (scale: number, ox: number, oy: number) => {
      let inter = 0;
      let union = 0;
      const rw = bw * scale;
      const rh = bh * scale;
      const x0 = b.minX + (bw - rw) / 2 + ox * bw;
      const y0 = b.minY + (bh - rh) / 2 + oy * bh;
      for (let y = 0; y < sh; y += 2) {
        for (let x = 0; x < sw; x += 2) {
          const model = sil[((sh - 1 - y) * sw + x) * 4] > 127; // RT rows are bottom-up
          const mx = Math.floor(x0 + ((x + 0.5) / sw) * rw);
          const my = Math.floor(y0 + ((y + 0.5) / sh) * rh);
          const ph = mx >= 0 && my >= 0 && mx < aw && my < ah && mask[my * aw + mx] > 0.5;
          if (model && ph) inter++;
          if (model || ph) union++;
        }
      }
      return union ? inter / union : 0;
    };
    let best = { iou: overlap(1, 0, 0), scale: 1, ox: 0, oy: 0 };
    for (const scale of [0.94, 0.97, 1, 1.03, 1.06]) {
      for (const ox of [-0.03, -0.015, 0, 0.015, 0.03]) {
        for (const oy of [-0.03, -0.015, 0, 0.015, 0.03]) {
          const v = overlap(scale, ox, oy);
          if (v > best.iou) best = { iou: v, scale, ox, oy };
        }
      }
    }
    const iou = best.iou;
    {
      const rw = bw * best.scale;
      const rh = bh * best.scale;
      rect.x = (b.minX + (bw - rw) / 2 + best.ox * bw) / aw;
      rect.y = (b.minY + (bh - rh) / 2 + best.oy * bh) / ah;
      rect.w = rw / aw;
      rect.h = rh / ah;
    }
    silRT.dispose();
    if (iou < 0.82) {
      bmp.close();
      return { glb: glbBytes, iou, applied: false, reason: `The model's front does not line up with the photo closely enough (${Math.round(iou * 100)}% overlap).` };
    }

    // 2. Front depth for visibility.
    const depthRT = new THREE.WebGLRenderTarget(1024, Math.max(16, Math.round((1024 * size.y) / Math.max(1e-6, size.x))));
    renderer.setRenderTarget(depthRT);
    renderer.setClearColor(0xffffff, 1);
    renderer.clear();
    renderer.render(scene, cam);

    // 3. Bake in texture space.
    const tw = Math.min(MAX_TEX, Math.max(texImage.width * 2, 1024));
    const th = Math.min(MAX_TEX, Math.max(texImage.height * 2, 1024));
    const photoScale = Math.min(1, 4096 / Math.max(bmp.width, bmp.height));
    const photoTex = new THREE.CanvasTexture(imageCanvas(bmp, Math.round(bmp.width * photoScale), Math.round(bmp.height * photoScale)));
    bmp.close();
    const maskCanvas = document.createElement('canvas');
    maskCanvas.width = aw;
    maskCanvas.height = ah;
    const md = new ImageData(aw, ah);
    for (let i = 0; i < aw * ah; i++) md.data.set([mask[i] * 255, 0, 0, 255], i * 4);
    maskCanvas.getContext('2d')!.putImageData(md, 0, 0);
    const maskTex = new THREE.CanvasTexture(maskCanvas);
    for (const t of [photoTex, maskTex, originalMap]) {
      t.colorSpace = THREE.NoColorSpace;
      t.needsUpdate = true;
    }
    photoTex.flipY = false;
    maskTex.flipY = false;
    photoTex.minFilter = THREE.LinearMipmapLinearFilter;
    photoTex.generateMipmaps = true;

    const bakeRT = new THREE.WebGLRenderTarget(tw, th);
    const bakeScene = new THREE.Scene();
    // Texels outside every UV island keep the original texture.
    const copy = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      new THREE.ShaderMaterial({
        uniforms: { map: { value: originalMap } },
        vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
        fragmentShader: 'uniform sampler2D map; varying vec2 vUv; void main(){ gl_FragColor = texture2D(map, vUv); }',
        depthTest: false,
        depthWrite: false,
      }),
    );
    copy.frustumCulled = false;
    copy.renderOrder = -1;
    const normalMatrix = new THREE.Matrix3().getNormalMatrix(mesh.matrixWorld);
    const bake = new THREE.Mesh(
      mesh.geometry,
      new THREE.ShaderMaterial({
        uniforms: {
          original: { value: originalMap },
          photo: { value: photoTex },
          photoMask: { value: maskTex },
          frontDepth: { value: depthRT.texture },
          boxMin: { value: box.min.clone() },
          boxSize: { value: size.clone() },
          photoRect: { value: new THREE.Vector4(rect.x, rect.y, rect.w, rect.h) },
          modelMatrixFixed: { value: mesh.matrixWorld.clone() },
          normalMatrixFixed: { value: normalMatrix },
        },
        vertexShader: BAKE_VERTEX,
        fragmentShader: BAKE_FRAGMENT,
        side: THREE.DoubleSide,
        depthTest: false,
        depthWrite: false,
      }),
    );
    bake.frustumCulled = false;
    bakeScene.add(copy, bake);
    renderer.setRenderTarget(bakeRT);
    renderer.render(bakeScene, cam);
    const px = new Uint8Array(tw * th * 4);
    renderer.readRenderTargetPixels(bakeRT, 0, 0, tw, th, px);
    renderer.setRenderTarget(null);
    depthRT.dispose();
    bakeRT.dispose();
    photoTex.dispose();
    maskTex.dispose();

    // RT row 0 holds uv.y = 0, which is the first row of a glTF texture (flipY = false).
    const out = document.createElement('canvas');
    out.width = tw;
    out.height = th;
    out.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(px.buffer), tw, th), 0, 0);
    const jpeg = await new Promise<Blob>((res, rej) => out.toBlob((bl) => (bl ? res(bl) : rej(new Error('encode'))), 'image/jpeg', 0.92));
    const imageIndex = 0;
    const glb = replaceGlbImage(glbBytes, imageIndex, { bytes: new Uint8Array(await jpeg.arrayBuffer()), mimeType: 'image/jpeg' }, (m) => {
      const pbr = (m.pbrMetallicRoughness ?? {}) as Record<string, unknown>;
      // glTF defaults metallic to 1 when it is missing, which turns product plastics into chrome.
      if (pbr.metallicFactor === undefined) pbr.metallicFactor = 0;
      if (typeof pbr.roughnessFactor !== 'number' || pbr.roughnessFactor > 0.9) pbr.roughnessFactor = 0.55;
      m.pbrMetallicRoughness = pbr;
    });
    return { glb, iou, applied: true };
  } finally {
    renderer.dispose();
  }
}
