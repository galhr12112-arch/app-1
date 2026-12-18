/** Small deterministic PRNG (mulberry32): the same seed always plans the same commercial. */
export function createRandom(seed: number) {
  let a = seed >>> 0 || 1;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    range: (min: number, max: number) => min + (max - min) * next(),
    pick: <T,>(items: readonly T[]): T => items[Math.floor(next() * items.length) % items.length],
    sign: () => (next() < 0.5 ? -1 : 1),
  };
}
export type Random = ReturnType<typeof createRandom>;
