/**
 * Pure TypeScript Order-2 Markov Chain & Phonotactic Filter for
 * World Weaver's offline Conlang & Culture Name Engine.
 * Zero external dependencies. Deterministic via injected Mulberry32 PRNG.
 */

const START_CHAR = '^';
const END_CHAR = '$';

export interface MarkovModel {
  version: 1;
  /** Effective Markov order (2 by default; drops to 1 when training corpus is tiny). */
  order: 1 | 2;
  /** Weighted starting grams (length = order). */
  starts: Record<string, number>;
  /** Order-2 transition table: 2-char context -> next char -> count. */
  transitions2: Record<string, Record<string, number>>;
  /** Order-1 fallback transition table: 1-char context -> next char -> count. */
  transitions1: Record<string, Record<string, number>>;
  /** Derived default minimum name length. */
  minLen: number;
  /** Derived default maximum name length. */
  maxLen: number;
  /** Max consecutive consonants allowed (derived from corpus, min 3). */
  maxConsonantRun: number;
  /** Max consecutive vowels allowed (derived from corpus, min 2). */
  maxVowelRun: number;
  /** Lowercased deduplicated samples (capped) for exact-duplicate filtering & tiny-corpus fallback. */
  samples: string[];
  /** Total cleaned samples used to train this model. */
  sampleCount: number;
}

export interface MarkovGenerateOptions {
  /** Minimum output length (characters). */
  minLen?: number;
  /** Maximum output length (characters). */
  maxLen?: number;
  /** Sampling temperature (0.5 = conservative/corpus-like, 1.0 = balanced, 1.4 = inventive). */
  temperature?: number;
  /** Allow returning exact matches from the training corpus. Defaults to false. */
  allowExact?: boolean;
  /** Maximum retry attempts before falling back cleanly. Defaults to 48. */
  maxAttempts?: number;
}

const VOWEL_REGEX = /^[aeiouyàáâãäåèéêëìíîïòóôõöùúûüýÿ]$/i;
const ALPHA_REGEX = /^[a-zàáâãäåèéêëìíîïòóôõöùúûüýÿñçšžłøß]$/i;

function isVowel(ch: string): boolean {
  return VOWEL_REGEX.test(ch);
}

function isConsonant(ch: string): boolean {
  return ALPHA_REGEX.test(ch) && !isVowel(ch);
}

function longestRun(word: string, predicate: (ch: string) => boolean): number {
  let max = 0;
  let cur = 0;
  for (let i = 0; i < word.length; i++) {
    const ch = word[i] ?? '';
    if (predicate(ch)) {
      cur += 1;
      if (cur > max) max = cur;
    } else {
      cur = 0;
    }
  }
  return max;
}

/**
 * Cleanly capitalize a generated name, honoring spaces, hyphens, and apostrophes.
 */
export function capitalizeName(raw: string): string {
  const cleaned = raw.replace(/\s{2,}/g, ' ').trim();
  if (!cleaned) return '';
  return cleaned
    .split(/(\s+|-)/)
    .map((part) => {
      if (!part || part === '-' || /^\s+$/.test(part)) return part;
      // Capitalize after apostrophe only for Irish/Scottish-style O'/D'/Mc prefixes
      if (/^[od]'[a-z]/i.test(part)) {
        return `${part.charAt(0).toUpperCase()}'${part.charAt(2).toUpperCase()}${part.slice(3)}`;
      }
      return part.charAt(0).toUpperCase() + part.slice(1);
    })
    .join('');
}

/**
 * Parse user-pasted custom example names (newline or comma separated).
 * Trims whitespace, strips bullets/numbers, removes empty strings, and deduplicates.
 */
export function parseNameSamples(raw: string, maxSamples = 200): string[] {
  const parts = raw.split(/[\r\n,;]+/);
  const seen = new Set<string>();
  const out: string[] = [];

  for (const part of parts) {
    const cleaned = part
      .replace(/^[\s*\-•\d.)]+/, '')
      .replace(/[\^$]/g, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
    if (cleaned.length < 2) continue;
    if (cleaned.length > 48) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
    if (out.length >= maxSamples) break;
  }

  return out;
}

