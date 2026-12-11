// Rules "if... then...": list, on/off, delete, new rule from a sentence (confirm first).
import { btn, esc } from "./util.js";
import { t, th, tn } from "../i18n.js";

const WHEN = { motion: "motion", gas: "gas", temp_above: "temperature above", temp_below: "temperature below",
  humidity_above: "humidity above", door_unlocked: "door unlocked", door_locked: "door locked", rfid_denied: "unknown card",
  rfid_granted: "valid card", time: "at", doorbell: "doorbell", intrusion: "intrusion while away" };
export const describe = (r) => `${t("If")} ${t(WHEN[r.when.type] || r.when.type)}${r.when.room ? " (" + esc(tn(r.when.room)) + ")" : ""}${r.when.value !== undefined ? " " + esc(r.when.value) : ""}` +
  `${r.cond.from ? ` (${esc(r.cond.from)}-${esc(r.cond.to)})` : ""}${r.cond.mode && r.cond.mode !== "any" ? ` [${t(r.cond.mode)}]` : ""}` +
  ` &rarr; ${r.then.map((a) => esc(th(a.label))).join(", ")}`;

export default {
  title: "Rules (if... then...)",
  render: (s) => {
    const R = s.rules, p = R.proposal;
    return `${p ? `<div class="sheet"><b>${t("Proposed rule")}:</b> ${describe(p)}<br>
        ${btn(t("Save"), "rule.save", p, "ok sm")}${btn(t("Cancel"), "rule.dismiss", {}, "off sm")}</div>` : ""}
      <button class="sm" data-ui="rule-text">+ ${t("Rule from a sentence")}</button>
      ${R.list.map((r) => `<div class="row"><span><b>${esc(th(r.name))}</b><br><small class="muted">${describe(r)}</small></span>
        ${btn(r.enabled ? t("On") : t("Off"), "rule.toggle", { id: r.id }, r.enabled ? "ok sm" : "off sm")}
        ${btn("&times;", "rule.delete", { id: r.id }, "off sm")}</div>`).join("")}`;
  },
};
