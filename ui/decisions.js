// "Decizii" app: timeline of what the house did on its own (hub hub/homie), newest first.
import { esc } from "./cards/util.js";
import { ICON } from "./tiles.js";
import { t, tn, th, locale, addTexts } from "./i18n.js";

const SENSOR = {
  gas: ["Gas", "#ff453a", "sos"], motion: ["Motion", "#64d2ff", "sparkle"], light: ["Light", "#ffd60a", "sun"],
  temp: ["Temperature", "#ff9f0a", "thermo"], intercom_key: ["Door", "#30d158", "lock"], sos: ["Emergency", "#ff375f", "sos"],
  homie: ["", "#ffb066", "sparkle"],   // the trigger already says "Comandă Homie: ..."
  // from note() in the other features (saver, rules, scenes...): the reason already says what happened
  scene: ["", "#ff9f0a", "sunrise"], rule: ["", "#bf5af2", "sparkle"], away: ["", "#0a84ff", "house"], saver: ["", "#30d158", "bolt"],
  care: ["", "#ff375f", "heart"], alarm: ["", "#ff453a", "shield"], learn: ["", "#5e5ce6", "clock"], door: ["", "#0a84ff", "lock"],
  pet: ["", "#ac8e68", "paw"], emergency: ["", "#ff453a", "sos"], lightbulb: ["", "#ffd60a", "sun"], lock: ["", "#0a84ff", "lock"],
};
const hhmm = (ts) => new Date(ts * 1000).toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit", second: "2-digit" });
const day = (ts) => new Date(ts * 1000).toLocaleDateString(locale(), { weekday: "long", day: "numeric", month: "long" });

