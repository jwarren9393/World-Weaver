import { describe, expect, it } from 'vitest';
import {
  clearNanoGptApiKey,
  clearProviderApiKey,
  DEFAULT_NANOGPT_SETTINGS,
  getActiveTextApiKey,
  getNanoGptApiKey,
  getProviderApiKey,
  getTextBaseUrl,
  hasActiveTextAiConfig,
  NanoGptClient,
  NanoGptError,
  normalizeCustomBaseUrl,
  PROVIDER_API_KEY_STORAGE_KEYS,
  sanitizeNanoGptSettings,
  setNanoGptApiKey,
  setProviderApiKey,
  type TextProviderId,
} from '../src/core/ai';

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
  };
}

describe('multi-provider text AI settings & routing', () => {
  it('stores per-provider API keys under ww_secret_* and keeps NanoGPT backwards compatibility', () => {
    const storage = createMemoryStorage();
    const providers: TextProviderId[] = ['nanogpt', 'openrouter', 'openai', 'gemini', 'custom'];

    for (const provider of providers) {
      expect(PROVIDER_API_KEY_STORAGE_KEYS[provider].startsWith('ww_secret_')).toBe(true);
      setProviderApiKey(provider, `  key-${provider}  `, storage);
      expect(getProviderApiKey(provider, storage)).toBe(`key-${provider}`);
    }

    expect(PROVIDER_API_KEY_STORAGE_KEYS.nanogpt).toBe('ww_secret_nanogpt_api_key');
    expect(storage.map.get('ww_secret_nanogpt_api_key')).toBe('key-nanogpt');
    expect(storage.map.get('ww_secret_openrouter_api_key')).toBe('key-openrouter');
    expect(storage.map.get('ww_secret_openai_api_key')).toBe('key-openai');
    expect(storage.map.get('ww_secret_gemini_api_key')).toBe('key-gemini');
    expect(storage.map.get('ww_secret_custom_api_key')).toBe('key-custom');

    // Backwards-compatible NanoGPT helpers delegate to ww_secret_nanogpt_api_key
    expect(getNanoGptApiKey(storage)).toBe('key-nanogpt');
    setNanoGptApiKey('updated-nano', storage);
    expect(getProviderApiKey('nanogpt', storage)).toBe('updated-nano');
    expect(getActiveTextApiKey({ textProvider: 'openai' }, storage)).toBe('key-openai');

    clearNanoGptApiKey(storage);
    expect(getProviderApiKey('nanogpt', storage)).toBe('');
    expect(getProviderApiKey('openai', storage)).toBe('key-openai');

    clearProviderApiKey('openai', storage);
    expect(getProviderApiKey('openai', storage)).toBe('');
  });

  it('computes getTextBaseUrl() for all providers and normalizes custom endpoints', () => {
    expect(
      getTextBaseUrl({
        textProvider: 'nanogpt',
        customBaseUrl: '',
        billingMode: 'payg',
        useDevProxy: false,
      }),
    ).toBe('https://nano-gpt.com/api/v1');

    expect(
      getTextBaseUrl({
        textProvider: 'nanogpt',
        customBaseUrl: '',
        billingMode: 'subscription',
        useDevProxy: false,
      }),
    ).toBe('https://nano-gpt.com/api/subscription/v1');

    expect(
      getTextBaseUrl({
        textProvider: 'nanogpt',
        customBaseUrl: '',
        billingMode: 'payg',
        useDevProxy: true,
      }),
    ).toBe('/nano-gpt/api/v1');

    expect(
      getTextBaseUrl({
        textProvider: 'openrouter',
        customBaseUrl: '',
        billingMode: 'payg',
        useDevProxy: false,
      }),
    ).toBe('https://openrouter.ai/api/v1');

    expect(
      getTextBaseUrl({
        textProvider: 'openai',
        customBaseUrl: '',
        billingMode: 'payg',
        useDevProxy: false,
      }),
    ).toBe('https://api.openai.com/v1');

    expect(
      getTextBaseUrl({
        textProvider: 'gemini',
        customBaseUrl: '',
        billingMode: 'payg',
        useDevProxy: false,
      }),
    ).toBe('https://generativelanguage.googleapis.com/v1beta/openai');

    // Custom normalization: trailing slashes, /chat/completions, and localhost HTTP
    expect(normalizeCustomBaseUrl('  https://api.example.com/v1///  ')).toBe(
      'https://api.example.com/v1',
    );
    expect(normalizeCustomBaseUrl('https://api.example.com/v1/chat/completions/')).toBe(
      'https://api.example.com/v1',
    );
    expect(normalizeCustomBaseUrl('http://localhost:11434/v1/')).toBe(
      'http://localhost:11434/v1',
    );
    expect(normalizeCustomBaseUrl('http://127.0.0.1:1234/v1/chat/completions')).toBe(
      'http://127.0.0.1:1234/v1',
    );
    // Reject non-local http:// and malformed URLs
    expect(normalizeCustomBaseUrl('http://insecure.example.com/v1')).toBe('');
    expect(normalizeCustomBaseUrl('not-a-url')).toBe('');
    expect(
      getTextBaseUrl({
        textProvider: 'custom',
        customBaseUrl: 'https://my-llm.example.com/v1/chat/completions',
        billingMode: 'payg',
        useDevProxy: false,
      }),
    ).toBe('https://my-llm.example.com/v1');
  });

  it('defaults legacy settings without textProvider to nanogpt and allows keyless localhost custom endpoints', () => {
    const legacy = sanitizeNanoGptSettings({
      billingMode: 'subscription',
      defaultModel: 'my-model',
    });
    expect(legacy.textProvider).toBe('nanogpt');
    expect(legacy.customBaseUrl).toBe('');
    expect(legacy.billingMode).toBe('subscription');

    const storage = createMemoryStorage();
    expect(
      hasActiveTextAiConfig(
        {
          textProvider: 'openai',
          customBaseUrl: '',
          billingMode: 'payg',
          useDevProxy: false,
        },
        storage,
      ),
    ).toBe(false);

    // Local custom endpoint works without an API key
    expect(
      hasActiveTextAiConfig(
        {
          textProvider: 'custom',
          customBaseUrl: 'http://localhost:11434/v1',
          billingMode: 'payg',
          useDevProxy: false,
        },
        storage,
      ),
    ).toBe(true);

    // Remote custom endpoint still requires an API key
    expect(
      hasActiveTextAiConfig(
        {
          textProvider: 'custom',
          customBaseUrl: 'https://remote.example.com/v1',
          billingMode: 'payg',
          useDevProxy: false,
        },
        storage,
      ),
    ).toBe(false);

    // Insecure non-local http custom endpoint is invalid
    expect(
      hasActiveTextAiConfig(
        {
          textProvider: 'custom',
          customBaseUrl: 'http://remote.example.com/v1',
          billingMode: 'payg',
          useDevProxy: false,
        },
        storage,
      ),
    ).toBe(false);
  });

  it('routes listModels() and streamCompletion() to the active text provider with its own key and plain /models URL', async () => {
    const requests: Array<{ url: string; auth: string | null }> = [];
    const encoder = new TextEncoder();

    const fakeFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const headers = new Headers(init?.headers);
      requests.push({ url, auth: headers.get('Authorization') });

      if (url.endsWith('/models')) {
        return new Response(JSON.stringify({ data: [{ id: 'gpt-4o-mini' }] }), { status: 200 });
      }

      if (url.endsWith('/chat/completions')) {
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(
              encoder.encode('data: {"choices":[{"delta":{"content":"Hello"}}]}\n\n'),
            );
            controller.enqueue(encoder.encode('data: [DONE]\n\n'));
            controller.close();
          },
        });
        return new Response(stream, { status: 200 });
      }

      return new Response('Not found', { status: 404 });
    };

    const keys: Record<TextProviderId, string> = {
      nanogpt: 'sk-nano',
      openrouter: 'sk-or',
      openai: 'sk-openai',
      gemini: 'sk-gemini',
      custom: 'sk-custom',
    };

    const client = new NanoGptClient({
      fetchFn: fakeFetch,
      getApiKey: () => keys.nanogpt,
      getProviderApiKey: (provider) => keys[provider],
      getSettings: () => ({
        ...DEFAULT_NANOGPT_SETTINGS,
        textProvider: 'openrouter',
        defaultModel: 'openai/gpt-4o-mini',
      }),
    });

    const models = await client.listModels();
    expect(models.map((m) => m.id)).toEqual(['gpt-4o-mini']);
    expect(requests[0]).toEqual({
      url: 'https://openrouter.ai/api/v1/models',
      auth: 'Bearer sk-or',
    });

    const text = await client.streamCompletion(
      { messages: [{ role: 'user', content: 'Hi' }] },
      { onDelta: () => undefined },
    );
    expect(text).toBe('Hello');
    expect(requests[1]).toEqual({
      url: 'https://openrouter.ai/api/v1/chat/completions',
      auth: 'Bearer sk-or',
    });
  });

  it('keeps listImageModels() and generateImage() strictly routed to NanoGPT with the NanoGPT key even when textProvider is gemini/openai', async () => {
    const requests: Array<{ url: string; auth: string | null; xApiKey: string | null }> = [];
    const onePxPngB64 =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

    const fakeFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const headers = new Headers(init?.headers);
      requests.push({
        url,
        auth: headers.get('Authorization'),
        xApiKey: headers.get('x-api-key'),
      });

      if (url === 'https://nano-gpt.com/api/models/image?detailed=true') {
        return new Response(
          JSON.stringify({
            data: [{ id: 'flux-schnell', name: 'Flux Schnell', subscription: { included: true } }],
          }),
          { status: 200 },
        );
      }

      if (url === 'https://nano-gpt.com/api/generate-image') {
        return new Response(JSON.stringify({ data: [{ b64_json: onePxPngB64 }] }), { status: 200 });
      }

      if (url === 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions') {
        return new Response(
          JSON.stringify({ choices: [{ message: { content: 'Gemini reply' } }] }),
          { status: 200 },
        );
      }

      return new Response('Unexpected URL: ' + url, { status: 404 });
    };

    const client = new NanoGptClient({
      fetchFn: fakeFetch,
      getApiKey: () => 'sk-nano-images',
      getProviderApiKey: (provider) => (provider === 'gemini' ? 'sk-gemini-text' : 'sk-nano-images'),
      getSettings: () => ({
        ...DEFAULT_NANOGPT_SETTINGS,
        textProvider: 'gemini',
        defaultModel: 'gemini-2.5-flash',
        defaultImageModel: 'flux-schnell',
      }),
    });

    const reply = await client.complete({ messages: [{ role: 'user', content: 'Say hi' }] });
    expect(reply).toBe('Gemini reply');

    const imgModels = await client.listImageModels();
    expect(imgModels.map((m) => m.id)).toEqual(['flux-schnell']);

    const generated = await client.generateImage({ prompt: 'A quiet harbor map' });
    expect(generated.blob.size).toBeGreaterThan(0);

    expect(requests).toEqual([
      {
        url: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
        auth: 'Bearer sk-gemini-text',
        xApiKey: null,
      },
      {
        url: 'https://nano-gpt.com/api/models/image?detailed=true',
        auth: 'Bearer sk-nano-images',
        xApiKey: null,
      },
      {
        url: 'https://nano-gpt.com/api/generate-image',
        auth: 'Bearer sk-nano-images',
        xApiKey: 'sk-nano-images',
      },
    ]);
  });

  it('surfaces plain-English provider errors for missing keys, invalid custom URLs, and browser fetch failures', async () => {
    const missingKeyClient = new NanoGptClient({
      fetchFn: async () => new Response('', { status: 200 }),
      getProviderApiKey: () => '',
      getSettings: () => ({ ...DEFAULT_NANOGPT_SETTINGS, textProvider: 'openai' }),
    });
    await expect(
      missingKeyClient.complete({ messages: [{ role: 'user', content: 'Hi' }] }),
    ).rejects.toThrow(/No OpenAI API key configured/i);

    const badCustomClient = new NanoGptClient({
      fetchFn: async () => new Response('', { status: 200 }),
      getProviderApiKey: () => 'sk-x',
      getSettings: () => ({
        ...DEFAULT_NANOGPT_SETTINGS,
        textProvider: 'custom',
        customBaseUrl: 'http://not-local.example.com/v1',
      }),
    });
    await expect(badCustomClient.listModels()).rejects.toThrow(/Custom AI Base URL/i);

    const corsClient = new NanoGptClient({
      fetchFn: async () => {
        throw new TypeError('Failed to fetch');
      },
      getProviderApiKey: () => 'sk-openai',
      getSettings: () => ({ ...DEFAULT_NANOGPT_SETTINGS, textProvider: 'openai' }),
    });
    await expect(
      corsClient.complete({ messages: [{ role: 'user', content: 'Hi' }] }),
    ).rejects.toThrow(NanoGptError);
    await expect(
      corsClient.complete({ messages: [{ role: 'user', content: 'Hi' }] }),
    ).rejects.toThrow(/CORS/i);
  });
});
