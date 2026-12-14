import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Bell, BookOpen, CheckSquare, ClipboardList, GraduationCap, Mail, NotebookPen, Pin, UserCheck } from "lucide-react";
import { requireUser } from "@/server/auth/session";
import { getOverview } from "@/server/queries/overview";
import { db } from "@/server/db";
import { readInboxSummary } from "@/server/integrations/providers/google";
import { describeError } from "@/server/integrations/errors";
import { googleConfigured } from "@/server/env";
import { SectionCard, Muted } from "@/components/section-card";
import { ConnectPrompt } from "@/components/connect-prompt";
import { SourceBadge, SuggestedBadge } from "@/components/source-badge";
import { FreshnessBadge } from "@/components/freshness-badge";
import { QalamDownNote } from "@/components/qalam-status";
import { Countdown } from "@/components/live-clock";
import { Skeleton } from "@/components/ui/skeleton";
import { courseLabel, fmtDate, fmtDateTime } from "@/lib/format";
import { getProvider } from "@/server/integrations/registry";
import { cn } from "@/lib/utils";
import { WhatsNew } from "@/components/whats-new/whats-new";
import { AutoSync } from "@/components/whats-new/auto-sync";
import { SyncNowBar, type SourceState } from "@/components/sync/sync-now-bar";
import { extensionOnly } from "@/server/integrations/providers/lms";
import { LmsStatusBanner } from "@/components/lms-status";
import { TodaySky, type SkyItem } from "@/components/overview/today-sky";
import { DataConsentButton } from "@/components/privacy/data-consent";
import { daysUntil } from "@/domain/alerts";
import { currentCoursePct } from "@/domain/grades";
import { progressFor } from "@/server/queries/productivity";
import { coursesWithStats } from "@/server/queries/courses";
import { StreakStrip } from "@/components/productivity/streak-strip";
import { Target } from "lucide-react";

export const metadata: Metadata = { title: "Overview" };
// Opening the app may re-sync Qalam and the LMS (server action on this page).
export const maxDuration = 120;

