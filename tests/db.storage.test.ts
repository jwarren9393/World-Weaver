import { describe, expect, it } from 'vitest';
import { getStoragePersistenceState, requestPersistentStorage } from '../src/core/db';

describe('navigator.storage.persist() helper', () => {
  it('returns persisted when already persisted', async () => {
    const state = await requestPersistentStorage({
      persisted: async () => true,
      persist: async () => false,
    });
    expect(state).toBe('persisted');
  });

  it('calls persist() when not yet persisted and returns granted/denied state', async () => {
    const granted = await requestPersistentStorage({
      persisted: async () => false,
      persist: async () => true,
    });
    expect(granted).toBe('persisted');

    const denied = await requestPersistentStorage({
      persisted: async () => false,
      persist: async () => false,
    });
    expect(denied).toBe('not-persisted');
  });

  it('returns unsupported when StorageManager is missing', async () => {
    expect(await requestPersistentStorage(null)).toBe('unsupported');
    expect(await getStoragePersistenceState(null)).toBe('unsupported');
  });
});
