"use server";

import { prisma } from "@/lib/prisma";
import { hashPassword, hashToken } from "@/lib/auth/password";

export async function updatePassword(
  token: string,
  password: string,
): Promise<void> {
  if (!token || typeof token !== "string") {
    throw new Error("Invalid or missing reset token.");
  }

  if (typeof password !== "string" || password.length < 8) {
    throw new Error("Password must be at least 8 characters.");
  }

  const tokenHash = hashToken(token);
  const record = await prisma.passwordResetToken.findUnique({
    where: { tokenHash },
    select: { id: true, userId: true, expiresAt: true, usedAt: true },
  });

  if (!record || record.usedAt !== null || record.expiresAt <= new Date()) {
    throw new Error("Could not update password. The link may have expired.");
  }

  const passwordHash = await hashPassword(password);

  await prisma.$transaction([
    prisma.profile.update({
      where: { id: record.userId },
      data: { passwordHash },
    }),
    prisma.passwordResetToken.update({
      where: { id: record.id },
      data: { usedAt: new Date() },
    }),
  ]);
}
