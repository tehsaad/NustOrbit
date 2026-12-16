# Architecture

Orbit is one Next.js web application backed by one PostgreSQL database. It copies a NUST student's own records from **Qalam** (marks, attendance, timetable, results) and the **LMS** (assignments, deadlines, submission status, new material) into its database, then shows them in one place. There are no microservices and no always-running servers: everything runs as short-lived functions on Vercel.

## The big picture

```
                    ┌──────────────────────── Vercel (Next.js app) ─────────────────────────┐
 Student's browser ─┤  Pages (server-rendered)     Server actions        API routes          │
 or Android app     │  /dashboard /marks …          (forms, buttons)      /api/mcp  /api/cron │
                    │            │                        │                   │        │       │
                    │            └──────────── src/server (queries, sync, notify) ─────┘       │
                    └───────────────────────────────────┬───────────────────────────────────────┘
                                                        │ Prisma
                                                        ▼
                                              PostgreSQL (Neon)
       ▲                    ▲                         ▲                         ▲
       │ signs in like a    │ browser extension       │ OAuth + MCP             │ hourly / daily
       │ browser, reads     │ posts the student's     │ (Claude reads the       │ GitHub Actions +
       │ HTML pages         │ own LMS pages           │ student's records)      │ Vercel Cron
     Qalam                NUST LMS                  Claude                    Scheduler
```

## The four ways data comes in

| Source | How Orbit gets it | What it brings |
| --- | --- | --- |
| **Qalam** (`qalam.nust.edu.pk`) | Qalam has no API. Orbit signs in with the student's NUST login (stored encrypted) the way a browser does, opens the student pages and reads the HTML tables (`src/server/integrations/providers/qalam-*.ts`, parsers in `src/domain/qalam-*.ts`). | Courses, attendance, marks with class averages and category weights, timetable, results (GPA), course outlines, quiz/exam dates, exam datesheet, make-up and cancelled classes. |
| **LMS** (`lms.nust.edu.pk`) | NUST blocks app sign-in, so a small **browser extension** (`extension/`) reads the student's own LMS pages while they are signed in and sends them to `/api/extension/sync` with a pairing token. | Assignments for the student's section, opens/due times, submitted or not, new lecture material. |
| **The student** | Forms in the app (server actions in `src/server/actions`). | Settings, reminders, personal calendar events, course targets. |
| **Claude** (read side) | Claude connects to `/api/mcp` with OAuth 2.1 and calls Orbit's tools (`src/server/mcp`). It reads; it can only write reminders. | Nothing stored except reminders Claude adds when asked. |

**Rule:** marks and attendance come only from Qalam. The LMS is used for submissions, deadlines and material. University data is read-only in Orbit.

## How a sync works

1. Something triggers a sync: the student opens the app (if the last sync is over 15 minutes old), presses **Sync now**, or the hourly scheduler calls `/api/cron/sync`.
2. `runSync` (`src/server/integrations/sync.ts`) takes a lock on that student's connection so two syncs never run at once, and records a `SyncRun` row.
3. The Qalam or LMS adapter fetches pages and **upserts** rows. Each row has a `source` (`QALAM`, `LMS`, …) and an `externalId`, and the pair is unique per student, so running the sync again updates rows instead of duplicating them. Rows Qalam no longer shows are deleted.
4. Orbit compares a snapshot from before and after the sync (`src/domain/activity.ts`). Differences (a new mark, a new assignment, a cancelled class) become `ActivityEvent` rows for the "What's new" feed and the notification bell, and a push notification.

## Code layout

| Folder | What lives there |
| --- | --- |
| `src/app` | Pages and API routes (Next.js App Router). `(app)/` is the signed-in app: dashboard, academics, courses, marks, assignments, attendance, timetable, calendar, integrations, settings. |
| `src/components` | UI pieces. `components/ui` are shadcn/ui primitives. |
| `src/domain` | Pure logic with no database or network: grade and GPA maths, attendance allowance, timetable recurrence, time zones, Qalam HTML parsers, alert texts. Easy to unit test. |
| `src/server/queries` | Read data for pages (always filtered by the signed-in user's id). |
| `src/server/actions` | Writes from forms and buttons, validated with Zod. |
| `src/server/integrations` | Qalam and LMS adapters, the sync engine, the encrypted credential vault. |
| `src/server/notify` | Push notifications (Web Push for browsers, Firebase for the Android app), reminder delivery, exam/deadline alerts. |
| `src/server/mcp`, `src/server/oauth` | The Claude connector and its OAuth server. |
| `src/server/auth` | Sign-in (Better Auth): sessions, Argon2id passwords, two-factor, Sign in with NUST. |
| `prisma/` | Database schema and migrations. |
| `extension/` | The LMS browser extension. `mobile/` is the Android app (a Capacitor wrapper around the website). |

## How data is stored

One PostgreSQL database (hosted on Neon), accessed through Prisma. Every table that holds a student's data has a `userId` column, and every query filters by it, so one student can never read another's rows. Times are stored in UTC and shown in the student's time zone (default Asia/Karachi).

| Group | Tables | Notes |
| --- | --- | --- |
| Accounts | `user`, `session`, `account`, `twoFactor`, `verification`, `rateLimit`, `UserPreference` | Passwords hashed with Argon2id. Sessions live in the database so they can be revoked. |
| Academics | `Course`, `CourseWeightage`, `Assessment` (each quiz/assignment mark), `Grade` (official results), `AttendanceRecord` | Copied from Qalam. |
| Schedule | `TimetableEntry` (weekly class slot), `ClassSession` (make-up or cancelled class), `CalendarEvent` (quizzes, exams, personal events) | The weekly timetable is expanded into real dates when a page asks for them. |
| LMS work | `Assignment`, `Submission`, `LmsMaterial` | From the browser extension, only for the student's own section. |
| Reminders and alerts | `Reminder`, `NotificationDelivery`, `AlertLog`, `PushSubscription`, `DeviceToken` | `AlertLog` makes sure each alert is sent once. |
| Sync bookkeeping | `IntegrationConnection`, `EncryptedCredential`, `SyncRun`, `ActivityEvent`, `ExtensionToken` | Credentials (the Qalam login, cookies) are encrypted with AES-256-GCM before they are saved. |
| Claude connector | `OAuthClient`, `OAuthAuthCode`, `OAuthGrant` | Only SHA-256 hashes of tokens are stored. |
| Security log | `AuditEvent` | Sign-ins, connections, exports. |

Nothing is fetched or stored until the student allows it (`UserPreference.dataConsentAt`). Settings → Your data downloads everything as JSON.

## Scheduled jobs

| Job | Runs | Does |
| --- | --- | --- |
| `/api/cron/sync` | Hourly (GitHub Actions `sync.yml`) and daily (Vercel Cron) | Re-syncs Qalam for every connected student. |
| `/api/cron/reminders` | Every 10 minutes (GitHub Actions `reminders.yml`) and daily (Vercel Cron) | Sends due reminders, 2-day quiz/exam and deadline alerts, make-up class alerts and the Sunday week-ahead summary. |

Both routes require a secret (`CRON_SECRET`), so nobody else can trigger them.

## Tech stack

Next.js 16 (App Router, React 19) · TypeScript · Tailwind CSS 4 + shadcn/ui · PostgreSQL (Neon) + Prisma 7 · Better Auth · Zod · Vitest (unit + integration with a throwaway Postgres) · Playwright (browser tests) · Vercel hosting · Capacitor (Android).
