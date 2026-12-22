import {
  NanoGptError,
  type GeneratedImageResult,
  type ImageGenerationRequest,
  type ImageModelPricingEntry,
  type NanoGptImageModel,
} from './types';

export const OPENROUTER_IMAGES_API_BASE = 'https://openrouter.ai/api/v1';

const DATA_IMAGE_BASE64_RE = /^data:(image\/[^;]+);base64,/i;

function parseStringArray(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out = raw
    .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    .map((item) => item.trim());
  return out.length > 0 ? out : undefined;
}

function parseEnumValues(descriptor: unknown): string[] | undefined {
  if (!descriptor || typeof descriptor !== 'object') return undefined;
  const obj = descriptor as Record<string, unknown>;
  return parseStringArray(obj['values'] ?? obj['enum']);
}

function parseSupportedParameters(raw: unknown): {
  supportedParameters: string[];
  maxInputReferences?: number;
  resolutions?: string[];
  aspectRatios?: string[];
  sizes?: string[];
} {
  if (Array.isArray(raw)) {
    const list = raw
      .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      .map((item) => item.trim());
    return { supportedParameters: list };
  }

  if (!raw || typeof raw !== 'object') {
    return { supportedParameters: [] };
  }

  const map = raw as Record<string, unknown>;
  const supportedParameters = Object.entries(map)
    .filter(([, v]) => v !== false && v !== null && v !== undefined)
    .map(([k]) => k);
  const inputRefDesc = map['input_references'];
  let maxInputReferences: number | undefined;
  if (inputRefDesc && typeof inputRefDesc === 'object') {
    const maxVal = (inputRefDesc as Record<string, unknown>)['max'];
    if (typeof maxVal === 'number' && Number.isFinite(maxVal)) {
      maxInputReferences = maxVal;
    }
  } else if (typeof inputRefDesc === 'boolean') {
    maxInputReferences = inputRefDesc ? 1 : 0;
  }

  return {
    supportedParameters,
    ...(maxInputReferences !== undefined ? { maxInputReferences } : {}),
    resolutions: parseEnumValues(map['resolution']),
    aspectRatios: parseEnumValues(map['aspect_ratio']),
    sizes: parseEnumValues(map['size']),
  };
}

function parsePricingEntries(raw: unknown): {
  pricing?: ImageModelPricingEntry[];
  pricingLabel?: string;
} {
  if (!Array.isArray(raw)) {
    return { pricingLabel: 'Paid credits' };
  }
  const entries: ImageModelPricingEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const costRaw = obj['cost_usd'] ?? obj['costUsd'];
    const costUsd = typeof costRaw === 'number' && Number.isFinite(costRaw) ? costRaw : undefined;
    entries.push({
      billable: typeof obj['billable'] === 'string' ? obj['billable'] : undefined,
      unit: typeof obj['unit'] === 'string' ? obj['unit'] : undefined,
      costUsd,
    });
  }
  const primary = entries.find((e) => e.billable === 'output_image' && e.costUsd !== undefined) ??
    entries.find((e) => e.costUsd !== undefined);
  if (!primary || primary.costUsd === undefined) {
    return { pricing: entries.length > 0 ? entries : undefined, pricingLabel: 'Paid credits' };
  }
  const unitSuffix =
    primary.unit === 'megapixel'
      ? '/MP'
      : primary.unit === 'token'
        ? '/tok'
        : primary.unit === 'image'
          ? '/img'
          : '';
  const formatted = primary.costUsd < 0.01 ? primary.costUsd.toFixed(4) : primary.costUsd.toFixed(2);
  return {
    pricing: entries,
    pricingLabel: `$${formatted}${unitSuffix}`,
  };
}

export function normalizeOpenRouterImageModels(payload: unknown): NanoGptImageModel[] {
  const rawList = Array.isArray(payload)
    ? payload
    : payload && typeof payload === 'object' && Array.isArray((payload as { data?: unknown }).data)
      ? (payload as { data: unknown[] }).data
      : [];

  const result: NanoGptImageModel[] = [];
  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const id = typeof obj['id'] === 'string' ? obj['id'].trim() : '';
    if (!id) continue;

    const name = typeof obj['name'] === 'string' && obj['name'].trim() ? obj['name'].trim() : id;
    const description = typeof obj['description'] === 'string' ? obj['description'] : undefined;
    const arch =
      obj['architecture'] && typeof obj['architecture'] === 'object'
        ? (obj['architecture'] as Record<string, unknown>)
        : undefined;
    const inputModalities = parseStringArray(obj['input_modalities'] ?? arch?.['input_modalities']);
    const normalizedModalities = inputModalities?.map((m) => m.toLowerCase());

    const { supportedParameters, maxInputReferences, resolutions, aspectRatios, sizes } =
      parseSupportedParameters(obj['supported_parameters']);

    const hasInputReferencesParam =
      supportedParameters.includes('input_references') &&
      (maxInputReferences === undefined || maxInputReferences > 0);
    const acceptsImageModality =
      normalizedModalities && normalizedModalities.length > 0
        ? normalizedModalities.includes('image')
        : true;
    const supportsImageToImage = hasInputReferencesParam && acceptsImageModality;

    const { pricing, pricingLabel } = parsePricingEntries(obj['pricing']);

    result.push({
      id,
      name,
      description,
      provider: 'openrouter',
      // OpenRouter has no free-tier image generation models.
      isPaid: true,
      subscriptionIncluded: false,
      supportsImageToImage,
      resolutions,
      aspectRatios,
      sizes,
      inputModalities: normalizedModalities,
      supportedParameters: supportedParameters.length > 0 ? supportedParameters : undefined,
      maxInputReferences,
      pricingLabel,
      pricing,
    });
  }

  return result.sort((a, b) => a.name.localeCompare(b.name));
}

