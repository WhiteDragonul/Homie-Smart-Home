// Alarm + pet mode.
import { btn, ago } from "./util.js";
import { t } from "../i18n.js";
export default {
  title: "Alarma",
  render: (s) => `
    <div class="big">${t(s.alarm.armed ? "Armed" : "Disarmed")}</div>
    ${btn(t(s.alarm.armed ? "Disarm" : "Arm"), "alarm.set", { armed: !s.alarm.armed }, s.alarm.armed ? "danger" : "")}
    ${btn(`${t("Pet mode")}: ${t(s.alarm.pet_mode ? "YES" : "NO")}`, "alarm.set", { pet_mode: !s.alarm.pet_mode }, s.alarm.pet_mode ? "" : "off")}
    <div class="muted">${t("Last motion")}: ${ago(s.motion.last)}</div>`,
};
