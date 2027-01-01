"use strict";

/* ---------- helpers ---------- */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const el = (tag, attrs = {}, ...children) => {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === "class") node.className = v;
    else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
    else if (k === "html") node.innerHTML = v;
    else node.setAttribute(k, v === true ? "" : v);
  }
  for (const c of children.flat()) if (c !== null && c !== undefined && c !== false) node.append(c);
  return node;
};

async function api(path, opts = {}) {
  const init = { ...opts, headers: { "X-PF-Lang": LANG, ...(opts.headers || {}) } };
  if (opts.json !== undefined) {
    init.body = JSON.stringify(opts.json);
    init.headers["Content-Type"] = "application/json";
    delete init.json;
  }
  const r = await fetch(path, init);
  if (r.status === 401 && !path.startsWith("api/login")) {
    location.href = "login";
    throw new Error(t("Anmeldung erforderlich"));
  }
  let data = null;
  try { data = await r.json(); } catch { /* no body */ }
  if (!r.ok) {
    const msg = data?.detail || data?.errors?.join(", ") || t("Fehler {0}", r.status);
    throw new Error(typeof msg === "string" ? msg : JSON.stringify(msg));
  }
  return data;
}

// Own dialogs instead of the browser's confirm()/prompt()/alert(): inside the Home Assistant frame
// those can hang on some browsers and apps, and then the whole page freezes (reported 08.12.).
function uiDialog({ text, input = false, value = "", ok = t("OK"), cancel = true, danger = false }) {
  return new Promise((resolve) => {
    const field = input ? el("input", { type: "text", value, class: "ask-input" }) : null;
    const dlg = el("dialog", { class: "ask-dialog" },
      el("form", { method: "dialog", class: "dialog-body" },
        el("p", { class: "ask-text" }, text),
        field,
        el("div", { class: "row-btns ask-btns" },
          cancel ? el("button", { class: "btn", value: "cancel", type: "submit" }, t("Abbrechen")) : null,
          el("button", { class: `btn ${danger ? "danger" : "primary"}`, value: "ok", type: "submit" }, ok))));
    dlg.addEventListener("close", () => {
      const yes = dlg.returnValue === "ok";
      dlg.remove();
      resolve(input ? (yes ? field.value : null) : yes);
    });
    document.body.append(dlg);
    dlg.showModal();
    if (field) { field.focus(); field.select(); }
  });
}
const uiConfirm = (text, opts = {}) => uiDialog({ text, ...opts });
const uiPrompt = (text, value = "") => uiDialog({ text, input: true, value });
const uiAlert = (text) => uiDialog({ text, cancel: false });

function toast(text, kind = "") {
  const node = el("div", { class: `toast ${kind}` }, text);
  $("#toasts").append(node);
  setTimeout(() => node.remove(), kind === "bad" ? 9000 : 4500);
}

const STATE_LABEL = {
  offline: t("Offline"), idle: t("Bereit"), preparing: t("Vorbereitung"), printing: t("Druckt"),
  paused: t("Pausiert"), finished: t("Fertig"), failed: t("Fehlgeschlagen"), cancelled: t("Abgebrochen"),
  error: t("Fehler"), unknown: t("Unbekannt"), running: t("Läuft"), off: t("Ausgeschaltet"),
};
const ACTIVE = ["preparing", "printing", "paused"];
const TEMP_LABEL = { nozzle: t("Düse"), bed: t("Bett"), chamber: t("Kammer") };
const tempLabel = (key) => TEMP_LABEL[key] || key;
// thermometer symbol; fill = temperature relative to a typical maximum, accent colour while heating
const TEMP_MAX = { bed: 120, chamber: 60 };
const tempIcon = (key, cur = null, active = false) => sym("thermo", { level: cur == null ? null : cur / (TEMP_MAX[key] || 300), active });
const MAINT_NAME = { clean: "Drucker reinigen", lube: "Schmieren", filter: "Internen Filter wechseln", airfilter: "Luftfilter wechseln" };
const maintName = (id) => t(MAINT_NAME[id] || id);

function fmtDuration(s) {
  if (s === null || s === undefined) return "–";
  s = Math.max(0, Math.round(s));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  if (h) return `${h} h ${String(m).padStart(2, "0")} min`;
  if (m) return `${m} min`;
  return `${s} s`;
}
function fmtClock(date) {
  return date.toLocaleTimeString(LOCALE, { hour: "2-digit", minute: "2-digit" });
}
function fmtEta(remaining) {
  const end = new Date(Date.now() + remaining * 1000);
  const today = new Date();
  const dayDiff = Math.round((new Date(end.toDateString()) - new Date(today.toDateString())) / 86400000);
  const prefix = dayDiff === 0 ? "" : dayDiff === 1 ? t("morgen ") : end.toLocaleDateString(LOCALE, { weekday: "short" }) + " ";
  return prefix + fmtClock(end);
}
function fmtCost(cost) {
  if (!cost) return "";
  return fmtMoney(cost, lastState?.costs?.currency);
}
function fmtFilament(g, m, cost) {
  if (!g && !m) return "";
  return [g ? `${Math.round(g)} g` : "", m ? `${m.toFixed(1)} m` : "", fmtCost(cost)].filter(Boolean).join(" · ");
}
// electricity of a print: printer + (optional) air filter
const jobEnergy = (j) => ({
  kwh: j.energy_kwh == null && j.filter_kwh == null ? null : (j.energy_kwh || 0) + (j.filter_kwh || 0),
  cost: j.energy_cost == null && !j.filter_cost ? null : (j.energy_cost || 0) + (j.filter_cost || 0),
});
function fmtEnergy(kwh, cost) {
  if (kwh === null || kwh === undefined) return "";
  return [`${Number(kwh).toFixed(kwh < 10 ? 2 : 1)} kWh`, fmtCost(cost)].filter(Boolean).join(" · ");
}
// file name for display: without .gcode / .3mf / .bgcode (the full name stays in the tooltip and in the data)
const fileLabel = (name) => (name ? String(name).replace(/\.(gcode\.3mf|gcode|gco|bgcode|3mf)$/i, "") || name : "");
function fmtMaterials(list) {
  return (list || []).map((x) => `${x.type} ${Math.round(x.g)} g`).join(" · ");
}
function fmtDate(ts) {
  const d = new Date(ts * 1000);
  return d.toLocaleDateString(LOCALE, { day: "2-digit", month: "2-digit", year: "2-digit" }) + " " + fmtClock(d);
}
const icon = (path) => {
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  s.setAttribute("viewBox", "0 0 24 24");
  s.innerHTML = `<path d="${path}"/>`;
  return s;
};
// Spool symbol: grey flange, coloured filament ring (fill level optional), hub with holes
// spool seen from the front: dark flange, wound filament in its colour (fine windings, soft light), metal hub.
// fill 0..1 = how much filament is left (width of the winding). Vector graphic, sharp at every size.
let spoolSeq = 0;
function spoolIcon(color, { size = 22, fill = 1, empty = false } = {}) {
  const safe = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(color || "");
  const hex = safe ? (color.length === 4 ? "#" + [...color.slice(1)].map((ch) => ch + ch).join("") : color.slice(0, 7)) : "#8c929c";
  const mix = (k) => {  // k < 0 darker, k > 0 lighter
    const v = parseInt(hex.slice(1), 16), m = k < 0 ? 0 : 255, a = Math.abs(k);
    return `rgb(${[v >> 16, (v >> 8) & 255, v & 255].map((x) => Math.round(x + (m - x) * a)).join(",")})`;
  };
  const id = `sp${++spoolSeq}`;
  const f = Math.max(0.08, Math.min(1, Number.isFinite(fill) ? fill : 1));
  const r = 10 + 11 * f;                 // outer radius of the winding (10..21 of 24)
  const showFil = !empty && (safe || color);
  const windings = Array.from({ length: Math.ceil((r - 10) / 0.55) }, (_, i) =>
    `<circle cx="24" cy="24" r="${(10 + i * 0.55).toFixed(2)}" fill="none" stroke="rgba(0,0,0,.10)" stroke-width=".18"/>`).join("");
  const holes = [0, 72, 144, 216, 288].map((deg) => {
    const t = ((deg - 90) * Math.PI) / 180;
    return `<circle cx="${(24 + 5 * Math.cos(t)).toFixed(2)}" cy="${(24 + 5 * Math.sin(t)).toFixed(2)}" r="1" fill="#6b737e"/>`;
  }).join("");
  const wrap = document.createElement("span");
  wrap.className = "spool-icon";
  wrap.style.width = wrap.style.height = `${size}px`;
  wrap.innerHTML = `<svg viewBox="0 0 48 48" width="${size}" height="${size}" aria-hidden="true">
    <defs>
      <radialGradient id="${id}f" cx="40%" cy="35%" r="75%"><stop offset="0" stop-color="#535a66"/><stop offset="1" stop-color="#262a31"/></radialGradient>
      <radialGradient id="${id}w" cx="24" cy="24" r="${r.toFixed(2)}" gradientUnits="userSpaceOnUse">
        <stop offset="${(10 / r).toFixed(2)}" stop-color="${mix(-0.35)}"/><stop offset=".55" stop-color="${hex}"/><stop offset="1" stop-color="${mix(-0.2)}"/></radialGradient>
      <linearGradient id="${id}g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="rgba(255,255,255,.45)"/><stop offset=".45" stop-color="rgba(255,255,255,0)"/></linearGradient>
      <radialGradient id="${id}h" cx="40%" cy="35%" r="70%"><stop offset="0" stop-color="#f1f3f6"/><stop offset="1" stop-color="#9aa3ae"/></radialGradient>
    </defs>
    <circle cx="24" cy="24" r="23" fill="url(#${id}f)" stroke="#6a717c" stroke-width=".8"/>
    <circle cx="24" cy="24" r="21.6" fill="none" stroke="rgba(255,255,255,.1)" stroke-width=".6"/>
    ${showFil ? `<circle cx="24" cy="24" r="${r.toFixed(2)}" fill="url(#${id}w)"/>${windings}
      <circle cx="24" cy="24" r="${r.toFixed(2)}" fill="url(#${id}g)" opacity=".7"/>
      <circle cx="24" cy="24" r="${r.toFixed(2)}" fill="none" stroke="rgba(255,255,255,.38)" stroke-width=".9"/>`
      : `<circle cx="24" cy="24" r="19" fill="none" stroke="#6a717c" stroke-width=".8" stroke-dasharray="2 2.5"/>`}
    <circle cx="24" cy="24" r="9.5" fill="url(#${id}h)" stroke="rgba(0,0,0,.35)" stroke-width=".5"/>
    <circle cx="24" cy="24" r="7.2" fill="none" stroke="rgba(0,0,0,.18)" stroke-width=".5"/>
    ${holes}
    <circle cx="24" cy="24" r="2.6" fill="#1b1e23"/>
  </svg>`;
  return wrap;
}

const ICONS = {
  air: "M14.5 17c0 1.65-1.35 3-3 3s-3-1.35-3-3h2c0 .55.45 1 1 1s1-.45 1-1-.45-1-1-1H2v-2h9.5c1.65 0 3 1.35 3 3M19 6.5C19 4.57 17.43 3 15.5 3S12 4.57 12 6.5h2c0-.83.67-1.5 1.5-1.5s1.5.67 1.5 1.5S16.33 8 15.5 8H2v2h13.5c1.93 0 3.5-1.57 3.5-3.5m-.5 4.5H2v2h16.5c.83 0 1.5.67 1.5 1.5s-.67 1.5-1.5 1.5v2c1.93 0 3.5-1.57 3.5-3.5S20.43 11 18.5 11",
  pause: "M14 19h4V5h-4M6 19h4V5H6z",
  play: "M8 5.14v14l11-7z",
  stop: "M18 18H6V6h12z",
  light: "M12 2a7 7 0 0 0-7 7c0 2.38 1.19 4.47 3 5.74V17a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1v-2.26c1.81-1.27 3-3.36 3-5.74a7 7 0 0 0-7-7M9 21a1 1 0 0 0 1 1h4a1 1 0 0 0 1-1v-1H9z",
  upload: "M9 16v-6H5l7-7 7 7h-4v6zm-4 4v-2h14v2z",
  power: "M16.56 5.44l-1.45 1.45A5.97 5.97 0 0 1 18 12a6 6 0 0 1-12 0c0-2.17 1.16-4.06 2.88-5.12L7.44 5.44A7.96 7.96 0 0 0 4 12a8 8 0 0 0 16 0c0-2.72-1.36-5.12-3.44-6.56M13 3h-2v10h2z",
};

/* ---------- own line symbols (replace emojis in the UI) ---------- */
// All drawn for this project (MIT). 24x24, line style, colour from currentColor.
// sym(name, opts) returns an <svg class="sym">; symSvg() returns the markup string.
// Accent parts carry class "a" (stroke) or "af" (fill). They use var(--sym-a), which falls back to currentColor:
//   content symbols: own colour from SYM_TINT (set as --sym-tint by symSvg)
//   main menu: var(--accent); state colours (warn/bad/ok/active) always win -> see style.css
// Dynamic: battery {level 0..100|null}, drop {level, warn}, thermo {level 0..1|null, active},
// clock {level 0..1}, spoolStarted {level 0..1}, wrench {due}.
const SYM_GEAR = (() => {
  const pts = [];
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    for (const [d, r] of [[-0.24, 6.6], [-0.15, 9.2], [0.15, 9.2], [0.24, 6.6]]) {
      pts.push(`${(12 + r * Math.cos(a + d)).toFixed(2)} ${(12 + r * Math.sin(a + d)).toFixed(2)}`);
    }
  }
  return `<path d="M${pts.join("L")}Z"/><circle class="a" cx="12" cy="12" r="2.8"/>`;
})();

const SYMBOLS = {
  // main menu (tabs)
  tabOverview: `<rect x="3.5" y="3.5" width="7.5" height="10" rx="1.6"/><rect class="a" x="13" y="3.5" width="7.5" height="6" rx="1.6"/><rect x="13" y="11.5" width="7.5" height="9" rx="1.6"/><rect x="3.5" y="15.5" width="7.5" height="5" rx="1.6"/>`,
  tabCameras: `<path d="M3.5 8.5a2 2 0 0 1 2-2h2.3l1.6-2.2h5.2l1.6 2.2h2.3a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/><circle class="a" cx="12" cy="13" r="3.6"/><path d="M17.3 9.3h.01"/>`,
  tabHistory: `<path d="M4.2 13.2A8 8 0 1 0 6.3 6.4M3.8 3.8v3.6h3.6"/><path class="a" d="M12 8v4.3l2.9 1.8"/>`,
  tabSettings: SYM_GEAR,
  // content symbols
  bolt: `<path class="a" d="M13 2.5 5.5 13.5H11l-1 8 7.5-11H12z"/>`,
  film: `<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 5v14M17 5v14M3 9.5h4M3 14.5h4M17 9.5h4M17 14.5h4"/><path class="a af" d="M10.5 9.8v4.4l3.6-2.2z"/>`,
  stop: `<rect class="a" x="6" y="6" width="12" height="12" rx="2"/>`,
  gauge: `<path d="M4.6 17.5a8.5 8.5 0 1 1 14.8 0"/><path class="a" d="M12 13.5l3.6-4.2"/><circle cx="12" cy="13.5" r="1.3"/>`,
  layoutClassic: `<rect x="3" y="4.5" width="18" height="15" rx="2"/><path d="M14.5 4.5v15"/><path class="a" d="M17 9h1.5M17 12h1.5M17 15h1.5"/>`,
  layoutStack: `<rect x="4" y="3.5" width="16" height="7.5" rx="1.5"/><rect class="a" x="4" y="13" width="16" height="7.5" rx="1.5"/>`,
  layoutPip: `<rect x="3" y="4.5" width="18" height="15" rx="2"/><rect class="a" x="13" y="12" width="5.5" height="5" rx="1"/>`,
  layoutSide: `<rect x="2.5" y="6" width="8.5" height="12" rx="1.5"/><rect class="a" x="13" y="6" width="8.5" height="12" rx="1.5"/>`,
  fullscreen: `<path d="M4 9V5a1 1 0 0 1 1-1h4M15 4h4a1 1 0 0 1 1 1v4M20 15v4a1 1 0 0 1-1 1h-4M9 20H5a1 1 0 0 1-1-1v-4"/>`,
  back: `<path d="M19 12H5M11 6l-6 6 6 6"/>`,
  close: `<path d="M6 6l12 12M18 6 6 18"/>`,
  check: `<path class="a" d="M5 12.5l4.5 4.5L19 7"/>`,
  reprint: `<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3"/><path class="a" d="M19.5 4v4.5H15"/>`,
  arrowRight: `<path d="M5 12h14M13 6l6 6-6 6"/>`,
  web: `<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17"/><path class="a" d="M12 3.5c2.4 2.5 3.5 5.3 3.5 8.5s-1.1 6-3.5 8.5c-2.4-2.5-3.5-5.3-3.5-8.5s1.1-6 3.5-8.5z"/>`,
  arrowUp: `<path d="M12 19V5M6 11l6-6 6 6"/>`,
  arrowDown: `<path d="M12 5v14M6 13l6 6 6-6"/>`,
  printer: `<rect x="3.5" y="3" width="17" height="18" rx="2"/><rect x="9.5" y="6" width="5" height="3.5" rx=".8"/><path class="a" d="M11 9.5l1 1.7 1-1.7"/><rect class="a" x="9.5" y="13.5" width="5" height="4" rx=".5"/><path d="M6 17.5h12"/>`,
  coins: `<ellipse cx="7.5" cy="6.5" rx="4.5" ry="2"/><path d="M3 6.5v4.2c0 1.1 2 2 4.5 2s4.5-.9 4.5-2V6.5M3 10.7v4.3c0 1.1 2 2 4.5 2"/><circle class="a" cx="16.5" cy="15.5" r="4.5"/><circle class="a" cx="16.5" cy="15.5" r="1.8"/>`,
  chart: `<rect x="5.5" y="12" width="3" height="6" rx=".6"/><rect class="a" x="10.5" y="6" width="3" height="12" rx=".6"/><rect x="15.5" y="9" width="3" height="9" rx=".6"/><path d="M3.5 20.5h17"/>`,
  download: `<path class="a" d="M12 4v11M7 10.5l5 5 5-5"/><path d="M5 20h14"/>`,
  trash: `<path d="M4 7h16M10 7V4.5h4V7M6 7l1 13h10l1-13"/><path class="a" d="M10 11v5.5M14 11v5.5"/>`,
  weight: `<path d="M9.5 7a2.5 2.5 0 1 1 5 0"/><path d="M7.5 7h9l3.2 13.5H4.3z"/><text class="af" x="12" y="17.6" text-anchor="middle" font-family="system-ui,sans-serif" font-size="6.6" font-weight="700" fill="currentColor" stroke="none">kg</text>`,
  dryer: `<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 8.5h17"/><path class="a" d="M8.5 11c-1 1.1 1 2.2 0 3.3s1 2.2 0 3.3M12 11c-1 1.1 1 2.2 0 3.3s1 2.2 0 3.3M15.5 11c-1 1.1 1 2.2 0 3.3s1 2.2 0 3.3"/>`,
  hand: `<path d="M8 13.5V5.5a1.5 1.5 0 0 1 3 0V11M11 11V4a1.5 1.5 0 0 1 3 0v7M14 11V5.5a1.5 1.5 0 0 1 3 0V12M17 12V8.5a1.5 1.5 0 0 1 3 0V15a6 6 0 0 1-6 6h-1.6a6 6 0 0 1-4.9-2.6L4.3 15a1.6 1.6 0 0 1 2.6-1.9L8 14.5"/>`,
  returnTo: `<path class="a" d="M9 14l-5-5 5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>`,
  gear: SYM_GEAR,
  pencil: `<path d="M4 20l1-4.5L15.5 5a2.1 2.1 0 0 1 3 3L8 18.5z"/><path class="a" d="M13.5 7l3 3"/>`,
  flask: `<path class="af" fill="currentColor" fill-opacity=".35" stroke="none" d="M7.6 14.5h8.8l2.6 4a1.5 1.5 0 0 1-1.3 2.2H6.3A1.5 1.5 0 0 1 5 18.5z"/><path d="M9 3.5h6M10.5 3.5v5.5L5 18.5a1.5 1.5 0 0 0 1.3 2.2h11.4a1.5 1.5 0 0 0 1.3-2.2L13.5 9V3.5"/><path class="a" d="M7.6 14.5h8.8"/>`,
  warning: `<path d="M10.3 4.5a2 2 0 0 1 3.4 0l7.5 13a2 2 0 0 1-1.7 3H4.5a2 2 0 0 1-1.7-3z"/><path class="a" d="M12 9.5v4.5M12 17.3v.01"/>`,
  locate: `<circle cx="12" cy="12" r="7.5"/><circle class="a" cx="12" cy="12" r="2.5"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>`,
};

// own colour of each symbol for the "colour" variant (accent parts only); readable on light and dark
const SYM_TINT = {
  tabOverview: "#38a3e8", tabCameras: "#38a3e8", tabHistory: "#38a3e8", tabFilament: "#f28c28", tabSettings: "#38a3e8",
  thermo: "#f0643a", bolt: "#e5a50a", drop: "#3b9dff", battery: "#3fb950", wrench: "#8b949e",
  film: "#a477f2", stop: "#f0643a", gauge: "#3b9dff",
  layoutClassic: "#38a3e8", layoutStack: "#38a3e8", layoutPip: "#38a3e8", layoutSide: "#38a3e8",
  check: "#3fb950", printer: "#f28c28", clock: "#38a3e8", spool: "#f28c28", spoolNew: "#f28c28",
  spoolStarted: "#f28c28", coins: "#e5a50a", chart: "#38a3e8", download: "#38a3e8", trash: "#f0643a",
  weight: "#f28c28", dryer: "#f0643a", returnTo: "#38a3e8", gear: "#8b949e", pencil: "#38a3e8",
  flask: "#a477f2", warning: "#e5a50a",
};

let symClipId = 0;
const symClamp = (v) => Math.max(0, Math.min(1, v));

// spool seen from the front; level 0..1 = how much filament is left
function symSpool({ level = 1, strand = false, sparkle = false } = {}) {
  const [cx, cy, R] = sparkle ? [10.5, 13.5, 8.5] : [12, 12, 9.5];
  const hub = R * 0.3, rMax = R * 0.74;
  const rf = hub + 0.6 + (rMax - hub - 0.6) * symClamp(level);
  let s = `<circle cx="${cx}" cy="${cy}" r="${R}"/>`;
  s += `<path class="af" fill="currentColor" fill-opacity=".35" stroke="none" fill-rule="evenodd" d="M${cx - rf} ${cy}a${rf} ${rf} 0 1 0 ${2 * rf} 0a${rf} ${rf} 0 1 0 ${-2 * rf} 0zM${cx - hub} ${cy}a${hub} ${hub} 0 1 0 ${2 * hub} 0a${hub} ${hub} 0 1 0 ${-2 * hub} 0z"/>`;
  s += `<circle class="a" cx="${cx}" cy="${cy}" r="${rf.toFixed(2)}"/><circle cx="${cx}" cy="${cy}" r="${hub.toFixed(2)}"/>`;
  s += `<circle cx="${cx}" cy="${cy}" r=".9" fill="currentColor" stroke="none"/>`;
  if (strand) s += `<path class="a" d="M18.7 5.3q2.3-.4 2.8-2.8"/>`;
  if (sparkle) s += `<path class="a af" fill="currentColor" stroke-width="1" d="M19.5 1.8q.5 2.2 2.7 2.7-2.2.5-2.7 2.7-.5-2.2-2.7-2.7 2.2-.5 2.7-2.7z"/>`;
  return s;
}

const SYM_DYNAMIC = {
  tabFilament: () => symSpool(),
  spool: () => symSpool({ strand: true }),
  spoolNew: () => symSpool({ sparkle: true }),
  spoolStarted: ({ level = 0.45 } = {}) => symSpool({ level, strand: true }),
  battery: ({ level = null } = {}) => {
    let s = `<rect x="2.5" y="7" width="17" height="10" rx="2"/><path d="M21.5 10.5v3"/>`;
    if (level != null && Number.isFinite(+level)) {
      const w = Math.max(+level > 0 ? 1.2 : 0, 13 * symClamp(+level / 100));
      if (w) s += `<rect class="af" x="4.5" y="9" width="${w.toFixed(2)}" height="6" rx=".8" fill="currentColor" stroke="none"/>`;
    }
    return s;
  },
  drop: ({ level = null } = {}) => {
    const d = "M12 3.2C10 6 6 10 6 14a6 6 0 0 0 12 0c0-4-4-8-6-10.8z";
    let s = `<path class="a" d="${d}"/>`;
    if (level != null && Number.isFinite(+level)) {
      const id = `symc${++symClipId}`, y = 20 - 16.8 * symClamp(+level / 100);
      s += `<clipPath id="${id}"><path d="${d}"/></clipPath><rect class="af" x="5" y="${y.toFixed(2)}" width="14" height="${(21 - y).toFixed(2)}" clip-path="url(#${id})" fill="currentColor" fill-opacity=".45" stroke="none"/>`;
    }
    return s;
  },
  thermo: ({ level = null } = {}) => {
    const f = level == null || !Number.isFinite(+level) ? 0.45 : symClamp(+level);
    const top = 15 - 9.5 * f;
    return `<path d="M9.6 13.2V5.4a2.4 2.4 0 0 1 4.8 0v7.8a4.3 4.3 0 1 1-4.8 0z"/>`
      + `<circle class="af" cx="12" cy="16.8" r="2" fill="currentColor" stroke="none"/>`
      + (f > 0 ? `<rect class="af" x="11.15" y="${top.toFixed(2)}" width="1.7" height="${(16.5 - top).toFixed(2)}" rx=".85" fill="currentColor" stroke="none"/>` : "");
  },
  clock: ({ level = null } = {}) => {
    let s = "";
    if (level != null && Number.isFinite(+level) && +level > 0) {
      const f = symClamp(+level);
      if (f >= 1) s += `<circle class="af" cx="12" cy="12" r="8.5" fill="currentColor" fill-opacity=".3" stroke="none"/>`;
      else {
        const a = f * 2 * Math.PI, x = 12 + 8.5 * Math.sin(a), y = 12 - 8.5 * Math.cos(a);
        s += `<path class="af" d="M12 12V3.5A8.5 8.5 0 ${f > 0.5 ? 1 : 0} 1 ${x.toFixed(2)} ${y.toFixed(2)}z" fill="currentColor" fill-opacity=".3" stroke="none"/>`;
      }
    }
    return s + `<circle cx="12" cy="12" r="8.5"/><path class="a" d="M12 7.5V12l3 2"/>`;
  },
  wrench: ({ due = false } = {}) =>
    `<path d="M15.5 3.5a4.5 4.5 0 0 0-4.2 6.1L4.2 16.7a2 2 0 0 0 2.8 2.8l7.1-7.1a4.5 4.5 0 0 0 6.1-4.2L17.6 8.8l-2.4-.6-.6-2.4z"/>`
    + (due ? `<circle cx="5" cy="5" r="2.3" fill="currentColor" stroke="none"/>` : ""),
};

// class for state colours: battery < 20 % -> bad, drop over limit -> warn, thermo heating -> active, wrench due -> warn
function symStateClass(name, opts) {
  if (name === "battery" && opts.level != null && +opts.level < 20) return "sym-bad";
  if (name === "drop" && opts.warn) return "sym-warn";
  if (name === "thermo" && opts.active) return "sym-active";
  if (name === "wrench" && opts.due) return "sym-warn";
  return opts.state ? `sym-${opts.state}` : "";
}

function symSvg(name, opts = {}) {
  const body = SYM_DYNAMIC[name] ? SYM_DYNAMIC[name](opts) : SYMBOLS[name];
  if (body == null) return "";
  const cls = ["sym", symStateClass(name, opts), opts.class || ""].filter(Boolean).join(" ");
  const tint = SYM_TINT[name] ? ` style="--sym-tint:${SYM_TINT[name]}"` : "";
  return `<svg class="${cls}"${tint} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${body}</svg>`;
}

function sym(name, opts = {}) {
  const t = document.createElement("template");
  t.innerHTML = symSvg(name, opts);
  return t.content.firstElementChild || document.createTextNode("");
}
// static symbols in index.html: <span data-sym="name"></span>
document.querySelectorAll("[data-sym]").forEach((n) => n.replaceWith(sym(n.dataset.sym, { class: n.className })));


/* ---------- camera streams over WebSocket ---------- */
// One WebSocket per visible camera. Avoids the browser's 6-connection limit
// that plain MJPEG <img> streams run into.
const camStreams = new Set();

function wsUrl(path) {
  const u = new URL(path, location.href);
  u.protocol = u.protocol === "https:" ? "wss:" : "ws:";
  return u.toString();
}

function attachCamera(container, camId) {
  container.querySelectorAll("img, .cam-msg").forEach((n) => n.remove());
  const img = el("img", { alt: "" });
  const msg = el("div", { class: "cam-msg" }, t("Verbinde Kamera …"));
  container.prepend(img);
  container.append(msg);
  const stream = { container, closed: false, ws: null, url: null, timer: null };
  let gotFrame = false;
  const connect = () => {
    if (stream.closed) return;
    const ws = new WebSocket(wsUrl(`api/camera/${encodeURIComponent(camId)}/ws`));
    ws.binaryType = "blob";
    stream.ws = ws;
    ws.onmessage = (ev) => {
      const url = URL.createObjectURL(ev.data);
      img.onload = () => { if (stream.url && stream.url !== url) URL.revokeObjectURL(stream.url); stream.url = url; };
      img.src = url;
      if (!gotFrame) { gotFrame = true; msg.hidden = true; }
    };
    ws.onclose = () => {
      if (stream.closed) return;
      const camInfo = (lastState?.cameras || []).find((c) => c.id === camId);
      msg.hidden = false;
      msg.textContent = camInfo?.error ? t("Kamera: {0}", camInfo.error) : t("Kamera getrennt – verbinde neu …");
      stream.timer = setTimeout(connect, 3000);
    };
  };
  connect();
  // Show a hint if no frame arrives after a while
  setTimeout(() => {
    if (!gotFrame && !stream.closed) {
      const camInfo = (lastState?.cameras || []).find((c) => c.id === camId);
      msg.textContent = camInfo?.error ? t("Kamera: {0}", camInfo.error) : t("Warte auf Bild …");
    }
  }, 8000);
  stream.close = () => {
    stream.closed = true;
    clearTimeout(stream.timer);
    if (stream.ws) stream.ws.close();
    if (stream.url) URL.revokeObjectURL(stream.url);
    camStreams.delete(stream);
  };
  camStreams.add(stream);
  return stream;
}

function detachCameras(root = document) {
  for (const s of [...camStreams]) if (root.contains(s.container)) s.close();
}

function openCamOverlay(camId, title) {
  const ov = $("#cam-overlay");
  // keep the overlay visible when the detail view is in browser full screen
  const fs = document.fullscreenElement;
  if (fs && !fs.contains(ov)) fs.append(ov);
  else if (!fs && ov.parentElement !== document.body) document.body.append(ov);
  $("#cam-overlay-title").textContent = title;
  ov.hidden = false;
  const info = (lastState?.cameras || []).find((x) => x.id === camId);
  showCamera($(".overlay-cam", ov), (lastState?.printers || []).find((x) => x.id === info?.printer_id), camId);
}
function openImageOverlay(src, title) {
  const ov = $("#cam-overlay");
  const fs = document.fullscreenElement;
  if (fs && !fs.contains(ov)) fs.append(ov);
  $("#cam-overlay-title").textContent = title;
  const box = $(".overlay-cam", ov);
  box.querySelectorAll("img, video, .cam-msg").forEach((n) => n.remove());
  box.prepend(el("img", { src, alt: "" }));
  $("#cam-overlay-actions").hidden = true;
  ov.hidden = false;
}
// jobId: with it, the overlay offers download and delete; onDeleted refreshes the list behind it
function openVideoOverlay(src, title, jobId = null, onDeleted = null) {
  const ov = $("#cam-overlay");
  const fs = document.fullscreenElement;
  if (fs && !fs.contains(ov)) fs.append(ov);
  $("#cam-overlay-title").textContent = title;
  const box = $(".overlay-cam", ov);
  box.querySelectorAll("img, video, .cam-msg").forEach((n) => n.remove());
  box.prepend(el("video", { src, controls: true, autoplay: true, muted: true, playsinline: true, loop: true }));
  const actions = $("#cam-overlay-actions");
  actions.hidden = jobId == null;
  if (jobId != null) {
    actions.replaceChildren(
      el("a", { class: "btn", href: `${src}?download=1`, download: "" }, sym("download"), " ", t("Herunterladen")),
      el("button", { class: "btn danger", onclick: async () => {
        if (!(await deleteTimelapse(jobId))) return;
        closeOverlay();
        onDeleted?.();
      } }, sym("trash"), " ", t("Zeitraffer löschen")));
  }
  ov.hidden = false;
}
async function deleteTimelapse(jobId) {
  if (!(await uiConfirm(t("Dieses Zeitraffer-Video löschen? Der Eintrag in der Historie bleibt."), { danger: true, ok: t("Löschen") }))) return false;
  try {
    await api(`api/history/${jobId}/timelapse`, { method: "DELETE" });
    toast(t("Zeitraffer gelöscht"), "ok");
    return true;
  } catch (e) { toast(e.message, "bad"); return false; }
}
function closeOverlay() {
  const ov = $("#cam-overlay");
  detachCameras(ov);
  ov.querySelectorAll("video").forEach((v) => { v.pause(); v.remove(); });
  $("#cam-overlay-actions").hidden = true;
  ov.hidden = true;
}
$("#cam-overlay").addEventListener("click", (e) => {
  if (e.target.closest("[data-close]") || e.target === e.currentTarget) closeOverlay();
});
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  if (!$("#cam-overlay").hidden) closeOverlay();
  else if (detail) closeDetail();
});

/* ---------- navigation ---------- */
let currentView = "overview";
function showView(name) {
  detachCameras($(`#view-${currentView}`));
  currentView = name;
  $$(".tabs button").forEach((b) => b.classList.toggle("active", b.dataset.view === name));
  $$(".view").forEach((v) => v.classList.toggle("active", v.id === `view-${name}`));
  history.replaceState(null, "", `#${name}`);
  if (name === "overview") { cards.clear(); roomHeads.clear(); $("#printer-grid").innerHTML = ""; renderOverview(); }
  renderSysbar();
  if (name === "cameras") renderCameras();
  if (name === "history") loadHistory();
  if (name === "filament") loadFilament();
  if (name === "settings") loadSettings();
  if (name !== "settings" && themePreview) { themePreview = false; applyTheme(lastState?.theme); }
}
$$(".tabs button").forEach((b) => b.addEventListener("click", () => showView(b.dataset.view)));
document.addEventListener("click", (e) => {
  const go = e.target.closest("[data-goto]");
  if (go) showView(go.dataset.goto);
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    detachCameras();
  } else if (detail) {
    const id = detail.id; closeDetail(); openDetail(id);
  } else if (currentView === "settings") {
    resumeSettings();
  } else {
    showView(currentView);
  }
});