const IDLE = [[1, "1 min (demo)"], [15, "15 min"], [30, "30 min"], [60, "60 min"]];
const money = (v) => (v ?? 0).toLocaleString(locale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const kwh = (wh) => (wh ?? 0) < 1000 ? `${Math.round(wh ?? 0)} Wh` : `${(wh / 1000).toLocaleString(locale(), { maximumFractionDigits: 2 })} kWh`;
// Translate a hub template, escape it, then fill the vars (ids and English words translated too, each escaped).
function say(tpl, v = {}) {
  const mark = Object.fromEntries(Object.keys(v).map((k) => [k, `\u0001${k}\u0002`]));
  return esc(t(tpl, mark)).replace(/\u0001(\w+)\u0002/g, (_, k) => {
    const x = v[k];
    return esc(k === "room" || k === "scene" ? tn(x) : ["dev", "c", "cause"].includes(k) ? t(x) : x);
  });
}

function saver(s) {
  const v = s.saver;
  if (!v) return "";
  const off = (v.saving || []).map((d) => (d.startsWith("light.") ? t("{room} light", { room: tn(d.slice(6)) }) : tn(d)));
  return `<div class="sv"><div class="sv-hero${v.enabled ? "" : " off"}">
      <div class="sv-sum"><small>${t("Saved today")}</small><b>${money(v.today_lei)} <span>lei</span></b>
        <small>${t("{k} · {n} turned off · this week {w} lei", { k: kwh(v.today_wh), n: v.actions_today, w: money(v.week_lei) })}</small></div>
      <button class="plain sv-tog" data-cmd="saver.config" data-args="${esc(JSON.stringify({ enabled: !v.enabled }))}">${t(v.enabled ? "On" : "Off")}</button>
    </div>
    <p class="sv-note">${off.length ? t("Off now thanks to the house: {d}", { d: esc(off.join(", ")) }) + " &middot; " : ""}${t("Turns things off in empty rooms.", { p: money(v.price) })}</p>
    <div class="sv-row"><span>${t("Turn off after")}</span><div class="seg sv-seg">${IDLE.map(([m, n]) =>
      `<button class="plain${m === v.idle_min ? " on" : ""}" data-cmd="saver.config" data-args='{"idle_min":${m}}'>${t(n)}</button>`).join("")}</div></div></div>`;
}

export function decisionsApp(s) {
  const d = s.decisions || { items: [], today: 0 };
  let lastDay = "";
  const rows = d.items.map((i, n) => {
    const [name, color, icon] = SENSOR[i.sensor] || [i.sensor, "#98989d", "brain"];
    const dd = day(i.ts), head = dd !== lastDay ? `<h3 class="dc-day">${esc(dd)}</h3>` : "";
    lastDay = dd;
    return `${head}<article class="dc-row" style="--c:${color};--i:${Math.min(n, 12)}">
      <span class="dc-time">${hhmm(i.ts)}</span>
      <span class="dc-ic">${ICON[icon] || ICON.brain}</span>
      <span class="dc-txt"><b>${i.tpl ? say(i.tpl.what, i.tpl.vars) : esc(th(i.action))}</b><span><em>${esc(name && t(name))}</em> ${i.tpl ? say(i.tpl.why, i.tpl.vars) : esc(th(i.trigger))}</span></span></article>`;
  }).join("");
  return `${saver(s)}<div class="dc">
    <div class="dc-head"><span class="dc-count">${d.today}<small>${t("decisions today")}</small></span></div>
    ${rows ? `<div class="dc-line">${rows}</div>` : `<p class="dc-empty">${t("No decisions yet.")}</p>`}
  </div>`;
}

addTexts({
  ro: {
    "Yesterday": "Ieri", "Saved today": "Economisit azi", "{k} · {n} turned off · this week {w} lei": "{k} · {n} opriri · săptămâna asta {w} lei",
    "Off now thanks to the house: {d}": "Oprite acum de casă: {d}", "Turns things off in empty rooms.": "Stinge ce e pornit în camerele goale.",
    "Turn off after": "Oprește după", "1 min (demo)": "1 min (demo)",
    "Nothing yet.": "Nimic încă.",
    "the TV": "televizorul", "the music": "muzica", "the light": "lumina",
    "Turned off {dev} in the {room}": "Am oprit {dev} din {room}", "Started the {scene} scene": "Am pornit scena {scene}", "Ran your rule \"{name}\"": "Am aplicat regula „{name}”",
    "Disarmed the alarm": "Am dezarmat alarma", "Armed the alarm": "Am armat alarma", "Took photos and raised the alarm": "Am făcut poze și am dat alarma",
    "Took a photo, no alarm": "Am făcut o poză, fără alarmă", "Raised the alarm and took a photo": "Am dat alarma și am făcut o poză",
    "Suggested starting Morning at {t}": "Am propus Dimineața la {t}", "Reminded you to lock the door": "Ți-am amintit să încui ușa",
    "Told the caregiver (simulated)": "Am anunțat aparținătorul (simulat)", "Started the simulated 112 countdown": "Am pornit numărătoarea pentru 112 (simulat)",
    "Nobody moved in the {room} for {n} min": "Nu s-a mișcat nimeni în {room} de {n} min", "You left home, nobody is inside": "Ai plecat, nu e nimeni în casă",
    "It is {t}, the wake-up time you set": "E {t}, ora de trezire setată", "First movement of the morning": "Prima mișcare a dimineții",
    "Movement was seen": "S-a văzut mișcare", "Gas was detected": "S-a detectat gaz", "The temperature went above {v}°": "Temperatura a trecut de {v}°",
    "The temperature dropped below {v}°": "Temperatura a scăzut sub {v}°", "Humidity went above {v}%": "Umiditatea a trecut de {v}%", "It is {v}": "E ora {v}",
    "The door was unlocked": "Ușa a fost descuiată", "The door was locked": "Ușa a fost încuiată", "An unknown card was used at the door": "Un card necunoscut la ușă",
    "A known card opened the door": "Un card cunoscut a deschis ușa", "Someone rang at the door": "A sunat cineva la ușă",
    "Someone came in while you were away": "A intrat cineva cât erai plecat", "Your rule's condition was met": "Condiția regulii a fost îndeplinită",
    "A known card opened the door: you are back": "Un card cunoscut a deschis ușa: ai revenit", "You ended Away mode in the app": "Ai oprit modul Plecat din aplicație",
    "It is {t}, the time you said you would be back": "E {t}, ora la care ai zis că revii", "You left home, back at {t}": "Ai plecat, revii la {t}",
    "Someone came in before {t}, while you were away": "A intrat cineva înainte de {t}, cât erai plecat", "The camera saw the pet, not a person": "Camera a văzut animalul, nu un om",
    "A person moved while the alarm was armed": "S-a mișcat un om cu alarma armată", "You usually wake up at {u} (last {n} days)": "De obicei te trezești la {u} (ultimele {n} zile)",
    "It is bedtime and the door is still unlocked": "E ora de somn și ușa e încă descuiată", "Nobody moved and the caregiver did not answer": "Nu s-a mișcat nimeni și aparținătorul nu a răspuns",
    "A pill was missed several times": "O pastilă a fost ratată de mai multe ori",
    "Not up yet: usually active by {usual}.": "Încă nu s-a trezit: de obicei e activ la {usual}.", "No movement for {h} h (last seen: {room}, {at}).": "Nicio mișcare de {h} h (ultima dată: {room}, {at}).",
    "In the bathroom for {m} min without moving: possible fall.": "În baie de {m} min fără mișcare: posibilă cădere.", "Front door used at night ({at}).": "Ușa de la intrare folosită noaptea ({at}).",
    "Test from the simulator.": "Test din simulator.",
  },
});
