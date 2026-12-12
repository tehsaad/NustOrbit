import { BookMarked, CalendarClock, Megaphone, Scale } from "lucide-react";
import { SectionCard } from "@/components/section-card";
import { fmtDate, fmtDateTime } from "@/lib/format";

type Weightage = { id: string; component: string; type: string; weightPct: number | null; rangeMinPct: number | null; rangeMaxPct: number | null; consideration: string | null; considerTop: number | null };
type Outline = { component: string; books?: { kind: string; title: string; authors: string | null; edition: string | null; year: string | null }[]; clos?: { code: string; description: string | null; domain: string | null }[]; weeks?: { week: string; contents: string | null }[] }[];
type Dated = { id: string; title: string; kind: string; startsAt: Date; allDay: boolean };
type Notice = { id: string; title: string; body: string | null; postedAt: Date | null; attachmentUrl: string | null };

const n = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1));

/** What Qalam publishes about a course besides marks: official weightages, quiz/exam dates, announcements and the outline. */
export function CourseQalam({ weightages, outline, dates, notices, tz }: { weightages: Weightage[]; outline: unknown; dates: Dated[]; notices: Notice[]; tz: string }) {
  const comps = [...new Set(weightages.map((w) => w.component))];
  const o = (Array.isArray(outline) ? outline : []) as Outline;
  const books = o.flatMap((x) => (x.books ?? []).map((b) => ({ ...b, component: x.component })));
  const clos = o.flatMap((x) => (x.clos ?? []).map((c) => ({ ...c, component: x.component })));
  if (!weightages.length && !dates.length && !notices.length && !books.length && !clos.length) return null;
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {weightages.length ? (
        <SectionCard title="Official weightages" icon={Scale}>
          <p className="mb-2 text-xs text-muted-foreground">From the course outline on Qalam. The allowed range is what the teacher may set the weight within.</p>
          {comps.map((comp) => {
            const rows = weightages.filter((w) => w.component === comp);
            const total = rows.reduce((s, w) => s + (w.weightPct ?? 0), 0);
            return (
              <div key={comp} className="mb-3 last:mb-0">
                {comps.length > 1 ? <p className="text-xs font-semibold text-muted-foreground">{comp}</p> : null}
                <ul className="divide-y text-sm">
                  {rows.map((w) => (
                    <li key={w.id} className="flex items-center gap-2 py-1.5">
                      <span className="min-w-0 flex-1 truncate">
                        {w.type}
                        {w.considerTop ? <span className="text-muted-foreground"> · best {w.considerTop} count</span> : null}
                      </span>
                      {w.rangeMinPct != null && w.rangeMaxPct != null ? (
                        <span className="text-xs text-muted-foreground tabular-nums">
                          {n(w.rangeMinPct)}–{n(w.rangeMaxPct)}%
                        </span>
                      ) : null}
                      <span className="w-14 text-right font-medium tabular-nums">{w.weightPct != null ? `${n(w.weightPct)}%` : "—"}</span>
                    </li>
                  ))}
                </ul>
                <p className="mt-1 text-right text-xs text-muted-foreground tabular-nums">Total {n(total)}%</p>
              </div>
            );
          })}
        </SectionCard>
      ) : null}

      {dates.length ? (
        <SectionCard title="Quiz and exam dates on Qalam" icon={CalendarClock}>
          <ul className="space-y-1.5 text-sm">
            {dates.map((d) => (
              <li key={d.id} className="flex items-center gap-2">
                <span className={d.kind === "EXAM" ? "text-xs font-medium text-warning" : "text-xs font-medium text-primary"}>{d.kind === "EXAM" ? "exam" : "quiz"}</span>
                <span className="min-w-0 flex-1 truncate">{d.title}</span>
                <span className="text-xs text-muted-foreground">{d.allDay ? fmtDate(d.startsAt, tz) : fmtDateTime(d.startsAt, tz)}</span>
              </li>
            ))}
          </ul>
        </SectionCard>
      ) : null}

      {notices.length ? (
        <SectionCard title="Announcements" icon={Megaphone} href="/notices">
          <ul className="space-y-2 text-sm">
            {notices.map((a) => (
              <li key={a.id}>
                <p className="font-medium">{a.title}</p>
                {a.body ? <p className="line-clamp-3 whitespace-pre-line text-muted-foreground">{a.body}</p> : null}
                <p className="text-xs text-muted-foreground">
                  {a.postedAt ? fmtDate(a.postedAt, tz, { day: "numeric", month: "short", year: "numeric" }) : null}
                  {a.attachmentUrl ? (
                    <>
                      {" · "}
                      <a href={a.attachmentUrl} target="_blank" rel="noreferrer noopener" className="underline">
                        Attachment on Qalam
                      </a>
                    </>
                  ) : null}
                </p>
              </li>
            ))}
          </ul>
        </SectionCard>
      ) : null}

      {books.length || clos.length ? (
        <SectionCard title="Course outline" icon={BookMarked}>
          {books.length ? (
            <ul className="mb-3 space-y-1 text-sm">
              {books.map((b, i) => (
                <li key={i}>
                  <span className="font-medium">{b.title}</span>
                  <span className="text-muted-foreground">
                    {[b.authors, b.edition && `${b.edition} ed.`, b.year].filter(Boolean).length ? ` · ${[b.authors, b.edition && `${b.edition} ed.`, b.year].filter(Boolean).join(", ")}` : ""}
                    {b.kind === "REFERENCE" ? " · reference" : " · textbook"}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
          {clos.length ? (
            <details className="text-sm">
              <summary className="cursor-pointer text-muted-foreground">{clos.length} learning outcomes (CLOs)</summary>
              <ul className="mt-2 space-y-1">
                {clos.map((c, i) => (
                  <li key={i}>
                    <span className="font-medium">{c.code}</span> {c.description}
                    {c.domain ? <span className="text-muted-foreground"> ({c.domain})</span> : null}
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </SectionCard>
      ) : null}
    </div>
  );
}
