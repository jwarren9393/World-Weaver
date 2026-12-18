import { DatabaseSync } from 'node:sqlite';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { applyMigrations, type BatchStatement, type SqlRow, type SqlValue } from '../src/core/db';

let activeDb: DatabaseSync;

function toSqlParams(bind?: SqlValue[]): Array<string | number | Uint8Array | null> {
  return (bind ?? []).map((v) => v ?? null);
}

function createInitializedDb(): DatabaseSync {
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

function createAdapterFor(getDb: () => DatabaseSync) {
  return {
    query: async <T extends SqlRow = SqlRow>(sql: string, bind?: SqlValue[]): Promise<T[]> => {
      return getDb().prepare(sql).all(...toSqlParams(bind)) as T[];
    },
    exec: async (sql: string, bind?: SqlValue[]): Promise<number> => {
      const res = getDb().prepare(sql).run(...toSqlParams(bind));
      return Number(res.changes ?? 0);
    },
    batch: async (statements: BatchStatement[]): Promise<number> => {
      const db = getDb();
      let total = 0;
      db.exec('BEGIN;');
      try {
        for (const st of statements) {
          if (st.sql.trim().toUpperCase().startsWith('PRAGMA ')) {
            db.exec(st.sql);
            continue;
          }
          const res = db.prepare(st.sql).run(...toSqlParams(st.bind));
          total += Number(res.changes ?? 0);
        }
        db.exec('COMMIT;');
        return total;
      } catch (err) {
        try {
          db.exec('ROLLBACK;');
        } catch {
          // ignore
        }
        throw err;
      }
    },
    getKv: async (key: string): Promise<string | null> => {
      const row = getDb().prepare('SELECT value FROM app_kv WHERE key = ?;').get(key) as
        | { value: string }
        | undefined;
      return row?.value ?? null;
    },
    setKv: async (key: string, value: string): Promise<void> => {
      getDb()
        .prepare(
          `INSERT INTO app_kv (key, value, updated_at) VALUES (?, ?, ?)
           ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at;`,
        )
        .run(key, value, Date.now());
    },
  };
}

vi.mock('../src/core/db', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/core/db')>();
  const adapter = createAdapterFor(() => activeDb);
  return {
    ...actual,
    dbClient: adapter,
  };
});

import { setNanoGptApiKey } from '../src/core/ai';
import {
  DEFAULT_SYNC_SETTINGS,
  SyncClient,
  exportWorldLedger,
  setSyncPassphrase,
  setSyncToken,
  type SyncMediaAdapter,
  type SyncSettings,
} from '../src/core/sync';
import { DEFAULT_THEME_SETTINGS, saveThemeSettings } from '../src/core/theme';
import {
  createMap,
  createMapPin,
  createMapStroke,
  listMapLayers,
  listMapPins,
  listMapStrokes,
} from '../src/modules/atlas/repository';
import { assembleDropInContext } from '../src/modules/dropin';
import { createEntity, listEntities, searchEntitiesFts, updateEntity } from '../src/modules/entities';
import { saveLivingMemoryState } from '../src/modules/memory';
import {
  appendPlayMessage,
  applyPlayProposals,
  createPlaySession,
  listPlayMessages,
  listPlaySessions,
} from '../src/modules/play';
import { listRelationships } from '../src/modules/relations';
import { createEra, createEvent, forkBranch, listEvents } from '../src/modules/timeline';
import { createWorld, listWorlds } from '../src/modules/worlds';
import syncWorker from '../worker/sync-worker.js';

