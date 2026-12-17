import { LIGHTING_PRESETS, MATERIAL_PRESETS } from './presets';
import { buildCinematicMove, type CinematicMove } from './timeline';
import type { LightingPreset, LightingSettings, MaterialPreset, MaterialSettings, SceneDocument } from './types';

/**
 * Advertising looks. Each preset sets real render parameters — lights, backdrop gradient,
 * exposure, shadows, material, lens / depth of field, camera move and pacing — plus the
 * motion prompt used when generating an AI video from the shot.
 */
export type CreativePresetKey = 'luxury' | 'fashion' | 'minimal' | 'cinematicDark' | 'futuristic' | 'beauty' | 'tech';

export interface CreativePreset {
  key: CreativePresetKey;
  label: string;
  tagline: string;
  /** Swatch colours for the picker. */
  swatch: [string, string];
  lighting: { base: LightingPreset; overrides: Partial<Omit<LightingSettings, 'preset'>> };
  material: { base: MaterialPreset; overrides?: Partial<Omit<MaterialSettings, 'preset'>> };
  lens: { fov: number; dof: { enabled: boolean; focus: number; blur: number } };
  motion: { move: CinematicMove; duration: number; rotationSpeed: number };
  /** Prompt for AI image-to-video from a frame of this look. */
  videoPrompt: string;
}

export const CREATIVE_PRESETS: CreativePreset[] = [
  {
    key: 'luxury',
    label: 'Luxury Product',
    tagline: 'Warm gold rim, deep shadows, slow reveal',
    swatch: ['#1A120B', '#C9A35B'],
    lighting: {
      base: 'golden',
      overrides: { keyIntensity: 3.4, keyColor: '#FFE2B0', rimIntensity: 5, rimColor: '#FFB65C', fillIntensity: 0.35, background: '#0D0906', backgroundTop: '#3A2A18', exposure: 1.05, environmentIntensity: 0.9, shadowOpacity: 0.7, shadows: true },
    },
    material: { base: 'glossy', overrides: { color: '#1C1A17', clearcoat: 1, roughness: 0.08, metalness: 0.3 } },
    lens: { fov: 30, dof: { enabled: true, focus: 4.4, blur: 0.35 } },
    motion: { move: 'reveal', duration: 8, rotationSpeed: 12 },
    videoPrompt: 'Luxury commercial: slow elegant camera glide around the product, warm golden rim light, subtle reflections, dark rich background, premium and refined, no text',
  },
  {
    key: 'fashion',
    label: 'Fashion Commercial',
    tagline: 'Bold editorial light on a colour wash',
    swatch: ['#E85BB4', '#FFB3C7'],
    lighting: {
      base: 'highkey',
      overrides: { keyIntensity: 3.2, keyAzimuth: -40, keyElevation: 35, keyColor: '#FFF6F0', rimIntensity: 3.5, rimColor: '#FFB3D9', fillIntensity: 1.1, background: '#F2B8CF', backgroundTop: '#FBE3EC', exposure: 1.05, shadowOpacity: 0.45, shadows: true },
    },
    material: { base: 'plastic', overrides: { color: '#E85BB4', roughness: 0.3, clearcoat: 0.6 } },
    lens: { fov: 38, dof: { enabled: false, focus: 4, blur: 0.2 } },
    motion: { move: 'orbit', duration: 6, rotationSpeed: 40 },
    videoPrompt: 'Fashion commercial: energetic camera orbit, bold editorial lighting, pastel colour backdrop, crisp shadows, stylish and confident, no text',
  },
  {
    key: 'minimal',
    label: 'Minimal Studio',
    tagline: 'Soft daylight, seamless white sweep',
    swatch: ['#E9EAEE', '#FFFFFF'],
    lighting: {
      base: 'highkey',
      overrides: { keyIntensity: 2.2, keyColor: '#FFFFFF', fillIntensity: 1.2, rimIntensity: 1.2, background: '#E4E5E9', backgroundTop: '#FAFAFB', exposure: 1.1, shadowOpacity: 0.28, environmentIntensity: 1.3, shadows: true },
    },
    material: { base: 'matte', overrides: { color: '#EDE7DD' } },
    lens: { fov: 35, dof: { enabled: false, focus: 4.4, blur: 0.2 } },
    motion: { move: 'orbit', duration: 10, rotationSpeed: 20 },
    videoPrompt: 'Minimal studio product shot: smooth slow turntable rotation, soft diffused daylight, seamless white background, clean and calm, no text',
  },
  {
    key: 'cinematicDark',
    label: 'Cinematic Dark',
    tagline: 'Hard side light, haze-black, push-in',
    swatch: ['#000000', '#3B4250'],
    lighting: {
      base: 'noir',
      overrides: { keyIntensity: 5, keyAzimuth: 95, keyElevation: 28, rimIntensity: 7, rimColor: '#9FB4FF', fillIntensity: 0.05, background: '#020203', backgroundTop: '#14171F', exposure: 0.95, shadowOpacity: 0.85, shadows: true },
    },
    material: { base: 'metal', overrides: { color: '#B8BDC7', roughness: 0.28 } },
    lens: { fov: 28, dof: { enabled: true, focus: 4.6, blur: 0.4 } },
    motion: { move: 'pushIn', duration: 8, rotationSpeed: 8 },
    videoPrompt: 'Cinematic dark trailer shot: slow dolly push-in on the product, hard side light cutting through darkness, cool blue rim light, moody and dramatic, no text',
  },
  {
    key: 'futuristic',
    label: 'Futuristic Product',
    tagline: 'Neon cyan and violet rims, crane move',
    swatch: ['#0A1220', '#3FD8F2'],
    lighting: {
      base: 'cool',
      overrides: { keyIntensity: 2.6, keyColor: '#BFEFFF', rimIntensity: 7, rimColor: '#8B6CFF', fillIntensity: 0.5, background: '#05070F', backgroundTop: '#0F2A3D', exposure: 1.1, environmentIntensity: 1.2, shadowOpacity: 0.6, shadows: true },
    },
    material: { base: 'metal', overrides: { color: '#8FA4C8', roughness: 0.18, clearcoat: 0.8 } },
    lens: { fov: 40, dof: { enabled: false, focus: 4.4, blur: 0.2 } },
    motion: { move: 'crane', duration: 8, rotationSpeed: 30 },
    videoPrompt: 'Futuristic tech reveal: sweeping crane camera move, neon cyan and violet rim lights, sleek reflective surfaces, dark sci-fi atmosphere, no text',
  },
  {
    key: 'beauty',
    label: 'Beauty & Cosmetics',
    tagline: 'Glowing skin-tone light, glass and gloss',
    swatch: ['#F4E1D6', '#D8A7A0'],
    lighting: {
      base: 'softbox',
      overrides: { keyIntensity: 2.4, keyColor: '#FFF0E6', keyElevation: 50, fillIntensity: 1.3, rimIntensity: 3, rimColor: '#FFD6C9', background: '#D9B3A8', backgroundTop: '#F6E7DF', exposure: 1.12, environmentIntensity: 1.4, shadowOpacity: 0.3, shadows: true },
    },
    material: { base: 'glass', overrides: { color: '#FCE8E2', roughness: 0.05 } },
    lens: { fov: 32, dof: { enabled: true, focus: 4.2, blur: 0.25 } },
    motion: { move: 'reveal', duration: 8, rotationSpeed: 15 },
    videoPrompt: 'Beauty and cosmetics commercial: gentle slow camera drift, soft glowing light, dewy glossy highlights, warm blush tones, elegant and fresh, no text',
  },
  {
    key: 'tech',
    label: 'Premium Technology',
    tagline: 'Graphite gradient, precise reflections',
    swatch: ['#14151F', '#5B7CFF'],
    lighting: {
      base: 'dramatic',
      overrides: { keyIntensity: 3, keyAzimuth: 40, keyColor: '#F2F5FF', rimIntensity: 4.5, rimColor: '#9DB2FF', fillIntensity: 0.4, background: '#0B0C12', backgroundTop: '#262A3A', exposure: 1, environmentIntensity: 1.1, shadowOpacity: 0.65, shadows: true },
    },
    material: { base: 'glossy', overrides: { color: '#2A2D36', metalness: 0.6, roughness: 0.15 } },
    lens: { fov: 34, dof: { enabled: false, focus: 4.4, blur: 0.2 } },
    motion: { move: 'orbit', duration: 8, rotationSpeed: 25 },
    videoPrompt: 'Premium technology keynote shot: precise smooth orbit around the device, crisp cool reflections, graphite gradient background, minimal and high-end, no text',
  },
];

