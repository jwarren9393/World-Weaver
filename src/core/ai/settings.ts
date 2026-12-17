import type { BillingMode, NanoGptSettings } from './types';

const API_KEY_STORAGE_KEY = 'ww_secret_nanogpt_api_key';
const SETTINGS_STORAGE_KEY = 'ww_nanogpt_settings';
const DIRECT_ORIGIN = 'https://nano-gpt.com';
const PROXY_ORIGIN = '/nano-gpt';

export const DEFAULT_NANOGPT_SETTINGS: NanoGptSettings = {
  billingMode: 'payg',
  useDevProxy: false,
  defaultModel: 'chatgpt-4o-latest',
  defaultImageModel: '',
  subscriptionOnlyImages: false,
  sampling: {
    temperature: 0.75,
    topP: 0.95,
  },
};

export function getNanoGptApiKey(
  storage: Pick<Storage, 'getItem'> | null = typeof localStorage !== 'undefined' ? localStorage : null,
): string {
  if (!storage) return '';
  try {
    return storage.getItem(API_KEY_STORAGE_KEY)?.trim() ?? '';
  } catch {
    return '';
  }
}

export function setNanoGptApiKey(
  apiKey: string,
  storage: Pick<Storage, 'setItem' | 'removeItem'> | null = typeof localStorage !== 'undefined'
    ? localStorage
    : null,
): void {
  if (!storage) return;
  const trimmed = apiKey.trim();
  if (!trimmed) {
    storage.removeItem(API_KEY_STORAGE_KEY);
    return;
  }
  storage.setItem(API_KEY_STORAGE_KEY, trimmed);
}

export function clearNanoGptApiKey(
  storage: Pick<Storage, 'removeItem'> | null = typeof localStorage !== 'undefined' ? localStorage : null,
): void {
  if (!storage) return;
  storage.removeItem(API_KEY_STORAGE_KEY);
}

function isBillingMode(value: unknown): value is BillingMode {
  return value === 'payg' || value === 'subscription';
}

export function sanitizeNanoGptSettings(raw: unknown): NanoGptSettings {
  if (!raw || typeof raw !== 'object') {
    return {
      ...DEFAULT_NANOGPT_SETTINGS,
      sampling: { ...DEFAULT_NANOGPT_SETTINGS.sampling },
    };
  }
  const obj = raw as Record<string, unknown>;
  const samplingObj =
    obj['sampling'] && typeof obj['sampling'] === 'object'
      ? (obj['sampling'] as Record<string, unknown>)
      : {};

  const temp =
    typeof samplingObj['temperature'] === 'number' && Number.isFinite(samplingObj['temperature'])
      ? Math.min(2, Math.max(0, samplingObj['temperature']))
      : DEFAULT_NANOGPT_SETTINGS.sampling.temperature;

  const topP =
    typeof samplingObj['topP'] === 'number' && Number.isFinite(samplingObj['topP'])
      ? Math.min(1, Math.max(0.05, samplingObj['topP']))
      : DEFAULT_NANOGPT_SETTINGS.sampling.topP;

  const maxTokens =
    typeof samplingObj['maxTokens'] === 'number' &&
    Number.isFinite(samplingObj['maxTokens']) &&
    samplingObj['maxTokens'] > 0
      ? Math.round(samplingObj['maxTokens'])
      : undefined;

  return {
    billingMode: isBillingMode(obj['billingMode'])
      ? obj['billingMode']
      : DEFAULT_NANOGPT_SETTINGS.billingMode,
    useDevProxy:
      typeof obj['useDevProxy'] === 'boolean'
        ? obj['useDevProxy']
        : DEFAULT_NANOGPT_SETTINGS.useDevProxy,
    defaultModel:
      typeof obj['defaultModel'] === 'string' && obj['defaultModel'].trim()
        ? obj['defaultModel'].trim()
        : DEFAULT_NANOGPT_SETTINGS.defaultModel,
    defaultImageModel:
      typeof obj['defaultImageModel'] === 'string' ? obj['defaultImageModel'].trim() : '',
    subscriptionOnlyImages:
      typeof obj['subscriptionOnlyImages'] === 'boolean' ? obj['subscriptionOnlyImages'] : false,
    sampling: {
      temperature: temp,
      topP,
      ...(maxTokens !== undefined ? { maxTokens } : {}),
    },
  };
}

export function getNanoGptSettings(
  storage: Pick<Storage, 'getItem'> | null = typeof localStorage !== 'undefined' ? localStorage : null,
): NanoGptSettings {
  if (!storage) return sanitizeNanoGptSettings(null);
  try {
    const raw = storage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return sanitizeNanoGptSettings(null);
    return sanitizeNanoGptSettings(JSON.parse(raw));
  } catch {
    return sanitizeNanoGptSettings(null);
  }
}

export function saveNanoGptSettings(
  settings: NanoGptSettings,
  storage: Pick<Storage, 'setItem'> | null = typeof localStorage !== 'undefined' ? localStorage : null,
): NanoGptSettings {
  const clean = sanitizeNanoGptSettings(settings);
  if (storage) {
    try {
      storage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(clean));
    } catch {
      // ignore
    }
  }
  return clean;
}

export function getApiOrigin(settings: Pick<NanoGptSettings, 'useDevProxy'>): string {
  return settings.useDevProxy ? PROXY_ORIGIN : DIRECT_ORIGIN;
}

export function getChatBaseUrl(
  settings: Pick<NanoGptSettings, 'billingMode' | 'useDevProxy'>,
): string {
  const origin = getApiOrigin(settings);
  return settings.billingMode === 'subscription'
    ? `${origin}/api/subscription/v1`
    : `${origin}/api/v1`;
}
