import "server-only";
import { randomBytes } from "node:crypto";
import { db } from "@/server/db";
import { log } from "@/server/log";
import { sendPush } from "@/server/notify/channels";
import { cancelledOccurrence, codeFromBytes, courseText, KIND_LABEL, matchCourse, postExternalId, postNotification, postWhen, type PostKind } from "@/domain/class-hub";
import type { ClassPost } from "@/generated/prisma/client";
import type { ActionResult } from "@/lib/action-result";
import { hitRateLimit } from "@/server/rate-limit";
import { recordAudit } from "@/server/audit";
import { LIMITS, canModerate, canPost, isOwner, normalizeCode, validatePost, type ClassRole, type PostInput } from "@/domain/class-hub";

/**
 * Class hub fan-out. A CR post is copied into each member's own rows, so the
 * timetable, calendar, quiz/exam alerts, Android schedule and Claude's get_alerts
 * all see it without knowing about hubs:
 * - MAKEUP    → ClassSession SCHEDULED (an extra class)
 * - CANCELLED → ClassSession CANCELLED on the member's matching weekly class
 * - QUIZ/TEST → CalendarEvent QUIZ/EXAM (read-only)
 * - NOTICE    → only the hub feed and "What's new"
 * Every copy has source CLASS_HUB and externalId "hub:<postId>", so editing,
 * hiding or deleting the post, or the member leaving, removes exactly those rows.
 */

type Post = Pick<ClassPost, "id" | "hubId" | "kind" | "title" | "body" | "courseCode" | "courseName" | "startsAt" | "endsAt" | "room">;

export async function newJoinCode(): Promise<string> {
  for (let i = 0; i < 5; i++) {
    const code = codeFromBytes(randomBytes(8));
    if (!(await db.classHub.findUnique({ where: { joinCode: code }, select: { id: true } }))) return code;
  }
  throw new Error("Could not create a unique join code");
}

/** Removes the copies of these posts from these members (all members when userIds is omitted). */
export async function removePostCopies(postIds: string[], userIds?: string[]) {
  if (postIds.length === 0) return;
  const where = { source: "CLASS_HUB" as const, externalId: { in: postIds.map(postExternalId) }, ...(userIds ? { userId: { in: userIds } } : {}) };
  await db.$transaction([db.calendarEvent.deleteMany({ where }), db.classSession.deleteMany({ where })]);
}

/** Writes the post's copy into each member's timetable or calendar. Safe to repeat (replaces earlier copies). */
export async function copyPostTo(post: Post, hubName: string, authorName: string | null, userIds: string[]) {
  if (userIds.length === 0 || post.kind === "NOTICE" || !post.startsAt) return;
  await removePostCopies([post.id], userIds);
  const externalId = postExternalId(post.id);
  const [courses, slots] = await Promise.all([
    db.course.findMany({ where: { userId: { in: userIds }, archived: false }, select: { id: true, userId: true, code: true, name: true } }),
    post.kind === "CANCELLED" ? db.timetableEntry.findMany({ where: { userId: { in: userIds } } }) : Promise.resolve([]),
  ]);
  const startsAt = post.startsAt;
  const endsAt = post.endsAt ?? new Date(startsAt.getTime() + 3600_000);
  const course = courseText(post);
  const note = `Posted by ${authorName ?? "a CR"} in ${hubName}`;

  if (post.kind === "QUIZ" || post.kind === "TEST") {
    await db.calendarEvent.createMany({
      data: userIds.map((userId) => ({
        userId,
        courseId: matchCourse(courses.filter((c) => c.userId === userId), post.courseCode, post.courseName)?.id ?? null,
        title: course ? `${post.title} (${course})` : post.title,
        description: [post.body?.trim(), note].filter(Boolean).join("\n\n"),
        location: post.room,
        startsAt,
        endsAt,
        kind: post.kind === "QUIZ" ? ("QUIZ" as const) : ("EXAM" as const),
        readOnly: true,
        source: "CLASS_HUB" as const,
        externalId,
        url: `/class/${post.hubId}`,
      })),
      skipDuplicates: true,
    });
    return;
  }

  const rows = [];
  for (const userId of userIds) {
    const mine = matchCourse(courses.filter((c) => c.userId === userId), post.courseCode, post.courseName);
    if (post.kind === "MAKEUP") {
      rows.push({ userId, courseId: mine?.id ?? null, timetableEntryId: null, startsAt, endsAt, status: "SCHEDULED" as const, title: `${KIND_LABEL.MAKEUP}: ${course || post.title}`, room: post.room, note: `${post.title}. ${note}`, source: "CLASS_HUB" as const, externalId });
    } else {
      // A cancellation only means something on a class the member actually has at that time.
      const occ = cancelledOccurrence(slots.filter((s) => s.userId === userId), mine?.id ?? null, startsAt, endsAt);
      if (occ) rows.push({ userId, courseId: mine?.id ?? null, timetableEntryId: occ.slotId, startsAt: occ.startsAt, endsAt: occ.endsAt, status: "CANCELLED" as const, title: null, room: null, note: `${post.title}. ${note}`, source: "CLASS_HUB" as const, externalId });
    }
  }
  if (rows.length) await db.classSession.createMany({ data: rows, skipDuplicates: true });
}

