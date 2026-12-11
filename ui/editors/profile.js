// Household profile for the simulated 112 message (profile.set): one field at a time.
import { keyboard } from "./kbd.js";
import { t } from "../i18n.js";
import { esc } from "../cards/util.js";

const FIELDS = [["address", "Address"], ["person", "Person"], ["birth_year", "Birth year"], ["medical", "Medical info"],
  ["caregiver", "Caregiver"], ["caregiver_phone", "Caregiver phone"]];

export function open({ getState, send }) {
  const el = document.createElement("div");
  el.id = "editor";
  const p = getState().profile || {};
  el.innerHTML = `<div class="big">${t("Profile for 112")}</div>
    ${FIELDS.map(([k, label]) => `<button class="off" data-k="${k}">${esc(t(label))}: ${esc(p[k] || "-")}</button>`).join("<br>")}
    <div><button class="off" data-k="close">${t("Close")}</button></div>`;
  el.onclick = (ev) => {
    const b = ev.target.closest("[data-k]");
    if (!b) return;
    el.remove();
    if (b.dataset.k === "close") return;
    const [k, label] = FIELDS.find((f) => f[0] === b.dataset.k);
    keyboard({ title: t(label), value: p[k] || "", onSubmit: async (v) => {
      const r = await send("profile.set", { [k]: v });
      return r.ok ? null : r.err;
    } });
  };
  document.body.append(el);
}
