/**
 * Lightweight deterministic PRNG utilities for World Weaver's offline
 * procedural worldbuilding generators. Zero external dependencies.
 */

/** FNV-1a 32-bit hash converting arbitrary string/number seeds into uint32. */
export function hashSeedString(seed: string | number): number {
  if (typeof seed === 'number' && Number.isFinite(seed)) {
    return (Math.floor(seed) >>> 0) || 1;
  }
  const str = String(seed).trim() || 'world-weaver';
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) || 1;
}

/** Deterministic Mulberry32 PRNG returning floats in [0, 1). */
export function createMulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Create a PRNG from an optional seed (or fresh non-deterministic seed). */
export function createGeneratorRng(seed?: string | number): () => number {
  if (seed !== undefined && String(seed).trim() !== '') {
    return createMulberry32(hashSeedString(seed));
  }
  const randomSeed = (Math.floor(Math.random() * 0xffffffff) ^ Date.now()) >>> 0;
  return createMulberry32(randomSeed || 1);
}

/** Generate a short human-readable seed string for UI rerolls. */
export function createRandomSeed(): string {
  return String(Math.floor(100000 + Math.random() * 900000));
}

/** Pick a single element from a non-empty readonly array. */
export function pickOne<T>(items: readonly T[], rng: () => number): T {
  const idx = Math.floor(rng() * items.length);
  const clamped = Math.max(0, Math.min(items.length - 1, idx));
  return items[clamped] as T;
}

/** Integer in [min, max] inclusive. */
export function randInt(min: number, max: number, rng: () => number): number {
  const lo = Math.ceil(min);
  const hi = Math.floor(max);
  return lo + Math.floor(rng() * (hi - lo + 1));
}
