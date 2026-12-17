import type { Feather } from '@expo/vector-icons';

/**
 * Single source of truth for what is shipped vs planned, shown in-app so users
 * are never presented with features that don't exist yet.
 */
export interface Capability {
  key: string;
  title: string;
  description: string;
  icon: keyof typeof Feather.glyphMap;
}

export const SHIPPED_CAPABILITIES: Capability[] = [
  { key: 'projects', title: 'Projects', description: 'Create, rename, delete and browse projects.', icon: 'folder' },
  { key: 'upload', title: 'Product photo upload', description: 'Pick from your library or shoot with the camera.', icon: 'image' },
  { key: 'stage', title: '3D turntable preview', description: 'Your photo on a lit, rotatable 3D card.', icon: 'rotate-cw' },
  { key: 'accounts', title: 'Accounts & sync', description: 'Email sign-in with Supabase, or on-device mode.', icon: 'cloud' },
];

export const PLANNED_CAPABILITIES: Capability[] = [
  {
    key: 'model',
    title: 'AI 3D model generation',
    description: 'Reconstruct a textured 3D model from your product photo.',
    icon: 'box',
  },
  {
    key: 'animation',
    title: 'Cinematic animations',
    description: 'Camera moves, lighting rigs and motion presets.',
    icon: 'film',
  },
  {
    key: 'video',
    title: 'Ad video export',
    description: 'Render ad-ready videos sized for every platform.',
    icon: 'video',
  },
];
