// Scenes: run, create (scene-new editor), delete own ones; Morning by itself (time / first motion);
// the adaptive proposal "you usually wake up at 7:10".
import { btn, esc } from "./util.js";
import { t, tn } from "../i18n.js";

const shift = (hhmm, min) => {
  const [h, m] = (hhmm || "07:00").split(":").map(Number);
  const x = ((h * 60 + m + min) % 1440 + 1440) % 1440;
  return `${String(Math.floor(x / 60)).padStart(2, "0")}:${String(x % 60).padStart(2, "0")}`;
};
export default {
  title: "Scenes",
  render: (s) => {
    const sc = s.scenes, a = sc.auto || {}, sug = (s.adaptive || {}).suggestion;
    return `${sug ? `<div class="row"><b>${t("You usually wake up at {t}. Start Morning at {s}?", { t: esc(sug.usual), s: esc(sug.time) })}</b>
        ${btn(t("Yes"), "adaptive.accept", {}, "ok sm")}${btn(t("No"), "adaptive.dismiss", {}, "off sm")}</div>` : ""}
      <div>${sc.list.map((x) => btn(esc(tn(x.id, x.name)), "scene.run", { id: x.id }, sc.active === x.id ? "ok sm" : "sm") +
        (x.custom ? btn("&times;", "scene.delete", { id: x.id }, "off sm") : "")).join("")}
        <button class="off sm" data-ui="scene-new">+ ${t("New scene")}</button></div>
      <div class="row"><span>${t("Morning by itself at")}</span><b>${esc(a.morning_time || t("off"))}</b>
        ${btn("&minus;", "scene.auto", { morning_time: shift(a.morning_time, -15) }, "off sm")}
        ${btn("+", "scene.auto", { morning_time: shift(a.morning_time, 15) }, "off sm")}
        ${a.morning_time ? btn(t("Off"), "scene.auto", { morning_time: null }, "off sm") : ""}</div>
      <div class="row"><span>${t("Morning at the first motion (5-11)")}</span>
        ${btn(a.on_first_motion ? t("YES") : t("NO"), "scene.auto", { on_first_motion: !a.on_first_motion }, a.on_first_motion ? "ok sm" : "off sm")}</div>`;
  },
};
