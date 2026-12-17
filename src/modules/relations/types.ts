export type RelationshipCategory = 'diplomacy' | 'family' | 'org' | 'personal';

export const RELATIONSHIP_CATEGORIES: readonly RelationshipCategory[] = [
  'diplomacy',
  'family',
  'org',
  'personal',
];

export type BloodlineFlag = 'bio' | 'half' | 'adopted' | 'spouse';

export const BLOODLINE_FLAGS: readonly BloodlineFlag[] = [
  'bio',
  'half',
  'adopted',
  'spouse',
];

export interface RelationshipRecord {
  id: string;
  worldId: string;
  branchId: string;
  overridesRelationshipId: string | null;
  isDeleted: boolean;
  sourceEntityId: string;
  targetEntityId: string;
  category: RelationshipCategory;
  label: string;
  sourceToTargetScore: number;
  targetToSourceScore: number;
  bloodlineFlag: BloodlineFlag | null;
  validFromOrder: number | null;
  validToOrder: number | null;
  notes: string;
}

export interface CreateRelationshipInput {
  worldId: string;
  branchId: string;
  sourceEntityId: string;
  targetEntityId: string;
  category: RelationshipCategory;
  label?: string;
  sourceToTargetScore?: number;
  targetToSourceScore?: number;
  bloodlineFlag?: BloodlineFlag | null;
  validFromOrder?: number | null;
  validToOrder?: number | null;
  notes?: string;
}

export interface UpdateRelationshipInput {
  sourceEntityId?: string;
  targetEntityId?: string;
  category?: RelationshipCategory;
  label?: string;
  sourceToTargetScore?: number;
  targetToSourceScore?: number;
  bloodlineFlag?: BloodlineFlag | null;
  validFromOrder?: number | null;
  validToOrder?: number | null;
  notes?: string;
}

export interface RelationEntitySummary {
  id: string;
  overridesEntityId: string | null;
  name: string;
  entityType: string;
  summary: string;
}

export interface RelationshipGap {
  entityA: RelationEntitySummary;
  entityB: RelationEntitySummary;
  priority: number;
}
