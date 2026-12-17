export type EntityType =
  | 'character'
  | 'persona'
  | 'location'
  | 'faction'
  | 'item'
  | 'species'
  | 'religion'
  | 'concept'
  | 'stub';

export type EntityStatus = 'stub' | 'spark' | 'draft' | 'canon' | 'retired';

export const ENTITY_TYPES: readonly EntityType[] = [
  'character',
  'persona',
  'location',
  'faction',
  'item',
  'species',
  'religion',
  'concept',
  'stub',
];

export const ENTITY_STATUSES: readonly EntityStatus[] = [
  'stub',
  'spark',
  'draft',
  'canon',
  'retired',
];

export interface EntityRecord {
  id: string;
  worldId: string;
  branchId: string;
  overridesEntityId: string | null;
  isDeleted: boolean;
  entityType: EntityType;
  name: string;
  aliases: string[];
  status: EntityStatus;
  summary: string;
  body: string;
  fields: Record<string, string>;
  avatarMediaId: string | null;
  tags: string[];
  isPlayerPersona: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface CreateEntityInput {
  worldId: string;
  branchId: string;
  entityType: EntityType;
  name: string;
  aliases?: string[];
  status?: EntityStatus;
  summary?: string;
  body?: string;
  fields?: Record<string, string>;
  avatarMediaId?: string | null;
  tags?: string[];
  isPlayerPersona?: boolean;
}

export interface UpdateEntityInput {
  entityType?: EntityType;
  name?: string;
  aliases?: string[];
  status?: EntityStatus;
  summary?: string;
  body?: string;
  fields?: Record<string, string>;
  avatarMediaId?: string | null;
  tags?: string[];
  isPlayerPersona?: boolean;
}

export interface MediaAssetRecord {
  id: string;
  worldId: string;
  kind: 'map' | 'portrait' | 'art' | 'thumb' | 'attachment';
  mimeType: string;
  byteSize: number;
  width: number | null;
  height: number | null;
  opfsPath: string;
  thumbMediaId: string | null;
  r2Synced: boolean;
  promptUsed: string;
  createdAt: number;
}
