// "Floating Command Deck": the settings panel opened by the gear on the 3D house.
// Three columns: accessibility profile | hardware + live demo | voice + thresholds. Settings are kept in the hub
// (hub/homie, "decisions.set"), so every screen and the phone show the same values.
import { send, setHTML } from "./core.js";
import { ICON } from "./tiles.js";
import { handleSensorTrigger, speak, isKiosk } from "./voice.js";
import { t, lang } from "./i18n.js";
import { esc } from "./cards/util.js";

const $ = (s) => document.querySelector(s);
let open = false, drag = null, state = null;

const PROFILES = [
  ["mobility", "Reduced mobility", "The key opens the door and turns the light on.", "unlock"],
  ["vision", "Low vision", "Reads everything aloud.", "speaker"],
  ["senior", "Senior safety", "Gas: SOS and door unlocked. Pill reminder.", "heart"],
];
const BARS = [["temp_max", "Temperature alert", 20, 45, "°C"], ["gas_max", "Gas threshold (MQ-2)", 100, 1000, ""]];
const DEMO = [["gas", "Gas", "G", "sos"], ["motion", "Motion", "M", "sparkle"], ["intercom_key", "Intercom key", "K", "lock"], ["temp", "High temp.", "T", "thermo"]];

const ago = (ts) => (ts ? Math.max(0, Math.round(Date.now() / 1000 - ts)) : null);
function led(label, ok, value, sim) {
  return `<div class="dk-hw ${ok === true ? "ok" : ok === false ? "off" : "idle"}"><i></i><b>${t(label)}${sim ? ` <small>${t("simulated")}</small>` : ""}</b><span>${value}</span></div>`;
}

function hardware(s) {
  const a = s.arduino, g = s.gas || {}, c = s.climate || {}, d = s.door || {}, m = ago(s.motion?.last), k = ago(d.last_ts);
  const dark = s.decisions?.dark;
  return led("Raspberry Pi 4 (hub)", true, t("online")) +
    led("Arduino Mega", a.online, t(!a.online ? "offline" : a.fake ? "simulated" : "connected")) +
    led("Motion (PIR)", m != null && m < 10 ? true : null, m == null ? "-" : m < 60 ? t("{n} s ago", { n: m }) : t("{n} min ago", { n: Math.round(m / 60) })) +
    led("Gas (MQ-2)", g.alarm ? false : g.level != null ? true : null, g.level == null ? "-" : `${g.level}${g.alarm ? " " + t("ALARM") : ""}`) +
    led("Light", dark == null ? null : !dark, t(dark == null ? "by the clock" : dark ? "dark" : "daylight"), true) +
    led("Temperature (DHT11)", c.temp_level === "crit" ? false : c.temp_c != null ? true : null, c.temp_c == null ? "-" : `${c.temp_c}°C`) +
    led("Intercom key (RFID)", k != null && k < 10 ? true : null, k == null ? "-" : t(d.last_granted ? "accepted" : "refused"));
}

function bar([key, label, min, max, unit], d) {
  const v = d[key];
  const pct = ((v - min) / (max - min)) * 100;
  return `<div class="dk-bar" data-bar="${key}" data-min="${min}" data-max="${max}">
    <div class="dk-bl"><span>${t(label)}</span><b>${v}${unit}</b></div>
    <div class="dk-track"><i style="width:${pct}%"></i>${[...Array(9)].map(() => "<u></u>").join("")}</div></div>`;
}

const profiles = (d) => PROFILES.map(([id, name, desc, ic]) => `<button class="dk-prof${d.profile === id ? " on" : ""}" data-profile="${id}">
  <span class="dk-pi">${ICON[ic]}</span><span><b>${t(name)}</b><small>${t(desc)}</small></span></button>`).join("");
const voiceBtns = (d) =>
  `<button class="dk-voice${d.voice !== false ? " on" : ""}" data-voice><span class="dk-sw"><i></i></span><span><b>${t("House voice")}</b><small>${t(d.voice !== false ? "On" : "Off")}</small></span></button>
  <div class="dk-who dk-spk"><button class="dk-test" data-voice-test>${ICON.speaker}<span>${t("Test")}</span></button></div>`;

