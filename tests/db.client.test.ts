import { afterEach, describe, expect, it, vi } from 'vitest';

const { storageMock, lockMock } = vi.hoisted(() => ({
  storageMock: {
    requestPersistentStorage: vi.fn(async () => 'granted' as const),
  },
  lockMock: {
    acquireTabLock: vi.fn(async () => ({
      acquired: true,
      release: vi.fn(),
      close: vi.fn(),
      onReleased: () => () => {},
    })),
  },
}));

vi.mock('../src/core/db/storage', () => storageMock);
vi.mock('../src/core/db/tabLock', () => lockMock);

import { DbClient } from '../src/core/db/client';

class FakeWorker {
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  terminated = false;
  messages: unknown[] = [];

  postMessage(msg: unknown): void {
    this.messages.push(msg);
  }

  terminate(): void {
    this.terminated = true;
  }
}

describe('DbClient lifecycle & bfcache recovery (F-20)', () => {
  const originalWindow = globalThis.window;
  const originalWorker = globalThis.Worker;

  afterEach(() => {
    globalThis.window = originalWindow;
    globalThis.Worker = originalWorker;
    vi.clearAllMocks();
  });

  function setupWindowAndWorkers() {
    const listeners = new Map<string, Array<(event: unknown) => void>>();
    const workers: FakeWorker[] = [];

    globalThis.window = {
      addEventListener: (type: string, fn: (event: unknown) => void) => {
        const list = listeners.get(type) ?? [];
        list.push(fn);
        listeners.set(type, list);
      },
      removeEventListener: () => {},
    } as unknown as Window & typeof globalThis;

    globalThis.Worker = class {
      constructor() {
        const w = new FakeWorker();
        workers.push(w);
        return w as unknown as Worker;
      }
    } as unknown as typeof Worker;

    const emit = (type: string, event: unknown) => {
      for (const fn of listeners.get(type) ?? []) fn(event);
    };

    return { workers, emit };
  }

  it('rejects pending requests, resets status to idle on pagehide, and re-inits on persisted pageshow', async () => {
    const { workers, emit } = setupWindowAndWorkers();
    const client = new DbClient();

    const initPromise = client.init();
    await vi.waitFor(() => expect(workers).toHaveLength(1));
    const worker1 = workers[0]!;
    const initMsg = worker1.messages[0] as { id: string };
    worker1.onmessage?.({
      data: { id: initMsg.id, type: 'init', ok: true, schemaVersion: 2, vfs: 'opfs-sahpool' },
    } as MessageEvent);
    await initPromise;
    expect(client.getState().status).toBe('ready');

    // Queue a pending query before pagehide
    const queryPromise = client.query('SELECT 1');

    emit('pagehide', {});
    await expect(queryPromise).rejects.toMatchObject({ code: 'NOT_INITIALIZED' });
    expect(worker1.terminated).toBe(true);
    expect(client.getState().status).toBe('idle');

    // Persisted pageshow triggers re-init and spawns a fresh worker
    emit('pageshow', { persisted: true });
    await vi.waitFor(() => expect(workers).toHaveLength(2));
    const worker2 = workers[1]!;
    const initMsg2 = worker2.messages[0] as { id: string };
    worker2.onmessage?.({
      data: { id: initMsg2.id, type: 'init', ok: true, schemaVersion: 2, vfs: 'opfs-sahpool' },
    } as MessageEvent);
    await vi.waitFor(() => expect(client.getState().status).toBe('ready'));
  });

  it('ignores stale worker.onerror and superseded performInit catch errors', async () => {
    const { workers } = setupWindowAndWorkers();
    const client = new DbClient();

    const init1 = client.init();
    await vi.waitFor(() => expect(workers).toHaveLength(1));
    const worker1 = workers[0]!;

    // Force retry before init1 finishes
    const init2 = client.retry();
    await vi.waitFor(() => expect(workers).toHaveLength(2));
    const worker2 = workers[1]!;

    // Stale worker1 fires onerror — must NOT affect worker2 or client state
    worker1.onerror?.({ message: 'stale crash' } as ErrorEvent);
    expect(worker2.terminated).toBe(false);
    expect(client.getState().status).toBe('initializing');

    const initMsg2 = worker2.messages[0] as { id: string };
    worker2.onmessage?.({
      data: { id: initMsg2.id, type: 'init', ok: true, schemaVersion: 2, vfs: 'opfs-sahpool' },
    } as MessageEvent);

    await init1;
    await init2;
    expect(client.getState().status).toBe('ready');
    expect(worker2.terminated).toBe(false);
  });
});
