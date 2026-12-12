import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRight, Megaphone, Users } from "lucide-react";
import { requireUser } from "@/server/auth/session";
import { myHubs } from "@/server/class-hub";
import { PageHeader } from "@/components/page-header";
import { SectionCard } from "@/components/section-card";
import { EmptyState } from "@/components/empty-state";
import { normalizeCode } from "@/domain/class-hub";
import { CreateHubDialog, JoinForm } from "./class-forms";

export const metadata: Metadata = { title: "Class hub" };

const ROLE = { OWNER: "Main CR", CO_CR: "Co-CR", MEMBER: "Member" } as const;

export default async function ClassHubsPage({ searchParams }: { searchParams: Promise<{ code?: string }> }) {
  const user = await requireUser();
  const { code } = await searchParams;
  const hubs = await myHubs(user.id);
  const invite = code ? normalizeCode(code) : null;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Class hub"
        description="Your class representative posts makeup classes, cancellations, quiz and test dates and notices here. They land on your timetable and calendar and get the usual reminders. Only dates the CR announced, never guesses."
        actions={<CreateHubDialog />}
      />
      <div className="grid gap-4 lg:grid-cols-[1fr_22rem]">
        <SectionCard title="Your classes" icon={Users}>
          {hubs.length === 0 ? (
            <EmptyState icon={Megaphone} title="You're not in a class hub yet" description="Ask your CR for the join code, or start one if you're the CR." />
          ) : (
            <ul className="divide-y">
              {hubs.map((m) => (
                <li key={m.hub.id}>
                  <Link href={`/class/${m.hub.id}`} className="flex items-center gap-3 rounded-lg px-1 py-3 hover:bg-muted/50">
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">{m.hub.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {[m.hub.section, `${m.hub._count.members} member${m.hub._count.members === 1 ? "" : "s"}`, ROLE[m.role], m.muted ? "notifications off" : null].filter(Boolean).join(" · ")}
                      </p>
                    </div>
                    <ChevronRight className="size-4 text-muted-foreground" aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>
        <SectionCard title={invite ? "You've been invited" : "Join a class"}>
          <JoinForm defaultCode={invite ?? undefined} />
        </SectionCard>
      </div>
    </div>
  );
}