/** Upcoming posts a new member should see on their timetable and calendar straight away. */
export async function backfillMember(hubId: string, userId: string, now = new Date()) {
  const hub = await db.classHub.findUnique({ where: { id: hubId }, select: { name: true } });
  if (!hub) return;
  const posts = await db.classPost.findMany({ where: { hubId, hiddenAt: null, kind: { not: "NOTICE" }, startsAt: { gte: new Date(now.getTime() - 3600_000) } }, include: { author: { select: { name: true } } }, take: 100 });
  for (const p of posts) await copyPostTo(p, hub.name, p.author?.name ?? null, [userId]);
}

/**
 * Tells members (except the author and anyone who muted the hub) about a new or
 * changed post: one "What's new" entry each and a push to their devices.
 */
export async function notifyMembers(post: Post, hubName: string, authorId: string | null, edited = false) {
  const members = await db.classMember.findMany({
    where: { hubId: post.hubId, muted: false, ...(authorId ? { userId: { not: authorId } } : {}) },
    select: { userId: true, user: { select: { preference: { select: { timezone: true } } } } },
  });
  if (members.length === 0) return 0;
  const entityKey = `CLASS_HUB:${post.id}${edited ? `:${Date.now()}` : ""}`;
  const url = `/class/${post.hubId}`;
  const input = { ...post, kind: post.kind as PostKind };
  const drafts = members.map((m) => {
    const tz = m.user.preference?.timezone ?? "Asia/Karachi";
    const n = postNotification(hubName, input, tz, edited);
    return { userId: m.userId, n, detail: post.kind === "NOTICE" ? (post.body?.slice(0, 300) ?? null) : postWhen(input, tz) || null };
  });
  await db.activityEvent.createMany({ data: drafts.map((d) => ({ userId: d.userId, kind: "CLASS_POST" as const, source: "CLASS_HUB" as const, courseId: null, entityKey, title: d.n.title, detail: d.detail, url })) });

  let delivered = 0;
  for (let i = 0; i < drafts.length; i += 20) {
    const batch = drafts.slice(i, i + 20);
    const results = await Promise.all(batch.map((d) => sendPush(d.userId, { title: d.n.title, body: d.n.body, url }).catch((error) => (log.warn("class_hub.push_failed", { error }), { delivered: 0 }))));
    const reached = batch.filter((_, j) => results[j].delivered > 0).map((d) => d.userId);
    delivered += reached.length;
    if (reached.length) await db.activityEvent.updateMany({ where: { userId: { in: reached }, entityKey, notifiedAt: null }, data: { notifiedAt: new Date() } });
  }
  return delivered;
}

/** Removes a member's copies of every post in the hub (on leave, removal or hub deletion). */
export async function removeMemberCopies(hubId: string, userIds?: string[]) {
  const posts = await db.classPost.findMany({ where: { hubId }, select: { id: true } });
  await removePostCopies(
    posts.map((p) => p.id),
    userIds,
  );
}

// ───────────────────────── Operations (user id from the session, never from input) ─────────────────────────


const fail = (error: string, fieldErrors?: Record<string, string[]>): ActionResult<never> => ({ ok: false, error, fieldErrors });
const NOT_MEMBER = fail("You're not in that class, or it no longer exists.");
const NOT_CR = fail("Only the class representatives can do that.");

