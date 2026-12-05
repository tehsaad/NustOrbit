# Known limitations

Stated plainly so nothing is mistaken for a working live integration.

## Integrations

- **NUST LMS — platform verified, data not.** NUST LMS is Moodle with web services enabled, verified from public endpoints. Its TLS setup is refused by Node.js unless `LMS_LEGACY_TLS=1` is set (host-scoped opt-in, off by default). Live sync has not been tested against real data because that needs your calendar link or token. `.ics` upload works without the flag.
- **LMS calendar feed** has no submission status, grades, feedback, materials or announcements. Those need the web-service token path, if NUST permits it.
- **Qalam — implemented, not yet verified live.** Qalam has no API, so Orbit signs in through the student portal and reads its HTML pages. The parsers are tested only against synthetic pages modelled on the portal; the first real sync may need adjustments. A Qalam redesign pauses sync with a clear error until the parsers are updated. Your Qalam login is stored encrypted, which is a real risk if the server is compromised (see the consent text). Attendance needs Qalam's per-class list; when a course shows only totals, Orbit warns instead of inventing dates.
- **Google Calendar / Gmail — not connected.** No OAuth client exists yet (`GOOGLE_CLIENT_ID/SECRET` unset). The code is covered by tests with mocked Google responses only. In *Testing* mode, refresh tokens expire every 7 days.
- **Gmail** is read-only by design: no drafting or sending. Detection is keyword-based (no AI model), so expect misses and false positives. Everything stays a suggestion.
- **Google Tasks** adapter not built. **Google Keep** is not available for personal accounts.
- **Samsung Clock alarms** can't be created from the web; the Android app adds class alarms through the standard Clock intent. Exam and deadline alarms aren't offered yet (they arrive as notifications). The app needs a reopen to pick up schedule changes; there is no background refresh.

## Notifications

- **Web Push** works once you enable it per device. iOS needs the Home Screen install. Delivery of real reminders to a real device has not been verified yet.
- **Email** (reminders, password reset) needs `RESEND_API_KEY` and `EMAIL_FROM`, which aren't set. Without them, use the documented recovery procedure.
- **Reminder timing** depends on the GitHub Actions schedule (every 10 min, best-effort, sometimes delayed) once its secrets are set. Until then only the daily Vercel Cron runs. Occurrences missed by more than 24 h are recorded as skipped, not sent late.

## Verification status

- Verified live in production: health/DB, generic sign-in errors, cross-origin rejection, sign-up disabled, sign-in rate limiting (429), Argon2 hashing on Vercel, production migration guard.
- Verified on a local production build with a disposable database (Playwright): one-time claim link (expiry, replay, CLI refusal), sign-in, TOTP enable/verify/disable, every module page, data isolation, session revocation, mobile navigation and no horizontal overflow.
- Verified live: no secret values in production client bundles; scheduler secret accepted by production (`Reminder dispatch` run returned `{"due":0,…}`).
- Not yet verified live: authenticated pages, because no production account exists until you open your claim link.

## Product

- Letter grades are never predicted from percentages (NUST grading is often relative). Letters become grade points only through the scale you confirm in Settings. The bundled NUST undergraduate preset (A 4.0, B+ 3.5, B 3.0, C+ 2.5, C 2.0, D+ 1.5, D 1.0, F 0; I/W/X carry no points) is the commonly published scale. Check it against your own regulations or transcript before saving. Points you record always override the scale.
- Repeated courses are matched by course code (or the same course record). CGPA counts the latest attempt by default; "best" and "count every attempt" are available in Settings. Confirm which rule applies to you.
- The CGPA planner assumes the new credit hours don't replace an earlier repeated grade. The what-if projection is never saved.
- The target planner assumes the listed weights total 100% and remaining work is scored evenly.
- Calendar drag-and-drop moves Orbit events between days, keeping the time of day. Time-of-day changes go through Edit.
- Calendar push to Google is one-way per event. Deleting in Orbit doesn't delete the Google copy.
- Timetable recurrence is weekly only (no alternate-week labs). Use make-up sessions and cancellations for exceptions.
- Development and production share one Neon database until a dev branch is configured.
- There is no offline mode, by design: the service worker only handles push and caches no private data.
