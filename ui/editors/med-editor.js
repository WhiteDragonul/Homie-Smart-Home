// Full-screen medication editor: list + delete, add with presets and an on-screen keyboard (no physical keyboard on the kiosk).
import { esc } from "../cards/util.js";
import { t, lang } from "../i18n.js";

const NAMES = ["Blood pressure", "Diabetes", "Heart", "Cholesterol", "Thyroid", "Vitamins", "Pain", "Sleep"];
const NOTES = ["1 pill", "2 pills", "after meals", "before meals", "with water"];
const EXTRA = { ro: "ĂÂÎȘȚ-", es: "ÁÉÍÓÚÑ-", fr: "ÉÈÊÀÇÔ-", de: "ÄÖÜß-", en: "-" };
const KEYS = () => ["1234567890", "QWERTYUIOP", "ASDFGHJKL", "ZXCVBNM", EXTRA[lang()] || "-"];
const DAYS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];  // 0 = Monday, like the hub; shown through t()
const DAY_SHORT = (days) => days.length === 7 ? t("daily") : days.map((d) => t(DAYS[d])).join(" ");

const shift = (tm, min) => {
  const m = ((+tm.slice(0, 2) * 60 + +tm.slice(3) + min) % 1440 + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};

export function open({ getState, send }) {
  const el = document.createElement("div");
  el.id = "editor";
  el.className = "md";
  let view = "list", msg = "";
  let f;  // form being edited
  const reset = () => { f = { name: "", note: "", times: [], pick: "08:00", days: [0, 1, 2, 3, 4, 5, 6], critical: false, field: "name" }; };
  reset();

  const listView = () => {
    const items = getState().medication.items;
    return `<div class="md-wrap"><div class="md-head"><img src="img/icons/pill.webp" alt=""><b>${t("Medications")}</b></div>
      ${items.map((m) => `<div class="row md-card"><span><b>${esc(m.name)}</b><br><span class="md-time">${esc(m.times.join(", "))}</span> &middot; ${DAY_SHORT(m.days)}
        ${m.critical ? ` &middot; <span class="bad">${t("critical")}</span>` : ""}${m.note ? `<br><span class="muted">${esc(m.note)}</span>` : ""}</span>
        <button class="danger sm" data-a="del" data-id="${m.id}">${t("Delete")}</button></div>`).join("") || `<div class="md-card muted">${t("No medication.")}</div>`}
      <div class="md-bar"><button data-a="new">+ ${t("Add medication")}</button><button class="off" data-a="close">${t("Close")}</button></div></div>`;
  };

  const field = (key, label) => `<div class="field ${f.field === key ? "on" : ""}" data-a="field" data-k="${key}">
      <span class="muted">${t(label)}</span> ${esc(f[key]) || "&nbsp;"}</div>`;

  const addView = () => `<div class="md-wrap"><div class="md-head"><img src="img/icons/pill.webp" alt=""><b>${t("Add medication")}</b></div>
    <div class="cols"><div class="md-card">
      ${field("name", "Name")}
      <div class="md-chips">${NAMES.map((n) => `<button class="off sm" data-a="name" data-v="${t(n)}">${t(n)}</button>`).join("")}</div>
      ${field("note", "Note")}
      <div class="md-chips">${NOTES.map((n) => `<button class="off sm" data-a="note" data-v="${t(n)}">${t(n)}</button>`).join("")}</div>
      <div class="kbd">${KEYS().map((r) => `<div>${[...r].map((k) => `<button class="off" data-a="key" data-v="${k}">${k}</button>`).join("")}</div>`).join("")}
        <div><button class="off space" data-a="key" data-v=" ">${t("space")}</button><button class="off" data-a="back">&#9003;</button></div></div>
    </div><div class="md-card">
      <div class="md-lbl">${t("Times")}</div>
      <div class="md-chips">${f.times.map((tm) => `<button class="sm" data-a="untime" data-v="${tm}">${tm} &times;</button>`).join("") || `<span class="muted">${t("no time")}</span>`}</div>
      <div class="md-chips md-pick"><button class="off sm" data-a="pick" data-v="-15">&minus;</button><b>${f.pick}</b>
        <button class="off sm" data-a="pick" data-v="15">+</button><button class="sm" data-a="addtime">${t("Add time")}</button></div>
      <div class="md-lbl">${t("Days")}</div>
      <div class="md-chips">${DAYS.map((d, i) => `<button class="sm ${f.days.includes(i) ? "" : "off"}" data-a="day" data-v="${i}">${t(d)}</button>`).join("")}</div>
      <button class="${f.critical ? "danger" : "off"}" data-a="crit">${t("Critical")}: ${f.critical ? t("YES (112)") : t("NO")}</button>
      <div class="muted">${t(f.critical ? "Missed: caregiver + simulated 112" : "Missed: caregiver only")}</div>
      <div class="bad">${esc(msg)}</div>
      <div class="md-bar"><button data-a="save">${t("Save")}</button><button class="off" data-a="cancel">${t("Cancel")}</button></div>
    </div></div></div>`;

  const draw = () => { el.innerHTML = view === "list" ? listView() : addView(); };
  const later = () => setTimeout(draw, 300);  // the new state arrives over the WebSocket right after the reply
  const ERR = { bad_name: "Pick or type a name", bad_times: "Add at least one time", bad_days: "Pick at least one day",
    bad_note: "The note is too long", too_many: "Too many medications" };

  el.onclick = async (ev) => {
    const b = ev.target.closest("[data-a]");
    if (!b) return;
    const a = b.dataset.a, v = b.dataset.v;
    msg = "";
    if (a === "close") return el.remove();
    if (a === "new") { reset(); view = "add"; }
    else if (a === "cancel") view = "list";
    else if (a === "del") { await send("med.remove", { id: +b.dataset.id }); return later(); }
    else if (a === "field") f.field = b.dataset.k;
    else if (a === "name") { f.name = v; f.field = "note"; }
    else if (a === "note") f.note = (f.note ? f.note + ", " : "") + v;
    else if (a === "key" && f[f.field].length < (f.field === "name" ? 40 : 60)) f[f.field] += v;
    else if (a === "back") f[f.field] = f[f.field].slice(0, -1);
    else if (a === "pick") f.pick = shift(f.pick, +v);
    else if (a === "addtime" && !f.times.includes(f.pick) && f.times.length < 6) f.times = [...f.times, f.pick].sort();
    else if (a === "untime") f.times = f.times.filter((t) => t !== v);
    else if (a === "day") f.days = f.days.includes(+v) ? f.days.filter((d) => d !== +v) : [...f.days, +v].sort();
    else if (a === "crit") f.critical = !f.critical;
    else if (a === "save") {
      const r = await send("med.add", { name: f.name, note: f.note, times: f.times, days: f.days, critical: f.critical });
      if (r.ok) { view = "list"; return later(); }
      msg = ERR[r.err] ? t(ERR[r.err]) : t("Error: {e}", { e: r.err });
    }
    draw();
  };
  draw();
  document.body.append(el);
}
