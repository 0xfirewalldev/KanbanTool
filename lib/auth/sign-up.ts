import { prisma } from "../prisma";
import { isUniqueViolation } from "../validation";
import { hashPassword } from "./password";
import { setSessionCookie } from "./session";

export type SignUpField = "name" | "email" | "password";

export type SignUpState = {
  status: "idle" | "success" | "error";
  message?: string;
  errors?: Partial<Record<SignUpField, string>>;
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
    select: { id: true },
  });

  if (existing) {
    return {
      status: "error",
      message: "An account with this email already exists. Try signing in instead.",
    };
  }

  const passwordHash = await hashPassword(password);

  let profileId: string;
  try {
    const profile = await prisma.profile.create({
      data: {
        email,
        name,
        passwordHash,
      },
      select: { id: true },
    });
    profileId = profile.id;
  } catch (err: unknown) {
    if (isUniqueViolation(err)) {
      return {
        status: "error",
        message: "An account with this email already exists. Try signing in instead.",
      };
    }
    throw err;
  }

  await setSessionCookie(profileId);

  return {
    status: "success",
    message: "Account successfully initialized.",
  };
}

export function formDataToSignUpInput(formData: FormData): SignUpInput {
  return {
    name: String(formData.get("name") ?? ""),
    email: String(formData.get("email") ?? ""),
    password: String(formData.get("password") ?? ""),
  };
}
