// Big apps of the HomePod home: Weather (Apple Weather style, house sensors), Climate (thermostat: mode, dial, fan),
// Health (pills, wellbeing, sleep), Camera (live, photo, gallery). The house is air-gapped: no outside weather.
import { CARDS } from "./cards/index.js";
import { care } from "./home.js";
import { esc } from "./cards/util.js";
import { t, tn, locale } from "./i18n.js";
import { send } from "./core.js";
import { ICON } from "./tiles.js";

const card = (title) => CARDS.find((c) => c.title === title);
const embed = (title, s) => {
  const c = card(title);
  if (!c) return "";
  try { return `<div class="sheet">${c.render(s)}</div>`; } catch (e) { return `<p class="muted">${esc(e.message)}</p>`; }
};
const hm = (ts) => new Date(ts * 1000).toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit" });
const deg = (v) => (v == null ? "--" : Math.round(v)) + "°";
let rerender = () => {};
export const setRerender = (fn) => { rerender = fn; };

// ---------- Weather ----------
function feel(c) {
  if (c.temp_c == null) return t("No data");
  if (c.temp_c < 18) return t("Chilly");
  if (c.temp_c > 25) return t("Warm");
  return t("Comfortable");
}
function line(pts) {
  if (pts.length < 2) return "";
  const W = 320, H = 70, lo = Math.min(...pts) - 0.5, hi = Math.max(...pts) + 0.5;
  const xy = pts.map((v, i) => `${(i / (pts.length - 1) * W).toFixed(1)},${(H - (v - lo) / (hi - lo) * H).toFixed(1)}`);
  return `<svg class="wx-line" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true"><polyline points="${xy.join(" ")}"/></svg>`;
}
export const weather = {
  title: "Vreme", bare: true,
  render(s) {
    const c = s.climate, h = new Date().getHours(), tod = h >= 21 || h < 6 ? "night" : h < 9 ? "dawn" : h >= 18 ? "dusk" : "day";
    const hist = (c.history || []).filter((p) => p[1] != null), temps = hist.map((p) => p[1]);
    const hi = temps.length ? Math.max(...temps) : c.temp_c, lo = temps.length ? Math.min(...temps) : c.temp_c;
    const hours = hist.filter((_, i) => (hist.length - 1 - i) % 6 === 0).slice(-8);   // one point per hour
    const hum = c.humidity, humTxt = hum == null ? "" : hum < 35 ? t("Dry air") : hum > 60 ? t("Humid air") : t("Normal");
    return `<div class="wx wx-${tod}">
      <div class="wx-top"><div class="wx-place">${t("Home")} &middot; ${t("Indoors")}</div><div class="wx-t">${deg(c.temp_c)}</div>
        <div class="wx-c">${feel(c)}</div><div class="wx-hl">${t("H")}:${deg(hi)} &nbsp; ${t("L")}:${deg(lo)}</div></div>
      <div class="wx-card"><div class="wx-h">${t("Last hours")}</div><div class="wx-hours">${hours.map((p) =>
        `<span><small>${hm(p[0])}</small><b>${deg(p[1])}</b><small>${p[2] == null ? "" : Math.round(p[2]) + "%"}</small></span>`).join("") || `<span class="muted">${t("Collecting data")}</span>`}</div>
        ${line(temps)}</div>
      <div class="wx-row">
        <div class="wx-card"><div class="wx-h">${t("Humidity")}</div><div class="wx-big">${hum == null ? "--" : Math.round(hum)}%</div><div>${humTxt}</div></div>
        <div class="wx-card${s.gas.alarm ? " bad" : ""}"><div class="wx-h">${t("Air quality")}</div><div class="wx-big">${s.gas.alarm ? "!" : "&#10003;"}</div><div>${t(s.gas.alarm ? "Gas detected" : "Clean air")}</div></div>
      </div>
      <p class="wx-note">${c.stale ? t("Sensor not answering") + " &middot; " : ""}${c.ts ? t("Updated {t}", { t: hm(c.ts) }) + " &middot; " : ""}${t("No forecast offline.")}</p>
    </div>`;
  },
};

