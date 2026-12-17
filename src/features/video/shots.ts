import type { VideoFormat } from '@/features/projects/assets';
import { CAMERA_ANGLES, PRODUCT_TARGET } from '@/features/studio/presets';
import { buildCinematicMove } from '@/features/studio/timeline';
import type { CameraView, Easing, Keyframe, SceneDocument } from '@/features/studio/types';

import { videoFormat } from './formats';

/** Camera programs for exported videos. Each is a deterministic function of time. */
export type VideoShot = 'spin' | 'orbit' | 'pushIn' | 'crane' | 'reveal' | 'closeup' | 'timeline';

export const VIDEO_SHOTS: { key: VideoShot; label: string; description: string }[] = [
  { key: 'spin', label: '360° spin', description: 'Product turns a full circle; loops seamlessly' },
  { key: 'orbit', label: 'Orbit', description: 'Camera circles the product with a gentle bob' },
  { key: 'reveal', label: 'Cinematic reveal', description: 'Sweeps in from the side and settles on the hero angle' },
  { key: 'pushIn', label: 'Push in', description: 'Slow dolly into a close-up' },
  { key: 'crane', label: 'Crane', description: 'Rises from a low angle to above' },
  { key: 'closeup', label: 'Close-up detail', description: 'Tight lens drifting across the product' },
  { key: 'timeline', label: 'My animation', description: 'Your keyframes from the Animate tab' },
];

export interface Shot {
  keyframes: Keyframe[];
  easing: Easing;
  duration: number;
}

const kf = (id: string, time: number, camera: CameraView, productYaw: number): Keyframe => ({ id, time, camera: { ...camera, target: [...camera.target] as [number, number, number] }, productYaw });

/**
 * Pull the camera back for tall frames so a product framed for the square studio view
 * still fits horizontally in 9:16 (three.js keeps the vertical field of view).
 */
export const framingFactor = (aspect: number) => (aspect < 1 ? Math.pow(1 / aspect, 0.55) : 1);

export function buildShot(doc: SceneDocument, shot: VideoShot, duration: number, format: VideoFormat): Shot {
  const view = doc.camera.view;
  let keyframes: Keyframe[];
  let easing: Easing = 'easeInOut';
  switch (shot) {
    case 'spin':
      keyframes = [kf('s0', 0, view, 0), kf('s1', duration, view, 360)];
      easing = 'linear';
      break;
    case 'closeup': {
      const c = { ...CAMERA_ANGLES.closeup.view, target: PRODUCT_TARGET };
      keyframes = [kf('c0', 0, { ...c, azimuth: c.azimuth - 18, distance: c.distance * 1.18 }, -12), kf('c1', duration, { ...c, azimuth: c.azimuth + 14 }, 16)];
      break;
    }
    case 'timeline':
      if (doc.animation.keyframes.length >= 2) {
        // Retime the user's keyframes to the export length.
        const src = doc.animation.keyframes;
        const span = Math.max(1e-3, src[src.length - 1].time);
        keyframes = src.map((k) => ({ ...k, time: (k.time / span) * duration }));
        easing = doc.animation.easing;
      } else {
        keyframes = [kf('t0', 0, view, 0), kf('t1', duration, view, 360)];
        easing = 'linear';
      }
      break;
    default:
      keyframes = buildCinematicMove(shot, view, duration);
      easing = shot === 'orbit' ? 'smooth' : 'easeInOut';
  }
  const f = framingFactor(videoFormat(format).aspect);
  if (f !== 1) keyframes = keyframes.map((k) => ({ ...k, camera: { ...k.camera, distance: k.camera.distance * f } }));
  return { keyframes, easing, duration };
}

/** The scene document the offscreen renderer plays: the shot replaces the timeline. */
export function renderDocument(doc: SceneDocument, shot: Shot): SceneDocument {
  return { ...doc, animation: { ...doc.animation, keyframes: shot.keyframes, easing: shot.easing, duration: shot.duration, loop: false, autoRotate: false } };
}
