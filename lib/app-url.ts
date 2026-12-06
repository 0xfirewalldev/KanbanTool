/**
 * Base URL of the app, derived from NEXT_PUBLIC_APP_URL.
 *
 * Trailing slashes are stripped because callers concatenate absolute paths
 * (`${appUrl}/api/auth/callback`). A configured value like
 * `https://example.com/` otherwise yields `https://example.com//api/auth/callback`,
 * which OAuth providers reject with `redirect_uri_mismatch`.
 */
export function getAppUrl(): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim();
  return (configured || "http://localhost:3000").replace(/\/+$/, "");
}
