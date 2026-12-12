/**
 * Parsers for Qalam (qalam.nust.edu.pk, Odoo 17 "OdooCMS" student portal) pages.
 *
 * Qalam has no public student API; its student portal is server-rendered HTML.
 * These parsers read only what the page shows. They never treat a blank as zero,
 * never estimate grades, and throw `QalamPageError("PORTAL_CHANGED")` when the
 * structure they rely on is missing, so a redesign pauses sync loudly instead of
 * importing garbage.
 *
 * Selectors follow the publicly documented structure used by open-source student
 * tools (UIkit tabs `#tabs_anim1`, `table-parent-row`/`table-child-row` trees,
 * `cd-schedule` timetable).
 */
import { cleanPersonName } from "./names";
import { parse, type HTMLElement } from "node-html-parser";

export class QalamPageError extends Error {
  constructor(
    public code: "PORTAL_CHANGED" | "DATA_INCONSISTENT",
    message: string,
  ) {
    super(message);
    this.name = "QalamPageError";
  }
}

export const doc = (html: string) => parse(html, { comment: false, blockTextElements: { script: false, style: false, noscript: false, pre: true } });
export const clean = (s: string | undefined | null) => (s ?? "").replace(/ /g, " ").replace(/\s+/g, " ").trim();
export const txt = (n: HTMLElement | null | undefined) => clean(n?.textContent);

/** "89.0", "89 %", "1,200" → number; "-", "", words → null. */
export function num(s: string | undefined | null): number | null {
  const v = clean(s).replace(/,/g, "");
  if (!/^[-+]?\d+(?:\.\d+)?\s*%?$/.test(v)) return null;
  return Number(v.replace(/%/g, "").trim());
}

export type PageState = "login" | "challenge" | "blocked" | "content";

export function pageState(html: string): PageState {
  const d = doc(html);
  const title = txt(d.querySelector("title")).toLowerCase();
  const body = txt(d).toLowerCase();
  if (title.includes("cloudflare") && (title.includes("attention required") || body.includes("you have been blocked"))) return "blocked";
  if (title.includes("just a moment") || html.includes("cf-chl") || body.includes("verify you are human")) return "challenge";
  if (d.querySelector('input[type="password"]')) return "login";
  return "content";
}

export function csrfToken(html: string): string | null {
  const v = doc(html).querySelector('input[name="csrf_token"]')?.getAttribute("value");
  return v ? v : null;
}

/** The student's name from a portal page's account menu (Odoo puts it in the top bar). */
export function accountNameFromPage(html: string): string | null {
  const d = doc(html);
  for (const sel of [".oe_topbar_name", ".o_user_name", "[data-user-name]", ".user-name", ".profile-name", ".student-name", "#top_menu .o_no_autohide_item .dropdown-toggle span", "header .dropdown-toggle span"]) {
    const el = d.querySelector(sel);
    const name = cleanPersonName(el?.getAttribute("data-user-name") ?? txt(el));
    if (name) return name;
  }
  return null;
}

/** Odoo shows a login error in an alert on the login page. */
export function loginError(html: string): string | null {
  const a = doc(html).querySelector(".alert-danger, .o_login_error, .text-danger");
  const t = txt(a);
  return t || null;
}

// ── Dashboard ──────────────────────────────────────────

export type QalamCourse = {
  qalamId: string;
  name: string;
  code?: string;
  instructor?: string;
  creditHours?: number;
  term?: string;
  attendancePct?: number;
};

