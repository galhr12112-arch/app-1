/**
 * Evaluates a commercial plan at any time t: a pure function, so preview and export render the
 * same frame for the same t, and motion blur can sample between frames.
 *
 * Layers are independent: camera (pose path + tracking), product (motion), lighting (cue),
 * environment (level, scan), effects (streaks), material (reflection boost) and transitions.
 */
import type { CameraPose, CommercialPlan, ShotSpec } from './types';

export interface CameraState {
  azimuth: number;
  polar: number;
  distance: number;
  focus: [number, number, number];
  fov: number;
  roll: number;
}

export interface ProductState {
  yaw: number; // degrees
  pitch: number;
  roll: number;
  /** Vertical offset in product heights. */
  lift: number;
}

export interface LightState {
  key: number; // multiplier
  fill: number;
  rim: number;
  /** Key light azimuth offset (degrees) and environment rotation (radians) for sweeps. */
  keyAzimuth: number;
  envRotation: number;
  /** Accent (practical) lights. */
  accent: number;
}

export interface ShotState {
  shotIndex: number;
  /** Seconds into the shot (may exceed its duration while it fades out). */
  local: number;
  camera: CameraState;
  product: ProductState;
  light: LightState;
  /** Environment brightness 0..1 and the tech scan ring radius (0..1, or −1 when off). */
  env: { level: number; scan: number };
  fx: { streaks: number };
  material: { reflection: number };
  dof: boolean;
}

export interface FrameState {
  time: number;
  primary: ShotState;
  /** Previous shot during a crossfade. */
  secondary: ShotState | null;
  /** Weight of the primary shot (1 outside crossfades). */
  mix: number;
  /** Full-frame overlay for dips (black) and flashes (white). */
  overlay: { color: 'black' | 'white'; amount: number };
}

export const FADE_SECONDS = 0.6;
/** Largest angle (degrees) between the camera and the photographed front in 'front' mode. */
export const FRONT_LIMIT = 80;
const wrapAngle = (a: number) => ((((a + 180) % 360) + 360) % 360) - 180;
export const DIP_SECONDS = 0.35;
export const FLASH_SECONDS = 0.22;
export const WHIP_SECONDS = 0.16;

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const smooth = (t: number) => {
  const x = clamp01(t);
  return x * x * (3 - 2 * x);
};
const easeInOut = (t: number) => {
  const x = clamp01(t);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
};
const easeOut = (t: number) => 1 - Math.pow(1 - clamp01(t), 3);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Content progress through a shot with a speed ramp; 1 at the end for speed [1, 1]. */
export function contentProgress(shot: ShotSpec, local: number): number {
  const u = local / Math.max(1e-3, shot.duration);
  const [s0, s1] = shot.speed;
  return s0 * u + ((s1 - s0) * Math.min(u, 1) * Math.min(u, 1)) / 2 + (u > 1 ? (s1 - s0) * (u - 1) : 0);
}

function lerpPose(a: CameraPose, b: CameraPose, t: number): CameraState {
  return {
    azimuth: lerp(a.azimuth, b.azimuth, t),
    polar: lerp(a.polar, b.polar, t),
    distance: lerp(a.distance, b.distance, t),
    focus: [lerp(a.focus[0], b.focus[0], t), lerp(a.focus[1], b.focus[1], t), lerp(a.focus[2], b.focus[2], t)],
    fov: lerp(a.fov, b.fov, t),
    roll: lerp(a.roll, b.roll, t),
  };
}

/** Product yaw at the start of each shot: motion carries over from shot to shot. */
export function shotStartYaws(plan: CommercialPlan): number[] {
  const out: number[] = [];
  let yaw = 0;
  for (const s of plan.shots) {
    if (s.beat === 'detail' || plan.views === 'front') {
      // Close-ups (and every shot of a single-photo model) centre on the photographed front: at the
      // middle of the shot the product faces the camera. Re-anchored to the nearest equivalent angle.
      const span = contentProgress(s, s.duration);
      const turnAtMid = productAt(s, span / 2, 0, s.duration / 2).yaw;
      const want = lerp(s.camera.from.azimuth, s.camera.to.azimuth, 0.5) - turnAtMid;
      yaw = want + Math.round((yaw - want) / 360) * 360;
    }
    out.push(yaw);
    yaw = productAt(s, contentProgress(s, s.duration), yaw, s.duration).yaw;
  }
  return out;
}

