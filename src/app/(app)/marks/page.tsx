import type { Metadata } from "next";
import { BookOpen } from "lucide-react";
import { requireUser } from "@/server/auth/session";
import { db } from "@/server/db";
import { getPrefs } from "@/server/prefs";
import { gpaCourseKey, loadGpa } from "@/server/queries/gpa";
import { PageHeader } from "@/components/page-header";
import { QalamDownNote } from "@/components/qalam-status";
import { EmptyState } from "@/components/empty-state";
import { SectionCard } from "@/components/section-card";
import { SourceBadge } from "@/components/source-badge";
import { CourseMarks } from "@/components/modules/course-marks";
import { GpaPlanner } from "@/components/modules/gpa-planner";
import { GpaGate } from "@/components/privacy/gpa-lock";
import { Badge } from "@/components/ui/badge";
import { courseLabel } from "@/lib/format";

export const metadata: Metadata = { title: "Marks" };

export default async function MarksPage() {
  const user = await requireUser();
  const prefs = await getPrefs(user.id);
  const [courses, gpa] = await Promise.all([
    db.course.findMany({ where: { userId: user.id, archived: false }, include: { assessments: { orderBy: [{ heldAt: "asc" }, { createdAt: "asc" }] } }, orderBy: [{ code: "asc" }, { name: "asc" }] }),
    loadGpa(user.id),
  ]);
  const { grades, inputs: gpaInputs, repeatPolicy, summary } = gpa;
  const gradeById = new Map(grades.map((g) => [g.id, g]));
  const gradedCourseIds = new Set(grades.map((g) => g.courseId));
  const planned = courses
    .filter((c) => !gradedCourseIds.has(c.id))
    .map((c) => ({ id: c.id, courseKey: gpaCourseKey(c), label: courseLabel(c), creditHours: c.creditHours }));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Marks"
        description="Marks and grades exactly as your teachers publish them on Qalam and the LMS. Orbit can't change them."
      />
      <QalamDownNote userId={user.id} />
      {courses.length === 0 ? (
        <EmptyState icon={BookOpen} title="No marks yet" description="Marks appear here once your teachers publish them on Qalam or the LMS." />
      ) : (
        courses.map((c) => <CourseMarks key={c.id} course={c} assessments={c.assessments} defaultTarget={prefs.defaultTargetPct} />)
      )}

      <SectionCard title="Official grades, semester GPA & CGPA">
        <GpaGate>
        {grades.length === 0 ? (
          <p className="text-sm text-muted-foreground">Official grades and your GPA appear here once results are published on Qalam.</p>
        ) : (
          <div className="space-y-4">
            {summary.terms.map((t) => (
              <div key={t.term}>
                <div className="flex flex-wrap items-baseline gap-x-3">
                  <h3 className="text-sm font-semibold">{t.term}</h3>
                  <span className="text-xs text-muted-foreground">
                    SGPA {t.sgpa != null ? <span className="font-semibold text-foreground">{t.sgpa.toFixed(2)}</span> : "— (needs grade points and credit hours)"}
                    {t.credits > 0 ? ` · ${t.credits} cr` : null}
                  </span>
                </div>
                <ul className="mt-1 divide-y text-sm">
                  {t.rows.map((r) => {
                    const g = gradeById.get(r.id)!;
                    return (
                      <li key={r.id} className={r.inCgpa || !r.supersededBy ? "flex items-center gap-2 py-1.5" : "flex items-center gap-2 py-1.5 text-muted-foreground"}>
                        <span className="min-w-0 flex-1 truncate">
                          {courseLabel(g.course)}
                          {r.supersededBy ? (
                            <Badge variant="outline" className="ml-2 align-middle text-[10px]">
                              repeated, not in CGPA
                            </Badge>
                          ) : null}
                        </span>
                        <span className="tabular-nums text-muted-foreground">{g.course.creditHours ?? "?"} cr</span>
                        <span className="w-10 text-right font-semibold">{g.letter ?? "—"}</span>
                        <span className="w-12 text-right tabular-nums" title={r.origin === "scale" ? "From your confirmed grade scale" : r.origin === "no-points" ? "No grade points (not in GPA)" : undefined}>
                          {r.points != null ? r.points.toFixed(2) : r.origin === "no-points" ? "n/a" : "—"}
                          {r.origin === "scale" ? <sup className="text-muted-foreground">s</sup> : null}
                        </span>
                        <SourceBadge source={g.source} />
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
            <div className="space-y-1 border-t pt-3 text-sm">
              <p>
                CGPA (from recorded grades): <span className="font-semibold">{summary.cgpa != null ? summary.cgpa.toFixed(2) : "—"}</span>
                {summary.cgpaCredits > 0 ? <span className="text-muted-foreground"> over {summary.cgpaCredits} credit hours</span> : null}
              </p>
              {summary.derivedFromScale > 0 ? (
                <p className="text-xs text-muted-foreground">
                  <sup>s</sup> {summary.derivedFromScale} grade point value{summary.derivedFromScale === 1 ? "" : "s"} came from your confirmed scale
                  {gpa.scaleNote ? ` (${gpa.scaleNote})` : ""}, not the transcript.
                </p>
              ) : null}
              {summary.notes.map((n) => (
                <p key={n} className="text-xs text-muted-foreground">
                  {n}
                </p>
              ))}
              <p className="text-xs text-muted-foreground">Your official CGPA is the one on your transcript.</p>
            </div>
          </div>
        )}
        </GpaGate>
      </SectionCard>

      <SectionCard title="GPA planner">
        <GpaGate>
          <GpaPlanner recorded={gpaInputs} planned={planned} scaleText={gpa.scaleText} repeatPolicy={repeatPolicy} />
        </GpaGate>
      </SectionCard>
    </div>
  );
}
