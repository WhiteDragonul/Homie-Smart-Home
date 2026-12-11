// UI core: commands, alerts, full-screen moments (medication, "Are you OK?", emergency), button handling,
// WebSocket, and the one place that maps the hub's state and commands to the names the screens use.
import { esc } from "./cards/util.js";
import { t, th, locale } from "./i18n.js";


const $ = (s) => document.querySelector(s);

// Rooms: the hub uses English ids, the screens (photos, house plan, texts) the Romanian ones.
const RO = { living: "living", kitchen: "bucatarie", bedroom: "dormitor", bathroom: "baie", hallway: "hol" };
const EN = Object.fromEntries(Object.entries(RO).map(([en, ro]) => [ro, en]));
const ro = (r) => RO[r] || r, en = (r) => EN[r] || r;
const ICONS = { living: "sofa", kitchen: "coffee", bedroom: "bed", bathroom: "bath", hallway: "door" };
const byRoom = (o, f) => Object.fromEntries(Object.entries(o || {}).map(([r, v]) => [ro(r), f(v)]));

// The screens' names for hub commands. Returns [cmd, args], or null for a command the hub no longer has.
function toHub(cmd, a) {
  if (a.room) a = { ...a, room: en(a.room) };
  if (a.device === "music" && a.value === "natura") a = { ...a, value: "nature" };
  const step = (x) => { const m = toHub(x.cmd, x.args || {}); return { ...x, cmd: m[0], args: m[1] }; };   // actions inside a scene / rule
  switch (cmd) {
    case "scene.save": return [cmd, { ...a, steps: (a.steps || []).map(step) }];
    case "rule.save": return [cmd, { ...a, then: (a.then || []).map(step) }];
    case "sim.set": return ["device.set", a.device === "thermostat" ? { ...a, device: "target" } : a];
    case "chat.ask": case "assistant.ask": return ["homie.ask", { text: a.text ?? a.question }];
    case "assistant.clear": case "assistant.forget": return ["homie.clear", {}];
    case "rule.parse": return ["homie.ask", { text: a.text }];
    case "decisions.set": return ["assist.set", a];
    case "saver.config": return ["energy.config", "enabled" in a ? { saver: a.enabled } : a];
    case "inactivity.config": return ["wellbeing.config", a];
    case "inactivity.ok": return ["wellbeing.ok", a];
    case "lang.set": case "scene.run": case "light.set": case "device.set": return [cmd, a];
  }
  return /^(tts|wallpaper|speaker|behavior\.demo|assistant\.config|device\.(accept|reject|remove))/.test(cmd) ? null : [cmd, a];
}

export async function send(cmd, args = {}) {
  const m = toHub(cmd, args || {});
  if (!m) return { ok: true };
  const res = await fetch("/api/command", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ cmd: m[0], args: m[1] }) });
  if (res.status === 401) location.replace(location.pathname);   // session expired: back to the login screen of this page
  return res.json();
}

export async function post(path, body = {}) {
  await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
}

// Write innerHTML only when it really changed: a sensor update every few seconds must not
// rebuild buttons under the user's finger (a tap that lands during a rebuild is lost).
export function setHTML(el, html) {
  if (el._html !== html) { el.innerHTML = html; el._html = html; }
}

// Alert banners: the page behind them is blurred; a non-critical one goes away by itself after 30 s (the hub keeps it).
const BANNER_MS = 30000, seen = new Map();
let bannerTimer = null;
export function renderAlerts(s) {
  const now = Date.now();
  s.alerts.forEach((a) => { if (!seen.has(a.id)) seen.set(a.id, now); });
  const shown = s.alerts.filter((a) => a.level === "critical" || now - seen.get(a.id) < BANNER_MS);
  setHTML($("#alerts"), shown.map((a) =>
    `<div class="alert ${a.level}"><span>${esc(th(a.text))}</span><button data-ack="${a.id}">OK</button></div>`).join(""));
  clearTimeout(bannerTimer);
  const next = Math.min(...shown.filter((a) => a.level !== "critical").map((a) => seen.get(a.id) + BANNER_MS - now));
  if (Number.isFinite(next)) bannerTimer = setTimeout(() => renderAlerts(s), next + 50);
}

