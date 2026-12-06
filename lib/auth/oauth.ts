/**
 * OAuth 2.0 authorization-code flow with PKCE, talking to Google and GitHub
 * directly, without an auth broker.
 */

import { prisma } from "@/lib/prisma";
import { isUniqueViolation } from "@/lib/validation";

export type OAuthProvider = "google" | "github";

export type OAuthCredentials = {
  clientId: string;
  clientSecret: string;
};

export function getOAuthCredentials(
  provider: OAuthProvider,
): OAuthCredentials | { error: string } {
  const clientId =
    provider === "google"
      ? process.env.GOOGLE_CLIENT_ID
      : process.env.GITHUB_CLIENT_ID;
  const clientSecret =
    provider === "google"
      ? process.env.GOOGLE_CLIENT_SECRET
      : process.env.GITHUB_CLIENT_SECRET;

  if (!clientId || !clientSecret) {
    return {
      error: `${provider === "google" ? "Google" : "GitHub"} OAuth is not configured. Add ${provider.toUpperCase()}_CLIENT_ID and ${provider.toUpperCase()}_CLIENT_SECRET.`,
    };
  }
  return { clientId, clientSecret };
}

// ── PKCE helpers ──────────────────────────────────────────────────────────────

function base64urlEncode(buf: ArrayBuffer): string {
  return Buffer.from(buf)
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
  const verifier = base64urlEncode(verifierBytes.buffer as ArrayBuffer);

  const challengeBytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(verifier),
  );
  const challenge = base64urlEncode(challengeBytes);

  return { verifier, challenge };
}

export function generateState(): string {
  return base64urlEncode(crypto.getRandomValues(new Uint8Array(16)).buffer as ArrayBuffer);
}

// ── Authorize URL ─────────────────────────────────────────────────────────────

export function buildAuthorizeUrl({
  provider,
  clientId,
  redirectUri,
  state,
  codeChallenge,
}: {
  provider: OAuthProvider;
  clientId: string;
  redirectUri: string;
  state: string;
  codeChallenge: string;
}): string {
  if (provider === "google") {
    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: "code",
      scope: "openid email profile",
      state,
      code_challenge: codeChallenge,
      code_challenge_method: "S256",
      prompt: "select_account",
    });
    return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
  }

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    scope: "read:user user:email",
    state,
    code_challenge: codeChallenge,
    code_challenge_method: "S256",
  });
  return `https://github.com/login/oauth/authorize?${params.toString()}`;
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
  credentials,
}: {
  code: string;
  codeVerifier: string;
  redirectUri: string;
  credentials: OAuthCredentials;
}): Promise<OAuthUser | { error: string }> {
  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: credentials.clientId,
      client_secret: credentials.clientSecret,
      code,
      code_verifier: codeVerifier,
      grant_type: "authorization_code",
      redirect_uri: redirectUri,
    }),
  });

  const token = (await tokenRes.json().catch(() => null)) as {
    access_token?: string;
    error?: string;
    error_description?: string;
  } | null;

  if (!tokenRes.ok || !token?.access_token) {
    return {
      error:
        token?.error_description ??
        token?.error ??
        "Google rejected the authorization code.",
    };
  }

  const infoRes = await fetch(
    "https://openidconnect.googleapis.com/v1/userinfo",
    { headers: { Authorization: `Bearer ${token.access_token}` } },
  );
  const info = (await infoRes.json().catch(() => null)) as {
    email?: string;
    email_verified?: boolean;
    name?: string;
    picture?: string;
  } | null;

  if (!infoRes.ok || !info?.email) {
    return { error: "Google did not return an email address." };
  }
  if (info.email_verified === false) {
    return { error: "That Google email address is not verified." };
  }

  return {
    email: info.email.toLowerCase(),
    name: info.name || info.email.split("@")[0],
    avatarUrl: info.picture ?? null,
  };
}

