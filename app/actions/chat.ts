"use server";

import { prisma } from "@/lib/prisma";
import { getSessionUserId } from "@/lib/auth/session";
import { normalizeText } from "@/lib/validation";
import { isTeamAdmin, toMemberProfiles } from "@/lib/roles";
import { revalidatePath } from "next/cache";

async function verifyTeamAccess(teamId: string): Promise<string> {
  const userId = await getSessionUserId();
  if (!userId) {
    throw new Error("You must be logged in to perform this action.");
  }

  const isMember = await prisma.team.findFirst({
    where: { id: teamId, members: { some: { userId } } },
    select: { id: true },
  });
  if (!isMember) {
    throw new Error("You do not have access to this workspace.");
  }
  return userId;
}

export async function getMessages(teamId: string, limit = 100) {
  await verifyTeamAccess(teamId);

  // Return only the newest page of messages, oldest-first. Without a limit a
  // long-lived chat would grow unbounded on every read and poll.
  const capped = Math.min(Math.max(limit, 1), 200);
  const rows = await prisma.message.findMany({
    where: {
      teamId,
    },
    include: {
      sender: {
        select: {
          id: true,
          name: true,
          email: true,
          avatarUrl: true,
        },
      },
    },
    orderBy: {
      createdAt: "desc",
    },
    take: capped,
  });
  return rows.reverse();
}

export async function sendMessage(teamId: string, text: string) {
  const userId = await verifyTeamAccess(teamId);

  const safeText = normalizeText(text, 4000);
  if (!safeText) {
    throw new Error("Message cannot be empty.");
  }

  const message = await prisma.message.create({
    data: {
      text: safeText,
      teamId,
      senderId: userId,
    },
    include: {
      sender: {
        select: {
          id: true,
          name: true,
          email: true,
          avatarUrl: true,
        },
      },
    },
  });

  revalidatePath(`/teams/${teamId}/collab`);
  return message;
}

export async function getUserTeams() {
  const userId = await getSessionUserId();
  if (!userId) return [];

  const teams = await prisma.team.findMany({
    where: {
      members: {
        some: { userId },
      },
    },
    include: {
      members: {
        select: {
          role: true,
          user: {
            select: { id: true, name: true, email: true, avatarUrl: true },
          },
        },
      },
    },
    orderBy: {
      createdAt: "asc",
    },
  });

  return teams.map((team) => ({
    ...team,
    members: toMemberProfiles(team.members),
  }));
}

export async function getTeamDetails(teamId: string) {
  await verifyTeamAccess(teamId);

  const team = await prisma.team.findUnique({
    where: { id: teamId },
    include: {
      members: {
        select: {
          role: true,
          user: {
            select: { id: true, name: true, email: true, avatarUrl: true },
          },
        },
        orderBy: { user: { name: "asc" } },
      },
    },
  });

  if (!team) return null;

  return {
    ...team,
    members: toMemberProfiles(team.members),
  };
}

export async function createTeam(name: string) {
  const userId = await getSessionUserId();
  if (!userId) {
    throw new Error("You must be logged in to create a workspace.");
  }

  const safeName = normalizeText(name, 100);
  if (!safeName) {
    throw new Error("Workspace name is required.");
  }

  // Guard: ensure a Profile row exists for this session user.
  // Missing profiles happen when test scripts create Supabase auth users
  // directly, bypassing the sign-up flow that writes the Profile row.
  const existing = await prisma.profile.findUnique({ where: { id: userId } });
  if (!existing) {
    const supabaseUrl =
      process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
    const serviceKey = process.env.SUPABASE_SERVICE_KEY ?? "";

    if (!supabaseUrl || !serviceKey) {
      throw new Error(
        "Your account profile is missing. Please sign out and sign back in to fix this.",
      );
    }

    // Fetch the auth user record from Supabase using the service key
    const res = await fetch(`${supabaseUrl}/auth/v1/admin/users/${userId}`, {
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
      },
    });

    if (!res.ok) {
      // Log the actual Supabase error for debugging
      const errBody = await res.json().catch(() => null);
      console.error("[createTeam] Supabase admin user lookup failed:", {
        status: res.status,
        userId,
        body: errBody,
      });

      // 404 means the auth user was deleted (e.g. leftover test accounts).
      // Clear the stale session so the user is prompted to sign in fresh.
      const { clearSessionCookie } = await import("@/lib/auth/session");
      await clearSessionCookie();

      throw new Error(
        res.status === 404
          ? "This account no longer exists. Please sign up or sign in with a different account."
          : "Your account profile could not be recovered. Please sign out and sign back in.",
      );
    }

    const authUser = (await res.json()) as {
      id: string;
      email: string;
      user_metadata?: { name?: string };
    };

    await prisma.profile.create({
      data: {
        id: authUser.id,
        email: authUser.email,
        name: authUser.user_metadata?.name ?? authUser.email.split("@")[0],
      },
    });
  }

  // Create the team and connect ONLY the creator. Additional members join
  // later via the shareable invite link generated for this workspace.
  const team = await prisma.team.create({
    data: {
      name: safeName,
      creatorId: userId,
      members: {
        create: [{ userId, role: "owner" }],
      },
    },
  });

  // Create initial system welcome message
  await prisma.message.create({
    data: {
      text: `Workspace "${safeName}" has been created! Real-time sync channel is now online.`,
      teamId: team.id,
      senderId: userId,
    },
  });

  revalidatePath("/teams");
  return team;
}

