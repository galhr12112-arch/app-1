/**
 * Messages between the app and the free-AI page (a hidden iframe on web, a hidden WebView on
 * iOS/Android). The page runs on-device models and talks to Hugging Face Spaces directly, so no
 * SPIN3D server or paid API key is involved.
 */

export type FreeEngine3D = 'trellis' | 'trellis2' | 'hunyuan3d2' | 'sf3d';

export interface ReliefRequest {
  /** Image URL the page can fetch (blob:, data:, http(s):). */
  image: string;
  detail: 'standard' | 'high';
  /** Cross-section of the reconstructed body; 'auto' decides from the depth estimate. */
  shape?: 'auto' | 'round' | 'soft' | 'boxy' | 'flat';
}

export interface Space3DRequest {
  image: string;
  engine: FreeEngine3D;
  detail: 'standard' | 'high';
  /** Optional free Hugging Face access token (more GPU quota). Stays on the device. */
  token?: string | null;
}

export interface SpaceVideoRequest {
  image: string;
  prompt: string;
  width: number;
  height: number;
  seconds: number;
  token?: string | null;
}

export type ToFreeAi =
  | { type: 'relief'; id: string; req: ReliefRequest }
  | { type: 'space3d'; id: string; req: Space3DRequest }
  | { type: 'spaceVideo'; id: string; req: SpaceVideoRequest }
  | { type: 'cancel'; id: string };

/**
 * Why a free generation did not produce a result:
 * - quota: the free GPU allowance for this device/account is used up for now
 * - busy: the Space is sleeping, restarting or overloaded
 * - unavailable: the Space or model could not be reached (offline, removed, changed API)
 * - input: the photo could not be used (e.g. no product found)
 * - failed: anything else
 */
export type FreeAiErrorCode = 'quota' | 'busy' | 'unavailable' | 'input' | 'failed' | 'aborted';

export type FromFreeAi =
  | { type: 'ready' }
  | { type: 'progress'; id: string; stage: string; p: number | null; queue?: number | null; eta?: number | null }
  | { type: 'chunk'; id: string; seq: number; data: string }
  | { type: 'done'; id: string; chunks: number; bytes: number; mime: string; meta?: Record<string, unknown> }
  /** Web only: the whole result in one message (transferred ArrayBuffer). */
  | { type: 'result'; id: string; bytes: ArrayBuffer; mime: string; meta?: Record<string, unknown> }
  | { type: 'error'; id: string; code: FreeAiErrorCode; message: string };

export interface FreeAiProgress {
  stage: string;
  p: number | null;
  queue?: number | null;
  eta?: number | null;
}

export class FreeAiError extends Error {
  constructor(
    public code: FreeAiErrorCode,
    message: string,
  ) {
    super(message);
  }
}

/** Raw bytes per chunk: a multiple of 3 so concatenated base64 chunks stay valid. */
export const FREE_CHUNK_BYTES = 3 * 256 * 1024;