/* ---------- state polling ---------- */
let lastState = null;
async function poll() {
  try {
    lastState = await api("api/state");
    syncLanguage(lastState.language);
    if (!themePreview) applyTheme(lastState.theme);
    renderSysbar();
    renderPasswordBanner();
    renderTestBanner();
    if (currentView === "cameras" && camerasStateKey() !== camerasKey) renderCameras();
    if (detail) renderDetail();
    else if (currentView === "overview") renderOverview();
  } catch (e) {
    /* keep last state; next poll will retry */
  } finally {
    setTimeout(poll, 2000);
  }
}

/* ---------- design: light / dark and accent colour ---------- */
const ACCENTS = [["", "Blau (Standard)"], ["#22c55e", "Grün"], ["#f97316", "Orange"], ["#a855f7", "Lila"],
  ["#ef4444", "Rot"], ["#ec4899", "Pink"], ["#eab308", "Gelb"], ["#14b8a6", "Türkis"]];
let themePreview = false;   // settings open with unsaved design changes
function applyTheme(theme) {
  const root = document.documentElement;
  const mode = theme?.mode || "";
  if (mode) root.dataset.theme = mode; else delete root.dataset.theme;
  const tone = theme?.tone === "neutral" ? "neutral" : "";
  if (tone) root.dataset.tone = tone; else delete root.dataset.tone;
  const acc = /^#[0-9a-f]{6}$/i.test(theme?.accent || "") ? theme.accent : "";
  if (acc) {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(acc.slice(i, i + 2), 16) / 255);
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    root.style.setProperty("--accent", acc);
    root.style.setProperty("--accent-ink", lum > 0.55 ? "#111827" : "#ffffff");
  } else {
    root.style.removeProperty("--accent");
    root.style.removeProperty("--accent-ink");
  }
  try { localStorage.setItem("pd-theme", JSON.stringify({ mode, accent: acc, tone })); } catch { /* private mode */ }
}
try { applyTheme(JSON.parse(localStorage.getItem("pd-theme") || "null")); } catch { /* ignore */ }

/* ---------- test build: orange bar so it is never mistaken for the real one ---------- */
// the bar can be hidden per browser (Settings → About, test build only), e.g. for README screenshots
const TEST_BANNER_KEY = "pd-test-banner-off";
const testBannerOff = () => { try { return localStorage.getItem(TEST_BANNER_KEY) === "1"; } catch { return false; } };
function setTestBannerOff(off) {
  try { off ? localStorage.setItem(TEST_BANNER_KEY, "1") : localStorage.removeItem(TEST_BANNER_KEY); } catch { /* ignore */ }
  renderTestBanner();
}
function renderTestBanner() {
  const b = $("#test-banner");
  const test = !!lastState?.test_build;
  const on = test && !testBannerOff();
  b.hidden = !on;
  if (on && !b.childElementCount) {
    b.append(el("b", {}, sym("flask"), " ", t("TESTVERSION")), el("span", {}, t("Zum Ausprobieren neuer Funktionen. Die normale Version währenddessen stoppen.")));
  }
  const base = document.title.replace(/^TEST · /, "");
  document.title = on ? `TEST · ${base}` : base;
}

/* ---------- warning: direct access without a password ---------- */
function renderPasswordBanner() {
  const b = $("#nopw-banner");
  const a = lastState?.auth;
  const show = !!a && !a.enabled && !a.ingress && a.warn !== false;
  b.hidden = !show;
  if (show && !b.childElementCount) {
    b.append(el("span", {}, sym("warning", { state: "warn" }), " ", t("Direkter Zugriff ohne Passwort: Jedes Gerät in deinem Netzwerk kann Drucker steuern und Kameras sehen.")),
      el("button", { class: "btn mini", onclick: openPasswordSetting }, t("Passwort setzen")));
  }
}

/* ---------- system load bar (bottom of the overview) ---------- */
function fmtBytes(b) {
  const gb = b / 1024 ** 3;
  return gb >= 100 ? `${Math.round(gb)} GB` : `${gb.toFixed(1)} GB`;
}
function renderSysbar() {
  const bar = $("#sysbar");
  const s = lastState?.system;
  const show = !!s && currentView === "overview" && !detail;
  bar.hidden = !show;
  document.body.classList.toggle("sysbar-on", show);
  if (!show) return;
  const level = (v, warn, bad) => (v == null ? "" : v >= bad ? " bad" : v >= warn ? " warn" : "");
  const item = (cls, label, value, title = "") => el("span", { class: `sys-item${cls}`, title }, el("b", {}, label), " ", value);
  const temps = s.temps || [];
  const cpuT = temps.find((x) => x.kind === "cpu");
  const items = [];
  if (s.cpu != null || cpuT) {
    const worst = Math.max(level(s.cpu, 80, 95) ? (s.cpu >= 95 ? 2 : 1) : 0, cpuT ? (cpuT.temp >= 90 ? 2 : cpuT.temp >= 80 ? 1 : 0) : 0);
    items.push(item(["", " warn", " bad"][worst], "CPU",
      [s.cpu != null ? `${Math.round(s.cpu)} %` : null, cpuT ? `${Math.round(cpuT.temp)} °C` : null].filter(Boolean).join(" · "),
      s.cores ? t("{0} Kerne", s.cores) : ""));
  }
  if (s.memory) {
    items.push(item(level(s.memory.percent, 85, 95), "RAM", `${fmtBytes(s.memory.used)} / ${fmtBytes(s.memory.total)}`,
      t("{0} % belegt", Math.round(s.memory.percent))));
  }
  if (s.disk) {
    const freePct = 100 - s.disk.percent;
    items.push(item(freePct <= 5 ? " bad" : freePct <= 15 ? " warn" : "", t("Speicher"), t("{0} frei", fmtBytes(s.disk.free)),
      t("{0} % belegt von {1}", Math.round(s.disk.percent), fmtBytes(s.disk.total))));
  }
  const KIND = { gpu: "GPU", disk: "SSD", board: t("Mainboard") };
  for (const x of temps) {
    if (x.kind === "cpu") continue;
    items.push(item(level(x.temp, x.kind === "disk" ? 60 : 80, x.kind === "disk" ? 70 : 90), KIND[x.kind] || x.name,
      `${Math.round(x.temp)} °C`, x.name));
  }
  bar.replaceChildren(el("span", { class: "sys-title" }, lastState.addon ? "Home Assistant" : t("System")), ...items);
}

/* ---------- overview ---------- */
const cards = new Map(); // printer id -> {node, camId, ...}

/* ---------- room climate (top of the overview, optional) ---------- */
// symbol per room sensor (VOC, CO₂ and PM2.5 stay as text)
const ROOM_ICONS = { voc: "VOC", co2: "CO₂", pm25: "PM2.5" };
const roomIcon = (it) => (it.key === "temp" ? sym("thermo", { level: it.value != null ? it.value / 40 : null })
  : it.key === "hum" ? sym("drop", { level: it.value, warn: it.level === "warn" || it.level === "bad" })
  : it.key === "pressure" ? sym("gauge")
  : it.key === "bat" ? sym("battery", { level: it.value })
  : ROOM_ICONS[it.key] || "");
function roomValue(it) {
  const v = it.value;
  if (v == null) return "–";
  const unit = it.unit || { temp: "°C", hum: "%", voc: "ppb", co2: "ppm", pm25: "µg/m³", pressure: "hPa", bat: "%" }[it.key];
  const digits = it.key === "temp" || (it.key === "pm25" && v < 10) ? 1 : 0;
  return `${v.toFixed(digits)} ${unit}`;
}
function roomTitle(it, lim) {
  switch (it.key) {
    case "temp": return lim.temp_max ? t("Temperatur – rot über {0} °C", lim.temp_max) : t("Temperatur");
    case "hum": return lim.hum_max ? t("Luftfeuchtigkeit – rot über {0} %", lim.hum_max) : t("Luftfeuchtigkeit");
    case "voc": return t("Flüchtige organische Stoffe (VOC) – gelb ab {0}, rot ab {1} ppb", lim.voc_warn, lim.voc_max);
    case "co2": return t("CO₂ – gelb ab {0}, rot ab {1} ppm", lim.co2_warn, lim.co2_max);
    case "pm25": return t("Feinstaub PM2.5 – gelb ab {0}, rot ab {1} µg/m³", lim.pm25_warn, lim.pm25_max);
    case "pressure": return t("Luftdruck");
    case "bat": return t("Batterie des Sensors");
    default: return "";
  }
}
const roomChip = (it, lim) => el("span", { class: `sensor${it.level ? " " + it.level : ""}`, title: roomTitle(it, lim) },
  roomIcon(it), " ", roomValue(it));
function renderRooms() {
  const bar = $("#roombar");
  // rooms shown as a group heading carry their climate there
  const inGroups = roomGroupsActive() ? new Set((lastState?.printers || []).map((p) => p.room)) : new Set();
  const rooms = (lastState?.rooms || []).filter((r) => !inGroups.has(r.id));
  bar.hidden = !rooms.length;
  if (!rooms.length) { bar.replaceChildren(); return; }
  bar.replaceChildren(...rooms.map((r) => el("div", { class: "room" },
    el("b", { class: "room-name" }, r.name || t("Raum")),
    ...r.items.map((it) => roomChip(it, r.limits)))));
}

/* rooms / groups: printers with a room (settings of the printer) are grouped under a heading in the
   overview, the farm view and the cameras; can be switched off per browser */
let roomGrouping = (() => { try { return localStorage.getItem("pd-room-groups") !== "off"; } catch { return true; } })();
let roomCollapsed = (() => {
  try { return new Set(JSON.parse(localStorage.getItem("pd-room-collapsed") || "[]")); } catch { return new Set(); }
})();
const roomHeads = new Map();  // overview: room id -> heading
function roomGroupsAvailable() {
  const groups = lastState?.room_groups || [];
  return groups.length > 0 && (lastState?.printers || []).some((p) => p.room && groups.some((g) => g.id === p.room));
}
function roomGroupsActive() { return roomGrouping && roomGroupsAvailable(); }
// [{id, name, items}] in the order of the rooms in the settings, everything without a room last
function groupByRoom(items, roomOf) {
  const out = (lastState?.room_groups || []).map((g) => ({ id: g.id, name: g.name || t("Raum"), items: [] }));
  const rest = { id: "", name: t("Ohne Raum"), items: [] };
  for (const it of items) (out.find((g) => g.id === roomOf(it)) || rest).items.push(it);
  return [...out, rest].filter((g) => g.items.length);
}
function toggleRoom(id) {
  if (roomCollapsed.has(id)) roomCollapsed.delete(id); else roomCollapsed.add(id);
  try { localStorage.setItem("pd-room-collapsed", JSON.stringify([...roomCollapsed])); } catch { /* private mode */ }
}
function roomHead(g, onToggle) {
  const climate = (lastState?.rooms || []).find((r) => r.id === g.id);
  const collapsed = roomCollapsed.has(g.id);
  return el("div", { class: `room-head${collapsed ? " collapsed" : ""}`, "data-room": g.id },
    el("button", { type: "button", class: "room-toggle", "aria-expanded": String(!collapsed),
      title: collapsed ? t("Aufklappen") : t("Zuklappen"), onclick: () => { toggleRoom(g.id); onToggle(); } },
      el("span", { class: "room-chev", "aria-hidden": "true" }, "▾"), el("b", {}, g.name), el("span", { class: "room-count" }, String(g.items.length))),
    climate?.items.length ? el("div", { class: "room-climate" }, ...climate.items.map((it) => roomChip(it, climate.limits))) : null);
}
const roomHeadKey = (g) => JSON.stringify([g.name, g.items.length, roomCollapsed.has(g.id),
  ((lastState?.rooms || []).find((r) => r.id === g.id)?.items || []).map((it) => [it.value, it.level])]);

// layout of the overview (per browser): "compact" = cards as before, "detailed" = wide card with the values on
// the camera image and the filament slots as large spools, "farm" = many narrow cards with only camera, progress
// and finish time (print farms, large screens)
const OVERVIEW_LAYOUTS = [["compact", "Kompakt"], ["detailed", "Ausführlich"], ["farm", "Farm"]];
let overviewLayout = (() => {
  try { const v = localStorage.getItem("pd-overview-layout"); return OVERVIEW_LAYOUTS.some(([k]) => k === v) ? v : "compact"; } catch { return "compact"; }
})();
// card size in the compact layout (per browser): the browser works out how many cards fit next to each other;
// medium and small also use the full screen width (large monitors / TVs)
const OVERVIEW_SIZES = [["l", "Gross"], ["m", "Mittel"], ["s", "Klein"]];
let overviewSize = (() => {
  try { const v = localStorage.getItem("pd-overview-size"); return OVERVIEW_SIZES.some(([k]) => k === v) ? v : "l"; } catch { return "l"; }
})();
function applyOverviewClasses() {
  const grid = $("#printer-grid");
  grid.classList.toggle("detailed", overviewLayout === "detailed");
  grid.classList.toggle("farm", overviewLayout === "farm");
  for (const [k] of OVERVIEW_SIZES) grid.classList.toggle(`size-${k}`, overviewLayout === "compact" && k === overviewSize);
}
// test build only: repeat the real printers as extra cards to check the layout with many printers
const SIM_KEY = "pd-test-sim-cards";
const SIM_STEPS = [0, 6, 12, 24];
let simCards = (() => { try { return Number(localStorage.getItem(SIM_KEY)) || 0; } catch { return 0; } })();
function overviewPrinters() {
  const real = lastState?.printers || [];
  if (!lastState?.test_build || !simCards || !real.length) return real;
  const extra = [];
  for (let i = 0; i < simCards; i++) {
    const p = real[i % real.length];
    extra.push({ ...p, id: `${p.id}~sim${i}`, simOf: p.id, name: `${p.name} #${i + 2}`, cameras: [], job: p.job ? { ...p.job, thumb: null } : p.job });
  }
  return [...real, ...extra];
}
function renderOverviewTools() {
  const box = $("#overview-tools");
  box.hidden = !(lastState?.printers || []).length;
  if (box.childElementCount) {
    for (const b of box.querySelectorAll(".seg-btn[data-layout]")) b.classList.toggle("active", b.dataset.layout === overviewLayout);
    for (const b of box.querySelectorAll(".seg-btn[data-size]")) b.classList.toggle("active", b.dataset.size === overviewSize);
    for (const b of box.querySelectorAll(".seg-btn[data-sim]")) b.classList.toggle("active", Number(b.dataset.sim) === simCards);
    box.querySelector(".seg.sizes").hidden = overviewLayout !== "compact";
    box.querySelector(".seg.rooms").hidden = !roomGroupsAvailable();
    box.querySelector(".seg-btn[data-rooms]").classList.toggle("active", roomGrouping);
    const sim = box.querySelector(".seg.sim");
    if (sim) sim.hidden = !lastState?.test_build;
    return;
  }
  if (lastState?.test_build) {
    box.append(el("div", { class: "seg sim", role: "group", title: t("Nur Testversion: zusätzliche Karten zum Prüfen") },
      el("span", { class: "seg-label" }, sym("flask"), " +"),
      ...SIM_STEPS.map((n) => el("button", { type: "button", class: `seg-btn std${n === simCards ? " active" : ""}`, "data-sim": n,
        onclick: () => {
          simCards = n;
          try { n ? localStorage.setItem(SIM_KEY, String(n)) : localStorage.removeItem(SIM_KEY); } catch { /* ignore */ }
          renderOverview();
        } }, String(n)))));
  }
  box.append(el("div", { class: "seg rooms", role: "group", "aria-label": t("Räume"), hidden: !roomGroupsAvailable() },
    el("button", { type: "button", class: `seg-btn std${roomGrouping ? " active" : ""}`, "data-rooms": "1",
      title: t("Drucker nach Raum gruppieren"), onclick: () => {
        roomGrouping = !roomGrouping;
        try { localStorage.setItem("pd-room-groups", roomGrouping ? "on" : "off"); } catch { /* private mode */ }
        renderOverview();
      } }, t("Räume"))));
  box.append(el("div", { class: "seg sizes", role: "group", "aria-label": t("Kartengrösse"), hidden: overviewLayout !== "compact" },
    ...OVERVIEW_SIZES.map(([key, label]) => el("button", { type: "button", class: `seg-btn std${key === overviewSize ? " active" : ""}`,
      "data-size": key, onclick: () => {
        overviewSize = key;
        try { localStorage.setItem("pd-overview-size", key); } catch { /* private mode */ }
        applyOverviewClasses();
        renderOverviewTools();
      } }, t(label)))));
  box.append(el("div", { class: "seg", role: "group", "aria-label": t("Ansicht") },
    ...OVERVIEW_LAYOUTS.map(([key, label]) => el("button", { type: "button", class: `seg-btn std${key === overviewLayout ? " active" : ""}`,
      "data-layout": key, onclick: () => {
        overviewLayout = key;
        try { localStorage.setItem("pd-overview-layout", key); } catch { /* private mode */ }
        applyOverviewClasses();
        renderOverviewTools();
      } }, t(label)))));
}
function renderOverview() {
  if (!lastState) return;
  renderRooms();
  renderOverviewTools();
  applyOverviewClasses();
  const grid = $("#printer-grid");
  const printers = overviewPrinters();
  $("#empty-overview").hidden = printers.length > 0;
  const ids = new Set(printers.map((p) => p.id));
  for (const [id, c] of cards) {
    if (!ids.has(id)) { detachCameras(c.node); c.node.remove(); cards.delete(id); }
  }
  const active = roomGroupsActive();
  const groups = active ? groupByRoom(printers, (p) => p.room) : [{ id: null, items: printers }];
  const heads = new Set();
  let order = 0;
  for (const g of groups) {
    if (g.id !== null) {
      heads.add(g.id);
      const key = roomHeadKey(g);
      let h = roomHeads.get(g.id);
      if (!h || h.dataset.key !== key) {
        const fresh = roomHead(g, renderOverview);
        fresh.dataset.key = key;
        if (h) h.replaceWith(fresh); else grid.append(fresh);
        roomHeads.set(g.id, h = fresh);
      }
      h.style.order = order++;
    }
    const collapsed = g.id !== null && roomCollapsed.has(g.id);
    for (const p of g.items) {
      let c = cards.get(p.id);
      if (!c) {
        c = buildCard(p);
        cards.set(p.id, c);
        grid.append(c.node);
      }
      c.node.style.order = order++;
      c.node.classList.toggle("grp-hidden", collapsed);
      if (collapsed) {
        // folded room: stop its cameras, they connect again when it is opened
        if (c.camKey !== "~folded") { detachCameras(c.node); c.camKey = "~folded"; }
        continue;
      }
      updateCard(c, p);
    }
  }
  for (const [id, h] of roomHeads) if (!heads.has(id)) { h.remove(); roomHeads.delete(id); }
}

function buildCard(p) {
  const node = el("article", { class: `card${p.simOf ? " sim" : ""}`, "data-id": p.id });
  const cam = el("div", { class: "cam" });
  const extras = el("div", { class: "cam-extras", hidden: true });
  const ovl = el("div", { class: "cam-ovl" });
  cam.append(ovl);
  const c = {
    node, cam, extras, ovl, camId: null, camKey: "",
    slots: el("div", { class: "slots" }),
    pct: el("span", { class: "pct" }),
    badge: el("span", { class: "badge" }),
    file: el("div", { class: "file" }),
    thumb: el("img", { class: "job-thumb", alt: "", hidden: true }),
    bar: el("div", { class: "bar" }),
    progress: null,
    farm: el("div", { class: "farm-row" }),
    time: el("div", { class: "time-row" }),
    temps: el("div", { class: "chips" }),
    fils: el("div", { class: "chips" }),
    alerts: el("div", {}),
    actions: el("div", { class: "actions" }),
  };
  c.progress = el("div", { class: "progress" }, c.bar);
  node.addEventListener("click", (e) => {
    if (e.target.closest("button, a, select, input")) return;
    openDetail(p.simOf || p.id);
  });
  node.append(
    cam,
    extras,
    el("div", { class: "card-body" },
      el("div", { class: "card-head" }, el("div", { class: "card-title" }, el("h2", {}, p.name), c.web = webLink()), c.badge),
      el("div", { class: "file-row" }, c.thumb, c.file), el("div", { class: "progress-row" }, c.progress, c.pct), c.farm,
      c.time, c.temps, c.fils, c.slots, c.alerts, c.actions),
  );
  return c;
}

// Cameras that belong to a printer (built-in or assigned in the settings) only connect while
// the printer is on: otherwise show why instead of a technical error. Cameras without a printer
// keep running as before.
function camPausedText(p, id) {
  const printer = p || {};
  const cam = (lastState?.cameras || []).find((x) => x.id === id);
  const belongs = id && (cam ? cam.printer_id === printer.id : id.startsWith(`${printer.id}-cam`));
  if (!printer.id || !belongs) return "";
  if (printer.state === "off") return t("Drucker ist ausgeschaltet");
  if (!printer.online) return t("Drucker nicht erreichbar");
  return "";
}
function showCamera(box, p, id) {
  const why = camPausedText(p, id);
  box.classList.toggle("cam-off", !!why);  // printer off / not reachable: smaller box on phones
  if (!why) { attachCamera(box, id); return; }
  box.querySelectorAll("img, .cam-msg").forEach((n) => n.remove());
  box.append(el("div", { class: "cam-msg" }, why));
}

function setCameras(c, p) {
  detachCameras(c.cam);
  detachCameras(c.extras);
  c.extras.innerHTML = "";
  const [main, ...rest] = p.cameras;
  c.camId = main || null;
  c.cam.querySelectorAll("img, .cam-msg, .cam-label").forEach((n) => n.remove());
  c.cam.append(c.ovl);  // keep the overlay on top of the new image
  if (!main) {
    c.cam.append(el("div", { class: "cam-msg" }, t("Keine Kamera")));
  } else {
    showCamera(c.cam, p, main);
  }
  // assigned external cameras: each one live in its own small tile
  for (const id of rest) {
    const info = lastState.cameras.find((x) => x.id === id);
    const tile = el("div", { class: "cam mini", title: info?.name || "" });
    c.extras.append(tile);
    showCamera(tile, p, id);
    tile.append(el("span", { class: "cam-label" }, info?.name || t("Kamera")));
  }
  c.extras.hidden = rest.length === 0;
  c.extras.dataset.count = String(Math.min(rest.length, 3));
}

// link to the printer's own web page (Fluidd, Mainsail, Bambuddy …), opens in a new tab
function webLink() {
  return el("a", { class: "icon-btn web-link", target: "_blank", rel: "noopener noreferrer", hidden: true,
    title: t("Weboberfläche des Druckers öffnen"), "aria-label": t("Weboberfläche des Druckers öffnen") }, sym("web"));
}

function updateCard(c, p) {
  c.node.className = `${c.baseClass || "card"} state-${p.state}`;
  if (!c.baseClass) {
    // overview card: brand colour stripe on top; printer off / not reachable: dimmed, slim camera bar
    c.node.classList.add(`brand-${brandOf(p)}`);
    c.node.classList.toggle("is-off", p.state === "off" || !p.online);
  }
  c.badge.className = `badge ${p.state}`;
  c.badge.textContent = STATE_LABEL[p.state] || p.state;
  if (c.web) {
    c.web.hidden = !p.web_url;
    if (p.web_url && c.web.getAttribute("href") !== p.web_url) c.web.href = p.web_url;
  }

  // cameras
  const camKey = p.cameras.join("|") + "|" + camPausedText(p, p.cameras[0]);
  if (!c.noCams && camKey !== c.camKey) {
    c.camKey = camKey;
    setCameras(c, p);
  }

  // file + progress
  c.file.textContent = p.state === "off" ? t("Drucker ist ausgeschaltet")
    : fileLabel(p.filename) || (p.online ? t("Kein Druckauftrag") : (p.power?.on ? t("Startet / verbindet …") : t("Drucker nicht erreichbar")));
  c.file.title = p.filename || "";
  if (c.thumb) {
    const src = p.job?.thumb ? `api/printers/${p.id}/thumbnail?k=${encodeURIComponent(p.job.key)}` : "";
    if (c.thumb.dataset.src !== src) { c.thumb.dataset.src = src; if (src) c.thumb.src = src; }
    c.thumb.hidden = !src;
  }
  const showProgress = p.progress !== null && p.progress !== undefined;
  c.progress.hidden = !showProgress;
  if (showProgress) c.bar.style.width = `${Math.min(100, Math.max(0, p.progress))}%`;

  // time row
  c.time.innerHTML = "";
  if (ACTIVE.includes(p.state)) {
    c.time.append(el("span", { class: "big t-main" }, `${p.progress ?? 0} %`));
    if (p.remaining_s !== null && p.remaining_s !== undefined) {
      c.time.append(
        el("span", { class: "t-main" }, el("span", { class: "big" }, fmtDuration(p.remaining_s)), el("span", { class: "small" }, t(" übrig"))),
        el("span", { class: "small t-main" }, t("fertig ca. {0}", fmtEta(p.remaining_s))),
      );
    }
    if (p.total_layers) c.time.append(el("span", { class: "small" }, t("Schicht {0}/{1}", p.layer ?? 0, p.total_layers)));
    const fil = fmtFilament(p.job?.weight_g, null, p.job?.cost);
    if (fil) c.time.append(el("span", { class: "small", title: t("Filament für diesen Druck (laut Slicer)") }, `≈ ${fil}`));
  }
  c.time.hidden = !c.time.childElementCount;

  if (c.farm) updateFarmRow(c, p);

  // temperatures (+ power) as small tiles: value on top, thermometer + name below – clearly separated
  const mtile = (value, label, sub = "", cls = "", title = "") => el("div", { class: `mtile ${cls}`, title },
    el("b", {}, value, sub ? el("span", { class: "muted" }, sub) : ""), el("small", {}, label));
  c.temps.replaceChildren(...p.temps.map((tp) => mtile(tp.cur === null ? "–" : `${Math.round(tp.cur)}°`,
    [tempIcon(tp.label, tp.cur, tp.active), " ", tempLabel(tp.label)], tp.target ? ` / ${Math.round(tp.target)}°` : "", tp.active ? "on" : "")));
  if (p.power?.watts != null && p.power.on !== false) {
    const w = p.power.watts;
    c.temps.append(mtile(w >= 1000 ? `${(w / 1000).toFixed(2)} kW` : `${Math.round(w)} W`, [sym("bolt"), " ", t("Leistung")], "", "", t("Aktuelle Leistung der Steckdose")));
  }
  c.temps.hidden = !c.temps.childElementCount;

  // filament: one box per printer with the AMS / box climate in its header and the spools below
  const climate = amsClimate(p);
  // the external spool (holder on the back) is not part of the AMS: shown after a divider
  const fil = (f) => el("span", { class: `chip fil${f.active ? " active" : ""}`,
    title: [slotName(f.slot), f.vendor, f.remain != null ? t("{0} % übrig", f.remain) : ""].filter(Boolean).join(" · ") },
    spoolIcon(f.color, { size: 22, empty: !f.type, fill: f.remain != null ? f.remain / 100 : 1 }),
    f.type || t("leer"));
  const inner = p.filaments.filter((f) => String(f.slot) !== "Ext").map(fil);
  const ext = p.filaments.filter((f) => String(f.slot) === "Ext").map(fil);
  const spools = [...inner, ...(ext.length ? [el("span", { class: "fil-ext" }, el("small", {}, t("Extern")), ...ext)] : [])];
  c.fils.replaceChildren(...(climate.length || spools.length ? [el("div", { class: "fil-box" },
    climate.length ? el("div", { class: "fil-box-head" }, ...climate) : "",
    spools.length ? el("div", { class: "fil-box-spools" }, ...spools) : "")] : []));
  c.fils.hidden = !c.fils.childElementCount;

  // detailed layout: values on the camera image and the slots as large spools (hidden by CSS in the compact layout).
  // Only the overview cards have these parts – the printer details use the same function without them.
  if (c.ovl) updateDetailedParts(c, p, showProgress);
  updateCardRest(c, p);
}

function updateDetailedParts(c, p, showProgress) {
  c.pct.textContent = showProgress ? `${Math.round(p.progress)} %` : "";
  const active = ACTIVE.includes(p.state);
  c.ovl.replaceChildren(
    el("div", { class: "ovl-left" }, ...p.temps.map((tp) => el("span", { class: `ovl-chip${tp.active ? " on" : ""}` },
      el("small", {}, tempLabel(tp.label)),
      el("b", {}, tp.cur === null ? "–" : `${Math.round(tp.cur)}°`),
      tp.target ? el("small", {}, `/${Math.round(tp.target)}°`) : ""))),
    active && p.remaining_s != null ? el("div", { class: "ovl-time" }, el("b", {}, fmtDuration(p.remaining_s)),
      el("small", {}, t("fertig ca. {0}", fmtEta(p.remaining_s)))) : "",
    active && p.total_layers ? el("div", { class: "ovl-layer" }, t("Schicht {0}/{1}", p.layer ?? 0, p.total_layers)) : "",
    p.power?.watts != null && p.power.on !== false ? el("div", { class: "ovl-right" }, el("span", { class: "ovl-chip" },
      el("small", {}, t("Leistung")), el("b", {}, `${Math.round(p.power.watts)} W`))) : "");
  buildSlots(c.slots, p);
}

// filament slots as large spools (+ AMS climate): overview «detailed» and printer details
// AMS / box climate as one line per unit: «AMS temp · humidity · battery» (cards, detailed overview, details)
function amsClimate(p) {
  const climate = [];
  for (const a of p.ams || []) {
    const parts = [];
    const humMax = Number(p.ams_hum_max) || 30;
    const own = a.src === "ha";
    const show = (k) => own ? a.configured?.[k] : a[k] != null;
    if (show("temp")) parts.push(el("span", {}, sym("thermo", { level: a.temp != null ? a.temp / 60 : null }), ` ${a.temp != null ? a.temp.toFixed(1) + "°" : "–"}`));
    if (show("hum")) parts.push(el("span", { class: a.hum != null && a.hum > humMax ? "bad" : "", title: t("Warnung ab {0} %", humMax) },
      sym("drop", { level: a.hum, warn: a.hum != null && a.hum > humMax }), ` ${a.hum != null ? Math.round(a.hum) + " %" : "–"}`));
    else if (!own && a.hum_level) parts.push(el("span", { title: t("Feuchtigkeitsstufe vom AMS (1–5)") }, sym("drop", { level: a.hum_level * 20 }), " ", t("Stufe {0}", a.hum_level)));
    if (show("bat")) parts.push(el("span", { class: a.bat != null && a.bat < 20 ? "bad" : "", title: t("Batterie des Sensors") },
      sym("battery", { level: a.bat }), ` ${a.bat != null ? Math.round(a.bat) + " %" : "–"}`));
    if (parts.length) climate.push(el("span", { class: "fil-climate", title: `${a.name} · ${own ? t("eigener Sensor (Home Assistant)") : t("Werte vom AMS")}` },
      el("b", {}, a.name), ...parts));
  }
  return [...climate, ...dryerClimate(p)];
}

// filament dryer at the printer (Flashforge VDS with OpenCreator): one entry per chamber, like the AMS climate
const DRYER_STATE = { drying: "trocknet", paused: "pausiert", idle: "bereit", offline: "nicht verbunden" };
function dryerClimate(p) {
  return (p.dryer?.chambers || []).map((ch) => {
    const parts = [el("span", { class: `dryer-state ${ch.state}` }, t(DRYER_STATE[ch.state] || ch.state))];
    if (ch.temp != null) parts.push(el("span", {}, sym("thermo", { level: ch.temp / 90 }), ` ${Math.round(ch.temp)}°`));
    if (ch.hum != null) parts.push(el("span", {}, sym("drop", { level: ch.hum }), ` ${Math.round(ch.hum)} %`));
    if (ch.left_min) parts.push(el("span", { title: t("Restzeit") }, sym("clock"), ` ${fmtDuration(ch.left_min * 60)}`));
    return el("span", { class: "fil-climate dryer", title: t("Trockner, Kammer {0}", ch.id) }, el("b", {}, `VDS ${ch.id}`), ...parts);
  });
}

// dryer controls on the printer details: chamber, material, start / pause / stop (macros of OpenCreator)
function dryerControls(d, p) {
  const dr = p.dryer;
  d.dryerSec.hidden = !dr;
  if (!dr) return;
  if (!d.dryerBox.childElementCount) {
    const run = async (action, btn) => {
      btn.disabled = true;
      try {
        await api(`api/printers/${encodeURIComponent(p.id)}/dryer`, { method: "POST",
          json: { action, chamber: d.dryerChamber.value, material: d.dryerMat.value } });
        toast(t("Befehl an den Trockner gesendet"), "ok");
      } catch (e) { toast(e.message, "bad"); }
      btn.disabled = false;
    };
    d.dryerChamber = el("select", { "aria-label": t("Kammer") },
      el("option", { value: "AB" }, t("Beide Kammern")), el("option", { value: "A" }, t("Kammer {0}", "A")), el("option", { value: "B" }, t("Kammer {0}", "B")));
    d.dryerMat = el("select", { "aria-label": t("Material") }, ...dr.materials.map((m) => el("option", { value: m }, m)));
    const start = el("button", { class: "btn", onclick: (e) => run("start", e.currentTarget) }, icon(ICONS.play), t("Trocknen"));
    const pause = el("button", { class: "btn", onclick: (e) => run("pause", e.currentTarget) }, icon(ICONS.pause), t("Pause"));
    const stop = el("button", { class: "btn danger", onclick: (e) => run("stop", e.currentTarget) }, icon(ICONS.stop), t("Stopp"));
    d.dryerBtns = [start, pause, stop];
    d.dryerBox.append(el("div", { class: "dryer-ctl" }, d.dryerChamber, d.dryerMat, start, pause, stop),
      el("p", { class: "note" }, t("Temperatur und Dauer kommen aus der Material-Vorlage von OpenCreator. Weiter nach einer Pause: neu starten.")));
  }
  for (const b of d.dryerBtns) b.disabled = !dr.connected || !p.online;
}

