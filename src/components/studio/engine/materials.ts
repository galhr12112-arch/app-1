import * as THREE from 'three';

import type { MaterialSettings } from '@/features/studio/types';

let weave: THREE.DataTexture | null = null;

/** Procedural woven-fabric bump map, generated once on the CPU (no image download). */
function weaveTexture(): THREE.DataTexture {
  if (weave) return weave;
  const size = 128;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const warp = (Math.floor(x / 4) + Math.floor(y / 16)) % 2 === 0;
      const v = warp ? 128 + 100 * Math.sin(((y % 16) / 16) * Math.PI) : 128 + 100 * Math.sin(((x % 16) / 16) * Math.PI);
      const i = (y * size + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = v;
      data[i + 3] = 255;
    }
  }
  weave = new THREE.DataTexture(data, size, size);
  weave.wrapS = weave.wrapT = THREE.RepeatWrapping;
  weave.repeat.set(6, 6);
  weave.needsUpdate = true;
  return weave;
}

export interface MaterialOptions {
  /** Real refraction (needs float render targets + quality allowing it); otherwise glass is approximated with opacity. */
  allowTransmission: boolean;
}

/** Writes scene material settings onto a MeshPhysicalMaterial in place (no shader rebuild unless features toggle). */
export function applyMaterialSettings(mat: THREE.MeshPhysicalMaterial, s: MaterialSettings, opts: MaterialOptions) {
  mat.color.set(s.color);
  mat.roughness = s.roughness;
  mat.metalness = s.metalness;
  mat.clearcoat = s.clearcoat;
  mat.clearcoatRoughness = 0.08 + s.roughness * 0.3;
  mat.sheen = s.sheen;
  mat.sheenRoughness = 0.6;
  mat.sheenColor.set(s.color).lerp(new THREE.Color('#ffffff'), 0.35);
  mat.ior = 1.5;

  const isFabric = s.preset === 'fabric' && s.sheen > 0;
  const bump = isFabric ? weaveTexture() : null;
  if (mat.bumpMap !== bump) {
    mat.bumpMap = bump;
    mat.bumpScale = 0.6;
    mat.needsUpdate = true;
  }

  if (s.transmission > 0 && opts.allowTransmission) {
    mat.transmission = s.transmission;
    mat.thickness = 0.6;
    mat.attenuationColor.set(s.color);
    mat.attenuationDistance = 2.5;
    mat.opacity = 1;
    setTransparent(mat, false);
  } else if (s.transmission > 0) {
    // Fallback glass: alpha-blended with strong reflections.
    mat.transmission = 0;
    mat.opacity = 1 - s.transmission * 0.72;
    setTransparent(mat, true);
  } else {
    mat.transmission = 0;
    mat.opacity = 1;
    setTransparent(mat, false);
  }
}

function setTransparent(mat: THREE.Material, transparent: boolean) {
  if (mat.transparent === transparent) return;
  mat.transparent = transparent;
  mat.depthWrite = !transparent;
  mat.needsUpdate = true;
}

export function prepareLabelTexture(texture: THREE.Texture, repeatX = 1): THREE.Texture {
  const t = repeatX === 1 ? texture : texture.clone();
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (repeatX !== 1) {
    t.wrapS = THREE.RepeatWrapping;
    t.repeat.set(repeatX, 1);
    t.needsUpdate = true;
  }
  return t;
}

export function imageAspect(texture: THREE.Texture | null): number {
  const img = texture?.image as { width?: number; height?: number } | undefined;
  return img?.width && img?.height ? img.width / img.height : 0.8;
}
