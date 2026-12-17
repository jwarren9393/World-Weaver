import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { dbClient, type DbStatus } from '../../core/db';
import {
  createWorld as repoCreateWorld,
  deleteWorld as repoDeleteWorld,
  getActiveBranchId,
  getActiveWorldId,
  getMainCanonBranch,
  listBranches,
  listWorlds,
  setActiveBranchId,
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
  branches: TimelineBranchRecord[];
  activeWorld: WorldRecord | null;
  activeBranch: TimelineBranchRecord | null;
  loading: boolean;
  selectWorld: (worldId: string) => Promise<void>;
  selectBranch: (branchId: string) => Promise<void>;
  refreshBranches: () => Promise<void>;
  createWorld: (input: CreateWorldInput) => Promise<WorldRecord>;
  updateWorld: (worldId: string, patch: UpdateWorldInput) => Promise<WorldRecord | null>;
  deleteWorld: (worldId: string) => Promise<void>;
  refreshWorlds: () => Promise<void>;
}

const WorldContext = createContext<WorldContextValue | null>(null);

async function resolveWorldBranch(worldId: string): Promise<{
  branches: TimelineBranchRecord[];
  activeBranch: TimelineBranchRecord | null;
}> {
  const branches = await listBranches(worldId);
  const savedBranchId = await getActiveBranchId(worldId);
  const saved = savedBranchId ? branches.find((b) => b.id === savedBranchId) : undefined;
  const activeBranch = saved ?? (await getMainCanonBranch(worldId));
  if (activeBranch && savedBranchId !== activeBranch.id) {
    await setActiveBranchId(worldId, activeBranch.id);
  }
  return { branches, activeBranch };
}

export function WorldProvider({ children }: { children: React.ReactNode }): React.JSX.Element {
  const [dbStatus, setDbStatus] = useState<DbStatus>(() => dbClient.getState().status);
  const [worlds, setWorlds] = useState<WorldRecord[]>([]);
  const [branches, setBranches] = useState<TimelineBranchRecord[]>([]);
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
        setBranches([]);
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
        const resolved = await resolveWorldBranch(chosen.id);
        setBranches(resolved.branches);
        setActiveBranch(resolved.activeBranch);
      } else {
        setBranches([]);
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
    if (chosen) {
      const resolved = await resolveWorldBranch(chosen.id);
      setBranches(resolved.branches);
      setActiveBranch(resolved.activeBranch);
    } else {
      setBranches([]);
      setActiveBranch(null);
    }
  }, []);

  const selectBranch = useCallback(
    async (branchId: string) => {
      if (!activeWorld) return;
      const list = await listBranches(activeWorld.id);
      setBranches(list);
      const chosen = list.find((b) => b.id === branchId) ?? null;
      if (chosen) {
        await setActiveBranchId(activeWorld.id, chosen.id);
        setActiveBranch(chosen);
      }
    },
    [activeWorld],
  );

  const refreshBranches = useCallback(async () => {
    if (!activeWorld) {
      setBranches([]);
      setActiveBranch(null);
      return;
    }
    const list = await listBranches(activeWorld.id);
    setBranches(list);
    const currentStillExists = activeBranch
      ? list.find((b) => b.id === activeBranch.id)
      : undefined;
    const nextBranch = currentStillExists ?? (await getMainCanonBranch(activeWorld.id));
    setActiveBranch(nextBranch);
    if (nextBranch) {
      await setActiveBranchId(activeWorld.id, nextBranch.id);
    }
  }, [activeWorld, activeBranch]);

  const createWorld = useCallback(async (input: CreateWorldInput) => {
    const { world, mainBranch } = await repoCreateWorld(input);
    await setActiveBranchId(world.id, mainBranch.id);
    const all = await listWorlds();
    setWorlds(all);
    setActiveWorld(world);
    setBranches([mainBranch]);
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
          const resolved = await resolveWorldBranch(next.id);
          setBranches(resolved.branches);
          setActiveBranch(resolved.activeBranch);
        } else {
          setBranches([]);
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
        branches,
        activeWorld,
        activeBranch,
        loading,
        selectWorld,
        selectBranch,
        refreshBranches,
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
