# Orbit connector for Claude (MCP)

Orbit runs a remote [MCP](https://modelcontextprotocol.io) server so you can ask Claude about your own academic records: "what's due this week?", "how am I doing in CS-212 compared with the class?", "how many more OS lectures can I miss?". It is **read-only**: Claude can read what Orbit has, and can't change anything in Orbit, Qalam or the LMS.

## Add it to Claude

1. In Claude, open **Settings → Connectors → Add custom connector**.
2. Name it `Orbit` and set the URL to:

   ```
   https://nustorbit.vercel.app/api/mcp
   ```

3. Click **Connect**. Claude opens Orbit's sign-in page. Sign in the way you normally do (Sign in with NUST, or your Orbit password, plus the two-step code if you turned it on).
4. Orbit asks: **Allow Claude to read your Orbit data?** Choose **Allow**.
5. In a chat, turn the Orbit connector on from the tools menu and ask away.

If Orbit isn't storing your records yet (you chose **Not now** on the storage prompt), every tool answers with a short note asking you to allow it in Orbit (Settings → Your data). No data is returned until you do.

## What each tool returns

All answers are short plain text in your timezone. Sizes below were measured on a student with 6 courses, 48 marks, 18 pending assignments and 12 updates (about 4 characters per token).

| Tool | Ask it for | Returns | Typical size |
| --- | --- | --- | --- |
| `get_overview` | "What's on today?" | Date and time, next unsubmitted deadline, today's classes (time, room), counts: due in 7 days, overdue, unseen updates | ~80 tokens |
| `list_assignments` | "What do I still have to submit?" | `filter`: `pending` (default), `overdue`, `submitted`, `all`; `limit` (default 10, max 50). Title, course, due date, LMS submission status, marks if graded | ~185 tokens for 10 |
| `get_marks` | "How am I doing in CS-212?" | Per course: your weighted % so far, how much is graded, and the class average on the same assessments. Optional `course` (code or part of the name). `detail: "full"` adds every assessment's marks, weight and class average | ~210 tokens; ~840 with `full` |
| `get_attendance` | "Can I skip tomorrow's lab?" | Per course: %, attended/recorded, the minimum, and how many more you can miss (or must attend). Optional `course` | ~95 tokens |
| `get_timetable` | "What classes do I have tomorrow?" | `day`: `today` (default), `tomorrow`, `week`. Times, titles, rooms, cancellations | ~25 tokens a day, ~165 a week |
| `whats_new` | "Any new marks?" | Latest new or changed marks (with weightage and class average), official grades and new assignments, newest first, marking unseen ones. `limit` default 10 | ~330 tokens for 10 |
| `get_gpa` | "What's my CGPA?" | SGPA per term and CGPA from the grades Orbit has, with caveats. The transcript is official. `detail: "full"` lists each course's grade | ~55 tokens |

Every answer is capped at about 1,500 tokens (about 6,000 with `detail: "full"`). Longer lists end with "…and N more lines not shown". Claude also reads the tool list (~1,100 tokens) once per conversation when the connector is on.

## How it works

- **Endpoint:** `POST /api/mcp`, MCP Streamable HTTP, served statelessly with the official TypeScript SDK (`@modelcontextprotocol/server`).
- **Sign-in:** OAuth 2.1. Orbit is its own authorization server:
  - Discovery: `/.well-known/oauth-protected-resource/api/mcp` (RFC 9728) and `/.well-known/oauth-authorization-server` (RFC 8414).
  - Dynamic client registration: `/api/oauth/register` (RFC 7591, public clients).
  - Authorization code with PKCE S256: `/oauth/authorize`.
  - Tokens: `/api/oauth/token`, with rotating refresh tokens. Revocation: `/api/oauth/revoke`.
- **Who it reads for:** each access token belongs to the one Orbit user who approved it while signed in. The tools take that user from the token; tool arguments can't name another user.
- **Tokens:** access tokens last 1 hour, refresh tokens 30 days. Each refresh replaces both. Only SHA-256 hashes are stored. The token is issued for `https://nustorbit.vercel.app/api/mcp` only (RFC 8707 resource), with the single scope `orbit:read`.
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
