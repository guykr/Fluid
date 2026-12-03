export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

/** Small deterministic PRNG (mulberry32) so levels can be reproduced. */
export function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const rand = (a: number, b: number) => a + Math.random() * (b - a);

export const randRange = (a: number, b: number, randFn: () => number = Math.random): number => a + randFn() * (b - a);

/** Unbiased Fisher-Yates shuffle returning a new array without mutating the input. */
export function shuffle<T>(arr: readonly T[], randFn: () => number = Math.random): T[] {
  const out = arr.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(randFn() * (i + 1));
    const tmp = out[i]!;
    out[i] = out[j]!;
    out[j] = tmp;
  }
  return out;
}
