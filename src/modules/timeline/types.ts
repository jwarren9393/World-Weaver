export interface EraRecord {
  id: string;
  worldId: string;
  branchId: string;
  overridesEraId: string | null;
  isDeleted: boolean;
  name: string;
  startOrder: number;
  endOrder: number | null;
  color: string;
  summary: string;
}

export interface CreateEraInput {
  worldId: string;
  branchId: string;
  name: string;
  startOrder: number;
  endOrder?: number | null;
  color?: string;
  summary?: string;
}

export interface UpdateEraInput {
  name?: string;
  startOrder?: number;
  endOrder?: number | null;
  color?: string;
  summary?: string;
}

export interface EventRecord {
  id: string;
  worldId: string;
  branchId: string;
  overridesEventId: string | null;
  isDeleted: boolean;
  eraId: string | null;
  track: string;
  title: string;
  dateLabel: string;
  sortOrder: number;
  endSortOrder: number | null;
  mapId: string | null;
  xNorm: number | null;
  yNorm: number | null;
  summary: string;
  body: string;
  participantEntityIds: string[];
}

export interface CreateEventInput {
  worldId: string;
  branchId: string;
  eraId?: string | null;
  track?: string;
  title: string;
  dateLabel?: string;
  sortOrder: number;
  endSortOrder?: number | null;
  mapId?: string | null;
  xNorm?: number | null;
  yNorm?: number | null;
  summary?: string;
  body?: string;
  participantEntityIds?: string[];
}

export interface UpdateEventInput {
  eraId?: string | null;
  track?: string;
  title?: string;
  dateLabel?: string;
  sortOrder?: number;
  endSortOrder?: number | null;
  mapId?: string | null;
  xNorm?: number | null;
  yNorm?: number | null;
  summary?: string;
  body?: string;
  participantEntityIds?: string[];
}

export interface ForkBranchInput {
  worldId: string;
  parentBranchId: string;
  name: string;
  forkDateOrder: number;
  summary?: string;
}

export type BranchDiffKind = 'added' | 'modified' | 'deleted';

export type BranchDiffDomain =
  | 'entity'
  | 'era'
  | 'event'
  | 'pin'
  | 'stroke'
  | 'relationship'
  | 'perspective';

export interface BranchDiffItem {
  id: string;
  domain: BranchDiffDomain;
  kind: BranchDiffKind;
  label: string;
  targetId: string | null;
}

export interface BranchDiffSummary {
  sourceBranchId: string;
  targetBranchId: string;
  items: BranchDiffItem[];
  counts: {
    added: number;
    modified: number;
    deleted: number;
    total: number;
  };
}

export const DEFAULT_EVENT_TRACKS = [
  'main',
  'politics',
  'war',
  'magic',
  'culture',
] as const;

export const ERA_COLORS = [
  '#8c6239',
  '#2b5b84',
  '#2d6a4f',
  '#9e2a2b',
  '#6d4c7d',
  '#b5832d',
] as const;
