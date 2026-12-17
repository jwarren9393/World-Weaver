import type { ChatMessagePayload } from '../../core/ai';
import { formatDropInContextForPrompt, type DropInContextPacket } from '../dropin';
import { formatLivingMemoryForPrompt, type LivingMemoryState } from '../memory';
import type { PlayMessageRecord, PlayMessageRole, SceneMood } from './types';

const MOOD_GUIDANCE: Record<SceneMood, string> = {
  balanced: 'Balanced literary pacing with vivid sensory detail and natural dialogue.',
  atmospheric: 'Slow, immersive atmosphere emphasizing setting, mood, and subtle details.',
  tense: 'Taut, high-stakes pacing with sharp observations and underlying urgency.',
  intimate: 'Close, character-driven interiority, emotional nuance, and quiet subtext.',
  dramatic: 'Heightened stakes, bold turns, and resonant theatrical confrontation.',
  whimsical: 'Light-footed, curious, and subtly wondrous tone with playful edges.',
  investigative: 'Grounded clues, careful observation, and inquisitive tension.',
};

export interface BuildPlayPromptInput {
  contextPacket: DropInContextPacket;
  livingMemory: LivingMemoryState | null;
  messages: readonly PlayMessageRecord[];
  sceneMood: SceneMood;
  openingPremise?: string;
  responseMode: 'character' | 'narrator' | 'director';
  targetSpeakerName?: string | null;
  entityNameById?: ReadonlyMap<string, string>;
  rewriteInstruction?: string;
}

export function buildPlayMessagesPayload(
  input: BuildPlayPromptInput,
): ChatMessagePayload[] {
  const worldBlock = formatDropInContextForPrompt(input.contextPacket, { maxChars: 6500 });
  const memoryBlock = input.livingMemory
    ? formatLivingMemoryForPrompt(input.livingMemory)
    : '';

  const modeInstruction =
    input.responseMode === 'narrator'
      ? 'Respond as the Narrator in vivid third-person prose describing the scene, environment, and reactions.'
      : input.responseMode === 'director'
        ? 'Respond as the Story Director with concise, actionable scene beats, pacing options, and atmospheric cues.'
        : input.targetSpeakerName
          ? `Respond in character as ${input.targetSpeakerName}, staying true to their voice, knowledge, and relationships.`
          : 'Respond in character for the active cast in this scene.';

  const systemParts = [
    `You are the Storyteller for an interactive narrative session in "${input.contextPacket.worldName}".`,
    `Strict 4D Canon Rules:
- Stay strictly within the active Branch (${input.contextPacket.branchName}) and current Timeline Date.
- Never leak future timeline events or unshared secrets not present in the context below.
- Narrative and lore only: never output RPG stats, HP, dice rolls, or game mechanics.`,
    `Scene Mood (${input.sceneMood}): ${MOOD_GUIDANCE[input.sceneMood]}`,
    `Response Role: ${modeInstruction}`,
    `World Context:\n${worldBlock}`,
  ];

  if (input.openingPremise?.trim()) {
    systemParts.push(`Scene Premise:\n${input.openingPremise.trim()}`);
  }
  if (memoryBlock.trim()) {
    systemParts.push(`Living Memory:\n${memoryBlock}`);
  }

  const chatMessages: ChatMessagePayload[] = [
    { role: 'system', content: systemParts.join('\n\n') },
  ];

  const maxRecent = memoryBlock.trim() ? 14 : 20;
  const recent = input.messages
    .filter((m) => m.role !== 'system')
    .slice(-maxRecent);

  const mapRole = (role: PlayMessageRole): 'user' | 'assistant' =>
    role === 'user' ? 'user' : 'assistant';

  for (const msg of recent) {
    const speakerName = msg.speakerEntityId
      ? input.entityNameById?.get(msg.speakerEntityId)
      : undefined;
    let content = msg.content;
    if (msg.role === 'narrator') {
      content = `[Narrator] ${content}`;
    } else if (msg.role === 'director') {
      content = `[Director] ${content}`;
    } else if (msg.role === 'assistant' && speakerName) {
      content = `[${speakerName}] ${content}`;
    }
    chatMessages.push({
      role: mapRole(msg.role),
      content,
    });
  }

  if (input.rewriteInstruction?.trim()) {
    chatMessages.push({
      role: 'user',
      content: `Rewrite/regenerate the latest response with this direction: ${input.rewriteInstruction.trim()}`,
    });
  } else if (recent.length === 0) {
    chatMessages.push({
      role: 'user',
      content: 'Begin the scene based on the anchor location, cast, and premise.',
    });
  }

  return chatMessages;
}
