import { NextRequest, NextResponse } from "next/server";
import {
  isRequestAuthenticated,
  isSafeExternalUrl,
  resolveProviderApiKey,
} from "@/lib/auth";
import {
  getProviderHeaders,
  normalizeBaseUrl,
  PROVIDER_PRESETS,
} from "@/lib/providers";
import type { ProviderKind } from "@/types/openrouter";

interface ImageGenRequest {
  provider?: ProviderKind;
  baseUrl?: string;
  model: string;
  prompt: string;
  aspect_ratio?: string;
  n?: number;
  response_format?: "b64_json" | "url";
}

function extractImagesFromChatPayload(payload: unknown): {
  images: string[];
  text: string;
} {
  const images: string[] = [];
  let text = "";

  const choices = (
    payload as { choices?: Array<{ message?: Record<string, unknown> }> }
  )?.choices;
  const msg = choices?.[0]?.message;
  if (!msg) return { images, text };

  if (typeof msg.content === "string") {
    text = msg.content;
  } else if (Array.isArray(msg.content)) {
    for (const part of msg.content as Array<Record<string, unknown>>) {
      if (part.type === "text" && typeof part.text === "string") {
        text += part.text;
      } else if (
        part.type === "image_url" &&
        typeof (part.image_url as { url?: string })?.url === "string"
      ) {
        images.push((part.image_url as { url: string }).url);
      }
    }
  }

  if (Array.isArray(msg.images)) {
    for (const item of msg.images as Array<Record<string, unknown>>) {
      const url =
        (item.image_url as { url?: string })?.url ??
        (item.url as string | undefined);
      if (typeof url === "string") {
        images.push(url);
      }
    }
  }

  return { images, text };
}

