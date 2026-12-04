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

interface TestModelBody {
  provider?: ProviderKind;
  baseUrl?: string;
  model: string;
}

export async function POST(request: NextRequest) {
  if (!isRequestAuthenticated(request)) {
    return NextResponse.json(
      { ok: false, error: "Unauthorized", errorType: "auth" },
      { status: 401 },
    );
  }

  let body: TestModelBody;
  try {
    body = (await request.json()) as TestModelBody;
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid JSON body", errorType: "error" },
      { status: 400 },
    );
  }

  if (!body.model) {
    return NextResponse.json(
      { ok: false, error: "Model ID is required", errorType: "error" },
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
      { ok: false, error: "API key missing", errorType: "auth" },
      { status: 400 },
    );
  }
  if (!isSafeExternalUrl(baseUrl)) {
    return NextResponse.json(
      { ok: false, error: "Blocked base URL", errorType: "error" },
      { status: 400 },
    );
  }

  const startedAt = Date.now();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);

  try {
    const response = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: getProviderHeaders(provider, apiKey),
      signal: controller.signal,
      body: JSON.stringify({
        model: body.model,
        messages: [{ role: "user", content: "Reply with OK" }],
        max_tokens: 4,
        temperature: 0,
        stream: false,
      }),
    });

    const latencyMs = Date.now() - startedAt;
    const payload = await response.json().catch(() => ({}));

    if (response.ok) {
      const hasChoice =
        Array.isArray((payload as { choices?: unknown[] }).choices) &&
        (payload as { choices: unknown[] }).choices.length > 0;
      if (hasChoice) {
        return NextResponse.json({
          ok: true,
          status: response.status,
          latencyMs,
          errorType: "ok",
        });
      }
      return NextResponse.json({
        ok: false,
        status: 502,
        latencyMs,
        error: "Empty response from provider",
        errorType: "unavailable",
      });
    }

    const message =
      (payload as { error?: { message?: string } })?.error?.message ||
      `HTTP ${response.status}`;

    const errorType =
      response.status === 429
        ? "rate_limit"
        : response.status === 401 || response.status === 403
          ? "auth"
          : "unavailable";

    return NextResponse.json({
      ok: false,
      status: response.status,
      latencyMs,
      error: message,
      errorType,
    });
  } catch (error) {
    const latencyMs = Date.now() - startedAt;
    return NextResponse.json({
      ok: false,
      status: 504,
      latencyMs,
      error:
        error instanceof Error && error.name === "AbortError"
          ? "Timeout after 15s"
          : error instanceof Error
            ? error.message
            : "Network error",
      errorType: "unavailable",
    });
  } finally {
    clearTimeout(timeout);
  }
}
