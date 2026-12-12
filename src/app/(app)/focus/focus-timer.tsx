"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Lock, Maximize, Pause, Play, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { finishFocus, startFocus } from "@/server/actions/productivity";
import { quoteFor } from "@/domain/quotes";
import { cn } from "@/lib/utils";

type TaskOpt = { id: string; label: string };
type Phase = "setup" | "running" | "paused" | "away" | "done";

const PRESETS = [15, 25, 45, 60, 90];

const mmss = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
};

/**
 * Focus timer with an optional lock-in mode. A web page can't stop you
 * switching tabs, so lock-in goes fullscreen, pauses the timer whenever you
 * leave the tab or window, counts how often you left, and greets you with a
 * line to get back to work.
 */
export function FocusTimer({ tasks, initialTaskId }: { tasks: TaskOpt[]; initialTaskId?: string }) {
  const router = useRouter();
  const [minutes, setMinutes] = useState(25);
  const [taskId, setTaskId] = useState(initialTaskId ?? "");
  const [lockIn, setLockIn] = useState(true);
  const [markDone, setMarkDone] = useState(false);
  const [phase, setPhase] = useState<Phase>("setup");
  const [focusedMs, setFocusedMs] = useState(0);
  const [leftCount, setLeftCount] = useState(0);
  const [quote, setQuote] = useState(() => quoteFor(0));
  const session = useRef<{ id: string; lastTick: number } | null>(null);
  const phaseRef = useRef<Phase>("setup");
  const focusedRef = useRef(0);
  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);
  const totalMs = minutes * 60_000;

  const finish = useCallback(
    async (completed: boolean, focused: number, left: number) => {
      const s = session.current;
      session.current = null;
      if (document.fullscreenElement) await document.exitFullscreen().catch(() => undefined);
      setPhase(completed ? "done" : "setup");
      if (!s) return;
      const r = await finishFocus({ id: s.id, focusedMin: Math.floor(focused / 60_000), leftCount: left, completed, markTaskDone: markDone });
      if (r.ok) toast.success(r.message ?? "Saved");
      else toast.error(r.error);
      router.refresh();
    },
    [markDone, router],
  );

  // Tick: only counts time while running.
  useEffect(() => {
    if (phase !== "running") return;
    const id = setInterval(() => {
      const s = session.current;
      if (!s) return;
      const now = Date.now();
      const next = Math.min(totalMs, focusedRef.current + (now - s.lastTick));
      s.lastTick = now;
      focusedRef.current = next;
      setFocusedMs(next);
      if (next >= totalMs) void finish(true, next, leftCount);
    }, 500);
    return () => clearInterval(id);
  }, [phase, totalMs, finish, leftCount]);

  // Lock-in: leaving the tab, the window or fullscreen pauses the timer.
  useEffect(() => {
    if (!lockIn || (phase !== "running" && phase !== "away")) return;
    const leave = () => {
      if (phaseRef.current !== "running") return;
      phaseRef.current = "away";
      setLeftCount((n) => n + 1);
      setQuote(quoteFor(Date.now() / 1000));
      setPhase("away");
    };
    const onVisibility = () => document.visibilityState === "hidden" && leave();
    const onFullscreen = () => !document.fullscreenElement && leave();
    const onUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    document.addEventListener("visibilitychange", onVisibility);
    document.addEventListener("fullscreenchange", onFullscreen);
    window.addEventListener("blur", leave);
    window.addEventListener("beforeunload", onUnload);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      document.removeEventListener("fullscreenchange", onFullscreen);
      window.removeEventListener("blur", leave);
      window.removeEventListener("beforeunload", onUnload);
    };
  }, [lockIn, phase]);

  async function start() {
    if (lockIn) await document.documentElement.requestFullscreen?.().catch(() => undefined);
    const r = await startFocus({ minutes, taskId: taskId || undefined, lockIn });
    if (!r.ok) {
      toast.error(r.error);
      if (document.fullscreenElement) await document.exitFullscreen().catch(() => undefined);
      return;
    }
    session.current = { id: r.data!.id, lastTick: Date.now() };
    focusedRef.current = 0;
    setFocusedMs(0);
    setLeftCount(0);
    setQuote(quoteFor(Date.now() / 1000));
    setPhase("running");
  }

  async function resume() {
    if (lockIn && !document.fullscreenElement) await document.documentElement.requestFullscreen?.().catch(() => undefined);
    if (session.current) session.current.lastTick = Date.now();
    setPhase("running");
  }

  const remaining = totalMs - focusedMs;
  const running = phase === "running" || phase === "paused" || phase === "away";

  if (!running) {
    return (
      <div className="space-y-4">
        {phase === "done" ? (
          <div className="rounded-xl border border-success/40 bg-success/10 p-3 text-sm">
            <p className="font-semibold">Session complete: {minutes} focused minutes.</p>
            <p className="text-muted-foreground">{leftCount ? `You left the tab ${leftCount} time${leftCount === 1 ? "" : "s"}. Try for zero next time.` : "You didn't leave once. That's a proper lock-in."}</p>
          </div>
        ) : null}
        <div>
          <p className="mb-2 text-sm font-medium">How long?</p>
          <div className="flex flex-wrap gap-2">
            {PRESETS.map((m) => (
              <button key={m} type="button" onClick={() => setMinutes(m)} className={cn("rounded-full border px-3 py-1 text-sm", minutes === m ? "border-primary bg-primary/10 text-primary" : "text-muted-foreground hover:bg-muted")}>
                {m} min
              </button>
            ))}
            <label className="flex items-center gap-1 text-sm text-muted-foreground">
              or
              <input type="number" min={1} max={240} value={minutes} onChange={(e) => setMinutes(Math.max(1, Math.min(240, Number(e.target.value) || 1)))} className="w-16 rounded-md border bg-background px-2 py-1 text-foreground" aria-label="Minutes" />
              min
            </label>
          </div>
        </div>
        <label className="block text-sm">
          <span className="mb-1 block font-medium">Working on</span>
          <select value={taskId} onChange={(e) => setTaskId(e.target.value)} className="w-full rounded-md border bg-background px-2 py-1.5">
            <option value="">No specific task</option>
            {tasks.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" checked={lockIn} onChange={(e) => setLockIn(e.target.checked)} className="mt-0.5 size-4" />
          <span>
            <span className="font-medium">Lock-in mode.</span> <span className="text-muted-foreground">Fullscreen, and the timer stops whenever you switch tab or app. A browser can&apos;t block other tabs, but it can catch you leaving.</span>
          </span>
        </label>
        {taskId ? (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={markDone} onChange={(e) => setMarkDone(e.target.checked)} className="size-4" /> Mark the task done when the timer finishes
          </label>
        ) : null}
        <Button onClick={start} size="lg">
          {lockIn ? <Lock /> : <Play />} Start {minutes}-minute {lockIn ? "lock-in" : "session"}
        </Button>
      </div>
    );
  }

  return (
    <div className={cn("flex flex-col items-center gap-5 py-6 text-center", lockIn && "min-h-[70vh] justify-center")}>
      {phase === "away" ? (
        <div className="max-w-md rounded-2xl border border-warning/50 bg-warning/10 p-4">
          <p className="text-sm font-semibold text-warning">You left the tab, so the timer stopped.</p>
          <p className="mt-2 font-display text-lg">&ldquo;{quote}&rdquo;</p>
        </div>
      ) : (
        <p className="max-w-md font-display text-base text-muted-foreground">&ldquo;{quote}&rdquo;</p>
      )}
      <p className="font-mono text-7xl font-bold tabular-nums tracking-tight sm:text-8xl" aria-live="off">
        {mmss(remaining)}
      </p>
      <Progress value={(focusedMs / totalMs) * 100} className="h-2 w-full max-w-md" aria-label="Session progress" />
      <p className="text-xs text-muted-foreground">
        {tasks.find((t) => t.id === taskId)?.label ?? "Free focus"}
        {lockIn ? ` · lock-in · left ${leftCount}×` : ""}
      </p>
      <div className="flex flex-wrap justify-center gap-2">
        {phase === "running" ? (
          <Button variant="outline" onClick={() => setPhase("paused")}>
            <Pause /> Pause
          </Button>
        ) : (
          <Button onClick={resume}>{lockIn && !document.fullscreenElement ? <Maximize /> : <Play />} Back to it</Button>
        )}
        <Button variant="ghost" onClick={() => finish(false, focusedMs, leftCount)}>
          <Square /> End early
        </Button>
      </div>
    </div>
  );
}
