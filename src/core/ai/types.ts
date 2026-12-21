export type BillingMode = 'payg' | 'subscription';

export type TextProviderId = 'nanogpt' | 'openrouter' | 'openai' | 'gemini' | 'custom';

export type ImageProviderId = 'nanogpt' | 'openrouter' | 'none';

export interface TextProviderPreset {
  id: TextProviderId;
  label: string;
  defaultBaseUrl: string;
  defaultModelPlaceholder: string;
  apiKeyPlaceholder: string;
  docsHint: string;
  browserNote: string;
  supportsBrowserDirect: boolean;
}

export interface ImageProviderPreset {
  id: ImageProviderId;
  label: string;
  defaultBaseUrl: string;
  apiKeyPlaceholder: string;
  docsHint: string;
  billingNote: string;
}

export interface SamplingSettings {
  temperature: number;
  topP: number;
  maxTokens?: number;
}

export interface NanoGptSettings {
  textProvider: TextProviderId;
  imageProvider: ImageProviderId;
  customBaseUrl: string;
  billingMode: BillingMode;
  useDevProxy: boolean;
  defaultModel: string;
  defaultImageModel: string;
  subscriptionOnlyImages: boolean;
  sampling: SamplingSettings;
}

export type AiSettings = NanoGptSettings;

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

export type AiModel = NanoGptModel;

export interface ImageModelPricingEntry {
  billable?: string;
  unit?: string;
  costUsd?: number;
}

export interface NanoGptImageModel {
  id: string;
  name: string;
  description?: string;
  provider?: ImageProviderId;
  isPaid?: boolean;
  subscriptionIncluded?: boolean;
  supportsImageToImage?: boolean;
  iconLabel?: string;
  resolutions?: string[];
  aspectRatios?: string[];
  sizes?: string[];
  inputModalities?: string[];
  supportedParameters?: string[];
  maxInputReferences?: number;
  pricingLabel?: string;
  pricing?: ImageModelPricingEntry[];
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
  resolution?: string;
  aspectRatio?: string;
  n?: number;
  imageDataUrl?: string;
  strength?: number;
  /** Optional model capability hints so adapters avoid sending unsupported parameters. */
  supportedParameters?: string[];
  supportsImageToImage?: boolean;
  inputModalities?: string[];
}

export interface GeneratedImageResult {
  blob: Blob;
  mimeType: string;
  revisedPrompt?: string;
}

export interface ImageProviderAdapter {
  readonly id: Exclude<ImageProviderId, 'none'>;
  listImageModels(options?: { subscriptionOnly?: boolean }): Promise<NanoGptImageModel[]>;
  generateImage(request: ImageGenerationRequest): Promise<GeneratedImageResult>;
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
