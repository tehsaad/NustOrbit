/*
 * Runs on lms.nust.edu.pk pages. When the student is signed in and a sync is due
 * (or they clicked Sync now), it reads their own LMS data in this tab's session
 * (the same requests the LMS's own pages make, batched), and hands the result to the background script, which
 * sends it to Orbit. It never sees or stores the LMS password.
 *
 * Every page it loads is noted in a short diagnostic log (address, status, what
 * was found), which the popup can copy, so a sync that finds nothing says why.
 */
(function () {
  "use strict";
  const ext = globalThis.browser || globalThis.chrome;
  const P = globalThis.OrbitLmsParse;
  const PAUSE_MS = 250; // between page loads, to stay gentle on the LMS
  const MAX_COURSES = 15; // newest courses (highest ids) only
  const STATE_BATCH = 8; // courses per batched request
  const MAX_DETAIL_PAGES = 150; // first sync only: settled answers are remembered
  const DETAIL_CONCURRENCY = 4;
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
  async function getPage(path, log, quiet) {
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
    if (!quiet && finalPath && !finalPath.startsWith(new URL(BASE + path).pathname)) log.add(`${path}: redirected to ${finalPath}`);
    return doc;
  }

  /**
   * The LMS's own same-session requests (/lib/ajax/service.php, the ones its pages make).
   * Several calls go in one request. Returns one {data} or {error} per call, or null if the
   * LMS refused the whole batch.
   */
  async function ajax(calls, log) {
    const key = P.sesskey(document);
    if (!key || !calls.length) return null;
    const names = [...new Set(calls.map((c) => c.methodname))].join(",");
    try {
      const res = await fetch(`${BASE}/lib/ajax/service.php?sesskey=${encodeURIComponent(key)}&info=${encodeURIComponent(names)}`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(calls.map((c, index) => ({ index, methodname: c.methodname, args: c.args }))),
      });
      const data = await res.json();
      if (!Array.isArray(data)) {
        const code = (data && (data.errorcode || data.exception)) || `HTTP ${res.status}`;
        log.add(`ajax ${names}: ${code}`);
        if (/servicerequireslogin|requireloginerror/.test(String(code))) throw new SignedOut();
        return null;
      }
      return data.map((r) => (r && !r.error ? { data: r.data } : { error: (r && r.exception && (r.exception.errorcode || r.exception.message)) || "error" }));
    } catch (e) {
      if (e instanceof SignedOut) throw e;
      log.add(`ajax ${names}: ${e.message}`);
      return null;
    }
  }

  async function ajaxCourses(log) {
    for (const classification of ["inprogress", "all"]) {
      const r = await ajax([{ methodname: "core_course_get_enrolled_courses_by_timeline_classification", args: { offset: 0, limit: 0, classification, sort: "fullname" } }], log);
      const list = r && r[0].data && r[0].data.courses;
      if (!list) continue;
      const courses = list
        .filter((c) => !c.hidden)
        .map((c) => ({ id: String(c.id), name: String(c.fullname || c.shortname || c.id).slice(0, 300), code: c.shortname ? String(c.shortname).slice(0, 100) : undefined }));
      log.add(`My courses (${classification}): ${courses.length}`);
      if (courses.length) return courses;
    }
    return [];
  }

  /** Every course's activities in a few batched requests. Returns {courseId: activities}; missing = failed. */
  async function ajaxStates(courses, log) {
    const out = {};
    for (let i = 0; i < courses.length; i += STATE_BATCH) {
      const chunk = courses.slice(i, i + STATE_BATCH);
      const r = await ajax(chunk.map((c) => ({ methodname: "core_courseformat_get_state", args: { courseid: Number(c.id) } })), log);
      if (!r) break;
      chunk.forEach((c, j) => {
        if (r[j].data) out[c.id] = P.stateActivities(r[j].data);
        else log.add(`course ${c.id} state: ${r[j].error}`);
      });
    }
    return out;
  }

  /** Due items for the past 60 days and the next 6 months, page by page. */
  async function ajaxTimeline(log) {
    const items = {};
    const from = Math.floor(Date.now() / 1000) - 60 * 86400;
    const to = Math.floor(Date.now() / 1000) + 183 * 86400;
    let after = 0;
    for (let page = 0; page < 20; page++) {
      const args = { limitnum: 50, timesortfrom: from, timesortto: to, limittononsuspendedevents: true };
      if (after) args.aftereventid = after;
      const r = await ajax([{ methodname: "core_calendar_get_action_events_by_timesort", args }], log);
      const data = r && r[0].data;
      if (!data) return page === 0 ? null : items;
      Object.assign(items, P.timelineItems(data.events));
      if (!data.events || data.events.length < 50 || !data.lastid) break;
      after = data.lastid;
    }
    log.add(`timeline: ${Object.keys(items).length} due items`);
    return items;
  }

  /** Runs `fn` over `list`, a few at a time. */
  async function pool(list, n, fn) {
    let i = 0;
    const worker = async () => {
      while (i < list.length) await fn(list[i++]);
    };
    await Promise.all(Array.from({ length: Math.min(n, list.length) }, worker));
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

  /** Old route, page by page: used only when the LMS's own requests aren't available. */
  async function coursesFromPages(log, addAll, courses) {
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
  }

  async function assignmentsFromPages(c, log, warnings) {
    const coursePage = await getPage(`/course/view.php?id=${c.id}`, log);
    const activities = coursePage ? P.courseActivities(coursePage) : {};
    const doc = await getPage(`/mod/assign/index.php?id=${c.id}`, log);
    if (!doc) {
      warnings.push(`Assignments for ${c.name} didn't load.`);
      return { activities, assignments: [] };
    }
    c.code = c.code || P.courseShortname(doc, c.id) || undefined;
    const found = P.assignIndex(doc, c.id);
    log.add(`course ${c.id} (pages): ${Object.keys(activities).length} activities, ${found.length} assignments`);
    return { activities, assignments: found };
  }

  async function collect(log) {
    const t0 = Date.now();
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

    addAll(await ajaxCourses(log), "LMS course list");
    if (courses.size === 0) await coursesFromPages(log, addAll, courses);
    if (courses.size === 0) warnings.push("No courses found on your LMS pages.");

    let list = [...courses.values()];
    // Skip groups that aren't courses (e.g. a batch reps page), when real courses are there.
    const real = list.filter((c) => P.looksLikeCourse(c.code || c.name));
    if (real.length) list = real;
    const recent = list.sort((a, b) => Number(b.id) - Number(a.id)).slice(0, MAX_COURSES);

    // 1. Every course's activities (names, week, completion), batched.
    const states = await ajaxStates(recent, log);
    // 2. What's due and still waiting for a submission.
    const timeline = (await ajaxTimeline(log)) || {};

    const assignments = [];
    const materials = [];
    for (const c of recent) {
      let activities = states[c.id];
      let fromPages = [];
      if (!activities) ({ activities, assignments: fromPages } = await assignmentsFromPages(c, log, warnings));
      for (const [cmid, act] of Object.entries(activities)) {
        if (act.modname && act.name && !act.unavailable) materials.push({ cmid, courseId: c.id, name: act.name.slice(0, 300), modname: act.modname, section: act.section ? act.section.slice(0, 200) : null, sectionNum: act.sectionNum, fileType: act.fileType });
      }
      if (states[c.id]) {
        let n = 0;
        for (const [cmid, act] of Object.entries(activities)) {
          if (act.modname !== "assign") continue;
          const due = timeline[cmid];
          // On NUST's LMS an assignment is marked complete when it's submitted.
          const status = act.completion === "done" ? "SUBMITTED" : act.completion === "todo" || (due && due.pending) ? "NOT_SUBMITTED" : "UNKNOWN";
          assignments.push({ cmid, courseId: c.id, title: act.name, dueAt: due ? due.dueAt : null, status, section: act.section });
          n++;
        }
        log.add(`course ${c.id} ${c.code || ""}: ${Object.keys(activities).length} activities, ${n} assignments`);
      } else {
        for (const a of fromPages) {
          const act = activities[a.cmid];
          if (act && act.restriction) {
            a.restriction = act.restriction;
            a.unavailable = act.unavailable;
          }
          if (!a.dueAt && timeline[a.cmid]) a.dueAt = timeline[a.cmid].dueAt;
          if (a.status === "UNKNOWN" && timeline[a.cmid] && timeline[a.cmid].pending) a.status = "NOT_SUBMITTED";
        }
        assignments.push(...fromPages);
      }
    }

    // 3. Open an assignment's own page only where the status or dates are still unknown,
    // for recent or upcoming work. Settled answers are remembered between syncs.
    const cache = (await ext.storage.local.get("assignCache")).assignCache || {};
    const now = Date.now();
    const needsDetail = [];
    for (const a of assignments) {
      const known = cache[a.cmid];
      if (known) {
        if (a.status === "UNKNOWN" && known.status) a.status = known.status;
        a.dueAt = a.dueAt || known.dueAt || null;
        a.opensAt = known.opensAt || null;
        a.submittedAt = known.submittedAt || null;
        if (known.status === "SUBMITTED" || known.status === "GRADED") continue;
      }
      if (a.unavailable) continue;
      const due = a.dueAt ? Date.parse(a.dueAt) : null;
      const recentish = due == null || (due > now - 30 * 86400000 && due < now + 120 * 86400000);
      // Its own page has the Opens and Due times (they differ per section), so check each
      // recent one once, and again while it is still open for submissions.
      const settled = known && due != null && due < now; // past due and already read once
      if (recentish && !settled && (!known || a.status !== "SUBMITTED" || !a.dueAt)) needsDetail.push(a);
    }
    // Upcoming work first (soonest due), then recent past, so the cap keeps what matters.
    const rank = (a) => {
      const d = a.dueAt ? Date.parse(a.dueAt) : Infinity;
      return d >= now ? d - now : 1e13 + (now - d);
    };
    needsDetail.sort((x, y) => rank(x) - rank(y));
    let opened = 0;
    await pool(needsDetail.slice(0, MAX_DETAIL_PAGES), DETAIL_CONCURRENCY, async (a) => {
      const doc = await getPage(`/mod/assign/view.php?id=${a.cmid}`, log, true);
      if (!doc) return;
      opened++;
      const d = P.assignView(doc);
      if (d.status !== "UNKNOWN") a.status = d.status === "GRADED" ? "SUBMITTED" : d.status;
      a.dueAt = d.dueAt || a.dueAt;
      a.opensAt = d.opensAt || a.opensAt || null;
      if (d.submittedAt) a.submittedAt = d.submittedAt;
      cache[a.cmid] = { status: a.status, dueAt: a.dueAt, opensAt: a.opensAt, submittedAt: a.submittedAt || null, at: now };
    });
    // Keep the cache small: only assignments still in this sync.
    const keep = new Set(assignments.map((a) => a.cmid));
    for (const k of Object.keys(cache)) if (!keep.has(k)) delete cache[k];
    await ext.storage.local.set({ assignCache: cache });
    log.add(`assignment pages opened: ${opened} of ${needsDetail.length} needing a check`);

    const ics = await calendarIcs(warnings, log);
    log.add(`done in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
    const counts = { submitted: 0, pending: 0, unknown: 0 };
    for (const a of assignments) counts[a.status === "SUBMITTED" ? "submitted" : a.status === "NOT_SUBMITTED" ? "pending" : "unknown"]++;
    log.add(`status: ${counts.submitted} submitted, ${counts.pending} to do, ${counts.unknown} unknown`);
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
          opensAt: a.opensAt || null,
          status: a.status,
          submittedAt: a.submittedAt || null,
          restriction: a.restriction || null,
          unavailable: Boolean(a.unavailable),
        })),
        // Marks come from Qalam only.
        grades: [],
        materials,
        ics,
      },
      warnings,
      found: { courses: recent.length, assignments: assignments.length, materials: materials.length, calendar: Boolean(ics), seconds: Math.round((Date.now() - t0) / 1000) },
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
        const summary = `${found.courses} courses, ${found.assignments} assignments, ${found.materials} files and activities in ${found.seconds}s`;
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
