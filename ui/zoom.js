// "Stadium seat" zoom: tap a room in the 3D house (home) -> the house zooms and pans into that room while the
// room banner of the Rooms app fades in over it; Back plays it in reverse into the house, which already shows the latest
// light state. Only transform + opacity are animated (Pi 4 GPU), no library.

// Tune here. Room keys = room ids. All values are % of the house picture content (house-off.webp, object-fit aware):
//   zone:  [x, y, w, h] tap area of the room;  focus: [x, y] point the camera flies to;  span: width (%) of the house
//   that ends up filling the banner (smaller = deeper zoom).
export const ZOOM = {
  enterMs: 1150, exitMs: 850, calmMs: 220,
  ease: "cubic-bezier(.45,.05,.25,1)",   // soft start, long glide into the room
  reveal: 0.4,                          // the room starts fading in at 40% and blends in until the end (long crossfade)
  rooms: {
    dormitor:  { zone: [24, 6, 39, 28],  focus: [47, 22], span: 55 },
    baie:      { zone: [63, 8, 28, 30],  focus: [76, 23], span: 42 },
    living:    { zone: [5, 34, 48, 48],  focus: [33, 57], span: 62 },
    bucatarie: { zone: [53, 35, 36, 31], focus: [68, 50], span: 50 },
    hol:       { zone: [50, 66, 25, 24], focus: [62, 77], span: 36 },
  },
};

// Only the app's own accessible mode turns the zoom into a plain fade (the OS "reduce motion" flag is often on by
// default on Windows and would hide the main transition of the house).
const calm = () => document.body.classList.contains("a11y");
let busy = false;
export const zooming = () => busy;

// Rendered picture inside its box (object-fit: contain): letterboxing is taken into account.
function content(stack) {
  const r = stack.getBoundingClientRect(), img = stack.querySelector("img");
  const iw = img.naturalWidth || 900, ih = img.naturalHeight || 868, k = Math.min(r.width / iw, r.height / ih);
  return { left: r.left + (r.width - iw * k) / 2, top: r.top + (r.height - ih * k) / 2, w: iw * k, h: ih * k, box: r };
}

// Which room was tapped (null = none): hit test on the picture content, not on the box.
export function roomAt(stack, x, y) {
  const c = content(stack), px = ((x - c.left) / c.w) * 100, py = ((y - c.top) / c.h) * 100;
  const hit = Object.entries(ZOOM.rooms).filter(([, r]) => px >= r.zone[0] && px <= r.zone[0] + r.zone[2] && py >= r.zone[1] && py <= r.zone[1] + r.zone[3]);
  // overlapping zones: the one whose focus is nearest wins
  hit.sort((a, b) => Math.hypot(px - a[1].focus[0], py - a[1].focus[1]) - Math.hypot(px - b[1].focus[0], py - b[1].focus[1]));
  return hit[0]?.[0] || null;
}

// The room area at rest (screen px), with the banner's aspect ratio so the two frames line up.
function roomRect(c, id, H) {
  const r = ZOOM.rooms[id], w = (r.span / 100) * c.w, h = (w * H.height) / H.width;
  return { left: c.left + (r.focus[0] / 100) * c.w - w / 2, top: c.top + (r.focus[1] / 100) * c.h - h / 2, w, h };
}

// Overlay inside #app (under the app content): a copy of the house + a dark backdrop that becomes the app background.
function overlay(stack, c) {
  const z = document.createElement("div");
  z.id = "zoom";
  const house = stack.cloneNode(true);
  house.querySelectorAll(".hw-dot").forEach((d) => d.remove());
  house.classList.add("zm-house");
  Object.assign(house.style, { left: c.box.left + "px", top: c.box.top + "px", width: c.box.width + "px", height: c.box.height + "px" });
  const bd = document.createElement("i");
  bd.className = "zm-bd";
  z.append(house, bd);
  $app().prepend(z);
  return { z, house, bd };
}
const $app = () => document.getElementById("app");

// Everything in the app except the banner (head, Back, tabs, tiles): fades on its own, never scaled.
function controls(hero) {
  const out = [];
  for (let e = hero; e && e.id !== "app"; e = e.parentElement)
    for (const sib of e.parentElement.children) if (sib !== e && sib.id !== "zoom") out.push(sib);
  return out;
}

const decode = (urls) => Promise.all(urls.map((u) => { const i = new Image(); i.src = u; return i.decode().catch(() => {}); }));
// Warm the cache once, so later taps start at once.
export function preload(list) { (window.requestIdleCallback || setTimeout)(() => decode(list)); }

