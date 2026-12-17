import type { RenderJob, StillJob } from '../types';

/** App → WebView renderer. */
export type ToRenderer = { type: 'render'; id: string; job: RenderJob } | { type: 'still'; id: string; job: StillJob } | { type: 'cancel'; id: string };

/** WebView renderer → app. Binary output arrives as base64 chunks of whole 3-byte groups. */
export type FromRenderer =
  | { type: 'ready'; webcodecs: boolean; webgl: boolean }
  | { type: 'progress'; id: string; p: number }
  | { type: 'chunk'; id: string; seq: number; data: string }
  | { type: 'done'; id: string; chunks: number; bytes: number; mime: string }
  | { type: 'error'; id: string; message: string; aborted?: boolean };

/** Raw bytes per chunk: a multiple of 3 so concatenated base64 chunks stay valid. */
export const CHUNK_BYTES = 3 * 256 * 1024;
