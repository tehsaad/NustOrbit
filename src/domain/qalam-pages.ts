/**
 * Parsers for the Qalam pages Orbit reads beyond the dashboard, attendance,
 * gradebook, timetable and results: course outline and grading policy
 * (official weightages), the per-course assessment schedule, course
 * announcements, portal notifications, the exam datesheet and fee invoices.
 *
 * Layouts were taken from the live portal (Dec 2026): per-course pages use
 * UIkit tabs (`#tabs_anim1`, one tab per component such as Lecture or Lab) and
 * `uk-table table_tree` tables with a header row and `table-child-row` rows. An
 * empty table holds a single `<td colspan>` such as "No Record Found".
 *
 * Same rules as qalam-parse.ts: read only what the page shows, never turn a
 * blank into zero, never guess. Pages whose layout Orbit couldn't confirm with
 * real rows (datesheet with exams, invoices with rows) match columns by header
 * name and throw PORTAL_CHANGED when nothing recognisable is there.
 */
import type { HTMLElement } from "node-html-parser";
import { clean, doc, headerIndex, num, panels, parseQalamDate, QalamPageError, to24h, txt } from "./qalam-parse";

export type Ymd = { y: number; m: number; d: number };

// ── Table helpers ──────────────────────────────────────

type Row = { cells: string[]; el: HTMLElement };

/** Header texts and data rows of a table; the "No records" placeholder row is dropped. */
export function tableRows(table: HTMLElement): { headers: string[]; rows: Row[] } {
  const headRow = table.querySelector("thead tr") ?? table.querySelectorAll("tr").find((tr) => tr.querySelectorAll("th").length > 0);
  const headers = (headRow?.querySelectorAll("th") ?? []).map(txt);
  const rows: Row[] = [];
  for (const tr of table.querySelectorAll("tr")) {
    if (tr === headRow) continue;
    const tds = tr.querySelectorAll("td");
    if (tds.length === 0) continue;
    if (tds.length === 1 && (tds[0].getAttribute("colspan") || /^no\b/i.test(txt(tds[0])))) continue;
    rows.push({ cells: tds.map(txt), el: tr });
  }
  return { headers, rows };
}

const pick = (cells: string[], i: number | null) => (i == null ? null : clean(cells[i]) || null);
const isPlaceholder = (s: string | null) => s == null || /^[-–—]?$|^n\/?a$/i.test(s);

/** "2026-09-21 09:30", "21-Sep-2026 9:30 AM", "2026-12-07 17:21:48" → date + minutes (null when no time). */
export function parseQalamDateTime(s: string | null | undefined): { date: Ymd; minutes: number | null } | null {
  const v = clean(s);
  const date = parseQalamDate(v);
  if (!date) return null;
  const t = /(\d{1,2}:\d{2})(?::\d{2})?\s*([AP]M)?/i.exec(v.replace(/^\d{4}-\d{1,2}-\d{1,2}|^\d{1,2}[/.-]\d{1,2}[/.-]\d{4}/, ""));
  const hm = t ? to24h(`${t[1]}${t[2] ? ` ${t[2]}` : ""}`) : null;
  if (!hm) return { date, minutes: null };
  const [h, m] = hm.split(":").map(Number);
  // Qalam writes "00:00" when only a day was set.
  return { date, minutes: h === 0 && m === 0 ? null : h * 60 + m };
}

/** "Rs. 125,400", "125400.00" → 125400; anything else → null. */
export function money(s: string | null | undefined): number | null {
  const v = clean(s).replace(/^(?:rs\.?|pkr)\s*/i, "").replace(/,/g, "");
  return /^\d+(?:\.\d+)?$/.test(v) ? Number(v) : null;
}

/** The text after an `<h5>` heading up to the next table, i.e. the table a heading introduces. */
function tableAfter(scope: HTMLElement, heading: RegExp): HTMLElement | null {
  for (const h of scope.querySelectorAll("h5, h4, h3")) {
    if (!heading.test(txt(h))) continue;
    let el = h.nextElementSibling;
    while (el && el.tagName !== "TABLE" && !/^H[345]$/.test(el.tagName)) {
      const inner = el.querySelector("table");
      if (inner) return inner;
      el = el.nextElementSibling;
    }
    if (el?.tagName === "TABLE") return el;
  }
  return null;
}

