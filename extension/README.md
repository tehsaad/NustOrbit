# Orbit LMS Sync (browser extension)

Keeps your NUST LMS assignments, quizzes, submission status and grades in Orbit without giving Orbit your LMS password. You sign in to the LMS in your own browser as usual; while an LMS tab is open, the extension reads **your own** LMS pages and sends what it found to your Orbit account. Orbit then sets reminders and tells you when something changes.

## Install

Chrome, Edge, Brave, Opera (desktop):

1. In Orbit open **Integrations → Browser extension** and click **Download the extension**. Unzip it into a folder you'll keep.
2. Open `chrome://extensions` (Edge: `edge://extensions`), turn on **Developer mode**, click **Load unpacked** and choose the unzipped folder.
3. Back in Orbit, click **Pair the extension**. The extension picks up the pairing code from the page by itself. (Or open the extension, choose **Paste a code instead**, and paste it.)
4. Open <https://lms.nust.edu.pk/my/> and sign in. The first sync starts as the page loads; a small "Orbit: synced" note appears when you clicked **Sync now**.

Firefox (desktop, 140+): open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on** and choose `manifest.json`. Firefox removes temporary add-ons on restart until the extension is signed through addons.mozilla.org.

## What it reads

Only pages about the signed-in student, one at a time with a pause between them:

| Page | For |
| --- | --- |
| `/grade/report/overview/index.php`, `/user/profile.php` | Your courses |
| `/mod/assign/index.php?id=COURSE` (newest 12 courses) | Assignments, due dates, submission status, grades |
| `/mod/assign/view.php?id=…` (up to 15 recent, ungraded ones) | When you submitted |
| `/grade/report/user/index.php?id=COURSE` | Grade items with weights |
| `/calendar/export.php` (Export → All events, recent and next 60 days) | Quizzes, exams and other deadlines, with exact times |

It doesn't use the Moodle web-service API or the mobile app login, never sees your password, and never opens other students' pages.

## When it runs

- When you load an LMS page and the last sync was more than an hour ago, or when you press Sync now on the Orbit overview (it syncs an open LMS tab, or opens one in the background).
- When you click **Sync now** in the extension (it opens the LMS if no tab is open).
- Never on its own with the LMS closed (only when you press Sync now in Orbit). Orbit accepts at most 12 syncs an hour per student.

## Privacy and security

- The pairing code (`orbx_…`) can only send LMS data into your Orbit account; it can't read anything from Orbit. Orbit keeps only a hash of it. Remove it any time in Orbit → Integrations → Browser extension, or click **Unpair** in the extension.
- The extension stores the pairing code and the last sync result in the browser's extension storage, nothing else.
- Data goes only to the Orbit address in `config.js` (`https://nustorbit.vercel.app`). If you self-host Orbit, change it there and in `manifest.json`.

## If a sync finds nothing

The popup shows how many courses, assignments and grades the last sync found. Click **Copy sync report** to copy the list of pages it tried and what each returned (addresses, status codes and counts, no marks or names) and send it to whoever maintains Orbit.

After updating the extension, reload any LMS tabs that were already open.

## Limits

- **Phones:** Chrome and Safari on iPhone, and Chrome on Android, can't run extensions. Sync from a laptop; Orbit's reminders still reach your phone.
- **Page changes:** it reads Moodle's standard pages. If NUST changes the LMS theme or language, a section may come back empty; the popup lists those as warnings and the rest still syncs.
- **Rules:** this automates what you can already see and download yourself, at a gentle pace. Check NUST's IT acceptable-use policy before relying on it.