export function buildOpenRouterImageHeaders(apiKey: string, includeJson = false): Record<string, string> {
  const headers: Record<string, string> = {};
  const cleanKey = apiKey.replace(/[^\x21-\x7E]/g, '');
  if (cleanKey) {
    headers['Authorization'] = `Bearer ${cleanKey}`;
  }
  if (includeJson) {
    headers['Content-Type'] = 'application/json';
  }
  if (typeof window !== 'undefined') {
    if (window.location?.origin) {
      headers['HTTP-Referer'] = window.location.origin;
    }
    headers['X-Title'] = 'World Weaver';
  }
  return headers;
}

export function buildOpenRouterImagePayload(
  request: ImageGenerationRequest,
  modelMeta?: NanoGptImageModel,
): Record<string, unknown> {
  const model = request.model?.trim() ?? '';
  if (!model) {
    throw new NanoGptError('No image model selected. Choose one in Settings or the generator.', null);
  }

  const supportedParams = request.supportedParameters ?? modelMeta?.supportedParameters;
  const inputModalities = (request.inputModalities ?? modelMeta?.inputModalities)?.map((m) =>
    m.toLowerCase(),
  );
  const payload: Record<string, unknown> = {
    model,
    prompt: request.prompt,
  };

  if (request.imageDataUrl) {
    if (!DATA_IMAGE_BASE64_RE.test(request.imageDataUrl)) {
      throw new NanoGptError(
        'Sketch reference must be a base64 image data URL (data:image/...;base64,...).',
        null,
      );
    }

    const explicitUnsupported =
      request.supportsImageToImage === false || modelMeta?.supportsImageToImage === false;
    const paramMissing =
      supportedParams !== undefined &&
      supportedParams.length > 0 &&
      !supportedParams.includes('input_references');
    const modalityMissing =
      inputModalities !== undefined &&
      inputModalities.length > 0 &&
      !inputModalities.includes('image');

    if (explicitUnsupported || paramMissing || modalityMissing) {
      throw new NanoGptError(
        `The selected OpenRouter model ("${modelMeta?.name ?? model}") does not support image-to-image input_references. Choose an Img2Img-compatible model.`,
        null,
      );
    }

    payload['input_references'] = [request.imageDataUrl];
  }

  // Avoid HTTP 400 mismatches: NEVER combine explicit `size` with `resolution` or `aspect_ratio`.
  const hasKnownParams = supportedParams !== undefined && supportedParams.length > 0;
  const supportsResolution = hasKnownParams && supportedParams.includes('resolution');
  const supportsAspectRatio = hasKnownParams && supportedParams.includes('aspect_ratio');
  const supportsSize = hasKnownParams && supportedParams.includes('size');

  if (supportsResolution || supportsAspectRatio) {
    if (supportsResolution && request.resolution) {
      if (!modelMeta?.resolutions || modelMeta.resolutions.includes(request.resolution)) {
        payload['resolution'] = request.resolution;
      }
    }
    if (supportsAspectRatio && request.aspectRatio) {
      if (!modelMeta?.aspectRatios || modelMeta.aspectRatios.includes(request.aspectRatio)) {
        payload['aspect_ratio'] = request.aspectRatio;
      }
    }
  } else if (supportsSize) {
    if (request.size) {
      if (!modelMeta?.sizes || modelMeta.sizes.includes(request.size)) {
        payload['size'] = request.size;
      }
    }
  } else if (!hasKnownParams) {
    if (request.resolution || request.aspectRatio) {
      if (request.resolution) payload['resolution'] = request.resolution;
      if (request.aspectRatio) payload['aspect_ratio'] = request.aspectRatio;
    } else if (request.size) {
      payload['size'] = request.size;
    }
  }

  if (request.n !== undefined && request.n > 1) {
    if (!hasKnownParams || supportedParams.includes('n')) {
      payload['n'] = request.n;
    }
  }

  return payload;
}

export function decodeBase64ImageToBlob(
  b64Input: string,
  mimeTypeHint?: string,
): GeneratedImageResult {
  const prefixMatch = DATA_IMAGE_BASE64_RE.exec(b64Input);
  const mimeType = prefixMatch?.[1]?.toLowerCase() || mimeTypeHint?.trim() || 'image/png';
  const cleanB64 = b64Input.replace(/^data:[^;]+;base64,/i, '');
  const binary = atob(cleanB64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return {
    blob: new Blob([bytes], { type: mimeType }),
    mimeType,
  };
}

export function formatOpenRouterImageError(status: number, upstreamMessage: string): NanoGptError {
  if (status === 402 || status === 403) {
    const detail = upstreamMessage && upstreamMessage !== `HTTP ${status}` ? ` (${upstreamMessage})` : '';
    return new NanoGptError(
      `OpenRouter image generation requires a positive credit balance — none of its image models are on the free tier${detail}. Add credits in your OpenRouter account or switch Image Provider to NanoGPT in Settings.`,
      status,
    );
  }
  return new NanoGptError(upstreamMessage || `OpenRouter image request failed (HTTP ${status}).`, status);
}