// Built once per open (and when the Arduino mode changes); then each part is updated on its own, so a tap or a drag
// is never lost to a rebuild.
function shell(sim) {
  return `<div class="dk-box" role="dialog" aria-label="${t("Settings")}">
    <header class="dk-top"><span class="dk-title">${ICON.gear}<b>${t("Command Deck")}</b></span>
      <button class="dk-x" data-deck-close aria-label="${t("Close")}">${ICON.close}</button></header>
    <div class="dk-cols">
      <section class="dk-col"><h4><em>01</em>${t("Accessibility profile")}</h4><div class="dk-profs"></div></section>
      <section class="dk-col"><h4><em>02</em>${t("Hardware & demo simulation")}</h4>
        <div class="dk-hws"></div>
        <div class="dk-demo">${DEMO.map(([trig, label, key, ic]) => `<button data-trigger="${trig}"${sim ? "" : " disabled"}>${ICON[ic]}<span>${t(label)}</span><kbd>${key}</kbd></button>`).join("")}</div>
        <button class="dk-reset" data-calm${sim ? "" : " disabled"}>${t("Back to normal")}</button>
      </section>
      <section class="dk-col"><h4><em>03</em>${t("Voice & thresholds")}</h4><div class="dk-bars"></div><div class="dk-vc"></div></section>
    </div>
    <footer class="dk-foot"><button data-go="settings">${ICON.grid}${t("All features")}</button><button data-edit>${ICON.resize}${t("Arrange the screen")}</button>
      <span>${t("Demo keys:")} <kbd>G</kbd> ${t("gas")} <kbd>M</kbd> ${t("motion")} <kbd>K</kbd> ${t("key")} <kbd>T</kbd> ${t("temperature")}</span></footer></div>`;
}

export function renderDeck(s) {
  state = s;
  const el = $("#deck");
  el.hidden = !open;
  if (!open) return;
  const sim = !!s.sim, d = s.decisions || {};   // simulation: off only in the HOMIE_PROD build
  const key = `${sim}:${lang()}`;   // rebuilt when the simulation mode or the language changes
  if (el.dataset.key !== key || !el.firstElementChild) { el._html = null; el.innerHTML = shell(sim); el.dataset.key = key; }
  setHTML(el.querySelector(".dk-profs"), profiles(d));
  setHTML(el.querySelector(".dk-hws"), hardware(s));
  if (!drag) setHTML(el.querySelector(".dk-bars"), BARS.map((b) => bar(b, d)).join(""));
  setHTML(el.querySelector(".dk-vc"), voiceBtns(d));
}
export function openDeck() { open = true; if (state) renderDeck(state); }
export function closeDeck() { open = false; drag = null; $("#deck").hidden = true; }

function paint(b, v) {
  const [, , min, max, unit] = BARS.find((x) => x[0] === b.dataset.bar);
  b.querySelector(".dk-track i").style.width = `${((v - min) / (max - min)) * 100}%`;
  b.querySelector(".dk-bl b").textContent = `${v}${unit}`;
}

// Thick bars: tap or drag anywhere on the track, saved when the finger lifts.
function barValue(e, b) {
  const r = b.querySelector(".dk-track").getBoundingClientRect();
  const min = +b.dataset.min, max = +b.dataset.max, step = max - min > 100 ? 10 : 1;
  const x = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
  return Math.round((min + x * (max - min)) / step) * step;
}

export function initDeck() {
  const el = $("#deck");
  el.addEventListener("pointerdown", (e) => {
    const b = e.target.closest("[data-bar]");
    if (!b) return;
    drag = { key: b.dataset.bar, v: barValue(e, b), el: b };
    b.setPointerCapture(e.pointerId);
    paint(b, drag.v);
  });
  el.addEventListener("pointermove", (e) => { if (drag) { drag.v = barValue(e, drag.el); paint(drag.el, drag.v); } });
  const end = () => {
    if (!drag) return;
    const { key, v } = drag;
    drag = null;
    el.querySelector(".dk-bars")._html = null;   // the next state redraws the bar from the hub value
    send("decisions.set", { [key]: v });
  };
  el.addEventListener("pointerup", end);
  el.addEventListener("pointercancel", end);
  el.addEventListener("click", (e) => {
    if (e.target === el || e.target.closest("[data-deck-close]")) { e.stopPropagation(); return closeDeck(); }
    const p = e.target.closest("[data-profile]");
    if (p) { e.stopPropagation(); return send("decisions.set", { profile: state.decisions.profile === p.dataset.profile ? "" : p.dataset.profile }); }
    const t = e.target.closest("[data-trigger]");
    if (t) { e.stopPropagation(); return handleSensorTrigger(t.dataset.trigger); }
    if (e.target.closest("[data-calm]")) {
      e.stopPropagation();
      ["gas", "temp", "light"].forEach((x, i) => handleSensorTrigger(x, [100, 22.5, 80][i]));
      return;
    }
    if (e.target.closest("[data-voice]")) { e.stopPropagation(); return send("decisions.set", { voice: state.decisions.voice === false }); }
    if (e.target.closest("[data-voice-test]")) {
      e.stopPropagation();
      if (!isKiosk()) speak("Hi! This is the house's voice.", true);
      return send("voice.test");
    }
    if (e.target.closest("[data-go], [data-edit], [data-ui]")) closeDeck();   // app.js opens "Mai mult" / edit mode; core.js the editor
  });
}
