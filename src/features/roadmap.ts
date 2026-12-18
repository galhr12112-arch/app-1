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
  { key: 'studio', title: 'Real-time 3D studio', description: 'Orbit, zoom and pan a GPU-rendered product with shadows and reflections.', icon: 'aperture' },
  { key: 'materials', title: 'Materials & lighting', description: 'Metal, glass, plastic, fabric and glossy finishes with studio light presets.', icon: 'sun' },
  { key: 'animation', title: 'Camera animation', description: '360° turntable, keyframes and cinematic camera moves.', icon: 'film' },
  { key: 'model', title: 'AI 3D models from a photo', description: 'Free: a 360° textured model with TRELLIS on free Hugging Face GPUs (daily allowance; TRELLIS.2, Hunyuan3D and Stable Fast 3D are tried when available), sharpened with your photo, or a volumetric model made entirely on your device. Or import a GLB.', icon: 'cpu' },
  { key: 'looks', title: 'Creative presets', description: 'Seven advertising looks that set lights, backdrop, material, lens and camera move.', icon: 'star' },
  { key: 'commercial', title: 'Cinematic commercials', description: 'A directed multi-shot advert (opening, reveal, close-ups, showcase, hero) in five styled 3D sets, with lighting cues, depth of field, motion blur and automated quality checks. 1080p MP4 at 30 or 60 fps.', icon: 'film' },
  { key: 'video', title: 'Video export', description: 'Render H.264 MP4s from the 3D scene in 9:16, 1:1 and 16:9, or generate a free AI video with LTX-Video (short clips, daily allowance).', icon: 'video' },
  { key: 'accounts', title: 'Accounts & sync', description: 'Email sign-in with Supabase, or on-device mode.', icon: 'cloud' },
];

export const PLANNED_CAPABILITIES: Capability[] = [
  {
    key: 'native-dof',
    title: 'Depth of field on iOS & Android',
    description: 'Lens blur in the live mobile viewport (already rendered in exported videos).',
    icon: 'aperture',
  },
  {
    key: 'compressed-models',
    title: 'Compressed 3D models on mobile',
    description: 'Draco / Meshopt-compressed GLB files in the iOS and Android app.',
    icon: 'package',
  },
];
