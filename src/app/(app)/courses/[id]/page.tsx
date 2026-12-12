import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ExternalLink } from "lucide-react";
import { requireUser } from "@/server/auth/session";
import { db } from "@/server/db";
import { getAttendancePolicy, getPrefs } from "@/server/prefs";
import { summarizeAttendance, attendanceOutlook } from "@/domain/attendance";
import { CourseMarks } from "@/components/modules/course-marks";
import { CourseQalam } from "@/components/modules/course-qalam";
import { SectionCard } from "@/components/section-card";
import { SourceBadge } from "@/components/source-badge";
import { Button } from "@/components/ui/button";
import { courseLabel, fmtDateTime, pct } from "@/lib/format";

export const metadata: Metadata = { title: "Course" };
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export default async function CoursePage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const now = new Date();
  const course = await db.course.findFirst({
    where: { id, userId: user.id },
    include: {
      assessments: { orderBy: [{ heldAt: "asc" }, { createdAt: "asc" }] },
      assignments: { orderBy: { dueAt: "asc" } },
      timetable: { orderBy: [{ dayOfWeek: "asc" }, { startTime: "asc" }] },
      attendance: { orderBy: { date: "desc" } },
      notes: { where: { archived: false }, orderBy: { updatedAt: "desc" }, take: 10, select: { id: true, title: true } },
      weightages: { orderBy: [{ component: "asc" }, { weightPct: "desc" }] },
      events: { where: { source: "QALAM", kind: { in: ["QUIZ", "EXAM"] }, startsAt: { gte: new Date(now.getTime() - 86400_000) } }, orderBy: { startsAt: "asc" }, take: 12, select: { id: true, title: true, kind: true, startsAt: true, allDay: true } },
      notices: { orderBy: [{ postedAt: { sort: "desc", nulls: "last" } }], take: 8, select: { id: true, title: true, body: true, postedAt: true, attachmentUrl: true } },
    },
  });
  if (!course) notFound();
  const [prefs, policy] = await Promise.all([getPrefs(user.id), getAttendancePolicy(user.id)]);
  const tz = prefs.timezone;
  const att = summarizeAttendance(course.attendance, policy);
  const threshold = course.attendanceThresholdPct ?? policy.thresholdPct;
  const outlook = attendanceOutlook(att, threshold);
  const fines = course.attendance.reduce((s, a) => s + (a.fine ?? 0), 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <Link href="/courses" className="text-xs text-muted-foreground hover:underline">
            ← Courses
          </Link>
          <h1 className="font-display-tight mt-1 text-3xl font-bold sm:text-4xl">{courseLabel(course)}</h1>
          <p className="text-sm text-muted-foreground">{[course.instructor, course.creditHours != null ? `${course.creditHours} credit hours` : null, course.term].filter(Boolean).join(" · ")}</p>
        </div>
        <SourceBadge source={course.source} />
        {course.url ? (
          <Button asChild size="sm" variant="outline">
            <a href={course.url} target="_blank" rel="noreferrer noopener">
              <ExternalLink /> Course page
            </a>
          </Button>
        ) : null}
      </div>

      <CourseMarks course={course} assessments={course.assessments} defaultTarget={prefs.defaultTargetPct} />

      <CourseQalam weightages={course.weightages} outline={course.outline} dates={course.events} notices={course.notices} tz={tz} />

      <div className="grid gap-4 lg:grid-cols-3">
        <SectionCard title="Assignments" href="/assignments">
          {course.assignments.length === 0 ? (
            <p className="text-sm text-muted-foreground">None.</p>
          ) : (
            <ul className="space-y-1.5 text-sm">
              {course.assignments.slice(0, 10).map((a) => (
                <li key={a.id} className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate">{a.title}</span>
                  <span className="text-xs text-muted-foreground">{a.dueAt ? fmtDateTime(a.dueAt, tz) : "no date"}</span>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>
        <SectionCard title="Attendance" href="/attendance">
          <p className="text-2xl font-semibold tabular-nums">{pct(att.pct)}</p>
          <p className="text-xs text-muted-foreground">
            {att.attended} attended · {att.missed} missed · {att.total} recorded
          </p>
          {fines > 0 ? <p className="mt-1 text-xs font-medium text-destructive">Attendance fines on Qalam: Rs {fines.toLocaleString("en-PK")}</p> : null}
          <p className="mt-2 text-sm">{"message" in outlook ? outlook.message : outlook.kind === "no-threshold" ? "Set your attendance minimum in Settings to see allowances." : "No records yet."}</p>
        </SectionCard>
        <SectionCard title="Weekly classes" href="/timetable">
          {course.timetable.length === 0 ? (
            <p className="text-sm text-muted-foreground">Not in your timetable.</p>
          ) : (
            <ul className="space-y-1 text-sm">
              {course.timetable.map((t) => (
                <li key={t.id}>
                  {DAYS[t.dayOfWeek]} {t.startTime}–{t.endTime} {t.room ? <span className="text-muted-foreground">· {t.room}</span> : null}
                </li>
              ))}
            </ul>
          )}
          {course.notes.length ? (
            <div className="mt-3 border-t pt-2">
              <p className="text-xs font-medium text-muted-foreground">Notes</p>
              {course.notes.map((n) => (
                <Link key={n.id} href={`/notes/${n.id}`} className="block truncate text-sm hover:underline">
                  {n.title}
                </Link>
              ))}
            </div>
          ) : null}
        </SectionCard>
      </div>
    </div>
  );
}
