/*
 * Orbit LMS Sync: readers for the NUST LMS (Moodle) pages a signed-in student sees.
 * Pure functions over a parsed document, so they run in the extension (DOMParser)
 * and in Orbit's tests (node-html-parser). Nothing here makes a request.
 */
(function (root) {
  "use strict";

  const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };

  const clean = (s) => String(s == null ? "" : s).replace(/\s+/g, " ").trim();
  const textOf = (el) => (el ? clean(el.textContent) : "");
  const all = (rootEl, sel) => Array.from(rootEl.querySelectorAll(sel));
  const idParam = (href, name) => {
    const m = new RegExp("[?&](?:amp;)?" + name + "=(\\d+)").exec(href || "");
    return m ? m[1] : null;
  };

  /**
   * "Friday, 12 December 2026, 11:59 PM" (Moodle's default English format) as an ISO
   * time. Moodle shows times in the student's LMS timezone; NUST uses Asia/Karachi
   * (UTC+5, no daylight saving), so offsetMinutes defaults to 300.
   */
  function parseMoodleDate(text, offsetMinutes) {
    const off = offsetMinutes == null ? 300 : offsetMinutes;
    const m = /(\d{1,2})\s+([A-Za-z]{3,})\s+(\d{4}),?\s+(\d{1,2}):(\d{2})\s*([AaPp][Mm])?/.exec(clean(text));
    if (!m) return null;
    const month = MONTHS[m[2].slice(0, 3).toLowerCase()];
    if (month == null) return null;
    let hour = Number(m[4]);
    const ampm = m[6] ? m[6].toLowerCase() : null;
    if (ampm === "pm" && hour < 12) hour += 12;
    if (ampm === "am" && hour === 12) hour = 0;
    const utc = Date.UTC(Number(m[3]), month, Number(m[1]), hour, Number(m[5])) - off * 60000;
    return new Date(utc).toISOString();
  }

  /** "8.00 / 10.00" → { grade: 8, max: 10 }; "-" or "" → nulls. */
  function parseGrade(text) {
    const t = clean(text).replace(/,/g, "");
    const m = /(-?\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)/.exec(t);
    if (m) return { grade: Number(m[1]), max: Number(m[2]) };
    return { grade: null, max: null };
  }

  function submissionStatus(text) {
    const t = clean(text).toLowerCase();
    if (!t || t === "-") return "UNKNOWN";
    if (/not submitted|no submission|no attempt|draft|new submission|not yet/.test(t)) return "NOT_SUBMITTED";
    if (/submitted/.test(t)) return "SUBMITTED";
    return "UNKNOWN";
  }

  /** Moodle's page config (M.cfg), read from the inline script every Moodle page carries. */
  function pageConfig(doc) {
    let wwwroot = null;
    let key = null;
    for (const script of all(doc, "script")) {
      const t = script.textContent || "";
      if (!t.includes("wwwroot") && !t.includes("sesskey")) continue;
      const w = /"wwwroot"\s*:\s*"([^"]+)"/.exec(t);
      if (w && !wwwroot) wwwroot = w[1].replace(/\\\//g, "/").replace(/\/+$/, "");
      const k = /"sesskey"\s*:\s*"([A-Za-z0-9]+)"/.exec(t);
      if (k && !key) key = k[1];
    }
    return { wwwroot, sesskey: key };
  }

  /**
   * The signed-in session key, or null when the page isn't signed in. NUST signs in
   * through AMS, so the logout link may not carry it; M.cfg and forms do.
   */
  function sesskey(doc) {
    for (const a of all(doc, 'a[href*="logout.php"]')) {
      const m = /sesskey=([A-Za-z0-9]+)/.exec(a.getAttribute("href") || "");
      if (m) return m[1];
    }
    const fromCfg = pageConfig(doc).sesskey;
    if (fromCfg) return fromCfg;
    const input = doc.querySelector('input[name="sesskey"]');
    return input ? input.getAttribute("value") : null;
  }

  /** Whether this Moodle page is for a signed-in user (Moodle marks guests and the login page "notloggedin"). */
  function signedIn(doc) {
    const body = doc.querySelector("body");
    const cls = body ? body.getAttribute("class") || "" : "";
    const id = body ? body.getAttribute("id") || "" : "";
    if (/\bnotloggedin\b/.test(cls) || /page-login-/.test(id)) return false;
    return Boolean(sesskey(doc));
  }

  /** Any course links on a page (dashboard, My courses, navigation, calendar), as a last resort for finding courses. */
  function courseLinks(doc) {
    const out = new Map();
    for (const a of all(doc, 'a[href*="course/view.php"]')) {
      const id = idParam(a.getAttribute("href"), "id");
      const name = textOf(a) || clean(a.getAttribute("title"));
      if (id && id !== "1" && name && !out.has(id)) out.set(id, { id, name });
    }
    return [...out.values()];
  }

  /** Courses from the grades overview (/grade/report/overview/index.php): every course the student is enrolled in. */
  function overviewCourses(doc) {
    const out = new Map();
    const table = doc.querySelector("#overview-grade") || doc.querySelector("table.generaltable") || doc;
    for (const a of all(table, "a[href]")) {
      const href = a.getAttribute("href") || "";
      if (!/grade\/report\/user\/index\.php|course\/user\.php|course\/view\.php/.test(href)) continue;
      const id = idParam(href, "id");
      const name = textOf(a);
      if (id && name && id !== "1" && !out.has(id)) out.set(id, { id, name });
    }
    return [...out.values()];
  }

  /** Courses listed on the student's own profile (/user/profile.php → Course profiles). */
  function profileCourses(doc) {
    const out = new Map();
    for (const a of all(doc, "a[href]")) {
      const href = a.getAttribute("href") || "";
      if (!/user\/view\.php/.test(href)) continue;
      const id = idParam(href, "course");
      const name = textOf(a);
      if (id && name && id !== "1" && !out.has(id)) out.set(id, { id, name });
    }
    return [...out.values()];
  }

  /** The course shortname from a course page's breadcrumb or title (e.g. "CS-212"). */
  function courseShortname(doc, courseId) {
    for (const a of all(doc, '.breadcrumb a[href*="course/view.php"], nav a[href*="course/view.php"]')) {
      if (idParam(a.getAttribute("href"), "id") === String(courseId)) {
        const t = textOf(a);
        if (t) return t;
      }
    }
    const title = textOf(doc.querySelector("title"));
    const parts = title.split(" | ");
    if (parts.length >= 3) return clean(parts[1]);
    const colon = title.indexOf(":");
    return colon > 0 ? clean(title.slice(0, colon)) : null;
  }

  function headerIndex(table) {
    const head = all(table, "thead th, thead td");
    const cells = head.length ? head : all(table.querySelector("tr") || table, "th");
    return cells.map((c) => textOf(c).toLowerCase());
  }

  /**
   * Restrictions shown on a course page (/course/view.php?id=COURSE), per activity:
   * e.g. "Not available unless: You belong to BSCS-14D". Courses that serve several
   * sections restrict each section's submission link to that section's group.
   */
  function courseActivities(doc) {
    const out = {};
    for (const li of all(doc, "li.activity, li[id^='module-'], div.activity-item")) {
      const idm = /module-(\d+)/.exec(li.getAttribute("id") || "") || [null, li.getAttribute("data-id")];
      const cmid = idm && idm[1];
      if (!cmid || out[cmid]) continue;
      const info = li.querySelector(".availabilityinfo, [data-region='availabilityinfo'], .activity-availability");
      const restriction = textOf(info);
      const name = textOf(li.querySelector(".instancename, .activityname, [data-activityname]")) || li.getAttribute("data-activityname") || "";
      const mod = /modtype_([a-z0-9_]+)/.exec(li.getAttribute("class") || "");
      const section = li.closest ? li.closest("li.section, [data-for='section']") : null;
      const secNum = section ? /section-(\d+)/.exec(section.getAttribute("id") || "") || [null, section.getAttribute("data-number")] : null;
      const icon = li.querySelector("img.activityicon, img.iconlarge, img.icon");
      const ft = icon ? /\/f\/([a-z0-9]+)(?:-\d+)?(?:$|[?.])/i.exec(icon.getAttribute("src") || "") : null;
      out[cmid] = {
        name: clean(name.replace(/\s+(Assignment|Quiz|File|URL|Page|Forum|Folder|Book)$/i, "")),
        modname: mod ? mod[1] : null,
        section: section ? textOf(section.querySelector(".sectionname, h3, [data-for='section_title']")) || null : null,
        sectionNum: secNum && secNum[1] != null && secNum[1] !== "" ? Number(secNum[1]) : null,
        fileType: ft && !/^(unknown|document)$/i.test(ft[1]) ? ft[1].toLowerCase() : null,
        restriction: restriction ? restriction.slice(0, 500) : null,
        unavailable: Boolean(restriction) && /not available|unless/i.test(restriction),
      };
    }
    return out;
  }


  /**
   * Activities from the LMS's own course-state request (core_courseformat_get_state), whose
   * `data` is a JSON string {course, section[], cm[]}. Returns {cmid: {...}} like courseActivities.
   * completion: "done" when Moodle marks it complete for this student, "todo" when tracked but not done.
   */
  function stateActivities(state) {
    let st = state;
    if (typeof st === "string") {
      try {
        st = JSON.parse(st);
      } catch {
        return {};
      }
    }
    const out = {};
    if (!st || !Array.isArray(st.cm)) return out;
    const sections = new Map();
    for (const sec of st.section || []) sections.set(String(sec.id), sec);
    for (const cm of st.cm) {
      if (!cm || cm.id == null || cm.uservisible === false) continue;
      const sec = sections.get(String(cm.sectionid));
      const tracked = cm.istrackeduser && cm.completionstate != null;
      out[String(cm.id)] = {
        name: clean(String(cm.name || "")),
        // `module` is "assign"; `modname` is the display name ("Assignment") on newer Moodle.
        modname: cm.module ? String(cm.module).toLowerCase() : cm.modname ? String(cm.modname).toLowerCase() : null,
        section: sec && sec.title ? clean(String(sec.title)) : null,
        sectionNum: cm.sectionnumber != null ? Number(cm.sectionnumber) : sec && sec.number != null ? Number(sec.number) : null,
        fileType: null,
        restriction: null,
        unavailable: false,
        completion: cm.isoverallcomplete === true || Number(cm.completionstate) >= 1 ? "done" : tracked ? "todo" : null,
      };
    }
    return out;
  }

  /**
   * Due items from the timeline request (core_calendar_get_action_events_by_timesort), by cmid.
   * pending: the LMS still offers "Add submission" (or similar), so the student hasn't submitted.
   */
  function timelineItems(events) {
    const out = {};
    for (const ev of events || []) {
      if (!ev) continue;
      const cmid = ev.url ? idParam(String(ev.url), "id") : null;
      const key = cmid || (ev.instance != null ? `${ev.modulename}:${ev.instance}` : null);
      if (!key) continue;
      const action = ev.action || {};
      out[key] = {
        cmid,
        modname: ev.modulename ? String(ev.modulename) : null,
        name: clean(String(ev.activityname || ev.name || "").replace(/\s+(is due|should be completed)$/i, "")),
        courseId: ev.course && ev.course.id != null ? String(ev.course.id) : null,
        dueAt: ev.timesort || ev.timestart ? new Date(Number(ev.timesort || ev.timestart) * 1000).toISOString() : null,
        pending: Boolean(action.actionable) && /submi|attempt/i.test(String(action.name || "")),
        overdue: Boolean(ev.overdue),
      };
    }
    return out;
  }

  /** "CS-110-F'26 DE 2K26-BSCS-16" is a course; "Batch-Reps-2K26 batch" isn't. */
  function looksLikeCourse(shortname) {
    return /\b[A-Z]{2,5}\s?-?\d{3}[A-Z]?\b/i.test(String(shortname || ""));
  }

  /** Assignments from a course's list (/mod/assign/index.php?id=COURSE): name, due date, submission, grade. */
  function assignIndex(doc, courseId, offsetMinutes) {
    const out = [];
    for (const table of all(doc, "table")) {
      if (!table.querySelector('a[href*="mod/assign/view.php"]')) continue;
      const heads = headerIndex(table);
      const col = (re) => heads.findIndex((h) => re.test(h));
      const dueCol = col(/due/);
      const subCol = col(/submi/);
      const gradeCol = col(/grade/);
      for (const row of all(table, "tbody tr")) {
        const link = row.querySelector('a[href*="mod/assign/view.php"]');
        if (!link) continue;
        const cmid = idParam(link.getAttribute("href"), "id");
        const cells = all(row, "th, td");
        const cell = (i) => (i >= 0 && i < cells.length ? textOf(cells[i]) : "");
        const g = parseGrade(cell(gradeCol));
        out.push({
          cmid,
          courseId: String(courseId),
          title: textOf(link),
          dueAt: parseMoodleDate(cell(dueCol), offsetMinutes),
          status: g.grade != null ? "GRADED" : submissionStatus(cell(subCol)),
          grade: g.grade,
          maxMarks: g.max,
        });
      }
    }
    return out.filter((a) => a.cmid && a.title);
  }

  /** The submission status table on an assignment's own page (/mod/assign/view.php?id=CMID). */
  function assignView(doc, offsetMinutes) {
    const rows = {};
    for (const tr of all(doc, ".submissionstatustable tr, .feedback tr, table.generaltable tr")) {
      const th = tr.querySelector("th");
      const td = tr.querySelector("td");
      if (th && td) rows[textOf(th).toLowerCase()] = textOf(td);
    }
    let dueAt = rows["due date"] ? parseMoodleDate(rows["due date"], offsetMinutes) : null;
    if (!dueAt) {
      for (const el of all(doc, '[data-region="activity-dates"] div, .activity-dates div')) {
        const t = textOf(el);
        if (/^due:?/i.test(t)) dueAt = parseMoodleDate(t, offsetMinutes);
      }
    }
    let opensAt = rows["allow submissions from"] ? parseMoodleDate(rows["allow submissions from"], offsetMinutes) : null;
    for (const el of all(doc, '[data-region="activity-dates"] div, .activity-dates div')) {
      const t = textOf(el);
      if (/^open(ed|s)?:?/i.test(t)) opensAt = parseMoodleDate(t, offsetMinutes) || opensAt;
    }
    const g = parseGrade(rows["grade"] || "");
    let status = submissionStatus(rows["submission status"] || "");
    if (g.grade != null) status = "GRADED";
    const lastModified = rows["last modified"] ? parseMoodleDate(rows["last modified"], offsetMinutes) : null;
    return { status, dueAt, opensAt, submittedAt: status === "SUBMITTED" || status === "GRADED" ? lastModified : null, grade: g.grade, maxMarks: g.max };
  }

  /** Grade items from a course's user report (/grade/report/user/index.php?id=COURSE). */
  function userGrades(doc, courseId) {
    const out = [];
    const table = doc.querySelector("table.user-grade") || doc.querySelector("table.generaltable");
    if (!table) return out;
    const num = (t) => {
      const m = /-?\d+(?:\.\d+)?/.exec(clean(t).replace(/,/g, ""));
      return m ? Number(m[0]) : null;
    };
    for (const tr of all(table, "tr")) {
      const th = tr.querySelector("th.column-itemname") || tr.querySelector("th");
      const gradeCell = tr.querySelector("td.column-grade");
      const rangeCell = tr.querySelector("td.column-range");
      if (!th || !gradeCell || !rangeCell) continue;
      const cls = (th.getAttribute("class") || "") + " " + (tr.getAttribute("class") || "");
      if (/courseitem|categoryitem|baggb|baggt/.test(cls)) continue;
      const link = th.querySelector("a");
      const title = textOf(link) || textOf(th.querySelector(".gradeitemheader")) || textOf(th);
      if (!title || /total$/i.test(title)) continue;
      const range = clean(rangeCell.textContent).split(/[–—-]/);
      const max = num(range[range.length - 1]);
      if (!(max > 0)) continue;
      const gradeText = textOf(gradeCell);
      const obtained = /^-$|^$/.test(gradeText) ? null : num(gradeText);
      const weightCell = tr.querySelector("td.column-weight");
      const weight = weightCell ? num(textOf(weightCell)) : null;
      const idm = /row_(\d+)/.exec(th.getAttribute("id") || "");
      const itemId = idm ? idm[1] : "n" + hashString(title);
      out.push({ itemId, courseId: String(courseId), title, obtained, max, weightPct: weight != null && weight >= 0 && weight <= 100 ? weight : null });
    }
    return out;
  }

  function hashString(s) {
    let h = 5381;
    for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
    return h.toString(36);
  }

  /**
   * The fields to post to /calendar/export.php so the LMS returns the student's
   * own calendar as .ics (All events, recent and next 60 days), exactly what the
   * Export button on that page sends.
   */
  function calendarExportForm(doc) {
    const form = all(doc, "form").find((f) => f.querySelector('[name*="exportevents"]'));
    if (!form) return null;
    const fields = [];
    for (const input of all(form, "input")) {
      const name = input.getAttribute("name");
      const type = (input.getAttribute("type") || "text").toLowerCase();
      if (!name || type === "radio" || type === "checkbox" || type === "submit" || type === "button") continue;
      fields.push([name, input.getAttribute("value") || ""]);
    }
    const radio = (part, want) => {
      const inputs = all(form, 'input[type="radio"]').filter((i) => (i.getAttribute("name") || "").includes(part));
      if (!inputs.length) return;
      const pick = inputs.find((i) => i.getAttribute("value") === want) || inputs[0];
      fields.push([pick.getAttribute("name"), pick.getAttribute("value") || ""]);
    };
    radio("exportevents", "all");
    radio("timeperiod", "recentupcoming");
    const exportBtn = all(form, 'input[type="submit"], button[type="submit"]').find((b) => /^export$/i.test(b.getAttribute("name") || ""));
    fields.push(["export", exportBtn ? exportBtn.getAttribute("value") || "Export" : "Export"]);
    return { action: form.getAttribute("action") || "", fields };
  }

  const api = { parseMoodleDate, parseGrade, submissionStatus, pageConfig, sesskey, signedIn, courseLinks, courseActivities, stateActivities, timelineItems, looksLikeCourse, overviewCourses, profileCourses, courseShortname, assignIndex, assignView, userGrades, calendarExportForm };
  root.OrbitLmsParse = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
