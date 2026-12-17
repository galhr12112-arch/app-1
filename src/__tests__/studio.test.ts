import { hexToHsl, hslToHex } from '@/components/studio/controls/color';
import { OrbitCameraController } from '@/features/studio/cameraController';
import { StudioEngine } from '@/features/studio/engine';
import { canRedo, canUndo, createHistory, historyReducer, type History } from '@/features/studio/history';
import { CAMERA_ANGLES, MATERIAL_PRESETS } from '@/features/studio/presets';
import { applyLightingPreset, applyMaterialPreset, createDefaultScene, parseScene, sameScene, VIEW_LIMITS } from '@/features/studio/scene';
import { buildCinematicMove, CINEMATIC_MOVES, sampleTimeline, TimelinePlayer } from '@/features/studio/timeline';
import type { CameraView, Keyframe } from '@/features/studio/types';

const hero = CAMERA_ANGLES.hero.view;
const settle = (c: OrbitCameraController) => {
  for (let i = 0; i < 400 && c.update(1 / 60); i++);
};
const fakeCamera = () => ({
  position: { x: 0, y: 0, z: 0, set(x: number, y: number, z: number) { this.x = x; this.y = y; this.z = z; } },
  fov: 0,
  lookAt: jest.fn(),
  updateProjectionMatrix: jest.fn(),
});

