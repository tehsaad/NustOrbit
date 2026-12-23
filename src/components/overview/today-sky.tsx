"use client";

import Link from "next/link";
import { useId, useSyncExternalStore } from "react";
import { cn } from "@/lib/utils";

export type SkyItem = {
  id: string;
  kind: "class" | "deadline" | "event" | "reminder" | "exam";
  title: string;
  /** ISO timestamps, so the item can cross the server/client boundary. */
  at: string;
  end?: string;
  href: string;
  cancelled?: boolean;
  color?: string | null;
  colorKey?: string;
  colorIndex?: number;
  room?: string | null;
};

const PLANETS = ["var(--planet-1)", "var(--planet-2)", "var(--planet-3)", "var(--planet-4)", "var(--planet-5)"];
const HEX = /^#[0-9a-f]{3,8}$/i;

/** A course keeps the same planet colour every day: its own colour if it has one, else its place in the course list (or a hash of its id). */
export function planetColor(color?: string | null, key = "", index?: number): string {
  if (color && HEX.test(color)) return color;
  if (index != null) return PLANETS[index % PLANETS.length];
  let h = 0;
  for (const ch of key) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PLANETS[h % PLANETS.length];
}

const clamp01 = (t: number) => Math.min(1, Math.max(0, t));

function hourOf(d: Date, tz: string) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hour12: false })
      .formatToParts(d)
      .map((x) => [x.type, x.value]),
  );
  return (Number(p.hour) % 24) + Number(p.minute) / 60;
}

const fmtTime = (d: Date, tz: string) => new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hour12: false }).format(d);

function subscribeMinute(onChange: () => void) {
  const id = setInterval(onChange, 20_000);
  return () => clearInterval(id);
}

/** The current minute; the server's minute during SSR and hydration so both render the same sky. */
function useMinute(serverNow: number) {
  const minute = useSyncExternalStore(
    subscribeMinute,
    () => Math.floor(Date.now() / 60_000),
    () => Math.floor(serverNow / 60_000),
  );
  return new Date(minute * 60_000);
}

function greeting(hour: number) {
  if (hour < 5) return "Up late";
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

const plainTitle = (t: string) => t.replace(/^Due:\s*/, "");

export type NextDue = { title: string; at: string } | null;

const ymd = (d: Date, tz: string) => new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);

/**
 * One plain sentence about the next unsubmitted deadline. Deliberately not about
 * classes: Orbit doesn't tell students where they should be right now.
 */
export function skyHeadline(next: NextDue, now: Date, tz: string): string {
  if (!next) return "Nothing due in the next 7 days.";
  const due = new Date(next.at);
  const title = plainTitle(next.title);
  const today = ymd(now, tz);
  const tomorrow = ymd(new Date(now.getTime() + 86400_000), tz);
  const day = ymd(due, tz);
  if (day === today) return `${title} is due today at ${fmtTime(due, tz)}.`;
  if (day === tomorrow) return `${title} is due tomorrow at ${fmtTime(due, tz)}.`;
  const date = new Intl.DateTimeFormat("en-GB", { timeZone: tz, weekday: "long", day: "numeric", month: "long" }).format(due);
  return `${title} is due on ${date}.`;
}

function Swatch({ item }: { item: SkyItem }) {
  if (item.kind === "deadline") return <span aria-hidden="true" className="size-2.5 shrink-0 rotate-45 bg-primary" />;
  const color =
    item.kind === "class" ? planetColor(item.color, item.colorKey, item.colorIndex) : item.kind === "exam" ? "var(--warning)" : item.kind === "event" ? "var(--chart-2)" : "var(--muted-foreground)";
  return <span aria-hidden="true" className={cn("shrink-0 rounded-[3px]", item.kind === "class" ? "size-3" : "size-2")} style={{ background: color }} />;
}

