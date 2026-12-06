import { NextRequest, NextResponse } from "next/server";
import {
  buildAuthorizeUrl,
  generatePKCE,
  generateState,
  getOAuthCredentials,
} from "@/lib/auth/oauth";

const STATE_COOKIE = "oauth_state";
const VERIFIER_COOKIE = "oauth_verifier";
const REDIRECT_COOKIE = "oauth_redirect";
const COOKIE_MAX_AGE = 60 * 10; // 10 min

export async function GET(request: NextRequest) {
  const credentials = getOAuthCredentials("github");
  if ("error" in credentials) {
    return new NextResponse(credentials.error, { status: 500 });
  }

  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
  const { verifier, challenge } = await generatePKCE();
  const state = generateState();
  const nextParam = request.nextUrl.searchParams.get("next") ?? "/home";

  const authorizeUrl = buildAuthorizeUrl({
    provider: "github",
    clientId: credentials.clientId,
    redirectUri: `${appUrl}/api/auth/callback`,
    state,
    codeChallenge: challenge,
  });

  const response = NextResponse.redirect(authorizeUrl);
  const cookieOptions = {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    maxAge: COOKIE_MAX_AGE,
    path: "/",
  };

  response.cookies.set(STATE_COOKIE, `github:${state}`, cookieOptions);
  response.cookies.set(VERIFIER_COOKIE, verifier, cookieOptions);
  response.cookies.set(REDIRECT_COOKIE, nextParam, cookieOptions);
  return response;
}
