import { editShot, planCommercial, productShape, retimeShots } from '@/features/commercial/director';
import { evaluatePlan, shotStartYaws } from '@/features/commercial/evaluate';
import { checkCameraPath, checkFrames, checkGeometry, checkVideo, frameStat, flatness } from '@/features/commercial/qc';
import { STYLE_ORDER } from '@/features/commercial/styles';
import type { CommercialPlan, ProductBounds } from '@/features/commercial/types';

const BOTTLE: ProductBounds = { width: 0.93, height: 1.6, depth: 0.56 };
const BOX: ProductBounds = { width: 1.6, height: 0.7, depth: 1.0 };
const plan = (over: Partial<Parameters<typeof planCommercial>[0]> = {}) => planCommercial({ style: 'luxury', category: 'beauty', duration: 15, seed: 3, bounds: BOTTLE, ...over });
const wrap = (a: number) => ((((a + 180) % 360) + 360) % 360) - 180;

describe('commercial director', () => {
  it('plans a complete 15 s story: opening, reveal, details, showcase, hero', () => {
    const p = plan();
    expect(p.shots.map((s) => s.beat)).toEqual(['opening', 'reveal', 'detail', 'detail', 'showcase', 'hero']);
    expect(p.duration).toBeCloseTo(15, 5);
    // Shots tile the timeline without gaps.
    p.shots.forEach((s, i) => i && expect(s.start).toBeCloseTo(p.shots[i - 1].start + p.shots[i - 1].duration, 5));
    expect(p.shots[0].start).toBe(0);
  });

  it('every length is planned to its exact duration', () => {
    for (const d of [6, 10, 15, 20, 30]) expect(plan({ duration: d }).duration).toBeCloseTo(d, 3);
  });

  it('is deterministic per seed and varies between seeds', () => {
    expect(plan()).toEqual(plan());
    const a = JSON.stringify(plan({ seed: 1 }).shots);
    const others = [2, 3, 4, 5].map((seed) => JSON.stringify(plan({ seed }).shots));
    expect(others.every((o) => o !== a)).toBe(true);
  });

  it('the five styles are different compositions, not recolours', () => {
    const plans = STYLE_ORDER.map((style) => plan({ style, seed: 9 }));
    const signatures = plans.map((p) => p.shots.map((s) => `${s.camera.move}/${s.product.motion}/${s.light.cue}/${s.transition}`).join('|'));
    expect(new Set(signatures).size).toBe(5);
    const layerSets = new Set(plans.map((p) => JSON.stringify(p.layers)));
    expect(layerSets.size).toBeGreaterThan(1);
  });

  it('adapts detail shots to the product shape', () => {
    expect(productShape(BOTTLE)).toBe('tall');
    expect(productShape(BOX)).toBe('wide');
    const tall = plan({ bounds: BOTTLE }).shots.filter((s) => s.beat === 'detail').map((s) => s.label);
    const wide = plan({ bounds: BOX }).shots.filter((s) => s.beat === 'detail').map((s) => s.label);
    expect(tall).not.toEqual(wide);
  });

  it('front mode never spins a single-photo model round to its back', () => {
    for (const style of STYLE_ORDER) {
      for (const seed of [1, 2, 3, 4, 5, 6]) {
        const p = plan({ style, seed, views: 'front' });
        expect(p.shots.some((s) => s.product.motion === 'spinUp')).toBe(false);
        const yaws = shotStartYaws(p);
        for (let t = 0; t <= p.duration; t += 0.05) {
          const f = evaluatePlan(p, t, yaws).primary;
          // Visible side of the product: 0 = photographed front.
          expect(Math.abs(wrap(f.camera.azimuth - f.product.yaw))).toBeLessThan(100);
        }
      }
    }
  });

  it('close-ups always centre on the photographed front', () => {
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const p = plan({ seed, views: 'all', style: 'tech', category: 'tech' });
      const yaws = shotStartYaws(p);
      p.shots.forEach((s) => {
        if (s.beat !== 'detail') return;
        const mid = evaluatePlan(p, s.start + s.duration / 2, yaws).primary;
        expect(Math.abs(wrap(mid.camera.azimuth - mid.product.yaw))).toBeLessThan(25);
      });
    }
  });

  it('the hero shot ends facing the camera', () => {
    for (const style of STYLE_ORDER) {
      const p = plan({ style, views: 'all' });
      const end = evaluatePlan(p, p.duration - 0.001).primary;
      expect(Math.abs(wrap(end.camera.azimuth - end.product.yaw))).toBeLessThan(12);
    }
  });
});

describe('commercial evaluation', () => {
  const p = plan();
  it('animates continuously: camera, product and light change over every second', () => {
    for (let t = 0; t < p.duration - 1; t += 0.5) {
      const a = evaluatePlan(p, t).primary;
      const b = evaluatePlan(p, t + 0.5).primary;
      const changed = Math.abs(a.camera.azimuth - b.camera.azimuth) + Math.abs(a.camera.distance - b.camera.distance) + Math.abs(a.product.yaw - b.product.yaw) + Math.abs(a.product.lift - b.product.lift) + Math.abs(a.light.key - b.light.key) + Math.abs(a.light.keyAzimuth - b.light.keyAzimuth);
      expect(changed).toBeGreaterThan(0.01);
    }
  });

  it('crossfades blend the previous shot', () => {
    const fade = p.shots.findIndex((s, i) => i > 0 && s.transition === 'fade');
    if (fade < 0) return;
    const f = evaluatePlan(p, p.shots[fade].start + 0.1);
    expect(f.secondary?.shotIndex).toBe(fade - 1);
    expect(f.mix).toBeGreaterThan(0);
    expect(f.mix).toBeLessThan(1);
  });

  it('layers are independent: lighting cues do not move the camera', () => {
    const a = editShot(p, 1, { cue: 'strobe' });
    const b = editShot(p, 1, { cue: 'steady' });
    const t = p.shots[1].start + p.shots[1].duration * 0.47;
    const fa = evaluatePlan(a, t).primary;
    const fb = evaluatePlan(b, t).primary;
    expect(fa.camera).toEqual(fb.camera);
    expect(fa.product).toEqual(fb.product);
    expect(fa.light.key).not.toBeCloseTo(fb.light.key, 2);
  });
});

