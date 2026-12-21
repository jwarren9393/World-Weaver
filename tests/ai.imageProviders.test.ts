import { describe, expect, it } from 'vitest';
import {
  buildOpenRouterImagePayload,
  decodeBase64ImageToBlob,
  DEFAULT_NANOGPT_SETTINGS,
  formatOpenRouterImageError,
  getActiveImageApiKey,
  hasActiveImageAiConfig,
  hasActiveTextAiConfig,
  NanoGptClient,
  NanoGptError,
  normalizeOpenRouterImageModels,
  sanitizeNanoGptSettings,
  setProviderApiKey,
  type TextProviderId,
} from '../src/core/ai';

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
  };
}

const ONE_PX_PNG_B64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const ONE_PX_PNG_DATA_URL = `data:image/png;base64,${ONE_PX_PNG_B64}`;

describe('Phase 6 Round 2 — decoupled imageProvider & OpenRouter Unified Image API', () => {
  it('decouples imageProvider from textProvider and prevents key leakage', () => {
    const legacy = sanitizeNanoGptSettings({ textProvider: 'openai' });
    expect(legacy.imageProvider).toBe('nanogpt');

    const storage = createMemoryStorage();
    setProviderApiKey('openai', 'sk-openai-only', storage);
    expect(hasActiveTextAiConfig({ ...DEFAULT_NANOGPT_SETTINGS, textProvider: 'openai' }, storage)).toBe(
      true,
    );
    expect(hasActiveImageAiConfig({ imageProvider: 'openrouter' }, storage)).toBe(false);
    expect(getActiveImageApiKey({ imageProvider: 'openrouter' }, storage)).toBe('');

    setProviderApiKey('openrouter', 'sk-or-images', storage);
    expect(hasActiveImageAiConfig({ imageProvider: 'openrouter' }, storage)).toBe(true);
    expect(getActiveImageApiKey({ imageProvider: 'openrouter' }, storage)).toBe('sk-or-images');

    expect(hasActiveImageAiConfig({ imageProvider: 'none' }, storage)).toBe(false);
    expect(getActiveImageApiKey({ imageProvider: 'none' }, storage)).toBe('');
  });

  it('parses OpenRouter image models, supported_parameters, input_references, and pricing', () => {
    const models = normalizeOpenRouterImageModels({
      data: [
        {
          id: 'bytedance-seed/seedream-4.5',
          name: 'Seedream 4.5',
          input_modalities: ['text', 'image'],
          supported_parameters: {
            resolution: { type: 'enum', values: ['1K', '2K', '4K'] },
            aspect_ratio: { type: 'enum', values: ['1:1', '16:9'] },
            input_references: { type: 'range', min: 0, max: 14 },
          },
          pricing: [{ billable: 'output_image', unit: 'image', cost_usd: 0.04 }],
        },
        {
          id: 'example/text-only-img',
          name: 'Text Only Image',
          input_modalities: ['text'],
          supported_parameters: {
            input_references: { type: 'range', min: 0, max: 4 },
            size: { type: 'enum', values: ['1024x1024'] },
          },
          pricing: [{ billable: 'output_image', unit: 'megapixel', cost_usd: 0.025 }],
        },
        {
          id: 'example/no-refs',
          name: 'No Refs Model',
          input_modalities: ['text', 'image'],
          supported_parameters: ['aspect_ratio', 'resolution'],
        },
      ],
    });

    const seedream = models.find((m) => m.id === 'bytedance-seed/seedream-4.5');
    expect(seedream?.supportsImageToImage).toBe(true);
    expect(seedream?.maxInputReferences).toBe(14);
    expect(seedream?.resolutions).toEqual(['1K', '2K', '4K']);
    expect(seedream?.aspectRatios).toEqual(['1:1', '16:9']);
    expect(seedream?.isPaid).toBe(true);
    expect(seedream?.subscriptionIncluded).toBe(false);
    expect(seedream?.pricingLabel).toBe('$0.04/img');

    const textOnly = models.find((m) => m.id === 'example/text-only-img');
    expect(textOnly?.supportsImageToImage).toBe(false);
    expect(textOnly?.pricingLabel).toBe('$0.03/MP');

    const noRefs = models.find((m) => m.id === 'example/no-refs');
    expect(noRefs?.supportsImageToImage).toBe(false);
    expect(noRefs?.pricingLabel).toBe('Paid credits');
  });

  it('builds OpenRouter payloads safely: input_references gating & no conflicting size + resolution/aspect_ratio', () => {
    const [resModel] = normalizeOpenRouterImageModels({
      data: [
        {
          id: 'bytedance-seed/seedream-4.5',
          name: 'Seedream 4.5',
          input_modalities: ['text', 'image'],
          supported_parameters: {
            resolution: { type: 'enum', values: ['1K', '2K'] },
            aspect_ratio: { type: 'enum', values: ['1:1', '16:9'] },
            size: { type: 'enum', values: ['1024x1024'] },
            input_references: { type: 'range', min: 0, max: 4 },
          },
        },
      ],
    });

    // Even if caller supplies size + resolution + aspectRatio, prefer resolution/aspect_ratio ONLY (never both)
    const payload = buildOpenRouterImagePayload(
      {
        model: resModel!.id,
        prompt: 'A quiet harbor',
        size: '1024x1024',
        resolution: '2K',
        aspectRatio: '16:9',
        imageDataUrl: ONE_PX_PNG_DATA_URL,
      },
      resModel,
    );
    expect(payload['resolution']).toBe('2K');
    expect(payload['aspect_ratio']).toBe('16:9');
    expect(payload['size']).toBeUndefined();
    expect(payload['input_references']).toEqual([ONE_PX_PNG_DATA_URL]);

    // Size-only model sends size only
    const sizeOnlyPayload = buildOpenRouterImagePayload({
      model: 'example/size-only',
      prompt: 'A tavern',
      size: '1024x1024',
      resolution: '2K',
      aspectRatio: '16:9',
      supportedParameters: ['size'],
    });
    expect(sizeOnlyPayload['size']).toBe('1024x1024');
    expect(sizeOnlyPayload['resolution']).toBeUndefined();
    expect(sizeOnlyPayload['aspect_ratio']).toBeUndefined();

    // Rejects input_references on unsupported model
    expect(() =>
      buildOpenRouterImagePayload({
        model: 'example/no-refs',
        prompt: 'Sketch',
        imageDataUrl: ONE_PX_PNG_DATA_URL,
        supportedParameters: ['aspect_ratio'],
        supportsImageToImage: false,
      }),
    ).toThrow(/input_references/i);

    // Rejects invalid image data URL prefix
    expect(() =>
      buildOpenRouterImagePayload(
        {
          model: resModel!.id,
          prompt: 'Sketch',
          imageDataUrl: 'https://example.com/not-a-data-url.png',
        },
        resModel,
      ),
    ).toThrow(/data:image/i);
  });

  it('decodes b64_json to Blob with media_type and formats HTTP 402/403 credit errors clearly', async () => {
    const decoded = decodeBase64ImageToBlob(ONE_PX_PNG_B64, 'image/webp');
    expect(decoded.mimeType).toBe('image/webp');
    expect(decoded.blob.type).toBe('image/webp');
    expect(decoded.blob.size).toBeGreaterThan(0);

    const prefixed = decodeBase64ImageToBlob(ONE_PX_PNG_DATA_URL, 'image/jpeg');
    expect(prefixed.mimeType).toBe('image/png');

    const err402 = formatOpenRouterImageError(402, 'Insufficient credits');
    expect(err402).toBeInstanceOf(NanoGptError);
    expect(err402.status).toBe(402);
    expect(err402.message).toMatch(/credit balance/i);
    expect(err402.message).toMatch(/free tier/i);

    const err403 = formatOpenRouterImageError(403, 'Billing required');
    expect(err403.status).toBe(403);
    expect(err403.message).toMatch(/credit balance/i);
  });

  it('routes text to OpenAI and images to OpenRouter independently, and respects imageProvider="none"', async () => {
    const calls: Array<{ url: string; auth: string | null; body?: string }> = [];
    const fakeFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const headers = new Headers(init?.headers);
      calls.push({
        url,
        auth: headers.get('Authorization'),
        body: typeof init?.body === 'string' ? init.body : undefined,
      });

      if (url === 'https://api.openai.com/v1/chat/completions') {
        return new Response(
          JSON.stringify({ choices: [{ message: { content: 'OpenAI text reply' } }] }),
          { status: 200 },
        );
      }

      if (url === 'https://openrouter.ai/api/v1/images/models') {
        return new Response(
          JSON.stringify({
            data: [
              {
                id: 'bytedance-seed/seedream-4.5',
                name: 'Seedream 4.5',
                input_modalities: ['text', 'image'],
                supported_parameters: {
                  input_references: { type: 'range', min: 0, max: 14 },
                  aspect_ratio: { type: 'enum', values: ['1:1'] },
                },
                pricing: [{ billable: 'output_image', unit: 'image', cost_usd: 0.04 }],
              },
            ],
          }),
          { status: 200 },
        );
      }

      if (url === 'https://openrouter.ai/api/v1/images') {
        return new Response(
          JSON.stringify({
            data: [{ b64_json: ONE_PX_PNG_B64, media_type: 'image/png' }],
          }),
          { status: 200 },
        );
      }

      return new Response(`Unexpected ${url}`, { status: 404 });
    };

    const keys: Record<TextProviderId, string> = {
      nanogpt: 'sk-nano-unused',
      openrouter: 'sk-or-img',
      openai: 'sk-openai-txt',
      gemini: '',
      custom: '',
    };

    const client = new NanoGptClient({
      fetchFn: fakeFetch,
      getApiKey: () => keys.nanogpt,
      getProviderApiKey: (provider) => keys[provider],
      getSettings: () => ({
        ...DEFAULT_NANOGPT_SETTINGS,
        textProvider: 'openai',
        imageProvider: 'openrouter',
        defaultModel: 'gpt-4o-mini',
        defaultImageModel: 'bytedance-seed/seedream-4.5',
      }),
    });

    expect(await client.complete({ messages: [{ role: 'user', content: 'Hi' }] })).toBe(
      'OpenAI text reply',
    );
    expect(await client.listImageModels({ subscriptionOnly: true })).toEqual([]);

    const models = await client.listImageModels();
    expect(models.map((m) => m.id)).toEqual(['bytedance-seed/seedream-4.5']);

    const img = await client.generateImage({
      prompt: 'Turn sketch into parchment map',
      imageDataUrl: ONE_PX_PNG_DATA_URL,
      size: '1024x1024',
      aspectRatio: '1:1',
    });
    expect(img.blob.size).toBeGreaterThan(0);

    expect(calls.map((c) => ({ url: c.url, auth: c.auth }))).toEqual([
      { url: 'https://api.openai.com/v1/chat/completions', auth: 'Bearer sk-openai-txt' },
      { url: 'https://openrouter.ai/api/v1/images/models', auth: 'Bearer sk-or-img' },
      { url: 'https://openrouter.ai/api/v1/images', auth: 'Bearer sk-or-img' },
    ]);

    const sentBody = JSON.parse(calls[2]!.body!) as Record<string, unknown>;
    expect(sentBody['input_references']).toEqual([ONE_PX_PNG_DATA_URL]);
    expect(sentBody['size']).toBeUndefined();
    expect(sentBody['aspect_ratio']).toBe('1:1');

    // imageProvider: 'none' disables catalog and generation cleanly
    const disabledClient = new NanoGptClient({
      fetchFn: async () => {
        throw new Error('Should not fetch when imageProvider is none');
      },
      getSettings: () => ({ ...DEFAULT_NANOGPT_SETTINGS, imageProvider: 'none' }),
    });
    expect(await disabledClient.listImageModels()).toEqual([]);
    await expect(disabledClient.generateImage({ prompt: 'test' })).rejects.toThrow(/turned off/i);
  });

  it('surfaces HTTP 402 from OpenRouter image generation as a clear credit-balance error', async () => {
    const client = new NanoGptClient({
      fetchFn: async () =>
        new Response(JSON.stringify({ error: { message: 'Insufficient credits' } }), {
          status: 402,
        }),
      getProviderApiKey: (provider) => (provider === 'openrouter' ? 'sk-or-empty' : ''),
      getSettings: () => ({
        ...DEFAULT_NANOGPT_SETTINGS,
        imageProvider: 'openrouter',
        defaultImageModel: 'bytedance-seed/seedream-4.5',
      }),
    });

    await expect(client.generateImage({ prompt: 'A castle' })).rejects.toThrow(/credit balance/i);
  });
});
