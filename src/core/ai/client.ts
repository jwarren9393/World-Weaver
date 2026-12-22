import {
  buildOpenRouterImageHeaders,
  buildOpenRouterImagePayload,
  decodeBase64ImageToBlob,
  formatOpenRouterImageError,
  normalizeOpenRouterImageModels,
  OPENROUTER_IMAGES_API_BASE,
} from './openrouterImages';
import {
  getApiOrigin,
  getNanoGptApiKey,
  getNanoGptSettings,
  getProviderApiKey,
  getTextBaseUrl,
  getTextProviderPreset,
  isLocalCustomEndpoint,
} from './settings';
import { parseSseStream } from './sse';
import {
  NanoGptCancelledError,
  NanoGptError,
  type CompletionRequest,
  type CreditUsageResult,
  type GeneratedImageResult,
  type ImageGenerationRequest,
  type ImageProviderId,
  type NanoGptImageModel,
  type NanoGptModel,
  type NanoGptSettings,
  type StreamCallbacks,
  type TextProviderId,
} from './types';

export interface NanoGptClientDeps {
  fetchFn?: typeof fetch;
  /** NanoGPT API key reader (used for image/credit endpoints and NanoGPT text calls). */
  getApiKey?: () => string;
  /** Optional per-provider API key reader for text/chat routing. */
  getProviderApiKey?: (provider: TextProviderId) => string;
  getSettings?: () => NanoGptSettings;
}

function parseNumberOrNull(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const num = Number(value);
    if (Number.isFinite(num)) return num;
  }
  return null;
}

function normalizeModels(payload: unknown): NanoGptModel[] {
  const list = Array.isArray(payload)
    ? payload
    : payload && typeof payload === 'object' && Array.isArray((payload as { data?: unknown }).data)
      ? (payload as { data: unknown[] }).data
      : [];

  const result: NanoGptModel[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const id = typeof obj['id'] === 'string' ? obj['id'] : '';
    if (!id) continue;
    const name = typeof obj['name'] === 'string' && obj['name'] ? obj['name'] : id;
    const description = typeof obj['description'] === 'string' ? obj['description'] : undefined;
    const contextLength = parseNumberOrNull(obj['context_length'] ?? obj['contextLength']) ?? undefined;
    const pricingObj =
      obj['pricing'] && typeof obj['pricing'] === 'object'
        ? (obj['pricing'] as Record<string, unknown>)
        : undefined;

    result.push({
      id,
      name,
      description,
      contextLength,
      pricing: pricingObj
        ? {
            prompt: pricingObj['prompt'] as number | string | undefined,
            completion: pricingObj['completion'] as number | string | undefined,
          }
        : undefined,
    });
  }
  return result.sort((a, b) => a.name.localeCompare(b.name));
}

function parseSubscriptionIncluded(obj: Record<string, unknown>): boolean | undefined {
  for (const key of ['subscriptionIncluded', 'subscription_included', 'included_in_subscription']) {
    if (typeof obj[key] === 'boolean') return obj[key];
  }
  const sub = obj['subscription'];
  if (typeof sub === 'boolean') return sub;
  if (sub && typeof sub === 'object') {
    const subObj = sub as Record<string, unknown>;
    if (typeof subObj['included'] === 'boolean') return subObj['included'];
    if (typeof subObj['active'] === 'boolean') return subObj['active'];
  }
  return undefined;
}

function parseCostPositive(costVal: unknown): boolean | undefined {
  const direct = parseNumberOrNull(costVal);
  if (direct !== null) return direct > 0;
  if (costVal && typeof costVal === 'object') {
    const values = Object.values(costVal as Record<string, unknown>)
      .map(parseNumberOrNull)
      .filter((v): v is number => v !== null);
    if (values.length > 0) return values.some((v) => v > 0);
  }
  return undefined;
}

function parseResolutions(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: string[] = [];
  for (const entry of raw) {
    if (typeof entry === 'string' && entry.trim()) {
      out.push(entry.trim());
    } else if (entry && typeof entry === 'object') {
      const val = (entry as Record<string, unknown>)['value'];
      if (typeof val === 'string' && val.trim()) {
        out.push(val.trim());
      }
    }
  }
  return out.length > 0 ? out : undefined;
}

