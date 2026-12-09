import "server-only";
import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { log } from "@/server/log";
import { assignmentsText, attendanceText, consentBlock, gpaText, marksText, overviewText, timetableText, whatsNewText } from "./tools";

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;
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

/** A fresh, read-only Orbit MCP server for one request, bound to the user the access token belongs to. */
export function createOrbitMcpServer(userId: string): McpServer {
  const server = new McpServer(
    { name: "orbit", title: "Orbit", version: "1.0.0" },
    {
      instructions:
        "Orbit holds one NUST student's own academic records, copied from Qalam and the LMS: courses, timetable, attendance, marks with class averages, assignments and GPA. All tools are read-only. Times are in the student's timezone. Marks and GPA are as their teachers published them; the transcript is official.",
    },
  );

  server.registerTool(
    "get_overview",
    { title: "Today at a glance", description: "Today's date, the next unsubmitted deadline, today's classes with rooms, and counts of assignments due in 7 days, overdue ones and unseen updates. Start here for questions like \"what's on today?\".", inputSchema: z.object({}), annotations: READ_ONLY },
    async () => answer("get_overview", userId, () => overviewText(userId)),
  );

  server.registerTool(
    "list_assignments",
    {
      title: "Assignments",
      description: "Assignments from the LMS with course, due date, submission status and marks if graded. Use for \"what do I still have to submit?\", \"what's overdue?\" or \"what did I hand in?\".",
      inputSchema: z.object({
        filter: z.enum(["pending", "overdue", "submitted", "all"]).optional().describe('"pending" (default): not submitted yet. "overdue": past due and not submitted. "submitted": submitted or graded. "all".'),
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
      description: "Per course: the student's weighted percentage so far, how much of the course is graded, and the class average on the same assessments. With detail \"full\", every assessment's marks, weight and class average. Use for \"how am I doing in CS-212?\" or comparing with the class.",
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
      description: "Classes with start and end times and rooms, for today, tomorrow or this week, including cancellations Qalam recorded.",
      inputSchema: z.object({ day: z.enum(["today", "tomorrow", "week"]).optional().describe('Default "today".') }),
      annotations: READ_ONLY,
    },
    async (a) => answer("get_timetable", userId, () => timetableText(userId, a)),
  );

  server.registerTool(
    "whats_new",
    {
      title: "Recent updates",
      description: "The latest new marks (with weightage and class average), changed marks, official grades and newly posted assignments, newest first, marking which the student hasn't seen in Orbit yet.",
      inputSchema: z.object({ limit: z.number().int().min(1).max(50).optional().describe("How many updates. Default 10.") }),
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

  return server;
}
