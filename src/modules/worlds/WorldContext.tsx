import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { dbClient, type DbStatus } from '../../core/db';
import {
  createWorld as repoCreateWorld,
  deleteWorld as repoDeleteWorld,
  getActiveWorldId,
  getMainCanonBranch,
  listWorlds,
  setActiveWorldId,
  updateWorld as repoUpdateWorld,
} from './repository';
import type {
  CreateWorldInput,
  TimelineBranchRecord,
  UpdateWorldInput,
  WorldRecord,
} from './types';

interface WorldContextValue {
  worlds: WorldRecord[];
  activeWorld: WorldRecord | null;
  activeBranch: TimelineBranchRecord | null;
  loading: boolean;
  selectWorld: (worldId: string) => Promise<void>;
  createWorld: (input: CreateWorldInput) => Promise<WorldRecord>;
  updateWorld: (worldId: string, patch: UpdateWorldInput) => Promise<WorldRecord | null>;
  deleteWorld: (worldId: string) => Promise<void>;
  refreshWorlds: () => Promise<void>;
}

const WorldContext = createContext<WorldContextValue | null>(null);

export function WorldProvider({ children }: { children: React.ReactNode }): React.JSX.Element {
  const [dbStatus, setDbStatus] = useState<DbStatus>(() => dbClient.getState().status);
  const [worlds, setWorlds] = useState<WorldRecord[]>([]);
  const [activeWorld, setActiveWorld] = useState<WorldRecord | null>(null);
  const [activeBranch, setActiveBranch] = useState<TimelineBranchRecord | null>(null);
  const [loading, setLoading] = useState<boolean>(true);

  useEffect(() => {
    const unsub = dbClient.subscribe((snap) => setDbStatus(snap.status));
    return () => unsub();
  }, []);

  const loadWorlds = useCallback(async () => {
    if (dbClient.getState().status !== 'ready') return;
    setLoading(true);
    try {
      const all = await listWorlds();
      setWorlds(all);

      if (all.length === 0) {
        setActiveWorld(null);
        setActiveBranch(null);
        return;
      }

      const savedId = await getActiveWorldId();
      const chosen = all.find((w) => w.id === savedId) ?? all[0] ?? null;
      setActiveWorld(chosen);

      if (chosen) {
        if (savedId !== chosen.id) {
          await setActiveWorldId(chosen.id);
        }
        const branch = await getMainCanonBranch(chosen.id);
        setActiveBranch(branch);
      } else {
        setActiveBranch(null);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (dbStatus === 'ready') {
      void loadWorlds();
    } else if (dbStatus === 'error' || dbStatus === 'locked-other-tab') {
      setLoading(false);
    }
  }, [dbStatus, loadWorlds]);

  const selectWorld = useCallback(async (worldId: string) => {
    await setActiveWorldId(worldId);
    const all = await listWorlds();
    setWorlds(all);
    const chosen = all.find((w) => w.id === worldId) ?? null;
    setActiveWorld(chosen);
    setActiveBranch(chosen ? await getMainCanonBranch(chosen.id) : null);
  }, []);

  const createWorld = useCallback(async (input: CreateWorldInput) => {
    const { world, mainBranch } = await repoCreateWorld(input);
    const all = await listWorlds();
    setWorlds(all);
    setActiveWorld(world);
    setActiveBranch(mainBranch);
    return world;
  }, []);

  const updateWorld = useCallback(
    async (worldId: string, patch: UpdateWorldInput) => {
      const updated = await repoUpdateWorld(worldId, patch);
      const all = await listWorlds();
      setWorlds(all);
      if (updated && activeWorld?.id === worldId) {
        setActiveWorld(updated);
      }
      return updated;
    },
    [activeWorld?.id],
  );

  const deleteWorld = useCallback(
    async (worldId: string) => {
      await repoDeleteWorld(worldId);
      const all = await listWorlds();
      setWorlds(all);
      if (activeWorld?.id === worldId) {
        const next = all[0] ?? null;
        setActiveWorld(next);
        if (next) {
          await setActiveWorldId(next.id);
          setActiveBranch(await getMainCanonBranch(next.id));
        } else {
          setActiveBranch(null);
        }
      }
    },
    [activeWorld?.id],
  );

  return (
    <WorldContext.Provider
      value={{
        worlds,
        activeWorld,
        activeBranch,
        loading,
        selectWorld,
        createWorld,
        updateWorld,
        deleteWorld,
        refreshWorlds: loadWorlds,
      }}
    >
      {children}
    </WorldContext.Provider>
  );
}

export function useWorld(): WorldContextValue {
  const ctx = useContext(WorldContext);
  if (!ctx) {
    throw new Error('useWorld must be used within WorldProvider');
  }
  return ctx;
}
