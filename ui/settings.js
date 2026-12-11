// Settings app ("Mai mult"): list on the left (search, orange icons) + detail pane, in the warm dark house style
// (big header card, grouped rows). Holds the general settings and every card that is not on the home screen.
// Built once; each part is redrawn only when it changes and not while a finger is on it (no scroll is interrupted).
import { CARDS } from "./cards/index.js";
import { ICON, tileMeta } from "./tiles.js";
import { esc } from "./cards/util.js";
import { t, tt, lang, LANGS, addTexts } from "./i18n.js";
import { setHTML, toast } from "./core.js";
import { ui, setUI, PRESETS, presetOn, togglePreset } from "./a11y.js";
import { readerSync } from "./reader.js";
import { logout, openKioskExit } from "./auth.js";

// Cards already on a home app (Siguranță, Grijă, Scene, Homie, Cameră) or in the room view (lights, devices): not repeated here.
// Access (door cards) is shown on the Account page.
const HIDE = new Set(["Scenes", "Usa", "Alarma", "Away", "Wellbeing", "Assistant", "Lights", "Lumini (simulat)",
  "Sleep hours (wellbeing)", "Camera gallery", "Access"]);
// Technical pages for the family / caregiver: their own short list at the bottom.
const FAMILY = new Set(["Rules (if... then...)", "Defense", "History", "Profile and configuration", "Simulation"]);
// Icon + colour of cards that have no home-screen tile (tiles.js has the rest).
const LOOK = {
  "Away": ["house", "#ff9f0a"], "History": ["list", "#8e8e93"], "Defense": ["shield", "#ff453a"],
  "Devices on the network": ["wifi", "#0a84ff"], "Rules (if... then...)": ["bolt", "#bf5af2"],
  "Lights": ["bulb", "#ffd60a"], "Scenes": ["sunrise", "#ff9f0a"], "Profile and configuration": ["people", "#8e8e93"],
  "Intercom": ["bell", "#30d158"], "Phone": ["phone", "#30d158"], "Wellbeing": ["heart", "#ff375f"],
  "Test senzori (placa reala)": ["wrench", "#98989d"], "Simulation": ["bolt", "#ff9f0a"],
};
const group = (rows) => `<div class="st-group">${rows.join("")}</div>`;
const row = (attrs, label, right = "", ic = "") =>
  `<button class="st-row" ${attrs}>${ic}<span>${label}</span><span class="st-val">${right}</span></button>`;
const a11yArgs = (args) => `data-cmd="a11y.set" data-args="${esc(JSON.stringify(args))}"`;
const toggle = (on) => `<i class="st-sw${on ? " on" : ""}"></i>`;

// Accessibility: one-tap presets for a need, then every option grouped by who it helps.
// Screen options live in a11y.js (this screen); the house ones go through a11y.set.
function accessibility(s) {
  const sw = (k) => row(`data-a11ui="${k}"`, t(UI_ROWS[k]), toggle(ui[k]));
  const hub = (k, label) => row(a11yArgs({ [k]: !s.a11y?.[k] }), t(label), toggle(s.a11y?.[k]));
  const presets = PRESETS.map((p) => {
    const on = presetOn(p, s), cmd = p.hub ? a11yArgs(Object.fromEntries(Object.keys(p.hub).map((k) => [k, !on]))) : "";
    return `<button class="st-preset${on ? " on" : ""}" data-a11preset="${p.id}" ${cmd}><i>${ICON[p.icon]}</i><b>${esc(t(p.label))}</b><small>${esc(t(p.desc))}</small></button>`;
  }).join("");
  const sizes = ["Normal", "Large", "Extra large"].map((n, i) => `<button class="st-chip${ui.text === i ? " on" : ""}" data-a11text="${i}">${t(n)}</button>`).join("");
  const head = (h) => `<h3 class="st-h">${esc(t(h))}</h3>`;
  return `<div class="st-presets">${presets}</div>
    ${head("Vision")}${group([
      `<div class="st-row st-static"><span>${t("Text size")}</span><span class="st-val st-chips">${sizes}</span></div>`,
      sw("reader"), sw("bold"), sw("solid"), sw("speak"),
      row("data-a11y", t("High contrast (black and white)"), toggle(document.body.classList.contains("a11y")))])}
    ${head("Hearing")}${group([hub("visual_alerts", "Flash the lights on alarms"), sw("flash")])}
    <p class="st-note">${esc(t("Red: gas, intruder. Orange: emergency. Blue: doorbell. Green: medicine."))}</p>
    ${head("Mobility")}${group([sw("big"), hub("sos_unlock", "Unlock the door on SOS")])}
    <p class="st-note">${esc(t("So help can get in."))}</p>
    ${head("Memory and calm")}${group([sw("calm")])}`;
}
const UI_ROWS = { reader: "Screen reader", bold: "Bold text", solid: "Solid colours (no glass)", speak: "Read alerts aloud", flash: "Flash the screen edge on alarms",
  big: "Bigger buttons", calm: "No motion" };

