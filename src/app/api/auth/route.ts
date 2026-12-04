import { NextRequest, NextResponse } from "next/server";
import {
  createSessionToken,
  getServerEnvKeyStatus,
  isAppAuthEnabled,
  isRequestAuthenticated,
  SESSION_COOKIE_NAME,
  verifyAccessPassword,
} from "@/lib/auth";

export async function GET(request: NextRequest) {
  const authRequired = isAppAuthEnabled();
  const authenticated = isRequestAuthenticated(request);

  return NextResponse.json({
    authRequired,
    authenticated,
    envProviders: authenticated ? getServerEnvKeyStatus() : {},
  });
}

export async function POST(request: NextRequest) {
  if (!isAppAuthEnabled()) {
    return NextResponse.json({ ok: true, authenticated: true });
  }

  let body: { password?: string } = {};
  try {
    body = (await request.json()) as { password?: string };
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  if (!body.password || !verifyAccessPassword(body.password)) {
    return NextResponse.json(
      { error: "Incorrect access password" },
      { status: 401 },
    );
  }

  const token = createSessionToken();
  const response = NextResponse.json({
    ok: true,
    authenticated: true,
    envProviders: getServerEnvKeyStatus(),
  });

  response.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 7, // 7 days
  });

  return response;
}

export async function DELETE() {
  const response = NextResponse.json({ ok: true, authenticated: false });
  response.cookies.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
  return response;
}
