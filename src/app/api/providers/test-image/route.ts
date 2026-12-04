import { NextRequest, NextResponse } from "next/server";
import { isRequestAuthenticated, resolveProviderApiKey } from "@/lib/auth";
import type { ProviderKind } from "@/types/openrouter";

interface TestImageBody {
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

  let body: TestImageBody;
  try {
    body = (await request.json()) as TestImageBody;
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid JSON body", errorType: "error" },
      { status: 400 },
    );
  }

  const provider: ProviderKind = body.provider ?? "openrouter";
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

  const startedAt = Date.now();
  try {
    const origin = request.nextUrl.origin;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 22000);

    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      "x-provider-key": apiKey,
    };
    const cookie = request.headers.get("cookie");
    if (cookie) headers.cookie = cookie;

    const res = await fetch(`${origin}/api/providers/images`, {
      method: "POST",
      headers,
      signal: controller.signal,
      body: JSON.stringify({
        provider: body.provider,
        baseUrl: body.baseUrl,
        model: body.model,
        prompt: "simple white circle on solid dark background",
        response_format: "b64_json",
      }),
    }).finally(() => clearTimeout(timeout));

    const latencyMs = Date.now() - startedAt;
    const data = (await res.json().catch(() => ({}))) as {
      images?: string[];
      error?: string;
    };

    if (res.ok && Array.isArray(data.images) && data.images.length > 0) {
      return NextResponse.json({
        ok: true,
        status: res.status,
        latencyMs,
        errorType: "ok",
      });
    }

    const errorType =
      res.status === 429
        ? "rate_limit"
        : res.status === 401 || res.status === 403
          ? "auth"
          : "unavailable";

    return NextResponse.json({
      ok: false,
      status: res.status,
      latencyMs,
      error: data.error || `HTTP ${res.status}`,
      errorType,
    });
  } catch (error) {
    return NextResponse.json({
      ok: false,
      status: 504,
      latencyMs: Date.now() - startedAt,
      error:
        error instanceof Error && error.name === "AbortError"
          ? "Timeout after 22s"
          : error instanceof Error
            ? error.message
            : "Image test failed",
      errorType: "unavailable",
    });
  }
}
