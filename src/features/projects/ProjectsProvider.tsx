import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';

import { useAuth } from '@/features/auth/AuthProvider';
import { errorMessage } from '@/lib/errors';
import { supabase } from '@/lib/supabase';

import { CloudProjectRepository, SIGNED_URL_REFRESH_MS } from './cloudRepository';
import { LocalProjectRepository } from './localRepository';
import type { ProjectAssets } from './assets';
import type { CreateProjectInput, PickedImage, Project, ProjectFileInput, ProjectRepository } from './types';

interface ProjectsContextValue {
  projects: Project[];
  isLoading: boolean;
  error: string | null;
  storage: 'local' | 'cloud' | null;
  refresh(): Promise<void>;
  create(input: CreateProjectInput): Promise<Project>;
  rename(id: string, name: string): Promise<Project>;
  setSourceImage(id: string, image: PickedImage): Promise<Project>;
  saveScene(id: string, scene: unknown): Promise<Project>;
  /** Read-modify-write of a project's asset list, serialised per provider. */
  updateAssets(id: string, fn: (assets: ProjectAssets) => ProjectAssets): Promise<Project>;
  putFile(projectId: string, file: ProjectFileInput): Promise<string>;
  fileUrl(path: string): Promise<string | null>;
  removeFile(path: string): Promise<void>;
  remove(id: string): Promise<void>;
  removeAll(): Promise<void>;
}

const ProjectsContext = createContext<ProjectsContextValue | null>(null);

export function ProjectsProvider({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  const sessionKey = session ? (session.mode === 'cloud' ? `cloud:${session.userId}` : 'local') : 'signed-out';
  const userId = session?.mode === 'cloud' ? session.userId : null;
  // Remounting on identity change guarantees one user's projects never flash for another.
  return (
    <ProjectsStore key={sessionKey} enabled={!!session} userId={userId}>
      {children}
    </ProjectsStore>
  );
}

function ProjectsStore({ enabled, userId, children }: { enabled: boolean; userId: string | null; children: ReactNode }) {
  const [repo] = useState<ProjectRepository | null>(() => {
    if (!enabled) return null;
    if (userId && supabase) return new CloudProjectRepository(supabase, userId);
    return new LocalProjectRepository();
  });

  const [projects, setProjects] = useState<Project[]>([]);
  const [isLoading, setLoading] = useState(!!repo);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!repo) return;
    setLoading(true);
    setError(null);
    try {
      setProjects(await repo.list());
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [repo]);

  // Initial load. State is only set from the promise callbacks, and ignored after unmount.
  useEffect(() => {
    if (!repo) return;
    let active = true;
    repo.list().then(
      (items) => {
        if (!active) return;
        setProjects(items);
        setLoading(false);
      },
      (e: unknown) => {
        if (!active) return;
        setError(errorMessage(e));
        setLoading(false);
      },
    );
    return () => {
      active = false;
    };
  }, [repo]);

  // Cloud image URLs are signed with a TTL: re-sign before they expire, and when the app
  // returns to the foreground after the last load has gone stale.
  const loadedAt = useRef(0);
  useEffect(() => {
    loadedAt.current = Date.now();
  }, [projects]);
  useEffect(() => {
    if (repo?.kind !== 'cloud') return;
    const timer = setInterval(() => void refresh(), SIGNED_URL_REFRESH_MS);
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active' && Date.now() - loadedAt.current > SIGNED_URL_REFRESH_MS) void refresh();
    });
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, [repo, refresh]);

  const requireRepo = useCallback(() => {
    if (!repo) throw new Error('Sign in or continue on this device first.');
    return repo;
  }, [repo]);

  // Latest projects for serialised asset updates (read outside render only).
  const latest = useRef<Project[]>([]);
  useEffect(() => {
    latest.current = projects;
  }, [projects]);
  const assetQueue = useRef<Promise<unknown>>(Promise.resolve());

  const upsert = (p: Project) =>
    setProjects((prev) => [p, ...prev.filter((x) => x.id !== p.id)]);

  const value = useMemo<ProjectsContextValue>(
    () => ({
      projects,
      isLoading,
      error,
      storage: repo?.kind ?? null,
      refresh,
      async create(input) {
        const p = await requireRepo().create(input);
        upsert(p);
        return p;
      },
      async rename(id, name) {
        const p = await requireRepo().rename(id, name);
        upsert(p);
        return p;
      },
      async setSourceImage(id, image) {
        const p = await requireRepo().setSourceImage(id, image);
        upsert(p);
        return p;
      },
      async saveScene(id, scene) {
        const p = await requireRepo().saveScene(id, scene);
        upsert(p);
        return p;
      },
      updateAssets(id, fn) {
        const run = assetQueue.current.then(async () => {
          const r = requireRepo();
          const current = latest.current.find((x) => x.id === id);
          if (!current) throw new Error('This project no longer exists.');
          const p = await r.saveAssets(id, fn(current.assets));
          latest.current = [p, ...latest.current.filter((x) => x.id !== id)];
          upsert(p);
          return p;
        });
        assetQueue.current = run.catch(() => undefined);
        return run;
      },
      putFile: (projectId, file) => requireRepo().putFile(projectId, file),
      fileUrl: (path) => requireRepo().fileUrl(path),
      removeFile: (path) => requireRepo().removeFile(path),
      async remove(id) {
        await requireRepo().remove(id);
        setProjects((prev) => prev.filter((x) => x.id !== id));
      },
      async removeAll() {
        await requireRepo().removeAll();
        setProjects([]);
      },
    }),
    [projects, isLoading, error, repo, refresh, requireRepo],
  );

  return <ProjectsContext.Provider value={value}>{children}</ProjectsContext.Provider>;
}

export function useProjects(): ProjectsContextValue {
  const ctx = useContext(ProjectsContext);
  if (!ctx) throw new Error('useProjects must be used inside <ProjectsProvider>');
  return ctx;
}

export function useProject(id: string | undefined): Project | undefined {
  const { projects } = useProjects();
  return projects.find((p) => p.id === id);
}