function normalizeImageModels(payload: unknown): NanoGptImageModel[] {
  let rawList: unknown[] = [];
  if (Array.isArray(payload)) {
    rawList = payload;
  } else if (payload && typeof payload === 'object') {
    const obj = payload as Record<string, unknown>;
    if (Array.isArray(obj['data'])) {
      rawList = obj['data'];
    } else if (obj['models'] && typeof obj['models'] === 'object') {
      const modelsObj = obj['models'] as Record<string, unknown>;
      if (Array.isArray(modelsObj['image'])) {
        rawList = modelsObj['image'];
      } else if (modelsObj['image'] && typeof modelsObj['image'] === 'object') {
        rawList = Object.entries(modelsObj['image'] as Record<string, unknown>).map(
          ([key, val]) => ({
            id: key,
            ...(val && typeof val === 'object' ? (val as Record<string, unknown>) : {}),
          }),
        );
      }
    }
  }

  const result: NanoGptImageModel[] = [];
  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const id =
      typeof obj['id'] === 'string' && obj['id']
        ? obj['id']
        : typeof obj['model'] === 'string'
          ? obj['model']
          : '';
    if (!id) continue;
    const name = typeof obj['name'] === 'string' && obj['name'] ? obj['name'] : id;
    const description = typeof obj['description'] === 'string' ? obj['description'] : undefined;
    const subscriptionIncluded = parseSubscriptionIncluded(obj);
    const hasPositiveCost = parseCostPositive(obj['cost']);
    const isPaid =
      typeof obj['isPaid'] === 'boolean'
        ? obj['isPaid']
        : subscriptionIncluded === true
          ? false
          : hasPositiveCost !== undefined
            ? hasPositiveCost
            : subscriptionIncluded === false
              ? true
              : undefined;
    const iconLabel = typeof obj['iconLabel'] === 'string' ? obj['iconLabel'] : undefined;
    const supportsImageToImage =
      typeof obj['supportsImageToImage'] === 'boolean'
        ? obj['supportsImageToImage']
        : iconLabel === 'image-to-image' ||
          iconLabel === 'both' ||
          Boolean(obj['inputImageConstraints']);
    const resolutions = parseResolutions(obj['resolutions']);

    result.push({
      id,
      name,
      description,
      isPaid,
      subscriptionIncluded,
      supportsImageToImage,
      iconLabel,
      resolutions,
    });
  }
  return result.sort((a, b) => a.name.localeCompare(b.name));
}

export class NanoGptClient {
  private readonly fetchFn: typeof fetch;
  private readonly getApiKey: () => string;
  private readonly getProviderApiKeyFn: ((provider: TextProviderId) => string) | null;
  private readonly getSettings: () => NanoGptSettings;
  private activeController: AbortController | null = null;
  private readonly openRouterImageModelCache = new Map<string, NanoGptImageModel>();

  constructor(deps: NanoGptClientDeps = {}) {
    this.fetchFn = deps.fetchFn ?? ((input, init) => globalThis.fetch(input, init));
    this.getApiKey = deps.getApiKey ?? (() => getNanoGptApiKey());
    this.getProviderApiKeyFn = deps.getProviderApiKey ?? null;
    this.getSettings = deps.getSettings ?? (() => getNanoGptSettings());
  }

  private readNanoGptApiKey(): string {
    if (this.getProviderApiKeyFn) {
      return this.getProviderApiKeyFn('nanogpt').trim();
    }
    return this.getApiKey().trim();
  }

  private readImageApiKey(provider: Exclude<ImageProviderId, 'none'>): string {
    if (this.getProviderApiKeyFn) {
      return this.getProviderApiKeyFn(provider).trim();
    }
    if (provider === 'nanogpt') {
      return this.readNanoGptApiKey();
    }
    return getProviderApiKey(provider).trim();
  }

  private requireApiKey(): string {
    const key = this.readNanoGptApiKey();
    if (!key) {
      throw new NanoGptError('No NanoGPT API key configured. Add your key in Settings.', null);
    }
    return key;
  }

