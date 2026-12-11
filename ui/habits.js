// "What the house noticed" in the Care app (hub hub/homie): the person's usual day, learnt from
// the sensors, and a gentle suggestion when the last days are different (never a diagnosis).
// Bars: bathroom visits per night, last 14 nights. The demo button fills 14 example days (presentation).
import { esc } from "./cards/util.js";
import { ICON } from "./tiles.js";
import { t, locale, addTexts } from "./i18n.js";

const LEARN = 10;   // days before the house can compare (RECENT + MIN_BASE in behavior.py)

function insight(i) {
  const v = Object.fromEntries(Object.entries(i.vars || {}).map(([k, x]) => [k, esc(x)]));
  return `<div class="hb-in"><i>${ICON.heart}</i><span><b>${esc(t(i.what))}</b><span>${esc(t(i.why, v))}</span></span></div>`;
}

function bars(days) {
  if (!days.length) return "";
  const max = Math.max(3, ...days.map((d) => d.night_bath || 0));
  const usual = [...days].map((d) => d.night_bath || 0).sort((a, b) => a - b)[Math.floor(days.length / 2)];
  const b = days.map((d) => {
    const n = d.night_bath || 0, day = new Date(`${d.day}T12:00`).toLocaleDateString(locale(), { day: "numeric", month: "short" });
    return `<i class="${n >= Math.max(2 * usual, usual + 2) ? "hi" : ""}" style="height:${Math.max(4, (n / max) * 100)}%" title="${esc(day)}: ${n}"></i>`;
  }).join("");
  return `<div class="hb-chart"><small>${t("Bathroom at night")}</small><div class="hb-bars">${b}</div></div>`;
}

export function habits(s) {
  const b = s.behavior;
  if (!b) return "";
  const body = b.insights.length ? b.insights.map(insight).join("")
    : `<p class="hb-ok">${b.days.length < LEARN ? t("Learning: {n} of {m} days.", { n: b.days.length, m: LEARN })
      : t("Nothing unusual.")}</p>`;
  const demo = `<div class="hb-foot"><button class="plain" data-cmd="behavior.demo" data-args="{}">${t("Example data (14 days)")}</button>
    <button class="plain" data-cmd="behavior.clear" data-args="{}">${t("Clear")}</button></div>`;   // also on the Pi: for the presentation
  return `<div class="card hb"><div class="hb-head"><b>${t("What the house noticed")}</b>
    <small>${t("Not a diagnosis.")}</small></div>
    ${body}${bars(b.days)}${demo}</div>`;
}

addTexts({
  ro: {
    "What the house noticed": "Ce a observat casa", "Bathroom at night": "Baie noaptea", "Clear": "Șterge", "Example data (14 days)": "Date exemplu (14 zile)",
    "Not a diagnosis.": "Nu e un diagnostic.",
    "Learning: {n} of {m} days.": "Învăț: {n} din {m} zile.",
    "Nothing unusual.": "Nimic neobișnuit.",
    "You went to the bathroom more often at night": "Mergi mai des la baie noaptea",
    "{n} times a night in the last {d} nights, usually {u}. It may be worth mentioning to your doctor.": "De {n} ori pe noapte în ultimele {d} nopți, de obicei {u}. Poate merită să-i spui medicului.",
    "You have been getting up later": "Te trezești mai târziu",
    "Around {n} in the last {d} days, usually {u}. If you feel more tired, tell your doctor.": "Pe la {n} în ultimele {d} zile, de obicei {u}. Dacă te simți mai obosit, spune-i medicului.",
    "Less time in the kitchen": "Mai puțin timp în bucătărie",
    "{n} min a day in the last {d} days, usually {u}. Are you eating regularly?": "{n} min pe zi în ultimele {d} zile, de obicei {u}. Mănânci regulat?",
    "You moved less around the house": "Te miști mai puțin prin casă",
    "{n} min a day in the last {d} days, usually {u}. If something hurts, tell your doctor.": "{n} min pe zi în ultimele {d} zile, de obicei {u}. Dacă te doare ceva, spune-i medicului.",
    "Missed medicine doses": "Doze de medicamente uitate",
    "{n} doses missed this week. Talk to your doctor or caregiver about the schedule.": "{n} doze uitate săptămâna asta. Vorbește cu medicul sau aparținătorul despre program.",
    "Suggested talking to your doctor": "Am sugerat o discuție cu medicul",
    "Turned every light {c}": "Am făcut toate luminile {c}", "Visual alert for {cause} (Accessibility)": "Alertă vizuală pentru {cause} (Accesibilitate)",
    "red": "roșii", "orange": "portocalii", "blue": "albastre", "green": "verzi", "gas": "gaz", "an intruder": "un intrus",
    "an emergency": "o urgență", "the doorbell": "sonerie", "a reminder": "o amintire",
    "Red: gas, intruder. Orange: emergency. Blue: doorbell. Green: medicine.": "Roșu: gaz, intrus. Portocaliu: urgență. Albastru: sonerie. Verde: medicament.",
  },
});
