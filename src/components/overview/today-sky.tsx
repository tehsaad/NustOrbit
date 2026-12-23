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

// The sky, in SVG units: time runs left to right, the arc peaks at midday of the window.
const X0 = 40;
const X1 = 960;
const BASE = 250;
const PEAK = 46;
const clamp01 = (t: number) => Math.min(1, Math.max(0, t));
const px = (t: number) => X0 + (X1 - X0) * t;
const py = (t: number) => BASE - (BASE - PEAK) * Math.sin(Math.PI * clamp01(t));

function arcPath(t0: number, t1: number) {
  const n = Math.max(2, Math.ceil(Math.abs(t1 - t0) * 64));
  let d = "";
  for (let i = 0; i <= n; i++) {
    const t = t0 + ((t1 - t0) * i) / n;
    d += `${i ? "L" : "M"}${px(t).toFixed(1)} ${py(t).toFixed(1)}`;
  }
  return d;
}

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

function Star({ x, y, r }: { x: number; y: number; r: number }) {
  const k = r * 0.32;
  const d = `M${x} ${y - r} L${x + k} ${y - k} L${x + r} ${y} L${x + k} ${y + k} L${x} ${y + r} L${x - k} ${y + k} L${x - r} ${y} L${x - k} ${y - k} Z`;
  return <path d={d} fill="var(--highlight)" stroke="var(--marigold-ink)" strokeOpacity={0.55} strokeWidth={1.5} strokeLinejoin="round" />;
}

function Swatch({ item }: { item: SkyItem }) {
  if (item.kind === "deadline")
    return (
      <svg viewBox="-8 -8 16 16" className="size-3.5 shrink-0" aria-hidden="true">
        <Star x={0} y={0} r={7} />
      </svg>
    );
  const color =
    item.kind === "class" ? planetColor(item.color, item.colorKey, item.colorIndex) : item.kind === "exam" ? "var(--warning)" : item.kind === "event" ? "var(--chart-2)" : "var(--muted-foreground)";
  return <span aria-hidden="true" className={cn("shrink-0 rounded-full", item.kind === "class" ? "size-3" : "size-2")} style={{ background: color }} />;
}

/** The class happening now (with how much is left), else the next one today. */
function NowCard({ items, now, tz }: { items: SkyItem[]; now: Date; tz: string }) {
  const t = now.getTime();
  const classes = items.filter((i) => i.kind === "class" && !i.cancelled);
  const current = classes.find((i) => new Date(i.at).getTime() <= t && i.end && new Date(i.end).getTime() > t);
  const next = current ? null : classes.filter((i) => new Date(i.at).getTime() > t).sort((a, b) => a.at.localeCompare(b.at))[0];
  const it = current ?? next;
  if (!it) return null;
  const startT = new Date(it.at).getTime();
  const endT = it.end ? new Date(it.end).getTime() : startT;
  const left = Math.max(1, Math.round((endT - t) / 60000));
  const pct = current && endT > startT ? Math.min(100, ((t - startT) / (endT - startT)) * 100) : 0;
  return (
    <Link
      href={it.href}
      className="group mt-5 block max-w-md rounded-2xl bg-[linear-gradient(135deg,#6d4aff,#9f5bff)] p-4 text-white shadow-[0_18px_40px_-20px_#6d4aff] transition-transform duration-300 hover:-translate-y-0.5 hover:rotate-[-0.4deg]"
    >
      <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#c8f25a]" suppressHydrationWarning>
        {current ? `Now · ends in ${left} min` : `Next · ${fmtTime(new Date(it.at), tz)}`}
      </p>
      <p className="font-display mt-1 text-xl font-bold leading-tight sm:text-2xl">{it.title}</p>
      {it.room ? <p className="mt-0.5 text-sm text-white/80">{it.room}</p> : null}
      {current ? (
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-white/20" aria-hidden="true">
          <div className="h-full rounded-full bg-[#c8f25a] transition-[width] duration-700" style={{ width: `${pct}%` }} />
        </div>
      ) : null}
    </Link>
  );
}

