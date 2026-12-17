import { useCallback, useEffect, useReducer, useState, useSyncExternalStore } from 'react';

import type { Project } from '@/features/projects/types';

import { StudioEngine } from './engine';
import { canRedo, canUndo, createHistory, historyReducer, type History, type HistoryAction } from './history';
import { parseScene, sameScene } from './scene';
import type { SceneDocument } from './types';

export type Updater = (doc: SceneDocument) => SceneDocument;

const sceneHistoryReducer = (h: History<SceneDocument>, a: HistoryAction<SceneDocument>) => historyReducer(h, a, sameScene);

/** The camera view is live engine state; compare everything else for "unsaved changes". */
function withView(doc: SceneDocument, view: SceneDocument['camera']['view']): SceneDocument {
  return { ...doc, camera: { ...doc.camera, view } };
}

/**
 * Editing state for one project's scene: undo/redo history, dirty tracking,
 * the per-studio 3D runtime and saving.
 */
export function useStudioDocument(project: Project, options: { autoRotateDefault: boolean; save: (scene: SceneDocument) => Promise<unknown> }) {
  const [initial] = useState(() => parseScene(project.scene, { hasPhoto: !!project.sourceImageUri, autoRotate: options.autoRotateDefault }));
  const [history, dispatch] = useReducer(sceneHistoryReducer, initial, createHistory);
  const [saved, setSaved] = useState(initial);
  const [viewChanged, setViewChanged] = useState(false);
  const [saving, setSaving] = useState(false);
  const [engine] = useState(() => new StudioEngine(initial));
  const doc = history.present;

  const preview = useCallback((fn: Updater) => dispatch({ type: 'preview', next: fn(history.present) }), [history.present]);
  const commit = useCallback((fn?: Updater) => dispatch({ type: 'commit', next: fn ? fn(history.present) : undefined }), [history.present]);
  const undo = useCallback(() => dispatch({ type: 'undo' }), []);
  const redo = useCallback(() => dispatch({ type: 'redo' }), []);
  const markViewChanged = useCallback(() => setViewChanged(true), []);

  // Keep the runtime in step with the document.
  const { duration, loop, keyframes } = doc.animation;
  useEffect(() => {
    engine.player.configure(duration, loop);
    engine.requestFrame();
  }, [engine, duration, loop]);
  useEffect(() => {
    engine.markTimeStale();
    engine.requestFrame();
  }, [engine, keyframes]);

  const dirty = viewChanged || !sameScene(withView(doc, saved.camera.view), saved);

  const save = useCallback(async () => {
    const snapshot = withView(history.present, engine.camera.view);
    setSaving(true);
    try {
      await options.save(snapshot);
      setSaved(snapshot);
      setViewChanged(false);
    } finally {
      setSaving(false);
    }
  }, [engine, history.present, options]);

  return {
    doc,
    engine,
    preview,
    commit,
    undo,
    redo,
    canUndo: canUndo(history),
    canRedo: canRedo(history),
    dirty,
    saving,
    save,
    markViewChanged,
  };
}

export type StudioDocument = ReturnType<typeof useStudioDocument>;

/** Re-render on timeline changes (throttled by the player). */
export function usePlayerState(engine: StudioEngine) {
  const time = useSyncExternalStore(engine.player.subscribe, () => engine.player.time);
  const playing = useSyncExternalStore(engine.player.subscribe, () => engine.player.playing);
  return { time, playing };
}
