/**
 * The auto-director: plans a complete commercial as a story in beats (opening, reveal, details,
 * showcase, hero), adapted to the style, the product category and the product's proportions.
 * Deterministic: the same inputs and seed give the same plan; "Shuffle" changes the seed.
 */
import { createRandom, type Random } from './random';
import { STYLES, type StyleSpec } from './styles';
import type { Beat, CameraMove, CameraPose, CommercialPlan, CommercialStyle, LightCue, Palette, ProductBounds, ProductCategory, ProductMotion, ShotSpec, Transition } from './types';

export interface DirectorInput {
  style: CommercialStyle;
  category: ProductCategory;
  duration: number;
  seed: number;
  bounds: ProductBounds;
  /** Accent colours taken from the product, if known. */
  palette?: Partial<Palette>;
  /** See CommercialPlan.views. Defaults to 'front' (single-photo reconstructions). */
  views?: 'front' | 'all';
}

type Shape = 'tall' | 'wide' | 'flat' | 'compact';

/** Proportions decide where the details are and how the camera frames them. */
export function productShape(b: ProductBounds): Shape {
  const footprint = Math.max(b.width, b.depth);
  if (b.height > footprint * 1.3) return 'tall';
  if (b.width > b.height * 1.35 && b.width >= b.depth) return 'wide';
  if (b.height < footprint * 0.45) return 'flat';
  return 'compact';
}

/** Beat lengths for each commercial length (seconds); detail beats repeat with different focus points. */
function beatPlan(duration: number): { beat: Beat; length: number }[] {
  const d = Math.max(4, Math.min(60, duration));
  const raw: { beat: Beat; w: number }[] =
    d <= 7
      ? [{ beat: 'reveal', w: 2.3 }, { beat: 'detail', w: 1.6 }, { beat: 'hero', w: 2.1 }]
      : d <= 12
        ? [{ beat: 'opening', w: 2 }, { beat: 'reveal', w: 2.4 }, { beat: 'detail', w: 2.2 }, { beat: 'showcase', w: 1.6 }, { beat: 'hero', w: 1.8 }]
        : d <= 17
          ? [{ beat: 'opening', w: 3 }, { beat: 'reveal', w: 3 }, { beat: 'detail', w: 2 }, { beat: 'detail', w: 2 }, { beat: 'showcase', w: 3 }, { beat: 'hero', w: 2 }]
          : d <= 24
            ? [{ beat: 'opening', w: 3 }, { beat: 'reveal', w: 3.5 }, { beat: 'detail', w: 2.2 }, { beat: 'detail', w: 2.2 }, { beat: 'detail', w: 2.2 }, { beat: 'showcase', w: 4 }, { beat: 'hero', w: 2.9 }]
            : [{ beat: 'opening', w: 4 }, { beat: 'reveal', w: 4 }, { beat: 'detail', w: 2.5 }, { beat: 'detail', w: 2.5 }, { beat: 'showcase', w: 4 }, { beat: 'detail', w: 2.5 }, { beat: 'detail', w: 2.5 }, { beat: 'showcase', w: 4 }, { beat: 'hero', w: 4 }];
  const total = raw.reduce((s, r) => s + r.w, 0);
  return raw.map((r) => ({ beat: r.beat, length: (r.w / total) * d }));
}

/** Where the macro shots look, by product shape (product-normalised coordinates). */
function detailFocuses(shape: Shape, rng: Random): { focus: [number, number, number]; azimuth: number; polar: number; label: string }[] {
  const side = rng.sign();
  switch (shape) {
    case 'tall':
      return [
        { focus: [0, 0.9, 0.3], azimuth: 18 * side, polar: 80, label: 'Detail · top' },
        { focus: [0, 0.55, 0.45], azimuth: -12 * side, polar: 88, label: 'Detail · label' },
        { focus: [0.1 * side, 0.18, 0.4], azimuth: 30 * side, polar: 94, label: 'Detail · base' },
        { focus: [0, 0.75, 0.4], azimuth: 40 * side, polar: 84, label: 'Detail · shoulder' },
      ];
    case 'wide':
      return [
        { focus: [-0.3 * side, 0.55, 0.35], azimuth: -25 * side, polar: 84, label: 'Detail · side' },
        { focus: [0, 0.55, 0.45], azimuth: 6 * side, polar: 82, label: 'Detail · centre' },
        { focus: [0.32 * side, 0.5, 0.3], azimuth: 35 * side, polar: 86, label: 'Detail · end' },
        { focus: [0, 0.85, 0.1], azimuth: 15 * side, polar: 58, label: 'Detail · top' },
      ];
    case 'flat':
      return [
        { focus: [0, 0.9, 0.1], azimuth: 10 * side, polar: 42, label: 'Detail · face' },
        { focus: [0.3 * side, 0.7, 0.2], azimuth: 35 * side, polar: 62, label: 'Detail · edge' },
        { focus: [-0.2 * side, 0.6, 0.3], azimuth: -25 * side, polar: 70, label: 'Detail · profile' },
        { focus: [0, 0.8, 0], azimuth: 60 * side, polar: 50, label: 'Detail · surface' },
      ];
    default:
      return [
        { focus: [0, 0.6, 0.45], azimuth: 14 * side, polar: 84, label: 'Detail · front' },
        { focus: [0.25 * side, 0.85, 0.25], azimuth: 35 * side, polar: 66, label: 'Detail · top edge' },
        { focus: [-0.25 * side, 0.3, 0.4], azimuth: -28 * side, polar: 92, label: 'Detail · lower' },
        { focus: [0, 0.5, 0.45], azimuth: 50 * side, polar: 86, label: 'Detail · side' },
      ];
  }
}

