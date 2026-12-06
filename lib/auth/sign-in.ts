import { prisma } from "../prisma";
import { isEmailDeliveryConfigured } from "../email";
import { verifyPassword } from "./password";
import { setSessionCookie } from "./session";

export type SignInField = "email" | "password";

export type SignInState = {
  status: "idle" | "success" | "error";
  message?: string;
  errors?: Partial<Record<SignInField, string>>;
  /** The credentials are right but the address still needs verification. */
  needsVerification?: boolean;
};

export type SignInInput = {
  email: string;
  password: string;
};

const initialSignInState: SignInState = {
  status: "idle",
};

export function getInitialSignInState() {
  return initialSignInState;
}

function validateSignInInput(input: SignInInput) {
  const errors: SignInState["errors"] = {};
  const email = input.email.trim().toLowerCase();
  const password = input.password;

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    errors.email = "Enter a valid email address.";
  }

  if (password.length < 8) {
    errors.password = "Password must be at least 8 characters.";
  }

  return {
    data: { email, password },
    errors,
    isValid: Object.keys(errors).length === 0,
  };
}

export async function createSignin(input: SignInInput): Promise<SignInState> {
  const validated = validateSignInInput(input);

  if (!validated.isValid) {
    return {
      status: "error",
      errors: validated.errors,
      message: "Check the highlighted fields and try again.",
    };
  }

  const { email, password } = validated.data;

  const profile = await prisma.profile.findUnique({
    where: { email },
    select: {
      id: true,
      passwordHash: true,
      sessionVersion: true,
      emailVerifiedAt: true,
    },
  });

  // Same message for "no such account", "OAuth-only account" and "wrong
  // password" so the response cannot be used to enumerate registered emails.
  const invalidCredentials = {
    status: "error" as const,
    message: "Invalid email or password.",
  };

  if (!profile?.passwordHash) {
    return invalidCredentials;
  }

  const passwordMatches = await verifyPassword(password, profile.passwordHash);
  if (!passwordMatches) {
    return invalidCredentials;
  }

  // The password may be correct, but the address is still unproven. No session
  // is issued until the owner follows the verification link (or resets the
  // password, which proves ownership the same way).
  //
  // Exception: when the deployment has no way to send mail, nobody could ever
  // verify, so blocking sign-in would make every password account unusable.
  // Sign-in is allowed in that configuration; OAuth linking to an unverified
  // profile is still refused in `upsertOAuthProfile`, so the pre-hijack path
  // stays closed.
  if (!profile.emailVerifiedAt && isEmailDeliveryConfigured()) {
    return {
      status: "error",
      message:
        "Verify your email address before signing in. Open the verification link we emailed you — or request a new one.",
      needsVerification: true,
    };
  }

  await setSessionCookie(profile.id, profile.sessionVersion);

  return {
    status: "success",
    message: "Access authorized. Session successfully initialized.",
  };
}

export function formDataToSignInInput(formData: FormData): SignInInput {
  return {
    email: String(formData.get("email") ?? ""),
    password: String(formData.get("password") ?? ""),
  };
}
