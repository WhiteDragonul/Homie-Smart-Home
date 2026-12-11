// Device pages in the "Smart AC / Smart Door Lock" style: big card, arc dial, swipe-to-act slider,
// schedule with time chips. Used by cards/climate.js (Clima) and home.js (door on the Siguranta page).
// Renders are plain html strings; a drag in progress is kept in `drag`, so a state refresh mid-drag redraws the same.
import { send } from "./core.js";
import { esc } from "./cards/util.js";
import { t } from "./i18n.js";

const svg = (p, w = 22) => `<svg viewBox="0 0 24 24" width="${w}" height="${w}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;
export const DI = {
  sun: svg('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>'),
  snow: svg('<path d="M12 2v20M4 7l16 10M20 7L4 17"/><path d="M9 3.5l3 2 3-2M9 20.5l3-2 3 2"/>'),
  wind: svg('<path d="M3 8h11a3 3 0 1 0-3-3M3 12h16a3 3 0 1 1-3 3M3 16h8"/>'),
  bolt: svg('<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>'),
  boltOff: svg('<path d="M13 2l-2.5 3.3M8 8.6L4 14h7l-1 8 4.5-6M16 10h3l-2.2 3M3 3l18 18"/>'),
  lock: svg('<rect x="5" y="11" width="14" height="10" rx="2.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>'),
  unlock: svg('<rect x="5" y="11" width="14" height="10" rx="2.5"/><path d="M8 11V8a4 4 0 0 1 7.7-1.5"/>'),
  chev: svg('<path d="M6 9l6 6 6-6"/>', 16),
};

let drag = null;   // {kind: "arc"|"slide", key, value | frac}

export const head = (title, sub) => `<div class="dv-h"><b>${title}</b><span>${sub}</span></div>`;

// ---------- arc dial (240 degrees, like a thermostat) ----------
const CX = 120, CY = 118, R = 98, A0 = 210, SWEEP = 240;
const pt = (deg) => [CX + R * Math.cos(deg * Math.PI / 180), CY - R * Math.sin(deg * Math.PI / 180)];
function arcPath(f) {
  const [x0, y0] = pt(A0), [x1, y1] = pt(A0 - SWEEP * f);
  return `M${x0.toFixed(1)} ${y0.toFixed(1)} A${R} ${R} 0 ${SWEEP * f > 180 ? 1 : 0} 1 ${x1.toFixed(1)} ${y1.toFixed(1)}`;
}
/** key: unique id; value: number; onSet(value) is called on release. Center html under the number: sub. */
export function arc(key, value, min, max, sub) {
  const v = drag?.kind === "arc" && drag.key === key ? drag.value : value;
  const f = (v - min) / (max - min);
  const [kx, ky] = pt(A0 - SWEEP * f);
  return `<div class="dv-arc" data-arc="${key}" data-min="${min}" data-max="${max}">
    <svg viewBox="0 0 240 180"><path d="${arcPath(1)}" class="trk"/><path d="${arcPath(Math.max(0.001, f))}" class="val"/>
      <circle cx="${kx.toFixed(1)}" cy="${ky.toFixed(1)}" r="9" class="knob"/></svg>
    <div class="dv-arc-c"><b data-arc-val>${v}&deg;C</b><span>${sub}</span></div>
    <small class="lo">${min}&deg;C</small><small class="hi">${max}&deg;C</small></div>`;
}
const arcSet = {};   // key -> onSet
export const onArc = (key, fn) => { arcSet[key] = fn; };

// ---------- swipe-to-act slider ----------
/** Slide the knob to the right end to run cmd. from / to: icons at the knob and at the far end. */
export function slider(key, label, cmd, args, from, to, cls = "") {
  const f = drag?.kind === "slide" && drag.key === key ? drag.frac : 0;
  return `<div class="dv-slide ${cls}" data-slide="${key}" data-scmd="${cmd}" data-sargs='${JSON.stringify(args)}'>
    <span class="lbl">${label} &raquo;</span><i class="end">${to}</i>
    <i class="kn" style="--f:${f}">${from}</i></div>`;
}

// ---------- schedule (time rules of the rules engine) ----------
export const toggle = (attrs, on) => `<button class="dv-tg${on ? " on" : ""}" ${attrs} aria-pressed="${on}"><i></i></button>`;
export const chip = (label, time, attrs) => `<button class="dv-chip" ${attrs}><small>${label}</small><b>${esc(time)}</b>${DI.chev}</button>`;
export const ruleOf = (s, id) => (s.rules?.list || []).find((r) => r.id === id);
export function saveRule(id, name, time, enabled, then) {
  return send("rule.save", { id, name: name.replace("{t}", time), enabled, when: { type: "time", value: time }, cond: {}, then });
}

// Time picker: an overlay outside the app page, so a state refresh never closes it. Big buttons, 5 min steps.
export function pickTime(title, time, onSave) {
  let [h, m] = time.split(":").map(Number);
  const el = document.createElement("div");
  el.id = "dv-time";
  const p2 = (n) => String(n).padStart(2, "0");
  const draw = () => {
    el.innerHTML = `<div class="dv-tbox"><b>${esc(title)}</b>
      <div class="dv-tsel"><div><button data-t="h+">+</button><span>${p2(h)}</span><button data-t="h-">&minus;</button></div><em>:</em>
        <div><button data-t="m+">+</button><span>${p2(m)}</span><button data-t="m-">&minus;</button></div></div>
      <div class="dv-tact"><button class="off" data-t="x">${t("Cancel")}</button><button data-t="ok">${t("Save")}</button></div></div>`;
  };
  el.onclick = (ev) => {
    const k = ev.target.closest("[data-t]")?.dataset.t;
    if (ev.target === el || k === "x") return el.remove();
    if (k === "h+") h = (h + 1) % 24; else if (k === "h-") h = (h + 23) % 24;
    else if (k === "m+") m = (m + 5) % 60; else if (k === "m-") m = (m + 55) % 60;
    else if (k === "ok") { el.remove(); return onSave(`${p2(h)}:${p2(m)}`); }
    draw();
  };
  draw();
  document.body.append(el);
}

// ---------- pointer handling (document level: the page may be redrawn under the finger) ----------
function arcValue(el, ev) {
  const r = el.querySelector("svg").getBoundingClientRect(), k = 240 / r.width;
  const x = (ev.clientX - r.left) * k, y = (ev.clientY - r.top) * k;
  let a = Math.atan2(-(y - CY), x - CX) * 180 / Math.PI;
  if (a < -90) a += 360;
  const f = Math.max(0, Math.min(1, (A0 - a) / SWEEP)), min = +el.dataset.min, max = +el.dataset.max;
  return Math.round(min + f * (max - min));
}
function paintArc(key) {
  const el = document.querySelector(`[data-arc="${key}"]`);
  if (!el) return;
  const min = +el.dataset.min, max = +el.dataset.max, f = (drag.value - min) / (max - min), [kx, ky] = pt(A0 - SWEEP * f);
  el.querySelector(".val").setAttribute("d", arcPath(Math.max(0.001, f)));
  el.querySelector(".knob").setAttribute("cx", kx.toFixed(1));
  el.querySelector(".knob").setAttribute("cy", ky.toFixed(1));
  el.querySelector("[data-arc-val]").innerHTML = `${drag.value}&deg;C`;
}
function slideFrac(el, ev) {
  const r = el.getBoundingClientRect(), kn = el.querySelector(".kn").offsetWidth;
  return Math.max(0, Math.min(1, (ev.clientX - r.left - drag.grab - 6) / (r.width - kn - 12)));
}

document.addEventListener("pointerdown", (ev) => {
  const a = ev.target.closest("[data-arc]");
  if (a) { drag = { kind: "arc", key: a.dataset.arc, value: arcValue(a, ev) }; paintArc(drag.key); ev.preventDefault(); return; }
  const kn = ev.target.closest("[data-slide] .kn");
  if (kn) {
    const el = kn.parentElement;
    drag = { kind: "slide", key: el.dataset.slide, frac: 0, grab: ev.clientX - kn.getBoundingClientRect().left };
    el.classList.add("drag");
    ev.preventDefault();
  }
});
document.addEventListener("pointermove", (ev) => {
  if (!drag) return;
  if (drag.kind === "arc") {
    const el = document.querySelector(`[data-arc="${drag.key}"]`);
    if (el) { drag.value = arcValue(el, ev); paintArc(drag.key); }
  } else {
    const el = document.querySelector(`[data-slide="${drag.key}"]`);
    if (el) { drag.frac = slideFrac(el, ev); el.querySelector(".kn").style.setProperty("--f", drag.frac); }
  }
});
const end = (ev) => {
  if (!drag) return;
  if (ev.type === "pointerup") {   // also count where the finger was lifted (a fast flick may send no move)
    const el = document.querySelector(drag.kind === "arc" ? `[data-arc="${drag.key}"]` : `[data-slide="${drag.key}"]`);
    if (el && drag.kind === "arc") drag.value = arcValue(el, ev);
    else if (el) drag.frac = Math.max(drag.frac, slideFrac(el, ev));
  }
  const d = drag;
  drag = null;
  if (d.kind === "arc") { arcSet[d.key]?.(d.value); return; }
  const el = document.querySelector(`[data-slide="${d.key}"]`);
  if (!el) return;
  el.classList.remove("drag");
  el.querySelector(".kn").style.setProperty("--f", d.frac > 0.85 ? 1 : 0);
  if (d.frac > 0.85) send(el.dataset.scmd, JSON.parse(el.dataset.sargs)).finally(() => el.querySelector(".kn")?.style.setProperty("--f", 0));
};
document.addEventListener("pointerup", end);
document.addEventListener("pointercancel", end);
