import crypto from "node:crypto";
import type { NextRequest } from "next/server";
import type { ProviderKind } from "@/types/openrouter";

export const SESSION_COOKIE_NAME = "zeko_auth_session";

function getSigningSecret(): string {
  return (
    process.env.ZEKO_AUTH_SECRET?.trim() ||
    process.env.ZEKO_ACCESS_PASSWORD?.trim() ||
    "zeko-default-ephemeral-secret"
  );
}

export function isAppAuthEnabled(): boolean {
  return Boolean(process.env.ZEKO_ACCESS_PASSWORD?.trim());
}

export function verifyAccessPassword(candidate: string): boolean {
  const expected = process.env.ZEKO_ACCESS_PASSWORD?.trim();
  if (!expected) return true;
  const a = Buffer.from(candidate);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function createSessionToken(): string {
  const issuedAt = String(Date.now());
  const sig = crypto
    .createHmac("sha256", getSigningSecret())
    .update(issuedAt)
    .digest("hex");
  return `${issuedAt}.${sig}`;
}

export function verifySessionToken(token?: string | null): boolean {
  if (!isAppAuthEnabled()) return true;
  if (!token) return false;
  const [issuedAt, sig] = token.split(".");
  if (!issuedAt || !sig) return false;

  const expectedSig = crypto
    .createHmac("sha256", getSigningSecret())
    .update(issuedAt)
    .digest("hex");

  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function isRequestAuthenticated(request: NextRequest): boolean {
  if (!isAppAuthEnabled()) return true;
  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  return verifySessionToken(token);
}

const ENV_KEY_MAP: Partial<Record<ProviderKind, string>> = {
  openrouter: "OPENROUTER_API_KEY",
  gemini: "GEMINI_API_KEY",
  groq: "GROQ_API_KEY",
  huggingface: "HUGGINGFACE_API_KEY",
  mistral: "MISTRAL_API_KEY",
  openai: "OPENAI_API_KEY",
};

export function getServerEnvKeyStatus(): Record<ProviderKind, boolean> {
  return {
    openrouter: Boolean(process.env.OPENROUTER_API_KEY?.trim()),
    gemini: Boolean(process.env.GEMINI_API_KEY?.trim()),
    groq: Boolean(process.env.GROQ_API_KEY?.trim()),
    huggingface: Boolean(process.env.HUGGINGFACE_API_KEY?.trim()),
    mistral: Boolean(process.env.MISTRAL_API_KEY?.trim()),
    openai: Boolean(process.env.OPENAI_API_KEY?.trim()),
    custom: false,
  };
}

export function resolveProviderApiKey(
  provider: ProviderKind,
  headerKey?: string | null,
): string | undefined {
  const trimmed = headerKey?.trim();
  if (trimmed && trimmed !== "__ENV__") return trimmed;
  const envVarName = ENV_KEY_MAP[provider];
  if (!envVarName) return undefined;
  return process.env[envVarName]?.trim() || undefined;
}

export function isSafeExternalUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return false;
    }
    const host = parsed.hostname.toLowerCase();
    // Block metadata endpoints and private/loopback ranges when deployed
    if (
      host === "169.254.169.254" ||
      host === "metadata.google.internal" ||
      host.startsWith("10.") ||
      host.startsWith("192.168.") ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return false;
    }
    if (
      process.env.NODE_ENV === "production" &&
      (host === "localhost" || host === "127.0.0.1" || host === "::1")
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}