async function roleIn(userId: string, hubId: string): Promise<ClassRole | null> {
  const m = await db.classMember.findUnique({ where: { hubId_userId: { hubId, userId } }, select: { role: true } });
  return (m?.role as ClassRole | undefined) ?? null;
}

export async function createHub(userId: string, input: { name: string; section?: string | null }): Promise<ActionResult<{ id: string }>> {
  const name = input.name.trim();
  if (name.length < 2 || name.length > 80) return fail("Give the class a name (2 to 80 characters).", { name: ["Give the class a name."] });
  if ((await db.classMember.count({ where: { userId } })) >= LIMITS.hubsPerUser) return fail(`You can be in at most ${LIMITS.hubsPerUser} classes. Leave one first.`);
  if (!(await hitRateLimit(`hub-create:${userId}`, LIMITS.createsPerDay, 86400)).allowed) return fail("You've created several classes today. Try again tomorrow.");
  const hub = await db.classHub.create({ data: { name, section: input.section?.trim() || null, joinCode: await newJoinCode(), members: { create: { userId, role: "OWNER" } } } });
  await recordAudit({ userId, action: "class_hub.create", targetType: "classHub", targetId: hub.id });
  return { ok: true, message: "Class created. Share the join code with your section.", data: { id: hub.id } };
}

export async function joinHub(userId: string, rawCode: string): Promise<ActionResult<{ id: string }>> {
  if (!(await hitRateLimit(`hub-join:${userId}`, LIMITS.joinsPer15Min, 900)).allowed) return fail("Too many tries. Wait a few minutes and try again.");
  const code = normalizeCode(rawCode);
  if (!code) return fail("That doesn't look like a join code. It has 8 letters and numbers, like ABCD-EF23.", { code: ["Check the code."] });
  const hub = await db.classHub.findUnique({ where: { joinCode: code }, select: { id: true, name: true, joinOpen: true, _count: { select: { members: true } } } });
  // The same answer for a wrong code and a closed class, so codes can't be probed.
  if (!hub || !hub.joinOpen) return fail("No open class has that code. Ask your CR for the current one.", { code: ["No open class has that code."] });
  if (await roleIn(userId, hub.id)) return { ok: true, message: `You're already in ${hub.name}.`, data: { id: hub.id } };
  if (await db.classBan.findUnique({ where: { hubId_userId: { hubId: hub.id, userId } } })) return fail("A class representative removed you from this class. Ask them to let you back in.");
  if (hub._count.members >= LIMITS.membersPerHub) return fail("This class is full.");
  if ((await db.classMember.count({ where: { userId } })) >= LIMITS.hubsPerUser) return fail(`You can be in at most ${LIMITS.hubsPerUser} classes. Leave one first.`);
  await db.classMember.create({ data: { hubId: hub.id, userId } }).catch((e) => {
    if ((e as { code?: string }).code !== "P2002") throw e;
  });
  await backfillMember(hub.id, userId);
  return { ok: true, message: `Joined ${hub.name}. Its makeup classes, quizzes and tests now show on your timetable and calendar.`, data: { id: hub.id } };
}

export async function leaveHub(userId: string, hubId: string): Promise<ActionResult> {
  const role = await roleIn(userId, hubId);
  if (!role) return NOT_MEMBER;
  if (role === "OWNER") {
    const others = await db.classMember.count({ where: { hubId, userId: { not: userId } } });
    if (others > 0) return fail("Make someone else the main CR before you leave, or delete the class.");
    return deleteHub(userId, hubId);
  }
  await removeMemberCopies(hubId, [userId]);
  await db.classMember.delete({ where: { hubId_userId: { hubId, userId } } });
  return { ok: true, message: "You left the class. Its posts are off your timetable and calendar." };
}

export async function deleteHub(userId: string, hubId: string): Promise<ActionResult> {
  if (!isOwner(await roleIn(userId, hubId))) return NOT_CR;
  await removeMemberCopies(hubId);
  await db.activityEvent.deleteMany({ where: { source: "CLASS_HUB", url: `/class/${hubId}` } });
  await db.classHub.delete({ where: { id: hubId } });
  await recordAudit({ userId, action: "class_hub.delete", targetType: "classHub", targetId: hubId });
  return { ok: true, message: "Class deleted for everyone." };
}

