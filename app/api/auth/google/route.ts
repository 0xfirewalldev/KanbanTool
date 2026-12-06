import { NextRequest, NextResponse } from "next/server";
import {
  buildAuthorizeUrl,
  generateOAuthState,
  generatePKCE,
} from "@/lib/auth/oauth";

const STATE_COOKIE = "oauth_state";
const VERIFIER_COOKIE = "oauth_verifier";
const STATE_COOKIE = "oauth_state";
const PROVIDER_COOKIE = "oauth_provider";
const REDIRECT_COOKIE = "oauth_redirect";
const COOKIE_MAX_AGE = 60 * 10; // 10 min

export async function GET(request: NextRequest) {
  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
  const { verifier, challenge } = await generatePKCE();
  const state = generateOAuthState();
  const nextParam = request.nextUrl.searchParams.get("next") ?? "/home";

  const auth = buildAuthorizeUrl({
    provider: "google",
    codeChallenge: challenge,
    state,
    redirectTo: `${appUrl.replace(/\/$/, "")}/api/auth/callback`,
  });

  if ("error" in auth) {
    return new NextResponse(auth.error, { status: 500 });
  }

  const response = NextResponse.redirect(auth.url);
  const cookieOptions = {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    maxAge: COOKIE_MAX_AGE,
    path: "/",
  };

  response.cookies.set(STATE_COOKIE, `google:${state}`, cookieOptions);
  response.cookies.set(VERIFIER_COOKIE, verifier, cookieOptions);
  response.cookies.set(STATE_COOKIE, state, cookieOptions);
  response.cookies.set(PROVIDER_COOKIE, "google", cookieOptions);
  response.cookies.set(REDIRECT_COOKIE, nextParam, cookieOptions);
  return response;
}
