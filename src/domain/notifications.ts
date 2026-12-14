/**
 * The notification bell's list: things Orbit found in a sync ("What's new"
 * events) plus reminders built from dates Orbit already has (an unsubmitted
 * deadline in the next day, a quiz or exam in the next three days).
 */
export type BellItem = {
  /** Stable per item; an alert's key changes if its date moves, so it shows again. */
  key: string;
  kind: "mark" | "notice" | "assignment" | "class" | "grade" | "invoice" | "post" | "deadline" | "exam" | "update";
  title: string;
  detail: string | null;
  url: string;
  /** ISO time: when an update was found, or when the deadline or exam is. */
  at: string;
  /** Updates come from the server's seen flag; alerts are marked seen on the device. */
  seen: boolean;
  upcoming: boolean;
};

export const DEADLINE_WINDOW_MS = 24 * 3600_000;
export const EXAM_WINDOW_MS = 3 * 24 * 3600_000;

const KIND: Record<string, BellItem["kind"]> = {
  NEW_MARK: "mark",
  MARK_CHANGED: "mark",
  GRADE_POSTED: "grade",
  SUBMISSION_CHANGED: "assignment",
  NEW_ASSIGNMENT: "assignment",
  NEW_NOTICE: "notice",
  CLASS_CHANGED: "class",
  INVOICE_POSTED: "invoice",
  CLASS_POST: "post",
};

type Course = { code: string | null; name: string } | null;
const prefix = (c: Course) => (c ? `${c.code ?? c.name}: ` : "");

export function hoursLeft(at: Date, now: Date): string {
  const mins = Math.max(0, Math.round((at.getTime() - now.getTime()) / 60000));
  if (mins < 60) return `${mins}m`;
  const h = Math.floor(mins / 60);
  if (h < 48) return `${h}h`;
  return `${Math.round(h / 24)} days`;
}

export function buildBell(
  input: {
    events: { id: string; kind: string; title: string; detail: string | null; url: string | null; createdAt: Date; seenAt: Date | null }[];
    deadlines: { id: string; title: string; dueAt: Date; course: Course }[];
    exams: { id: string; title: string; kind: string; startsAt: Date; allDay?: boolean | null; course: Course }[];
  },
  now: Date,
  seenAlerts: ReadonlySet<string> = new Set(),
): BellItem[] {
  const upcoming: BellItem[] = [];
  for (const d of input.deadlines) {
    if (d.dueAt <= now || d.dueAt.getTime() - now.getTime() > DEADLINE_WINDOW_MS) continue;
    const key = `due:${d.id}:${d.dueAt.getTime()}`;
    upcoming.push({ key, kind: "deadline", title: `Due in ${hoursLeft(d.dueAt, now)}: ${d.title}`, detail: d.course ? prefix(d.course).slice(0, -2) : null, url: "/assignments", at: d.dueAt.toISOString(), seen: seenAlerts.has(key), upcoming: true });
  }
  for (const e of input.exams) {
    if (e.kind !== "QUIZ" && e.kind !== "EXAM") continue;
    if (e.startsAt <= now || e.startsAt.getTime() - now.getTime() > EXAM_WINDOW_MS) continue;
    const key = `exam:${e.id}:${e.startsAt.getTime()}`;
    const label = e.kind === "QUIZ" ? "Quiz" : "Exam";
    upcoming.push({ key, kind: "exam", title: `${label} in ${hoursLeft(e.startsAt, now)}: ${e.title}`, detail: e.course ? prefix(e.course).slice(0, -2) : null, url: "/calendar", at: e.startsAt.toISOString(), seen: seenAlerts.has(key), upcoming: true });
  }
  upcoming.sort((a, b) => a.at.localeCompare(b.at));
  const updates: BellItem[] = input.events.map((e) => ({
    key: `ev:${e.id}`,
    kind: KIND[e.kind] ?? "update",
    title: e.title,
    detail: e.detail,
    url: e.url ?? "/dashboard",
    at: e.createdAt.toISOString(),
    seen: Boolean(e.seenAt),
    upcoming: false,
  }));
  return [...upcoming, ...updates];
}

export const unreadCount = (items: BellItem[]) => items.filter((i) => !i.seen).length;
