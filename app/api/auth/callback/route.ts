/**
 * GET /api/auth/callback
 * Google or GitHub OAuth redirects here after approval.
 */

import { NextRequest, NextResponse } from "next/server";
import {
  exchangeCodeForUser,
  type OAuthProvider,
  upsertOAuthProfile,
} from "@/lib/auth/oauth";
import { setSessionCookie } from "@/lib/auth/session";

export const runtime = "nodejs";

const VERIFIER_COOKIE = "oauth_verifier";
const STATE_COOKIE = "oauth_state";
const PROVIDER_COOKIE = "oauth_provider";
const REDIRECT_COOKIE = "oauth_redirect";

function clearOAuthCookies(response: NextResponse) {
  response.cookies.set(VERIFIER_COOKIE, "", { maxAge: 0, path: "/" });
  response.cookies.set(STATE_COOKIE, "", { maxAge: 0, path: "/" });
  response.cookies.set(PROVIDER_COOKIE, "", { maxAge: 0, path: "/" });
  response.cookies.set(REDIRECT_COOKIE, "", { maxAge: 0, path: "/" });
}

export async function GET(request: NextRequest) {
  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
  const { searchParams } = request.nextUrl;

  const oauthError = searchParams.get("error");
  if (oauthError) {
    const desc = searchParams.get("error_description") ?? oauthError;
    const url = new URL("/signIn", appUrl);
    url.searchParams.set("error", desc);
    const res = NextResponse.redirect(url);
    clearOAuthCookies(res);
    return res;
  }

  const code = searchParams.get("code");
  if (!code) {
    const res = NextResponse.redirect(new URL("/signIn", appUrl));
    clearOAuthCookies(res);
    return res;
  }

  const codeVerifier = request.cookies.get(VERIFIER_COOKIE)?.value;
  const expectedState = request.cookies.get(STATE_COOKIE)?.value;
  const provider = request.cookies.get(PROVIDER_COOKIE)?.value as
    | OAuthProvider
    | undefined;
  const redirectTo = request.cookies.get(REDIRECT_COOKIE)?.value ?? "/home";
  const returnedState = searchParams.get("state");

  if (
    !codeVerifier ||
    !expectedState ||
    !returnedState ||
    expectedState !== returnedState ||
    (provider !== "google" && provider !== "github")
  ) {
    const url = new URL("/signIn", appUrl);
    url.searchParams.set("error", "OAuth session expired. Please try again.");
    const res = NextResponse.redirect(url);
    clearOAuthCookies(res);
    return res;
  }

  const redirectUri = `${appUrl.replace(/\/$/, "")}/api/auth/callback`;
  const result = await exchangeCodeForUser({
    provider,
    code,
    codeVerifier,
    redirectUri,
  });

  if ("error" in result) {
    const url = new URL("/signIn", appUrl);
    url.searchParams.set("error", result.error);
    const res = NextResponse.redirect(url);
    clearOAuthCookies(res);
    return res;
  }

  let profileId: string;
  try {
    profileId = await upsertOAuthProfile(result.user);
  } catch (err) {
    console.error("[oauth callback] profile upsert failed:", err);
    const url = new URL("/signIn", appUrl);
    url.searchParams.set("error", "Account setup failed. Please try again.");
    const res = NextResponse.redirect(url);
    clearOAuthCookies(res);
    return res;
  }

  await setSessionCookie(profileId);

  // Guard against open redirect
  const safeRedirect =
    redirectTo.startsWith("/") && !redirectTo.startsWith("//")
      ? redirectTo
      : "/home";

  const res = NextResponse.redirect(new URL(safeRedirect, appUrl));
  clearOAuthCookies(res);
  return res;
}
