import type {
  BillingMode,
  ImageProviderId,
  ImageProviderPreset,
  NanoGptSettings,
  TextProviderId,
  TextProviderPreset,
} from './types';

export const PROVIDER_API_KEY_STORAGE_KEYS: Readonly<Record<TextProviderId, string>> = {
  nanogpt: 'ww_secret_nanogpt_api_key',
  openrouter: 'ww_secret_openrouter_api_key',
  openai: 'ww_secret_openai_api_key',
  gemini: 'ww_secret_gemini_api_key',
  custom: 'ww_secret_custom_api_key',
};

const SETTINGS_STORAGE_KEY = 'ww_nanogpt_settings';
const DIRECT_ORIGIN = 'https://nano-gpt.com';
const PROXY_ORIGIN = '/nano-gpt';

export const TEXT_PROVIDER_PRESETS: readonly TextProviderPreset[] = [
  {
    id: 'nanogpt',
    label: 'NanoGPT',
    defaultBaseUrl: 'https://nano-gpt.com/api/v1',
    defaultModelPlaceholder: 'chatgpt-4o-latest',
    apiKeyPlaceholder: 'Paste your NanoGPT API key…',
    docsHint:
      'Supports Pay-as-you-go & Subscription modes, plus Wiki Art and Sketch-to-Map image generation.',
    browserNote: 'Works directly from the browser (or via the local dev proxy during development).',
    supportsBrowserDirect: true,
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    defaultModelPlaceholder: 'openai/gpt-4o-mini',
    apiKeyPlaceholder: 'Paste your OpenRouter API key (sk-or-…)…',
    docsHint:
      'One key for hundreds of models from OpenAI, Anthropic, Google, Meta, and more via OpenRouter.',
    browserNote:
      'Direct browser requests supported (sends World Weaver origin and title headers).',
    supportsBrowserDirect: true,
  },
  {
    id: 'openai',
    label: 'OpenAI',
    defaultBaseUrl: 'https://api.openai.com/v1',
    defaultModelPlaceholder: 'gpt-4o-mini',
    apiKeyPlaceholder: 'Paste your OpenAI API key (sk-…)…',
    docsHint: 'Uses OpenAI Chat Completions with your own API key.',
    browserNote:
      'Note: Direct browser calls may be blocked by CORS depending on your browser or OpenAI setup.',
    supportsBrowserDirect: true,
  },
  {
    id: 'gemini',
    label: 'Google Gemini',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    defaultModelPlaceholder: 'gemini-2.5-flash',
    apiKeyPlaceholder: 'Paste your Gemini API key (AIza…)…',
    docsHint: 'Uses Google Gemini’s OpenAI-compatible endpoint with your Google AI Studio key.',
    browserNote: 'Direct browser requests supported on Gemini’s OpenAI-compatible endpoint.',
    supportsBrowserDirect: true,
  },
  {
    id: 'custom',
    label: 'Custom (OpenAI-compatible)',
    defaultBaseUrl: '',
    defaultModelPlaceholder: 'llama3.2',
    apiKeyPlaceholder: 'Optional for localhost, or paste bearer token…',
    docsHint:
      'Connect Ollama, LM Studio, vLLM, or any OpenAI-compatible API server. Trailing slashes and /chat/completions are trimmed automatically.',
    browserNote:
      'Allows https:// URLs, or http://localhost / http://127.0.0.1 for local servers (API key optional on localhost).',
    supportsBrowserDirect: true,
  },
];

export const IMAGE_PROVIDER_PRESETS: readonly ImageProviderPreset[] = [
  {
    id: 'nanogpt',
    label: 'NanoGPT',
    defaultBaseUrl: 'https://nano-gpt.com',
    apiKeyPlaceholder: 'Paste your NanoGPT API key…',
    docsHint:
      'Supports both Pay-as-you-go and Subscription-included image models, plus Sketch-to-Map (Img2Img).',
    billingNote:
      'Subscription-included models are covered by your NanoGPT plan; paid models deduct balance.',
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    apiKeyPlaceholder: 'Paste your OpenRouter API key (sk-or-…)…',
    docsHint:
      'Uses OpenRouter’s Unified Image API across GPT Image, Gemini, Flux, Seedream, and Recraft models.',
    billingNote:
      'OpenRouter image models require a paid credit balance — none are available on the free tier.',
  },
  {
    id: 'none',
    label: 'Off (Disabled)',
    defaultBaseUrl: '',
    apiKeyPlaceholder: '',
    docsHint: 'Turns off Wiki Art generation and Sketch-to-Map on this device.',
    billingNote: 'Your text / chat provider keeps working normally.',
  },
];

