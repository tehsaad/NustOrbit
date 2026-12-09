import { NextResponse } from "next/server";
import { isAuthorizedCron } from "@/server/cron-auth";
import { dispatchDueReminders } from "@/server/notify/dispatch";
import { dispatchDueAlerts } from "@/server/notify/due-alerts";

export const maxDuration = 120;

export async function GET(request: Request) {
  if (!isAuthorizedCron(request)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const reminders = await dispatchDueReminders();
  const dueAlerts = await dispatchDueAlerts();
  return NextResponse.json({ ...reminders, dueAlerts });
}

export const POST = GET;
