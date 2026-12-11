// Home screen layout, edited on the device: order (drag), hidden tiles, app icon or widget size, clock style, wallpaper.
// Long-press a tile for its menu (app <-> widget sizes, edit, remove); move the finger to start arranging.
// Saved in the kiosk browser's localStorage, so each screen keeps its own.
// All text from state goes through esc() (tiles.js / util.js) before it reaches the DOM.
import { CARDS } from "./cards/index.js";
import { APPS, MAIN } from "./apps.js";
import { tile, appIcon, tileMeta, widget, houseLights, scenes, sceneHead, sceneApp, ICON } from "./tiles.js";
import { t } from "./i18n.js";
import { esc } from "./cards/util.js";
import { idleEdit } from "./idle.js";
import { mountChat, updateChat } from "./chatbar.js";

const KEY = "home.v3";  // v3: app icons + widgets, everything else lives in the Settings app
const WALLS = 6;
const CLOCKS = ["house", "digital", "analog", "date", "ring"];
// Dark premium (wallpaper 5) is the default look; Light and Liquid Glass stay in Customize.
const DEF = { order: [], hidden: [], size: {}, clock: "house", wall: 5, theme: "light", glassy: 60, v: 3 };
// Grid unit = half a widget: app = 1x1, small widget s1 = 2x2, medium s2 = 4x2, large s4 = 4x4, wide w4 = 8x2.
const SIZES = { tile: ["app", "s1", "s2", "s4"], clock: ["s2", "s4"], scenes: ["w4", "s4"] };
const SIZE_NAME = { app: "App", s1: "Small", s2: "Medium", s4: "Large", w4: "Wide" };
const DEF_SIZE = { clock: "s4", scenes: "w4" };
// "ring" layout: [column, row] of each app around the house. Landscape (7" kiosk): 6 x 3, house at columns 3-4 rows 1-2.
// Portrait: 4 x 4, house at columns 2-3 rows 2-3. Apps past these slots flow after them.
// The last row's middle holds the assistant bar (chatbar.js): Camera bottom-left, Decizii bottom-right.
const RING_L = [[1, 1], [2, 1], [5, 1], [6, 1], [1, 2], [2, 2], [5, 2], [6, 2], [1, 3], [6, 3]];
const RING_P = [[1, 1], [2, 1], [3, 1], [4, 1], [1, 2], [4, 2], [1, 3], [4, 3], [1, 4], [4, 4]];

const $ = (s) => document.querySelector(s);
const grid = $("#tiles");
let L = load(), state = null, byId = new Map(), editing = false, sheet = null, menu = null;   // menu: id of the long-pressed tile   // sheet: "tray" (hidden apps) or "custom" (look) while editing
let press = null, drag = null, swallowClick = false;

function load() {
  let l;
  try { l = { ...structuredClone(DEF), ...JSON.parse(localStorage.getItem(KEY) || "{}") }; } catch { l = structuredClone(DEF); }
  if (l.v !== 3) { l.v = 3; l.clock = "house"; l.wall = 5; delete l.size.clock; }   // v3: dark premium theme + 3D house
  return l;
}
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(L)); } catch {} };
const size = (id) => (SIZES[kind(id)].includes(L.size[id]) ? L.size[id] : DEF_SIZE[id] || (kind(id) === "tile" ? "s1" : SIZES[kind(id)][0]));
const kind = (id) => (id === "clock" || id === "scenes" ? id : "tile");

function setHTML(el, html) { if (el._html !== html) { el.innerHTML = html; el._html = html; } }

// Scenes open as an "app" too: a pseudo-card per scene, kept stable so the open app is found again.
const sceneCards = new Map();
function sceneCard(id) {
  if (!state?.scenes?.list.some((x) => x.id === id)) return undefined;
  if (!sceneCards.has(id)) sceneCards.set(id, { title: `scene:${id}`, bare: true, head: (s) => sceneHead(s, id), render: (s) => sceneApp(s, id),
    done: (s) => s.scenes.run?.id === id && s.scenes.run.finished });
  return sceneCards.get(id);
}
export const cardById = (id) => (id.startsWith("scene:") ? sceneCard(id.slice(6)) : byId.get(id));

// Saved order first, cards the layout has never seen (new features) appended, hidden ones left out.
function arrange(ids) {
  const known = L.order.filter((id) => ids.includes(id));
  if (!known.includes("scenes") && ids.includes("scenes")) known.unshift("scenes");  // scenes always start on page one
  return [...known, ...ids.filter((id) => !known.includes(id))].filter((id) => !L.hidden.includes(id));
}

