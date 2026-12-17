import { describe, expect, it } from 'vitest';
import {
  assembleEntityImagePrompt,
  buildFtsPrefixQuery,
  extractWikiLinkTargets,
  parseWikiLinks,
} from '../src/modules/entities';

describe('WikiLinks, FTS5 Query & Art Prompt Assembly', () => {
  it('parses [[Target]] and [[Target|Display]] wikilinks cleanly', () => {
    const segments = parseWikiLinks(
      'Met [[Lyra Vance|Lyra]] at [[Ironhold]] near [[Lyra Vance]].',
    );
    expect(segments).toEqual([
      { type: 'text', value: 'Met ' },
      { type: 'link', target: 'Lyra Vance', display: 'Lyra' },
      { type: 'text', value: ' at ' },
      { type: 'link', target: 'Ironhold', display: 'Ironhold' },
      { type: 'text', value: ' near ' },
      { type: 'link', target: 'Lyra Vance', display: 'Lyra Vance' },
      { type: 'text', value: '.' },
    ]);

    expect(extractWikiLinkTargets('[[Lyra Vance|Lyra]] and [[Ironhold]] and [[lyra vance]]')).toEqual([
      'Lyra Vance',
      'Ironhold',
    ]);
  });

  it('builds safe FTS5 prefix queries', () => {
    expect(buildFtsPrefixQuery('iron "synod"')).toBe('"iron"* "synod"*');
    expect(buildFtsPrefixQuery('   ')).toBe('');
  });

  it('assembles entity image prompts from world art style and visual fields', () => {
    const prompt = assembleEntityImagePrompt('Painterly oil bookplate, warm candlelight', {
      name: 'Kaelen',
      entityType: 'character',
      summary: 'A scarred lantern-bearer',
      fields: {
        appearance: 'Weathered coat, brass lantern',
        personality: 'Secretive', // non-visual, should not be included
        visual_prompt: 'dramatic rim lighting',
      },
    });

    expect(prompt).toContain('Painterly oil bookplate, warm candlelight');
    expect(prompt).toContain('Character: Kaelen');
    expect(prompt).toContain('Weathered coat, brass lantern');
    expect(prompt).toContain('dramatic rim lighting');
    expect(prompt).not.toContain('Secretive');
  });
});
