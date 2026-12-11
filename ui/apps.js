// HomePod home: the few apps on the home screen (MAIN) and the page apps built from the soft UI pages.
// Everything that is not on the home screen lives in "Mai mult" (the Settings app, also opened from the settings deck).
import { CARDS } from "./cards/index.js";
import { care, pets, security, doorCard } from "./home.js";
import { scenes, vacationScene } from "./tiles.js";
import { t, tn } from "./i18n.js";
import { decisionsApp } from "./decisions.js";
import { settings } from "./settings.js";
import { homiePage } from "./homiepage.js";
import { homie } from "./homie.js";
import { appointmentsApp } from "./appointments.js";
import { vacationApp } from "./vacation.js";
import { habits } from "./habits.js";

// Home screen, in order (after the clock). Card titles or page-app titles below.
export const MAIN = ["Ajutor", "Scene", "Siguranta", "Clima si aer", "Medicamente", "Grija", "Animale", "Camera", "Decizii", "Programari"];

// The soft pages are styled under #pages .page (soft.css, home.css): wrap them the same way inside the app.
const page = (id, html) => `<div id="pages"><section class="page active" data-page="${id}">${html}</section></div>`;

// "Mai mult": the Settings app (search, accessibility, language...) with every card that is not on the home screen.
const rest = (s) => CARDS.filter((c) => !MAIN.includes(c.title) && (!c.show || c.show(s)));

// Room pictures (full-screen room view): renders of the same shot for every light x curtain combination.
// Light = cross-fade; curtains = the closed curtain slides over the window (strip = its width, % of the picture)
// while the rest of the room fades; ltr = the curtain closes left to right. glow = where the lamp is.
// fx = extra light (hood, coffee machine) as "added light only" layers, screen-blended over any state.
// Opened by the zoom from the 3D house (roomview.js), 3:2 pictures.
export const FULL = {
  hol: { on: "img/hallway-full.webp", off: "img/hallway-full-off.webp", glow: "40% 4%", pos: "center 50%",
    fx: [["img/hallway-full-locked-fx.webp", (s) => s.door.locked], ["img/hallway-full-unlocked-fx.webp", (s) => !s.door.locked],
      ["img/hallway-full-alarm-fx.webp", (s) => s.alarm.armed], ["img/hallway-full-camera-fx.webp", (s) => s.camera.available]] },
  baie: { on: "img/bathroom-full.webp", off: "img/bathroom-full-off.webp", glow: "50% 4%", pos: "center 50%",
    fx: [["img/bathroom-full-mirror-fx.webp", (s) => s.sim.mirror], ["img/bathroom-full-towel-fx.webp", (s) => s.sim.towel]] },
  bucatarie: { on: "img/kitchen-full.webp", off: "img/kitchen-full-off.webp", onShut: "img/kitchen-full-sheer.webp",
    offShut: "img/kitchen-full-off-sheer.webp", glow: "18% 26%", strip: "16%", ltr: true, pos: "center 50%",
    fx: [["img/kitchen-full-hood-fx.webp", (s) => s.sim.hood], ["img/kitchen-full-coffee-fx.webp", (s) => s.sim.coffee !== "off"]] },
  living: { on: "img/living-full.webp", off: "img/living-full-off.webp", onShut: "img/living-full-closed.webp",
    offShut: "img/living-full-off-closed.webp", glow: "26% 31%", strip: "27%", ltr: true, pos: "center 50%",
    fx: [["img/living-full-tv-fx.webp", (s) => s.sim.tv]] },
  dormitor: { on: "img/bedroom-full.webp", off: "img/bedroom-full-off.webp", onShut: "img/bedroom-full-closed.webp",
    offShut: "img/bedroom-full-off-closed.webp", glow: "27% 46%", strip: "20%", ltr: true, pos: "center 50%",
    fx: [["img/bedroom-full-lamps-fx.webp", (s) => s.sim.lamps], ["img/bedroom-full-night-fx.webp", (s) => s.sim.nightlight]] },
};
export const fullImages = (id) => { const p = FULL[id]; return p ? [p.on, p.off, p.onShut, p.offShut, ...(p.fx || []).map((f) => f[0])].filter(Boolean) : []; };
const FX = 4;   // fx layer slots, created with the banner so every layer drifts in step
const SCENE = '<i class="rh-img rh-off"></i><i class="rh-img rh-on"></i>';
export const HERO_HTML = `<i class="rh-scene rh-open">${SCENE}</i><i class="rh-scene rh-shut">${SCENE}</i><i class="rh-scene rh-strip">${SCENE}</i>${'<i class="rh-img rh-fx"></i>'.repeat(FX)}<i class="rh-glow"></i><div class="rh-txt"><b></b><span></span></div>`;
// Draws room id in a picture element h (lights, curtains, device layers) from the state s.
export function paintHero(h, id, s, cfg = FULL) {
  if (!h || !s) return;
  const p = cfg[id], lit = !p || !!s.sim.lights[id];
  const open = p && id in s.sim.curtains ? s.sim.curtains[id] : 100;   // % open
  const bg = (sel, url) => { for (const e of h.querySelectorAll(sel)) e.style.backgroundImage = url ? `url(${url})` : "none"; };
  if (h.dataset.room !== (p ? id : "")) {
    h.dataset.room = p ? id : "";
    bg(".rh-open .rh-on", p && p.on); bg(".rh-open .rh-off", p && p.off);
    bg(".rh-shut .rh-on, .rh-strip .rh-on", p && (p.onShut || p.on)); bg(".rh-shut .rh-off, .rh-strip .rh-off", p && (p.offShut || p.off));
    h.style.setProperty("--glow", p ? p.glow : "50% 50%");
    h.style.setProperty("--strip", p && p.onShut ? p.strip : "0%");
    h.classList.toggle("ltr", !!(p && p.ltr));
    h.querySelectorAll(".rh-fx").forEach((e, i) => { e.style.backgroundImage = p && p.fx && p.fx[i] ? `url(${p.fx[i][0]})` : "none"; });
    h.querySelector("b").textContent = p ? tn(id) : t("Your home");
    h.classList.add("instant");   // a new room appears in its current state, no animation
    h.classList.toggle("lit", lit);
    h.style.setProperty("--shut", 1 - open / 100);
    fx(h, p, s);
    requestAnimationFrame(() => requestAnimationFrame(() => h.classList.remove("instant")));
  } else {
    if (h.classList.contains("lit") !== lit) {
      h.classList.toggle("lit", lit);
      if (lit) { h.classList.add("bloom"); setTimeout(() => h.classList.remove("bloom"), 1700); }
    }
    h.style.setProperty("--shut", 1 - open / 100);
    fx(h, p, s);
  }
  // dimmer light = the lit render fades toward the dark one
  h.style.setProperty("--bri", lit ? (s.lights?.[id]?.brightness ?? 100) / 100 : 1);
  const sheer = id === "bucatarie";
  const cur = p && id in s.sim.curtains ? " · " + (open >= 100 ? t(sheer ? "sheer curtain open" : "curtains open")
    : open ? t(sheer ? "sheer curtain {n}% open" : "curtains {n}% open", { n: open }) : t(sheer ? "sheer curtain closed" : "curtains closed")) : "";
  h.querySelector("span").textContent = p ? t(lit ? "Light on" : "Light off") + cur : t("Tap a room for lights, curtains and climate");
}