function buildSlots(box, p) {
  box.replaceChildren();
  const tileOf = (f) => el("div", {
    class: `slot${f.active ? " active" : ""}${f.type ? "" : " empty"}${String(f.slot) === "Ext" ? " ext" : ""}`,
    title: [f.vendor, f.type].filter(Boolean).join(" · ") },
    el("div", { class: "slot-spool" }, spoolIcon(f.color, { size: 72, empty: !f.type, fill: f.remain != null ? f.remain / 100 : 1 })),
    el("b", {}, f.type || t("leer")),
    // remaining amount (if the printer reports it) in its own line, so nothing covers the spool
    el("small", {}, [f.remain != null && f.type ? `${f.remain} %` : "", slotName(f.slot)].filter(Boolean).join(" · ")));
  const climate = amsClimate(p);
  if (p.filaments.length || climate.length) {
    // same as the compact card: one box, climate on top, spools below; the external spool after a divider
    box.append(el("div", { class: "fil-box" },
      climate.length ? el("div", { class: "fil-box-head" }, ...climate) : "",
      p.filaments.length ? el("div", { class: "slot-row" }, ...p.filaments.flatMap((f, i) =>
        String(f.slot) === "Ext" && i ? [el("div", { class: "slot-sep" }), tileOf(f)] : [tileOf(f)])) : ""));
  }
  box.hidden = !box.childElementCount;
}

// farm layout: one short line – percent, time left and finish time while printing, otherwise the state
// (only overview cards have it, the detail page uses updateCard too)
function updateFarmRow(c, p) {
  const farmActive = ACTIVE.includes(p.state);
  c.farm.className = `farm-row ${p.state}`;
  c.farm.replaceChildren(...(farmActive
    ? [el("b", {}, `${p.progress ?? 0} %`),
       p.remaining_s != null ? el("b", {}, fmtDuration(p.remaining_s)) : "",
       p.remaining_s != null ? el("span", { class: "eta" }, t("fertig ca. {0}", fmtEta(p.remaining_s))) : ""]
    : [el("span", {}, c.file.textContent && p.state !== "off" && p.online ? (STATE_LABEL[p.state] || p.state) : c.file.textContent)]));
}

function updateCardRest(c, p) {
  // alerts
  c.alerts.innerHTML = "";
  if (p.error) c.alerts.append(el("div", { class: "alert" }, p.error));
  for (const h of p.hms) {
    c.alerts.append(el("div", { class: `alert ${h.severity === "info" ? "warn" : ""}` },
      "HMS ", el("a", { href: h.url, target: "_blank", rel: "noopener" }, h.code)));
  }
  if (p.cmd_message) c.alerts.append(el("div", { class: "alert warn" }, p.cmd_message));
  if (p.plate_busy) {
    c.alerts.append(el("div", { class: "alert plate-busy" }, el("span", {}, t("Platte belegt – bitte räumen")),
      el("button", { type: "button", class: "btn mini", onclick: async (e) => {
        e.stopPropagation();
        e.currentTarget.disabled = true;
        try {
          await api(`api/printers/${encodeURIComponent(p.id)}/plate_clear`, { method: "POST" });
          p.plate_busy = false;
          const lp = lastState?.printers.find((x) => x.id === p.id);
          if (lp) lp.plate_busy = false;
          updateCardRest(c, p);
        } catch (err) { toast(err.message, "bad"); }
      } }, sym("check"), " ", t("Geräumt"))));
  }
  const dueTasks = (p.maintenance || []).filter((m) => m.due);
  if (dueTasks.length) c.alerts.append(el("div", { class: "alert warn" }, sym("wrench", { due: true }), " ", t("Wartung fällig: {0}", dueTasks.map((m) => maintName(m.id)).join(", "))));
  if (p.timelapse && ACTIVE.includes(p.state)) {
    const tl = p.timelapse;
    const toggle = (on) => async (e) => {
      e.stopPropagation();
      e.target.disabled = true;
      try {
        await api(`api/printers/${encodeURIComponent(p.id)}/timelapse`, { method: "POST", json: { on } });
        toast(on ? t("Zeitraffer gestartet") : t("Zeitraffer gestoppt – das Video entsteht am Druckende"), "ok");
      } catch (err) { toast(err.message, "bad"); e.target.disabled = false; }
    };
    c.alerts.append(el("div", { class: "tl-note" },
      tl.active ? [sym("film"), " ", t("Zeitraffer läuft · {0}", tn(tl.frames, "{0} Bild", "{0} Bilder"))]
        : (tl.frames ? [sym("film"), " ", t("Zeitraffer gestoppt · {0}", tn(tl.frames, "{0} Bild", "{0} Bilder"))] : ""),
      el("button", { class: "btn mini", onclick: toggle(!tl.active) },
        tl.active ? [sym("stop"), " ", t("Zeitraffer stoppen")] : [sym("film"), " ", t("Zeitraffer starten")])));
  }

  // actions
  const key = `${p.state}|${p.online}|${p.light}|${p.power?.on}|${p.power?.available}|${p.filter?.on}|${p.filter?.available}|${filterLeft(p)}`;
  if (c.actionKey !== key) {
    c.actionKey = key;
    c.actions.innerHTML = "";
    const canControl = p.online && p.state !== "off";
    if (p.power) c.actions.append(powerBtn(p));
    if (p.filter) c.actions.append(filterBtn(p));
    if (lastState?.test_build && !p.simOf) c.actions.append(testSimBtn(p));
    if (p.state === "off") return;
    if (p.control === "monitor") {
      if (p.light !== null) {
        c.actions.append(actionBtn(p, p.light ? "light_off" : "light_on", t("Licht"), ICONS.light, p.light ? "on" : "", !canControl));
      }
      c.actions.append(el("button", {
        class: "btn", disabled: !canControl, onclick: () => openPrintDialog(p.id),
      }, icon(ICONS.upload), t("Datei hochladen")));
      c.actions.append(el("span", { class: "note monitor-note" }, t("Steuerung über Bambu Handy / Studio")));
      return;
    }
    if (p.state === "paused") {
      c.actions.append(actionBtn(p, "resume", t("Fortsetzen"), ICONS.play, "primary"));
    } else {
      c.actions.append(actionBtn(p, "pause", t("Pause"), ICONS.pause, "", !canControl || p.state !== "printing"));
    }
    c.actions.append(actionBtn(p, "stop", t("Stopp"), ICONS.stop, "danger", !canControl || !ACTIVE.includes(p.state)));
    if (p.light !== null) {
      c.actions.append(actionBtn(p, p.light ? "light_off" : "light_on", t("Licht"), ICONS.light, p.light ? "on" : "", !canControl));
    }
    if (!["creality", "elegoo"].includes(p.type)) c.actions.append(el("button", {
      class: "btn", disabled: !canControl,
      onclick: () => openPrintDialog(p.id),
    }, icon(ICONS.upload), t("Datei drucken")));
  }
}

// external air filter: minutes until it switches off by itself ("" = no timer running)
function filterLeft(p) {
  const s = p.filter?.off_in_s;
  return s === null || s === undefined ? "" : t("{0} min", Math.max(1, Math.ceil(s / 60)));
}
function filterBtn(p) {
  const f = p.filter, left = filterLeft(p);
  return el("button", {
    class: `btn filter-btn ${f.on ? "on" : ""}`, disabled: !f.available || !!p.simOf, "aria-pressed": String(!!f.on),
    title: f.error || (!f.available ? t("Luftfilter nicht erreichbar")
      : f.on ? (left ? t("Luftfilter läuft noch {0}. Klicken = ausschalten", left) : t("Luftfilter ausschalten")) : t("Luftfilter einschalten")),
    onclick: async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      try { await api(`api/printers/${p.id}/filter`, { method: "POST", json: { on: !f.on } }); }
      catch (err) { toast(err.message, "bad"); }
      finally { btn.disabled = false; }
    },
  }, icon(ICONS.air), t("Luftfilter"), left ? ` · ${left}` : "");
}

function powerBtn(p) {
  const on = p.power.on;
  return el("button", {
    class: `btn ${on ? "" : "primary"}`,
    disabled: !p.power.available,
    title: p.power.error || p.power.entity,
    onclick: async (e) => {
      const btn = e.currentTarget;
      if (on && !(await uiConfirm(t("„{0}“ ausschalten?", p.name), { danger: true, ok: t("Ausschalten") }))) return;
      btn.disabled = true;
      try {
        await api(`api/printers/${p.id}/power`, { method: "POST", json: { on: !on } });
      } catch (err) {
        if (err.message.includes("druckt gerade") &&
            (await uiConfirm(t("{0}.\n\nTrotzdem ausschalten?", err.message), { danger: true, ok: t("Ausschalten") }))) {
          try { await api(`api/printers/${p.id}/power`, { method: "POST", json: { on: false, force: true } }); }
          catch (err2) { toast(err2.message, "bad"); }
        } else {
          toast(err.message, "bad");
        }
      } finally {
        btn.disabled = false;
      }
    },
  }, icon(ICONS.power), on ? t("Ausschalten") : on === false ? t("Einschalten") : t("Steckdose ?"));
}

function actionBtn(p, action, label, path, cls = "", disabled = false) {
  return el("button", {
    class: `btn ${cls}`, disabled,
    onclick: async (e) => {
      const btn = e.currentTarget;
      if (action === "stop" && !(await uiConfirm(t("Druck auf „{0}“ wirklich abbrechen?", p.name), { danger: true, ok: t("Stopp") }))) return;
      btn.disabled = true;
      try {
        await api(`api/printers/${p.id}/command`, { method: "POST", json: { action } });
      } catch (err) {
        toast(err.message, "bad");
      } finally {
        setTimeout(() => { btn.disabled = false; }, 1500);
      }
    },
  }, icon(path), label);
}

/* ---------- print dialog ---------- */
function openPrintDialog(printerId) {
  const p = lastState.printers.find((x) => x.id === printerId);
  if (!p) return;
  const dlg = $("#print-dialog");
  $("#print-title").textContent = t("Datei drucken – {0}", p.name);
  const content = $("#print-content");
  content.innerHTML = "";
  const input = el("input", { type: "file", accept: p.file_types.join(","), hidden: true });
  const zone = el("div", { class: "dropzone" },
    el("div", {}, t("Datei hierher ziehen oder klicken")),
    el("div", { class: "note" }, t("Erlaubt: {0}", p.file_types.join(", ")) +
      (p.type === "bambu" ? t(" (in Bambu Studio / OrcaSlicer: „Druckplatte geslict exportieren“)") : "")));
  const progress = el("div", { class: "upload-bar", hidden: true }, el("div"));
  zone.addEventListener("click", () => input.click());
  zone.addEventListener("dragover", (e) => { e.preventDefault(); zone.classList.add("drag"); });
  zone.addEventListener("dragleave", () => zone.classList.remove("drag"));
  zone.addEventListener("drop", (e) => {
    e.preventDefault(); zone.classList.remove("drag");
    if (e.dataTransfer.files[0]) handleFile(e.dataTransfer.files[0]);
  });
  input.addEventListener("change", () => input.files[0] && handleFile(input.files[0]));
  content.append(zone, input, progress);
  dlg.showModal();

  function handleFile(file) {
    const ext = file.name.slice(file.name.lastIndexOf(".")).toLowerCase();
    if (!p.file_types.includes(ext)) { toast(t("{0} kann keine {1}-Dateien drucken", p.name, ext), "bad"); return; }
    zone.hidden = true;
    progress.hidden = false;
    const fd = new FormData();
    fd.append("file", file);
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "api/uploads");
    xhr.setRequestHeader("X-PF-Lang", LANG);
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) progress.firstChild.style.width = `${(e.loaded / e.total) * 100}%`; };
    xhr.onload = () => {
      progress.hidden = true;
      if (xhr.status >= 300) {
        let msg = t("Upload fehlgeschlagen");
        try { msg = JSON.parse(xhr.responseText).detail || msg; } catch { /* keep */ }
        toast(msg, "bad"); zone.hidden = false; return;
      }
      showPrintOptions(p, JSON.parse(xhr.responseText), content, dlg);
    };
    xhr.onerror = () => { toast(t("Upload fehlgeschlagen"), "bad"); zone.hidden = false; progress.hidden = true; };
    xhr.send(fd);
  }
}

// TEST VERSION ONLY: fake a print end / plate state (button «Test» on the card)
function testSimBtn(p) {
  return el("button", { class: "btn test-sim", type: "button", title: t("Test: Druck simulieren"), onclick: (e) => {
    e.stopPropagation();
    const name = el("input", { type: "text", class: "ask-input", placeholder: t("Letzte Datei dieses Druckers"), list: `sim-files-${p.id}` });
    // files that really are on the printer: pick one so «print again» finds it
    const files = el("datalist", { id: `sim-files-${p.id}` });
    const fileHint = el("span", { class: "hint" }, t("Dateien auf dem Drucker werden geladen …"));
    api(`api/test/${encodeURIComponent(p.id)}/files`).then((r) => {
      files.replaceChildren(...(r.files || []).map((f) => el("option", { value: f })));
      fileHint.textContent = r.files?.length ? t("{0} Dateien auf dem Drucker – ins Feld klicken zum Auswählen.", r.files.length)
        : t("Keine Dateien auf dem Drucker gefunden.");
      if (r.folders) {  // what the printer reports per folder (test help)
        fileHint.append(el("pre", { class: "test-folders" }, Object.entries(r.folders).map(([f, v]) =>
          `${f}: ${Array.isArray(v) ? (v.length ? v.join(", ") : "(leer)") : v}`).join("\n")));
      }
    }).catch((err) => { fileHint.textContent = err.message; });
    const run = async (action) => {
      dlg.close();
      try {
        await api(`api/test/${encodeURIComponent(p.id)}/simulate`, { method: "POST",
          headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, filename: name.value }) });
        toast(t("Simuliert"), "ok");
      } catch (err) { toast(err.message, "bad"); }
    };
    const b = (label, action, cls = "") => el("button", { type: "button", class: `btn ${cls}`, onclick: () => run(action) }, label);
    const dlg = el("dialog", { class: "ask-dialog" }, el("div", { class: "dialog-body" },
      el("p", { class: "ask-text" }, el("b", {}, t("Test: {0}", p.name))),
      el("p", { class: "hint" }, t("Nur in der Test-Version. Ein simuliertes Druckende erscheint in der Historie (mit «Erneut drucken») und setzt «Platte belegt».")),
      el("label", { class: "field" }, el("span", {}, t("Datei")), name, files, fileHint),
      el("div", { class: "row-btns test-sim-btns" },
        b(t("Druck fertig"), "finished", "primary"), b(t("Druck fehlgeschlagen"), "failed"), b(t("Druck abgebrochen"), "cancelled")),
      el("div", { class: "row-btns test-sim-btns" },
        b(t("Platte belegt"), "plate_busy"), b(t("Platte frei (wie Druckstart)"), "plate_clear")),
      el("div", { class: "row-btns ask-btns" }, el("button", { type: "button", class: "btn", onclick: () => dlg.close() }, t("Schliessen")))));
    dlg.addEventListener("close", () => dlg.remove());
    document.body.append(dlg);
    dlg.showModal();
  } }, sym("flask"), " ", t("Test"));
}

// print again from the history: the file is read back from the printer, then the normal print dialog
async function reprintJob(j) {
  const p = lastState?.printers.find((x) => x.id === j.printer_id);
  if (!p) return;
  const dlg = $("#print-dialog");
  $("#print-title").textContent = t("Erneut drucken – {0}", p.name);
  const content = $("#print-content");
  content.replaceChildren(el("div", { class: "note" }, t("Datei wird vom Drucker geladen …")));
  dlg.showModal();
  try {
    const info = await api(`api/history/${j.id}/reprint`, { method: "POST" });
    if (dlg.open) showPrintOptions(p, info, content, dlg);
  } catch (e) {
    content.replaceChildren(el("div", { class: "alert" }, e.message));
  }
}

// whole grams, small amounts never as 0
const gramsUp = (g) => (g > 0 && g < 1 ? 1 : Math.round(g));

function backupText(r, b, need, left, from) {
  const slots = b.slots.map(slotName).join(", ");
  if (r.level === "unknown") return t("braucht {0} g, Restmenge unbekannt, Ersatzspule in {1}", need, slots);
  if (b.free_g == null) return t("braucht {0} g, noch {1} g auf der Spule ({2}). Ersatzspule in {3}, Restmenge unbekannt", need, left, from, slots);
  if (r.level === "short") {
    const free = b.source === "printer" ? t("ca. {0}", Math.round(b.free_g)) : Math.round(b.free_g);
    return t("braucht {0} g, noch {1} g auf der Spule ({2}) und {3} g frei auf der Ersatzspule ({4}) – es fehlen {5} g",
      need, left, from, free, slots, Math.ceil(-r.after_g));
  }
  return t(r.level === "low" ? "braucht {0} g, noch {1} g auf der Spule ({2}), reicht mit Ersatzspule ({3}) – danach fast leer"
    : "braucht {0} g, noch {1} g auf der Spule ({2}), reicht mit Ersatzspule ({3})", need, left, from, slots);
}

function filamentCheckRow(r) {
  const need = gramsUp(r.need_g);
  const left = r.source === "printer" ? t("ca. {0}", Math.round(r.left_g)) : Math.round(r.left_g ?? 0);
  const from = r.source === "stock" ? t("laut Filamentlager") : r.source === "printer" ? t("laut Drucker") : "";
  const b = r.backup;  // automatic backup spool of the printer
  const text = b ? backupText(r, b, need, left, from)
    : r.level === "unknown" ? t("braucht {0} g, Restmenge unbekannt", need)
      : r.level === "short" ? t("braucht {0} g, noch {1} g auf der Spule – es fehlen {2} g", need, left, Math.ceil(-r.after_g))
        : r.level === "low" ? t("braucht {0} g, noch {1} g auf der Spule – danach fast leer", need, left)
          : t("braucht {0} g, noch {1} g auf der Spule", need, left);
  const cls = { short: "alert", low: "alert warn" }[r.level] || "note";
  return el("div", { class: cls, "data-level": r.level },
    el("b", {}, `${r.filaments.map((f) => `${f.id}: ${f.type || "?"}`).join(" + ")} (${slotName(r.slot)})`),
    ` ${text}${from && !b ? ` (${from})` : ""}`);
}

function showPrintOptions(p, info, content, dlg) {
  content.innerHTML = "";
  content.append(el("div", {}, el("strong", {}, info.name), el("span", { class: "note" }, `  ${(info.size / 1048576).toFixed(1)} MB`)));
  if (info.error) content.append(el("div", { class: "alert" }, info.error));
  const opts = { plate: 1, use_ams: p.filaments.some((f) => f.slot !== "Ext"), timelapse: false, bed_leveling: true, ams_map: {} };
  let mappingBox = null;

  if (info.kind === "3mf") {
    const sliced = info.plates.filter((pl) => pl.sliced);
    if (!sliced.length) {
      content.append(el("div", { class: "alert" }, t("Diese .3mf enthält keinen G-Code. Bitte im Slicer „Druckplatte geslict exportieren“ (Export plate sliced file) verwenden.")));
    } else {
      opts.plate = (info.plate && sliced.find((pl) => pl.index === info.plate)?.index) || sliced[0].index;
      const plates = el("div", { class: "plates" });
      for (const pl of info.plates) {
        const node = el("div", { class: `plate${pl.sliced ? "" : " disabled"}${pl.index === opts.plate ? " active" : ""}` },
          pl.thumb ? el("img", { src: `api/uploads/${info.token}/thumb/${pl.index}`, alt: "" }) : null,
          el("div", {}, t("Platte {0}", pl.index)),
          pl.prediction_s ? el("div", { class: "note" }, fmtDuration(pl.prediction_s)) : null);
        if (pl.sliced) node.addEventListener("click", () => {
          opts.plate = pl.index;
          $$(".plate", plates).forEach((n) => n.classList.remove("active"));
          node.classList.add("active");
          renderMapping();
          refreshCheck();
        });
        plates.append(node);
      }
      content.append(el("div", { class: "note" }, t("Platte wählen")), plates);
      mappingBox = el("div", { class: "mapping" });
      content.append(mappingBox);
    }
  }

  function renderMapping() {
    if (!mappingBox) return;
    mappingBox.innerHTML = "";
    opts.ams_map = {};
    const plate = info.plates.find((pl) => pl.index === opts.plate);
    if (!opts.use_ams || !plate?.filaments.length) return;
    const slots = p.filaments;
    mappingBox.append(el("div", { class: "note" }, t("Filament-Zuordnung (Slicer → AMS-Slot)")));
    for (const f of plate.filaments) {
      // default: same slot number, or the first slot with matching type
      let def = slots.find((s) => s.slot === f.id && s.type === f.type) || slots.find((s) => s.type === f.type && s.color?.toLowerCase() === f.color?.slice(0, 7).toLowerCase()) || slots.find((s) => s.type === f.type) || slots[f.id - 1];
      const sel = el("select", {}, slots.map((s) => el("option", { value: s.slot === "Ext" ? "ext" : s.slot, selected: def === s }, `${s.slot === "Ext" ? t("Extern") : t("Slot ") + s.slot}: ${s.type || t("leer")}`)));
      opts.ams_map[f.id] = sel.value;
      sel.addEventListener("change", () => { opts.ams_map[f.id] = sel.value; refreshCheck(); });
      mappingBox.append(el("div", { class: "map-row" },
        el("span", { class: "swatch", style: `background:${f.color || "transparent"}` }),
        el("span", {}, `${f.id}: ${f.type || "?"}${f.used_g ? ` (${Math.round(f.used_g)} g)` : ""}`), sym("arrowRight"), sel));
    }
  }

  // AMS options only if the printer has an AMS ("AMS vorhanden"; older settings: not set = show)
  const hasAms = p.has_ams !== false && (p.has_ams || p.filaments.some((f) => /^\d+$/.test(String(f.slot))));
  if (!hasAms) opts.use_ams = false;
  if (p.type === "bambu" && info.kind === "3mf") {
    const check = (label, key) => {
      const cb = el("input", { type: "checkbox", checked: opts[key] });
      cb.addEventListener("change", () => { opts[key] = cb.checked; if (key === "use_ams") { renderMapping(); refreshCheck(); } });
      return el("label", { class: "check" }, cb, label);
    };
    content.append(el("div", { class: "fields" },
      hasAms ? check(t("AMS verwenden"), "use_ams") : null, check(t("Bett nivellieren"), "bed_leveling"), check(t("Zeitraffer"), "timelapse")));
    renderMapping();
  }

  // filament check: only a hint, calculated by the backend for the current choice (see filament_check.py)
  const checkBox = el("div", { class: "mapping filament-check", hidden: true });
  content.append(checkBox);
  let checkRun = 0;
  async function refreshCheck() {
    const run = ++checkRun;
    let res = null;
    try {
      res = await api(`api/printers/${p.id}/filament_check`, { method: "POST",
        json: { token: info.token, plate: opts.plate, use_ams: opts.use_ams, ams_map: opts.ams_map } });
    } catch { /* no hint, printing still works */ }
    if (run !== checkRun) return;  // the choice was changed in the meantime
    const lines = (res?.rows || []).map(filamentCheckRow);
    if (res?.total_g) lines.push(el("div", { class: "note" }, t("Der Druck braucht insgesamt {0} g.", gramsUp(res.total_g))));
    checkBox.replaceChildren(...(lines.length ? [el("div", { class: "note" }, t("Reicht das Filament?")), ...lines] : []));
    checkBox.hidden = !lines.length;
  }
  if (!info.error) refreshCheck();

  if (ACTIVE.includes(p.state)) content.append(el("div", { class: "alert warn" }, t("{0} druckt gerade. Du kannst die Datei nur hochladen.", p.name)));
  if (p.control === "monitor") content.append(el("div", { class: "note" }, t("Nur Überwachung eingestellt: Die Datei wird auf den Drucker geladen. Starten kannst du sie in Bambu Studio oder der Bambu Handy App.")));

  const send = async (start, btn) => {
    btn.disabled = true;
    try {
      const res = await api(`api/printers/${p.id}/print`, { method: "POST", json: { token: info.token, start, ...opts } });
      toast(res.message, "ok");
      dlg.close();
    } catch (err) {
      toast(err.message, "bad");
      btn.disabled = false;
    }
  };
  const canPrint = p.control !== "monitor" && !(info.kind === "3mf" && !info.plates.some((pl) => pl.sliced));
  content.append(el("div", { class: "dialog-actions" },
    el("button", { class: "btn", type: "button", onclick: (e) => send(false, e.currentTarget) }, t("Nur hochladen")),
    el("button", { class: "btn primary", type: "button", disabled: !canPrint || ACTIVE.includes(p.state), onclick: (e) => send(true, e.currentTarget) }, t("Hochladen & drucken"))));
}

/* ---------- cameras view ---------- */
let camerasKey = "";
function camerasStateKey() {
  const room = (cam) => (roomGroupsActive() ? (lastState.printers.find((p) => p.id === cam.printer_id)?.room || "") : "");
  return (lastState?.cameras || []).map((cam) => cam.id + ":" + room(cam) + ":" +
    camPausedText(lastState.printers.find((p) => p.id === cam.printer_id), cam.id)).join("|") +
    (roomGroupsActive() ? "|" + JSON.stringify(lastState.room_groups) + [...roomCollapsed].join(",") : "");
}
// small legend of the brand colours (only the brands of the configured printers)
function renderBrandLegend(node) {
  const have = new Set((lastState?.printers || []).map(brandOf));
  const items = [...PRINTER_BRANDS, ["other", t("Andere")]].filter(([k]) => have.has(k));
  node.hidden = !items.length;
  node.replaceChildren(...items.map(([k, name]) => el("span", { class: `brand-${k}` }, el("i", {}), name)));
}
function renderCameras() {
  camerasKey = camerasStateKey();
  renderBrandLegend($("#camera-legend"));
  const grid = $("#camera-grid");
  detachCameras(grid);
  grid.innerHTML = "";
  const cams = lastState?.cameras || [];
  $("#empty-cameras").hidden = cams.length > 0;
  const printerOf = (cam) => lastState.printers.find((p) => p.id === cam.printer_id);
  const groups = roomGroupsActive() ? groupByRoom(cams, (cam) => printerOf(cam)?.room || "") : [{ id: null, items: cams }];
  for (const g of groups) {
    if (g.id !== null) grid.append(roomHead(g, renderCameras));
    if (g.id !== null && roomCollapsed.has(g.id)) continue;  // folded: no stream
    for (const cam of g.items) {
      const box = el("div", { class: "cam" });
      box.addEventListener("click", () => openCamOverlay(cam.id, cam.name));
      const printer = printerOf(cam);
      grid.append(el("div", { class: `cam-tile${printer ? ` brand-${brandOf(printer)}` : ""}` }, box,
        el("div", { class: "label" }, el("strong", {}, cam.name),
          printer && printer.name !== cam.name ? el("span", {}, printer.name) : null)));
      showCamera(box, printer, cam.id);
    }
  }
}

/* ---------- history ---------- */
async function loadHistory() {
  const filter = $("#history-filter");
  const selected = filter.value;
  filter.innerHTML = "";
  filter.append(el("option", { value: "" }, t("Alle Drucker")));
  for (const p of lastState?.printers || []) filter.append(el("option", { value: p.id, selected: p.id === selected }, p.name));
  // buttons «All · <printer> …», the chosen one underlined in its brand colour
  const pick = (id) => { filter.value = id; filter.dispatchEvent(new Event("change")); };
  $("#history-tabs").replaceChildren(
    el("button", { type: "button", class: filter.value ? "" : "active", onclick: () => pick("") }, t("Alle")),
    ...(lastState?.printers || []).map((p) => el("button", { type: "button",
      class: `brand-${brandOf(p)}${filter.value === p.id ? " active" : ""}`, onclick: () => pick(p.id) }, p.name)));
  $("#history-tabs").hidden = (lastState?.printers || []).length < 2;
  let jobs = [];
  try {
    jobs = await api(`api/history${filter.value ? `?printer_id=${encodeURIComponent(filter.value)}` : ""}`);
  } catch (e) { toast(e.message, "bad"); }

  $("#history-csv").href = `api/history.csv?lang=${LANG}${filter.value ? `&printer_id=${encodeURIComponent(filter.value)}` : ""}`;
  const done = jobs.filter((j) => j.status !== "running");
  const ok = done.filter((j) => j.status === "finished").length;
  const failed = done.filter((j) => j.status === "failed").length;
  const cancelled = done.filter((j) => j.status === "cancelled").length;
  const total = done.reduce((s, j) => s + (j.duration_s || 0), 0);
  const grams = done.reduce((s, j) => s + (j.filament_g || 0), 0);
  const money = done.reduce((s, j) => s + (j.cost || 0), 0);
  const power = done.reduce((s, j) => s + (jobEnergy(j).cost || 0), 0);
  const stats = $("#history-stats");
  stats.innerHTML = "";
  const stat = (v, l, icon) => el("div", { class: "stat" }, icon ? el("i", { "aria-hidden": "true" }, icon) : "", el("b", {}, v), el("span", {}, l));
  stats.append(stat(done.length, t("Drucke"), sym("printer")), stat(done.length ? `${Math.round((ok / done.length) * 100)} %` : "–", t("erfolgreich"), sym("check")),
    stat(failed, t("fehlgeschlagen"), sym("close")), stat(cancelled, t("abgebrochen"), sym("stop")), stat(fmtDuration(total), t("Druckzeit"), sym("clock")),
    stat(grams >= 1000 ? `${(grams / 1000).toFixed(2)} kg` : `${Math.round(grams)} g`, t("Filament"), sym("spool")),
    ...(money ? [stat(fmtCost(money), t("Filamentkosten"), sym("coins"))] : []),
    ...(power ? [stat(fmtCost(power), t("Stromkosten"), sym("bolt"))] : []));

  const list = $("#history-list");
  renderBrandLegend($("#history-legend"));
  list.innerHTML = "";
  if (!jobs.length) list.append(el("div", { class: "empty" }, t("Noch keine Drucke aufgezeichnet.")));
  for (const j of jobs) {
    const thumb = el("div", { class: "thumb" });
    if (j.preview) {
      const psrc = `api/history/${j.id}/preview`;
      thumb.append(el("img", { class: "preview", src: psrc, loading: "lazy", alt: "", title: t("Vorschau"),
        onclick: () => openImageOverlay(psrc, j.filename || "") }));
    }
    if (j.snapshot) {
      const src = `api/history/${j.id}/snapshot.jpg`;
      thumb.append(el("img", { src, loading: "lazy", alt: "", onclick: () => openImageOverlay(src, j.filename || "") }));
    }
    // brand colour of the printer the print came from (like in the settings and the cameras view)
    const jp = (lastState?.printers || []).find((x) => x.id === j.printer_id);
    list.append(el("div", { class: `job${jp ? ` brand-${brandOf(jp)}` : ""}` },
      thumb,
      el("div", {},
        el("div", { class: "title", title: j.filename || "" }, fileLabel(j.filename) || t("Unbekannte Datei")),
        el("div", { class: "sub" }, [`${j.printer_name}`, fmtDate(j.started_at),
          j.status === "running" ? t("läuft seit ") + fmtDuration(Date.now() / 1000 - j.started_at) : fmtDuration(j.duration_s),
          fmtFilament(j.filament_g, j.filament_m, j.cost), fmtEnergy(jobEnergy(j).kwh, jobEnergy(j).cost)].filter(Boolean).join(" · ")),
        j.materials?.length > 1 ? el("div", { class: "sub" }, fmtMaterials(j.materials)) : null,
        j.deducted?.length ? el("div", { class: "sub" }, sym("spool"), " ", t("abgezogen: {0}",
          j.deducted.map((d) => t("{0} {1} g (noch {2} g)", d.label, Math.round(d.g), Math.round(d.left))).join(", "))) : null,
        j.error ? el("div", { class: "err" }, j.error) : null),
      el("div", { class: "right" },
        el("span", { class: `badge ${j.status === "running" ? "printing" : j.status}` }, STATE_LABEL[j.status] || j.status),
        j.reprint ? el("button", { class: "icon-btn", title: t("Erneut drucken"), "aria-label": t("Erneut drucken"),
          onclick: () => reprintJob(j) }, sym("reprint")) : null,
        j.timelapse ? el("button", { class: "icon-btn", title: t("Zeitraffer ansehen"), "aria-label": t("Zeitraffer ansehen"),
          onclick: () => openVideoOverlay(`api/history/${j.id}/timelapse.mp4`, j.filename || "", j.id, loadHistory) }, sym("film")) : null,
        j.timelapse ? el("a", { class: "icon-btn", href: `api/history/${j.id}/timelapse.mp4?download=1`, download: "",
          title: t("Zeitraffer herunterladen"), "aria-label": t("Zeitraffer herunterladen") }, sym("download")) : null,
        el("button", {
          class: "icon-btn", title: t("Eintrag löschen"), "aria-label": t("Eintrag löschen"),
          onclick: async () => {
            if (!(await uiConfirm(t("Eintrag löschen?"), { danger: true, ok: t("Löschen") }))) return;
            await api(`api/history/${j.id}`, { method: "DELETE" });
            loadHistory();
          },
        }, sym("trash")))));
  }
}
$("#history-filter").addEventListener("change", () => { loadHistory(); if (!$("#history-statpanel").hidden) loadStats(); });

