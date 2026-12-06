"use server";

import { prisma } from "@/lib/prisma";
import { getSessionUserId } from "@/lib/auth/session-user";
import { normalizeText } from "@/lib/validation";
import { revalidatePath } from "next/cache";

const MAX_NAME = 100;
const MAX_BIO = 1000;
const MAX_URL = 2048;
const MAX_DATA_URL = 2_000_000;

/**
 * The avatar may be a remote https image (preset) or an inline data URL
 * (uploaded file, base64). Anything else is rejected.
 */
function normalizeAvatar(value: string | null): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (/^https:\/\//i.test(trimmed) && trimmed.length <= MAX_URL) {
    return trimmed;
  }
  if (/^data:image\//i.test(trimmed) && trimmed.length <= MAX_DATA_URL) {
    return trimmed;
  }
  return null;
}

export async function updateProfile(data: {
  name?: string;
  bio?: string | null;
  avatarUrl?: string | null;
}) {
  const userId = await getSessionUserId();
  if (!userId) {
    throw new Error("You must be logged in to update your profile.");
  }

  const safeData: {
    name?: string;
    bio?: string | null;
    avatarUrl?: string | null;
  } = {};

  if (data.name !== undefined) {
    const name = normalizeText(data.name, MAX_NAME);
    if (!name) {
      throw new Error("Display name is required.");
    }
    safeData.name = name;
  }

  if (data.bio !== undefined) {
    const bio = data.bio === null ? "" : normalizeText(data.bio, MAX_BIO);
    safeData.bio = bio || null;
  }

  if (data.avatarUrl !== undefined) {
    safeData.avatarUrl = normalizeAvatar(data.avatarUrl);
  }

  const updated = await prisma.profile.update({
    where: { id: userId },
    data: safeData,
  });

  revalidatePath("/home");
  revalidatePath("/settings");
  return updated;
}
