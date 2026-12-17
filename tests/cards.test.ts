import { describe, expect, it } from 'vitest';
import {
  exportEntityAsCardJson,
  exportEntityAsCardPng,
  importCardFile,
  parseCardJson,
} from '../src/core/cards';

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
});
