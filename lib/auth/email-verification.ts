import { createHash, randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { sendEmail } from "@/lib/email";

const TTL_MS = 1000 * 60 * 60 * 24; // 24 hours

export function hashVerificationToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** Issues a fresh token, invalidating any previous link for that user. */
export async function createVerificationToken(userId: string): Promise<string> {
  const token = randomBytes(32).toString("base64url");

  await prisma.$transaction([
    prisma.emailVerificationToken.deleteMany({ where: { userId } }),
    prisma.emailVerificationToken.create({
      data: {
        tokenHash: hashVerificationToken(token),
        userId,
        expiresAt: new Date(Date.now() + TTL_MS),
      },
    }),
  ]);

  return token;
}

export async function sendVerificationEmail({
  email,
  name,
  token,
}: {
  email: string;
  name?: string | null;
  token: string;
}): Promise<void> {
  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
  const link = `${appUrl}/verify-email?token=${token}`;
  const greeting = name ? `Hi ${name},` : "Hi,";

  await sendEmail({
    to: email,
    subject: "Verify your Vertex email address",
    text: `${greeting}\n\nConfirm this address to finish setting up your Vertex account (link valid for 24 hours):\n${link}\n\nIf you didn't create this account, you can ignore this email — it cannot be used until the address is verified.`,
    html: `<p>${greeting}</p><p>Confirm this address to finish setting up your Vertex account. The link is valid for 24 hours.</p><p><a href="${link}">Verify my email</a></p><p>If you didn't create this account, you can ignore this email — it cannot be used until the address is verified.</p>`,
  });
}
