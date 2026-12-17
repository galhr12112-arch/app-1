import { PanResponder, type PanResponderInstance } from 'react-native';

const AUTO_SPEED = 0.45; // radians per second
const MAX_VELOCITY = 14;
const DRAG_GAIN = 0.012;
const DECAY_PER_SECOND = 0.04;

/**
 * Turntable physics shared between the touch handler (JS) and the render loop.
 * Kept outside React state on purpose: it changes every frame and must not re-render.
 */
export class TurntableMotion {
  private velocity = 0;
  private dragging = false;
  private lastX = 0;
  private lastT = 0;

  beginDrag(x: number, t: number) {
    this.dragging = true;
    this.velocity = 0;
    this.lastX = x;
    this.lastT = t;
  }

  drag(x: number, t: number) {
    const dt = Math.max(16, t - this.lastT) / 1000;
    const v = ((x - this.lastX) / dt) * DRAG_GAIN;
    this.velocity = Math.max(-MAX_VELOCITY, Math.min(MAX_VELOCITY, v));
    this.lastX = x;
    this.lastT = t;
  }

  endDrag() {
    this.dragging = false;
  }

  /** Advances the simulation and returns the rotation delta (radians) for this frame. */
  step(delta: number, autoRotate: boolean): number {
    const dt = Math.min(delta, 1 / 20);
    const rotation = (this.velocity + (autoRotate && !this.dragging ? AUTO_SPEED : 0)) * dt;
    if (!this.dragging) this.velocity *= Math.pow(DECAY_PER_SECOND, dt);
    return rotation;
  }
}

export function createStageControls(): { motion: TurntableMotion; pan: PanResponderInstance } {
  const motion = new TurntableMotion();
  const pan = PanResponder.create({
    // Claim only clearly horizontal drags (in the capture phase, so the GL view can't take them first);
    // vertical swipes fall through to the parent ScrollView.
    onMoveShouldSetPanResponderCapture: (_, g) => Math.abs(g.dx) > 6 && Math.abs(g.dx) > Math.abs(g.dy) * 1.2,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: (e) => motion.beginDrag(e.nativeEvent.pageX, Date.now()),
    onPanResponderMove: (e) => motion.drag(e.nativeEvent.pageX, Date.now()),
    onPanResponderRelease: () => motion.endDrag(),
    onPanResponderTerminate: () => motion.endDrag(),
  });
  return { motion, pan };
}

/** Prepares a loaded photo texture for display. */
export function prepareTexture<T extends { colorSpace: string; anisotropy: number }>(texture: T, colorSpace: string): T {
  texture.colorSpace = colorSpace;
  texture.anisotropy = 4;
  return texture;
}
