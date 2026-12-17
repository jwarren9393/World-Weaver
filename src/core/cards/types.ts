export interface CharacterCardV2Data {
  name: string;
  description: string;
  personality: string;
  scenario: string;
  first_mes: string;
  mes_example: string;
  creator_notes: string;
  system_prompt: string;
  post_history_instructions: string;
  alternate_greetings: string[];
  tags: string[];
  creator: string;
  character_version: string;
  extensions: Record<string, unknown>;
}

export interface CharacterCardV2 {
  spec: 'chara_card_v2';
  spec_version: '2.0';
  data: CharacterCardV2Data;
}

export interface CardImportResult {
  card: CharacterCardV2;
  entityType: 'character' | 'persona';
  imageBlob: Blob | null;
}

export interface CardExportSource {
  name: string;
  entityType: 'character' | 'persona';
  summary: string;
  body: string;
  fields: Record<string, string>;
  tags: string[];
}
