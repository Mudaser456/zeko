import type { ProviderKind, ProviderPreset } from "@/types/openrouter";

export const PROVIDER_PRESETS: Record<ProviderKind, ProviderPreset> = {
  openrouter: {
    id: "openrouter",
    name: "OpenRouter",
    description: "400+ Free & Paid models (Text, Vision, Image, Reasoning)",
    baseUrl: "https://openrouter.ai/api/v1",
    docsUrl: "https://openrouter.ai/keys",
    defaultBilling: "auto",
    keyPlaceholder: "sk-or-v1-...",
    supportsPublicCatalog: true,
  },
  gemini: {
    id: "gemini",
    name: "Google Gemini",
    description: "Google AI Studio Free & Paid Gemini / Imagen models",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    docsUrl: "https://aistudio.google.com/apikey",
    defaultBilling: "free",
    keyPlaceholder: "AIzaSy...",
    supportsPublicCatalog: false,
  },
  groq: {
    id: "groq",
    name: "Groq",
    description: "Ultra-fast Free-tier & Paid LPU inference (Llama, Qwen, GPT-OSS)",
    baseUrl: "https://api.groq.com/openai/v1",
    docsUrl: "https://console.groq.com/keys",
    defaultBilling: "free",
    keyPlaceholder: "gsk_...",
    supportsPublicCatalog: false,
  },
  huggingface: {
    id: "huggingface",
    name: "Hugging Face",
    description: "Open-source Free & Serverless inference router models",
    baseUrl: "https://router.huggingface.co/v1",
    docsUrl: "https://huggingface.co/settings/tokens",
    defaultBilling: "free",
    keyPlaceholder: "hf_...",
    supportsPublicCatalog: false,
  },
  mistral: {
    id: "mistral",
    name: "Mistral AI",
    description: "Mistral free experiment tier & commercial models",
    baseUrl: "https://api.mistral.ai/v1",
    docsUrl: "https://console.mistral.ai/api-keys",
    defaultBilling: "auto",
    keyPlaceholder: "...",
    supportsPublicCatalog: false,
  },
  openai: {
    id: "openai",
    name: "OpenAI",
    description: "GPT & DALL-E / GPT-Image paid models",
    baseUrl: "https://api.openai.com/v1",
    docsUrl: "https://platform.openai.com/api-keys",
    defaultBilling: "paid",
    keyPlaceholder: "sk-proj-...",
    supportsPublicCatalog: false,
  },
  custom: {
    id: "custom",
    name: "Custom API",
    description: "Any OpenAI-compatible API endpoint (Together, DeepSeek, Ollama, etc.)",
    baseUrl: "https://api.together.xyz/v1",
    docsUrl: "https://openrouter.ai",
    defaultBilling: "auto",
    keyPlaceholder: "sk-...",
    supportsPublicCatalog: false,
  },
};

export const PROVIDER_LIST: ProviderPreset[] = Object.values(PROVIDER_PRESETS);

export function normalizeBaseUrl(url: string): string {
  return url.trim().replace(/\/+$/, "");
}

export function getProviderHeaders(
  provider: ProviderKind,
  apiKey?: string,
): Record<string, string> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (provider === "openrouter") {
    headers["HTTP-Referer"] = "http://localhost:3000";
    headers["X-Title"] = "Zeko AI Studio";
  }
  if (apiKey && apiKey.trim()) {
    headers["Authorization"] = `Bearer ${apiKey.trim()}`;
  }
  return headers;
}