// ---------- Climate: thermostat like the Home app (mode, dial, fan) ----------
const MIN = 16, MAX = 28, R = 120, C = 150;   // dial in a 300x300 viewBox, 270 degrees, gap at the bottom
const MODES = [["heat", "Heat"], ["cool", "Cool"], ["auto", "Auto"], ["off", "Off"]];
const TO = { heat: "Heat to", cool: "Cool to", auto: "Keep at", off: "Off" };
const GRAD = { heat: ["#ff6a1a", "#ffd9b0"], cool: ["#2f7bff", "#e4f1fb"], auto: ["#2f7bff", "#ff9f0a"], off: ["#777", "#999"] };
let dial = null, fanVal = null, modeOpen = false, roomsOpen = false;   // values under the finger, sent when it lifts
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const angOf = (v) => 135 + ((clamp(v, MIN, MAX) - MIN) / (MAX - MIN)) * 270;
const pt = (a) => [C + R * Math.cos((a * Math.PI) / 180), C + R * Math.sin((a * Math.PI) / 180)];
function arc(a0, a1) {
  const [x0, y0] = pt(a0), [x1, y1] = pt(Math.max(a1, a0 + 0.1));
  return `M${x0.toFixed(1)},${y0.toFixed(1)} A${R},${R} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${x1.toFixed(1)},${y1.toFixed(1)}`;
}
const sim = (device, value) => `data-cmd="sim.set" data-args="${esc(JSON.stringify({ device, value }))}"`;
export const climate = {
  title: "Clima", bare: true,
  appClass: (s) => `th-${s.sim.hvac || "auto"}`,
  render(s) {
    const mode = s.sim.hvac || "auto", off = mode === "off", set = dial ?? s.sim.thermostat, fan = fanVal ?? s.sim.fan ?? 0;
    const now = s.climate.stale ? null : s.climate.temp_c, hum = s.climate.humidity;
    const [kx, ky] = pt(angOf(set)), [g0, g1] = GRAD[mode];
    const dot = now == null ? "" : (([x, y]) => `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="5" class="th-now"/>`)(pt(angOf(now)));
    const sensed = s.rooms.list.filter((r) => r.accessories.includes("climate"));
    return `<div class="th">
      <div class="th-top"><h2>${t("Thermostat")}</h2><p>${t("Now {n}", { n: deg(now) })}${hum == null ? "" : ` &middot; ${t("Humidity")} ${Math.round(hum)}%`} &middot; ${t("Fan")} ${fan}%</p></div>
      <div class="th-main">
        <div class="th-dial"><svg viewBox="0 0 300 300" data-dial aria-label="${t("Thermostat")}">
          <defs><linearGradient id="thg" gradientUnits="userSpaceOnUse" x1="40" y1="260" x2="250" y2="40"><stop offset="0" stop-color="${g0}"/><stop offset="1" stop-color="${g1}"/></linearGradient></defs>
          <path d="${arc(135, 405)}" class="th-track"/>${off ? "" : `<path d="${arc(135, angOf(set))}" class="th-on" stroke="url(#thg)"/>`}
          ${dot}<circle cx="${kx.toFixed(1)}" cy="${ky.toFixed(1)}" r="17" class="th-knob"/></svg>
          <div class="th-mid"><small>${t(TO[mode])}</small><b${off ? ' style="opacity:.4"' : ""}>${set}<i>°</i></b></div>
          <button class="plain th-step m" ${sim("thermostat", set - 1)}${set <= MIN ? " disabled" : ""}>&minus;</button>
          <button class="plain th-step p" ${sim("thermostat", set + 1)}${set >= MAX ? " disabled" : ""}>+</button></div>
        <div class="th-fan${fan < 30 ? " low" : ""}" data-fan style="--f:${fan}%"><i></i><small>${t("Fan")}</small><span>${ICON.fan}<b>${fan}%</b></span></div>
      </div>
      <div class="th-mode">${modeOpen ? `<div class="th-menu">${MODES.map(([id, n]) =>
          `<button class="plain${id === mode ? " on" : ""}" data-thset="${id}">${t(n)}${id === mode ? ICON.check : ""}</button>`).join("")}</div>` : ""}
        <button class="plain th-pill" data-thmode>${t(MODES.find((m) => m[0] === mode)[1])}${ICON.updown}</button></div>
      <button class="plain th-gear" data-throoms aria-label="${t("Rooms")}">${ICON.gear}</button>
      ${roomsOpen ? `<div class="th-rooms">${s.rooms.list.map((r) => `<div><span>${esc(tn(r.id))}</span>
        ${sensed.includes(r) ? `<b>${deg(now)}</b>` : `<small>${t("no sensor")}</small>`}</div>`).join("")}</div>` : ""}
    </div>`;
  },
};
function dialValue(e, svg) {
  const r = svg.getBoundingClientRect();
  const x = ((e.clientX - r.left) / r.width) * 300 - C, y = ((e.clientY - r.top) / r.height) * 300 - C;
  let a = (Math.atan2(y, x) * 180) / Math.PI;
  if (a < 90) a += 360;                                  // 135..405 is the dial, the gap is at the bottom
  if (a > 405) a = a - 405 < 45 ? 405 : 135;
  if (a < 135) a = 135;
  return Math.round(MIN + ((a - 135) / 270) * (MAX - MIN));
}
function fanValue(e, el) {
  const r = el.getBoundingClientRect();
  const k = r.height >= r.width ? (r.bottom - e.clientY) / r.height : (e.clientX - r.left) / r.width;
  return Math.round(clamp(k, 0, 1) * 20) * 5;            // 5% steps
}
let drag = null;   // { kind: "dial" | "fan" }
const target = (kind) => document.querySelector(kind === "dial" ? "#app-body [data-dial]" : "#app-body [data-fan]");
addEventListener("pointerdown", (e) => {
  const el = e.target.closest?.("[data-dial], [data-fan]");
  if (!el || e.target.closest("button")) return;
  drag = { kind: "dial" in el.dataset ? "dial" : "fan" };
  if (drag.kind === "dial") dial = dialValue(e, el); else fanVal = fanValue(e, el);
  rerender();
});
addEventListener("pointermove", (e) => {
  if (!drag) return;
  const el = target(drag.kind);
  if (!el) return;
  if (drag.kind === "dial") { const v = dialValue(e, el); if (v !== dial) { dial = v; rerender(); } }
  else { const v = fanValue(e, el); if (v !== fanVal) { fanVal = v; rerender(); } }
});
addEventListener("pointerup", async () => {
  if (!drag) return;
  const { kind } = drag;
  drag = null;
  if (kind === "dial") { await send("sim.set", { device: "thermostat", value: dial }); dial = null; }
  else { await send("sim.set", { device: "fan", value: fanVal }); fanVal = null; }
  rerender();
});