/* statistics: per month, printer and material (all prints, not only the last 300) */
$("#history-stats-btn").addEventListener("click", () => {
  const panel = $("#history-statpanel");
  panel.hidden = !panel.hidden;
  if (!panel.hidden) loadStats();
});
async function loadStats() {
  const panel = $("#history-statpanel");
  const pid = $("#history-filter").value;
  let jobs = [];
  try { jobs = await api(`api/history?limit=10000000${pid ? `&printer_id=${encodeURIComponent(pid)}` : ""}`); }
  catch (e) { toast(e.message, "bad"); return; }
  jobs = jobs.filter((j) => j.status !== "running");
  if (!jobs.length) { panel.replaceChildren(el("p", { class: "note" }, t("Noch keine Drucke aufgezeichnet."))); return; }
  const add = (map, key, j, label) => {
    const r = map.get(key) || { label: label ?? key, n: 0, ok: 0, s: 0, g: 0, cost: 0 };
    r.n++; if (j.status === "finished") r.ok++;
    r.s += j.duration_s || 0; r.g += j.filament_g || 0; r.cost += (j.cost || 0) + (jobEnergy(j).cost || 0);
    map.set(key, r);
  };
  // last 12 months
  const months = new Map();
  const now = new Date();
  for (let i = 11; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    months.set(key, { label: d.toLocaleDateString(LOCALE, { month: "short", year: "2-digit" }), n: 0, ok: 0, s: 0, g: 0, cost: 0 });
  }
  const printers = new Map();
  const materials = new Map();
  for (const j of jobs) {
    const d = new Date(j.started_at * 1000);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    if (months.has(key)) add(months, key, j);
    add(printers, j.printer_id, j, j.printer_name);
    for (const m of j.materials || []) {
      const r = materials.get(m.type) || { label: m.type, g: 0, n: 0 };
      r.g += m.g || 0; r.n++;
      materials.set(m.type, r);
    }
  }
  const maxS = Math.max(1, ...[...months.values()].map((m) => m.s));
  const hours = (s) => `${(s / 3600).toFixed(s >= 36000 ? 0 : 1)} h`;
  const grams = (g) => (g >= 1000 ? `${(g / 1000).toFixed(2)} kg` : `${Math.round(g)} g`);
  const bars = el("div", { class: "month-bars" }, [...months.values()].map((m) => el("div", { class: "month",
    title: `${m.label}: ${tn(m.n, "{0} Druck", "{0} Drucke")}, ${hours(m.s)}, ${grams(m.g)}${m.cost ? ", " + fmtCost(m.cost) : ""}` },
    el("span", { class: "val" }, m.s ? hours(m.s) : ""),
    el("div", { class: "col" }, el("div", { class: "fill", style: `height:${(m.s / maxS) * 100}%` })),
    el("span", { class: "lbl" }, m.label))));
  const table = (head, rows) => el("table", { class: "stat-table" },
    el("thead", {}, el("tr", {}, head.map((h) => el("th", {}, h)))),
    el("tbody", {}, rows.map((r) => el("tr", {}, r.map((c) => el("td", {}, c))))));
  const prRows = [...printers.values()].sort((a, b) => b.s - a.s).map((r) => [r.label, String(r.n),
    `${Math.round((r.ok / r.n) * 100)} %`, hours(r.s), grams(r.g), r.cost ? fmtCost(r.cost) : "–"]);
  const totalG = [...materials.values()].reduce((s, m) => s + m.g, 0) || 1;
  const matRows = [...materials.values()].sort((a, b) => b.g - a.g).map((m) => [m.label, grams(m.g),
    `${Math.round((m.g / totalG) * 100)} %`, m.g ? fmtCost(m.g / 1000 * priceFor(m.label)) : "–"]);
  panel.replaceChildren(
    el("h4", { class: "sub-head" }, t("Druckzeit pro Monat")), bars,
    el("div", { class: "stat-grid" },
      el("div", {}, el("h4", { class: "sub-head" }, t("Pro Drucker")),
        table([t("Drucker"), t("Drucke"), t("erfolgreich"), t("Druckzeit"), t("Filament"), t("Kosten")], prRows)),
      matRows.length ? el("div", {}, el("h4", { class: "sub-head" }, t("Pro Material")),
        table([t("Material"), t("Menge"), t("Anteil"), t("Kosten (heutige Preise)")], matRows)) : null));
}

/* ---------- settings ---------- */
let draft = null;
let haServices = null;
let haEntities = { available: false, entities: [], energy: [], cameras: [] };

let settingsLoading = null;   // promise while the settings are being loaded
const settingsLoaded = () => !!draft && $("#settings").childElementCount > 0;
function loadSettings() {
  const run = fetchSettings().finally(() => { if (settingsLoading === run) settingsLoading = null; });
  return (settingsLoading = run);
}
/* back in the app: open settings stay as they are (unsaved input), only a failed first load is tried again */
async function resumeSettings() {
  await settingsLoading;
  if (currentView === "settings" && !settingsLoaded()) showView("settings");
}
async function fetchSettings() {
  try {
    draft = await api("api/config");
    if (haServices === null) haServices = await api("api/notify/services").catch(() => ({ available: false, services: [] }));
    haEntities = await api("api/ha/entities").catch(() => ({ available: false, entities: [], energy: [], cameras: [] }));
  } catch (e) { toast(e.message, "bad"); return; }
  renderSettings();
}

function field(label, obj, key, { type = "text", placeholder = "", hint = "", wide = false, options = null, onchange = null } = {}) {
  let input;
  if (type === "checkbox") {
    input = el("input", { type: "checkbox", checked: !!obj[key] });
    input.addEventListener("change", () => { obj[key] = input.checked; onchange?.(); });
    if (hint) return el("div", { class: "field wide" }, el("label", { class: "check" }, input, label), el("small", {}, hint));
    return el("label", { class: `check${wide ? " field wide" : ""}` }, input, label);
  }
  if (options) {
    input = el("select", {}, options.map(([v, l]) => el("option", { value: v, selected: String(obj[key] ?? "") === String(v) }, l)));
  } else {
    input = el("input", { type, placeholder, value: obj[key] ?? "", autocomplete: "off" });
    if (type === "number") input.step = "any";   // allow decimals, e.g. 0.27 per kWh
  }
  input.addEventListener("input", () => { obj[key] = type === "number" ? Number(input.value) : input.value; });
  input.addEventListener("change", () => { obj[key] = type === "number" ? Number(input.value) : input.value; onchange?.(); });
  return el("label", { class: `field${wide ? " wide" : ""}` }, label, input, hint ? el("small", {}, hint) : null);
}

/* settings are split into sub-tabs (like Filament → Inventory / Brands); the open tab is kept per browser */
const SETTINGS_TABS = [["printers", "Drucker|Abschnitt"], ["cameras", "Kameras"], ["notify", "Benachrichtigungen"],
  ["filament", "Filament & Preise"], ["general", "Allgemein"], ["about", "Über"]];
let settingsTab = (() => {
  try { const v = localStorage.getItem("pd-settings-tab"); return SETTINGS_TABS.some(([k]) => k === v) ? v : "printers"; }
  catch { return "printers"; }
})();
// printer brands with their colour (same everywhere: Bambu green, Klipper white/grey, Creality blue, others violet)
const PRINTER_BRANDS = [["bambu", "Bambu Lab"], ["moonraker", "Klipper / Moonraker"], ["creality", "Creality"], ["elegoo", "Elegoo"]];
const EXPERIMENTAL_BRANDS = [];
// models confirmed by us or by users (same list as in the README)
const TESTED_PRINTERS = {
  bambu: ["X1C", "P1S", "P2S", "X2D"],
  moonraker: ["Snapmaker U1", "Qidi Q2", "Qidi Max 4", "Troodon 2 Pro (Voron 350)", "K1 Max (root, CFS)", "Elegoo Centauri Carbon (nur COSMOS-Firmware, nicht Original-Firmware)"],
  creality: ["K1C"],
  elegoo: ["Centauri Carbon 2"],
};
const brandOf = (p) => (PRINTER_BRANDS.some(([k]) => k === p?.type) ? p.type : "other");

function renderSettings() {
  const outer = $("#settings");
  outer.innerHTML = "";
  const panes = Object.fromEntries(SETTINGS_TABS.map(([k]) => [k, el("div", { class: "settings-pane", "data-pane": k })]));
  const nav = el("nav", { class: "subtabs settings-tabs", role: "tablist" },
    ...SETTINGS_TABS.map(([k, label]) => el("button", { "data-sub": k, onclick: () => showSettingsTab(k) }, t(label))));
  outer.append(nav, ...Object.values(panes));
  // collects the sections; each one is moved into its tab below
  const root = el("div");

  /* printers */
  const pSec = el("div", { class: "settings-section" },
    el("h3", {}, t("Drucker|Abschnitt")),
    el("p", { class: "hint" }, t("Die Drucker werden direkt im Netzwerk angesprochen. Home-Assistant-Integrationen werden nicht benötigt.")));
  // one block per brand (always shown): tested models, its printers, "add" button in the brand colour
  const NEW_PRINTER = {
    bambu: () => ({ id: "", type: "bambu", name: "Bambu Lab", host: "", serial: "", access_code: "", camera: true }),
    moonraker: () => ({ id: "", type: "moonraker", name: "Klipper", url: "", api_key: "", light_object: "", light_on_gcode: "", light_off_gcode: "", camera_url: "" }),
    creality: () => ({ id: "", type: "creality", name: "Creality", host: "", camera: true, camera_url: "" }),
    elegoo: () => ({ id: "", type: "elegoo", name: "Centauri Carbon 2", host: "", access_code: "", camera: true, camera_url: "" }),
  };
  const known = PRINTER_BRANDS.map(([k]) => k);
  for (const [brand, name] of [...PRINTER_BRANDS, ["other", t("Andere")]]) {
    const list = draft.printers.filter((p) => (brand === "other" ? !known.includes(p.type) : p.type === brand));
    if (brand === "other" && !list.length) continue;
    const tested = TESTED_PRINTERS[brand];
    pSec.append(el("div", { class: `brand-group brand-${brand}` },
      el("div", { class: "brand-group-head" },
        el("h4", {}, name, EXPERIMENTAL_BRANDS.includes(brand) ? el("span", { class: "tag" }, t("experimentell")) : null,
          list.length ? el("span", { class: "note" }, ` · ${list.length}`) : null),
        tested ? el("div", { class: "tested" }, el("span", { class: "note" }, t("Getestet:")),
          ...tested.map((m) => el("span", { class: "chip" }, t(m)))) : null,
        tested ? el("p", { class: "note tested-ask" }, t("Dein Drucker fehlt in der Liste? Probier ihn aus oder melde dich auf "),
          el("a", { href: `${REPO_URL}/issues`, target: "_blank", rel: "noopener" }, "GitHub"), t(" oder "),
          el("a", { href: DISCORD_URL, target: "_blank", rel: "noopener" }, "Discord"), ".") : null),
      ...list.map((p) => printerItem(p)),
      NEW_PRINTER[brand] ? el("div", { class: "row-btns" },
        el("button", { class: "btn brand-btn", onclick: () => { draft.printers.push(NEW_PRINTER[brand]()); renderSettings(); } },
          t("+ {0} hinzufügen", name))) : null));
  }
  root.append(pSec);

  /* cameras */
  const cSec = el("div", { class: "settings-section" },
    el("h3", {}, t("Externe Kameras")),
    el("p", { class: "hint" }, t("RTSP-, RTSPS- oder MJPEG-Kameras. Ordnest du eine Kamera einem Drucker zu, erscheint sie zusätzlich auf dessen Karte und wird für Benachrichtigungsbilder verwendet.")));
  const printerOptions = [["", t("– keinem Drucker –")], ...draft.printers.filter((p) => p.id).map((p) => [p.id, p.name])];
  for (const cam of draft.cameras) {
    const owner = draft.printers.find((p) => p.id && p.id === cam.printer_id);
    cSec.append(el("div", { class: `item cam-item${owner ? ` brand-${brandOf(owner)}` : ""}` },
      el("div", { class: "item-head" }, el("span", {}, cam.name || t("Kamera")),
        el("button", { class: "btn danger", onclick: () => { draft.cameras.splice(draft.cameras.indexOf(cam), 1); renderSettings(); } }, t("Entfernen"))),
      el("div", { class: "fields" },
        field(t("Name"), cam, "name"),
        field(t("Stream-URL"), cam, "url", { placeholder: "rtsp://benutzer:passwort@192.168.1.50:554/stream1", wide: true }),
        field(t("Drucker"), cam, "printer_id", { options: printerOptions, onchange: renderSettings }),
        field(t("Einzelbild-URL (JPEG) statt Stream"), cam, "snapshot", { type: "checkbox" }),
        orientFields(cam.id) || el("p", { class: "note field wide" }, t("Bild drehen und spiegeln: nach dem Speichern verfügbar.")))));
  }
  cSec.append(el("div", { class: "row-btns" },
    el("button", { class: "btn", onclick: () => { draft.cameras.push({ id: "", name: "Kamera", url: "", printer_id: "", snapshot: false }); renderSettings(); } }, t("+ Kamera"))));
  root.append(cSec);
  root.append(el("div", { class: "settings-section" }, el("h3", {}, t("Bildrate und Grösse")),
    el("p", { class: "hint" }, t("Gilt für alle Kameras. Weniger Bilder pro Sekunde und eine kleinere Breite entlasten den Rechner.")),
    el("div", { class: "fields" },
      field(t("Kamera-Bilder pro Sekunde"), draft.camera, "fps", { type: "number" }),
      field(t("Kamera max. Breite (px)"), draft.camera, "width", { type: "number" }))));
  root.append(timelapseSection());

  /* room climate */
  if (!draft.rooms) draft.rooms = [];
  const rSec = el("div", { class: "settings-section" },
    el("h3", {}, t("Räume und Raumklima")),
    el("p", { class: "hint" }, t("Räume, in denen die Drucker stehen. Beim Drucker lässt sich ein Raum wählen: Übersicht, Farm-Ansicht und Kameras werden dann nach Raum gruppiert. Optional mit Sensoren aus Home Assistant, z. B. einem Luftqualitäts-Sensor. Die Werte erscheinen beim Raum und werden gelb bzw. rot, wenn es zu feucht wird oder die Luft schlecht ist. Jeder Sensor ist optional.")));
  for (const room of draft.rooms) rSec.append(roomItem(room));
  rSec.append(el("div", { class: "row-btns" },
    el("button", { class: "btn", onclick: () => { draft.rooms.push({ id: newRoomId(), name: t("Druckraum") }); renderSettings(); } }, t("+ Raum"))));
  root.append(rSec);

  /* notifications */
  const n = draft.notify;
  const nSec = el("div", { class: "settings-section" }, el("h3", {}, t("Benachrichtigungen")),
    el("p", { class: "hint" }, t("Mit Kamerabild, über einen notify-Dienst von Home Assistant (z. B. die Companion-App).")));
  const wordsField = field(t("Nur bei diesen Wörtern"), n, "display_words", { wide: true, placeholder: t("leer = alle"),
    hint: t("Durch Komma getrennt. Leer = alle. Slicer und Makros schreiben oft auch normale Texte aufs Display.") });
  wordsField.hidden = !n.on_display_message;
  nSec.append(el("div", { class: "fields" },
    field(t("Bei Fehlern und Warnungen"), n, "on_error", { type: "checkbox",
      hint: t("Bambu Lab: Fehler und Warnungen des Druckers. Klipper: wenn Klipper stoppt oder ein Druck mit einem Fehler endet. Creality und Elegoo: Fehlercodes des Druckers.") }),
    field(t("Wenn ein Druck fertig ist"), n, "on_finish", { type: "checkbox" }),
    field(t("Wenn ein Druck abgebrochen wird"), n, "on_cancel", { type: "checkbox" }),
    field(t("Wenn ein Trockner fertig ist"), n, "on_dryer", { type: "checkbox" }),
    field(t("Wenn Filament knapp wird"), n, "on_low_filament", { type: "checkbox" }),
    field(t("Wenn eine Wartung fällig ist"), n, "on_maintenance", { type: "checkbox" }),
    field(t("Wenn der Luftfilter nach dem Nachlauf ausgeht"), n, "on_filter_off", { type: "checkbox" }),
    field(t("Wenn sich der Luftfilter nicht schalten lässt"), n, "on_filter_error", { type: "checkbox" }),
    field(t("Wenn ein Druck pausiert"), n, "on_pause", { type: "checkbox" }),
    field(t("Kamerabild anhängen"), n, "with_snapshot", { type: "checkbox" }),
    field(t("Bei Meldungen am Druckerdisplay (Klipper)"), n, "on_display_message", { type: "checkbox", hint: t("Texte, die ein Makro oder Plug-in aufs Display schreibt (M117)."),
      onchange: () => { wordsField.hidden = !n.on_display_message; } }),
    wordsField));
  const haFields = el("div", { class: "fields", style: "margin-top:12px" });
  if (haServices?.available) {
    const opts = [["", t("– aus –")], ...haServices.services.map((s) => [s, `notify.${s}`])];
    if (n.ha_service && !haServices.services.includes(n.ha_service)) opts.push([n.ha_service, `notify.${n.ha_service}`]);
    haFields.append(field(t("Home Assistant App"), n, "ha_service", { options: opts, hint: t("z. B. notify.mobile_app_dein_handy") }));
  } else {
    haFields.append(field(t("Home Assistant notify-Dienst"), n, "ha_service", { placeholder: "mobile_app_dein_handy", hint: t("Nur als HA-Add-on oder mit HA_URL/HA_TOKEN verfügbar") }));
  }
  nSec.append(haFields, el("div", { class: "row-btns" },
    el("button", { class: "btn", onclick: async (e) => {
      e.currentTarget.disabled = true;
      try { await saveSettings(false); await api("api/notify/test", { method: "POST" }); toast(t("Testbenachrichtigung gesendet"), "ok"); }
      catch (err) { toast(err.message, "bad"); }
      finally { e.target.disabled = false; }
    } }, t("Speichern & Test senden"))));
  root.append(nSec);

  /* general */
  root.append(priceSection());
  const pwField = field(t("Passwort für direkten Zugriff"), draft.ui, "password", { type: "password", placeholder: t("leer = kein Passwort"), hint: t("Mind. 6 Zeichen. Gilt für den direkten Zugriff über http://<ip>:<port> – dort erscheint dann eine Anmeldeseite (30 Tage angemeldet bleiben). Über die HA-Seitenleiste schützt bereits der HA-Login.") });
  pwField.id = "password-field";
  const g = el("div", { class: "settings-section" }, el("h3", {}, t("Allgemein")),
    el("div", { class: "fields" },
      pwField,
      field("Sprache / Language", draft.ui, "language", { options: [["", t("Automatisch (Browsersprache)")],
        ...Object.entries(LANGUAGES)], hint: t("Gilt auch für Benachrichtigungen.") }),
      field(t("Systemauslastung unten in der Übersicht anzeigen"), draft.ui, "show_system", { type: "checkbox",
        hint: t("CPU, RAM, freier Speicher und Temperaturen des Rechners, auf dem 3D-PrintDash läuft.") }),
      field(t("Nach dem Druck «Platte räumen» bestätigen"), (draft.farm ??= { plate_check: true }), "plate_check", { type: "checkbox",
        hint: t("Nach jedem Druck zeigt die Karte «Platte belegt», bis du «Geräumt» drückst. Praktisch bei mehreren Druckern.") })),
    designFields());
  root.append(g);
  root.append(filterSection());
  root.append(backupSection());

  if (lastState?.auth?.enabled && !lastState?.auth?.ingress) {
    g.append(el("div", { class: "row-btns" }, el("button", { class: "btn", onclick: async () => {
      await fetch("api/logout", { method: "POST" });
      location.href = "login";
    } }, t("Abmelden"))));
  }
  // sort the sections into the tabs (in the order they were built)
  const sec = [...root.children];
  const byTitle = (title) => sec.find((s) => s.querySelector(":scope > h3")?.textContent === title);
  const put = (tab, ...titles) => { for (const ti of titles) { const s = byTitle(t(ti)); if (s) panes[tab].append(s); } };
  put("printers", "Drucker|Abschnitt");
  const camLegend = el("div", { class: "brand-legend" });
  renderBrandLegend(camLegend);
  panes.cameras.append(camLegend);
  put("cameras", "Externe Kameras", "Bildrate und Grösse", "Zeitraffer");
  put("notify", "Benachrichtigungen");
  put("filament", "Filament & Preise");
  put("general", "Allgemein", "Räume und Raumklima", "Luftfilter", "Datensicherung");
  panes.general.append(appInstallSection());
  for (const s of root.children) panes.general.append(s);  // anything not sorted yet stays visible
  panes.about.append(aboutSection(), haIntegrationSection());

  outer.append(el("div", { class: "savebar" },
    el("button", { class: "btn primary", onclick: () => saveSettings(true) }, t("Speichern")),
    el("span", { class: "note" }, t("Beim Speichern werden alle Verbindungen neu aufgebaut."))));
  showSettingsTab(settingsTab);
}

/* button in the warning bar: straight to the password field; open settings are not loaded again (unsaved input) */
async function openPasswordSetting() {
  if (currentView !== "settings" || !(settingsLoading || settingsLoaded())) showView("settings");
  showSettingsTab("general");
  await settingsLoading;
  const input = $("#password-field input");
  if (!input || currentView !== "settings" || settingsTab !== "general") return;   // not loaded, or the user went on
  for (let d = input.closest("details"); d; d = d.parentElement.closest("details")) d.open = true;
  input.focus({ preventScroll: true });
  input.scrollIntoView({ block: "center" });
}

function showSettingsTab(tab) {
  settingsTab = tab;
  try { localStorage.setItem("pd-settings-tab", tab); } catch { /* private mode */ }
  for (const b of document.querySelectorAll(".settings-tabs button")) b.classList.toggle("active", b.dataset.sub === tab);
  for (const p of document.querySelectorAll(".settings-pane")) p.hidden = p.dataset.pane !== tab;
  const bar = $("#settings .savebar");
  if (bar) bar.hidden = tab === "about";
}

/* installable app (PWA): Chrome/Edge offer the install dialog only over HTTPS */
let installPrompt = null;
window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); installPrompt = e; });
window.addEventListener("appinstalled", () => { installPrompt = null; });
function appInstallSection() {
  const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const ingress = !!lastState?.auth?.ingress;
  const sec = el("div", { class: "settings-section" }, el("h3", {}, t("Als App installieren")),
    el("p", { class: "hint" }, t("Eigenes Fenster und Symbol auf dem PC oder Handy, ohne Browserleiste. Alles bleibt lokal.")));
  const hint = (txt) => sec.append(el("p", { class: "hint" }, txt));
  if (standalone) { hint(t("3D-PrintDash läuft bereits als App.")); return sec; }
  if (installPrompt && !ingress) {
    sec.append(el("div", { class: "row-btns" }, el("button", { class: "btn primary", type: "button", onclick: async () => {
      const p = installPrompt; installPrompt = null;
      await p.prompt();
      renderSettings();
    } }, t("Installieren"))));
    return sec;
  }
  const addr = ingress ? "http://<IP>:<Port>" : location.origin + location.pathname.replace(/[^/]*$/, "");
  if (ios) {
    sec.append(el("ol", { class: "hint install-steps" },
      el("li", {}, t("3D-PrintDash direkt öffnen:"), " ", el("code", {}, addr)),
      el("li", {}, t("Safari: Teilen-Knopf → «Zum Home-Bildschirm»."))));
  } else {
    sec.append(el("ol", { class: "hint install-steps" },
      el("li", {}, t("3D-PrintDash direkt öffnen (nicht über die HA-Seitenleiste):"), " ", el("code", {}, addr)),
      el("li", {}, t("Chrome: oben rechts auf ⋮ → «Streamen, speichern und teilen» → «Seite als App installieren…». Ältere Versionen: «Weitere Tools» → «Verknüpfung erstellen» und «Als Fenster öffnen» anhaken.")),
      el("li", {}, t("Edge: oben rechts auf ⋯ → «Apps» → «Diese Seite als App installieren».")),
      el("li", {}, t("Handy (Android): Chrome-Menü → «Zum Startbildschirm hinzufügen»."))));
  }
  hint(t("Die App öffnet immer diese Adresse, funktioniert also nur im Heimnetz (oder über VPN). Unterwegs 3D-PrintDash über die Home-Assistant-Seitenleiste öffnen."));
  return sec;
}

/* about: version and links (GitHub, Discord, report a problem) */
const REPO_URL = "https://github.com/Freaky-Jay-22/3d-printdash";
const DISCORD_URL = "https://discord.gg/kBZ86GXGEA";
function aboutSection() {
  const link = (href, label, desc) => el("a", { class: "about-link", href, target: "_blank", rel: "noopener" },
    el("b", {}, label), el("span", { class: "note" }, desc));
  const v = lastState?.version;
  return el("div", { class: "settings-section" },
    el("h3", {}, "3D-PrintDash"),
    v ? el("p", { class: "hint" }, t("Version {0}", v)) : null,
    el("div", { class: "about-links" },
      link(REPO_URL, "GitHub", t("Anleitung, Neuigkeiten und Quellcode")),
      link(DISCORD_URL, "Discord", t("Fragen stellen und mit anderen austauschen")),
      link(`${REPO_URL}/issues`, t("Problem melden"), t("Fehler oder Wunsch auf GitHub melden")),
      link(`${REPO_URL}/blob/main/printdash/CHANGELOG.md`, t("Änderungen"), t("Was in welcher Version neu ist"))),
    lastState?.test_build ? testBannerSwitch() : null);
}

/* key for the 3D-PrintDash integration in Home Assistant: on Home Assistant OS it is found
   automatically; otherwise (Docker, other computer) enter address and this key */
function haIntegrationSection() {
  const out = el("code", { class: "ha-key" }, "••••••••••••••••");
  let key = "";
  const load = async () => { if (!key) key = (await api("api/ha/v1/token")).token; return key; };
  const show = el("button", { class: "btn", type: "button", onclick: async () => {
    try { out.textContent = await load(); } catch (e) { toast(e.message, "bad"); }
  } }, t("Anzeigen"));
  const copy = el("button", { class: "btn", type: "button", onclick: async () => {
    try { await navigator.clipboard.writeText(await load()); toast(t("Kopiert"), "ok"); } catch (e) { toast(e.message, "bad"); }
  } }, t("Kopieren"));
  const renew = el("button", { class: "btn danger", type: "button", onclick: async () => {
    if (!(await uiConfirm(t("Neuen Schlüssel erzeugen? Die Integration in Home Assistant muss danach neu eingerichtet werden."), { danger: true, ok: t("Neuer Schlüssel") }))) return;
    try { key = (await api("api/ha/v1/token", { method: "POST" })).token; out.textContent = key; toast(t("Neuer Schlüssel erzeugt"), "ok"); }
    catch (e) { toast(e.message, "bad"); }
  } }, t("Neuer Schlüssel"));
  return el("div", { class: "settings-section" },
    el("h3", {}, t("Home-Assistant-Integration")),
    el("p", { class: "hint" }, t("Schlüssel für die 3D-PrintDash-Integration in Home Assistant. Unter Home Assistant OS wird 3D-PrintDash automatisch erkannt. Sonst in der Integration die Adresse von 3D-PrintDash und diesen Schlüssel eintragen.")),
    el("div", { class: "inline-row" }, out, show, copy, renew));
}

// test build only: switch for the orange bar (stored in this browser)
function testBannerSwitch() {
  const cb = el("input", { type: "checkbox" });
  cb.checked = testBannerOff();
  cb.addEventListener("change", () => setTestBannerOff(cb.checked));
  return el("div", { class: "field wide test-switch" }, el("label", { class: "check" }, cb, t("Test-Balken ausblenden")),
    el("small", {}, t("Nur in der Testversion und nur in diesem Browser, z. B. für Bilder und Videos.")));
}

/* backup, restore, import from another installation */
function backupSection() {
  const KEY = { access_code: t("LAN-Zugangscode"), api_key: "API-Key", host: t("IP-Adresse"), serial: t("Seriennummer"),
    url: "URL", camera_url: t("Kamera-URL (optional)") };
  const done = async (r) => {
    let msg = t("Übernommen: {0} Drucker, {1} Spulen, {2} Drucke.", r.printers, r.spools, r.jobs);
    if (r.todo?.length) {
      msg += "\n\n" + t("Bitte in den Einstellungen neu eintragen:") + "\n" +
        r.todo.map((x) => { const [n, k] = x.split(": "); return `• ${n}: ${KEY[k] || k}`; }).join("\n");
    }
    await uiAlert(msg);
    location.reload();
  };
  const ask = () => uiConfirm(t("Alle aktuellen Daten (Einstellungen, Filament, Historie) werden ersetzt. Der jetzige Stand wird vorher automatisch gesichert. Fortfahren?"));
  const file = el("input", { type: "file", accept: ".zip,application/zip", hidden: true });
  file.addEventListener("change", async () => {
    const f = file.files[0];
    file.value = "";
    if (!f || !(await ask())) return;
    const fd = new FormData();
    fd.append("file", f);
    toast(t("Wird wiederhergestellt …"));
    try {
      const r = await fetch("api/backup/restore", { method: "POST", body: fd, headers: { "X-PF-Lang": LANG } });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.detail || t("Fehler {0}", r.status));
      await done(d);
    } catch (e) { toast(e.message, "bad"); }
  });
  const imp = { url: "", password: "" };
  const impBtn = el("button", { class: "btn", type: "button", onclick: async () => {
    if (!imp.url.trim()) { toast(t("Bitte die Adresse der anderen Installation angeben"), "bad"); return; }
    if (!(await ask())) return;
    impBtn.disabled = true;
    toast(t("Daten werden geholt, das kann einen Moment dauern …"));
    try { await done(await api("api/backup/import", { method: "POST", json: imp })); }
    catch (e) { toast(e.message, "bad"); }
    finally { impBtn.disabled = false; }
  } }, t("Übernehmen"));
  return el("div", { class: "settings-section" },
    el("h3", {}, t("Datensicherung")),
    el("p", { class: "hint" }, t("Sichert Einstellungen, Filamentbestand, Wartung und Historie mit Bildern in eine Zip-Datei. Die Datei enthält auch Zugangscodes, bitte sicher aufbewahren.")),
    el("div", { class: "row-btns" },
      el("a", { class: "btn primary", href: "api/backup", download: "" }, t("Backup herunterladen")),
      el("button", { class: "btn", type: "button", onclick: () => file.click() }, t("Backup wiederherstellen …")), file),
    el("h4", { class: "sub-head", style: "margin-top:18px" }, t("Von anderer Installation übernehmen")),
    el("p", { class: "hint" }, t("Holt alle Daten direkt von einer laufenden Installation, z. B. einer älteren Version. Zugangscodes werden dabei nicht übertragen und müssen danach neu eingetragen werden.")),
    el("div", { class: "fields" },
      field(t("Adresse"), imp, "url", { placeholder: "http://192.168.1.10:8090", hint: t("Direkter Zugriff mit Port, nicht über die HA-Seitenleiste") }),
      field(t("Passwort"), imp, "password", { type: "password", placeholder: t("falls gesetzt") })),
    el("div", { class: "row-btns" }, impBtn));
}

function filamentSettings() {
  const f = draft.filament = draft.filament || { deduct_usage: false, low_warn_g: 100 };
  f.check_before_print = f.check_before_print !== false;  // older settings without the value: on
  f.source = f.source || "own";
  f.spoolman_prices = f.spoolman_prices || "spoolman";
  const box = el("div", { class: "pgroup" });
  const render = () => box.replaceChildren(
    el("h4", { class: "sub-head" }, t("Bestand")),
    el("div", { class: "fields" },
      field(t("Filamentbestand führen in"), f, "source", { wide: true, onchange: render, options: [
        ["own", t("3D-PrintDash (eigener Bestand)")],
        ["sync", t("Abgleich mit Spoolman (beide gleich halten)")],
        ["spoolman", t("Spoolman (nur anzeigen)")]],
        hint: f.source === "spoolman"
          ? t("Die Spulen kommen aus Spoolman und werden hier nur angezeigt. 3D-PrintDash zieht nichts ab, das macht Spoolman (z. B. über Moonraker). Dein eigener Bestand bleibt gespeichert, falls du zurückwechselst.")
          : f.source === "sync"
            ? t("Spulen aus Spoolman erscheinen hier, neue Spulen von hier kommen nach Spoolman. Verschieben, Ändern und der Verbrauch nach jedem Druck werden in Spoolman übernommen. Was es bisher nur hier gibt, kannst du unter Filament nach Spoolman übertragen.")
            : t("Spoolman ist eine eigene App zur Spulenverwaltung. Nutzt du sie schon, kannst du sie hier verbinden.") }),
      f.source !== "own" ? spoolmanUrlField(f) : null,
      f.source !== "own" ? field(t("Preise"), f, "spoolman_prices", { wide: true, onchange: render, options: [
        ["spoolman", t("Preise aus Spoolman übernehmen")],
        ["own", t("Preise in 3D-PrintDash festlegen")]],
        hint: (f.spoolman_prices || "spoolman") === "spoolman"
          ? t("Jedes Material bekommt den Preis pro kg aus Spoolman (Durchschnitt, wenn mehrere Filamente dasselbe Material haben). Änderungen hier unter „Materialpreise“ werden beim nächsten Abgleich überschrieben.")
          : t("Es gilt deine Preisliste unter „Materialpreise“, aus Spoolman wird nichts übernommen.")
            + (f.source === "sync" ? " " + t("Filamente in Spoolman ohne Preis bekommen deinen Preis.") : "") }) : null,
      f.source === "sync" ? field(t("Verbrauch von Klipper-Druckern nicht an Spoolman melden"), f, "spoolman_skip_klipper", { type: "checkbox",
        hint: t("Einschalten, wenn Moonraker selbst schon an Spoolman meldet – sonst wird doppelt abgezogen.") }) : null,
      field(t("Filament vor dem Druck prüfen"), f, "check_before_print", { type: "checkbox",
        hint: t("Zeigt im Druckdialog, ob das Filament auf der gewählten Spule reicht. Nur ein Hinweis, drucken kannst du immer.") }),
      f.source === "spoolman" ? null : field(t("Verbrauch nach jedem Druck vom Bestand abziehen"), f, "deduct_usage", { type: "checkbox",
        hint: t("Zieht die Gramm laut Slicer von den Spulen ab, die während des Drucks aktiv waren (bei Abbruch anteilig). Eine neue Spule wird dabei zu „angefangen“. Funktioniert nur für Spulen, die im Bestand erfasst und im Drucker erkannt sind.") }),
      field(t("Als knapp markieren unter (g)"), f, "low_warn_g", { type: "number", placeholder: "100",
        hint: t("Angefangene Spulen mit weniger Restgewicht werden im Bestand markiert. 0 = aus.") })));
  render();
  return box;
}

// Spoolman address with a connection test
function spoolmanUrlField(f) {
  const out = el("small", {});
  const test = el("button", { class: "btn", type: "button", onclick: async () => {
    out.textContent = t("Prüfe …");
    out.className = "";
    try {
      const r = await api("api/spoolman/check", { method: "POST", json: { url: f.spoolman_url || "" } });
      out.replaceChildren(sym("check", { state: "ok" }), " ", t("Verbunden – Spoolman {0}, {1}", r.version, tn(r.spools, "{0} Spule", "{0} Spulen")));
      out.className = "ok";
    } catch (e) {
      out.replaceChildren(sym("close", { state: "bad" }), " ", e.message);
      out.className = "bad";
    }
  } }, t("Verbindung testen"));
  const input = el("input", { value: f.spoolman_url || "", placeholder: "http://192.168.1.10:7912", autocomplete: "off" });
  input.addEventListener("input", () => { f.spoolman_url = input.value.trim(); });
  return el("label", { class: "field wide" }, t("Adresse von Spoolman"),
    el("div", { class: "inline-row" }, input, test),
    el("small", {}, t("Mit Port, wie du Spoolman im Browser öffnest. Übernommen wird mit «Speichern» unten.")), out);
}