describe('parseScene', () => {
  it('returns defaults for missing or malformed data', () => {
    expect(parseScene(null, { hasPhoto: true })).toEqual(createDefaultScene({ hasPhoto: true }));
    expect(parseScene('nope', { hasPhoto: false }).product.form).toBe('bottle');
  });

  it('round-trips a valid document', () => {
    const doc = applyMaterialPreset(createDefaultScene({ hasPhoto: true }), 'glass');
    expect(sameScene(parseScene(JSON.parse(JSON.stringify(doc)), { hasPhoto: true }), doc)).toBe(true);
  });

  it('clamps out-of-range and rejects unknown values', () => {
    const raw = JSON.parse(JSON.stringify(createDefaultScene({ hasPhoto: true })));
    raw.material.roughness = 9;
    raw.material.color = 'red; drop table';
    raw.product.form = 'spaceship';
    raw.camera.view.distance = 1000;
    raw.animation.keyframes = [{ id: 'x', time: 'soon' }];
    const doc = parseScene(raw, { hasPhoto: true });
    expect(doc.material.roughness).toBe(1);
    expect(doc.material.color).toMatch(/^#[0-9A-Fa-f]{6}$/);
    expect(doc.product.form).toBe('card');
    expect(doc.camera.view.distance).toBe(VIEW_LIMITS.distance[1]);
    expect(doc.animation.keyframes.every((k) => Number.isFinite(k.time))).toBe(true);
  });

  it('compares scenes independent of key order', () => {
    const doc = createDefaultScene({ hasPhoto: true });
    const { background, ...rest } = doc.lighting;
    const reordered = { ...doc, lighting: { background, ...rest } };
    expect(sameScene(reordered, doc)).toBe(true);
    expect(sameScene({ ...doc, material: { ...doc.material, roughness: 0.5 } }, doc)).toBe(false);
  });

  it('applies presets', () => {
    const doc = applyMaterialPreset(createDefaultScene({ hasPhoto: false }), 'metal');
    expect(doc.material).toEqual({ preset: 'metal', ...MATERIAL_PRESETS.metal.settings });
    const lit = applyLightingPreset(doc, 'noir');
    expect(lit.lighting.preset).toBe('noir');
    expect(lit.lighting.shadows).toBe(doc.lighting.shadows);
  });
});

describe('history', () => {
  const step = (h: History<number>, a: Parameters<typeof historyReducer<number>>[1]) => historyReducer(h, a);

  it('collapses previews into a single undo step', () => {
    let h = createHistory(0);
    h = step(h, { type: 'preview', next: 1 });
    h = step(h, { type: 'preview', next: 2 });
    h = step(h, { type: 'commit' });
    expect(h.present).toBe(2);
    expect(h.past).toEqual([0]);
    h = step(h, { type: 'undo' });
    expect(h.present).toBe(0);
    expect(canRedo(h)).toBe(true);
    h = step(h, { type: 'redo' });
    expect(h.present).toBe(2);
  });

  it('undo cancels an in-flight preview; new commits clear redo', () => {
    let h = step(createHistory(0), { type: 'commit', next: 1 });
    h = step(h, { type: 'preview', next: 5 });
    h = step(h, { type: 'undo' });
    expect(h.present).toBe(1);
    h = step(h, { type: 'undo' });
    expect(h.present).toBe(0);
    h = step(h, { type: 'commit', next: 7 });
    expect(canRedo(h)).toBe(false);
    expect(canUndo(h)).toBe(true);
  });
});

describe('OrbitCameraController', () => {
  it('orbits, zooms and respects limits', () => {
    const c = new OrbitCameraController(hero);
    c.orbit(100, 0, 400);
    expect(c.view.azimuth).toBeLessThan(hero.azimuth);
    c.orbit(0, 100000, 400); // drag down → look from above
    expect(c.view.polar).toBe(VIEW_LIMITS.polar[0]);
    c.zoom(1000);
    expect(c.view.distance).toBe(VIEW_LIMITS.distance[0]);
    c.zoom(NaN);
    expect(c.view.distance).toBe(VIEW_LIMITS.distance[0]);
  });

  it('pans the target in the screen plane', () => {
    const c = new OrbitCameraController({ ...hero, azimuth: 0, polar: 90 });
    c.pan(-100, 0, 400); // drag left → target moves right (+x) for a camera on +z
    expect(c.view.target[0]).toBeGreaterThan(hero.target[0]);
    expect(c.view.target[2]).toBeCloseTo(hero.target[2]);
  });

  it('damps towards the goal and settles', () => {
    const c = new OrbitCameraController(hero);
    c.zoom(2);
    expect(c.update(1 / 60)).toBe(true);
    expect(c.rendered.distance).toBeGreaterThan(c.view.distance);
    settle(c);
    expect(c.isMoving).toBe(false);
    expect(c.rendered.distance).toBeCloseTo(hero.distance / 2, 3);
  });

  it('transitions along the shortest azimuth path', () => {
    const c = new OrbitCameraController({ ...hero, azimuth: 350 });
    c.transitionTo({ ...hero, azimuth: 10 }, 1);
    c.update(0.5);
    const mid = c.rendered.azimuth;
    expect(mid).toBeGreaterThan(350);
    expect(mid).toBeLessThan(371);
    settle(c);
    expect(c.rendered.azimuth).toBeCloseTo(370);
  });

  it('places the camera on a sphere around the target', () => {
    const c = new OrbitCameraController({ azimuth: 0, polar: 90, distance: 5, target: [0, 1, 0], fov: 40 });
    const cam = fakeCamera();
    c.apply(cam);
    expect(cam.position.z).toBeCloseTo(5);
    expect(cam.position.y).toBeCloseTo(1);
    expect(cam.fov).toBe(40);
    expect(cam.updateProjectionMatrix).toHaveBeenCalled();
  });
});

describe('timeline', () => {
  const kf = (time: number, azimuth: number, yaw = 0): Keyframe => ({ id: `k${time}`, time, camera: { ...hero, azimuth }, productYaw: yaw });
  const keys = [kf(0, 0), kf(2, 90, 45), kf(4, 180, 90)];

  it('passes through keyframes and holds at the ends', () => {
    for (const easing of ['linear', 'easeInOut', 'smooth'] as const) {
      expect(sampleTimeline(keys, 2, easing)?.camera.azimuth).toBeCloseTo(90);
      expect(sampleTimeline(keys, -1, easing)?.camera.azimuth).toBe(0);
      expect(sampleTimeline(keys, 9, easing)?.productYaw).toBe(90);
    }
    expect(sampleTimeline(keys, 1, 'linear')?.camera.azimuth).toBeCloseTo(45);
    expect(sampleTimeline([], 1, 'linear')).toBeNull();
  });

  it('plays, loops and stops', () => {
    const p = new TimelinePlayer(2, true);
    p.play();
    p.tick(0.1);
    expect(p.time).toBeCloseTo(0.1);
    for (let i = 0; i < 25; i++) p.tick(0.1);
    expect(p.playing).toBe(true);
    expect(p.time).toBeLessThan(2);
    p.configure(2, false);
    for (let i = 0; i < 30; i++) p.tick(0.1);
    expect(p.playing).toBe(false);
    expect(p.time).toBe(2);
  });

  it('builds valid cinematic moves', () => {
    for (const m of CINEMATIC_MOVES) {
      const frames = buildCinematicMove(m.key, hero, 8);
      expect(frames.length).toBeGreaterThanOrEqual(2);
      expect(frames[0].time).toBe(0);
      expect(frames[frames.length - 1].time).toBe(8);
      expect(new Set(frames.map((f) => f.id)).size).toBe(frames.length);
    }
  });
});

describe('StudioEngine.step', () => {
  const anim = { keyframes: [] as Keyframe[], easing: 'smooth' as const, autoRotate: true, rotationSpeed: 30 };

  it('rotates the turntable and keeps requesting frames', () => {
    const e = new StudioEngine(createDefaultScene({ hasPhoto: true }));
    expect(e.step(0.5, anim)).toBe(true);
    expect(e.productYaw).toBeCloseTo(3); // delta capped at 0.1s
  });

  it('goes idle when nothing moves', () => {
    const e = new StudioEngine(createDefaultScene({ hasPhoto: true }));
    e.step(0.016, { ...anim, autoRotate: false });
    expect(e.step(0.016, { ...anim, autoRotate: false })).toBe(false);
  });

  it('drives the camera from the timeline while playing and stops when interrupted', () => {
    const e = new StudioEngine(createDefaultScene({ hasPhoto: true }));
    const view = (azimuth: number): CameraView => ({ ...hero, azimuth });
    const keyframes: Keyframe[] = [
      { id: 'a', time: 0, camera: view(0), productYaw: 0 },
      { id: 'b', time: 8, camera: view(80), productYaw: 0 },
    ];
    e.player.play();
    for (let i = 0; i < 40; i++) e.step(0.1, { ...anim, keyframes, easing: 'linear' });
    expect(e.camera.view.azimuth).toBeCloseTo(40, 0);
    e.interrupt();
    expect(e.player.playing).toBe(false);
  });
});

describe('colour helpers', () => {
  it('round-trips hex ↔ hsl', () => {
    for (const hex of ['#FF0000', '#3FD8F2', '#8B6CFF', '#000000', '#FFFFFF']) {
      const [h, s, l] = hexToHsl(hex);
      const back = hexToHsl(hslToHex(h, s, l));
      expect(Math.abs(back[2] - l)).toBeLessThanOrEqual(1);
    }
    expect(hslToHex(0, 100, 50)).toBe('#FF0000');
  });
});
