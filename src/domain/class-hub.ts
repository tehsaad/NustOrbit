import { expandWeekly, type WeeklySlot } from "./timetable";
import { formatInZone } from "./time";

/**
 * Class hub: a class representative (CR) runs a hub for their section, students
 * join with a code, and CR posts (makeup classes, cancellations, quiz and test
 * dates, notices) reach every member's timetable, calendar and alerts. These are
 * dates a CR announced, never predictions. Pure functions, no I/O.
 */

export type ClassRole = "OWNER" | "CO_CR" | "MEMBER";
export type PostKind = "MAKEUP" | "CANCELLED" | "QUIZ" | "TEST" | "NOTICE";

export const POST_KINDS: readonly PostKind[] = ["MAKEUP", "CANCELLED", "QUIZ", "TEST", "NOTICE"];
export const KIND_LABEL: Record<PostKind, string> = { MAKEUP: "Makeup class", CANCELLED: "Class cancelled", QUIZ: "Quiz", TEST: "Test", NOTICE: "Notice" };

// ── Limits (abuse basics) ─────────────────────────────

export const LIMITS = {
  membersPerHub: 400,
  hubsPerUser: 8,
  /** Hubs one person may create per day. */
  createsPerDay: 3,
  /** Join attempts (right or wrong code) per user per 15 minutes. */
  joinsPer15Min: 10,
  /** Posts per CR per hub per day. */
  postsPerDay: 20,
  reportsPerDay: 20,
  /** Distinct member reports that hide a post until the owner restores it. */
  reportsToHide: 3,
  titleMax: 120,
  bodyMax: 1000,
  /** How far ahead a dated post may be. */
  maxDaysAhead: 180,
  /** A makeup or cancelled class can't run longer than this. */
  maxClassHours: 6,
} as const;

export const canPost = (role: ClassRole | null | undefined) => role === "OWNER" || role === "CO_CR";
export const canModerate = canPost;
export const isOwner = (role: ClassRole | null | undefined) => role === "OWNER";

// ── Join codes ───────────────────────────────────────

/** No 0/O, 1/I/L: easy to read out in class or type from a WhatsApp message. */
export const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const CODE_LENGTH = 8;

/** A random code from `bytes` (one byte per character, rejection-free modulo bias is acceptable at 31 symbols × 8). */
export function codeFromBytes(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < CODE_LENGTH; i++) out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  return out;
}

