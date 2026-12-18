import type { QcReport } from '@/features/commercial/qc';
import type { VideoFormat } from '@/features/projects/assets';
import type { SceneDocument } from '@/features/studio/types';

import type { VideoResolution } from './formats';
import type { VideoShot } from './shots';

export interface RenderJob {
  doc: SceneDocument;
  photoUri: string | null;
  modelUri: string | null;
  shot: VideoShot;
  format: VideoFormat;
  resolution: VideoResolution;
  fps: number;
  durationSec: number;
}

export interface StillJob extends Omit<RenderJob, 'fps'> {
  /** Time in the shot, seconds. */
  time: number;
}

/** A rendered file ready to save: bytes on web, a file URI on native. */
export interface RenderedFile {
  bytes?: ArrayBuffer;
  uri?: string;
  byteLength: number;
  /** Quality-control report (commercial renders). */
  report?: QcReport;
}
