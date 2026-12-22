import { describe, expect, it } from 'vitest';
import {
  exportEntityAsCardJson,
  exportEntityAsCardPng,
  importCardFile,
  parseCardJson,
} from '../src/core/cards';
import { embedPngTextChunk, extractPngTextChunk } from '../src/core/cards/pngChunks';

describe('SillyTavern / Anima Cards', () => {
  it('parses v2 and legacy v1 JSON cards and detects persona tags', () => {
    const v1 = JSON.stringify({
      name: 'Lyra Vance',
      description: 'A quiet cartographer.',
      personality: 'Curious and cautious',
      tags: ['persona', 'explorer'],
    });

    const res = parseCardJson(v1);
    expect(res.entityType).toBe('persona');
    expect(res.card.spec).toBe('chara_card_v2');
    expect(res.card.data.name).toBe('Lyra Vance');
    expect(res.card.data.personality).toBe('Curious and cautious');
  });

  it('round-trips character card JSON and PNG tEXt chara chunk with UTF-8', async () => {
    const source = {
      name: 'Soren — The Ashwarden',
      entityType: 'character' as const,
      summary: 'Guardian of the Cinder Gate.',
      body: 'Keeps watch over [[The Shattered Reach]].',
      fields: {
        personality: 'Stoic, dry humor',
        backstory: 'Survived the Winter of Glass.',
        voice: 'Measured and low.',
      },
      tags: ['warden', 'ash'],
    };

    const jsonText = exportEntityAsCardJson(source);
    const parsedJson = parseCardJson(jsonText);
    expect(parsedJson.entityType).toBe('character');
    expect(parsedJson.card.data.name).toBe('Soren — The Ashwarden');

    const pngBlob = exportEntityAsCardPng(source);
    const imported = await importCardFile(pngBlob);
    expect(imported.entityType).toBe('character');
    expect(imported.card.data.name).toBe('Soren — The Ashwarden');
    expect(imported.card.data.personality).toBe('Stoic, dry humor');
    expect(imported.imageBlob).not.toBeNull();
  });

  it('imports chara_card_v3 JSON, prefers ccv3 PNG chunk, and strips stale ccv3 on export (F-23)', async () => {
    const v3Json = JSON.stringify({
      spec: 'chara_card_v3',
      spec_version: '3.0',
      data: {
        name: 'V3 Heroine',
        description: 'Imported from V3 spec.',
        personality: 'Bold',
        tags: ['hero'],
      },
    });
    const parsedV3 = parseCardJson(v3Json);
    expect(parsedV3.card.data.name).toBe('V3 Heroine');
    expect(parsedV3.card.data.description).toBe('Imported from V3 spec.');

    // Build a PNG containing both stale `chara` and newer `ccv3`
    const v2Json = JSON.stringify({
      spec: 'chara_card_v2',
      spec_version: '2.0',
      data: { name: 'Old V2 Name', description: 'Stale v2' },
    });
    const withChara = embedPngTextChunk(null, 'chara', btoa(v2Json));
    const dualPng = embedPngTextChunk(withChara, 'ccv3', btoa(v3Json));

    // Import should prefer ccv3
    const importedDual = await importCardFile(new Blob([new Uint8Array(dualPng)], { type: 'image/png' }));
    expect(importedDual.card.data.name).toBe('V3 Heroine');

    // Re-exporting must strip stale ccv3 chunk so edited name is authoritative
    const reExportedBlob = exportEntityAsCardPng(
      {
        name: 'Edited V3 Heroine',
        entityType: 'character',
        summary: 'Updated bio',
        body: '',
        fields: {},
        tags: ['hero'],
      },
      dualPng,
    );
    const reExportedBytes = new Uint8Array(await reExportedBlob.arrayBuffer());
    expect(extractPngTextChunk(reExportedBytes, 'ccv3')).toBeNull();

    const reImported = await importCardFile(reExportedBlob);
    expect(reImported.card.data.name).toBe('Edited V3 Heroine');
  });
});
