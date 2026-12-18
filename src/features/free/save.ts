import { randomUUID } from 'expo-crypto';

import type { ModelAsset, ProjectAssets, VideoAsset, VideoFormat } from '@/features/projects/assets';
import { withModel, withVideo } from '@/features/projects/assets';
import type { ProjectFileInput } from '@/features/projects/types';

import { FREE_MODEL_LABELS } from './labels';
import type { FreeAiResult } from './types';


interface Deps {
  putFile(projectId: string, file: ProjectFileInput): Promise<string>;
  updateAssets(projectId: string, fn: (a: ProjectAssets) => ProjectAssets): Promise<unknown>;
}

export async function saveFreeModel(deps: Deps, projectId: string, result: FreeAiResult, model: string): Promise<ModelAsset> {
  const id = randomUUID();
  const path = await deps.putFile(projectId, { name: `model-free-${id}.glb`, mimeType: 'model/gltf-binary', bytes: result.bytes, uri: result.uri });
  const asset: ModelAsset = { id: `free-${id}`, path, name: FREE_MODEL_LABELS[model] ?? model, source: 'ai', model, bytes: result.byteLength, createdAt: new Date().toISOString() };
  await deps.updateAssets(projectId, (a) => withModel(a, asset));
  return asset;
}

export async function saveFreeVideo(
  deps: Deps,
  projectId: string,
  result: FreeAiResult,
  info: { format: VideoFormat; width: number; height: number; durationSec: number; style: string },
): Promise<VideoAsset> {
  const id = randomUUID();
  const path = await deps.putFile(projectId, { name: `video-free-${id}.mp4`, mimeType: 'video/mp4', bytes: result.bytes, uri: result.uri });
  const asset: VideoAsset = { id: `free-${id}`, path, source: 'ai', model: 'free/ltx-video', bytes: result.byteLength, createdAt: new Date().toISOString(), ...info };
  await deps.updateAssets(projectId, (a) => withVideo(a, asset));
  return asset;
}
