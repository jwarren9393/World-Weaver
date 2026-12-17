import type { ProposalKind, ProposalStatus } from '../../shared';

export interface LivingMemoryEpisode {
  id: string;
  title: string;
  summary: string;
  messageRange: [number, number];
}

export interface LivingMemoryState {
  version: 2;
  scope: {
    branchId: string;
    anchorDateOrder: number | null;
  };
  coveredThroughSortOrder?: number;
  now: string;
  canon: string[];
  episodes: LivingMemoryEpisode[];
  openThreads: string[];
  characterNotes: Record<string, string>;
}

export interface LivingMemoryRecord {
  id: string;
  sessionId: string;
  coveredThroughMessageId: string | null;
  state: LivingMemoryState;
  updatedAt: number;
}

export interface CanonProposalRecord {
  id: string;
  worldId: string;
  branchId: string;
  sessionId: string | null;
  proposalKind: ProposalKind | string;
  targetRef: Record<string, unknown>;
  payload: Record<string, unknown>;
  summary: string;
  status: ProposalStatus;
  createdAt: number;
  resolvedAt: number | null;
}

export interface FoldableMessage {
  id: string;
  role: 'system' | 'user' | 'assistant' | 'narrator' | 'director';
  speakerName?: string | null;
  content: string;
  sortOrder: number;
}
