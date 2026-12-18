import type { PlayerState } from '@/features/commercial/player';
import type { GeometryInfo, QcCheck, QcReport } from '@/features/commercial/qc';
import type { CommercialWireJob, ProductInput } from '@/features/commercial/render';
import type { CommercialPlan, ProductBounds } from '@/features/commercial/types';

import type { RenderJob, StillJob } from '../types';

/** App → WebView renderer. The preview-* messages drive the visible commercial preview page. */
export type ToRenderer =
  | { type: 'render'; id: string; job: RenderJob }
  | { type: 'still'; id: string; job: StillJob }
  | { type: 'commercial'; id: string; job: CommercialWireJob }
  | { type: 'cancel'; id: string }
  | { type: 'preview-load'; input: ProductInput; width: number; height: number }
  | { type: 'preview-plan'; plan: CommercialPlan }
  | { type: 'preview-size'; width: number; height: number }
  | { type: 'preview-play' }
  | { type: 'preview-pause' }
  | { type: 'preview-seek'; t: number };

/** WebView renderer → app. Binary output arrives as base64 chunks of whole 3-byte groups. */
export type FromRenderer =
  | { type: 'ready'; webcodecs: boolean; webgl: boolean }
  | { type: 'progress'; id: string; p: number }
  | { type: 'chunk'; id: string; seq: number; data: string }
  | { type: 'done'; id: string; chunks: number; bytes: number; mime: string; report?: QcReport; width?: number; height?: number }
  | { type: 'preview-ready'; bounds: ProductBounds; geometry: GeometryInfo }
  | { type: 'preview-state'; state: PlayerState }
  | { type: 'preview-checks'; checks: QcCheck[] }
  | { type: 'preview-error'; message: string }
  | { type: 'error'; id: string; message: string; aborted?: boolean };

/** Raw bytes per chunk: a multiple of 3 so concatenated base64 chunks stay valid. */
export const CHUNK_BYTES = 3 * 256 * 1024;