function frame(id) {
  const k = { clock: "widget", scenes: "scenes-w" }[id] || "tile";
  return `<div class="${k} glass ${size(id)}" data-id="${esc(id)}"><div class="in"></div>
    <button class="badge minus" data-hide title="${t("Remove")}">${ICON.minus}</button>
    <button class="badge grow" data-grow title="${t("Size")}">${ICON.resize}</button></div>`;
}

export function renderHome(s) {
  state = s;
  document.body.dataset.wall = L.wall;
  document.body.classList.toggle("light", L.theme !== "glass" && +L.wall !== 5);  // fundal 5 = tema intunecata (dark premium)
  document.body.classList.toggle("lgtheme", L.theme === "glass" && +L.wall !== 5);  // Liquid Glass: dark.css stays off
  document.body.style.setProperty("--ga", (L.glassy / 100).toFixed(2));
  document.body.style.setProperty("--gb", `${Math.round(4 + L.glassy * 0.4)}px`);
  byId = new Map([...CARDS, ...APPS].filter((c) => !c.show || c.show(s)).map((c) => [c.title, c]));
  const list = arrange(["clock", ...MAIN.filter((id) => byId.has(id))]);
  fitColumns();
  const ring = L.clock === "house" && list.includes("clock");   // test: 3D house in the middle, apps around it
  grid.classList.toggle("ring", ring);
  const sig = list.map((id) => id + size(id)).join("|") + (ring ? "|ring" : "");
  if (!drag && grid.dataset.sig !== sig) {
    const first = !grid.dataset.sig;
    grid.dataset.sig = sig; grid.innerHTML = list.map(frame).join("");
    [...grid.children].forEach((el, i) => el.style.setProperty("--i", i));  // staggered entrance
    if (ring) [...grid.children].filter((el) => el.dataset.id !== "clock").forEach((el, j) => {
      const [lc, lr] = RING_L[j] || [], [pc, pr] = RING_P[j] || [];
      if (lc) { el.style.setProperty("--lc", lc); el.style.setProperty("--lr", lr); }
      if (pc) { el.style.setProperty("--pc", pc); el.style.setProperty("--pr", pr); }
    });
    if (ring) {   // "wide": the last ring slot (column 6, row 3) is free, so the Homie bar takes it too
      const wide = list.filter((id) => id !== "clock").length < RING_L.length ? " wide" : "";
      grid.insertAdjacentHTML("beforeend", `<div class="chatbar glass${wide}" data-id="chat"></div>`); mountChat(grid.lastElementChild);
    }
    if (first) requestAnimationFrame(() => { $("#home").scrollTop = 0; });  // always start on page one (the browser restores scroll)
  }
  for (const el of grid.children) {
    const id = el.dataset.id, inner = el.firstElementChild;
    let cls;
    if (id === "clock") { cls = `widget glass ck-${L.clock}`; setHTML(inner, widget(s, L.clock)); houseLights(inner, s); }
    else if (id === "scenes") { cls = "scenes-w"; setHTML(inner, scenes(s)); }
    else {
      const card = byId.get(id);
      if (!card) continue;
      const x = size(id) === "app" ? appIcon(card, s) : tile(card, s);
      cls = x.cls; el.style.setProperty("--c", x.color); setHTML(inner, x.html);
    }
    cls += ` ${size(id)}${id === menu ? " ctx-on" : ""}`;
    if (el._cls !== cls) { el.className = cls + (el.classList.contains("launching") ? " launching" : "") + (el === drag?.el ? " dragging" : ""); el._cls = cls; }
  }
  fitLabels(); requestAnimationFrame(fitLabels); setTimeout(fitLabels, 600);   // again after layout and the entrance animation
  const chat = grid.querySelector('[data-id="chat"]');
  if (chat) updateChat(chat, s);
  renderBar();
  renderMenu();
}

// A tile name or value wider than its tile ("Programări", big text mode, longer languages) shrinks just enough to fit, never "...".
function fitLabels() {
  for (const e of grid.querySelectorAll(".tile :is(.lbl, .sub)")) {
    e.style.fontSize = "";
    if (!e.clientWidth || e.scrollWidth <= e.clientWidth) continue;   // not laid out yet: leave it
    let fs = Math.floor(parseFloat(getComputedStyle(e).fontSize) * e.clientWidth / e.scrollWidth);
    do e.style.fontSize = `${fs}px`; while (e.scrollWidth > e.clientWidth && --fs >= 14);
  }
}