// run-on time of the air filter per material (used by printers set to «depending on the filament»)
function filterSection() {
  const a = draft.airfilter = draft.airfilter || {};
  a.default_minutes ??= 30;
  a.minutes ||= {};
  const num = (label, obj, key) => {
    const inp = el("input", { type: "number", min: 0, step: 1, value: obj[key] ?? "" });
    inp.addEventListener("input", () => { if (inp.value === "") delete obj[key]; else obj[key] = Math.max(0, Number(inp.value) || 0); });
    return el("label", { class: "field" }, label, inp);
  };
  const names = [...new Set(["PLA", "PETG", "TPU", "ABS", "ASA", "PC", "PA", ...Object.keys(a.minutes)])];
  return el("div", { class: "settings-section" }, el("h3", {}, t("Luftfilter")),
    el("p", { class: "note" }, t("So viele Minuten läuft der Luftfilter nach dem Druck weiter, wenn beim Drucker «Je nach Filament» gewählt ist. Bei mehreren Materialien zählt die längste Zeit. Es sind Richtwerte, passe sie an deinen Filter und Raum an.")),
    el("div", { class: "fields filter-minutes" }, names.map((n) => num(n, a.minutes, n)), num(t("Andere Materialien"), a, "default_minutes")));
}

function priceSection() {
  const c = draft.costs = draft.costs || {};
  if (c.default_price_per_kg === undefined) c.default_price_per_kg = c.filament_price_per_kg ?? 25;
  c.currency = c.currency || "";   // "" = automatic from the browser's region
  if (!c.materials || typeof c.materials !== "object") {
    c.materials = { PLA: 25, PETG: 25, "PETG-CF": 40, ABS: 25, "ABS-CF": 45, ASA: 30, "ASA-CF": 45, TPU: 40 };
  }
  // edit as a list so names can be changed, then write back as an object
  const rows = Object.entries(c.materials).map(([name, price]) => ({ name, price }));
  const sync = () => {
    c.materials = {};
    for (const r of rows) if (r.name.trim()) c.materials[r.name.trim().toUpperCase()] = Number(r.price) || 0;
  };
  const list = el("div", { class: "price-list" });
  const render = () => {
    list.innerHTML = "";
    for (const r of rows) {
      const name = el("input", { value: r.name, placeholder: t("z. B. PA-CF"), "aria-label": t("Material") });
      const price = el("input", { type: "number", step: "0.5", min: "0", value: r.price, "aria-label": t("Preis pro kg") });
      name.addEventListener("input", () => { r.name = name.value; sync(); });
      price.addEventListener("input", () => { r.price = price.value; sync(); });
      list.append(el("div", { class: "price-row" }, name, price, el("span", { class: "note" }, `${c.currency || guessCurrency()}/kg`),
        el("button", { class: "icon-btn", type: "button", title: t("Entfernen"), "aria-label": t("Entfernen"),
          onclick: () => { rows.splice(rows.indexOf(r), 1); sync(); render(); } }, sym("close"))));
    }
  };
  render();
  // the list of material prices opens in its own window, so the page stays short with many materials
  const count = el("span", { class: "note" });
  const showCount = () => { count.textContent = ` · ${tn(Object.keys(c.materials).length, "{0} Material", "{0} Materialien")}`; };
  showCount();
  const dlg = el("dialog", { class: "price-dialog" }, el("form", { method: "dialog", class: "dialog-body" },
    el("div", { class: "dialog-head" }, el("h3", {}, t("Materialpreise")),
      el("button", { class: "icon-btn", value: "close", "aria-label": t("Schliessen") }, sym("close"))),
    el("p", { class: "hint" }, t("Preis pro kg je Material. Varianten wie „PLA Basic“ oder „PETG HF“ zählen zum Grundmaterial, „PETG CF“ zu PETG-CF. Alles andere nutzt den Standardpreis. Neue Materialien unter Filament → Marken erscheinen hier automatisch. Die Kosten werden beim Druckende gespeichert.")),
    ...((draft.filament?.source || "own") !== "own" && (draft.filament?.spoolman_prices || "spoolman") === "spoolman"
      ? [el("p", { class: "hint warn" }, t("Preise kommen aus Spoolman: Materialien mit Preis in Spoolman werden beim nächsten Abgleich überschrieben. Selbst festlegen: unter „Bestand“ bei „Preise“ umstellen."))] : []),
    list,
    el("div", { class: "row-btns" },
      el("button", { class: "btn", type: "button", onclick: () => { rows.push({ name: "", price: c.default_price_per_kg }); render(); $$("input", list).at(-2)?.focus(); } }, t("+ Material")),
      el("button", { class: "btn", type: "button", title: t("Ergänzt alle Materialien, die bei den Marken erfasst sind und hier noch fehlen"), onclick: async () => {
        try {
          const f = await api("api/filament");
          const norm = (s) => String(s || "").toUpperCase().replace(/[\s_/]+/g, "-");
          const have = new Set(rows.map((r) => norm(r.name)));
          const fresh = [];
          for (const b of f.brands || []) for (const m of b.materials || []) {
            const name = String(m).trim().toUpperCase();
            if (name && !have.has(norm(name))) { have.add(norm(name)); fresh.push({ name, price: priceFor(name) }); }
          }
          if (!fresh.length) { toast(t("Alle Materialien der Marken sind schon da"), "ok"); return; }
          rows.push(...fresh); sync(); render();
          toast(t("{0} hinzugefügt – bitte unten speichern", fresh.map((x) => x.name).join(", ")), "ok");
        } catch (e) { toast(e.message, "bad"); }
      } }, t("Aus Marken übernehmen"))),
    el("p", { class: "note" }, t("Übernommen wird mit «Speichern» unten auf der Seite.")),
    el("div", { class: "dialog-actions" }, el("button", { class: "btn primary", value: "close" }, t("Fertig")))));
  dlg.addEventListener("close", () => { showCount(); dlg.remove(); });
  return el("div", { class: "settings-section" },
    el("h3", {}, t("Filament & Preise")),
    filamentSettings(),
    el("div", { class: "pgroup" },
      el("h4", { class: "sub-head" }, t("Preise")),
      el("div", { class: "row-btns" },
        el("button", { class: "btn", type: "button", onclick: () => { document.body.append(dlg); render(); dlg.showModal(); } },
          t("Materialpreise bearbeiten")), count),
      el("div", { class: "fields", style: "margin-top:12px" },
      field(t("Standardpreis pro kg (andere Materialien)"), c, "default_price_per_kg", { type: "number" }),
      field(t("Strompreis pro kWh"), c, "electricity_price_per_kwh", { type: "number", placeholder: "0",
        hint: t("Für die Stromkosten pro Druck (Energiezähler der Steckdose, Tab «Drucker» → Weitere Optionen). 0 = aus.") }),
      currencyField(c, render))));
}

// currency: automatic, a common one from the list, or any other text
function currencyField(c, onchange) {
  const OTHER = "__other__";
  const known = !c.currency || CURRENCIES.includes(c.currency);
  const sel = el("select", {},
    el("option", { value: "" }, t("Automatisch ({0})", guessCurrency())),
    CURRENCIES.map((x) => el("option", { value: x }, x)),
    el("option", { value: OTHER }, t("Andere …")));
  sel.value = known ? c.currency : OTHER;
  const txt = el("input", { value: known ? "" : c.currency, placeholder: t("z. B. HUF oder Fr."), maxlength: "8", hidden: known });
  const example = el("small", {});
  const upd = () => { example.textContent = `${t("Beispiel")}: ${fmtMoney(12.5, c.currency)}`; onchange?.(); };
  sel.addEventListener("change", () => {
    txt.hidden = sel.value !== OTHER;
    c.currency = sel.value === OTHER ? txt.value.trim() : sel.value;
    if (sel.value === OTHER) txt.focus();
    upd();
  });
  txt.addEventListener("input", () => { c.currency = txt.value.trim(); upd(); });
  example.textContent = `${t("Beispiel")}: ${fmtMoney(12.5, c.currency)}`;
  return el("label", { class: "field" }, t("Währung"), el("div", { class: "pick-or-type" }, sel, txt), example);
}

let haBambu = null;

function bambuControlFields(p) {
  p.ha_entities = p.ha_entities || {};
  const box = el("div", { class: "fields", style: "margin-top:12px" });
  const wrap = el("div", {}, box);
  const LABELS = { pause: t("Pause-Knopf"), resume: t("Fortsetzen-Knopf"), stop: t("Stopp-Knopf"), light: t("Kammerlicht") };
  const render = () => {
    box.innerHTML = "";
    const imgs = haBambu?.images || [];
    const coverOpts = [["", t("Automatisch{0}", imgs.length ? ` (${(imgs.find((i) => i.cover) || imgs[0]).entity_id})` : "")], ["off", t("Aus")],
      ...imgs.map((i) => [i.entity_id, `${i.name} (${i.entity_id})`])];
    if (p.ha_cover && !coverOpts.some(([v]) => v === p.ha_cover)) coverOpts.push([p.ha_cover, p.ha_cover]);
    box.append(field(t("Vorschaubild-Ersatz aus HA"), p, "ha_cover", { options: coverOpts,
      hint: t("Titelbild der Bambu-Integration, falls der Drucker keins liefert") }));
    box.append(field(t("Steuerung (Pause, Stopp, Licht)"), p, "control", {
      options: [["monitor", t("Nur überwachen (Steuerung über Bambu Handy/Studio)")], ["direct", t("Direkt – nur mit Developer Mode")], ["ha", t("Über Home Assistant (Bambu-Integration)")]],
      onchange: render,
    }));
    if (p.control !== "ha") return;
    if (!haBambu?.available) {
      box.append(el("p", { class: "note field wide" }, haBambu?.error || t("Home Assistant nicht verbunden.")));
      return;
    }
    const guess = haBambu.guess || {};
    for (const key of ["pause", "resume", "stop", "light"]) {
      const list = key === "light" ? (haBambu.lights || []) : (haBambu.buttons || []);
      if (key === "light" && !p.ha_entities.light) p.ha_entities.light = "direct";
      if (!p.ha_entities[key] && guess[key]) p.ha_entities[key] = guess[key];
      // free text with suggestions: any entity id can be typed in
      const listId = `dl-${p.id || "new"}-${key}`;
      const dl = el("datalist", { id: listId },
        key === "light" ? el("option", { value: "direct" }, t("Direkt über den Drucker (wie bisher)")) : null,
        list.map((c) => el("option", { value: c.entity_id }, c.name)));
      const input = el("input", { list: listId, value: p.ha_entities[key] || "", autocomplete: "off",
        placeholder: key === "light" ? t("direct oder light.…") : t("button.…") });
      input.addEventListener("input", () => { p.ha_entities[key] = input.value.trim(); });
      box.append(el("label", { class: "field" }, LABELS[key], input, dl,
        el("small", {}, key === "light" ? t("„direct“ = direkt über den Drucker") : t("Entitäts-ID aus Home Assistant"))));
    }
    if (!(haBambu.buttons || []).length) {
      box.append(el("p", { class: "note field wide" }, t("Keine Knöpfe der Bambu-Integration automatisch gefunden. Trag die Entitäts-IDs von Hand ein (Einstellungen → Geräte & Dienste → Bambu Lab → Entitäten). Deaktivierte Knöpfe musst du dort zuerst aktivieren.")));
    }
  };
  p.control = p.control || "monitor";
  if (haBambu === null) {
    api("api/ha/bambu").then((r) => { haBambu = r; render(); }).catch(() => { haBambu = { available: false }; render(); });
  }
  render();
  return wrap;
}

/* design: light / dark and accent colour, previewed right away */
function designFields() {
  const ui = draft.ui;
  ui.theme = ui.theme || "";
  ui.accent = ui.accent || "";
  ui.tone = ui.tone || "";
  const preview = () => { themePreview = true; applyTheme({ mode: ui.theme, accent: ui.accent, tone: ui.tone }); };
  const known = ACCENTS.some(([v]) => v === ui.accent);
  const sel = el("select", {}, ...ACCENTS.map(([v, l]) => el("option", { value: v }, t(l))),
    el("option", { value: "custom" }, t("Eigene Farbe …")));
  sel.value = known ? ui.accent : "custom";
  const picker = el("input", { type: "color", value: ui.accent || "#38bdf8", hidden: known, "aria-label": t("Eigene Farbe …") });
  const swatch = el("span", { class: "swatch" });
  const upd = () => { swatch.style.background = ui.accent || "var(--accent)"; };
  sel.addEventListener("change", () => {
    picker.hidden = sel.value !== "custom";
    ui.accent = sel.value === "custom" ? picker.value : sel.value;
    upd(); preview();
  });
  picker.addEventListener("input", () => { ui.accent = picker.value; upd(); preview(); });
  upd();
  return el("div", { class: "fields", style: "margin-top:12px" },
    el("div", { class: "field wide" }, el("h4", { class: "sub-head" }, t("Design"))),
    field(t("Hell oder dunkel"), ui, "theme", { options: [["", t("Automatisch (wie das Gerät)")], ["light", t("Hell")], ["dark", t("Dunkel")]],
      onchange: preview }),
    field(t("Farbton im dunklen Design"), ui, "tone", { options: [["", t("Klassisch (dunkelblau)")], ["neutral", t("Neutral (grau/schwarz)")]],
      onchange: preview }),
    el("label", { class: "field" }, t("Akzentfarbe"), el("div", { class: "accent-row" }, sel, picker, swatch),
      el("small", {}, t("Für Knöpfe, Fortschrittsbalken und Markierungen. Vorschau sofort, gilt nach dem Speichern."))));
}

/* timelapse: storage location, kept days, speed */
function timelapseSection() {
  const tl = draft.timelapse = { storage: "data", folder: "3d-printdash/timelapse", fps: 25, keep_days: 30, ...(draft.timelapse || {}) };
  const info = el("div", { class: "tl-info note" });
  const folderWrap = el("div", { class: "field-wrap" });
  let timer = null;
  const check = () => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      info.textContent = t("Prüfe Speicherort …");
      try {
        const r = await api(`api/timelapse/storage?storage=${encodeURIComponent(tl.storage)}&folder=${encodeURIComponent(tl.folder || "")}`);
        const parts = [];
        if (r.writable) {
          parts.push([sym("check", { state: "ok" }), " ", t("Videos werden gespeichert in {0}", r.path)]);
          if (r.free != null) parts.push(t("{0} frei", fmtBytes(r.free)));
          if (r.videos) {
            const mb = r.videos_bytes / 1024 ** 2;
            parts.push(tn(r.videos, "{0} Video", "{0} Videos") + ` (${mb >= 1024 ? fmtBytes(r.videos_bytes) : `${Math.max(1, Math.round(mb))} MB`})`);
          }
          info.className = "tl-info note ok";
        } else {
          parts.push([sym("close", { state: "bad" }), " ", r.root_exists ? t("In {0} kann nicht geschrieben werden.", r.path)
            : t("Diesen Ordner gibt es hier nicht. Videos werden dann intern gespeichert.")]);
          info.className = "tl-info note bad";
        }
        info.textContent = parts.join(" · ");
      } catch (e) { info.textContent = e.message; }
    }, 400);
  };
  const renderFolder = () => {
    folderWrap.replaceChildren(...(tl.storage === "data" ? [] : [field(t("Unterordner"), tl, "folder", {
      placeholder: "3d-printdash/timelapse", onchange: check,
      hint: tl.storage === "media" ? t("Unter /media, z. B. „NAS/3d-druck“ für eine eingebundene NAS") : t("Unter /share") })]));
    folderWrap.querySelector("input")?.addEventListener("input", check);
  };
  renderFolder();
  check();
  // list of all videos: play, download, delete
  const list = el("div", { class: "tl-videos", hidden: true });
  const listBtn = el("button", { class: "btn", type: "button" }, sym("film"), " ", t("Videos verwalten"));
  const loadList = async () => {
    let vids = [];
    try { vids = await api("api/timelapse/videos"); } catch (e) { toast(e.message, "bad"); return; }
    const total = vids.reduce((s, v) => s + v.size, 0);
    const size = (b) => (b >= 1024 ** 3 ? fmtBytes(b) : `${Math.max(1, Math.round(b / 1024 ** 2))} MB`);
    list.replaceChildren(
      el("div", { class: "note" }, vids.length ? `${tn(vids.length, "{0} Video", "{0} Videos")} · ${size(total)}` : t("Noch keine Zeitraffer-Videos.")),
      ...vids.map((v) => {
        const src = `api/history/${v.id}/timelapse.mp4`;
        return el("div", { class: "tl-video" },
          el("div", { class: "tl-video-text" },
            el("b", { title: v.filename || "" }, fileLabel(v.filename) || t("Unbekannte Datei")),
            el("span", { class: "note" }, [v.printer_name, fmtDate(v.started_at), size(v.size)].filter(Boolean).join(" · "))),
          el("button", { class: "icon-btn", title: t("Zeitraffer ansehen"), "aria-label": t("Zeitraffer ansehen"),
            onclick: () => openVideoOverlay(src, v.filename || "", v.id, () => { loadList(); check(); }) }, "▶"),
          el("a", { class: "icon-btn", href: `${src}?download=1`, download: "", title: t("Zeitraffer herunterladen"),
            "aria-label": t("Zeitraffer herunterladen") }, sym("download")),
          el("button", { class: "icon-btn", title: t("Zeitraffer löschen"), "aria-label": t("Zeitraffer löschen"),
            onclick: async () => { if (await deleteTimelapse(v.id)) { loadList(); check(); } } }, sym("trash")));
      }));
  };
  listBtn.addEventListener("click", () => { list.hidden = !list.hidden; if (!list.hidden) loadList(); });
  return el("div", { class: "settings-section" },
    el("h3", {}, t("Zeitraffer")),
    el("p", { class: "hint" }, t("Einschalten pro Drucker im Tab «Drucker» (Weitere Optionen) oder für einzelne Drucke auf der Druckerkarte. Hier legst du fest, wo die Videos gespeichert werden. Für eine NAS: in Home Assistant unter Einstellungen → System → Speicher → „Netzwerkspeicher hinzufügen“ die Freigabe mit der Verwendung „Medien“ einbinden und hier „Medien-Ordner“ wählen. Eine USB-Festplatte schliesst du dafür am Router oder an der NAS an und bindest sie gleich ein (Home Assistant kann USB-Speicher nicht direkt als Medien-Ordner verwenden).")),
    el("div", { class: "fields" },
      field(t("Speicherort"), tl, "storage", { options: [
        ["data", t("Intern")],
        ["media", t("Medien-Ordner (/media)")],
        ["share", t("Freigabe-Ordner (/share)")]], onchange: () => { renderFolder(); check(); } }),
      folderWrap,
      field(t("Videos löschen nach (Tagen)"), tl, "keep_days", { type: "number", placeholder: "30", hint: t("0 = nie löschen") }),
      field(t("Bilder pro Sekunde im Video"), tl, "fps", { type: "number", placeholder: "25", hint: t("Höher = kürzeres, schnelleres Video") })),
    info,
    el("div", { class: "row-btns" }, listBtn),
    list);
}

function roomItem(room) {
  const wrap = el("div", { class: "item" });
  const render = () => {
    const opt = (list, cur) => {
      const o = [["", t("– keiner –")], ...list.map((x) => [x.entity_id, `${x.name}${x.state != null ? ` (${x.state}${x.unit ? " " + x.unit : ""})` : ""}`])];
      if (cur && !o.some(([v]) => v === cur)) o.push([cur, cur]);
      return o;
    };
    const c = climate || {};
    const sensor = (label, key, list, hint = "") => field(label, room, `${key}_entity`, { options: opt(list || [], room[`${key}_entity`]), hint });
    const num = (label, key, placeholder) => field(label, room, key, { type: "number", placeholder });
    const limits = el("details", { class: "room-limits" },
      el("summary", {}, t("Grenzwerte")),
      el("div", { class: "fields" },
        num(t("Luftfeuchtigkeit: rot über (%)"), "hum_max", "60"),
        num(t("Temperatur: rot über (°C, leer = aus)"), "temp_max", ""),
        num(t("VOC: gelb ab (ppb)"), "voc_warn", "250"),
        num(t("VOC: rot ab (ppb)"), "voc_max", "2000"),
        num(t("CO₂: gelb ab (ppm)"), "co2_warn", "1000"),
        num(t("CO₂: rot ab (ppm)"), "co2_max", "1500"),
        num(t("PM2.5: gelb ab (µg/m³)"), "pm25_warn", "15"),
        num(t("PM2.5: rot ab (µg/m³)"), "pm25_max", "35")));
    wrap.replaceChildren(
      el("div", { class: "item-head" }, el("span", {}, room.name || t("Raum")),
        el("button", { class: "btn danger", onclick: () => { draft.rooms.splice(draft.rooms.indexOf(room), 1); renderSettings(); } }, t("Entfernen"))),
      el("div", { class: "fields" },
        field(t("Name"), room, "name", { placeholder: t("Druckraum") }),
        sensor(t("Temperatur"), "temp", c.temperature),
        sensor(t("Luftfeuchtigkeit"), "hum", c.humidity),
        sensor(t("Luftqualität: VOC"), "voc", c.voc),
        sensor(t("Luftqualität: CO₂"), "co2", c.co2),
        sensor(t("Luftqualität: Feinstaub PM2.5"), "pm25", c.pm25),
        sensor(t("Luftdruck"), "pressure", c.pressure),
        sensor(t("Batterie"), "bat", c.battery, t("Listet auch andere %-Sensoren"))),
      limits,
      ...(climate && !climate.available ? [el("p", { class: "note" }, t("Home Assistant nicht verbunden – Sensoren nicht verfügbar."))] : []));
  };
  if (climate === null) {
    api("api/ha/climate").then((r) => { climate = r; render(); }).catch(() => { climate = { available: false }; render(); });
  }
  render();
  return wrap;
}

/* Bambu camera: directly from the printer, normally or in compatibility mode */
/* automatic filament system of a Klipper printer (Qidi Box, Snapmaker U1 toolheads, AFC lanes ...) */
const FILAMENT_SYSTEMS = [["qidi_box", "Qidi Box"], ["cfs", "Creality CFS"], ["snapmaker", "Snapmaker U1"], ["afc", "AFC (Box Turtle, OpenCreator …)"]];
function filamentSystemField(p) {
  const live = (lastState?.printers || []).find((x) => x.id === p.id);
  const found = live?.filament_system;
  const auto = found && (p.filament_system || "auto") === "auto"
    ? t("Automatisch erkennen (erkannt: {0})", found.name) : t("Automatisch erkennen");
  return field(t("Automatisches Filamentsystem"), p, "filament_system", {
    options: [["auto", auto], ...FILAMENT_SYSTEMS.map(([k, n]) => [k, k === "afc" ? `${n} – ${t("experimentell")}` : n]), ["none", t("Keines")]],
    onchange: renderSettings, wide: true,
    hint: t("Zeigt, welche Spule in welchem Fach bzw. Werkzeugkopf steckt, und legt im Filament-Tab einen Lagerort dafür an. Spulen, die beim Ausschalten des Druckers darin stecken, werden dorthin verschoben; nimmst du eine bei laufendem Drucker heraus, kommt sie an ihren alten Ort zurück.") });
}

/* mirror / rotate the image of each camera (printer cameras and external ones) */
function orientText(o) {
  if (!o) return t("unverändert");
  const parts = [];
  if (o.rotate) parts.push(t("{0}° gedreht", o.rotate));
  if (o.flip_h) parts.push(t("horizontal gespiegelt"));
  if (o.flip_v) parts.push(t("vertikal gespiegelt"));
  return parts.join(", ");
}

// orientation of one camera (by its id in the live state); shown at the printer or at the external camera
function orientFields(camId, label) {
  const cam = (lastState?.cameras || []).find((c) => c.id === camId);
  if (!cam) return null;
  if (!draft.camera_orient || typeof draft.camera_orient !== "object") draft.camera_orient = {};
  const box = el("div", { class: "field wide orient" });
  const render = () => {
    const o = draft.camera_orient[cam.id];
    const state = { mode: o?.mode === "manual" ? "manual" : "auto" };
    const fields = el("div", { class: "fields" },
      field(label || t("Bild drehen und spiegeln"), state, "mode", {
        options: [["auto", t("Automatisch ({0})", orientText(cam.auto_orient))], ["manual", t("Eigene Einstellung")]],
        onchange: () => {
          if (state.mode === "manual") {
            draft.camera_orient[cam.id] = { mode: "manual", rotate: cam.auto_orient?.rotate || 0,
              flip_h: !!cam.auto_orient?.flip_h, flip_v: !!cam.auto_orient?.flip_v };
          } else {
            delete draft.camera_orient[cam.id];
          }
          render();
        } }));
    if (state.mode === "manual") {
      fields.append(
        field(t("Drehen"), o, "rotate", { options: [["0", "0°"], ["90", t("90° im Uhrzeigersinn")],
          ["180", "180°"], ["270", t("270° im Uhrzeigersinn")]] }),
        field(t("Horizontal spiegeln"), o, "flip_h", { type: "checkbox" }),
        field(t("Vertikal spiegeln"), o, "flip_v", { type: "checkbox" }));
    }
    box.replaceChildren(fields);
  };
  render();
  return box;
}
// the printer's own cameras (not the external ones assigned to it)
function printerOrient(p) {
  const ext = new Set((draft.cameras || []).map((c) => c.id).filter(Boolean));
  const cams = (lastState?.cameras || []).filter((c) => p.id && c.printer_id === p.id && !ext.has(c.id));
  return cams.map((c) => orientFields(c.id, cams.length > 1 ? t("Bild drehen und spiegeln: {0}", c.name) : null));
}

function cameraSourceFields(p, embedded = false) {
  const wrap = el("div", { class: embedded ? "pgroup pgroup-cont" : "ams-box" });
  p.camera_source = p.camera_source === "compat" ? "compat" : "direct";
  const render = () => {
    const fields = el("div", { class: "fields" },
      field(t("Kamera-Verbindung"), p, "camera_source", { onchange: render, options: [
        ["direct", t("Standard")],
        ["compat", t("Kompatibilitätsmodus")]] }),
      field(t("Kamera-Art"), p, "camera_type", { options: [["", t("Automatisch (nach Seriennummer)")],
        ["rtsp", t("Video-Stream (X1, H2)")], ["jpeg", t("Einzelbilder (P1, A1)")]] }));
    const note = p.camera_source === "compat"
      ? t("Für Kameras, die langsam starten oder verzögert sind (z. B. P2S): schnellerer Start, Verbindung bleibt 60 s offen, geringe Verzögerung, weniger Rechenlast (max. 960 px, 5 Bilder/s).")
      : t("Bei Problemen (Kamera startet langsam, Bild hängt nach) den Kompatibilitätsmodus probieren.");
    wrap.replaceChildren(embedded ? "" : el("h4", { class: "sub-head" }, t("Kamera")), fields, el("p", { class: "note" }, note));
  };
  render();
  return wrap;
}

function amsSensorFields(p) {
  const wrap = el("div", { class: "ams-box" });
  if (!p.ams_source) p.ams_source = (p.ams_temp_entity || p.ams_hum_entity || p.ams_bat_entity) ? "ha" : "ams";
  const render = () => {
    const opt = (list, cur) => {
      const o = [["", t("– keiner –")], ...list.map((x) => [x.entity_id, `${x.name}${x.state != null ? ` (${x.state}${x.unit ? " " + x.unit : ""})` : ""}`])];
      if (cur && !o.some(([v]) => v === cur)) o.push([cur, cur]);
      return o;
    };
    const fields = el("div", { class: "fields" },
      field(t("Quelle"), p, "ams_source", {
        options: [["ams", p.type === "bambu" ? t("Werte vom AMS selbst") : t("Werte von der Box selbst")], ["ha", t("Eigener Sensor (Home Assistant)")]], onchange: render }));
    if (p.ams_source === "ha") {
      fields.append(
        field(t("Temperatur"), p, "ams_temp_entity", { options: opt(climate?.temperature || [], p.ams_temp_entity) }),
        field(t("Luftfeuchtigkeit"), p, "ams_hum_entity", { options: opt(climate?.humidity || [], p.ams_hum_entity) }),
        field(t("Batterie"), p, "ams_bat_entity", { options: opt(climate?.battery || [], p.ams_bat_entity),
          hint: t("Listet auch andere %-Sensoren") }),
        field(t("Anzeigename"), p, "ams_sensor_name", { placeholder: p.type === "bambu" ? "AMS" : "Box" }));
    }
    fields.append(field(t("Warnung ab Feuchte (%)"), p, "ams_hum_max", { type: "number", placeholder: "30" }));
    const extra = [];
    if (p.ams_source === "ha") {
      if (!climate?.available) extra.push(el("p", { class: "note" }, t("Home Assistant nicht verbunden – Sensoren nicht verfügbar.")));
      extra.push(el("div", { class: "row-btns" }, el("button", { class: "btn", type: "button", onclick: async () => {
        try {
          const f = filData || await api("api/filament");
          const hasSensor = (l) => l.temp_entity || l.hum_entity || l.bat_entity;
          const loc = (f.locations || []).find((l) => l.printer_id === p.id && hasSensor(l))
            || (f.locations || []).find((l) => l.in_printer && hasSensor(l)) || (f.locations || []).find(hasSensor);
          if (!loc) { toast(t("Im Filament-Tab hat kein Lagerort Sensoren"), "bad"); return; }
          p.ams_temp_entity = loc.temp_entity || ""; p.ams_hum_entity = loc.hum_entity || ""; p.ams_bat_entity = loc.bat_entity || "";
          render(); toast(t("Übernommen – bitte unten speichern"), "ok");
        } catch (e) { toast(e.message, "bad"); }
      } }, t("Sensoren vom Filament-Tab übernehmen"))));
    }
    wrap.replaceChildren(el("h4", { class: "sub-head" }, p.type === "bambu" ? t("AMS-Klima") : t("Box-Klima")), fields, ...extra);
  };
  if (climate === null) {
    api("api/ha/climate").then((r) => { climate = r; render(); }).catch(() => { climate = { available: false, temperature: [], humidity: [], battery: [] }; render(); });
  }
  render();
  return wrap;
}

const openMore = new WeakSet();  // printers whose "more options" are unfolded (kept while the settings are redrawn)
const PRINTER_TYPE_NAMES = { bambu: "Bambu Lab (LAN)", moonraker: "Klipper / Moonraker", creality: "Creality", elegoo: "Elegoo Centauri Carbon 2" };

// id for a new room, so printers can be assigned before saving (8 hex digits like the server)
const newRoomId = () => Array.from({ length: 8 }, () => Math.floor(Math.random() * 16).toString(16)).join("");
// room of the printer (groups in the overview, farm view and cameras)
function roomField(p) {
  const rooms = (draft.rooms || []).filter((r) => r.id);
  const opts = [["", t("– kein Raum –")], ...rooms.map((r) => [r.id, r.name || t("Raum")])];
  if (p.room && !rooms.some((r) => r.id === p.room)) p.room = "";
  return field(t("Raum"), p, "room", { options: opts,
    hint: rooms.length ? t("Gruppiert die Übersicht und die Kameras nach Raum.") : t("Räume unter Allgemein → «Räume und Raumklima» anlegen.") });
}

// place in the farm: shelf / level (from the bottom) / slot (from the left), shown in the details
function placeFields(p) {
  const num = (label, key) => {
    const inp = el("input", { type: "number", min: 1, max: 99, step: 1, value: p[key] ?? "", placeholder: "–" });
    inp.addEventListener("input", () => { const n = parseInt(inp.value, 10); p[key] = n > 0 ? n : ""; });
    return el("label", { class: "field place-num" }, el("span", {}, label), inp);
  };
  return el("div", { class: "field place-fields" }, el("span", {}, t("Standort in der Farm")),
    el("div", { class: "place-row" }, num(t("Regal"), "shelf"), num(t("Ebene"), "level"), num(t("Platz"), "slot")),
    el("small", { class: "hint" }, t("Ebene von unten, Platz von links gezählt. Leer lassen = freier Platz wird automatisch gewählt.")));
}

