/*
 * Runs on Orbit. When the student clicks "Pair the extension" on
 * Integrations → Browser extension, Orbit puts a one-time pairing code in
 * #orbit-extension-token; this hands it to the extension so nothing needs copying.
 */
(function () {
  "use strict";
  const ext = globalThis.browser || globalThis.chrome;
  let last = null;
  const check = () => {
    const el = document.getElementById("orbit-extension-token");
    const token = el && el.getAttribute("data-token");
    if (!token || token === last) return;
    last = token;
    ext.runtime.sendMessage({ type: "orbit:pair", token }).then((r) => {
      if (r && r.ok) window.dispatchEvent(new CustomEvent("orbit-extension-paired"));
    });
  };
  // Tell Orbit the extension is here, so its "Sync now" can also sync the LMS.
  document.documentElement.setAttribute("data-orbit-extension", ext.runtime.getManifest().version);
  // detail.foreground: Orbit's "Sync LMS" button, which opens (or shows) the LMS tab.
  window.addEventListener("orbit-extension-sync", (e) => {
    const foreground = Boolean(e && e.detail && e.detail.foreground);
    ext.runtime.sendMessage({ type: "orbit:sync", foreground }).catch(() => {});
  });
  ext.runtime.onMessage.addListener((msg) => {
    if (msg && msg.type === "orbit:synced") window.dispatchEvent(new CustomEvent("orbit-extension-synced"));
  });
  // Orbit navigates without full page loads, so watch for the element to appear.
  new MutationObserver(check).observe(document.documentElement, { childList: true, subtree: true });
  check();
})();
