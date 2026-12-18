/**
 * Free cloud models hosted as public Hugging Face Spaces (ZeroGPU). Each person's device calls
 * them directly with its own free allowance; an optional free Hugging Face token raises it.
 * These are community/vendor demos: they can queue, sleep, change their API or disappear, so
 * every result is validated and every failure is reported as what it is.
 */
import type { FreeAiErrorCode, FreeEngine3D, Space3DRequest, SpaceVideoRequest } from './protocol';

export interface SpaceCall {
  space: string;
  endpoint: string;
  /** Named arguments or positional list; the string IMAGE marks where the photo goes. */
  args: Record<string, unknown> | unknown[];
  /** Picks the result file from the endpoint's output list. */
  pick: (data: unknown[]) => SpaceFile | null;
  /** Rough GPU time in seconds, for the progress estimate. */
  expectedSeconds: number;
  /** Endpoint to call first so the Space keeps per-user state (TRELLIS stores work per session). */
  session?: string;
  /** The Space's own photo preparation (background removal, centring); its output replaces the photo. */
  preprocess?: { endpoint: string; arg: string };
}

export interface SpaceFile {
  url: string;
  path?: string;
  orig_name?: string;
}

export const IMAGE = '__SPIN3D_IMAGE__';

export interface FreeEngineInfo {
  key: FreeEngine3D;
  label: string;
  space: string;
  detail: string;
  license: string;
}

export const FREE_3D_ENGINES: FreeEngineInfo[] = [
  { key: 'trellis', label: 'TRELLIS', space: 'trellis-community/TRELLIS', detail: 'Full 360° textured model, works without an account', license: 'MIT' },
  { key: 'trellis2', label: 'TRELLIS.2', space: 'microsoft/TRELLIS.2', detail: 'Best quality, full 360° textured model', license: 'MIT' },
  { key: 'hunyuan3d2', label: 'Hunyuan3D 2', space: 'tencent/Hunyuan3D-2', detail: 'Detailed shape and texture', license: 'Tencent Hunyuan Community License (not for use in the EU, UK or South Korea)' },
  { key: 'sf3d', label: 'Stable Fast 3D', space: 'stabilityai/stable-fast-3d', detail: 'Fastest, simpler shape', license: 'Stability AI Community License' },
];

export const FREE_VIDEO_SPACE = { label: 'LTX-Video', space: 'Lightricks/ltx-video-distilled', license: 'LTX-Video Open Weights License' };

const asFile = (v: unknown): SpaceFile | null => {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  if (typeof o.url === 'string') return o as unknown as SpaceFile;
  if (o.video) return asFile(o.video);
  if (o.value) return asFile(o.value);
  return null;
};

export function space3DCall(req: Pick<Space3DRequest, 'engine' | 'detail'>): SpaceCall {
  const high = req.detail === 'high';
  switch (req.engine) {
    case 'trellis':
      return {
        space: 'trellis-community/TRELLIS',
        endpoint: '/generate_and_extract_glb',
        session: '/start_session',
        preprocess: { endpoint: '/preprocess_image', arg: 'image' },
        args: {
          image: IMAGE,
          multiimages: [],
          seed: 0,
          ss_guidance_strength: 7.5,
          ss_sampling_steps: 12,
          slat_guidance_strength: 3,
          slat_sampling_steps: 12,
          multiimage_algo: 'stochastic',
          mesh_simplify: high ? 0.9 : 0.95,
          texture_size: high ? 2048 : 1024,
        },
        // [preview video, model viewer GLB, download GLB]
        pick: (d) => asFile(d[2]) ?? asFile(d[1]),
        expectedSeconds: high ? 60 : 40,
      };
    case 'trellis2':
      return {
        space: 'microsoft/TRELLIS.2',
        endpoint: '/generate_glb',
        args: {
          image: IMAGE,
          seed: 0,
          resolution: high ? '1024' : '512',
          ss_guidance_strength: 7.5,
          ss_guidance_rescale: 0.7,
          ss_sampling_steps: 12,
          ss_rescale_t: 5,
          shape_slat_guidance_strength: 7.5,
          shape_slat_guidance_rescale: 0.5,
          shape_slat_sampling_steps: 12,
          shape_slat_rescale_t: 3,
          tex_slat_guidance_strength: 1,
          tex_slat_guidance_rescale: 0,
          tex_slat_sampling_steps: 12,
          tex_slat_rescale_t: 3,
          decimation_target: high ? 300000 : 100000,
          texture_size: high ? 2048 : 1024,
        },
        pick: (d) => asFile(d[0]),
        expectedSeconds: high ? 90 : 60,
      };
    case 'hunyuan3d2':
      return {
        space: 'tencent/Hunyuan3D-2',
        endpoint: '/generation_all',
        args: {
          caption: null,
          image: IMAGE,
          mv_image_front: null,
          mv_image_back: null,
          mv_image_left: null,
          mv_image_right: null,
          steps: high ? 50 : 30,
          guidance_scale: 5,
          seed: 1234,
          octree_resolution: high ? 384 : 256,
          check_box_rembg: true,
          num_chunks: 8000,
          randomize_seed: true,
        },
        // [shape-only mesh, textured mesh, ...]: prefer the textured one.
        pick: (d) => asFile(d[1]) ?? asFile(d[0]),
        expectedSeconds: high ? 120 : 80,
      };
    case 'sf3d':
      return {
        space: 'stabilityai/stable-fast-3d',
        endpoint: '/run_button',
        args: [IMAGE, 0.85, null, 'None', -1, high ? 2048 : 1024],
        pick: (d) => asFile(d[1]),
        expectedSeconds: 20,
      };
  }
}