function fx(h, p, s) {
  const pos = p && p.pos;
  h.style.setProperty("--pos", (typeof pos === "function" ? pos(s) : pos) || "center 48%");
  h.querySelectorAll(".rh-fx").forEach((e, i) => e.classList.toggle("on", !!(p && p.fx && p.fx[i] && p.fx[i][1](s))));
}

// Page apps: { title, bare, render(s) -> html } like a card, or mount(s, body) for screens that keep their own DOM.
export const APPS = [
  { title: "Scene", bare: true, render: (s) => `<div class="scenes-w s4 app-scenes"><div class="in">${scenes(s)}${vacationScene(s)}</div></div>` },
  { title: "Siguranta", bare: true, render: (s) => `<div class="dv">${doorCard(s)}</div>${page("security", security(s))}` },
  { title: "Grija", bare: true, render: (s) => page("care", care(s) + habits(s)) },
  { title: "Animale", bare: true, render: (s) => page("pets", pets(s)) },
  { title: "Mai mult", bare: true, mount: (s, body) => settings(s, body, rest(s)) },
  { title: "Decizii", bare: true, render: decisionsApp },
  // Homie's own page: opened from the Homie bar on home (data-go="homie"), not a tile
  { title: "Homie", bare: true, head: () => `<span class="cb-av cb-homie">${homie()}</span><h1>Homie</h1>`, mount: homiePage },
  appointmentsApp,
  vacationApp,   // opened from the Vacation tile in Scenes (tiles.js vacationScene), not a home tile
];
