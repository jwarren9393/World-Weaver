import { describe, expect, it } from 'vitest';
import { NanoGptCancelledError, parseSseStream, type SseChunkReader } from '../src/core/ai';

function createReaderFromChunks(chunks: string[]): SseChunkReader {
  const encoder = new TextEncoder();
  let index = 0;
  return {
    async read() {
      if (index >= chunks.length) {
        return { done: true, value: undefined };
      }
      const chunk = chunks[index];
      index += 1;
      return { done: false, value: encoder.encode(chunk) };
    },
  };
}

describe('NanoGPT SSE parser', () => {
  it('reassembles split chunks, skips comments, and stops on [DONE]', async () => {
    const reader = createReaderFromChunks([
      ': keepalive\n\ndata: {"choices":[{"delta":{"content":"Hello"}}]}\n\n',
      'data: {"choices":[{"delta":{"content":" wor',
      'ld!"}}]}\n\ndata: [DONE]\n\n',
    ]);

    const deltas: string[] = [];
    const full = await parseSseStream(reader, (d) => deltas.push(d));

    expect(deltas).toEqual(['Hello', ' world!']);
    expect(full).toBe('Hello world!');
  });

  it('throws NanoGptCancelledError when aborted', async () => {
    const controller = new AbortController();
    const encoder = new TextEncoder();
    let reads = 0;
    const reader: SseChunkReader = {
      async read() {
        reads += 1;
        if (reads === 1) {
          controller.abort();
        }
        return {
          done: false,
          value: encoder.encode('data: {"choices":[{"delta":{"content":"hi"}}]}\n\n'),
        };
      },
    };

    await expect(parseSseStream(reader, () => {}, controller.signal)).rejects.toBeInstanceOf(
      NanoGptCancelledError,
    );
  });
});
