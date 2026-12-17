import type { Feather } from '@expo/vector-icons';

import type {
  CameraAngle,
  CameraView,
  LightingPreset,
  LightingSettings,
  MaterialPreset,
  MaterialSettings,
  ProductForm,
} from './types';

type Icon = keyof typeof Feather.glyphMap;

export const PRODUCT_FORMS: { key: ProductForm; label: string; icon: Icon }[] = [
  { key: 'card', label: 'Photo card', icon: 'image' },
  { key: 'box', label: 'Box', icon: 'package' },
  { key: 'bottle', label: 'Bottle', icon: 'droplet' },
  { key: 'can', label: 'Can', icon: 'database' },
  { key: 'sphere', label: 'Orb', icon: 'circle' },
];

export const MATERIAL_PRESETS: Record<MaterialPreset, { label: string; settings: Omit<MaterialSettings, 'preset'> }> = {
  metal: { label: 'Metal', settings: { color: '#C9CDD6', roughness: 0.22, metalness: 1, clearcoat: 0, transmission: 0, sheen: 0 } },
  glass: { label: 'Glass', settings: { color: '#E8F4FF', roughness: 0.04, metalness: 0, clearcoat: 1, transmission: 1, sheen: 0 } },
  plastic: { label: 'Plastic', settings: { color: '#E8505B', roughness: 0.42, metalness: 0, clearcoat: 0.15, transmission: 0, sheen: 0 } },
  fabric: { label: 'Fabric', settings: { color: '#5B6B8C', roughness: 0.92, metalness: 0, clearcoat: 0, transmission: 0, sheen: 1 } },
  glossy: { label: 'Glossy', settings: { color: '#151821', roughness: 0.12, metalness: 0.1, clearcoat: 1, transmission: 0, sheen: 0 } },
  matte: { label: 'Matte', settings: { color: '#EDE7DD', roughness: 0.85, metalness: 0, clearcoat: 0, transmission: 0, sheen: 0 } },
};

export const MATERIAL_ORDER: MaterialPreset[] = ['metal', 'glass', 'plastic', 'fabric', 'glossy', 'matte'];

export const LIGHTING_PRESETS: Record<LightingPreset, { label: string; settings: Omit<LightingSettings, 'preset' | 'shadows' | 'backgroundTop'> }> = {
  softbox: {
    label: 'Softbox',
    settings: {
      keyIntensity: 2.6, keyAzimuth: 35, keyElevation: 45, keyColor: '#FFFFFF',
      fillIntensity: 0.8, rimIntensity: 2.5, rimColor: '#DDE6FF',
      environment: true, environmentIntensity: 1, exposure: 1, shadowOpacity: 0.45, background: '#14151F',
    },
  },
  dramatic: {
    label: 'Dramatic',
    settings: {
      keyIntensity: 4.2, keyAzimuth: 70, keyElevation: 30, keyColor: '#FFF4E8',
      fillIntensity: 0.1, rimIntensity: 6, rimColor: '#8B6CFF',
      environment: true, environmentIntensity: 0.35, exposure: 0.95, shadowOpacity: 0.75, background: '#07070B',
    },
  },
  golden: {
    label: 'Golden hour',
    settings: {
      keyIntensity: 3.2, keyAzimuth: -55, keyElevation: 24, keyColor: '#FFC27A',
      fillIntensity: 0.5, rimIntensity: 3.5, rimColor: '#FF8A5C',
      environment: true, environmentIntensity: 0.7, exposure: 1.05, shadowOpacity: 0.55, background: '#2A1A14',
    },
  },
  cool: {
    label: 'Cool tech',
    settings: {
      keyIntensity: 2.4, keyAzimuth: 20, keyElevation: 55, keyColor: '#DCEBFF',
      fillIntensity: 0.6, rimIntensity: 5, rimColor: '#3FD8F2',
      environment: true, environmentIntensity: 0.9, exposure: 1, shadowOpacity: 0.5, background: '#0A1220',
    },
  },
  highkey: {
    label: 'High key',
    settings: {
      keyIntensity: 2.2, keyAzimuth: 15, keyElevation: 60, keyColor: '#FFFFFF',
      fillIntensity: 1.6, rimIntensity: 1.2, rimColor: '#FFFFFF',
      environment: true, environmentIntensity: 1.4, exposure: 1.15, shadowOpacity: 0.25, background: '#E9EAEE',
    },
  },
  noir: {
    label: 'Noir',
    settings: {
      keyIntensity: 5, keyAzimuth: 90, keyElevation: 40, keyColor: '#FFFFFF',
      fillIntensity: 0, rimIntensity: 4, rimColor: '#FFFFFF',
      environment: false, environmentIntensity: 0.2, exposure: 0.9, shadowOpacity: 0.9, background: '#000000',
    },
  },
};

export const LIGHTING_ORDER: LightingPreset[] = ['softbox', 'dramatic', 'golden', 'cool', 'highkey', 'noir'];

/** Focus point roughly at the product's visual centre. */
export const PRODUCT_TARGET: [number, number, number] = [0, 0.78, 0];

export const CAMERA_ANGLES: Record<CameraAngle, { label: string; icon: Icon; view: CameraView }> = {
  hero: { label: 'Hero', icon: 'star', view: { azimuth: 28, polar: 72, distance: 4.4, target: PRODUCT_TARGET, fov: 35 } },
  front: { label: 'Front', icon: 'square', view: { azimuth: 0, polar: 84, distance: 4.2, target: PRODUCT_TARGET, fov: 35 } },
  side: { label: 'Side', icon: 'sidebar', view: { azimuth: 90, polar: 82, distance: 4.4, target: PRODUCT_TARGET, fov: 35 } },
  top: { label: 'Top down', icon: 'arrow-down-circle', view: { azimuth: 20, polar: 28, distance: 4.6, target: PRODUCT_TARGET, fov: 35 } },
  closeup: { label: 'Close-up', icon: 'zoom-in', view: { azimuth: 18, polar: 80, distance: 2.1, target: [0, 0.85, 0], fov: 30 } },
  low: { label: 'Low angle', icon: 'trending-up', view: { azimuth: -24, polar: 97, distance: 3.6, target: [0, 0.95, 0], fov: 40 } },
};

export const CAMERA_ANGLE_ORDER: CameraAngle[] = ['hero', 'front', 'side', 'top', 'closeup', 'low'];

export const COLOR_SWATCHES = [
  '#F3F4F8', '#C9CDD6', '#151821', '#E8505B', '#FF8A3D', '#F6C744',
  '#3DDC97', '#1D5C4F', '#3FD8F2', '#5B7CFF', '#8B6CFF', '#E85BB4',
];

export const BACKGROUND_SWATCHES = ['#07070B', '#14151F', '#0A1220', '#2A1A14', '#1C1C1C', '#E9EAEE', '#F4EFE8'];

/** 35mm-equivalent focal length for a vertical FOV on a full-frame sensor (24mm tall). */
export function focalLengthMm(fovDeg: number): number {
  return Math.round(12 / Math.tan(((fovDeg * Math.PI) / 180) / 2));
}
