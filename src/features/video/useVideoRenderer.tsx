import { useMemo } from 'react';

import { renderSceneToMp4, renderStill } from './renderScene';
import type { RenderedFile, RenderJob, StillJob } from './types';

/** Web: renders in the page itself. */
export function useVideoRenderer() {
  return useMemo(
    () => ({
      element: null,
      status: (typeof VideoEncoder !== 'undefined' ? 'ready' : 'unsupported') as 'ready' | 'loading' | 'unsupported',
      async renderVideo(job: RenderJob, opts: { onProgress?: (p: number) => void; signal?: AbortSignal }): Promise<RenderedFile> {
        const bytes = await renderSceneToMp4(job, opts);
        return { bytes: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, byteLength: bytes.byteLength };
      },
      async renderFrame(job: StillJob): Promise<RenderedFile> {
        const blob = await renderStill(job);
        const bytes = await blob.arrayBuffer();
        return { bytes, byteLength: bytes.byteLength };
      },
    }),
    [],
  );
}