const COURSE_HREF = /\/student\/course\/(?:info|attendance|gradebook)\/(\d+)\/?(?:[?#]|$)/;
export const CODE = /\b([A-Z]{2,6})[- ]?(\d{2,4}[A-Z]?)\b/;
const TERM = /\b(Spring|Summer|Fall|Winter)[- ]?(\d{4}|\d{2})\b/i;

/** Text after a `<b>Label</b>` inside `scope`, e.g. `<b>Credit Hours:</b> <span>3</span>`. */
function labelled(scope: HTMLElement, label: RegExp): string | null {
  for (const b of scope.querySelectorAll("b, strong")) {
    if (!label.test(txt(b))) continue;
    let sib = b.nextElementSibling;
    while (sib) {
      const t = txt(sib);
      if (t) return t;
      sib = sib.nextElementSibling;
    }
    const rest = clean(b.parentNode?.textContent?.replace(b.textContent, ""));
    if (rest) return rest;
  }
  return null;
}

export function dashboardCourses(html: string): QalamCourse[] {
  const d = doc(html);
  const found = new Map<string, QalamCourse>();
  for (const a of d.querySelectorAll("a[href]")) {
    const m = COURSE_HREF.exec(a.getAttribute("href") ?? "");
    if (!m) continue;
    const card = a.querySelector(".card, .md-card") ?? a.closest(".card") ?? a.closest(".md-card") ?? a;
    const header = card.querySelector(".card-header") ?? card.querySelector(".card-title, .md-card-head-text, h3, h4, h5");
    const name = txt(header) || txt(a);
    if (!name) continue;
    const details = txt(card);
    const c: QalamCourse = found.get(m[1]) ?? { qalamId: m[1], name };
    if (header) c.name = name;
    const sub = txt(card.querySelector(".sub-heading"));
    const code = CODE.exec(sub) ?? CODE.exec(details);
    if (code) c.code = `${code[1]}-${code[2]}`;
    if (card.querySelector(".card-header") && card.querySelector(".card-body .card-title")) c.instructor = txt(card.querySelector(".card-body .card-title"));
    const credits = num(labelled(card, /credit/i)) ?? num(/Credit(?:\s*Hours?)?s?\s*:?\s*(\d+(?:\.\d+)?)/i.exec(details)?.[1]);
    if (credits != null) c.creditHours = credits;
    const att = /Attendance\s*:?\s*(\d+(?:\.\d+)?)\s*%?/i.exec(details);
    if (att) c.attendancePct = Number(att[1]);
    const term = TERM.exec(details);
    if (term) c.term = `${term[1][0].toUpperCase()}${term[1].slice(1).toLowerCase()} ${term[2].length === 2 ? "20" + term[2] : term[2]}`;
    found.set(m[1], c);
  }
  if (found.size === 0) throw new QalamPageError("PORTAL_CHANGED", "No courses were found on the Qalam dashboard. The page layout may have changed.");
  return [...found.values()];
}

// ── Tabbed course pages ────────────────────────────────

/** `Deep Learning (CS-405-Fall-26-SEECS/BSE/2023F-A-Lab)` → `Lab`; `Lecture` → `Lecture`. */
export function componentName(label: string): string {
  const open = label.lastIndexOf("(");
  if (open < 0) return clean(label);
  const inner = label.slice(open + 1).replace(/\)\s*$/, "").trim();
  const dash = inner.lastIndexOf("-");
  return clean(dash < 0 ? inner : inner.slice(dash + 1)) || clean(label);
}

export function panels(d: HTMLElement): { name: string; panel: HTMLElement }[] {
  const root = d.querySelector("#tabs_anim1");
  if (!root) return [{ name: "Course", panel: d }];
  const lis = root.childNodes.filter((n): n is HTMLElement => (n as HTMLElement).tagName === "LI");
  // The tab strip whose data-uk-tab connects to #tabs_anim1, else the nearest one before it.
  const tabs =
    d.querySelectorAll(".uk-tab").find((t) => (t.getAttribute("data-uk-tab") ?? "").includes("tabs_anim1")) ??
    d
      .querySelectorAll(".uk-tab")
      .filter((t) => t.range[0] < root.range[0])
      .at(-1);
  const labels = (tabs?.childNodes ?? [])
    .filter((n): n is HTMLElement => (n as HTMLElement).tagName === "LI" && !(n as HTMLElement).classList.contains("uk-tab-responsive"))
    .map((li) => componentName(txt(li)));
  return lis.map((panel, i) => ({ name: labels[i] || `Component ${i + 1}`, panel }));
}

// ── Attendance ─────────────────────────────────────────

export type AttendanceRow = { date: string; time?: string; status: "PRESENT" | "ABSENT" | "LEAVE" | "LATE"; fine?: number };
export type QalamAttendance = { component: string; conducted: number | null; attended: number | null; rows: AttendanceRow[]; notMarked?: boolean };

const STATUS: Record<string, AttendanceRow["status"]> = { present: "PRESENT", absent: "ABSENT", leave: "LEAVE", late: "LATE" };

function countFor(panel: HTMLElement, kind: "Conducted" | "Attended"): { seen: boolean; value: number | null } {
  const re = new RegExp(`classes\\s+${kind}`, "i");
  let seen = false;
  for (const li of panel.querySelectorAll(".md-card-list li, li, div")) {
    const t = txt(li);
    if (!re.test(t) || t.length > 80) continue;
    seen = true;
    const span = num(txt(li.querySelector("span")));
    const v = span ?? num(new RegExp(`${kind}\\s*:?\\s*(\\d+)\\s*$`, "i").exec(t)?.[1]) ?? num(/^(\d+)\b/.exec(t)?.[1]);
    if (v != null && Number.isInteger(v)) return { seen, value: v };
  }
  const lab = labelled(panel, re);
  if (lab != null) return { seen: true, value: num(lab) };
  return { seen, value: null };
}

export function attendance(html: string): QalamAttendance[] {
  const out: QalamAttendance[] = [];
  for (const { name, panel } of panels(doc(html))) {
    const c = countFor(panel, "Conducted");
    const a = countFor(panel, "Attended");
    if (!c.seen && !a.seen) continue;
    if (c.value != null && a.value != null && a.value > c.value) throw new QalamPageError("DATA_INCONSISTENT", "Qalam reported more classes attended than conducted.");
    const rows: AttendanceRow[] = [];
    const heads = panel.querySelectorAll("th").map(txt);
    const iFine = headerIndex(heads, /^fine/i);
    for (const tr of panel.querySelectorAll("tr")) {
      const tds = tr.querySelectorAll("td");
      if (tds.length < 2) continue;
      const cells = tds.map(txt);
      const statusIdx = cells.findIndex((v) => STATUS[v.toLowerCase()] != null);
      if (statusIdx < 0) continue;
      const date = cells.find((v, i) => i !== statusIdx && parseQalamDate(v) != null);
      if (!date) continue;
      const time = cells.find((v) => /^\d{1,2}:\d{2}(?:\s*[AP]M)?(?:\s*-\s*\d{1,2}:\d{2}(?:\s*[AP]M)?)?$/i.test(v));
      const fine = iFine != null && tds.length === heads.length ? num(cells[iFine]) : null;
      rows.push({ date, time: time ? to24h(time.split("-")[0]) ?? undefined : undefined, status: STATUS[cells[statusIdx].toLowerCase()], ...(fine ? { fine } : {}) });
    }
    const notMarked = c.value == null && a.value == null;
    out.push({ component: name, conducted: c.value, attended: a.value, rows, ...(notMarked ? { notMarked } : {}) });
  }
  if (out.length === 0) throw new QalamPageError("PORTAL_CHANGED", "No attendance summary was found on the Qalam page. The layout may have changed.");
  return out;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** Dates as Qalam may show them → {y,m,d}. Day-first for numeric forms (Pakistan convention). */
export function parseQalamDate(s: string): { y: number; m: number; d: number } | null {
  const v = clean(s);
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(v);
  if (m) return valid(+m[1], +m[2], +m[3]);
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/.exec(v);
  if (m) return valid(+m[3], +m[2], +m[1]);
  m = /(\d{1,2})[\s-]+([A-Za-z]{3,9})[,\s-]+(\d{4})/.exec(v);
  if (m) {
    const mi = MONTHS.indexOf(m[2].slice(0, 3).toLowerCase());
    return mi < 0 ? null : valid(+m[3], mi + 1, +m[1]);
  }
  m = /([A-Za-z]{3,9})[\s-]+(\d{1,2}),?\s+(\d{4})/.exec(v);
  if (m) {
    const mi = MONTHS.indexOf(m[1].slice(0, 3).toLowerCase());
    return mi < 0 ? null : valid(+m[3], mi + 1, +m[2]);
  }
  return null;
}

function valid(y: number, m: number, d: number) {
  if (y < 2000 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCMonth() === m - 1 ? { y, m, d } : null;
}

/** "9:00 AM" / "14:30" → "HH:mm". */
export function to24h(s: string): string | null {
  const m = /^(\d{1,2}):(\d{2})\s*([AP]M)?$/i.exec(clean(s));
  if (!m) return null;
  let h = +m[1];
  const ap = m[3]?.toUpperCase();
  if (ap === "PM" && h < 12) h += 12;
  if (ap === "AM" && h === 12) h = 0;
  if (h > 23 || +m[2] > 59) return null;
  return `${String(h).padStart(2, "0")}:${m[2]}`;
}

// ── Gradebook ──────────────────────────────────────────

export type QalamMark = { title: string; max: number | null; obtained: number | null; classAverage: number | null; likelyUnmarked: boolean };
export type QalamCategory = { component: string; name: string; weightPct: number | null; shownPct: number | null; marks: QalamMark[] };

export function headerIndex(headers: string[], re: RegExp): number | null {
  const i = headers.findIndex((h) => re.test(h));
  return i < 0 ? null : i;
}

export function gradebook(html: string): QalamCategory[] {
  const d = doc(html);
  const out: QalamCategory[] = [];
  let parentRows = 0;
  for (const { name: component, panel } of panels(d)) {
    for (const parent of panel.querySelectorAll("tr.table-parent-row")) {
      const cells = parent.querySelectorAll("td, th");
      if (!cells.length) continue;
      parentRows++;
      const badge = cells[0].querySelector(".uk-badge");
      const weightPct = num(txt(badge));
      const name = clean(txt(cells[0]).replace(txt(badge), "")) || "Assessments";
      const shownPct = cells.length > 1 ? num(txt(cells[cells.length - 1])) : null;
      const marks: QalamMark[] = [];
      let headers: string[] = [];
      let sib = parent.nextElementSibling;
      while (sib && sib.tagName === "TR" && sib.classList.contains("table-child-row")) {
        const ths = sib.querySelectorAll("th");
        if (ths.length) headers = ths.map(txt);
        else {
          const v = sib.querySelectorAll("td").map(txt);
          if (v.length >= 3 && v[0]) {
            const iMax = headerIndex(headers, /max|total/i) ?? (headers.length ? null : 1);
            const iObt = headerIndex(headers, /obtained|your|student/i) ?? (headers.length ? null : 2);
            const iAvg = headerIndex(headers, /average|avg/i) ?? (headers.length ? null : 3);
            const max = iMax != null ? num(v[iMax]) : null;
            const obtained = iObt != null ? num(v[iObt]) : null;
            const classAverage = iAvg != null ? num(v[iAvg]) : null;
            // Qalam shows 0 for not-yet-marked work; 0 with a 0 class average is almost always that.
            const likelyUnmarked = obtained === 0 && (classAverage === 0 || classAverage == null);
            marks.push({ title: v[0], max, obtained, classAverage, likelyUnmarked });
          }
        }
        sib = sib.nextElementSibling;
      }
      out.push({ component, name, weightPct, shownPct, marks });
    }
  }
  const emptyTable = d.querySelectorAll("th").some((th) => /assessment type/i.test(txt(th)));
  if (parentRows === 0 && !emptyTable) throw new QalamPageError("PORTAL_CHANGED", "No gradebook categories were found on the Qalam page. The layout may have changed.");
  return out;
}

// ── Results ────────────────────────────────────────────

export type QalamTermResult = {
  term: string;
  sgpa: number | null;
  cgpa: number | null;
  courses: { course: string; creditHours: number | null; gradePoints: number | null; grade: string | null }[];
};

export function results(html: string): QalamTermResult[] {
  const d = doc(html);
  const out: QalamTermResult[] = [];
  const tables = d.querySelectorAll("table").filter((t) => t.querySelectorAll("th").some((th) => /SGPA/i.test(txt(th))));
  for (const table of tables) {
    const headRow = table.querySelector("thead tr") ?? table.querySelector("tr");
    const heads = (headRow?.querySelectorAll("th, td") ?? []).map(txt);
    const iS = headerIndex(heads, /current\s*sgpa|^sgpa$/i) ?? headerIndex(heads, /sgpa/i);
    const iC = headerIndex(heads, /current\s*cgpa|^cgpa$/i) ?? headerIndex(heads, /cgpa/i);
    for (const parent of table.querySelectorAll("tr.table-parent-row")) {
      const cells = parent.querySelectorAll("td, th").map(txt);
      if (!cells[0]) continue;
      const term: QalamTermResult = { term: cells[0], sgpa: iS != null ? num(cells[iS]) : null, cgpa: iC != null ? num(cells[iC]) : null, courses: [] };
      let headers: string[] = [];
      let sib = parent.nextElementSibling;
      while (sib && sib.tagName === "TR" && sib.classList.contains("table-child-row")) {
        const ths = sib.querySelectorAll("th");
        if (ths.length) headers = ths.map(txt);
        else {
          const v = sib.querySelectorAll("td").map(txt);
          if (v[0]) {
            const iCh = headerIndex(headers, /credit/i) ?? 1;
            const iGp = headerIndex(headers, /grade\s*p(?:oin)?ts?/i) ?? 2;
            const iGr = headerIndex(headers, /final\s*grade|^grade$/i) ?? 3;
            term.courses.push({ course: v[0], creditHours: num(v[iCh]), gradePoints: num(v[iGp]), grade: v[iGr] && !/^[-–]$/.test(v[iGr]) ? v[iGr] : null });
          }
        }
        sib = sib.nextElementSibling;
      }
      out.push(term);
    }
  }
  if (tables.length === 0) throw new QalamPageError("PORTAL_CHANGED", "No results table was found on the Qalam page. The layout may have changed.");
  return out;
}

// ── Timetable ──────────────────────────────────────────

export type QalamClass = { dayOfWeek: number; start: string; end: string; course: string; section?: string; room?: string; instructor?: string; kind?: "LECTURE" | "LAB" | "TUTORIAL"; code?: string };

/** Qalam shows rooms as "DM-04 ( Lecture )" / "Computing Lab-02 ( Lab )": split the room from the class kind. */
export function roomAndKind(raw: string | undefined): { room?: string; kind?: QalamClass["kind"] } {
  const v = clean(raw);
  if (!v) return {};
  const m = /^(.*?)\s*\(\s*(lecture|lab|tutorial|practical|theory)\s*\)\s*$/i.exec(v);
  if (!m) return { room: v };
  const k = m[2].toLowerCase();
  return { room: clean(m[1]) || undefined, kind: k === "lab" || k === "practical" ? "LAB" : k === "tutorial" ? "TUTORIAL" : "LECTURE" };
}
const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

export function timetable(html: string): QalamClass[] {
  const d = doc(html);
  const groups = d.querySelectorAll(".cd-schedule__group");
  if (groups.length === 0 && !d.querySelector(".cd-schedule")) throw new QalamPageError("PORTAL_CHANGED", "No timetable was found on the Qalam page. The layout may have changed.");
  const out: QalamClass[] = [];
  for (const g of groups) {
    const day = DAYS.indexOf(txt(g.querySelector(".cd-schedule__top-info")).toLowerCase());
    if (day < 0) continue;
    for (const ev of g.querySelectorAll(".cd-schedule__event")) {
      const a = ev.querySelector("a") ?? ev;
      const start = to24h(a.getAttribute("data-start") ?? "");
      const end = to24h(a.getAttribute("data-end") ?? "");
      if (!start || !end || end <= start) continue;
      const fields = a.childNodes
        .filter((n): n is HTMLElement => (n as HTMLElement).tagName === "SPAN")
        .map(txt)
        .filter(Boolean);
      const name = fields[0] ?? txt(a.querySelector(".cd-schedule__name"));
      if (!name) continue;
      const { room, kind } = roomAndKind(fields[2]);
      // Sections look like "CS-110-Fall-26-SEECS/BSCS/2026F-D": the course code comes first, then the term.
      const code = /^([A-Z]{2,6})-(\d{2,4}[A-Z]?)-(?:Spring|Summer|Fall|Winter)\b/i.exec(clean(fields[1]));
      out.push({ dayOfWeek: day, start, end, course: name, section: fields[1], room, instructor: txt(a.querySelector("em")) || undefined, ...(kind ? { kind } : {}), ...(code ? { code: `${code[1]}-${code[2]}` } : {}) });
    }
  }
  return out;
}
