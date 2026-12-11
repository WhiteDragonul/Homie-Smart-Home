// Full-screen room (opened by the zoom from the 3D house, zoom.js): the room picture fills the screen with
// its live lights / curtains / device layers (apps.js paintHero + FULL), see-through controls on the right, Back top left.
import { setHTML } from "./core.js";
import { FULL, HERO_HTML, paintHero } from "./apps.js";
import { roomControls } from "./home.js";
import { ICON } from "./tiles.js";
import { t } from "./i18n.js";

export const hasFull = (id) => !!FULL[id];

// #rv lives inside #app (so the zoom overlay sits under it). The controls use the Rooms tiles, styled under #pages.
export function renderRoomView(s, id) {
  let rv = document.getElementById("rv");
  if (!rv) {
    document.getElementById("app").insertAdjacentHTML("beforeend",
      `<section id="rv" hidden><div class="rooms-hero rv-hero">${HERO_HTML}</div>
        <button id="rv-back" class="round" title="${t("Back")}">${ICON.back}</button><div id="pages" class="rv-ctl"></div></section>`);
    rv = document.getElementById("rv");
  }
  rv.hidden = false;
  paintHero(rv.querySelector(".rv-hero"), id, s, FULL);
  setHTML(rv.querySelector(".rv-ctl"), `<div class="h-tiles">${roomControls(s, id)}</div>`);
  return rv.querySelector(".rv-hero");
}

export function hideRoomView() {
  const rv = document.getElementById("rv");
  if (rv) { rv.hidden = true; rv.querySelector(".rv-hero").dataset.room = ""; }
}
