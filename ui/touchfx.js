// Shows where the finger is: a soft ring spreads from every touch and a short trail fades behind a drag.
// Helps people whose hands shake or who cannot feel the glass. "No motion" (calm) turns it off;
// "Bigger buttons" (body.big-touch) makes it larger. Styles in care.css.
const layer = document.createElement("div");
layer.id = "touchfx";
document.body.append(layer);
const MAX = 40;   // dots alive at once
let down = false, last = 0, lx = 0, ly = 0;

const off = () => document.body.classList.contains("calm") || matchMedia("(prefers-reduced-motion: reduce)").matches;

function dot(x, y, cls) {
  if (layer.childElementCount >= MAX) layer.firstElementChild.remove();
  const e = document.createElement("i");
  e.className = cls;
  e.style.left = `${x}px`;
  e.style.top = `${y}px`;
  e.addEventListener("animationend", () => e.remove());
  layer.append(e);
}

addEventListener("pointerdown", (e) => {
  if (off()) return;
  down = true; lx = e.clientX; ly = e.clientY;
  dot(lx, ly, "tf-ring");
}, { capture: true, passive: true });

addEventListener("pointermove", (e) => {
  if (!down || off()) return;
  const now = performance.now();
  if (now - last < 16 || Math.hypot(e.clientX - lx, e.clientY - ly) < 8) return;
  last = now; lx = e.clientX; ly = e.clientY;
  dot(lx, ly, "tf-trail");
}, { capture: true, passive: true });

for (const ev of ["pointerup", "pointercancel"]) addEventListener(ev, () => { down = false; }, { capture: true, passive: true });