/** The class happening now (with how much is left), else the next one today: a forest "ticket". */
function NowCard({ items, now, tz }: { items: SkyItem[]; now: Date; tz: string }) {
  const t = now.getTime();
  const classes = items.filter((i) => i.kind === "class" && !i.cancelled);
  const current = classes.find((i) => new Date(i.at).getTime() <= t && i.end && new Date(i.end).getTime() > t);
  const next = current ? null : classes.filter((i) => new Date(i.at).getTime() > t).sort((a, b) => a.at.localeCompare(b.at))[0];
  const it = current ?? next;
  if (!it) {
    return (
      <div className="ticket flex min-h-40 flex-col justify-end rounded-2xl border-2 border-dashed border-foreground/20 p-5">
        <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-muted-foreground">Rest of today</p>
        <p className="font-display mt-1 text-2xl italic">No more classes.</p>
      </div>
    );
  }
  const startT = new Date(it.at).getTime();
  const endT = it.end ? new Date(it.end).getTime() : startT;
  const left = Math.max(1, Math.round((endT - t) / 60000));
  const pct = current && endT > startT ? Math.min(100, ((t - startT) / (endT - startT)) * 100) : 0;
  return (
    <Link
      href={it.href}
      className="ticket group relative block overflow-hidden rounded-2xl bg-forest p-5 text-forest-ink transition-transform duration-300 hover:-rotate-1 hover:scale-[1.015]"
    >
      <p className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.14em] text-marigold" suppressHydrationWarning>
        {current ? <span className="now-pulse size-2 rounded-full bg-marigold" aria-hidden="true" /> : null}
        {current ? `Now · ${left} min left` : `Next · ${fmtTime(new Date(it.at), tz)}`}
      </p>
      <p className="font-display mt-2 text-2xl font-semibold leading-tight sm:text-3xl">{it.title}</p>
      <div className="mt-4 flex items-center justify-between gap-3 border-t border-dashed border-forest-ink/30 pt-3 text-sm text-forest-ink/80">
        <span>{it.room ?? "Room not listed"}</span>
        <span className="tabular-nums" suppressHydrationWarning>
          {fmtTime(new Date(it.at), tz)}
          {it.end ? `–${fmtTime(new Date(it.end), tz)}` : ""}
        </span>
      </div>
      {current ? (
        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-forest-ink/20" aria-hidden="true">
          <div className="h-full rounded-full bg-marigold transition-[width] duration-700" style={{ width: `${pct}%` }} />
        </div>
      ) : null}
    </Link>
  );
}

/**
 * Overview's header, set like the top of a planner page: the date, a big
 * greeting, the one deadline that matters, a "ticket" for the class on now,
 * and today laid out on a ruled ribbon with a tomato line at the current time.
 */