// The grid unit follows the widget size (--tile); the column count stays even so widgets line up in pairs.
function fitColumns() {
  const tilePx = Math.min((innerWidth - 68) / 4, (innerHeight - 84) / 2, 210);
  const cols = 2 * Math.max(1, Math.floor((grid.clientWidth + 12) / (tilePx + 12)));
  if (grid._cols !== cols) { grid.style.setProperty("--cols", cols); grid._cols = cols; }
}
addEventListener("resize", () => { if (state) renderHome(state); });

// ---------- long-press menu: app <-> widget, edit the home screen, remove ----------
function renderMenu() {
  let box = $("#ctx");
  if (!menu || editing) { if (box) box.remove(); if (menu && editing) menu = null; return; }
  const el = grid.querySelector(`[data-id="${CSS.escape(menu)}"]`);
  if (!el) { menu = null; return renderMenu(); }
  if (!box) { box = document.createElement("div"); box.id = "ctx"; document.body.append(box); }
  const cur = size(menu);
  setHTML(box, `<div class="ctx-bg" data-cclose></div><div class="ctx-menu">
    <div class="ctx-sizes">${SIZES[kind(menu)].map((v) => `<button class="${v === cur ? "on" : ""}" data-csize="${v}"><i class="sz-${v}"></i>${t(SIZE_NAME[v])}</button>`).join("")}</div>
    <button class="ctx-row" data-cedit>${t("Edit Home Screen")}${ICON.grid}</button>
    <button class="ctx-row red" data-chide>${t("Remove from Home")}${ICON.minus}</button></div>`);
  const r = el.getBoundingClientRect(), m = box.lastElementChild, w = 290, h = m.offsetHeight || 190;
  m.style.left = `${Math.max(12, Math.min(innerWidth - w - 12, r.left))}px`;
  m.style.top = `${r.bottom + 10 + h < innerHeight ? r.bottom + 10 : Math.max(12, r.top - h - 10)}px`;
}
function openMenu(id) { menu = id; renderHome(state); }
function closeMenu() { if (!menu) return; menu = null; renderHome(state); }

// ---------- edit mode ----------
function renderBar() {
  const bar = $("#editbar");
  bar.hidden = !editing;
  if (!editing) return;
  const hidden = L.hidden.filter((id) => id === "clock" || id === "scenes" || byId.has(id));
  if (sheet === "tray" && !hidden.length) sheet = null;
  const look = +L.wall === 5 ? "dark" : L.theme === "glass" ? "glass" : "light";
  const seg = (attr, items, cur) => `<div class="eb-seg">${items.map(([v, n]) =>
    `<button class="${v === cur ? "on" : ""}" ${attr}="${v}">${n}</button>`).join("")}</div>`;
  const app = (id) => {
    const m = id === "clock" ? { label: "Clock", icon: "clock", color: "#ffb340" }
      : id === "scenes" ? { label: "Scenes", icon: "sunrise", color: "#ff9f0a" } : tileMeta(byId.get(id));
    const icon = typeof m.icon === "function" ? m.icon(state) : m.icon;
    return `<button class="eb-app" data-show="${esc(id)}"><span class="ic" style="--c:${m.color}">${ICON[icon] || ICON.house}<i>+</i></span>${esc(t(m.label))}</button>`;
  };
  const panel = sheet === "tray" ? `<div class="eb-sheet"><header><b>${t("Add to Home")}</b><button class="eb-x" data-close>&times;</button></header>
      <div class="eb-apps">${hidden.map(app).join("")}</div></div>`
    : sheet === "custom" ? `<div class="eb-sheet"><header><b>${t("Customize")}</b><button class="eb-x" data-close>&times;</button></header>
      <div class="eb-row"><span>${t("Look")}</span>${seg("data-look", [["light", t("Light")], ["dark", t("Dark")], ["glass", "Liquid Glass"]], look)}</div>
      ${look === "glass" ? `<div class="eb-row"><span>${t("Transparency")}</span><div class="eb-slider"><small>${t("Less")}</small>
        <input type="range" min="0" max="100" value="${L.glassy}" data-glassy><small>${t("More")}</small></div></div>` : ""}
      ${look !== "dark" ? `<div class="eb-row"><span>${t("Wallpaper")}</span><div class="eb-walls">${[...Array(WALLS - 1)].map((_, i) =>
        `<button class="wp${i === +L.wall ? " sel" : ""}" data-wall="${i}" aria-label="${t("Wallpaper")} ${i + 1}"></button>`).join("")}</div></div>` : ""}
      <div class="eb-row"><span>${t("Clock")}</span>${seg("data-clockset", [["house", t("House")], ["digital", t("Digital")], ["analog", t("Analog")], ["date", t("Date")], ["ring", t("Ring")]], L.clock)}</div>
      <div class="eb-row"><span>${t("Apps")}</span>${seg("data-allsize", [["app", t("All apps")], ["s1", t("All widgets")]], allSize())}</div>
      <div class="eb-links"><button data-idle>${ICON.moon}${t("Idle clock")}<b>&rsaquo;</b></button>
        <button class="red" data-reset>${ICON.reset}${t("Reset the layout")}</button></div></div>` : "";
  setHTML(bar, `<div class="eb-top">
      <button class="eb-pill${sheet === "tray" ? " on" : ""}${hidden.length ? "" : " dim"}" data-tray>${ICON.plus}${t("Add")}${hidden.length ? `<i>${hidden.length}</i>` : ""}</button>
      <button class="eb-pill${sheet === "custom" ? " on" : ""}" data-custom>${t("Customize")}</button>
      <span class="eb-flex"></span><button class="eb-pill eb-done" data-done>${t("Done")}</button></div>${panel}`);
}

