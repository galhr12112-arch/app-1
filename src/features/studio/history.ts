/**
 * Undo/redo history with "preview" support:
 *  - preview(next): live update while a slider is dragged (not an undo step)
 *  - commit(next):  finalises a change as one undo step
 */
export interface History<T> {
  past: T[];
  /** Last committed state. */
  base: T;
  /** What is displayed (equals base unless a preview is in progress). */
  present: T;
  future: T[];
}

export type HistoryAction<T> =
  | { type: 'preview'; next: T }
  | { type: 'commit'; next?: T }
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'reset'; state: T };

export const HISTORY_LIMIT = 100;

export function createHistory<T>(initial: T): History<T> {
  return { past: [], base: initial, present: initial, future: [] };
}

export function historyReducer<T>(h: History<T>, action: HistoryAction<T>, equals: (a: T, b: T) => boolean = Object.is): History<T> {
  switch (action.type) {
    case 'preview':
      return { ...h, present: action.next };
    case 'commit': {
      const next = action.next ?? h.present;
      // A commit that changes nothing (e.g. a tap on the current value) is not an undo step.
      if (next === h.base || equals(next, h.base)) return { ...h, present: h.base };
      return { past: [...h.past, h.base].slice(-HISTORY_LIMIT), base: next, present: next, future: [] };
    }
    case 'undo': {
      if (h.present !== h.base) return { ...h, present: h.base }; // cancel an in-flight preview
      if (h.past.length === 0) return h;
      const prev = h.past[h.past.length - 1];
      return { past: h.past.slice(0, -1), base: prev, present: prev, future: [h.base, ...h.future] };
    }
    case 'redo': {
      if (h.future.length === 0) return h;
      const [next, ...rest] = h.future;
      return { past: [...h.past, h.base], base: next, present: next, future: rest };
    }
    case 'reset':
      return createHistory(action.state);
  }
}

export const canUndo = <T,>(h: History<T>) => h.past.length > 0 || h.present !== h.base;
export const canRedo = <T,>(h: History<T>) => h.future.length > 0;
