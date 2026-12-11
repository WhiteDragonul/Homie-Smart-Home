// HomePod-style UI: home grid (homepod.js), apps that grow out of their tile, safety overlays (core.js).
// Cards live in cards/*.js and only export { title, render(state) -> html }. Page apps (rooms, care, ...) are in apps.js.
import { send, setHTML, renderOverlays, renderEmergency, handleButton, initA11y, connect } from "./core.js";
import { appHead, ICON } from "./tiles.js";
import { renderHome, cardById, handleClick, setEditing } from "./homepod.js";
import { detail } from "./home.js";
import { setLang, lang } from "./i18n.js";
import { renderDeck, openDeck, closeDeck, initDeck } from "./deck.js";
import { watchVoice, isKiosk } from "./voice.js";
import { ZOOM, roomAt, zoomIn, zoomOut, zooming, preload } from "./zoom.js";
const ROOMS_Z = ZOOM.rooms;
import { fullImages } from "./apps.js";
import { hasFull, renderRoomView, hideRoomView } from "./roomview.js";
import { initIdle, idleUpdate, idleEdit } from "./idle.js";
import { appClick, setRerender } from "./hpapps.js";
import { settingsClick } from "./settings.js";
import { barIn, barOut } from "./appbar.js";
import { a11yUpdate } from "./a11y.js";
import { authGate } from "./auth.js";
// Phones always get the big simple phone screen (phone.html); here they only open one room (?room=living)
// or one app (?app=Medicamente) tapped there, full screen, and go back to phone.html when it closes.
const PHONE = /iPhone|Android/.test(navigator.userAgent);
const ASK = new URLSearchParams(location.search);
if (PHONE && !ASK.get("room") && !ASK.get("app")) location.replace("phone.html");
import "./dragscroll.js";
import "./osk.js";   // on-screen keyboard on the Pi
import "./touchfx.js";   // ring where the finger touches, trail while dragging
import "./reader.js";    // screen reader for blind people (Settings > Accessibility)
import { apptWatch } from "./appointments.js";
import { vacationWatch } from "./vacation.js";

const $ = (s) => document.querySelector(s);
let state = null, sheet = null;   // sheet: tile controls of the Rooms app (brightness, curtains, thermostat)

function render() {
  if (!state) return;
  renderOverlays(state);
  renderHome(state);
  renderApp(state);
  renderDeck(state);
  watchVoice(state);
  const sh = $("#sheet");
  if (sheet) { sh.classList.remove("closing"); sh.hidden = false; setHTML(sh.firstElementChild, detail(state, sheet.kind, sheet.room)); }
  else if (!sh.hidden && !sh.classList.contains("closing")) {   // slides down, then hides
    sh.classList.add("closing");
    setTimeout(() => { if (!sheet) sh.hidden = true; sh.classList.remove("closing"); }, 260);
  }
}

// Home grid lives in homepod.js; here only the open app is kept in sync with the state.
function renderApp(s) {
  if (!open) return;
  if (open.full) return renderRoomView(s, open.room);
  if (!cardById(open.card.title)) return closeApp(true);
  const c = open.card, app = $("#app"), cls = c.appClass?.(s) || "";
  if (app.dataset.view !== c.title) app.dataset.view = c.title;   // per-app look (Climate: dark colour field)
  if (app.className !== cls) app.className = cls;
  setHTML($("#app-head"), c.head ? c.head(s) : appHead(c, s));
  if (c.mount) c.mount(s, $("#app-body"));
  else setHTML($("#app-body"), c.bare ? c.render(s) : `<div class="sheet">${c.render(s)}</div>`);
  // a finished scene goes back home by itself after a moment
  if (c.done?.(s)) { if (!open.autoT) open.autoT = setTimeout(closeApp, 2600); }
  else if (open.autoT) { clearTimeout(open.autoT); open.autoT = null; }
}

function resetBody() {
  const b = $("#app-body");
  b._html = null; b.dataset.ids = ""; b.replaceChildren(); b.scrollTop = 0;
  $("#app-head")._html = null;
}