function createMemoryR2Bucket() {
  const store = new Map<string, { bytes: Uint8Array; etag: string; contentType: string }>();
  let seq = 1;
  return {
    async head(key: string) {
      const entry = store.get(key);
      if (!entry) return null;
      return {
        size: entry.bytes.byteLength,
        httpEtag: entry.etag,
        httpMetadata: { contentType: entry.contentType },
      };
    },
    async get(key: string) {
      const entry = store.get(key);
      if (!entry) return null;
      return {
        body: entry.bytes,
        httpEtag: entry.etag,
        httpMetadata: { contentType: entry.contentType },
      };
    },
    async put(
      key: string,
      value: ArrayBuffer,
      options?: {
        onlyIf?: { etagMatches?: string; etagDoesNotMatch?: string };
        httpMetadata?: { contentType?: string };
      },
    ) {
      const existing = store.get(key) ?? null;
      if (options?.onlyIf?.etagDoesNotMatch === '*' && existing !== null) return null;
      if (
        options?.onlyIf?.etagMatches &&
        (!existing || existing.etag.replace(/"/g, '') !== options.onlyIf.etagMatches.replace(/"/g, ''))
      ) {
        return null;
      }
      const etag = `"etag-${seq++}"`;
      store.set(key, {
        bytes: new Uint8Array(value),
        etag,
        contentType: options?.httpMetadata?.contentType ?? 'application/octet-stream',
      });
      return { httpEtag: etag };
    },
    async list(opts?: { prefix?: string }) {
      const prefix = opts?.prefix ?? '';
      const objects = Array.from(store.keys())
        .filter((k) => k.startsWith(prefix))
        .map((key) => ({ key }));
      return { objects, truncated: false, cursor: undefined };
    },
  };
}

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
  };
}

const noopMedia: SyncMediaAdapter = {
  async get() {
    return null;
  },
  async putAtPath() {},
  async exists() {
    return false;
  },
};

