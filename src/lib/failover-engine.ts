import type {
  ChatMessage,
  ModelHealth,
  NormalizedModel,
} from "@/types/openrouter";

export interface CandidateOptions {
  models: NormalizedModel[];
  healthMap: Record<string, ModelHealth>;
  preferredModelUid: string | null;
  freeOnly: boolean;
  connectedProviders: Set<string>;
  requireVision?: boolean;
  requireAudio?: boolean;
  requireImageGen?: boolean;
  excludeUids?: Set<string>;
}

export function getCandidateModels({
  models,
  healthMap,
  preferredModelUid,
  freeOnly,
  connectedProviders,
  requireVision = false,
  requireAudio = false,
  requireImageGen = false,
  excludeUids = new Set(),
}: CandidateOptions): NormalizedModel[] {
  const eligible = models.filter((model) => {
    if (excludeUids.has(model.uid)) return false;
    if (!connectedProviders.has(model.provider)) return false;
    if (freeOnly && !model.isFree) return false;
    if (requireVision && !model.capabilities.vision) return false;
    if (requireAudio && !model.capabilities.audioInput) return false;
    if (requireImageGen && !model.capabilities.imageGen) return false;
    if (!requireImageGen && !model.capabilities.text) return false;
    return true;
  });

  const preferred = preferredModelUid
    ? eligible.find((m) => m.uid === preferredModelUid)
    : undefined;

  const healthy: NormalizedModel[] = [];
  const untested: NormalizedModel[] = [];
  const degraded: NormalizedModel[] = [];

  for (const model of eligible) {
    if (preferred && model.uid === preferred.uid) continue;
    const status = healthMap[model.uid]?.state ?? "untested";
    if (status === "healthy") {
      healthy.push(model);
    } else if (status === "untested" || status === "testing") {
      untested.push(model);
    } else {
      degraded.push(model);
    }
  }

  healthy.sort((a, b) => {
    const la = healthMap[a.uid]?.latencyMs ?? Number.MAX_SAFE_INTEGER;
    const lb = healthMap[b.uid]?.latencyMs ?? Number.MAX_SAFE_INTEGER;
    return la - lb;
  });

  const result: NormalizedModel[] = [];
  if (preferred) {
    const prefState = healthMap[preferred.uid]?.state;
    if (prefState !== "rate_limited" && prefState !== "error") {
      result.push(preferred);
    }
  }

  result.push(...healthy, ...untested);

  if (preferred && !result.some((m) => m.uid === preferred.uid)) {
    result.push(preferred);
  }
  result.push(...degraded);

  return result;
}

function extractBase64Payload(dataUrl: string): {
  base64: string;
  format: string;
} {
  const match = /^data:audio\/([a-z0-9.+-]+);base64,(.+)$/i.exec(dataUrl);
  if (match) {
    const rawFmt = match[1].toLowerCase();
    const format =
      rawFmt.includes("mpeg") || rawFmt === "mp3"
        ? "mp3"
        : rawFmt.includes("wav")
          ? "wav"
          : rawFmt.includes("ogg")
            ? "ogg"
            : rawFmt.includes("mp4") || rawFmt.includes("m4a")
              ? "mp4"
              : "webm";
    return { format, base64: match[2] };
  }
  const parts = dataUrl.split(",");
  return { format: "webm", base64: parts[1] ?? "" };
}

export function buildOpenRouterMessages(
  messages: ChatMessage[],
  systemPrompt: string,
  supportsVision: boolean,
  supportsAudio = false,
): Array<{ role: string; content: unknown }> {
  const payload: Array<{ role: string; content: unknown }> = [];

  if (systemPrompt.trim()) {
    payload.push({ role: "system", content: systemPrompt.trim() });
  }

  for (const msg of messages) {
    if (msg.role === "system" || msg.isError) continue;

    const attachments = msg.attachments ?? [];
    const imageAtts = supportsVision
      ? attachments.filter((a) => (a.kind ?? "image") === "image")
      : [];
    const audioAtts = supportsAudio
      ? attachments.filter((a) => a.kind === "audio")
      : [];

    if (
      msg.role === "user" &&
      (imageAtts.length > 0 || audioAtts.length > 0)
    ) {
      const parts: Array<Record<string, unknown>> = [];
      if (msg.content.trim()) {
        parts.push({ type: "text", text: msg.content });
      }
      for (const att of imageAtts) {
        parts.push({
          type: "image_url",
          image_url: { url: att.dataUrl },
        });
      }
      for (const att of audioAtts) {
        const { base64, format } = extractBase64Payload(att.dataUrl);
        if (base64) {
          parts.push({
            type: "input_audio",
            input_audio: { data: base64, format },
          });
        }
      }
      payload.push({ role: "user", content: parts });
    } else {
      payload.push({ role: msg.role, content: msg.content });
    }
  }

  return payload;
}

export interface StreamCallbacks {
  onToken: (text: string) => void;
  onReasoning: (reasoning: string) => void;
  onImage: (imageUrl: string) => void;
}

export async function readSseChatStream(
  response: Response,
  callbacks: StreamCallbacks,
): Promise<{ fullText: string; fullReasoning: string; images: string[] }> {
  const reader = response.body?.getReader();
  if (!reader) {
    throw new Error("Readable stream unavailable from server");
  }

  const decoder = new TextDecoder();
  let buffer = "";
  let fullText = "";
  let fullReasoning = "";
  const images: string[] = [];

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line || line.startsWith(":")) continue;
      if (!line.startsWith("data:")) continue;

      const dataStr = line.slice(5).trim();
      if (dataStr === "[DONE]") continue;

      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(dataStr) as Record<string, unknown>;
      } catch {
        continue;
      }

      if (parsed.error) {
        const errMsg =
          (parsed.error as { message?: string })?.message ||
          "Stream error from model provider";
        throw new Error(errMsg);
      }

      const choices = parsed.choices as
        | Array<{
            delta?: {
              content?: string;
              reasoning?: string;
              reasoning_content?: string;
              images?: Array<{ image_url?: { url?: string }; url?: string }>;
            };
          }>
        | undefined;

      const delta = choices?.[0]?.delta;
      if (!delta) continue;

      const reasoningChunk = delta.reasoning ?? delta.reasoning_content;
      if (typeof reasoningChunk === "string" && reasoningChunk.length > 0) {
        fullReasoning += reasoningChunk;
        callbacks.onReasoning(fullReasoning);
      }

      if (typeof delta.content === "string" && delta.content.length > 0) {
        fullText += delta.content;
        callbacks.onToken(fullText);
      }

      if (Array.isArray(delta.images)) {
        for (const img of delta.images) {
          const url = img.image_url?.url ?? img.url;
          if (typeof url === "string" && !images.includes(url)) {
            images.push(url);
            callbacks.onImage(url);
          }
        }
      }
    }
  }

  if (!fullText.trim() && images.length === 0) {
    throw new Error("Model returned an empty completion");
  }

  return { fullText, fullReasoning, images };
}
