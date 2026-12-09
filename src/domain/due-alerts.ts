/** Students get one alert per assignment, two days before it is due. */
export const DUE_ALERT_MS = 48 * 3600_000;

type DueItem = {
  title: string;
  dueAt: Date | null;
  createdAt: Date;
  universityStatus?: string;
  course?: { code: string | null; name: string } | null;
};

/**
 * The "due in 2 days" alert for an assignment, or null when it shouldn't get one:
 * no due date, already submitted or graded, or posted less than two days before
 * it's due (the "new assignment" notification already told the student).
 */
export function dueAlertFor(a: DueItem, tz: string): { at: Date; title: string; body: string } | null {
  if (!a.dueAt) return null;
  if (a.universityStatus === "SUBMITTED" || a.universityStatus === "GRADED") return null;
  const at = new Date(a.dueAt.getTime() - DUE_ALERT_MS);
  if (a.createdAt.getTime() > at.getTime()) return null;
  const when = new Intl.DateTimeFormat("en-GB", { timeZone: tz, weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false }).format(a.dueAt);
  const course = a.course ? `${a.course.code ?? a.course.name}: ` : "";
  return { at, title: `Due in 2 days: ${a.title}`, body: `${course}due ${when}. Not submitted yet.` };
}
