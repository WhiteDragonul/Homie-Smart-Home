// Idle screen: a big clock after a minute without touch. One face (Glass). Tap = back,
// long-press = edit (colour, widgets, when it starts, red at night). Saved per screen in localStorage.
import { send, setHTML } from "./core.js";
import { esc } from "./cards/util.js";
import { t, tn, locale } from "./i18n.js";
import { ICON } from "./tiles.js";
import { photo, forget } from "./idle-photo.js";

const KEY = "idle.v1";
const COLORS = { auto: "", orange: "#ff9f43", red: "#ff453a", warm: "#ffe2bd", blue: "#64d2ff", green: "#30d158", pink: "#ff6fae" };
const AFTER = [[30, "30 s"], [60, "1 min"], [300, "5 min"], [0, "Never"]];
const MAX_W = 4;
const DEF = { color: "auto", widgets: ["temp", "door", "pill", "light:living"], after: 60, night: true };

let C = load(), state = null, on = false, editing = false, last = Date.now(), alerts = 0;
let press = null, swallow = false;
let tab = null, opened = 0;     // open tab of the edit sheet, when the editor opened (slide-up only then)
let P = null, pName;            // the processed current photo {blur, sharp, accent, lum}
const ready = new Map();        // photo name -> processed photo (thumbnails in the editor)
const el = document.createElement("div");
el.id = "idle";
el.hidden = true;

function load() {
  try { return { ...DEF, ...JSON.parse(localStorage.getItem(KEY) || "{}") }; } catch { return { ...DEF }; }
}
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(C)); } catch {} };
const accent = () => COLORS[C.color] || P?.accent || COLORS.orange;

// ---------- widgets: small tiles on the Smart and Glass clocks. A light can be switched from here, the rest only shows. ----------
function widgets(s) {
  const W = {
    temp: () => ({ icon: "thermo", name: s.climate.temp_c == null ? "--°" : `${Math.round(s.climate.temp_c)}°`, sub: `${hum(s)} ${t("humidity")}` }),
    door: () => ({ icon: s.door.locked ? "lock" : "unlock", name: t("Door"), sub: t(s.door.locked ? "Locked" : "Unlocked"), on: !s.door.locked }),
    alarm: () => ({ icon: "shield", name: t("Alarm"), sub: t(s.alarm.armed ? "Armed" : "Off"), on: s.alarm.armed }),
    pill: () => {
      const m = s.medication;
      return { icon: "pill", name: t("Pills"), sub: m.due.length ? esc(m.due[0].name) : t("Nothing due"), on: m.due.length > 0 };
    },
  };
  for (const r of s.rooms?.list || []) {
    if (!r.accessories.includes("light")) continue;
    W[`light:${r.id}`] = () => {
      const lit = !!s.sim.lights[r.id];
      return { icon: "bulb", name: esc(tn(r.id)), sub: t(lit ? "On" : "Off"), on: lit, cmd: ["light.set", { room: r.id, on: !lit }] };
    };
  }
  return W;
}
const NAMES = { temp: "Temperature", door: "Door", alarm: "Alarm", pill: "Pills" };
const wName = (id) => (id.startsWith("light:") ? `${t("Light")} ${esc(tn(id.slice(6)))}` : t(NAMES[id]));

// The same 3D icons as the home screen where there is one (lights keep the line icon).
const IMG = { thermo: "temp", lock: "lock", unlock: "unlock", pill: "pill", shield: "lock" };
function tile(W, id) {
  const w = W[id]?.();
  if (!w) return "";
  const cmd = w.cmd ? ` data-icmd="${esc(JSON.stringify(w.cmd))}"` : "";
  const pic = IMG[w.icon] ? `<img class="i-3d" src="img/icons/${IMG[w.icon]}.webp" alt="">` : ICON[w.icon];
  return `<button class="i-w${w.on ? " on" : ""}"${cmd}>${pic}<span><b>${w.name}</b><small>${w.sub}</small></span></button>`;
}

// ---------- clock faces ----------
const d2 = (n) => String(n).padStart(2, "0");
const hm = (d) => `${d.getHours()}:${d2(d.getMinutes())}`;
const fmt = (d, o) => d.toLocaleDateString(locale(), o);
const hum = (s) => (s.climate?.humidity == null ? "--%" : `${Math.round(s.climate.humidity)}%`);



