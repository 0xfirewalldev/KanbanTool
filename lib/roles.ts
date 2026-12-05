// ─── Team roles ─────────────────────────────────────────────────────────────
// Membership is an explicit join table (`TeamMember`) so each member has a role.

export type TeamRole = "owner" | "admin" | "member";

export const TEAM_ROLES = ["owner", "admin", "member"] as const;

/** Normalizes an arbitrary stored role string to a known role. */
export function normalizeRole(value: unknown): TeamRole {
  return value === "owner" || value === "admin" ? value : "member";
}

/** Owners and admins may moderate the workspace. */
export function isTeamAdmin(role: string | null | undefined): boolean {
  return role === "owner" || role === "admin";
}

/** A profile plus its role in one workspace. */
export type TeamMemberProfile = {
  id: string;
  name: string | null;
  email: string;
  avatarUrl: string | null;
  role: TeamRole;
  lastActiveAt?: Date | null;
};

export type TeamMemberRow = {
  role: string;
  user: {
    id: string;
    name: string | null;
    email: string;
    avatarUrl: string | null;
  };
};

/** Flattens `TeamMember` rows (role + user) into profile-with-role objects. */
export function toMemberProfiles(rows: TeamMemberRow[]): TeamMemberProfile[] {
  return rows.map((row) => ({
    ...row.user,
    role: normalizeRole(row.role),
  }));
}
