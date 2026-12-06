import crypto from "node:crypto";
import { prisma } from "@/lib/prisma";
import { hashToken } from "./password";

export type ForgotPasswordState = {
  status: "idle" | "success" | "error";
  message?: string;
};

export type ResetPasswordState = {
  status: "idle" | "success" | "error";
  message?: string;
};

const RESET_TTL_MS = 1000 * 60 * 60; // 1 hour

async function sendResetEmail(to: string, resetUrl: string): Promise<void> {
  const resendApiKey = process.env.RESEND_API_KEY;
  if (!resendApiKey) {
    if (process.env.NODE_ENV !== "production") {
      console.info(`[forgot-password] Password reset link for ${to}: ${resetUrl}`);
    } else {
      console.warn(
        "[forgot-password] RESEND_API_KEY is not set; password reset email was not sent.",
      );
    }
    return;
  }

  const from = process.env.EMAIL_FROM ?? "Vertex <onboarding@resend.dev>";
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${resendApiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from,
      to: [to],
      subject: "Reset your Vertex password",
      html: `<p>You requested a password reset for your Vertex account.</p><p><a href="${resetUrl}">Reset your password</a></p><p>This link expires in 1 hour. If you did not request this, you can safely ignore this email.</p>`,
    }),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    console.error("[forgot-password] Resend API error:", res.status, body);
  }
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
    select: { id: true, email: true },
  });

  if (profile) {
    const rawToken = crypto.randomBytes(32).toString("base64url");
    const tokenHash = hashToken(rawToken);
    const expiresAt = new Date(Date.now() + RESET_TTL_MS);

    await prisma.passwordResetToken.create({
      data: {
        tokenHash,
        userId: profile.id,
        expiresAt,
      },
    });

    const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
    const resetUrl = `${appUrl.replace(/\/$/, "")}/reset-password?token=${encodeURIComponent(rawToken)}`;

    await sendResetEmail(profile.email, resetUrl);
  }

  // Always return success to avoid leaking whether an email is registered.
  return {
    status: "success",
    message:
      "If that email is registered you'll receive a reset link shortly. Check your inbox (and spam folder).",
  };
}