// ---------- Health: today, pills, sleep, check-in ----------
const SEGS = [["today", "Today"], ["pills", "Pills"], ["sleep", "Sleep"], ["check", "Check-in"]];
let seg = "today";
export const health = {
  title: "Sanatate", bare: true,
  render(s) {
    const body = seg === "pills" ? embed("Medicamente", s) : seg === "sleep" ? embed("Sleep hours (wellbeing)", s)
      : seg === "check" ? embed("Wellbeing", s)
      : `<div id="pages"><section class="page active" data-page="care">${care(s)}</section></div>`;
    return `<div class="seg">${SEGS.map(([id, n]) => `<button class="plain${id === seg ? " on" : ""}" data-hseg="${id}">${t(n)}</button>`).join("")}</div>${body}`;
  },
};

// ---------- Camera: live, take a photo on the Pi, gallery, settings ----------
let viewing = null;
export const camera = {
  title: "Camera", bare: true,
  render(s) {
    const c = s.camera, shots = c.gallery.filter((g) => g.name).slice(0, 12);
    const big = viewing ? `<img src="/api/photos/${esc(viewing)}" alt=""><button class="plain cam-back" data-cphoto="">${t("Back to live")}</button>`
      : c.available ? `<img src="/api/camera/stream" alt="camera"><span class="cam-live">LIVE</span>`
      : `<div class="cam-off">${t("The camera is not connected")}</div>`;
    return `<div class="cam"><div class="cam-view">${big}</div>
      <div class="cam-act"><button class="plain cam-snap" data-cmd="camera.snapshot" data-args='{"reason":"manual"}'${c.available ? "" : " disabled"}>${t("Take a photo")}</button></div>
      <div class="cam-grid">${shots.map((g) => `<button class="plain${g.name === viewing ? " on" : ""}" data-cphoto="${esc(g.name)}"><img src="/api/photos/${esc(g.name)}" alt=""><small>${hm(g.ts)}</small></button>`).join("")
        || `<span class="muted">${t("No photos yet")}</span>`}</div></div>${embed("Camera", s)}`;
  },
};

// Clicks that only change what an app shows. Returns true when handled (the caller redraws).
export function appClick(ev) {
  const tm = ev.target.closest("[data-thmode], [data-thset], [data-throoms]");
  if (tm) {
    if ("thmode" in tm.dataset) modeOpen = !modeOpen;
    else if ("throoms" in tm.dataset) roomsOpen = !roomsOpen;
    else { modeOpen = false; send("sim.set", { device: "hvac", value: tm.dataset.thset }); }
    return true;
  }
  const sg = ev.target.closest("[data-hseg]");
  if (sg) { seg = sg.dataset.hseg; return true; }
  const ph = ev.target.closest("[data-cphoto]");
  if (ph) { viewing = ph.dataset.cphoto || null; return true; }
  return false;
}

// Cards shown inside these apps: not listed again under "Mai mult".
export const INSIDE = ["Medicamente", "Wellbeing", "Sleep hours (wellbeing)", "Camera"];
