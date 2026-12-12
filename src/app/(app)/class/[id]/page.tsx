import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Bell, BellOff, CalendarClock, EyeOff, Flag, KeyRound, LogOut, Megaphone, ShieldCheck, Trash2, Users } from "lucide-react";
import { requireUser } from "@/server/auth/session";
import { getPrefs } from "@/server/prefs";
import { hubView } from "@/server/class-hub";
import { deleteClassHub, leaveClassHub, manageClassMember, moderateClassPost, updateClassHub } from "@/server/actions/class-hub";
import { KIND_LABEL, LIMITS, canModerate, canPost, courseText, displayCode, isOwner, postWhen } from "@/domain/class-hub";
import { PageHeader } from "@/components/page-header";
import { SectionCard } from "@/components/section-card";
import { EmptyState } from "@/components/empty-state";
import { ConfirmAction, InlineAction } from "@/components/forms";
import { Button } from "@/components/ui/button";
import { fmtDateTime, toDateInput } from "@/lib/format";
import { formatInZone } from "@/domain/time";
import { cn } from "@/lib/utils";
import { CopyInvite, PostDialog, RenameHubDialog } from "../class-forms";

export const metadata: Metadata = { title: "Class hub" };

const ROLE = { OWNER: "Main CR", CO_CR: "Co-CR", MEMBER: "Member" } as const;
const KIND_STYLE: Record<string, string> = {
  MAKEUP: "bg-primary/12 text-primary",
  CANCELLED: "bg-destructive/10 text-destructive",
  QUIZ: "bg-amber-500/12 text-amber-700 dark:text-amber-300",
  TEST: "bg-rose-500/12 text-rose-700 dark:text-rose-300",
  NOTICE: "bg-muted text-muted-foreground",
};

