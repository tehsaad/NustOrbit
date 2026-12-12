import type { Metadata } from "next";
import { requireUser } from "@/server/auth/session";
import { db } from "@/server/db";
import { getTimezone } from "@/server/prefs";
import { progressFor } from "@/server/queries/productivity";
import { PageHeader } from "@/components/page-header";
import { SectionCard } from "@/components/section-card";
import { StreakStrip } from "@/components/productivity/streak-strip";
import { courseLabel, fmtDateTime } from "@/lib/format";
import { FocusTimer } from "./focus-timer";

export const metadata: Metadata = { title: "Focus" };

export default async function FocusPage({ searchParams }: { searchParams: Promise<{ task?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const tz = await getTimezone(user.id);
  const [progress, tasks, recent] = await Promise.all([
    progressFor(user.id, tz),
    db.task.findMany({ where: { userId: user.id, status: { not: "DONE" } }, include: { course: { select: { code: true, name: true } } }, orderBy: [{ dueAt: { sort: "asc", nulls: "last" } }, { priority: "asc" }], take: 50 }),
    db.focusSession.findMany({ where: { userId: user.id, endedAt: { not: null } }, include: { task: { select: { title: true } } }, orderBy: { startedAt: "desc" }, take: 8 }),
  ]);
  const options = tasks.map((t) => ({ id: t.id, label: [t.title, t.course ? courseLabel(t.course) : null, t.dueAt ? `due ${fmtDateTime(t.dueAt, tz)}` : null].filter(Boolean).join(" · ") }));

  return (
    <div className="space-y-6">
      <PageHeader title="Focus" description="Work against the clock. Pick a task, set a time limit and lock in." />
      <StreakStrip p={progress} />
      <SectionCard title="Focus timer">
        <FocusTimer tasks={options} initialTaskId={tasks.some((t) => t.id === sp.task) ? sp.task : undefined} />
      </SectionCard>
      {recent.length ? (
        <SectionCard title="Recent sessions">
          <ul className="divide-y text-sm">
            {recent.map((s) => (
              <li key={s.id} className="flex items-center gap-3 py-1.5">
                <span className="min-w-0 flex-1 truncate">{s.task?.title ?? "Free focus"}</span>
                <span className="text-xs text-muted-foreground">{fmtDateTime(s.startedAt, tz)}</span>
                <span className="w-20 text-right tabular-nums">
                  {s.focusedMin}/{s.plannedMin} min
                </span>
                <span className={s.completed ? "w-20 text-right text-xs text-success" : "w-20 text-right text-xs text-muted-foreground"}>{s.completed ? "complete" : "ended early"}</span>
              </li>
            ))}
          </ul>
        </SectionCard>
      ) : null}
    </div>
  );
}
