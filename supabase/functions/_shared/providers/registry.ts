import { createFalProvider, FAL_MODELS } from './fal.ts';
import { createMeshyProvider, MESHY_MODELS } from './meshy.ts';
import type { FetchLike, JobKind, Provider, ProviderModel } from './types.ts';

/**
 * All providers the backend knows. A provider is *available* only when its secret is set.
 * To add a provider: implement `Provider` in its own module and list it here.
 */
export const PROVIDER_CATALOG: { id: string; label: string; secretName: string; models: ProviderModel[]; create: (key: string, f: FetchLike) => Provider }[] = [
  { id: 'fal', label: 'fal.ai', secretName: 'FAL_KEY', models: FAL_MODELS, create: createFalProvider },
  { id: 'meshy', label: 'Meshy', secretName: 'MESHY_API_KEY', models: MESHY_MODELS, create: createMeshyProvider },
];

/** Default model per kind, used when the client does not pick one. */
export const DEFAULT_MODELS: Record<JobKind, string[]> = {
  model: ['fal-ai/trellis-2', 'meshy-latest', 'fal-ai/hunyuan3d/v2'],
  video: ['fal-ai/kling-video/v2.6/pro/image-to-video'],
};

export interface ResolvedModel {
  provider: Provider;
  model: ProviderModel;
}

export class ProviderRegistry {
  private readonly providers = new Map<string, Provider>();

  constructor(env: (name: string) => string | undefined, fetchImpl: FetchLike) {
    for (const entry of PROVIDER_CATALOG) {
      const key = env(entry.secretName)?.trim();
      if (key) this.providers.set(entry.id, entry.create(key, fetchImpl));
    }
  }

  /** Public description for clients: which models exist and whether they are configured. */
  describe() {
    return PROVIDER_CATALOG.flatMap((p) =>
      p.models.map((m) => ({
        id: m.id,
        provider: p.id,
        providerLabel: p.label,
        label: m.label,
        kind: m.kind,
        description: m.description,
        configured: this.providers.has(p.id),
        secretName: p.secretName,
        estimateUsd: m.estimateUsd({}),
      })),
    );
  }

  resolve(kind: JobKind, modelId?: string): ResolvedModel | null {
    const candidates = modelId ? [modelId] : DEFAULT_MODELS[kind];
    for (const id of candidates) {
      for (const provider of this.providers.values()) {
        const model = provider.models.find((m) => m.id === id && m.kind === kind);
        if (model) return { provider, model };
      }
    }
    return null;
  }

  /** Looks up a provider/model for an existing job (even if not the default). */
  get(providerId: string, modelId: string): ResolvedModel | null {
    const provider = this.providers.get(providerId);
    const model = provider?.models.find((m) => m.id === modelId);
    return provider && model ? { provider, model } : null;
  }
}