// Tile -> app: the app grows out of the tile (clip-path from the tile rect to full screen) and shrinks back into it.
const EASE = "cubic-bezier(.32,.72,0,1)";
let open = null;  // { card, tile, rect }
// Pi touchscreen: lighter drawing for the Pi 4 GPU (see body.lite in style.css), apps open with a plain fade.
if (isKiosk()) document.body.classList.add("lite");
const calm = () => document.body.classList.contains("a11y") || document.body.classList.contains("calm") || document.body.classList.contains("lite") || matchMedia("(prefers-reduced-motion: reduce)").matches;
const clipOf = (r) => `inset(${r.top}px ${innerWidth - r.right}px ${innerHeight - r.bottom}px ${r.left}px round 28px)`;
const FULL = "inset(0px 0px 0px 0px round 0px)";
const shrink = (r) => `translate(${r.left}px, ${r.top}px) scale(${r.width / innerWidth})`;

function openApp(id, el) {
  const card = cardById(id);
  if (!card) return;
  if (open) return switchApp(card);
  const rect = el.getBoundingClientRect();
  open = { card, tile: el, rect };
  el.classList.add("launching");
  resetBody();
  renderApp(state);
  $("#app").hidden = false;
  document.body.classList.add("app-open");
  barIn(calm());
  if (calm()) return $("#app").animate([{ opacity: 0 }, { opacity: 1 }], 200);
  $("#app").classList.add("entering");
  setTimeout(() => $("#app").classList.remove("entering"), 800);
  $("#app").animate([{ clipPath: clipOf(rect) }, { clipPath: FULL }], { duration: 560, easing: EASE });
  $("#app-content").animate([{ transform: shrink(rect), opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 560, easing: EASE });
}

// From inside an app (a status link, a scene): swap the content, no animation.
function switchApp(card) {
  clearTimeout(open.autoT);
  open.autoT = null;
  open.card = card;
  sheet = null;
  resetBody();
  render();
}

// Tap on a room in the 3D house: zoom into that room's full-screen picture (zoom.js + roomview.js).
function openRoom(id, el) {
  if (!hasFull(id) || open || zooming()) return;
  zoomIn(el.querySelector(".hw-stack"), id, fullImages(id), () => {
    open = { card: { title: id }, tile: el, rect: el.getBoundingClientRect(), room: id, full: true };
    resetBody();
    $("#app-content").hidden = true;
    $("#app").hidden = false;
    document.body.classList.add("app-open", "zoomed");
    return renderRoomView(state, id);
  });
}

function closeApp(now) {
  if (PHONE && (startRoom || startApp)) return location.replace("phone.html");   // back to the phone screen it came from
  if (!open || open.closing || zooming()) return;
  if (open.room && now !== true) {
    open.closing = true;
    sheet = null;
    $("#sheet").hidden = true;
    const o = open;
    // the room shown now (the user may have swiped to another one inside the app)
    const id = o.full ? o.room : $("#app-body .rooms-hero")?.dataset.room || o.room;
    // the widget HTML is rebuilt every minute: take the house that is on screen now, not the one tapped
    return zoomOut($("#home .hw-stack"), id in ROOMS_Z ? id : o.room, () => {
      document.body.classList.remove("app-open", "zoomed");
      $("#app").hidden = true;
      hideRoomView();
      $("#app-content").hidden = false;
      open = null;
    }, o.full ? $("#rv .rv-hero") : null);
  }
  if (open.room) $("#home").style.opacity = "";
  if (open.full) { hideRoomView(); $("#app-content").hidden = false; }
  open.closing = true;
  clearTimeout(open.autoT);
  sheet = null;
  $("#sheet").hidden = true;
  document.body.classList.remove("app-open", "zoomed");
  const tile = open.tile;
  const done = () => {
    const app = $("#app");
    app.hidden = true; delete app.dataset.view; app.className = ""; app.removeAttribute("style");
    app.getAnimations().forEach((a) => a.cancel());
    tile.classList.remove("launching");
    if (now !== true && !calm()) { tile.classList.add("landed"); setTimeout(() => tile.classList.remove("landed"), 520); }   // the tile catches it
    open = null;
  };
  if (now === true || calm()) return done();
  barOut();
  if (open.dragged) return flyHome(done);
  const { rect } = open;
  $("#app").animate([{ clipPath: FULL }, { clipPath: clipOf(rect) }], { duration: 460, easing: EASE }).onfinish = done;
  $("#app-content").animate([{ transform: "none", opacity: 1 }, { transform: shrink(rect), opacity: 0 }], { duration: 460, easing: EASE, fill: "forwards" })
    .onfinish = (e) => e.target.cancel();
}

setHTML($("#app-close"), ICON.back);
$("#app-close").onclick = closeApp;
document.addEventListener("click", (e) => { if (e.target.closest("#rv-back")) closeApp(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape") { closeDeck(); if (sheet) { sheet = null; return render(); } closeApp(); setEditing(false); } });
// Home bar: tap it, or swipe up from it like on a phone. The app shrinks under the finger and the home comes forward;
// let go high enough (or fast) and it flies into its tile, otherwise it springs back.
let drag = null;
const H = () => innerHeight, W = () => innerWidth;
function dragTo(dx, dy) {
  const p = Math.max(0, dy) / (H() * 0.55), s = 1 - 0.42 * Math.min(1, p) - 0.06 * Math.max(0, p - 1);
  const app = $("#app"), home = $("#home");
  app.style.transformOrigin = "50% 100%";
  app.style.transform = `translate(${dx * 0.4}px, ${-Math.max(0, dy) * 0.5}px) scale(${s})`;
  app.style.borderRadius = `${Math.min(36, 8 + p * 60)}px`;
  app.style.overflow = "hidden";
  home.style.transform = `scale(${0.92 + 0.08 * Math.min(1, p * 1.4)})`;
  home.style.opacity = String(0.55 + 0.45 * Math.min(1, p * 1.4));
}
// From wherever the drag left the app to the tile it came from.
function flyHome(done) {
  const app = $("#app"), r0 = app.getBoundingClientRect(), r = open.rect;
  app.style.transform = "none"; app.style.transformOrigin = "0 0";
  const from = `translate(${r0.left}px, ${r0.top}px) scale(${r0.width / W()}, ${r0.height / H()})`;
  const to = `translate(${r.left}px, ${r.top}px) scale(${r.width / W()}, ${r.height / H()})`;
  app.animate([{ transform: from, opacity: 1 }, { transform: to, opacity: 0.2 }], { duration: 420, easing: EASE, fill: "forwards" }).onfinish = done;
  $("#app-content").animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, fill: "forwards" }).onfinish = (e) => setTimeout(() => e.target.cancel(), 300);
  $("#home").removeAttribute("style");
  document.body.classList.remove("app-drag");
}
$("#app .home-bar").addEventListener("pointerdown", (e) => {
  if (!open || open.closing) return;
  e.currentTarget.setPointerCapture(e.pointerId);
  drag = { x: e.clientX, y: e.clientY, pts: [[e.clientY, e.timeStamp]] };
  if (!calm()) document.body.classList.add("app-drag");
});
$("#app .home-bar").addEventListener("pointermove", (e) => {
  if (!drag || calm()) return;
  drag.pts.push([e.clientY, e.timeStamp]);
  if (drag.pts.length > 6) drag.pts.shift();
  dragTo(e.clientX - drag.x, drag.y - e.clientY);
});
$("#app .home-bar").addEventListener("pointerup", (e) => {
  if (!drag) return;
  const dy = drag.y - e.clientY, [y0, t0] = drag.pts[0], v = (y0 - e.clientY) / Math.max(1, e.timeStamp - t0);   // px/ms, up > 0
  drag = null;
  if (dy < 12 || calm() || dy > H() * 0.18 || v > 0.5) { if (dy >= 12) open.dragged = true; document.body.classList.remove("app-drag"); return closeApp(); }
  // not far enough: back to full screen
  const app = $("#app"), cur = app.style.transform;
  app.animate([{ transform: cur }, { transform: "none" }], { duration: 420, easing: "cubic-bezier(.2,1.3,.4,1)" });
  app.removeAttribute("style");
  $("#home").removeAttribute("style");
  document.body.classList.remove("app-drag");
});

// Links inside the soft pages (data-go) open the matching app.
const GO = { homie: "Homie", care: "Grija", pets: "Animale", security: "Siguranta", camera: "Camera", energy: "Consum", settings: "Mai mult", vacation: "Vacanta" };

document.addEventListener("click", async (ev) => {
  if (handleClick(ev)) return;
  const sc = ev.target.closest("[data-scene]");
  if (sc) { send("scene.run", { id: sc.dataset.scene }); return openApp(`scene:${sc.dataset.scene}`, sc); }
  const t = ev.target.closest("#tiles .tile[data-id]");
  if (t) return openApp(t.dataset.id, t);
  if (ev.target.closest("[data-deck]")) return openDeck();   // the gear sits on the house: before the room zoom
  const g = ev.target.closest("[data-go]");   // the Vacation tile sits in Scenes
  if (g && GO[g.dataset.go]) return openApp(GO[g.dataset.go], g);
  const hw = ev.target.closest(".hw");
  if (hw && !document.body.classList.contains("editing")) {
    const id = roomAt(hw.querySelector(".hw-stack"), ev.clientX, ev.clientY);
    if (id) return openRoom(id, hw);
  }
  const dt = ev.target.closest("[data-detail]");
  if (dt) { sheet = { kind: dt.dataset.detail, room: dt.dataset.room }; return render(); }
  if (ev.target.closest("[data-sheet-close]") || ev.target.id === "sheet") { sheet = null; return render(); }
  if (appClick(ev) || settingsClick(ev)) return render();
  const l = ev.target.closest("[data-lang]");
  if (l) { setLang(l.dataset.lang); send("lang.set", { lang: l.dataset.lang }); return render(); }
  if (ev.target.closest("[data-a11y]")) {
    document.body.classList.toggle("a11y");
    try { localStorage.setItem("a11y", document.body.classList.contains("a11y") ? "1" : ""); } catch {}
    return render();
  }
  if (ev.target.closest("[data-edit]")) { closeApp(true); return setEditing(true); }
  if (ev.target.closest("[data-idle-edit]")) { closeApp(true); return idleEdit(); }
  handleButton(ev, () => state);
});

await authGate();   // login / register / cards first (auth.js); nothing below runs before
setRerender(() => renderApp(state));
initA11y(null);
initDeck();
preload(["img/house-off.webp", ...Object.keys(ROOMS_Z).flatMap(fullImages)]);
initIdle($("#lock"));   // before the lock and the safety screens, so those always stay on top of the idle clock
connect((s) => { if (s.lang !== lang()) setLang(s.lang); state = s; apptWatch(s); vacationWatch(s); render(); idleUpdate(s); a11yUpdate(s); });
// The phone screen opens a room it was tapped on: /?room=living
const startRoom = ASK.get("room"), startApp = ASK.get("app");
if (PHONE && (startRoom || startApp)) document.body.classList.add("phone-room");   // the room or app only: the big home stays hidden behind it
if (startRoom) setTimeout(function go() { const hw = $(".hw"); hw && state ? openRoom(startRoom, hw) : setTimeout(go, 200); }, 300);
if (startApp) setTimeout(function go() { state && cardById(startApp) ? openApp(startApp, document.body) : setTimeout(go, 200); }, 300);

setInterval(() => {
  renderEmergency(state || {});
  if (state) { renderHome(state); renderApp(state); renderDeck(state); }  // clock widget ticks, "x min ago" texts stay fresh
}, 1000);
