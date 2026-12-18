import type { PlayerState } from '@/features/commercial/player';
import type { GeometryInfo, QcCheck } from '@/features/commercial/qc';
import type { ProductInput } from '@/features/commercial/render';
import type { CommercialPlan, ProductBounds } from '@/features/commercial/types';

export interface CommercialPreviewHandle {
  play(): void;
  pause(): void;
  seek(t: number): void;
}

export interface CommercialPreviewProps {
  input: ProductInput;
  plan: CommercialPlan | null;
  aspect: number;
  maxHeight: number;
  onReady(info: { bounds: ProductBounds; geometry: GeometryInfo }): void;
  onState?(s: PlayerState): void;
  /** Geometry and camera-path checks for the current plan. */
  onChecks?(checks: QcCheck[]): void;
  onError?(message: string): void;
}

/** Preview drawing-buffer size: long side 640 px keeps real-time playback on phones. */
export function previewSize(aspect: number): [number, number] {
  const long = 640;
  return aspect >= 1 ? [long, Math.round(long / aspect)] : [Math.round(long * aspect), long];
}
