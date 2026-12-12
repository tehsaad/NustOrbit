/*
 * Runs on lms.nust.edu.pk pages. When the student is signed in and a sync is due
 * (or they clicked Sync now), it reads their own pages in this tab's session,
 * one request at a time, and hands the result to the background script, which
 * sends it to Orbit. It never sees or stores the LMS password.
 */
(function () {
  "use strict";
  const ext = globalThis.browser || globalThis.chrome;
  const P = globalThis.OrbitLmsParse;
  const ORIGIN = location.origin;
  const PAUSE_MS = 400; // between page loads, to stay gentle on the LMS
  const MAX_COURSES = 12; // newest courses (highest ids) only: this and last semester
  const MAX_DETAIL_PAGES = 15;
  let running = false;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  async function getPage(path) {
    await sleep(PAUSE_MS);
    const res = await fetch(ORIGIN + path, { credentials: "include", redirect: "manual" });
    // Moodle redirects to the login page (and on to AMS) once the session has ended.
    if (res.type === "opaqueredirect" || (res.status >= 300 && res.status < 400)) throw new Error("signed_out");
    if (!res.ok) throw new Error(`${path} returned HTTP ${res.status}`);
    return new DOMParser().parseFromString(await res.text(), "text/html");
  }

  async function calendarIcs(warnings) {
    try {
      const doc = await getPage("/calendar/export.php");
      const form = P.calendarExportForm(doc);
      if (!form) throw new Error("export form not found");
      await sleep(PAUSE_MS);
      // Always this LMS's own export page, whatever the form says.
      const res = await fetch(ORIGIN + "/calendar/export.php", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams(form.fields).toString(),
      });
      const text = await res.text();
      if (!text.includes("BEGIN:VCALENDAR")) throw new Error("the LMS didn't return a calendar");
      return text;
    } catch (e) {
      warnings.push(`Calendar: ${e.message}`);
      return undefined;
    }
  }

  async function collect() {
    const warnings = [];
    const courses = new Map();
    for (const [path, read] of [
      ["/grade/report/overview/index.php", P.overviewCourses],
      ["/user/profile.php", P.profileCourses],
    ]) {
      try {
        for (const c of read(await getPage(path))) if (!courses.has(c.id)) courses.set(c.id, c);
      } catch (e) {
        if (e.message === "signed_out") throw e;
        warnings.push(`Courses (${path}): ${e.message}`);
      }
    }
    const recent = [...courses.values()].sort((a, b) => Number(b.id) - Number(a.id)).slice(0, MAX_COURSES);

    const assignments = [];
    const grades = [];
    for (const c of recent) {
      try {
        const doc = await getPage(`/mod/assign/index.php?id=${c.id}`);
        c.code = P.courseShortname(doc, c.id) || undefined;
        assignments.push(...P.assignIndex(doc, c.id));
      } catch (e) {
        if (e.message === "signed_out") throw e;
        warnings.push(`Assignments (${c.name}): ${e.message}`);
      }
      try {
        grades.push(...P.userGrades(await getPage(`/grade/report/user/index.php?id=${c.id}`), c.id));
      } catch (e) {
        if (e.message === "signed_out") throw e;
        warnings.push(`Grades (${c.name}): ${e.message}`);
      }
    }

    // Open the assignment page only where the list left something out (submitted time,
    // or status the list doesn't show), and only for recent or upcoming work.
    const now = Date.now();
    const needsDetail = assignments.filter((a) => {
      if (a.status === "GRADED") return false;
      const due = a.dueAt ? Date.parse(a.dueAt) : null;
      return due == null || (due > now - 21 * 86400000 && due < now + 60 * 86400000);
    });
    for (const a of needsDetail.slice(0, MAX_DETAIL_PAGES)) {
      try {
        const d = P.assignView(await getPage(`/mod/assign/view.php?id=${a.cmid}`));
        if (d.status !== "UNKNOWN") a.status = d.status;
        if (!a.dueAt && d.dueAt) a.dueAt = d.dueAt;
        if (d.submittedAt) a.submittedAt = d.submittedAt;
        if (d.grade != null) {
          a.grade = d.grade;
          a.maxMarks = d.maxMarks;
        }
      } catch (e) {
        if (e.message === "signed_out") throw e;
      }
    }

    const ics = await calendarIcs(warnings);
    return {
      payload: {
        version: 1,
        lmsHost: location.hostname,
        courses: recent.map((c) => ({ id: c.id, code: c.code, name: c.name })),
        assignments: assignments.map((a) => ({ cmid: a.cmid, courseId: a.courseId, title: a.title, dueAt: a.dueAt || null, status: a.status, submittedAt: a.submittedAt || null, grade: a.grade, maxMarks: a.maxMarks })),
        grades,
        ics,
      },
      warnings,
    };
  }

  function toast(message, isError) {
    const el = document.createElement("div");
    el.textContent = message;
    el.setAttribute("role", "status");
    el.style.cssText =
      "position:fixed;z-index:2147483647;right:16px;bottom:16px;max-width:360px;padding:10px 14px;border-radius:10px;font:13px/1.4 system-ui,sans-serif;color:#fff;box-shadow:0 4px 16px rgba(0,0,0,.25);background:" +
      (isError ? "#b42318" : "#1f2937");
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 6000);
  }

  async function run(manual) {
    if (running) return { ok: false, error: "A sync is already running in this tab." };
    if (!P.sesskey(document)) {
      if (manual) toast("Orbit: sign in to the LMS first, then click Sync now again.", true);
      await ext.runtime.sendMessage({ type: "lms:failed", error: "Not signed in to the LMS." });
      return { ok: false, error: "Not signed in to the LMS." };
    }
    running = true;
    if (manual) toast("Orbit: syncing your LMS…");
    try {
      const { payload, warnings } = await collect();
      const result = await ext.runtime.sendMessage({ type: "lms:payload", payload, warnings });
      if (manual || !result.ok) {
        toast(result.ok ? `Orbit: synced (${result.created} new, ${result.updated} updated).` : `Orbit: ${result.error}`, !result.ok);
      }
      return result;
    } catch (e) {
      const error = e.message === "signed_out" ? "Your LMS session ended. Sign in again." : e.message;
      await ext.runtime.sendMessage({ type: "lms:failed", error });
      if (manual) toast(`Orbit: ${error}`, true);
      return { ok: false, error };
    } finally {
      running = false;
    }
  }

  ext.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg && msg.type === "lms:sync-now") {
      run(true).then(sendResponse);
      return true;
    }
    return false;
  });

  // On page load: sync if the background says one is due.
  if (window.top === window) {
    ext.runtime.sendMessage({ type: "lms:should-sync" }).then((r) => {
      if (r && r.sync) run(Boolean(r.manual));
    });
  }
})();
