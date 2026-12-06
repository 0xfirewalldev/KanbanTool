"use server";

import { headers } from "next/headers";
import { prisma } from "@/lib/prisma";
import { rateLimit } from "@/lib/auth/rate-limit";
import {
  createVerificationToken,
  hashVerificationToken,
  sendVerificationEmail,
} from "@/lib/auth/email-verification";
import { setSessionCookie } from "@/lib/auth/session";

export type VerificationState = {
  status: "success" | "error";
  message: string;
};

const INVALID_LINK =
  "This verification link is invalid or has expired. Request a new one below.";

async function getClientIp(): Promise<string> {
  try {
    const headerStore = await headers();
    const forwarded = headerStore.get("x-forwarded-for");
    if (forwarded) return forwarded.split(",")[0].trim();
  } catch {
    // Ignore outside request context
  }
  return "127.0.0.1";
}

/**
 * Consumes a one-time token, marks the address verified and starts a session.
 * Idempotent: opening an already-used link for a verified account still signs in
 * only if the token row still exists, so links cannot be replayed after the row
 * is deleted.
 */
export async function verifyEmail(token: string): Promise<VerificationState> {
  if (!token) return { status: "error", message: INVALID_LINK };

  const record = await prisma.emailVerificationToken.findUnique({
    where: { tokenHash: hashVerificationToken(token) },
    select: { userId: true, expiresAt: true },
  });

  if (!record || record.expiresAt.getTime() <= Date.now()) {
    return { status: "error", message: INVALID_LINK };
  }

  const profile = await prisma.profile.findUnique({
    where: { id: record.userId },
    select: { id: true, sessionVersion: true, emailVerifiedAt: true },
  });
  if (!profile) return { status: "error", message: INVALID_LINK };

  if (!profile.emailVerifiedAt) {
    await prisma.$transaction([
      prisma.profile.update({
        where: { id: profile.id },
        data: { emailVerifiedAt: new Date() },
      }),
      prisma.emailVerificationToken.deleteMany({
        where: { userId: profile.id },
      }),
    ]);
  }

  await setSessionCookie(profile.id, profile.sessionVersion);

  return {
    status: "success",
    message: "Email verified. You're signed in.",
  };
}

/** Always reports success so it cannot be used to enumerate accounts. */
export async function resendVerification(
  email: string,
): Promise<VerificationState> {
  const trimmed = email.trim().toLowerCase();

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
    return { status: "error", message: "Enter a valid email address." };
  }

  const ip = await getClientIp();
  const check = await rateLimit(`rate:auth:verify:${ip}`, 5, 60_000);
  if (!check.success) {
    return {
      status: "error",
      message: "Too many requests. Please wait a minute and try again.",
    };
  }

  const profile = await prisma.profile.findUnique({
    where: { email: trimmed },
    select: { id: true, name: true, emailVerifiedAt: true },
  });

  // Only unverified accounts need a link; a fresh one replaces any old link.
  if (profile && !profile.emailVerifiedAt) {
    const token = await createVerificationToken(profile.id);
    await sendVerificationEmail({
      email: trimmed,
      name: profile.name,
      token,
    });
  }

  return {
    status: "success",
    message:
      "If that address still needs verification, a new link is on its way.",
  };
}
