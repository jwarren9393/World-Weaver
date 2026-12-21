export type SettingPackId = 'neutral' | 'fantasy' | 'modern' | 'scifi';

export const SETTING_PACK_IDS: readonly SettingPackId[] = [
  'neutral',
  'fantasy',
  'modern',
  'scifi',
];

export type SettingPackSkinId = 'parchment' | 'slate' | 'ink';

export type SettingPackMapGeneratorKind = 'terrain' | 'city' | 'sector';

export type SettingPackTerrainStyleId =
  | 'parchment-ink'
  | 'biome-atlas'
  | 'bw-line-art'
  | 'topographic'
  | 'tactical-blueprint';

export type SettingPackAiMapPresetId =
  | 'world-default'
  | 'tolkien-parchment'
  | 'hand-drawn'
  | 'painted-fantasy'
  | 'bw-line-art'
  | 'medieval-political'
  | 'modern-roadmap'
  | 'realistic-terrain'
  | 'post-apocalyptic'
  | 'tactical-scifi';

export interface SettingPackLabelPresetNames {
  water: string;
  region: string;
  place: string;
}

export interface SettingPackExamples {
  worldName: string;
  genreTone: string;
  artStylePrompt: string;
  wikiEntryName: string;
  wikiTags: string;
  mapTitle: string;
  eraName: string;
  sessionTitle: string;
  wandPrompt: string;
}

export interface SettingPackConfig {
  id: SettingPackId;
  label: string;
  shortLabel: string;
  description: string;
  recommendedSkin: SettingPackSkinId;
  defaultMapGenerator: SettingPackMapGeneratorKind;
  defaultTerrainStyle: SettingPackTerrainStyleId;
  defaultAiMapPresetId: SettingPackAiMapPresetId;
  labelPresetNames: SettingPackLabelPresetNames;
  priorityStampIds: readonly string[];
  examples: SettingPackExamples;
}

export const DEFAULT_SETTING_PACK_ID: SettingPackId = 'neutral';

export function settingPackKvKey(worldId: string): string {
  return `world_setting_pack:${worldId}`;
}

export const SETTING_PACKS: Readonly<Record<SettingPackId, SettingPackConfig>> = {
  neutral: {
    id: 'neutral',
    label: 'Neutral',
    shortLabel: 'Neutral',
    description: 'Balanced, genre-agnostic defaults suitable for any world or crossover setting.',
    recommendedSkin: 'slate',
    defaultMapGenerator: 'terrain',
    defaultTerrainStyle: 'topographic',
    defaultAiMapPresetId: 'realistic-terrain',
    labelPresetNames: {
      water: 'Water',
      region: 'Region / Territory',
      place: 'City / Place',
    },
    priorityStampIds: [
      'mountain',
      'peaks',
      'forest-pine',
      'forest-deciduous',
      'town',
      'port',
      'building',
      'transit',
      'outpost',
      'compass-rose',
      'danger',
    ],
    examples: {
      worldName: 'e.g. Harborline',
      genreTone: 'e.g. Mystery, adventure, grounded drama',
      artStylePrompt:
        'e.g. Clean editorial illustration, muted natural palette, crisp linework, soft directional lighting',
      wikiEntryName: 'e.g. The Archivist, Port Mercer',
      wikiTags: 'e.g. harbor, guild, northern',
      mapTitle: 'e.g. Northern Bay',
      eraName: 'e.g. The Founding Years',
      sessionTitle: 'e.g. Arrival at the North Dock',
      wandPrompt: 'e.g. Draft a grounded scene hook introducing this location and a local rumor.',
    },
  },
  fantasy: {
    id: 'fantasy',
    label: 'Fantasy / Medieval',
    shortLabel: 'Fantasy',
    description: 'Parchment cartography, classic realm stamps, and literary fantasy prompts.',
    recommendedSkin: 'parchment',
    defaultMapGenerator: 'terrain',
    defaultTerrainStyle: 'parchment-ink',
    defaultAiMapPresetId: 'tolkien-parchment',
    labelPresetNames: {
      water: 'Ocean / Sea',
      region: 'Empire / Region',
      place: 'Settlement',
    },
    priorityStampIds: [
      'mountain',
      'peaks',
      'volcano',
      'forest-pine',
      'forest-deciduous',
      'city-walled',
      'town',
      'castle',
      'ruins',
      'port',
      'compass-rose',
      'danger',
    ],
    examples: {
      worldName: 'e.g. The Shattered Reach',
      genreTone: 'e.g. Gaslamp noir fantasy, melancholy',
      artStylePrompt:
        'e.g. Painterly oil illustration, muted copper and slate palette, dramatic candlelight, literary fantasy bookplate',
      wikiEntryName: 'e.g. The Pale Warden, Ser Kael',
      wikiTags: 'e.g. citadel, order, borderlands',
      mapTitle: 'e.g. Vale of Embers',
      eraName: 'e.g. Age of the First Crown',
      sessionTitle: 'e.g. Midnight at Port Valen',
      wandPrompt: 'e.g. Describe the old watchtower above the mist and who still keeps the beacon lit.',
    },
  },
  modern: {
    id: 'modern',
    label: 'Modern / Urban',
    shortLabel: 'Modern',
    description: 'Clean ink aesthetics, city infrastructure stamps, and contemporary wording.',
    recommendedSkin: 'ink',
    defaultMapGenerator: 'city',
    defaultTerrainStyle: 'biome-atlas',
    defaultAiMapPresetId: 'modern-roadmap',
    labelPresetNames: {
      water: 'Water / Bay',
      region: 'District / State',
      place: 'City / Landmark',
    },
    priorityStampIds: [
      'building',
      'transit',
      'airport',
      'park',
      'industrial',
      'hospital',
      'port',
      'town',
      'danger',
      'compass-rose',
      'forest-deciduous',
    ],
    examples: {
      worldName: 'e.g. New Mercer County',
      genreTone: 'e.g. Contemporary thriller, urban noir',
      artStylePrompt:
        'e.g. Cinematic editorial photography, overcast coastal city tones, crisp architectural lines, subtle film grain',
      wikiEntryName: 'e.g. Detective Mara Sato, Pier 9',
      wikiTags: 'e.g. downtown, transit, precinct',
      mapTitle: 'e.g. Metro Harbor District',
      eraName: 'e.g. Post-2010 Expansion',
      sessionTitle: 'e.g. Late Train at Central Station',
      wandPrompt: 'e.g. Outline a tense late-night meeting in an empty commuter station.',
    },
  },
  scifi: {
    id: 'scifi',
    label: 'Sci-Fi / Space',
    shortLabel: 'Sci-Fi',
    description: 'Tactical blueprint maps, orbital and outpost stamps, and sector terminology.',
    recommendedSkin: 'slate',
    defaultMapGenerator: 'sector',
    defaultTerrainStyle: 'tactical-blueprint',
    defaultAiMapPresetId: 'tactical-scifi',
    labelPresetNames: {
      water: 'Sector / Void',
      region: 'System / Zone',
      place: 'Station / Outpost',
    },
    priorityStampIds: [
      'spaceport',
      'orbital-station',
      'beacon',
      'anomaly',
      'outpost',
      'sector-ring',
      'danger',
      'industrial',
      'building',
      'transit',
      'compass-rose',
    ],
    examples: {
      worldName: 'e.g. The Kepler Drift',
      genreTone: 'e.g. Hard sci-fi frontier, quiet tension',
      artStylePrompt:
        'e.g. Clean technical concept art, deep slate and cyan lighting, orbital megastructures, crisp architectural plating',
      wikiEntryName: 'e.g. Commander Reyes, Relay K-4',
      wikiTags: 'e.g. orbital, syndicate, rimward',
      mapTitle: 'e.g. Vela Sector Chart',
      eraName: 'e.g. First Gate Era',
      sessionTitle: 'e.g. Signal Lost at Station Nine',
      wandPrompt: 'e.g. Draft a sensor log describing an unexplained beacon pulse on the edge of the sector.',
    },
  },
};

