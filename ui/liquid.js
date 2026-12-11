// Liquid glass: the backdrop really bends near the edges (like a thick lens) with a thin rainbow fringe,
// and two glass shapes melt into one when they come close (a "neck" grows between them, then snaps).
//
// How: an SVG filter per shape, used as backdrop-filter. Its displacement map is drawn here on a canvas from the
// shape's signed distance: near the edge each pixel looks further inside, so the picture behind is pulled outward.
// Red, green and blue are bent a little differently, which gives the coloured rim.
// - class "lg" on any element: a rounded glass box, map made once per size.
// - new Goo(el): a union of capsules on one line; call goo.set(shapes) on each animation frame.
// body.a11y and body.lg-off fall back to the plain blur of the theme.

const NS = "http://www.w3.org/2000/svg";
const svgEl = (tag, attrs = {}, kids = []) => {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  e.append(...kids);
  return e;
};
const defs = svgEl("svg", { "aria-hidden": "true", width: 0, height: 0 });
defs.style.cssText = "position:absolute;width:0;height:0;overflow:hidden;pointer-events:none";
document.body.append(defs);

export const liquidOn = () => !document.body.classList.contains("a11y") && !document.body.classList.contains("lg-off");

// ---------- signed distance (negative inside) ----------
const sdBox = (x, y, w, h, r) => {
  const qx = Math.abs(x - w / 2) - (w / 2 - r), qy = Math.abs(y - h / 2) - (h / 2 - r);
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
};
// s: {x, y, w, h} box in px; a capsule unless r is given
const sdShape = (s, x, y) => sdBox(x - s.x, y - s.y, s.w, s.h, s.r ?? Math.min(s.w, s.h) / 2);
// smooth minimum: the "melt" between two shapes; k = how far apart they still pull together
function smin(a, b, k) {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}
const field = (shapes, k) => (x, y) => shapes.reduce((d, s) => smin(d, sdShape(s, x, y), k), 1e9);

// ---------- displacement map ----------
// depth: how wide the bent rim is. Deeper inside the glass is flat and leaves the picture alone.
function mapURL(sd, w, h, depth, q = 1) {
  const cw = Math.max(1, Math.round(w / q)), ch = Math.max(1, Math.round(h / q));
  const cv = Object.assign(document.createElement("canvas"), { width: cw, height: ch });
  const cx = cv.getContext("2d"), img = cx.createImageData(cw, ch), D = img.data;
  for (let j = 0; j < ch; j++) {
    for (let i = 0; i < cw; i++) {
      const x = (i + 0.5) * q, y = (j + 0.5) * q, d = sd(x, y), o = (j * cw + i) * 4;
      let dx = 0, dy = 0;
      if (d < 0 && -d < depth) {
        const t = 1 + d / depth;                       // 0 deep inside .. 1 at the edge
        const bend = 1 - Math.sqrt(1 - t * t);         // round lens profile: steep only close to the rim
        const gx = sd(x + 1, y) - sd(x - 1, y), gy = sd(x, y + 1) - sd(x, y - 1), g = Math.hypot(gx, gy) || 1;
        dx = -gx / g * bend; dy = -gy / g * bend;       // sample further inside: the backdrop is pulled to the rim
      }
      D[o] = 128 + dx * 127; D[o + 1] = 128 + dy * 127; D[o + 2] = 128; D[o + 3] = 255;
    }
  }
  cx.putImageData(img, 0, 0);
  return cv.toDataURL();
}