  private readTextApiKey(settings: NanoGptSettings): string {
    if (this.getProviderApiKeyFn) {
      return this.getProviderApiKeyFn(settings.textProvider).trim();
    }
    if (settings.textProvider === 'nanogpt') {
      return this.readNanoGptApiKey();
    }
    return getProviderApiKey(settings.textProvider).trim();
  }

  private requireTextConfig(settings: NanoGptSettings): {
    baseUrl: string;
    apiKey: string;
    providerLabel: string;
  } {
    const preset = getTextProviderPreset(settings.textProvider);
    const baseUrl = getTextBaseUrl(settings);
    if (!baseUrl) {
      throw new NanoGptError(
        'Custom AI Base URL is missing or invalid. Enter an https:// URL (or http://localhost / http://127.0.0.1) in Settings.',
        null,
      );
    }
    const apiKey = this.readTextApiKey(settings);
    if (!apiKey && !isLocalCustomEndpoint(settings)) {
      throw new NanoGptError(`No ${preset.label} API key configured. Add your key in Settings.`, null);
    }
    return { baseUrl, apiKey, providerLabel: preset.label };
  }

  private buildHeaders(apiKey: string, includeJson = false): Record<string, string> {
    const headers: Record<string, string> = {};
    if (apiKey) {
      headers['Authorization'] = `Bearer ${apiKey}`;
    }
    if (includeJson) {
      headers['Content-Type'] = 'application/json';
    }
    return headers;
  }

  private buildTextHeaders(
    settings: NanoGptSettings,
    apiKey: string,
    includeJson = false,
  ): Record<string, string> {
    const headers = this.buildHeaders(apiKey, includeJson);
    if (settings.textProvider === 'openrouter' && typeof window !== 'undefined') {
      if (window.location?.origin) {
        headers['HTTP-Referer'] = window.location.origin;
      }
      headers['X-Title'] = 'World Weaver';
    }
    return headers;
  }

  private wrapFetchError(error: unknown, providerLabel: string): Error {
    if (error instanceof NanoGptError || error instanceof NanoGptCancelledError) {
      return error;
    }
    if (error instanceof TypeError) {
      return new NanoGptError(
        `Could not reach ${providerLabel} from the browser (${error.message}). Check your API key, Base URL, internet connection, or whether the provider allows direct browser requests (CORS).`,
        null,
      );
    }
    return error instanceof Error ? error : new Error(String(error));
  }

  private redactSecrets(text: string, secret?: string): string {
    let clean = text.replace(/Bearer\s+\S+/gi, 'Bearer [REDACTED]');
    if (secret && secret.length >= 4) {
      clean = clean.split(secret).join('[REDACTED]');
    }
    return clean;
  }

  private async readErrorMessage(res: Response, secret?: string): Promise<string> {
    try {
      const text = await res.text();
      if (!text) return `HTTP ${res.status}`;
      try {
        const parsed = JSON.parse(text) as { error?: { message?: string } | string; message?: string };
        if (typeof parsed.error === 'string') return this.redactSecrets(parsed.error, secret);
        if (parsed.error && typeof parsed.error === 'object' && parsed.error.message) {
          return this.redactSecrets(parsed.error.message, secret);
        }
        if (parsed.message) return this.redactSecrets(parsed.message, secret);
      } catch {
        // plain text
      }
      return this.redactSecrets(text.slice(0, 240), secret);
    } catch {
      return `HTTP ${res.status}`;
    }
  }

  async listModels(): Promise<NanoGptModel[]> {
    const settings = this.getSettings();
    const preset = getTextProviderPreset(settings.textProvider);
    const baseUrl = getTextBaseUrl(settings);
    if (!baseUrl) {
      throw new NanoGptError(
        'Custom AI Base URL is missing or invalid. Enter an https:// URL (or http://localhost / http://127.0.0.1) in Settings.',
        null,
      );
    }
    const apiKey = this.readTextApiKey(settings);
    const url =
      settings.textProvider === 'nanogpt' ? `${baseUrl}/models?detailed=true` : `${baseUrl}/models`;
    const headers = this.buildTextHeaders(settings, apiKey, false);

    let res: Response;
    try {
      res = await this.fetchFn(url, {
        method: 'GET',
        headers: Object.keys(headers).length > 0 ? headers : undefined,
      });
    } catch (error) {
      throw this.wrapFetchError(error, preset.label);
    }
    if (!res.ok) {
      throw new NanoGptError(await this.readErrorMessage(res, apiKey), res.status);
    }
    return normalizeModels(await res.json());
  }

