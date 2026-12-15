import "server-only";
import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { log } from "@/server/log";
import { MCP_PLAN_SCOPE } from "@/server/oauth/config";
import { addReminder, addTask, alertsText, classPostsText, assignmentsText, attendanceText, completeTask, consentBlock, courseInfoText, examsText, feesText, gpaText, marksText, materialText, noticesText, notificationsText, overviewText, syncStatusText, tasksText, timetableText, whatsNewText } from "./tools";

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;
const PLANNING = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false } as const;
const NO_PLAN_SCOPE = "This connection can only read Orbit. To let Claude add tasks and reminders, disconnect Orbit in Claude's connector settings and connect it again, then choose Allow.";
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
    { name: "orbit", title: "Orbit", version: "1.1.0" },
    {
      instructions:
        "Orbit holds one NUST student's own academic records, copied from Qalam and the LMS: courses, timetable (with make-up and cancelled classes Qalam announced), attendance, marks with Qalam weights and class averages, official course weightages and outlines, Qalam notices, fee invoices, LMS submissions for the student's own section (with Opens and Due times and the LMS's submitted/to-do status), new LMS course material, quizzes and exams, GPA, the notification bell, when Qalam and the LMS last synced, plus their own tasks, reminders and study streak. Times are in the student's timezone. Marks and attendance come only from Qalam; the LMS gives submissions, deadlines and material. Marks and GPA are as their teachers published them; the transcript is official. An LMS item whose status Orbit hasn't read yet is \"due date passed\", not overdue: don't tell the student they missed it. If records look out of date, check get_sync_status. Orbit never predicts quizzes or marks; only report dates it lists. For a scheduled check-in or a proactive message (Claude Duet, a scheduled task), call get_alerts and message the student only when it lists something. add_task, complete_task and add_reminder change only the student's own Orbit tasks and reminders.",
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
      description: "Classes with start and end times and rooms, for today, tomorrow or this week, including make-up and cancelled classes that Qalam notices announced.",
      inputSchema: z.object({ day: z.enum(["today", "tomorrow", "week"]).optional().describe('Default "today".') }),
      annotations: READ_ONLY,
    },
    async (a) => answer("get_timetable", userId, () => timetableText(userId, a)),
  );

  server.registerTool(
    "whats_new",
    {
      title: "Recent updates",
      description: "The latest updates Orbit found in a sync, newest first, marking which the student hasn't seen: new and changed marks (with weightage and class average), official grades, new assignments, new LMS material, Qalam notices, class changes, fee invoices and class representative posts.",
      inputSchema: z.object({
        limit: z.number().int().min(1).max(50).optional().describe("How many updates. Default 10."),
        kind: z.enum(["marks", "assignments", "material", "notices", "classes", "fees", "posts"]).optional().describe("Only one kind of update. Leave out for all."),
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
        "Everything the student should be told about soon: quizzes and exams, unsubmitted deadlines, LMS submissions that open soon, their reminders and tasks in the next N hours (default 48), plus overdue work, unseen new marks and a streak about to break. Built for scheduled check-ins (Claude Duet, scheduled tasks): if it says nothing needs attention, don't message the student.",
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
    "get_notices",
    {
      title: "Qalam notices",
      description: "Qalam portal notifications and course announcements, newest first, as posted. Use for \"any announcements?\" or \"did the teacher post anything for CS-110?\".",
      inputSchema: z.object({ course, limit: z.number().int().min(1).max(50).optional().describe("How many. Default 10.") }),
      annotations: READ_ONLY,
    },
    async (a) => answer("get_notices", userId, () => noticesText(userId, a)),
  );

  server.registerTool(
    "get_class_posts",
    {
      title: "Class representative posts",
      description: "What the student's class representatives posted in their Orbit class hubs: makeup classes, cancelled classes, quiz and test dates, and notices, soonest first. These are dates the CR announced. Use for \"did the CR post anything?\" or \"is there a makeup class this week?\".",
      inputSchema: z.object({ days: z.number().int().min(1).max(60).optional().describe("How many days ahead. Default 14.") }),
      annotations: READ_ONLY,
    },
    async (a) => answer("get_class_posts", userId, () => classPostsText(userId, a)),
  );

  server.registerTool(
    "get_fees",
    {
      title: "Fee invoices",
      description: "Fee and mess invoices (challans) from Qalam: amount, due date, status, paid date and scholarship. Use for \"do I have any unpaid fees?\".",
      inputSchema: z.object({}),
      annotations: READ_ONLY,
    },
    async () => answer("get_fees", userId, () => feesText(userId)),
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
    "list_tasks",
    {
      title: "Tasks and streak",
      description: "The student's open Orbit tasks (study tasks, assignment milestones) soonest first, with their study streak, today's done/planned tasks and focused minutes.",
      inputSchema: z.object({ limit: z.number().int().min(1).max(50).optional().describe("How many tasks. Default 15.") }),
      annotations: READ_ONLY,
    },
    async (a) => answer("list_tasks", userId, () => tasksText(userId, a)),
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
      description: "What Orbit's notification bell shows: deadlines due within a day and quizzes or exams within three days, then recent updates (marks, assignments, material, notices, class changes) with which ones are unseen.",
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
    "add_task",
    {
      title: "Add a task",
      description: "Adds a task to the student's Orbit to-do list. Only when the student asks for it.",
      inputSchema: z.object({
        title: z.string().min(1).max(200),
        due: when.optional().describe('Due time in the student\'s timezone, "YYYY-MM-DD HH:mm" (or just the date for 09:00).'),
        course: z.string().max(80).optional().describe("Course code or part of its name."),
        priority: z.enum(["high", "normal", "low"]).optional(),
        notes: z.string().max(2000).optional(),
      }),
      annotations: PLANNING,
    },
    async (a) => answer("add_task", userId, async () => (canPlan ? addTask(userId, a) : NO_PLAN_SCOPE)),
  );

  server.registerTool(
    "complete_task",
    {
      title: "Tick off a task",
      description: "Marks one of the student's open Orbit tasks done, matched by its title. If several match, it lists them so you can ask which.",
      inputSchema: z.object({ title: z.string().min(1).max(200).describe("The task's title, or a distinctive part of it.") }),
      annotations: PLANNING,
    },
    async (a) => answer("complete_task", userId, async () => (canPlan ? completeTask(userId, a) : NO_PLAN_SCOPE)),
  );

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
