// "Programari" app: appointments (doctor, analyses, visits) with a reminder the day before at 18:00 and
// 1 hour before (hub hub/homie). Left: add one; right: what is coming, soonest first.
// The form keeps its own DOM (mount), so a state update never wipes what is being typed.
// On the kiosk a new appointment reminder is also read aloud (unless "Read alerts aloud" already does it).
import { esc } from "./cards/util.js";
import { ICON } from "./tiles.js";
import { t, lang, locale, addTexts, TITLE_EN } from "./i18n.js";
import { send, setHTML, toast } from "./core.js";
import { speak, isKiosk } from "./voice.js";
import { ui } from "./a11y.js";

const REPEAT = [["", "Once"], ["weekly", "Every week"], ["monthly", "Every month"]];
let repeat = "", armed = null;   // armed: id of the appointment whose delete button asks "Delete?"
const pad = (n) => String(n).padStart(2, "0");
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const when = (at) => new Date(`${at}:00`);   // "YYYY-MM-DDTHH:MM", local time

export function dayLabel(d, now = new Date()) {
  const days = Math.round((new Date(d).setHours(0, 0, 0, 0) - new Date(now).setHours(0, 0, 0, 0)) / 864e5);
  if (days === 0) return t("Today");
  if (days === 1) return t("Tomorrow");
  return d.toLocaleDateString(locale(), { weekday: "long", day: "numeric", month: "long" });
}
function countdown(d) {
  const m = Math.round((d - Date.now()) / 6e4);
  if (m < 0) return "";
  if (m < 60) return t("in {n} min", { n: m });
  if (m < 24 * 60) return t("in {n} h", { n: Math.round(m / 60) });
  return t("in {n} days", { n: Math.round(m / 1440) });
}

const hm = (d) => d.toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit" });
// Date chip on the left of a row and in the hero: day number over the short month.
const chip = (d) => `<span class="ap-day"><b>${d.getDate()}</b><small>${esc(d.toLocaleDateString(locale(), { month: "short" }).replace(".", ""))}</small></span>`;

function row(a, past) {
  const d = when(a.at), soon = !past && d - Date.now() < 3600e3;
  const bits = [hm(d), a.place && esc(a.place), a.repeat && t(REPEAT.find((r) => r[0] === a.repeat)[1])].filter(Boolean).join(" &middot; ");
  return `<article class="ap-card ap-row${past ? " past" : ""}${soon ? " soon" : ""}">${chip(d)}
    <span class="ap-txt"><b>${esc(a.title)}</b><span>${bits}</span>${a.note ? `<small>${esc(a.note)}</small>` : ""}</span>
    ${past ? "" : `<em class="ap-cd">${countdown(d)}</em>`}
    <button class="plain ap-del${armed === a.id ? " armed" : ""}" data-appt-del="${a.id}" aria-label="${t("Delete")}">${armed === a.id ? t("Delete?") : ICON.trash}</button></article>`;
}

// Hero: the next appointment, big, like the hero cards of the other apps (Decisions, Vacation).
function hero(s) {
  const a = (s.appointments?.upcoming || [])[0];
  if (!a) return `<div class="ap-card ap-hero"><i class="ap-hic">${ICON.calendar}</i>
    <span class="ap-hs"><small>${t("Next up")}</small><b>${t("Nothing planned")}</b><span>${t("Reminder the day before and 1 h before.")}</span></span></div>`;
  const d = when(a.at);
  return `<div class="ap-card ap-hero on">${chip(d)}
    <span class="ap-hs"><small>${t("Next up")}</small><b>${esc(a.title)}</b>
      <span>${esc(dayLabel(d))} &middot; ${hm(d)}${a.place ? ` &middot; ${esc(a.place)}` : ""}</span></span>
    <em class="ap-big">${countdown(d)}</em></div>`;
}

function list(s) {
  const a = s.appointments || { upcoming: [], past: [] };
  if (!a.upcoming.length && !a.past.length) return `<p class="ap-empty">${t("No appointments.")}</p>`;
  let last = "";
  const up = a.upcoming.map((x) => {
    const lbl = dayLabel(when(x.at)), head = lbl !== last ? `<h3>${esc(lbl)}</h3>` : "";
    last = lbl;
    return head + row(x, false);
  }).join("");
  return up + (a.past.length ? `<h3>${t("Past")}</h3>${a.past.slice().reverse().map((x) => row(x, true)).join("")}` : "");
}

const seg = () => REPEAT.map(([v, n]) => `<button class="plain${v === repeat ? " on" : ""}" data-appt-rep="${v}">${t(n)}</button>`).join("");