export async function updateHub(userId: string, hubId: string, input: { name?: string; section?: string | null; joinOpen?: boolean; newCode?: boolean }): Promise<ActionResult> {
  const role = await roleIn(userId, hubId);
  if (!role) return NOT_MEMBER;
  if (!canModerate(role)) return NOT_CR;
  const data: { name?: string; section?: string | null; joinOpen?: boolean; joinCode?: string } = {};
  if (input.name !== undefined) {
    const name = input.name.trim();
    if (name.length < 2 || name.length > 80) return fail("Give the class a name (2 to 80 characters).");
    data.name = name;
    data.section = input.section?.trim() || null;
  }
  if (input.joinOpen !== undefined) data.joinOpen = input.joinOpen;
  if (input.newCode) data.joinCode = await newJoinCode();
  await db.classHub.update({ where: { id: hubId }, data });
  return { ok: true, message: input.newCode ? "New join code made. The old one no longer works." : input.joinOpen === false ? "Joining is closed." : input.joinOpen ? "Joining is open." : "Saved" };
}

export async function setMuted(userId: string, hubId: string, muted: boolean): Promise<ActionResult> {
  const r = await db.classMember.updateMany({ where: { hubId, userId }, data: { muted } });
  if (!r.count) return NOT_MEMBER;
  return { ok: true, message: muted ? "Notifications off. Posts still show on your timetable and calendar." : "Notifications on." };
}

/** Owner: make a member a co-CR or back to a member. */
export async function setRole(userId: string, hubId: string, memberId: string, role: "CO_CR" | "MEMBER"): Promise<ActionResult> {
  if (!isOwner(await roleIn(userId, hubId))) return fail("Only the main CR can change who is a CR.");
  const r = await db.classMember.updateMany({ where: { id: memberId, hubId, role: { not: "OWNER" } }, data: { role } });
  if (!r.count) return fail("That person isn't in this class.");
  return { ok: true, message: role === "CO_CR" ? "They can now post to the class." : "They're a member again." };
}

/** Owner: hand the class to another member; the old owner stays as a co-CR. */
export async function transferOwnership(userId: string, hubId: string, memberId: string): Promise<ActionResult> {
  if (!isOwner(await roleIn(userId, hubId))) return fail("Only the main CR can do that.");
  const target = await db.classMember.findFirst({ where: { id: memberId, hubId, role: { not: "OWNER" } } });
  if (!target) return fail("That person isn't in this class.");
  await db.$transaction([
    db.classMember.update({ where: { hubId_userId: { hubId, userId } }, data: { role: "CO_CR" } }),
    db.classMember.update({ where: { id: target.id }, data: { role: "OWNER" } }),
  ]);
  await recordAudit({ userId, action: "class_hub.transfer", targetType: "classHub", targetId: hubId });
  return { ok: true, message: "They're now the main CR. You stay on as a co-CR." };
}

/** CRs remove a member (co-CRs can't remove CRs). Removed people can't rejoin until a CR lets them. */
export async function removeMember(userId: string, hubId: string, memberId: string): Promise<ActionResult> {
  const role = await roleIn(userId, hubId);
  if (!canModerate(role)) return NOT_CR;
  const target = await db.classMember.findFirst({ where: { id: memberId, hubId } });
  if (!target || target.userId === userId) return fail("That person isn't in this class.");
  if (target.role === "OWNER" || (target.role === "CO_CR" && role !== "OWNER")) return fail("Only the main CR can remove a CR.");
  await removeMemberCopies(hubId, [target.userId]);
  await db.$transaction([db.classMember.delete({ where: { id: target.id } }), db.classBan.upsert({ where: { hubId_userId: { hubId, userId: target.userId } }, create: { hubId, userId: target.userId }, update: {} })]);
  await recordAudit({ userId, action: "class_hub.remove_member", targetType: "classHub", targetId: hubId });
  return { ok: true, message: "Removed. They can't rejoin with the code unless you let them back." };
}

export async function liftBan(userId: string, hubId: string, bannedUserId: string): Promise<ActionResult> {
  if (!canModerate(await roleIn(userId, hubId))) return NOT_CR;
  await db.classBan.deleteMany({ where: { hubId, userId: bannedUserId } });
  return { ok: true, message: "They can join again with the code." };
}

