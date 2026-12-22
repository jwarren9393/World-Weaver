import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { dbClient, type DbStatus } from '../../core/db';
import {
  createWorld as repoCreateWorld,
  deleteWorld as repoDeleteWorld,
  getActiveBranchId,
  getActiveWorldId,
  getMainCanonBranch,
  getWorldSettingPack,
  listBranches,
  listWorlds,
  setActiveBranchId,
  setActiveWorldId,
  setWorldSettingPack as repoSetWorldSettingPack,
  updateWorld as repoUpdateWorld,
} from './repository';
import {
  DEFAULT_SETTING_PACK_ID,
  getSettingPack,
  type SettingPackConfig,
  type SettingPackId,
} from './settingPacks';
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
  activeSettingPackId: SettingPackId;
  activeSettingPack: SettingPackConfig;
  loading: boolean;
  selectWorld: (worldId: string) => Promise<void>;
  selectBranch: (branchId: string) => Promise<void>;
  refreshBranches: () => Promise<void>;
  createWorld: (input: CreateWorldInput) => Promise<WorldRecord>;
  updateWorld: (worldId: string, patch: UpdateWorldInput) => Promise<WorldRecord | null>;
  setSettingPack: (worldId: string, settingPack: SettingPackId) => Promise<void>;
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
  const [activeSettingPackId, setActiveSettingPackId] =
    useState<SettingPackId>(DEFAULT_SETTING_PACK_ID);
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
        setActiveSettingPackId(DEFAULT_SETTING_PACK_ID);
        return;
      }

      const savedId = await getActiveWorldId();
      const chosen = all.find((w) => w.id === savedId) ?? all[0] ?? null;
      setActiveWorld(chosen);

      if (chosen) {
        if (savedId !== chosen.id) {
          await setActiveWorldId(chosen.id);
        }
        const [resolved, packId] = await Promise.all([
          resolveWorldBranch(chosen.id),
          getWorldSettingPack(chosen.id),
        ]);
        setBranches(resolved.branches);
        setActiveBranch(resolved.activeBranch);
        setActiveSettingPackId(packId);
      } else {
        setBranches([]);
        setActiveBranch(null);
        setActiveSettingPackId(DEFAULT_SETTING_PACK_ID);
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

  const selectWorldReqRef = useRef(0);
  const selectWorld = useCallback(async (worldId: string) => {
    const reqId = ++selectWorldReqRef.current;
    await setActiveWorldId(worldId);
    const all = await listWorlds();
    if (reqId !== selectWorldReqRef.current) return;
    setWorlds(all);
    const chosen = all.find((w) => w.id === worldId) ?? null;
    setActiveWorld(chosen);
    if (chosen) {
      const [resolved, packId] = await Promise.all([
        resolveWorldBranch(chosen.id),
        getWorldSettingPack(chosen.id),
      ]);
      if (reqId !== selectWorldReqRef.current) return;
      setBranches(resolved.branches);
      setActiveBranch(resolved.activeBranch);
      setActiveSettingPackId(packId);
    } else {
      setBranches([]);
      setActiveBranch(null);
      setActiveSettingPackId(DEFAULT_SETTING_PACK_ID);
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
    setActiveSettingPackId(input.settingPack ?? DEFAULT_SETTING_PACK_ID);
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
      if (patch.settingPack !== undefined && activeWorld?.id === worldId) {
        setActiveSettingPackId(patch.settingPack);
      }
      return updated;
    },
    [activeWorld?.id],
  );

  const setSettingPack = useCallback(
    async (worldId: string, settingPack: SettingPackId) => {
      await repoSetWorldSettingPack(worldId, settingPack);
      if (activeWorld?.id === worldId) {
        setActiveSettingPackId(settingPack);
      }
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
          const [resolved, packId] = await Promise.all([
            resolveWorldBranch(next.id),
            getWorldSettingPack(next.id),
          ]);
          setBranches(resolved.branches);
          setActiveBranch(resolved.activeBranch);
          setActiveSettingPackId(packId);
        } else {
          setBranches([]);
          setActiveBranch(null);
          setActiveSettingPackId(DEFAULT_SETTING_PACK_ID);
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
        activeSettingPackId,
        activeSettingPack: getSettingPack(activeSettingPackId),
        loading,
        selectWorld,
        selectBranch,
        refreshBranches,
        createWorld,
        updateWorld,
        setSettingPack,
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