/** Motions each category favours, mixed into the style's own choices. */
const CATEGORY_MOTIONS: Record<ProductCategory, Partial<Record<Beat, ProductMotion[]>>> = {
  beauty: { reveal: ['rise', 'float'], showcase: ['float'] },
  beverage: { reveal: ['rise'], showcase: ['turn'] },
  tech: { reveal: ['spinUp'], showcase: ['turn'] },
  fashion: { opening: ['tilt'], showcase: ['tilt', 'turn'] },
  home: { showcase: ['turn'] },
  general: {},
};
const CATEGORY_MOVES: Record<ProductCategory, Partial<Record<Beat, CameraMove[]>>> = {
  beauty: { detail: ['macro'] },
  beverage: { opening: ['crane'], hero: ['dollyOut'] },
  tech: { opening: ['push'], detail: ['track', 'macro'] },
  fashion: { detail: ['track'], showcase: ['track'] },
  home: { reveal: ['crane'] },
  general: {},
};

const pose = (p: Partial<CameraPose> & Pick<CameraPose, 'azimuth' | 'polar' | 'distance'>): CameraPose => ({
  focus: [0, 0.5, 0],
  fov: 32,
  roll: 0,
  ...p,
});

function choose<T>(rng: Random, base: readonly T[], extra: readonly T[] | undefined): T {
  return rng.pick(extra && extra.length && rng.next() < 0.55 ? extra : base);
}

function cameraFor(move: CameraMove, beat: Beat, style: StyleSpec, rng: Random, polarBase: number, detail?: ReturnType<typeof detailFocuses>[number]): { from: CameraPose; to: CameraPose } {
  const e = style.energy;
  const dir = rng.sign();
  const az0 = beat === 'hero' ? rng.range(18, 32) * dir : rng.range(-50, 50);
  const roll = style.roll ? rng.range(-style.roll, style.roll) : 0;
  const midFocus: [number, number, number] = [0, 0.5, 0];
  if (detail) {
    const f = detail.focus;
    const base = pose({ azimuth: detail.azimuth, polar: detail.polar, distance: 0.42, focus: f, fov: 28, roll: roll * 0.5 });
    if (move === 'track')
      return { from: { ...base, azimuth: detail.azimuth - 16 * e * dir, focus: [f[0] - 0.12 * dir, f[1], f[2]] }, to: { ...base, azimuth: detail.azimuth + 16 * e * dir, focus: [f[0] + 0.12 * dir, f[1], f[2]] } };
    return { from: { ...base, distance: 0.5, azimuth: detail.azimuth - 8 * dir }, to: { ...base, distance: 0.38, azimuth: detail.azimuth + 8 * dir } };
  }
  switch (move) {
    case 'orbit':
      return { from: pose({ azimuth: az0, polar: polarBase, distance: 1.05, focus: midFocus, roll }), to: pose({ azimuth: az0 + 75 * e * dir, polar: polarBase - 4, distance: 1.0, focus: midFocus, roll: roll * 0.3 }) };
    case 'dollyIn':
      return { from: pose({ azimuth: az0, polar: polarBase + 4, distance: 1.7, focus: midFocus, fov: 30, roll }), to: pose({ azimuth: az0 + 12 * dir, polar: polarBase, distance: 0.95, focus: [0, 0.55, 0], fov: 30 }) };
    case 'dollyOut':
      return { from: pose({ azimuth: az0, polar: polarBase, distance: 0.72, focus: [0, 0.6, 0.1] }), to: pose({ azimuth: az0 + 8 * dir, polar: polarBase - 2, distance: 1.08, focus: midFocus }) };
    case 'crane': {
      const up = rng.next() < 0.6;
      const low = pose({ azimuth: az0, polar: 101, distance: 1.1, focus: [0, 0.55, 0], fov: 34 });
      const high = pose({ azimuth: az0 + 25 * dir, polar: 64, distance: 1.15, focus: [0, 0.45, 0], fov: 34 });
      return up ? { from: low, to: high } : { from: high, to: low };
    }
    case 'push':
      return { from: pose({ azimuth: az0, polar: polarBase, distance: 1.35, focus: midFocus, roll }), to: pose({ azimuth: az0 + 6 * dir, polar: polarBase, distance: 0.82, focus: [0, 0.55, 0], roll: -roll * 0.5 }) };
    case 'track':
      return { from: pose({ azimuth: az0 - 30 * e, polar: polarBase, distance: 0.9, focus: [-0.15, 0.5, 0], roll }), to: pose({ azimuth: az0 + 30 * e, polar: polarBase, distance: 0.9, focus: [0.15, 0.5, 0], roll }) };
    case 'macro':
      return { from: pose({ azimuth: az0, polar: 86, distance: 0.5, focus: [0, 0.6, 0.4], fov: 28 }), to: pose({ azimuth: az0 + 12 * dir, polar: 84, distance: 0.4, focus: [0, 0.6, 0.4], fov: 28 }) };
    case 'static':
    default:
      // Never truly frozen: a slow drift keeps the frame alive.
      return { from: pose({ azimuth: az0, polar: polarBase, distance: 1.02, focus: midFocus }), to: pose({ azimuth: az0 + 5 * dir, polar: polarBase - 1, distance: 0.98, focus: midFocus }) };
  }
}

