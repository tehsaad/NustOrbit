import { redirect } from "next/navigation";
import { requireUser } from "@/server/auth/session";
import { db } from "@/server/db";
import { getTimezone } from "@/server/prefs";

export const dynamic = "force-dynamic";

/** Entry point for the command palette's "New note": creates an empty note and opens it. */
export default async function NewNotePage({ searchParams }: { searchParams: Promise<{ course?: string }> }) {
  const user = await requireUser();
  const courseId = (await searchParams).course;
  // From the "What did you learn today?" prompt: a note for that course, titled with the date.
  const course = courseId ? await db.course.findFirst({ where: { id: courseId, userId: user.id }, select: { id: true, code: true, name: true } }) : null;
  const tz = course ? await getTimezone(user.id) : null;
  const title = course && tz ? `What I learnt in ${course.code ?? course.name}, ${new Intl.DateTimeFormat("en-GB", { timeZone: tz, day: "numeric", month: "short" }).format(new Date())}` : "Untitled";
  const note = await db.note.create({ data: { userId: user.id, title, content: "", courseId: course?.id ?? null, ...(course ? { folder: "Class notes", tags: ["reflection"] } : {}) } });
  redirect(`/notes/${note.id}`);
}
