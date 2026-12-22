import { DatabaseSync } from 'node:sqlite';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { applyMigrations, type BatchStatement, type SqlRow, type SqlValue } from '../src/core/db';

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
          .get(key) as { value?: unknown } | undefined;
        return typeof row?.value === 'string' ? row.value : null;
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

import { isExcludedKvKey } from '../src/core/sync';
import { SKIN_PALETTES } from '../src/core/theme';
import { STAMP_DEFS, STAMP_KINDS } from '../src/modules/atlas';
import { TERRAIN_STYLES } from '../src/modules/atlas/proceduralTerrain';
import { MAP_STYLE_PRESETS } from '../src/modules/atlas/sketchRender';
import {
  createWorld,
  deleteWorld,
  getSettingPack,
  getSettingPackLabelName,
  getSettingPackShortLabelName,
  getWorldSettingPack,
  SETTING_PACK_IDS,
  SETTING_PACKS,
  settingPackKvKey,
  setWorldSettingPack,
  sortStampsBySettingPack,
  updateWorld,
} from '../src/modules/worlds';

describe('Setting Packs (Genre Presets)', () => {
  beforeEach(() => {
    memDb = new DatabaseSync(':memory:');
    applyMigrations({
      exec: (sql: string) => memDb.exec(sql),
      queryCurrentVersion: () => {
        const row = memDb
          .prepare('SELECT COALESCE(MAX(version), 0) AS v FROM schema_migrations;')
          .get() as { v: number } | undefined;
        return Number(row?.v ?? 0);
      },
      recordVersion: (version: number, name: string, appliedAt: number) => {
        memDb
          .prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?);')
          .run(version, name, appliedAt);
      },
    });
  });

  it('resolves all 3 packs with valid skins, terrain styles, AI map presets, and stamp IDs', () => {
    const validTerrainStyles = new Set(TERRAIN_STYLES.map((s) => s.id));
    const validAiPresets = new Set(MAP_STYLE_PRESETS.map((p) => p.id));
    const validStampIds = new Set<string>(STAMP_KINDS);

    expect(SETTING_PACK_IDS).toEqual(['neutral', 'fantasy', 'modern']);

    for (const id of SETTING_PACK_IDS) {
      const pack = getSettingPack(id);
      expect(pack.id).toBe(id);
      expect(pack.label.length).toBeGreaterThan(0);
      expect(pack.description.length).toBeGreaterThan(0);
      expect(pack.recommendedSkin in SKIN_PALETTES).toBe(true);
      expect(validTerrainStyles.has(pack.defaultTerrainStyle)).toBe(true);
      expect(validAiPresets.has(pack.defaultAiMapPresetId)).toBe(true);
      expect(pack.priorityStampIds.length).toBeGreaterThan(0);
      for (const stampId of pack.priorityStampIds) {
        expect(validStampIds.has(stampId)).toBe(true);
      }
      expect(getSettingPackLabelName(pack, 'ocean').length).toBeGreaterThan(0);
      expect(getSettingPackLabelName(pack, 'region').length).toBeGreaterThan(0);
      expect(getSettingPackLabelName(pack, 'settlement').length).toBeGreaterThan(0);
      expect(getSettingPackShortLabelName(pack, 'ocean').length).toBeGreaterThan(0);
      expect(pack.examples.wikiEntryName.length).toBeGreaterThan(0);
      expect(pack.examples.mapTitle.length).toBeGreaterThan(0);
      expect(pack.examples.eraName.length).toBeGreaterThan(0);
      expect(pack.examples.wandPrompt.length).toBeGreaterThan(0);
    }
  });

  it('safely falls back to neutral for unknown, empty, or legacy scifi values', () => {
    expect(getSettingPack(undefined).id).toBe('neutral');
    expect(getSettingPack(null).id).toBe('neutral');
    expect(getSettingPack('').id).toBe('neutral');
    expect(getSettingPack('steampunk').id).toBe('neutral');
    expect(getSettingPack('  SCIFI ').id).toBe('neutral');
    expect(getSettingPack('  MODERN ').id).toBe('modern');
  });

  it('round-trips world_setting_pack:<worldId> via app_kv and is not excluded from sync/backup', async () => {
    const key = settingPackKvKey('world-abc');
    expect(key).toBe('world_setting_pack:world-abc');
    expect(key.startsWith('ww_secret_')).toBe(false);
    expect(isExcludedKvKey(key)).toBe(false);

    // Defaults to neutral when missing
    expect(await getWorldSettingPack('world-abc')).toBe('neutral');

    const { world } = await createWorld({
      name: 'Kepler Drift',
      settingPack: 'neutral',
      defaultSkin: 'slate',
    });
    expect(await getWorldSettingPack(world.id)).toBe('neutral');

    // Legacy saved 'scifi' value in app_kv degrades safely to 'neutral'
    memDb
      .prepare(
        `INSERT INTO app_kv (key, value, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at;`,
      )
      .run(settingPackKvKey(world.id), 'scifi', Date.now());
    expect(await getWorldSettingPack(world.id)).toBe('neutral');

    await updateWorld(world.id, { settingPack: 'modern' });
    expect(await getWorldSettingPack(world.id)).toBe('modern');

    await setWorldSettingPack(world.id, 'fantasy');
    expect(await getWorldSettingPack(world.id)).toBe('fantasy');

    await deleteWorld(world.id);
    expect(await getWorldSettingPack(world.id)).toBe('neutral');
  });

  it('includes Fantasy and Modern stamps and sorts them first without hiding the other genre', () => {
    const modernExpected = ['building', 'transit', 'airport', 'park', 'industrial', 'hospital'];
    for (const id of modernExpected) {
      expect(STAMP_KINDS).toContain(id);
    }

    // 12 fantasy + 6 modern = 18 focused stamps
    expect(STAMP_DEFS.length).toBe(18);

    const modernSorted = sortStampsBySettingPack(STAMP_DEFS, SETTING_PACKS.modern);
    expect(modernSorted.length).toBe(18);
    expect(modernSorted.slice(0, 6).map((s) => s.id)).toEqual(modernExpected);
    expect(modernSorted.map((s) => s.id)).toContain('castle');

    const fantasySorted = sortStampsBySettingPack(STAMP_DEFS, SETTING_PACKS.fantasy);
    expect(fantasySorted.length).toBe(18);
    expect(fantasySorted[0]?.id).toBe('mountain');
    expect(fantasySorted.map((s) => s.id)).toContain('building');
  });
});