function printerItem(p) {
  const remove = el("button", { class: "btn danger", onclick: async () => {
    if (!(await uiConfirm(t("„{0}“ entfernen?", p.name), { danger: true, ok: t("Entfernen") }))) return;
    draft.printers.splice(draft.printers.indexOf(p), 1);
    renderSettings();
  } }, t("Entfernen"));
  const head = el("div", { class: "item-head" },
    el("span", {}, p.name || t("Drucker"), el("span", { class: "tag" }, t(PRINTER_TYPE_NAMES[p.type] || PRINTER_TYPE_NAMES.moonraker))), remove);
  const item = el("div", { class: "item" }, head);
  // a titled block of fields inside the printer; "more" = the less important options, folded but easy to find
  const group = (title, kids, hint) => el("div", { class: "pgroup" },
    title ? el("h4", { class: "sub-head" }, title) : null,
    hint ? el("p", { class: "note" }, hint) : null,
    el("div", { class: "fields" }, ...kids.filter(Boolean)));
  const more = (summary, ...parts) => {
    const d = el("details", { class: "pmore", open: openMore.has(p) || undefined },
      el("summary", {}, t("Weitere Optionen"), el("span", { class: "note" }, ` · ${summary}`)), ...parts);
    d.addEventListener("toggle", () => { if (d.open) openMore.add(p); else openMore.delete(p); });
    return d;
  };
  // maintenance intervals (print hours / days, 0 = off)
  for (const [k, v] of [["maint_clean_h", 100], ["maint_clean_d", 0], ["maint_lube_h", 300], ["maint_lube_d", 0], ["maint_filter_h", 0], ["maint_filter_d", 0]]) {
    if (p[k] === undefined || p[k] === null || p[k] === "") p[k] = v;
  }
  const maintFields = () => [
    field(t("Reinigen alle (Druckstunden)"), p, "maint_clean_h", { type: "number" }),
    field(t("Reinigen alle (Tage)"), p, "maint_clean_d", { type: "number" }),
    field(t("Schmieren alle (Druckstunden)"), p, "maint_lube_h", { type: "number" }),
    field(t("Schmieren alle (Tage)"), p, "maint_lube_d", { type: "number" }),
  ];
  const timelapseFields = () => {
    const cams = (lastState?.cameras || []).filter((c) => p.id && c.printer_id === p.id);
    const opts = [["", t("Automatisch (erste Kamera des Druckers)")], ...cams.map((c) => [c.id, c.name])];
    if (p.timelapse_camera && !cams.some((c) => c.id === p.timelapse_camera)) opts.push([p.timelapse_camera, p.timelapse_camera]);
    return [
      field(t("Zeitraffer aufnehmen"), p, "timelapse", { type: "checkbox",
        hint: t("Bei jedem Druck automatisch: ein Bild pro Schicht, am Ende ein Video in der Historie. Ohne Häkchen lässt sich ein Zeitraffer für einzelne Drucke auf der Druckerkarte starten.") }),
      field(t("Kamera für den Zeitraffer"), p, "timelapse_camera", { options: opts }),
    ];
  };
  /* one choice for where the camera image comes from (keeps the old keys camera / camera_entity / camera_url) */
  const cameraChoice = (autoLabel) => {
    const box = el("div", { class: "field wide cam-choice" });
    const cur = p.camera === false ? "none" : (p.camera_entity ? "ha" : (p.camera_url ? "url" : "auto"));
    const state = { src: cur };
    const draw = () => {
      const opts = [["auto", autoLabel], ["url", t("Eigene Adresse (Stream oder Bild)")], ["none", t("Keine Kamera")]];
      if (haEntities.available || state.src === "ha") opts.splice(1, 0, ["ha", t("Kamera aus Home Assistant")]);
      const row = el("div", { class: "fields" }, field(t("Kamera-Quelle"), state, "src", { options: opts, onchange: () => {
        p.camera = state.src !== "none";
        if (state.src !== "ha") p.camera_entity = "";
        if (state.src !== "url") p.camera_url = "";
        draw();
      } }));
      let hint = t("Die Kamera wird automatisch vom Drucker geholt.");
      if (state.src === "ha") {
        const cams = haEntities.cameras || [];
        const o = [["", t("– bitte wählen –")], ...cams.map((e) => [e.entity_id, `${e.name} (${e.entity_id})`])];
        if (p.camera_entity && !cams.some((e) => e.entity_id === p.camera_entity)) o.push([p.camera_entity, p.camera_entity]);
        row.append(field(t("Kamera-Entität"), p, "camera_entity", { options: o }));
        hint = t("Nützlich, wenn eine Integration die Kamera schon nutzt und der Drucker nur eine Verbindung erlaubt.");
      } else if (state.src === "url") {
        row.append(field(t("Adresse"), p, "camera_url", { placeholder: "rtsp://… / http://…", wide: true }));
        hint = t("Zum Beispiel ein Restream von go2rtc (RTSP), ein MJPEG-Stream oder ein Einzelbild (.jpg).");
      } else if (state.src === "none") hint = t("Für diesen Drucker wird keine Kamera angezeigt.");
      box.replaceChildren(row, el("small", {}, hint));
    };
    draw();
    return box;
  };
  const powerFields = () => {
    const opts = [["", t("– keine –")], ...haEntities.entities.map((e) => [e.entity_id, `${e.name} (${e.entity_id})`])];
    if (p.power_entity && !haEntities.entities.some((e) => e.entity_id === p.power_entity)) opts.push([p.power_entity, p.power_entity]);
    return [
      haEntities.available
        ? field(t("Steckdose (Home Assistant)"), p, "power_entity", { options: opts })
        : field(t("Steckdose (Home Assistant)"), p, "power_entity", { placeholder: "switch.drucker", hint: t("Home Assistant nicht verbunden") }),
      haEntities.available
        ? field(t("Energiezähler (Stromkosten)"), p, "energy_entity", { options: [
            ["", t("Automatisch (Zähler der Steckdose)")], ["none", t("Keiner")],
            ...(haEntities.energy || []).map((e) => [e.entity_id, `${e.name} (${e.entity_id})`]),
            ...(p.energy_entity && p.energy_entity !== "none" && !(haEntities.energy || []).some((e) => e.entity_id === p.energy_entity)
              ? [[p.energy_entity, p.energy_entity]] : [])],
            hint: t("Misst den Strom pro Druck. Den Strompreis stellst du unter «Filament & Preise» ein.") })
        : null,
      field(t("Nach Druckende ausschalten (Min.)"), p, "auto_off_minutes", { type: "number", placeholder: t("0 = nie"), hint: t("Erst wenn Düse und Bett unter 50 °C sind") }),
    ].filter(Boolean);
  };
  // reminder to change a filter (inside the printer or external): off by default, suggests 300 h / 90 days when switched on
  const suggestChange = (h, d) => { if (!(p[h] > 0 || p[d] > 0)) { p[h] = 300; p[d] = 90; } };
  const changeHint = () => t("Je nach Filter alle 1 bis 3 Monate. Richte dich nach den Angaben des Herstellers.");
  const innerFilterFields = () => {
    const box = el("div", { class: "fields", style: "margin-top:12px" });
    const state = { on: p.maint_filter_h > 0 || p.maint_filter_d > 0 };
    const draw = () => box.replaceChildren(
      field(t("Interner Filter: an Wechsel erinnern"), state, "on", { type: "checkbox", hint: changeHint(), onchange: () => {
        if (state.on) suggestChange("maint_filter_h", "maint_filter_d");
        else p.maint_filter_h = p.maint_filter_d = 0;
        draw();
      } }),
      ...(state.on ? [field(t("Internen Filter wechseln nach (Druckstunden)"), p, "maint_filter_h", { type: "number" }),
        field(t("Internen Filter wechseln nach (Tage)"), p, "maint_filter_d", { type: "number" })] : []));
    draw();
    return box;
  };
  const maintGroup = () => {
    const g = group(t("Wartung"), maintFields(), t("Erinnerung nach Druckstunden und/oder Tagen seit dem letzten „Erledigt“. 0 = aus."));
    g.append(innerFilterFields());
    return g;
  };
  const powerGroup = () => group(t("Steckdose und Strom"), powerFields());
  const filterGroup = () => {
    const box = el("div", { class: "fields" });
    const draw = () => {
      const plugs = draft.printers.map((x) => x.power_entity).filter(Boolean);   // never a plug a printer hangs on
      const list = (haEntities.filters || haEntities.entities).filter((e) => !plugs.includes(e.entity_id));
      const opts = [["", t("– keiner –")], ...list.map((e) => [e.entity_id, `${e.name} (${e.entity_id})`])];
      if (p.filter_entity && !list.some((e) => e.entity_id === p.filter_entity)) opts.push([p.filter_entity, p.filter_entity]);
      const kids = [haEntities.available
        ? field(t("Steckdose oder Lüfter des Filters"), p, "filter_entity", { options: opts, onchange: draw })
        : field(t("Steckdose oder Lüfter des Filters"), p, "filter_entity", { placeholder: "switch.luftfilter", hint: t("Home Assistant nicht verbunden"), onchange: draw })];
      if (p.filter_entity) {
        p.filter_auto_on ??= true;
        p.filter_off ||= "fixed";
        if (p.filter_minutes === undefined || p.filter_minutes === null || p.filter_minutes === "") p.filter_minutes = 30;
        kids.push(field(t("Nach dem Druck ausschalten"), p, "filter_off", { onchange: draw, options: [
          ["fixed", t("Nach festen Minuten")], ["material", t("Je nach Filament")], ["never", t("Nie (von Hand)")]],
          hint: p.filter_off === "material" ? t("Minuten pro Material: Tab «Allgemein» → «Luftfilter».") : "" }));
        if (p.filter_off === "fixed") kids.push(field(t("Nachlauf (Min.)"), p, "filter_minutes", { type: "number", hint: t("0 = sofort") }));
        kids.push(field(t("Beim Druckstart einschalten"), p, "filter_auto_on", { type: "checkbox" }),
          field(t("Strom des Filters zu den Druckkosten rechnen"), p, "filter_energy", { type: "checkbox", onchange: draw }));
        if (p.filter_energy) kids.push(field(t("Leistung des Filters (W)"), p, "filter_watts", { type: "number", placeholder: "0",
          hint: t("Nur nötig, wenn die Steckdose den Strom nicht misst.") }));
        kids.push(field(t("An Filterwechsel erinnern"), p, "filter_remind", { type: "checkbox", hint: changeHint(), onchange: () => {
          if (p.filter_remind) suggestChange("filter_change_h", "filter_change_d");
          draw();
        } }));
        if (p.filter_remind) kids.push(field(t("Luftfilter wechseln nach (Betriebsstunden)"), p, "filter_change_h", { type: "number", hint: t("0 = aus") }),
          field(t("Luftfilter wechseln nach (Tage)"), p, "filter_change_d", { type: "number", hint: t("0 = aus") }));
      }
      box.replaceChildren(...kids);
    };
    draw();
    return el("div", { class: "pgroup" }, el("h4", { class: "sub-head" }, t("Luftfilter")),
      el("p", { class: "note" }, t("Externer Luftfilter an einer Steckdose in Home Assistant. Mehrere Drucker können sich einen Filter teilen: Er geht erst aus, wenn alle fertig sind.")), box);
  };
  const timelapseGroup = () => group(t("Zeitraffer"), timelapseFields());
  // third-party plug-in on a Flashforge Creator 5 (Klipper only): 3D-PrintDash only reads whether it warns
  const c5aiGroup = () => {
    const g = el("div", { class: "pgroup" });
    const draw = () => {
      g.replaceChildren(el("div", { class: "fields" },
        field(t("Creator 5 AI: Warnungen melden"), p, "c5ai_enabled", { type: "checkbox", onchange: draw,
          hint: t("Für den Flashforge Creator 5 mit OpenCreator. Das Plug-in muss auf dem Drucker installiert sein.") }),
        p.c5ai_enabled ? field(t("Adresse des Plug-ins"), p, "c5ai_url", { wide: true, placeholder: "http://192.168.1.41:7180",
          hint: t("Leer = gleiche Adresse wie Moonraker, Port 7180. Läuft Moonraker auf einem separaten Rechner, trage hier die Adresse des Druckers ein.") }) : ""));
      if (!p.c5ai_enabled) return;
      const res = el("span", { class: "probe-result", role: "status" });
      g.append(el("div", { class: "row-btns" }, el("button", { class: "btn", onclick: async () => {
        res.className = "probe-result"; res.textContent = t("Teste …");
        const r = await api("api/probe/c5ai", { method: "POST", json: { id: p.id, url: p.url, c5ai_url: p.c5ai_url } }).catch((e) => ({ ok: false, error: e.message }));
        res.className = `probe-result ${r.ok ? "ok" : "bad"}`;
        res.textContent = r.ok ? t("Verbunden") : r.error;
      } }, t("Verbindung testen")), res));
    };
    draw();
    return g;
  };
  if (p.type === "bambu") {
    item.append(
      group(t("Verbindung"), [
        field(t("Name"), p, "name"),
        field(t("IP-Adresse"), p, "host", { placeholder: "192.168.1.40" }),
        field(t("Seriennummer"), p, "serial", { placeholder: "00M00A000000000", hint: t("Am Drucker: Einstellungen → Gerät") }),
        field(t("LAN-Zugangscode"), p, "access_code", { type: "password", hint: t("Am Drucker: Einstellungen → Netzwerk (WLAN)") }),
        webUrlField(p, false)]),
      group(t("Kamera"), [
        field(t("Eingebaute Kamera verwenden"), p, "camera", { type: "checkbox", hint: "" }),
        ...printerOrient(p)], t("Für die Kamera muss am Drucker „LAN Only Liveview“ (Einstellungen → Netzwerk) eingeschaltet sein.")),
      cameraSourceFields(p, true),
      group(t("Filament"), [
        field(t("AMS vorhanden"), p, "has_ams", { type: "checkbox",
          hint: t("Legt im Filament-Tab einen Lagerort für das AMS dieses Druckers an. Spulen, die beim Ausschalten des Druckers im AMS stecken, werden dorthin verschoben, die Spule am externen Halter in den eigenen Lagerort «Drucker (extern)». Nimmst du eine Spule bei laufendem Drucker heraus, kommt sie an ihren alten Ort zurück.") }),
        field(t("Filamentverbrauch ermitteln über"), p, "usage_source", { wide: true, options: [
          ["auto", t("Automatisch (Druckdatei, sonst Home Assistant, sonst AMS-Füllstand)")],
          ["file", t("Druckdatei auf der SD-Karte (am genauesten)")],
          ["ha", t("Home Assistant (Bambu-Lab-Integration, auch für Cloud-Drucke)")],
          ["ams", t("AMS-Füllstand (nur Bambu-Spulen, ungenau)")]],
          hint: t("Die Druckdatei liest 3D-PrintDash nur, wenn eine SD-Karte im Drucker steckt. Home Assistant braucht die Bambu-Lab-Integration im Cloud-Modus (Sensor „Gewicht des Drucks“). Der AMS-Füllstand rechnet die Abnahme in Prozent in Gramm um (1 % ≈ 10 g bei 1-kg-Spulen).") })]),
      p.has_ams ? amsSensorFields(p) : "",
      more(t("Steuerung, Steckdose, Luftfilter, Zeitraffer, Wartung"),
        el("div", { class: "pgroup" }, el("h4", { class: "sub-head" }, t("Steuerung und Home Assistant")), bambuControlFields(p)),
        powerGroup(), filterGroup(), timelapseGroup(), maintGroup()));
  } else if (p.type === "creality") {
    item.append(
      group(t("Verbindung"), [
        field(t("Name"), p, "name"),
        field(t("IP-Adresse"), p, "host", { placeholder: "192.168.1.42" }),
        webUrlField(p, false)],
        t("Für Creality-Drucker mit der normalen Firmware (K1-Serie, ohne Root). Mit Root und Moonraker besser „Klipper / Moonraker“ wählen. Dateien senden geht noch nicht.")),
      group(t("Kamera"), [cameraChoice(t("Automatisch (eingebaute Kamera)")), ...printerOrient(p)]),
      more(t("Steckdose, Luftfilter, Zeitraffer, Wartung"), powerGroup(), filterGroup(), timelapseGroup(), maintGroup()));
  } else if (p.type === "elegoo") {
    const viaHa = p.source === "ha";
    const conn = [field(t("Name"), p, "name"),
      field(t("Datenquelle"), p, "source", { options: [["", t("Direkt im Netzwerk (LAN)")], ["ha", t("Über Home Assistant (Elegoo-Integration)")]],
        onchange: () => renderSettings() })];
    if (viaHa) conn.push(elegooDeviceField(p));
    else conn.push(field(t("IP-Adresse"), p, "host", { placeholder: "192.168.1.42" }),
      field(t("Zugangscode"), p, "access_code", { type: "password", hint: t("Am Drucker: Einstellungen → Netzwerk. Leer = Standardcode des Druckers.") }));
    conn.push(webUrlField(p, false));
    item.append(
      group(t("Verbindung"), conn, viaHa
        ? t("Die Daten kommen von der Elegoo-Integration in Home Assistant (braucht keine eigene Verbindung zum Drucker). Pause, Weiter, Stopp und Licht laufen über deren Knöpfe.")
        : t("Elegoo Centauri Carbon 2 mit der normalen Firmware. Am Drucker muss der LAN-Modus (LAN Only) eingeschaltet sein. Weiter, Pause, Stopp und Licht gehen, Dateien senden noch nicht. CANVAS meldet Material und Farbe, aber keinen Füllstand.")),
      group(t("Kamera"), [cameraChoice(viaHa ? t("Automatisch (Kamera der Elegoo-Integration)") : t("Automatisch (eingebaute Kamera)")), ...printerOrient(p)]),
      more(t("Steckdose, Luftfilter, Zeitraffer, Wartung"), powerGroup(), filterGroup(), timelapseGroup(), maintGroup()));
  } else {
    const result = el("span", { class: "probe-result" });
    const camInfo = el("div", { class: "probe-result", hidden: true, style: "margin-top:6px;word-break:break-all" });
    const lightOpts = [["", t("Automatisch")]];
    if (p.light_object) lightOpts.push([p.light_object, p.light_object]);
    const lightField = field(t("Licht (Klipper-Objekt)"), p, "light_object", { options: lightOpts });
    const chamberOpts = [["", t("Automatisch")], ["none", t("Keiner")]];
    if (p.chamber_sensor && p.chamber_sensor !== "none") chamberOpts.push([p.chamber_sensor, p.chamber_sensor]);
    const chamberField = field(t("Kammer-Temperatur"), p, "chamber_sensor", { options: chamberOpts });
    const live = (lastState?.printers || []).find((x) => x.id === p.id);
    const hasBox = (p.filament_system || "auto") !== "none" && (["qidi_box", "cfs"].includes(p.filament_system) || ["qidi_box", "cfs"].includes(live?.filament_system?.key));
    const conn = group(t("Verbindung"), [
      field(t("Name"), p, "name"),
      field(t("Moonraker-URL"), p, "url", { placeholder: "http://192.168.1.41:7125" }),
      field("API-Key", p, "api_key", { type: "password", placeholder: t("meist leer") }),
      webUrlField(p, true)]);
    item.append(conn,
      group(t("Kamera"), [cameraChoice(t("Automatisch (von Moonraker)")), ...printerOrient(p)]),
      group(t("Filament"), [filamentSystemField(p)]),
      hasBox ? amsSensorFields(p) : "",
      more(t("Licht, Kammer, Steckdose, Luftfilter, Zeitraffer, Wartung"),
        group(t("Licht und Kammer"), [lightField, chamberField,
          field(t("Licht an: eigener G-Code"), p, "light_on_gcode", { placeholder: t("optional, z. B. LIGHT_ON") }),
          field(t("Licht aus: eigener G-Code"), p, "light_off_gcode", { placeholder: t("optional") })]),
        powerGroup(), filterGroup(), timelapseGroup(), maintGroup(), c5aiGroup()));
    conn.append(el("div", { class: "row-btns" },
      el("button", { class: "btn", onclick: async () => {
        result.className = "probe-result"; result.textContent = t("Teste …");
        const r = await api("api/probe/moonraker", { method: "POST", json: { id: p.id, url: p.url, api_key: p.api_key } }).catch((e) => ({ ok: false, error: e.message }));
        if (!r.ok) { result.className = "probe-result bad"; result.textContent = t("Nicht erreichbar: {0}", r.error); return; }
        result.className = "probe-result ok";
        result.textContent = t("{0}Verbunden: {1} ({2}) · {3} Extruder · {4} Kamera(s) · {5} Licht-Objekt(e)", r.auto_light ? t("Licht: {0} · ", r.auto_light) : "", r.hostname, r.state, r.extruders.length, r.cameras.length, r.lights.length);
        const cam = r.camera || {};
        const camText = cam.snapmaker
          ? t("Kamera: Snapmaker-Kamera aktiv – Bild: {0}", cam.image || "?")
          : t("Kamera: Snapmaker-Kamera nicht verfügbar ({0}). Moonraker-Webcams: {1}", cam.snapmaker_error || "?", cam.webcams?.length ? cam.webcams.map((w) => `${w.name} [${w.service}] ${w.stream_url || w.snapshot_url}`).join("; ") : t("keine"));
        camInfo.textContent = camText;
        camInfo.hidden = false;
        const sel = $("select", lightField);
        const current = p.light_object || "";
        sel.innerHTML = "";
        sel.append(el("option", { value: "" }, t("Automatisch")));
        for (const l of r.lights) sel.append(el("option", { value: l, selected: l === current }, l));
        if (!current && r.lights.length === 1) { sel.value = r.lights[0]; p.light_object = r.lights[0]; }
        const csel = $("select", chamberField);
        const ccur = p.chamber_sensor || "";
        csel.innerHTML = "";
        csel.append(el("option", { value: "" }, t("Automatisch{0}", r.auto_chamber ? ` (${r.auto_chamber})` : t(" (nichts gefunden)"))),
          el("option", { value: "none", selected: ccur === "none" }, t("Keiner")));
        for (const sn of r.sensors || []) csel.append(el("option", { value: sn, selected: sn === ccur }, sn));
      } }, t("Verbindung testen")), result), camInfo);
  }
  // room right after the name
  const nameField = item.querySelector(".pgroup .fields > .field");
  if (nameField) nameField.after(roomField(p), placeFields(p));
  return item;
}

// printer of the Elegoo integration in Home Assistant (list loaded when the settings open)
let elegooDevices = null;
function elegooDeviceField(p) {
  const opts = [["", t("Automatisch (wenn nur ein Drucker)")]];
  const f = field(t("Drucker in Home Assistant"), p, "ha_device", { options: opts });
  const fill = (list, error) => {
    const sel = f.querySelector("select");
    if (!sel) return;
    for (const d of list) {
      if (![...sel.options].some((o) => o.value === d.machine_id)) sel.append(el("option", { value: d.machine_id }, d.name));
    }
    if (p.ha_device && ![...sel.options].some((o) => o.value === p.ha_device)) sel.append(el("option", { value: p.ha_device }, p.ha_device));
    sel.value = p.ha_device || "";
    if (error || !list.length) f.append(el("small", {}, error || t("Keine Elegoo-Integration gefunden. Ist sie in Home Assistant eingerichtet?")));
  };
  if (elegooDevices) fill(elegooDevices.devices || [], elegooDevices.error);
  else api("api/ha/elegoo_devices").then((r) => { elegooDevices = r; fill(r.devices || [], r.error); }).catch(() => fill([], null));
  return f;
}

// optional link to the printer's web page; Klipper fills it in itself (Moonraker host, port 80)
function webUrlField(p, auto) {
  return field(t("Weboberfläche (Link)"), p, "web_url", {
    placeholder: auto ? t("automatisch: Adresse des Druckers") : "http://192.168.1.50:8000",
    hint: auto ? t("Optional. Leer = Fluidd/Mainsail unter der Adresse des Druckers. «-» = kein Link.")
               : t("Optional, z. B. Bambuddy oder eine andere Weboberfläche. Erscheint als Symbol auf der Druckerkarte.") });
}

async function saveSettings(notifyUser) {
  try {
    draft = await api("api/config", { method: "PUT", json: draft });
    if (notifyUser) toast(t("Gespeichert"), "ok");
    renderSettings();   // the fields belong to the new draft
    lastState = await api("api/state");
    syncLanguage(lastState.language);
    themePreview = false;
    applyTheme(lastState.theme);
  } catch (e) {
    toast(e.message, "bad");
    throw e;
  }
}

/* ---------- start ---------- */
translateStatic();
const startView = location.hash.slice(1);
poll().then(() => showView(["overview", "cameras", "history", "filament", "settings"].includes(startView) ? startView : "overview"));


/* ---------- printer detail (full screen) ---------- */
let detail = null;

// layout of the printer details (per browser): "classic" = like version 0.3.7, "stack" = cameras on top
// of each other, "pip" = one big camera + the others small in the corner, "side" = cameras side by side.
// The default layout is used whenever the details are opened; the buttons switch only for now.
const DETAIL_LAYOUTS = [["classic", "layoutClassic", "Klassisch (wie bisher)"], ["stack", "layoutStack", "Kameras übereinander"],
  ["pip", "layoutPip", "Grosse Kamera + Bild im Bild"], ["side", "layoutSide", "Kameras nebeneinander"]];
const knownLayout = (v) => DETAIL_LAYOUTS.some(([k]) => k === v);
let detailDefault = (() => {
  try { const v = localStorage.getItem("pf-detail-layout"); return knownLayout(v) ? v : "classic"; }
  catch { return "classic"; }
})();
let detailLayout = detailDefault;
const fill = (node, ...kids) => { node.append(...kids); return node; };
function markLayoutButtons() {
  if (!detail) return;
  detail.layoutBtns.forEach((b) => {
    b.classList.toggle("active", b.dataset.layout === detailLayout);
    b.classList.toggle("is-default", b.dataset.layout === detailDefault);
  });
  detail.stdBtn.disabled = detailLayout === detailDefault;
}
function setDetailLayout(value) {
  detailLayout = value;
  if (!detail) return;
  detail.body.className = `detail-body layout-${value}`;
  markLayoutButtons();
  detail.camKey = null;
  renderDetail();
}
function saveDefaultLayout() {
  detailDefault = detailLayout;
  try { localStorage.setItem("pf-detail-layout", detailDefault); } catch { /* private mode */ }
  markLayoutButtons();
  toast(t("Als Standard gespeichert"), "ok");
}

const detailOpen = new Set();  // folded sections of the printer details that are open
// details → «Farm»: place on the shelves, «Find» (light blinks), «learn the empty bed»
function farmControls(d, p) {
  const key = JSON.stringify([p.place, p.light !== null && p.light !== undefined, p.bed_ref, p.cameras?.length > 0, lastState?.plate_check]);
  if (d.farmKey === key) return;
  d.farmKey = key;
  const box = d.farmBox;
  const pl = p.place;
  const rows = [];
  rows.push(el("div", { class: "farm-row" }, el("span", { class: "note" }, t("Standort")),
    el("span", {}, pl ? [pl.shelf && `${t("Regal")} ${pl.shelf}`, pl.level && `${t("Ebene")} ${pl.level}`, pl.slot && `${t("Platz")} ${pl.slot}`]
      .filter(Boolean).join(" · ") : t("nicht gesetzt (Einstellungen → Drucker)"))));
  const btns = el("div", { class: "row-btns" });
  if (p.light !== null && p.light !== undefined) {
    btns.append(el("button", { class: "btn", type: "button", title: t("Das Licht blinkt ein paar Sekunden"), onclick: async (e) => {
      const b = e.currentTarget; b.disabled = true;
      try { await api(`api/printers/${encodeURIComponent(p.id)}/locate`, { method: "POST" }); toast(t("Licht blinkt …"), "ok"); }
      catch (err) { toast(err.message, "bad"); }
      setTimeout(() => { b.disabled = false; }, 8000);
    } }, sym("locate"), " ", t("Finden")));
  }
  if (p.cameras?.length) {
    btns.append(el("button", { class: "btn", type: "button", onclick: async (e) => {
      const b = e.currentTarget;
      if (!await uiConfirm(t("Ist die Druckplatte jetzt leer und das Licht an? Die Kamera merkt sich dieses Bild."))) return;
      b.disabled = true;
      try { await api(`api/printers/${encodeURIComponent(p.id)}/bed/learn`, { method: "POST" }); toast(t("Leeres Bett eingelernt"), "ok"); d.farmKey = null; }
      catch (err) { toast(err.message, "bad"); }
      b.disabled = false;
    } }, sym("check"), " ", p.bed_ref ? t("Leeres Bett neu einlernen") : t("Leeres Bett einlernen")));
    if (p.bed_ref) {
      btns.append(el("button", { class: "btn", type: "button", onclick: async () => {
        try {
          const r = await api(`api/printers/${encodeURIComponent(p.id)}/bed/check`);
          toast(r.empty ? t("Platte sieht leer aus ({0} / {1})", r.score, r.limit) : t("Auf der Platte liegt etwas ({0} / {1})", r.score, r.limit), r.empty ? "ok" : "");
        } catch (err) { toast(err.message, "bad"); }
      } }, t("Jetzt prüfen")),
      el("button", { class: "btn", type: "button", onclick: async () => {
        if (!await uiConfirm(t("Eingelerntes Bild des leeren Betts löschen?"), { danger: true })) return;
        try { await api(`api/printers/${encodeURIComponent(p.id)}/bed`, { method: "DELETE" }); d.farmKey = null; } catch (err) { toast(err.message, "bad"); }
      } }, t("Löschen")));
    }
  }
  rows.push(btns);
  if (p.cameras?.length) {
    rows.push(el("p", { class: "hint" }, p.bed_ref
      ? t("Nach einem Druck prüft die Kamera alle 30 Sekunden, ob die Platte wieder leer ist, und setzt «Platte belegt» dann selbst zurück.")
      : t("Einlernen: Mit leerer Platte und eingeschaltetem Licht drücken. Danach erkennt die Kamera nach einem Druck selbst, wann die Platte geräumt ist.")));
  }
  box.replaceChildren(...rows);
}

function openDetail(pid) {
  const p = lastState?.printers.find((x) => x.id === pid);
  if (!p) return;
  detachCameras($("#view-overview"));
  const root = $("#printer-detail");
  root.innerHTML = "";
  const d = {
    id: pid, node: el("div", {}), baseClass: "detail", noCams: true, camKey: null,
    title: el("h2", {}, p.name),
    badge: el("span", { class: "badge" }),
    file: el("div", { class: "file" }),
    thumb: el("img", { class: "job-thumb big", alt: "", hidden: true }),
    bar: el("div", { class: "bar" }),
    time: el("div", { class: "time-row" }),
    info: el("div", { class: "detail-info" }),
    temps: el("div", { class: "chips" }),
    fils: el("div", { class: "chips" }),
    alerts: el("div", {}),
    actions: el("div", { class: "actions" }),
    cams: el("div", { class: "detail-cams" }),
    jobs: el("div", { class: "detail-jobs" }),
    stats: el("div", { class: "stat-tiles" }),
    tiles: el("div", { class: "stat-tiles" }),
    slots: el("div", { class: "slots" }),
    runningJob: null,
  };
  d.progress = el("div", { class: "progress" }, d.bar);
  const fsBtn = el("button", { class: "btn", onclick: () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else root.requestFullscreen?.().catch(() => {});
  } }, sym("fullscreen"), " ", t("Vollbild"));
  const section = (title, ...kids) => el("section", { class: "detail-sec" }, title ? el("h4", {}, title) : null, ...kids);
  // folded section: title + short summary, details on click (state kept per browser session)
  const foldSec = (title, summary, ...kids) => {
    const det = el("details", { class: "detail-sec fold", open: detailOpen.has(title) || undefined },
      el("summary", {}, el("h4", {}, title), summary), ...kids);
    det.addEventListener("toggle", () => { if (det.open) detailOpen.add(title); else detailOpen.delete(title); });
    return det;
  };
  detailLayout = detailDefault;   // always open with the default layout
  d.layoutBtns = DETAIL_LAYOUTS.map(([key, icon, label]) => el("button", {
    class: `seg-btn${key === detailLayout ? " active" : ""}${key === detailDefault ? " is-default" : ""}`,
    "data-layout": key, title: t(label), "aria-label": t(label), onclick: () => setDetailLayout(key) }, sym(icon)));
  d.stdBtn = el("button", { class: "seg-btn std", disabled: true, title: t("Aktuelle Ansicht immer verwenden (Punkt = Standard)"),
    onclick: saveDefaultLayout }, t("Standard"));
  d.body = el("div", { class: `detail-body layout-${detailLayout}` });
  d.node.append(
    el("header", { class: "detail-head" },
      el("button", { class: "btn", onclick: closeDetail }, sym("back"), " ", t("Übersicht")),
      d.title, d.web = webLink(), d.badge, el("span", { class: "spacer" }),
      el("div", { class: "seg", role: "group", "aria-label": t("Ansicht") }, d.layoutBtns, d.stdBtn), fsBtn,
      el("button", { class: "icon-btn", "aria-label": t("Schliessen"), onclick: closeDetail }, sym("close"))),
    fill(d.body,
      d.cams,
      // simpler side panel: big values as tiles, filament as spools, the rest folded («more»)
      el("aside", { class: "detail-side" },
        section(null, el("div", { class: "file-row" }, d.thumb, d.file),
          el("div", { class: "progress-row" }, d.progress, d.pct = el("span", { class: "pct" })), d.stats, d.alerts),
        el("section", { class: "detail-sec" }, d.tempsHead = el("h4", {}, t("Temperaturen")), d.tiles),
        d.filsSec = section(t("Filament"), d.slots),
        d.dryerSec = section(el("span", {}, t("Filamenttrockner"), " ", el("span", { class: "tag" }, t("experimentell"))), d.dryerBox = el("div")),
        section(t("Steuerung"), d.actions),
        d.farmSec = section(t("Farm"), d.farmBox = el("div", { class: "farm-box" })),
        d.maintSec = foldSec(t("Wartung"), d.maintSum = el("span", { class: "note" }), d.maint = el("div", { class: "maint-list" })),
        foldSec(t("Letzte Drucke"), d.jobsSum = el("span", { class: "note" }), d.jobs),
        foldSec(t("Gerät"), d.infoSum = el("span", { class: "note" }), d.info))),
  );
  root.append(d.node);
  root.hidden = false;
  document.body.classList.add("detail-open");
  detail = d;
  renderDetail();
  loadDetailJobs();
  d.jobTimer = setInterval(loadDetailJobs, 30000);
}

function closeDetail() {
  if (!detail) return;
  clearInterval(detail.jobTimer);
  const root = $("#printer-detail");
  const ov = $("#cam-overlay");
  if (root.contains(ov)) { closeOverlay(); document.body.append(ov); }
  detachCameras(root);
  root.hidden = true;
  root.innerHTML = "";
  document.body.classList.remove("detail-open");
  detail = null;
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  showView(currentView);
}

