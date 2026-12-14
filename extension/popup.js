const ext = globalThis.browser || globalThis.chrome;
const $ = (id) => document.getElementById(id);
const send = (msg) => ext.runtime.sendMessage(msg);
let orbitUrl = "";
let lastLog = [];

function ago(ms) {
  const m = Math.round((Date.now() - ms) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 48 ? `${h} h ago` : `${Math.round(h / 24)} days ago`;
}

async function render() {
  const s = await send({ type: "popup:state" });
  orbitUrl = s.orbitUrl;
  $("unpaired").hidden = s.paired;
  $("paired").hidden = !s.paired;
  if (!s.paired) return;
  $("account").textContent = s.account || "Orbit";
  const r = s.lastResult;
  const f = r && r.found;
  const found = f ? ` Found ${f.courses} courses, ${f.assignments} assignments${f.materials != null ? `, ${f.materials} files and activities` : ""}${f.calendar ? " and your calendar" : ""}${f.seconds != null ? ` in ${f.seconds}s` : ""}.` : "";
  $("last").textContent = !r ? "Not synced yet. Open the LMS or click Sync now." : r.ok ? `Last sync ${ago(r.at)}: ${r.created} new, ${r.updated} updated.${found}${r.otherSections ? ` Left out ${r.otherSections} for other sections.` : ""}` : `Last try ${ago(r.at)} failed: ${r.error}`;
  lastLog = [`Orbit LMS Sync ${s.version}`, ...(s.lastLog || [])];
  const warnings = (r && r.ok && r.warnings) || [];
  $("warnings").hidden = warnings.length === 0;
  $("warnings").replaceChildren(...warnings.slice(0, 4).map((w) => Object.assign(document.createElement("li"), { textContent: w })));
}

$("open-pair").addEventListener("click", async () => {
  const s = await send({ type: "popup:state" });
  ext.tabs.create({ url: `${s.orbitUrl}/integrations/extension` });
  window.close();
});

$("paste").addEventListener("click", async () => {
  const r = await send({ type: "popup:paste", token: $("code").value });
  $("message").textContent = r.ok ? "" : r.error;
  render();
});

$("sync").addEventListener("click", async () => {
  $("sync").disabled = true;
  $("sync").textContent = "Syncing…";
  const r = await send({ type: "popup:sync" });
  $("sync").disabled = false;
  $("sync").textContent = "Sync now";
  $("message").textContent = r.ok ? (r.opened ? "Opened the LMS. If you're signed in, it syncs as it loads." : "") : r.error;
  render();
});

$("copy-log").addEventListener("click", async (e) => {
  e.preventDefault();
  await navigator.clipboard.writeText(lastLog.join("\n"));
  $("message").textContent = "";
  $("copy-log").textContent = "Copied";
});

$("open-orbit").addEventListener("click", (e) => {
  e.preventDefault();
  ext.tabs.create({ url: `${orbitUrl}/dashboard` });
});

$("unpair").addEventListener("click", async (e) => {
  e.preventDefault();
  await send({ type: "popup:unpair" });
  $("message").textContent = "Unpaired. Remove it in Orbit → Integrations → Browser extension too.";
  render();
});

render();
