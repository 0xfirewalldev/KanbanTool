/**
 * Session helpers
 *
 * The cookie value is a signed token:
 *   `<userId>.<expiryEpochMs>.<sessionVersion>.<base64url(HMAC-SHA256(...))>`
 *
 * The signature covers the user id, expiry and session version, so a token
 * cannot be forged or replayed past its expiry. Verification compares in
 * constant time.
 *
 * `sessionVersion` lets the server invalidate every issued cookie for a user
 * (password reset, "sign out everywhere") by incrementing Profile.sessionVersion.
 * The version is checked against the database in getSessionUserId(); the Edge
 * middleware only verifies the signature because it cannot query Prisma.
 *
 * Requires SESSION_SECRET in env (≥32 random chars).
 * Falls back to a dev-only secret so local dev still works, but startup logs a
 * warning so it's never silently insecure in prod.
 */

export const SESSION_COOKIE_NAME = "user_session";
const SEPARATOR = ".";
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 1 week

// ── Crypto helpers ─────────────────────────────────────────────────────────────

function getSecret(): string {
  const secret = process.env.SESSION_SECRET;
  if (!secret) {
    if (process.env.NODE_ENV === "production") {
      throw new Error(
        "SESSION_SECRET env var is required in production. " +
          "Generate one with: openssl rand -hex 32",
      );
    }
    console.warn(
      "[session] SESSION_SECRET is not set. " +
        "Using insecure dev default. Set it in .env before deploying.",
    );
    return "dev-only-insecure-secret-change-me";
  }
  return secret;
}

/**
 * Converts a Uint8Array to a base64url string using only Web APIs.
 * This is intentionally free of Node.js `Buffer` so it runs in both the
 * Node.js runtime (server actions) and the Edge runtime (middleware).
 */
function uint8ToBase64url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

async function hmac(data: string, secret: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(data));
  return uint8ToBase64url(new Uint8Array(sig));
}

async function signToken(userId: string, version: number): Promise<string> {
  const expiry = Date.now() + SESSION_TTL_MS;
  const payload = `${userId}${SEPARATOR}${expiry}${SEPARATOR}${version}`;
  const sig = await hmac(payload, getSecret());
  return `${payload}${SEPARATOR}${sig}`;
}

export type VerifiedToken = { userId: string; version: number };

/** Edge-safe: signature + expiry only. The session version is checked in session-user.ts. */
export async function verifySessionToken(
  token: string,
): Promise<VerifiedToken | null> {
  const sigIdx = token.lastIndexOf(SEPARATOR);
  if (sigIdx === -1) return null;

  const payload = token.slice(0, sigIdx);
  const givenSig = token.slice(sigIdx + 1);
  if (!givenSig) return null;

  const versionIdx = payload.lastIndexOf(SEPARATOR);
  if (versionIdx === -1) return null;
  const version = Number(payload.slice(versionIdx + 1));

  const rest = payload.slice(0, versionIdx);
  const expiryIdx = rest.lastIndexOf(SEPARATOR);
  if (expiryIdx === -1) return null;

  const userId = rest.slice(0, expiryIdx);
  const expiry = Number(rest.slice(expiryIdx + 1));
  if (!userId) return null;
  if (!Number.isFinite(version)) return null;

  // Enforce server-side expiry so a captured cookie cannot outlive its window.
  if (!Number.isFinite(expiry) || expiry <= Date.now()) return null;

  const expectedSig = await hmac(payload, getSecret());
  // Constant-time comparison to prevent timing attacks
  if (givenSig.length !== expectedSig.length) return null;
  let diff = 0;
  for (let i = 0; i < givenSig.length; i++) {
    diff |= givenSig.charCodeAt(i) ^ expectedSig.charCodeAt(i);
  }
  return diff === 0 ? { userId, version } : null;
}

// ── Public API ─────────────────────────────────────────────────────────────────

export async function setSessionCookie(userId: string, version = 0) {
  try {
    const { cookies } = await import("next/headers");
    const cookieStore = await cookies();
    const token = await signToken(userId, version);
    cookieStore.set(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: SESSION_TTL_MS / 1000,
      path: "/",
    });
  } catch {
    // Ignore when run outside Next.js server context (CLI scripts)
  }
}

export async function clearSessionCookie() {
  try {
    const { cookies } = await import("next/headers");
    const cookieStore = await cookies();
    cookieStore.delete(SESSION_COOKIE_NAME);
  } catch {
    // Ignore
  }
}

/**
 * Edge-compatible version for use in middleware.
 * Reads the raw Cookie header rather than importing next/headers,
 * which is not available in the Edge runtime. Signature + expiry only; the
 * session version is enforced wherever data is read.
 */
export async function getSessionUserIdFromCookies(
  cookieHeader: string | null,
): Promise<string | null> {
  if (!cookieHeader) return null;
  const token = cookieHeader
    .split(";")
    .map((c) => c.trim())
    .find((c) => c.startsWith(`${SESSION_COOKIE_NAME}=`))
    ?.slice(SESSION_COOKIE_NAME.length + 1);
  if (!token) return null;
  const verified = await verifySessionToken(token);
  return verified?.userId ?? null;
}
