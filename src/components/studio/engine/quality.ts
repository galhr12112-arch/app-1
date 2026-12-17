import type { RenderQuality } from '@/features/studio/types';

export interface QualityProfile {
  dpr: [number, number];
  shadowMapSize: number;
  antialias: boolean;
  transmission: boolean;
  geometryDetail: number; // radial segments for curved forms
}

export const QUALITY: Record<RenderQuality, QualityProfile> = {
  performance: { dpr: [1, 1], shadowMapSize: 512, antialias: false, transmission: false, geometryDetail: 40 },
  balanced: { dpr: [1, 1.5], shadowMapSize: 1024, antialias: true, transmission: true, geometryDetail: 64 },
  high: { dpr: [1, 2], shadowMapSize: 2048, antialias: true, transmission: true, geometryDetail: 96 },
};

export const QUALITY_LABELS: Record<RenderQuality, { label: string; description: string }> = {
  performance: { label: 'Performance', description: 'Lower resolution, no glass refraction. Coolest and longest battery.' },
  balanced: { label: 'Balanced', description: 'Recommended for most iPhones.' },
  high: { label: 'High', description: 'Full retina resolution and sharpest shadows.' },
};