// Gas alarm sound, like a home gas detector: piezo-like ~3.2 kHz beeps, three short ones then a pause, for as long
// as the sensor reports gas (not tied to the 112 call). Generated with WebAudio: no files, works air-gapped.
let beeper = null;
function gasBeeper(on) {
  if (!on) { if (beeper) { beeper.stop(); beeper = null; } return; }
  if (beeper) return;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return;
  const ctx = new Ctx(), osc = ctx.createOscillator(), gain = ctx.createGain();
  osc.type = "square";
  osc.frequency.value = 3200;
  gain.gain.value = 0;
  osc.connect(gain).connect(ctx.destination);
  osc.start();
  const cycle = () => {  // beep-beep-beep, pause (1.5 s)
    const t0 = ctx.currentTime + 0.02;
    for (let i = 0; i < 3; i++) {
      gain.gain.setValueAtTime(0.12, t0 + i * 0.2);
      gain.gain.setValueAtTime(0, t0 + i * 0.2 + 0.1);
    }
  };
  cycle();
  const timer = setInterval(cycle, 1500);
  ctx.resume?.();
  beeper = { stop() { clearInterval(timer); gain.gain.cancelScheduledValues(ctx.currentTime); gain.gain.setValueAtTime(0, ctx.currentTime); setTimeout(() => ctx.close(), 100); } };
}

// Gas: full-screen warning like an apartment gas detector. The hub closes the valve and keeps `gas.ringing` true until
// someone taps "Stop the alarm" (gas.silence), even if the gas already went down. The valve is reopened from the kitchen.
function renderGas(s) {
  const g = s.gas || {}, el = $("#gasalarm");
  if (!el) return;
  const on = !!g.ringing && !(s.emergency || {}).active;  // a 112 countdown the user started takes the screen
  gasBeeper(!!g.ringing);
  el.hidden = !on;
  document.body.classList.toggle("gas-on", on);
  if (!on) { el.dataset.key = ""; return; }
  const key = `${g.valve}|${g.alarm}`;
  if (el.dataset.key !== key) {
    el.dataset.key = key;
    el.innerHTML = `<div class="ga-icon">${GAS_ICON}</div>
      <div class="em-title">${t(g.alarm ? "Gas detected" : "Gas gone, alarm still on")}</div>
      <div class="ga-valve${g.valve === "closed" ? " ok" : ""}">${t(g.valve === "closed" ? "Gas valve closed" : "Closing the gas valve...")}</div>
      <ul class="ga-tips"><li>${t("Open the windows")}</li><li>${t("Do not switch lights or flames on")}</li><li>${t("Leave the house if the smell stays")}</li></ul>
      <div class="em-meta">${t("gas")} <span id="ga-lvl"></span> &middot; ${t("the valve stays closed until you open it from the Kitchen")}</div>
      <div class="em-btns"><button data-cmd="gas.silence" class="em-cancel">${t("Stop the alarm")}</button>
      <button data-cmd="emergency.start" data-args='{"reason":"gas"}' class="em-call">${t("Call 112")}</button></div>`;
  }
  el.querySelector("#ga-lvl").textContent = g.level ?? "-";
}
const GAS_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3c1 3 5 5 5 10a5 5 0 0 1-10 0c0-3 2-4 2-6 1.5 1 2 2 2 3 1-2 1-4 1-7z"/></svg>';

