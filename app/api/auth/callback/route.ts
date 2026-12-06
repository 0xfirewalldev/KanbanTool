/**
 * GET /api/auth/callback
 * Google or GitHub redirects here after the user approves the app.
 */

import { NextRequest, NextResponse } from "next/server";
import {
  exchangeCodeForUser,
  upsertOAuthProfile,
  type OAuthProvider,
} from "@/lib/auth/oauth";
import { setSessionCookie } from "@/lib/auth/session";

export const runtime = "nodejs";

const STATE_COOKIE = "oauth_state";
const VERIFIER_COOKIE = "oauth_verifier";
const REDIRECT_COOKIE = "oauth_redirect";

function clearOAuthCookies(response: NextResponse) {
  for (const name of [STATE_COOKIE, VERIFIER_COOKIE, REDIRECT_COOKIE]) {
    response.cookies.set(name, "", { maxAge: 0, path: "/" });
  }
}

function fail(appUrl: string, message: string) {
  const url = new URL("/signIn", appUrl);
  url.searchParams.set("error", message);
  const res = NextResponse.redirect(url);
  clearOAuthCookies(res);
  return res;
}

export async function GET(request: NextRequest) {
  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
  const { searchParams } = request.nextUrl;

  const oauthError = searchParams.get("error");
  if (oauthError) {
    const desc = searchParams.get("error_description") ?? oauthError;
    return fail(appUrl, desc);
  }

  const code = searchParams.get("code");
  const stateParam = searchParams.get("state");

  // The state cookie is `<provider>:<state>`; comparing it to the query
  // parameter blocks login-CSRF without a database round trip.
  const stateCookie = request.cookies.get(STATE_COOKIE)?.value ?? "";
  const separator = stateCookie.indexOf(":");
  const providerValue = stateCookie.slice(0, separator);
  const expectedState = stateCookie.slice(separator + 1);

  if (
    !code ||
    !stateParam ||
    !expectedState ||
    stateParam !== expectedState ||
    (providerValue !== "google" && providerValue !== "github")
  ) {
    return fail(appUrl, "OAuth session expired or was tampered with. Please try again.");
  }
  const provider = providerValue as OAuthProvider;

  const codeVerifier = request.cookies.get(VERIFIER_COOKIE)?.value;
  const redirectTo = request.cookies.get(REDIRECT_COOKIE)?.value ?? "/home";

  if (!codeVerifier) {
    return fail(appUrl, "OAuth session expired. Please try again.");
  }

  const result = await exchangeCodeForUser({
    provider,
    code,
    codeVerifier,
    redirectUri: `${appUrl}/api/auth/callback`,
  });

  if ("error" in result) {
    return fail(appUrl, result.error);
  }

  let profile: { id: string; sessionVersion: number };
  try {
    const linked = await upsertOAuthProfile(result.user);
    // Refusing to attach to an unverified password account is a security
    // decision, not a transient failure — surface the reason to the user.
    if ("error" in linked) return fail(appUrl, linked.error);
    profile = linked;
  } catch {
    return fail(appUrl, "Account setup failed. Please try again.");
  }

  await setSessionCookie(profile.id, profile.sessionVersion);

  // Guard against open redirect
  const safeRedirect =
    redirectTo.startsWith("/") && !redirectTo.startsWith("//")
      ? redirectTo
      : "/home";

  const res = NextResponse.redirect(new URL(safeRedirect, appUrl));
  clearOAuthCookies(res);
  return res;
}
