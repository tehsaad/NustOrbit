/*
 * Orbit LMS Sync background script. Holds the pairing token, decides when a
 * sync is due, and sends what the LMS tab collected to Orbit. Chrome runs it as
 * a service worker, Firefox as an event page.
 */
if (typeof importScripts === "function") importScripts("config.js");

const ext = globalThis.browser || globalThis.chrome;
const CFG = globalThis.ORBIT_CONFIG;
const LOCK_MS = 4 * 60 * 1000;

const get = (keys) => ext.storage.local.get(keys);
const set = (values) => ext.storage.local.set(values);

async function orbitFetch(path, init = {}) {
  const { token } = await get("token");
  if (!token) throw new Error("not_paired");
  const res = await fetch(CFG.orbitUrl + path, { ...init, headers: { ...(init.headers || {}), Authorization: `Bearer ${token}` } });
  const body = await res.json().catch(() => ({}));
  if (res.status === 401) {
    await ext.storage.local.remove(["token", "account"]);
    throw new Error("This extension isn't paired with Orbit any more. Pair it again.");
  }
  if (!res.ok) throw new Error(body.error || `Orbit returned HTTP ${res.status}`);
  return body;
}

async function pair(token) {
  if (!/^orbx_[A-Za-z0-9_-]{20,100}$/.test(token || "")) return { ok: false, error: "That isn't an Orbit pairing code." };
  await set({ token });
  try {
    const status = await orbitFetch("/api/extension/status");
    // A fresh pairing syncs on the next LMS page load.
    await set({ account: status.name || "your Orbit account", manualRequested: true, lockUntil: 0 });
    return { ok: true, account: status.name };
  } catch (e) {
    await ext.storage.local.remove("token");
    return { ok: false, error: e.message };
  }
}

async function shouldSync() {
  const s = await get(["token", "lastAttemptAt", "manualRequested", "lockUntil"]);
  if (!s.token) return { sync: false };
  const now = Date.now();
  if ((s.lockUntil || 0) > now) return { sync: false };
  const due = !s.lastAttemptAt || now - s.lastAttemptAt > CFG.autoSyncHours * 3600 * 1000;
  if (!s.manualRequested && !due) return { sync: false };
  // One tab at a time: the first LMS tab that asks takes the sync.
  await set({ lockUntil: now + LOCK_MS, lastAttemptAt: now, manualRequested: false });
  return { sync: true, manual: Boolean(s.manualRequested) };
}

async function sendPayload(payload, warnings, found, log) {
  const lines = Array.isArray(log) ? log.slice(0, 200) : [];
  try {
    const r = await orbitFetch("/api/extension/sync", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
    lines.push(`orbit: ${r.status || "ok"}, ${r.created} new, ${r.updated} updated, ${r.otherSections || 0} for other sections left out`);
    const result = { ok: true, at: Date.now(), created: r.created, updated: r.updated, otherSections: r.otherSections || 0, found, warnings: [...(warnings || []), ...(r.warnings || [])] };
    await set({ lastResult: result, lastLog: lines, lockUntil: 0 });
    tellOrbit();
    return result;
  } catch (e) {
    lines.push(`orbit: ${e.message}`);
    const result = { ok: false, at: Date.now(), found, error: e.message === "not_paired" ? "Pair the extension with Orbit first." : e.message };
    await set({ lastResult: result, lastLog: lines, lockUntil: 0 });
    return result;
  }
}

/* `background`: asked from Orbit's automatic "Sync now", so a new LMS tab opens without taking focus.
   Orbit's "Sync LMS" button asks for a tab the student sees (focusing one that's already open). */
async function syncNow(background = false) {
  const s = await get("token");
  if (!s.token) return { ok: false, error: "Pair the extension with Orbit first." };
  await set({ manualRequested: true, lockUntil: 0 });
  const tabs = await ext.tabs.query({ url: CFG.lmsUrl + "/*" });
  for (const tab of tabs) {
    try {
      await set({ manualRequested: false, lockUntil: Date.now() + LOCK_MS, lastAttemptAt: Date.now() });
      if (!background) {
        ext.tabs.update(tab.id, { active: true }).catch(() => {});
        if (tab.windowId != null) ext.windows.update(tab.windowId, { focused: true }).catch(() => {});
      }
      return await ext.tabs.sendMessage(tab.id, { type: "lms:sync-now" });
    } catch {
      // The tab predates the extension or is still loading; try the next one.
      await set({ manualRequested: true, lockUntil: 0 });
    }
  }
  // No LMS tab: open one. If the student is signed in it syncs as it loads.
  await ext.tabs.create({ url: CFG.lmsUrl + "/my/", active: !background });
  return { ok: true, opened: true };
}

/** Lets open Orbit tabs know new LMS data arrived, so they refresh. */
async function tellOrbit() {
  try {
    const tabs = await ext.tabs.query({ url: CFG.orbitUrl + "/*" });
    for (const tab of tabs) ext.tabs.sendMessage(tab.id, { type: "orbit:synced" }).catch(() => {});
  } catch {
    /* no Orbit tab open */
  }
}

ext.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  const fromLms = sender.url && sender.url.startsWith(CFG.lmsUrl + "/");
  const fromOrbit = sender.url && sender.url.startsWith(CFG.orbitUrl + "/");
  // Extension pages (the popup) have an extension URL; content scripts carry the page URL.
  const fromPopup = sender.id === ext.runtime.id && Boolean(sender.url) && sender.url.startsWith(ext.runtime.getURL(""));
  let work = null;
  switch (msg && msg.type) {
    case "lms:should-sync":
      if (fromLms) work = shouldSync();
      break;
    case "lms:payload":
      if (fromLms) work = sendPayload(msg.payload, msg.warnings, msg.found, msg.log);
      break;
    case "lms:failed":
      if (fromLms) work = set({ lastResult: { ok: false, at: Date.now(), error: msg.error }, lastLog: Array.isArray(msg.log) ? msg.log.slice(0, 200) : [], lockUntil: 0 }).then(() => ({ ok: true }));
      break;
    case "orbit:sync":
      // Orbit's "Sync now" button (pair-content.js forwards it).
      if (fromOrbit) work = syncNow(!msg.foreground);
      break;
    case "orbit:pair":
      // Only Orbit's own pairing page can hand over a token.
      if (fromOrbit) work = pair(msg.token);
      break;
    case "popup:state":
      if (fromPopup) work = get(["token", "account", "lastResult", "lastLog", "lastAttemptAt"]).then((s) => ({ paired: Boolean(s.token), account: s.account, lastResult: s.lastResult, lastLog: s.lastLog || [], version: ext.runtime.getManifest().version, orbitUrl: CFG.orbitUrl, lmsUrl: CFG.lmsUrl }));
      break;
    case "popup:sync":
      if (fromPopup) work = syncNow();
      break;
    case "popup:paste":
      if (fromPopup) work = pair(String(msg.token || "").trim());
      break;
    case "popup:unpair":
      if (fromPopup) work = ext.storage.local.clear().then(() => ({ ok: true }));
      break;
  }
  if (!work) return false;
  work.then(sendResponse, (e) => sendResponse({ ok: false, error: String(e && e.message) }));
  return true;
});
