/**
 * The studio scene document: everything needed to reproduce a product shot.
 * It is plain JSON so it can be saved with the project (locally or in Supabase)
 * and validated on load (see parseScene in scene.ts).
 */

export type ProductForm = 'card' | 'box' | 'bottle' | 'can' | 'sphere' | 'model';
export type MaterialPreset = 'metal' | 'glass' | 'plastic' | 'fabric' | 'glossy' | 'matte';
export type LightingPreset = 'softbox' | 'dramatic' | 'golden' | 'cool' | 'highkey' | 'noir';
export type CameraAngle = 'hero' | 'front' | 'side' | 'top' | 'closeup' | 'low';
export type Easing = 'linear' | 'easeInOut' | 'smooth';
export type RenderQuality = 'performance' | 'balanced' | 'high';

/** Placement and look of an imported / AI-generated GLB model. */
export interface ModelSettings {
  /** Id of the model in the project's assets (see features/projects/assets.ts). */
  assetId: string;
  /** Keep the model's own PBR materials, or replace them with the studio material (keeping its texture). */
  materialMode: 'original' | 'studio';
  /** Multiplier on the auto-fitted size. */
  scale: number; // 0.4–2.5
  /** Rotation offset so the product faces the camera, degrees. */
  yaw: number; // -180–180
  /** Vertical offset in scene units. */
  lift: number; // -0.5–0.8
}

export interface ProductSettings {
  form: ProductForm;
  /** Apply the project's product photo to the form (face / label). */
  usePhoto: boolean;
  /** Set when form is 'model'. */
  model: ModelSettings | null;
}

export interface MaterialSettings {
  preset: MaterialPreset;
  color: string; // #RRGGBB
  roughness: number; // 0–1
  metalness: number; // 0–1
  clearcoat: number; // 0–1
  transmission: number; // 0–1 (glass)
  sheen: number; // 0–1 (fabric)
}

export interface LightingSettings {
  preset: LightingPreset;
  keyIntensity: number; // 0–6
  keyAzimuth: number; // degrees around the product
  keyElevation: number; // degrees above the horizon
  keyColor: string;
  fillIntensity: number; // 0–3
  rimIntensity: number; // 0–8
  rimColor: string;
  environment: boolean;
  environmentIntensity: number; // 0–2
  exposure: number; // 0.3–2
  shadows: boolean;
  shadowOpacity: number; // 0–1
  background: string;
  /** Top colour of the backdrop gradient (equal to background for a solid backdrop). */
  backgroundTop: string;
}

/** Orbit camera expressed around a target point. Angles in degrees, distance in scene units. */
export interface CameraView {
  azimuth: number;
  polar: number; // 0 = straight down from above, 90 = horizon
  distance: number;
  target: [number, number, number];
  fov: number; // vertical field of view, degrees
}

export interface CameraSettings {
  view: CameraView;
  dof: { enabled: boolean; focus: number; blur: number };
}

export interface Keyframe {
  id: string;
  time: number; // seconds
  camera: CameraView;
  productYaw: number; // degrees
}

export interface AnimationSettings {
  autoRotate: boolean;
  rotationSpeed: number; // degrees per second (negative = clockwise)
  duration: number; // seconds
  loop: boolean;
  easing: Easing;
  keyframes: Keyframe[];
}

export interface SceneDocument {
  version: 1;
  product: ProductSettings;
  material: MaterialSettings;
  lighting: LightingSettings;
  camera: CameraSettings;
  animation: AnimationSettings;
}
