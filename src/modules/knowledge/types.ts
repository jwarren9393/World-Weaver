export type PerspectiveKind = 'objective' | 'faction' | 'region' | 'character';

export type ConfidenceLevel = 'fact' | 'belief' | 'rumor' | 'propaganda' | 'secret';

export const PERSPECTIVE_KINDS: readonly PerspectiveKind[] = [
  'objective',
  'faction',
  'region',
  'character',
];

export const CONFIDENCE_LEVELS: readonly ConfidenceLevel[] = [
  'fact',
  'belief',
  'rumor',
  'propaganda',
  'secret',
];

export interface EntityPerspectiveRecord {
  id: string;
  worldId: string;
  branchId: string;
  overridesPerspectiveId: string | null;
  isDeleted: boolean;
  subjectEntityId: string | null;
  subjectEventId: string | null;
  perspectiveKind: PerspectiveKind;
  holderEntityId: string | null;
  validFromOrder: number | null;
  validToOrder: number | null;
  claimSummary: string;
  claimBody: string;
  confidence: ConfidenceLevel;
}

export interface CreatePerspectiveInput {
  worldId: string;
  branchId: string;
  subjectEntityId: string | null;
  subjectEventId?: string | null;
  perspectiveKind: PerspectiveKind;
  holderEntityId?: string | null;
  validFromOrder?: number | null;
  validToOrder?: number | null;
  claimSummary: string;
  claimBody?: string;
  confidence: ConfidenceLevel;
}

export interface UpdatePerspectiveInput {
  perspectiveKind?: PerspectiveKind;
  holderEntityId?: string | null;
  claimSummary?: string;
  claimBody?: string;
  confidence?: ConfidenceLevel;
}