export async function getTeamInviteInfo(teamId: string) {
  const team = await prisma.team.findUnique({
    where: { id: teamId },
    include: {
      creator: {
        select: {
          name: true,
          email: true,
        },
      },
    },
  });

  if (!team) return null;

  // Never expose the creator's email address to unauthenticated visitors.
  return {
    id: team.id,
    name: team.name,
    creatorName: team.creator?.name || "A Vertex user",
  };
}

export async function joinTeamViaInvite(teamId: string) {
  const userId = await getSessionUserId();
  if (!userId) {
    throw new Error("You must be logged in to join a workspace.");
  }

  const team = await prisma.team.findUnique({
    where: { id: teamId },
    include: {
      members: {
        select: { userId: true },
      },
    },
  });

  if (!team) {
    throw new Error(
      "This invite link is invalid or the workspace no longer exists.",
    );
  }

  if (team.members.some((m) => m.userId === userId)) {
    return { success: true };
  }

  const profile = await prisma.profile.findUnique({
    where: { id: userId },
    select: { name: true, email: true },
  });

  await prisma.$transaction([
    // Idempotent: a duplicate join must not create a second membership.
    prisma.teamMember.upsert({
      where: { teamId_userId: { teamId, userId } },
      create: { teamId, userId, role: "member" },
      update: {},
    }),
    prisma.message.create({
      data: {
        text: `${profile?.name || profile?.email || "A new member"} joined the workspace via invite link.`,
        teamId,
        senderId: userId,
      },
    }),
  ]);

  revalidatePath("/teams");
  revalidatePath(`/teams/${teamId}/collab`);
  revalidatePath("/home");

  return { success: true };
}

export async function removeTeamMember(teamId: string, memberId: string) {
  const userId = await getSessionUserId();
  if (!userId) {
    throw new Error("You must be logged in to perform this action.");
  }

  const team = await prisma.team.findUnique({
    where: { id: teamId },
    select: { id: true, creatorId: true },
  });

  if (!team) {
    throw new Error("Workspace not found.");
  }

  if (memberId === team.creatorId) {
    throw new Error(
      "The creator cannot leave the workspace. You can delete the workspace in settings.",
    );
  }

  const target = await prisma.teamMember.findUnique({
    where: { teamId_userId: { teamId, userId: memberId } },
    select: { role: true },
  });
  if (!target) {
    throw new Error("This person is not a member of the workspace.");
  }

  const actorMembership = await prisma.teamMember.findUnique({
    where: { teamId_userId: { teamId, userId } },
    select: { role: true },
  });
  const actorRole =
    userId === team.creatorId ? "owner" : (actorMembership?.role ?? "member");

  const isLeavingSelf = userId === memberId;
  const canModerate = isTeamAdmin(actorRole);

  // A member can leave; owners and admins can remove others.
  if (!isLeavingSelf && !canModerate) {
    throw new Error("You do not have permission to remove this member.");
  }
  if (canModerate && !isLeavingSelf && target.role === "admin") {
    throw new Error("Admins cannot remove other admins.");
  }

  // Get profile details of the user being removed to write the message
  const profile = await prisma.profile.findUnique({
    where: { id: memberId },
    select: { name: true, email: true },
  });

  const memberName = profile?.name || profile?.email || "A member";

  await prisma.$transaction([
    prisma.teamMember.delete({
      where: { teamId_userId: { teamId, userId: memberId } },
    }),
    prisma.message.create({
      data: {
        text: isLeavingSelf
          ? `${memberName} left the workspace.`
          : `${memberName} was removed from the workspace by ${
              actorRole === "owner" ? "the owner" : "an admin"
            }.`,
        teamId,
        senderId: userId,
      },
    }),
  ]);

  revalidatePath("/teams");
  revalidatePath(`/teams/${teamId}/collab`);
  revalidatePath(`/teams/${teamId}/members`);
  revalidatePath("/home");

  return { success: true };
}