export const SETTING_PACK_LIST: readonly SettingPackConfig[] = SETTING_PACK_IDS.map(
  (id) => SETTING_PACKS[id],
);

export function isSettingPackId(raw: unknown): raw is SettingPackId {
  return (
    raw === 'neutral' || raw === 'fantasy' || raw === 'modern' || raw === 'scifi'
  );
}

export function normalizeSettingPackId(raw: unknown): SettingPackId {
  if (typeof raw === 'string') {
    const cleaned = raw.trim().toLowerCase();
    if (isSettingPackId(cleaned)) return cleaned;
  }
  return DEFAULT_SETTING_PACK_ID;
}

export function getSettingPack(id: string | null | undefined): SettingPackConfig {
  return SETTING_PACKS[normalizeSettingPackId(id)];
}

/**
 * Helper to resolve a genre-natural display label for one of the 3 Atlas label presets.
 */
export function getSettingPackLabelName(
  pack: SettingPackConfig,
  presetId: 'ocean' | 'region' | 'settlement',
): string {
  switch (presetId) {
    case 'ocean':
      return pack.labelPresetNames.water;
    case 'region':
      return pack.labelPresetNames.region;
    case 'settlement':
      return pack.labelPresetNames.place;
  }
}

/**
 * Short single-word/concise version for compact toolbar chips.
 */
export function getSettingPackShortLabelName(
  pack: SettingPackConfig,
  presetId: 'ocean' | 'region' | 'settlement',
): string {
  const full = getSettingPackLabelName(pack, presetId);
  const firstPart = full.split('/')[0]?.trim();
  return firstPart || full;
}

/**
 * Sort stamp definitions so the active Setting Pack's priority stamps appear first,
 * preserving relative order for all remaining stamps (never hiding any stamp).
 */
export function sortStampsBySettingPack<T extends { id: string }>(
  stamps: readonly T[],
  pack: SettingPackConfig,
): T[] {
  const rank = new Map<string, number>();
  pack.priorityStampIds.forEach((id, idx) => {
    if (!rank.has(id)) rank.set(id, idx);
  });
  return [...stamps].sort((a, b) => {
    const ra = rank.get(a.id) ?? Number.MAX_SAFE_INTEGER;
    const rb = rank.get(b.id) ?? Number.MAX_SAFE_INTEGER;
    return ra - rb;
  });
}
