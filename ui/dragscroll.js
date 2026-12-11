// Finger scrolling on the Pi touchscreen. labwc turns touches into mouse events (mouseEmulation), so Chromium
// never scrolls on a drag. Here a mouse drag on any scrollable area scrolls it, with a little momentum, like a phone.
// Real touch (phones) keeps the native scrolling: only pointerType "mouse" is handled.
// Listens on window (capture), before reader.js (document, capture): with the screen reader on, an up / down drag still
// scrolls; a left / right drag stays the reader's swipe to the next button.
import { ui } from "./a11y.js";
const SKIP = "input, textarea, select, .au-kbd, [data-noscroll], .dv-arc, .dv-slide, body.editing #tiles";
const START_PX = 8;      // movement before it counts as a drag (below that it stays a tap)

function scroller(el, dx, dy) {   // nearest ancestor that can scroll in the drag direction
  for (; el && el !== document.documentElement; el = el.parentElement) {
    const cs = getComputedStyle(el);
    if (cs.touchAction === "none") return null;
    const y = /(auto|scroll)/.test(cs.overflowY) && el.scrollHeight > el.clientHeight + 1;
    const x = /(auto|scroll)/.test(cs.overflowX) && el.scrollWidth > el.clientWidth + 1;
    if ((Math.abs(dy) >= Math.abs(dx) && y) || (Math.abs(dx) > Math.abs(dy) && x)) return { el, x, y };
  }
  return null;
}

let d = null;          // current press: {x0, y0, target, sc, snap, lx, ly, lt, vx, vy}
let eatClick = false;  // the click after a drag must not press a button

addEventListener("pointerdown", (e) => {
  if (e.pointerType !== "mouse" || e.button !== 0 || e.target.closest(SKIP)) return;
  d = { x0: e.clientX, y0: e.clientY, target: e.target, sc: null };
}, true);

addEventListener("pointermove", (e) => {
  if (!d) return;
  if (!d.sc) {
    const dx = e.clientX - d.x0, dy = e.clientY - d.y0;
    if (Math.hypot(dx, dy) < START_PX) return;
    if (ui.reader && Math.abs(dx) > Math.abs(dy)) { d = null; return; }   // the reader's swipe, not a scroll
    d.sc = scroller(d.target, dx, dy);
    if (!d.sc) { d = null; return; }
    d.snap = d.sc.el.style.scrollSnapType;
    d.sc.el.style.scrollSnapType = "none";   // snapping would fight the finger; restored on release
    Object.assign(d, { lx: e.clientX, ly: e.clientY, lt: e.timeStamp, vx: 0, vy: 0 });
    window.getSelection()?.removeAllRanges();
  }
  const dt = Math.max(1, e.timeStamp - d.lt), mx = e.clientX - d.lx, my = e.clientY - d.ly;
  if (d.sc.x) d.sc.el.scrollLeft -= mx;
  if (d.sc.y) d.sc.el.scrollTop -= my;
  d.vx = 0.8 * (mx / dt) + 0.2 * d.vx;   // px per ms, smoothed
  d.vy = 0.8 * (my / dt) + 0.2 * d.vy;
  Object.assign(d, { lx: e.clientX, ly: e.clientY, lt: e.timeStamp });
  e.preventDefault();
}, { capture: true, passive: false });

function release() {
  if (!d) return;
  const { sc, snap, vx, vy } = d;
  d = null;
  if (!sc) return;
  eatClick = true;
  setTimeout(() => { eatClick = false; }, 300);
  const el = sc.el;
  el.style.scrollSnapType = snap;
  if (getComputedStyle(el).scrollSnapType !== "none") {
    // snap containers (home pages): a flick moves on, then the browser snaps to the nearest page
    el.scrollBy({ left: sc.x ? -vx * 250 : 0, top: sc.y ? -vy * 250 : 0, behavior: "smooth" });
    return;
  }
  let fx = sc.x ? -vx * 16 : 0, fy = sc.y ? -vy * 16 : 0;   // px per frame
  const step = () => {
    if (Math.abs(fx) < 0.5 && Math.abs(fy) < 0.5) return;
    el.scrollLeft += fx;
    el.scrollTop += fy;
    fx *= 0.94;
    fy *= 0.94;
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
addEventListener("pointerup", release, true);
addEventListener("pointercancel", release, true);
document.addEventListener("click", (e) => { if (eatClick) { e.preventDefault(); e.stopImmediatePropagation(); eatClick = false; } }, true);
document.addEventListener("dragstart", (e) => e.preventDefault());   // no ghost image when dragging a picture
