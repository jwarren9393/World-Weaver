import {
  getApiOrigin,
  getChatBaseUrl,
  getNanoGptApiKey,
  getNanoGptSettings,
} from './settings';
import { parseSseStream } from './sse';
import {
  NanoGptCancelledError,
  NanoGptError,
  type CompletionRequest,
  type CreditUsageResult,
  type GeneratedImageResult,
  type ImageGenerationRequest,
  type NanoGptImageModel,
  type NanoGptModel,
  type NanoGptSettings,
  type StreamCallbacks,
} from './types';

export interface NanoGptClientDeps {
  fetchFn?: typeof fetch;
  getApiKey?: () => string;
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
  private readonly getSettings: () => NanoGptSettings;
  private activeController: AbortController | null = null;

  constructor(deps: NanoGptClientDeps = {}) {
    this.fetchFn = deps.fetchFn ?? ((input, init) => globalThis.fetch(input, init));
    this.getApiKey = deps.getApiKey ?? (() => getNanoGptApiKey());
    this.getSettings = deps.getSettings ?? (() => getNanoGptSettings());
  }

  private requireApiKey(): string {
    const key = this.getApiKey().trim();
    if (!key) {
      throw new NanoGptError('No NanoGPT API key configured. Add your key in Settings.', null);
    }
    return key;
  }