  async listImageModels(options?: { subscriptionOnly?: boolean }): Promise<NanoGptImageModel[]> {
    const settings = this.getSettings();
    if (settings.imageProvider === 'none') {
      return [];
    }

    if (settings.imageProvider === 'openrouter') {
      if (options?.subscriptionOnly) {
        return [];
      }
      const apiKey = this.readImageApiKey('openrouter');
      const url = `${OPENROUTER_IMAGES_API_BASE}/images/models`;
      const headers = buildOpenRouterImageHeaders(apiKey, false);
      let res: Response;
      try {
        res = await this.fetchFn(url, {
          method: 'GET',
          headers: Object.keys(headers).length > 0 ? headers : undefined,
        });
      } catch (error) {
        throw this.wrapFetchError(error, 'OpenRouter');
      }
      if (!res.ok) {
        throw formatOpenRouterImageError(res.status, await this.readErrorMessage(res, apiKey));
      }
      const models = normalizeOpenRouterImageModels(await res.json());
      this.openRouterImageModelCache.clear();
      for (const m of models) {
        this.openRouterImageModelCache.set(m.id, m);
      }
      return models;
    }

    const apiKey = this.readImageApiKey('nanogpt');
    const url = `${getApiOrigin(settings)}/api/models/image?detailed=true`;
    let res: Response;
    try {
      res = await this.fetchFn(url, {
        method: 'GET',
        headers: apiKey ? this.buildHeaders(apiKey) : undefined,
      });
    } catch (error) {
      throw this.wrapFetchError(error, 'NanoGPT');
    }
    if (!res.ok) {
      throw new NanoGptError(await this.readErrorMessage(res, apiKey), res.status);
    }
    const all = normalizeImageModels(await res.json()).map((m) => ({
      ...m,
      provider: 'nanogpt' as const,
    }));
    if (options?.subscriptionOnly) {
      return all.filter((m) => m.subscriptionIncluded === true);
    }
    return all;
  }

  async fetchCreditUsage(): Promise<CreditUsageResult> {
    const settings = this.getSettings();
    const apiKey = this.requireApiKey();
    const origin = getApiOrigin(settings);

    let balanceRes: Response;
    try {
      balanceRes = await this.fetchFn(`${origin}/api/check-balance`, {
        method: 'POST',
        headers: {
          ...this.buildHeaders(apiKey, true),
          'x-api-key': apiKey,
        },
        body: JSON.stringify({}),
      });
    } catch (error) {
      throw this.wrapFetchError(error, 'NanoGPT');
    }

    if (!balanceRes.ok) {
      throw new NanoGptError(await this.readErrorMessage(balanceRes, apiKey), balanceRes.status);
    }

    const balanceJson = (await balanceRes.json()) as Record<string, unknown>;
    const balanceUsd =
      parseNumberOrNull(balanceJson['usd_balance'] ?? balanceJson['balance'] ?? balanceJson['credits']);

    let subscriptionActive = false;
    let subscriptionUsagePercent: number | null = null;
    let subscriptionRemainingLabel: string | null = null;

    if (settings.billingMode === 'subscription') {
      let subRes: Response;
      try {
        subRes = await this.fetchFn(`${origin}/api/subscription/v1/usage`, {
          method: 'GET',
          headers: this.buildHeaders(apiKey),
        });
      } catch (error) {
        throw this.wrapFetchError(error, 'NanoGPT');
      }
      if (subRes.ok) {
        const subJson = (await subRes.json()) as Record<string, unknown>;
        subscriptionActive = Boolean(subJson['active'] ?? true);
        const daily =
          subJson['daily'] && typeof subJson['daily'] === 'object'
            ? (subJson['daily'] as Record<string, unknown>)
            : null;
        const pct = parseNumberOrNull(
          daily?.['percentUsed'] ?? subJson['percentUsed'] ?? subJson['usagePercent'],
        );
        subscriptionUsagePercent = pct;
        if (pct !== null) {
          subscriptionRemainingLabel = `${Math.max(0, Math.round(100 - pct))}% remaining`;
        }
      }
    }

    return {
      balanceUsd,
      subscriptionActive,
      subscriptionUsagePercent,
      subscriptionRemainingLabel,
      raw: balanceJson,
    };
  }