export function renderEmergency(s) {
  const e = s.emergency || {};
  const el = $("#emergency");
  el.hidden = !e.active;
  document.body.classList.toggle("em-on", !!e.active);   // alarms.css: small alerts never cover the 112 screen
  renderGas(s);
  if (!e.active) return;
  const key = `${e.reason}|${e.called}`;
  if (el.dataset.key !== key) {  // rebuild only when it changes, so a tap on the button is never lost
    el.dataset.key = key;
    const g = s.gas || {}, c = s.climate || {};
    const title = { sos: t("Calling 112"), gas: t("Gas detected"), inactivity: t("No movement for a long time"),
      medication: t("Critical medication missed") }[e.reason] || t("Emergency");
    const meta = `${new Date().toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit" })} &middot; ${t("gas")} ${esc(g.level ?? "-")} &middot; ${esc(c.temp_c ?? "-")}°C`;
    el.innerHTML = (e.called
      ? `<div class="em-title">${t("112 called")}</div><div class="em-ring done"><span class="em-n">112</span></div>
        <div class="em-sub">${t("Help is on the way. Stay calm.")}</div><div class="em-meta">${meta}</div>
        <div class="em-btns"><button data-cmd="emergency.cancel" class="em-cancel">${t("Close")}</button></div>`
      : `<div class="em-title">${title}</div>
        <div class="em-ring"><span class="em-n" id="left"></span><small>${t("seconds")}</small></div>
        <div class="em-sub">${["sos", "gas"].includes(e.reason) ? t("The front door opens for rescuers.") : ""}</div>
        <div class="em-meta">${meta}</div>
        <div class="em-btns"><button data-cmd="emergency.confirm" class="em-call">${t("Call now")}</button>
        <button data-cmd="emergency.cancel" class="em-cancel">${t("Cancel call")}</button></div>`);
  }
  const left = el.querySelector("#left");
  if (left) {  // counted by the hub, not by this clock
    left.textContent = e.remaining_s ?? 0;
    el.querySelector(".em-ring").style.setProperty("--p", (e.remaining_s ?? 0) / 30);
  }
}

// Full-screen medication reminder (first ringing dose). Inactivity and emergency overlays sit on top of it.
export function renderMed(s) {
  const d = ((s.medication || {}).due || []).find((x) => x.ringing);
  const el = $("#med");
  el.hidden = !d;
  if (!d) return;
  const key = `${d.med_id}|${d.time}|${d.reminders}`;
  if (el.dataset.key === key) return;  // rebuild only when it changes, so a tap on "Am luat" is never lost
  el.dataset.key = key;
  el.innerHTML = `<img class="med-img" src="img/icons/pill.webp" alt=""><div class="med-when">${t("Medication time")}</div>
    <div class="big med-name">${esc(d.name)}</div><div class="med-note">${esc(d.note || "")}</div>
    <div class="muted">${t("Scheduled at {t}", { t: esc(d.time) })}${d.reminders > 1 ? ` &middot; ${t("reminder {n}", { n: d.reminders })}` : ""}${d.critical ? ` &middot; ${t("critical")}` : ""}</div>
    <div class="med-btns"><button data-cmd="med.taken" data-args="${esc(JSON.stringify({ med_id: d.med_id, time: d.time }))}" class="ok">&#10003; ${t("Took it")}</button>
    <button data-cmd="med.snooze" class="off">${t("Later")}</button></div>`;
}

