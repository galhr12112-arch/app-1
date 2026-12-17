import { OrbitCameraController } from './cameraController';
import { sampleTimeline, TimelinePlayer } from './timeline';
import type { AnimationSettings, CameraView, SceneDocument } from './types';

export interface GpuCapabilities {
  webgl2: boolean;
  /** Float/half-float colour render targets: required for HDR environment maps, glass transmission and post-processing. */
  floatRenderTargets: boolean;
  maxTextureSize: number;
}

/**
 * Per-studio runtime that changes every frame and therefore lives outside React state:
 * the camera controller, the timeline player and the product's current rotation.
 */
export class StudioEngine {
  readonly camera: OrbitCameraController;
  readonly player: TimelinePlayer;
  productYaw = 0;
  private invalidateFn: (() => void) | null = null;
  private pendingFrame = false;
  private lastSampledTime = -1;

  constructor(doc: SceneDocument) {
    this.camera = new OrbitCameraController(doc.camera.view);
    this.player = new TimelinePlayer(doc.animation.duration, doc.animation.loop);
  }

  attach(invalidate: () => void) {
    this.invalidateFn = invalidate;
    this.requestFrame();
  }
  detach() {
    this.invalidateFn = null;
  }

  /** Ask the (on-demand) render loop for another frame. */
  requestFrame() {
    this.pendingFrame = true;
    this.invalidateFn?.();
  }
  consumeFrameRequest(): boolean {
    const p = this.pendingFrame;
    this.pendingFrame = false;
    return p;
  }

  /** True when the timeline position changed since it was last applied to the camera. */
  timeChanged(): boolean {
    const changed = this.player.time !== this.lastSampledTime;
    this.lastSampledTime = this.player.time;
    return changed;
  }
  markTimeStale() {
    this.lastSampledTime = -1;
  }

  /** User took over the camera: stop timeline playback. */
  interrupt() {
    if (this.player.playing) this.player.pause();
  }

  /**
   * Advances one frame: timeline playback (when ≥2 keyframes), otherwise camera smoothing
   * and turntable rotation. Returns true when another frame is needed.
   */
  step(delta: number, anim: Pick<AnimationSettings, 'keyframes' | 'easing' | 'autoRotate' | 'rotationSpeed'>): boolean {
    const hasTimeline = anim.keyframes.length >= 2;
    const playing = hasTimeline && this.player.tick(delta);
    let moving = false;
    if (hasTimeline && (playing || this.timeChanged())) {
      const sample = sampleTimeline(anim.keyframes, this.player.time, anim.easing);
      if (sample) {
        this.camera.jumpTo(sample.camera);
        this.productYaw = sample.productYaw;
      }
    } else {
      moving = this.camera.update(delta);
    }
    const rotating = !hasTimeline && anim.autoRotate && anim.rotationSpeed !== 0;
    if (rotating) this.productYaw += anim.rotationSpeed * Math.min(delta, 0.1);
    const requested = this.consumeFrameRequest();
    return playing || moving || rotating || requested;
  }

  goTo(view: CameraView, duration = 1.1) {
    this.interrupt();
    this.camera.transitionTo(view, duration);
    this.requestFrame();
  }
}