function motionAmount(motion: ProductMotion, beat: Beat, style: StyleSpec, rng: Random, front: boolean): number {
  const e = style.energy;
  switch (motion) {
    case 'turn':
      // Close-ups turn gently so the photographed front stays in view.
      if (beat === 'detail') return Math.round(rng.range(16, 30)) * rng.sign();
      if (front) return Math.round(rng.range(35, 60)) * rng.sign();
      return Math.round(rng.range(50, 110) * e) * (beat === 'showcase' ? 1.6 : 1);
    case 'spinUp':
      return 360 + Math.round(rng.range(0, 1) * 2) * 90;
    case 'rise':
      return front ? Math.round(rng.range(20, 45)) * rng.sign() : Math.round(rng.range(40, 90) * e);
    case 'float':
      return 1;
    case 'tilt':
      return Math.round(rng.range(6, 11));
    case 'settle':
    case 'hold':
    default:
      return 0;
  }
}

/** Accent colours from the product photo's dominant saturated colour (fallback: the style's). */
export function paletteFor(style: CommercialStyle, product?: Partial<Palette>): Palette {
  return { ...STYLES[style].palette, ...(product ?? {}) };
}

export function planCommercial(input: DirectorInput): CommercialPlan {
  const style = STYLES[input.style];
  const rng = createRandom(input.seed * 7919 + input.style.length * 131 + input.category.length);
  const shape = productShape(input.bounds);
  const details = detailFocuses(shape, rng);
  const beats = beatPlan(input.duration);
  const front = (input.views ?? 'front') === 'front';
  const shots: ShotSpec[] = [];
  let t = 0;
  let detailIndex = 0;
  for (let i = 0; i < beats.length; i++) {
    const { beat, length } = beats[i];
    const polarBase = shape === 'flat' ? rng.range(56, 70) : rng.range(style.polar[0], style.polar[1]);
    let move = choose(rng, style.moves[beat], CATEGORY_MOVES[input.category][beat]);
    // Avoid repeating the previous shot's move back to back (except details, which change focus).
    if (shots.length && shots[shots.length - 1].camera.move === move && beat !== 'detail') move = choose(rng, style.moves[beat].filter((m) => m !== move).length ? style.moves[beat].filter((m) => m !== move) : style.moves[beat], undefined);
    const detail = beat === 'detail' ? details[detailIndex++ % details.length] : undefined;
    const camera = cameraFor(move, beat, style, rng, polarBase, detail);
    let motion = choose(rng, style.motions[beat], CATEGORY_MOTIONS[input.category][beat]);
    // A full spin would show the inferred back of a single-photo model.
    if (front && motion === 'spinUp') motion = 'turn';
    const cue: LightCue = rng.pick(style.lights[beat]);
    const transition: Transition = i === 0 ? (beat === 'opening' || style.key === 'luxury' ? 'dip' : 'cut') : rng.pick(style.transitions);
    const slow = beat === 'showcase' || beat === 'hero' ? style.slowMotion : 1;
    const speed: [number, number] = beat === 'hero' ? [1, slow] : beat === 'showcase' ? [slow, slow] : [1, 1];
    shots.push({
      id: `shot-${i + 1}`,
      beat,
      label: detail?.label ?? { opening: 'Opening', reveal: 'Reveal', detail: 'Detail', showcase: 'Showcase', hero: 'Hero shot' }[beat],
      start: Math.round(t * 1000) / 1000,
      duration: Math.round(length * 1000) / 1000,
      camera: { move: detail ? (move === 'track' ? 'track' : 'macro') : move, ...camera },
      product: { motion, amount: motionAmount(motion, beat, style, rng, front) },
      light: { cue },
      speed,
      transition,
      dof: beat === 'detail' || (beat === 'opening' && style.key !== 'minimal'),
    });
    t += length;
  }
  return {
    version: 1,
    style: input.style,
    category: input.category,
    seed: input.seed,
    duration: Math.round(t * 1000) / 1000,
    shots,
    layers: { ...style.layers },
    palette: paletteFor(input.style, input.palette),
    views: front ? 'front' : 'all',
  };
}

