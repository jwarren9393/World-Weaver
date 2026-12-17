import { NanoGptCancelledError } from './types';

export interface SseChunkReader {
  read(): Promise<{ done: boolean; value?: Uint8Array }>;
}

function extractDeltaContent(jsonLine: string): string {
  try {
    const parsed = JSON.parse(jsonLine) as {
      choices?: Array<{
        delta?: { content?: string | null };
        message?: { content?: string | null };
      }>;
    };
    const choice = parsed.choices?.[0];
    if (!choice) return '';
    return choice.delta?.content ?? choice.message?.content ?? '';
  } catch {
    return '';
  }
}

export async function parseSseStream(
  reader: SseChunkReader,
  onDelta: (text: string) => void,
  signal?: AbortSignal,
): Promise<string> {
  const decoder = new TextDecoder();
  let buffer = '';
  let fullText = '';

  const checkAbort = () => {
    if (signal?.aborted) {
      throw new NanoGptCancelledError();
    }
  };

  while (true) {
    checkAbort();
    const { done, value } = await reader.read();
    checkAbort();

    if (value) {
      buffer += decoder.decode(value, { stream: true });
    }

    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? '';

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line || line.startsWith(':')) continue;
      if (!line.startsWith('data:')) continue;

      const payload = line.slice('data:'.length).trim();
      if (payload === '[DONE]') {
        return fullText;
      }

      const delta = extractDeltaContent(payload);
      if (delta) {
        fullText += delta;
        onDelta(delta);
      }
    }

    if (done) {
      break;
    }
  }

  const trailing = buffer.trim();
  if (trailing.startsWith('data:')) {
    const payload = trailing.slice('data:'.length).trim();
    if (payload && payload !== '[DONE]') {
      const delta = extractDeltaContent(payload);
      if (delta) {
        fullText += delta;
        onDelta(delta);
      }
    }
  }

  return fullText;
}
