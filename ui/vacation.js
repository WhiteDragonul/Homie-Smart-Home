// "Vacanta" app: the house-wide switch for "I'm away from town" (hub hub/homie).
// Opened from the Vacation card in Scenes (tiles.js vacationScene). One big button; the return time and the simulated presence are
// optional. The lists say plainly what keeps running and what is paused.
import { esc } from "./cards/util.js";
import { ICON } from "./tiles.js";
import { t, lang, locale, addTexts, TITLE_EN } from "./i18n.js";
import { send, setHTML, toast } from "./core.js";

const KEEPS = ["Door locked", "Gas detector", "Alarm and photos if someone comes in", "Camera", "Pets: food, walks, temperature"];
const PAUSED = ["Morning scenes", "Your \"if... then...\" rules", "Inactivity alerts", "Medicine and appointment reminders",
  "Suggestions and the energy saver"];
const pad = (n) => String(n).padStart(2, "0");
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
let presence = true;

function fmt(until) {
  const d = new Date(`${until}:00`);
  return `${d.toLocaleDateString(locale(), { weekday: "long", day: "numeric", month: "long" })}, ${d.toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit" })}`;
}

function hero(v) {
  const since = v.since ? new Date(v.since * 1000).toLocaleDateString(locale(), { day: "numeric", month: "long" }) : "";
  const line = v.on ? [t("On since {d}", { d: esc(since) }), v.until ? t("back {d}", { d: esc(fmt(v.until)) }) : t("no return date")].join(" &middot; ")
    : t("Off");
  return `<div class="vc-card vc-hero${v.on ? " on" : ""}"><i class="vc-hic">${ICON.plane}</i>
    <span class="vc-sum"><small>${t("Scenes")}</small><b>${t(v.on ? "You are away" : "Vacation")}</b><span>${line}</span></span>
    <button class="plain vc-go" data-vac-go>${t(v.on ? "I'm back" : "I'm leaving")}</button></div>`;
}

const item = (txt, icon) => `<li><i>${ICON[icon]}</i><span>${t(txt)}</span></li>`;
function lists(v) {
  const lit = v.on && v.light ? `<p class="vc-now">${t("Light on: {r}", { r: esc(t(v.light === "living" ? "Living room" : v.light === "bucatarie" ? "Kitchen" : "Bedroom")) })}</p>` : "";
  return `<div class="vc-card vc-col"><b>${t("Keeps watching")}</b><ul>${KEEPS.map((x) => item(x, "check")).join("")}</ul></div>
    <div class="vc-card vc-col paused"><b>${t("Paused while you are away")}</b><ul>${PAUSED.map((x) => item(x, "moon")).join("")}</ul></div>${lit}`;
}

function settings(v) {
  const on = v.on ? v.presence : presence;
  const seg = [[true, "On"], [false, "Off"]].map(([x, n]) => `<button class="plain${x === on ? " on" : ""}" data-vac-pres="${x}">${t(n)}</button>`).join("");
  return `<span>${t("Back on")}</span><div class="vc-when"><input class="vc-in" type="date" data-vf="date" min="${ymd(new Date())}"${v.on ? " disabled" : ""}>
      <input class="vc-in" type="time" data-vf="time" value="18:00"${v.on ? " disabled" : ""}></div>
    <span>${t("Lights in the evening")}</span><div class="seg vc-seg">${seg}</div>`;
}

export const vacationApp = {
  title: "Vacanta", bare: true,
  mount(s, body) {
    const v = s.vacation || { on: false };
    const id = `vac:${lang()}:${v.on}`;
    if (body.dataset.ids !== id) {   // rebuilt when it turns on or off: the inputs change meaning
      body._html = null; body.dataset.ids = id;
      body.innerHTML = `<div class="vc"><div class="vc-h" style="display:contents"></div><div class="vc-card vc-set"></div><div class="vc-l" style="display:contents"></div></div>`;
      setHTML(body.querySelector(".vc-set"), settings(v));
      const d = body.querySelector('[data-vf="date"]');
      if (v.on && v.until) { d.value = v.until.slice(0, 10); body.querySelector('[data-vf="time"]').value = v.until.slice(11); }
    }
    setHTML(body.querySelector(".vc-h"), hero(v));
    for (const b of body.querySelectorAll("[data-vac-pres]")) b.classList.toggle("on", String(v.on ? v.presence : presence) === b.dataset.vacPres);
    setHTML(body.querySelector(".vc-l"), lists(v));
  },
};

let state = null;
export const vacationWatch = (s) => { state = s; };

document.addEventListener("click", async (ev) => {
  const p = ev.target.closest("[data-vac-pres]");
  if (p) {
    const on = p.dataset.vacPres === "true";
    if (state?.vacation?.on) return send("vacation.presence", { on });
    presence = on;
    for (const b of document.querySelectorAll("[data-vac-pres]")) b.classList.toggle("on", b === p);
    return;
  }
  if (!ev.target.closest("[data-vac-go]")) return;
  if (state?.vacation?.on) return send("vacation.stop");
  const d = document.querySelector('#app-body [data-vf="date"]').value, h = document.querySelector('#app-body [data-vf="time"]').value;
  const r = await send("vacation.start", { presence, ...(d ? { until: `${d}T${h || "18:00"}` } : {}) });
  if (r.ok === false) toast(t("Pick a return time in the future, or leave the date empty."));
});

TITLE_EN.Vacanta = "Vacation";   // app title in every language (t("Vacation"))

addTexts({
  ro: {
    "Vacation": "Vacanță", "The house keeps watch": "Casa e de pază", "You are away": "Ești plecat", "I'm leaving": "Plec", "I'm back": "M-am întors",
    "On since {d}": "Pornit din {d}", "back {d}": "înapoi {d}", "no return date": "fără dată de întoarcere",
    "Keeps watching": "Rămâne de pază", "Paused while you are away": "Pe pauză cât ești plecat",
    "Door locked": "Ușa încuiată", "Gas detector": "Detectorul de gaz", "Alarm and photos if someone comes in": "Alarma și pozele dacă intră cineva", "Camera": "Cameră",
    "Pets: food, walks, temperature": "Animalele: mâncare, plimbări, temperatură", "Morning scenes": "Scenele de dimineață",
    "Your \"if... then...\" rules": "Regulile tale „dacă... atunci...”", "Inactivity alerts": "Alertele de inactivitate",
    "Medicine and appointment reminders": "Amintirile pentru medicamente și programări", "Suggestions and the energy saver": "Sugestiile și economisirea energiei",
    "Back on": "Mă întorc", "Lights in the evening": "Lumini seara",
    "Light on: {r}": "Lumină aprinsă: {r}",
    "Living room": "Living", "Kitchen": "Bucătărie", "Bedroom": "Dormitor",
    "Pick a return time in the future, or leave the date empty.": "Alege o oră de întoarcere în viitor sau lasă data goală.",
    "Started Vacation mode": "Am pornit modul Vacanță", "Ended Vacation mode": "Am oprit modul Vacanță", "You are away from town": "Ești plecat din oraș",
    "You are away from town, back on {t}": "Ești plecat din oraș, te întorci pe {t}", "You ended Vacation mode": "Ai oprit modul Vacanță",
    "It is {t}, the return time you set": "E {t}, ora de întoarcere setată",
  },
});