/** Re-times shots after the user edits a duration, keeping order (each at least 0.8 s). */
export function retimeShots(plan: CommercialPlan): CommercialPlan {
  let t = 0;
  const shots = plan.shots.map((s) => {
    const d = Math.max(0.8, s.duration);
    const shot = { ...s, start: Math.round(t * 1000) / 1000, duration: Math.round(d * 1000) / 1000 };
    t += d;
    return shot;
  });
  return { ...plan, shots, duration: Math.round(t * 1000) / 1000 };
}

/** What the storyboard editor can change on one shot. */
export interface ShotEdit {
  move?: CameraMove;
  motion?: ProductMotion;
  cue?: LightCue;
  transition?: Transition;
  duration?: number;
  /** Playback speed of the shot's content (1 = real time, 0.5 = half-speed slow motion). */
  slowMotion?: number;
  dof?: boolean;
  from?: Partial<CameraPose>;
  to?: Partial<CameraPose>;
}

/**
 * Applies an editor change to one shot. A new camera move gets new keyframe poses (planned the
 * same way the director plans them); a new product motion gets a fitting amount. Keyframes
 * edited directly are kept as given.
 */
export function editShot(plan: CommercialPlan, index: number, edit: ShotEdit): CommercialPlan {
  const style = STYLES[plan.style];
  const shot = plan.shots[index];
  if (!shot) return plan;
  const rng = createRandom(plan.seed * 31 + index * 977 + (edit.move ? edit.move.length * 13 : 0) + (edit.motion ? edit.motion.length * 7 : 0));
  let next: ShotSpec = { ...shot, camera: { ...shot.camera }, product: { ...shot.product }, light: { ...shot.light } };
  if (edit.move && edit.move !== shot.camera.move) {
    const polarBase = (shot.camera.from.polar + shot.camera.to.polar) / 2;
    const detail = shot.beat === 'detail' ? { focus: shot.camera.from.focus, azimuth: (shot.camera.from.azimuth + shot.camera.to.azimuth) / 2, polar: polarBase, label: shot.label } : undefined;
    // Detail shots keep their subject: only macro and track are close-up moves.
    const move = detail && edit.move !== 'track' ? 'macro' : edit.move;
    const cam = cameraFor(move, shot.beat, style, rng, polarBase, detail && (move === 'macro' || move === 'track') ? detail : undefined);
    next.camera = { move: edit.move, ...cam };
  }
  if (edit.motion && edit.motion !== shot.product.motion) next.product = { motion: edit.motion, amount: motionAmount(edit.motion, shot.beat, style, rng, plan.views === 'front') };
  if (plan.views === 'front' && next.product.motion === 'spinUp') next.product = { motion: 'turn', amount: motionAmount('turn', shot.beat, style, rng, true) };
  if (edit.cue) next.light = { cue: edit.cue };
  if (edit.transition) next.transition = edit.transition;
  if (edit.dof !== undefined) next.dof = edit.dof;
  if (edit.slowMotion !== undefined) {
    const s = Math.max(0.25, Math.min(1, edit.slowMotion));
    next.speed = shot.beat === 'hero' ? [1, s] : [s, s];
  }
  if (edit.from) next.camera.from = { ...next.camera.from, ...edit.from };
  if (edit.to) next.camera.to = { ...next.camera.to, ...edit.to };
  if (edit.duration !== undefined) next = { ...next, duration: Math.max(0.8, Math.min(12, Math.round(edit.duration * 10) / 10)) };
  const shots = plan.shots.map((s, i) => (i === index ? next : s));
  return retimeShots({ ...plan, shots });
}
