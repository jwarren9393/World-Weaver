export type WandMode = 'create' | 'edit' | 'base_on';

export interface WandEntitySnapshot {
  id: string;
  name: string;
  entityType: string;
  summary: string;
  body: string;
  fields: Record<string, string>;
  tags: string[];
  aliases: string[];
}

export interface WandGenerateParams {
  mode: WandMode;
  worldName: string;
  worldSpine: string;
  genreTone: string;
  branchName?: string;
  branchSummary?: string;
  targetEntityType: string;
  targetFieldKeys: string[];
  instruction: string;
  sourceEntity?: WandEntitySnapshot | null;
}