async function exchangeGitHubCode({
  code,
  codeVerifier,
  redirectUri,
  credentials,
}: {
  code: string;
  codeVerifier: string;
  redirectUri: string;
  credentials: OAuthCredentials;
}): Promise<OAuthUser | { error: string }> {
  const tokenRes = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({
      client_id: credentials.clientId,
      client_secret: credentials.clientSecret,
      code,
      code_verifier: codeVerifier,
      redirect_uri: redirectUri,
    }),
  });

  const token = (await tokenRes.json().catch(() => null)) as {
    access_token?: string;
    error?: string;
    error_description?: string;
  } | null;

  if (!tokenRes.ok || !token?.access_token) {
    return {
      error:
        token?.error_description ??
        token?.error ??
        "GitHub rejected the authorization code.",
    };
  }

  const headers = {
    Authorization: `Bearer ${token.access_token}`,
    Accept: "application/vnd.github+json",
    "User-Agent": "vertex",
  };

  const userRes = await fetch("https://api.github.com/user", { headers });
  const ghUser = (await userRes.json().catch(() => null)) as {
    login?: string;
    name?: string;
    email?: string | null;
    avatar_url?: string;
  } | null;

  if (!userRes.ok || !ghUser) {
    return { error: "GitHub did not return a user profile." };
  }

  let email = ghUser.email ?? null;
  if (!email) {
    const emailsRes = await fetch("https://api.github.com/user/emails", {
      headers,
    });
    const emails = (await emailsRes.json().catch(() => null)) as
      | Array<{ email: string; primary: boolean; verified: boolean }>
      | null;
    if (!Array.isArray(emails)) {
      return { error: "GitHub did not return an email address." };
    }
    const preferred =
      emails.find((e) => e.primary && e.verified) ??
      emails.find((e) => e.verified);
    email = preferred?.email ?? null;
  }

  if (!email) {
    return {
      error:
        "Your GitHub account has no verified email address. Add one to GitHub and try again.",
    };
  }

  return {
    email: email.toLowerCase(),
    name: ghUser.name || ghUser.login || email.split("@")[0],
    avatarUrl: ghUser.avatar_url ?? null,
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
  const credentials = getOAuthCredentials(provider);
  if ("error" in credentials) return credentials;

  const user =
    provider === "google"
      ? await exchangeGoogleCode({ code, codeVerifier, redirectUri, credentials })
      : await exchangeGitHubCode({ code, codeVerifier, redirectUri, credentials });

  return "error" in user ? user : { user };
}

// ── Prisma profile sync ───────────────────────────────────────────────────────

export type OAuthProfileResult =
  | { id: string; sessionVersion: number }
  | { error: string };

const UNVERIFIED_ACCOUNT_ERROR =
  "This email already has a password account that has not been verified. Verify it from the email we sent, then try again — or use \"Forgot password\" to prove ownership.";

/**
 * Resolves the Profile an OAuth identity may sign in as.
 *
 * Accounts are keyed by email, but a provider-verified email is only proof of
 * ownership of the *address* — not that the person controls an existing,
 * unverified password account someone may have pre-registered with it. So a
 * match against a profile with `emailVerifiedAt = null` is refused instead of
 * linked. Verification (or a password reset, which also proves the address)
 * clears the block.
 */
export async function upsertOAuthProfile(
  user: OAuthUser,
): Promise<OAuthProfileResult> {
  const existing = await prisma.profile.findUnique({
    where: { email: user.email },
    select: { id: true, emailVerifiedAt: true },
  });

  if (existing) {
    if (!existing.emailVerifiedAt) {
      return { error: UNVERIFIED_ACCOUNT_ERROR };
    }
    return prisma.profile.update({
      where: { id: existing.id },
      data: {
        name: user.name,
        ...(user.avatarUrl ? { avatarUrl: user.avatarUrl } : {}),
      },
      select: { id: true, sessionVersion: true },
    });
  }

  try {
    return await prisma.profile.create({
      data: {
        id: crypto.randomUUID(),
        email: user.email,
        name: user.name,
        avatarUrl: user.avatarUrl,
        // The provider already verified this address.
        emailVerifiedAt: new Date(),
      },
      select: { id: true, sessionVersion: true },
    });
  } catch (err: unknown) {
    if (!isUniqueViolation(err)) throw err;

    // A concurrent request claimed the email: re-apply the linking rule rather
    // than assuming the row is safe to attach to.
    const raced = await prisma.profile.findUnique({
      where: { email: user.email },
      select: { id: true, emailVerifiedAt: true },
    });
    if (!raced) throw err;
    if (!raced.emailVerifiedAt) {
      return { error: UNVERIFIED_ACCOUNT_ERROR };
    }
    return prisma.profile.update({
      where: { id: raced.id },
      data: {
        name: user.name,
        ...(user.avatarUrl ? { avatarUrl: user.avatarUrl } : {}),
      },
      select: { id: true, sessionVersion: true },
    });
  }
}