function form() {
  const tomorrow = new Date(Date.now() + 864e5);
  return `<div class="ap-card ap-form"><b><i>${ICON.plus}</i>${t("New appointment")}</b>
    <input class="ap-in" data-f="title" maxlength="60" placeholder="${t("What? (e.g. Cardiologist)")}">
    <div class="ap-when"><input class="ap-in" type="date" data-f="date" min="${ymd(new Date())}" value="${ymd(tomorrow)}">
      <input class="ap-in" type="time" data-f="time" value="09:00"></div>
    <input class="ap-in" data-f="place" maxlength="60" placeholder="${t("Where? (optional)")}">
    <input class="ap-in" data-f="note" maxlength="120" placeholder="${t("Note (optional)")}">
    <div class="seg ap-rep"></div>
    <button class="plain ap-add" data-appt-add>${t("Add")}</button></div>`;
}

export const appointmentsApp = {
  title: "Programari", bare: true,
  mount(s, body) {
    const id = `appts:${lang()}`;
    if (body.dataset.ids !== id) {
      body._html = null; body.dataset.ids = id; repeat = ""; armed = null;
      body.innerHTML = `<div class="ap"><div class="ap-top"></div>${form()}<div class="ap-list"></div></div>`;
    }
    setHTML(body.querySelector(".ap-top"), hero(s));
    setHTML(body.querySelector(".ap-rep"), seg());
    setHTML(body.querySelector(".ap-list"), list(s));
  },
};
let last = null;
const redraw = () => { const b = document.querySelector("#app-body"); if (b?.dataset.ids?.startsWith("appts:") && last) appointmentsApp.mount(last, b); };

const ERR = { bad_title: "Write what the appointment is.", bad_time: "Pick a date and a time.", in_the_past: "That time has already passed." };
document.addEventListener("click", async (ev) => {
  const rep = ev.target.closest("[data-appt-rep]");
  if (rep) { repeat = rep.dataset.apptRep; return redraw(); }
  const del = ev.target.closest("[data-appt-del]");
  if (del) {
    const id = +del.dataset.apptDel;
    if (armed !== id) { armed = id; setTimeout(() => { if (armed === id) { armed = null; redraw(); } }, 4000); return redraw(); }
    armed = null;
    await send("appt.delete", { id });
    return;
  }
  if (!ev.target.closest("[data-appt-add]")) return;
  const f = (k) => document.querySelector(`#app-body [data-f="${k}"]`);
  const r = await send("appt.add", { title: f("title").value, at: `${f("date").value}T${f("time").value}`, place: f("place").value,
    note: f("note").value, repeat });
  if (r.ok === false) return toast(t(ERR[r.err] || "Could not save."));
  for (const k of ["title", "place", "note"]) f(k).value = "";
  repeat = "";
  toast(t("Saved. The house will remind you."));
});

// Read a new appointment reminder aloud on the kiosk (the alert itself is on every screen).
let seen = null;
export function apptWatch(s) {
  last = s;
  const now = (s.alerts || []).filter((a) => String(a.key || "").startsWith("appt_"));
  if (seen && isKiosk() && !ui.speak) for (const a of now) if (!seen.has(a.id)) speak(a.text);
  seen = new Set(now.map((a) => a.id));
}

TITLE_EN.Programari = "Appointments";   // app title in every language (t("Appointments"))

addTexts({
  ro: {
    "Appointments": "Programări", "Tomorrow": "Mâine", "in {n} min": "în {n} min", "in {n} h": "în {n} h", "in {n} days": "în {n} zile",
    "Once": "O dată", "Every week": "Săptămânal", "Every month": "Lunar", "Delete": "Șterge", "Delete?": "Ștergi?", "Past": "Trecute",
    "No appointments.": "Nicio programare.",
    "New appointment": "Programare nouă", "What? (e.g. Cardiologist)": "Ce? (ex. Cardiolog)", "Where? (optional)": "Unde? (opțional)",
    "Note (optional)": "Notă (opțional)", "Add": "Adaugă",
    "Reminder the day before and 1 h before.": "Amintire cu o zi și cu o oră înainte.",
    "Write what the appointment is.": "Scrie ce programare este.", "Pick a date and a time.": "Alege data și ora.",
    "That time has already passed.": "Ora aceea a trecut deja.", "Could not save.": "Nu s-a putut salva.",
    "Saved. The house will remind you.": "Salvat. Casa îți va aminti.", "Nothing planned": "Nimic programat", "Next up": "Urmează",
    "Reminded you of \"{title}\"": "Ți-am amintit de „{title}”", "It is tomorrow at {t}": "E mâine la {t}", "It is in one hour, at {t}": "E peste o oră, la {t}",
  },
});
