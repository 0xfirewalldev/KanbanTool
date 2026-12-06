/**
 * Direct OAuth 2.0 (Google PKCE & GitHub) — no third-party auth proxy.
 * Supports: google | github
 */

import { prisma } from "@/lib/prisma";

export type OAuthProvider = "google" | "github";

// ── PKCE & State helpers ──────────────────────────────────────────────────────

function base64urlEncode(buf: ArrayBuffer | Uint8Array): string {
  return Buffer.from(buf instanceof Uint8Array ? buf : new Uint8Array(buf))
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

export async function generatePKCE(): Promise<{
  verifier: string;
  challenge: string;
}> {
  const verifierBytes = crypto.getRandomValues(new Uint8Array(32));
  const verifier = base64urlEncode(verifierBytes);

  const challengeBytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(verifier),
  );
  const challenge = base64urlEncode(challengeBytes);

  return { verifier, challenge };
}

export function generateOAuthState(): string {
  return base64urlEncode(crypto.getRandomValues(new Uint8Array(16)));
}

// ── Authorize URL ─────────────────────────────────────────────────────────────

export function buildAuthorizeUrl({
  provider,
  codeChallenge,
  state,
  redirectTo,
}: {
  provider: OAuthProvider;
  codeChallenge: string;
  state: string;
  redirectTo: string;
}): { url: string } | { error: string } {
  if (provider === "google") {
    const clientId = process.env.GOOGLE_CLIENT_ID;
    if (!clientId) {
      return { error: "Google OAuth is not configured (missing GOOGLE_CLIENT_ID)." };
    }

    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectTo,
      response_type: "code",
      scope: "openid email profile",
      code_challenge: codeChallenge,
      code_challenge_method: "S256",
      state,
      prompt: "select_account",
    });

    return { url: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}` };
  }

  const clientId = process.env.GITHUB_CLIENT_ID;
  if (!clientId) {
    return { error: "GitHub OAuth is not configured (missing GITHUB_CLIENT_ID)." };
  }

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectTo,
    scope: "read:user user:email",
    state,
  });

  return { url: `https://github.com/login/oauth/authorize?${params.toString()}` };
}

// ── Token exchange ────────────────────────────────────────────────────────────

export type OAuthUser = {
  email: string;
  name: string;
  avatarUrl: string | null;
};

async function exchangeGoogleCode({
  code,
  codeVerifier,
  redirectUri,
}: {
  code: string;
  codeVerifier: string;
  redirectUri: string;
}): Promise<{ user: OAuthUser } | { error: string }> {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;

  if (!clientId || !clientSecret) {
    return { error: "Google OAuth credentials are not configured." };
  }

  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      code,
      code_verifier: codeVerifier,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
    }),
  });

  const tokenPayload = (await tokenRes.json().catch(() => null)) as {
    access_token?: string;
    error?: string;
    error_description?: string;
  } | null;

  if (!tokenRes.ok || !tokenPayload?.access_token) {
    return {
      error:
        tokenPayload?.error_description ??
        tokenPayload?.error ??
        "Failed to exchange Google OAuth code.",
    };
  }

  const userRes = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
    headers: { Authorization: `Bearer ${tokenPayload.access_token}` },
  });

  const profile = (await userRes.json().catch(() => null)) as {
    email?: string;
    name?: string;
    picture?: string;
  } | null;

  if (!userRes.ok || !profile?.email) {
    return { error: "Google did not return a valid email address." };
  }

  return {
    user: {
      email: profile.email.toLowerCase(),
      name: profile.name ?? profile.email.split("@")[0],
      avatarUrl: profile.picture ?? null,
    },
  };
}

async function exchangeGitHubCode({
  code,
  redirectUri,
}: {
  code: string;
  redirectUri: string;
}): Promise<{ user: OAuthUser } | { error: string }> {
  const clientId = process.env.GITHUB_CLIENT_ID;
  const clientSecret = process.env.GITHUB_CLIENT_SECRET;

  if (!clientId || !clientSecret) {
    return { error: "GitHub OAuth credentials are not configured." };
  }

  const tokenRes = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      code,
      redirect_uri: redirectUri,
    }),
  });

  const tokenPayload = (await tokenRes.json().catch(() => null)) as {
    access_token?: string;
    error?: string;
    error_description?: string;
  } | null;

  if (!tokenRes.ok || !tokenPayload?.access_token) {
    return {
      error:
        tokenPayload?.error_description ??
        tokenPayload?.error ??
        "Failed to exchange GitHub OAuth code.",
    };
  }

  const ghHeaders = {
    Authorization: `Bearer ${tokenPayload.access_token}`,
    Accept: "application/vnd.github+json",
    "User-Agent": "Vertex-Kanban",
  };

  const userRes = await fetch("https://api.github.com/user", {
    headers: ghHeaders,
  });

  const ghUser = (await userRes.json().catch(() => null)) as {
    email?: string | null;
    name?: string | null;
    login?: string;
    avatar_url?: string | null;
  } | null;

  if (!userRes.ok || !ghUser) {
    return { error: "GitHub did not return a valid user profile." };
  }

  let email = ghUser.email ?? null;
  if (!email) {
    const emailsRes = await fetch("https://api.github.com/user/emails", {
      headers: ghHeaders,
    });
    const emails = (await emailsRes.json().catch(() => null)) as Array<{
      email: string;
      primary: boolean;
      verified: boolean;
    }> | null;

    if (Array.isArray(emails)) {
      const primaryVerified = emails.find((e) => e.primary && e.verified);
      const anyVerified = emails.find((e) => e.verified);
      email = primaryVerified?.email ?? anyVerified?.email ?? null;
    }
  }

  if (!email) {
    return { error: "GitHub did not return a verified email address." };
  }

  return {
    user: {
      email: email.toLowerCase(),
      name: ghUser.name ?? ghUser.login ?? email.split("@")[0],
      avatarUrl: ghUser.avatar_url ?? null,
    },
  };
}

export async function exchangeCodeForUser({
  provider,
  code,
  codeVerifier,
  redirectUri,
}: {
  provider: OAuthProvider;
  code: string;
  codeVerifier: string;
  redirectUri: string;
}): Promise<{ user: OAuthUser } | { error: string }> {
  if (provider === "google") {
    return exchangeGoogleCode({ code, codeVerifier, redirectUri });
  }
  return exchangeGitHubCode({ code, redirectUri });
}

// ── Prisma profile sync ───────────────────────────────────────────────────────

export type OAuthProfileResult =
  | { id: string; sessionVersion: number }
  | { error: string };

const UNVERIFIED_ACCOUNT_ERROR =
  "This email already has a password account that has not been verified. Verify it from the email we sent, then try again — or use \"Forgot password\" to prove ownership.";

/**
 * Ensures a Profile row exists for the authenticated OAuth user (matched by
 * email) and returns its profile id for the session cookie.
 */
export async function upsertOAuthProfile(user: OAuthUser): Promise<string> {
  const email = user.email.toLowerCase();
  const profile = await prisma.profile.upsert({
    where: { email },
    create: {
      email,
      name: user.name,
      avatarUrl: user.avatarUrl,
    },
    update: {
      name: user.name,
      ...(user.avatarUrl ? { avatarUrl: user.avatarUrl } : {}),
    },
    select: { id: true },
  });

  return profile.id;
}