function houseEnd(c, R, H) {
  const k = H.width / R.w;
  return `translate(${H.left - c.box.left - k * (R.left - c.box.left)}px, ${H.top - c.box.top - k * (R.top - c.box.top)}px) scale(${k})`;
}
const heroStart = (R, H) => `translate(${R.left - H.left}px, ${R.top - H.top}px) scale(${R.w / H.width})`;

// open(): opens the Rooms app on that room (synchronously, under the overlay) and returns its banner element.
export async function zoomIn(stack, id, urls, open) {
  if (busy) return;
  busy = true;
  try {
    await decode(urls);   // the banner pictures for the current state are decoded before the first frame
    const c = content(stack), home = document.getElementById("home"), app = $app();
    if (calm()) {
      open();
      await app.animate([{ opacity: 0 }, { opacity: 1 }], ZOOM.calmMs).finished;
      return;
    }
    app.classList.add("zin");
    const hero = open();
    const H = hero.getBoundingClientRect(), R = roomRect(c, id, H);
    const { z, house, bd } = overlay(stack, c);
    document.body.classList.add("hz");
    const D = ZOOM.enterMs, rv = ZOOM.reveal, lin = { duration: D, easing: "linear", fill: "both" };
    const ctl = controls(hero);
    const anims = [
      home.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, fill: "forwards" }),
      house.animate([{ transform: "none" }, { transform: houseEnd(c, R, H) }], { duration: D, easing: ZOOM.ease, fill: "both" }),
      bd.animate([{ opacity: 0 }, { opacity: 0, offset: rv }, { opacity: 1 }], lin),
      hero.animate([{ transform: heroStart(R, H) }, { transform: "none" }], { duration: D, easing: ZOOM.ease, fill: "both" }),
      hero.animate([{ opacity: 0 }, { opacity: 0, offset: rv }, { opacity: 1 }], lin),
      ...ctl.map((e) => e.animate([{ opacity: 0 }, { opacity: 0, offset: 0.75 }, { opacity: 1 }], lin)),
    ];
    hero.style.transformOrigin = "0 0";
    await anims[1].finished;
    z.remove();
    anims.forEach((a) => a.cancel());
    hero.style.transformOrigin = "";
    home.style.opacity = "0";   // stays hidden under the app until Back
    app.classList.remove("zin");
  } finally {
    document.body.classList.remove("hz");
    busy = false;
  }
}

// close(): hides the app. The house copy is taken now, so it already shows the lights changed inside the room.
export async function zoomOut(stack, id, close, heroEl) {
  if (busy) return;
  busy = true;
  const home = document.getElementById("home"), app = $app();
  try {
    const hero = heroEl || app.querySelector(".rooms-hero");
    if (calm() || !stack || !hero) {
      home.style.opacity = "";
      if (!calm()) return close();
      const a = app.animate([{ opacity: 1 }, { opacity: 0 }], { duration: ZOOM.calmMs, fill: "forwards" });
      await a.finished;
      close();
      a.cancel();   // a kept opacity 0 would hide the next app
      return;
    }
    const c = content(stack), H = hero.getBoundingClientRect(), R = roomRect(c, id, H);
    app.classList.add("zin");
    const { z, house, bd } = overlay(stack, c);
    document.body.classList.add("hz");
    home.style.opacity = "";
    const D = ZOOM.exitMs, lin = { duration: D, easing: "linear", fill: "both" };
    hero.style.transformOrigin = "0 0";
    const ease = "cubic-bezier(.45,0,.25,1)";
    const anims = [
      ...controls(hero).map((e) => e.animate([{ opacity: 1 }, { opacity: 0, offset: 0.2 }, { opacity: 0 }], lin)),
      hero.animate([{ transform: "none" }, { transform: heroStart(R, H) }], { duration: D, easing: ease, fill: "both" }),
      hero.animate([{ opacity: 1 }, { opacity: 0, offset: 0.55 }, { opacity: 0 }], lin),
      bd.animate([{ opacity: 1 }, { opacity: 0, offset: 0.55 }, { opacity: 0 }], lin),
      house.animate([{ transform: houseEnd(c, R, H) }, { transform: "none" }], { duration: D, easing: ease, fill: "both" }),
      home.animate([{ opacity: 0 }, { opacity: 0, offset: 0.4 }, { opacity: 1 }], lin),
    ];
    await anims[anims.length - 2].finished;
    close();
    z.remove();
    anims.forEach((a) => a.cancel());
    hero.style.transformOrigin = "";
    app.classList.remove("zin");
  } finally {
    document.body.classList.remove("hz");
    busy = false;
  }
}