// One filter: bend R, G and B by slightly different amounts, keep one channel of each, add them back, a touch of frost.
const KEEP = { r: "1 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1 0", g: "0 0 0 0 0 0 1 0 0 0 0 0 0 0 0 0 0 0 1 0", b: "0 0 0 0 0 0 0 0 0 0 0 0 1 0 0 0 0 0 1 0" };
let n = 0;
function makeFilter(strength) {
  const ch = (k, sc) => [
    svgEl("feDisplacementMap", { in: "SourceGraphic", in2: "map", scale: strength * sc, xChannelSelector: "R", yChannelSelector: "G", result: `d${k}` }),
    svgEl("feColorMatrix", { in: `d${k}`, type: "matrix", values: KEEP[k], result: `c${k}` }),
  ];
  const f = svgEl("filter", { id: `lg${++n}`, "color-interpolation-filters": "sRGB", filterUnits: "userSpaceOnUse", primitiveUnits: "userSpaceOnUse", x: 0, y: 0 }, [
    svgEl("feImage", { result: "map", x: 0, y: 0, preserveAspectRatio: "none" }),
    ...ch("r", 1), ...ch("g", 0.9), ...ch("b", 0.8),
    svgEl("feBlend", { in: "cr", in2: "cg", mode: "screen", result: "rg" }),
    svgEl("feBlend", { in: "rg", in2: "cb", mode: "screen", result: "rgb" }),
    svgEl("feGaussianBlur", { in: "rgb", stdDeviation: 0.5 }),
  ]);
  defs.append(f);
  return f;
}
function setMap(f, url, w, h) {
  const im = f.querySelector("feImage");
  im.setAttribute("href", url);
  im.setAttribute("width", w); im.setAttribute("height", h);
  f.setAttribute("width", w); f.setAttribute("height", h);
}
const BACK = (id) => `url(#${id}) saturate(150%) brightness(1.05)`;

// ---------- rounded glass boxes (class "lg") ----------
const boxes = new Map();   // "w x h x r" -> filter id: same size, same filter
export function glass(el) {
  if (!liquidOn()) { el.style.removeProperty("backdrop-filter"); el._lg = null; return; }
  const w = Math.round(el.offsetWidth), h = Math.round(el.offsetHeight);
  if (!w || !h) return;
  const r = Math.min(parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0, w / 2, h / 2);
  const key = `${w}x${h}x${Math.round(r)}`;
  if (el._lg === key) return;
  el._lg = key;
  if (!boxes.has(key)) {
    const f = makeFilter(+el.dataset.lg || Math.min(64, Math.max(24, h * 0.8)));
    setMap(f, mapURL((x, y) => sdBox(x, y, w, h, r), w, h, Math.min(h / 2, w / 2, 20)), w, h);
    boxes.set(key, f.id);
  }
  el.style.backdropFilter = BACK(boxes.get(key));
}

// Any element with class "lg" gets its filter when it appears or changes size.
const ro = new ResizeObserver((es) => es.forEach((e) => glass(e.target)));
const seen = new WeakSet();
const watch = (el) => { if (!seen.has(el)) { seen.add(el); ro.observe(el); } };
new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((x) => {
  if (x.nodeType !== 1) return;
  if (x.classList.contains("lg")) watch(x);
  x.querySelectorAll(".lg").forEach(watch);
}))).observe(document.body, { childList: true, subtree: true });
document.querySelectorAll(".lg").forEach(watch);
export const refreshGlass = () => document.querySelectorAll(".lg").forEach((el) => { el._lg = null; glass(el); });

// ---------- melting shapes ----------
// el: an empty positioned box; shapes are in its own px. It draws the union (clip-path), the glass and a bright rim.
export class Goo {
  constructor(el, { k = 26, strength = 44 } = {}) {
    this.el = el; this.k = k; this.frame = 0;
    this.f = makeFilter(strength);
    el.classList.add("lg-goo");
    this.rim = svgEl("path");
    const svg = svgEl("svg", { class: "lg-rim" }, [this.rim]);
    el.replaceChildren(svg);
  }
  // Every shape is centred on the same line (y = h / 2) and the field grows away from it, so each column of the
  // union is one span: find its half-height by bisection, column by column.
  outline(sd, w, h) {
    const cy = h / 2, runs = [];
    let run = null;
    const half = (x) => { let lo = 0, hi = cy; for (let i = 0; i < 11; i++) { const m = (lo + hi) / 2; if (sd(x, cy - m) < 0) lo = m; else hi = m; } return lo; };
    // exact x where the centre line crosses the edge, between a column outside (a) and one inside (b): a round tip
    const edge = (a, b) => { for (let i = 0; i < 12; i++) { const m = (a + b) / 2; if (sd(m, cy) < 0) b = m; else a = m; } return b; };
    const step = 0.5;
    for (let x = 0; x <= w; x += step) {
      if (sd(x, cy) >= 0) { if (run) { run.push([edge(x, x - step), 0]); runs.push(run); run = null; } continue; }
      if (!run) run = [[edge(x - step, x), 0]];
      run.push([x, half(x)]);
    }
    if (run) runs.push(run);
    return runs.map((r) => {
      const top = r.map(([x, e]) => `${x.toFixed(1)} ${(cy - e).toFixed(1)}`).join(" L ");
      const bot = r.slice().reverse().map(([x, e]) => `${x.toFixed(1)} ${(cy + e).toFixed(1)}`).join(" L ");
      return `M ${top} L ${bot} Z`;
    }).join(" ");
  }
  set(shapes, final = false) {
    const w = this.el.offsetWidth, h = this.el.offsetHeight;
    if (!w || !h) return;
    const sd = field(shapes, this.k), d = this.outline(sd, w, h);
    this.el.style.clipPath = `path("${d}")`;
    this.rim.setAttribute("d", d);
    if (!liquidOn()) { this.el.style.removeProperty("backdrop-filter"); return; }
    // the map is the costly part: every 3rd frame at half size while moving, full size once at rest
    if (final || this.frame++ % 3 === 0) {
      setMap(this.f, mapURL(sd, w, h, Math.min(h / 2, 20), final ? 1 : 2), w, h);
      this.el.style.backdropFilter = BACK(this.f.id);
    }
  }
}

