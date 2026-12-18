import type { CameraMove, CommercialLayers, LightCue, ProductMotion, Transition } from './types';

export const CAMERA_MOVE_LABELS: Record<CameraMove, string> = {
  orbit: 'Orbit',
  dollyIn: 'Dolly in',
  dollyOut: 'Dolly out',
  crane: 'Crane',
  macro: 'Macro',
  track: 'Track',
  push: 'Push in',
  static: 'Locked-off',
};

export const PRODUCT_MOTION_LABELS: Record<ProductMotion, string> = {
  turn: 'Turn',
  float: 'Float',
  tilt: 'Tilt',
  rise: 'Rise',
  spinUp: 'Spin',
  settle: 'Settle to front',
  hold: 'Hold',
};

export const LIGHT_CUE_LABELS: Record<LightCue, string> = {
  steady: 'Steady',
  fadeUp: 'Fade up',
  sweep: 'Light sweep',
  rimReveal: 'Rim reveal',
  pulse: 'Pulse',
  strobe: 'Flash hits',
};

export const TRANSITION_LABELS: Record<Transition, string> = {
  cut: 'Cut',
  fade: 'Crossfade',
  dip: 'Dip to black',
  flash: 'Flash',
  whip: 'Whip pan',
};

export const LAYER_LABELS: Record<keyof CommercialLayers, { label: string; hint: string }> = {
  particles: { label: 'Particles', hint: 'Dust motes, bokeh or pearls, depending on the style' },
  streaks: { label: 'Light streaks', hint: 'Moving light trails (technology style)' },
  motionBlur: { label: 'Motion blur', hint: 'Sub-frame accumulation in the export' },
  dof: { label: 'Depth of field', hint: 'Lens blur on close-ups and openings' },
  bloom: { label: 'Bloom', hint: 'Glow around the brightest highlights' },
  grain: { label: 'Film grain', hint: 'Subtle texture that avoids banding' },
  reflections: { label: 'Reflective floor', hint: 'Real mirror reflections (luxury, technology)' },
};

export const BEAT_LABELS = { opening: 'Opening', reveal: 'Reveal', detail: 'Detail', showcase: 'Showcase', hero: 'Hero' } as const;
