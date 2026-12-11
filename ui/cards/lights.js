// Lights: on/off, brightness, colour per room (light.set).
import { btn, esc } from "./util.js";
import { t, tn } from "../i18n.js";

export default {
  title: "Lights",
  render: (s) => Object.entries(s.lights || {}).map(([r, p]) => {
    const on = s.sim.lights[r];
    return `<div class="row"><b style="color:${esc(p.color)}">&#9679;</b> <span>${esc(tn(r))}</span>
      ${btn(on ? t("Off") : t("On"), "light.set", { room: r, on: !on }, on ? "off sm" : "sm")}
      ${btn("&minus;", "light.set", { room: r, brightness: Math.max(1, p.brightness - 20) }, "off sm")}<b>${p.brightness}%</b>
      ${btn("+", "light.set", { room: r, brightness: Math.min(100, p.brightness + 20) }, "off sm")}</div>`;
  }).join(""),
};
