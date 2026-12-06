import { createHash, randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { sendEmail } from "@/lib/email";

export type ForgotPasswordState = {
  status: "idle" | "success" | "error";
  message?: string;
};

export type ResetPasswordState = {
  status: "idle" | "success" | "error";
  message?: string;
};

const RESET_TTL_MS = 1000 * 60 * 60; // 1 hour

export function hashResetToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

const GENERIC_SUCCESS =
  "If that email is registered you'll receive a reset link shortly. Check your inbox (and spam folder).";

export async function requestPasswordReset(
  email: string,
): Promise<ForgotPasswordState> {
  const trimmed = email.trim().toLowerCase();

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
    return { status: "error", message: "Enter a valid email address." };
  }

  const profile = await prisma.profile.findUnique({
    where: { email: trimmed },
    select: { id: true, name: true },
  });

  // Always report success: confirming whether an address is registered leaks
  // account existence.
  if (profile) {
    const token = randomBytes(32).toString("base64url");
    const expiresAt = new Date(Date.now() + RESET_TTL_MS);

    await prisma.$transaction([
      // Only the newest link stays valid.
      prisma.passwordResetToken.deleteMany({
        where: { userId: profile.id, usedAt: null },
      }),
      prisma.passwordResetToken.create({
        data: { tokenHash: hashResetToken(token), userId: profile.id, expiresAt },
      }),
    ]);

    const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
    const link = `${appUrl}/reset-password?token=${token}`;

    await sendEmail({
      to: trimmed,
      subject: "Reset your Vertex password",
      text: `Hi${profile.name ? ` ${profile.name}` : ""},\n\nUse this link to choose a new password (valid for 1 hour):\n${link}\n\nIf you didn't request this, you can ignore this email.`,
      html: `<p>Hi${profile.name ? ` ${profile.name}` : ""},</p><p>Use the link below to choose a new password. It expires in one hour.</p><p><a href="${link}">Reset your password</a></p><p>If you didn't request this, you can ignore this email.</p>`,
    });
  }

  return { status: "success", message: GENERIC_SUCCESS };
}
