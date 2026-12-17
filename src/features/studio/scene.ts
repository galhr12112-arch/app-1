import { CAMERA_ANGLES, LIGHTING_PRESETS, MATERIAL_PRESETS } from './presets';
import type {
  AnimationSettings,
  CameraView,
  Easing,
  Keyframe,
  LightingPreset,
  MaterialPreset,
  ProductForm,
  SceneDocument,
} from './types';

export const VIEW_LIMITS = {
  polar: [12, 100] as const,
  distance: [1.2, 12] as const,
  fov: [18, 70] as const,
  target: 3,
};
export const DURATION_LIMITS = [2, 30] as const;
export const SPEED_LIMITS = [-180, 180] as const;
export const MAX_KEYFRAMES = 24;

const FORMS: ProductForm[] = ['card', 'box', 'bottle', 'can', 'sphere', 'model'];
const MATERIALS = Object.keys(MATERIAL_PRESETS) as MaterialPreset[];
const LIGHTS = Object.keys(LIGHTING_PRESETS) as LightingPreset[];
const EASINGS: Easing[] = ['linear', 'easeInOut', 'smooth'];

export const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

export function createDefaultScene(options: { hasPhoto: boolean; autoRotate?: boolean }): SceneDocument {
  return {
    version: 1,
    product: { form: options.hasPhoto ? 'card' : 'bottle', usePhoto: true, model: null },
    material: { preset: 'glossy', ...MATERIAL_PRESETS.glossy.settings },
    lighting: { preset: 'softbox', shadows: true, ...LIGHTING_PRESETS.softbox.settings, backgroundTop: LIGHTING_PRESETS.softbox.settings.background },
    camera: { view: { ...CAMERA_ANGLES.hero.view, target: [...CAMERA_ANGLES.hero.view.target] }, dof: { enabled: false, focus: 4.4, blur: 0.3 } },
    animation: { autoRotate: options.autoRotate ?? true, rotationSpeed: 25, duration: 8, loop: true, easing: 'smooth', keyframes: [] },
  };
}

// ---------------------------------------------------------------------------
// Validation: tolerate partial/old/malformed documents, never crash the studio.
// ---------------------------------------------------------------------------
type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown, fallback: number, min: number, max: number) =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(v, min, max) : fallback;
const bool = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : fallback);
const oneOf = <T extends string>(v: unknown, options: readonly T[], fallback: T): T =>
  typeof v === 'string' && (options as readonly string[]).includes(v) ? (v as T) : fallback;
const color = (v: unknown, fallback: string) => (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v.toUpperCase() : fallback);

export function parseView(raw: unknown, fallback: CameraView): CameraView {
  const o = isObj(raw) ? raw : {};
  const t = Array.isArray(o.target) && o.target.length === 3 ? o.target : fallback.target;
  return {
    azimuth: num(o.azimuth, fallback.azimuth, -100000, 100000),
    polar: num(o.polar, fallback.polar, VIEW_LIMITS.polar[0], VIEW_LIMITS.polar[1]),
    distance: num(o.distance, fallback.distance, VIEW_LIMITS.distance[0], VIEW_LIMITS.distance[1]),
    target: [0, 1, 2].map((i) => num(t[i], fallback.target[i], -VIEW_LIMITS.target, VIEW_LIMITS.target)) as [number, number, number],
    fov: num(o.fov, fallback.fov, VIEW_LIMITS.fov[0], VIEW_LIMITS.fov[1]),
  };
}

function parseKeyframes(raw: unknown, duration: number, fallbackView: CameraView): Keyframe[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(isObj)
    .slice(0, MAX_KEYFRAMES)
    .map((k, i) => ({
      id: typeof k.id === 'string' && k.id ? k.id : `kf-${i}`,
      time: num(k.time, 0, 0, duration),
      camera: parseView(k.camera, fallbackView),
      productYaw: num(k.productYaw, 0, -100000, 100000),
    }))
    .sort((a, b) => a.time - b.time);
}

