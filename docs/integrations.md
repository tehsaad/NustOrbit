# Integrations: setup and operation

All integrations are managed at **/integrations**. Each card shows capabilities, requested permissions, connection status, freshness, last error and sync history. Credentials are encrypted server-side (see `security.md`) and never sent to the browser.

## Common rules

- **Idempotent sync**: every imported row has a `(userId, source, externalId)` key; re-syncs update rows in place.
- **Concurrency**: a connection-level lease (`syncLockedUntil`) means cron and manual syncs can't overlap.
- **Failures**: auth failures set `NEEDS_REAUTH` and pause syncing until you reconnect. Outages set `ERROR`, keep the last good data, and retry on the next run. One provider failing never blocks another.
- **Freshness**: cards and the Overview show "Synced Xm ago", or "Never synced". Nothing is shown as live unless it came from a successful sync.
- **Disconnect**: deletes stored credentials and optionally deletes the data imported from that source.

## NUST LMS

**Recommended — the Orbit browser extension.** NUST signs in to the LMS only through ams.nust.edu.pk with a human check, so Orbit can't sign in for you. Instead, install the extension (Integrations → NUST LMS → **Browser extension**, or see `extension/README.md`), pair it with your account, and sign in to the LMS in your browser as usual. While an LMS tab is open the extension reads your own grades overview, each course's assignment list and grade report, recent assignment pages and your calendar export, then posts them to `/api/extension/sync` with its pairing token. Orbit validates the data (`src/server/integrations/providers/lms-extension.ts`) and imports it like any other LMS sync, so "What's new", reminders and submission status all work. Calendar "… is due" events are merged with the matching assignment, and courses already known from a calendar link keep their key. Syncs run at most every 3 hours (or on **Sync now** in the extension); the server allows 12 per hour per student. An LMS connection fed only by the extension isn't polled by cron.

**Recommended — sign in with your LMS account.** Integrations → NUST LMS → **Connect NUST account**. Enter your LMS username and password. Orbit exchanges them once with the LMS via Moodle's official mobile login (`login/token.php`) for an access token, then discards the password; only the encrypted token is kept. This brings in courses, assignments, grades, submission status and deadlines. It needs `LMS_LEGACY_TLS=1` set on the server (NUST's TLS is outdated). Disconnect any time to delete the token.

Password-free alternatives (deadlines only, no grades):

1. In the LMS, open **Calendar → Export calendar**.
2. Choose *All events* and *Recent and next 60 days*, then click **Get calendar URL**.
3. In Orbit, open **Integrations → NUST LMS → Connect calendar link** and paste the URL. Orbit saves it encrypted and runs a first sync.
4. Optional: if the LMS shows **Preferences → Security keys** with a *Moodle mobile web service* key, use **Web-service token** to also import submission status and grades.
5. No link available? Export an `.ics` file and use **Import .ics**.

**TLS note:** NUST's LMS server needs legacy TLS renegotiation, which Node.js refuses by default. Pasted links therefore fail with an "outdated TLS" message unless `LMS_LEGACY_TLS=1` is set in Vercel (it applies only to the LMS host; see integration-assessment.md for the risk). File import is unaffected.

Allowed hosts are set by `LMS_ALLOWED_HOSTS` (default `lms.nust.edu.pk`). Sync runs daily via Vercel Cron and on demand with **Sync now**.

