const DEFAULT_LOCK_NAME = 'world-weaver-opfs-db';
const DEFAULT_CHANNEL_NAME = 'world-weaver-tab-lock';

export interface LockManagerLike {
  request<T>(
    name: string,
    options: { mode?: 'exclusive' | 'shared'; ifAvailable?: boolean },
    callback: (lock: unknown | null) => Promise<T> | T,
  ): Promise<T>;
}

export interface BroadcastChannelLike {
  onmessage: ((event: MessageEvent) => void) | null;
  postMessage(message: unknown): void;
  close(): void;
}

export type TabLockResult =
  | {
      acquired: true;
      release: () => void;
    }
  | {
      acquired: false;
      onReleased: (listener: () => void) => () => void;
      close: () => void;
    };

export interface AcquireTabLockOptions {
  lockName?: string;
  channelName?: string;
  locks?: LockManagerLike | null;
  createChannel?: (name: string) => BroadcastChannelLike | null;
}

function defaultCreateChannel(name: string): BroadcastChannelLike | null {
  if (typeof BroadcastChannel === 'undefined') return null;
  return new BroadcastChannel(name);
}

export async function acquireTabLock(
  options: AcquireTabLockOptions = {},
): Promise<TabLockResult> {
  const lockName = options.lockName ?? DEFAULT_LOCK_NAME;
  const channelName = options.channelName ?? DEFAULT_CHANNEL_NAME;
  const locks =
    options.locks !== undefined
      ? options.locks
      : typeof navigator !== 'undefined' && navigator.locks
        ? (navigator.locks as unknown as LockManagerLike)
        : null;
  const createChannel = options.createChannel ?? defaultCreateChannel;
  const channel = createChannel(channelName);

  // If Web Locks API is unavailable (e.g., non-secure context or test), allow single-tab operation cleanly.
  if (!locks) {
    return {
      acquired: true,
      release: () => {
        try {
          channel?.postMessage({ type: 'lock-released' });
          channel?.close();
        } catch {
          // ignore
        }
      },
    };
  }

  return new Promise<TabLockResult>((resolveOuter, rejectOuter) => {
    let settled = false;
    let acquiredThisLock = false;
    let releaseHold: (() => void) | null = null;
    const holdPromise = new Promise<void>((resolveHold) => {
      releaseHold = resolveHold;
    });

    void locks
      .request(lockName, { mode: 'exclusive', ifAvailable: true }, async (lock) => {
        if (!lock) {
          if (!settled) {
            settled = true;
            const listeners = new Set<() => void>();
            if (channel) {
              channel.onmessage = (event: MessageEvent) => {
                const data = event.data as { type?: string } | null;
                if (data?.type === 'lock-released') {
                  for (const listener of listeners) {
                    listener();
                  }
                }
              };
            }
            resolveOuter({
              acquired: false,
              onReleased: (listener: () => void) => {
                listeners.add(listener);
                return () => listeners.delete(listener);
              },
              close: () => {
                listeners.clear();
                try {
                  channel?.close();
                } catch {
                  // ignore
                }
              },
            });
          }
          return;
        }

        acquiredThisLock = true;
        if (!settled) {
          settled = true;
          resolveOuter({
            acquired: true,
            release: () => {
              releaseHold?.();
              releaseHold = null;
            },
          });
        }

        await holdPromise;
      })
      .finally(() => {
        if (acquiredThisLock) {
          try {
            channel?.postMessage({ type: 'lock-released' });
            channel?.close();
          } catch {
            // ignore
          }
        }
      })
      .catch((error: unknown) => {
        try {
          channel?.close();
        } catch {
          // ignore
        }
        if (!settled) {
          settled = true;
          rejectOuter(error instanceof Error ? error : new Error(String(error)));
        }
      });
  });
}
