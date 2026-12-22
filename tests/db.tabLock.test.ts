import { describe, expect, it } from 'vitest';
import {
  acquireTabLock,
  type BroadcastChannelLike,
  type LockManagerLike,
} from '../src/core/db';

function createFakeBroadcastHub() {
  const channels = new Set<FakeChannel>();
  class FakeChannel implements BroadcastChannelLike {
    onmessage: ((event: MessageEvent) => void) | null = null;
    constructor() {
      channels.add(this);
    }
    postMessage(message: unknown): void {
      for (const ch of channels) {
        if (ch !== this && ch.onmessage) {
          ch.onmessage({ data: message } as MessageEvent);
        }
      }
    }
    close(): void {
      channels.delete(this);
    }
  }
  return () => new FakeChannel();
}

describe('multi-tab lock protection', () => {
  it('acquires an exclusive lock when free and rejects second tab until released', async () => {
    let held = false;
    const fakeLocks: LockManagerLike = {
      async request(_name, options, callback) {
        if (options.ifAvailable && held) {
          return callback(null);
        }
        held = true;
        try {
          return await callback({ name: 'lock' });
        } finally {
          held = false;
        }
      },
    };
    const createChannel = createFakeBroadcastHub();

    const first = await acquireTabLock({ locks: fakeLocks, createChannel });
    expect(first.acquired).toBe(true);

    const second = await acquireTabLock({ locks: fakeLocks, createChannel });
    expect(second.acquired).toBe(false);

    let notified = false;
    if (!second.acquired) {
      second.onReleased(() => {
        notified = true;
      });
    }

    if (first.acquired) {
      first.release();
    }
    // Wait for locks.request(...) to resolve and .finally() to broadcast lock-released
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(held).toBe(false);
    expect(notified).toBe(true);
    if (!second.acquired) {
      second.close();
    }
  });

  it('falls back cleanly when Web Locks API is unavailable', async () => {
    const res = await acquireTabLock({ locks: null, createChannel: () => null });
    expect(res.acquired).toBe(true);
    if (res.acquired) {
      expect(() => res.release()).not.toThrow();
    }
  });
});