describe('shot editing', () => {
  const p = plan();
  it('a new camera move gets new keyframes', () => {
    const i = p.shots.findIndex((s) => s.beat === 'showcase');
    const next = p.shots[i].camera.move === 'crane' ? 'orbit' : 'crane';
    const e = editShot(p, i, { move: next });
    expect(e.shots[i].camera.move).toBe(next);
    expect(e.shots[i].camera.from).not.toEqual(p.shots[i].camera.from);
  });

  it('duration edits retime the following shots', () => {
    const e = editShot(p, 1, { duration: p.shots[1].duration + 1 });
    expect(e.duration).toBeCloseTo(p.duration + 1, 5);
    expect(e.shots[2].start).toBeCloseTo(p.shots[2].start + 1, 5);
  });

  it('keyframes edited directly are kept', () => {
    const e = editShot(p, 0, { to: { azimuth: 42, distance: 0.8 } });
    expect(e.shots[0].camera.to.azimuth).toBe(42);
    expect(e.shots[0].camera.to.distance).toBe(0.8);
  });

  it('retiming clamps very short shots', () => {
    const short: CommercialPlan = { ...p, shots: p.shots.map((s) => ({ ...s, duration: 0.1 })) };
    expect(retimeShots(short).shots.every((s) => s.duration >= 0.8)).toBe(true);
  });
});

describe('commercial quality control', () => {
  it('fails a flat photo card and paper-thin geometry; passes real volume', () => {
    const card = checkGeometry({ form: 'card', bounds: { width: 1, height: 1.4, depth: 0.05 }, triangles: 12, hasTexture: true, textureSize: 1024 });
    expect(card.find((c) => c.id === 'flat')?.level).toBe('fail');
    const thin = checkGeometry({ form: 'model', bounds: { width: 1, height: 1.4, depth: 0.06 }, triangles: 5000, hasTexture: true, textureSize: 1024 });
    expect(thin.find((c) => c.id === 'flat')?.level).toBe('fail');
    const ok = checkGeometry({ form: 'model', bounds: BOTTLE, triangles: 7000, hasTexture: true, textureSize: 2048, reconstruction: { method: 'generated' } });
    expect(ok.find((c) => c.id === 'flat')?.level).toBe('pass');
    expect(ok.find((c) => c.id === 'hidden')?.level).toBe('warn');
    expect(flatness(BOTTLE)).toBeGreaterThan(0.3);
  });

  it('flags proportions that do not match the photo', () => {
    const c = checkGeometry({ form: 'model', bounds: BOTTLE, triangles: 7000, hasTexture: true, textureSize: 2048, photoAspect: 1.2 });
    expect(c.find((x) => x.id === 'proportions')?.level).toBe('warn');
  });

  it('flags a camera inside the product', () => {
    const base = { t: 0, shot: 0, detail: false, inside: false, inFrame: 1, focusInFrame: true };
    expect(checkCameraPath([base, { ...base, t: 0.1, inside: true }]).find((c) => c.id === 'clipping')?.level).toBe('fail');
    expect(checkCameraPath([base]).find((c) => c.id === 'clipping')?.level).toBe('pass');
  });

  const frame = (v: number, noise = 0) => {
    const a = new Uint8ClampedArray(32 * 32 * 4);
    for (let i = 0; i < a.length; i += 4) a[i] = a[i + 1] = a[i + 2] = Math.max(0, Math.min(255, v + ((i / 4) % 7) * noise));
    return a;
  };

  it('detects black and frozen frames, but not intended fades', () => {
    const stats = [];
    let prev: Uint8ClampedArray | null = null;
    for (let i = 0; i < 20; i++) {
      const f = i < 3 ? frame(0) : i < 12 ? frame(60 + i * 5, 6) : frame(120, 6);
      stats.push(frameStat(f, i * 0.1, prev));
      prev = f;
    }
    const strict = checkFrames(stats, () => false, 0.1);
    expect(strict.find((c) => c.id === 'black')?.level).toBe('fail');
    expect(strict.find((c) => c.id === 'frozen')?.level).toBe('fail');
    const lenient = checkFrames(stats, (t) => t < 0.25, 0.1);
    expect(lenient.find((c) => c.id === 'black')?.level).toBe('pass');
  });

  it('checks the encoded file against what was asked for', () => {
    const want = { width: 1080, height: 1920, frames: 450, duration: 15 };
    const good = checkVideo({ width: 1080, height: 1920, frames: 450, duration: 15, fps: 30 }, want);
    expect(good.every((c) => c.level === 'pass')).toBe(true);
    const bad = checkVideo({ width: 1080, height: 1080, frames: 400, duration: 13.3, fps: 30 }, want);
    expect(bad.filter((c) => c.level === 'fail').length).toBeGreaterThanOrEqual(2);
  });
});
