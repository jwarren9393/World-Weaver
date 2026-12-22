import { NanoGptCancelledError, NanoGptError } from './types';

export interface SseChunkReader {
  read(): Promise<{ done: boolean; value?: Uint8Array }>;
  cancel?(): Promise<unknown> | void;
  releaseLock?(): void;
}

interface ParsedSsePayload {
  delta: string;
  errorMessage: string | null;
}

function parseSseJsonPayload(jsonText: string, eventName: string): ParsedSsePayload {
  try {
    const parsed = JSON.parse(jsonText) as {
      error?: { message?: string } | string | null;
      message?: string;
      choices?: Array<{
        delta?: { content?: string | null };
        message?: { content?: string | null };
      }>;
    };
    if (parsed.error) {
      const msg =
        typeof parsed.error === 'string'
          ? parsed.error
          : typeof parsed.error.message === 'string' && parsed.error.message.trim()
            ? parsed.error.message
            : 'Stream error from AI provider.';
      return { delta: '', errorMessage: msg };
    }
    if (eventName === 'error') {
      const msg =
        typeof parsed.message === 'string' && parsed.message.trim()
          ? parsed.message
          : jsonText.slice(0, 240) || 'Stream error from AI provider.';
      return { delta: '', errorMessage: msg };
    }
    const choice = parsed.choices?.[0];
    if (!choice) return { delta: '', errorMessage: null };
    return {
      delta: choice.delta?.content ?? choice.message?.content ?? '',
      errorMessage: null,
    };
  } catch {
    if (eventName === 'error') {
      return {
        delta: '',
        errorMessage: jsonText.slice(0, 240) || 'Stream error from AI provider.',
      };
    }
    return { delta: '', errorMessage: null };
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
  let currentEvent = '';
  let dataLines: string[] = [];
  let finishedCleanly = false;

  const checkAbort = () => {
    if (signal?.aborted) {
      throw new NanoGptCancelledError();
    }
  };

  const onAbort = () => {
    try {
      const maybePromise = reader.cancel?.();
      if (maybePromise && typeof (maybePromise as Promise<unknown>).catch === 'function') {
        void (maybePromise as Promise<unknown>).catch(() => {
          // ignore cancel errors on abort
        });
      }
    } catch {
      // ignore cancel errors on abort
    }
  };

  if (signal) {
    if (signal.aborted) {
      onAbort();
      throw new NanoGptCancelledError();
    }
    signal.addEventListener('abort', onAbort, { once: true });
  }

  const dispatchEvent = (): boolean => {
    const eventName = currentEvent;
    const lines = dataLines;
    currentEvent = '';
    dataLines = [];

    if (lines.length === 0) return false;
    const payload = lines.join('\n').trim();
    if (!payload) return false;
    if (payload === '[DONE]') {
      return true;
    }

    const { delta, errorMessage } = parseSseJsonPayload(payload, eventName);
    if (errorMessage) {
      throw new NanoGptError(errorMessage, null);
    }
    if (delta) {
      fullText += delta;
      onDelta(delta);
    }
    return false;
  };

  const processLine = (rawLine: string): boolean => {
    if (rawLine === '') {
      return dispatchEvent();
    }
    if (rawLine.startsWith(':')) {
      return false;
    }
    if (rawLine.startsWith('event:')) {
      currentEvent = rawLine.slice('event:'.length).trim().toLowerCase();
      return false;
    }
    if (rawLine.startsWith('data:')) {
      const rawData = rawLine.slice('data:'.length);
      const normalized = rawData.startsWith(' ') ? rawData.slice(1) : rawData;
      dataLines.push(normalized);
      return false;
    }
    return false;
  };

  try {
    while (true) {
      checkAbort();
      const { done, value } = await reader.read();
      checkAbort();

      if (value) {
        buffer += decoder.decode(value, { stream: true });
      }
      if (done) {
        buffer += decoder.decode();
      }

      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? '';

      for (const rawLine of lines) {
        if (processLine(rawLine)) {
          finishedCleanly = true;
          return fullText;
        }
      }

      if (done) {
        break;
      }
    }

    if (buffer) {
      if (processLine(buffer)) {
        finishedCleanly = true;
        return fullText;
      }
    }
    dispatchEvent();
    finishedCleanly = true;
    return fullText;
  } finally {
    signal?.removeEventListener('abort', onAbort);
    if (!finishedCleanly || signal?.aborted) {
      try {
        const maybePromise = reader.cancel?.();
        if (maybePromise && typeof (maybePromise as Promise<unknown>).catch === 'function') {
          void (maybePromise as Promise<unknown>).catch(() => {
            // ignore
          });
        }
      } catch {
        // ignore
      }
    }
    try {
      reader.releaseLock?.();
    } catch {
      // ignore
    }
  }
}
