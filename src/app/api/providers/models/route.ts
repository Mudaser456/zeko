import { NextRequest, NextResponse } from "next/server";
import {
  isRequestAuthenticated,
  isSafeExternalUrl,
  resolveProviderApiKey,
} from "@/lib/auth";
import { normalizeModelForProvider } from "@/lib/openrouter-helpers";
import {
  getProviderHeaders,
  normalizeBaseUrl,
  PROVIDER_PRESETS,
} from "@/lib/providers";
import type {
  BillingTierPreference,
  OpenRouterRawModel,
  ProviderKind,
} from "@/types/openrouter";

interface FetchModelsBody {
  provider?: ProviderKind;
  baseUrl?: string;
  keySlotId?: string;
  billingMode?: BillingTierPreference;
}

export async function POST(request: NextRequest) {
  if (!isRequestAuthenticated(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: FetchModelsBody = {};
  try {
    body = (await request.json()) as FetchModelsBody;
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
  const billingMode: BillingTierPreference =
    body.billingMode ?? preset.defaultBilling;

  if (!isSafeExternalUrl(baseUrl)) {
    return NextResponse.json(
      { error: "Invalid or blocked provider base URL." },
      { status: 400 },
    );
  }

  if (!apiKey && !preset.supportsPublicCatalog) {
    return NextResponse.json(
      { error: `${preset.name} requires an API key to fetch models.` },
      { status: 400 },
    );
  }

  const modelsEndpoint =
    provider === "openrouter"
      ? `${baseUrl}/models?output_modalities=all`
      : `${baseUrl}/models`;

  try {
    const response = await fetch(modelsEndpoint, {
      method: "GET",
      headers: getProviderHeaders(provider, apiKey),
      cache: "no-store",
    });

    if (!response.ok) {
      const text = await response.text();
      return NextResponse.json(
        {
          error:
            text || `Failed to fetch models from ${preset.name} (${response.status})`,
        },
        { status: response.status },
      );
    }

    const payload = (await response.json()) as
      | { data?: OpenRouterRawModel[]; models?: OpenRouterRawModel[] }
      | OpenRouterRawModel[];

    const rawModels: OpenRouterRawModel[] = Array.isArray(payload)
      ? payload
      : Array.isArray(payload.data)
        ? payload.data
        : Array.isArray(payload.models)
          ? payload.models
          : [];

    const models = rawModels
      .filter((m) => Boolean(m?.id))
      .map((raw) =>
        normalizeModelForProvider(raw, {
          provider,
          baseUrl,
          keySlotId: body.keySlotId,
          billingMode,
        }),
      );

    models.sort((a, b) => {
      if (a.isFree !== b.isFree) return a.isFree ? -1 : 1;
      return a.name.localeCompare(b.name);
    });

    return NextResponse.json({
      models,
      provider,
      counts: {
        total: models.length,
        free: models.filter((m) => m.isFree).length,
        paid: models.filter((m) => !m.isFree).length,
      },
    });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : `Unexpected error fetching models from ${preset.name}`,
      },
      { status: 500 },
    );
  }
}