describe('Audit C — End-to-End 4D Lifecycle & Secret Hygiene', () => {
  beforeEach(() => {
    activeDb = createInitializedDb();
  });

  it('completes create world -> map/pin/stroke -> fork branch -> drop-in play -> canon proposal -> encrypted sync push/pull', async () => {
    // 1. Create world & Main Canon branch
    const { world, mainBranch } = await createWorld({
      name: 'Aurelia',
      tagline: 'Shattered Sky Isles',
      worldSpine: 'Floating archipelagos bound by wind-guilds.',
    });

    // 2. Create entities, era, event, map, pin, and stroke on Main Canon
    const hero = await createEntity({
      worldId: world.id,
      branchId: mainBranch.id,
      entityType: 'character',
      name: 'Captain Lyra',
      summary: 'Airship navigator of the Spire.',
      status: 'canon',
    });
    const haven = await createEntity({
      worldId: world.id,
      branchId: mainBranch.id,
      entityType: 'location',
      name: 'Skyhaven',
      summary: 'Cliffside port.',
      status: 'canon',
    });

    const era = await createEra({
      worldId: world.id,
      branchId: mainBranch.id,
      name: 'Age of Sails',
      startOrder: 0,
      endOrder: 500,
    });
    await createEvent({
      worldId: world.id,
      branchId: mainBranch.id,
      eraId: era.id,
      title: 'Founding of Skyhaven',
      sortOrder: 50,
      summary: 'First dock anchored.',
      participantEntityIds: [hero.id],
    });

    const map = await createMap({
      worldId: world.id,
      title: 'Aurelia Chart',
      width: 1600,
      height: 1000,
    });
    const layers = await listMapLayers(map.id);
    const pinsLayer = layers.find((l) => l.kind === 'pins')!;
    const routesLayer = layers.find((l) => l.kind === 'routes')!;

    const pin = await createMapPin({
      mapId: map.id,
      layerId: pinsLayer.id,
      branchId: mainBranch.id,
      entityId: haven.id,
      xNorm: 0.4,
      yNorm: 0.6,
      label: 'Skyhaven Dock',
      validFromOrder: 0,
      validToOrder: 500,
    });
    await createMapStroke({
      mapId: map.id,
      layerId: routesLayer.id,
      branchId: mainBranch.id,
      tool: 'polyline',
      points: [
        { x: 0.2, y: 0.2 },
        { x: 0.4, y: 0.6 },
      ],
      label: 'Trade Route',
      validFromOrder: 0,
      validToOrder: 500,
    });

    // 3. Fork branch at dateOrder 100 and edit Lyra only in the fork
    const altBranch = await forkBranch({
      worldId: world.id,
      parentBranchId: mainBranch.id,
      name: 'Storm Timeline',
      forkDateOrder: 100,
    });
    await updateEntity(
      hero.id,
      {
        summary: 'Rebel captain in the Storm Timeline.',
      },
      altBranch.id,
    );

    // Main Canon remains untouched
    const canonEntities = await listEntities(world.id, mainBranch.id);
    expect(canonEntities.find((e) => e.id === hero.id)?.summary).toBe(
      'Airship navigator of the Spire.',
    );

    // 4. Drop-In Slicer -> Play Session -> Living Memory -> Apply Canon Proposal
    const dropIn = await assembleDropInContext({
      worldId: world.id,
      branchId: altBranch.id,
      anchorMapId: map.id,
      anchorPinId: pin.id,
      anchorDateOrder: 120,
      castEntityIds: [hero.id],
      personaEntityId: null,
    });
    expect(dropIn.anchorLocation?.name).toBe('Skyhaven');
    expect(dropIn.cast[0]?.summary).toBe('Rebel captain in the Storm Timeline.');

    const session = await createPlaySession({
      worldId: world.id,
      branchId: altBranch.id,
      title: 'Storm over Skyhaven',
      anchorMapId: map.id,
      anchorPinId: pin.id,
      anchorDateOrder: 120,
      castEntityIds: [hero.id],
    });
    const msg = await appendPlayMessage({
      sessionId: session.id,
      role: 'assistant',
      speakerEntityId: hero.id,
      content: 'Captain Lyra spots the Iron Fleet.',
    });
    await saveLivingMemoryState({
      sessionId: session.id,
      coveredThroughMessageId: msg.id,
      state: {
        version: 2,
        scope: { branchId: altBranch.id, anchorDateOrder: 120 },
        now: 'Iron Fleet spotted off Skyhaven.',
        canon: ['Lyra leads the rebellion.'],
        episodes: [],
        openThreads: ['Evade patrol'],
        characterNotes: {},
      },
    });

    const existingEntities = await listEntities(world.id, altBranch.id);
    const existingRelationships = await listRelationships(world.id, altBranch.id);
    const applied = await applyPlayProposals({
      worldId: world.id,
      branchId: altBranch.id,
      sessionId: session.id,
      existingEntities,
      existingRelationships,
      items: [
        {
          id: 'p1',
          proposalKind: 'create_entity',
          title: 'Create Iron Fleet',
          summary: 'Armada policing the sky lanes.',
          entityPayload: {
            entityType: 'faction',
            name: 'Iron Fleet',
            status: 'draft',
            summary: 'Armada policing the sky lanes.',
            body: '',
            fields: {},
            tags: [],
            aliases: [],
          },
          status: 'accepted',
        },
        {
          id: 'p2',
          proposalKind: 'create_relationship',
          title: 'Lyra opposes Skyhaven',
          summary: 'Hostile standoff',
          relationshipPayload: {
            sourceName: 'Captain Lyra',
            targetName: 'Skyhaven',
            category: 'diplomacy',
            label: 'Blockade',
            sourceToTargetScore: -60,
            targetToSourceScore: -40,
            notes: '',
          },
          status: 'accepted',
        },
      ],
    });
    expect(applied.appliedCount).toBe(2);

    // 5. Encrypted Push from Device A -> Pull onto fresh Device B
    const bucket = createMemoryR2Bucket();
    const env = { BUCKET: bucket, SYNC_TOKEN: 'audit-c-token' };
    const workerFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      return syncWorker.fetch(new Request(url, init), env);
    };

    let deviceASettings: SyncSettings = {
      ...DEFAULT_SYNC_SETTINGS,
      workerUrl: 'https://sync.example.workers.dev',
      encryptionEnabled: true,
    };
    const clientA = new SyncClient({
      db: createAdapterFor(() => activeDb),
      media: noopMedia,
      fetchImpl: workerFetch,
      getSettings: () => deviceASettings,
      saveSettings: (next) => {
        deviceASettings = next;
        return next;
      },
      getToken: () => 'audit-c-token',
      getPassphrase: () => 'correct-horse-battery-staple',
    });
    const pushRes = await clientA.push();
    expect(pushRes.status).toBe('pushed');

    // Fresh Device B
    activeDb = createInitializedDb();
    let deviceBSettings: SyncSettings = {
      ...DEFAULT_SYNC_SETTINGS,
      workerUrl: 'https://sync.example.workers.dev',
      encryptionEnabled: true,
    };
    const clientB = new SyncClient({
      db: createAdapterFor(() => activeDb),
      media: noopMedia,
      fetchImpl: workerFetch,
      getSettings: () => deviceBSettings,
      saveSettings: (next) => {
        deviceBSettings = next;
        return next;
      },
      getToken: () => 'audit-c-token',
      getPassphrase: () => 'correct-horse-battery-staple',
    });
    const pullRes = await clientB.pull();
    expect(pullRes.status).toBe('pulled');

    // Verify full 4D state restored on Device B
    const worldsB = await listWorlds();
    expect(worldsB).toHaveLength(1);
    expect(worldsB[0]?.name).toBe('Aurelia');

    const altEntitiesB = await listEntities(world.id, altBranch.id);
    expect(
      altEntitiesB.find((e) => (e.overridesEntityId ?? e.id) === hero.id)?.summary,
    ).toBe('Rebel captain in the Storm Timeline.');
    expect(altEntitiesB.some((e) => e.name === 'Iron Fleet')).toBe(true);

    const ftsHits = await searchEntitiesFts(world.id, altBranch.id, 'Armada');
    expect(ftsHits.some((e) => e.name === 'Iron Fleet')).toBe(true);

    expect(await listMapPins(map.id, mainBranch.id)).toHaveLength(1);
    expect(await listMapStrokes(map.id, mainBranch.id)).toHaveLength(1);
    expect(await listEvents(world.id, altBranch.id)).toHaveLength(1);
    expect(await listRelationships(world.id, altBranch.id)).toHaveLength(1);

    const sessionsB = await listPlaySessions(world.id, altBranch.id);
    expect(sessionsB).toHaveLength(1);
    const msgsB = await listPlayMessages(sessionsB[0]!.id);
    expect(msgsB).toHaveLength(1);
  });

  it('keeps localStorage secrets, sync credentials, and theme/font sizes out of SQLite and exported ledgers', async () => {
    const storage = createMemoryStorage();
    setNanoGptApiKey('sk-nano-secret-123', storage);
    setSyncToken('sync-secret-456', storage);
    setSyncPassphrase('passphrase-secret-789', storage);
    saveThemeSettings(
      { ...DEFAULT_THEME_SETTINGS, skin: 'ink', mode: 'dark', uiScale: 1.15, readingFontSize: 20 },
      storage,
    );

    // Confirm none of those writes touched SQLite app_kv
    const kvRows = activeDb.prepare('SELECT key, value FROM app_kv;').all() as Array<{
      key: string;
      value: string;
    }>;
    expect(kvRows).toHaveLength(0);

    // Even if someone manually inserts excluded keys into app_kv, exportWorldLedger excludes them
    const now = Date.now();
    activeDb
      .prepare('INSERT INTO app_kv (key, value, updated_at) VALUES (?, ?, ?);')
      .run('ww_secret_nanogpt_api_key', 'leak-test', now);
    activeDb
      .prepare('INSERT INTO app_kv (key, value, updated_at) VALUES (?, ?, ?);')
      .run('ww_theme_settings', '{"uiScale":1.15,"readingFontSize":20}', now);
    activeDb
      .prepare('INSERT INTO app_kv (key, value, updated_at) VALUES (?, ?, ?);')
      .run('notebook_draft', 'Keep this safe note.', now);

    const ledger = await exportWorldLedger(createAdapterFor(() => activeDb));
    const exportedKeys = ledger.tables.app_kv.map((r) => r['key']);
    expect(exportedKeys).toEqual(['notebook_draft']);
  });
});
