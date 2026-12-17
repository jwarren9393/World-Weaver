import { DatabaseSync } from 'node:sqlite';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  acquireTabLock,
  applyMigrations,
  type BatchStatement,
  type LockManagerLike,
  type SqlRow,
  type SqlValue,
} from '../src/core/db';
import {
  OpfsMediaStore,
  sha256Hex,
  type OpfsDirectoryLike,
  type OpfsFileHandleLike,
} from '../src/core/media';
import {
  DEFAULT_SYNC_SETTINGS,
  exportWorldLedger,
  restoreWorldLedger,
  SyncClient,
  SyncError,
  type SyncDbAdapter,
  type SyncSettings,
} from '../src/core/sync';
import syncWorker from '../worker/sync-worker.js';

let memDb: DatabaseSync;

function toSqlParams(bind?: SqlValue[]): Array<string | number | Uint8Array | null> {
  return (bind ?? []).map((v) => v ?? null);
}

vi.mock('../src/core/db', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/core/db')>();
  return {
    ...actual,
    dbClient: {
      query: async (sql: string, bind?: SqlValue[]): Promise<SqlRow[]> => {
        const stmt = memDb.prepare(sql);
        return stmt.all(...toSqlParams(bind)) as SqlRow[];
      },
      exec: async (sql: string, bind?: SqlValue[]): Promise<number> => {
        const stmt = memDb.prepare(sql);
        const res = stmt.run(...toSqlParams(bind));
        return Number(res.changes ?? 0);
      },
      batch: async (statements: BatchStatement[]): Promise<number> => {
        let total = 0;
        memDb.exec('BEGIN;');
        try {
          for (const st of statements) {
            if (st.sql.trim().toUpperCase().startsWith('PRAGMA ')) {
              memDb.exec(st.sql);
              continue;
            }
            const res = memDb.prepare(st.sql).run(...toSqlParams(st.bind));
            total += Number(res.changes ?? 0);
          }
          memDb.exec('COMMIT;');
        } catch (err) {
          memDb.exec('ROLLBACK;');
          throw err;
        }
        return total;
      },
      getKv: async (key: string): Promise<string | null> => {
        const row = memDb
          .prepare('SELECT value FROM app_kv WHERE key = ? LIMIT 1;')
          .get(key) as { value: string } | undefined;
        return row?.value ?? null;
      },
      setKv: async (key: string, value: string): Promise<void> => {
        memDb
          .prepare(
            `INSERT INTO app_kv (key, value, updated_at)
             VALUES (?, ?, ?)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at;`,
          )
          .run(key, value, Date.now());
      },
    },
  };
});

const mockDeletedOpfsPaths: string[] = [];
vi.mock('../src/core/media', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/core/media')>();
  return {
    ...actual,
    mediaStore: {
      ...actual.mediaStore,
      delete: async (opfsPath: string) => {
        mockDeletedOpfsPaths.push(opfsPath);
        return true;
      },
    },
  };
});

const mockComplete = vi.fn<() => Promise<string>>();
vi.mock('../src/core/ai', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/core/ai')>();
  return {
    ...actual,
    nanoGptClient: {
      ...actual.nanoGptClient,
      complete: (...args: unknown[]) => mockComplete(...(args as [])),
    },
  };
});

import {
  createMap,
  createMapPin,
  deleteMapLayer,
  listMapLayers,
  listMapPins,
  updateMapPin,
} from '../src/modules/atlas/repository';
import { assembleDropInContext } from '../src/modules/dropin';
import {
  createEntity,
  getEntity,
  listBacklinks,
  listEntities,
  searchEntitiesFts,
  softDeleteEntity,
  updateEntity,
  upsertMediaAssetRecord,
} from '../src/modules/entities';
import {
  createPerspective,
  listPerspectivesForEntity,
  updatePerspective,
} from '../src/modules/knowledge';
import {
  foldLivingMemory,
  getLivingMemoryState,
  saveLivingMemoryState,
  selectMessagesToFold,
} from '../src/modules/memory';
import { applyPlayProposals, createPlaySession, getPlaySession } from '../src/modules/play';
import { createRelationship, listRelationships } from '../src/modules/relations';
import {
  createEra,
  createEvent,
  deleteBranch,
  forkBranch,
  listEvents,
  mergeBranch,
  updateEvent,
} from '../src/modules/timeline/repository';
import { parseWandResponseToProposals } from '../src/modules/wands';
import { createWorld, deleteWorld, listBranches } from '../src/modules/worlds';