Mapping: course short names (`CATEGORIES`) become courses; "… is due" events become assignments with university status **Unknown** (a calendar can't prove submission); quizzes, exams and other events become read-only calendar events.

## Sign in with NUST

Open to every NUST student. The sign-in page asks for a NUST email and password, verifies them with Qalam, creates that student's own Orbit account the first time, connects Qalam with the same login, and tries the LMS too (full email, then the part before `@`; the LMS also needs `LMS_LEGACY_TLS=1`). No separate Orbit password or setup link is needed. `ORBIT_NUST_SIGNIN=off` switches it off. The old `ORBIT_NUST_LOGINS` allowlist is no longer used and can be deleted from Vercel.

## Alerts and reminders

All from real dates, never predicted:

- **Quizzes and exams**: 2 days before each one on the calendar (LMS or added by the student). One that appears less than 2 days ahead is announced right away. Web push (cron) and Android local notification.
- **Assignments**: 2 days before an unsubmitted deadline (unchanged).
- **Make-up classes** a Qalam announcement or notification mentions: on the morning run for classes in the next 24 hours (web push) and an hour before on Android. Class changes are also "What's new" notifications.
- **Week ahead**: Sunday 19:00 local, a summary of quizzes, deadlines and overdue work (Settings, on by default).
- **After class**: opt-in "What did you learn in CS-212 today?" 5 minutes after each class, opening a note for that course.
- **Claude**: the connector's `get_alerts` tool lets a Claude scheduled task or Claude Duet message the student (see mcp.md). This is the route for iPhone users.

## What's new

Every Qalam and LMS sync is compared with the previous one. Changes become events on the Overview, a push notification (browsers with notifications enabled) and an immediate phone notification in the Android app: new or changed marks (with obtained/max, %, weightage, course points earned and class average), submission status changes, new assignments, official grades, new LMS material and make-up/cancelled classes. The first sync after connecting only sets the baseline.

## Qalam

**Recommended: sign in with your Qalam account.** Integrations → Qalam → **Connect Qalam account**. Enter your Qalam username and password and tick the consent box. Orbit signs in through Qalam's normal login page, like your browser, and reads your student pages:

| From | Becomes |
| --- | --- |
| Dashboard | Courses (code, credit hours, instructor). Merged with courses you already have by code or name. |
| Course attendance | One attendance record per class (Lecture and Lab kept apart), status Present/Absent/Leave/Late. |
| Course gradebook | Assessments with obtained/max marks and class averages. Qalam's "0 with class average 0" placeholders stay ungraded. Per-item weights are set only when splitting the category weight equally reproduces the category total Qalam shows; otherwise they stay blank for you to fill. |
| Timetable | Weekly classes with room and instructor. Qalam's room text "DM-04 ( Lab )" gives the class kind; the course code comes from the section. |
| Results | Official grades per term. Courses from earlier terms are created archived. Grade points are read per credit, checked against Qalam's SGPA. |
| Course outline + Grade Points (`/student/course/outline/<id>`, `/gradepoints/<id>`) | Official weightage per assessment type and component (Lecture/Lab), the allowed range, how items count ("Average of All") and "Consider Top" (best N). Books, web resources, CLOs and weekly plan. Re-read every 3 days. Shown on the course page and by `get_course_info`. |
| Assessments (`/student/course/assessment/<id>`) | Quiz and exam dates Qalam lists (name, type, date, due). They become read-only calendar events, so the 2-day quiz/exam alerts cover them. Qalam's "00:00" means a day without a time. Assignments stay with the LMS. |
| Announcement/News (`/student/course/info/<id>`) and Notifications (`/student/notifications`) | Read only to find class changes; the notices themselves are not stored. A notice that says a class is a make-up/extra, rescheduled or cancelled **and** gives the date becomes a timetable change: a cancellation marks that day's weekly class; a make-up needs a start time too (when it gives no end time the course's usual class length is used and the session says so). Removing the notice on Qalam removes the change. |
| Exam datesheet (`/student/exam/datesheet`) | Exams with date, time and venue as calendar events. "Currently No Exam DateSheet Notified!" means none. |
| Invoices and mess invoices (`/student/invoices`, `/student/messinvoices`) | Challans with amount, due date, Qalam's status text, paid date and scholarship %, on **Fees**. Orbit never pays or downloads challans. |
| Attendance fines | Qalam's "Fine" column per class, totalled per course. |

Because Qalam has no tokens, your login is stored encrypted (AES-256-GCM vault) and used to sign in again when Qalam's session expires; the session cookie is reused in between. Sync runs daily and on **Sync now**. Rows Qalam no longer shows are removed on the next sync. If Qalam is waiting for course feedback, sync pauses and asks you to complete it on Qalam. A changed password moves the connection to **Needs reconnecting**. **Disconnect** deletes the stored login and cookie (optionally all Qalam data too).

There is no CSV import: records come only from Qalam itself, and Orbit fetches them only after the student allows it in the storage prompt (or by ticking the consent box when connecting Qalam).

## Notifications

- **Web Push**: VAPID keys are configured in production. On each device, open Integrations → Browser notifications → **Enable on this device**. iOS requires adding Orbit to the Home Screen first.
- **Email** is used only for password-reset messages (set `RESEND_API_KEY` and `EMAIL_FROM`). There are no email reminders.
- **Dispatch**: `/api/cron/reminders` runs every 10 minutes via the GitHub Actions workflow `.github/workflows/reminders.yml`, plus a daily Vercel Cron fallback.

## Adding a provider

1. Add a `ProviderDefinition` to `src/server/integrations/registry.ts` (id, capabilities, availability note).
2. Implement an adapter that maps provider data to Orbit models with `source` + stable `externalId`, and throws `ProviderAuthError`, `ProviderUnavailableError` or `ProviderConfigError` as appropriate.
3. Register its sync handler in `src/server/integrations/handlers.ts`.
4. Store secrets only through `putCredential()`.
5. Add integration tests with mocked provider responses (see `tests/integration`).