export function parseScene(raw: unknown, options: { hasPhoto: boolean; autoRotate?: boolean }): SceneDocument {
  const d = createDefaultScene(options);
  if (!isObj(raw) || raw.version !== 1) return d;
  const p = isObj(raw.product) ? raw.product : {};
  const m = isObj(raw.material) ? raw.material : {};
  const l = isObj(raw.lighting) ? raw.lighting : {};
  const c = isObj(raw.camera) ? raw.camera : {};
  const dof = isObj(c.dof) ? c.dof : {};
  const a = isObj(raw.animation) ? raw.animation : {};
  const duration = num(a.duration, d.animation.duration, DURATION_LIMITS[0], DURATION_LIMITS[1]);
  const view = parseView(c.view, d.camera.view);
  const animation: AnimationSettings = {
    autoRotate: bool(a.autoRotate, d.animation.autoRotate),
    rotationSpeed: num(a.rotationSpeed, d.animation.rotationSpeed, SPEED_LIMITS[0], SPEED_LIMITS[1]),
    duration,
    loop: bool(a.loop, d.animation.loop),
    easing: oneOf(a.easing, EASINGS, d.animation.easing),
    keyframes: parseKeyframes(a.keyframes, duration, view),
  };
  const pm = isObj(p.model) ? p.model : null;
  const model =
    pm && typeof pm.assetId === 'string' && /^[\w-]{1,80}$/.test(pm.assetId)
      ? {
          assetId: pm.assetId,
          materialMode: oneOf(pm.materialMode, ['original', 'studio'] as const, 'original'),
          scale: num(pm.scale, 1, 0.4, 2.5),
          yaw: num(pm.yaw, 0, -180, 180),
          lift: num(pm.lift, 0, -0.5, 0.8),
        }
      : null;
  let form = oneOf(p.form, FORMS, d.product.form);
  if (form === 'model' && !model) form = d.product.form;
  const background = color(l.background, d.lighting.background);
  return {
    version: 1,
    product: { form, usePhoto: bool(p.usePhoto, d.product.usePhoto), model },
    material: {
      preset: oneOf(m.preset, MATERIALS, d.material.preset),
      color: color(m.color, d.material.color),
      roughness: num(m.roughness, d.material.roughness, 0, 1),
      metalness: num(m.metalness, d.material.metalness, 0, 1),
      clearcoat: num(m.clearcoat, d.material.clearcoat, 0, 1),
      transmission: num(m.transmission, d.material.transmission, 0, 1),
      sheen: num(m.sheen, d.material.sheen, 0, 1),
    },
    lighting: {
      preset: oneOf(l.preset, LIGHTS, d.lighting.preset),
      keyIntensity: num(l.keyIntensity, d.lighting.keyIntensity, 0, 6),
      keyAzimuth: num(l.keyAzimuth, d.lighting.keyAzimuth, -180, 180),
      keyElevation: num(l.keyElevation, d.lighting.keyElevation, 5, 85),
      keyColor: color(l.keyColor, d.lighting.keyColor),
      fillIntensity: num(l.fillIntensity, d.lighting.fillIntensity, 0, 3),
      rimIntensity: num(l.rimIntensity, d.lighting.rimIntensity, 0, 8),
      rimColor: color(l.rimColor, d.lighting.rimColor),
      environment: bool(l.environment, d.lighting.environment),
      environmentIntensity: num(l.environmentIntensity, d.lighting.environmentIntensity, 0, 2),
      exposure: num(l.exposure, d.lighting.exposure, 0.3, 2),
      shadows: bool(l.shadows, d.lighting.shadows),
      shadowOpacity: num(l.shadowOpacity, d.lighting.shadowOpacity, 0, 1),
      background,
      backgroundTop: color(l.backgroundTop, background),
    },
    camera: {
      view,
      dof: {
        enabled: bool(dof.enabled, d.camera.dof.enabled),
        focus: num(dof.focus, d.camera.dof.focus, 0.5, 12),
        blur: num(dof.blur, d.camera.dof.blur, 0, 1),
      },
    },
    animation,
  };
}

export function applyMaterialPreset(doc: SceneDocument, preset: MaterialPreset): SceneDocument {
  return { ...doc, material: { preset, ...MATERIAL_PRESETS[preset].settings } };
}

export function applyLightingPreset(doc: SceneDocument, preset: LightingPreset): SceneDocument {
  const s = LIGHTING_PRESETS[preset].settings;
  return { ...doc, lighting: { preset, shadows: doc.lighting.shadows, ...s, backgroundTop: s.background } };
}

/** Switches the product to an imported / generated model, keeping placement if it is the same asset. */
export function applyModelAsset(doc: SceneDocument, assetId: string): SceneDocument {
  const prev = doc.product.model;
  const model = prev && prev.assetId === assetId ? prev : { assetId, materialMode: 'original' as const, scale: 1, yaw: 0, lift: 0 };
  return { ...doc, product: { ...doc.product, form: 'model', model } };
}

/** Structural (key-order independent) equality for JSON-like values. */
export function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  const ra = a as Record<string, unknown>;
  const rb = b as Record<string, unknown>;
  return ka.every((k) => Object.prototype.hasOwnProperty.call(rb, k) && deepEqual(ra[k], rb[k]));
}

/** Comparison used for "unsaved changes". */
export function sameScene(a: SceneDocument, b: SceneDocument): boolean {
  return deepEqual(a, b);
}
