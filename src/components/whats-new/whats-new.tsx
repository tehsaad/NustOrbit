import Link from "next/link";
import { BellRing, CalendarClock, ClipboardCheck, FilePlus2, GraduationCap, Megaphone, PenLine, Receipt, Users, BookOpen } from "lucide-react";
import { SectionCard } from "@/components/section-card";
import { SourceBadge } from "@/components/source-badge";
import { InlineAction } from "@/components/forms";
import { Button } from "@/components/ui/button";
import { markActivitySeen } from "@/server/actions/activity";
import { fmtDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";

type Event = { id: string; kind: string; source: string; title: string; detail: string | null; url: string | null; createdAt: Date; seenAt: Date | null };

const ICON: Record<string, typeof BellRing> = {
  NEW_MARK: PenLine,
  MARK_CHANGED: PenLine,
  GRADE_POSTED: GraduationCap,
  SUBMISSION_CHANGED: ClipboardCheck,
  NEW_ASSIGNMENT: FilePlus2,
  NEW_NOTICE: Megaphone,
  CLASS_CHANGED: CalendarClock,
  INVOICE_POSTED: Receipt,
  CLASS_POST: Users,
  NEW_MATERIAL: BookOpen,
};

/** New marks (with weightage), submission updates, new assignments and official grades found by syncs. */
export function WhatsNew({ events, tz, connected, autoSync }: { events: Event[]; tz: string; connected: boolean; autoSync: React.ReactNode }) {
  const unseen = events.filter((e) => !e.seenAt).length;
  return (
    <SectionCard
      title="What's new"
      icon={BellRing}
      meta={unseen ? <span className="rounded-full bg-marigold px-2 py-0.5 text-xs font-semibold tabular-nums text-marigold-ink">{unseen} new</span> : undefined}
      action={
        <div className="flex items-center gap-3">
          {autoSync}
          {unseen ? (
            <InlineAction action={markActivitySeen}>
              <Button size="xs" variant="ghost" type="submit">
                Mark all seen
              </Button>
            </InlineAction>
          ) : null}
        </div>
      }
    >
      {events.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {connected
            ? "Nothing new yet. New marks (with their weightage), submission updates and new assignments from Qalam and the LMS will appear here."
            : "Sign in with NUST or connect Qalam/LMS in Integrations to see new marks and submission updates here."}
        </p>
      ) : (
        <ul className="divide-y">
          {events.map((e) => {
            const Icon = ICON[e.kind] ?? BellRing;
            return (
              <li key={e.id} className={cn("flex gap-3 py-2.5", e.seenAt && "opacity-75")}>
                <Icon className={cn("mt-0.5 size-4 shrink-0", e.seenAt ? "text-muted-foreground" : "text-primary")} aria-hidden />
                <div className="min-w-0 flex-1">
                  <Link href={e.url ?? "/"} className="block text-sm font-medium break-words hover:underline">
                    {!e.seenAt ? <span className="mr-1.5 inline-block size-1.5 rounded-full bg-primary align-middle" aria-label="New" /> : null}
                    {e.title}
                  </Link>
                  {e.detail ? <p className="text-xs break-words text-muted-foreground">{e.detail}</p> : null}
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1">
                  <SourceBadge source={e.source} />
                  <span className="text-[11px] text-muted-foreground">{fmtDateTime(e.createdAt, tz)}</span>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </SectionCard>
  );
}
