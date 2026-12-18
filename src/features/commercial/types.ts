/**
 * A commercial is a plan of shots. Every shot drives independent animation layers (camera,
 * product, lighting, environment, effects, material) and how it transitions in. The plan is
 * plain JSON, so it can be edited in the UI, saved and rendered deterministically.
 */
import type { VideoFormat } from '@/features/projects/assets';

export type CommercialStyle = 'luxury' | 'tech' | 'cosmetic' | 'fashion' | 'minimal';
export type ProductCategory = 'beauty' | 'beverage' | 'tech' | 'fashion' | 'home' | 'general';
export type Beat = 'opening' | 'reveal' | 'detail' | 'showcase' | 'hero';

export type CameraMove = 'orbit' | 'dollyIn' | 'dollyOut' | 'crane' | 'macro' | 'track' | 'push' | 'static';
export type ProductMotion = 'turn' | 'float' | 'tilt' | 'rise' | 'spinUp' | 'settle' | 'hold';
export type LightCue = 'steady' | 'fadeUp' | 'sweep' | 'rimReveal' | 'pulse' | 'strobe';
export type Transition = 'cut' | 'fade' | 'dip' | 'flash' | 'whip';

/** A camera pose around the product, relative to its size. */
export interface CameraPose {
  azimuth: number; // degrees, 0 = front
  polar: number; // degrees from straight down; 90 = eye level
  /** Distance in multiples of the distance that frames the whole product. */
  distance: number;
  /** Look-at point in product-normalised coordinates: x, z in −0.5…0.5 of width/depth, y 0…1 of height. */
  focus: [number, number, number];
  fov: number; // degrees
  roll: number; // degrees (Dutch angle)
}

export interface ShotSpec {
  id: string;
  beat: Beat;
  label: string;
  /** Seconds from the start of the commercial. */
  start: number;
  duration: number;
  camera: { move: CameraMove; from: CameraPose; to: CameraPose };
  product: { motion: ProductMotion; /** Degrees of turn, or strength of the motion. */ amount: number };
  light: { cue: LightCue };
  /** Playback speed of the shot's content at its start and end (1 = real time, 0.4 = slow motion). */
  speed: [number, number];
  /** How this shot begins. */
  transition: Transition;
  /** Shallow depth of field focused on the camera's focus point. */
  dof: boolean;
}

export interface CommercialLayers {
  particles: boolean;
  streaks: boolean;
  motionBlur: boolean;
  dof: boolean;
  bloom: boolean;
  grain: boolean;
  reflections: boolean;
}

export interface Palette {
  /** Main accent (rim light, particles), from the product photo where possible. */
  accent: string;
  accent2: string;
  /** Backdrop colours. */
  backdropTop: string;
  backdropBottom: string;
  floor: string;
}

export interface CommercialPlan {
  version: 1;
  style: CommercialStyle;
  category: ProductCategory;
  seed: number;
  duration: number;
  shots: ShotSpec[];
  layers: CommercialLayers;
  palette: Palette;
  /**
   * 'front': the model came from a single photo, so its back is inferred; every shot is framed
   * around the photographed side (turns stay within about 75° of it). 'all': free 360° views.
   */
  views: 'front' | 'all';
}

/** Product dimensions after fitting into the scene (scene units, y up, base at y = 0). */
export interface ProductBounds {
  width: number;
  height: number;
  depth: number;
}

export interface CommercialRenderSettings {
  format: VideoFormat;
  resolution: 'hd' | 'fhd';
  fps: 30 | 60;
  /** Sub-frames per frame for motion blur (1 = off). */
  motionSamples: number;
}
