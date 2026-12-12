# Orbit

**Everything in sync. Nothing forgotten.**

Orbit is a private, single-user academic and productivity command center for a NUST student: classes, deadlines, marks, attendance, calendar, tasks, notes and reminders in one place, with honest source labels and freshness on every item.

> Orbit is an independent student-built tool. It is **not** an official NUST application and is not affiliated with NUST, its LMS, or Qalam.

Production: https://nustorbit.vercel.app (private; registration is disabled)

## What it does

| Area | Highlights |
| --- | --- |
| Overview | Live clock, next class countdown, today's agenda across sources, deadlines, exams, recent marks, attendance, tasks, Gmail summary, reminders, source freshness |
| Academics / Courses | Per-course standing, attendance risk, official grades, credit hours |
| Marks | Raw % vs weighted contribution vs official grade kept separate; target planner ("need X% on remaining Y%"); class-average comparison only when provided (manual input labelled); semester GPA / CGPA from recorded grade points, or from letters via a grade scale you confirm (NUST undergraduate preset included); repeated-course policy; target-CGPA and what-if SGPA planner |
| Assignments | Filters (pending, today, week, overdue, submitted, graded); university status separate from your own progress; checklists, notes, original links; email-derived items stay "Suggested" until confirmed |
| Timetable | Weekly recurrence in a configurable timezone, cancellations / make-up sessions, conflict detection, next-class countdown |
| Attendance | User-configured threshold (never assumed), late/leave policy, allowable absences / recovery sessions, history with source labels |
| Calendar | Day / week / month; classes, deadlines, exams, Google events, tasks, reminders; conflict highlighting; drag-to-reschedule for Orbit-owned events; confirmed push to Google with If-Match protection |
| Tasks, Notes | Prioritised tasks linked to courses/assignments; Markdown notes with autosave, tags, folders, pins, search, export |
| Reminders | One-time / recurring; push, email, in-app; idempotent delivery history with retries; `.ics` export with alerts for phone calendars |
| Android app | `mobile/` (Capacitor). Phone notifications for reminders, deadlines, exams and classes; new marks/submission updates pushed in the background via Firebase once configured ([setup](docs/android.md#background-notifications-firebase)); class alarms in the Clock app. APK built by GitHub Actions ([install](docs/android.md)). iOS: Add to Home Screen |
| Integrations | Registry with capabilities, permissions, freshness, sync history, connect/disconnect, encrypted credentials |
| Security | Argon2id, DB sessions with idle + absolute expiry, revocation UI, TOTP 2FA, rate limiting, audit log |

## Status (2026-10-29)

| Area | State |
| --- | --- |
| Production | Healthy at https://nustorbit.vercel.app (Git-connected; `main` deploys automatically) |
| First account | Not created yet. Run `npm run admin:invite -- --email you@example.com` and open the printed link (single use, 24 h) |
| Tests | 83 unit + integration, 13 Playwright E2E; all passing locally and in GitHub CI |
| NUST LMS | Verified Moodle with web services enabled. Live sync needs `LMS_LEGACY_TLS=1` (the server's TLS is outdated) or `.ics` upload. Not yet tested with real student data |
| Qalam | Account sync (sign in with your Qalam login, stored encrypted): courses, attendance, marks + class averages, timetable, results. Daily + Sync now. Tested on synthetic pages; not yet verified with a real account |
| Google Calendar / Gmail | Implemented; needs `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` |
| Reminders | Dispatch every 10 min via GitHub Actions (verified run) + daily Vercel Cron. Push needs per-device opt-in; email not configured |

## Sign in with NUST & What's new

- **Sign in with your NUST email and password.** Orbit checks them with Qalam, creates your account the first time, keeps the login encrypted for background sync, and tries the same login on the LMS. Any NUST student can sign in and gets their own account.
- **What's new** (top of Overview, push and phone notifications): new marks with their weightage and class average, changed marks, submission status changes (e.g. Submitted → Graded), new assignments and official grades. Your first sync is the baseline, so existing marks count as old; they're on the Marks page.
- **Background sync**: Qalam and LMS are checked whenever you open Orbit (if >15 min since the last check), every 6 h by GitHub Actions and daily by Vercel Cron.
- **Permission first**: after sign-in Orbit asks whether it may store a copy of your academic records. Nothing is fetched from Qalam or the LMS until you choose **Allow**; **Not now** pauses syncing (the prompt returns after a week, and Settings → Your data can allow or stop it any time).
- **Read-only university data**: courses, timetable, attendance, marks, grades and assignments appear exactly as teachers publish them on Qalam and the LMS. Nothing can be added, edited or deleted in Orbit, and there are no CSV or calendar-file imports. Your own notes, tasks, reminders and personal calendar events stay editable.
- **Class averages**: courses, Academics and Overview show the class average next to your own marks (from the averages Qalam publishes per assessment).
- **Notifications** are limited to: new or changed marks and official grades, new assignments, an alert **2 days before** an unsubmitted assignment is due, and reminders you set yourself. No class or exam alerts. The 2-day alert reaches phones as a scheduled local notification and browsers through the reminders cron.
- **LMS browser extension**: sign in to the LMS normally and the Orbit extension keeps assignments, submission status, quizzes and grades in sync, with no LMS password stored. See [extension/README.md](extension/README.md).
- **Use Orbit from Claude**: add a custom connector with `https://nustorbit.vercel.app/api/mcp` and ask about your deadlines, marks versus the class average, attendance, timetable and GPA. Read-only, OAuth 2.1, revocable in Settings → Connected apps. Claude can also add tasks and reminders, and a Claude scheduled task (or Claude Duet) can message you what's due via `get_alerts`. See [docs/mcp.md](docs/mcp.md).
- **Stay on time**: quiz and exam alerts 2 days ahead, days-till-exam on the Overview, a Sunday week-ahead summary, optional "what did you learn today?" after each class, assignment milestones, and deadlines copied to Google Calendar with reminders.
- **Focus**: time-limited study sessions on a task, lock-in mode (fullscreen; the timer stops when you leave the tab), motivational lines, study streaks and targets vs class average.
- **Qalam weights**: each gradebook category's weight and Qalam's own total, with your average and the class average per category.
- **Your name** comes from the LMS profile, or Qalam's account info, on the next sync (e.g. "Saad Rizwan" rather than one built from the email).

## Stack

Next.js 16 (App Router) · TypeScript strict · Tailwind CSS 4 · shadcn/ui · Lucide · Recharts · PostgreSQL (Neon) · Prisma 7 · Zod · Better Auth · Vitest · Playwright · Vercel.

## Quick start (local)

```bash
npm install
vercel link && vercel env pull .env.local   # or copy .env.example → .env.local and fill it
# ⚠ Sensitive Vercel variables (CRON_SECRET and other secrets) are NOT downloaded by env pull.
#   For this deployment a private copy lives in ~/.config/orbit/production-secrets.env.
npm run db:migrate                          # applies prisma/migrations
npm run dev                                  # http://localhost:3000
```

Create the single account with a one-time link (works only while the database has zero users):

```bash
npm run admin:invite -- --email you@example.com   # prints https://…/claim#<single-use token>, valid 24 h
```

## Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` / `build` / `start` | Next.js |
| `npm run lint` / `typecheck` | ESLint / `tsc --noEmit` |
| `npm test` | Vitest: unit + integration (integration starts a disposable embedded Postgres; never touches your DB) |
| `npm run test:e2e` | Playwright against a production build + disposable Postgres |
| `npm run db:migrate` / `db:deploy` / `db:status` | Prisma migrations |
| `npm run admin:invite -- --email …` | Issue the one-time first-account link (`--revoke` to cancel) |

## Documentation

- [Architecture](docs/architecture.md)
- [Integration assessment](docs/integration-assessment.md) — what NUST LMS / Qalam / Google / Samsung actually allow
- [Integrations setup](docs/integrations.md)
- [Security](docs/security.md)
- [Deployment & recovery](docs/deployment.md)
- [Known limitations](docs/known-limitations.md)
- [Android app](docs/android.md)

## License

See [LICENSE](LICENSE).
