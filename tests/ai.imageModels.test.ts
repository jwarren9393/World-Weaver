import { describe, expect, it } from 'vitest';
import { DEFAULT_NANOGPT_SETTINGS, NanoGptClient } from '../src/core/ai';

describe('NanoGPT image model catalog & img2img payload', () => {
  it('parses real NanoGPT subscription: { included } objects, cost maps, and img2img flags', async () => {
    const fakeFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          models: {
            image: {
              'qwen-image': {
                name: 'Qwen Image',
                model: 'qwen-image',
                iconLabel: 'both',
                cost: { '1024x1024': 0.02, auto: 0.02 },
                resolutions: [{ value: 'auto' }, { value: '1024x1024' }],
                subscription: { included: true },
              },
              'z-image-turbo': {
                name: 'Z Image Turbo',
                model: 'z-image-turbo',
                iconLabel: 'text-to-image',
                cost: { '1024*1024': 0.0119 },
                subscription: { included: true },
              },
              'bria/upscale-exact': {
                name: 'Bria Upscale Exact',
                model: 'bria/upscale-exact',
                iconLabel: 'image-to-image',
                cost: { auto: 0.08 },
                inputImageConstraints: { minWidth: 256, minHeight: 256 },
                subscription: { included: false },
              },
            },
          },
        }),
        { status: 200 },
      );

    const client = new NanoGptClient({
      fetchFn: fakeFetch,
      getApiKey: () => 'sk-test',
      getSettings: () => DEFAULT_NANOGPT_SETTINGS,
    });

    const subOnly = await client.listImageModels({ subscriptionOnly: true });
    expect(subOnly.map((m) => m.id)).toEqual(['qwen-image', 'z-image-turbo']);

    const qwen = subOnly.find((m) => m.id === 'qwen-image');
    expect(qwen?.subscriptionIncluded).toBe(true);
    expect(qwen?.isPaid).toBe(false);
    expect(qwen?.supportsImageToImage).toBe(true);
    expect(qwen?.resolutions).toEqual(['auto', '1024x1024']);

    const turbo = subOnly.find((m) => m.id === 'z-image-turbo');
    expect(turbo?.supportsImageToImage).toBe(false);

    const all = await client.listImageModels({ subscriptionOnly: false });
    expect(all).toHaveLength(3);
    const bria = all.find((m) => m.id === 'bria/upscale-exact');
    expect(bria?.subscriptionIncluded).toBe(false);
    expect(bria?.isPaid).toBe(true);
    expect(bria?.supportsImageToImage).toBe(true);
  });

  it('passes imageDataUrl and strength in generateImage for Sketch-to-Map', async () => {
    let capturedBody: Record<string, unknown> | null = null;
    const fakeFetch: typeof fetch = async (_input, init) => {
      capturedBody = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      return new Response(
        JSON.stringify({
          data: [{ b64_json: btoa('fake-png-bytes') }],
        }),
        { status: 200 },
      );
    };

    const client = new NanoGptClient({
      fetchFn: fakeFetch,
      getApiKey: () => 'sk-test',
      getSettings: () => DEFAULT_NANOGPT_SETTINGS,
    });

    const result = await client.generateImage({
      prompt: 'Illustrated parchment map',
      model: 'qwen-image',
      imageDataUrl: 'data:image/png;base64,AAAA',
      strength: 0.65,
    });

    expect(result.mimeType).toBe('image/png');
    expect(capturedBody).toMatchObject({
      prompt: 'Illustrated parchment map',
      model: 'qwen-image',
      imageDataUrl: 'data:image/png;base64,AAAA',
      strength: 0.65,
    });
  });
});
