// Screen reader for people who cannot see, like VoiceOver on a phone, on the house touchscreen.
// On (Settings > Accessibility > Screen reader): one tap selects a button and reads it aloud, a double tap anywhere
// presses the selected button, a swipe right / left moves to the next / previous button and reads it, a drag up / down scrolls.
// The idle clock is left alone (a tap still wakes it). Speech: voice.js (Piper in Romanian, else the browser voice).
import { speak } from "./voice.js";
import { t, addTexts } from "./i18n.js";
import { ui } from "./a11y.js";
import { roomAt } from "./zoom.js";

const SEL = 'button, a[href], input, select, textarea, [data-cmd], [data-go], [data-app], [data-deck], [role="button"], .tile, .hw-dot';
const DOUBLE_MS = 320, SWIPE_PX = 50, MOVE_PX = 18;
let cur = null, at = null, down = null, timer = null, passing = false;   // at: where the selected button was tapped

const shown = (el) => {
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 && !el.closest("[hidden]") && getComputedStyle(el).visibility !== "hidden";
};
// The outermost selectable element: a whole tile is read as one, not its icon and label separately.
function pick(el) {
  let x = el?.closest?.(SEL);
  while (x?.parentElement?.closest(SEL)) x = x.parentElement.closest(SEL);
  return x;
}
const all = () => [...document.querySelectorAll(SEL)].filter((e) => !e.parentElement?.closest(SEL) && shown(e));
const label = (el) => (el.getAttribute("aria-label") || el.title || el.innerText || el.placeholder || el.value || "")
  .replace(/\s+/g, " ").trim().slice(0, 200);

// The house picture opens a room by where it is tapped (app.js roomAt): read that room's name, not the whole tile.
function room(el, p) {
  const stack = p && el.querySelector?.(".hw-stack"), id = stack && roomAt(stack, p.x, p.y);
  return id ? (stack.querySelector(`.hw-dot[data-r="${id}"]`)?.innerText || id).trim() : "";
}
function select(el, p = null) {
  cur?.classList.remove("sr-focus");
  cur = el;
  at = p;
  if (!el) return;
  el.classList.add("sr-focus");
  el.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  speak(room(el, p) || label(el) || t("Button"), true, true);
}
function move(step) {
  const list = all();
  if (!list.length) return;
  const n = list.length, i = list.indexOf(cur);
  select(list[i < 0 ? (step > 0 ? 0 : n - 1) : (i + step + n) % n]);
}
function press() {
  if (!cur || !cur.isConnected) return speak(t("Tap a button first"), true);
  if (cur.matches("input, select, textarea")) return cur.focus();
  // A real click at the tapped point (or the middle): pages that look at the position (the house rooms) get it right.
  const r = cur.getBoundingClientRect(), inside = at && at.x >= r.left && at.x <= r.right && at.y >= r.top && at.y <= r.bottom;
  const x = inside ? at.x : r.left + r.width / 2, y = inside ? at.y : r.top + r.height / 2;
  const hit = document.elementFromPoint(x, y), target = hit && cur.contains(hit) ? hit : cur;
  passing = true;
  try { target.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, view: window, clientX: x, clientY: y })); }
  finally { passing = false; }
}

const on = (e) => ui.reader && !passing && !e.target.closest?.("#idle");
const block = (e) => { e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation(); };

// On document (capture): dragscroll.js (window, capture) sees the press first, so an up / down drag scrolls the page.
document.addEventListener("pointerdown", (e) => {
  if (!on(e)) return;
  down = { x: e.clientX, y: e.clientY, el: e.target };
  block(e);
}, true);
document.addEventListener("pointerup", (e) => {
  if (!on(e) || !down) return;
  block(e);
  const dx = e.clientX - down.x, dy = e.clientY - down.y, el = down.el;
  down = null;
  if (Math.abs(dx) > SWIPE_PX && Math.abs(dx) > Math.abs(dy)) return move(dx > 0 ? 1 : -1);
  if (Math.abs(dx) > MOVE_PX || Math.abs(dy) > MOVE_PX) return;   // a scroll, not a tap
  if (timer) { clearTimeout(timer); timer = null; return press(); }   // second tap: press the selected button
  const hit = pick(el);   // read it at once; a second tap within DOUBLE_MS presses it
  if (hit) select(hit, { x: e.clientX, y: e.clientY });   // a tap on empty space keeps the selection (swipe to a button, double tap anywhere)
  timer = setTimeout(() => { timer = null; }, DOUBLE_MS);
}, true);
// The browser's own click / touch actions never reach the page while the reader is on: only press() clicks.
for (const type of ["click", "dblclick", "contextmenu"]) addEventListener(type, (e) => { if (on(e)) block(e); }, true);

let was = false;
export function readerSync() {   // settings.js, after the switch: say it once when it is switched on, clear the highlight when off
  if (ui.reader && !was) speak(t("Screen reader on. Tap once to hear a button, twice to press it. Swipe to move."), true);
  if (!ui.reader) select(null);
  was = !!ui.reader;
}

addTexts({
  ro: { "Screen reader": "Cititor de ecran", "Button": "Buton", "Tap a button first": "Atinge întâi un buton",
    "Screen reader on. Tap once to hear a button, twice to press it. Swipe to move.":
      "Cititorul de ecran e pornit. Atinge o dată ca să auzi un buton, de două ori ca să-l apeși. Glisează ca să treci la următorul." },
});
