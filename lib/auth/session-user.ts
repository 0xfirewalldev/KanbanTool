/**
 * Node-only session lookup.
 *
 * Kept separate from `session.ts` so the Edge middleware bundle never pulls in
 * Prisma/pg: `proxy.ts` imports only the Web Crypto helpers from `session.ts`.
 */

import { cookies } from "next/headers";
import { prisma } from "@/lib/prisma";
import {
  SESSION_COOKIE_NAME,
  verifySessionToken,
} from "@/lib/auth/session";

/**
 * Reads the user's current session version. Returns `undefined` when the check
 * cannot be performed (database unavailable) so a transient outage does not log
 * every user out.
 */
async function getCurrentSessionVersion(
  userId: string,
): Promise<number | undefined> {
  try {
    const profile = await prisma.profile.findUnique({
      where: { id: userId },
      select: { sessionVersion: true },
    });
    return profile?.sessionVersion;
  } catch (err) {
    console.error("[session] session version check failed:", err);
    return undefined;
  }
}

export async function getSessionUserId(): Promise<string | null> {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    if (!token) return null;

    const verified = await verifySessionToken(token);
    if (!verified) return null;

    const currentVersion = await getCurrentSessionVersion(verified.userId);
    // A version bump (password reset) revokes every cookie issued before it.
    if (currentVersion !== undefined && currentVersion !== verified.version) {
      return null;
    }
    return verified.userId;
  } catch {
    if (process.env.NODE_ENV !== "production" && process.env.TEST_USER_ID) {
      return process.env.TEST_USER_ID;
    }
    return null;
  }
}
