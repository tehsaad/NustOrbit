import type { Metadata } from "next";
import Link from "next/link";
import { Library } from "lucide-react";
import { requireUser } from "@/server/auth/session";
import { coursesWithStats } from "@/server/queries/courses";
import { getTimezone } from "@/server/prefs";
import { PageHeader } from "@/components/page-header";
import { EmptyState } from "@/components/empty-state";
import { SourceBadge } from "@/components/source-badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { fmtDateTime, pct } from "@/lib/format";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Courses" };

export default async function CoursesPage({ searchParams }: { searchParams: Promise<{ archived?: string }> }) {
  const user = await requireUser();
  const showArchived = (await searchParams).archived === "1";
  const [courses, tz] = await Promise.all([coursesWithStats(user.id, showArchived), getTimezone(user.id)]);
  return (
    <div>
      <PageHeader
        title="Courses"
        description="Your enrolled courses with marks, class averages, attendance and the next deadline."
        actions={
          <Button asChild variant="ghost" size="sm">
            <Link href={showArchived ? "/courses" : "/courses?archived=1"}>{showArchived ? "Hide archived" : "Show archived"}</Link>
          </Button>
        }
      />
      {courses.length === 0 ? (
        <EmptyState icon={Library} title="No courses yet" description="Your courses appear here after Orbit's first sync with Qalam and the LMS." />
      ) : (
        <div className="grid gap-x-10 gap-y-10 md:grid-cols-2 xl:grid-cols-3">
          {courses.map((c) => {
            const att = c.attendanceSummary;
            const below = c.threshold != null && att.pct != null && att.pct < c.threshold;
            return (
              <article key={c.id} className={cn("orbit-section flex flex-col border-t-2 border-foreground pt-4 pb-2", c.archived && "opacity-60")}>
                <div className="flex items-start gap-2">
                  <Link href={`/courses/${c.id}`} className="min-w-0 flex-1 hover:underline">
                    {c.code ? <p className="font-mono text-xs text-muted-foreground">{c.code}</p> : null}
                    <h2 className="font-semibold leading-snug">{c.name}</h2>
                  </Link>
                  <SourceBadge source={c.source} />
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  {[c.instructor, c.creditHours != null ? `${c.creditHours} credit hours` : null, c.term].filter(Boolean).join(", ") || "No details yet"}
                </p>
                <dl className="mt-4 grid grid-cols-3 gap-3 text-sm">
                  <div>
                    <dt className="text-xs text-muted-foreground">Your marks</dt>
                    {c.standing.weightedPctSoFar == null && c.categories?.estimatedPct != null ? (
                      <>
                        <dd className="font-semibold tabular-nums">{pct(c.categories.estimatedPct)}</dd>
                        <dd className="text-[11px] text-muted-foreground">on the {c.categories.gradedShare}% graded, by Qalam&apos;s category weights</dd>
                      </>
                    ) : (
                      <>
                        <dd className="font-semibold tabular-nums">{pct(c.standing.weightedPctSoFar)}</dd>
                        <dd className="text-[11px] text-muted-foreground">{c.standing.gradedWeight}% of course graded</dd>
                      </>
                    )}
                    {c.targetPct != null ? <dd className="text-[11px] text-primary">target {c.targetPct}%</dd> : null}
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Class average</dt>
                    {c.standing.weightedPctSoFar == null && c.categories?.classEstimatedPct != null ? (
                      <>
                        <dd className="font-semibold tabular-nums">{pct(c.categories.classEstimatedPct)}</dd>
                        <dd className="text-[11px] text-muted-foreground">on the same graded {c.categories.gradedShare}% only</dd>
                      </>
                    ) : (
                      <>
                        <dd className="font-semibold tabular-nums">{c.vsClass ? pct(c.vsClass.classPct) : "—"}</dd>
                        <dd className="text-[11px] text-muted-foreground">
                          {c.vsClass ? `you ${pct(c.vsClass.youPct)} on the same ${c.vsClass.count === 1 ? "graded assessment" : `${c.vsClass.count} graded assessments`}` : "not published yet"}
                        </dd>
                      </>
                    )}
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Attendance</dt>
                    <dd className={cn("font-semibold tabular-nums", below && "text-destructive")}>{pct(att.pct)}</dd>
                    <dd className="text-[11px] text-muted-foreground">
                      {att.attended}/{att.total} sessions{c.threshold != null ? ` · min ${c.threshold}%` : ""}
                    </dd>
                  </div>
                </dl>
                {att.pct != null ? <Progress value={att.pct} className="mt-3 h-1.5" aria-label="Attendance" /> : null}
                <div className="mt-3 border-t pt-3 text-xs text-muted-foreground">
                  {c.assignments[0] ? (
                    <>
                      Next due: <span className="text-foreground">{c.assignments[0].title}</span>, {fmtDateTime(c.assignments[0].dueAt!, tz)}
                    </>
                  ) : (
                    "No upcoming deadlines"
                  )}
                  {c.grades[0]?.letter ? <span className="ml-2 rounded bg-muted px-1.5 py-0.5 text-foreground">Grade {c.grades[0].letter}</span> : null}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
