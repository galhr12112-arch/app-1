import { CAMERA_ANGLES, PRODUCT_TARGET } from './presets';
import type { CameraView, Easing, Keyframe } from './types';

export interface TimelineSample {
  camera: CameraView;
  productYaw: number;
}

const ease: Record<Exclude<Easing, 'smooth'>, (t: number) => number> = {
  linear: (t) => t,
  easeInOut: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
};

type Channels = number[]; // azimuth, polar, distance, tx, ty, tz, fov, yaw
const toChannels = (k: Keyframe): Channels => [
  k.camera.azimuth, k.camera.polar, k.camera.distance, k.camera.target[0], k.camera.target[1], k.camera.target[2], k.camera.fov, k.productYaw,
];
const fromChannels = (c: Channels): TimelineSample => ({
  camera: { azimuth: c[0], polar: c[1], distance: c[2], target: [c[3], c[4], c[5]], fov: c[6] },
  productYaw: c[7],
});

/** Centripetal-free uniform Catmull–Rom; passes through every keyframe for fluid camera paths. */
function catmullRom(p0: number, p1: number, p2: number, p3: number, t: number) {
  const t2 = t * t;
  const t3 = t2 * t;
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
}

/** Samples camera + product yaw at time `t` (seconds). Keyframes must be sorted by time. */
export function sampleTimeline(keyframes: Keyframe[], t: number, easing: Easing): TimelineSample | null {
  if (keyframes.length === 0) return null;
  if (keyframes.length === 1 || t <= keyframes[0].time) return fromChannels(toChannels(keyframes[0]));
  const last = keyframes[keyframes.length - 1];
  if (t >= last.time) return fromChannels(toChannels(last));

  let i = 0;
  while (i < keyframes.length - 2 && t > keyframes[i + 1].time) i++;
  const a = keyframes[i];
  const b = keyframes[i + 1];
  const span = Math.max(1e-6, b.time - a.time);
  const local = (t - a.time) / span;
  const ca = toChannels(a);
  const cb = toChannels(b);

  if (easing === 'smooth') {
    const cp = toChannels(keyframes[Math.max(0, i - 1)]);
    const cn = toChannels(keyframes[Math.min(keyframes.length - 1, i + 2)]);
    return fromChannels(ca.map((_, ch) => catmullRom(cp[ch], ca[ch], cb[ch], cn[ch], local)));
  }
  const e = ease[easing](local);
  return fromChannels(ca.map((v, ch) => v + (cb[ch] - v) * e));
}

/** Plays a timeline: owns time, play state and looping. Lives outside React state. */
export class TimelinePlayer {
  time = 0;
  playing = false;
  private listeners = new Set<() => void>();
  private lastEmit = 0;

  constructor(
    public duration: number,
    public loop: boolean,
  ) {}

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  private emit(force = false) {
    const now = Date.now();
    if (!force && now - this.lastEmit < 90) return; // throttle UI updates during playback
    this.lastEmit = now;
    this.listeners.forEach((l) => l());
  }

  play() {
    if (!this.loop && this.time >= this.duration) this.time = 0;
    this.playing = true;
    this.emit(true);
  }
  pause() {
    this.playing = false;
    this.emit(true);
  }
  toggle() {
    if (this.playing) this.pause();
    else this.play();
  }
  seek(t: number) {
    this.time = Math.min(this.duration, Math.max(0, t));
    this.emit(true);
  }
  configure(duration: number, loop: boolean) {
    this.duration = duration;
    this.loop = loop;
    if (this.time > duration) this.time = duration;
    this.emit(true);
  }

  /** Advances time; returns true while playing. */
  tick(deltaSec: number): boolean {
    if (!this.playing) return false;
    this.time += Math.min(deltaSec, 0.1);
    if (this.time >= this.duration) {
      if (this.loop) this.time %= this.duration;
      else {
        this.time = this.duration;
        this.playing = false;
        this.emit(true);
        return false;
      }
    }
    this.emit();
    return true;
  }
}

// ---------------------------------------------------------------------------
// Cinematic move templates
// ---------------------------------------------------------------------------
export type CinematicMove = 'orbit' | 'pushIn' | 'crane' | 'reveal';

export const CINEMATIC_MOVES: { key: CinematicMove; label: string; description: string }[] = [
  { key: 'orbit', label: 'Orbit 360°', description: 'Full circle around the product' },
  { key: 'pushIn', label: 'Push in', description: 'Slow dolly towards a close-up' },
  { key: 'crane', label: 'Crane up', description: 'Rise from low angle to top view' },
  { key: 'reveal', label: 'Reveal', description: 'Sweep in from the side and settle' },
];

let idCounter = 0;
export const newKeyframeId = () => `kf-${Date.now().toString(36)}-${(idCounter++).toString(36)}`;

export function buildCinematicMove(move: CinematicMove, from: CameraView, duration: number): Keyframe[] {
  const hero = CAMERA_ANGLES.hero.view;
  const t = (f: number) => Math.round(duration * f * 100) / 100;
  const kf = (time: number, camera: CameraView, productYaw = 0): Keyframe => ({
    id: newKeyframeId(),
    time,
    camera: { ...camera, target: [...camera.target] as [number, number, number] },
    productYaw,
  });
  const base = { ...from, target: PRODUCT_TARGET };
  switch (move) {
    case 'orbit':
      return [0, 0.25, 0.5, 0.75, 1].map((f) => kf(t(f), { ...base, azimuth: from.azimuth + 360 * f, polar: 74 + Math.sin(f * Math.PI * 2) * 6 }));
    case 'pushIn':
      return [
        kf(0, { ...hero, distance: 6, fov: 38 }),
        kf(t(0.6), { ...hero, azimuth: hero.azimuth - 10, distance: 3.2, fov: 33 }),
        kf(t(1), { ...CAMERA_ANGLES.closeup.view }),
      ];
    case 'crane':
      return [
        kf(0, { ...CAMERA_ANGLES.low.view }),
        kf(t(0.5), { ...hero, polar: 70, distance: 4.4 }),
        kf(t(1), { ...CAMERA_ANGLES.top.view }),
      ];
    case 'reveal':
      return [
        kf(0, { ...hero, azimuth: 110, polar: 86, distance: 5.5, fov: 30 }, -60),
        kf(t(0.55), { ...hero, azimuth: 45, polar: 78, distance: 4.2 }, -15),
        kf(t(1), { ...hero }, 0),
      ];
  }
}
