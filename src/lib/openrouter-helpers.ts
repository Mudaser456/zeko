import { PROVIDER_PRESETS } from "@/lib/providers";
import type {
  BillingTierPreference,
  NormalizedModel,
  OpenRouterRawModel,
  ProviderKind,
} from "@/types/openrouter";

function toNumericPrice(value?: string): number {
  if (!value) return 0;
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

export function isOpenRouterModelFree(raw: OpenRouterRawModel): boolean {
  const prompt = toNumericPrice(raw.pricing?.prompt);
  const completion = toNumericPrice(raw.pricing?.completion);
  const request = toNumericPrice(raw.pricing?.request);
  const image = toNumericPrice(raw.pricing?.image);

  if (raw.pricing) {
    if (prompt === 0 && completion === 0 && request === 0 && image === 0) {
      return true;
    }
    return raw.id.endsWith(":free") && prompt === 0 && completion === 0;
  }
  return raw.id.endsWith(":free");
}

export interface NormalizeOptions {
  provider: ProviderKind;
  baseUrl?: string;
  keySlotId?: string;
  billingMode?: BillingTierPreference;
}

export function normalizeModelForProvider(
  raw: OpenRouterRawModel,
  options: NormalizeOptions,
): NormalizedModel {
  const { provider, keySlotId, billingMode = "auto" } = options;
  const preset = PROVIDER_PRESETS[provider];
  const baseUrl = options.baseUrl || preset.baseUrl;

  const cleanId =
    provider === "gemini" && raw.id.startsWith("models/")
      ? raw.id.slice("models/".length)
      : raw.id;
  const lowerId = cleanId.toLowerCase();

  const inputModalities = (raw.architecture?.input_modalities ?? ["text"]).map(
    (m) => m.toLowerCase(),
  );
  const outputModalities = (
    raw.architecture?.output_modalities ?? ["text"]
  ).map((m) => m.toLowerCase());
  const modalityStr = (raw.architecture?.modality ?? "").toLowerCase();
  const [modalityIn = "", modalityOut = ""] = modalityStr.split("->");
  const params = (raw.supported_parameters ?? []).map((p) => p.toLowerCase());

  const isEmbeddingId =
    lowerId.includes("embedding") || lowerId.includes("embed");
  const isAudioOnlyId =
    lowerId.includes("whisper") ||
    lowerId.includes("tts") ||
    lowerId.includes("transcribe");
  const isImageGenId =
    lowerId.includes("dall-e") ||
    lowerId.includes("gpt-image") ||
    lowerId.includes("imagen") ||
    lowerId.includes("flux") ||
    lowerId.includes("stable-diffusion") ||
    lowerId.includes("sdxl") ||
    lowerId.includes("-image");
  const isVideoId = lowerId.includes("veo") || lowerId.includes("sora");

  const hasImageOutput =
    outputModalities.includes("image") ||
    modalityOut.includes("image") ||
    isImageGenId;
  const hasImageInput =
    inputModalities.includes("image") ||
    modalityIn.includes("image") ||
    (provider === "gemini" &&
      !isEmbeddingId &&
      !isAudioOnlyId &&
      !lowerId.includes("imagen")) ||
    lowerId.includes("vision") ||
    lowerId.includes("-vl") ||
    lowerId.includes("gpt-4o") ||
    lowerId.includes("gpt-4.1") ||
    lowerId.includes("gpt-5") ||
    lowerId.includes("pixtral") ||
    lowerId.includes("llama-4");

  const hasAudioInput =
    inputModalities.includes("audio") ||
    modalityIn.includes("audio") ||
    lowerId.includes("whisper");
  const hasAudioOutput =
    outputModalities.includes("audio") ||
    outputModalities.includes("speech") ||
    modalityOut.includes("audio") ||
    modalityOut.includes("speech") ||
    lowerId.includes("tts");
  const hasEmbeddings =
    outputModalities.includes("embeddings") ||
    modalityOut.includes("embeddings") ||
    isEmbeddingId;

  const hasTextOutput =
    raw.architecture?.output_modalities || raw.architecture?.modality
      ? outputModalities.includes("text") || modalityOut.includes("text")
      : !isEmbeddingId && !isAudioOnlyId && !isVideoId && !lowerId.includes("imagen") && !lowerId.includes("dall-e");

  const hasReasoning =
    params.includes("reasoning") ||
    params.includes("include_reasoning") ||
    lowerId.includes("think") ||
    lowerId.includes("-r1") ||
    lowerId.includes("qwq") ||
    lowerId.includes("o1") ||
    lowerId.includes("o3") ||
    lowerId.includes("o4") ||
    (provider === "gemini" &&
      (lowerId.includes("2.5") || lowerId.includes("3.") || lowerId.includes("4")));

  const hasTools =
    params.includes("tools") ||
    params.includes("tool_choice") ||
    (provider !== "openrouter" && hasTextOutput);

  const promptPrice = toNumericPrice(raw.pricing?.prompt);
  const completionPrice = toNumericPrice(raw.pricing?.completion);
  const imagePrice = toNumericPrice(raw.pricing?.image);

  let isFree = false;
  if (provider === "openrouter") {
    isFree = isOpenRouterModelFree(raw);
  } else if (billingMode === "free") {
    // Gemini Imagen models typically require paid billing even on free-tier keys
    isFree = !(provider === "gemini" && lowerId.includes("imagen"));
  } else if (billingMode === "paid") {
    isFree = false;
  } else {
    // Auto-detect for other providers
    if (raw.pricing) {
      isFree = promptPrice === 0 && completionPrice === 0 && imagePrice === 0;
    } else if (lowerId.endsWith(":free")) {
      isFree = true;
    } else if (provider === "groq" || provider === "huggingface") {
      isFree = true;
    } else if (provider === "gemini") {
      isFree = !lowerId.includes("imagen") && !lowerId.includes("veo");
    } else {
      isFree = false;
    }
  }

  const sourceOrg = cleanId.includes("/")
    ? cleanId.split("/")[0]
    : raw.owned_by || preset.name;

  return {
    uid: `${provider}:${keySlotId ?? "public"}:${cleanId}`,
    id: cleanId,
    name: raw.name || cleanId,
    provider,
    providerLabel: preset.name,
    sourceOrg,
    baseUrl,
    keySlotId,
    description: raw.description ?? "",
    contextLength:
      raw.context_length ??
      raw.context_window ??
      raw.top_provider?.context_length ??
      0,
    maxCompletionTokens: raw.top_provider?.max_completion_tokens ?? null,
    isFree,
    promptCostPer1M: promptPrice * 1_000_000,
    completionCostPer1M: completionPrice * 1_000_000,
    imageCost: imagePrice,
    inputModalities: hasImageInput
      ? Array.from(new Set([...inputModalities, "image"]))
      : inputModalities,
    outputModalities: hasImageOutput
      ? Array.from(new Set([...outputModalities, "image"]))
      : outputModalities,
    supportedParameters: params,
    capabilities: {
      text: hasTextOutput,
      imageGen: hasImageOutput,
      vision: hasImageInput,
      reasoning: hasReasoning,
      tools: hasTools,
      audioInput: hasAudioInput,
      audioOutput: hasAudioOutput,
      embeddings: hasEmbeddings,
    },
  };
}

export function formatCostPer1M(cost: number): string {
  if (cost <= 0) return "Free";
  if (cost < 0.01) return `$${cost.toFixed(4)}/1M`;
  return `$${cost.toFixed(2)}/1M`;
}

export function maskApiKey(key: string): string {
  const trimmed = key.trim();
  if (trimmed.length <= 12) return "••••••••";
  return `${trimmed.slice(0, 8)}••••${trimmed.slice(-4)}`;
}

export function getOpenRouterHeaders(apiKey?: string): Record<string, string> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "HTTP-Referer": "http://localhost:3000",
    "X-Title": "Zeko AI Studio",
  };
  if (apiKey && apiKey.trim()) {
    headers["Authorization"] = `Bearer ${apiKey.trim()}`;
  }
  return headers;
}