export const DEFAULT_NANOGPT_SETTINGS: NanoGptSettings = {
  textProvider: 'nanogpt',
  imageProvider: 'nanogpt',
  customBaseUrl: '',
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

export function isTextProviderId(value: unknown): value is TextProviderId {
  return (
    value === 'nanogpt' ||
    value === 'openrouter' ||
    value === 'openai' ||
    value === 'gemini' ||
    value === 'custom'
  );
}

export function isImageProviderId(value: unknown): value is ImageProviderId {
  return value === 'nanogpt' || value === 'openrouter' || value === 'none';
}

export function getTextProviderPreset(provider: TextProviderId): TextProviderPreset {
  const found = TEXT_PROVIDER_PRESETS.find((p) => p.id === provider);
  return found ?? TEXT_PROVIDER_PRESETS[0]!;
}

export function getImageProviderPreset(provider: ImageProviderId): ImageProviderPreset {
  const found = IMAGE_PROVIDER_PRESETS.find((p) => p.id === provider);
  return found ?? IMAGE_PROVIDER_PRESETS[0]!;
}

export function isLocalHostUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return (
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    );
  } catch {
    return false;
  }
}

/**
 * Normalizes a user-supplied OpenAI-compatible Base URL:
 * - Trims whitespace and trailing slashes
 * - Strips accidental trailing `/chat/completions`
 * - Allows `https://` URLs or `http://localhost` / `http://127.0.0.1`
 * - Returns `''` when empty or invalid
 */
export function normalizeCustomBaseUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const withoutEndpoint = trimmed
    .replace(/\/+$/, '')
    .replace(/\/chat\/completions$/i, '')
    .replace(/\/+$/, '');
  try {
    const parsed = new URL(withoutEndpoint);
    const isHttps = parsed.protocol === 'https:';
    const isLocalHttp =
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');
    if (!isHttps && !isLocalHttp) {
      return '';
    }
    const cleanPath = parsed.pathname.replace(/\/+$/, '');
    return `${parsed.origin}${cleanPath}`;
  } catch {
    return '';
  }
}

export function sanitizeApiKey(raw: string): string {
  return raw.replace(/[^\x21-\x7E]/g, '');
}

export function getProviderApiKey(
  provider: TextProviderId,
  storage: Pick<Storage, 'getItem'> | null = typeof localStorage !== 'undefined' ? localStorage : null,
): string {
  if (!storage) return '';
  const key = PROVIDER_API_KEY_STORAGE_KEYS[provider];
  try {
    return sanitizeApiKey(storage.getItem(key) ?? '');
  } catch {
    return '';
  }
}

export function setProviderApiKey(
  provider: TextProviderId,
  apiKey: string,
  storage: Pick<Storage, 'setItem' | 'removeItem'> | null = typeof localStorage !== 'undefined'
    ? localStorage
    : null,
): void {
  if (!storage) return;
  const key = PROVIDER_API_KEY_STORAGE_KEYS[provider];
  const sanitized = sanitizeApiKey(apiKey);
  if (!sanitized) {
    storage.removeItem(key);
    return;
  }
  storage.setItem(key, sanitized);
}

export function clearProviderApiKey(
  provider: TextProviderId,
  storage: Pick<Storage, 'removeItem'> | null = typeof localStorage !== 'undefined' ? localStorage : null,
): void {
  if (!storage) return;
  storage.removeItem(PROVIDER_API_KEY_STORAGE_KEYS[provider]);
}

export function getNanoGptApiKey(
  storage: Pick<Storage, 'getItem'> | null = typeof localStorage !== 'undefined' ? localStorage : null,
): string {
  return getProviderApiKey('nanogpt', storage);
}

export function setNanoGptApiKey(
  apiKey: string,
  storage: Pick<Storage, 'setItem' | 'removeItem'> | null = typeof localStorage !== 'undefined'
    ? localStorage
    : null,
): void {
  setProviderApiKey('nanogpt', apiKey, storage);
}