  cancelActiveStream(): void {
    if (this.activeController) {
      this.activeController.abort();
      this.activeController = null;
    }
  }

  async streamCompletion(
    request: CompletionRequest,
    callbacks: StreamCallbacks,
  ): Promise<string> {
    this.cancelActiveStream();
    const settings = this.getSettings();
    const { baseUrl, apiKey, providerLabel } = this.requireTextConfig(settings);

    const controller = new AbortController();
    this.activeController = controller;
    const url = `${baseUrl}/chat/completions`;
    const model = request.model ?? settings.defaultModel;
    const temperature = request.sampling?.temperature ?? settings.sampling.temperature;
    const topP = request.sampling?.topP ?? settings.sampling.topP;
    const maxTokens = request.sampling?.maxTokens ?? settings.sampling.maxTokens;

    try {
      const res = await this.fetchFn(url, {
        method: 'POST',
        headers: this.buildTextHeaders(settings, apiKey, true),
        signal: controller.signal,
        body: JSON.stringify({
          model,
          messages: request.messages,
          temperature,
          top_p: topP,
          ...(maxTokens !== undefined ? { max_tokens: maxTokens } : {}),
          stream: true,
        }),
      });

      if (!res.ok) {
        throw new NanoGptError(await this.readErrorMessage(res, apiKey), res.status);
      }
      if (!res.body) {
        throw new NanoGptError(
          `${providerLabel} response did not include a readable stream.`,
          res.status,
        );
      }

      const reader = res.body.getReader();
      const fullText = await parseSseStream(reader, callbacks.onDelta, controller.signal);
      callbacks.onComplete?.(fullText);
      return fullText;
    } catch (error) {
      if (error instanceof NanoGptCancelledError) {
        throw error;
      }
      if (error instanceof DOMException && error.name === 'AbortError') {
        throw new NanoGptCancelledError();
      }
      if (controller.signal.aborted) {
        throw new NanoGptCancelledError();
      }
      throw this.wrapFetchError(error, providerLabel);
    } finally {
      if (this.activeController === controller) {
        this.activeController = null;
      }
    }
  }