function face(s, d) {   // big time up top, a frosted shelf with three widgets at the bottom
  const W = widgets(s);
  return `<div class="g-date">${esc(fmt(d, { weekday: "long", day: "numeric", month: "long" }))}</div><div class="g-time">${hm(d)}</div>
    <div class="g-shelf">${C.widgets.slice(0, 3).map((id) => tile(W, id)).join("")}</div>`;
}

// Background: a soft glow, or the photo blurred when there is one.
const bgOf = () => (P ? "blur" : "glow");

// ---------- edit panel: one tab at a time ----------
function tabs(s) {
  const T = [];
  if (s.wallpaper) T.push(["photo", "Photo"]);
  T.push(["colour", "Colour"]);
  T.push(["widgets", "Widgets"]);
  T.push(["screen", "Screen"]);
  return T;
}

function photoPane(s) {
  const w = s.wallpaper, bt = w.bt || {};
  if (bt.open) {
    const left = Math.max(0, Math.round(bt.until - Date.now() / 1000));
    return `<span class="i-pulse"></span><span class="i-bt-txt"><strong>${t("Waiting for a photo")} &middot; ${left} s</strong>
      <span>${t("On an Android phone: open the photo, Share, Bluetooth, then choose {name}.", { name: `<em>${esc(bt.name)}</em>` })}</span>
      <small>${t("iPhones cannot send photos over Bluetooth.")}</small></span>
      <button class="chip" data-ibt="0">${t("Cancel")}</button>`;
  }
  const add = bt.available ? `<button class="ph add" data-ibt="1" title="${t("Receive from phone")}"><span>+</span><small>${t("Phone")}</small></button>` : "";
  const thumbs = w.photos.map((n) => {
    const p = ready.get(n), sel = n === w.current;
    return `<button class="ph${sel ? " on" : ""}" data-iphoto="${esc(n)}"${p ? ` style="background-image:url(${p.sharp})"` : ""}>${sel ? `<span class="x" data-idel="${esc(n)}" title="${t("Delete")}">&times;</span>` : ""}</button>`;
  }).join("");
  const none = w.photos.length ? `<button class="ph none${w.current ? "" : " on"}" data-iphoto=""><small>${t("None")}</small></button>` : "";
  const empty = !w.photos.length && !add ? `<span class="i-note">${t("No photos yet")}</span>` : "";
  return `${add}${thumbs}${none}${empty}`;
}

function pane(s, tab) {
  switch (tab) {
    case "photo": return photoPane(s);
    case "colour":
      return Object.entries(COLORS).map(([k, c]) => `<button class="dot${k === "auto" ? " auto" : ""}${C.color === k ? " on" : ""}" style="--c:${c || P?.accent || "#888"}" data-icolor="${k}" title="${k === "auto" ? t("From the photo") : ""}"></button>`).join("");
    case "widgets": {
      const W = widgets(s);
      return `<span class="i-note">${C.widgets.length}/${MAX_W}</span>` + Object.keys(W).map((id) => `<button class="chip${C.widgets.includes(id) ? " on" : ""}" data-iwidget="${esc(id)}">${esc(wName(id))}</button>`).join("");
    }
    default:
      return `<span class="i-note">${t("Starts after")}</span><div class="i-seg">${AFTER.map(([v, n]) => `<button class="${C.after === v ? "on" : ""}" data-iafter="${v}">${t(n)}</button>`).join("")}</div>
        <span class="i-sep"></span><button class="chip${C.night ? " on" : ""}" data-inight>${t("Red at night")}</button>`;
  }
}

function editor(s) {
  const T = tabs(s);
  if (!T.some(([id]) => id === tab)) tab = T[0][0];
  return `<button class="i-done" data-idone>${t("Done")}</button>
    <div class="i-edit${Date.now() - opened < 300 ? " up" : ""}"><div class="i-tabs" data-lens="idle-tabs">${T.map(([id, n]) => `<button class="${tab === id ? "on" : ""}" data-itab="${id}">${t(n)}</button>`).join("")}</div>
    <div class="i-pane">${pane(s, tab)}</div></div>`;
}

// ---------- photo ----------
function usePhoto(name) {
  if (name === pName) return;
  pName = name;
  if (!name) { P = null; el.style.removeProperty("--bg"); el.style.removeProperty("--ph"); el._html = null; return draw(); }
  photo(name).then((p) => {
    if (pName !== name) return;
    P = p; ready.set(name, p);
    el.style.setProperty("--bg", `url(${p.blur})`);
    el.style.setProperty("--ph", `url(${p.sharp})`);
    el.style.setProperty("--scrim", (0.28 + p.lum * 0.5).toFixed(2));   // a bright photo gets a darker veil
    el._html = null; draw();
  }, () => { if (pName === name) { P = null; draw(); } });
}