export async function savePost(userId: string, hubId: string, input: PostInput & { id?: string }, now = new Date()): Promise<ActionResult<{ id: string }>> {
  const role = await roleIn(userId, hubId);
  if (!role) return NOT_MEMBER;
  if (!canPost(role)) return NOT_CR;
  const errors = validatePost(input, now);
  if (Object.keys(errors).length) return fail("Please fix the highlighted fields.", Object.fromEntries(Object.entries(errors).map(([k, v]) => [k, [v]])));
  const isDated = input.kind !== "NOTICE";
  const data = {
    kind: input.kind,
    title: input.title.trim(),
    body: input.body?.trim() || null,
    courseCode: input.courseCode?.trim().slice(0, 20) || null,
    courseName: input.courseName?.trim().slice(0, 120) || null,
    startsAt: isDated ? (input.startsAt ?? null) : null,
    endsAt: isDated ? (input.endsAt ?? null) : null,
    room: input.room?.trim().slice(0, 60) || null,
  };
  const hub = await db.classHub.findUniqueOrThrow({ where: { id: hubId }, select: { name: true } });
  const author = await db.user.findUnique({ where: { id: userId }, select: { name: true } });
  let post;
  if (input.id) {
    const existing = await db.classPost.findFirst({ where: { id: input.id, hubId } });
    if (!existing) return fail("That post no longer exists.");
    if (role !== "OWNER" && existing.authorId !== userId) return fail("Only the main CR can edit other CRs' posts.");
    post = await db.classPost.update({ where: { id: existing.id }, data: { ...data, editedAt: now } });
    if (existing.hiddenAt) return { ok: true, message: "Saved. The post stays hidden until restored.", data: { id: post.id } };
  } else {
    if (!(await hitRateLimit(`hub-post:${hubId}:${userId}`, LIMITS.postsPerDay, 86400)).allowed) return fail("You've posted a lot today. Try again tomorrow.");
    post = await db.classPost.create({ data: { ...data, hubId, authorId: userId } });
  }
  const members = await db.classMember.findMany({ where: { hubId }, select: { userId: true } });
  await removePostCopies([post.id]);
  await copyPostTo(post, hub.name, author?.name ?? null, members.map((m) => m.userId));
  await notifyMembers(post, hub.name, userId, Boolean(input.id));
  return { ok: true, message: input.id ? "Post updated. Members were told about the change." : "Posted to the class.", data: { id: post.id } };
}

export async function deletePost(userId: string, postId: string): Promise<ActionResult> {
  const post = await db.classPost.findUnique({ where: { id: postId } });
  if (!post) return fail("That post no longer exists.");
  const role = await roleIn(userId, post.hubId);
  if (!canPost(role)) return NOT_CR;
  if (role !== "OWNER" && post.authorId !== userId) return fail("Only the main CR can delete other CRs' posts.");
  await removePostCopies([post.id]);
  await db.activityEvent.deleteMany({ where: { source: "CLASS_HUB", entityKey: { startsWith: `CLASS_HUB:${post.id}` } } });
  await db.classPost.delete({ where: { id: post.id } });
  return { ok: true, message: "Post deleted. It's off everyone's timetable and calendar." };
}

/** Members report a post. Enough reports hide it from everyone until the main CR restores it. */
export async function reportPost(userId: string, postId: string, reason?: string | null): Promise<ActionResult> {
  const post = await db.classPost.findUnique({ where: { id: postId }, select: { id: true, hubId: true, hiddenAt: true } });
  if (!post || !(await roleIn(userId, post.hubId))) return NOT_MEMBER;
  if (!(await hitRateLimit(`hub-report:${userId}`, LIMITS.reportsPerDay, 86400)).allowed) return fail("You've sent many reports today. Try again tomorrow.");
  await db.classPostReport.upsert({ where: { postId_userId: { postId, userId } }, create: { postId, userId, reason: reason?.trim().slice(0, 300) || null }, update: {} });
  const count = await db.classPostReport.count({ where: { postId } });
  if (!post.hiddenAt && count >= LIMITS.reportsToHide) {
    await db.classPost.update({ where: { id: postId }, data: { hiddenAt: new Date() } });
    await removePostCopies([postId]);
    await recordAudit({ userId: null, action: "class_hub.post_hidden", targetType: "classPost", targetId: postId, metadata: { reports: count } });
  }
  return { ok: true, message: "Thanks. The class representatives will see your report." };
}

