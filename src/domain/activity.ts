/**
 * "What's new" change detection. A snapshot of the student's university data
 * (marks, assignments/submissions, official grades) is taken before and after a
 * sync; the difference becomes activity events. Pure functions, no I/O.
 */

export type Source = "LMS" | "QALAM";

export type MarkSnap = {
  key: string;
  source: Source;
  courseId: string | null;
  course: string | null;
  title: string;
  obtained: number | null;
  max: number;
  weightPct: number | null;
  classAverage: number | null;
};

export type AssignmentSnap = {
  key: string;
  source: Source;
  courseId: string | null;
  course: string | null;
  title: string;
  dueAt: Date | null;
  status: string;
  obtained: number | null;
  max: number | null;
};

export type GradeSnap = { key: string; source: Source; courseId: string | null; course: string | null; term: string | null; letter: string | null; points: number | null };

export type Snapshot = { marks: MarkSnap[]; assignments: AssignmentSnap[]; grades: GradeSnap[] };

export type ActivityKind = "NEW_MARK" | "MARK_CHANGED" | "NEW_ASSIGNMENT" | "SUBMISSION_CHANGED" | "GRADE_POSTED";

export type ActivityDraft = { kind: ActivityKind; source: Source; courseId: string | null; entityKey: string; title: string; detail: string | null; url: string };

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0+$/, "").replace(/\.$/, ""));
const pct = (o: number, m: number) => `${fmt(Math.round((o / m) * 1000) / 10)}%`;
const prefix = (course: string | null) => (course ? `${course} · ` : "");

const STATUS_LABEL: Record<string, string> = {
  UNKNOWN: "Unknown",
  NOT_SUBMITTED: "Not submitted",
  SUBMITTED: "Submitted",
  GRADED: "Graded",
  LATE: "Submitted late",
  MISSING: "Missing",
};
const statusLabel = (s: string) => STATUS_LABEL[s] ?? s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, " ");

/** "8/10 (80%) · weight 3.33% → +2.67 pts of course · class avg 6.5" */
export function markDetail(m: Pick<MarkSnap, "obtained" | "max" | "weightPct" | "classAverage">): string {
  const parts: string[] = [];
  if (m.obtained != null) parts.push(`${fmt(m.obtained)}/${fmt(m.max)} (${pct(m.obtained, m.max)})`);
  if (m.weightPct != null) {
    const earned = m.obtained != null ? ` → ${fmt(Math.round((m.obtained / m.max) * m.weightPct * 100) / 100)} of ${fmt(m.weightPct)} course points` : "";
    parts.push(`weight ${fmt(m.weightPct)}%${earned}`);
  } else parts.push("weight not published");
  if (m.classAverage != null) parts.push(`class avg ${fmt(m.classAverage)}/${fmt(m.max)}`);
  return parts.join(" · ");
}

