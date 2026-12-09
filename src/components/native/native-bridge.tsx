"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { isNativeApp, nativePlugin, notificationId } from "@/lib/native";

type Item = { key: string; kind: string; title: string; body: string; at: string; url: string };

const STORE = "orbit.native.scheduled";
const SHOWN_UPDATES = "orbit.native.shownUpdates";
/** "on" once this phone is registered for Firebase push: updates then arrive in the background. */
const FCM_KEY = "orbit.native.fcm";

/**
 * Inside the Android app: keeps the phone's local notifications in step with
 * Orbit (new marks and assignments, 2-day due alerts, the student's own reminders), opens the right page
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
        const shown: string[] = JSON.parse(localStorage.getItem(SHOWN_UPDATES) ?? "[]");
        const fcm = localStorage.getItem(FCM_KEY) === "on";
        // With Firebase, updates are pushed by the server even while the app is closed, so don't repeat them locally.
        const wanted = items.filter((i) => !(i.kind === "update" && (fcm || shown.includes(i.key))));
        const newUpdates = wanted.filter((i) => i.kind === "update").map((i) => i.key);
        const previous: number[] = JSON.parse(localStorage.getItem(STORE) ?? "[]");
        if (previous.length) await LN.cancel({ notifications: previous.map((id) => ({ id })) });
        const notifications = wanted.map((i) => ({
          id: notificationId(i.key),
          title: i.title,
          body: i.body,
          schedule: { at: new Date(i.at), allowWhileIdle: true },
          // Inexact is fine for these, and asking for exact alarms opens Android's "Alarms & reminders" settings.
          isExactNotification: false,
          channelId: i.kind === "update" ? "orbit-updates" : "orbit-reminders",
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

    /** Background notifications via Firebase, when the APK was built with a google-services.json. */
    async function registerFirebasePush() {
      const PN = nativePlugin("PushNotifications");
      const Device = nativePlugin("OrbitDevice");
      if (!PN || !Device) return;
      try {
        const { configured } = (await Device.firebaseConfigured()) as { configured?: boolean };
        if (!configured) {
          localStorage.removeItem(FCM_KEY);
          return;
        }
        let perm = (await PN.checkPermissions()) as { receive?: string };
        if (perm.receive !== "granted") perm = (await PN.requestPermissions()) as { receive?: string };
        if (perm.receive !== "granted") return;
        const reg = await PN.addListener?.("registration", async (data) => {
          const token = (data as { value?: string }).value;
          if (!token) return;
          const r = await fetch("/api/push/fcm", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token }) }).catch(() => null);
          const body = r?.ok ? ((await r.json().catch(() => ({}))) as { delivering?: boolean }) : null;
          if (body?.delivering) localStorage.setItem(FCM_KEY, "on");
          else localStorage.removeItem(FCM_KEY);
        });
        if (reg) listeners.push(reg);
        // Arrives while Orbit is open: Android doesn't display it, so show it ourselves.
        const received = await PN.addListener?.("pushNotificationReceived", (data) => {
          const n = data as { id?: string; title?: string; body?: string; data?: { url?: string } };
          void LN?.schedule({ notifications: [{ id: notificationId(`push:${n.id ?? n.title ?? ""}:${Date.now()}`), title: n.title ?? "Orbit", body: n.body ?? "", channelId: "orbit-updates", isExactNotification: false, extra: { url: n.data?.url ?? "/" } }] });
        });
        if (received) listeners.push(received);
        const tapped = await PN.addListener?.("pushNotificationActionPerformed", (data) => {
          const url = (data as { notification?: { data?: { url?: string } } }).notification?.data?.url;
          if (url && url.startsWith("/")) router.push(url);
        });
        if (tapped) listeners.push(tapped);
        await PN.register();
      } catch {
        // Firebase unavailable on this phone (e.g. no Google Play services): on-open notifications still work.
      }
    }

    (async () => {
      if (LN) {
        await LN.createChannel?.({ id: "orbit-reminders", name: "Due in 2 days & your reminders", importance: 5, visibility: 1 }).catch(() => {});
        await LN.createChannel?.({ id: "orbit-updates", name: "New marks & assignments", importance: 5, visibility: 1 }).catch(() => {});
        // Orbit no longer sends class alerts; remove the old channel from phones that had it.
        await LN.deleteChannel?.({ id: "orbit-classes" }).catch(() => {});
        const l = await LN.addListener?.("localNotificationActionPerformed", (data) => {
          const url = (data as { notification?: { extra?: { url?: string } } }).notification?.extra?.url;
          if (url && url.startsWith("/")) router.push(url);
        });
        if (l) listeners.push(l);
      }
      await registerFirebasePush();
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
