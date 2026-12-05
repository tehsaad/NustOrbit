"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { isNativeApp, nativePlugin, notificationId } from "@/lib/native";

type Item = { key: string; kind: string; title: string; body: string; at: string; url: string };

const STORE = "orbit.native.scheduled";
const SHOWN_UPDATES = "orbit.native.shownUpdates";
export const CLASS_ALERTS_KEY = "orbit.native.classAlerts";

/**
 * Inside the Android app: keeps the phone's local notifications in step with
 * Orbit (reminders, deadlines, exams, optionally classes), opens the right page
 * when a notification is tapped, and makes the hardware back button navigate
 * back instead of closing the app.
 */
export function NativeBridge() {
  const router = useRouter();

  useEffect(() => {
    if (!isNativeApp()) return;
    const LN = nativePlugin("LocalNotifications");
    const App = nativePlugin("App");
    const listeners: { remove: () => void }[] = [];
    let running = false;

    async function sync() {
      if (!LN || running) return;
      running = true;
      try {
        const perm = (await LN.checkPermissions()) as { display?: string };
        if (perm.display !== "granted") {
          const req = (await LN.requestPermissions()) as { display?: string };
          if (req.display !== "granted") return;
        }
        const res = await fetch("/api/native/schedule", { cache: "no-store" });
        if (!res.ok) return;
        const { items } = (await res.json()) as { items: Item[] };
        const classes = localStorage.getItem(CLASS_ALERTS_KEY) !== "off";
        const shown: string[] = JSON.parse(localStorage.getItem(SHOWN_UPDATES) ?? "[]");
        const wanted = items.filter((i) => (classes || i.kind !== "class") && !(i.kind === "update" && shown.includes(i.key)));
        const newUpdates = wanted.filter((i) => i.kind === "update").map((i) => i.key);
        const previous: number[] = JSON.parse(localStorage.getItem(STORE) ?? "[]");
        if (previous.length) await LN.cancel({ notifications: previous.map((id) => ({ id })) });
        const notifications = wanted.map((i) => ({
          id: notificationId(i.key),
          title: i.title,
          body: i.body,
          schedule: { at: new Date(i.at), allowWhileIdle: true },
          channelId: i.kind === "class" ? "orbit-classes" : i.kind === "update" ? "orbit-updates" : "orbit-reminders",
          extra: { url: i.url },
        }));
        if (notifications.length) await LN.schedule({ notifications });
        // Updates fire once; only future items are cancelled and rescheduled next time.
        localStorage.setItem(STORE, JSON.stringify(notifications.filter((_, k) => wanted[k].kind !== "update").map((n) => n.id)));
        if (newUpdates.length) localStorage.setItem(SHOWN_UPDATES, JSON.stringify([...shown, ...newUpdates].slice(-200)));
      } catch {
        // Best effort: the next app open or resume retries.
      } finally {
        running = false;
      }
    }

    (async () => {
      if (LN) {
        await LN.createChannel?.({ id: "orbit-reminders", name: "Reminders & deadlines", importance: 5, visibility: 1 }).catch(() => {});
        await LN.createChannel?.({ id: "orbit-classes", name: "Class alerts", importance: 4, visibility: 1 }).catch(() => {});
        await LN.createChannel?.({ id: "orbit-updates", name: "New marks & submission updates", importance: 5, visibility: 1 }).catch(() => {});
        const l = await LN.addListener?.("localNotificationActionPerformed", (data) => {
          const url = (data as { notification?: { extra?: { url?: string } } }).notification?.extra?.url;
          if (url && url.startsWith("/")) router.push(url);
        });
        if (l) listeners.push(l);
      }
      if (App) {
        const back = await App.addListener?.("backButton", (data) => {
          if ((data as { canGoBack?: boolean }).canGoBack) window.history.back();
          else void App.minimizeApp?.();
        });
        if (back) listeners.push(back);
        const resume = await App.addListener?.("resume", () => void sync());
        if (resume) listeners.push(resume);
      }
      await sync();
    })();
    window.addEventListener("orbit:native-resync", sync);
    return () => {
      listeners.forEach((l) => l.remove());
      window.removeEventListener("orbit:native-resync", sync);
    };
  }, [router]);

  return null;
}