function renderDetail() {
  const d = detail;
  const p = lastState?.printers.find((x) => x.id === d.id);
  if (!p) { closeDetail(); return; }
  d.title.textContent = p.name;
  updateCard(d, p);
  d.filsSec.hidden = !p.filaments.length && !p.dryer;
  buildSlots(d.slots, p);
  dryerControls(d, p);
  farmControls(d, p);
  // progress in % and the time values as tiles
  const hasProg = p.progress !== null && p.progress !== undefined;
  d.pct.textContent = hasProg ? `${Math.round(p.progress)} %` : "";
  // tile: big value, small label, emoji top right
  const tile = (value, label, icon = "", cls = "") => el("div", { class: `stat-tile ${cls}` },
    icon ? el("span", { class: "tile-icon", "aria-hidden": "true" }, icon) : "", el("b", {}, value), el("small", {}, label));
  const stats = [];
  if (ACTIVE.includes(p.state)) {
    if (p.remaining_s != null) stats.push(tile(fmtDuration(p.remaining_s), t("Restzeit")), tile(fmtEta(p.remaining_s), t("Fertig ca.")));
    if (p.total_layers) stats.push(tile(`${p.layer ?? 0} / ${p.total_layers}`, t("Schicht")));
    if (p.job?.weight_g) stats.push(tile(`${Math.round(p.job.weight_g)} g`, t("Filament (Druck)")));
  }
  d.stats.replaceChildren(...stats);
  d.stats.hidden = !stats.length;
  const tiles = p.temps.map((tp) => tile(tp.cur === null ? "–" : `${Math.round(tp.cur)}°`,
    tp.target ? `${tempLabel(tp.label)} → ${Math.round(tp.target)}°` : tempLabel(tp.label), tempIcon(tp.label, tp.cur, tp.active), tp.active ? "on" : ""));
  if (p.power?.watts != null && p.power.on !== false) tiles.push(tile(`${Math.round(p.power.watts)} W`, t("Leistung"), sym("bolt")));
  d.tiles.replaceChildren(...(tiles.length ? tiles : [el("span", { class: "note" }, "–")]));
  d.tempsHead.textContent = t("Temperaturen");

  // maintenance
  const tasks = p.maintenance || [];
  d.maintSec.hidden = !tasks.length;
  const dueNames = tasks.filter((m) => m.due).map((m) => maintName(m.id));
  d.maintSum.textContent = dueNames.length ? t("fällig: {0}", dueNames.join(", ")) : t("alles in Ordnung");
  d.maintSum.className = dueNames.length ? "note warn" : "note";
  const mkey = JSON.stringify(tasks.map((m) => [m.id, m.progress, m.due, m.hours, m.days, m.done_at]));
  if (d.maintKey !== mkey) {
    d.maintKey = mkey;
    d.maint.replaceChildren(...tasks.map((m) => {
      const parts = [];
      if (m.hours) parts.push(t("{0} / {1} h", m.hours < 1 ? m.hours_since : Math.round(m.hours_since), m.hours));
      if (m.days) parts.push(t("{0} / {1} Tage", Math.floor(m.days_since), m.days));
      return el("div", { class: `maint${m.due ? " due" : ""}` },
        el("div", { class: "maint-head" }, el("b", {}, maintName(m.id)), el("span", { class: "note" }, parts.join(" · ")),
          el("span", { class: "spacer" }),
          el("button", { class: `btn mini${m.due ? " primary" : ""}`, onclick: async () => {
            if (!(await uiConfirm(t("„{0}“ als erledigt markieren?", maintName(m.id))))) return;
            try {
              const r = await api(`api/maintenance/${p.id}/${m.id}/done`, { method: "POST" });
              // a shared air filter is done for all its printers
              for (const x of lastState.printers) if (r.printers[x.id]) x.maintenance = r.printers[x.id];
              toast(t("Gespeichert"), "ok"); renderDetail();
            } catch (e) { toast(e.message, "bad"); }
          } }, t("Erledigt"))),
        el("div", { class: "progress" }, el("div", { class: "bar", style: `width:${Math.min(100, m.progress * 100)}%` })),
        el("div", { class: "note" }, t("Zuletzt erledigt: {0}", fmtDate(m.done_at))));
    }));
  }

  // extra info lines
  const rows = [];
  const job = d.runningJob;
  if (ACTIVE.includes(p.state) && job) {
    rows.push([t("Gestartet"), fmtDate(job.started_at)], [t("Läuft seit"), fmtDuration(Date.now() / 1000 - job.started_at)]);
  } else if (p.elapsed_s && ACTIVE.includes(p.state)) {
    rows.push([t("Läuft seit"), fmtDuration(p.elapsed_s)]);
  }
  if (p.job?.weight_g || p.job?.length_m) rows.push([t("Filament (Druck)"), fmtFilament(p.job.weight_g, p.job.length_m, p.job.cost)]);
  if (p.job?.materials?.length) rows.push([t("Materialien"), fmtMaterials(p.job.materials)]);
  if (p.power) rows.push([t("Steckdose"), (p.power.on ? t("ein") : p.power.on === false ? t("aus") : t("unbekannt"))
    + (p.power.watts != null && p.power.on !== false ? ` · ${Math.round(p.power.watts)} W` : "")]);
  if (p.filter) rows.push([t("Luftfilter"), (p.filter.on ? t("ein") : p.filter.on === false ? t("aus") : t("unbekannt"))
    + (filterLeft(p) ? ` · ${t("noch {0}", filterLeft(p))}` : "")]);
  if (p.model) rows.push([t("Modell"), p.model]);
  for (const v of p.versions || []) rows.push([t(v.label), v.value]);
  rows.push([t("Verbindung"), p.online ? "online" : "offline"]);
  d.info.replaceChildren(...rows.map(([k, v]) => el("div", {}, el("span", {}, k), el("b", {}, v))));
  d.infoSum.textContent = [p.model, p.online ? "online" : "offline"].filter(Boolean).join(" · ");

  // cameras: layout chosen in the header (stacked / one big + picture in picture / side by side)
  const cams = p.cameras.includes(d.mainCam) ? [d.mainCam, ...p.cameras.filter((c) => c !== d.mainCam)] : p.cameras;
  const pip = detailLayout === "pip" && cams.length > 1;
  const key = [detailLayout, ...cams].join("|") + "|" + camPausedText(p, cams[0]);
  if (key !== d.camKey) {
    d.camKey = key;
    detachCameras(d.cams);
    d.cams.innerHTML = "";
    d.cams.dataset.count = String(Math.min(cams.length, 4));
    if (!cams.length) d.cams.append(el("div", { class: "cam" }, el("div", { class: "cam-msg" }, t("Keine Kamera"))));
    const small = pip ? el("div", { class: "pip-stack" }) : null;
    cams.forEach((id, i) => {
      const info = lastState.cameras.find((x) => x.id === id);
      const tile = el("div", { class: "cam" });
      if (small && i > 0) {
        // small picture: click makes it the big one
        tile.title = t("Gross anzeigen");
        tile.addEventListener("click", (ev) => { ev.stopPropagation(); d.mainCam = id; d.camKey = null; renderDetail(); });
        small.append(tile);
      } else {
        tile.addEventListener("click", () => openCamOverlay(id, info?.name || p.name));
        d.cams.append(tile);
      }
      showCamera(tile, p, id);
      tile.append(el("span", { class: "cam-label" }, info?.name || p.name));
    });
    if (small) d.cams.append(small);
  }
}

async function loadDetailJobs() {
  const d = detail;
  if (!d) return;
  let jobs = [];
  try { jobs = await api(`api/history?printer_id=${encodeURIComponent(d.id)}&limit=6`); } catch { return; }
  if (detail !== d) return;
  d.runningJob = jobs.find((j) => j.status === "running") || null;
  const done = jobs.filter((j) => j.status !== "running").slice(0, 5);
  d.jobsSum.textContent = done.length ? `${fmtDate(done[0].started_at)} · ${STATE_LABEL[done[0].status] || done[0].status}` : t("Noch keine Drucke");
  d.jobs.replaceChildren(...(done.length ? done.map((j) => el("div", { class: "mini-job" },
    j.snapshot ? el("img", { src: `api/history/${j.id}/snapshot.jpg`, alt: "", loading: "lazy",
      onclick: () => openImageOverlay(`api/history/${j.id}/snapshot.jpg`, j.filename || "") }) : el("div", { class: "noimg" }),
    el("div", {}, el("div", { class: "title", title: j.filename || "" }, fileLabel(j.filename) || t("Unbekannt")),
      el("div", { class: "sub" }, `${fmtDate(j.started_at)} · ${fmtDuration(j.duration_s)}`)),
    el("span", { class: `badge ${j.status}` }, STATE_LABEL[j.status] || j.status)))
    : [el("div", { class: "note" }, t("Noch keine Drucke"))]));
}


/* ---------- filament inventory ---------- */
let filData = null;
let climate = null;
let filTimer = null;
const locs = () => filData?.locations || [];
// display order: the locations of the printers (AMS, filament systems) first, then your own ones
const shownLocs = () => [...locs().filter((l) => l.printer_id), ...locs().filter((l) => !l.printer_id)];
const locById = (id) => locs().find((l) => l.id === id);
const locName = (l) => (l ? l.name || t("Filamentlager") : "");
// first location, or the first one marked "in the printer" (e.g. AMS)
const printerName = (id) => (lastState?.printers || []).find((p) => p.id === id)?.name || "?";
const firstLocId = (inPrinter = false) => ((inPrinter && locs().find((l) => l.in_printer)) || locs()[0])?.id;
const COND_LABEL = { neu: t("Neu"), angefangen: t("Angefangen") };

function priceFor(material) {
  const c = lastState?.costs || {};
  const prices = {};
  for (const [k, v] of Object.entries(c.materials || {})) prices[k.toUpperCase().replace(/[\s_/]+/g, "-")] = Number(v) || 0;
  const norm = String(material || "").toUpperCase().replace(/[\s_/]+/g, "-");
  if (norm in prices) return prices[norm];
  const base = norm.split("-")[0];
  if (/-(CF|GF)/.test(norm) && `${base}-CF` in prices) return prices[`${base}-CF`];
  return base in prices ? prices[base] : Number(c.default_price_per_kg) || 0;
}
function isLow(it) {
  const low = Number(lastState?.filament_low_g) || 0;
  return low > 0 && it.condition === "angefangen" && it.remaining_g != null && Number(it.remaining_g) < low;
}
function itemGrams(it) {
  const per = it.condition === "angefangen" && it.remaining_g != null ? Number(it.remaining_g) : Number(it.spool_g || 1000);
  return per * (Number(it.count) || 0);
}

async function loadFilament() {
  clearTimeout(filTimer);
  try {
    if (filData?.spoolman && filData.spoolman.source !== "own") await api("api/spoolman/sync", { method: "POST" }).catch(() => {});
    filData = await api("api/filament");
    filData._clientOffset = Date.now() / 1000 - (filData.now || Date.now() / 1000);
    if (climate === null) climate = await api("api/ha/climate").catch(() => ({ available: false, temperature: [], humidity: [] }));
  } catch (e) { toast(e.message, "bad"); return; }
  renderFilament();
  filTimer = setTimeout(() => { if (currentView === "filament" && !document.hidden) loadFilament(); }, 30000);
}

function sensorChip(icon, entity, unit, warn) {
  if (!entity) return null;
  const v = filData.sensors?.[entity];
  const val = v?.state != null && !isNaN(Number(v.state)) ? Number(v.state) : null;
  const text = val === null ? "–" : `${val.toFixed(unit === "%" ? 0 : 1)} ${v.unit || unit}`;
  return el("span", { class: `sensor${warn && val !== null && val > warn ? " warn" : ""}`,
    title: warn ? t("Grenzwert {0} %", warn) : entity }, icon, " ", text);
}

function batteryChip(entity) {
  if (!entity) return null;
  const v = filData.sensors?.[entity];
  const val = v?.state != null && !isNaN(Number(v.state)) ? Number(v.state) : null;
  return el("span", { class: `sensor${val !== null && val < 20 ? " warn" : ""}`, title: t("Batterie des Sensors") },
    sym("battery", { level: val }), val === null ? " –" : ` ${Math.round(val)} %`);
}

// storage locations without big gaps: each panel spans as many 4 px rows as its height needs
const MASONRY_ROW = 4, MASONRY_GAP = 16;
const masonryObserver = typeof ResizeObserver !== "undefined"
  ? new ResizeObserver((entries) => entries.forEach((e) => fitMasonry(e.target))) : null;
function fitMasonry(item) {
  const h = item.getBoundingClientRect().height;
  if (h) item.style.gridRowEnd = `span ${Math.ceil((h + MASONRY_GAP) / MASONRY_ROW)}`;
}
function masonry(wrap) {
  if (!masonryObserver) return;  // very old browser: normal grid
  masonryObserver.disconnect();
  wrap.classList.add("masonry");
  [...wrap.children].forEach((c) => { fitMasonry(c); masonryObserver.observe(c); });
}

function renderFilament() {
  const d = filData;
  // summary
  const all = d.items;
  const spools = all.reduce((s, i) => s + (Number(i.count) || 0), 0);
  const neu = all.filter((i) => i.condition === "neu").reduce((s, i) => s + (Number(i.count) || 0), 0);
  const grams = all.reduce((s, i) => s + itemGrams(i), 0);
  const value = all.reduce((s, i) => s + itemGrams(i) / 1000 * priceFor(i.material), 0);
  const stat = (v, l, icon) => el("div", { class: "stat" }, icon ? el("i", { "aria-hidden": "true" }, icon) : "", el("b", {}, v), el("span", {}, l));
  $("#filament-summary").replaceChildren(
    stat(spools, t("Spulen"), sym("spool")), stat(neu, t("neu"), sym("spoolNew")), stat(spools - neu, t("angefangen"), sym("spoolStarted")),
    stat(`${(grams / 1000).toFixed(1)} kg`, t("Filament"), sym("weight")),
    stat(Object.values(d.in_printer || {}).reduce((n, l) => n + l.length, 0), t("im Drucker"), sym("printer")),
    ...((d.dryers || []).length ? [stat(Object.values(d.in_dryer || {}).flat().reduce((n, x) => n + x.qty, 0), t("im Trockner"), sym("dryer"))] : []),
    ...(value ? [stat(fmtMoney(value, lastState?.costs?.currency, 0), t("Wert"), sym("coins"))] : []),
    ...(readOnlyFil() ? [] : [el("button", { class: "btn primary", style: "align-self:center", onclick: () => openSpoolDialog({ location: firstLocId() }) }, t("+ Filament"))]));

  renderBrandLegend($("#filament-legend"));
  const wrap = $("#filament-locations");
  wrap.innerHTML = "";
  const banner = spoolmanBanner();
  $("#spoolman-banner")?.remove();
  if (banner) wrap.before(banner);
  wrap.append(printerPanel());
  wrap.append(dryerPanel());
  shownLocs().forEach((loc, idx) => wrap.append(locationPanel(loc, idx)));
  if (!readOnlyFil()) wrap.append(el("div", { class: "row-btns" }, el("button", { class: "btn", onclick: async () => {
    const name = await uiPrompt(t("Name des neuen Lagerorts"));
    if (!name || !name.trim()) return;
    try { await api("api/filament/locations", { method: "POST", json: { name: name.trim() } }); loadFilament(); }
    catch (e) { toast(e.message, "bad"); }
  } }, t("+ Lagerort"))));
  masonry(wrap);
  renderBrands();
  showFilSub(filSub);
}

// -- sub tabs: inventory / brands ---------------------------------------------
let filSub = (() => { try { return localStorage.getItem("pf-filsub") || "bestand"; } catch { return "bestand"; } })();
function showFilSub(sub) {
  filSub = sub;
  try { localStorage.setItem("pf-filsub", sub); } catch { /* ignore */ }
  for (const b of document.querySelectorAll("#filament-subtabs button")) b.classList.toggle("active", b.dataset.sub === sub);
  $("#filament-summary").hidden = sub !== "bestand";
  $("#filament-locations").hidden = sub !== "bestand";
  $("#filament-brands").hidden = sub !== "marken";
}
document.querySelectorAll("#filament-subtabs button").forEach((b) => b.addEventListener("click", () => showFilSub(b.dataset.sub)));

function brandByName(name) {
  const n = String(name || "").trim().toLowerCase();
  return n ? (filData?.brands || []).find((b) => b.name.toLowerCase() === n) : null;
}

function allMaterials() {
  return [...new Set([...Object.keys(lastState?.costs?.materials || {}), ...(filData?.brands || []).flatMap((b) => b.materials),
    ...(filData?.items || []).map((i) => i.material)].filter(Boolean))].sort();
}

function renderBrands() {
  const wrap = $("#filament-brands");
  const brands = filData.brands || [];
  const usage = (b) => filData.items.filter((i) => i.brand === b.name).reduce((s, i) => s + (Number(i.count) || 0), 0);
  wrap.replaceChildren(...[
    el("div", { class: "brands-head" },
      el("p", { class: "note" }, t("Hier erfasste Marken erscheinen beim Hinzufügen von Filament als Auswahl – mit Spulengewicht, Materialien und Farben als Vorschlag.")),
      el("button", { class: "btn primary", onclick: () => openBrandDialog({}) }, t("+ Marke"))),
    brands.length ? null : el("div", { class: "empty" }, el("p", {}, t("Noch keine Marken erfasst."))),
    el("div", { class: "brand-grid" }, brands.map((b) => el("section", { class: "brand-card" },
      el("header", {},
        el("h3", {}, b.name),
        el("span", { class: "note" }, tn(usage(b), "{0} Spule im Bestand", "{0} Spulen im Bestand")),
        el("span", { class: "spacer" }),
        // pencil and bin stay together on the right, also with a long name
        el("span", { class: "brand-btns" },
          el("button", { class: "icon-btn", title: t("Bearbeiten"), "aria-label": t("Bearbeiten"), onclick: () => openBrandDialog(b) }, sym("pencil")),
          el("button", { class: "icon-btn", title: t("Löschen"), "aria-label": t("Löschen"), onclick: async () => {
            if (!(await uiConfirm(t("Marke „{0}“ löschen? Der Bestand bleibt erhalten.", b.name), { danger: true, ok: t("Löschen") }))) return;
            try { await api(`api/filament/brands/${b.id}`, { method: "DELETE" }); loadFilament(); } catch (e) { toast(e.message, "bad"); }
          } }, sym("trash")))),
      el("div", { class: "sub" }, t("Spule {0} g{1}", b.spool_g, b.note ? " · " + b.note : "")),
      b.materials.length ? el("div", { class: "chips" }, b.materials.map((m) => el("span", { class: "chip" }, m))) : null,
      b.colors.length ? el("div", { class: "swatches" }, b.colors.map((c) => el("span", { class: "cswatch", title: [c.name, c.material].filter(Boolean).join(" · ") },
        spoolIcon(c.color, { size: 22 }), el("span", {}, c.name || c.color)))) : null,
      readOnlyFil() ? null : el("div", { class: "row-btns" }, el("button", { class: "btn", onclick: () => openSpoolDialog({ brand: b.name, location: firstLocId() }) }, t("+ Filament dieser Marke"))))))
  ].filter(Boolean));
}

function openBrandDialog(brand) {
  const b = { name: "", spool_g: 1000, materials: [], colors: [], note: "", ...JSON.parse(JSON.stringify(brand)) };
  const dlg = $("#brand-dialog");
  const form = $("#brand-form");
  const inp = (key, attrs = {}) => {
    const i = el("input", { value: b[key] ?? "", ...attrs });
    i.addEventListener("input", () => { b[key] = attrs.type === "number" ? Number(i.value) : i.value; });
    return i;
  };
  // materials: tick the common ones, add others by text
  const matBox = el("div", { class: "mat-picks" });
  const renderMats = () => {
    const list = [...new Set([...allMaterials(), ...b.materials])].sort();
    matBox.replaceChildren(...list.map((m) => {
      const cb = el("input", { type: "checkbox", checked: b.materials.includes(m) });
      cb.addEventListener("change", () => {
        b.materials = cb.checked ? [...b.materials, m] : b.materials.filter((x) => x !== m);
      });
      return el("label", { class: "mat-pick" }, cb, m);
    }));
  };
  const newMat = el("input", { placeholder: t("weiteres Material, z. B. PLA-MATTE") });
  const addMat = () => {
    const m = newMat.value.trim().toUpperCase();
    if (m && !b.materials.includes(m)) b.materials.push(m);
    newMat.value = ""; renderMats();
  };
  newMat.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); addMat(); } });
  // colours
  const colBox = el("div", { class: "color-list" });
  const renderCols = () => {
    colBox.replaceChildren(...b.colors.map((c, idx) => {
      const ci = el("input", { type: "color", value: c.color });
      const ni = el("input", { value: c.name, placeholder: t("Farbname") });
      const mi = el("select", {}, el("option", { value: "" }, t("alle Materialien")),
        [...new Set([...b.materials, c.material].filter(Boolean))].map((m) => el("option", { value: m, selected: c.material === m }, m)));
      ci.addEventListener("input", () => { c.color = ci.value; });
      ni.addEventListener("input", () => { c.name = ni.value; });
      mi.addEventListener("change", () => { c.material = mi.value; });
      return el("div", { class: "color-line" }, ci, ni, mi,
        el("button", { class: "icon-btn", type: "button", "aria-label": t("Entfernen"), onclick: () => { b.colors.splice(idx, 1); renderCols(); } }, sym("close")));
    }));
  };
  renderMats(); renderCols();
  form.replaceChildren(
    el("div", { class: "dialog-head" }, el("h3", {}, brand.id ? t("Marke bearbeiten") : t("Marke hinzufügen")),
      el("button", { class: "icon-btn", value: "cancel", "aria-label": t("Schliessen") }, sym("close"))),
    el("div", { class: "fields" },
      el("label", { class: "field" }, t("Name"), inp("name", { placeholder: t("z. B. Bambu Lab") })),
      el("label", { class: "field" }, t("Spulengewicht (g)"), inp("spool_g", { type: "number", min: "0", step: "50" }),
        el("small", {}, t("Filament pro Spule, wird beim Erfassen vorgeschlagen"))),
      el("div", { class: "field wide" }, t("Materialien dieser Marke"), matBox,
        el("div", { class: "inline-add" }, newMat, el("button", { class: "btn", type: "button", onclick: addMat }, t("Hinzufügen")))),
      el("div", { class: "field wide" }, t("Farben (optional)"), colBox,
        el("div", {}, el("button", { class: "btn", type: "button", onclick: () => { b.colors.push({ name: "", color: "#ffffff", material: "" }); renderCols(); } }, t("+ Farbe"))),
        el("small", {}, t("Farben erscheinen beim Erfassen als Schnellauswahl. Neue Farben werden beim Speichern einer Spule automatisch hier ergänzt."))),
      el("label", { class: "field wide" }, t("Notiz"), inp("note", { placeholder: t("optional") }))),
    el("div", { class: "dialog-actions" },
      el("button", { class: "btn", value: "cancel" }, t("Abbrechen")),
      el("button", { class: "btn primary", type: "button", onclick: async () => {
        if (newMat.value.trim()) addMat();
        b.colors = b.colors.filter((c) => c.name || c.color);
        try { pricesAdded(await api("api/filament/brands", { method: "POST", json: b })); dlg.close(); loadFilament(); }
        catch (e) { toast(e.message, "bad"); }
      } }, t("Speichern"))));
  dlg.showModal();
}

function locationPanel(loc, idx) {
  const key = loc.id;
  const loadedN = (it) => (filData.in_printer?.[it.id] || []).length + dryerQty(it.id);
  const homeCount = (it) => Math.max(0, (Number(it.count) || 0) - loadedN(it));
  // in a normal location, spools in a printer / dryer stay listed (dimmed, with where they are), so a spool
  // the printer recognises does not seem to vanish; a printer's own AMS location lists only what is not
  // shown above under "loaded in printers" already
  const printerLoc = !!(loc.printer_id || loc.in_printer);
  const items = filData.items.filter((i) => i.location === key && !(printerLoc && loadedN(i) && homeCount(i) === 0))
    .sort((a, b) => (a.material + a.brand + a.color_name).localeCompare(b.material + b.brand + b.color_name));
  const count = items.reduce((s, i) => s + homeCount(i), 0);
  const settings = el("div", { class: "loc-settings", hidden: true });
  const locPrinter = loc.printer_id && (lastState?.printers || []).find((x) => x.id === loc.printer_id);
  const panel = el("section", { class: `fil-loc${locPrinter ? ` brand-loc brand-${brandOf(locPrinter)}` : ""}` },
    el("header", { class: "fil-head" },
      el("div", {}, el("h3", {}, locName(loc)), el("span", { class: "note" }, tn(count, "{0} Spule", "{0} Spulen"),
        loc.printer_id ? (loc.external ? t(" · externer Halter von {0}", printerName(loc.printer_id))
          : (lastState?.printers || []).find((x) => x.id === loc.printer_id)?.type === "moonraker"
          ? t(" · im Drucker {0}", printerName(loc.printer_id)) : t(" · AMS von {0}", printerName(loc.printer_id))) : "")),
      el("div", { class: "sensors" },
        sensorChip(sym("thermo"), loc.temp_entity, "°C"),
        sensorChip(sym("drop"), loc.hum_entity, "%", Number(loc.hum_max) || null),
        batteryChip(loc.bat_entity),
        !loc.temp_entity && !loc.hum_entity && !loc.bat_entity ? el("span", { class: "note" }, t("keine Sensoren")) : null,
        el("button", { class: "icon-btn", title: t("Name, Sensoren, Reihenfolge"), "aria-label": t("Einstellungen"),
          onclick: () => { settings.hidden = !settings.hidden; } }, sym("gear")))),
    settings);

  // settings: name + sensors + humidity limit
  const draftLoc = { ...loc, name: loc.name || locName(loc) };
  const opt = (list) => [["", t("– keiner –")], ...list.map((x) => [x.entity_id, `${x.name}${x.state != null ? ` (${x.state}${x.unit ? " " + x.unit : ""})` : ""}`])];
  const tOpts = opt(climate?.temperature || []);
  const hOpts = opt(climate?.humidity || []);
  const bOpts = opt(climate?.battery || []);
  if (draftLoc.bat_entity && !bOpts.some(([v]) => v === draftLoc.bat_entity)) bOpts.push([draftLoc.bat_entity, draftLoc.bat_entity]);
  if (draftLoc.temp_entity && !tOpts.some(([v]) => v === draftLoc.temp_entity)) tOpts.push([draftLoc.temp_entity, draftLoc.temp_entity]);
  if (draftLoc.hum_entity && !hOpts.some(([v]) => v === draftLoc.hum_entity)) hOpts.push([draftLoc.hum_entity, draftLoc.hum_entity]);
  settings.append(el("div", { class: "fields" },
    field(t("Name"), draftLoc, "name"),
    field(t("Temperatursensor"), draftLoc, "temp_entity", { options: tOpts }),
    field(t("Feuchtigkeitssensor"), draftLoc, "hum_entity", { options: hOpts }),
    field(t("Batterie des Sensors"), draftLoc, "bat_entity", { options: bOpts }),
    field(t("Warnung ab Feuchte (%)"), draftLoc, "hum_max", { type: "number" })),
    ...(climate?.available ? [] : [el("p", { class: "note" }, t("Home Assistant nicht verbunden – Sensoren nicht verfügbar."))]));
  const shown = shownLocs();
  // moving stays within the group (printer locations / own locations)
  const sameGroup = (j) => j >= 0 && j < shown.length && !!shown[j].printer_id === !!loc.printer_id;
  const move = async (dir) => {
    const ids = shown.map((l) => l.id);
    const j = idx + dir;
    if (!sameGroup(j)) return;
    [ids[idx], ids[j]] = [ids[j], ids[idx]];
    try { await api("api/filament/locations", { method: "PUT", json: { order: ids } }); loadFilament(); }
    catch (e) { toast(e.message, "bad"); }
  };
  // deleting: spools of this location must go somewhere else
  const stored = filData.items.filter((i) => i.location === key).reduce((s, i) => s + (Number(i.count) || 0), 0);
  const others = locs().filter((l) => l.id !== key);
  const target = el("select", { "aria-label": t("Spulen verschieben nach") }, others.map((l) => el("option", { value: l.id }, locName(l))));
  const delBox = el("div", { class: "row-btns", hidden: true },
    el("span", { class: "note" }, stored ? tn(stored, "{0} Spule verschieben nach", "{0} Spulen verschieben nach") : t("Lagerort wirklich löschen?")),
    stored ? target : null,
    el("button", { class: "btn danger", onclick: async () => {
      const q = stored ? `?move_to=${encodeURIComponent(target.value)}` : "";
      try { await api(`api/filament/locations/${key}${q}`, { method: "DELETE" }); loadFilament(); }
      catch (e) { toast(e.message, "bad"); }
    } }, t("Löschen")),
    el("button", { class: "btn", onclick: () => { delBox.hidden = true; } }, t("Abbrechen")));
  settings.append(
    el("div", { class: "row-btns" },
      el("button", { class: "btn primary", onclick: async () => {
        try { await api(`api/filament/locations/${key}`, { method: "PUT", json: draftLoc }); toast(t("Gespeichert"), "ok"); loadFilament(); }
        catch (e) { toast(e.message, "bad"); }
      } }, t("Speichern")),
      el("button", { class: "btn", disabled: !sameGroup(idx - 1), title: t("Nach oben"), onclick: () => move(-1) }, sym("arrowUp")),
      el("button", { class: "btn", disabled: !sameGroup(idx + 1), title: t("Nach unten"), onclick: () => move(1) }, sym("arrowDown")),
      el("span", { class: "spacer" }),
      el("button", { class: "btn danger", disabled: !others.length,
        title: others.length ? "" : t("Der letzte Lagerort kann nicht gelöscht werden"),
        onclick: () => { delBox.hidden = false; } }, t("Lagerort löschen"))),
    delBox);

  const list = el("div", { class: "spools" });
  if (!items.length) list.append(el("div", { class: "note", style: "padding:8px 2px" }, t("Noch kein Filament erfasst.")));
  for (const it of items) list.append(spoolRow(it));
  panel.append(list, ...(readOnlyFil() ? [] : [el("div", { class: "row-btns" },
    el("button", { class: "btn", onclick: () => openSpoolDialog({ location: key }) }, t("+ Filament")))]));
  return panel;
}

function slotName(slot) {
  if (String(slot) === "Ext") return t("Extern");
  return /^\d+$/.test(String(slot)) ? `Slot ${slot}` : String(slot);
}

// plain material type, also from names like "Hyper PLA" (same list as BASE_TYPES in filament.py)
const PLAIN_TYPES = ["PLA", "PETG", "PET", "PCTG", "ABS", "ASA", "TPU", "TPE", "PC", "PA", "PAHT", "PA6", "PA12",
  "PVA", "BVOH", "HIPS", "PP", "PE", "PEBA", "PPS", "PVB", "PEEK", "PEI"];
function materialFamily(m) {
  const parts = String(m || "").toUpperCase().split(/[\s_/-]+/);
  return parts.find((x) => PLAIN_TYPES.includes(x)) || parts[0];
}

// AFC lane with a spool chosen by hand: send material, colour and remaining weight to AFC.
// From then on 3D-PrintDash takes the remaining weight from AFC when the printer is switched off.
function afcSendButton(pr, f) {
  if (!f.lane || !f.manual || !f.item_id || f.item_id === "none" || readOnlyFil()) return null;
  return el("button", { class: "btn afc-send", title: t("Material, Farbe und Restgewicht dieser Spule an AFC senden"),
    onclick: async (e) => {
      e.currentTarget.disabled = true;
      try {
        const r = await api("api/filament/afc_send", { method: "POST", json: { printer_id: pr.printer_id, slot: f.slot } });
        toast(t("An AFC gesendet ({0} g)", r.weight_g), "ok");
        loadFilament();
      } catch (err) { toast(err.message, "bad"); e.currentTarget.disabled = false; }
    } }, t("An AFC senden"));
}

// dropdown on a loaded slot: which stored spool is this?
function assignSelect(pr, f) {
  // own picker instead of <select>: shows a colour dot and the storage location of every spool
  const fam = materialFamily(f.type);
  const hexOk = (c) => /^#[0-9a-f]{6}$/i.test(c || "");
  const rgb = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  const dist = (a, b) => (hexOk(a) && hexOk(b) ? Math.hypot(...rgb(a).map((v, i) => v - rgb(b)[i])) : 999);
  // most similar colour first, so the spool that is probably loaded is at the top
  const byColor = (a, b) => dist(a.color, f.color) - dist(b.color, f.color);
  const cur = f.manual ? (f.item_id || "none") : "";
  // only spools you have in stock (and the one assigned right now)
  const stock = filData.items.filter((i) => (Number(i.count) || 0) > 0 || i.id === cur);
  const same = stock.filter((i) => materialFamily(i.material) === fam).sort(byColor);
  const other = stock.filter((i) => materialFamily(i.material) !== fam).sort(byColor);
  const dot = (color) => el("span", { class: "dot", style: hexOk(color) ? `background:${color}` : "" });
  const name = (i) => [i.material, i.brand, i.color_name].filter(Boolean).join(" · ");
  const curItem = filData.items.find((i) => i.id === cur);
  const btn = el("button", { type: "button", class: "assign-pick", title: t("Welche Spule ist das?"),
    "aria-label": t("Spule zuordnen"), "aria-haspopup": "listbox" },
    curItem ? dot(curItem.color) : null,
    el("span", { class: "assign-pick-text" },
      cur === "" ? t("Automatisch erkennen") : cur === "none" ? t("Nicht im Bestand")
        : curItem ? name(curItem) : t("Spule")),
    el("span", { class: "assign-caret" }, "▾"));
  const menu = el("div", { class: "assign-menu", role: "listbox", hidden: true });
  const save = async (value) => {
    close();
    try {
      await api("api/filament/assign", { method: "PUT", json: { printer_id: pr.printer_id, slot: f.slot, item_id: value } });
      toast(value ? t("Zuordnung gespeichert – gilt bis die Spule entladen wird") : t("Wieder automatisch"), "ok");
      loadFilament();
    } catch (e) { toast(e.message, "bad"); }
  };
  const option = (value, text, color, withDot) => el("button", {
    type: "button", role: "option", class: `assign-opt${value === cur ? " selected" : ""}`,
    "aria-selected": value === cur ? "true" : "false", onclick: () => save(value) },
    withDot ? dot(color) : el("span", { class: "dot none" }), el("span", { class: "assign-opt-text" }, text));
  menu.append(
    option("", t("Automatisch erkennen"), null, false),
    option("none", t("Nicht im Bestand"), null, false));
  if (same.length) menu.append(el("div", { class: "assign-group" }, t("{0}-Spulen", fam)), ...same.map((i) => option(i.id, name(i), i.color, true)));
  if (other.length) menu.append(el("div", { class: "assign-group" }, t("Andere")), ...other.map((i) => option(i.id, name(i), i.color, true)));
  const onDoc = (e) => { if (!wrap.contains(e.target)) close(); };
  const onKey = (e) => { if (e.key === "Escape") { close(); btn.focus(); } };
  function close() {
    menu.hidden = true;
    document.removeEventListener("click", onDoc, true);
    document.removeEventListener("keydown", onKey);
  }
  btn.addEventListener("click", () => {
    if (!menu.hidden) { close(); return; }
    menu.hidden = false;
    document.addEventListener("click", onDoc, true);
    document.addEventListener("keydown", onKey);
    (menu.querySelector(".selected") || menu.querySelector(".assign-opt"))?.focus();
  });
  const wrap = el("div", { class: "assign-wrap" }, btn, menu);
  const sel = wrap;
  const HOW = { uid: t("Kennung"), color: t("Material + Farbe"), family_color: t("Materialfamilie + Farbe"),
    memory: t("zuletzt in diesem Slot") };
  const how = f.manual ? [sym("hand"), " ", t("von Hand zugeordnet")] : HOW[f.how] ? t("erkannt über {0}", HOW[f.how]) : t("nicht erkannt");
  return el("div", { class: "assign" }, sel, el("span", { class: "how" }, how));
}

