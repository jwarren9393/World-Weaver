import { describe, expect, it } from 'vitest';
import {
  decryptLedger,
  encryptLedger,
  isEncryptedEnvelope,
  LEDGER_FORMAT,
  LEDGER_VERSION,
  SyncError,
  type SyncTableName,
  type WorldLedgerV1,
} from '../src/core/sync';

function makeEmptyLedger(): WorldLedgerV1 {
  const tables: Record<SyncTableName, []> = {
    app_kv: [],
    worlds: [],
    timeline_branches: [],
    media_assets: [],
    entities: [],
    eras: [],
    maps: [],
    map_layers: [],
    map_pins: [],
    map_strokes: [],
    events: [],
    entity_perspectives: [],
    relationships: [],
    play_sessions: [],
    play_messages: [],
    living_memory_states: [],
    canon_proposals: [],
  };
  return {
    format: LEDGER_FORMAT,
    version: LEDGER_VERSION,
    schemaVersion: 2,
    exportedAt: 1_700_000_000_000,
    tables,
  };
}

describe('sync AES-256-GCM ledger encryption', () => {
  it('encrypts and decrypts a ledger round-trip', async () => {
    const ledger = makeEmptyLedger();
    ledger.tables.worlds = [
      {
        id: 'w1',
        name: 'Highbridge',
        tagline: 'Salt & Lanterns',
        genre_tone: 'Low fantasy',
        world_spine: 'A coastal city.',
        art_style_prompt: 'Ink wash',
        calendar_json: '{}',
        default_skin: 'parchment',
        created_at: 100,
        updated_at: 100,
      },
    ];

    const envelope = await encryptLedger(ledger, 'lantern-secret-pass');
    expect(isEncryptedEnvelope(envelope)).toBe(true);
    expect(JSON.stringify(envelope)).not.toContain('Highbridge');

    const decrypted = await decryptLedger(envelope, 'lantern-secret-pass');
    expect(decrypted).toEqual(ledger);
  });

  it('rejects empty passphrases with PASSPHRASE_REQUIRED', async () => {
    const ledger = makeEmptyLedger();
    await expect(encryptLedger(ledger, '')).rejects.toMatchObject({
      name: 'SyncError',
      code: 'PASSPHRASE_REQUIRED',
    });

    const envelope = await encryptLedger(ledger, 'real-pass');
    await expect(decryptLedger(envelope, '')).rejects.toMatchObject({
      name: 'SyncError',
      code: 'PASSPHRASE_REQUIRED',
    });
  });

  it('rejects wrong passphrases and tampered ciphertexts with DECRYPT_FAILED', async () => {
    const ledger = makeEmptyLedger();
    const envelope = await encryptLedger(ledger, 'correct-horse');

    await expect(decryptLedger(envelope, 'wrong-horse')).rejects.toBeInstanceOf(SyncError);
    await expect(decryptLedger(envelope, 'wrong-horse')).rejects.toMatchObject({
      code: 'DECRYPT_FAILED',
    });

    const tampered = {
      ...envelope,
      ciphertext: envelope.ciphertext.slice(0, -4) + 'AAAA',
    };
    await expect(decryptLedger(tampered, 'correct-horse')).rejects.toMatchObject({
      code: 'DECRYPT_FAILED',
    });
  });

  it('handles large payloads (~200 KB) without base64 stack overflow', async () => {
    const ledger = makeEmptyLedger();
    ledger.tables.entities = [
      {
        id: 'e1',
        world_id: 'w1',
        branch_id: 'b1',
        overrides_entity_id: null,
        is_deleted: 0,
        entity_type: 'concept',
        name: 'Long Chronicle',
        aliases_json: '[]',
        status: 'canon',
        summary: 'Big lore',
        body: 'x'.repeat(200_000),
        fields_json: '{}',
        avatar_media_id: null,
        tags_json: '[]',
        is_player_persona: 0,
        created_at: 1,
        updated_at: 1,
      },
    ];

    const envelope = await encryptLedger(ledger, 'big-payload-pass');
    const decrypted = await decryptLedger(envelope, 'big-payload-pass');
    expect(decrypted.tables.entities[0]?.['body']).toHaveLength(200_000);
  });

  it('validates encrypted envelope shape', () => {
    expect(isEncryptedEnvelope(null)).toBe(false);
    expect(isEncryptedEnvelope(makeEmptyLedger())).toBe(false);
  });
});