/** Yaw that ends a settle: the product's front faces the camera's final azimuth, reached by turning forward. */
const settleTarget = (yaw: number, cameraAzimuth: number) => cameraAzimuth + Math.ceil((yaw - 25 - cameraAzimuth) / 360) * 360;

function productAt(shot: ShotSpec, p: number, startYaw: number, local: number): ProductState {
  const a = shot.product.amount;
  const u = clamp01(local / Math.max(1e-3, shot.duration));
  switch (shot.product.motion) {
    case 'turn':
      return { yaw: startYaw + a * p, pitch: 0, roll: 0, lift: 0 };
    case 'spinUp':
      // Fast spin that decelerates into place.
      return { yaw: startYaw + a * easeOut(Math.min(1, p)), pitch: 0, roll: 0, lift: 0 };
    case 'rise': {
      const r = easeOut(Math.min(1, p * 1.15));
      return { yaw: startYaw + a * p, pitch: 0, roll: 0, lift: -0.42 * (1 - r) };
    }
    case 'float':
      return { yaw: startYaw + 18 * Math.sin(p * Math.PI * 0.9), pitch: 2.5 * Math.sin(local * 1.3), roll: 2 * Math.sin(local * 0.9 + 1), lift: 0.045 + 0.03 * Math.sin(local * 1.6) };
    case 'tilt':
      return { yaw: startYaw + 25 * p, pitch: a * 0.4 * Math.sin(p * Math.PI), roll: a * Math.sin(p * Math.PI) * 0.8, lift: 0 };
    case 'settle': {
      const target = settleTarget(startYaw, shot.camera.to.azimuth);
      // Ease out with a small overshoot, like a turntable coming to rest.
      const k = clamp01(p);
      const over = 1 + 0.06 * Math.sin(k * Math.PI) * (1 - k);
      return { yaw: lerp(startYaw, target, easeOut(k) * over), pitch: 0, roll: 0, lift: 0 };
    }
    case 'hold':
    default:
      return { yaw: startYaw + 3 * Math.sin(u * Math.PI), pitch: 0, roll: 0, lift: 0 };
  }
}

function lightAt(shot: ShotSpec, local: number): LightState {
  const u = clamp01(local / Math.max(1e-3, shot.duration));
  const base: LightState = { key: 1, fill: 1, rim: 1, keyAzimuth: 0, envRotation: 0, accent: 1 };
  switch (shot.light.cue) {
    case 'fadeUp': {
      const f = 0.06 + 0.94 * easeInOut(u / 0.7);
      return { ...base, key: f, fill: f, rim: 0.3 + 0.7 * f, accent: f };
    }
    case 'sweep':
      return { ...base, keyAzimuth: lerp(-110, 70, easeInOut(u)), envRotation: lerp(-1.2, 1.0, u), key: 1.15 };
    case 'rimReveal': {
      const rim = easeOut(u / 0.3);
      const key = 0.08 + 0.92 * smooth((u - 0.3) / 0.6);
      return { ...base, rim: 0.2 + 1.3 * rim, key, fill: key, accent: rim };
    }
    case 'pulse': {
      const s = 0.5 + 0.5 * Math.sin(local * Math.PI * 2 * 1.1);
      return { ...base, key: 0.9 + 0.25 * s, rim: 0.8 + 0.6 * s, accent: 0.6 + 0.8 * s };
    }
    case 'strobe': {
      // Deterministic flash hits at fixed points in the shot.
      const hits = [0.12, 0.47, 0.78];
      const hit = Math.max(...hits.map((h) => Math.max(0, 1 - Math.abs(u - h) * shot.duration / 0.09)));
      return { ...base, key: 1 + 1.0 * hit, fill: 1 + 0.4 * hit };
    }
    case 'steady':
    default:
      return base;
  }
}

/** Environment level and effects per beat (dark openings, streaks while revealing, etc.). */
function envAt(plan: CommercialPlan, shot: ShotSpec, local: number) {
  const u = clamp01(local / Math.max(1e-3, shot.duration));
  let level = 1;
  if (shot.beat === 'opening') level = shot.light.cue === 'fadeUp' || shot.light.cue === 'rimReveal' ? 0.25 + 0.75 * smooth(u) : 0.55 + 0.45 * smooth(u);
  const scan = plan.style === 'tech' && (shot.beat === 'reveal' || shot.beat === 'opening') ? clamp01(u * 1.3) : -1;
  const streaks = plan.layers.streaks ? (shot.beat === 'opening' || shot.beat === 'reveal' ? 1 : shot.beat === 'showcase' ? 0.6 : shot.beat === 'hero' ? 0.35 : 0.15) : 0;
  return { level, scan, streaks };
}