// Full-screen intercom: photo, visitor, big Open / Refuse. Medication, "Are you OK?" and
// emergency overlays sit on top of it.
export function renderIntercom(s) {
  const ic = s.intercom || {};
  const el = $("#intercom");
  if (!el) return;
  el.hidden = !ic.ringing;
  if (!ic.ringing) {   // empty it: an <img> left on the live stream would keep the camera running
    if (el.dataset.key) { el.innerHTML = ""; el.dataset.key = ""; }
    clearTimeout(icLiveTimer);
    return;
  }
  const cam = !!s.camera?.available;
  const key = `${ic.since}|${ic.photo}|${cam}`;
  if (el.dataset.key === key) return;  // rebuild only when it changes, so a tap is never lost
  el.dataset.key = key;
  el.innerHTML = `<div class="ic-card">
    <div class="ic-bell"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20a2 2 0 0 0 4 0"/></svg></div>
    <h2>${t("Someone is at the door")}</h2>
    ${ic.visitor ? `<p class="ic-who">${esc(ic.visitor)}</p>` : ""}
    <div class="ic-view">${ic.photo ? `<img src="/api/photos/${esc(ic.photo)}" alt="">`
      : `<div class="ic-nocam"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 8h12v8H3z"/><path d="m15 11 6-3v8l-6-3"/></svg>${t(cam ? "Starting the camera..." : "Camera unavailable")}</div>`}</div>
    <div class="ic-btns"><button data-cmd="intercom.reject" class="ic-no">${t("Refuse")}</button>
    <button data-cmd="intercom.open" class="ic-yes">${t("Open the door")}</button></div></div>`;
  // Live view once the ring photo is taken (the camera has one user at a time: the stream would block the snapshot),
  // or after a few seconds if the photo never comes. The ring photo stays underneath if the stream fails.
  clearTimeout(icLiveTimer);
  if (cam) icLiveTimer = setTimeout(() => {
    const v = el.querySelector(".ic-view");
    if (!v || el.hidden) return;
    const img = new Image();
    img.alt = "";
    img.onload = () => { v.replaceChildren(img); v.insertAdjacentHTML("beforeend", `<span class="ic-live">${esc(t("Live"))}</span>`); };
    img.src = "/api/camera/stream";
  }, ic.photo ? 0 : 4000);
}
let icLiveTimer = 0;

export function renderOverlays(s) {
  renderAlerts(s);
  renderIntercom(s);
  renderMed(s);
  renderEmergency(s);
}

export const ERRORS = {
  bad_args: "Invalid value",
  timeout: "Arduino did not answer",
  gas_present: "The gas valve stays closed while gas is detected",
  unlock_needs_person: "A rule cannot unlock the door: only a person can",
  disarm_needs_person: "A rule cannot turn the alarm off: only a person can",
  busy: "The assistant is already answering",
  assistant_off: "The assistant is off",
  bad_question: "Invalid question",
  lang_unsupported: "Free questions are in English or Romanian only",
  backup_failed: "Backup failed",
  not_kiosk: "Works only on the Pi",
};

export function toast(text) {
  const el = document.createElement("div");
  el.className = "toast";
  el.textContent = text;
  document.body.append(el);
  setTimeout(() => el.remove(), 3500);
}

// Buttons anywhere: data-ack (alert OK), data-cmd (hub command), data-dev (fake sensor event), data-ui (full-screen editor).
export async function handleButton(ev, getState) {
  const b = ev.target.closest("button");
  if (!b) return false;
  if (b.dataset.ack) { post(`/api/alerts/${b.dataset.ack}/ack`); return true; }
  if (b.dataset.cmd) {
    b.classList.add("wait");   // instant feedback while the hub (and the Arduino) answer
    const r = await send(b.dataset.cmd, b.dataset.args ? JSON.parse(b.dataset.args) : {}).finally(() => b.classList.remove("wait"));
    if (r && r.ok === false) toast(ERRORS[r.err] ? t(ERRORS[r.err]) : t("Command refused ({e})", { e: r.err }));
    return true;
  }
  if (b.dataset.dev) { post("/api/dev/event", JSON.parse(b.dataset.dev)); return true; }
  if (b.dataset.ui) { (await import(`./editors/${b.dataset.ui}.js`)).open({ getState, send }); return true; }
  return false;
}

export function initA11y(btn) {
  if (btn) btn.onclick = () => {
    document.body.classList.toggle("a11y");
    try { localStorage.setItem("a11y", document.body.classList.contains("a11y") ? "1" : ""); } catch {}
  };
  try { if (localStorage.getItem("a11y")) document.body.classList.add("a11y"); } catch {}
}

// onState(state) on every update, onDown() when the hub connection drops (reconnects every second).
// The hub's state in the shape the screens read.
export function view(s) {
  const d = s.devices, w = s.wellbeing || {}, e = s.energy, h = s.homie || {}, a = s.assist || {};
  const [sh, sm] = (w.sleep_start || "22:00").split(":").map(Number), [eh, em] = (w.sleep_end || "07:00").split(":").map(Number);
  const now = new Date(), min = now.getHours() * 60 + now.getMinutes(), from = sh * 60 + sm, to = eh * 60 + em;
  const sleeping = from > to ? min >= from || min < to : min >= from && min < to;
  const alert = w.stage === "caregiver" || w.stage === "emergency";
  const last = s.door.last || {};
  const ring = s.intercom.ringing;
  const history = (h.history || []).map((x) => ({ ...x, q: x.q ?? x.text, reply: x.reply ?? x.answer }));
  return {
    ...s,
    sim: { ...d, thermostat: d.ac.target, music: d.music === "nature" ? "natura" : d.music,
           lights: byRoom(d.lights, (l) => l.on), curtains: byRoom(d.curtains, (v) => v) },
    lights: byRoom(d.lights, (l) => ({ brightness: l.brightness, color: l.color })),
    rooms: { ...s.rooms, where: s.rooms.where && ro(s.rooms.where), pir_room: ro(s.rooms.pir_room),
             list: s.rooms.list.map((r) => ({ ...r, id: ro(r.id), icon: ICONS[r.id],
                                              accessories: r.accessories.flatMap((x) => (x === "ac" ? ["thermostat", "climate"] : [x])) })) },
    inactivity: { ...w, last_room: w.last_room && ro(w.last_room), stage: alert ? w.stage : null, sleeping, notes: [],
                  status: alert ? "alert" : "ok", today: { wake: null, usual_wake: w.usual_wake } },
    door: { locked: s.door.locked, last_uid: last.card ?? null, last_granted: last.granted ?? null, last_ts: last.ts ?? null, name: last.name },
    intercom: { ...s.intercom, ringing: !!ring, visitor: ring?.visitor ?? null, photo: ring?.photo ?? null, since: ring?.since ?? null, cards: s.intercom.names },
    decisions: { ...s.decisions, ...a, dark: null, say: s.voice || { id: 0, text: "" },
                 items: s.decisions.items.map((i) => ({ ts: i.ts, sensor: "", trigger: i.why, action: i.action })) },
    chat: { history, ...(history[history.length - 1] || {}) },
    assistant: { available: !!h.llm, enabled: true, busy: !!h.busy, history },
    saver: { ...e.saver, price: e.price, today_wh: e.today_wh, today_lei: e.today_wh / 1000 * e.price,
             week_wh: e.week.reduce((x, y) => x + y.wh, 0), week_lei: e.week.reduce((x, y) => x + y.wh, 0) / 1000 * e.price,
             saving: e.saver.off },
    energy: { ...e, power_w: e.watts, days: e.week, hourly_wh: [], estimated: true,
              devices: Object.entries(e.by_device || {}).map(([id, wh]) => ({ id, name: id, watts: e.rated[id] || 0, on: !!d[id], today_wh: wh })) },
    ids: { ...s.ids, scans: s.ids.counts.scan || 0, login_fails: s.ids.counts.login || 0, floods: s.ids.counts.flood || 0,
           usb: s.ids.counts.usb || 0, exfil: s.ids.counts.out_drop || 0 },
    kiosk: { available: true },
    tts: { voice: "female", voices: [], ro: true },
  };
}

export function connect(onState, onDown) {
  const ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`);
  ws.onmessage = (m) => onState(view(JSON.parse(m.data).state));
  ws.onclose = (ev) => {
    if (ev.code === 4401) return location.replace(location.pathname);   // not logged in (or not paired): the login screen decides
    onDown?.(); setTimeout(() => connect(onState, onDown), 1000);
  };
}
