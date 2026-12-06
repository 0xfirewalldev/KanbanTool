import { prisma } from "../prisma";
import { isUniqueViolation } from "../validation";
import { isEmailDeliveryConfigured } from "../email";
import {
  createVerificationToken,
  sendVerificationEmail,
} from "./email-verification";
import { hashPassword } from "./password";
import { setSessionCookie } from "./session";

export type SignUpField = "name" | "email" | "password";

export type SignUpState = {
  status: "idle" | "success" | "error";
  message?: string;
  errors?: Partial<Record<SignUpField, string>>;
  /** True when the account exists but no session was started: the address must
   *  be verified first. */
  requiresVerification?: boolean;
};

export type SignUpInput = {
  name: string;
  email: string;
  password: string;
};

const initialSignUpState: SignUpState = {
  status: "idle",
};

export function getInitialSignUpState() {
  return initialSignUpState;
}

function validateSignUpInput(input: SignUpInput) {
  const errors: SignUpState["errors"] = {};
  const name = input.name.trim();
  const email = input.email.trim().toLowerCase();
  const password = input.password;

  if (name.length < 2) {
    errors.name = "Name must be at least 2 characters.";
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    errors.email = "Enter a valid email address.";
  }

  if (password.length < 8) {
    errors.password = "Password must be at least 8 characters.";
  }

  return {
    data: { name, email, password },
    errors,
    isValid: Object.keys(errors).length === 0,
  };
}

const DUPLICATE_EMAIL =
  "An account with this email already exists. Try signing in instead.";

const VERIFY_MESSAGE =
  "Check your inbox for a verification link (valid for 24 hours). You can sign in once your email is verified.";

/**
 * Password sign-up deliberately does **not** start a session: the address has
 * not been proven yet. Until Profile.emailVerifiedAt is set, no OAuth identity
 * may attach to this account by email match, which is what stops an attacker
 * from pre-claiming a victim's address and inheriting their later OAuth login.
 */
export async function createSignup(input: SignUpInput): Promise<SignUpState> {
  const validated = validateSignUpInput(input);

  if (!validated.isValid) {
    return {
      status: "error",
      errors: validated.errors,
      message: "Check the highlighted fields and try again.",
    };
  }

  const { name, email, password } = validated.data;

  const existing = await prisma.profile.findUnique({
    where: { email },
    select: { id: true, name: true, emailVerifiedAt: true },
  });

  if (existing) {
    // An unverified row may be an abandoned attempt or an address-squatting
    // attempt. Re-send the verification link instead of failing, so the real
    // owner can always claim the account.
    if (!existing.emailVerifiedAt) {
      // Without a mail transport the link cannot be delivered. Never start a
      // session for an existing row here: the caller set a *new* password and
      // has not proven they control the address.
      if (!isEmailDeliveryConfigured()) {
        return {
          status: "error",
          message:
            "This email already has an unverified account on this server. Sign in with the password you used to create it.",
        };
      }

      const token = await createVerificationToken(existing.id);
      await sendVerificationEmail({
        email,
        name: existing.name ?? name,
        token,
      });
      return {
        status: "success",
        message: VERIFY_MESSAGE,
        requiresVerification: true,
      };
    }
    return { status: "error", message: DUPLICATE_EMAIL };
  }

  const passwordHash = await hashPassword(password);

  try {
    const profile = await prisma.profile.create({
      data: {
        id: crypto.randomUUID(),
        email,
        name,
        passwordHash,
        // Explicit null: this account has not proven the address yet.
        emailVerifiedAt: null,
      },
      select: { id: true },
    });

    const token = await createVerificationToken(profile.id);
    await sendVerificationEmail({ email, name, token });

    // No mail transport means no one can verify; start the session so the
    // account is usable. OAuth linking to this unverified row stays refused.
    if (!isEmailDeliveryConfigured()) {
      await setSessionCookie(profile.id, 0);
      return {
        status: "success",
        message:
          "Account created. Email delivery is not configured on this server, so you can use your password right away.",
      };
    }

    return {
      status: "success",
      message: VERIFY_MESSAGE,
      requiresVerification: true,
    };
  } catch (err: unknown) {
    // Two concurrent sign-ups with the same email can race past the pre-check;
    // the unique constraint is the authority.
    if (isUniqueViolation(err)) {
      return { status: "error", message: DUPLICATE_EMAIL };
    }
    throw err;
  }
}

export function formDataToSignUpInput(formData: FormData): SignUpInput {
  return {
    name: String(formData.get("name") ?? ""),
    email: String(formData.get("email") ?? ""),
    password: String(formData.get("password") ?? ""),
  };
}
