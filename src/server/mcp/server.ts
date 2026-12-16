import "server-only";
import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { log } from "@/server/log";
import { MCP_PLAN_SCOPE } from "@/server/oauth/config";
import { addReminder, alertsText, assignmentsText, attendanceText, consentBlock, courseInfoText, examsText, gpaText, marksText, materialText, notificationsText, overviewText, syncStatusText, timetableText, whatsNewText } from "./tools";

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;
const PLANNING = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false } as const;
const NO_PLAN_SCOPE = "This connection can only read Orbit. To let Claude add reminders, disconnect Orbit in Claude's connector settings and connect it again, then choose Allow.";
const detail = z.enum(["summary", "full"]).optional().describe('"full" adds per-item rows (larger answer). Default "summary".');
const course = z.string().max(80).optional().describe('A course code like "CS-212" or part of a course name. Leave out for all courses.');

/** One tool call: consent check first, then the read. Only the tool name and timing are logged, never the result. */
async function answer(tool: string, userId: string, read: () => Promise<string>) {
  const started = Date.now();
  let ok = true;
  try {
    const text = (await consentBlock(userId)) ?? (await read());
    return { content: [{ type: "text" as const, text }] };
  } catch (error) {
    ok = false;
    log.warn("mcp.tool_failed", { tool, error: error instanceof Error ? error.name : "unknown" });
    return { content: [{ type: "text" as const, text: "Orbit couldn't read that right now. Try again in a moment." }], isError: true };
  } finally {
    log.info("mcp.tool", { tool, ms: Date.now() - started, ok });
  }
}

