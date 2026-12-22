import { MIGRATION_V1_SQL, MIGRATION_V2_SQL, SCHEMA_VERSION } from './schema';

export interface Migration {
  version: number;
  name: string;
  sql: string;
}

export const MIGRATIONS: readonly Migration[] = [
  {
    version: 1,
    name: 'v1_initial_4d_world_schema',
    sql: MIGRATION_V1_SQL,
  },
  {
    version: SCHEMA_VERSION,
    name: 'v2_branch_overrides_and_soft_deletes',
    sql: MIGRATION_V2_SQL,
  },
];

export interface MigrationRunner {
  exec(sql: string): void;
  queryCurrentVersion(): number;
  recordVersion(version: number, name: string, appliedAt: number): void;
}

export function applyMigrations(runner: MigrationRunner): number {
  runner.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at INTEGER NOT NULL
    );
  `);

  let currentVersion = runner.queryCurrentVersion();

  if (currentVersion > SCHEMA_VERSION) {
    throw new Error(
      `Database schema version (${currentVersion}) is newer than this app supports (${SCHEMA_VERSION}). Update or reload World Weaver before opening this database.`,
    );
  }

  for (const migration of MIGRATIONS) {
    if (migration.version <= currentVersion) {
      continue;
    }

    runner.exec('BEGIN;');
    try {
      runner.exec(migration.sql);
      runner.recordVersion(migration.version, migration.name, Date.now());
      runner.exec('COMMIT;');
      currentVersion = migration.version;
    } catch (error) {
      try {
        runner.exec('ROLLBACK;');
      } catch {
        // Ignore rollback failure
      }
      throw error;
    }
  }

  return currentVersion;
}
