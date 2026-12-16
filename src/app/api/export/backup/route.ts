import { NextResponse } from "next/server";
import { db } from "@/server/db";
import { getUserOrNull } from "@/server/auth/session";
import { recordAudit } from "@/server/audit";

/** Full JSON export of the signed-in user's Orbit data (never includes credentials). */
export async function GET() {
  const user = await getUserOrNull();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const where = { userId: user.id };
  const [preference, courses, assessments, grades, assignments, submissions, timetable, classSessions, attendance, events, reminders, connections, weightages] = await Promise.all([
    db.userPreference.findUnique({ where }),
    db.course.findMany({ where }),
    db.assessment.findMany({ where }),
    db.grade.findMany({ where }),
    db.assignment.findMany({ where }),
    db.submission.findMany({ where }),
    db.timetableEntry.findMany({ where }),
    db.classSession.findMany({ where }),
    db.attendanceRecord.findMany({ where }),
    db.calendarEvent.findMany({ where }),
    db.reminder.findMany({ where }),
    db.integrationConnection.findMany({ where, select: { provider: true, status: true, accountLabel: true, grantedScopes: true, lastSuccessAt: true } }),
    db.courseWeightage.findMany({ where }),
  ]);
  await recordAudit({ userId: user.id, action: "data.exported" });
  return NextResponse.json(
    { exportedAt: new Date().toISOString(), user: { name: user.name, email: user.email }, preference, courses, assessments, grades, assignments, submissions, timetable, classSessions, attendance, events, reminders, connections, weightages },
    { headers: { "Content-Disposition": 'attachment; filename="orbit-backup.json"', "Cache-Control": "no-store" } },
  );
}
