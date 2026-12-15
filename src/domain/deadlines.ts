import { dayBounds, weekBounds } from "./time";

export type DueBucket = "overdue" | "today" | "this-week" | "later" | "no-date";

export function dueBucket(dueAt: Date | null | undefined, now: Date, tz: string, weekStartsOn = 1): DueBucket {
  if (!dueAt) return "no-date";
  if (dueAt.getTime() < now.getTime()) return "overdue";
  const today = dayBounds(now, tz);
  if (dueAt < today.end) return "today";
  const week = weekBounds(now, tz, weekStartsOn);
  if (dueAt < week.end) return "this-week";
  return "later";
}

export type AssignmentLike = {
  dueAt: Date | null;
  universityStatus: "UNKNOWN" | "NOT_SUBMITTED" | "SUBMITTED" | "GRADED";
  personalStatus: "TODO" | "IN_PROGRESS" | "DONE";
  /** Where it came from. An LMS item is overdue only when the LMS says it isn't submitted. */
  source?: string;
};

/**
 * Overdue: past due and not submitted. For an LMS item that needs the LMS to say "not
 * submitted": while its status is unknown Orbit can't tell, so it isn't called overdue.
 */
export function isOverdue(a: AssignmentLike, now: Date): boolean {
  if (!a.dueAt || a.dueAt.getTime() >= now.getTime() || isConfirmedSubmitted(a)) return false;
  return a.source !== "LMS" || a.universityStatus === "NOT_SUBMITTED";
}

/** The same rule as a database filter (with `dueAt: { lt: now }`). */
export const overdueWhere = {
  universityStatus: { notIn: ["SUBMITTED", "GRADED"] as ("SUBMITTED" | "GRADED")[] },
  personalStatus: { not: "DONE" as const },
  OR: [{ source: { not: "LMS" as const } }, { universityStatus: "NOT_SUBMITTED" as const }],
};

export type AssignmentFilter = "all" | "pending" | "submitted" | "graded" | "overdue" | "today" | "week";

/** Submitted means a university source confirmed it. The student's own "done" never counts. */
export function isConfirmedSubmitted(a: Pick<AssignmentLike, "universityStatus">): boolean {
  return a.universityStatus === "SUBMITTED" || a.universityStatus === "GRADED";
}

export function matchesFilter(a: AssignmentLike, filter: AssignmentFilter, now: Date, tz: string): boolean {
  const bucket = dueBucket(a.dueAt, now, tz);
  const submitted = isConfirmedSubmitted(a);
  switch (filter) {
    case "all":
      return true;
    case "pending":
      return !submitted;
    case "submitted":
      return a.universityStatus === "SUBMITTED";
    case "graded":
      return a.universityStatus === "GRADED";
    case "overdue":
      return isOverdue(a, now);
    case "today":
      return !submitted && bucket === "today";
    case "week":
      return !submitted && (bucket === "today" || bucket === "this-week");
  }
}
