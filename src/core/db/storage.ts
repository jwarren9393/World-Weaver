import type { StoragePersistenceState } from './types';

export interface StorageManagerLike {
  persisted?: () => Promise<boolean>;
  persist?: () => Promise<boolean>;
}

export async function getStoragePersistenceState(
  storage: StorageManagerLike | null | undefined = typeof navigator !== 'undefined'
    ? navigator.storage
    : null,
): Promise<StoragePersistenceState> {
  if (!storage || typeof storage.persisted !== 'function') {
    return 'unsupported';
  }
  try {
    const isPersisted = await storage.persisted();
    return isPersisted ? 'persisted' : 'not-persisted';
  } catch {
    return 'unsupported';
  }
}

export async function requestPersistentStorage(
  storage: StorageManagerLike | null | undefined = typeof navigator !== 'undefined'
    ? navigator.storage
    : null,
): Promise<StoragePersistenceState> {
  if (!storage || typeof storage.persist !== 'function') {
    return 'unsupported';
  }
  try {
    if (typeof storage.persisted === 'function') {
      const already = await storage.persisted();
      if (already) return 'persisted';
    }
    const granted = await storage.persist();
    return granted ? 'persisted' : 'not-persisted';
  } catch {
    return 'unsupported';
  }
}
