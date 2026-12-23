import { categoryBreakdown, classComparison, computeStanding, gapToClassAverage, standingFromCategories } from "@/domain/grades";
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
  // Qalam items rarely carry weights of their own; its category weights do.
  const weighted = standingFromCategories(standing, cats);
  const byCategory = weighted !== standing && cats != null;
  const perCategory = new Map<string, number>();
  for (const a of assessments) if (a.categoryName && a.maxMarks > 0) perCategory.set(a.categoryName, (perCategory.get(a.categoryName) ?? 0) + 1);
  const ungraded = cats?.rows.filter((r) => r.graded === 0 && r.weightPct).map((r) => r.name) ?? [];
  const graded = assessments.filter((a) => a.obtainedMarks != null).sort((a, b) => (a.heldAt?.getTime() ?? a.createdAt.getTime()) - (b.heldAt?.getTime() ?? b.createdAt.getTime()));
  const chart = graded.map((a) => ({ label: a.title.slice(0, 14), you: (a.obtainedMarks! / a.maxMarks) * 100, avg: a.classAverage != null ? (a.classAverage / a.maxMarks) * 100 : null }));

  return (
    <section className="orbit-section min-w-0 border-t-2 border-foreground pt-4">
      <header className="flex flex-wrap items-center gap-2">
        <h2 className="font-display text-base font-semibold">{courseLabel(course)}</h2>
        <SourceBadge source={course.source} />
      </header>

      <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <Metric label="Raw percentage" value={pct(standing.rawPct)} hint={`${standing.rawObtained}/${standing.rawMax} marks of graded items, unweighted`} />
        <Metric
          label="Weighted so far"
          value={pct(weighted.weightedPctSoFar)}
          hint={byCategory ? `on the ${weighted.gradedWeight}% of the course graded, by Qalam's category weights` : `on ${weighted.gradedWeight}% graded weight`}
        />
        {byCategory ? (
          <Metric
            label="Class average"
            value={cats.classEstimatedPct != null ? pct(cats.classEstimatedPct) : "—"}
            hint={cats.classEstimatedPct != null ? `weighted, on the same graded ${weighted.gradedWeight}% only (ungraded work not included)` : "not published for every graded category"}
          />
        ) : (
          <Metric
            label="Class average"
            value={vsClass ? pct(vsClass.classPct) : "—"}
            hint={vsClass ? `on the ${vsClass.count === 1 ? "1 graded assessment" : `${vsClass.count} graded assessments`} only; you ${pct(vsClass.youPct)} on the same` : "not published yet"}
          />
        )}
        <Metric
          label="Earned contribution"
          value={`${weighted.earnedPoints} pts`}
          hint={byCategory ? `of ${weighted.gradedWeight} graded points${cats.classPoints != null ? ` (class ${cats.classPoints})` : ""}, out of 100` : "of the 100-point course total"}
        />
        <Metric
          label="Remaining weight"
          value={`${weighted.remainingWeight}%`}
          hint={weighted.maxAttainablePct != null ? `${ungraded.length ? `${ungraded.join(", ")} not graded yet; ` : ""}max attainable ${weighted.maxAttainablePct}%` : "add weights to plan"}
        />
      </dl>

      {cats ? (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr className="border-b text-left text-xs text-muted-foreground">
                <th className="py-2 font-normal">Qalam category</th>
                <th className="py-2 font-normal">Weight</th>
                <th className="py-2 font-normal" title="Qalam's own figure for the category, as shown on Qalam. Unmarked items count as 0 there.">Qalam shows</th>
                <th className="py-2 font-normal">Graded weight</th>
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
                  <td className="py-1.5 tabular-nums text-muted-foreground">{r.shownPct != null && r.graded ? r.shownPct : "—"}</td>
                  <td className="py-1.5 tabular-nums">{r.weightPct != null ? `${r.gradedWeight}%` : "—"}</td>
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
            Weights as Qalam shows them. Graded weight splits a category evenly over its items (4 of 6 quizzes in a 10% category = 6.67%). You and Class avg cover graded items only.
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

      <div className="mt-4 grid gap-4 lg:grid-cols-2 [&>*]:min-w-0">
        <MarksChart data={chart} />
        <TargetPlanner standing={weighted} initialTarget={course.targetPct ?? defaultTarget} id={course.id} />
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
                // Without an item weight, an even share of its Qalam category's weight.
                const share = a.weightPct ?? (a.categoryName && a.categoryWeightPct != null && perCategory.get(a.categoryName) ? a.categoryWeightPct / perCategory.get(a.categoryName)! : null);
                const contrib = p != null && share != null ? (p / 100) * share : null;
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
