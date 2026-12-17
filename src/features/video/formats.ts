import type { VideoFormat } from '@/features/projects/assets';

export type VideoResolution = 'hd' | 'fhd';

export const VIDEO_FORMATS: { key: VideoFormat; label: string; platforms: string; aspect: number; size: Record<VideoResolution, [number, number]> }[] = [
  { key: '9:16', label: 'Vertical 9:16', platforms: 'TikTok · Reels · Shorts · Stories', aspect: 9 / 16, size: { hd: [720, 1280], fhd: [1080, 1920] } },
  { key: '1:1', label: 'Square 1:1', platforms: 'Instagram feed · Facebook', aspect: 1, size: { hd: [720, 720], fhd: [1080, 1080] } },
  { key: '16:9', label: 'Landscape 16:9', platforms: 'YouTube · Web · Ads', aspect: 16 / 9, size: { hd: [1280, 720], fhd: [1920, 1080] } },
];

export const videoFormat = (key: VideoFormat) => VIDEO_FORMATS.find((f) => f.key === key) ?? VIDEO_FORMATS[0];
export const videoSize = (key: VideoFormat, res: VideoResolution) => videoFormat(key).size[res];

/** H.264 bitrate for clean product footage (TikTok/Reels recompress anyway). */
export const bitrateFor = (w: number, h: number) => Math.round(Math.min(12e6, Math.max(3e6, w * h * 30 * 0.12)));