export async function restorePost(userId: string, postId: string): Promise<ActionResult> {
  const post = await db.classPost.findUnique({ where: { id: postId }, include: { hub: { select: { name: true } }, author: { select: { name: true } } } });
  if (!post) return fail("That post no longer exists.");
  if (!isOwner(await roleIn(userId, post.hubId))) return fail("Only the main CR can restore a hidden post.");
  await db.$transaction([db.classPost.update({ where: { id: postId }, data: { hiddenAt: null } }), db.classPostReport.deleteMany({ where: { postId } })]);
  const members = await db.classMember.findMany({ where: { hubId: post.hubId }, select: { userId: true } });
  await copyPostTo(post, post.hub.name, post.author?.name ?? null, members.map((m) => m.userId));
  return { ok: true, message: "Post restored." };
}

// ───────────────────────── Reads ─────────────────────────

/** The student's classes, with their role. */
export async function myHubs(userId: string) {
  return db.classMember.findMany({
    where: { userId },
    orderBy: { joinedAt: "asc" },
    select: { role: true, muted: true, hub: { select: { id: true, name: true, section: true, _count: { select: { members: true } } } } },
  });
}

/**
 * One class as this member may see it. Privacy: other members appear by name and
 * role only (no email or any other data). CRs also see the join code, reports and
 * the removed list. Returns null when the user isn't a member.
 */
export async function hubView(userId: string, hubId: string, now = new Date()) {
  const me = await db.classMember.findUnique({ where: { hubId_userId: { hubId, userId } } });
  if (!me) return null;
  const cr = canModerate(me.role as ClassRole);
  const [hub, members, posts, bans] = await Promise.all([
    db.classHub.findUniqueOrThrow({ where: { id: hubId }, select: { id: true, name: true, section: true, joinOpen: true, joinCode: true, createdAt: true } }),
    db.classMember.findMany({ where: { hubId }, orderBy: [{ role: "asc" }, { joinedAt: "asc" }], select: { id: true, userId: true, role: true, user: { select: { name: true } } } }),
    db.classPost.findMany({
      where: { hubId, ...(cr ? {} : { hiddenAt: null }), OR: [{ startsAt: null }, { startsAt: { gte: new Date(now.getTime() - 7 * 86400_000) } }] },
      orderBy: { createdAt: "desc" },
      take: 100,
      include: { author: { select: { name: true } }, _count: { select: { reports: true } }, reports: { where: { userId }, select: { id: true } } },
    }),
    cr ? db.classBan.findMany({ where: { hubId }, select: { userId: true, createdAt: true, user: { select: { name: true } } } }) : Promise.resolve([]),
  ]);
  return {
    hub: { ...hub, joinCode: cr ? hub.joinCode : null },
    me: { memberId: me.id, role: me.role as ClassRole, muted: me.muted },
    members: members.map((m) => ({ id: m.id, name: m.user.name, role: m.role as ClassRole, isMe: m.userId === userId })),
    posts: posts.map((p) => ({
      id: p.id,
      kind: p.kind as PostInput["kind"],
      title: p.title,
      body: p.body,
      courseCode: p.courseCode,
      courseName: p.courseName,
      startsAt: p.startsAt,
      endsAt: p.endsAt,
      room: p.room,
      createdAt: p.createdAt,
      editedAt: p.editedAt,
      hidden: Boolean(p.hiddenAt),
      author: p.author?.name ?? "A former CR",
      mine: p.authorId === userId,
      reports: cr ? p._count.reports : 0,
      reportedByMe: p.reports.length > 0,
    })),
    bans: bans.map((b) => ({ userId: b.userId, name: b.user.name, since: b.createdAt })),
  };
}

/** Upcoming posts across the student's classes (Claude connector). */
export async function upcomingClassPosts(userId: string, from: Date, to: Date) {
  return db.classPost.findMany({
    where: { hiddenAt: null, hub: { members: { some: { userId } } }, OR: [{ startsAt: { gte: from, lte: to } }, { kind: "NOTICE", createdAt: { gte: new Date(from.getTime() - 3 * 86400_000) } }] },
    include: { hub: { select: { name: true } } },
    orderBy: [{ startsAt: { sort: "asc", nulls: "last" } }, { createdAt: "desc" }],
    take: 30,
  });
}