function createMemoryDb(): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON;');
  applyMigrations({
    exec: (sql: string) => db.exec(sql),
    queryCurrentVersion: () => {
      const row = db
        .prepare('SELECT COALESCE(MAX(version), 0) AS v FROM schema_migrations;')
        .get() as { v: number } | undefined;
      return Number(row?.v ?? 0);
    },
    recordVersion: (version: number, name: string, appliedAt: number) => {
      db.prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?);').run(
        version,
        name,
        appliedAt,
      );
    },
  });
  return db;
}

function createMemoryOpfsDir() {
  const files = new Map<string, Uint8Array>();
  const dir: OpfsDirectoryLike = {
    async getFileHandle(name: string, options?: { create?: boolean }): Promise<OpfsFileHandleLike> {
      if (!files.has(name) && !options?.create) {
        throw new Error(`NotFoundError: ${name}`);
      }
      return {
        async getFile() {
          const bytes = files.get(name) ?? new Uint8Array();
          return new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer]);
        },
        async createWritable() {
          let pending: Uint8Array | null = null;
          let aborted = false;
          return {
            async write(data: Uint8Array | ArrayBuffer | Blob) {
              if (data instanceof Blob) {
                pending = new Uint8Array(await data.arrayBuffer());
              } else if (data instanceof ArrayBuffer) {
                pending = new Uint8Array(data);
              } else {
                pending = new Uint8Array(data);
              }
            },
            async close() {
              if (!aborted && pending) {
                files.set(name, pending);
              }
            },
            async abort() {
              aborted = true;
              pending = null;
            },
          };
        },
      };
    },
    async removeEntry(name: string) {
      files.delete(name);
    },
    async *keys() {
      for (const k of files.keys()) yield k;
    },
  };
  return { dir, files };
}

