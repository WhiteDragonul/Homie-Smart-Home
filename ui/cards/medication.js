// Medication, made for older people and shaky hands: one big "now" card with a big "Took it" button,
// today's doses as large rows (time, name, clear status), the last 7 days as big dots, and the editor button.
import { btn, esc } from "./util.js";
import { t, locale, addTexts } from "../i18n.js";

const MARK = { taken: "&#10003;", missed: "&#10007;", due: "!", upcoming: "" };
const STATUS = { taken: "Taken", missed: "Missed", due: "Now", upcoming: "Later" };

function now(m) {
  const d = m.due[0];
  if (d) {
    const more = m.due.length > 1 ? `<span class="pl-more">${t("and {n} more", { n: m.due.length - 1 })}</span>` : "";
    return `<div class="pl-now${d.missed ? " late" : ""}">
      <img src="img/icons/pill.webp" alt="">
      <div class="pl-now-t"><span class="pl-when">${d.missed ? t("Late") + " &middot; " : t("Now") + " &middot; "}${esc(d.time)}</span>
        <b>${esc(d.name)}</b>${d.note ? `<span class="pl-note">${esc(d.note)}</span>` : ""}${more}</div>
      ${btn(`&#10003; ${t("Took it")}`, "med.taken", { med_id: d.med_id, time: d.time }, "pl-took")}</div>`;
  }
  const next = m.today.find((x) => x.status === "upcoming");
  if (next) return `<div class="pl-now calm"><img src="img/icons/pill.webp" alt="">
      <div class="pl-now-t"><span class="pl-when">${t("Next pill")}</span><b>${esc(next.name)}</b>
      <span class="pl-big">${esc(next.time)}</span></div></div>`;
  const done = m.today.length > 0;
  return `<div class="pl-now ${done ? "ok" : "calm"}"><span class="pl-check">${done ? "&#10003;" : ""}</span>
      <div class="pl-now-t"><b>${t(done ? "All taken today" : m.items.length ? "Nothing to take today" : "No medication added")}</b></div></div>`;
}

export default {
  title: "Medicamente",
  render: (s) => {
    const m = s.medication;
    const rows = m.today.map((d) => `<div class="pl-row ${d.status}"><span class="pl-t">${esc(d.time)}</span>
      <span class="pl-n">${esc(d.name)}</span><span class="pl-s"><i>${MARK[d.status] || ""}</i>${t(STATUS[d.status] || "")}</span></div>`).join("");
    const week = m.week.map((w) => {
      const cls = w.missed ? "missed" : w.taken ? "taken" : "none";
      const day = new Date(w.day + "T12:00").toLocaleDateString(locale(), { weekday: "short" });
      return `<span class="pl-day ${cls}"><i>${w.missed ? "&#10007;" : w.taken ? "&#10003;" : ""}</i>${esc(day)}</span>`;
    }).join("");
    return `<div class="pl">${now(m)}
      ${rows ? `<h3 class="pl-h">${t("Today")}</h3><div class="pl-list">${rows}</div>` : ""}
      ${week ? `<h3 class="pl-h">${t("Last 7 days")}</h3><div class="pl-week">${week}</div>` : ""}
      <button class="pl-manage" data-ui="med-editor">${t("Manage")}</button></div>`;
  },
};

addTexts({
  ro: { "Now": "Acum", "Late": "Întârziată", "Later": "Mai târziu", "Taken": "Luată", "Missed": "Uitată", "Next pill": "Următoarea pastilă",
    "All taken today": "Ai luat toate pastilele de azi", "and {n} more": "și încă {n}", "Last 7 days": "Ultimele 7 zile" },
});