  private buildHeaders(apiKey: string, includeJson = false): Record<string, string> {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${apiKey}`,
    };
    if (includeJson) {
      headers['Content-Type'] = 'application/json';
    }
    return headers;
  }

  private async readErrorMessage(res: Response): Promise<string> {
    try {
      const text = await res.text();
      if (!text) return `HTTP ${res.status}`;
      try {
        const parsed = JSON.parse(text) as { error?: { message?: string } | string; message?: string };
        if (typeof parsed.error === 'string') return parsed.error;
        if (parsed.error && typeof parsed.error === 'object' && parsed.error.message) {
          return parsed.error.message;
        }
        if (parsed.message) return parsed.message;
      } catch {
        // plain text
      }
      return text.slice(0, 240);
    } catch {
      return `HTTP ${res.status}`;
    }
  }

  async listModels(): Promise<NanoGptModel[]> {
    const settings = this.getSettings();
    const apiKey = this.getApiKey().trim();
    const url = `${getChatBaseUrl(settings)}/models?detailed=true`;
    const res = await this.fetchFn(url, {
      method: 'GET',
      headers: apiKey ? this.buildHeaders(apiKey) : undefined,
    });
    if (!res.ok) {
      throw new NanoGptError(await this.readErrorMessage(res), res.status);
    }
    return normalizeModels(await res.json());
  }

  async listImageModels(options?: { subscriptionOnly?: boolean }): Promise<NanoGptImageModel[]> {
    const settings = this.getSettings();
    const apiKey = this.getApiKey().trim();
    const url = `${getApiOrigin(settings)}/api/models/image?detailed=true`;
    const res = await this.fetchFn(url, {
      method: 'GET',
      headers: apiKey ? this.buildHeaders(apiKey) : undefined,
    });
    if (!res.ok) {
      throw new NanoGptError(await this.readErrorMessage(res), res.status);
    }
    const all = normalizeImageModels(await res.json());
    if (options?.subscriptionOnly) {
      return all.filter((m) => m.subscriptionIncluded === true);
    }
    return all;
  }

  async fetchCreditUsage(): Promise<CreditUsageResult> {
    const settings = this.getSettings();
    const apiKey = this.requireApiKey();
    const origin = getApiOrigin(settings);

    const balanceRes = await this.fetchFn(`${origin}/api/check-balance`, {
      method: 'POST',
      headers: {
        ...this.buildHeaders(apiKey, true),
        'x-api-key': apiKey,
      },
      body: JSON.stringify({}),
    });

    if (!balanceRes.ok) {
      throw new NanoGptError(await this.readErrorMessage(balanceRes), balanceRes.status);
    }

    const balanceJson = (await balanceRes.json()) as Record<string, unknown>;
    const balanceUsd =
      parseNumberOrNull(balanceJson['usd_balance'] ?? balanceJson['balance'] ?? balanceJson['credits']);

    let subscriptionActive = false;
    let subscriptionUsagePercent: number | null = null;
    let subscriptionRemainingLabel: string | null = null;

    if (settings.billingMode === 'subscription') {
      const subRes = await this.fetchFn(`${origin}/api/subscription/v1/usage`, {
        method: 'GET',
        headers: this.buildHeaders(apiKey),
      });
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
    const controller = new AbortController();
    this.activeController = controller;

    const settings = this.getSettings();
    const apiKey = this.requireApiKey();
    const url = `${getChatBaseUrl(settings)}/chat/completions`;
    const model = request.model ?? settings.defaultModel;
    const temperature = request.sampling?.temperature ?? settings.sampling.temperature;
    const topP = request.sampling?.topP ?? settings.sampling.topP;
    const maxTokens = request.sampling?.maxTokens ?? settings.sampling.maxTokens;

    try {
      const res = await this.fetchFn(url, {
        method: 'POST',
        headers: this.buildHeaders(apiKey, true),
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
        throw new NanoGptError(await this.readErrorMessage(res), res.status);
      }
      if (!res.body) {
        throw new NanoGptError('NanoGPT response did not include a readable stream.', res.status);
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
      throw error;
    } finally {
      if (this.activeController === controller) {
        this.activeController = null;
      }
    }
  }

  async complete(request: CompletionRequest): Promise<string> {
    const settings = this.getSettings();
    const apiKey = this.requireApiKey();
    const url = `${getChatBaseUrl(settings)}/chat/completions`;
    const model = request.model ?? settings.defaultModel;
    const temperature = request.sampling?.temperature ?? settings.sampling.temperature;
    const topP = request.sampling?.topP ?? settings.sampling.topP;
    const maxTokens = request.sampling?.maxTokens ?? settings.sampling.maxTokens;

    const res = await this.fetchFn(url, {
      method: 'POST',
      headers: this.buildHeaders(apiKey, true),
      body: JSON.stringify({
        model,
        messages: request.messages,
        temperature,
        top_p: topP,
        ...(maxTokens !== undefined ? { max_tokens: maxTokens } : {}),
        stream: false,
      }),
    });

    if (!res.ok) {
      throw new NanoGptError(await this.readErrorMessage(res), res.status);
    }

    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: string | null } }>;
    };
    return json.choices?.[0]?.message?.content ?? '';
  }

  async generateImage(request: ImageGenerationRequest): Promise<GeneratedImageResult> {
    const settings = this.getSettings();
    const apiKey = this.requireApiKey();
    const origin = getApiOrigin(settings);
    const model = request.model ?? settings.defaultImageModel;
    if (!model) {
      throw new NanoGptError('No image model selected. Choose one in Settings or the generator.', null);
    }

    const res = await this.fetchFn(`${origin}/api/generate-image`, {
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

    if (!res.ok) {
      throw new NanoGptError(await this.readErrorMessage(res), res.status);
    }

    const json = (await res.json()) as {
      data?: Array<{ b64_json?: string; url?: string; revised_prompt?: string }>;
      imageDataUrl?: string;
      imageUrl?: string;
    };

    const first = json.data?.[0];
    const revisedPrompt = first?.revised_prompt;

    if (first?.b64_json) {
      const b64 = first.b64_json.replace(/^data:[^;]+;base64,/, '');
      const binary = atob(b64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
      }
      const mimeType = 'image/png';
      return { blob: new Blob([bytes], { type: mimeType }), mimeType, revisedPrompt };
    }

    const url = first?.url ?? json.imageDataUrl ?? json.imageUrl;
    if (url) {
      const imgRes = await this.fetchFn(url);
      if (!imgRes.ok) {
        throw new NanoGptError(`Failed to download generated image (${imgRes.status}).`, imgRes.status);
      }
      const blob = await imgRes.blob();
      const mimeType = blob.type || 'image/png';
      return { blob, mimeType, revisedPrompt };
    }

    throw new NanoGptError('NanoGPT image response did not contain image data.', res.status);
  }
}

export const nanoGptClient = new NanoGptClient();
