import { Flame, Timer, CheckCircle2 } from "lucide-react";
import { Progress } from "@/components/ui/progress";

type Progressish = { streak: { current: number; best: number; today: boolean }; dueToday: number; doneToday: number; focusToday: number; focusWeek: number };

/** Streak, today's tasks and focus minutes. Built only from what the student actually finished. */
export function StreakStrip({ p }: { p: Progressish }) {
  const pctToday = p.dueToday ? Math.round((p.doneToday / p.dueToday) * 100) : null;
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      <div className="rounded-2xl border bg-card p-4">
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Flame className="size-3.5 text-orange-500" aria-hidden="true" /> Study streak
        </p>
        <p className="font-display text-3xl font-bold tabular-nums">
          {p.streak.current} <span className="text-base font-medium text-muted-foreground">day{p.streak.current === 1 ? "" : "s"}</span>
        </p>
        <p className="text-[11px] text-muted-foreground">{p.streak.today ? "Today counts. Nice." : p.streak.current ? "Finish a task or a focus session today to keep it." : "Finish a task or a focus session to start one."} Best: {p.streak.best}.</p>
      </div>
      <div className="rounded-2xl border bg-card p-4">
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <CheckCircle2 className="size-3.5 text-success" aria-hidden="true" /> Today&apos;s tasks
        </p>
        <p className="font-display text-3xl font-bold tabular-nums">
          {p.doneToday}/{p.dueToday}
        </p>
        {pctToday != null ? <Progress value={pctToday} className="mt-1 h-1.5" aria-label="Tasks done today" /> : <p className="text-[11px] text-muted-foreground">Nothing scheduled for today yet.</p>}
      </div>
      <div className="rounded-2xl border bg-card p-4">
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Timer className="size-3.5 text-primary" aria-hidden="true" /> Focused time
        </p>
        <p className="font-display text-3xl font-bold tabular-nums">
          {p.focusToday} <span className="text-base font-medium text-muted-foreground">min today</span>
        </p>
        <p className="text-[11px] text-muted-foreground">{p.focusWeek} min in the last 7 days</p>
      </div>
    </div>
  );
}
