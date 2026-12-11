// Wellbeing (elderly person alone): passive, no button to press. Status + what the house saw today.
import { btn, esc } from "./util.js";
import { t, th } from "../i18n.js";

export default {
  title: "Wellbeing",
  render: (s) => {
    const i = s.inactivity, d = i.today || {};
    const status = !i.enabled ? t("Monitoring off")
      : i.stage ? `${t("Caregiver notified")}: ${esc(th(i.text))} (${t("112 in {n} s", { n: esc(i.remaining_s) })})`
      : i.sleeping ? `${t("Sleeping")} (${esc(i.sleep_start)}&ndash;${esc(i.sleep_end)})`
      : i.status === "watch" ? (i.notes || []).filter((n) => n.level === "warning").map((n) => esc(th(n.text))).join(" ")
      : t("A normal day");
    return `<div>${status}</div>
      <div class="muted">${t("Up since")} ${esc(d.wake || "-")} (${t("usually")} ${esc(d.usual_wake || i.sleep_end)}) &middot; ${t("active")} ${esc(d.active_min ?? 0)} min &middot; ${t("kitchen")} ${esc(d.kitchen ?? 0)}</div>
      ${i.stage ? btn(t("Caregiver: I'm handling it"), "inactivity.ok", {}, "ok") : ""}`;
  },
};
