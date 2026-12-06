import { prisma } from "../prisma";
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

// Dummy scrypt hash used to keep timing uniform when an account does not exist
// or has no password set (e.g. OAuth-only account).
const DUMMY_PASSWORD_HASH =
  "scrypt$00000000000000000000000000000000$" + "00".repeat(64);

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
    select: { id: true, passwordHash: true },
  });

  const hashToCheck = profile?.passwordHash ?? DUMMY_PASSWORD_HASH;
  const isValid = await verifyPassword(password, hashToCheck);

  if (!profile || !profile.passwordHash || !isValid) {
    return {
      status: "error",
      message: "Invalid email or password.",
    };
  }

  await setSessionCookie(profile.id);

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
