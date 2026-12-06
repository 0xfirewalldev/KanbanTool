/**
 * Transactional email.
 *
 * Configure RESEND_API_KEY + EMAIL_FROM to send through Resend's HTTP API.
 * Without them, development logs the message to the server console so the
 * password-reset flow stays usable; production logs an error instead of
 * leaking anything to the caller.
 */

export type EmailInput = {
  to: string;
  subject: string;
  text: string;
  html?: string;
};

/**
 * Whether this deployment can actually deliver mail. Verification and reset
 * links are only enforceable when it can — otherwise no user could ever prove
 * an address, so the app falls back to password-only sign-in instead of
 * bricking accounts.
 */
export function isEmailDeliveryConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY && process.env.EMAIL_FROM);
}

export async function sendEmail(input: EmailInput): Promise<void> {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;

  if (!apiKey || !from) {
    if (process.env.NODE_ENV !== "production") {
      console.info(
        `[email] not configured — message not sent.\n  to: ${input.to}\n  subject: ${input.subject}\n  body: ${input.text}`,
      );
    } else {
      console.error(
        "[email] RESEND_API_KEY and EMAIL_FROM are required to send mail.",
      );
    }
    return;
  }

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: input.to,
        subject: input.subject,
        text: input.text,
        ...(input.html ? { html: input.html } : {}),
      }),
    });

    if (!res.ok) {
      console.error("[email] Resend rejected the message:", res.status);
    }
  } catch (err) {
    // Never surface transport details to the request handler.
    console.error("[email] send failed:", err);
  }
}
