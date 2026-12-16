# Orbit

**Everything in sync. Nothing forgotten.**

Orbit brings a NUST student's semester into one place: marks, attendance, timetable, assignments, deadlines and exams, copied from **Qalam** and the **NUST LMS**, with the class average next to every mark.

> Orbit is an independent student-built tool. It is **not** an official NUST application and is not affiliated with NUST, its LMS, or Qalam.

Production: https://nustorbit.vercel.app

## Features

| Area | What it does |
| --- | --- |
| Overview | Today's classes and deadlines, upcoming quizzes and exams, recent marks, targets, today's attendance, reminders, "What's new" from the last sync, and **Sync now**. |
| Academics | Semester GPA and CGPA from Qalam results, with a target-CGPA planner. |
| Courses | Per course: marks, attendance, weekly classes, official Qalam weightages and the course outline. |
| Marks | Every quiz, assignment and exam with the class average, weighted the way Qalam weighs categories, and what you need on the rest to reach your target. |
| Assignments | LMS submissions for your own section, with open and due times and whether the LMS says you submitted. |
| Attendance | Attendance per course and how many more classes you can miss. |
| Timetable | Your weekly classes from Qalam, with make-up and cancelled classes Qalam announces. |
| Calendar | Day, week and month views of classes, deadlines, exams and your own events and reminders. |
| Integrations | **Qalam** (sign in with your NUST login), **NUST LMS** (browser extension), **browser notifications**, and **Claude** (ask about your semester through an MCP connector). |
| Android app | `mobile/`: the same app as an APK, with phone notifications ([details](docs/android.md)). |

## Coming soon

These were in earlier versions and are planned to return:

- **Tasks**: a to-do list linked to courses and assignments.
- **Focus**: a study timer with lock-in mode and study streaks.
- **Notes**: Markdown notes per course.
- **Class hub**: a space where the class representative posts make-up classes, cancellations and quiz dates for the whole section.

## How it works

Orbit is one Next.js app on Vercel with a PostgreSQL database. It signs in to Qalam on the student's behalf and reads their pages, receives LMS data from a browser extension, stores everything per student, and sends alerts as push notifications. See **[docs/architecture.md](docs/architecture.md)** for the system design and how data is stored.

## Stack

Next.js 16 · TypeScript · Tailwind CSS 4 · shadcn/ui · PostgreSQL (Neon) · Prisma 7 · Better Auth · Zod · Vitest · Playwright · Vercel.

## Quick start (local)

```bash
npm install
cp .env.example .env.local   # fill in DATABASE_URL, BETTER_AUTH_SECRET, ORBIT_VAULT_KEY
npm run db:migrate           # applies prisma/migrations
npm run dev                  # http://localhost:3000
```

Sign in with your NUST email and password (Orbit checks them with Qalam and creates your account).

## Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` / `build` / `start` | Next.js |
| `npm run lint` / `typecheck` | ESLint / `tsc --noEmit` |
| `npm test` | Unit and integration tests (starts a throwaway Postgres; never touches your database) |
| `npm run test:e2e` | Browser tests with Playwright against a production build |
| `npm run db:migrate` / `db:deploy` / `db:status` | Prisma migrations |

## Documentation

- [Architecture and data storage](docs/architecture.md)
- [Integrations setup](docs/integrations.md)
- [What Qalam and the LMS allow](docs/integration-assessment.md)
- [Claude connector (MCP)](docs/mcp.md)
- [Security](docs/security.md)
- [Deployment](docs/deployment.md)
- [Known limitations](docs/known-limitations.md)
- [Android app](docs/android.md)

## License

See [LICENSE](LICENSE).