/** "abcd-efgh", " ABCD EFGH " and links ending in ?code=ABCDEFGH all become "ABCDEFGH". Null if it can't be a code. */
export function normalizeCode(input: string): string | null {
  const fromLink = /[?&]code=([^&#\s]+)/i.exec(input)?.[1];
  const raw = (fromLink ?? input).toUpperCase().replace(/[\s-]/g, "");
  if (raw.length !== CODE_LENGTH) return null;
  for (const ch of raw) if (!CODE_ALPHABET.includes(ch)) return null;
  return raw;
}

export const displayCode = (code: string) => `${code.slice(0, 4)}-${code.slice(4)}`;

// ── Posts ────────────────────────────────────────────

export type PostInput = {
  kind: PostKind;
  title: string;
  body?: string | null;
  courseCode?: string | null;
  courseName?: string | null;
  startsAt?: Date | null;
  endsAt?: Date | null;
  room?: string | null;
};

/** Returns a field → message map, empty when the post is valid. */
export function validatePost(p: PostInput, now: Date): Record<string, string> {
  const e: Record<string, string> = {};
  const title = p.title.trim();
  if (title.length < 3) e.title = "Give the post a short title.";
  else if (title.length > LIMITS.titleMax) e.title = `Keep the title under ${LIMITS.titleMax} characters.`;
  if ((p.body ?? "").length > LIMITS.bodyMax) e.body = `Keep the details under ${LIMITS.bodyMax} characters.`;
  if (p.kind === "NOTICE") {
    if (!(p.body ?? "").trim() && title.length < 3) e.body = "Write the notice.";
    return e;
  }
  if (!p.startsAt) {
    e.startsAt = "Pick the date and time.";
    return e;
  }
  if (p.startsAt.getTime() < now.getTime() - 86400_000) e.startsAt = "That date has already passed.";
  if (p.startsAt.getTime() > now.getTime() + LIMITS.maxDaysAhead * 86400_000) e.startsAt = `Pick a date in the next ${LIMITS.maxDaysAhead} days.`;
  const needsEnd = p.kind === "MAKEUP" || p.kind === "CANCELLED";
  if (needsEnd && !p.endsAt) e.endsAt = "Pick the end time.";
  if (p.endsAt) {
    if (p.endsAt <= p.startsAt) e.endsAt = "End must be after the start.";
    else if (needsEnd && p.endsAt.getTime() - p.startsAt.getTime() > LIMITS.maxClassHours * 3600_000) e.endsAt = `A class can't be longer than ${LIMITS.maxClassHours} hours.`;
  }
  if ((p.kind === "MAKEUP" || p.kind === "CANCELLED") && !p.courseCode?.trim() && !p.courseName?.trim()) e.courseCode = "Say which course this class is for.";
  return e;
}

// ── Matching a post to each member's own data ────────

const squash = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "");

type CourseRef = { id: string; code: string | null; name: string };

/** The member's course a post is about: same code ignoring spaces and dashes, else the same name. */
export function matchCourse(courses: CourseRef[], code?: string | null, name?: string | null): CourseRef | null {
  const c = code ? squash(code) : "";
  if (c) {
    const hit = courses.find((x) => x.code && squash(x.code) === c);
    if (hit) return hit;
  }
  const n = name ? name.trim().toLowerCase() : "";
  if (n) return courses.find((x) => x.name.trim().toLowerCase() === n) ?? null;
  return null;
}

/**
 * The member's own weekly class a cancellation is about: the course's slot with an
 * occurrence that overlaps the cancelled time. Returns that occurrence's exact start
 * (cancellation overrides are matched on it), or null when the member has no such class.
 */
export function cancelledOccurrence(slots: (WeeklySlot & { courseId?: string | null })[], courseId: string | null, startsAt: Date, endsAt: Date): { slotId: string; startsAt: Date; endsAt: Date } | null {
  if (!courseId) return null;
  const mine = slots.filter((s) => s.courseId === courseId);
  const occ = expandWeekly(mine, new Date(startsAt.getTime() - 12 * 3600_000), new Date(endsAt.getTime() + 12 * 3600_000));
  const hit = occ.filter((o) => o.startsAt < endsAt && o.endsAt > startsAt).sort((a, b) => Math.abs(a.startsAt.getTime() - startsAt.getTime()) - Math.abs(b.startsAt.getTime() - startsAt.getTime()))[0];
  return hit ? { slotId: hit.slotId, startsAt: hit.startsAt, endsAt: hit.endsAt } : null;
}

/** Stable per-member identity of the rows a post creates (CalendarEvent / ClassSession externalId). */
export const postExternalId = (postId: string) => `hub:${postId}`;

const when = (d: Date, tz: string) => formatInZone(d, tz, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false });
const hm = (d: Date, tz: string) => formatInZone(d, tz, { hour: "2-digit", minute: "2-digit", hour12: false });

export function courseText(p: Pick<PostInput, "courseCode" | "courseName">): string {
  return [p.courseCode?.trim(), p.courseName?.trim()].filter(Boolean).join(" ");
}

/** One line that says when and where, for notifications, the feed and Claude. */
export function postWhen(p: Pick<PostInput, "kind" | "startsAt" | "endsAt" | "room">, tz: string): string {
  if (!p.startsAt) return "";
  const range = p.endsAt && (p.kind === "MAKEUP" || p.kind === "CANCELLED") ? `${when(p.startsAt, tz)}–${hm(p.endsAt, tz)}` : when(p.startsAt, tz);
  return `${range}${p.room?.trim() ? `, ${p.room.trim()}` : ""}`;
}

/** The notification a member gets for a new or changed post. */
export function postNotification(hubName: string, p: PostInput, tz: string, edited = false): { title: string; body: string } {
  const course = courseText(p);
  const head = `${edited ? "Updated: " : ""}${KIND_LABEL[p.kind]}${course ? ` · ${course}` : ""}`;
  const whenLine = postWhen(p, tz);
  const body = [p.title.trim(), whenLine].filter(Boolean).join(", ");
  return { title: `${hubName}: ${head}`, body: p.kind === "NOTICE" && p.body?.trim() ? `${p.title.trim()}. ${p.body.trim()}`.slice(0, 180) : body };
}