/** LTX-Video renders multiples of 32 px; keep the long side ≤ 704 for its free tier. */
export function videoSizeFor(aspect: number): { width: number; height: number } {
  const snap = (v: number) => Math.max(256, Math.round(v / 32) * 32);
  if (aspect >= 1.2) return { width: 704, height: snap(704 / aspect) };
  if (aspect <= 1 / 1.2) return { width: snap(704 * aspect), height: 704 };
  return { width: 512, height: 512 };
}

export function spaceVideoCall(req: SpaceVideoRequest): SpaceCall {
  const seconds = Math.max(2, Math.min(5, req.seconds));
  return {
    space: FREE_VIDEO_SPACE.space,
    endpoint: '/image_to_video',
    args: {
      prompt: req.prompt,
      negative_prompt: 'worst quality, inconsistent motion, blurry, jittery, distorted, deformed product, changing text',
      input_image_filepath: IMAGE,
      input_video_filepath: null,
      height_ui: req.height,
      width_ui: req.width,
      mode: 'image-to-video',
      duration_ui: seconds,
      ui_frames_to_use: 9,
      seed_ui: 42,
      randomize_seed: true,
      ui_guidance_scale: 1,
      improve_texture_flag: true,
    },
    pick: (d) => asFile(d[0]),
    expectedSeconds: 20 + seconds * 8,
  };
}

/** Maps a Space's error text to a stable code and a message a person can act on. */
export function classifySpaceError(raw: string, hasToken: boolean): { code: FreeAiErrorCode; message: string } {
  const text = raw || 'Unknown error';
  const lower = text.toLowerCase();
  if (lower.includes('gpu duration') && lower.includes('larger than the maximum')) {
    return {
      code: 'quota',
      message: hasToken
        ? 'This model needs more free GPU time per run than your Hugging Face account allows.'
        : 'This model needs more GPU time per run than free use without an account allows. Adding a free Hugging Face token in Profile may allow it.',
    };
  }
  if (lower.includes('zerogpu') || lower.includes('quota') || lower.includes('runs limit')) {
    const wait = /try again in ([0-9:]+)/i.exec(text)?.[1];
    const when = wait && wait !== '0:00:00' ? ` Try again in ${wait}.` : ' The allowance refills over time, so try again later.';
    return {
      code: 'quota',
      message: hasToken
        ? `The free GPU allowance on your Hugging Face account is used up for now.${when}`
        : `The free GPU allowance for this device is used up for now.${when} Adding a free Hugging Face token in Profile raises it.`,
    };
  }
  if (lower.includes('sleeping') || lower.includes('building') || lower.includes('starting') || lower.includes('paused') || lower.includes('too many requests') || lower.includes('queue is full')) {
    return { code: 'busy', message: 'The free model is starting up or busy right now. Try again in a few minutes.' };
  }
  if (lower.includes('could not resolve app config') || lower.includes('could not get space status') || lower.includes('failed to fetch') || lower.includes('networkerror') || lower.includes('not found') || lower.includes('runtime_error') || lower.includes('space metadata')) {
    return { code: 'unavailable', message: 'The free model could not be reached. Check your connection; the Space may also be down or changed.' };
  }
  if (lower.includes('invalid') && lower.includes('token')) {
    return { code: 'failed', message: 'Hugging Face rejected the token. Check it in Profile, or remove it to use the device allowance.' };
  }
  if (/^(an )?error( occurred)?\.?$/i.test(text.trim())) {
    return { code: 'failed', message: 'The free model failed without saying why. This usually means its free GPU allowance is used up or the Space is having problems; try again later.' };
  }
  return { code: 'failed', message: `The free model returned an error: ${text.slice(0, 200)}` };
}