/** A fresh Orbit MCP server for one request, bound to the user the access token belongs to. */
export function createOrbitMcpServer(userId: string, scopes: string[] = []): McpServer {
  const canPlan = scopes.includes(MCP_PLAN_SCOPE);
  const server = new McpServer(
    { name: "orbit", title: "Orbit", version: "2.0.0" },
    {
      instructions:
        "Orbit holds one NUST student's own academic records, copied from Qalam and the LMS: courses, timetable (with make-up and cancelled classes Qalam announced), attendance, marks with Qalam weights and class averages, official course weightages and outlines, LMS submissions for the student's own section (with Opens and Due times and the LMS's submitted/to-do status), new LMS course material, quizzes and exams, GPA, the notification bell, when Qalam and the LMS last synced, plus their own reminders. Times are in the student's timezone. Marks and attendance come only from Qalam; the LMS gives submissions, deadlines and material. Marks and GPA are as their teachers published them; the transcript is official. An LMS item whose status Orbit hasn't read yet is \"due date passed\", not overdue: don't tell the student they missed it. If records look out of date, check get_sync_status. Orbit never predicts quizzes or marks; only report dates it lists. For a scheduled check-in or a proactive message (Claude Duet, a scheduled task), call get_alerts and message the student only when it lists something. add_reminder only adds a reminder for the student.",
    },
  );

  server.registerTool(
    "get_overview",
    { title: "Today at a glance", description: "Today's date, the next unsubmitted deadline, today's classes with rooms, counts of assignments due in 7 days, overdue ones and unseen updates, and when Qalam and the LMS last synced. Start here for questions like \"what's on today?\".", inputSchema: z.object({}), annotations: READ_ONLY },
    async () => answer("get_overview", userId, () => overviewText(userId)),
  );

  server.registerTool(
    "list_assignments",
    {
      title: "Assignments",
      description:
        "LMS submissions for the student's own section only (other sections' submission links are left out), with course, when submissions open, due date and the LMS's own status (submitted, to do, or not checked yet). Past-due items the LMS says are not submitted are \"overdue\"; past-due items whose status isn't known yet are \"due date passed\". Use for \"what do I still have to submit?\", \"what's overdue?\" or \"what did I hand in?\".",
      inputSchema: z.object({
        filter: z.enum(["pending", "overdue", "submitted", "all"]).optional().describe('"pending" (default): not submitted yet. "overdue": past due and the LMS says not submitted. "submitted": submitted or graded. "all".'),
        limit: z.number().int().min(1).max(50).optional().describe("How many to list, soonest due first. Default 10."),
        detail,
      }),
      annotations: READ_ONLY,
    },
    async (a) => answer("list_assignments", userId, () => assignmentsText(userId, a)),
  );

  server.registerTool(
    "get_marks",
    {
      title: "Marks and class averages",
      description:
        "Per course, from Qalam only: the student's weighted percentage so far (from each item's weight, or Qalam's category weights split evenly over a category's items), the share of the course graded and points earned, the class average on the same graded share, what's still to be graded and the most still possible. With detail \"full\", every assessment's marks, weight and class average. Use for \"how am I doing in CS-212?\" or comparing with the class.",
      inputSchema: z.object({ course, detail }),
      annotations: READ_ONLY,
    },
    async (a) => answer("get_marks", userId, () => marksText(userId, a)),
  );

  server.registerTool(
    "get_attendance",
    {
      title: "Attendance",
      description: "Per course: attendance percentage, classes attended out of recorded, the minimum required, and how many more classes can be missed (or must be attended to get back above it).",
      inputSchema: z.object({ course }),
      annotations: READ_ONLY,
    },
    async (a) => answer("get_attendance", userId, () => attendanceText(userId, a)),
  );

  server.registerTool(
    "get_timetable",
    {
      title: "Timetable",
      description: "Classes with start and end times and rooms, for today, tomorrow or this week, including make-up and cancelled classes that Qalam announced.",
      inputSchema: z.object({ day: z.enum(["today", "tomorrow", "week"]).optional().describe('Default "today".') }),
      annotations: READ_ONLY,
    },
    async (a) => answer("get_timetable", userId, () => timetableText(userId, a)),
  );

  server.registerTool(
    "whats_new",
    {
      title: "Recent updates",
      description: "The latest updates Orbit found in a sync, newest first, marking which the student hasn't seen: new and changed marks (with weightage and class average), official grades, new assignments, new LMS material and class changes.",
      inputSchema: z.object({
        limit: z.number().int().min(1).max(50).optional().describe("How many updates. Default 10."),
        kind: z.enum(["marks", "assignments", "material", "classes"]).optional().describe("Only one kind of update. Leave out for all."),
      }),
      annotations: READ_ONLY,
    },
    async (a) => answer("whats_new", userId, () => whatsNewText(userId, a)),
  );

  server.registerTool(
    "get_gpa",
    {
      title: "GPA",
      description: "Semester GPA (SGPA) for each term and the cumulative GPA (CGPA) from official grades Orbit has, with any caveats. The transcript is the official record. With detail \"full\", each course's grade and points.",
      inputSchema: z.object({ detail }),
      annotations: READ_ONLY,
    },
    async (a) => answer("get_gpa", userId, () => gpaText(userId, a)),
  );

  server.registerTool(
    "get_alerts",
    {
      title: "What needs attention now",
      description:
        "Everything the student should be told about soon: quizzes and exams, unsubmitted deadlines, LMS submissions that open soon, their reminders in the next N hours (default 48), plus overdue work and unseen new marks. Built for scheduled check-ins (Claude Duet, scheduled tasks): if it says nothing needs attention, don't message the student.",
      inputSchema: z.object({ hours: z.number().int().min(1).max(168).optional().describe("Look-ahead window in hours. Default 48.") }),
      annotations: READ_ONLY,
    },
    async (a) => answer("get_alerts", userId, () => alertsText(userId, a)),
  );

  server.registerTool(
    "get_course_info",
    {
      title: "Course weightages and outline",
      description:
        "Per course from Qalam: official assessment weightages per component (Lecture/Lab) with the allowed range and best-N rules, credit hours, instructor and upcoming quiz/exam dates Qalam lists. With detail \"full\", the course outline's books, learning outcomes and weekly plan. Use for \"how much is the mid worth in CS-110?\".",
      inputSchema: z.object({ course, detail }),
      annotations: READ_ONLY,
    },
    async (a) => answer("get_course_info", userId, () => courseInfoText(userId, a)),
  );

  server.registerTool(
    "get_exams",
    {
      title: "Quizzes and exams",
      description: "Days until each quiz and exam on the student's calendar (from the LMS or added by the student), soonest first. Use for \"how many days till my midterm?\". Orbit doesn't guess dates it doesn't have.",
      inputSchema: z.object({ days: z.number().int().min(1).max(180).optional().describe("How far ahead to look, in days. Default 60.") }),
      annotations: READ_ONLY,
    },
    async (a) => answer("get_exams", userId, () => examsText(userId, a)),
  );

  server.registerTool(
    "get_new_material",
    {
      title: "New LMS material",
      description: "Lecture slides, files, folders and links teachers newly added on the LMS for the student's courses (their own section's), newest first, with links. Use for \"did the teacher upload the slides?\" or \"anything new on the LMS for CS-110?\".",
      inputSchema: z.object({ course, days: z.number().int().min(1).max(120).optional().describe("How many days back. Default 14.") }),
      annotations: READ_ONLY,
    },
    async (a) => answer("get_new_material", userId, () => materialText(userId, a)),
  );

  server.registerTool(
    "get_notifications",
    {
      title: "Notification bell",
      description: "What Orbit's notification bell shows: deadlines due within a day and quizzes or exams within three days, then recent updates (marks, assignments, material, class changes) with which ones are unseen.",
      inputSchema: z.object({
        unseenOnly: z.boolean().optional().describe("Only updates the student hasn't seen. Default false."),
        limit: z.number().int().min(1).max(25).optional().describe("How many updates. Default 15."),
      }),
      annotations: READ_ONLY,
    },
    async (a) => answer("get_notifications", userId, () => notificationsText(userId, a)),
  );

  server.registerTool(
    "get_sync_status",
    {
      title: "Sync status",
      description: "When Qalam and the LMS last synced into Orbit, whether a connection needs attention, and how syncing works. Use when records look out of date, or for \"is Orbit up to date?\".",
      inputSchema: z.object({}),
      annotations: READ_ONLY,
    },
    async () => answer("get_sync_status", userId, () => syncStatusText(userId)),
  );

  const when = z.string().max(40);

  server.registerTool(
    "add_reminder",
    {
      title: "Set a reminder",
      description: "Schedules an Orbit reminder (push notification in the browser and Android app, and listed by get_alerts). Only when the student asks for it.",
      inputSchema: z.object({
        title: z.string().min(1).max(200),
        at: when.describe('When, in the student\'s timezone: "YYYY-MM-DD HH:mm".'),
        repeat: z.enum(["none", "daily", "weekdays", "weekly"]).optional().describe('Default "none".'),
        note: z.string().max(1000).optional(),
      }),
      annotations: PLANNING,
    },
    async (a) => answer("add_reminder", userId, async () => (canPlan ? addReminder(userId, a) : NO_PLAN_SCOPE)),
  );

  return server;
}
