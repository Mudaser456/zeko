export type ProviderKind =
  | "openrouter"
  | "gemini"
  | "groq"
  | "huggingface"
  | "openai"
  | "mistral"
  | "custom";

export type BillingTierPreference = "auto" | "free" | "paid";

export interface ProviderPreset {
  id: ProviderKind;
  name: string;
  description: string;
  baseUrl: string;
  docsUrl: string;
  defaultBilling: BillingTierPreference;
  keyPlaceholder: string;
  supportsPublicCatalog: boolean;
}

export interface ApiKeySlot {
  id: string;
  label: string;
  provider: ProviderKind;
  baseUrl: string;
  key: string;
  billingMode: BillingTierPreference;
  addedAt: number;
}

export interface OpenRouterPricing {
  prompt?: string;
  completion?: string;
  request?: string;
  image?: string;
  web_search?: string;
  internal_reasoning?: string;
}

export interface OpenRouterArchitecture {
  modality?: string;
  input_modalities?: string[];
  output_modalities?: string[];
  tokenizer?: string;
  instruct_type?: string | null;
}

export interface OpenRouterRawModel {
  id: string;
  canonical_slug?: string;
  name?: string;
  created?: number;
  description?: string;
  context_length?: number;
  context_window?: number;
  owned_by?: string;
  architecture?: OpenRouterArchitecture;
  pricing?: OpenRouterPricing;
  top_provider?: {
    context_length?: number | null;
    max_completion_tokens?: number | null;
    is_moderated?: boolean;
  };
  supported_parameters?: string[];
}

export interface ModelCapabilities {
  text: boolean;
  imageGen: boolean;
  vision: boolean;
  reasoning: boolean;
  tools: boolean;
  audioInput: boolean;
  audioOutput: boolean;
  embeddings: boolean;
}

export interface NormalizedModel {
  uid: string; // `${provider}:${id}` to avoid collisions across providers
  id: string;
  name: string;
  provider: ProviderKind;
  providerLabel: string;
  sourceOrg: string;
  baseUrl: string;
  keySlotId?: string;
  description: string;
  contextLength: number;
  maxCompletionTokens: number | null;
  isFree: boolean;
  promptCostPer1M: number;
  completionCostPer1M: number;
  imageCost: number;
  inputModalities: string[];
  outputModalities: string[];
  supportedParameters: string[];
  capabilities: ModelCapabilities;
}

export type HealthState =
  | "untested"
  | "testing"
  | "healthy"
  | "rate_limited"
  | "error";

export interface ModelHealth {
  state: HealthState;
  latencyMs?: number;
  lastChecked?: number;
  errorMessage?: string;
  statusCode?: number;
}

export interface KeyStatusData {
  label?: string;
  usage?: number;
  limit?: number | null;
  limit_remaining?: number | null;
  is_free_tier?: boolean;
  rate_limit?: {
    requests?: number;
    interval?: string;
  };
  note?: string;
}

export interface FailoverEvent {
  id: string;
  timestamp: number;
  fromModel: string;
  toModel: string;
  reason: string;
  statusCode?: number;
}

export interface ChatAttachment {
  id: string;
  kind?: "image" | "audio";
  name: string;
  mimeType: string;
  dataUrl: string;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant" | "system";
  content: string;
  reasoning?: string;
  attachments?: ChatAttachment[];
  generatedImages?: string[];
  modelUsed?: string;
  providerUsed?: string;
  latencyMs?: number;
  timestamp: number;
  failoverChain?: string[];
  isError?: boolean;
}

export interface ChatSession {
  id: string;
  title: string;
  messages: ChatMessage[];
  createdAt: number;
  updatedAt: number;
}

export interface GeneratedImageRecord {
  id: string;
  prompt: string;
  modelId: string;
  modelName: string;
  providerLabel: string;
  images: string[];
  aspectRatio?: string;
  createdAt: number;
  cost?: number;
}
