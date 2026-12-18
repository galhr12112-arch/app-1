/**
 * Real-time preview of a commercial (browser / WebView). It renders the actual plan with the
 * same stage and frame pipeline as the export, at preview resolution and without motion-blur
 * sub-frames, so what plays here is what the MP4 will contain.
 */
import { loadProduct, CommercialSet, preflightChecks, type LoadedProduct, type ProductInput } from './render';
import type { GeometryInfo, QcCheck } from './qc';
import type { CommercialPlan, ProductBounds } from './types';

export interface PlayerState {
  time: number;
  playing: boolean;
  /** Frames actually drawn per second (shows when the device cannot keep up). */
  fps: number;
}

export class CommercialPlayer {
  private set: CommercialSet | null = null;
  private time = 0;
  private playing = false;
  private raf = 0;
  private last = 0;
  private fpsWindow = { t: 0, n: 0, fps: 0 };
  private dirty = true;
  private disposed = false;
  private stateTimer = 0;

  private constructor(
    private loaded: LoadedProduct,
    private onState: (s: PlayerState) => void,
  ) {}

  static async create(input: ProductInput, canvas: HTMLCanvasElement, width: number, height: number, onState: (s: PlayerState) => void) {
    const loaded = await loadProduct(input, width, height, canvas);
    const player = new CommercialPlayer(loaded, onState);
    player.loop = player.loop.bind(player);
    player.raf = requestAnimationFrame(player.loop);
    return player;
  }

  get bounds(): ProductBounds {
    return this.loaded.bounds;
  }

  get geometry(): GeometryInfo {
    return this.loaded.geometry;
  }

  get plan(): CommercialPlan | null {
    return this.set?.plan ?? null;
  }

  setPlan(plan: CommercialPlan) {
    if (!this.set) {
      const { width, height } = this.loaded.canvas;
      this.set = new CommercialSet(this.loaded, plan, { width, height, motionSamples: 1 });
    } else this.set.setPlan(plan);
    if (this.time > plan.duration) this.time = 0;
    this.dirty = true;
  }

  /** Changes the preview resolution (aspect ratio changes). */
  setSize(width: number, height: number) {
    if (this.set) this.set.setSize(width, height, 1);
    else this.loaded.setSize(width, height);
    this.dirty = true;
  }

  play() {
    if (this.set && this.time >= this.set.plan.duration - 1e-3) this.time = 0;
    this.playing = true;
    this.last = performance.now();
    this.emit();
  }

  pause() {
    this.playing = false;
    this.emit();
  }

  seek(t: number) {
    const d = this.set?.plan.duration ?? 0;
    this.time = Math.max(0, Math.min(d, t));
    this.dirty = true;
    this.emit();
  }

  /** Geometry and camera-path checks for the current plan. */
  checks(): QcCheck[] {
    if (!this.set) return [];
    return preflightChecks(this.loaded.geometry, this.set.stage, this.loaded.camera, this.set.plan);
  }

  private emit() {
    this.onState({ time: this.time, playing: this.playing, fps: this.fpsWindow.fps });
  }

  private loop(now: number) {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.loop);
    if (!this.set) return;
    if (this.playing) {
      // Real time: if a frame takes longer to draw, the preview skips ahead instead of slowing down.
      this.time += Math.min(0.25, (now - this.last) / 1000);
      this.last = now;
      if (this.time >= this.set.plan.duration) {
        this.time = this.set.plan.duration;
        this.playing = false;
      }
      this.dirty = true;
    }
    if (!this.dirty) return;
    this.dirty = false;
    this.set.renderFrame(this.time, 30);
    this.fpsWindow.n++;
    if (now - this.fpsWindow.t > 1000) {
      this.fpsWindow = { t: now, n: 0, fps: Math.round((this.fpsWindow.n * 1000) / Math.max(1, now - this.fpsWindow.t)) };
    }
    if (now - this.stateTimer > 100 || !this.playing) {
      this.stateTimer = now;
      this.emit();
    }
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.set?.dispose();
    this.loaded.unmount();
  }
}
