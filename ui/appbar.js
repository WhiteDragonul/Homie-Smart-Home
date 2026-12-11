// App top bar in liquid glass (liquid.js): the round Back button and the title capsule are one piece of glass.
// Opening an app, the button squeezes out of the title and the neck between them snaps; closing, it melts back in.
import { Goo, spring } from "./liquid.js";

const $ = (s) => document.querySelector(s);
const top = $("#app-top"), back = $("#app-close"), head = $("#app-head");
const layer = document.createElement("div");
layer.id = "app-goo";
top.prepend(layer);
const goo = new Goo(layer, { k: 16, strength: 40 });

const P = 8;   // the glass layer reaches 8 px past the bar on every side, so the round ends are never cut
let off = 0, stop = null;   // off: how far the button is pushed into the title (px), 0 = in its place

// Layout boxes (offset*: without the transform), in #app-top's own px.
function shapes() {
  const sq = Math.max(0.55, 1 - off / 120), w = back.offsetWidth, bw = w * sq;   // squeezed while inside the title
  return [
    { x: P + back.offsetLeft + off + (w - bw) / 2, y: P + back.offsetTop + (back.offsetHeight - bw) / 2, w: bw, h: bw },
    { x: P + head.offsetLeft, y: P + head.offsetTop, w: head.offsetWidth, h: head.offsetHeight },
  ];
}
function frame(final = false) {
  back.style.transform = off ? `translateX(${off}px) scale(${Math.max(0.55, 1 - off / 120)})` : "";
  back.style.opacity = String(Math.min(1, Math.max(0, 1 - off / 60)));
  goo.set(shapes(), final);
}

// The title can change width (another app, a live value): keep the glass on it.
new ResizeObserver(() => { if (!stop) frame(true); }).observe(head);

export function barIn(calm) {
  stop?.();
  if (calm) { off = 0; stop = null; return frame(true); }
  off = back.offsetWidth * 0.9;
  frame();
  stop = spring(off, 0, (x, v, done) => { off = x; frame(done); if (done) stop = null; }, { stiffness: 170, damping: 15 });
}

export function barOut() {
  stop?.();
  stop = spring(off, back.offsetWidth * 0.9, (x, v, done) => { off = x; frame(done); if (done) stop = null; }, { stiffness: 260, damping: 26 });
}
