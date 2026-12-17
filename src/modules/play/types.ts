export type PlayMessageRole = 'system' | 'user' | 'assistant' | 'narrator' | 'director';

export const SCENE_MOODS = [
  'balanced',
  'atmospheric',
  'tense',
  'intimate',
  'dramatic',
  'whimsical',
  'investigative',
] as const;

export type SceneMood = (typeof SCENE_MOODS)[number];

export const SCENE_MOOD_LABELS: Record<SceneMood, string> = {
  balanced: 'Balanced',
  atmospheric: 'Atmospheric',
  tense: 'Tense',
  intimate: 'Intimate',
  dramatic: 'Dramatic',
  whimsical: 'Whimsical',
  investigative: 'Investigative',
};

export interface PlaySessionRecord {
  id: string;
  worldId: string;
  branchId: string;
  title: string;
  anchorMapId: string | null;
  anchorPinId: string | null;
  anchorDateOrder: number | null;
  castEntityIds: string[];
  personaEntityId: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface PlaySessionMeta {
  sceneMood: SceneMood;
  openingPremise: string;
  autoFold: boolean;
  librarianEnabled: boolean;
  parentSessionId: string | null;
  forkedFromMessageId: string | null;
}

export const DEFAULT_PLAY_SESSION_META: PlaySessionMeta = {
  sceneMood: 'balanced',
  openingPremise: '',
  autoFold: true,
  librarianEnabled: true,
  parentSessionId: null,
  forkedFromMessageId: null,
};

export interface PlayMessageRecord {
  id: string;
  sessionId: string;
  role: PlayMessageRole;
  speakerEntityId: string | null;
  content: string;
  swipes: string[];
  activeSwipeIndex: number;
  sortOrder: number;
  createdAt: number;
}

export interface CreatePlaySessionInput {
  worldId: string;
  branchId: string;
  title: string;
  anchorMapId?: string | null;
  anchorPinId?: string | null;
  anchorDateOrder?: number | null;
  castEntityIds?: string[];
  personaEntityId?: string | null;
}

export interface UpdatePlaySessionInput {
  title?: string;
  anchorMapId?: string | null;
  anchorPinId?: string | null;
  anchorDateOrder?: number | null;
  castEntityIds?: string[];
  personaEntityId?: string | null;
}

export interface CreatePlayMessageInput {
  sessionId: string;
  role: PlayMessageRole;
  speakerEntityId?: string | null;
  content: string;
  sortOrder?: number;
}