export function clearNanoGptApiKey(
  storage: Pick<Storage, 'removeItem'> | null = typeof localStorage !== 'undefined' ? localStorage : null,
): void {
  clearProviderApiKey('nanogpt', storage);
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
    textProvider: isTextProviderId(obj['textProvider'])
      ? obj['textProvider']
      : DEFAULT_NANOGPT_SETTINGS.textProvider,
    imageProvider: isImageProviderId(obj['imageProvider'])
      ? obj['imageProvider']
      : DEFAULT_NANOGPT_SETTINGS.imageProvider,
    customBaseUrl: typeof obj['customBaseUrl'] === 'string' ? obj['customBaseUrl'].trim() : '',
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

export function isDevProxyAvailable(): boolean {
  if (typeof import.meta !== 'undefined' && import.meta.env?.DEV) {
    return true;
  }
  if (typeof window !== 'undefined' && window.location) {
    const host = window.location.hostname;
    return host === 'localhost' || host === '127.0.0.1';
  }
  return false;
}

export function getApiOrigin(settings: Pick<NanoGptSettings, 'useDevProxy'>): string {
  return settings.useDevProxy && isDevProxyAvailable() ? PROXY_ORIGIN : DIRECT_ORIGIN;
}

export function getChatBaseUrl(
  settings: Pick<NanoGptSettings, 'billingMode' | 'useDevProxy'>,
): string {
  const origin = getApiOrigin(settings);
  return settings.billingMode === 'subscription'
    ? `${origin}/api/subscription/v1`
    : `${origin}/api/v1`;
}

export function getTextBaseUrl(
  settings: Pick<NanoGptSettings, 'textProvider' | 'customBaseUrl' | 'billingMode' | 'useDevProxy'>,
): string {
  if (settings.textProvider === 'nanogpt') {
    return getChatBaseUrl(settings);
  }
  if (settings.textProvider === 'custom') {
    return normalizeCustomBaseUrl(settings.customBaseUrl);
  }
  return getTextProviderPreset(settings.textProvider).defaultBaseUrl;
}

export function isLocalCustomEndpoint(
  settings: Pick<NanoGptSettings, 'textProvider' | 'customBaseUrl'>,
): boolean {
  if (settings.textProvider !== 'custom') return false;
  const normalized = normalizeCustomBaseUrl(settings.customBaseUrl);
  return normalized !== '' && isLocalHostUrl(normalized);
}

export function getActiveTextApiKey(
  settings?: Pick<NanoGptSettings, 'textProvider'>,
  storage: Pick<Storage, 'getItem'> | null = typeof localStorage !== 'undefined' ? localStorage : null,
): string {
  const resolved = settings ?? getNanoGptSettings(storage);
  return getProviderApiKey(resolved.textProvider, storage);
}

export function getImageProviderApiKey(
  provider: ImageProviderId,
  storage: Pick<Storage, 'getItem'> | null = typeof localStorage !== 'undefined' ? localStorage : null,
): string {
  if (provider === 'none') return '';
  return getProviderApiKey(provider, storage);
}

export function getActiveImageApiKey(
  settings?: Pick<NanoGptSettings, 'imageProvider'>,
  storage: Pick<Storage, 'getItem'> | null = typeof localStorage !== 'undefined' ? localStorage : null,
): string {
  const resolved = settings ?? getNanoGptSettings(storage);
  return getImageProviderApiKey(resolved.imageProvider, storage);
}

/**
 * Returns true when the active image provider is enabled (`'nanogpt'` or `'openrouter'`)
 * and has a saved API key for that provider in localStorage.
 */
export function hasActiveImageAiConfig(
  settings?: Pick<NanoGptSettings, 'imageProvider'>,
  storage: Pick<Storage, 'getItem'> | null = typeof localStorage !== 'undefined' ? localStorage : null,
): boolean {
  const resolved = settings ?? getNanoGptSettings(storage);
  if (resolved.imageProvider === 'none') return false;
  return Boolean(getImageProviderApiKey(resolved.imageProvider, storage));
}

/**
 * Returns true when the active text provider has a valid Base URL and either:
 * - a saved API key for that provider, OR
 * - uses a local `http://localhost` / `http://127.0.0.1` custom endpoint (key optional).
 */
export function hasActiveTextAiConfig(
  settings?: Pick<NanoGptSettings, 'textProvider' | 'customBaseUrl' | 'billingMode' | 'useDevProxy'>,
  storage: Pick<Storage, 'getItem'> | null = typeof localStorage !== 'undefined' ? localStorage : null,
): boolean {
  const resolved = settings ?? getNanoGptSettings(storage);
  const baseUrl = getTextBaseUrl(resolved);
  if (!baseUrl) return false;
  const apiKey = getActiveTextApiKey(resolved, storage);
  if (apiKey) return true;
  return isLocalCustomEndpoint(resolved);
}