/**
 * Overview's header: today drawn as a sky. Time runs along the arc; classes are
 * planets in their course colour, deadlines are stars, and the sun (or the
 * moon, at night) marks now. Below it, the same items as a plain list.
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

  // The window always covers 08:00–20:00 and stretches to fit anything earlier or later.
  const placed = items.map((it) => {
    const a = hourOf(new Date(it.at), tz);
    const b = it.end ? hourOf(new Date(it.end), tz) : a;
    return { it, a, b: b < a ? 24 : b };
  });
  const start = Math.max(0, Math.min(8, ...placed.map((p) => Math.floor(p.a) - 1)));
  const end = Math.min(24, Math.max(20, ...placed.map((p) => Math.ceil(p.b) + 1)));
  const tOf = (h: number) => (h - start) / (end - start);

  const nowH = hourOf(now, tz);
  const tNow = tOf(nowH);
  const belowHorizon = tNow < 0 || tNow > 1;
  const tc = clamp01(tNow);
  const nowX = px(tc);
  const nowY = belowHorizon ? BASE : py(tc);

  const step = end - start > 12 ? 3 : 2;
  const ticks: number[] = [];
  for (let h = Math.ceil(start / step) * step; h <= end; h += step) if (h > start && h < end) ticks.push(h);

  type Box = { x0: number; x1: number; y: number };
  const boxes: Box[] = [];
  const labels = placed.map(({ it, a }) => {
    const t = tOf(a);
    const x = px(t);
    const y = py(t);
    const text = (it.kind === "class" ? it.title : plainTitle(it.title)).slice(0, 22);
    const w = text.length * 9.2;
    const tries = it.kind === "deadline" ? [y - 28] : [y - 26, y + 40];
    for (const ly of tries) {
      const box = { x0: x - w / 2 - 8, x1: x + w / 2 + 8, y: ly };
      const hitsTick = ly > BASE - 4;
      if (!hitsTick && box.x0 > 0 && box.x1 < 1000 && !boxes.some((b) => b.x0 < box.x1 && box.x0 < b.x1 && Math.abs(b.y - ly) < 24)) {
        boxes.push(box);
        return { text, y: ly };
      }
    }
    return null;
  });

  const dateLabel = new Intl.DateTimeFormat("en-GB", { timeZone: tz, weekday: "long", day: "numeric", month: "long" }).format(now);
  const headline = skyHeadline(nextDue && new Date(nextDue.at) > now ? nextDue : null, now, tz);

  return (
    <section aria-labelledby={`${uid}-h`} className="sky-panel overflow-hidden rounded-3xl border px-5 pb-5 pt-6 sm:px-8 sm:pt-8">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-sm text-muted-foreground">{dateLabel}</p>
          <h1 id={`${uid}-h`} className="font-display-tight mt-1 text-4xl font-bold leading-none sm:text-6xl">
            {greeting(Math.floor(nowH))}, {firstName}.
          </h1>
          <p className="mt-3 max-w-2xl text-lg leading-snug text-foreground/85 sm:text-2xl" aria-live="polite">
            {headline}
          </p>
        </div>
        <p className="font-display shrink-0 text-xl font-semibold tabular-nums sm:text-3xl" suppressHydrationWarning>
          {fmtTime(now, tz)}
        </p>
      </div>
      <NowCard items={items} now={now} tz={tz} />

      <svg
        viewBox="0 0 1000 290"
        className="mt-2 h-auto w-full overflow-visible text-foreground"
        role="img"
        aria-label={`Today from ${String(start).padStart(2, "0")}:00 to ${String(end % 24).padStart(2, "0")}:00, ${items.length} ${items.length === 1 ? "item" : "items"}. Now ${fmtTime(now, tz)}.`}
      >
        <defs>
          <clipPath id={`${uid}-sky`}>
            <rect x="0" y="-40" width="1000" height={BASE + 40} />
          </clipPath>
          <mask id={`${uid}-moon`}>
            <rect x="-40" y="-40" width="80" height="80" fill="white" />
            <circle cx="8" cy="-7" r="15" fill="black" />
          </mask>
        </defs>

        {/* The whole day, faint and dotted; the part already lived, solid. */}
        <path d={arcPath(0, 1)} fill="none" stroke="currentColor" strokeOpacity={0.28} strokeWidth={2} strokeDasharray="1 9" strokeLinecap="round" />
        {tc > 0 ? <path d={arcPath(0, tc)} pathLength={1} className="sky-arc-progress" fill="none" stroke="var(--highlight)" strokeWidth={4} strokeLinecap="round" /> : null}

        <line x1="0" x2="1000" y1={BASE} y2={BASE} stroke="currentColor" strokeOpacity={0.22} strokeWidth={1.5} />
        {ticks.map((h) => (
          <g key={h}>
            <line x1={px(tOf(h))} x2={px(tOf(h))} y1={BASE} y2={BASE + 8} stroke="currentColor" strokeOpacity={0.35} strokeWidth={1.5} />
            <text x={px(tOf(h))} y={BASE + 36} textAnchor="middle" className="fill-muted-foreground text-[30px] tabular-nums sm:text-[17px]">
              {`${String(h % 24).padStart(2, "0")}:00`}
            </text>
          </g>
        ))}

        {placed.map(({ it, a, b }, i) => {
          const t0 = tOf(a);
          const t1 = tOf(b);
          const x = px(t0);
          const y = py(t0);
          const past = (it.end ? new Date(it.end) : new Date(it.at)) < now;
          const fade = it.cancelled ? 0.3 : past ? 0.5 : 1;
          const label = labels[i];
          return (
            <g key={it.id} opacity={fade}>
              <title>{`${fmtTime(new Date(it.at), tz)} ${it.title}`}</title>
              {it.kind === "class" && t1 > t0 ? (
                <path d={arcPath(t0, t1)} fill="none" stroke={planetColor(it.color, it.colorKey, it.colorIndex)} strokeWidth={7} strokeLinecap="round" strokeOpacity={0.55} />
              ) : null}
              <g className="sky-planet" style={{ animationDelay: `${300 + i * 80}ms` }}>
                {it.kind === "class" ? (
                  <circle cx={x} cy={y} r={13} fill={planetColor(it.color, it.colorKey, it.colorIndex)} stroke="var(--card)" strokeWidth={3} />
                ) : it.kind === "deadline" ? (
                  <Star x={x} y={y} r={15} />
                ) : it.kind === "exam" ? (
                  <>
                    <circle cx={x} cy={y} r={10} fill="var(--warning)" />
                    <ellipse cx={x} cy={y} rx={19} ry={5.5} transform={`rotate(-20 ${x} ${y})`} fill="none" stroke="var(--warning)" strokeWidth={2} />
                  </>
                ) : (
                  <circle cx={x} cy={y} r={it.kind === "event" ? 7 : 5} fill={it.kind === "event" ? "var(--chart-2)" : "var(--muted-foreground)"} />
                )}
              </g>
              {label ? (
                <text x={x} y={label.y} textAnchor="middle" stroke="var(--card)" strokeWidth={6} strokeOpacity={0.75} strokeLinejoin="round" paintOrder="stroke" className="hidden fill-current text-[17px] font-medium sm:block">
                  {label.text}
                </text>
              ) : null}
            </g>
          );
        })}

        {/* Now: the sun by day, the moon at night. Before the day starts or after it ends, it sits half below the horizon. */}
        <g className="sky-now" clipPath={`url(#${uid}-sky)`}>
          <g className="sky-sun">
            <circle cx={nowX} cy={nowY} r={30} fill="var(--highlight)" opacity={0.22} />
            <circle cx={nowX} cy={nowY} r={17} fill="var(--highlight)" />
          </g>
          <g className="sky-moon" transform={`translate(${nowX} ${nowY})`}>
            <circle r={28} fill="#d9cfff" opacity={0.12} />
            <circle r={17} fill="#d9cfff" mask={`url(#${uid}-moon)`} />
          </g>
        </g>
      </svg>

      {items.length ? (
        <ol className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-sm">
          {items.map((it) => {
            const past = (it.end ? new Date(it.end) : new Date(it.at)) < now;
            return (
              <li key={it.id}>
                <Link href={it.href} className={cn("flex items-center gap-2 rounded-full py-0.5 hover:underline", past && "text-muted-foreground")}>
                  <Swatch item={it} />
                  <span className="tabular-nums text-muted-foreground">{fmtTime(new Date(it.at), tz)}</span>
                  <span className={cn(it.cancelled && "line-through")}>{it.title}</span>
                </Link>
              </li>
            );
          })}
        </ol>
      ) : null}
      {footer ? <div className="mt-5 border-t border-foreground/10 pt-4">{footer}</div> : null}
    </section>
  );
}