// "app" / "s1" when every app on the screen has that size (the switch shows it), else nothing selected.
function allSize() {
  const ids = [...grid.children].map((el) => el.dataset.id).filter((id) => kind(id) === "tile");
  return ["app", "s1"].find((v) => ids.length && ids.every((id) => size(id) === v)) || "";
}

export function setEditing(on) {
  editing = on; sheet = null; menu = null;
  document.body.classList.toggle("editing", on);
  if (state) renderHome(state);
}
export const isEditing = () => editing;

const cycle = (list, v) => list[(list.indexOf(v) + 1) % list.length];

// Returns true when the click belonged to the home screen in edit mode (or ended a long-press / drag).
export function handleClick(ev) {
  if (swallowClick) { swallowClick = false; return true; }
  const b = ev.target.closest("button");
  if (ev.target.closest("#ctx")) {
    const id = menu;
    if (b && b.dataset.csize) { L.size[id] = b.dataset.csize; L.order = order(); }
    else if (b && "chide" in b.dataset) { L.order = order(); L.hidden.push(id); }
    else if (b && "cedit" in b.dataset) { menu = null; setEditing(true); return true; }
    else if (!("cclose" in ev.target.dataset)) return true;
    menu = null; save(); renderHome(state); return true;
  }
  if (b && b.closest("#editbar")) {
    if (b.dataset.wall) L.wall = +b.dataset.wall;
    else if (b.dataset.show) L.hidden = L.hidden.filter((x) => x !== b.dataset.show);
    else if ("tray" in b.dataset) sheet = sheet === "tray" ? null : "tray";
    else if ("custom" in b.dataset) sheet = sheet === "custom" ? null : "custom";
    else if ("close" in b.dataset) sheet = null;
    else if (b.dataset.look) { const v = b.dataset.look; if (v === "dark") L.wall = 5; else { L.theme = v; if (+L.wall === 5) L.wall = 0; } }
    else if (b.dataset.clockset) L.clock = b.dataset.clockset;
    else if (b.dataset.allsize) for (const el of grid.children) { if (kind(el.dataset.id) === "tile") L.size[el.dataset.id] = b.dataset.allsize; }
    else if ("reset" in b.dataset) L = structuredClone(DEF);
    else if ("done" in b.dataset) { save(); setEditing(false); return true; }
    else if ("idle" in b.dataset) { save(); setEditing(false); idleEdit(); return true; }
    save(); renderHome(state); return true;
  }
  const el = ev.target.closest("#tiles [data-id]");
  if (editing && !el && ev.target.closest("#home")) { save(); setEditing(false); return true; }   // tap on empty space: done
  if (!el || !editing) return false;
  const id = el.dataset.id;
  if (b && "hide" in b.dataset) { L.order = order(); L.hidden.push(id); }
  else if (b && "grow" in b.dataset) L.size[id] = cycle(SIZES[kind(id)], size(id));
  else if (id === "clock") L.clock = cycle(CLOCKS, L.clock);
  save(); renderHome(state);
  return true;
}

// Current on-screen order plus hidden ids, so hiding and showing never loses a tile's place.
const order = () => [...[...grid.children].map((e) => e.dataset.id), ...L.hidden];

// ---------- long-press to edit, drag to reorder ----------
grid.addEventListener("pointerdown", (e) => {
  const el = e.target.closest("[data-id]");
  if (!el || e.target.closest(".badge") || e.button > 0) return;
  press = { el, x: e.clientX, y: e.clientY, pid: e.pointerId };
  if (!editing) press.timer = setTimeout(() => { swallowClick = true; press.menu = true; openMenu(el.dataset.id); }, 550);
});