function loadThumbs() {
  for (const n of state?.wallpaper?.photos || []) {
    if (!ready.has(n)) photo(n).then((p) => { ready.set(n, p); if (editing) { el._html = null; draw(); } }, () => {});
  }
}

// ---------- drawing ----------
function draw() {
  if (el.hidden || !on || !state) return;
  const d = new Date(), night = C.night && !editing && state.inactivity?.sleeping;
  el.style.setProperty("--ic", night ? "#ff3b30" : accent());
  el.className = `${night ? "night" : ""}${editing ? " editing" : ""}`;
  setHTML(el, `<div class="i-face f-glass bg-${bgOf()}"><div class="i-bg"></div>${face(state, d)}</div>
    ${editing ? editor(state) : ""}`);
}

export function showIdle(edit = false) {
  if (on && edit === editing) return;
  on = true; editing = edit;
  el.hidden = false;
  el._html = null;
  if (edit) { loadThumbs(); opened = Date.now(); }
  draw();
}
function hide() {
  on = false; editing = false; last = Date.now();
  dispatchEvent(new Event("idle-wake"));
  el.classList.add("leaving");   // lifts away while the apps come in under it
  setTimeout(() => { if (!on) el.hidden = true; el.classList.remove("leaving"); }, 380);
}
export const idleEdit = () => showIdle(true);

// A safety screen, an open sheet or home editing keeps the idle clock away; a new alert wakes the screen.
const busy = () => document.body.classList.contains("editing") ||
  ["#lock", "#med", "#emergency", "#intercom", "#asking", "#editor"].some((q) => { const x = document.querySelector(q); return x && !x.hidden; });

export function idleUpdate(s) {
  state = s;
  const n = s.alerts?.length || 0;
  if (n > alerts && on && !editing) hide();
  alerts = n;
  if (s.wallpaper) {
    forget(s.wallpaper.photos);
    for (const k of ready.keys()) if (!s.wallpaper.photos.includes(k)) ready.delete(k);
    usePhoto(s.wallpaper.current);
    if (editing) loadThumbs();
  }
  draw();
}


// ---------- touch: tap wakes, long-press edits ----------
el.addEventListener("pointerdown", (e) => {
  press = { x: e.clientX, y: e.clientY, long: false, timer: null };
  if (!editing) press.timer = setTimeout(() => { press.long = true; swallow = true; showIdle(true); }, 600);
});
el.addEventListener("pointermove", (e) => {
  if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 12) clearTimeout(press.timer);
});
el.addEventListener("pointerup", (e) => {
  if (!press) return;
  clearTimeout(press.timer);
  press = null;
});
el.addEventListener("click", (e) => {
  e.stopPropagation();   // nothing under the idle screen reacts to this tap
  if (swallow) { swallow = false; return; }
  const b = e.target.closest("[data-idel]") || e.target.closest("button");
  if (editing) {
    if (!b) return;
    const k = b.dataset;
    if (k.itab) tab = k.itab;
    else if (k.icolor) C.color = k.icolor;
    else if ("inight" in k) C.night = !C.night;
    else if (k.iafter) C.after = +k.iafter;
    else if (k.iwidget) {
      const id = k.iwidget;
      C.widgets = C.widgets.includes(id) ? C.widgets.filter((x) => x !== id) : [...C.widgets, id].slice(-MAX_W);
    } else if ("idone" in k) { editing = false; save(); el._html = null; return draw(); }
    save(); el._html = null; return draw();
  }
  if (b?.dataset.icmd) { const [cmd, args] = JSON.parse(b.dataset.icmd); return send(cmd, args); }
  hide();
});

export function initIdle(before) {
  before.before(el);
  if (/iPhone|iPad|Android/.test(navigator.userAgent)) return;   // phones never get the idle clock, only the house touchscreen
  for (const ev of ["pointerdown", "keydown", "wheel"]) addEventListener(ev, () => { if (!on) last = Date.now(); }, true);
  setInterval(() => {
    if (on) return draw();
    if (C.after && !busy() && Date.now() - last > C.after * 1000) showIdle(false);
  }, 1000);
}