let loadedTab = "";  // sub tab in «Loaded in printers»: "" = all printers
function printerPanel() {
  const panel = el("section", { class: "fil-loc printer-loc" },
    el("header", { class: "fil-head" },
      el("div", {}, el("h3", {}, sym("printer"), " ", t("Im Drucker geladen")),
        el("span", { class: "note" }, t("wird automatisch aktualisiert")))));
  const list = el("div", { class: "spools" });
  let n = 0;
  const groups = [];
  for (const pr of filData.loaded || []) {
    const empties = [];
    // one block per printer, in its brand colour (helps when several printers run at once)
    const live = (lastState?.printers || []).find((x) => x.id === pr.printer_id);
    const cnt = el("span", { class: "note" });
    const grp = el("div", { class: `loaded-group brand-${brandOf(live || {})}`, "data-printer": pr.printer_id },
      el("div", { class: "loaded-group-head" }, el("b", {}, pr.printer), cnt));
    const before = n;
    for (const f of pr.filaments) {
      if (!f.type) { empties.push(slotName(f.slot)); continue; }
      n++;
      const item = f.item_id && filData.items.find((i) => i.id === f.item_id);
      const where = `${pr.printer} · ${slotName(f.slot)}`;
      const fill = f.remain != null ? f.remain / 100 : 1;
      if (item) {
        // where the spool goes when taken out: its home if it is parked in the printer's AMS / box
        const homeId = item.return_to && locById(item.return_to) ? item.return_to : item.location;
        const home = locName(locById(homeId)) || homeId;
        grp.append(el("div", { class: `spool loaded${f.active ? " active" : ""}` },
          spoolIcon(item.color || f.color, { size: 48, fill }),
          el("div", { class: "spool-main" },
            el("div", { class: "title" }, [item.material, item.brand].filter(Boolean).join(" · ")),
            el("div", { class: "sub" }, `${item.color_name || item.color}${f.remain != null ? t(" · {0} % übrig", f.remain) : ""}`),
            el("div", { class: "loaded-badges" },
              el("span", { class: "loaded-badge" }, sym("printer"), ` ${where}`),
              f.active ? el("span", { class: "badge printing mini" }, t("druckt gerade")) : null,
              el("span", { class: "note" }, t("zurück nach: {0}", home))),
            assignSelect(pr, f), afcSendButton(pr, f)),
          readOnlyFil() ? null : el("button", { class: "icon-btn", title: t("Bearbeiten"), "aria-label": t("Bearbeiten"), onclick: () => openSpoolDialog(item) }, sym("pencil"))));
      } else {
        const add = () => openSpoolDialog({ location: firstLocId(true), material: (f.type || "").split(" ")[0],
          color: f.color || "#cccccc", uid: f.uid || "", count: 1, condition: "angefangen" });
        grp.append(el("div", { class: "spool loaded unknown" },
          spoolIcon(f.color, { size: 48, fill }),
          el("div", { class: "spool-main" },
            el("div", { class: "title" }, f.type),
            el("div", { class: "sub" }, t("{0}nicht im Bestand{1}", f.manual ? t("von Hand: ") : "", f.uid ? t(" · Kennung {0}", f.uid) : "")),
            el("div", { class: "loaded-badges" }, el("span", { class: "loaded-badge" }, sym("printer"), ` ${where}`)),
            filData.items.length ? assignSelect(pr, f) : null),
          readOnlyFil() ? null : el("button", { class: "btn", onclick: add }, t("Erfassen"))));
      }
    }
    cnt.textContent = ` · ${tn(n - before, "{0} Spule", "{0} Spulen")}`;
    if (empties.length) grp.append(el("div", { class: "note empty-slots" }, t("{0}: leer – {1}", pr.printer, empties.join(", "))));
    groups.push([pr, grp]);
    list.append(grp);
  }
  // sub tabs: all printers or a single one (only with more than one printer)
  if (groups.length > 1) {
    if (!groups.some(([pr]) => pr.printer_id === loadedTab)) loadedTab = "";
    const show = () => {
      for (const [pr, grp] of groups) grp.hidden = !!loadedTab && pr.printer_id !== loadedTab;
      for (const b of tabs.children) b.classList.toggle("active", b.dataset.sub === loadedTab);
    };
    const tab = (id, label, brand) => el("button", { type: "button", "data-sub": id, class: brand ? `brand-${brand}` : "",
      onclick: () => { loadedTab = id; show(); } }, label);
    const tabs = el("nav", { class: "subtabs loaded-tabs", role: "tablist" }, tab("", t("Alle")),
      ...groups.map(([pr]) => tab(pr.printer_id, pr.printer, brandOf((lastState?.printers || []).find((x) => x.id === pr.printer_id) || {}))));
    list.prepend(tabs);
    show();
  }
  if (!(filData.loaded || []).length) list.append(el("div", { class: "note", style: "padding:8px 2px" }, t("Kein Drucker meldet geladenes Filament.")));
  panel.querySelector(".note").textContent = tn(n, "{0} Spule · wird automatisch aktualisiert", "{0} Spulen · wird automatisch aktualisiert");
  panel.append(list);
  return panel;
}

function spoolRow(it) {
  const save = async (changes) => {
    try { await api("api/filament/items", { method: "POST", json: { ...it, ...changes } }); loadFilament(); }
    catch (e) { toast(e.message, "bad"); }
  };
  const move = el("select", { title: t("Verschieben"), "aria-label": t("Verschieben") },
    el("option", { value: "" }, "→ …"),
    locs().filter((l) => l.id !== it.location).map((l) => el("option", { value: l.id }, `→ ${locName(l)}`)));
  const inPrinter = filData.in_printer?.[it.id] || [];
  const inDryer = dryerQty(it.id);
  const here = Math.max(0, (Number(it.count) || 0) - inPrinter.length - inDryer);
  // moving: with several spools you choose how many go (spools in a printer or dryer stay)
  const doMove = async (to, qty) => {
    try { await api(`api/filament/items/${it.id}/move`, { method: "POST", json: { to, qty } }); loadFilament(); }
    catch (e) { toast(e.message, "bad"); }
  };
  const moveBox = el("div", { class: "move-box", hidden: true });
  move.addEventListener("change", () => {
    const to = move.value;
    if (!to) return;
    if (here <= 1) { doMove(to, 1); return; }
    let qty = 1;
    const num = el("b", {}, "1");
    const set = (n) => { qty = Math.max(1, Math.min(here, n)); num.textContent = String(qty); };
    moveBox.replaceChildren(
      el("span", {}, t("Wie viele nach {0}?", locName(locById(to)))),
      el("span", { class: "counter" },
        el("button", { class: "icon-btn", type: "button", "aria-label": t("weniger"), onclick: () => set(qty - 1) }, "−"),
        num,
        el("button", { class: "icon-btn", type: "button", "aria-label": t("mehr"), onclick: () => set(qty + 1) }, "+")),
      el("span", { class: "note" }, t("von {0}", here)),
      el("button", { class: "btn mini", type: "button", onclick: () => set(here) }, t("Alle")),
      el("button", { class: "btn primary mini", type: "button", onclick: () => doMove(to, qty) }, t("Verschieben")),
      el("button", { class: "btn mini", type: "button", onclick: () => { moveBox.hidden = true; move.value = ""; } }, t("Abbrechen")));
    moveBox.hidden = false;
  });
  return el("div", { class: `spool${Number(it.count) ? "" : " empty"}${Number(it.count) && here === 0 ? " away" : ""}` },
    spoolIcon(it.color, { size: 48, fill: it.condition === "angefangen" && it.remaining_g != null && it.spool_g
      ? Number(it.remaining_g) / Number(it.spool_g) : (it.condition === "angefangen" ? 0.55 : 1) }),
    el("div", { class: "spool-main" },
      el("div", { class: "title", title: [it.material, it.brand].filter(Boolean).join(" · ") },
        [it.material || "?", it.brand].filter(Boolean).join(" · ")),
      el("div", { class: "sub" },
        el("span", { class: `badge mini ${it.condition === "neu" ? "finished" : "paused"}` }, COND_LABEL[it.condition]),
        isLow(it) ? el("span", { class: "badge mini failed", title: t("Weniger als {0} g übrig", lastState?.filament_low_g) }, t("knapp")) : null,
        // important: remaining weight; less important: colour code (only when there is no colour name) and note
        it.condition === "angefangen" && it.remaining_g != null ? el("b", { class: "remain" }, `≈ ${Math.round(it.remaining_g)} g`) : null,
        it.color_name ? el("span", { class: "cname" }, it.color_name) : (it.color ? el("span", { class: "hex" }, it.color) : null),
        it.note ? el("span", { class: "snote" }, it.note) : null,
        filData.spoolman?.source === "sync" && !it.spoolman_id
          ? el("span", { class: "badge mini", title: t("Diese Spule gibt es noch nicht in Spoolman") }, t("nur hier")) : null),
      inPrinter.length || inDryer || it.dried_at || it.return_to ? el("div", { class: "loaded-badges" },
        it.return_to ? el("span", { class: "note", title: t("Kommt an diesen Ort zurück, wenn du die Spule bei laufendem Drucker aus dem AMS nimmst.") },
          sym("returnTo"), " ", t("aus {0}", locName(locById(it.return_to)))) : null,
        inPrinter.length ? el("span", { class: "loaded-badge", title: inPrinter.map((x) => `${x.printer} · ${slotName(x.slot)}`).join(", ") },
          here === 0 && !inDryer
            ? t("Im Drucker geladen: {0}", inPrinter.map((x) => `${x.printer} · ${slotName(x.slot)}`).join(", "))
            : t("+ {0} im Drucker geladen", inPrinter.length)) : null,
        inDryer ? el("span", { class: "loaded-badge dry" }, t("+ {0} im Trockner", inDryer)) : null,
        it.dried_at ? el("span", { class: "note", title: fmtDate(it.dried_at) }, sym("dryer"), " ", t("getrocknet {0}", driedAgo(it.dried_at))) : null) : null,
      moveBox),
    // a Spoolman spool is always one spool; read-only (from Spoolman): nothing to change here
    readOnlyFil() || it.spoolman_id ? null : Number(it.count) && here === 0 ? el("div", { class: "counter" }) : el("div", { class: "counter" },
      el("button", { class: "icon-btn", "aria-label": t("weniger"), onclick: () => save({ count: Math.max(0, (Number(it.count) || 0) - 1) }) }, "−"),
      el("b", { title: inPrinter.length ? t("{0} insgesamt, {1} im Drucker", it.count, inPrinter.length) : "" }, String(here)),
      el("button", { class: "icon-btn", "aria-label": t("mehr"), onclick: () => save({ count: (Number(it.count) || 0) + 1 }) }, "+")),
    readOnlyFil() ? null : move,
    readOnlyFil() ? null : el("button", { class: "icon-btn", title: t("Bearbeiten"), "aria-label": t("Bearbeiten"), onclick: () => openSpoolDialog(it) }, sym("pencil")),
    readOnlyFil() ? null : el("button", { class: "icon-btn", title: t("Löschen"), "aria-label": t("Löschen"), onclick: async () => {
      if (!(await uiConfirm(it.spoolman_id ? t("Spule löschen? In Spoolman wird sie archiviert.") : t("Eintrag löschen?"), { danger: true, ok: t("Löschen") }))) return;
      await api(`api/filament/items/${it.id}`, { method: "DELETE" }); loadFilament();
    } }, sym("trash")));
}

const readOnlyFil = () => !!filData?.read_only;

// Spoolman linked: where the spools come from, comparison, first-start choice
function spoolmanBanner() {
  const sm = filData?.spoolman;
  if (!sm || sm.source === "own") return null;
  const run = async (path, msg) => {
    try { const r = await api(path, { method: "POST" }); if (msg) toast(msg(r), "ok"); loadFilament(); }
    catch (e) { toast(e.message, "bad"); }
  };
  const open = sm.url ? el("a", { class: "btn", href: sm.url, target: "_blank", rel: "noopener" }, t("Spoolman öffnen")) : null;
  const sync = el("button", { class: "btn", onclick: () => run("api/spoolman/sync") }, t("Jetzt abgleichen"));
  const text = sm.source === "spoolman"
    ? t("Bestand aus Spoolman – hier nur angezeigt. Spulen änderst du in Spoolman.")
    : t("Abgleich mit Spoolman: Änderungen hier kommen nach Spoolman und umgekehrt.");
  const box = el("div", { id: "spoolman-banner", class: `spoolman-banner${sm.ok === false ? " warn" : ""}` },
    el("div", { class: "sm-line" }, el("span", { class: "sm-text" }, sym("spool"), " ", text),
      sm.last ? el("span", { class: "note" }, t("abgeglichen {0}", fmtClockTs(sm.last))) : null,
      el("span", { class: "spacer" }), open, sync));
  if (sm.ok === false && sm.error) box.append(el("div", { class: "sm-line bad" }, sym("warning", { state: "warn" }), " ",
    t("Spoolman nicht erreichbar: {0}", sm.error)));
  if (sm.source === "sync" && sm.local_only > 0) {
    box.append(el("div", { class: "sm-line" },
      el("span", {}, tn(sm.local_only, "{0} Spule gibt es nur in 3D-PrintDash.", "{0} Spulen gibt es nur in 3D-PrintDash.")),
      el("span", { class: "spacer" }),
      el("button", { class: "btn primary", onclick: async () => {
        if (await uiConfirm(t("Alle Spulen, die es nur hier gibt, in Spoolman anlegen?")))
          run("api/spoolman/export", (r) => tn(r.exported, "{0} Spule nach Spoolman übertragen", "{0} Spulen nach Spoolman übertragen"));
      } }, t("Nach Spoolman übertragen")),
      el("button", { class: "btn", onclick: async () => {
        if (await uiConfirm(t("Bestand aus Spoolman übernehmen? Spulen, die es nur hier gibt, werden entfernt. Eine Sicherung bleibt im Datenordner.")))
          run("api/spoolman/adopt", (r) => tn(r.removed, "{0} Spule entfernt", "{0} Spulen entfernt"));
      } }, t("Aus Spoolman übernehmen"))));
  }
  return box;
}

// dropdown with an "other…" entry that switches to free text
function pickOrType(options, value, { placeholder = "", other = t("Andere …"), upper = false, onchange }) {
  const OTHER = "__other__";
  const sel = el("select", {});
  const txt = el("input", { placeholder, value: value || "" });
  const wrap = el("div", { class: "pick-or-type" }, sel, txt);
  const fill = (opts, v) => {
    sel.replaceChildren(el("option", { value: "" }, t("– wählen –")), ...opts.map((o) => el("option", { value: o }, o)), el("option", { value: OTHER }, other));
    const known = v && opts.includes(v);
    sel.value = !v ? "" : known ? v : OTHER;
    txt.value = known ? "" : (v || "");
    txt.hidden = sel.value !== OTHER;
  };
  sel.addEventListener("change", () => {
    txt.hidden = sel.value !== OTHER;
    if (sel.value === OTHER) { txt.focus(); onchange(txt.value); } else onchange(sel.value);
  });
  txt.addEventListener("input", () => { if (upper) txt.value = txt.value.toUpperCase(); onchange(txt.value.trim()); });
  fill(options, value);
  return { node: wrap, fill };
}

// colour from a typed colour name ("Army Blue", "Dunkelrot", "Matte Black" ...): English and German words,
// tones typical for filament; "dark"/"light" darken or lighten. null when no colour word is found.
const COLOR_WORDS = {
  black: "#1b1b1b", schwarz: "#1b1b1b", white: "#f4f4f4", weiss: "#f4f4f4", grey: "#8c8c8c", gray: "#8c8c8c",
  grau: "#8c8c8c", silver: "#bfc3c7", silber: "#bfc3c7", red: "#d0312d", rot: "#d0312d", blue: "#1f5fbf",
  blau: "#1f5fbf", navy: "#1f2f55", green: "#2e9b45", gruen: "#2e9b45", yellow: "#f2c500", gelb: "#f2c500",
  orange: "#f07c12", purple: "#7a3db8", violet: "#7a3db8", violett: "#7a3db8", lila: "#9a5fc9", pink: "#ec6fa4",
  rosa: "#f2a5c0", magenta: "#d0278a", brown: "#6e4a32", braun: "#6e4a32", beige: "#d8c39a", gold: "#c9a227",
  bronze: "#a0692e", copper: "#b5653a", kupfer: "#b5653a", cyan: "#16b2c9", tuerkis: "#1fb3a6", turquoise: "#1fb3a6",
  teal: "#13807a", olive: "#6b7a2a", oliv: "#6b7a2a", mint: "#8fd9b6", lime: "#9bcf2f", ivory: "#efe8d2",
  cream: "#efe3c4", creme: "#efe3c4", natural: "#e6dfcc", natur: "#e6dfcc", transparent: "#e8eef0", clear: "#e8eef0",
};
function colorFromName(name) {
  const words = String(name || "").toLowerCase().replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue")
    .replace(/ß/g, "ss").split(/[^a-z]+/).filter(Boolean);
  let hex = null, shade = 0;
  for (const w of words) {
    if (/^(dark|dunkel)/.test(w)) shade = -1; else if (/^(light|hell|pastel)/.test(w)) shade = 1;
    // last colour word wins ("Army Blue" -> blue); German compounds too ("Dunkelrot", "Hellblau")
    const rest = w.replace(/^(dunkel|hell|pastell)/, "");
    if (COLOR_WORDS[w]) hex = COLOR_WORDS[w]; else if (COLOR_WORDS[rest]) hex = COLOR_WORDS[rest];
  }
  if (!hex || !shade) return hex;
  const mix = shade < 0 ? 0 : 255, f = 0.35;
  return "#" + [1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * (1 - f) + mix * f)
    .toString(16).padStart(2, "0")).join("");
}

function openSpoolDialog(item) {
  const it = { brand: "", material: "PLA", color: "#ffffff", color_name: "", count: 1, condition: "neu",
    spool_g: 1000, remaining_g: null, note: "", location: firstLocId(), ...item };
  const isNew = !item.id;
  if (isNew && item.brand && brandByName(item.brand) && item.spool_g == null) it.spool_g = brandByName(item.brand).spool_g;
  const dlg = $("#spool-dialog");
  const form = $("#spool-form");
  form.innerHTML = "";
  const input = (label, key, attrs = {}) => {
    const inp = el("input", { value: it[key] ?? "", ...attrs });
    inp.addEventListener("input", () => { it[key] = attrs.type === "number" ? (inp.value === "" ? null : Number(inp.value)) : inp.value; });
    return el("label", { class: "field" }, label, inp);
  };
  const colorInp = el("input", { type: "color", value: it.color });
  const nameInp = el("input", { value: it.color_name, placeholder: t("z. B. Jade White") });
  // a new spool takes its colour from the typed name, until a colour is chosen by hand
  let colorByHand = !isNew;
  nameInp.addEventListener("input", () => {
    it.color_name = nameInp.value;
    const hex = colorByHand ? null : colorFromName(nameInp.value);
    if (hex) setColor(hex);
  });
  const preview = el("span", {}, spoolIcon(it.color, { size: 34 }));
  const setColor = (hex, name) => {
    it.color = hex; colorInp.value = hex;
    preview.replaceChildren(spoolIcon(hex, { size: 34 }));
    if (name !== undefined) { it.color_name = name; nameInp.value = name; }
    renderSwatches();
  };
  colorInp.addEventListener("input", () => { colorByHand = true; setColor(colorInp.value); });
  const spoolG = input(t("Spulengewicht (g)"), "spool_g", { type: "number", min: "0", step: "50" });

  // brand -> materials -> colour swatches
  const swatches = el("div", { class: "swatches pick" });
  const renderSwatches = () => {
    const b = brandByName(it.brand);
    const cols = (b?.colors || []).filter((c) => !c.material || !it.material || c.material === it.material);
    swatches.replaceChildren(...cols.map((c) => el("button", {
      type: "button", class: `cswatch${c.color.toLowerCase() === String(it.color).toLowerCase() && (c.name || "") === (it.color_name || "") ? " sel" : ""}`,
      title: [c.name, c.material].filter(Boolean).join(" · "),
      onclick: () => { colorByHand = true; setColor(c.color, c.name || ""); },
    }, spoolIcon(c.color, { size: 22 }), el("span", {}, c.name || c.color))));
    swatches.hidden = !cols.length;
  };
  const matOptions = () => {
    const b = brandByName(it.brand);
    return b?.materials?.length ? b.materials : allMaterials();
  };
  const matPick = pickOrType(matOptions(), it.material, { placeholder: t("z. B. PLA-MATTE"), upper: true,
    onchange: (v) => { it.material = v.toUpperCase(); renderSwatches(); } });
  const brandPick = pickOrType((filData.brands || []).map((b) => b.name), it.brand, { placeholder: t("Neue Marke"), other: t("Andere / neue Marke …"),
    onchange: (v) => {
      it.brand = v;
      const b = brandByName(v);
      if (b && isNew) { it.spool_g = b.spool_g; $("input", spoolG).value = b.spool_g; }
      const opts = matOptions();
      if (b?.materials?.length && !opts.includes(it.material)) it.material = opts.length === 1 ? opts[0] : (opts.includes("PLA") ? "PLA" : opts[0]);
      matPick.fill(opts, it.material);
      renderSwatches();
    } });
  renderSwatches();

  const remaining = input(t("Restgewicht (g, optional)"), "remaining_g", { type: "number", min: "0", step: "10" });
  const cond = el("select", {}, Object.entries(COND_LABEL).map(([v, l]) => el("option", { value: v, selected: it.condition === v }, l)));
  cond.addEventListener("change", () => { it.condition = cond.value; remaining.hidden = cond.value !== "angefangen"; });
  remaining.hidden = it.condition !== "angefangen";
  if (!locById(it.location)) it.location = firstLocId();
  const loc = el("select", {}, locs().map((l) => el("option", { value: l.id, selected: it.location === l.id }, locName(l))));
  loc.addEventListener("change", () => { it.location = loc.value; });
  form.append(
    el("div", { class: "dialog-head" }, el("h3", {}, item.id ? t("Filament bearbeiten") : t("Filament hinzufügen")),
      el("button", { class: "icon-btn", value: "cancel", "aria-label": t("Schliessen") }, sym("close"))),
    el("div", { class: "fields" },
      el("label", { class: "field" }, t("Marke"), brandPick.node,
        (filData.brands || []).length ? null : el("small", {}, t("Tipp: Marken unter Filament → Marken erfassen"))),
      el("label", { class: "field" }, t("Material"), matPick.node),
      el("div", { class: "field wide" }, t("Farbe"), swatches, el("div", { class: "color-row" }, preview, colorInp, nameInp)),
      input(t("Anzahl Spulen"), "count", { type: "number", min: "0", step: "1" }),
      el("label", { class: "field" }, t("Zustand"), cond),
      spoolG,
      remaining,
      el("label", { class: "field" }, t("Ort"), loc),
      input(t("Notiz"), "note", { placeholder: t("optional") }),
      el("label", { class: "field wide" }, t("Kennung / Seriennummer (optional)"),
        (() => { const u = el("input", { value: it.uid || "", placeholder: t("z. B. RFID-Nummer der Bambu-Spule") });
          u.addEventListener("input", () => { it.uid = u.value.trim(); }); return u; })(),
        el("small", {}, t("Leer = Erkennung im Drucker über Material + Farbe.")))),
    el("div", { class: "dialog-actions" },
      el("button", { class: "btn", value: "cancel" }, t("Abbrechen")),
      el("button", { class: "btn primary", type: "button", onclick: async () => {
        if (!it.material) { toast(t("Bitte Material angeben"), "bad"); return; }
        try {
          await api("api/filament/items", { method: "POST", json: it });
          await rememberInBrand(it).catch(() => {});
          dlg.close(); loadFilament();
        } catch (e) { toast(e.message, "bad"); }
      } }, t("Speichern"))));
  dlg.showModal();
}

// new brand / material / colour from a saved spool is added to the brand list
async function rememberInBrand(it) {
  const name = String(it.brand || "").trim();
  if (!name) return;
  const existing = brandByName(name);
  const b = existing ? JSON.parse(JSON.stringify(existing)) : { name, spool_g: it.spool_g || 1000, materials: [], colors: [] };
  let changed = !existing;
  const mat = String(it.material || "").toUpperCase();
  if (mat && !b.materials.includes(mat)) { b.materials.push(mat); changed = true; }
  const cname = String(it.color_name || "").trim();
  if (cname && !b.colors.some((c) => c.name.toLowerCase() === cname.toLowerCase() && (!c.material || c.material === mat))) {
    b.colors.push({ name: cname, color: it.color, material: mat }); changed = true;
  }
  if (changed) pricesAdded(await api("api/filament/brands", { method: "POST", json: b }));
}

// tell the user when a new material got its own row under "Filament prices"
function pricesAdded(res) {
  const added = res?.added_prices || [];
  if (!added.length) return;
  const cur = lastState?.costs?.currency || guessCurrency();
  toast(t("Zu den Filamentpreisen hinzugefügt: {0} – Preis bei Bedarf unter Einstellungen anpassen",
    added.map((a) => `${a.name} (${a.price} ${cur}/kg)`).join(", ")), "ok");
  if (lastState?.costs?.materials) for (const a of added) lastState.costs.materials[a.name] = a.price;
}


// -- filament dryers -------------------------------------------------------------
function dryerQty(itemId) {
  return (filData?.in_dryer?.[itemId] || []).reduce((n, x) => n + x.qty, 0);
}
function serverNow() {
  return Date.now() / 1000 - (filData?._clientOffset || 0);
}
function driedAgo(ts) {
  const days = Math.floor((serverNow() - ts) / 86400);
  return days <= 0 ? t("heute") : days === 1 ? t("gestern") : t("vor {0} Tagen", days);
}
function fmtClockTs(ts) {
  return fmtClock(new Date(ts * 1000));
}
function itemLabel(it) {
  return [it.material, it.brand, it.color_name].filter(Boolean).join(" · ") || t("Spule");
}

let dryerTick = null;
function dryerPanel() {
  const dryers = filData.dryers || [];
  const panel = el("section", { class: "fil-loc dryer-loc" });
  const countSel = el("select", { "aria-label": t("Anzahl Trockner") },
    [0, 1, 2, 3, 4].map((n) => el("option", { value: n, selected: n === dryers.length }, n === 0 ? t("keine") : String(n))));
  countSel.addEventListener("change", async () => {
    try { await api("api/filament/dryers", { method: "PUT", json: { count: Number(countSel.value) } }); loadFilament(); }
    catch (e) { toast(e.message, "bad"); countSel.value = dryers.length; }
  });
  const running = dryers.filter((d) => d.job).length;
  panel.append(el("header", { class: "fil-head" },
    el("div", {}, el("h3", {}, sym("dryer"), " ", t("Trockner")),
      el("span", { class: "note" }, dryers.length ? t("{0} von {1} in Betrieb", running, dryers.length) : t("Anzahl Trockner wählen"))),
    el("label", { class: "dryer-count" }, t("Anzahl"), countSel)));
  if (!dryers.length) return panel;
  const grid = el("div", { class: "dryer-grid" });
  for (const d of dryers) grid.append(dryerCard(d));
  panel.append(grid);
  clearInterval(dryerTick);
  if (running) dryerTick = setInterval(() => {
    if (currentView !== "filament") return;
    document.querySelectorAll("[data-dryer-end]").forEach((n) => updateDryerTime(n));
  }, 15000);
  return panel;
}

function updateDryerTime(node) {
  const end = Number(node.dataset.dryerEnd), start = Number(node.dataset.dryerStart);
  const left = Math.max(0, end - serverNow());
  node.querySelector(".dryer-left").textContent = left > 0 ? t("noch {0}", fmtDuration(left)) : t("fertig – wird abgeschlossen …");
  node.querySelector(".bar").style.width = `${Math.min(100, (serverNow() - start) / (end - start) * 100)}%`;
}

function dryerCard(d) {
  const byId = Object.fromEntries(filData.items.map((i) => [i.id, i]));
  const act = async (path, json) => {
    try { await api(`api/filament/dryers/${d.id}/${path}`, { method: "POST", json }); loadFilament(); }
    catch (e) { toast(e.message, "bad"); }
  };
  const rename = el("button", { class: "icon-btn", title: t("Umbenennen"), "aria-label": t("Umbenennen"), onclick: async () => {
    const name = await uiPrompt(t("Name des Trockners"), d.name);
    if (!name) return;
    try { await api(`api/filament/dryers/${d.id}`, { method: "PUT", json: { name } }); loadFilament(); } catch (e) { toast(e.message, "bad"); }
  } }, sym("pencil"));
  const card = el("div", { class: `dryer${d.job ? " running" : ""}` },
    el("div", { class: "dryer-head" }, el("b", {}, d.name), rename, el("span", { class: "spacer" }),
      el("span", { class: `badge ${d.job ? "printing" : "idle"}` }, d.job ? t("trocknet") : t("frei"))));
  if (d.job) {
    const j = d.job;
    const time = el("div", { class: "dryer-time", "data-dryer-end": j.end, "data-dryer-start": j.start },
      el("div", { class: "time-row" }, el("span", { class: "big dryer-left" }), el("span", { class: "small" }, t("fertig um {0}", fmtClockTs(j.end))),
        j.temp ? el("span", { class: "chip" }, `${j.temp} °C`) : null),
      el("div", { class: "progress" }, el("div", { class: "bar" })));
    updateDryerTime(time);
    card.append(time,
      el("div", { class: "dryer-items" }, j.items.map((e) => {
        const it = byId[e.item_id];
        return el("div", { class: "dryer-item" }, spoolIcon(it?.color || "#ccc", { size: 26 }),
          el("span", {}, `${e.qty > 1 ? e.qty + "× " : ""}${it ? itemLabel(it) : "?"}`),
          it ? el("span", { class: "note" }, sym("returnTo"), ` ${locName(locById(it.location))}`) : null);
      })),
      el("div", { class: "row-btns" },
        el("button", { class: "btn", onclick: () => act("extend", { minutes: 30 }) }, "+30 min"),
        el("button", { class: "btn", onclick: () => act("extend", { minutes: 60 }) }, "+1 h"),
        el("button", { class: "btn primary", onclick: () => act("stop", { done: true }) }, t("Jetzt fertig")),
        el("button", { class: "btn danger", onclick: async () => { if (await uiConfirm(t("Trocknung abbrechen? Die Spulen kehren zurück, ohne als getrocknet markiert zu werden."), { danger: true, ok: t("Stopp") })) act("stop", { done: false }); } }, t("Abbrechen"))));
  } else {
    if (d.last) card.append(el("div", { class: "note" },
      t("Zuletzt: {0} · {1}{2}", fmtDate(d.last.start), fmtDuration((d.last.end - d.last.start)), d.last.done ? "" : t(" (abgebrochen)"))));
    card.append(el("div", { class: "row-btns" },
      el("button", { class: "btn primary", onclick: () => openDryerDialog(d) }, t("Spulen einlegen & starten")),
      d.last ? el("button", { class: "btn", title: t("Gleiche Spulen und Zeit nochmals"), onclick: () => openDryerDialog(d, d.last) }, t("Wie zuletzt")) : null));
  }
  return card;
}

function openDryerDialog(d, preset = null) {
  const dlg = $("#dryer-dialog");
  const form = $("#dryer-form");
  const guide = filData.dry_guide || {};
  // spools available at home (not in a printer or another dryer)
  const avail = filData.items.map((it) => ({ it,
    free: (Number(it.count) || 0) - (filData.in_printer?.[it.id] || []).length - dryerQty(it.id) }))
    .filter((x) => x.free > 0)
    .sort((a, b) => locs().findIndex((l) => l.id === a.it.location) - locs().findIndex((l) => l.id === b.it.location)
      || itemLabel(a.it).localeCompare(itemLabel(b.it)));
  const chosen = new Map();
  for (const e of preset?.items || []) {
    const a = avail.find((x) => x.it.id === e.item_id);
    if (a) chosen.set(e.item_id, Math.min(e.qty, a.free));
  }
  let manual = !!preset;
  const hours = el("input", { type: "number", min: "0", step: "0.5", value: preset ? (preset.minutes || 0) / 60 : 6 });
  const temp = el("input", { type: "number", min: "0", step: "5", value: preset?.temp ?? "", placeholder: t("optional") });
  const tip = el("small", {});
  [hours, temp].forEach((i) => i.addEventListener("input", () => { manual = true; }));
  const suggest = () => {
    const mats = [...new Set([...chosen.keys()].map((id) => materialFamily(filData.items.find((i) => i.id === id)?.material)))].filter(Boolean);
    const g = mats.map((m) => [m, guide[m]]).filter(([, v]) => v);
    if (!g.length) { tip.textContent = t("Richtwerte: Angaben des Herstellers beachten."); return; }
    const tMin = Math.min(...g.map(([, v]) => v[0])), h = Math.max(...g.map(([, v]) => v[1]));
    tip.textContent = t("Richtwert: {0}{1}. Herstellerangaben haben Vorrang.", g.map(([m, v]) => `${m} ${v[0]} °C / ${v[1]} h`).join(" · "), g.length > 1 ? t(" → gemischt: {0} °C, {1} h", tMin, h) : "");
    if (!manual) { hours.value = h; temp.value = tMin; }
  };
  const list = el("div", { class: "dryer-pick" });
  let curLoc = null;
  for (const { it, free } of avail) {
    if (it.location !== curLoc) { curLoc = it.location; list.append(el("div", { class: "pick-loc" }, locName(locById(curLoc)) || curLoc)); }
    const cb = el("input", { type: "checkbox", checked: chosen.has(it.id) });
    const qty = el("input", { type: "number", min: "1", max: String(free), value: String(chosen.get(it.id) || 1), class: "qty", hidden: free < 2 });
    const sync = () => { if (cb.checked) chosen.set(it.id, Math.max(1, Math.min(free, Number(qty.value) || 1))); else chosen.delete(it.id); suggest(); };
    cb.addEventListener("change", sync); qty.addEventListener("input", sync);
    list.append(el("label", { class: "pick-row" }, cb, spoolIcon(it.color, { size: 24 }),
      el("span", { class: "pick-name" }, itemLabel(it), el("small", {}, ` ${COND_LABEL[it.condition] || ""}${it.dried_at ? t(" · getrocknet {0}", driedAgo(it.dried_at)) : ""}`)),
      free > 1 ? el("span", { class: "note" }, t("von {0}", free)) : null, qty));
  }
  if (!avail.length) list.append(el("p", { class: "note" }, t("Keine freien Spulen im Bestand.")));
  suggest();
  form.replaceChildren(
    el("div", { class: "dialog-head" }, el("h3", {}, t("{0}: Trocknung starten", d.name)),
      el("button", { class: "icon-btn", value: "cancel", "aria-label": t("Schliessen") }, sym("close"))),
    el("div", { class: "field wide" }, t("Spulen einlegen"), list),
    el("div", { class: "fields" },
      el("label", { class: "field" }, t("Dauer (Stunden)"), hours),
      el("label", { class: "field" }, t("Temperatur (°C, nur zur Info)"), temp),
      el("div", { class: "field wide" }, tip)),
    el("div", { class: "dialog-actions" },
      el("button", { class: "btn", value: "cancel" }, t("Abbrechen")),
      el("button", { class: "btn primary", type: "button", onclick: async () => {
        const minutes = Math.round((Number(hours.value) || 0) * 60);
        try {
          await api(`api/filament/dryers/${d.id}/start`, { method: "POST", json: {
            items: [...chosen].map(([item_id, qty]) => ({ item_id, qty })), minutes, temp: temp.value === "" ? null : Number(temp.value) } });
          dlg.close(); toast(t("{0} läuft – fertig um {1}", d.name, fmtClockTs(serverNow() + minutes * 60)), "ok"); loadFilament();
        } catch (e) { toast(e.message, "bad"); }
      } }, t("Starten"))));
  dlg.showModal();
}