const href = (el: HTMLElement) => {
  const a = el.querySelector("a[href]");
  const v = a?.getAttribute("href") ?? "";
  if (!v || v.startsWith("#") || /^javascript:/i.test(v)) return null;
  try {
    const u = new URL(v, "https://qalam.nust.edu.pk");
    return u.protocol === "https:" ? u.toString() : null;
  } catch {
    return null;
  }
};

// ── Course outline (/student/course/outline/<id>) ──────

export type QalamWeightage = { component: string; type: string; weightPct: number | null; considerTop: number | null; rangeMin?: number | null; rangeMax?: number | null; consideration?: string | null };
export type QalamBook = { kind: "TEXT" | "REFERENCE"; title: string; authors: string | null; edition: string | null; publisher: string | null; year: string | null };
export type QalamClo = { code: string; plo: string | null; description: string | null; domain: string | null };
export type QalamWeek = { week: string; contents: string | null; activity: string | null };
export type QalamOutline = { component: string; weightages: QalamWeightage[]; books: QalamBook[]; webResources: { url: string; description: string | null }[]; clos: QalamClo[]; weeks: QalamWeek[] };

function books(table: HTMLElement | null, kind: QalamBook["kind"]): QalamBook[] {
  if (!table) return [];
  const { headers, rows } = tableRows(table);
  const iT = headerIndex(headers, /title/i) ?? 1;
  const iA = headerIndex(headers, /author/i);
  const iE = headerIndex(headers, /edition/i);
  const iP = headerIndex(headers, /publisher/i);
  const iY = headerIndex(headers, /year/i);
  return rows
    .map((r) => ({ kind, title: pick(r.cells, iT) ?? "", authors: pick(r.cells, iA), edition: pick(r.cells, iE), publisher: pick(r.cells, iP), year: pick(r.cells, iY) }))
    .filter((b) => b.title);
}

function weightTable(table: HTMLElement, component: string): QalamWeightage[] {
  const { headers, rows } = tableRows(table);
  const iType = headerIndex(headers, /assessment\s*type|type/i) ?? 0;
  const iW = headers.findIndex((h) => /^weightage$/i.test(h));
  const iWeight = iW >= 0 ? iW : (headerIndex(headers, /weightage(?!\s*range)/i) ?? 1);
  const iTop = headerIndex(headers, /consider\s*top/i);
  const iRange = headerIndex(headers, /range/i);
  const iCons = headerIndex(headers, /consideration/i);
  const out: QalamWeightage[] = [];
  for (const r of rows) {
    const type = pick(r.cells, iType);
    if (!type || /^total$/i.test(type)) continue;
    const range = /^\s*(\d+(?:\.\d+)?)\s*[-–]\s*(\d+(?:\.\d+)?)\s*$/.exec(pick(r.cells, iRange) ?? "");
    const top = iTop != null ? num(r.cells[iTop]) : null;
    out.push({
      component,
      type,
      weightPct: num(r.cells[iWeight]),
      // "Consider Top 0" means every item counts.
      considerTop: top != null && top > 0 ? top : null,
      ...(iRange != null ? { rangeMin: range ? Number(range[1]) : null, rangeMax: range ? Number(range[2]) : null } : {}),
      ...(iCons != null ? { consideration: pick(r.cells, iCons) } : {}),
    });
  }
  return out;
}

