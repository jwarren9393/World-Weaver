/**
 * Deterministic seeded PRNG and 2D Simplex / FBM / Ridged / Domain-Warped noise
 * for World Weaver's offline Procedural Terrain Studio.
 * Zero external dependencies — pure TypeScript math.
 */

/** FNV-1a 32-bit hash for converting arbitrary seed strings into uint32 seeds. */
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

/** Generate a readable random seed string for UI rerolls. */
export function generateRandomSeed(): string {
  const value = Math.floor(100000 + Math.random() * 900000);
  return String(value);
}

const F2 = 0.5 * (Math.sqrt(3) - 1);
const G2 = (3 - Math.sqrt(3)) / 6;

const GRAD2: ReadonlyArray<readonly [number, number]> = [
  [1, 1],
  [-1, 1],
  [1, -1],
  [-1, -1],
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [-1, 1],
  [1, -1],
  [-1, -1],
];

export interface SimplexNoise2D {
  /** Sample 2D simplex noise in approximately [-1, 1]. */
  noise2D(x: number, y: number): number;
  /** Fractal Brownian Motion normalized to approximately [-1, 1]. */
  fbm(x: number, y: number, octaves?: number, lacunarity?: number, persistence?: number): number;
  /** Ridged multifractal noise normalized to [0, 1] for sharp mountain ranges. */
  ridged(x: number, y: number, octaves?: number, lacunarity?: number, persistence?: number): number;
  /** Domain-warped FBM for organic, non-blobby coastlines and landmasses. */
  warpedFbm(
    x: number,
    y: number,
    warpStrength: number,
    octaves?: number,
    lacunarity?: number,
    persistence?: number,
  ): number;
  /** High-frequency 2-octave FBM detail for crisp coves, barrier islets, and jagged coastlines. */
  coastDetail(x: number, y: number): number;
}

export function createSimplexNoise2D(seed: string | number): SimplexNoise2D {
  const rng = createMulberry32(hashSeedString(seed));
  const p = new Uint8Array(256);
  for (let i = 0; i < 256; i++) {
    p[i] = i;
  }
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = p[i]!;
    p[i] = p[j]!;
    p[j] = tmp;
  }

  const perm = new Uint8Array(512);
  const permMod12 = new Uint8Array(512);
  for (let i = 0; i < 512; i++) {
    const val = p[i & 255]!;
    perm[i] = val;
    permMod12[i] = val % 12;
  }

  const noise2D = (xin: number, yin: number): number => {
    const s = (xin + yin) * F2;
    const i = Math.floor(xin + s);
    const j = Math.floor(yin + s);
    const t = (i + j) * G2;
    const x0 = xin - (i - t);
    const y0 = yin - (j - t);

    const i1 = x0 > y0 ? 1 : 0;
    const j1 = x0 > y0 ? 0 : 1;

    const x1 = x0 - i1 + G2;
    const y1 = y0 - j1 + G2;
    const x2 = x0 - 1 + 2 * G2;
    const y2 = y0 - 1 + 2 * G2;

    const ii = i & 255;
    const jj = j & 255;

    let n0 = 0;
    let t0 = 0.5 - x0 * x0 - y0 * y0;
    if (t0 >= 0) {
      t0 *= t0;
      const gi0 = permMod12[ii + perm[jj]!]!;
      const g0 = GRAD2[gi0]!;
      n0 = t0 * t0 * (g0[0] * x0 + g0[1] * y0);
    }

    let n1 = 0;
    let t1 = 0.5 - x1 * x1 - y1 * y1;
    if (t1 >= 0) {
      t1 *= t1;
      const gi1 = permMod12[ii + i1 + perm[jj + j1]!]!;
      const g1 = GRAD2[gi1]!;
      n1 = t1 * t1 * (g1[0] * x1 + g1[1] * y1);
    }

    let n2 = 0;
    let t2 = 0.5 - x2 * x2 - y2 * y2;
    if (t2 >= 0) {
      t2 *= t2;
      const gi2 = permMod12[ii + 1 + perm[jj + 1]!]!;
      const g2 = GRAD2[gi2]!;
      n2 = t2 * t2 * (g2[0] * x2 + g2[1] * y2);
    }

    // Scale to approximately [-1, 1]
    return 70 * (n0 + n1 + n2);
  };

  const fbm = (
    x: number,
    y: number,
    octaves = 5,
    lacunarity = 2.05,
    persistence = 0.5,
  ): number => {
    let amp = 1;
    let freq = 1;
    let sum = 0;
    let norm = 0;
    for (let o = 0; o < octaves; o++) {
      sum += noise2D(x * freq, y * freq) * amp;
      norm += amp;
      amp *= persistence;
      freq *= lacunarity;
    }
    return norm > 0 ? sum / norm : 0;
  };

  const ridged = (
    x: number,
    y: number,
    octaves = 4,
    lacunarity = 2.1,
    persistence = 0.52,
  ): number => {
    let amp = 1;
    let freq = 1;
    let sum = 0;
    let norm = 0;
    let weight = 1;
    for (let o = 0; o < octaves; o++) {
      let signal = 1 - Math.abs(noise2D(x * freq, y * freq));
      signal *= signal;
      signal *= weight;
      weight = Math.max(0, Math.min(1, signal * 1.8));
      sum += signal * amp;
      norm += amp;
      amp *= persistence;
      freq *= lacunarity;
    }
    return norm > 0 ? Math.max(0, Math.min(1, sum / norm)) : 0;
  };

  const warpedFbm = (
    x: number,
    y: number,
    warpStrength: number,
    octaves = 5,
    lacunarity = 2.05,
    persistence = 0.5,
  ): number => {
    if (warpStrength <= 0.001) {
      return fbm(x, y, octaves, lacunarity, persistence);
    }
    const qx = fbm(x + 5.2, y + 1.3, 3, 2.0, 0.5);
    const qy = fbm(x + 1.7, y + 9.2, 3, 2.0, 0.5);
    return fbm(x + warpStrength * qx, y + warpStrength * qy, octaves, lacunarity, persistence);
  };

  const coastDetail = (x: number, y: number): number => {
    return fbm(x + 3.7, y - 2.9, 2, 2.2, 0.52);
  };

  return { noise2D, fbm, ridged, warpedFbm, coastDetail };
}
