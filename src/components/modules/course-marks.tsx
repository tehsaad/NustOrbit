import { categoryBreakdown, classComparison, computeStanding, gapToClassAverage } from "@/domain/grades";
import { SourceBadge } from "@/components/source-badge";
import { MarksChart } from "./marks-chart";
import { TargetPlanner } from "./target-planner";
import { courseLabel, pct } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { Assessment, Course } from "@/generated/prisma/client";

/** A course's marks as Qalam and the LMS publish them. Read-only: marks are set by the course's teachers. */
export function CourseMarks({ course, assessments, defaultTarget }: { course: Course; assessments: Assessment[]; defaultTarget: number | null }) {
  const standing = computeStanding(assessments);
  const vsClass = classComparison(assessments);
  const cats = categoryBreakdown(assessments);
  const graded = assessments.filter((a) => a.obtainedMarks != null).sort((a, b) => (a.heldAt?.getTime() ?? a.createdAt.getTime()) - (b.heldAt?.getTime() ?? b.createdAt.getTime()));
  const chart = graded.map((a) => ({ label: a.title.slice(0, 14), you: (a.obtainedMarks! / a.maxMarks) * 100, avg: a.classAverage != null ? (a.classAverage / a.maxMarks) * 100 : null }));

  return (
    <section className="rounded-2xl border bg-card p-4">
      <header className="flex flex-wrap items-center gap-2">
        <h2 className="font-display text-base font-semibold">{courseLabel(course)}</h2>
        <SourceBadge source={course.source} />
      </header>

      <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <Metric label="Raw percentage" value={pct(standing.rawPct)} hint={`${standing.rawObtained}/${standing.rawMax} marks, unweighted`} />
        <Metric label="Weighted so far" value={pct(standing.weightedPctSoFar)} hint={`on ${standing.gradedWeight}% graded weight`} />
        <Metric
          label="Class average"
          value={vsClass ? pct(vsClass.classPct) : "—"}
          hint={vsClass ? `you ${pct(vsClass.youPct)} on the same ${vsClass.count === 1 ? "assessment" : `${vsClass.count} assessments`}` : "not published yet"}
        />
        <Metric label="Earned contribution" value={`${standing.earnedPoints} pts`} hint="of the 100-point course total" />
        <Metric label="Remaining weight" value={`${standing.remainingWeight}%`} hint={standing.maxAttainablePct != null ? `max attainable ${standing.maxAttainablePct}%` : "add weights to plan"} />
      </dl>

      {cats ? (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[560px] text-sm">
            <thead>
              <tr className="border-b text-left text-xs text-muted-foreground">
                <th className="py-2 font-normal">Qalam category</th>
                <th className="py-2 font-normal">Weight</th>
                <th className="py-2 font-normal">Qalam total</th>
                <th className="py-2 font-normal">Graded</th>
                <th className="py-2 font-normal">You</th>
                <th className="py-2 font-normal">Class avg</th>
              </tr>
            </thead>
            <tbody>
              {cats.rows.map((r) => (
                <tr key={r.name} className="border-b last:border-0">
                  <td className="py-1.5 font-medium">{r.name}</td>
                  <td className="py-1.5 tabular-nums">{r.weightPct != null ? `${r.weightPct}%` : "—"}</td>
                  <td className="py-1.5 tabular-nums">{r.shownPct != null && r.graded ? `${r.shownPct} pts` : "—"}</td>
                  <td className="py-1.5 tabular-nums text-muted-foreground">
                    {r.graded}/{r.total}
                  </td>
                  <td className="py-1.5 tabular-nums">{pct(r.youPct)}</td>
                  <td className={cn("py-1.5 tabular-nums", r.youPct != null && r.classPct != null && (r.youPct >= r.classPct ? "text-success" : "text-destructive"))}>{r.classPct != null ? pct(r.classPct) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-1 text-[11px] text-muted-foreground">
            Weights and totals exactly as Qalam shows them.
            {cats.qalamPoints != null ? ` Qalam total so far: ${cats.qalamPoints} of ${cats.gradedWeight} graded points (${cats.totalWeight}% of the course listed).` : ""}
          </p>
        </div>
      ) : null}

      {standing.warnings.length ? (
        <ul className="mt-3 space-y-1 text-xs text-warning">
          {standing.warnings.map((w) => (
            <li key={w}>⚠ {w}</li>
          ))}
        </ul>
      ) : null}

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <MarksChart data={chart} />
        <TargetPlanner standing={standing} initialTarget={course.targetPct ?? defaultTarget} id={course.id} />
      </div>

      <div className="mt-4 overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm">
          <thead>
            <tr className="border-b text-left text-xs text-muted-foreground">
              <th className="py-2 font-normal">Assessment</th>
              <th className="py-2 font-normal">Marks</th>
              <th className="py-2 font-normal">%</th>
              <th className="py-2 font-normal">Weight</th>
              <th className="py-2 font-normal">Contribution</th>
              <th className="py-2 font-normal">Class avg</th>
              <th className="py-2 font-normal">vs avg</th>
            </tr>
          </thead>
          <tbody>
            {assessments.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-4 text-center text-muted-foreground">
                  No marks published yet.
                </td>
              </tr>
            ) : (
              assessments.map((a) => {
                const p = a.obtainedMarks != null ? (a.obtainedMarks / a.maxMarks) * 100 : null;
                const contrib = p != null && a.weightPct != null ? (p / 100) * a.weightPct : null;
                const gap = gapToClassAverage(a);
                return (
                  <tr key={a.id} className="border-b last:border-0">
                    <td className="py-2">
                      <div className="flex items-center gap-2">
                        <span className="font-medium">{a.title}</span>
                        <span className="text-[11px] text-muted-foreground">{a.category.toLowerCase()}</span>
                        <SourceBadge source={a.source} />
                      </div>
                    </td>
                    <td className="py-2 tabular-nums">{a.obtainedMarks != null ? `${a.obtainedMarks}/${a.maxMarks}` : <span className="text-muted-foreground">pending/{a.maxMarks}</span>}</td>
                    <td className="py-2 tabular-nums">{pct(p)}</td>
                    <td className="py-2 tabular-nums">{a.weightPct != null ? `${a.weightPct}%` : a.categoryName && a.categoryWeightPct != null ? <span className="text-muted-foreground" title={`${a.categoryName} is ${a.categoryWeightPct}% of the course on Qalam`}>{a.categoryName} {a.categoryWeightPct}%</span> : "—"}</td>
                    <td className="py-2 tabular-nums">{contrib != null ? `${contrib.toFixed(2)} pts` : "—"}</td>
                    <td className="py-2 tabular-nums">
                      {a.classAverage != null ? a.classAverage : "—"}
                    </td>
                    <td className={cn("py-2 tabular-nums", gap != null && (gap >= 0 ? "text-success" : "text-destructive"))}>{gap != null ? `${gap > 0 ? "+" : ""}${gap} pp` : "—"}</td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Metric({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-lg font-semibold tabular-nums">{value}</dd>
      <dd className="text-[11px] text-muted-foreground">{hint}</dd>
    </div>
  );
}