export function evaluateShot(plan: CommercialPlan, index: number, local: number, startYaws: number[]): ShotState {
  const shot = plan.shots[index];
  const p = contentProgress(shot, local);
  const span = Math.max(1e-6, contentProgress(shot, shot.duration));
  // Camera follows the eased content progress (slow motion slows the camera too).
  const ct = easeInOut(Math.min(1.05, p / span));
  const camera = lerpPose(shot.camera.from, shot.camera.to, ct);
  // Past the end (while fading out) keep drifting in the same direction instead of freezing.
  if (p > span) {
    const extra = (p - span) / span;
    camera.azimuth += (shot.camera.to.azimuth - shot.camera.from.azimuth) * 0.15 * extra;
  }
  const product = productAt(shot, p, startYaws[index] ?? 0, local);
  if (plan.views === 'front') {
    // Keep the photographed side towards the camera: the angle between them is softly limited
    // (smooth, so motion never stops abruptly), whatever the camera move and product turn add up to.
    const v = wrapAngle(camera.azimuth - product.yaw);
    const limited = FRONT_LIMIT * Math.tanh(v / FRONT_LIMIT);
    product.yaw += v - limited;
  }
  // Camera tracking: the focus point follows the product as it floats or rises.
  camera.focus = [camera.focus[0], camera.focus[1] + product.lift, camera.focus[2]];
  const env = envAt(plan, shot, local);
  return {
    shotIndex: index,
    local,
    camera,
    product,
    light: lightAt(shot, local),
    env: { level: env.level, scan: env.scan },
    fx: { streaks: env.streaks },
    material: { reflection: shot.beat === 'detail' ? 1.3 : shot.beat === 'hero' ? 1.15 : 1 },
    dof: plan.layers.dof && shot.dof,
  };
}

export function shotIndexAt(plan: CommercialPlan, t: number): number {
  let i = 0;
  while (i < plan.shots.length - 1 && t >= plan.shots[i + 1].start) i++;
  return i;
}

export function evaluatePlan(plan: CommercialPlan, t: number, startYaws: number[] = shotStartYaws(plan)): FrameState {
  const time = Math.max(0, Math.min(plan.duration, t));
  const i = shotIndexAt(plan, time);
  const shot = plan.shots[i];
  const local = time - shot.start;
  const primary = evaluateShot(plan, i, local, startYaws);
  let secondary: ShotState | null = null;
  let mix = 1;
  const overlay: FrameState['overlay'] = { color: 'black', amount: 0 };

  // Transition into this shot.
  if (i > 0 || shot.transition === 'dip') {
    switch (shot.transition) {
      case 'fade':
        if (i > 0 && local < FADE_SECONDS) {
          const prev = plan.shots[i - 1];
          secondary = evaluateShot(plan, i - 1, time - prev.start, startYaws);
          mix = smooth(local / FADE_SECONDS);
        }
        break;
      case 'dip':
        if (local < DIP_SECONDS) overlay.amount = 1 - smooth(local / DIP_SECONDS);
        break;
      case 'flash':
        if (local < FLASH_SECONDS) {
          overlay.color = 'white';
          overlay.amount = 0.85 * (1 - smooth(local / FLASH_SECONDS));
        }
        break;
      case 'whip':
        if (local < WHIP_SECONDS) primary.camera.azimuth -= 38 * (1 - easeOut(local / WHIP_SECONDS)) * Math.sign(shot.camera.to.azimuth - shot.camera.from.azimuth || 1);
        break;
      case 'cut':
      default:
        break;
    }
  }
  // Transition out of this shot (dips darken the end, whips accelerate away).
  const next = plan.shots[i + 1];
  if (next) {
    const toEnd = next.start - time;
    if (next.transition === 'dip' && toEnd < DIP_SECONDS) overlay.amount = Math.max(overlay.amount, 1 - smooth(toEnd / DIP_SECONDS));
    if (next.transition === 'whip' && toEnd < WHIP_SECONDS) primary.camera.azimuth += 38 * (1 - easeOut(toEnd / WHIP_SECONDS)) * Math.sign(shot.camera.to.azimuth - shot.camera.from.azimuth || 1);
  }
  return { time, primary, secondary, mix, overlay };
}
