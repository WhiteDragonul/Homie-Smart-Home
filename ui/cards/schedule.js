// Per-person sleep schedule + check-in time + idle threshold (inactivity.config).
import { btn, esc } from "./util.js";
import { t } from "../i18n.js";

const shift = (t, min) => {
  const m = (((+t.slice(0, 2)) * 60 + (+t.slice(3)) + min) % 1440 + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};
// one row: label, value, [-] [+]; times move in 30 min steps
const row = (label, key, value, step) => `<div class="row"><span>${t(label)}</span><b>${esc(value)}</b>
  ${btn("&minus;", "inactivity.config", { [key]: step ? shift(value, -step) : value - 1 }, "off sm")}
  ${btn("+", "inactivity.config", { [key]: step ? shift(value, step) : value + 1 }, "off sm")}</div>`;

export default {
  title: "Sleep hours (wellbeing)",
  render: (s) => {
    const i = s.inactivity;
    return row("Sleeps from", "sleep_start", i.sleep_start, 30) +
      row("Wakes up at", "sleep_end", i.sleep_end, 30) +
      row("Caregiver after (hours still)", "hours", i.hours, 0) +
      btn(`${t("Monitoring")}: ${t(i.enabled ? "YES" : "NO")}`, "inactivity.config", { enabled: !i.enabled }, i.enabled ? "" : "off") +
      btn(`${t("Demo mode")}: ${t(i.demo ? "YES" : "NO")}`, "inactivity.config", { demo: !i.demo }, i.demo ? "" : "off");
  },
};