describe('Audit A invariants', () => {
  beforeEach(() => {
    memDb = createMemoryDb();
    mockDeletedOpfsPaths.length = 0;
    mockComplete.mockReset();
  });

  it('1. grandchild branch merge (B2 -> B1) never mutates Main Canon', async () => {
    const { world, mainBranch } = await createWorld({ name: 'Aethelgard' });
    const hero = await createEntity({
      worldId: world.id,
      branchId: mainBranch.id,
      entityType: 'character',
      name: 'Kael',
      summary: 'Canon summary',
    });
    const villain = await createEntity({
      worldId: world.id,
      branchId: mainBranch.id,
      entityType: 'character',
      name: 'Vane',
      summary: 'Canon villain',
    });

    const b1 = await forkBranch({
      worldId: world.id,
      parentBranchId: mainBranch.id,
      name: 'Branch 1',
      forkDateOrder: 100,
    });
    // B1 has its own override of villain
    await updateEntity(villain.id, { summary: 'B1 villain' }, b1.id);

    const b2 = await forkBranch({
      worldId: world.id,
      parentBranchId: b1.id,
      name: 'Branch 2',
      forkDateOrder: 200,
    });
    // B2 overrides hero (Main Canon row, not owned by B1) and overrides villain (Main Canon root, overridden in B1)
    await updateEntity(hero.id, { summary: 'B2 hero' }, b2.id);
    await updateEntity(villain.id, { summary: 'B2 villain' }, b2.id);

    await mergeBranch(b2.id);

    // Main Canon must remain untouched
    const canonHero = await getEntity(hero.id, mainBranch.id);
    const canonVillain = await getEntity(villain.id, mainBranch.id);
    expect(canonHero?.summary).toBe('Canon summary');
    expect(canonVillain?.summary).toBe('Canon villain');

    // B1 must see both B2 changes
    const b1Hero = await getEntity(hero.id, b1.id);
    const b1Villain = await getEntity(villain.id, b1.id);
    expect(b1Hero?.summary).toBe('B2 hero');
    expect(b1Villain?.summary).toBe('B2 villain');
  });

  it('2. resolves active merge target past merged parents, re-parents child branches on delete, and remaps play_sessions.cast_entity_ids_json', async () => {
    const { world, mainBranch } = await createWorld({ name: 'Chronos' });
    const c1 = await createEntity({
      worldId: world.id,
      branchId: mainBranch.id,
      entityType: 'character',
      name: 'Lyra',
    });
    const b1 = await forkBranch({
      worldId: world.id,
      parentBranchId: mainBranch.id,
      name: 'B1',
      forkDateOrder: 50,
    });
    const b1Override = await updateEntity(c1.id, { summary: 'Lyra in B1' }, b1.id);
    expect(b1Override).not.toBeNull();

    const session = await createPlaySession({
      worldId: world.id,
      branchId: b1.id,
      title: 'Test Scene',
      castEntityIds: [b1Override!.id],
    });

    const b2 = await forkBranch({
      worldId: world.id,
      parentBranchId: b1.id,
      name: 'B2',
      forkDateOrder: 100,
    });
    await createEntity({
      worldId: world.id,
      branchId: b2.id,
      entityType: 'location',
      name: 'Sunken Keep',
    });

    // Merge B1 into Main Canon -> cast_entity_ids_json must remap b1Override.id -> c1.id
    await mergeBranch(b1.id);
    const updatedSession = await getPlaySession(session.id);
    expect(updatedSession?.castEntityIds).toEqual([c1.id]);

    // Merge B2 after B1 is already 'merged' -> B2 must merge into Main Canon, not dead B1
    await mergeBranch(b2.id);
    const canonEntities = await listEntities(world.id, mainBranch.id);
    expect(canonEntities.some((e) => e.name === 'Sunken Keep')).toBe(true);

    // deleteBranch re-parents child branches instead of detaching them
    const p1 = await forkBranch({
      worldId: world.id,
      parentBranchId: mainBranch.id,
      name: 'P1',
      forkDateOrder: 30,
    });
    const p2 = await forkBranch({
      worldId: world.id,
      parentBranchId: p1.id,
      name: 'P2',
      forkDateOrder: 80,
    });
    await deleteBranch(p1.id);
    const allBranches = await listBranches(world.id);
    const p2After = allBranches.find((b) => b.id === p2.id);
    expect(p2After?.parentBranchId).toBe(mainBranch.id);
    expect(p2After?.forkDateOrder).toBe(30);
  });

  it('3. deleteMapLayer blocks deletion from a forked branch when another branch owns pins on it', async () => {
    const { world, mainBranch } = await createWorld({ name: 'Cartographia' });
    const map = await createMap({
      worldId: world.id,
      title: 'Continent',
      width: 1000,
      height: 1000,
    });
    const layers = await listMapLayers(map.id);
    const pinsLayer = layers.find((l) => l.kind === 'pins')!;
    await createMapPin({
      mapId: map.id,
      layerId: pinsLayer.id,
      branchId: mainBranch.id,
      xNorm: 0.5,
      yNorm: 0.5,
      label: 'Capital',
    });

    const b1 = await forkBranch({
      worldId: world.id,
      parentBranchId: mainBranch.id,
      name: 'Alt',
      forkDateOrder: 10,
    });

    await expect(deleteMapLayer(pinsLayer.id, b1.id)).rejects.toThrow(/Cannot delete this layer/i);
    const canonPins = await listMapPins(map.id, mainBranch.id);
    expect(canonPins).toHaveLength(1);
  });

  it('4. partial-patch CoW updates preserve earlier branch-local edits', async () => {
    const { world, mainBranch } = await createWorld({ name: 'CoW World' });
    const ent = await createEntity({
      worldId: world.id,
      branchId: mainBranch.id,
      entityType: 'character',
      name: 'Aria',
      summary: 'Canon summary',
      status: 'draft',
    });
    const persp = await createPerspective({
      worldId: world.id,
      branchId: mainBranch.id,
      subjectEntityId: ent.id,
      perspectiveKind: 'objective',
      claimSummary: 'Canon claim',
      confidence: 'fact',
    });
    const map = await createMap({
      worldId: world.id,
      title: 'Map',
      width: 800,
      height: 600,
    });
    const layers = await listMapLayers(map.id);
    const pin = await createMapPin({
      mapId: map.id,
      layerId: layers[0]!.id,
      branchId: mainBranch.id,
      xNorm: 0.2,
      yNorm: 0.3,
      label: 'Canon Pin',
    });
    const ev = await createEvent({
      worldId: world.id,
      branchId: mainBranch.id,
      title: 'Canon Event',
      dateLabel: 'Year 1',
      sortOrder: 1,
      summary: 'Canon ev summary',
    });

    const b1 = await forkBranch({
      worldId: world.id,
      parentBranchId: mainBranch.id,
      name: 'Fork',
      forkDateOrder: 10,
    });

    // First override on branch using root IDs
    await updateEntity(ent.id, { name: 'Aria the Exiled' }, b1.id);
    await updatePerspective(persp.id, { claimSummary: 'Fork claim' }, b1.id);
    await updateMapPin(pin.id, { label: 'Fork Pin' }, b1.id);
    await updateEvent(ev.id, { title: 'Fork Event' }, b1.id);

    // Second partial patch STILL using ancestor/root IDs must NOT clobber first override!
    await updateEntity(ent.id, { status: 'canon' }, b1.id);
    await updatePerspective(persp.id, { confidence: 'rumor' }, b1.id);
    await updateMapPin(pin.id, { xNorm: 0.8 }, b1.id);
    await updateEvent(ev.id, { summary: 'Fork ev summary' }, b1.id);

    const b1Ent = await getEntity(ent.id, b1.id);
    expect(b1Ent?.name).toBe('Aria the Exiled');
    expect(b1Ent?.status).toBe('canon');

    const b1Persps = await listPerspectivesForEntity(world.id, b1.id, ent.id);
    expect(b1Persps[0]?.claimSummary).toBe('Fork claim');
    expect(b1Persps[0]?.confidence).toBe('rumor');

    const b1Pins = await listMapPins(map.id, b1.id);
    expect(b1Pins[0]?.label).toBe('Fork Pin');
    expect(b1Pins[0]?.xNorm).toBe(0.8);

    const b1Events = await listEvents(world.id, b1.id);
    expect(b1Events[0]?.title).toBe('Fork Event');
    expect(b1Events[0]?.summary).toBe('Fork ev summary');
  });

  it('5. listBacklinks matches padded [[ Kael ]] and field links; searchEntitiesFts returns [] for punctuation-only queries', async () => {
    const { world, mainBranch } = await createWorld({ name: 'Wiki World' });
    const kael = await createEntity({
      worldId: world.id,
      branchId: mainBranch.id,
      entityType: 'character',
      name: 'Kael',
    });
    await createEntity({
      worldId: world.id,
      branchId: mainBranch.id,
      entityType: 'location',
      name: 'Citadel',
      fields: { notableFigures: 'Guarded by [[ Kael | The Warden ]].' },
    });

    const backlinks = await listBacklinks(world.id, mainBranch.id, kael);
    expect(backlinks.map((b) => b.name)).toEqual(['Citadel']);

    const punctResults = await searchEntitiesFts(world.id, mainBranch.id, '***');
    expect(punctResults).toEqual([]);
  });

  it('6. Wand edit and Play edit_entity preserve omitted fields; reversed relationship updates swap asymmetric scores', async () => {
    const { world, mainBranch } = await createWorld({ name: 'Proposal World' });
    const alice = await createEntity({
      worldId: world.id,
      branchId: mainBranch.id,
      entityType: 'character',
      name: 'Alice',
      summary: 'Old summary',
      body: 'Rich backstory',
      tags: ['mage'],
      aliases: ['Ali'],
      fields: { role: 'Archmage' },
    });
    const bob = await createEntity({
      worldId: world.id,
      branchId: mainBranch.id,
      entityType: 'character',
      name: 'Bob',
    });
    const rel = await createRelationship({
      worldId: world.id,
      branchId: mainBranch.id,
      sourceEntityId: alice.id,
      targetEntityId: bob.id,
      category: 'diplomacy',
      label: 'Rivals',
      sourceToTargetScore: 10,
      targetToSourceScore: -20,
    });

    const wandProposals = parseWandResponseToProposals(
      JSON.stringify({ name: 'Alice', summary: 'Updated summary' }),
      {
        mode: 'edit',
        targetEntityType: 'character',
        sourceEntity: {
          id: alice.id,
          name: alice.name,
          entityType: alice.entityType,
          summary: alice.summary,
          body: alice.body,
          fields: alice.fields,
          tags: alice.tags,
          aliases: alice.aliases,
        },
      },
    );
    expect(wandProposals[0]?.entityPayload?.body).toBe('Rich backstory');
    expect(wandProposals[0]?.entityPayload?.tags).toEqual(['mage']);
    expect(wandProposals[0]?.entityPayload?.fields).toEqual({ role: 'Archmage' });

    const session = await createPlaySession({
      worldId: world.id,
      branchId: mainBranch.id,
      title: 'Scene',
    });

    await applyPlayProposals({
      worldId: world.id,
      branchId: mainBranch.id,
      sessionId: session.id,
      existingEntities: [alice, bob],
      existingRelationships: [rel],
      items: [
        {
          id: 'p-edit',
          proposalKind: 'edit_entity',
          title: 'Edit Alice',
          summary: 'New summary',
          targetEntityId: alice.id,
          entityPayload: {
            name: 'Alice',
            entityType: 'character',
            status: 'draft',
            summary: 'New summary',
            body: '',
            fields: {},
            tags: [],
            aliases: [],
          },
          status: 'accepted',
        },
        {
          id: 'p-rel',
          proposalKind: 'update_relationship',
          title: 'Update rel',
          summary: 'Bob likes Alice more now',
          relationshipPayload: {
            sourceName: 'Bob',
            targetName: 'Alice',
            category: 'diplomacy',
            label: 'Allies',
            sourceToTargetScore: 80,
            targetToSourceScore: 30,
            notes: 'Reconciled',
          },
          status: 'accepted',
        },
      ],
    });

    const updatedAlice = await getEntity(alice.id, mainBranch.id);
    expect(updatedAlice?.summary).toBe('New summary');
    expect(updatedAlice?.body).toBe('Rich backstory');
    expect(updatedAlice?.tags).toEqual(['mage']);

    const rels = await listRelationships(world.id, mainBranch.id);
    expect(rels[0]?.sourceToTargetScore).toBe(30); // Alice -> Bob
    expect(rels[0]?.targetToSourceScore).toBe(80); // Bob -> Alice
  });

  it('7. foldLivingMemory aborts on malformed AI JSON and selectMessagesToFold uses coveredThroughSortOrder when message deleted', async () => {
    const { world, mainBranch } = await createWorld({ name: 'Memory World' });
    const session = await createPlaySession({
      worldId: world.id,
      branchId: mainBranch.id,
      title: 'Memory Scene',
    });

    const msgs = Array.from({ length: 10 }, (_, idx) => ({
      id: `m-${idx + 1}`,
      role: 'user' as const,
      content: `Turn ${idx + 1}`,
      sortOrder: idx + 1,
    }));

    mockComplete.mockResolvedValueOnce('not valid json at all');
    const failedFold = await foldLivingMemory({
      sessionId: session.id,
      branchId: mainBranch.id,
      anchorDateOrder: 10,
      messages: msgs,
      existing: null,
    });
    expect(failedFold).toBeNull();
    expect(await getLivingMemoryState(session.id)).toBeNull();

    // Save coveredThroughSortOrder = 4 when message m-4 is deleted
    const saved = await saveLivingMemoryState({
      sessionId: session.id,
      coveredThroughMessageId: null,
      state: {
        version: 2,
        scope: { branchId: mainBranch.id, anchorDateOrder: 10 },
        coveredThroughSortOrder: 4,
        now: 'Past m4',
        canon: [],
        episodes: [],
        openThreads: [],
        characterNotes: {},
      },
    });
    const remainingMsgs = msgs.filter((m) => m.id !== 'm-4');
    const toFold = selectMessagesToFold(
      remainingMsgs,
      saved.coveredThroughMessageId,
      2,
      2,
      saved.state.coveredThroughSortOrder,
    );
    expect(toFold.map((m) => m.id)).toEqual(['m-5', 'm-6', 'm-7', 'm-8']);
  });

  it('8. Drop-In Slicer includes perspectives on overridden events and excludes tombstoned anchor/relationship endpoints', async () => {
    const { world, mainBranch } = await createWorld({ name: 'DropIn World' });
    const hero = await createEntity({
      worldId: world.id,
      branchId: mainBranch.id,
      entityType: 'character',
      name: 'Hero',
    });
    const tombstonedLoc = await createEntity({
      worldId: world.id,
      branchId: mainBranch.id,
      entityType: 'location',
      name: 'Ruined Tower',
    });
    const tombstonedAlly = await createEntity({
      worldId: world.id,
      branchId: mainBranch.id,
      entityType: 'character',
      name: 'Ghost Ally',
    });
    await createRelationship({
      worldId: world.id,
      branchId: mainBranch.id,
      sourceEntityId: hero.id,
      targetEntityId: tombstonedAlly.id,
      category: 'personal',
      label: 'Friend',
      sourceToTargetScore: 50,
      targetToSourceScore: 50,
    });
    await createPerspective({
      worldId: world.id,
      branchId: mainBranch.id,
      subjectEntityId: tombstonedLoc.id,
      perspectiveKind: 'region',
      holderEntityId: tombstonedLoc.id,
      claimSummary: 'Tower secret',
      confidence: 'secret',
    });
    const ev = await createEvent({
      worldId: world.id,
      branchId: mainBranch.id,
      title: 'Battle',
      dateLabel: 'Day 1',
      sortOrder: 10,
      participantEntityIds: [hero.id],
    });
    await createPerspective({
      worldId: world.id,
      branchId: mainBranch.id,
      subjectEntityId: null,
      subjectEventId: ev.id,
      perspectiveKind: 'objective',
      claimSummary: 'Battle objective fact',
      confidence: 'fact',
    });
    const map = await createMap({
      worldId: world.id,
      title: 'World Map',
      width: 500,
      height: 500,
    });
    const layers = await listMapLayers(map.id);
    const pin = await createMapPin({
      mapId: map.id,
      layerId: layers[0]!.id,
      branchId: mainBranch.id,
      entityId: tombstonedLoc.id,
      xNorm: 0.5,
      yNorm: 0.5,
      label: 'Tower Pin',
    });

    const b1 = await forkBranch({
      worldId: world.id,
      parentBranchId: mainBranch.id,
      name: 'B1',
      forkDateOrder: 50,
    });
    await updateEvent(ev.id, { title: 'Battle (B1)' }, b1.id);
    await softDeleteEntity(tombstonedLoc.id, b1.id);
    await softDeleteEntity(tombstonedAlly.id, b1.id);

    const ctx = await assembleDropInContext({
      worldId: world.id,
      branchId: b1.id,
      anchorMapId: map.id,
      anchorPinId: pin.id,
      anchorDateOrder: 20,
      castEntityIds: [hero.id],
      personaEntityId: null,
    });

    expect(ctx.perspectives.some((p) => p.claimSummary === 'Battle objective fact')).toBe(true);
    expect(ctx.perspectives.some((p) => p.claimSummary === 'Tower secret')).toBe(false);
    expect(ctx.activeRelationships).toHaveLength(0);
  });

  it('9. acquireTabLock fails closed when Web Locks rejects', async () => {
    const rejectingLocks: LockManagerLike = {
      request: async () => {
        throw new Error('SecurityError');
      },
    };
    await expect(
      acquireTabLock({ locks: rejectingLocks, createChannel: () => null }),
    ).rejects.toThrow('SecurityError');
  });

  it('10. OpfsMediaStore rejects path traversal and aborts without committing on write error', async () => {
    const { dir, files } = createMemoryOpfsDir();
    const store = new OpfsMediaStore({ getMediaDirectory: async () => dir });

    await expect(store.putAtPath('/media/../evil.png', new Uint8Array([1, 2]))).rejects.toThrow(
      /Invalid OPFS media path/,
    );
    await expect(store.putAtPath('/media/sub/file.png', new Uint8Array([1, 2]))).rejects.toThrow(
      /Invalid OPFS media path/,
    );

    const failingDir: OpfsDirectoryLike = {
      ...dir,
      async getFileHandle(name: string, options?: { create?: boolean }) {
        const handle = await dir.getFileHandle(name, options);
        return {
          ...handle,
          async createWritable() {
            const w = await handle.createWritable();
            return {
              async write() {
                throw new Error('QuotaExceededError');
              },
              close: w.close,
              abort: w.abort,
            };
          },
        };
      },
    };
    const failingStore = new OpfsMediaStore({ getMediaDirectory: async () => failingDir });
    await expect(
      failingStore.putAtPath('/media/test.png', new Uint8Array([1, 2, 3])),
    ).rejects.toThrow('QuotaExceededError');
    expect(files.has('test.png')).toBe(false);
  });

  it('11. deleteWorld preserves shared media_assets referenced by another world and deletes unreferenced OPFS files', async () => {
    const { world: w1, mainBranch: b1 } = await createWorld({ name: 'World 1' });
    const { world: w2, mainBranch: b2 } = await createWorld({ name: 'World 2' });

    const sharedBytes = new Uint8Array([10, 20, 30, 40]);
    const sharedHash = await sha256Hex(sharedBytes);
    const soloBytes = new Uint8Array([50, 60, 70, 80]);
    const soloHash = await sha256Hex(soloBytes);

    await upsertMediaAssetRecord({
      id: sharedHash,
      worldId: w1.id,
      kind: 'portrait',
      mimeType: 'image/png',
      byteSize: sharedBytes.byteLength,
      width: 64,
      height: 64,
      opfsPath: `/media/${sharedHash}.png`,
      thumbMediaId: null,
    });
    await upsertMediaAssetRecord({
      id: soloHash,
      worldId: w1.id,
      kind: 'art',
      mimeType: 'image/png',
      byteSize: soloBytes.byteLength,
      width: 64,
      height: 64,
      opfsPath: `/media/${soloHash}.png`,
      thumbMediaId: null,
    });

    // World 2 entity references sharedHash
    await createEntity({
      worldId: w2.id,
      branchId: b2.id,
      entityType: 'character',
      name: 'W2 Char',
      avatarMediaId: sharedHash,
    });
    await createEntity({
      worldId: w1.id,
      branchId: b1.id,
      entityType: 'character',
      name: 'W1 Char',
      avatarMediaId: soloHash,
    });

    await deleteWorld(w1.id);

    expect(mockDeletedOpfsPaths).toContain(`/media/${soloHash}.png`);
    expect(mockDeletedOpfsPaths).not.toContain(`/media/${sharedHash}.png`);

    const remainingRow = memDb
      .prepare('SELECT world_id FROM media_assets WHERE id = ?')
      .get(sharedHash) as { world_id: string } | undefined;
    expect(remainingRow?.world_id).toBe(w2.id);
  });

  it('12. restoreWorldLedger supports v1 snapshots & preserves excluded app_kv; SyncClient rejects bad opfs_path; Worker rejects SHA-256 mismatch', async () => {
    const adapter: SyncDbAdapter = {
      query: async <T extends SqlRow = SqlRow>(sql: string, bind?: SqlValue[]) =>
        memDb.prepare(sql).all(...toSqlParams(bind)) as T[],
      exec: async (sql: string, bind?: SqlValue[]) =>
        Number(memDb.prepare(sql).run(...toSqlParams(bind)).changes ?? 0),
      batch: async (statements: BatchStatement[]) => {
        let total = 0;
        memDb.exec('BEGIN;');
        try {
          for (const s of statements) {
            if (s.sql.trim().toUpperCase().startsWith('PRAGMA ')) {
              memDb.exec(s.sql);
              continue;
            }
            total += Number(memDb.prepare(s.sql).run(...toSqlParams(s.bind)).changes ?? 0);
          }
          memDb.exec('COMMIT;');
          return total;
        } catch (err) {
          memDb.exec('ROLLBACK;');
          throw err;
        }
      },
    };

    const { world, mainBranch } = await createWorld({ name: 'Sync World' });
    await createEra({
      worldId: world.id,
      branchId: mainBranch.id,
      name: 'First Age',
      startOrder: 0,
    });
    const ledger = await exportWorldLedger(adapter);
    // Simulate a schema v1 snapshot where v2 is_deleted / overrides_era_id are absent
    ledger.schemaVersion = 1;
    for (const row of ledger.tables.eras) {
      delete row['is_deleted'];
      delete row['overrides_era_id'];
    }
    // Seed an excluded key in local app_kv
    memDb
      .prepare('INSERT INTO app_kv (key, value, updated_at) VALUES (?, ?, ?)')
      .run('ww_secret_local_only', 'keep-me', Date.now());

    await restoreWorldLedger(ledger, adapter);

    const preserved = memDb
      .prepare('SELECT value FROM app_kv WHERE key = ?')
      .get('ww_secret_local_only') as { value: string } | undefined;
    expect(preserved?.value).toBe('keep-me');

    // Worker rejects PUT /media with SHA-256 mismatch
    const r2Objects = new Map<string, { bytes: ArrayBuffer; etag: string }>();
    const fakeBucket = {
      async get() {
        return null;
      },
      async head() {
        return null;
      },
      async put(key: string, value: ArrayBuffer) {
        r2Objects.set(key, { bytes: value, etag: '"etag-1"' });
        return { httpEtag: '"etag-1"' };
      },
      async list() {
        return { objects: [], truncated: false };
      },
    };
    const fakeEnv = {
      BUCKET: fakeBucket,
      SYNC_TOKEN: 'test-token',
      ALLOWED_ORIGIN: 'https://world-weaver.example',
    };
    const badMediaRes = await syncWorker.fetch(
      new Request(`https://sync.example/media/${'a'.repeat(64)}.png`, {
        method: 'PUT',
        headers: { Authorization: 'Bearer test-token' },
        body: new Uint8Array([1, 2, 3]),
      }),
      fakeEnv,
    );
    expect(badMediaRes.status).toBe(400);

    // SyncClient.pull() rejects mismatched opfs_path and preserves lastEtag
    const evilBytes = new Uint8Array([9, 8, 7]);
    const evilHash = await sha256Hex(evilBytes);
    const evilLedger = await exportWorldLedger(adapter);
    evilLedger.tables.media_assets.push({
      id: evilHash,
      world_id: world.id,
      kind: 'art',
      mime_type: 'image/png',
      byte_size: evilBytes.byteLength,
      width: 10,
      height: 10,
      opfs_path: '/media/evil_other_name.png',
      thumb_media_id: null,
      r2_synced: 1,
      prompt_used: '',
      created_at: Date.now(),
    });

    const { dir } = createMemoryOpfsDir();
    let savedSettings: SyncSettings = {
      ...DEFAULT_SYNC_SETTINGS,
      workerUrl: 'https://sync.example',
      lastEtag: null,
    };
    const client = new SyncClient({
      db: adapter,
      media: new OpfsMediaStore({ getMediaDirectory: async () => dir }),
      getSettings: () => savedSettings,
      saveSettings: (next) => {
        savedSettings = next;
        return next;
      },
      getToken: () => 'test-token',
      getPassphrase: () => '',
      fetchImpl: async (input) => {
        const url = String(input);
        if (url.endsWith('/sync')) {
          return new Response(JSON.stringify(evilLedger), {
            status: 200,
            headers: { 'Content-Type': 'application/json', ETag: '"etag-new"' },
          });
        }
        return new Response(evilBytes, { status: 200 });
      },
    });

    await expect(client.pull()).rejects.toThrow(SyncError);
    expect(savedSettings.lastEtag).toBe('"etag-new"');
  });
});
