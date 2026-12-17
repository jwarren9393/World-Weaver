import type { EntityRecord, EntityType } from './types';

export interface FieldTemplate {
  key: string;
  label: string;
  placeholder: string;
  visual?: boolean;
}

export const ENTITY_TYPE_LABELS: Record<EntityType, string> = {
  character: 'Character',
  persona: 'Player Persona',
  location: 'Location',
  faction: 'Faction',
  item: 'Item / Relic',
  species: 'Species',
  religion: 'Religion / Creed',
  concept: 'Concept / Lore',
  stub: 'Stub',
};

export const ENTITY_FIELD_TEMPLATES: Record<EntityType, readonly FieldTemplate[]> = {
  character: [
    { key: 'appearance', label: 'Appearance', placeholder: 'Build, eyes, attire, scars…', visual: true },
    { key: 'personality', label: 'Personality', placeholder: 'Temperament, virtues, flaws…' },
    { key: 'goals', label: 'Goals & Motivations', placeholder: 'What drives them forward…' },
    { key: 'voice', label: 'Voice & Speech', placeholder: 'Cadence, catchphrases, mannerisms…' },
    { key: 'backstory', label: 'Backstory', placeholder: 'Key turning points…' },
    { key: 'visual_prompt', label: 'Visual Prompt Notes', placeholder: 'Extra art cues (lighting, framing)…', visual: true },
  ],
  persona: [
    { key: 'appearance', label: 'Appearance', placeholder: 'How others see you…', visual: true },
    { key: 'mannerisms', label: 'Mannerisms', placeholder: 'Habits, posture, tone…' },
    { key: 'background', label: 'Background', placeholder: 'Origins and ties to the world…' },
    { key: 'visual_prompt', label: 'Visual Prompt Notes', placeholder: 'Extra art cues…', visual: true },
  ],
  location: [
    { key: 'atmosphere', label: 'Atmosphere & Mood', placeholder: 'Sights, sounds, scents…', visual: true },
    { key: 'architecture', label: 'Architecture & Layout', placeholder: 'Materials, skyline, landmarks…', visual: true },
    { key: 'climate', label: 'Climate & Terrain', placeholder: 'Weather, geography…' },
    { key: 'landmarks', label: 'Notable Landmarks', placeholder: 'Taverns, ruins, gates…' },
    { key: 'visual_prompt', label: 'Visual Prompt Notes', placeholder: 'Extra art cues…', visual: true },
  ],
  faction: [
    { key: 'ideology', label: 'Ideology & Creed', placeholder: 'Core beliefs and aims…' },
    { key: 'leadership', label: 'Leadership & Structure', placeholder: 'Who rules and how…' },
    { key: 'territory', label: 'Territory & Strongholds', placeholder: 'Where they hold sway…' },
    { key: 'symbols', label: 'Symbols & Colors', placeholder: 'Banners, crests, uniforms…', visual: true },
    { key: 'visual_prompt', label: 'Visual Prompt Notes', placeholder: 'Extra art cues…', visual: true },
  ],
  item: [
    { key: 'appearance', label: 'Appearance', placeholder: 'Materials, engravings, glow…', visual: true },
    { key: 'origin', label: 'Origin & Maker', placeholder: 'Who forged or discovered it…' },
    { key: 'properties', label: 'Properties & Lore', placeholder: 'Powers, curse, significance…' },
    { key: 'visual_prompt', label: 'Visual Prompt Notes', placeholder: 'Extra art cues…', visual: true },
  ],
  species: [
    { key: 'anatomy', label: 'Anatomy & Traits', placeholder: 'Physical form, senses…', visual: true },
    { key: 'habitat', label: 'Native Habitat', placeholder: 'Where they thrive…', visual: true },
    { key: 'culture', label: 'Culture & Society', placeholder: 'Traditions, kinship…' },
    { key: 'lifespan', label: 'Lifespan & Cycle', placeholder: 'Aging, stages…' },
    { key: 'visual_prompt', label: 'Visual Prompt Notes', placeholder: 'Extra art cues…', visual: true },
  ],
  religion: [
    { key: 'deities', label: 'Deities / Revered Figures', placeholder: 'Who or what is worshipped…' },
    { key: 'tenets', label: 'Core Tenets', placeholder: 'Commandments, taboos…' },
    { key: 'rituals', label: 'Rituals & Festivals', placeholder: 'Prayers, rites, seasons…', visual: true },
    { key: 'symbols', label: 'Sacred Symbols', placeholder: 'Iconography, vestments…', visual: true },
    { key: 'visual_prompt', label: 'Visual Prompt Notes', placeholder: 'Extra art cues…', visual: true },
  ],
  concept: [
    { key: 'overview', label: 'Overview', placeholder: 'Core definition…' },
    { key: 'rules', label: 'Laws & Mechanics', placeholder: 'How it works in the world…' },
    { key: 'implications', label: 'Cultural Implications', placeholder: 'How people react to it…' },
    { key: 'visual_prompt', label: 'Visual Prompt Notes', placeholder: 'Symbolic imagery if illustrated…', visual: true },
  ],
  stub: [
    { key: 'notes', label: 'Quick Notes', placeholder: 'Rough ideas to flesh out later…' },
  ],
};

export function assembleEntityImagePrompt(
  worldArtStylePrompt: string,
  entity: Pick<EntityRecord, 'name' | 'entityType' | 'summary' | 'fields'>,
): string {
  const templates = ENTITY_FIELD_TEMPLATES[entity.entityType] ?? [];
  const visualParts = templates
    .filter((t) => t.visual)
    .map((t) => entity.fields[t.key]?.trim())
    .filter((v): v is string => Boolean(v));

  const subjectLine = `${ENTITY_TYPE_LABELS[entity.entityType]}: ${entity.name}`;
  const parts = [
    worldArtStylePrompt.trim(),
    subjectLine,
    entity.summary.trim(),
    ...visualParts,
  ].filter(Boolean);

  return parts.join('. ');
}