export default async function ClassHubPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const now = new Date();
  const [view, prefs] = await Promise.all([hubView(user.id, id, now), getPrefs(user.id)]);
  if (!view) notFound();
  const tz = prefs.timezone;
  const { hub, me, members, posts, bans } = view;
  const cr = canModerate(me.role);
  const owner = isOwner(me.role);
  const upcoming = posts.filter((p) => p.startsAt && (p.endsAt ?? p.startsAt) >= now).sort((a, b) => a.startsAt!.getTime() - b.startsAt!.getTime());
  const rest = posts.filter((p) => !upcoming.includes(p));
  const hm = (d: Date | null) => (d ? formatInZone(d, tz, { hour: "2-digit", minute: "2-digit", hour12: false }) : "");

  const Post = ({ p }: { p: (typeof posts)[number] }) => {
    const canEdit = canPost(me.role) && (owner || p.mine);
    return (
      <li className={cn("rounded-xl border p-3", p.hidden && "border-dashed opacity-70")}>
        <div className="flex flex-wrap items-center gap-2">
          <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-medium", KIND_STYLE[p.kind])}>{KIND_LABEL[p.kind]}</span>
          {courseText(p) ? <span className="text-xs font-medium text-muted-foreground">{courseText(p)}</span> : null}
          {p.hidden ? (
            <span className="inline-flex items-center gap-1 text-xs text-destructive">
              <EyeOff className="size-3" aria-hidden="true" /> Hidden after {p.reports} reports
            </span>
          ) : cr && p.reports ? (
            <span className="inline-flex items-center gap-1 text-xs text-warning">
              <Flag className="size-3" aria-hidden="true" /> {p.reports} report{p.reports === 1 ? "" : "s"}
            </span>
          ) : null}
          <div className="ml-auto flex items-center gap-1">
            {canEdit ? (
              <PostDialog
                hubId={hub.id}
                post={{ id: p.id, kind: p.kind, title: p.title, body: p.body, courseCode: p.courseCode, courseName: p.courseName, date: p.startsAt ? toDateInput(p.startsAt, tz) : "", start: hm(p.startsAt), end: hm(p.endsAt), room: p.room }}
              />
            ) : null}
            {canEdit ? (
              <ConfirmAction
                action={moderateClassPost}
                hidden={{ op: "delete", postId: p.id }}
                title="Delete this post?"
                description="It's removed from every member's timetable and calendar."
                trigger={
                  <Button size="icon-xs" variant="ghost" aria-label={`Delete ${p.title}`}>
                    <Trash2 />
                  </Button>
                }
              />
            ) : null}
            {owner && p.hidden ? (
              <InlineAction action={moderateClassPost} hidden={{ op: "restore", postId: p.id }}>
                <Button size="xs" variant="outline" type="submit">
                  Restore
                </Button>
              </InlineAction>
            ) : null}
            {!p.mine && !p.reportedByMe && !p.hidden ? (
              <ConfirmAction
                action={moderateClassPost}
                hidden={{ op: "report", postId: p.id }}
                title="Report this post?"
                description={`Report it if it's fake, abusive or not about the class. The CRs see the count; after ${LIMITS.reportsToHide} reports it's hidden until the main CR checks it.`}
                confirmLabel="Report"
                trigger={
                  <Button size="icon-xs" variant="ghost" aria-label={`Report ${p.title}`}>
                    <Flag />
                  </Button>
                }
              />
            ) : null}
          </div>
        </div>
        <p className="mt-1.5 font-medium">{p.title}</p>
        {p.startsAt ? <p className="text-sm text-muted-foreground">{postWhen(p, tz)}</p> : null}
        {p.body ? <p className="mt-1 whitespace-pre-line text-sm">{p.body}</p> : null}
        <p className="mt-2 text-xs text-muted-foreground">
          {p.author} · {fmtDateTime(p.createdAt, tz)}
          {p.editedAt ? " · edited" : ""}
        </p>
      </li>
    );
  };

  return (
    <div className="space-y-6">
      <Link href="/class" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden="true" /> All classes
      </Link>
      <PageHeader
        title={hub.name}
        description={[hub.section, `${members.length} member${members.length === 1 ? "" : "s"}`, me.role === "OWNER" ? "you're the main CR" : me.role === "CO_CR" ? "you're a co-CR" : null].filter(Boolean).join(" · ")}
        actions={
          <>
            {canPost(me.role) ? <PostDialog hubId={hub.id} /> : null}
            <InlineAction action={updateClassHub} hidden={{ op: me.muted ? "unmute" : "mute", hubId: hub.id }}>
              <Button size="sm" variant="outline" type="submit">
                {me.muted ? <Bell /> : <BellOff />} {me.muted ? "Turn on notifications" : "Mute"}
              </Button>
            </InlineAction>
            <ConfirmAction
              action={owner && members.length === 1 ? deleteClassHub : leaveClassHub}
              hidden={{ hubId: hub.id }}
              title={owner && members.length === 1 ? "Leave and delete this class?" : "Leave this class?"}
              description={owner && members.length > 1 ? "Make someone else the main CR first (in Members), or delete the class." : "Its posts are taken off your timetable and calendar. You can rejoin with the code."}
              confirmLabel="Leave"
              trigger={
                <Button size="sm" variant="ghost">
                  <LogOut /> Leave
                </Button>
              }
            />
          </>
        }
      />

      {cr && hub.joinCode ? (
        <SectionCard title="Invite your section" icon={KeyRound}>
          <div className="space-y-3">
            <CopyInvite code={hub.joinCode} display={displayCode(hub.joinCode)} />
            <p className="text-xs text-muted-foreground">Anyone with the code can join while joining is open. Members see each other&apos;s names only.</p>
            <div className="flex flex-wrap gap-2">
              <ConfirmAction
                action={updateClassHub}
                hidden={{ op: "new-code", hubId: hub.id }}
                title="Make a new join code?"
                description="The old code and invite links stop working. People already in the class stay."
                confirmLabel="New code"
                trigger={
                  <Button size="sm" variant="outline">
                    New code
                  </Button>
                }
              />
              <InlineAction action={updateClassHub} hidden={{ op: hub.joinOpen ? "close" : "open", hubId: hub.id }}>
                <Button size="sm" variant="outline" type="submit">
                  {hub.joinOpen ? "Close joining" : "Open joining"}
                </Button>
              </InlineAction>
            </div>
          </div>
        </SectionCard>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-[1fr_20rem]">
        <div className="space-y-4">
          <SectionCard title="Coming up" icon={CalendarClock}>
            {upcoming.length === 0 ? (
              <EmptyState icon={CalendarClock} title="Nothing coming up" description={cr ? "Post a makeup class, cancellation, quiz or test and it reaches everyone's timetable and calendar." : "When your CR posts a makeup class, quiz or test, it shows here and on your timetable and calendar."} />
            ) : (
              <ul className="space-y-2">
                {upcoming.map((p) => (
                  <Post key={p.id} p={p} />
                ))}
              </ul>
            )}
          </SectionCard>
          <SectionCard title="Notices and recent posts" icon={Megaphone}>
            {rest.length === 0 ? (
              <p className="text-sm text-muted-foreground">No notices yet.</p>
            ) : (
              <ul className="space-y-2">
                {rest.map((p) => (
                  <Post key={p.id} p={p} />
                ))}
              </ul>
            )}
          </SectionCard>
        </div>

        <div className="space-y-4">
          <SectionCard title="Members" icon={Users} meta={<span className="text-xs text-muted-foreground">{members.length}</span>}>
            <ul className="divide-y text-sm">
              {members.map((m) => (
                <li key={m.id} className="flex items-center gap-2 py-2">
                  <span className="min-w-0 flex-1 truncate">
                    {m.name}
                    {m.isMe ? <span className="text-muted-foreground"> (you)</span> : null}
                  </span>
                  {m.role !== "MEMBER" ? (
                    <span className="inline-flex items-center gap-1 text-xs text-primary">
                      <ShieldCheck className="size-3" aria-hidden="true" /> {ROLE[m.role]}
                    </span>
                  ) : null}
                  {!m.isMe && owner && m.role !== "OWNER" ? (
                    <InlineAction action={manageClassMember} hidden={{ op: m.role === "CO_CR" ? "make-member" : "make-cr", hubId: hub.id, memberId: m.id }}>
                      <Button size="xs" variant="ghost" type="submit">
                        {m.role === "CO_CR" ? "Remove CR" : "Make CR"}
                      </Button>
                    </InlineAction>
                  ) : null}
                  {!m.isMe && owner && m.role !== "OWNER" ? (
                    <ConfirmAction
                      action={manageClassMember}
                      hidden={{ op: "transfer", hubId: hub.id, memberId: m.id }}
                      title={`Make ${m.name} the main CR?`}
                      description="They get full control of the class. You stay on as a co-CR."
                      confirmLabel="Hand over"
                      trigger={
                        <Button size="xs" variant="ghost">
                          Hand over
                        </Button>
                      }
                    />
                  ) : null}
                  {!m.isMe && cr && m.role !== "OWNER" && (owner || m.role === "MEMBER") ? (
                    <ConfirmAction
                      action={manageClassMember}
                      hidden={{ op: "remove", hubId: hub.id, memberId: m.id }}
                      title={`Remove ${m.name}?`}
                      description="They lose the class's posts and can't rejoin with the code until a CR lets them back."
                      confirmLabel="Remove"
                      trigger={
                        <Button size="icon-xs" variant="ghost" aria-label={`Remove ${m.name}`}>
                          <Trash2 />
                        </Button>
                      }
                    />
                  ) : null}
                </li>
              ))}
            </ul>
          </SectionCard>

          {cr && bans.length ? (
            <SectionCard title="Removed">
              <ul className="divide-y text-sm">
                {bans.map((b) => (
                  <li key={b.userId} className="flex items-center gap-2 py-2">
                    <span className="min-w-0 flex-1 truncate">{b.name}</span>
                    <InlineAction action={manageClassMember} hidden={{ op: "unban", hubId: hub.id, userId: b.userId }}>
                      <Button size="xs" variant="ghost" type="submit">
                        Let back in
                      </Button>
                    </InlineAction>
                  </li>
                ))}
              </ul>
            </SectionCard>
          ) : null}

          {owner ? (
            <SectionCard title="Class settings">
              <div className="flex flex-wrap gap-2">
                <RenameHubDialog hubId={hub.id} name={hub.name} section={hub.section} />
                <ConfirmAction
                  action={deleteClassHub}
                  hidden={{ hubId: hub.id }}
                  title="Delete this class for everyone?"
                  description="All posts are removed from every member's timetable and calendar. This can't be undone."
                  confirmLabel="Delete class"
                  trigger={
                    <Button size="sm" variant="destructive">
                      Delete class
                    </Button>
                  }
                />
              </div>
            </SectionCard>
          ) : null}
        </div>
      </div>
    </div>
  );
}
