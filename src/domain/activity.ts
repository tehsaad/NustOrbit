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

export type NoticeSnap = { key: string; source: Source; courseId: string | null; course: string | null; kind: "NOTIFICATION" | "COURSE_ANNOUNCEMENT"; title: string };
export type SessionSnap = { key: string; source: Source; courseId: string | null; course: string | null; status: string; startsAt: Date; endsAt: Date; room: string | null };
export type InvoiceSnap = { key: string; source: Source; challanId: string; category: string; state: string; amount: number | null; dueDate: Date | null };

export type Snapshot = { marks: MarkSnap[]; assignments: AssignmentSnap[]; grades: GradeSnap[]; notices?: NoticeSnap[]; sessions?: SessionSnap[]; invoices?: InvoiceSnap[] };

export type ActivityKind = "NEW_MARK" | "MARK_CHANGED" | "NEW_ASSIGNMENT" | "SUBMISSION_CHANGED" | "GRADE_POSTED" | "NEW_NOTICE" | "CLASS_CHANGED" | "INVOICE_POSTED" | "CLASS_POST" | "NEW_MATERIAL";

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

  const prevNotices = new Set((before.notices ?? []).map((n) => n.key));
  for (const n of after.notices ?? []) {
    if (prevNotices.has(n.key)) continue;
    out.push({ kind: "NEW_NOTICE", source: n.source, courseId: n.courseId, entityKey: n.key, title: `${prefix(n.course)}${n.kind === "COURSE_ANNOUNCEMENT" ? "Announcement" : "Qalam notification"}: ${n.title}`, detail: null, url: "/notices" });
  }

  const prevSessions = new Map((before.sessions ?? []).map((x) => [x.key, x]));
  for (const x of after.sessions ?? []) {
    const p = prevSessions.get(x.key);
    if (p && p.status === x.status && p.startsAt.getTime() === x.startsAt.getTime() && p.endsAt.getTime() === x.endsAt.getTime()) continue;
    const what = x.status === "CANCELLED" ? "Class cancelled" : "Make-up / rescheduled class";
    out.push({
      kind: "CLASS_CHANGED",
      source: x.source,
      courseId: x.courseId,
      entityKey: `${x.key}:${x.startsAt.getTime()}:${x.status}`,
      title: `${prefix(x.course)}${what}: ${when.format(x.startsAt)}`,
      detail: x.room ? `Room ${x.room}` : null,
      url: "/timetable",
    });
  }

  const prevInv = new Map((before.invoices ?? []).map((i) => [i.key, i]));
  for (const i of after.invoices ?? []) {
    const p = prevInv.get(i.key);
    if (p && p.state === i.state) continue;
    if (!p && i.state !== "UNPAID") continue;
    const label = i.category === "MESS" ? "Mess invoice" : "Fee invoice";
    const amount = i.amount != null ? `Rs ${i.amount.toLocaleString("en-PK")}` : "Amount not shown";
    out.push({
      kind: "INVOICE_POSTED",
      source: i.source,
      courseId: null,
      entityKey: `${i.key}:${i.state}`,
      title: p ? `${label} ${i.challanId}: ${i.state === "PAID" ? "paid" : i.state.toLowerCase()}` : `New ${label.toLowerCase()} ${i.challanId}`,
      detail: [amount, i.dueDate ? `due ${when.format(i.dueDate)}` : null].filter(Boolean).join(" · "),
      url: "/fees",
    });
  }
  return out;
}

/** One push/notification line summarising a batch. */
/** Only these reach the phone: marks uploaded or changed, official grades, and new assignments. Submission updates stay in the feed. */
export const NOTIFY_KINDS: ReadonlySet<ActivityKind> = new Set<ActivityKind>(["NEW_MARK", "MARK_CHANGED", "GRADE_POSTED", "NEW_ASSIGNMENT", "NEW_NOTICE", "CLASS_CHANGED", "INVOICE_POSTED", "CLASS_POST", "NEW_MATERIAL"]);
const MARK_KINDS: ReadonlySet<ActivityKind> = new Set<ActivityKind>(["NEW_MARK", "MARK_CHANGED", "GRADE_POSTED"]);

/** One notification for a sync's notifiable updates, or null when there are none. */
export function summarize(events: Pick<ActivityDraft, "kind" | "title">[]): { title: string; body: string } | null {
  const list = events.filter((e) => NOTIFY_KINDS.has(e.kind));
  if (list.length === 0) return null;
  if (list.length === 1) {
    const e = list[0];
    const title =
      e.kind === "NEW_ASSIGNMENT"
        ? "New assignment uploaded"
        : e.kind === "GRADE_POSTED"
          ? "Grade posted"
          : e.kind === "MARK_CHANGED"
            ? "Mark updated"
            : e.kind === "NEW_NOTICE"
              ? "New Qalam notice"
              : e.kind === "CLASS_CHANGED"
                ? "Class schedule change"
                : e.kind === "INVOICE_POSTED"
                  ? "Fee invoice update"
                  : e.kind === "NEW_MATERIAL"
                    ? "New course material"
                    : "New mark uploaded";
    return { title, body: e.title };
  }
  const marks = list.filter((e) => MARK_KINDS.has(e.kind)).length;
  const asg = list.filter((e) => e.kind === "NEW_ASSIGNMENT").length;
  const classes = list.filter((e) => e.kind === "CLASS_CHANGED").length;
  const notices = list.filter((e) => e.kind === "NEW_NOTICE").length;
  const fees = list.filter((e) => e.kind === "INVOICE_POSTED").length;
  const material = list.filter((e) => e.kind === "NEW_MATERIAL").length;
  const parts = [
    classes && `${classes} class change${classes > 1 ? "s" : ""}`,
    marks && `${marks} mark${marks > 1 ? "s" : ""}`,
    asg && `${asg} new assignment${asg > 1 ? "s" : ""}`,
    notices && `${notices} notice${notices > 1 ? "s" : ""}`,
    fees && `${fees} fee update${fees > 1 ? "s" : ""}`,
    material && `${material} new course material update${material > 1 ? "s" : ""}`,
  ].filter(Boolean) as string[];
  const body = parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : parts[0];
  const title = parts.length > 1 ? (marks && asg && !classes && !notices && !fees ? "New marks and assignments" : "New on Qalam and the LMS") : classes ? "Class schedule changes" : marks ? "New marks uploaded" : asg ? "New assignments uploaded" : notices ? "New Qalam notices" : material ? "New course material" : "Fee invoice updates";
  return { title, body: `${body}. Open Orbit to see them.` };
}
