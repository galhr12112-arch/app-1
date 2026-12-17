import { clampBox, initialBox, toImageRect } from '@/components/ai/cropMath';
import { fitModel } from '@/components/studio/engine/modelFit';
import { AiClient, isActive, pollDelayMs, toAiError, type GenerationJob } from '@/features/ai/client';
import { formatFromSource, frameFileName, sourceFileName, syncJobsIntoAssets } from '@/features/ai/sync';
import { emptyAssets, parseAssets, withModel } from '@/features/projects/assets';
import { applyCreativePreset, CREATIVE_PRESETS } from '@/features/studio/creativePresets';
import { applyModelAsset, createDefaultScene, parseScene, sameScene } from '@/features/studio/scene';
import { sampleTimeline } from '@/features/studio/timeline';
import { bitrateFor, VIDEO_FORMATS, videoSize } from '@/features/video/formats';
import { buildShot, framingFactor, renderDocument, VIDEO_SHOTS } from '@/features/video/shots';

const job = (over: Partial<GenerationJob> = {}): GenerationJob => ({
  id: '11111111-1111-4111-8111-111111111111',
  projectId: 'p',
  kind: 'model',
  provider: 'fal',
  model: 'fal-ai/trellis-2',
  status: 'succeeded',
  progress: 100,
  error: null,
  outputPath: 'u/p/model-1.glb',
  outputUrl: 'https://x/model.glb',
  sourcePath: 'u/p/ai-source-1.jpg',
  options: {},
  estimatedCostUsd: 0.3,
  createdAt: '2026-12-17T10:00:00.000Z',
  completedAt: '2026-12-17T10:02:00.000Z',
  ...over,
});

describe('creative presets', () => {
  it('defines the seven requested looks with distinct real parameters', () => {
    expect(CREATIVE_PRESETS.map((p) => p.label)).toEqual(['Luxury Product', 'Fashion Commercial', 'Minimal Studio', 'Cinematic Dark', 'Futuristic Product', 'Beauty & Cosmetics', 'Premium Technology']);
    const base = createDefaultScene({ hasPhoto: false });
    const results = CREATIVE_PRESETS.map((p) => applyCreativePreset(base, p.key));
    // Every preset changes lighting, backdrop, material, lens and camera animation.
    for (const [i, r] of results.entries()) {
      const p = CREATIVE_PRESETS[i];
      expect(r.lighting.background).toBe(p.lighting.overrides.background);
      expect(r.lighting.backgroundTop).toBe(p.lighting.overrides.backgroundTop);
      expect(r.material.preset).toBe(p.material.base);
      expect(r.camera.view.fov).toBe(p.lens.fov);
      expect(r.camera.dof.enabled).toBe(p.lens.dof.enabled);
      expect(r.animation.keyframes.length).toBeGreaterThanOrEqual(2);
      expect(r.animation.duration).toBe(p.motion.duration);
      expect(r.animation.keyframes.every((k) => k.camera.fov === p.lens.fov)).toBe(true);
      expect(p.videoPrompt.length).toBeGreaterThan(40);
    }
    // No two looks produce the same scene.
    for (let a = 0; a < results.length; a++) for (let b = a + 1; b < results.length; b++) expect(sameScene(results[a], results[b])).toBe(false);
  });

  it('keeps a generated model’s scanned materials unless it is in studio material mode', () => {
    const withModelDoc = applyModelAsset(createDefaultScene({ hasPhoto: false }), 'ai-1');
    const r = applyCreativePreset(withModelDoc, 'luxury');
    expect(r.material).toEqual(withModelDoc.material);
    expect(r.product).toEqual(withModelDoc.product);
    const studio = { ...withModelDoc, product: { ...withModelDoc.product, model: { ...withModelDoc.product.model!, materialMode: 'studio' as const } } };
    expect(applyCreativePreset(studio, 'luxury').material.preset).toBe('glossy');
  });

  it('produces documents that survive the scene validator', () => {
    for (const p of CREATIVE_PRESETS) {
      const doc = applyCreativePreset(createDefaultScene({ hasPhoto: true }), p.key);
      expect(sameScene(parseScene(JSON.parse(JSON.stringify(doc)), { hasPhoto: true }), doc)).toBe(true);
    }
  });
});

