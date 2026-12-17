import { clamp, VIEW_LIMITS } from './scene';
import type { CameraView } from './types';

const DEG = Math.PI / 180;

/** Minimal camera surface so this module stays independent of Three.js (and unit-testable). */
export interface CameraLike {
  position: { set(x: number, y: number, z: number): unknown };
  lookAt(x: number, y: number, z: number): void;
  fov: number;
  updateProjectionMatrix(): void;
}

export const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

const copyView = (v: CameraView): CameraView => ({ ...v, target: [v.target[0], v.target[1], v.target[2]] });

function lerpView(a: CameraView, b: CameraView, t: number): CameraView {
  const l = (x: number, y: number) => x + (y - x) * t;
  return {
    azimuth: l(a.azimuth, b.azimuth),
    polar: l(a.polar, b.polar),
    distance: l(a.distance, b.distance),
    target: [l(a.target[0], b.target[0]), l(a.target[1], b.target[1]), l(a.target[2], b.target[2])],
    fov: l(a.fov, b.fov),
  };
}

function viewDelta(a: CameraView, b: CameraView): number {
  return (
    Math.abs(a.azimuth - b.azimuth) +
    Math.abs(a.polar - b.polar) +
    Math.abs(a.distance - b.distance) * 10 +
    Math.abs(a.fov - b.fov) +
    (Math.abs(a.target[0] - b.target[0]) + Math.abs(a.target[1] - b.target[1]) + Math.abs(a.target[2] - b.target[2])) * 10
  );
}

/**
 * Orbit / pan / zoom camera with critically-damped smoothing and eased transitions.
 * Gestures move the *goal*; every frame `update()` glides the current view towards it.
 */
export class OrbitCameraController {
  private current: CameraView;
  private goal: CameraView;
  private tween: { from: CameraView; to: CameraView; elapsed: number; duration: number } | null = null;
  /** Higher = snappier follow. */
  damping = 12;

  constructor(initial: CameraView) {
    this.current = copyView(initial);
    this.goal = copyView(initial);
  }

  /** The settled view (what gets saved / captured into keyframes). */
  get view(): CameraView {
    return copyView(this.tween ? this.tween.to : this.goal);
  }

  /** The view currently on screen (may be mid-transition). */
  get rendered(): CameraView {
    return copyView(this.current);
  }

  private constrain(v: CameraView): CameraView {
    return {
      azimuth: v.azimuth,
      polar: clamp(v.polar, VIEW_LIMITS.polar[0], VIEW_LIMITS.polar[1]),
      distance: clamp(v.distance, VIEW_LIMITS.distance[0], VIEW_LIMITS.distance[1]),
      target: v.target.map((x) => clamp(x, -VIEW_LIMITS.target, VIEW_LIMITS.target)) as [number, number, number],
      fov: clamp(v.fov, VIEW_LIMITS.fov[0], VIEW_LIMITS.fov[1]),
    };
  }

  /** Ends any transition, keeping the goal where the camera is heading. */
  private settleTween() {
    if (this.tween) {
      this.goal = copyView(this.current);
      this.tween = null;
    }
  }

  orbit(dxPx: number, dyPx: number, viewportHeightPx: number) {
    this.settleTween();
    const k = 220 / Math.max(200, viewportHeightPx); // degrees per pixel, normalised by viewport
    this.goal = this.constrain({ ...this.goal, azimuth: this.goal.azimuth - dxPx * k, polar: this.goal.polar - dyPx * k });
  }

  /** Moves the target in the camera's screen plane. */
  pan(dxPx: number, dyPx: number, viewportHeightPx: number) {
    this.settleTween();
    const g = this.goal;
    const worldPerPx = (2 * g.distance * Math.tan((g.fov * DEG) / 2)) / Math.max(1, viewportHeightPx);
    const az = g.azimuth * DEG;
    const po = g.polar * DEG;
    // Camera basis: right = (cos az, 0, -sin az); up ≈ (-cos po·sin az, sin po, -cos po·cos az)
    const right = [Math.cos(az), 0, -Math.sin(az)];
    const up = [-Math.cos(po) * Math.sin(az), Math.sin(po), -Math.cos(po) * Math.cos(az)];
    const t = g.target;
    const x = -dxPx * worldPerPx;
    const y = dyPx * worldPerPx;
    this.goal = this.constrain({
      ...g,
      target: [t[0] + right[0] * x + up[0] * y, t[1] + right[1] * x + up[1] * y, t[2] + right[2] * x + up[2] * y],
    });
  }

  /** scale > 1 zooms in (pinch out). */
  zoom(scale: number) {
    if (!Number.isFinite(scale) || scale <= 0) return;
    this.settleTween();
    this.goal = this.constrain({ ...this.goal, distance: this.goal.distance / scale });
  }

  setFov(fov: number) {
    this.settleTween();
    this.goal = this.constrain({ ...this.goal, fov });
  }

  /** Eased transition to a view, taking the shortest way around. */
  transitionTo(view: CameraView, durationSec = 1.1) {
    const from = copyView(this.current);
    const to = this.constrain(copyView(view));
    // Pick the azimuth equivalent (±360·n) closest to where we are.
    to.azimuth = to.azimuth + Math.round((from.azimuth - to.azimuth) / 360) * 360;
    if (durationSec <= 0) return this.jumpTo(to);
    this.tween = { from, to, elapsed: 0, duration: durationSec };
    this.goal = copyView(to);
  }

  /** Instant placement (used by timeline playback). */
  jumpTo(view: CameraView) {
    this.tween = null;
    this.current = this.constrain(copyView(view));
    this.goal = copyView(this.current);
  }

  get isMoving(): boolean {
    return this.tween !== null || viewDelta(this.current, this.goal) > 0.001;
  }

  /** Advances smoothing/transition. Returns true while the camera is still moving. */
  update(deltaSec: number): boolean {
    const dt = Math.min(Math.max(deltaSec, 0), 0.1);
    if (this.tween) {
      this.tween.elapsed += dt;
      const t = Math.min(1, this.tween.elapsed / this.tween.duration);
      this.current = lerpView(this.tween.from, this.tween.to, easeInOutCubic(t));
      if (t >= 1) {
        this.current = copyView(this.tween.to);
        this.tween = null;
      }
      return true;
    }
    if (viewDelta(this.current, this.goal) <= 0.001) {
      this.current = copyView(this.goal);
      return false;
    }
    const alpha = 1 - Math.exp(-this.damping * dt);
    this.current = lerpView(this.current, this.goal, alpha);
    return true;
  }

  apply(camera: CameraLike) {
    const v = this.current;
    const az = v.azimuth * DEG;
    const po = v.polar * DEG;
    const [tx, ty, tz] = v.target;
    camera.position.set(
      tx + v.distance * Math.sin(po) * Math.sin(az),
      ty + v.distance * Math.cos(po),
      tz + v.distance * Math.sin(po) * Math.cos(az),
    );
    camera.lookAt(tx, ty, tz);
    if (camera.fov !== v.fov) {
      camera.fov = v.fov;
      camera.updateProjectionMatrix();
    }
  }
}
