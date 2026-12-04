import { NextRequest, NextResponse } from "next/server";
import {
  isRequestAuthenticated,
  isSafeExternalUrl,
  resolveProviderApiKey,
} from "@/lib/auth";
import { getProviderHeaders, normalizeBaseUrl, PROVIDER_PRESETS } from "@/lib/providers";
import type { ProviderKind } from "@/types/openrouter";

export type VoiceOutputStyle = "roman_urdu" | "urdu" | "auto";

interface TranscribeCandidate {
  provider: ProviderKind;
  baseUrl?: string;
  key?: string;
  model?: string;
  isFree?: boolean;
}

interface TranscribeBody {
  audioBase64: string;
  mimeType?: string;
  format?: string;
  outputStyle?: VoiceOutputStyle;
  candidates?: TranscribeCandidate[];
  fallbackTextModel?: {
    provider: ProviderKind;
    baseUrl?: string;
    key?: string;
    model: string;
  };
}

function buildTranscriptionInstruction(style: VoiceOutputStyle): string {
  if (style === "roman_urdu") {
    return (
      "Listen carefully to this audio and transcribe it verbatim into clean Roman Urdu (Urdu written in standard Latin/English alphabet, e.g. 'acha yaar mujhe ek website banani hai'). " +
      "Keep any English words or technical terms (like API, OpenRouter, Next.js, React, model, free, paid) in normal English spelling. " +
      "Do NOT use Arabic/Urdu script. Return ONLY the transcribed text without quotes or explanations."
    );
  }
  if (style === "urdu") {
    return (
      "Listen carefully to this audio and transcribe it accurately into Urdu script (اردو) while preserving English technical terms cleanly if spoken. " +
      "Return ONLY the transcribed text without quotes or explanations."
    );
  }
  return (
    "Listen carefully to this audio and transcribe it accurately in the exact language spoken (English, Roman Urdu, or Urdu). " +
    "If Urdu is mixed with English, prefer natural Roman Urdu unless clearly pure Urdu. " +
    "Return ONLY the transcribed text without quotes or explanations."
  );
}

async function transliterateToRomanUrdu(
  rawText: string,
  target: {
    provider: ProviderKind;
    baseUrl: string;
    apiKey: string;
    model: string;
  },
): Promise<string> {
  try {
    const res = await fetch(`${target.baseUrl}/chat/completions`, {
      method: "POST",
      headers: getProviderHeaders(target.provider, target.apiKey),
      body: JSON.stringify({
        model: target.model,
        temperature: 0,
        max_tokens: 512,
        stream: false,
        messages: [
          {
            role: "system",
            content:
              "Convert the user's Urdu/Hindi/mixed speech transcript into clean, natural Roman Urdu (Latin script). Keep English words as English. Return ONLY the converted text.",
          },
          { role: "user", content: rawText },
        ],
      }),
    });
    if (!res.ok) return rawText;
    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    return data.choices?.[0]?.message?.content?.trim() || rawText;
  } catch {
    return rawText;
  }
}