export function TodaySky({
  items,
  nextDue,
  tz,
  serverNow,
  firstName,
  footer,
}: {
  items: SkyItem[];
  nextDue: NextDue;
  tz: string;
  serverNow: number;
  firstName: string;
  footer?: React.ReactNode;
}) {
  const now = useMinute(serverNow);
  const uid = useId().replace(/:/g, "");

  // The ribbon always covers 08:00–18:00 and stretches to fit anything earlier or later.
  const placed = items.map((it) => {
    const a = hourOf(new Date(it.at), tz);
    const b = it.end ? hourOf(new Date(it.end), tz) : a;
    return { it, a, b: b < a ? 24 : b };
  });
  const start = Math.max(0, Math.min(8, ...placed.map((p) => Math.floor(p.a))));
  const end = Math.min(24, Math.max(18, ...placed.map((p) => Math.ceil(p.b))));
  const pos = (h: number) => clamp01((h - start) / (end - start)) * 100;
  const nowH = hourOf(now, tz);
  const nowPct = pos(nowH);
  const nowVisible = nowH >= start && nowH <= end;
  const hours: number[] = [];
  for (let h = start; h <= end; h++) hours.push(h);

  const dateLabel = new Intl.DateTimeFormat("en-GB", { timeZone: tz, weekday: "long", day: "numeric", month: "long" }).format(now);
  const headline = skyHeadline(nextDue && new Date(nextDue.at) > now ? nextDue : null, now, tz);
  const blocks = placed.filter((p) => p.it.kind === "class" || p.it.kind === "exam" || p.it.kind === "event");
  const pins = placed.filter((p) => !blocks.includes(p));

  return (
    <section aria-labelledby={`${uid}-h`} className="today-hero">
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] lg:items-end">
        <div className="min-w-0">
          <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-muted-foreground" suppressHydrationWarning>
            {dateLabel} · {fmtTime(now, tz)}
          </p>
          <h1 id={`${uid}-h`} className="font-display-tight mt-3 text-5xl font-semibold leading-[0.92] sm:text-7xl">
            {greeting(Math.floor(nowH))}, <em className="font-normal text-primary">{firstName}.</em>
          </h1>
          <p className="mt-5 max-w-xl border-l-4 border-marigold pl-4 text-lg leading-snug sm:text-xl" aria-live="polite">
            {headline}
          </p>
        </div>
        <NowCard items={items} now={now} tz={tz} />
      </div>

      <div
        className="no-scrollbar mt-10 overflow-x-auto"
        role="img"
        aria-label={`Today from ${String(start).padStart(2, "0")}:00 to ${String(end % 24).padStart(2, "0")}:00, ${items.length} ${items.length === 1 ? "item" : "items"}. Now ${fmtTime(now, tz)}.`}
      >
        <div className="relative min-w-[640px] pb-1 pt-7">
          {/* Hour rule */}
          <div className="relative h-20 border-y-2 border-foreground">
            <div className="ribbon-past absolute inset-y-0 left-0" style={{ width: `${nowVisible ? nowPct : nowH > end ? 100 : 0}%` }} />
            {hours.map((h) => (
              <div key={h} className="absolute inset-y-0 border-l border-dashed border-foreground/20" style={{ left: `${pos(h)}%` }}>
                <span className="absolute -top-6 -translate-x-1/2 font-mono text-[10px] text-muted-foreground tabular-nums">{String(h % 24).padStart(2, "0")}</span>
              </div>
            ))}
            {blocks.map(({ it, a, b }, i) => {
              const left = pos(a);
              const width = Math.max(2.2, pos(b === a ? a + 0.5 : b) - left);
              const color = it.kind === "class" ? planetColor(it.color, it.colorKey, it.colorIndex) : it.kind === "exam" ? "var(--warning)" : "var(--chart-2)";
              return (
                <Link
                  key={it.id}
                  href={it.href}
                  title={`${fmtTime(new Date(it.at), tz)} ${it.title}`}
                  className={cn("ribbon-block absolute inset-y-2 flex flex-col justify-center overflow-hidden rounded-lg px-2 text-[11px] leading-tight text-white", it.cancelled && "opacity-40 line-through")}
                  style={{ left: `${left}%`, width: `${width}%`, background: color, animationDelay: `${150 + i * 70}ms` }}
                >
                  <span className="truncate font-semibold">{it.title}</span>
                  {it.room ? <span className="truncate opacity-85">{it.room}</span> : null}
                </Link>
              );
            })}
            {pins.map(({ it, a }) => (
              <Link key={it.id} href={it.href} title={`${fmtTime(new Date(it.at), tz)} ${plainTitle(it.title)}`} className="absolute -bottom-2 -translate-x-1/2" style={{ left: `${pos(a)}%` }}>
                <span className="block size-3.5 rotate-45 border-2 border-background bg-primary" />
              </Link>
            ))}
            {nowVisible ? (
              <div className="pointer-events-none absolute -inset-y-3 w-0.5 bg-primary" style={{ left: `${nowPct}%` }} aria-hidden="true">
                <span className="absolute -top-1 left-1/2 size-2.5 -translate-x-1/2 rounded-full bg-primary" />
              </div>
            ) : null}
          </div>
        </div>
      </div>

      {items.length ? (
        <ol className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-sm">
          {items.map((it) => {
            const past = (it.end ? new Date(it.end) : new Date(it.at)) < now;
            return (
              <li key={it.id}>
                <Link href={it.href} className={cn("flex items-center gap-2 py-0.5 decoration-primary underline-offset-4 hover:underline", past && "text-muted-foreground")}>
                  <Swatch item={it} />
                  <span className="font-mono text-xs tabular-nums text-muted-foreground">{fmtTime(new Date(it.at), tz)}</span>
                  <span className={cn(it.cancelled && "line-through")}>{it.kind === "class" ? it.title : plainTitle(it.title)}</span>
                </Link>
              </li>
            );
          })}
        </ol>
      ) : (
        <p className="font-display mt-4 text-[15px] italic text-muted-foreground">Nothing on your timetable today.</p>
      )}
      {footer ? <div className="mt-8">{footer}</div> : null}
    </section>
  );
}
