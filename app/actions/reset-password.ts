"use server";

import { prisma } from "@/lib/prisma";
import { hashPassword } from "@/lib/auth/password";
import { hashResetToken } from "@/lib/auth/forgot-password";

const INVALID_TOKEN =
  "This reset link is invalid or has expired. Request a new one from the sign-in page.";

export async function resetPassword(
  token: string,
  password: string,
): Promise<void> {
  if (!token) {
    throw new Error(INVALID_TOKEN);
  }
  if (password.length < 8) {
    throw new Error("Password must be at least 8 characters.");
  }

  const record = await prisma.passwordResetToken.findUnique({
    where: { tokenHash: hashResetToken(token) },
    select: { id: true, userId: true, expiresAt: true, usedAt: true },
  });

  if (!record || record.usedAt || record.expiresAt.getTime() <= Date.now()) {
    throw new Error(INVALID_TOKEN);
  }

  const passwordHash = await hashPassword(password);

  await prisma.$transaction([
    prisma.profile.update({
      where: { id: record.userId },
      data: {
        passwordHash,
        // Completing a reset proves control of the address, so an account that
        // was squatted before verification becomes the real owner's.
        emailVerifiedAt: new Date(),
        // Revoke every session issued before this password change.
        sessionVersion: { increment: 1 },
      },
    }),
    prisma.passwordResetToken.update({
      where: { id: record.id },
      data: { usedAt: new Date() },
    }),
    prisma.passwordResetToken.deleteMany({
      where: { userId: record.userId, usedAt: null },
    }),
  ]);
}
