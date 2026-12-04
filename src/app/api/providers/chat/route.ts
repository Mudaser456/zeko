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

export async function POST(request: NextRequest) {
  if (!isRequestAuthenticated(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const provider = (body.provider as ProviderKind) ?? "openrouter";
  const preset = PROVIDER_PRESETS[provider] ?? PROVIDER_PRESETS.custom;
  const baseUrl = normalizeBaseUrl(
    (body.baseUrl as string) || preset.baseUrl,
  );
  const apiKey = resolveProviderApiKey(
    provider,
    request.headers.get("x-provider-key"),
  );

  if (!apiKey) {
    return NextResponse.json(
      { error: "API key is required. Add your key in Keys or .env.local." },
      { status: 401 },
    );
  }
  if (!isSafeExternalUrl(baseUrl)) {
    return NextResponse.json(
      { error: "Invalid or blocked provider base URL." },
      { status: 400 },
    );
  }

  // Strip internal routing fields before forwarding to upstream provider
  const upstreamPayload = { ...body };
  delete upstreamPayload.provider;
  delete upstreamPayload.baseUrl;

  if (!upstreamPayload.model || !Array.isArray(upstreamPayload.messages)) {
    return NextResponse.json(
      { error: "Both 'model' and 'messages' are required." },
      { status: 400 },
    );
  }

  const stream = upstreamPayload.stream !== false;

  try {
    const upstream = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: getProviderHeaders(provider, apiKey),
      body: JSON.stringify({
        ...upstreamPayload,
        stream,
      }),
    });

    if (!upstream.ok) {
      const errorPayload = await upstream.json().catch(async () => ({
        error: { message: await upstream.text() },
      }));
      const message =
        (errorPayload as { error?: { message?: string } })?.error?.message ||
        (errorPayload as { message?: string })?.message ||
        `${preset.name} returned HTTP ${upstream.status}`;
      return NextResponse.json(
        { error: message, details: errorPayload },
        { status: upstream.status },
      );
    }

    if (stream && upstream.body) {
      return new NextResponse(upstream.body, {
        status: 200,
        headers: {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache, no-transform",
          Connection: "keep-alive",
        },
      });
    }

    const data = await upstream.json();
    return NextResponse.json(data);
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : `Failed to reach ${preset.name} chat completions`,
      },
      { status: 502 },
    );
  }
}
