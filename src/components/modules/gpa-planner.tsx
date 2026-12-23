"use client";

import { useMemo, useState } from "react";
import { computeGpa, parseGradeScale, PLANNED_TERM, planForCgpa, scaleOptions, type GpaInput, type RepeatPolicy } from "@/domain/gpa";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

type PlannedCourse = { id: string; courseKey: string; label: string; creditHours: number | null };

/**
 * Two planners on top of the recorded grades:
 * 1. Target CGPA → SGPA needed over N credit hours.
 * 2. What-if: pick expected letters for courses without a grade → projected SGPA / CGPA.
 * Everything runs in the browser on data already shown; nothing is saved.
 */
export function GpaPlanner({
  recorded,
  planned,
  scaleText,
  repeatPolicy,
}: {
  recorded: GpaInput[];
  planned: PlannedCourse[];
  scaleText: string | null;
  repeatPolicy: RepeatPolicy;
}) {
  const scale = useMemo(() => {
    const p = parseGradeScale(scaleText);
    return p.ok ? p.scale : null;
  }, [scaleText]);
  const current = useMemo(() => computeGpa(recorded, scale, repeatPolicy), [recorded, scale, repeatPolicy]);
  const maxPoints = scale?.maxPoints ?? 4;

  const plannedCredits = planned.reduce((s, c) => s + (c.creditHours ?? 0), 0);
  const [target, setTarget] = useState("");
  const [credits, setCredits] = useState(plannedCredits > 0 ? String(plannedCredits) : "");
  const plan =
    target !== "" && credits !== ""
      ? planForCgpa({ currentCgpa: current.cgpa, currentCredits: current.cgpaCredits, targetCgpa: Number(target), nextCredits: Number(credits), maxPoints })
      : null;

  const [picks, setPicks] = useState<Record<string, string>>({});
  const projection = useMemo(() => {
    if (!scale) return null;
    const hypothetical: GpaInput[] = planned
      .filter((c) => picks[c.id])
      .map((c) => ({ id: `plan-${c.id}`, courseKey: c.courseKey, term: PLANNED_TERM, creditHours: c.creditHours, letter: picks[c.id] }));
    if (hypothetical.length === 0) return null;
    // PLANNED_TERM sorts after every real term, so a planned repeat counts as the latest attempt.
    const all = computeGpa([...recorded, ...hypothetical], scale, repeatPolicy);
    const term = all.terms.find((t) => t.term === PLANNED_TERM);
    return { sgpa: term?.sgpa ?? null, cgpa: all.cgpa, counted: hypothetical.length };
  }, [planned, picks, recorded, scale, repeatPolicy]);

  return (
    <div className="grid gap-6 lg:grid-cols-2 [&>*]:min-w-0">
      <div className="space-y-3">
        <h3 className="text-sm font-semibold">Target CGPA</h3>
        <div className="grid grid-cols-2 gap-3">
          <div className="grid gap-1.5">
            <Label htmlFor="gpa-target">Target CGPA</Label>
            <Input id="gpa-target" type="number" inputMode="decimal" min={0} max={maxPoints} step="0.01" placeholder="3.50" value={target} onChange={(e) => setTarget(e.target.value)} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="gpa-credits">Next credit hours</Label>
            <Input id="gpa-credits" type="number" inputMode="decimal" min={1} max={40} step="0.5" placeholder="18" value={credits} onChange={(e) => setCredits(e.target.value)} />
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          Current: CGPA {current.cgpa != null ? current.cgpa.toFixed(2) : "—"} over {current.cgpaCredits} credit hours. Assumes the new credits don&apos;t replace a repeated
          grade.
        </p>
        {plan ? (
          <p
            role="status"
            className={cn(
              "rounded-md border p-3 text-sm",
              plan.kind === "impossible" && "border-destructive/50 text-destructive",
              plan.kind === "invalid" && "text-muted-foreground",
            )}
          >
            {plan.message}
          </p>
        ) : null}
      </div>

      <div className="space-y-3">
        <h3 className="text-sm font-semibold">What-if this semester</h3>
        {!scale ? (
          <p className="text-sm text-muted-foreground">Confirm a grade scale in Settings to project SGPA from expected letter grades.</p>
        ) : planned.length === 0 ? (
          <p className="text-sm text-muted-foreground">Every active course already has an official grade.</p>
        ) : (
          <>
            <ul className="divide-y text-sm">
              {planned.map((c) => (
                <li key={c.id} className="flex items-center gap-2 py-1.5">
                  <span className="min-w-0 flex-1 truncate">{c.label}</span>
                  <span className="tabular-nums text-muted-foreground">{c.creditHours ?? "?"} cr</span>
                  <select
                    aria-label={`Expected grade for ${c.label}`}
                    className="h-8 rounded-md border bg-background px-2 text-sm"
                    value={picks[c.id] ?? ""}
                    disabled={!c.creditHours}
                    onChange={(e) => setPicks((p) => ({ ...p, [c.id]: e.target.value }))}
                  >
                    <option value="">—</option>
                    {scaleOptions(scale)
                      .filter((o) => o.points != null)
                      .map((o) => (
                        <option key={o.letter} value={o.letter}>
                          {o.letter} ({o.points})
                        </option>
                      ))}
                  </select>
                </li>
              ))}
            </ul>
            <p role="status" className="rounded-md border p-3 text-sm">
              {projection ? (
                <>
                  Projected SGPA <span className="font-semibold">{projection.sgpa?.toFixed(2) ?? "—"}</span> · projected CGPA{" "}
                  <span className="font-semibold">{projection.cgpa?.toFixed(2) ?? "—"}</span>
                  <span className="ml-1 text-xs text-muted-foreground">
                    ({projection.counted} of {planned.length} courses picked)
                  </span>
                </>
              ) : (
                <span className="text-muted-foreground">Pick expected grades to see a projection. Courses without credit hours can&apos;t be projected.</span>
              )}
            </p>
          </>
        )}
      </div>
    </div>
  );
}