// Homie's Romanian voice (hub/homie/tts.py): a man's or a warm woman's voice, when both are installed.
function voices(s) {
  const tv = s.tts || {}, VN = { female: "Woman", male: "Man" };
  if ((tv.voices || []).length < 2) return "";
  return `<h3 class="st-h">${esc(t("Homie's voice"))}</h3>` + group(tv.voices.map((v) =>
    row(`data-cmd="tts.voice" data-args="${esc(JSON.stringify({ voice: v }))}"`, t(VN[v]), v === tv.voice ? ICON.check : "")));
}

// The Access card's door-card list, under the account rows (one place for password and cards).
function doorCards(s, cards) {
  const c = cards.find((x) => x.title === "Access");
  if (!c) return "";
  try { return `<h3 class="st-h">${esc(t("Door cards"))}</h3><div class="st-group st-card">${c.render(s)}</div>`; }
  catch (e) { return `<p class="muted">${esc(e.message)}</p>`; }
}

function pages(s, cards) {
  const a = s.arduino;
  const list = [
    { id: "general", label: "General", icon: "gear", color: "#8e8e93", body: () => group([
      row("", t("Arduino"), esc(t(!a.online ? "Arduino offline" : a.fake ? "Arduino simulated" : "Arduino connected"))),
      row("", t("Version"), esc(s.version || "")),
      ...(s.kiosk?.available ? [row(`data-kioskexit`, t("Minimize"), ICON.chev)] : []),
    ]) + voices(s) },
    { id: "language", label: "Language", icon: "globe", color: "#0a84ff", body: () => group(
      Object.entries(LANGS).map(([k, n]) => row(`data-lang="${k}"`, n, k === lang() ? ICON.check : ""))) },
    { id: "accessibility", label: "Accessibility", icon: "access", color: "#0a84ff", body: () => accessibility(s) },
    { id: "home", label: "Home Screen", icon: "grid", color: "#5e5ce6", body: () => group([
      row("data-edit", t("Arrange the home screen"), ICON.chev), row("data-idle-edit", t("Idle clock"), ICON.chev)]) },
  ];
  // Account + Sign out, here on the touchscreen and on the phone ("Mai mult" opens this same page there).
  if (s.auth?.configured) list.splice(1, 0, { id: "account", label: "Account", icon: "people", color: "#ff375f", body: () => group([
    row("", esc(t("Signed in as {e}", { e: s.auth.email || "" }))),
    row('data-ui="account"', t("Password and cards"), ICON.chev),
    row("data-logout", `<b class="st-danger">${t("Sign out")}</b>`)]) + doorCards(s, cards) });
  const cardPages = cards.filter((c) => !HIDE.has(c.title)).map((c) => {
    const m = LOOK[c.title] ? { icon: LOOK[c.title][0], color: LOOK[c.title][1] } : tileMeta(c);
    return { id: `card:${c.title}`, label: tt(c.title), raw: true, family: FAMILY.has(c.title), icon: typeof m.icon === "function" ? m.icon(s) : m.icon, color: m.color, card: c };
  });
  return [list, cardPages];
}

let sel = "general", detail = false, query = "", touching = false;   // detail: narrow screens show one pane at a time
addEventListener("pointerdown", (e) => { if (e.target.closest(".st")) touching = true; });
addEventListener("pointerup", () => { touching = false; });
addEventListener("pointercancel", () => { touching = false; });

