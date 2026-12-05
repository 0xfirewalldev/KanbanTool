// ─── Server-side validation ─────────────────────────────────────────────────
// Shared by server actions so no client-supplied enum-like or free-text field
// reaches Prisma unchecked.

export const COLUMN_IDS = [
  "backlog",
  "todo",
  "in-progress",
  "review",
  "completed",
] as const;

export const PRIORITIES = ["low", "medium", "high", "critical"] as const;

const DEFAULT_COLUMN = "todo";
const DEFAULT_PRIORITY = "medium";

const MAX_TITLE = 200;
const MAX_LABEL = 40;
const MAX_LABELS = 20;

/** Trims, strips control characters, and caps a free-text field. */
export function normalizeText(value: unknown, maxLength: number): string {
  if (typeof value !== "string") return "";
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .trim()
    .slice(0, maxLength);
}

/** Restricts a column to the known board stages. */
export function normalizeColumn(value: unknown): string {
  return typeof value === "string" &&
    (COLUMN_IDS as readonly string[]).includes(value)
    ? value
    : DEFAULT_COLUMN;
}

/** Restricts a priority to the known levels. */
export function normalizePriority(value: unknown): string {
  return typeof value === "string" &&
    (PRIORITIES as readonly string[]).includes(value)
    ? value
    : DEFAULT_PRIORITY;
}

/** Deduplicates, trims and caps a label list. */
export function normalizeLabels(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const labels = value
    .filter((v): v is string => typeof v === "string")
    .map((v) => normalizeText(v, MAX_LABEL))
    .filter(Boolean);
  return Array.from(new Set(labels)).slice(0, MAX_LABELS);
}

/** Normalizes a required task title, returning "" when it is empty. */
export function normalizeTitle(value: unknown): string {
  return normalizeText(value, MAX_TITLE);
}

/** True when `err` is a Prisma unique-constraint violation (P2002). */
export function isUniqueViolation(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    (err as { code: string }).code === "P2002"
  );
}
