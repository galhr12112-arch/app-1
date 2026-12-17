import { useCallback, useEffect, useRef, useState } from 'react';

import { useProjects } from '@/features/projects/ProjectsProvider';
import { supabase } from '@/lib/supabase';

import { AiClient, AiError, isActive, pollDelayMs, type CreateJobInput, type GenerationJob, type JobKind, type ProviderModelInfo } from './client';
import { modelLabel, syncJobsIntoAssets } from './sync';

export const aiClient = new AiClient(supabase);

const toError = (e: unknown) => (e instanceof AiError ? e : new AiError('server', e instanceof Error ? e.message : 'Unexpected error.'));

/**
 * Generation jobs of one project and kind: loads history from the backend, polls running
 * jobs (with backoff), and adds finished outputs to the project's assets — also for jobs
 * that finished while the app was closed.
 */
export function useGenerationJobs(projectId: string, kind: JobKind) {
  const { storage, updateAssets } = useProjects();
  const cloud = storage === 'cloud' && aiClient.available;
  const [jobs, setJobs] = useState<GenerationJob[]>([]);
  const [providers, setProviders] = useState<ProviderModelInfo[] | null>(null);
  const [loading, setLoading] = useState(cloud);
  const [error, setError] = useState<AiError | null>(null);
  const [pollTick, setPollTick] = useState(0);
  const attempt = useRef(0);
  const errorStreak = useRef(0);
  const synced = useRef(new Set<string>());

  const upsert = useCallback((job: GenerationJob) => {
    setJobs((list) => [job, ...list.filter((j) => j.id !== job.id)].sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
  }, []);

  const fetchAll = useCallback(async () => {
    const [list, models] = await Promise.all([aiClient.list(projectId), aiClient.providers()]);
    return { list: list.filter((j) => j.kind === kind), models: models.filter((m) => m.kind === kind) };
  }, [projectId, kind]);

  const apply = useCallback((r: { list: GenerationJob[]; models: ProviderModelInfo[] }) => {
    setJobs(r.list);
    setProviders(r.models);
    setError(null);
  }, []);

  /** Reload (from a user action). */
  const load = useCallback(async () => {
    if (!cloud) return;
    setLoading(true);
    try {
      apply(await fetchAll());
    } catch (e) {
      setError(toError(e));
    } finally {
      setLoading(false);
    }
  }, [cloud, fetchAll, apply]);

  // Initial load: state is only set from the promise callbacks.
  useEffect(() => {
    if (!cloud) return;
    let alive = true;
    fetchAll().then(
      (r) => {
        if (!alive) return;
        apply(r);
        setLoading(false);
      },
      (e: unknown) => {
        if (!alive) return;
        setError(toError(e));
        setLoading(false);
      },
    );
    return () => {
      alive = false;
    };
  }, [cloud, fetchAll, apply]);

  // Persist succeeded outputs into the project (once per job).
  useEffect(() => {
    const fresh = jobs.filter((j) => j.status === 'succeeded' && !synced.current.has(j.id));
    if (fresh.length === 0) return;
    for (const j of fresh) synced.current.add(j.id);
    void updateAssets(projectId, (assets) => syncJobsIntoAssets(assets, fresh, (j) => modelLabel(j.model)) ?? assets).catch(() => {
      for (const j of fresh) synced.current.delete(j.id);
    });
  }, [jobs, projectId, updateAssets]);

  // Poll active jobs.
  const activeIds = jobs.filter((j) => isActive(j.status)).map((j) => j.id).join(',');
  useEffect(() => {
    if (!activeIds) {
      attempt.current = 0;
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      for (const id of activeIds.split(',')) {
        try {
          const job = await aiClient.status(id);
          if (!cancelled) upsert(job);
          errorStreak.current = 0;
        } catch {
          errorStreak.current += 1; // transient: keep polling with backoff
        }
      }
      attempt.current += 1;
      if (!cancelled) setPollTick((t) => t + 1);
    }, pollDelayMs(attempt.current, errorStreak.current));
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [activeIds, pollTick, upsert]);

  const create = useCallback(
    async (input: Omit<CreateJobInput, 'kind' | 'projectId'>) => {
      const job = await aiClient.create({ ...input, kind, projectId });
      attempt.current = 0;
      upsert(job);
      return job;
    },
    [kind, projectId, upsert],
  );
  const cancel = useCallback(async (id: string) => upsert(await aiClient.cancel(id)), [upsert]);
  const retry = useCallback(
    async (id: string) => {
      const job = await aiClient.retry(id);
      attempt.current = 0;
      upsert(job);
      return job;
    },
    [upsert],
  );

  return { cloud, jobs, providers, loading, error, reload: load, create, cancel, retry };
}