// Long-press on an empty part of the home screen: arrange mode (like iOS).
$("#home").addEventListener("pointerdown", (e) => {
  if (editing || press || e.button > 0 || e.target.closest("[data-id]")) return;
  press = { el: null, x: e.clientX, y: e.clientY, pid: e.pointerId };
  press.timer = setTimeout(() => { swallowClick = true; setEditing(true); press = null; }, 550);
});

addEventListener("pointermove", (e) => {
  if (!press || e.pointerId !== press.pid) return;
  const moved = Math.hypot(e.clientX - press.x, e.clientY - press.y);
  if (!editing && press.menu && moved > 12) { menu = null; setEditing(true); }   // long-press then move: arrange, like iOS
  if (!editing) { if (moved > 10) { clearTimeout(press.timer); press = null; } return; }
  if (!drag && moved > 8 && press.el) startDrag();
  if (drag) moveDrag(e);
});

addEventListener("pointerup", endPress);
addEventListener("pointercancel", endPress);
function endPress() {
  if (!press) return;
  clearTimeout(press.timer);
  if (drag) {
    drag.el.classList.remove("dragging"); drag.el.style.transform = "";
    drag = null; swallowClick = true; setTimeout(() => { swallowClick = false; }, 0);
    L.order = order(); save(); renderHome(state);
  }
  press = null;
}

function startDrag() {
  const el = press.el, r = el.getBoundingClientRect();
  drag = { el, ox: press.x - r.left, oy: press.y - r.top, last: null, t: 0 };
  el.classList.add("dragging");
}

function moveDrag(e) {
  const { el } = drag, home = $("#home");
  // edge auto-scroll: the 7" screen shows two rows, the rest is below
  if (e.clientY > innerHeight - 50) home.scrollTop += 10; else if (e.clientY < 70) home.scrollTop -= 10;
  const over = hit(e.clientX, e.clientY), now = Date.now();
  // swap only after a short pause, and never straight back with the tile just moved (mixed sizes reflow a lot)
  if (over && now - drag.t > 160 && !(over === drag.last && now - drag.t < 700)) {
    const kids = [...grid.children];
    flip(() => grid.insertBefore(el, kids.indexOf(el) < kids.indexOf(over) ? over.nextSibling : over));
    drag.last = over; drag.t = now;
  }
  el.style.transform = "none";
  const r = el.getBoundingClientRect();
  el.style.transform = `translate(${e.clientX - drag.ox - r.left}px, ${e.clientY - drag.oy - r.top}px) scale(1.06)`;
}

// Tile under the finger, from the layout boxes (not the moving pictures of the FLIP animation), centre part only.
function hit(x, y) {
  const g = grid.getBoundingClientRect(), px = x - g.left, py = y - g.top;
  for (const c of grid.children) {
    if (c === drag.el) continue;
    const w = c.offsetWidth, h = c.offsetHeight, mx = w * 0.2, my = h * 0.2;
    if (px > c.offsetLeft + mx && px < c.offsetLeft + w - mx && py > c.offsetTop + my && py < c.offsetTop + h - my) return c;
  }
  return null;
}

// Neighbours glide to their new place instead of jumping (FLIP).
function flip(mutate) {
  const els = [...grid.children].filter((x) => x !== drag.el);
  const before = new Map(els.map((x) => [x, x.getBoundingClientRect()]));
  mutate();
  for (const x of els) {
    const a = before.get(x), b = x.getBoundingClientRect();
    if (a.left !== b.left || a.top !== b.top)
      x.animate([{ transform: `translate(${a.left - b.left}px, ${a.top - b.top}px)` }, { transform: "none" }], { duration: 380, easing: "cubic-bezier(.32,.72,0,1)" });
  }
}

// "How glassy" slider: live while dragging, saved when the finger lifts.
document.addEventListener("input", (e) => {
  if (!e.target.matches?.("#editbar [data-glassy]")) return;
  const v = +e.target.value;   // L changes only on "change": the bar is not redrawn under the finger
  document.body.style.setProperty("--ga", (v / 100).toFixed(2));
  document.body.style.setProperty("--gb", `${Math.round(4 + v * 0.4)}px`);
});
document.addEventListener("change", (e) => { if (e.target.matches?.("#editbar [data-glassy]")) { L.glassy = +e.target.value; save(); } });

// Waking from the idle clock: the apps come in again, one after the other.
addEventListener("idle-wake", () => { grid.dataset.sig = ""; if (state) renderHome(state); });
