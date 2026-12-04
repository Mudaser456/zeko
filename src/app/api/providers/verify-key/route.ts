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

interface VerifyKeyBody {
  provider?: ProviderKind;
  baseUrl?: string;
}

export async function POST(request: NextRequest) {
  if (!isRequestAuthenticated(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: VerifyKeyBody = {};
  try {
    body = (await request.json()) as VerifyKeyBody;
  } catch {
    body = {};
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
      { status: 400 },
    );
  }
  if (!isSafeExternalUrl(baseUrl)) {
    return NextResponse.json(
      { error: "Invalid or blocked provider base URL." },
      { status: 400 },
    );
  }

  try {
    if (provider === "openrouter") {
      const response = await fetch("https://openrouter.ai/api/v1/key", {
        method: "GET",
        headers: getProviderHeaders(provider, apiKey),
        cache: "no-store",
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        return NextResponse.json(
          {
            error:
              (data as { error?: { message?: string } })?.error?.message ||
              "Invalid OpenRouter API key",
          },
          { status: response.status },
        );
      }
      return NextResponse.json(data);
    }

    // For all other OpenAI-compatible providers, verify by querying /models
    const response = await fetch(`${baseUrl}/models`, {
      method: "GET",
      headers: getProviderHeaders(provider, apiKey),
      cache: "no-store",
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const msg =
        (data as { error?: { message?: string } })?.error?.message ||
        `Authentication failed with ${preset.name} (HTTP ${response.status})`;
      return NextResponse.json({ error: msg }, { status: response.status });
    }

    const count = Array.isArray((data as { data?: unknown[] }).data)
      ? (data as { data: unknown[] }).data.length
      : undefined;

    return NextResponse.json({
      data: {
        label: preset.name,
        is_free_tier: preset.defaultBilling === "free",
        note: count !== undefined ? `Verified (${count} models accessible)` : "Verified",
      },
    });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : "Failed to verify API key",
      },
      { status: 500 },
    );
  }
}
