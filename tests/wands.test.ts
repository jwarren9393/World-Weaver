import { describe, expect, it } from 'vitest';
import { buildWandMessages, parseWandResponseToProposals } from '../src/modules/wands';

describe('Universal AI Wand', () => {
  it('builds structured prompts with world spine for create/edit/base_on', () => {
    const msgs = buildWandMessages({
      mode: 'create',
      worldName: 'Aethelgard',
      worldSpine: 'Magic costs memory.',
      genreTone: 'Melancholy fantasy',
      branchName: 'What if the Guild Fell?',
      branchSummary: 'The Iron Guild collapsed in 310.',
      targetEntityType: 'character',
      targetFieldKeys: ['appearance', 'personality'],
      instruction: 'Create a memory-broker.',
    });

    expect(msgs).toHaveLength(2);
    expect(msgs[0]?.content).toContain('Magic costs memory.');
    expect(msgs[0]?.content).toContain('What if the Guild Fell?');
    expect(msgs[1]?.content).toContain('Create a memory-broker.');
  });

  it('parses fenced JSON responses into ProposalItems', () => {
    const raw = `\`\`\`json
    {
      "name": "Mireille",
      "summary": "Broker of bottled recollections.",
      "body": "Operates out of [[The Glass Quay]].",
      "fields": { "appearance": "Silver spectacles" },
      "tags": ["broker", "memory"],
      "aliases": ["The Collector"]
    }
    \`\`\``;

    const proposals = parseWandResponseToProposals(raw, {
      mode: 'create',
      targetEntityType: 'character',
      sourceEntity: null,
    });

    expect(proposals).toHaveLength(1);
    expect(proposals[0]?.status).toBe('pending');
    expect(proposals[0]?.entityPayload?.name).toBe('Mireille');
    expect(proposals[0]?.entityPayload?.fields['appearance']).toBe('Silver spectacles');
    expect(proposals[0]?.entityPayload?.aliases).toEqual(['The Collector']);
  });
});
