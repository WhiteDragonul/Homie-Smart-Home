// Home screen: how each card looks as a tile (icon + one word + one state) and the clock widget.
// Cards keep their { title, render } contract; this file is keyed by card title, so no card file changes.
import { esc } from "./cards/util.js";
import { t, tn, th, locale, TITLE_EN, addTexts } from "./i18n.js";

const svg = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;

export const ICON = {
  calendar: svg('<rect x="3.5" y="5" width="17" height="15.5" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4M8 14h2M14 14h2M8 17h2"/>'),
  plane: svg('<path d="M10.5 13.5 4 11l1.5-1.5 7 1 4-4a2 2 0 0 1 3 3l-4 4 1 7L15 22l-2.5-6.5-3 3V21L8 22.5 6.5 19 3 17.5 4.5 16h2.5z"/>'),
  trash: svg('<path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/>'),
  sos: svg('<path d="M6 18v-5a6 6 0 0 1 12 0v5"/><path d="M4 18h16v3H4z"/><path d="M12 2v2M4.2 6.2 5.6 7.6M19.8 6.2l-1.4 1.4"/>'),
  heart: svg('<path d="M12 20s-7.5-4.6-9.2-9.4A5 5 0 0 1 12 7a5 5 0 0 1 9.2 3.6C19.5 15.4 12 20 12 20z"/>'),
  pill: svg('<rect x="2.5" y="8.5" width="19" height="7" rx="3.5" transform="rotate(-45 12 12)"/><path d="M8.6 8.6l6.8 6.8"/>'),
  lock: svg('<rect x="5" y="11" width="14" height="10" rx="2.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>'),
  unlock: svg('<rect x="5" y="11" width="14" height="10" rx="2.5"/><path d="M8 11V8a4 4 0 0 1 7.7-1.5"/>'),
  thermo: svg('<path d="M14 14.5V5a2 2 0 0 0-4 0v9.5a4 4 0 1 0 4 0z"/><path d="M12 9v7"/>'),
  drop: svg('<path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z"/>'),
  sparkle: svg('<path d="M11 3l1.9 5.1L18 10l-5.1 1.9L11 17l-1.9-5.1L4 10l5.1-1.9z"/><path d="M19 14l.8 2.2L22 17l-2.2.8L19 20l-.8-2.2L16 17l2.2-.8z"/>'),
  shield: svg('<path d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z"/><path d="M9 12l2 2 4-4"/>'),
  bulb: svg('<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.6 10.8c.7.5 1.1 1.3 1.1 2.1V16h5v-.1c0-.8.4-1.6 1.1-2.1A6 6 0 0 0 12 3z"/>'),
  moon: svg('<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>'),
  camera: svg('<rect x="3" y="6" width="13" height="12" rx="3"/><path d="M16 10.5l5-3v9l-5-3z"/>'),
  db: svg('<ellipse cx="12" cy="5.5" rx="7" ry="2.5"/><path d="M5 5.5v13c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5v-13"/><path d="M5 12c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5"/>'),
  wrench: svg('<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.5-.5-.5-2.5z"/>'),
  bolt: svg('<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>'),
  paw: svg('<circle cx="6.5" cy="10" r="1.8"/><circle cx="10.5" cy="6" r="1.8"/><circle cx="15.5" cy="6.5" r="1.8"/><circle cx="18.5" cy="11" r="1.7"/><path d="M8 18c0-2.6 2-4.8 4.3-4.8s4.2 2.2 4.2 4.8c0 1.5-1.2 2.4-2.6 2.1-1.1-.3-2.1-.3-3.2 0C9.2 20.4 8 19.5 8 18z"/>'),
  house: svg('<path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-5h4v5"/>'),
  back: svg('<path d="M6 9l6 6 6-6"/>'),
  grid: svg('<rect x="4" y="4" width="7" height="7" rx="2"/><rect x="13" y="4" width="7" height="7" rx="2"/><rect x="4" y="13" width="7" height="7" rx="2"/><rect x="13" y="13" width="7" height="7" rx="2"/>'),
  minus: svg('<path d="M7 12h10"/>'),
  resize: svg('<path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7"/>'),
  clock: svg('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
  sunrise: svg('<path d="M4 18h16M7 18a5 5 0 0 1 10 0"/><path d="M12 6v3M5.6 10.6l1.6 1.2M18.4 10.6l-1.6 1.2M12 2l-2 2M12 2l2 2"/>'),
  sun: svg('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>'),
  sunset: svg('<path d="M4 18h16M7 18a5 5 0 0 1 10 0"/><path d="M12 9V3M9.5 5.5L12 3l2.5 2.5M5.6 10.6l1.6 1.2M18.4 10.6l-1.6 1.2M8 21h8"/>'),
  curtains: svg('<path d="M3 3h18"/><path d="M5 3v15c2 0 3-6 5-9V3M19 3v15c-2 0-3-6-5-9V3"/><path d="M5 21h14"/>'),
  lamp: svg('<path d="M8 3h8l3 8H5zM12 11v7M8 21h8"/>'),
  mirror: svg('<circle cx="12" cy="10" r="7"/><path d="M9 21h6M12 17v4"/>'),
  towel: svg('<path d="M6 3v18M18 3v18M6 7h12M6 11h12M6 15h12M6 19h12"/>'),
  hood: svg('<path d="M10 3h4v6l6 6H4l6-6zM8 19h.01M12 19h.01M16 19h.01"/>'),
  coffee: svg('<path d="M4 9h12v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5z"/><path d="M16 10h1.5a2.5 2.5 0 0 1 0 5H16M8 3v3M12 3v3"/>'),
  music: svg('<path d="M9 18V5l11-2v13"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/>'),
  tv: svg('<rect x="3" y="5" width="18" height="12" rx="2.5"/><path d="M8 21h8M12 17v4"/>'),
  decide: svg('<path d="M10 6h10M10 12h10M10 18h10"/><path d="M3.5 6l1.5 1.5L7.5 5M3.5 12l1.5 1.5 2.5-2.5M3.5 18l1.5 1.5 2.5-2.5"/>'),
  check: svg('<path d="M5 12.5l4.5 4.5L19 7"/>'),
  plus: svg('<path d="M12 6v12M6 12h12"/>'),
  fan: svg('<circle cx="12" cy="12" r="2"/><path d="M12 10c0-4 1-7 4-7 2.5 0 3 3 1 5l-3 2.5M14 12c4 0 7 1 7 4 0 2.5-3 3-5 1l-2.5-3M12 14c0 4-1 7-4 7-2.5 0-3-3-1-5l3-2.5M10 12c-4 0-7-1-7-4 0-2.5 3-3 5-1l2.5 3"/>'),
  gear: svg('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'),
  updown: svg('<path d="M8 9l4-4 4 4M8 15l4 4 4-4"/>'),
  chev: svg('<path d="M9 6l6 6-6 6"/>'),
  eye: svg('<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'),
  ear: svg('<path d="M6 8.5a6.5 6.5 0 1 1 13 0c0 6-6 6-6 10a3.5 3.5 0 1 1-7 0"/><path d="M15 8.5a2.5 2.5 0 0 0-5 0v1a2 2 0 1 1 0 4"/>'),
  hand: svg('<path d="M18 11V6a2 2 0 0 0-4 0v5"/><path d="M14 10V4a2 2 0 0 0-4 0v6"/><path d="M10 10.5V6a2 2 0 0 0-4 0v8"/><path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-6-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15"/>'),
  globe: svg('<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.5 3.8 5.5 3.8 9s-1.3 6.5-3.8 9c-2.5-2.5-3.8-5.5-3.8-9S9.5 5.5 12 3z"/>'),
  access: svg('<circle cx="12" cy="4.5" r="1.8"/><path d="M5 8l7 1.5L19 8M12 9.5V14l-3 7M12 14l3 7"/>'),
  phone: svg('<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18.5h2"/>'),
  search: svg('<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>'),
  people: svg('<circle cx="9" cy="8" r="3.2"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6"/><circle cx="17" cy="9" r="2.5"/><path d="M16 14.2c2.8.3 5 2.6 5 5.8"/>'),
  list: svg('<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1"/><circle cx="4.5" cy="12" r="1"/><circle cx="4.5" cy="18" r="1"/>'),
  wifi: svg('<path d="M2.5 9a14 14 0 0 1 19 0M5.5 12.5a9.5 9.5 0 0 1 13 0M8.5 16a5 5 0 0 1 7 0"/><circle cx="12" cy="19.5" r="1"/>'),
  card: svg('<rect x="3" y="5.5" width="18" height="13" rx="2.5"/><path d="M3 10h18M7 15h4"/>'),
  bell: svg('<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>'),
  reset: svg('<path d="M4 12a8 8 0 1 0 2.4-5.7"/><path d="M4 4v4.5h4.5"/>'),
  brain: svg('<path d="M9 4a3 3 0 0 0-3 3 3 3 0 0 0-2 5.2A3 3 0 0 0 6 17a3 3 0 0 0 6 1V5a2.5 2.5 0 0 0-3-1z"/><path d="M15 4a3 3 0 0 1 3 3 3 3 0 0 1 2 5.2A3 3 0 0 1 18 17a3 3 0 0 1-6 1"/><path d="M12 9h2.5M12 13.5H10"/>'),
  gear: svg('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'),
  mic: svg('<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>'),
  send: svg('<path d="M4 12l16-8-6 16-2.5-6.5z"/><path d="M11.5 13.5L20 4"/>'),
  speaker: svg('<path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/>'),
  close: svg('<path d="M6 6l12 12M18 6L6 18"/>'),
};

const hhmm = (t) => esc(t ?? "--");

// icon, label (English key, shown through t()), color (Apple system colors), state(s) -> { on, alert, sub, value }
const TILES = {
  "Ajutor": { icon: "sos", img: "sos", label: "SOS", color: "#ff453a", solid: true, state: () => ({ sub: "112" }) },
  "Esti bine?": { icon: "heart", label: "I'm OK", color: "#ff375f", state: (s) => {
    const i = s.inactivity;
    return { on: i.checked_in, alert: !!i.stage, sub: !i.enabled ? t("Off") : i.checked_in ? `&#10003; ${t("Today")}` : t("by {t}", { t: hhmm(i.checkin) }) };
  } },
  "Medicamente": { icon: "pill", img: "pill", label: "Pills", color: "#ff9f0a", state: (s) => {
    const m = s.medication, taken = m.today.filter((d) => d.status === "taken").length;
    return { on: m.due.length > 0, alert: m.due.some((d) => d.missed),
      sub: m.due.length ? `${t("Now")} ${esc(m.due[0].time)}` : m.today.length ? t("{a}/{b} today", { a: taken, b: m.today.length }) : "" };
  } },
  "Usa": { icon: (s) => (s.door.locked ? "lock" : "unlock"), label: "Door", color: "#0a84ff",
    state: (s) => ({ on: s.door.locked, sub: t(s.door.locked ? "Locked" : "Unlocked") }) },
  "Clima si aer": { icon: "thermo", img: "temp", label: "Climate", color: "#ff9f0a", state: (s) => {
    const c = s.climate;
    const now = c.stale || c.temp_c == null ? "--" : Math.round(c.temp_c);
    return { alert: !!s.gas.alarm, sub: s.gas.alarm ? t("Gas!") : `${now}&deg;` };
  } },
  "Assistant": { icon: "sparkle", label: "Homie", color: "#bf5af2", state: (s) => {
    const a = s.assistant;
    return { on: a.busy || !!a.answer, sub: t(a.busy ? "Thinking..." : a.answer ? "Answer" : "Ask") };
  } },
  "Alarma": { icon: "shield", label: "Alarm", color: "#30d158", state: (s) => ({ on: s.alarm.armed, sub: t(s.alarm.armed ? "Armed" : "Disarmed") }) },
  "Lumini (simulat)": { icon: "bulb", label: "Devices", color: "#ffd60a", state: (s) => {
    const n = Object.values(s.sim.lights).filter(Boolean).length;
    return { on: n > 0, sub: n ? t("{n} on", { n }) : t("All off") };
  } },
  "Sleep hours (wellbeing)": { icon: "moon", label: "Sleep", color: "#5e5ce6",
    state: (s) => ({ sub: `${hhmm(s.inactivity.sleep_start)}&ndash;${hhmm(s.inactivity.sleep_end)}` }) },
  "Camera": { icon: "camera", img: "camera", label: "Camera", color: "#64d2ff", state: (s) => ({ sub: s.camera.available ? t("Live") : "" }) },
  "Consum": { icon: "bolt", label: "Energy", color: "#ffd60a", state: () => ({ sub: t("Today") }) },
  "Simulation": { icon: "bolt", label: "Simulation", color: "#ff9f0a", state: () => ({ sub: t("Sensors") }) },
  // page apps (apps.js)
  "Scene": { icon: "sunrise", img: "scene", label: "Scenes", color: "#ff9f0a", state: (s) => {
    const a = s.scenes.list.find((x) => x.id === s.scenes.active);
    return { on: !!a, sub: a ? esc(tn(a.id, a.name)) : "" };
  } },
  "Siguranta": { icon: (s) => (s.door.locked ? "lock" : "unlock"), img: (s) => (s.door.locked ? "lock" : "unlock"), label: "Security", color: "#30d158",
    state: (s) => ({ on: s.alarm.armed || s.door.locked, alert: !!s.gas.alarm, sub: s.gas.alarm ? t("Gas!") : t(s.alarm.armed ? "Armed" : s.door.locked ? "Locked" : "Unlocked") }) },
  "Sanatate": { icon: "heart", img: "heart", label: "Health", color: "#ff375f", state: (s) => {
    const st = s.inactivity?.status, m = s.medication;
    return { alert: st === "alert" || m.due.some((d) => d.missed), on: m.due.length > 0,
      sub: st === "alert" ? t("Needs help") : m.due.length ? `${t("Pill")}: ${esc(m.due[0].name)}` : t("All good") };
  } },
  "Clima": { icon: "thermo", label: "Climate", color: "#ff9f0a", state: (s) => {
    const c = s.climate;
    return { gauge: c.stale || c.temp_c == null ? null : [c.temp_c, 10, 40],
      value: c.stale || c.temp_c == null ? "--&deg;" : `${Math.round(c.temp_c)}&deg;`, sub: t("Set to {n}°", { n: esc(s.sim.thermostat) }) };
  } },
  "Vreme": { icon: "sun", label: "Weather", color: "#0a84ff", state: (s) => {
    const c = s.climate;
    return { alert: !!s.gas.alarm, value: c.temp_c == null ? "--&deg;" : `${Math.round(c.temp_c)}&deg;`, sub: t("{n}% humidity", { n: c.humidity == null ? "--" : Math.round(c.humidity) }) };
  } },
  "Grija": { icon: "heart", img: "care", label: "Care", color: "#ff375f", state: () => ({}) },
  "Settings": { icon: "gear", img: "more", label: "Settings", color: "#8e8e93", state: () => ({ sub: t("Everything else") }) },
  "Animale": { icon: "paw", img: "paw", label: "Pets", color: "#ac8e68", state: () => ({}) },
  "Decizii": { icon: "brain", img: "decisions", label: "Decisions", color: "#ff9f0a", state: (s) => {
    const d = s.decisions || {};
    return { on: !!d.today, sub: d.today ? `${d.today} ${t("today")}` : "" };
  } },
  "Programari": { icon: "calendar", img: "appointments", label: "Appointments", color: "#ff9f0a", state: (s) => {   // next appointment
    const a = s.appointments?.upcoming?.[0], alert = (s.alerts || []).some((x) => String(x.key || "").startsWith("appt_"));
    if (!a) return { alert, sub: "" };
    const d = new Date(`${a.at}:00`), days = Math.round((new Date(d).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 864e5);
    const day = days === 0 ? t("Today") : days === 1 ? t("Tomorrow") : d.toLocaleDateString(locale(), { day: "numeric", month: "short" });
    return { alert, on: days <= 1, sub: `${esc(day)} ${d.toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit" })}` };
  } },
  "Vacanta": { icon: "plane", label: "Vacation", color: "#ff9f0a", state: (s) => ({ on: !!s.vacation?.on, sub: t(s.vacation?.on ? "On" : "Off") }) },
  "Mai mult": { icon: "grid", img: "more", label: "More", color: "#98989d", state: () => ({ sub: t("Settings and everything else") }) },
};

const meta = (card) => TILES[card.title] || { icon: "house", label: TITLE_EN[card.title] || card.title, color: "#98989d", state: () => ({}) };

// 3D icon (ui/img/icons/<name>.webp) when the tile has one, else the line SVG.
function icHtml(m, s, style = "") {
  const img = typeof m.img === "function" ? m.img(s) : m.img;
  if (img) return `<span class="ic img"${style}><img src="img/icons/${img}.webp" alt="" draggable="false"></span>`;
  const icon = typeof m.icon === "function" ? m.icon(s) : m.icon;
  return `<span class="ic"${style}>${ICON[icon]}</span>`;
}

export function appHead(card, s) {
  const m = meta(card);
  return `${icHtml(m, s, ` style="--c:${m.color}"`)}<h1>${esc(t(m.label))}</h1>`;
}

// Returns { cls, html } so the caller can update class and content separately (no rebuild under the finger).
// Half-dial of ticks (like a thermostat): ticks up to the value light up, pale orange to deep orange.
const N = 37;
export function gauge(v, lo, hi) {
  const k = Math.max(0, Math.min(1, (v - lo) / (hi - lo)));
  const ticks = [...Array(N)].map((_, i) => {
    const t = i / (N - 1), a = Math.PI + Math.PI * t, long = i % 6 === 0;
    const r1 = long ? 70 : 76, r2 = 92;
    const lit = t <= k;
    const col = lit ? `hsl(${36 - 14 * t} 100% ${66 - 16 * t}%)` : "var(--tick)";
    return `<line x1="${(100 + r1 * Math.cos(a)).toFixed(1)}" y1="${(100 + r1 * Math.sin(a)).toFixed(1)}" x2="${(100 + r2 * Math.cos(a)).toFixed(1)}" y2="${(100 + r2 * Math.sin(a)).toFixed(1)}"
      stroke="${col}" class="${lit ? "lit" : ""}" style="--d:${i * 18}ms"/>`;
  }).join("");
  return `<svg class="gauge" viewBox="0 0 200 104" aria-hidden="true">${ticks}</svg>`;
}

export const tileMeta = (card) => meta(card);

export function tile(card, s) {
  const m = meta(card);
  let st = {};
  try { st = m.state(s) || {}; } catch { /* a card whose state slice is missing still gets a plain tile */ }
  const cls = `tile glass${st.on ? " on" : ""}${st.alert ? " alert" : ""}${m.solid ? " solid" : ""}`;
  const top = st.gauge ? `<span class="gwrap">${gauge(...st.gauge)}<span class="val">${st.value}</span></span>`
    : st.value != null ? `<span class="val">${st.value}</span>` : icHtml(m, s);
  return { cls, color: m.color, html: `${top}<span><span class="lbl">${esc(t(m.label))}</span><span class="sub">${st.sub ?? ""}</span></span>` };
}

// App icon (home screen "app" size): rounded square in the app colour (or the 3D icon), name under it, red dot when it needs attention.
export function appIcon(card, s) {
  const m = meta(card);
  let st = {};
  try { st = m.state(s) || {}; } catch { /* plain icon */ }
  const img = typeof m.img === "function" ? m.img(s) : m.img;
  const icon = typeof m.icon === "function" ? m.icon(s) : m.icon;
  const pic = img ? `<img src="img/icons/${img}.webp" alt="" draggable="false">` : ICON[icon] || ICON.house;
  return { cls: `tile app${img ? " img" : ""}${st.alert ? " alert" : ""}`, color: m.color,
    html: `<span class="ai">${pic}${st.alert ? "<i></i>" : ""}</span><span class="al">${esc(t(m.label))}</span>` };
}

// Clock widget, three styles: digital (big time), analog (face + date), date (big day number).
function face(d) {
  const h = d.getHours() % 12, m = d.getMinutes(), sec = d.getSeconds();
  const ticks = [...Array(12)].map((_, i) => `<line x1="50" y1="${i % 3 ? 7 : 5}" x2="50" y2="${i % 3 ? 11 : 14}" transform="rotate(${i * 30} 50 50)"/>`).join("");
  const hand = (deg, len, w, cls = "") => `<line class="${cls}" x1="50" y1="${50 + len * .18}" x2="50" y2="${50 - len}" stroke-width="${w}" transform="rotate(${deg} 50 50)"/>`;
  return `<svg class="w-face" viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="48"/>
    <g class="tk">${ticks}</g>${hand((h + m / 60) * 30, 25, 4.5)}${hand(m * 6 + sec / 10, 37, 3)}${hand(sec * 6, 40, 1.4, "sec")}<circle cx="50" cy="50" r="2.6" class="pin"/></svg>`;
}

// 3D house: the dark render (house-off.webp) plus one light layer per room (house-<room>.webp), shown when that room's
// light is on (houseLights() fades them). A dot per room pulses where someone moved last.
// Positions are % of the picture; tap anywhere opens the Rooms app.
export const HOUSE_DOTS = { dormitor: [47, 24], baie: [79, 25], living: [31, 55], bucatarie: [70, 55], hol: [62, 78] };  // % of house-off.webp
function house(s, greet, time) {
  const c = s?.climate || {}, where = s?.rooms?.where, door = s?.door, vac = !!s?.vacation?.on;
  const temp = c.stale || c.temp_c == null ? "--" : Math.round(c.temp_c);
  const dots = Object.entries(HOUSE_DOTS).map(([id, [x, y]]) =>
    `<i class="hw-dot${where === id ? " here" : ""}" data-r="${id}" style="left:${x}%;top:${y}%"><b>${esc(tn(id))}</b></i>`).join("");
  return `<div class="hw">
    <div class="hw-top"><span><span class="w-greet">${greet}</span><span class="hw-sub">${vac ? t("The house keeps watch") : where ? t("Motion: {room}", { room: tn(where, esc(where)) }) : t("The house is quiet")}</span></span><span class="hw-tr"><span class="hw-time">${time}</span><button class="hw-gear" data-deck title="Setari" aria-label="Setari">${ICON.gear}</button></span></div>
    <div class="hw-img"><div class="hw-stack"><img src="img/house-off.webp" alt="" draggable="false">${
      Object.keys(HOUSE_DOTS).map((id) => `<img class="hw-l" data-r="${id}" src="img/house-${id}.webp" alt="" draggable="false">`).join("")}${dots}</div></div>
    <div class="hw-chips"><span>${ICON.thermo}${temp}&deg;C</span><span>${ICON.drop || ""}${esc(c.humidity ?? "--")}%</span>
      <span class="${door?.locked ? "" : "warn"}">${door?.locked ? ICON.lock : ICON.unlock}${t(door?.locked ? "Locked" : "Unlocked")}</span></div></div>`;
}

// Light state is kept out of the widget HTML (so a toggle does not rebuild it); when it is rebuilt anyway, new layers start from the previous light state and then fade to the current one.
let prevLights = {};
export function houseLights(root, s) {
  const lights = s?.sim?.lights || {};
  root.querySelectorAll(".hw-l").forEach((el) => {
    const r = el.dataset.r;
    if (!el._init) { el._init = 1; el.classList.add("instant"); el.classList.toggle("on", !!prevLights[r]); void el.offsetWidth; el.classList.remove("instant"); }
    el.classList.toggle("on", !!lights[r]);
  });
  root.querySelectorAll(".hw-dot").forEach((el) => el.classList.toggle("lit", !!lights[el.dataset.r]));
  prevLights = { ...lights };
}

export function widget(s, style = "digital") {
  const d = new Date();
  const c = (s && s.climate) || {};
  const clim = c.stale || c.temp_c == null ? "" : `${Math.round(c.temp_c)}&deg; &middot; ${esc(c.humidity ?? "--")}%`;
  const day = d.toLocaleDateString(locale(), { weekday: "long" });
  const h = d.getHours();
  const greet = t(h < 5 ? "Good night" : h < 11 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening");
  const date = d.toLocaleDateString(locale(), { day: "numeric", month: "long" });
  const time = d.toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit" });
  const climLine = `<span class="w-clim">${ICON.house}<span>${clim}</span></span>`;
  if (style === "house") return house(s, greet, time);
  if (style === "analog") return `${face(d)}<span class="w-side"><span class="w-day">${day}</span><span class="w-date">${date}</span>${climLine}</span>`;
  if (style === "ring") {  // minute ring of ticks, lit up to the current second (timer look)
    const sec = d.getSeconds();
    const ticks = [...Array(60)].map((_, i) => `<line x1="50" y1="3" x2="50" y2="${i % 5 ? 9 : 11}" class="${i <= sec ? "lit" : ""}" transform="rotate(${i * 6} 50 50)"/>`).join("");
    return `<svg class="w-ring" viewBox="0 0 100 100" aria-hidden="true">${ticks}</svg><span class="w-rt">${time}</span><span class="w-rs">${clim || day}</span>`;
  }
  if (style === "date") return `<span class="w-day">${day}</span><span class="w-num">${d.getDate()}</span><span class="w-clim">${time}${clim ? ` &middot; ${clim}` : ""}</span>`;
  return `<span class="w-greet">${greet}</span><span class="w-date">${day}, ${date}</span><span class="w-time">${time}</span>${climLine}`;
}

// ---------- scenes (first page): four big cards, one tap runs the scene ----------
const hhmmTs = (ts) => new Date(ts * 1000).toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit" });

export function suggestedScene(list, d = new Date()) {
  const h = d.getHours();
  const hit = list.find((x) => x.hours[0] !== x.hours[1] && (x.hours[0] < x.hours[1] ? h >= x.hours[0] && h < x.hours[1] : h >= x.hours[0] || h < x.hours[1]));
  return hit && hit.id;
}

export function scenes(s) {
  const sc = s.scenes;
  if (!sc) return "";
  const now = suggestedScene(sc.list), run = sc.run;
  return sc.list.map((x) => {
    const running = run && run.id === x.id && !run.finished;
    const active = sc.active === x.id && !(run && run.id !== x.id && !run.finished);
    const sub = running ? `${run.done}/${x.steps.length}` : active ? `${ICON.check}<span>${hhmmTs(sc.last_ts)}</span>` : x.id === now ? t("Now") : "&nbsp;";
    const pct = running ? Math.round((run.done / x.steps.length) * 100) : 0;
    return `<div class="scene glass sc-${x.id}${active ? " on" : ""}${x.id === now ? " now" : ""}${running ? " running" : ""}" data-scene="${x.id}" role="button">
      <span class="ic">${ICON[x.icon]}</span><span class="sn">${esc(tn(x.id, x.name))}</span><span class="ss">${sub}</span>
      ${running ? `<i class="pg" style="width:${pct}%"></i>` : ""}</div>`;
  }).join("");
}

// Vacation lives with the scenes: opens the Vacation app (vacation.js).
export const vacationScene = (s) => `<div class="scene glass${s.vacation?.on ? " on" : ""}" data-go="vacation" role="button">
  <span class="ic">${ICON.plane}</span><span class="sn">${esc(t("Vacation"))}</span><span class="ss">${s.vacation?.on ? t("On") : "&nbsp;"}</span></div>`;

export function sceneHead(s, id) {
  const x = s.scenes.list.find((y) => y.id === id);
  return `<span class="ic sc-${id}">${ICON[x.icon]}</span><h1>${esc(tn(x.id, x.name))}</h1>`;
}

// The scene "app": each step lights up as the hub does it.
export function sceneApp(s, id) {
  const x = s.scenes.list.find((y) => y.id === id), run = s.scenes.run;
  const mine = run && run.id === id;
  const steps = x.steps.map((st, i) => {
    const cls = !mine ? (s.scenes.active === id ? "done" : "") : run.failed.includes(i) ? "fail" : i < run.done ? "done" : i === run.done ? "doing" : "";
    return `<div class="step ${cls}"><span class="ic">${ICON[st.icon]}<b>${cls === "fail" ? "!" : ICON.check}</b></span><span>${esc(th(st.label))}</span></div>`;
  }).join("");
  const done = mine ? run.finished : s.scenes.active === id;
  const failed = mine && run.failed.length;
  return `<div class="scene-run sc-${id}"><div class="steps">${steps}</div>
    <div class="sr-foot">${done ? (failed ? `<span class="bad">${t("{n} failed", { n: failed })}</span>` : `${ICON.check} ${t("Done")}`) : "&nbsp;"}</div>
    <button class="off" data-cmd="scene.run" data-args="${esc(JSON.stringify({ id }))}">${t("Again")}</button></div>`;
}

// Scene steps that name two devices (hub hub/homie): "Kitchen, bathroom", "Coffee, hood".
addTexts({
  ro: { "Kitchen, bathroom": "Bucătărie, baie", "Coffee, hood": "Cafea, hotă" },
});
