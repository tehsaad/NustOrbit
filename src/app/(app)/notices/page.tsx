import type { Metadata } from "next";
import Link from "next/link";
import { Megaphone } from "lucide-react";
import { requireUser } from "@/server/auth/session";
import { db } from "@/server/db";
import { getPrefs } from "@/server/prefs";
import { PageHeader } from "@/components/page-header";
import { EmptyState } from "@/components/empty-state";
import { SourceBadge } from "@/components/source-badge";
import { courseLabel, fmtDateTime } from "@/lib/format";

export const metadata: Metadata = { title: "Notices" };

export default async function NoticesPage() {
  const user = await requireUser();
  const tz = (await getPrefs(user.id)).timezone;
  const notices = await db.notice.findMany({
    where: { userId: user.id },
    include: { course: { select: { id: true, name: true, code: true } } },
    orderBy: [{ postedAt: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
    take: 200,
  });
  return (
    <div className="space-y-6">
      <PageHeader title="Notices" description="Qalam notifications and your teachers' course announcements, exactly as posted. Make-up and cancelled classes they announce also appear on your timetable." />
      {notices.length === 0 ? (
        <EmptyState icon={Megaphone} title="No notices" description="Qalam notifications and course announcements appear here after Orbit syncs Qalam." />
      ) : (
        <ul className="space-y-3">
          {notices.map((n) => (
            <li key={n.id} className="rounded-2xl border bg-card p-4">
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <span className="font-medium">{n.kind === "COURSE_ANNOUNCEMENT" ? "Course announcement" : "Qalam notification"}</span>
                {n.course ? (
                  <Link href={`/courses/${n.course.id}`} className="hover:underline">
                    {courseLabel(n.course)}
                  </Link>
                ) : null}
                {n.postedAt ? <span>{fmtDateTime(n.postedAt, tz)}</span> : null}
                <span className="ml-auto">
                  <SourceBadge source={n.source} />
                </span>
              </div>
              <p className="mt-1 font-medium">{n.title}</p>
              {n.body ? <p className="mt-1 whitespace-pre-line text-sm text-muted-foreground">{n.body}</p> : null}
              {n.attachmentUrl ? (
                <a href={n.attachmentUrl} target="_blank" rel="noreferrer noopener" className="mt-1 inline-block text-sm text-primary underline">
                  Attachment on Qalam
                </a>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
