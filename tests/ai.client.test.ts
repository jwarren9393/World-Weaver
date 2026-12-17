import { describe, expect, it } from 'vitest';
import {
  clearNanoGptApiKey,
  DEFAULT_NANOGPT_SETTINGS,
  getChatBaseUrl,
  getNanoGptApiKey,
  NanoGptClient,
  setNanoGptApiKey,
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

describe('NanoGPT client & settings', () => {
  it('computes base URLs for payg/subscription and direct/proxy modes', () => {
    expect(getChatBaseUrl({ billingMode: 'payg', useDevProxy: false })).toBe(
      'https://nano-gpt.com/api/v1',
    );
    expect(getChatBaseUrl({ billingMode: 'subscription', useDevProxy: false })).toBe(
      'https://nano-gpt.com/api/subscription/v1',
    );
    expect(getChatBaseUrl({ billingMode: 'payg', useDevProxy: true })).toBe('/nano-gpt/api/v1');
    expect(getChatBaseUrl({ billingMode: 'subscription', useDevProxy: true })).toBe(
      '/nano-gpt/api/subscription/v1',
    );
  });

  it('stores and clears API key in localStorage only', () => {
    const storage = createMemoryStorage();
    expect(getNanoGptApiKey(storage)).toBe('');
    setNanoGptApiKey('  sk-test-123  ', storage);
    expect(getNanoGptApiKey(storage)).toBe('sk-test-123');
    clearNanoGptApiKey(storage);
    expect(getNanoGptApiKey(storage)).toBe('');
  });

  it('lists text models, filters subscription image models, and checks usage', async () => {
    const calls: string[] = [];
    const fakeFetch: typeof fetch = async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      calls.push(url);

      if (url.includes('/models?detailed=true')) {
        return new Response(
          JSON.stringify({
            data: [
              { id: 'z-model', name: 'Zeta' },
              { id: 'a-model', name: 'Alpha', context_length: 128000 },
            ],
          }),
          { status: 200 },
        );
      }

      if (url.includes('/api/models/image')) {
        return new Response(
          JSON.stringify({
            data: [
              { id: 'img-sub', name: 'Sub Art', subscriptionIncluded: true },
              { id: 'img-paid', name: 'Paid Art', subscriptionIncluded: false, cost: 0.04 },
            ],
          }),
          { status: 200 },
        );
      }

      if (url.includes('/api/check-balance')) {
        return new Response(JSON.stringify({ usd_balance: 12.5 }), { status: 200 });
      }

      if (url.includes('/api/subscription/v1/usage')) {
        return new Response(JSON.stringify({ active: true, daily: { percentUsed: 25 } }), {
          status: 200,
        });
      }

      return new Response('Not found', { status: 404 });
    };

    const client = new NanoGptClient({
      fetchFn: fakeFetch,
      getApiKey: () => 'sk-demo',
      getSettings: () => ({ ...DEFAULT_NANOGPT_SETTINGS, billingMode: 'subscription' }),
    });

    const models = await client.listModels();
    expect(models.map((m) => m.id)).toEqual(['a-model', 'z-model']);

    const subImages = await client.listImageModels({ subscriptionOnly: true });
    expect(subImages.map((m) => m.id)).toEqual(['img-sub']);

    const usage = await client.fetchCreditUsage();
    expect(usage.balanceUsd).toBe(12.5);
    expect(usage.subscriptionActive).toBe(true);
    expect(usage.subscriptionUsagePercent).toBe(25);
    expect(usage.subscriptionRemainingLabel).toBe('75% remaining');
    expect(calls.length).toBe(4);
  });

  it('streams chat completions via SSE', async () => {
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          encoder.encode('data: {"choices":[{"delta":{"content":"Aethel"}}]}\n\n'),
        );
        controller.enqueue(
          encoder.encode('data: {"choices":[{"delta":{"content":"gard"}}]}\n\ndata: [DONE]\n\n'),
        );
        controller.close();
      },
    });

    const client = new NanoGptClient({
      fetchFn: async () => new Response(stream, { status: 200 }),
      getApiKey: () => 'sk-demo',
      getSettings: () => DEFAULT_NANOGPT_SETTINGS,
    });

    const chunks: string[] = [];
    const result = await client.streamCompletion(
      { messages: [{ role: 'user', content: 'Name the realm.' }] },
      { onDelta: (c) => chunks.push(c) },
    );

    expect(chunks).toEqual(['Aethel', 'gard']);
    expect(result).toBe('Aethelgard');
  });
});