export async function POST(request: NextRequest) {
  if (!isRequestAuthenticated(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: ImageGenRequest;
  try {
    body = (await request.json()) as ImageGenRequest;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  if (!body.model || !body.prompt?.trim()) {
    return NextResponse.json(
      { error: "Both 'model' and 'prompt' are required." },
      { status: 400 },
    );
  }

  const provider: ProviderKind = body.provider ?? "openrouter";
  const preset = PROVIDER_PRESETS[provider] ?? PROVIDER_PRESETS.custom;
  const baseUrl = normalizeBaseUrl(body.baseUrl || preset.baseUrl);
  const apiKey = resolveProviderApiKey(
    provider,
    request.headers.get("x-provider-key"),
  );

  if (!apiKey) {
    return NextResponse.json(
      { error: "API key is required." },
      { status: 401 },
    );
  }
  if (!isSafeExternalUrl(baseUrl)) {
    return NextResponse.json(
      { error: "Invalid or blocked provider base URL." },
      { status: 400 },
    );
  }

  try {
    // Gemini native image generation support for gemini-*-image* or imagen-*
    if (provider === "gemini") {
      if (body.model.toLowerCase().includes("imagen")) {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(body.model)}:predict?key=${encodeURIComponent(apiKey)}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              instances: [{ prompt: body.prompt.trim() }],
              parameters: {
                sampleCount: body.n ?? 1,
                ...(body.aspect_ratio && body.aspect_ratio !== "auto"
                  ? { aspectRatio: body.aspect_ratio }
                  : {}),
              },
            }),
          },
        );
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          return NextResponse.json(
            {
              error:
                (data as { error?: { message?: string } })?.error?.message ||
                `Gemini Imagen failed (${res.status})`,
            },
            { status: res.status },
          );
        }
        const preds = (
          data as {
            predictions?: Array<{ bytesBase64Encoded?: string; mimeType?: string }>;
          }
        ).predictions;
        const images = (preds ?? [])
          .filter((p) => p.bytesBase64Encoded)
          .map(
            (p) =>
              `data:${p.mimeType || "image/png"};base64,${p.bytesBase64Encoded}`,
          );
        if (images.length === 0) {
          return NextResponse.json(
            { error: "Gemini Imagen returned no images" },
            { status: 422 },
          );
        }
        return NextResponse.json({ images, endpoint: "gemini-imagen" });
      }

      // Gemini multimodal generateContent with IMAGE modality
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(body.model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ parts: [{ text: body.prompt.trim() }] }],
            generationConfig: { responseModalities: ["TEXT", "IMAGE"] },
          }),
        },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return NextResponse.json(
          {
            error:
              (data as { error?: { message?: string } })?.error?.message ||
              `Gemini image generation failed (${res.status})`,
          },
          { status: res.status },
        );
      }
      const parts =
        (
          data as {
            candidates?: Array<{
              content?: {
                parts?: Array<{
                  text?: string;
                  inlineData?: { mimeType?: string; data?: string };
                }>;
              };
            }>;
          }
        ).candidates?.[0]?.content?.parts ?? [];
      const images = parts
        .filter((p) => p.inlineData?.data)
        .map(
          (p) =>
            `data:${p.inlineData?.mimeType || "image/png"};base64,${p.inlineData?.data}`,
        );
      if (images.length === 0) {
        return NextResponse.json(
          { error: "Gemini returned no image in response" },
          { status: 422 },
        );
      }
      return NextResponse.json({ images, endpoint: "gemini-native" });
    }

    // OpenRouter & OpenAI-compatible Image Generation
    const primaryEndpoint =
      provider === "openrouter"
        ? `${baseUrl}/images`
        : `${baseUrl}/images/generations`;

    const imagePayload: Record<string, unknown> = {
      model: body.model,
      prompt: body.prompt.trim(),
      response_format: body.response_format ?? "b64_json",
    };
    if (body.aspect_ratio && body.aspect_ratio !== "auto" && provider === "openrouter") {
      imagePayload.aspect_ratio = body.aspect_ratio;
    }
    if (body.n && body.n > 1) {
      imagePayload.n = body.n;
    }

    const imgRes = await fetch(primaryEndpoint, {
      method: "POST",
      headers: getProviderHeaders(provider, apiKey),
      body: JSON.stringify(imagePayload),
    });

    const imgData = await imgRes.json().catch(() => ({}));
    if (imgRes.ok && Array.isArray((imgData as { data?: unknown[] }).data)) {
      const urls = (
        imgData as {
          data: Array<{ b64_json?: string; url?: string; media_type?: string }>;
        }
      ).data
        .map((item) => {
          if (item.b64_json) {
            const mime = item.media_type || "image/png";
            return `data:${mime};base64,${item.b64_json}`;
          }
          return item.url ?? "";
        })
        .filter(Boolean);

      if (urls.length > 0) {
        return NextResponse.json({
          images: urls,
          usage: (imgData as { usage?: { cost?: number } }).usage,
          endpoint: "images",
        });
      }
    }

    if (
      provider === "openrouter" &&
      [400, 404, 405, 422].includes(imgRes.status)
    ) {
      const chatRes = await fetch(`${baseUrl}/chat/completions`, {
        method: "POST",
        headers: getProviderHeaders(provider, apiKey),
        body: JSON.stringify({
          model: body.model,
          modalities: ["image", "text"],
          messages: [{ role: "user", content: body.prompt.trim() }],
          stream: false,
        }),
      });

      const chatData = await chatRes.json().catch(() => ({}));
      if (!chatRes.ok) {
        const errMsg =
          (chatData as { error?: { message?: string } })?.error?.message ||
          `Image generation failed (HTTP ${chatRes.status})`;
        return NextResponse.json({ error: errMsg }, { status: chatRes.status });
      }

      const { images, text } = extractImagesFromChatPayload(chatData);
      if (images.length === 0) {
        return NextResponse.json(
          {
            error:
              text ||
              "Model responded without returning an image. Try another image-output model.",
          },
          { status: 422 },
        );
      }

      return NextResponse.json({
        images,
        text,
        usage: (chatData as { usage?: { cost?: number } }).usage,
        endpoint: "chat",
      });
    }

    const errMsg =
      (imgData as { error?: { message?: string } })?.error?.message ||
      `Image generation failed (HTTP ${imgRes.status})`;
    return NextResponse.json({ error: errMsg }, { status: imgRes.status });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Unexpected error generating image",
      },
      { status: 500 },
    );
  }
}
