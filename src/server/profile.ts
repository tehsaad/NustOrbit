import "server-only";
import { db } from "@/server/db";
import { cleanPersonName } from "@/domain/names";

/** Uses the name Qalam or the LMS shows for the student (e.g. "Saad Rizwan") as their Orbit name. */
export async function applyUniversityName(userId: string, raw: string | null | undefined): Promise<void> {
  const name = cleanPersonName(raw);
  if (!name) return;
  await db.user.updateMany({ where: { id: userId, NOT: { name } }, data: { name } });
}