  async complete(request: CompletionRequest): Promise<string> {
    const settings = this.getSettings();
    const { baseUrl, apiKey, providerLabel } = this.requireTextConfig(settings);
    const url = `${baseUrl}/chat/completions`;
    const model = request.model ?? settings.defaultModel;
    const temperature = request.sampling?.temperature ?? settings.sampling.temperature;
    const topP = request.sampling?.topP ?? settings.sampling.topP;
    const maxTokens = request.sampling?.maxTokens ?? settings.sampling.maxTokens;

    let res: Response;
    try {
      res = await this.fetchFn(url, {
        method: 'POST',
        headers: this.buildTextHeaders(settings, apiKey, true),
        body: JSON.stringify({
          model,
          messages: request.messages,
          temperature,
          top_p: topP,
          ...(maxTokens !== undefined ? { max_tokens: maxTokens } : {}),
          stream: false,
        }),
      });
    } catch (error) {
      throw this.wrapFetchError(error, providerLabel);
    }

    if (!res.ok) {
      throw new NanoGptError(await this.readErrorMessage(res, apiKey), res.status);
    }

    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: string | null } }>;
    };
    return json.choices?.[0]?.message?.content ?? '';
  }

  async generateImage(request: ImageGenerationRequest): Promise<GeneratedImageResult> {
    const settings = this.getSettings();
    if (settings.imageProvider === 'none') {
      throw new NanoGptError(
        'Image generation is turned off. Choose an Image Provider in Settings to generate art or render sketches.',
        null,
      );
    }

    if (settings.imageProvider === 'openrouter') {
      const apiKey = this.readImageApiKey('openrouter');
      if (!apiKey) {
        throw new NanoGptError(
          'No OpenRouter API key configured for image generation. Add your OpenRouter key in Settings.',
          null,
        );
      }
      const model = request.model ?? settings.defaultImageModel;
      const modelMeta = model ? this.openRouterImageModelCache.get(model) : undefined;
      const body = buildOpenRouterImagePayload({ ...request, model }, modelMeta);

      let res: Response;
      try {
        res = await this.fetchFn(`${OPENROUTER_IMAGES_API_BASE}/images`, {
          method: 'POST',
          headers: buildOpenRouterImageHeaders(apiKey, true),
          body: JSON.stringify(body),
        });
      } catch (error) {
        throw this.wrapFetchError(error, 'OpenRouter');
      }

      if (!res.ok) {
        throw formatOpenRouterImageError(res.status, await this.readErrorMessage(res, apiKey));
      }

      const json = (await res.json()) as {
        data?: Array<{
          b64_json?: string;
          media_type?: string;
          url?: string;
          revised_prompt?: string;
        }>;
      };
      const first = json.data?.[0];
      const revisedPrompt = first?.revised_prompt;

      if (first?.b64_json) {
        const decoded = decodeBase64ImageToBlob(first.b64_json, first.media_type);
        return { ...decoded, revisedPrompt };
      }

      if (first?.url) {
        let imgRes: Response;
        try {
          imgRes = await this.fetchFn(first.url);
        } catch (error) {
          throw this.wrapFetchError(error, 'OpenRouter');
        }
        if (!imgRes.ok) {
          throw new NanoGptError(
            `Failed to download generated image (${imgRes.status}).`,
            imgRes.status,
          );
        }
        const blob = await imgRes.blob();
        const rawMime = blob.type;
        const mimeType =
          !rawMime || rawMime === 'application/octet-stream'
            ? first.media_type || 'image/png'
            : rawMime;
        return { blob, mimeType, revisedPrompt };
      }

      throw new NanoGptError('OpenRouter image response did not contain image data.', res.status);
    }

    const apiKey = this.readImageApiKey('nanogpt');
    if (!apiKey) {
      throw new NanoGptError('No NanoGPT API key configured. Add your key in Settings.', null);
    }
    const origin = getApiOrigin(settings);
    const model = request.model ?? settings.defaultImageModel;
    if (!model) {
      throw new NanoGptError('No image model selected. Choose one in Settings or the generator.', null);
    }

    let res: Response;
    try {
      res = await this.fetchFn(`${origin}/api/generate-image`, {
        method: 'POST',
        headers: {
          ...this.buildHeaders(apiKey, true),
          'x-api-key': apiKey,
        },
        body: JSON.stringify({
          prompt: request.prompt,
          model,
          size: request.size ?? '1024x1024',
          n: request.n ?? 1,
          response_format: 'b64_json',
          ...(request.imageDataUrl ? { imageDataUrl: request.imageDataUrl } : {}),
          ...(request.strength !== undefined ? { strength: request.strength } : {}),
        }),
      });
    } catch (error) {
      throw this.wrapFetchError(error, 'NanoGPT');
    }

    if (!res.ok) {
      throw new NanoGptError(await this.readErrorMessage(res, apiKey), res.status);
    }

    const json = (await res.json()) as {
      data?: Array<{ b64_json?: string; url?: string; revised_prompt?: string }>;
      imageDataUrl?: string;
      imageUrl?: string;
    };

    const first = json.data?.[0];
    const revisedPrompt = first?.revised_prompt;

    if (first?.b64_json) {
      const decoded = decodeBase64ImageToBlob(first.b64_json, 'image/png');
      return { ...decoded, revisedPrompt };
    }

    const url = first?.url ?? json.imageDataUrl ?? json.imageUrl;
    if (url) {
      let imgRes: Response;
      try {
        imgRes = await this.fetchFn(url);
      } catch (error) {
        throw this.wrapFetchError(error, 'NanoGPT');
      }
      if (!imgRes.ok) {
        throw new NanoGptError(`Failed to download generated image (${imgRes.status}).`, imgRes.status);
      }
      const blob = await imgRes.blob();
      const rawMime = blob.type;
      const mimeType =
        !rawMime || rawMime === 'application/octet-stream' ? 'image/png' : rawMime;
      return { blob, mimeType, revisedPrompt };
    }

    throw new NanoGptError('NanoGPT image response did not contain image data.', res.status);
  }
}

export const nanoGptClient = new NanoGptClient();
