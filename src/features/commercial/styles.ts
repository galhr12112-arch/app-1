import type { CameraMove, CommercialLayers, CommercialStyle, LightCue, Palette, ProductMotion, Transition } from './types';

export interface StyleSpec {
  key: CommercialStyle;
  label: string;
  tagline: string;
  description: string;
  /** Overall pace: multiplies motion amounts (turn degrees, camera travel). */
  energy: number;
  layers: CommercialLayers;
  palette: Palette;
  /** Options the director chooses from for each beat. */
  moves: Record<'opening' | 'reveal' | 'detail' | 'showcase' | 'hero', CameraMove[]>;
  motions: Record<'opening' | 'reveal' | 'detail' | 'showcase' | 'hero', ProductMotion[]>;
  lights: Record<'opening' | 'reveal' | 'detail' | 'showcase' | 'hero', LightCue[]>;
  transitions: Transition[];
  /** Typical camera height (polar angle) and Dutch-angle range. */
  polar: [number, number];
  roll: number;
  /** Slow-motion factor used for showcase / hero beats. */
  slowMotion: number;
}

const ALL_ON: CommercialLayers = { particles: true, streaks: false, motionBlur: true, dof: true, bloom: true, grain: true, reflections: true };

export const STYLES: Record<CommercialStyle, StyleSpec> = {
  luxury: {
    key: 'luxury',
    label: 'Luxury',
    tagline: 'Dark, dramatic, golden',
    description: 'A black stage with a glossy reflective floor, a single shaft of warm light and drifting gold dust. Slow reveals out of darkness, elegant camera moves and macro details.',
    energy: 0.7,
    layers: { ...ALL_ON },
    palette: { accent: '#E8C27A', accent2: '#FFF1D6', backdropTop: '#14110C', backdropBottom: '#030303', floor: '#050505' },
    moves: { opening: ['dollyIn', 'track'], reveal: ['orbit', 'crane'], detail: ['macro', 'track'], showcase: ['orbit'], hero: ['dollyOut', 'push'] },
    motions: { opening: ['hold', 'turn'], reveal: ['turn', 'rise'], detail: ['turn'], showcase: ['turn', 'float'], hero: ['settle'] },
    lights: { opening: ['sweep', 'fadeUp'], reveal: ['rimReveal'], detail: ['sweep', 'steady'], showcase: ['steady', 'sweep'], hero: ['steady'] },
    transitions: ['fade', 'dip', 'fade'],
    polar: [78, 96],
    roll: 0,
    slowMotion: 0.55,
  },
  tech: {
    key: 'tech',
    label: 'Technology',
    tagline: 'Futuristic, precise, kinetic',
    description: 'A dark lab with a glowing grid floor, cyan and magenta light streaks racing around the product, scanning light and sharp, kinetic camera work with whip transitions.',
    energy: 1.25,
    layers: { ...ALL_ON, streaks: true },
    palette: { accent: '#3FD8F2', accent2: '#B26CFF', backdropTop: '#0B1426', backdropBottom: '#02040A', floor: '#03060C' },
    moves: { opening: ['push', 'track'], reveal: ['orbit', 'dollyOut'], detail: ['macro', 'track'], showcase: ['orbit'], hero: ['push', 'static'] },
    motions: { opening: ['spinUp', 'hold'], reveal: ['spinUp'], detail: ['turn'], showcase: ['turn'], hero: ['settle'] },
    lights: { opening: ['pulse', 'sweep'], reveal: ['strobe', 'rimReveal'], detail: ['sweep'], showcase: ['steady', 'pulse'], hero: ['steady'] },
    transitions: ['whip', 'flash', 'cut'],
    polar: [70, 98],
    roll: 6,
    slowMotion: 0.7,
  },
  cosmetic: {
    key: 'cosmetic',
    label: 'Cosmetic',
    tagline: 'Soft, airy, beautiful',
    description: 'A pastel studio with sculpted podiums, soft diffused light and floating translucent spheres. Gentle floating motion, close beauty details and creamy shallow focus.',
    energy: 0.8,
    layers: { ...ALL_ON, reflections: false },
    palette: { accent: '#F7B8C8', accent2: '#FFE5D6', backdropTop: '#FBE3E6', backdropBottom: '#F3CBD2', floor: '#F5D3D9' },
    moves: { opening: ['crane', 'track'], reveal: ['dollyIn', 'orbit'], detail: ['macro'], showcase: ['orbit'], hero: ['dollyOut', 'static'] },
    motions: { opening: ['float'], reveal: ['rise', 'float'], detail: ['float'], showcase: ['float', 'turn'], hero: ['settle'] },
    lights: { opening: ['fadeUp'], reveal: ['steady'], detail: ['sweep'], showcase: ['steady'], hero: ['steady'] },
    transitions: ['fade', 'fade', 'cut'],
    polar: [72, 92],
    roll: 0,
    slowMotion: 0.6,
  },
  fashion: {
    key: 'fashion',
    label: 'Fashion',
    tagline: 'Bold, graphic, editorial',
    description: 'A colour-blocked paper backdrop, hard editorial key light with crisp shadows and strobe hits. Dynamic angles, Dutch tilts and fast cuts between bold compositions.',
    energy: 1.1,
    layers: { ...ALL_ON, particles: false, reflections: false },
    palette: { accent: '#FF5A4E', accent2: '#1F2A44', backdropTop: '#F2E9DC', backdropBottom: '#E4D6C3', floor: '#E9DDCB' },
    moves: { opening: ['track', 'push'], reveal: ['orbit', 'crane'], detail: ['macro', 'track'], showcase: ['orbit', 'track'], hero: ['static', 'push'] },
    motions: { opening: ['tilt', 'hold'], reveal: ['turn'], detail: ['tilt'], showcase: ['turn'], hero: ['settle'] },
    lights: { opening: ['strobe'], reveal: ['steady'], detail: ['steady'], showcase: ['strobe', 'steady'], hero: ['steady'] },
    transitions: ['cut', 'cut', 'whip', 'flash'],
    polar: [74, 100],
    roll: 9,
    slowMotion: 0.8,
  },
  minimal: {
    key: 'minimal',
    label: 'Minimal',
    tagline: 'Clean, calm, product-first',
    description: 'A seamless white infinity cove with soft contact shadows. Smooth, unhurried camera moves and simple fades keep all attention on the product.',
    energy: 0.75,
    layers: { ...ALL_ON, particles: false, reflections: false, grain: false },
    palette: { accent: '#9AA4B5', accent2: '#FFFFFF', backdropTop: '#F4F5F7', backdropBottom: '#E6E8EC', floor: '#ECEEF1' },
    moves: { opening: ['dollyIn', 'orbit'], reveal: ['orbit'], detail: ['macro', 'track'], showcase: ['orbit'], hero: ['dollyOut', 'static'] },
    motions: { opening: ['turn'], reveal: ['turn'], detail: ['hold'], showcase: ['turn'], hero: ['settle'] },
    lights: { opening: ['fadeUp'], reveal: ['steady'], detail: ['steady'], showcase: ['steady'], hero: ['steady'] },
    transitions: ['fade', 'fade', 'cut'],
    polar: [76, 90],
    roll: 0,
    slowMotion: 0.75,
  },
};

export const STYLE_ORDER: CommercialStyle[] = ['luxury', 'tech', 'cosmetic', 'fashion', 'minimal'];

export const CATEGORY_LABELS: Record<string, string> = {
  beauty: 'Beauty & care',
  beverage: 'Food & drink',
  tech: 'Tech & gadgets',
  fashion: 'Fashion & accessories',
  home: 'Home & living',
  general: 'Other',
};

export const DURATIONS = [6, 10, 15, 20, 30] as const;