export function courseOutline(html: string): QalamOutline[] {
  const d = doc(html);
  const out: QalamOutline[] = [];
  for (const { name, panel } of panels(d)) {
    const wt = tableAfter(panel, /assessment\s*and\s*evaluation|weightage/i) ?? panel.querySelectorAll("table").find((t) => /assessment\s*type/i.test(txt(t.querySelector("thead") ?? t)));
    const clo = tableAfter(panel, /learning\s*outcomes|CLO/i);
    const web = tableAfter(panel, /web\s*resources/i);
    const cal = tableAfter(panel, /calendar\s*of\s*activities/i);
    const outline: QalamOutline = {
      component: name,
      weightages: wt ? weightTable(wt, name) : [],
      books: [...books(tableAfter(panel, /text\s*books?/i), "TEXT"), ...books(tableAfter(panel, /reference\s*books?/i), "REFERENCE")],
      webResources: [],
      clos: [],
      weeks: [],
    };
    if (web) {
      const { headers, rows } = tableRows(web);
      const iU = headerIndex(headers, /url|link/i) ?? 1;
      const iD = headerIndex(headers, /description/i);
      for (const r of rows) {
        const url = href(r.el) ?? pick(r.cells, iU);
        if (url && /^https?:\/\//i.test(url)) outline.webResources.push({ url, description: pick(r.cells, iD) });
      }
    }
    if (clo) {
      const { headers, rows } = tableRows(clo);
      const iC = headerIndex(headers, /^clo/i) ?? 0;
      const iP = headerIndex(headers, /plo/i);
      const iD = headerIndex(headers, /description/i);
      const iL = headerIndex(headers, /domain/i);
      for (const r of rows) {
        const code = pick(r.cells, iC);
        if (code) outline.clos.push({ code, plo: pick(r.cells, iP), description: pick(r.cells, iD), domain: pick(r.cells, iL) });
      }
    }
    if (cal) {
      const { headers, rows } = tableRows(cal);
      const iW = headerIndex(headers, /week/i) ?? 0;
      const iC = headerIndex(headers, /contents?/i);
      const iA = headerIndex(headers, /activity/i);
      for (const r of rows) {
        const week = pick(r.cells, iW);
        if (week) outline.weeks.push({ week, contents: pick(r.cells, iC), activity: pick(r.cells, iA) });
      }
    }
    if (wt || clo || outline.books.length || cal) out.push(outline);
  }
  if (out.length === 0) throw new QalamPageError("PORTAL_CHANGED", "No course outline was found on the Qalam page. The layout may have changed.");
  return out;
}

// ── Grading policy (/student/course/gradepoints/<id>) ──

/** Official category weightages with the allowed range and how items are counted. */
export function gradePolicy(html: string): QalamWeightage[] {
  const d = doc(html);
  const out: QalamWeightage[] = [];
  let tables = 0;
  for (const { name, panel } of panels(d)) {
    for (const t of panel.querySelectorAll("table")) {
      const heads = (t.querySelector("thead") ?? t).querySelectorAll("th").map(txt);
      if (!heads.some((h) => /assessment\s*type/i.test(h)) || !heads.some((h) => /weightage/i.test(h))) continue;
      tables++;
      out.push(...weightTable(t, name));
    }
  }
  if (tables === 0) throw new QalamPageError("PORTAL_CHANGED", "No grading policy was found on the Qalam page. The layout may have changed.");
  return out;
}

// ── Assessment schedule (/student/course/assessment/<id>) ──

export type QalamScheduledAssessment = { component: string; name: string; type: string | null; date: string | null; due: string | null; attachmentUrl: string | null };

export function assessmentSchedule(html: string): QalamScheduledAssessment[] {
  const d = doc(html);
  const out: QalamScheduledAssessment[] = [];
  let tables = 0;
  for (const { name: component, panel } of panels(d)) {
    for (const t of panel.querySelectorAll("table")) {
      const { headers, rows } = tableRows(t);
      const iName = headerIndex(headers, /^name$|title/i);
      const iDue = headerIndex(headers, /due/i);
      if (iName == null || iDue == null) continue;
      tables++;
      const iType = headerIndex(headers, /type/i);
      const iDate = headers.findIndex((h) => /^date$/i.test(h));
      const iAtt = headerIndex(headers, /attachment/i);
      for (const r of rows) {
        const name = pick(r.cells, iName);
        if (!name) continue;
        out.push({
          component,
          name,
          type: pick(r.cells, iType),
          date: iDate >= 0 ? pick(r.cells, iDate) : null,
          due: pick(r.cells, iDue),
          attachmentUrl: iAtt != null && r.el.querySelectorAll("td")[iAtt] ? href(r.el.querySelectorAll("td")[iAtt]) : null,
        });
      }
    }
  }
  if (tables === 0 && !/no\s+record/i.test(txt(d))) throw new QalamPageError("PORTAL_CHANGED", "No assessment list was found on the Qalam page. The layout may have changed.");
  return out;
}

// ── Course announcements (/student/course/info/<id>) ──

export type QalamAnnouncement = { component: string; subject: string; date: string | null; description: string | null; attachmentUrl: string | null };

export function courseAnnouncements(html: string): QalamAnnouncement[] {
  const d = doc(html);
  const out: QalamAnnouncement[] = [];
  let tables = 0;
  for (const { name: component, panel } of panels(d)) {
    for (const t of panel.querySelectorAll("table")) {
      const { headers, rows } = tableRows(t);
      const iS = headerIndex(headers, /subject|title/i);
      if (iS == null || !headers.some((h) => /description/i.test(h))) continue;
      tables++;
      const iD = headerIndex(headers, /date/i);
      const iDesc = headerIndex(headers, /description/i);
      const iAtt = headerIndex(headers, /attachment/i);
      for (const r of rows) {
        const subject = pick(r.cells, iS);
        if (!subject) continue;
        const tds = r.el.querySelectorAll("td");
        out.push({ component, subject, date: pick(r.cells, iD), description: pick(r.cells, iDesc), attachmentUrl: iAtt != null && tds[iAtt] ? href(tds[iAtt]) : null });
      }
    }
  }
  if (tables === 0) throw new QalamPageError("PORTAL_CHANGED", "No announcements table was found on the Qalam course page. The layout may have changed.");
  // The same announcement is often posted to both the lecture and the lab.
  const seen = new Set<string>();
  return out.filter((a) => {
    const k = `${a.subject}|${a.date}|${a.description}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

// ── Notifications (/student/notifications) ─────────────

export type QalamNotification = { postedAt: string; title: string; body: string | null };

export function notifications(html: string): QalamNotification[] {
  const d = doc(html);
  const out: QalamNotification[] = [];
  for (const meta of d.querySelectorAll(".uk-comment-meta")) {
    const head = meta.parentNode as HTMLElement;
    const postedAt = txt(meta);
    if (!parseQalamDate(postedAt)) continue;
    const title = txt(head.querySelector("b, strong")) || clean(txt(head).replace(postedAt, ""));
    if (!title) continue;
    let body: string | null = null;
    let sib = head.nextElementSibling;
    while (sib && !body) {
      body = txt(sib) || null;
      sib = sib.nextElementSibling;
    }
    out.push({ postedAt, title, body: body && body !== title ? body : null });
  }
  const content = d.querySelector(".page_content_inner, #page_content_inner") ?? d;
  if (out.length === 0 && content.querySelectorAll(".md-card").length > 0 && !/no\s+(notification|record)/i.test(txt(content))) {
    // Cards are there but none had the date + title layout: the page changed.
    if (content.querySelectorAll(".md-card .uk-comment-meta, .md-card h4").length > 0) throw new QalamPageError("PORTAL_CHANGED", "Qalam notifications could not be read. The layout may have changed.");
  }
  return out;
}

// ── Exam datesheet (/student/exam/datesheet) ───────────

export type QalamExam = { course: string; code: string | null; date: string; start: string | null; end: string | null; venue: string | null; kind: string | null; seat: string | null };

/** "09:00 AM - 12:00 PM" → ["09:00","12:00"]. */
export function timeRange(s: string | null | undefined): [string | null, string | null] {
  const parts = clean(s).split(/\s*(?:-|–|to)\s*/i);
  return [parts[0] ? to24h(parts[0]) : null, parts[1] ? to24h(parts[1]) : null];
}

export function datesheet(html: string): QalamExam[] {
  const d = doc(html);
  const content = d.querySelector("#page_content_inner, .page_content_inner") ?? d;
  if (/no\s+exam\s+date\s*sheet/i.test(txt(content))) return [];
  const out: QalamExam[] = [];
  let tables = 0;
  for (const t of content.querySelectorAll("table")) {
    const { headers, rows } = tableRows(t);
    const iDate = headerIndex(headers, /date|day/i);
    const iCourse = headerIndex(headers, /course\s*(?:name|title)|subject|paper|^course$/i);
    if (iDate == null || iCourse == null) continue;
    tables++;
    const iCode = headerIndex(headers, /code/i);
    const iTime = headerIndex(headers, /^time$|timing|slot|shift/i);
    const iStart = headerIndex(headers, /start/i);
    const iEnd = headerIndex(headers, /end/i);
    const iVenue = headerIndex(headers, /venue|room|hall|location/i);
    const iKind = headerIndex(headers, /exam\s*type|^type$|exam$/i);
    const iSeat = headerIndex(headers, /seat/i);
    for (const r of rows) {
      const date = pick(r.cells, iDate);
      const course = pick(r.cells, iCourse);
      if (!date || !course || !parseQalamDate(date)) continue;
      let [start, end] = timeRange(pick(r.cells, iTime));
      if (iStart != null) start = to24h(pick(r.cells, iStart) ?? "") ?? start;
      if (iEnd != null) end = to24h(pick(r.cells, iEnd) ?? "") ?? end;
      if (!start) start = parseQalamDateTime(date)?.minutes != null ? to24h(/(\d{1,2}:\d{2}\s*(?:[AP]M)?)/i.exec(date)![1]) : null;
      const venue = pick(r.cells, iVenue);
      out.push({ course, code: pick(r.cells, iCode), date, start, end, venue: isPlaceholder(venue) ? null : venue, kind: pick(r.cells, iKind), seat: pick(r.cells, iSeat) });
    }
  }
  if (tables === 0) throw new QalamPageError("PORTAL_CHANGED", "The Qalam datesheet could not be read. The layout may have changed.");
  return out;
}

// ── Invoices (/student/invoices) ───────────────────────

export type QalamInvoice = {
  challanId: string;
  invoiceDate: string | null;
  dueDate: string | null;
  term: string | null;
  semester: string | null;
  type: string | null;
  scholarshipPct: number | null;
  amount: number | null;
  status: string | null;
  paidDate: string | null;
};

export function invoices(html: string): QalamInvoice[] {
  const d = doc(html);
  const content = d.querySelector("#page_content_inner, .page_content_inner") ?? d;
  const table = content.querySelectorAll("table").find((t) => {
    const heads = t.querySelectorAll("th").map(txt);
    return heads.some((h) => /challan|invoice/i.test(h)) && heads.some((h) => /amount/i.test(h));
  });
  if (!table) throw new QalamPageError("PORTAL_CHANGED", "The Qalam invoices list could not be read. The layout may have changed.");
  const { headers, rows } = tableRows(table);
  const iId = headerIndex(headers, /challan\s*(?:id|no)|invoice\s*(?:id|no)/i);
  const iInv = headerIndex(headers, /invoice\s*date/i);
  const iDue = headerIndex(headers, /due/i);
  const iTerm = headerIndex(headers, /^term$/i);
  const iSem = headerIndex(headers, /semester/i);
  const iType = headerIndex(headers, /challan\s*type|^type$/i);
  const iSch = headerIndex(headers, /scholarship/i);
  const iAmt = headerIndex(headers, /payable|amount/i);
  const iStatus = headerIndex(headers, /status/i);
  const iPaid = headerIndex(headers, /paid\s*date/i);
  const out: QalamInvoice[] = [];
  for (const r of rows) {
    const challanId = pick(r.cells, iId);
    if (!challanId) continue;
    const paid = pick(r.cells, iPaid);
    out.push({
      challanId,
      invoiceDate: pick(r.cells, iInv),
      dueDate: pick(r.cells, iDue),
      term: pick(r.cells, iTerm),
      semester: pick(r.cells, iSem),
      type: pick(r.cells, iType),
      scholarshipPct: iSch != null ? num(r.cells[iSch]) : null,
      amount: iAmt != null ? money(r.cells[iAmt]) : null,
      status: pick(r.cells, iStatus),
      paidDate: paid && parseQalamDate(paid) ? paid : null,
    });
  }
  return out;
}

/** PAID / UNPAID / CANCELLED / OTHER from Qalam's status text (and a paid date). */
export function invoiceState(inv: Pick<QalamInvoice, "status" | "paidDate">): "PAID" | "UNPAID" | "CANCELLED" | "OTHER" {
  const s = (inv.status ?? "").toLowerCase();
  if (/cancel/.test(s)) return "CANCELLED";
  if (/un\s*paid|not\s*paid|pending|due|open|overdue|draft/.test(s)) return "UNPAID";
  if (/paid|clear|settled|posted/.test(s) || inv.paidDate) return "PAID";
  return "OTHER";
}

// ── Make-up, cancelled and rescheduled classes ─────────

export type ClassChange = { kind: "MAKEUP" | "CANCELLED" | "RESCHEDULED"; date: Ymd; start: string | null; end: string | null; room: string | null };

const DATE_IN_TEXT =
  /\b(\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[/.-]\d{1,2}[/.-]\d{4}|\d{1,2}(?:st|nd|rd|th)?[\s-]+(?:of\s+)?[A-Za-z]{3,9},?[\s-]+\d{4}|[A-Za-z]{3,9}\s+\d{1,2}(?:st|nd|rd|th)?,?\s+\d{4})\b/g;
const TIME_IN_TEXT = /\b(\d{1,2}(?::\d{2})?\s*[AP]\.?M\.?|\d{1,2}:\d{2})\b/gi;

function normTime(s: string): string | null {
  const v = s.replace(/\./g, "").toUpperCase().replace(/\s+/g, " ").trim();
  const m = /^(\d{1,2})(?::(\d{2}))?\s*([AP]M)?$/.exec(v);
  if (!m) return null;
  return to24h(`${m[1]}:${m[2] ?? "00"}${m[3] ? ` ${m[3]}` : ""}`);
}

/**
 * A make-up, cancelled or rescheduled class described in a notice, only when
 * the notice itself says so and gives the date. For a reschedule the last date
 * mentioned is taken as the new one. Returns null for anything less explicit.
 */
export function classChangeFromText(title: string, body?: string | null): ClassChange | null {
  const text = clean(`${title}. ${body ?? ""}`);
  const kind: ClassChange["kind"] | null = /make[\s-]?up|compensat|extra\s+(?:class|lecture|session)/i.test(text)
    ? "MAKEUP"
    : /reschedul|postpon|shifted|moved\s+to|preponed/i.test(text)
      ? "RESCHEDULED"
      : /cancel|will\s+not\s+be\s+held|won'?t\s+be\s+held|no\s+(?:class|lecture)|is\s+off\b/i.test(text)
        ? "CANCELLED"
        : null;
  if (!kind || !/class|lecture|lab|session|tutorial/i.test(text)) return null;
  const dates = [...text.matchAll(DATE_IN_TEXT)].map((m) => parseQalamDate(m[1].replace(/(\d)(st|nd|rd|th)/, "$1").replace(/\bof\s+/i, ""))).filter((x): x is Ymd => !!x);
  if (dates.length === 0) return null;
  const date = kind === "RESCHEDULED" ? dates[dates.length - 1] : dates[0];
  const times = [...text.replace(DATE_IN_TEXT, " ").matchAll(TIME_IN_TEXT)].map((m) => normTime(m[1])).filter((x): x is string => !!x);
  const start = kind === "RESCHEDULED" && times.length > 2 ? times[times.length - 2] : (times[0] ?? null);
  const end = kind === "RESCHEDULED" && times.length > 2 ? times[times.length - 1] : (times[1] ?? null);
  const room = /\b(?:in|venue:?|room:?)\s+((?:room\s+)?[A-Z][A-Za-z]*[- ]?\d{1,3}[A-Z]?)\b/.exec(text)?.[1] ?? null;
  return { kind, date, start, end: end && start && end > start ? end : null, room };
}
