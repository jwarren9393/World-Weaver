export type BillingMode = 'payg' | 'subscription';

export interface SamplingSettings {
  temperature: number;
  topP: number;
  maxTokens?: number;
}

export interface NanoGptSettings {
  billingMode: BillingMode;
  useDevProxy: boolean;
  defaultModel: string;
  defaultImageModel: string;
  subscriptionOnlyImages: boolean;
  sampling: SamplingSettings;
}

export interface ChatMessagePayload {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface CompletionRequest {
  model?: string;
  messages: ChatMessagePayload[];
  sampling?: Partial<SamplingSettings>;
}

export interface NanoGptModel {
  id: string;
  name: string;
  description?: string;
  contextLength?: number;
  pricing?: {
    prompt?: number | string;
    completion?: number | string;
  };
}

export interface NanoGptImageModel {
  id: string;
  name: string;
  description?: string;
  isPaid?: boolean;
  subscriptionIncluded?: boolean;
  supportsImageToImage?: boolean;
  iconLabel?: string;
  resolutions?: string[];
}

export interface CreditUsageResult {
  balanceUsd: number | null;
  subscriptionActive: boolean;
  subscriptionUsagePercent: number | null;
  subscriptionRemainingLabel: string | null;
  raw?: unknown;
}

export interface StreamCallbacks {
  onDelta: (chunk: string) => void;
  onComplete?: (fullText: string) => void;
}

export interface ImageGenerationRequest {
  prompt: string;
  model?: string;
  size?: string;
  n?: number;
  imageDataUrl?: string;
  strength?: number;
}

export interface GeneratedImageResult {
  blob: Blob;
  mimeType: string;
  revisedPrompt?: string;
}

export class NanoGptError extends Error {
  readonly status: number | null;

  constructor(message: string, status: number | null = null) {
    super(message);
    this.name = 'NanoGptError';
    this.status = status;
  }
}

export class NanoGptCancelledError extends Error {
  constructor(message = 'NanoGPT request cancelled.') {
    super(message);
    this.name = 'NanoGptCancelledError';
  }
}
