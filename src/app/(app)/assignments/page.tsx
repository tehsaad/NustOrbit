import type { Metadata } from "next";
import Link from "next/link";
import { ClipboardList, ExternalLink } from "lucide-react";
import { requireUser } from "@/server/auth/session";
import { db } from "@/server/db";
import { getTimezone } from "@/server/prefs";
import { dueBucket, isOverdue, matchesFilter, type AssignmentFilter } from "@/domain/deadlines";
import { PageHeader } from "@/components/page-header";
import { EmptyState } from "@/components/empty-state";
import { SourceBadge, SuggestedBadge } from "@/components/source-badge";
import { Button } from "@/components/ui/button";
import { Countdown } from "@/components/live-clock";
import { courseLabel, fmtDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { LmsStatusBanner } from "@/components/lms-status";
import { MilestonesDialog } from "./milestones-dialog";

export const metadata: Metadata = { title: "Assignments" };

const FILTERS: { id: AssignmentFilter; label: string }[] = [
  { id: "pending", label: "Pending" },
  { id: "today", label: "Due today" },
  { id: "week", label: "This week" },
  { id: "overdue", label: "Overdue" },
  { id: "submitted", label: "Submitted" },
  { id: "graded", label: "Graded" },
  { id: "all", label: "All" },
];

const UNI: Record<string, { label: string; className: string }> = {
  UNKNOWN: { label: "LMS status not checked yet", className: "text-muted-foreground" },
  NOT_SUBMITTED: { label: "To do on the LMS", className: "text-warning" },
  SUBMITTED: { label: "Submitted (per LMS)", className: "text-success" },
  GRADED: { label: "Graded (per LMS)", className: "text-success" },
};

export default async function AssignmentsPage({ searchParams }: { searchParams: Promise<{ filter?: string; course?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const filter = (FILTERS.find((f) => f.id === sp.filter)?.id ?? "pending") as AssignmentFilter;
  const [tz, all] = await Promise.all([
    getTimezone(user.id),
    db.assignment.findMany({ where: { userId: user.id, ...(sp.course ? { courseId: sp.course } : {}) }, include: { course: true, submissions: { orderBy: { createdAt: "desc" }, take: 1 } }, orderBy: [{ dueAt: { sort: "asc", nulls: "last" } }] }),
  ]);
  const now = new Date();
  const list = all.filter((a) => matchesFilter(a, filter, now, tz));
  const counts = Object.fromEntries(FILTERS.map((f) => [f.id, all.filter((a) => matchesFilter(a, f.id, now, tz)).length]));

  return (
    <div>
      <PageHeader title="Assignments" description="Assignments as your teachers post them on the LMS, with your submission status. Orbit alerts you 2 days before anything unsubmitted is due." />
      <LmsStatusBanner userId={user.id} />
      <nav aria-label="Filters" className="mb-4 flex gap-1 overflow-x-auto pb-1">
        {FILTERS.map((f) => (
          <Link
            key={f.id}
            href={`/assignments?filter=${f.id}`}
            aria-current={filter === f.id ? "page" : undefined}
            className={cn("shrink-0 rounded-full border px-3 py-1 text-sm", filter === f.id ? "border-primary bg-primary/10 text-primary" : "text-muted-foreground hover:bg-muted")}
          >
            {f.label} <span className="tabular-nums opacity-70">{counts[f.id]}</span>
          </Link>
        ))}
      </nav>
      {list.length === 0 ? (
        <EmptyState icon={ClipboardList} title={all.length === 0 ? "No assignments yet" : "Nothing in this view"} description={all.length === 0 ? "Assignments appear here once your teachers post them on the LMS." : undefined} />
      ) : (
        <ul className="space-y-3">
          {list.map((a) => {
            const bucket = dueBucket(a.dueAt, now, tz);
            const confirmed = a.universityStatus === "SUBMITTED" || a.universityStatus === "GRADED";
            const overdue = isOverdue(a, now);
            const passed = !confirmed && !overdue && bucket === "overdue";
            return (
              <li key={a.id} className={cn("rounded-2xl border bg-card p-4", a.suggested && "border-dashed border-amber-500/50")}>
                <div className="flex flex-wrap items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-medium">{a.title}</h2>
                      <SourceBadge source={a.source} />
                      {a.section ? (
                        <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">Section {a.section.replace(/,/g, ", ")}</span>
                      ) : null}
                      {a.suggested ? <SuggestedBadge /> : null}
                    </div>
                    <p className="text-xs text-muted-foreground">{courseLabel(a.course)}</p>
                  </div>
                  <div className="text-right text-sm">
                    {a.dueAt ? (
                      <>
                        <p className={cn("font-medium", overdue && "text-destructive", passed && "text-muted-foreground", !confirmed && bucket === "today" && "text-warning")}>
                          {a.opensAt && a.opensAt > now ? <Countdown to={a.opensAt.toISOString()} prefix="opens in " /> : overdue ? "Overdue" : passed ? "Due date passed" : <Countdown to={a.dueAt.toISOString()} prefix="due in " />}
                        </p>
                        {a.opensAt ? <p className="text-xs text-muted-foreground">Opens {fmtDateTime(a.opensAt, tz)}</p> : null}
                        <p className="text-xs text-muted-foreground">Due {fmtDateTime(a.dueAt, tz)}</p>
                      </>
                    ) : (
                      <p className="text-xs text-muted-foreground">No deadline</p>
                    )}
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
                  <span className={UNI[a.universityStatus].className}>{UNI[a.universityStatus].label}</span>
                  {a.submissions[0]?.submittedAt ? <span className="text-muted-foreground">submitted {fmtDateTime(a.submissions[0].submittedAt, tz)}</span> : null}
                  {a.obtainedMarks != null ? (
                    <span>
                      Grade {a.obtainedMarks}
                      {a.maxMarks ? `/${a.maxMarks}` : ""}
                    </span>
                  ) : a.maxMarks ? (
                    <span className="text-muted-foreground">Out of {a.maxMarks}</span>
                  ) : null}
                  {a.weightPct != null ? <span className="text-muted-foreground">{a.weightPct}% of course</span> : null}
                </div>
                {a.feedback ? <p className="mt-2 text-sm">Feedback: {a.feedback}</p> : null}
                <div className="mt-2 flex flex-wrap items-center justify-end gap-1">
                  {!confirmed && a.dueAt && a.dueAt > now ? <MilestonesDialog id={a.id} title={a.title} /> : null}
                  {a.url ? (
                    <Button asChild size="xs" variant="ghost">
                      <a href={a.url} target="_blank" rel="noreferrer noopener">
                        <ExternalLink /> Open on the LMS
                      </a>
                    </Button>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
