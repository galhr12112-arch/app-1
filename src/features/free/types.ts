/** A finished free-AI result: bytes in memory (web) or a cache file (iOS/Android). */
export interface FreeAiResult {
  bytes?: ArrayBuffer;
  uri?: string;
  byteLength: number;
  mime: string;
  meta?: Record<string, unknown>;
}