describe('scene model form', () => {
  it('validates model settings and falls back when the model is missing', () => {
    const doc = applyModelAsset(createDefaultScene({ hasPhoto: false }), 'imp-abc');
    expect(doc.product.form).toBe('model');
    expect(parseScene(JSON.parse(JSON.stringify(doc)), { hasPhoto: false }).product.model?.assetId).toBe('imp-abc');
    const broken = JSON.parse(JSON.stringify(doc));
    broken.product.model = { assetId: '../../etc', materialMode: 'x', scale: 99 };
    const parsed = parseScene(broken, { hasPhoto: false });
    expect(parsed.product.form).not.toBe('model');
    expect(parsed.product.model).toBeNull();
  });
});

describe('modelFit', () => {
  it('scales uniformly to the studio frame and stands the model on the floor', () => {
    const tall = fitModel({ min: [-1, 2, -1], max: [1, 10, 1] });
    expect(tall.scale).toBeCloseTo(1.6 / 8);
    expect(tall.offset).toEqual([-0, -2, -0]);
    const wide = fitModel({ min: [0, 0, 0], max: [10, 1, 2] });
    expect(wide.scale).toBeCloseTo(1.7 / 10);
    expect(wide.offset).toEqual([-5, -0, -1]);
    expect(fitModel({ min: [0, 0, 0], max: [0, 0, 0] })).toEqual({ scale: 1, offset: [0, 0, 0] });
  });
});

describe('crop math', () => {
  it('starts centred, clamps to the image and converts to source pixels', () => {
    const b = initialBox(400, 300);
    expect(b.size).toBeCloseTo(270);
    expect(b.x).toBeCloseTo(65);
    expect(clampBox({ x: -50, y: 290, size: 1000 }, 400, 300)).toEqual({ x: 0, y: 0, size: 300 });
    expect(clampBox({ x: 390, y: 0, size: 10 }, 400, 300)).toEqual({ x: 352, y: 0, size: 48 });
    expect(toImageRect({ x: 100, y: 50, size: 200 }, 400, 4000, 3000)).toEqual({ originX: 1000, originY: 500, width: 2000, height: 2000 });
    const edge = toImageRect({ x: 200, y: 100, size: 200 }, 400, 4001, 3001);
    expect(edge.originX + edge.width).toBeLessThanOrEqual(4001);
    expect(edge.originY + edge.height).toBeLessThanOrEqual(3001);
  });
});

describe('video shots', () => {
  const doc = createDefaultScene({ hasPhoto: false });

  it('360° spin is a seamless linear full turn', () => {
    const s = buildShot(doc, 'spin', 8, '1:1');
    expect(s.easing).toBe('linear');
    expect(sampleTimeline(s.keyframes, 0, s.easing)!.productYaw).toBe(0);
    expect(sampleTimeline(s.keyframes, 4, s.easing)!.productYaw).toBeCloseTo(180);
    // The frame after the last rendered one (t = duration) equals frame 0 modulo 360.
    expect(sampleTimeline(s.keyframes, 8, s.easing)!.productYaw % 360).toBe(0);
  });

  it('every shot is deterministic, spans the duration and pulls back for vertical video', () => {
    for (const { key } of VIDEO_SHOTS) {
      const square = buildShot(doc, key, 10, '1:1');
      const tall = buildShot(doc, key, 10, '9:16');
      expect(square.keyframes.length).toBeGreaterThanOrEqual(2);
      expect(square.keyframes[square.keyframes.length - 1].time).toBeCloseTo(10);
      expect(tall.keyframes[0].camera.distance / square.keyframes[0].camera.distance).toBeCloseTo(framingFactor(9 / 16));
      const a = sampleTimeline(square.keyframes, 3.3, square.easing);
      const b = sampleTimeline(buildShot(doc, key, 10, '1:1').keyframes, 3.3, square.easing);
      expect(a).toEqual(b);
    }
    expect(framingFactor(16 / 9)).toBe(1);
  });

  it('retimes the user timeline and replaces the animation for rendering', () => {
    const withTimeline = applyCreativePreset(doc, 'tech'); // has an 8s orbit
    const s = buildShot(withTimeline, 'timeline', 15, '16:9');
    expect(s.keyframes[s.keyframes.length - 1].time).toBeCloseTo(15);
    const r = renderDocument(withTimeline, s);
    expect(r.animation).toMatchObject({ duration: 15, loop: false, autoRotate: false });
    expect(r.lighting).toEqual(withTimeline.lighting);
  });

  it('has social formats with even H.264-friendly sizes and sane bitrates', () => {
    expect(VIDEO_FORMATS.map((f) => f.key)).toEqual(['9:16', '1:1', '16:9']);
    expect(videoSize('9:16', 'fhd')).toEqual([1080, 1920]);
    expect(videoSize('16:9', 'hd')).toEqual([1280, 720]);
    for (const f of VIDEO_FORMATS) for (const [w, h] of Object.values(f.size)) expect(w % 2 + (h % 2)).toBe(0);
    expect(bitrateFor(1080, 1920)).toBeLessThanOrEqual(12e6);
    expect(bitrateFor(720, 720)).toBeGreaterThanOrEqual(3e6);
  });
});

