import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  dbClient,
  type DbClient,
  type DbSnapshotState,
  type StoragePersistenceState,
} from '../core/db';

interface DbContextValue {
  state: DbSnapshotState;
  client: DbClient;
  retry: () => Promise<DbSnapshotState>;
  requestPersistence: () => Promise<StoragePersistenceState>;
}

const DbContext = createContext<DbContextValue | null>(null);

export function DbProvider({ children }: { children: React.ReactNode }): React.JSX.Element {
  const [state, setState] = useState<DbSnapshotState>(() => dbClient.getState());

  useEffect(() => {
    const unsubscribe = dbClient.subscribe(setState);
    void dbClient.init();
    return () => {
      unsubscribe();
    };
  }, []);

  const retry = useCallback(() => dbClient.retry(), []);
  const requestPersistence = useCallback(() => dbClient.requestPersistence(), []);

  return (
    <DbContext.Provider value={{ state, client: dbClient, retry, requestPersistence }}>
      {children}
    </DbContext.Provider>
  );
}

export function useDb(): DbContextValue {
  const ctx = useContext(DbContext);
  if (!ctx) {
    throw new Error('useDb must be used within DbProvider');
  }
  return ctx;
}
