import type { MapPinRecord, MapRecord } from '../atlas';
import type { EntityRecord } from '../entities';
import type { ConfidenceLevel, PerspectiveKind } from '../knowledge';
import type { BloodlineFlag, RelationshipCategory } from '../relations';
import type { EraRecord } from '../timeline';

export interface DropInScope {
  worldId: string;
  branchId: string;
  anchorMapId: string | null;
  anchorPinId: string | null;
  anchorDateOrder: number | null;
  castEntityIds: string[];
  personaEntityId: string | null;
}

export interface PerspectiveAccessContext {
  castEntityIds: Set<string>;
  castFactionIds: Set<string>;
  castRegionIds: Set<string>;
  allowObjectiveFacts: boolean;
}

export interface IndexCard {
  id: string;
  rootId: string;
  name: string;
  entityType: EntityRecord['entityType'];
  summary: string;
}

export interface EntityDossier extends IndexCard {
  aliases: string[];
  bodyExcerpt: string;
  fields: Record<string, string>;
}

export interface ScopedPerspective {
  id: string;
  subjectEntityId: string | null;
  subjectEventId: string | null;
  subjectName: string;
  perspectiveKind: PerspectiveKind;
  holderEntityId: string | null;
  holderName: string | null;
  confidence: ConfidenceLevel;
  claimSummary: string;
  claimBody: string;
}

export interface ScopedEvent {
  id: string;
  title: string;
  dateLabel: string;
  sortOrder: number;
  track: string;
  summary: string;
  participantNames: string[];
}

export interface ScopedRelationship {
  id: string;
  sourceName: string;
  targetName: string;
  category: RelationshipCategory;
  label: string;
  sourceToTargetScore: number;
  targetToSourceScore: number;
  bloodlineFlag: BloodlineFlag | null;
  notes: string;
}

export interface DropInContextPacket {
  scope: DropInScope;
  worldName: string;
  genreTone: string;
  worldSpine: string;
  branchName: string;
  branchSummary: string;
  activeEra: EraRecord | null;
  anchorMap: MapRecord | null;
  anchorPin: MapPinRecord | null;
  anchorLocation: EntityDossier | null;
  nearbyPins: MapPinRecord[];
  persona: EntityDossier | null;
  cast: EntityDossier[];
  neighborhoodCards: IndexCard[];
  recentEvents: ScopedEvent[];
  activeRelationships: ScopedRelationship[];
  perspectives: ScopedPerspective[];
  librarianCards: EntityDossier[];
  excludedCounts: {
    futureEvents: number;
    futurePins: number;
    futureRelationships: number;
    hiddenPerspectives: number;
  };
}