describe('AI job sync', () => {
  it('adds each succeeded job once, with the right asset kind', () => {
    const video = job({ id: '22222222-2222-4222-8222-222222222222', kind: 'video', model: 'fal-ai/kling-video/v2.6/pro/image-to-video', outputPath: 'u/p/video-2.mp4', sourcePath: `u/p/${frameFileName('9:16', 'abc')}`, options: { duration: 10 } });
    const running = job({ id: '33333333-3333-4333-8333-333333333333', status: 'running', outputPath: null });
    const next = syncJobsIntoAssets(emptyAssets(), [job(), video, running], () => 'Label')!;
    expect(next.models).toHaveLength(1);
    expect(next.models[0]).toMatchObject({ id: `ai-${job().id}`, source: 'ai', path: 'u/p/model-1.glb', jobId: job().id });
    expect(next.videos[0]).toMatchObject({ source: 'ai', format: '9:16', durationSec: 10 });
    expect(syncJobsIntoAssets(next, [job(), video], () => 'Label')).toBeNull();
    // Round-trips through the stored JSON validator.
    expect(parseAssets(JSON.parse(JSON.stringify(next)))).toEqual(next);
  });

  it('encodes the target aspect in frame names and uses safe file names', () => {
    expect(formatFromSource(frameFileName('16:9', 'x'))).toBe('16:9');
    expect(formatFromSource(frameFileName('1:1', 'x'))).toBe('1:1');
    expect(formatFromSource('u/p/whatever.jpg')).toBe('1:1');
    expect(sourceFileName('abc')).toMatch(/^ai-source-abc\.jpg$/);
    expect(withModel(emptyAssets(), { id: 'a', path: 'p', name: 'n', source: 'import', createdAt: 'x' }).models).toHaveLength(1);
  });
});

describe('AI client', () => {
  it('maps function errors to clear messages', async () => {
    const http = (status: number, body: unknown) => ({ name: 'FunctionsHttpError', message: 'x', context: { status, json: async () => body } });
    await expect(toAiError(http(503, { error: { code: 'not_configured', message: 'Set FAL_KEY' } }))).resolves.toMatchObject({ code: 'not_configured', message: 'Set FAL_KEY', status: 503 });
    await expect(toAiError(http(404, null))).resolves.toMatchObject({ code: 'function_unavailable' });
    await expect(toAiError({ name: 'FunctionsFetchError', message: 'x' })).resolves.toMatchObject({ code: 'network' });
    await expect(toAiError({ name: 'FunctionsRelayError', message: 'x' })).resolves.toMatchObject({ code: 'function_unavailable' });
  });

  it('refuses to run without the cloud backend instead of faking a result', async () => {
    const client = new AiClient(null);
    expect(client.available).toBe(false);
    await expect(client.create({ kind: 'model', projectId: 'p', sourcePath: 's' })).rejects.toMatchObject({ code: 'no_cloud' });
  });

  it('calls the edge function with the action and typed body', async () => {
    const invoke = jest.fn(async () => ({ data: { job: job({ status: 'queued' }) }, error: null }));
    const client = new AiClient({ functions: { invoke } } as never);
    const created = await client.create({ kind: 'model', projectId: 'p', sourcePath: 'u/p/ai-source-1.jpg', options: { textured: true } });
    expect(invoke).toHaveBeenCalledWith('ai-generate', { body: { action: 'create', kind: 'model', projectId: 'p', sourcePath: 'u/p/ai-source-1.jpg', options: { textured: true } } });
    expect(isActive(created.status)).toBe(true);
  });

  it('backs off polling for long jobs and on errors', () => {
    expect(pollDelayMs(0)).toBe(3000);
    expect(pollDelayMs(10)).toBe(5000);
    expect(pollDelayMs(30)).toBe(8000);
    expect(pollDelayMs(0, 2)).toBe(12000);
    expect(pollDelayMs(30, 9)).toBe(30000);
  });
});