export async function POST(request: NextRequest) {
  if (!isRequestAuthenticated(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: TranscribeBody;
  try {
    body = (await request.json()) as TranscribeBody;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  if (!body.audioBase64) {
    return NextResponse.json(
      { error: "Audio data is required." },
      { status: 400 },
    );
  }

  const outputStyle: VoiceOutputStyle = body.outputStyle ?? "roman_urdu";
  const format = body.format || "webm";
  const mimeType = body.mimeType || `audio/${format}`;
  const instruction = buildTranscriptionInstruction(outputStyle);
  const candidates = body.candidates ?? [];

  const errors: string[] = [];

  for (const cand of candidates) {
    const provider = cand.provider;
    const preset = PROVIDER_PRESETS[provider] ?? PROVIDER_PRESETS.custom;
    const baseUrl = normalizeBaseUrl(cand.baseUrl || preset.baseUrl);
    const apiKey = resolveProviderApiKey(provider, cand.key);

    if (!apiKey || !isSafeExternalUrl(baseUrl)) continue;

    try {
      // 1. Google Gemini native multimodal audio transcription (best for Roman Urdu + Urdu)
      if (provider === "gemini") {
        const model = cand.model || "gemini-2.5-flash";
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              contents: [
                {
                  parts: [
                    { text: instruction },
                    {
                      inlineData: {
                        mimeType: mimeType.split(";")[0],
                        data: body.audioBase64,
                      },
                    },
                  ],
                },
              ],
              generationConfig: { temperature: 0 },
            }),
          },
        );

        const data = (await res.json().catch(() => ({}))) as {
          candidates?: Array<{
            content?: { parts?: Array<{ text?: string }> };
          }>;
          error?: { message?: string };
        };

        if (res.ok) {
          const text = data.candidates?.[0]?.content?.parts
            ?.map((p) => p.text ?? "")
            .join("")
            .trim();
          if (text) {
            return NextResponse.json({
              text,
              provider: preset.name,
              model,
            });
          }
        }
        errors.push(
          `Gemini: ${data.error?.message || `HTTP ${res.status}`}`,
        );
        continue;
      }

      // 2. Groq / OpenAI Whisper audio/transcriptions endpoint
      if (provider === "groq" || provider === "openai") {
        const model =
          cand.model ||
          (provider === "groq"
            ? "whisper-large-v3-turbo"
            : "gpt-4o-mini-transcribe");

        const buffer = Buffer.from(body.audioBase64, "base64");
        const fileBlob = new Blob([buffer], { type: mimeType.split(";")[0] });
        const form = new FormData();
        form.append("file", fileBlob, `voice.${format}`);
        form.append("model", model);
        if (outputStyle === "urdu") {
          form.append("language", "ur");
        }
        if (outputStyle === "roman_urdu") {
          form.append(
            "prompt",
            "Roman Urdu and English mixed conversation: acha yaar, kya haal hai, project banana hai, API key, OpenRouter.",
          );
        }

        const res = await fetch(`${baseUrl}/audio/transcriptions`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${apiKey}`,
          },
          body: form,
        });

        const data = (await res.json().catch(() => ({}))) as {
          text?: string;
          error?: { message?: string };
        };

        if (res.ok && data.text?.trim()) {
          let finalText = data.text.trim();
          // If Whisper returned Urdu/Devanagari script when user asked for Roman Urdu, convert cleanly
          if (
            outputStyle === "roman_urdu" &&
            /[\u0600-\u06FF\u0900-\u097F]/.test(finalText)
          ) {
            const textModel =
              provider === "groq" ? "llama-3.3-70b-versatile" : "gpt-4o-mini";
            finalText = await transliterateToRomanUrdu(finalText, {
              provider,
              baseUrl,
              apiKey,
              model: textModel,
            });
          }
          return NextResponse.json({
            text: finalText,
            provider: preset.name,
            model,
          });
        }
        errors.push(
          `${preset.name}: ${data.error?.message || `HTTP ${res.status}`}`,
        );
        continue;
      }

      // 3. OpenRouter / Custom OpenAI-compatible multimodal audio chat completions
      const audioModel = cand.model || "google/gemini-2.5-flash";
      const res = await fetch(`${baseUrl}/chat/completions`, {
        method: "POST",
        headers: getProviderHeaders(provider, apiKey),
        body: JSON.stringify({
          model: audioModel,
          temperature: 0,
          max_tokens: 512,
          stream: false,
          messages: [
            {
              role: "user",
              content: [
                { type: "text", text: instruction },
                {
                  type: "input_audio",
                  input_audio: {
                    data: body.audioBase64,
                    format,
                  },
                },
              ],
            },
          ],
        }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        choices?: Array<{ message?: { content?: string } }>;
        error?: { message?: string };
      };

      if (res.ok) {
        const text = data.choices?.[0]?.message?.content?.trim();
        if (text) {
          return NextResponse.json({
            text,
            provider: preset.name,
            model: audioModel,
          });
        }
      }
      errors.push(
        `${preset.name}: ${data.error?.message || `HTTP ${res.status}`}`,
      );
    } catch (err) {
      errors.push(
        `${preset.name}: ${err instanceof Error ? err.message : "Network error"}`,
      );
    }
  }

  return NextResponse.json(
    {
      error:
        errors.length > 0
          ? `Voice transcription failed: ${errors[0]}`
          : "No audio-capable provider key found. Add Gemini, Groq, OpenRouter, or OpenAI key.",
      details: errors,
    },
    { status: 422 },
  );
}