export default async function OverviewPage() {
  const user = await requireUser();
  const now = new Date();
  const [o, activity, uniConnections, courses] = await Promise.all([
    getOverview(user.id, now),
    db.activityEvent.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 12 }),
    db.integrationConnection.count({ where: { userId: user.id, provider: { in: ["qalam", "lms"] }, status: { in: ["CONNECTED", "ERROR"] } } }),
    coursesWithStats(user.id),
  ]);
  const progress = await progressFor(user.id, o.tz, now);
  const defaultTarget = o.prefs.defaultTargetPct;
  const targets = courses
    .map((c) => {
      const target = c.targetPct ?? defaultTarget;
      const current = currentCoursePct(c.standing, c.categories);
      return { id: c.id, label: courseLabel(c), target, current, classPct: c.standing.weightedPctSoFar == null && c.categories?.classEstimatedPct != null ? c.categories.classEstimatedPct : (c.vsClass?.classPct ?? null) };
    })
    .filter((t) => t.target != null);
  const gmail = o.connections.find((c) => c.provider === "gmail");
  const sources: SourceState[] = o.connections
    .filter((c) => (c.provider === "qalam" || c.provider === "lms") && c.status !== "DISCONNECTED")
    .sort((a, b) => a.provider.localeCompare(b.provider) * -1)
    .map((c) => ({ provider: c.provider, name: c.provider === "qalam" ? "Qalam" : "LMS", status: c.status, lastSuccessAt: c.lastSuccessAt?.toISOString() ?? null, viaExtension: extensionOnly(c) }));
  const sky: SkyItem[] = o.agenda.map((a) => ({
    id: a.id,
    kind: a.kind,
    title: a.title,
    at: a.at.toISOString(),
    end: a.end?.toISOString(),
    href: a.href,
    cancelled: a.status === "CANCELLED",
    color: a.color,
    colorKey: a.colorKey,
    colorIndex: a.colorIndex,
    room: a.room,
  }));
  const classCount = o.classesToday.filter((c) => c.status === "SCHEDULED").length;
  const hasAcademicData = o.courseCount > 0 || o.classesToday.length > 0 || o.assignments.length > 0;

  return (
    <div className="space-y-6">
      <TodaySky
        items={sky}
        nextDue={o.assignments[0]?.dueAt ? { title: o.assignments[0].title, at: o.assignments[0].dueAt.toISOString() } : null}
        tz={o.tz}
        serverNow={now.getTime()}
        firstName={user.name.split(" ")[0]}
        footer={
          <div className="flex flex-wrap gap-x-7 gap-y-2">
            <Count href="/timetable" n={classCount} label={classCount === 1 ? "class today" : "classes today"} />
            <Count href="/assignments?filter=week" n={o.assignments.length} label="due in the next 7 days" />
            <Count href="/assignments?filter=overdue" n={o.overdueCount} label="overdue" danger />
            <Count href="/tasks" n={o.tasks.length} label={o.tasks.length === 1 ? "task for today" : "tasks for today"} />
          </div>
        }
      />
      <p className="-mt-3 px-2 text-[11px] text-muted-foreground">Class times come from your timetable, not confirmed attendance.</p>

      <SyncNowBar sources={sources} />

      <StreakStrip p={progress} />

      <WhatsNew events={activity} tz={o.tz} connected={uniConnections > 0} autoSync={<AutoSync enabled={uniConnections > 0} />} />

      {!o.prefs.dataConsentAt ? (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-primary/40 bg-primary/5 px-4 py-3 text-sm">
          <p className="min-w-0 flex-1">
            <span className="font-semibold">Orbit isn&apos;t fetching your records.</span> Allow it to store your marks, attendance and assignments so they show up here.
          </p>
          <DataConsentButton allowed={false} />
        </div>
      ) : null}

      {uniConnections > 0 ? <QalamDownNote userId={user.id} /> : null}
      {uniConnections > 0 ? <LmsStatusBanner userId={user.id} /> : null}

      {!hasAcademicData ? (
        <div className="rounded-2xl border border-dashed border-primary/40 p-4 text-sm">
          <p className="font-medium">Your semester isn&apos;t here yet</p>
          <p className="mt-1 text-muted-foreground">
            Orbit fills this in from Qalam and the LMS: courses, timetable, marks, attendance and assignments. Nothing here is typed in by hand, and Orbit never shows sample data as if it were yours.
          </p>
          <div className="mt-3">
            <Link href="/integrations" className="text-primary hover:underline">
              Check Qalam and LMS connections
            </Link>
          </div>
        </div>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-3">
        {/* Deadlines */}
        <SectionCard title="Upcoming deadlines" icon={ClipboardList} href="/assignments" className="lg:col-span-2">
          {o.assignments.length === 0 ? (
            <Muted>No pending deadlines in the next 7 days{o.overdueCount ? `, but ${o.overdueCount} overdue` : ""}.</Muted>
          ) : (
            <ul className="divide-y">
              {o.assignments.map((a) => (
                <li key={a.id} className="flex items-center gap-3 py-2">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{a.title}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {courseLabel(a.course)}, due {fmtDateTime(a.dueAt!, o.tz)}
                    </p>
                  </div>
                  <span className="shrink-0 text-xs font-medium text-warning">
                    <Countdown to={a.dueAt!.toISOString()} />
                  </span>
                  {a.suggested ? <SuggestedBadge /> : null}
                  <SourceBadge source={a.source} />
                </li>
              ))}
            </ul>
          )}
        </SectionCard>

        {/* Exams */}
        <SectionCard title="Exams & quizzes" icon={GraduationCap} href="/calendar">
          {o.exams.length === 0 ? (
            <Muted>No exams or quizzes on your calendar in the next 60 days.</Muted>
          ) : (
            <ul className="space-y-2">
              {o.exams.map((e) => (
                <li key={e.id} className="text-sm">
                  <div className="flex items-center gap-2">
                    <DaysBadge days={daysUntil(e.startsAt, now, o.tz)} />
                    <span className="min-w-0 flex-1 truncate font-medium">{e.title}</span>
                    <SourceBadge source={e.source} />
                  </div>
                  {e.course && <p className="truncate text-xs text-foreground/80">{courseLabel(e.course)}</p>}
                  <p className="text-xs text-muted-foreground">
                    {e.allDay ? (
                      <>{fmtDate(e.startsAt, o.tz)}, time not given</>
                    ) : (
                      <>
                        {fmtDateTime(e.startsAt, o.tz)}, <Countdown to={e.startsAt.toISOString()} />
                      </>
                    )}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>

        {/* Targets */}
        <SectionCard title="Your targets" icon={Target} href="/marks">
          {targets.length === 0 ? (
            <Muted>Set a target per course on the Marks page, or a default one in Settings, to track it here.</Muted>
          ) : (
            <ul className="space-y-2">
              {targets.map((t) => (
                <li key={t.id} className="text-sm">
                  <div className="flex items-baseline gap-2">
                    <span className="min-w-0 flex-1 truncate font-medium">{t.label}</span>
                    <span className="tabular-nums">
                      {t.current != null ? `${t.current.toFixed(1)}%` : "—"} <span className="text-muted-foreground">/ {t.target}%</span>
                    </span>
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    {t.current == null ? "No marks yet" : t.current >= t.target! ? "On track for your target" : `${(t.target! - t.current).toFixed(1)} points below your target so far`}
                    {t.classPct != null ? `, class average ${t.classPct.toFixed(1)}%` : ""}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>

        {/* Recent marks */}
        <SectionCard title="Recent marks" icon={BookOpen} href="/marks">
          {o.recentMarks.length === 0 ? (
            <Muted>No graded assessments yet.</Muted>
          ) : (
            <ul className="space-y-2">
              {o.recentMarks.map((m) => (
                <li key={m.id} className="flex items-center gap-2 text-sm">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{m.title}</p>
                    <p className="truncate text-xs text-muted-foreground">{courseLabel(m.course)}</p>
                  </div>
                  <span className="text-right tabular-nums">
                    <span className="block font-semibold">
                      {m.obtainedMarks}/{m.maxMarks}
                    </span>
                    <span className="block text-[11px] text-muted-foreground">{m.classAverage != null ? `class avg ${m.classAverage}` : "no class avg yet"}</span>
                  </span>
                  <SourceBadge source={m.source} />
                </li>
              ))}
            </ul>
          )}
        </SectionCard>

        {/* Attendance today */}
        <SectionCard title="Today's attendance" icon={UserCheck} href="/attendance">
          {o.attendanceToday.length === 0 ? (
            <Muted>No attendance recorded for today yet.</Muted>
          ) : (
            <ul className="space-y-1.5">
              {o.attendanceToday.map((r) => (
                <li key={r.id} className="flex items-center gap-2 text-sm">
                  <span className="min-w-0 flex-1 truncate">{courseLabel(r.course)}</span>
                  <span className={cn("text-xs font-medium", r.status === "ABSENT" ? "text-destructive" : "text-success")}>{r.status.toLowerCase()}</span>
                  <SourceBadge source={r.source} />
                </li>
              ))}
            </ul>
          )}
        </SectionCard>

        {/* Tasks */}
        <SectionCard title="Tasks due today" icon={CheckSquare} href="/tasks">
          {o.tasks.length === 0 ? (
            <Muted>No open tasks due today.</Muted>
          ) : (
            <ul className="space-y-1.5 text-sm">
              {o.tasks.map((t) => (
                <li key={t.id} className="flex items-center gap-2">
                  <span className={cn("size-2 rounded-full", t.priority === 1 ? "bg-destructive" : t.priority === 2 ? "bg-warning" : "bg-muted-foreground/40")} aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate">{t.title}</span>
                  {t.dueAt && t.dueAt < now ? <span className="text-xs text-destructive">overdue</span> : null}
                </li>
              ))}
            </ul>
          )}
        </SectionCard>

        {/* Email */}
        <SectionCard title="Email" icon={Mail} meta={gmail?.status === "CONNECTED" ? <FreshnessBadge lastSuccessAt={gmail.lastSuccessAt} /> : undefined}>
          {gmail?.status === "CONNECTED" ? (
            <Suspense fallback={<Skeleton className="h-24" />}>
              <InboxCard userId={user.id} />
            </Suspense>
          ) : gmail?.status === "NEEDS_REAUTH" ? (
            <ConnectPrompt title="Gmail needs reconnecting" body="Google access expired or was revoked." cta="Reconnect" />
          ) : (
            googleConfigured() ? (
              <ConnectPrompt title="Gmail not connected" body="Connect Gmail to see unread counts and suggested academic deadlines." />
            ) : (
              <ConnectPrompt
                title="Gmail not available yet"
                body="Google sign-in isn't configured on this deployment, so Gmail can't be connected. See docs/integrations.md."
                cta="View integrations"
              />
            )
          )}
        </SectionCard>

        {/* Notes & reminders */}
        <SectionCard title="Notes & reminders" icon={NotebookPen} href="/notes">
          {o.pinnedNotes.length === 0 && o.reminders.length === 0 && o.deliveries.length === 0 ? (
            <Muted>Pin notes or schedule reminders to see them here.</Muted>
          ) : (
            <div className="space-y-3 text-sm">
              {o.pinnedNotes.map((n) => (
                <Link key={n.id} href={`/notes/${n.id}`} className="flex items-center gap-2 hover:underline">
                  <Pin className="size-3.5 text-muted-foreground" aria-hidden="true" />
                  <span className="truncate">{n.title}</span>
                </Link>
              ))}
              {o.reminders.map((r) => (
                <div key={r.id} className="flex items-center gap-2">
                  <Bell className="size-3.5 text-muted-foreground" aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate">{r.title}</span>
                  <span className="text-xs text-muted-foreground">{fmtDateTime(r.remindAt, o.tz)}</span>
                </div>
              ))}
              {o.deliveries.length ? (
                <div className="border-t pt-2">
                  <p className="mb-1 text-xs font-medium text-muted-foreground">Recently delivered</p>
                  {o.deliveries.map((d) => (
                    <p key={d.id} className="truncate text-xs text-muted-foreground">
                      {d.reminder.title}, {fmtDateTime(d.sentAt!, o.tz)}
                    </p>
                  ))}
                </div>
              ) : null}
              <p className="text-[11px] text-muted-foreground">Orbit reminders are notifications, not phone alarms.</p>
            </div>
          )}
        </SectionCard>
      </div>

      <SourcesStrip connections={o.connections} />
    </div>
  );
}

function DaysBadge({ days }: { days: number }) {
  const label = days <= 0 ? "today" : days === 1 ? "tomorrow" : `${days} days`;
  return (
    <span className={cn("shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-semibold tabular-nums", days <= 2 ? "bg-destructive/15 text-destructive" : days <= 7 ? "bg-warning/15 text-warning" : "bg-muted text-muted-foreground")}>
      {label}
    </span>
  );
}

function Count({ href, n, label, danger }: { href: string; n: number; label: string; danger?: boolean }) {
  return (
    <Link href={href} className="group flex items-baseline gap-1.5">
      <span className={cn("font-display text-2xl font-bold tabular-nums", danger && n > 0 && "text-destructive")}>{n}</span>
      <span className="text-sm text-muted-foreground group-hover:text-foreground group-hover:underline">{label}</span>
    </Link>
  );
}

async function InboxCard({ userId }: { userId: string }) {
  const conn = await db.integrationConnection.findUnique({ where: { userId_provider: { userId, provider: "gmail" } } });
  if (!conn) return null;
  let inbox: Awaited<ReturnType<typeof readInboxSummary>> | null = null;
  let error: string | null = null;
  try {
    inbox = await readInboxSummary(conn, "is:unread newer_than:7d");
  } catch (e) {
    error = describeError(e);
  }
  if (!inbox) return <p className="text-sm text-destructive">Couldn&apos;t load Gmail: {error}</p>;
  const academic = inbox.messages.filter((m) => m.signals.length > 0);
  return (
    <div className="space-y-2 text-sm">
      <p>
        <span className="text-2xl font-semibold tabular-nums">{inbox.unread}</span> <span className="text-muted-foreground">unread in inbox</span>
      </p>
      {academic.slice(0, 3).map((m) => (
        <div key={m.id} className="rounded-md bg-muted/50 px-2 py-1.5">
          <p className="truncate font-medium">{m.subject || "(no subject)"}</p>
          <p className="truncate text-xs text-muted-foreground">Suggested: {m.signals.map((s) => s.kind).join(", ")}</p>
        </div>
      ))}
      <Link href="/integrations/gmail" className="text-xs text-primary hover:underline">
        Open inbox insights
      </Link>
    </div>
  );
}

function SourcesStrip({ connections }: { connections: { provider: string; status: string; lastSuccessAt: Date | null }[] }) {
  if (connections.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2 px-2 text-xs">
      <span className="font-medium text-muted-foreground">Sources</span>
      {connections.map((c) => (
        <span key={c.provider} className="flex items-center gap-2">
          <span className="font-medium">{getProvider(c.provider)?.name ?? c.provider}</span>
          {c.status === "NEEDS_REAUTH" ? <span className="text-destructive">needs reconnect</span> : c.status === "ERROR" ? <span className="text-destructive">error</span> : <FreshnessBadge lastSuccessAt={c.lastSuccessAt} />}
        </span>
      ))}
    </div>
  );
}