const icon = (p, big) => `<span class="st-ic${big ? " big" : ""}" style="--c:${p.color}">${ICON[p.icon] || ICON.house}</span>`;
const label = (p) => (p.raw ? p.label : t(p.label));

let lastState = null;   // for the presets: is the house part already on?
export function settings(s, body, cards) {
  lastState = s;
  if (body.dataset.ids !== "settings") {
    body._html = null; body.dataset.ids = "settings";
    setHTML(body, `<div class="st"><aside class="st-side"><label class="st-search">${ICON.search}<input type="search" data-stsearch></label>
      <nav class="st-nav"></nav></aside><main class="st-main"></main></div>`);
  }
  if (touching) return;
  const st = body.querySelector(".st"), [general, cardPages] = pages(s, cards), all = [...general, ...cardPages];
  const p = all.find((x) => x.id === sel) || all[0];
  st.classList.toggle("show-main", detail);
  st.querySelector("[data-stsearch]").placeholder = t("Search");
  const item = (x) => `<button class="st-item${x === p ? " on" : ""}" data-stpage="${esc(x.id)}" data-label="${esc(label(x).toLowerCase())}">${icon(x)}<span>${esc(label(x))}</span></button>`;
  const house = cardPages.filter((x) => !x.family), family = cardPages.filter((x) => x.family);
  setHTML(st.querySelector(".st-nav"), `<div class="st-list">${general.map(item).join("")}</div><div class="st-list">${house.map(item).join("")}</div>${
    family.length ? `<h4 class="st-sub">${esc(t("For the family"))}</h4><div class="st-list">${family.map(item).join("")}</div>` : ""}`);
  filter(st);
  let inner;
  if (p.card) { try { inner = `<div class="st-group st-card">${p.card.render(s)}</div>`; } catch (e) { inner = `<p class="muted">${esc(e.message)}</p>`; } }
  else inner = p.body();
  setHTML(st.querySelector(".st-main"), `<button class="st-back" data-stback>${ICON.back}${t("Settings")}</button>
    <div class="st-hero">${icon(p, true)}<h2>${esc(label(p))}</h2></div>${inner}`);
}

function filter(st) {
  for (const b of st.querySelectorAll(".st-item")) b.hidden = !!query && !b.dataset.label.includes(query);
}
document.addEventListener("input", (e) => {
  if (!e.target.matches?.("[data-stsearch]")) return;
  query = e.target.value.trim().toLowerCase();
  filter(e.target.closest(".st"));
});

// Clicks that only change what Settings shows. Returns true when handled (the caller redraws).
export function settingsClick(ev) {
  const u = ev.target.closest("[data-a11ui]");
  if (u) { setUI({ [u.dataset.a11ui]: !ui[u.dataset.a11ui] }); readerSync(); return true; }
  const tx = ev.target.closest("[data-a11text]");
  if (tx) { setUI({ text: +tx.dataset.a11text }); return true; }
  const pr = ev.target.closest("[data-a11preset]");
  if (pr) {   // the screen part now; the house part (if any) goes on as a command
    togglePreset(PRESETS.find((p) => p.id === pr.dataset.a11preset), lastState || {});
    return !pr.dataset.cmd;
  }
  const pg = ev.target.closest("[data-stpage]");
  if (pg) { sel = pg.dataset.stpage; detail = true; const m = document.querySelector(".st-main"); if (m) m.scrollTop = 0; return true; }
  if (ev.target.closest("[data-stback]")) { detail = false; return true; }
  if (ev.target.closest("[data-kioskexit]")) { openKioskExit(); return true; }   // auth.js: password, then the desktop
  if (ev.target.closest("[data-logout]")) { logout(); return true; }   // auth.js: ends the session, back to the login screen
  return false;
}


addTexts({
  ro: { "Version": "Versiune", "Simulation": "Simulare", "Arduino simulated": "Arduino simulat", "For the family": "Pentru familie", "Door cards": "Cartele de ușă", "Password and cards": "Parolă și cartele" },
});
