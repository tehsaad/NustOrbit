"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Bell, BookOpen, CalendarClock, ClipboardList, GraduationCap, Megaphone, PenLine, Receipt, Users } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import type { BellItem } from "@/domain/notifications";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { useRouter } from "next/navigation";
import { ORBIT_SYNCED } from "@/components/sync/sync-provider";

const SEEN_KEY = "orbit-bell-seen-v1";
const POLL_MS = 5 * 60_000;
/** Items already shown as a pop-up on this device, so each pops up once. */
const POPPED_KEY = "orbit-bell-popped-v1";
const MAX_POPUPS = 3;

function readPopped(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(POPPED_KEY) ?? "[]") as string[]);
  } catch {
    return new Set();
  }
}

function writePopped(keys: string[]) {
  try {
    localStorage.setItem(POPPED_KEY, JSON.stringify(keys.slice(-400)));
  } catch {
    /* blocked storage: pop-ups may repeat */
  }
}

const ICON: Record<BellItem["kind"], typeof Bell> = {
  mark: PenLine,
  grade: GraduationCap,
  assignment: ClipboardList,
  notice: Megaphone,
  class: CalendarClock,
  invoice: Receipt,
  post: Users,
  deadline: ClipboardList,
  exam: GraduationCap,
  update: BookOpen,
};

function readSeen(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(SEEN_KEY) ?? "[]") as string[]);
  } catch {
    return new Set();
  }
}

function writeSeen(keys: string[]) {
  try {
    localStorage.setItem(SEEN_KEY, JSON.stringify(keys.slice(-300)));
  } catch {
    /* storage full or blocked: alerts just show as unread again */
  }
}

function ago(iso: string, now: number): string {
  const mins = Math.round((now - new Date(iso).getTime()) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  if (mins < 1440) return `${Math.floor(mins / 60)}h ago`;
  return `${Math.floor(mins / 1440)}d ago`;
}

function when(iso: string, tz: string): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: tz, weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso));
}

/**
 * The bell at the top right: new marks, notices and other updates from syncs,
 * plus deadlines due within a day and quizzes or exams within three days. The
 * red count clears when the list is opened, like YouTube's.
 */
export function NotificationBell({ className }: { className?: string }) {
  const [items, setItems] = useState<BellItem[]>([]);
  const [tz, setTz] = useState("Asia/Karachi");
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const router = useRouter();

  /** New unread items pop up (bottom corner) once each, while Orbit is in view. */
  const popUp = useCallback(
    (list: BellItem[]) => {
      if (document.visibilityState !== "visible") return; // shown when the tab is next in view
      const popped = readPopped();
      const fresh = list.filter((i) => !i.seen && !popped.has(i.key));
      if (!fresh.length) return;
      for (const i of fresh.slice(0, MAX_POPUPS)) {
        toast(i.title, { description: i.detail ?? undefined, duration: 8000, action: { label: "Open", onClick: () => router.push(i.url) } });
      }
      if (fresh.length > MAX_POPUPS) toast(`${fresh.length - MAX_POPUPS} more in your notifications`, { duration: 8000 });
      writePopped([...popped, ...fresh.map((i) => i.key)]);
    },
    [router],
  );

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/notifications", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as { tz: string; items: BellItem[] };
      const seen = readSeen();
      setTz(data.tz);
      const list = data.items.map((i) => (i.upcoming ? { ...i, seen: seen.has(i.key) } : i));
      setItems(list);
      popUp(list);
      setNow(Date.now());
      setLoaded(true);
    } catch {
      /* offline: keep what we have */
    }
  }, [popUp]);

  useEffect(() => {
    const first = window.setTimeout(() => void load(), 0);
    const onSynced = () => void load();
    const onVisible = () => {
      if (document.visibilityState === "visible") void load();
    };
    window.addEventListener(ORBIT_SYNCED, onSynced);
    document.addEventListener("visibilitychange", onVisible);
    const t = window.setInterval(() => void load(), POLL_MS);
    return () => {
      window.clearTimeout(first);
      window.removeEventListener(ORBIT_SYNCED, onSynced);
      document.removeEventListener("visibilitychange", onVisible);
      window.clearInterval(t);
    };
  }, [load]);

  const unread = items.filter((i) => !i.seen).length;

  const onOpenChange = (next: boolean) => {
    setOpen(next);
    if (!next) {
      // The dots stay while the list is open; once closed, everything shown counts as read.
      setItems((list) => list.map((i) => ({ ...i, seen: true })));
      return;
    }
    setNow(Date.now());
    if (unread === 0) return;
    const seen = readSeen();
    writeSeen([...seen, ...items.filter((i) => i.upcoming && !seen.has(i.key)).map((i) => i.key)]);
    if (items.some((i) => !i.upcoming && !i.seen)) void fetch("/api/notifications", { method: "POST" }).catch(() => {});
  };

  const upcoming = items.filter((i) => i.upcoming);
  const updates = items.filter((i) => !i.upcoming);

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon-lg" className={cn("relative rounded-full", className)} aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}>
          <Bell className="size-5" aria-hidden="true" />
          {unread > 0 && !open ? (
            <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-bold leading-none text-white tabular-nums ring-2 ring-background">
              {unread > 9 ? "9+" : unread}
            </span>
          ) : null}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" sideOffset={8} className="w-[min(24rem,calc(100vw-1.5rem))] gap-0 p-0">
        <div className="flex items-center justify-between border-b px-4 py-3">
          <p className="font-semibold">Notifications</p>
          <Link href="/dashboard" onClick={() => setOpen(false)} className="text-xs text-primary hover:underline">
            What&apos;s new
          </Link>
        </div>
        <div className="max-h-[min(70vh,32rem)] overflow-y-auto">
          {!loaded ? (
            <p className="px-4 py-6 text-center text-sm text-muted-foreground">Loading…</p>
          ) : items.length === 0 ? (
            <p className="px-4 py-6 text-center text-sm text-muted-foreground">No notifications yet. New marks, notices, deadlines and exams will show up here.</p>
          ) : (
            <>
              {upcoming.length ? <Group label="Coming up" items={upcoming} tz={tz} now={now} onPick={() => setOpen(false)} /> : null}
              {updates.length ? <Group label="Updates" items={updates} tz={tz} now={now} onPick={() => setOpen(false)} /> : null}
            </>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

function Group({ label, items, tz, now, onPick }: { label: string; items: BellItem[]; tz: string; now: number; onPick: () => void }) {
  return (
    <div className="py-1">
      <p className="px-4 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{label}</p>
      <ul>
        {items.map((i) => {
          const Icon = ICON[i.kind] ?? Bell;
          return (
            <li key={i.key}>
              <Link href={i.url} onClick={onPick} className={cn("flex gap-3 px-4 py-2.5 hover:bg-muted/60", !i.seen && "bg-primary/5")}>
                <span className={cn("mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full", i.upcoming ? "bg-warning/15 text-warning" : "bg-primary/10 text-primary")}>
                  <Icon className="size-4" aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium leading-snug break-words">{i.title}</span>
                  {i.detail ? <span className="block text-xs text-muted-foreground break-words">{i.detail}</span> : null}
                  <span className="block text-[11px] text-muted-foreground">{i.upcoming ? when(i.at, tz) : ago(i.at, now)}</span>
                </span>
                {!i.seen ? <span className="mt-2 size-2 shrink-0 rounded-full bg-primary" aria-label="Unread" /> : null}
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