function incrementCount(table: Record<string, number>, key: string): void {
  table[key] = (table[key] ?? 0) + 1;
}

function incrementTransition(
  table: Record<string, Record<string, number>>,
  context: string,
  next: string,
): void {
  let bucket = table[context];
  if (!bucket) {
    bucket = {};
    table[context] = bucket;
  }
  bucket[next] = (bucket[next] ?? 0) + 1;
}

/**
 * Train a compact, serializable order-2 Markov chain model from sample names.
 * Falls back to effective order 1 when the corpus is very small (< 10 names).
 */
export function trainMarkovModel(rawSamples: readonly string[], order: 1 | 2 = 2): MarkovModel {
  const cleaned: string[] = [];
  const seen = new Set<string>();
  for (const s of rawSamples) {
    const trimmed = String(s)
      .replace(/[\^$]/g, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
    if (trimmed.length < 2) continue;
    const lower = trimmed.toLowerCase();
    if (seen.has(lower)) continue;
    seen.add(lower);
    cleaned.push(lower);
  }

  const effectiveSamples = cleaned.length > 0 ? cleaned : ['arden', 'valen', 'mercer', 'solis'];
  const effectiveOrder: 1 | 2 = order === 2 && effectiveSamples.length >= 10 ? 2 : 1;

  const starts: Record<string, number> = {};
  const transitions2: Record<string, Record<string, number>> = {};
  const transitions1: Record<string, Record<string, number>> = {};

  let totalLen = 0;
  let observedMin = Infinity;
  let observedMax = 0;
  let observedConsonantRun = 0;
  let observedVowelRun = 0;

  for (const word of effectiveSamples) {
    totalLen += word.length;
    if (word.length < observedMin) observedMin = word.length;
    if (word.length > observedMax) observedMax = word.length;

    const cRun = longestRun(word, isConsonant);
    const vRun = longestRun(word, isVowel);
    if (cRun > observedConsonantRun) observedConsonantRun = cRun;
    if (vRun > observedVowelRun) observedVowelRun = vRun;

    const padded1 = `${START_CHAR}${word}${END_CHAR}`;
    for (let i = 0; i < padded1.length - 1; i++) {
      const ctx = padded1[i] ?? START_CHAR;
      const next = padded1[i + 1] ?? END_CHAR;
      incrementTransition(transitions1, ctx, next);
    }

    const padded2 = `${START_CHAR}${START_CHAR}${word}${END_CHAR}`;
    for (let i = 0; i < padded2.length - 2; i++) {
      const ctx = padded2.slice(i, i + 2);
      const next = padded2[i + 2] ?? END_CHAR;
      incrementTransition(transitions2, ctx, next);
    }

    if (effectiveOrder === 2) {
      const startGram = word.slice(0, Math.min(2, word.length));
      if (startGram) incrementCount(starts, startGram);
    } else {
      const startGram = word.slice(0, 1);
      if (startGram) incrementCount(starts, startGram);
    }
  }

  const avgLen = totalLen / effectiveSamples.length;
  const minLen = Math.max(3, Math.min(observedMin, Math.floor(avgLen - 1)));
  const maxLen = Math.min(
    24,
    Math.max(minLen + 3, Math.min(observedMax + 3, Math.ceil(avgLen + 5))),
  );

  // Strict phonotactic caps: reject 4+ consecutive consonants unless the corpus itself has them.
  const maxConsonantRun = Math.max(3, Math.min(5, observedConsonantRun));
  const maxVowelRun = Math.max(2, Math.min(4, observedVowelRun));

  return {
    version: 1,
    order: effectiveOrder,
    starts,
    transitions2,
    transitions1,
    minLen,
    maxLen,
    maxConsonantRun,
    maxVowelRun,
    samples: effectiveSamples.slice(0, 60),
    sampleCount: effectiveSamples.length,
  };
}

function weightedPick(
  bucket: Record<string, number>,
  rng: () => number,
  temperature: number,
): string | null {
  const keys = Object.keys(bucket);
  if (keys.length === 0) return null;

  const invTemp = 1 / Math.max(0.25, Math.min(2.5, temperature));
  let total = 0;
  const weights: number[] = new Array(keys.length);

  for (let i = 0; i < keys.length; i++) {
    const key = keys[i] as string;
    const raw = bucket[key] ?? 0;
    const w = raw > 0 ? Math.pow(raw, invTemp) : 0;
    weights[i] = w;
    total += w;
  }

  if (!Number.isFinite(total) || total <= 0) {
    return keys[Math.floor(rng() * keys.length)] ?? null;
  }

  let threshold = rng() * total;
  for (let i = 0; i < keys.length; i++) {
    threshold -= weights[i] ?? 0;
    if (threshold <= 0) return keys[i] ?? null;
  }
  return keys[keys.length - 1] ?? null;
}

/**
 * Phonotactic & anti-gibberish check for generated names.
 */
export function passesPhonotacticFilter(
  candidate: string,
  model: MarkovModel,
  minLen: number,
  maxLen: number,
): boolean {
  const cleaned = candidate.trim();
  if (cleaned.length < minLen || cleaned.length > maxLen) return false;
  // Reject 3+ identical consecutive characters (e.g., "aaa", "xxxx")
  if (/(.)\1\1/i.test(cleaned)) return false;
  // Reject leading/trailing punctuation
  if (/^[-'\s]|[-'\s]$/.test(cleaned)) return false;
  // Reject doubled punctuation
  if (/[-']{2,}/.test(cleaned)) return false;
  // Reject impossible consonant or vowel runs relative to the corpus
  if (longestRun(cleaned, isConsonant) > model.maxConsonantRun) return false;
  if (longestRun(cleaned, isVowel) > model.maxVowelRun) return false;
  // Ensure at least one vowel in alphabetic names (unless corpus has vowelless words like "Krz" / callsigns)
  if (/[a-z]/i.test(cleaned) && !/[aeiouyàáâãäåèéêëìíîïòóôõöùúûüýÿ]/i.test(cleaned)) {
    const corpusHasVowelless = model.samples.some(
      (s) => !/[aeiouyàáâãäåèéêëìíîïòóôõöùúûüýÿ]/i.test(s),
    );
    if (!corpusHasVowelless) return false;
  }
  return true;
}

function walkChain(
  model: MarkovModel,
  rng: () => number,
  maxLen: number,
  temperature: number,
): string {
  const start = weightedPick(model.starts, rng, temperature);
  let out = start ?? '';
  if (!out) return '';

  const hardCap = Math.max(4, Math.min(36, maxLen + 2));
  const maxSteps = hardCap * 3;
  let steps = 0;

  while (out.length < hardCap && steps < maxSteps) {
    steps += 1;
    let next: string | null = null;
    if (model.order === 2 && out.length >= 2) {
      const ctx2 = out.slice(-2);
      const bucket2 = model.transitions2[ctx2];
      // Fall back to order-1 when order-2 context is missing or only has 1 narrow option on small corpora
      if (bucket2 && Object.keys(bucket2).length > 0) {
        next = weightedPick(bucket2, rng, temperature);
      }
    }
    if (next === null && out.length >= 1) {
      const ctx1 = out.slice(-1);
      const bucket1 = model.transitions1[ctx1];
      if (bucket1 && Object.keys(bucket1).length > 0) {
        next = weightedPick(bucket1, rng, temperature);
      }
    }
    if (next === null || next === END_CHAR) break;
    if (next === START_CHAR) continue;
    out += next;
  }

  return out;
}

/**
 * Tiny-corpus fallback: cleanly splice the start of one sample with the tail of another.
 */
function blendSamples(samples: readonly string[], rng: () => number): string {
  if (samples.length === 0) return 'Arden';
  if (samples.length === 1) return samples[0] ?? 'Arden';
  const a = samples[Math.floor(rng() * samples.length)] ?? samples[0] ?? 'ar';
  let b = samples[Math.floor(rng() * samples.length)] ?? samples[1] ?? 'en';
  if (b === a && samples.length > 1) {
    b = samples[(samples.indexOf(a) + 1) % samples.length] ?? b;
  }
  const splitA = Math.max(1, Math.min(a.length - 1, Math.ceil(a.length * 0.5)));
  const splitB = Math.max(1, Math.min(b.length - 1, Math.floor(b.length * 0.5)));
  return `${a.slice(0, splitA)}${b.slice(splitB)}`.replace(/(.)\1\1+/g, '$1$1');
}

/**
 * Generate a single pronounceable, phonotactically filtered name from a trained MarkovModel.
 */
export function generateFromMarkovModel(
  model: MarkovModel,
  rng: () => number,
  options: MarkovGenerateOptions = {},
): string {
  const minLen = Math.max(2, Math.min(24, Math.floor(options.minLen ?? model.minLen)));
  const maxLen = Math.max(minLen, Math.min(32, Math.floor(options.maxLen ?? model.maxLen)));
  const temperature = options.temperature ?? 1.0;
  const allowExact = options.allowExact ?? false;
  const maxAttempts = Math.max(8, Math.min(120, Math.floor(options.maxAttempts ?? 48)));

  const sampleSet = new Set(model.samples.map((s) => s.toLowerCase()));
  let bestFallback = '';

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const raw = walkChain(model, rng, maxLen, temperature);
    if (!raw) continue;
    if (!passesPhonotacticFilter(raw, model, minLen, maxLen)) {
      if (
        !bestFallback &&
        raw.length >= minLen &&
        raw.length <= maxLen &&
        !/(.)\1\1/i.test(raw)
      ) {
        bestFallback = raw;
      }
      continue;
    }

    const lower = raw.toLowerCase();
    if (!allowExact && sampleSet.has(lower)) {
      if (!bestFallback) bestFallback = raw;
      continue;
    }

    return capitalizeName(raw);
  }

  // Try blending samples for tiny corpora if chain kept reproducing exact training words
  if (model.sampleCount <= 12) {
    for (let i = 0; i < 12; i++) {
      const blended = blendSamples(model.samples, rng);
      if (
        passesPhonotacticFilter(blended, model, minLen, maxLen) &&
        (allowExact || !sampleSet.has(blended.toLowerCase()))
      ) {
        return capitalizeName(blended);
      }
    }
  }

  if (bestFallback) {
    return capitalizeName(bestFallback);
  }

  const pick = model.samples[Math.floor(rng() * model.samples.length)] ?? 'Arden';
  return capitalizeName(pick);
}

/**
 * Safely validate and normalize a deserialized MarkovModel from app_kv JSON.
 */
export function validateMarkovModel(raw: unknown): MarkovModel | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (obj['version'] !== 1) return null;
  const order = obj['order'] === 2 ? 2 : obj['order'] === 1 ? 1 : null;
  if (!order) return null;
  if (!obj['starts'] || typeof obj['starts'] !== 'object') return null;
  if (!obj['transitions1'] || typeof obj['transitions1'] !== 'object') return null;
  if (!obj['transitions2'] || typeof obj['transitions2'] !== 'object') return null;
  if (!Array.isArray(obj['samples'])) return null;

  const num = (key: string, fallback: number, lo: number, hi: number): number => {
    const v = obj[key];
    if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
    return Math.max(lo, Math.min(hi, Math.round(v)));
  };

  return {
    version: 1,
    order,
    starts: obj['starts'] as Record<string, number>,
    transitions2: obj['transitions2'] as Record<string, Record<string, number>>,
    transitions1: obj['transitions1'] as Record<string, Record<string, number>>,
    minLen: num('minLen', 3, 2, 20),
    maxLen: num('maxLen', 12, 4, 32),
    maxConsonantRun: num('maxConsonantRun', 3, 2, 6),
    maxVowelRun: num('maxVowelRun', 2, 2, 5),
    samples: obj['samples']
      .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
      .slice(0, 60),
    sampleCount: num('sampleCount', obj['samples'].length, 1, 500),
  };
}
