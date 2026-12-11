// Away mode: "leaving now, back at 20:00". Stopping: the app or a valid card.
import { btn, esc } from "./util.js";
import { t } from "../i18n.js";

const at = (h) => { const d = new Date(Date.now() + h * 3600e3); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
export default {
  title: "Away",
  render: (s) => {
    const a = s.away;
    if (a.active) return `<div class="big">${t("Away until {t}", { t: esc(a.until) })}</div>
      <div class="muted">${t("Intrusions")}: ${a.intrusions} &middot; ${t("pet comfort")} ${a.pet_min}-${a.pet_max}&deg;</div>
      ${btn(t("I'm back"), "away.stop", {}, "off")}`;
    return `<div>${t("Leaving now, back at")}:</div>
      ${[1, 2, 4, 8].map((h) => btn(`+${h}h (${at(h)})`, "away.start", { until: at(h) }, "sm")).join("")}
      ${btn("20:00", "away.start", { until: "20:00" }, "sm")}
      <div class="row"><span>${t("Pet comfort")}</span>
        ${btn("&minus;", "away.config", { pet_min: a.pet_min - 1 }, "off sm")}<b>${a.pet_min}&deg;</b>${btn("+", "away.config", { pet_min: a.pet_min + 1 }, "off sm")}
        &ndash; ${btn("&minus;", "away.config", { pet_max: a.pet_max - 1 }, "off sm")}<b>${a.pet_max}&deg;</b>${btn("+", "away.config", { pet_max: a.pet_max + 1 }, "off sm")}</div>`;
  },
};