export const creativePreset = (key: CreativePresetKey) => CREATIVE_PRESETS.find((p) => p.key === key) ?? CREATIVE_PRESETS[0];

/**
 * Applies a look to the scene. The product's own material is only replaced for studio
 * forms, or for models in "studio material" mode, so a generated model keeps its texture.
 */
export function applyCreativePreset(doc: SceneDocument, key: CreativePresetKey): SceneDocument {
  const p = creativePreset(key);
  const baseLight = LIGHTING_PRESETS[p.lighting.base].settings;
  const lighting: LightingSettings = {
    preset: p.lighting.base,
    shadows: true,
    ...baseLight,
    backgroundTop: baseLight.background,
    ...p.lighting.overrides,
  };
  const replaceMaterial = doc.product.form !== 'model' || doc.product.model?.materialMode === 'studio';
  const material: MaterialSettings = replaceMaterial
    ? { preset: p.material.base, ...MATERIAL_PRESETS[p.material.base].settings, ...p.material.overrides }
    : doc.material;
  const view = { ...doc.camera.view, fov: p.lens.fov };
  const keyframes = buildCinematicMove(p.motion.move, view, p.motion.duration).map((k) => ({ ...k, camera: { ...k.camera, fov: p.lens.fov } }));
  return {
    ...doc,
    lighting,
    material,
    camera: { view, dof: { ...p.lens.dof } },
    animation: { ...doc.animation, duration: p.motion.duration, rotationSpeed: p.motion.rotationSpeed, keyframes },
  };
}
