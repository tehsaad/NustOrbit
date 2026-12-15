# Orbit connector for Claude (MCP)

Orbit runs a remote [MCP](https://modelcontextprotocol.io) server so you can ask Claude about your own academic records: "what's due this week?", "how am I doing in CS-212 compared with the class?", "how many more OS lectures can I miss?". Claude can read what Orbit has and, if you allow it, add tasks and reminders and tick tasks off. It can't change marks, attendance or assignments, and can't change anything in Qalam or the LMS.

## Add it to Claude

1. In Claude, open **Settings → Connectors → Add custom connector**.
2. Name it `Orbit` and set the URL to:

   ```
   https://nustorbit.vercel.app/api/mcp
   ```

3. Click **Connect**. Claude opens Orbit's sign-in page. Sign in the way you normally do (Sign in with NUST, or your Orbit password, plus the two-step code if you turned it on).
4. Orbit asks: **Allow Claude to use your Orbit data?** It lists what Claude can read and that it can add tasks and reminders. Choose **Allow**.
5. In a chat, turn the Orbit connector on from the tools menu and ask away.

If Orbit isn't storing your records yet (you chose **Not now** on the storage prompt), every tool answers with a short note asking you to allow it in Orbit (Settings → Your data). No data is returned until you do.

## What each tool returns

All answers are short plain text in your timezone. Sizes below were measured on a student with 6 courses, 48 marks, 18 pending assignments and 12 updates (about 4 characters per token).

| Tool | Ask it for | Returns | Typical size |
| --- | --- | --- | --- |
| `get_overview` | "What's on today?" | Date and time, next unsubmitted deadline, today's classes (time, room), counts: due in 7 days, overdue, unseen updates, and when Qalam and the LMS last synced | ~110 tokens |
| `list_assignments` | "What do I still have to submit?" | LMS submissions for your own section only. `filter`: `pending` (default), `overdue`, `submitted`, `all`; `limit` (default 10, max 50). Title, course, Opens and Due times, the LMS's status (submitted, not submitted, or not checked yet), section, marks if graded. Past due and not submitted is "overdue"; past due with the status not checked yet is "due date passed" | ~210 tokens for 10 |
| `get_marks` | "How am I doing in CS-212?" | Per course, from Qalam only: your weighted % so far (item weights, or Qalam's category weights split over each category's items), the graded share and points earned, the class average on the same graded share, what's still to be graded and the most still possible. Optional `course` (code or part of the name). `detail: "full"` adds every assessment's marks, weight and class average | ~210 tokens; ~840 with `full` |
| `get_attendance` | "Can I skip tomorrow's lab?" | Per course: %, attended/recorded, the minimum, and how many more you can miss (or must attend). Optional `course` | ~95 tokens |
| `get_timetable` | "What classes do I have tomorrow?" | `day`: `today` (default), `tomorrow`, `week`. Times, titles, rooms, make-up and cancelled classes Qalam notices announced | ~25 tokens a day, ~165 a week |
| `get_course_info` | "How much is the mid worth in CS-110?" | Per course: official Qalam weightages per component with allowed range and best-N rule, credit hours, upcoming Qalam quiz/exam dates. `detail: "full"` adds books, CLOs and weekly plan | ~90 tokens a course |
| `get_notices` | "Any announcements?" | Qalam notifications and course announcements, newest first. Optional `course`, `limit` | ~40 tokens each |
| `get_fees` | "Do I owe any fees?" | Fee and mess invoices: amount, due date, Qalam status, paid date, scholarship | ~35 tokens each |
| `get_class_posts` | "Did the CR post anything?" | Class representative posts from the student's class hubs: makeup and cancelled classes, quiz and test dates, notices. Optional `days` (default 14) | ~40 tokens each |
| `whats_new` | "Any new marks?" | Latest new or changed marks (with weightage and class average), official grades, new assignments, new LMS material, notices, class changes, fees and CR posts, newest first, marking unseen ones. `limit` default 10; `kind` (`marks`, `assignments`, `material`, `notices`, `classes`, `fees`, `posts`) for one kind | ~330 tokens for 10 |
| `get_new_material` | "Did the teacher upload the slides?" | Files, folders and links newly added on the LMS for your own section, newest first, with links. Optional `course`, `days` (default 14) | ~45 tokens each |
| `get_notifications` | "What's in my notifications?" | What Orbit's bell shows: deadlines due within a day, quizzes and exams within three days, then recent updates with unseen ones marked. Optional `unseenOnly`, `limit` (default 15) | ~250 tokens |
| `get_sync_status` | "Is Orbit up to date?" | When Qalam and the LMS last synced, whether a connection needs reconnecting, and whether the LMS syncs through the extension | ~90 tokens |
| `get_gpa` | "What's my CGPA?" | SGPA per term and CGPA from the grades Orbit has, with caveats. The transcript is official. `detail: "full"` lists each course's grade | ~55 tokens |
| `get_alerts` | Scheduled check-ins, "anything I should know?" | Quizzes, exams, make-up/cancelled classes, unpaid invoices due, unsubmitted deadlines, LMS submissions that open soon, reminders and tasks in the next `hours` (default 48), overdue work, unseen updates, a streak about to break. Says "Don't send a message" when there's nothing | ~60–300 tokens |
| `get_exams` | "How many days till my midterm?" | Days until each quiz and exam on the calendar, `days` ahead (default 60). Never guessed | ~25 tokens each |
| `list_tasks` | "What's on my to-do list?" | Streak, today's done/planned tasks and focus minutes, open tasks soonest first | ~150 tokens |
| `add_task` | "Add revise trees for Friday 6 PM" | Adds a task (`title`, optional `due` "YYYY-MM-DD HH:mm", `course`, `priority`, `notes`). Needs `orbit:plan` | one line |
| `complete_task` | "I finished the lab prep" | Ticks off the open task whose title matches; asks which if several do. Needs `orbit:plan` | one line |
| `add_reminder` | "Remind me Sunday 9 PM to start the report" | Orbit reminder (`title`, `at`, optional `repeat`, `note`), delivered as an Orbit notification and listed by `get_alerts`. Needs `orbit:plan` | one line |

`get_marks` also lists each course's Qalam category weights with your average and the class average per category.

## Reminders from Claude: scheduled tasks or Claude Duet

An MCP server can't push messages into Claude by itself, so reminders work the other way round: Claude checks Orbit on a schedule and messages the student. This works the same on iPhone, Android and the web, without Orbit's Android app.

- **Claude scheduled task** (no extra subscription): create a daily scheduled task with the prompt below.
- **Claude Duet**: connect Orbit in Duet and give it the same prompt; it checks connected apps on its regular rounds.

```
Every day at 8 AM and 8 PM, use the Orbit connector's get_alerts tool. If it lists anything, send me a short message with each quiz, exam, deadline, reminder and task, soonest first. If it says nothing needs attention, don't message me.
```

The same prompt is on Orbit's Settings page under **Reminders from Claude**.

Every answer is capped at about 1,500 tokens (about 6,000 with `detail: "full"`). Longer lists end with "…and N more lines not shown". Claude also reads the tool list (~1,100 tokens) once per conversation when the connector is on.

## How it works

- **Endpoint:** `POST /api/mcp`, MCP Streamable HTTP, served statelessly with the official TypeScript SDK (`@modelcontextprotocol/server`).
- **Sign-in:** OAuth 2.1. Orbit is its own authorization server:
  - Discovery: `/.well-known/oauth-protected-resource/api/mcp` (RFC 9728) and `/.well-known/oauth-authorization-server` (RFC 8414).
  - Dynamic client registration: `/api/oauth/register` (RFC 7591, public clients).
  - Authorization code with PKCE S256: `/oauth/authorize`.
  - Tokens: `/api/oauth/token`, with rotating refresh tokens. Revocation: `/api/oauth/revoke`.
- **Who it reads for:** each access token belongs to the one Orbit user who approved it while signed in. The tools take that user from the token; tool arguments can't name another user.
- **Tokens:** access tokens last 1 hour, refresh tokens 30 days. Each refresh replaces both. Only SHA-256 hashes are stored. The token is issued for `https://nustorbit.vercel.app/api/mcp` only (RFC 8707 resource), with scope `orbit:read` (always) and `orbit:plan` (add tasks and reminders, tick tasks off) unless the client asks for read only. Connections made before `orbit:plan` existed stay read-only and the planning tools say how to reconnect.
- **Limits:** 120 MCP requests per minute per student; client registration and token requests are limited per IP.
- **Logs:** tool name, duration and success only. Answers are never logged.
- **Never returned:** passwords, tokens, raw Qalam/LMS pages or internal ids.

## Revoke access

- **In Orbit:** Settings → **Connected apps** → **Disconnect**. Claude's tokens stop working immediately.
- **In Claude:** remove the connector under Settings → Connectors. To be sure it can't come back with an old token, also disconnect it in Orbit.

## Troubleshooting

- **"Orbit isn't storing this student's academic records yet"**: open Orbit and choose **Allow** on the storage prompt, or allow it in Settings → Your data.
- **Claude says the connector needs authentication again**: the refresh token expired (30 days unused) or the app was disconnected. Click **Connect** again.
- **"This app isn't registered with Orbit"** on the consent page: remove the connector in Claude and add it again.