export function diffSnapshots(before: Snapshot, after: Snapshot, tz = "Asia/Karachi"): ActivityDraft[] {
  const when = new Intl.DateTimeFormat("en-GB", { timeZone: tz, weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  const out: ActivityDraft[] = [];
  const prevMarks = new Map(before.marks.map((m) => [m.key, m]));
  for (const m of after.marks) {
    const p = prevMarks.get(m.key);
    if (m.obtained == null) continue;
    if (!p || p.obtained == null) {
      out.push({ kind: "NEW_MARK", source: m.source, courseId: m.courseId, entityKey: m.key, title: `${prefix(m.course)}New mark: ${m.title}`, detail: markDetail(m), url: "/marks" });
    } else if (p.obtained !== m.obtained || p.max !== m.max) {
      out.push({
        kind: "MARK_CHANGED",
        source: m.source,
        courseId: m.courseId,
        entityKey: m.key,
        title: `${prefix(m.course)}Mark updated: ${m.title}`,
        detail: `${fmt(p.obtained)}/${fmt(p.max)} → ${markDetail(m)}`,
        url: "/marks",
      });
    }
  }

  const prevAsg = new Map(before.assignments.map((a) => [a.key, a]));
  for (const a of after.assignments) {
    const p = prevAsg.get(a.key);
    if (!p) {
      const due = a.dueAt ? `Due ${when.format(a.dueAt)}` : "No due date";
      out.push({ kind: "NEW_ASSIGNMENT", source: a.source, courseId: a.courseId, entityKey: a.key, title: `${prefix(a.course)}New assignment: ${a.title}`, detail: due, url: "/assignments" });
      continue;
    }
    if (p.status !== a.status) {
      out.push({
        kind: "SUBMISSION_CHANGED",
        source: a.source,
        courseId: a.courseId,
        entityKey: a.key,
        title: `${prefix(a.course)}${a.title}: ${statusLabel(a.status)}`,
        detail: `Submission status ${statusLabel(p.status)} → ${statusLabel(a.status)}`,
        url: "/assignments",
      });
    }
    if (a.obtained != null && a.obtained !== p.obtained) {
      const max = a.max ? `/${fmt(a.max)}${a.max ? ` (${pct(a.obtained, a.max)})` : ""}` : "";
      out.push({
        kind: p.obtained == null ? "NEW_MARK" : "MARK_CHANGED",
        source: a.source,
        courseId: a.courseId,
        entityKey: `${a.key}:grade`,
        title: `${prefix(a.course)}${p.obtained == null ? "Graded" : "Grade updated"}: ${a.title}`,
        detail: `${p.obtained != null ? `${fmt(p.obtained)} → ` : ""}${fmt(a.obtained)}${max}`,
        url: "/assignments",
      });
    }
  }

  const prevGrades = new Map(before.grades.map((g) => [g.key, g]));
  for (const g of after.grades) {
    const p = prevGrades.get(g.key);
    if (!g.letter && g.points == null) continue;
    if (!p || p.letter !== g.letter || p.points !== g.points) {
      out.push({
        kind: "GRADE_POSTED",
        source: g.source,
        courseId: g.courseId,
        entityKey: g.key,
        title: `${prefix(g.course)}Official grade${g.term ? ` (${g.term})` : ""}: ${g.letter ?? fmt(g.points!)}`,
        detail: p && (p.letter || p.points != null) ? `Changed from ${p.letter ?? fmt(p.points!)}` : g.points != null ? `${fmt(g.points)} grade points` : null,
        url: "/marks",
      });
    }
  }
  return out;
}

/** One push/notification line summarising a batch. */
/** Only these reach the phone: marks uploaded or changed, official grades, and new assignments. Submission updates stay in the feed. */
export const NOTIFY_KINDS: ReadonlySet<ActivityKind> = new Set<ActivityKind>(["NEW_MARK", "MARK_CHANGED", "GRADE_POSTED", "NEW_ASSIGNMENT"]);
const MARK_KINDS: ReadonlySet<ActivityKind> = new Set<ActivityKind>(["NEW_MARK", "MARK_CHANGED", "GRADE_POSTED"]);

/** One notification for a sync's notifiable updates, or null when there are none. */
export function summarize(events: Pick<ActivityDraft, "kind" | "title">[]): { title: string; body: string } | null {
  const list = events.filter((e) => NOTIFY_KINDS.has(e.kind));
  if (list.length === 0) return null;
  if (list.length === 1) {
    const e = list[0];
    const title = e.kind === "NEW_ASSIGNMENT" ? "New assignment uploaded" : e.kind === "GRADE_POSTED" ? "Grade posted" : e.kind === "MARK_CHANGED" ? "Mark updated" : "New mark uploaded";
    return { title, body: e.title };
  }
  const marks = list.filter((e) => MARK_KINDS.has(e.kind)).length;
  const asg = list.length - marks;
  const body = [marks && `${marks} mark${marks > 1 ? "s" : ""}`, asg && `${asg} new assignment${asg > 1 ? "s" : ""}`].filter(Boolean).join(" and ");
  return { title: marks && asg ? "New marks and assignments" : marks ? "New marks uploaded" : "New assignments uploaded", body: `${body}. Open Orbit to see them.` };
}
