/*
 * Runs on lms.nust.edu.pk pages. When the student is signed in and a sync is due
 * (or they clicked Sync now), it reads their own pages in this tab's session,
 * one request at a time, and hands the result to the background script, which
 * sends it to Orbit. It never sees or stores the LMS password.
 *
 * Every page it loads is noted in a short diagnostic log (address, status, what
 * was found), which the popup can copy, so a sync that finds nothing says why.
 */
(function () {
  "use strict";
  const ext = globalThis.browser || globalThis.chrome;
  const P = globalThis.OrbitLmsParse;
  const PAUSE_MS = 400; // between page loads, to stay gentle on the LMS
  const MAX_COURSES = 12; // newest courses (highest ids) only: this and last semester
  const MAX_DETAIL_PAGES = 15;
  let running = false;

  // Moodle's own address (it may live under a path, e.g. https://host/portal).
  // Only trusted when it is this same site, so requests stay same-origin.
  const BASE = (() => {
    const root = P.pageConfig(document).wwwroot;
    try {
      if (root && new URL(root).origin === location.origin) return root.replace(/\/+$/, "");
    } catch {
      /* fall through */
    }
    return location.origin;
  })();

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  class SignedOut extends Error {
    constructor() {
      super("Your LMS session ended. Sign in to the LMS again, then click Sync now.");
    }
  }

  function makeLog() {
    const lines = [];
    return {
      lines,
      add(line) {
        lines.push(String(line).slice(0, 300));
      },
    };
  }

  /** Loads one LMS page in this session. Returns the parsed page, or null (and logs why) if it couldn't. */
  async function getPage(path, log) {
    await sleep(PAUSE_MS);
    let res;
    try {
      res = await fetch(BASE + path, { credentials: "include" });
    } catch (e) {
      // A redirect to AMS (another site) can't be followed by a page request.
      log.add(`${path}: request failed (${e.message})`);
      return null;
    }
    const finalPath = res.url ? res.url.replace(location.origin, "") : "";
    if (!res.ok) {
      log.add(`${path}: HTTP ${res.status}`);
      return null;
    }
    const doc = new DOMParser().parseFromString(await res.text(), "text/html");
    if (/\/login\//.test(finalPath) || !P.signedIn(doc)) {
      log.add(`${path}: not signed in (ended at ${finalPath || "?"})`);
      throw new SignedOut();
    }
    if (finalPath && !finalPath.startsWith(new URL(BASE + path).pathname)) log.add(`${path}: redirected to ${finalPath}`);
    return doc;
  }

  /** Fallback: the request the LMS's own "My courses" page makes to list courses (same session). */
  async function myCoursesFromPage(log) {
    const key = P.sesskey(document);
    if (!key) return [];
    await sleep(PAUSE_MS);
    try {
      const res = await fetch(`${BASE}/lib/ajax/service.php?sesskey=${encodeURIComponent(key)}&info=core_course_get_enrolled_courses_by_timeline_classification`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify([{ index: 0, methodname: "core_course_get_enrolled_courses_by_timeline_classification", args: { offset: 0, limit: 0, classification: "all", sort: "fullname" } }]),
      });
      const data = await res.json();
      const r = data && data[0];
      if (!r || r.error) {
        log.add(`My courses list: ${(r && r.exception && r.exception.errorcode) || "no data"}`);
        return [];
      }
      return (r.data.courses || []).map((c) => ({ id: String(c.id), name: String(c.fullname || c.shortname || c.id), code: c.shortname ? String(c.shortname) : undefined }));
    } catch (e) {
      log.add(`My courses list: ${e.message}`);
      return [];
    }
  }

  async function calendarIcs(warnings, log) {
    try {
      const doc = await getPage("/calendar/export.php", log);
      if (!doc) throw new Error("export page didn't load");
      const form = P.calendarExportForm(doc);
      if (!form) throw new Error("export form not found");
      await sleep(PAUSE_MS);
      // Always this LMS's own export page, whatever the form says.
      const res = await fetch(BASE + "/calendar/export.php", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams(form.fields).toString(),
      });
      const text = await res.text();
      if (!text.includes("BEGIN:VCALENDAR")) throw new Error(`the LMS didn't return a calendar (HTTP ${res.status})`);
      log.add(`calendar: ${(text.match(/BEGIN:VEVENT/g) || []).length} events`);
      return text;
    } catch (e) {
      if (e instanceof SignedOut) throw e;
      warnings.push(`Calendar: ${e.message}`);
      log.add(`calendar: ${e.message}`);
      return undefined;
    }
  }

  async function collect(log) {
    const warnings = [];
    const courses = new Map();
    const addAll = (list, from) => {
      let n = 0;
      for (const c of list) {
        if (!courses.has(c.id)) {
          courses.set(c.id, c);
          n++;
        } else if (c.code && !courses.get(c.id).code) courses.get(c.id).code = c.code;
      }
      log.add(`${from}: ${list.length} courses (${n} new)`);
    };

    for (const [path, read] of [
      ["/grade/report/overview/index.php", P.overviewCourses],
      ["/user/profile.php", P.profileCourses],
    ]) {
      const doc = await getPage(path, log);
      if (doc) addAll(read(doc), path);
    }
    if (courses.size === 0) {
      addAll(P.courseLinks(document), "this page");
      for (const path of ["/my/courses.php", "/my/", "/calendar/view.php?view=upcoming"]) {
        if (courses.size) break;
        const doc = await getPage(path, log);
        if (doc) addAll(P.courseLinks(doc), path);
      }
    }
    if (courses.size === 0) addAll(await myCoursesFromPage(log), "My courses list");
    if (courses.size === 0) warnings.push("No courses found on your LMS pages.");

    const recent = [...courses.values()].sort((a, b) => Number(b.id) - Number(a.id)).slice(0, MAX_COURSES);
    const assignments = [];
    const grades = [];
    const materials = [];
    for (const c of recent) {
      // The course page says which activities are restricted to another section's group.
      const coursePage = await getPage(`/course/view.php?id=${c.id}`, log);
      const activities = coursePage ? P.courseActivities(coursePage) : {};
      const restricted = Object.values(activities).filter((x) => x.restriction).length;
      if (coursePage) log.add(`course ${c.id}: ${Object.keys(activities).length} activities, ${restricted} with restrictions`);
      for (const [cmid, act] of Object.entries(activities)) {
        if (act.modname && act.name && !act.unavailable) materials.push({ cmid, courseId: c.id, name: act.name.slice(0, 300), modname: act.modname, section: act.section ? act.section.slice(0, 200) : null, sectionNum: act.sectionNum, fileType: act.fileType });
      }
      const doc = await getPage(`/mod/assign/index.php?id=${c.id}`, log);
      if (doc) {
        c.code = c.code || P.courseShortname(doc, c.id) || undefined;
        const found = P.assignIndex(doc, c.id);
        for (const a of found) {
          const act = activities[a.cmid];
          if (act && act.restriction) {
            a.restriction = act.restriction;
            a.unavailable = act.unavailable;
          }
        }
        log.add(`course ${c.id}: ${found.length} assignments, shortname ${c.code || "?"}`);
        assignments.push(...found);
      } else warnings.push(`Assignments for ${c.name} didn't load.`);
    }

    // Open the assignment page only where the list left something out (submitted time,
    // or status the list doesn't show), and only for recent or upcoming work.
    const now = Date.now();
    const needsDetail = assignments.filter((a) => {
      if (a.status === "GRADED" || a.unavailable) return false;
      const due = a.dueAt ? Date.parse(a.dueAt) : null;
      return due == null || (due > now - 21 * 86400000 && due < now + 60 * 86400000);
    });
    for (const a of needsDetail.slice(0, MAX_DETAIL_PAGES)) {
      const doc = await getPage(`/mod/assign/view.php?id=${a.cmid}`, log);
      if (!doc) continue;
      const d = P.assignView(doc);
      if (d.status !== "UNKNOWN") a.status = d.status;
      if (!a.dueAt && d.dueAt) a.dueAt = d.dueAt;
      if (d.submittedAt) a.submittedAt = d.submittedAt;
      if (d.grade != null) {
        a.grade = d.grade;
        a.maxMarks = d.maxMarks;
      }
    }

    const ics = await calendarIcs(warnings, log);
    return {
      payload: {
        version: 1,
        lmsHost: location.hostname,
        courses: recent.map((c) => ({ id: c.id, code: c.code, name: c.name })),
        assignments: assignments.map((a) => ({
          cmid: a.cmid,
          courseId: a.courseId,
          title: a.title,
          dueAt: a.dueAt || null,
          status: a.status,
          submittedAt: a.submittedAt || null,
          grade: a.grade,
          maxMarks: a.maxMarks,
          restriction: a.restriction || null,
          unavailable: Boolean(a.unavailable),
        })),
        grades,
        materials,
        ics,
      },
      warnings,
      found: { courses: recent.length, assignments: assignments.length, grades: grades.length, calendar: Boolean(ics) },
    };
  }

  function toast(message, isError) {
    const el = document.createElement("div");
    el.textContent = message;
    el.setAttribute("role", "status");
    el.style.cssText =
      "position:fixed;z-index:2147483647;right:16px;bottom:16px;max-width:380px;padding:10px 14px;border-radius:10px;font:13px/1.4 system-ui,sans-serif;color:#fff;box-shadow:0 4px 16px rgba(0,0,0,.25);background:" +
      (isError ? "#b42318" : "#1f2937");
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 8000);
  }

  async function run(manual) {
    if (running) return { ok: false, error: "A sync is already running in this tab." };
    const log = makeLog();
    log.add(`start ${new Date().toISOString()} on ${location.pathname}, base ${BASE}, v${ext.runtime.getManifest().version}`);
    if (!P.signedIn(document)) {
      const error = "Not signed in to the LMS. Sign in, then click Sync now again.";
      log.add("this page isn't signed in");
      if (manual) toast(`Orbit: ${error}`, true);
      await ext.runtime.sendMessage({ type: "lms:failed", error, log: log.lines });
      return { ok: false, error };
    }
    running = true;
    if (manual) toast("Orbit: reading your LMS pages… keep this tab open for a minute.");
    try {
      const { payload, warnings, found } = await collect(log);
      const result = await ext.runtime.sendMessage({ type: "lms:payload", payload, warnings, found, log: log.lines });
      if (manual || !result.ok) {
        const summary = `found ${found.courses} courses, ${found.assignments} assignments, ${found.grades} grades${found.calendar ? ", calendar" : ""}`;
        toast(result.ok ? `Orbit: synced (${summary}).` : `Orbit: ${result.error}`, !result.ok);
      }
      return result;
    } catch (e) {
      const error = e instanceof SignedOut ? e.message : `Sync stopped: ${e.message}`;
      log.add(`stopped: ${e.message}`);
      await ext.runtime.sendMessage({ type: "lms:failed", error, log: log.lines });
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