// ---------- spring: follows its target with a little overshoot, like jelly ----------
export function spring(from, to, onFrame, { stiffness = 260, damping = 22 } = {}) {
  let x = from, v = 0, last = performance.now(), stop = false;
  const tick = (now) => {
    if (stop) return;
    const dt = Math.min(0.032, (now - last) / 1000); last = now;
    v += (-stiffness * (x - to) - damping * v) * dt; x += v * dt;
    const done = Math.abs(v) < 0.02 && Math.abs(x - to) < 0.02;
    onFrame(done ? to : x, v, done);
    if (!done) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  return () => { stop = true; };
}

// ---------- sliding lens: tab bars with data-lens="<name>" get a glass drop under the selected button ----------
// It flows to the next tab on a spring, stretching with its speed. Containers are often redrawn (innerHTML),
// so the last place of each lens is kept by name and a new lens starts from there.
const lensAt = new Map();   // name -> {x, w}
function syncLens(box) {
  const on = box.querySelector(":scope > .on");
  let lens = box.querySelector(":scope > .lens");
  if (!on) { lens?.remove(); return; }
  const name = box.dataset.lens, to = { x: on.offsetLeft, w: on.offsetWidth, y: on.offsetTop, h: on.offsetHeight };
  const from = lensAt.get(name) || to;
  if (!lens) {
    lens = document.createElement("span");
    lens.className = "lens lg";
    box.prepend(lens);
    lens._at = from;
  }
  if (lens._to && lens._to.x === to.x && lens._to.w === to.w) return;
  lens._to = to;
  lensAt.set(name, to);
  Object.assign(lens.style, { width: `${to.w}px`, height: `${to.h}px`, top: `${to.y}px`, borderRadius: getComputedStyle(on).borderRadius });   // same corners as the tab
  const a = lens._at, place = (p, v = 0) => {
    const x = a.x + (to.x - a.x) * p, w = a.w + (to.w - a.w) * p;
    const st = Math.min(0.35, Math.abs(v) * Math.abs(to.x - a.x) / 4000);   // jelly: longer and thinner while fast
    lens.style.transform = `translateX(${x}px) scale(${(w / to.w) * (1 + st)}, ${1 - st * 0.6})`;
    lens._at = { x, w };
  };
  lens._stop?.();
  if (from.x === to.x && from.w === to.w || !liquidOn()) return place(1);
  place(0);
  lens._stop = spring(0, 1, (p, v) => place(p, v), { stiffness: 300, damping: 24 });
}
let queued = false;
const syncAll = () => { queued = false; document.querySelectorAll("[data-lens]").forEach(syncLens); };
new MutationObserver((ms) => {
  if (queued || !ms.some((m) => m.type === "childList" || m.target.parentElement?.dataset?.lens !== undefined)) return;
  queued = true;
  requestAnimationFrame(syncAll);
}).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
