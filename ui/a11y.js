// Accessibility of the screen itself (Settings > Accessibility). Saved on this screen (localStorage) and on
// the hub (a11y.ui), so a reset screen or a new one gets them back; the hub copy wins when it changes. The house-side ones (lights flash on alarms, door unlocks on SOS) are in hub hub/homie.
// Presets set a group of options for one need in one tap; each option can still be changed by hand.
import { th, lang } from "./i18n.js";
import { send } from "./core.js";

const KEY = "a11y.ui";
// text: 0 normal, 1 large, 2 extra large. solid: no glass (plain colours). speak: read alerts aloud.
// flash: the screen edge pulses red during an alarm. big: bigger buttons. calm: no motion.
// reader: screen reader for blind people (reader.js: tap reads, double tap presses, swipe moves).
const DEF = { text: 0, reader: false, bold: false, solid: false, speak: false, flash: false, big: false, calm: false };
export const TEXT = [1, 1.18, 1.36];

export const PRESETS = [
  { id: "hearing", label: "Hearing loss", icon: "ear", desc: "Lights and screen flash on alarms",
    ui: { flash: true }, hub: { visual_alerts: true } },
  { id: "vision", label: "Low vision", icon: "eye", desc: "Big bold text, solid colours, alerts read aloud",
    ui: { text: 2, bold: true, solid: true, speak: true } },
  { id: "mobility", label: "Limited mobility", icon: "hand", desc: "Bigger buttons, door opens on SOS",
    ui: { big: true }, hub: { sos_unlock: true } },
  { id: "elderly", label: "Older people", icon: "heart", desc: "Larger text, no motion, alerts read aloud, door opens on SOS",
    ui: { text: 1, calm: true, speak: true, big: true }, hub: { sos_unlock: true } },
];

function load() {
  try { return { ...DEF, ...JSON.parse(localStorage.getItem(KEY) || "{}") }; } catch { return { ...DEF }; }
}
export const ui = load();

function apply() {
  const b = document.body.classList;
  b.toggle("ts-1", ui.text === 1); b.toggle("ts-2", ui.text === 2);
  document.documentElement.style.setProperty("--tz", TEXT[ui.text] || 1);
  b.toggle("a11y-bold", ui.bold);
  b.toggle("solid", ui.solid); b.toggle("lg-off", ui.solid);
  b.toggle("big-touch", ui.big);
  b.toggle("calm", ui.calm);
}

let hubSeen = null;   // last a11y.ui seen from the hub (JSON)
function keep() { try { localStorage.setItem(KEY, JSON.stringify(ui)); } catch {} }

export function setUI(patch) {
  Object.assign(ui, patch);
  keep();
  apply();
  hubSeen = JSON.stringify(ui);
  send("a11y.ui", { ...ui });
}

// The hub's copy changed (another screen, or this one after a reset): take it. None on the hub yet: send ours.
function syncFromHub(s) {
  if (!s.a11y) return;
  if (!s.a11y.ui) { if (hubSeen === null) { hubSeen = ""; send("a11y.ui", { ...ui }); } return; }
  const j = JSON.stringify(s.a11y.ui);
  if (j === hubSeen) return;
  hubSeen = j;
  Object.assign(ui, s.a11y.ui);
  keep();
  apply();
}

export const presetOn = (p, s) => Object.entries(p.ui).every(([k, v]) => ui[k] === v) && Object.keys(p.hub || {}).every((k) => s.a11y?.[k]);
// Tap a preset: on if it was off, off if it was on. Returns the hub part to send, or null.
export function togglePreset(p, s) {
  const off = presetOn(p, s);
  setUI(Object.fromEntries(Object.entries(p.ui).map(([k, v]) => [k, off ? DEF[k] : v])));
  return p.hub ? Object.fromEntries(Object.keys(p.hub).map((k) => [k, !off])) : null;
}

// ---------- during alarms: a red pulsing frame round the screen, and the alert read aloud ----------
const frame = document.createElement("div");
frame.id = "a11y-flash";
frame.hidden = true;
document.body.append(frame);
const VOICE = { ro: "ro-RO", en: "en-GB", es: "es-ES", fr: "fr-FR", de: "de-DE" };
let said = null;   // alert ids already read (null: first update, nothing is read for alerts already on screen)

export function a11yUpdate(s) {
  syncFromHub(s);
  const alarm = !!(s.gas?.alarm || s.emergency?.active || s.alerts?.some((a) => a.level === "critical"));
  frame.hidden = !(ui.flash && alarm);
  const now = new Set((s.alerts || []).map((a) => a.id));
  if (said && ui.speak && "speechSynthesis" in window) {
    for (const a of s.alerts || []) {
      if (said.has(a.id)) continue;
      const u = new SpeechSynthesisUtterance(th(a.text));
      u.lang = VOICE[lang()] || "en-GB";
      u.rate = 0.9;
      speechSynthesis.speak(u);
    }
  }
  said = now;
}

apply();
