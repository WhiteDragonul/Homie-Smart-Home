// Apple Home style pages: Home (status, scenes, every room as a swipeable page of tiles), Care, Pets, Security.
// Tiles: tap the icon = on/off; tap the rest = controls (brightness, curtain position, thermostat). Nothing to set up:
// rooms and accessories come preset from the hub (hub/homie).
import { send, setHTML } from "./core.js";
import { ICON, suggestedScene } from "./tiles.js";
import { esc } from "./cards/util.js";
import { t, tn, locale } from "./i18n.js";
import { DI, head, slider, toggle, chip, ruleOf, saveRule, pickTime } from "./devpage.js";

const svg = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
export const IC = {
  ...ICON,
  sofa: svg('<path d="M4 11V8a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v3"/><path d="M2 13a2 2 0 0 1 4 0v2h12v-2a2 2 0 0 1 4 0v5H2z"/><path d="M5 18v2M19 18v2"/>'),
  bed: svg('<path d="M3 18V6M3 13h18v5M21 18v-3a3 3 0 0 0-3-3h-7v1"/><circle cx="7" cy="10" r="1.6"/>'),
  bath: svg('<path d="M3 12h18v3a5 5 0 0 1-5 5H8a5 5 0 0 1-5-5z"/><path d="M6 12V5a2 2 0 0 1 4 0"/><path d="M7 20l-1 2M17 20l1 2"/>'),
  door: svg('<path d="M6 21V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v17M3 21h18"/><circle cx="14.5" cy="12" r=".9"/>'),
  paw: svg('<circle cx="7" cy="10" r="1.8"/><circle cx="11" cy="6.5" r="1.8"/><circle cx="16" cy="7.5" r="1.8"/><circle cx="18.5" cy="12" r="1.6"/><path d="M8.5 17.5c0-2.5 2-4.5 4-4.5s4 2 4 4.5c0 1.6-1.4 2.5-3 2-1-.3-1.5-.3-2.5 0-1.6.5-2.5-.4-2.5-2z"/>'),
  drop: svg('<path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z"/>'),
  lamp: svg('<path d="M8 3h8l3 8H5zM12 11v7M8 21h8"/>'),
  moon: svg('<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>'),
  mirror: svg('<circle cx="12" cy="10" r="7"/><path d="M9 21h6M12 17v4"/>'),
  towel: svg('<path d="M6 3v18M18 3v18M6 7h12M6 11h12M6 15h12M6 19h12"/>'),
  hood: svg('<path d="M10 3h4v6l6 6H4l6-6zM8 19h.01M12 19h.01M16 19h.01"/>'),
  flame: svg('<path d="M12 3c1 3 5 5 5 10a5 5 0 0 1-10 0c0-3 2-4 2-6 1.5 1 2 2 2 3 1-2 1-4 1-7z"/>'),
  walk: svg('<circle cx="13" cy="4.5" r="1.8"/><path d="M10 21l2-6-2-3 1-4 3 3 3 1M8 12l1-4M12 15l3 6"/>'),
  bowl: svg('<path d="M3 12h18a9 9 0 0 1-18 0zM8 8c0-2 1-2 1-4M12 8c0-2 1-2 1-4M16 8c0-2 1-2 1-4"/>'),
  power: svg('<path d="M12 3v9M6.3 6.3a8 8 0 1 0 11.4 0"/>'),
  phone: svg('<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/>'),
};
const act = (cmd, args = {}) => `data-cmd="${cmd}" data-args="${esc(JSON.stringify(args))}"`;
const ago = (ts) => {
  if (!ts) return t("not yet");
  const m = Math.round((Date.now() / 1000 - ts) / 60);
  return m < 1 ? t("now") : m < 60 ? t("{n} min ago", { n: m }) : t("{n} h ago", { n: Math.round(m / 60) });
};
const temp = (c) => (c.stale || c.temp_c == null ? "--" : Math.round(c.temp_c)) + "&deg;";
const room = (r) => esc(tn(r));
const COFFEE = { off: "Off", brewing: "Brewing...", ready: "Ready" };
const MUSIC = [null, "radio", "jazz", "natura"];

// ---------- accessory tiles ----------
// [icon, name, status, on, toggle [cmd, args] | null, detail kind?, colour?] for one accessory of one room
function acc(s, r, a) {
  const sim = s.sim;
  switch (a) {
    case "light": {
      const on = sim.lights[r], L = s.lights[r] || {};
      return ["bulb", t("Light"), on ? `${L.brightness ?? 100}%` : t("Off"), on, ["light.set", { room: r, on: !on }], "light", L.color];
    }
    case "curtains": {
      const v = sim.curtains[r];
      return ["curtains", t(r === "bucatarie" ? "Sheer curtain" : "Curtains"), v ? t("Open {n}%", { n: v }) : t("Closed"), v > 0, ["sim.set", { device: "curtains", room: r, value: v ? 0 : 100 }], "curtains"];
    }
    case "tv": return ["tv", t("TV"), t(sim.tv ? "On" : "Off"), sim.tv, ["sim.set", { device: "tv", value: !sim.tv }]];
    case "music": {
      const next = MUSIC[(MUSIC.indexOf(sim.music ?? null) + 1) % MUSIC.length];
      return ["music", t("Music"), sim.music ? esc(tn(sim.music)) : t("Off"), !!sim.music, ["sim.set", { device: "music", value: next }]];
    }
    case "coffee": return ["coffee", t("Coffee"), t(COFFEE[sim.coffee] || "Off"), sim.coffee !== "off", ["sim.set", { device: "coffee", value: sim.coffee === "off" }]];
    case "thermostat": return ["thermo", t("Heating"), t("Set to {n}°", { n: sim.thermostat }), true, null, "thermostat"];
    case "climate": return ["drop", t("Air"), `${temp(s.climate)} &middot; ${esc(s.climate.humidity ?? "--")}%`, false, null];
    case "lamps": return ["lamp", t("Bedside lamps"), t(sim.lamps ? "On" : "Off"), sim.lamps, ["sim.set", { device: "lamps", value: !sim.lamps }]];
    case "nightlight": return ["moon", t("Night light"), t(sim.nightlight ? "On" : "Off"), sim.nightlight, ["sim.set", { device: "nightlight", value: !sim.nightlight }]];
    case "mirror": return ["mirror", t("Mirror light"), t(sim.mirror ? "On" : "Off"), sim.mirror, ["sim.set", { device: "mirror", value: !sim.mirror }]];
    case "towel": return ["towel", t("Towel rail"), t(sim.towel ? "Heating" : "Off"), sim.towel, ["sim.set", { device: "towel", value: !sim.towel }]];
    case "hood": return ["hood", t("Hood"), t(sim.hood ? "On" : "Off"), sim.hood, ["sim.set", { device: "hood", value: !sim.hood }]];
    case "door": return [s.door.locked ? "lock" : "unlock", t("Door"), t(s.door.locked ? "Locked" : "Unlocked"), !s.door.locked, ["lock.set", { locked: !s.door.locked }]];
    case "alarm": return ["shield", t("Alarm"), t(s.alarm.armed ? "Armed" : "Off"), s.alarm.armed, ["alarm.set", { armed: !s.alarm.armed }]];
    case "presence": {
      const m = (s.rooms.list.find((x) => x.id === r) || {}).motion;
      return ["walk", t("Presence"), m ? t("Movement {t}", { t: ago(m) }) : t("No movement yet"), !!m && Date.now() / 1000 - m < 300, null];
    }
    case "camera": return ["camera", t("Camera"), t(s.camera.available ? "Live" : "Unavailable"), false, null, "camera"];
  }
  return null;
}

function tile(s, r, a, i) {
  const x = acc(s, r, a);
  if (!x) return "";
  const [icon, name, sub, on, tog, detail, color] = x;
  const hot = s.gas.alarm && a === "gas";
  const iconBtn = tog ? `<button class="plain h-ti" ${act(tog[0], tog[1])}>${IC[icon]}</button>` : `<span class="h-ti">${IC[icon]}</span>`;
  const body = detail === "camera" ? 'data-go="camera"' : detail ? `data-detail="${detail}" data-room="${esc(r)}"` : tog ? act(tog[0], tog[1]) : "";
  return `<div class="h-tile${on ? " on" : ""}${hot ? " hot" : ""} t-${a}" style="--i:${i}${color ? `;--lc:${esc(color)}` : ""}">
      ${iconBtn}<button class="plain h-tb" ${body}><b>${name}</b><span>${sub}</span></button></div>`;
}

// Controls of one room (full-screen room view): every accessory except the read-only ones.
export function roomControls(s, id) {
  const r = (s.rooms.list || []).find((x) => x.id === id);
  if (!r) return "";
  const tiles = r.accessories.filter((a) => !["presence", "climate"].includes(a)).map((a, i) => tile(s, id, a, i));
  if (id === "bucatarie") {  // gas valve: closed by the gas detector, reopened here once the air is clean
    const open = s.gas.valve !== "closed";
    tiles.push(`<div class="h-tile${open ? " on" : ""}${s.gas.alarm ? " hot" : ""} t-gasvalve" style="--i:${tiles.length}">
      <button class="plain h-ti" ${act("gas.valve", { open: !open })}>${IC.flame}</button>
      <button class="plain h-tb" ${act("gas.valve", { open: !open })}><b>${t("Gas valve")}</b><span>${t(open ? "Open" : "Closed")}</span></button></div>`);
  }
  return tiles.join("");
}

// ---------- Home ----------
let cur = null;           // room shown in the pager
function statusChips(s) {
  const lit = Object.values(s.sim.lights).filter(Boolean).length;
  const w = s.inactivity || {}, p = s.pets || {};
  const chip = (go, icon, label, val, cls = "") => `<button class="plain h-st ${cls}" data-go="${go}"><i>${IC[icon]}</i><span>${label}<b>${val}</b></span></button>`;
  return chip("security", "thermo", t("Climate"), `${temp(s.climate)} &middot; ${esc(s.climate.humidity ?? "--")}%`) +
    (lit ? `<button class="plain h-st lit" ${act("light.set", { room: "all", on: false })}><i>${IC.bulb}</i><span>${t("Lights")}<b>${t("{n} on", { n: lit })}</b></span></button>`
      : chip("energy", "bulb", t("Lights"), t("All off"))) +
    chip("security", s.door.locked ? "lock" : "unlock", t("Security"), t(s.alarm.armed ? "Armed" : s.door.locked ? "Locked" : "Unlocked"), s.door.locked ? "" : "warn") +
    chip("care", "heart", t("Wellbeing"), t(w.status === "alert" ? "Needs help" : w.status === "watch" ? "Check" : "Normal"), w.status === "alert" ? "bad" : w.status === "watch" ? "warn" : "good") +
    chip("pets", "paw", esc(p.name || t("Pet")), p.last_seen ? ago(p.last_seen) : t("not seen"));
}

function scenesRow(s) {
  const sc = s.scenes, nowId = suggestedScene(sc.list);
  return sc.list.map((x) => `<button class="plain h-sc${x.id === nowId ? " now" : ""}${sc.active === x.id ? " on" : ""}" ${act("scene.run", { id: x.id })}>
      <i>${IC[x.icon] || IC.sparkle}</i>${esc(tn(x.id, x.name))}</button>`).join("");
}

function roomPage(s, r) {
  const has = (a) => r.accessories.includes(a);
  const anyOn = s.sim.lights[r.id] || (has("tv") && s.sim.tv) || (has("music") && s.sim.music) || (has("coffee") && s.sim.coffee !== "off")
    || ["hood", "lamps", "nightlight", "mirror", "towel"].some((d) => has(d) && s.sim[d]);
  const here = s.rooms.where === r.id, n = r.accessories.length;
  const cols = n <= 2 ? n : n === 4 ? 2 : 3, fill = (cols - (n % cols)) % cols;  // last tile stretches: no empty holes
  return `<div class="h-rh"><i>${IC[r.icon]}</i><b>${room(r.id)}</b>
      <span class="muted">${r.motion ? t("Movement {t}", { t: ago(r.motion) }) : ""}${here ? ` &middot; ${t("someone is here")}` : ""}</span>
      ${anyOn ? `<button class="plain h-off" ${act("room.off", { room: r.id })}>${IC.power}${t("All off")}</button>` : ""}</div>
    <div class="h-tiles" style="--cols:${cols};--span:${1 + fill}">${r.accessories.map((a, i) => tile(s, r.id, a, i)).join("")}</div>`;
}

function skeleton(el, rooms, full) {
  el.replaceChildren();
  const div = (cls) => { const d = document.createElement("div"); d.className = cls; el.append(d); return d; };
  if (full) { div("h-hstat"); div("h-hsc"); }
  const tabs = div("h-rtabs"), pager = div("h-pager");
  tabs.dataset.lens = "rooms";   // liquid glass drop under the selected room (liquid.js)
  for (const r of rooms) {
    const b = document.createElement("button");
    b.className = "plain h-rt";
    b.dataset.roomTab = r.id;
    b.append(document.createElement("span"));
    tabs.append(b);
    const p = document.createElement("section");
    p.className = "h-rp";
    p.dataset.roomPage = r.id;
    pager.append(p);
  }
  pager.addEventListener("scroll", () => {
    const i = Math.round(pager.scrollLeft / pager.clientWidth);
    if (rooms[i] && rooms[i].id !== cur) { cur = rooms[i].id; markTab(el); }
  }, { passive: true });
  requestAnimationFrame(() => showRoom(el, cur, false));
}

export function home(s, el, full = true) {
  const rooms = s.rooms.list;
  if (!cur || !rooms.some((r) => r.id === cur)) cur = rooms[0].id;
  const key = rooms.map((r) => r.id).join() + full;
  if (el.dataset.built !== key) { el.dataset.built = key; skeleton(el, rooms, full); }  // built once: redraws never reset the swipe
  if (full) {
    setHTML(el.querySelector(".h-hstat"), statusChips(s));
    setHTML(el.querySelector(".h-hsc"), scenesRow(s));
  }
  for (const r of rooms) {
    el.querySelector(`[data-room-tab="${r.id}"] span`).textContent = tn(r.id);
    setHTML(el.querySelector(`[data-room-page="${r.id}"]`), roomPage(s, r));
  }
  markTab(el);
  return null;
}
let roomCb = null;         // called with the shown room id (Rooms app banner)
export const onRoom = (fn) => { roomCb = fn; };
function markTab(el) {
  for (const b of el.querySelectorAll("[data-room-tab]")) b.classList.toggle("on", b.dataset.roomTab === cur);
  if (roomCb) roomCb(cur);
}
// Rooms app (HomePod home): only the room tabs and the swipeable pages, no status chips or scenes.
export const rooms = (s, el) => home(s, el, false);
export function showRoom(el, id, smooth = true) {
  const p = el.querySelector(`[data-room-page="${id}"]`);
  if (!p) return;
  cur = id;
  p.parentNode.scrollTo({ left: p.offsetLeft - p.parentNode.offsetLeft, behavior: smooth ? "smooth" : "auto" });
  markTab(el);
}

// ---------- tile controls (sheet): brightness, curtain position, thermostat ----------
export function detail(s, kind, r) {
  const head = (icon, name) => `<header><i>${IC[icon]}</i><b>${room(r)} &middot; ${name}</b><button class="plain h-x" data-sheet-close>&times;</button></header>`;
  if (kind === "light") {
    const on = s.sim.lights[r], L = s.lights[r] || {};
    return head("bulb", t("Light")) + `<img class="h-lamp${on ? " on" : ""}" src="img/lamp.webp" alt="" style="--b:${on ? L.brightness / 100 : 0}"><div class="h-vs"><input type="range" min="0" max="100" value="${on ? L.brightness : 0}" data-range="light" data-room="${esc(r)}"><b>${on ? L.brightness + "%" : t("Off")}</b></div>
      <div class="h-sw"><button class="plain h-pw${on ? " on" : ""}" ${act("light.set", { room: r, on: !on })}>${IC.power}</button></div>`;
  }
  if (kind === "curtains") {
    const v = s.sim.curtains[r];
    return head("curtains", t("Curtains")) + `<div class="h-vs"><input type="range" min="0" max="100" step="10" value="${v}" data-range="curtains" data-room="${esc(r)}"><b>${v ? v + "%" : t("Closed")}</b></div>
      <div class="h-sw">${[0, 50, 100].map((n) => `<button class="plain h-pill${v === n ? " on" : ""}" ${act("sim.set", { device: "curtains", room: r, value: n })}>${n ? n + "%" : t("Closed")}</button>`).join("")}</div>`;
  }
  if (kind === "thermostat") {
    const th = s.sim.thermostat;
    return head("thermo", t("Heating")) + `<div class="h-th"><button class="plain rb" ${act("sim.set", { device: "thermostat", value: th - 1 })}>&minus;</button>
      <b>${th}&deg;</b><button class="plain rb" ${act("sim.set", { device: "thermostat", value: th + 1 })}>+</button></div>
      <p class="muted">${t("Now {n} inside", { n: temp(s.climate) })}</p>`;
  }
  return "";
}
// slider -> one command when the finger lifts (not one per pixel)
document.addEventListener("change", (ev) => {
  const i = ev.target.closest("[data-range]");
  if (!i) return;
  const v = Number(i.value), r = i.dataset.room;
  if (i.dataset.range === "light") send("light.set", v ? { room: r, brightness: v } : { room: r, on: false });
  else send("sim.set", { device: "curtains", room: r, value: v });
});

// ---------- Care: how the day is going, without pressing anything ----------
export function care(s) {
  const w = s.inactivity, m = s.medication, d = w.today || {};
  const taken = m.today.filter((x) => x.status === "taken").length, due = m.due[0];
  const warn = (w.notes || []).filter((n) => n.level === "warning").map((n) => esc(t(n.text))).join("<br>");
  const big = w.stage ? ["bad", t("Caregiver notified"), esc(t(w.text || "")), w.remaining_s != null ? t("Help is called in {n}s if nobody moves", { n: w.remaining_s }) : ""]
    : w.status === "watch" ? ["warn", t("Something to check"), warn, ""]
    : w.sleeping ? ["good", t("Sleeping"), t("Quiet hours {a}-{b}", { a: esc(w.sleep_start), b: esc(w.sleep_end) }), ""]
    : ["good", t("A normal day"), t("All good."), ""];
  const row = (icon, label, val, cls = "") => `<div class="h-kv ${cls}"><i>${IC[icon]}</i><span>${label}</span><b>${val}</b></div>`;
  return `<div class="h-carep">
    <div class="card h-well ${big[0]}"><i class="h-wi">${IC.heart}</i><b>${big[1]}</b><p>${big[2]}</p>${big[3] ? `<small>${big[3]}</small>` : ""}
      ${w.stage ? `<button class="plain h-okc" ${act("inactivity.ok")}>${IC.phone}${t("Caregiver: I'm handling it")}</button>` : ""}</div>
    <div class="card h-day"><b>${t("Today")}</b>
      ${row("sunrise", t("Up since"), d.wake ? esc(d.wake) : t("not yet"), !d.wake && !w.sleeping ? "warn" : "")}
      ${row("clock", t("Usually up by"), esc(d.usual_wake || w.sleep_end))}
      ${row("walk", t("Active"), t("{n} min", { n: d.active_min ?? 0 }))}
      ${row("coffee", t("Kitchen visits"), d.kitchen ?? 0, d.kitchen ? "" : "warn")}
      ${row("moon", t("Up at night"), d.night ?? 0)}
      ${row("house", t("Last seen"), w.last_room ? `${room(w.last_room)} &middot; ${ago(w.last_activity)}` : ago(w.last_activity))}</div>
    <div class="card h-pills"><b>${t("Pills")}</b>
      ${due ? `<button class="plain h-took" ${act("med.taken", { med_id: due.med_id, time: due.time })}>${IC.pill}<span>${esc(due.time)} ${esc(due.name)}</span><em>${t("Took it")}</em></button>`
        : `<div class="h-big">${taken}<small>/${m.today.length}</small></div><span class="muted">${t("taken today")}</span>`}
      <div class="h-week">${m.week.map((x) => `<i class="${x.missed ? "missed" : x.taken ? "taken" : ""}"></i>`).join("")}</div></div>
    <button class="plain card h-sos" ${act("sos.trigger")}><i>${IC.sos}</i><b>${t("SOS")}</b><span>${t("Get help")}</span></button>
  </div>`;
}

// ---------- Pets ----------
const TASK = { feed: ["bowl", "Feed"], walk: ["walk", "Walk"], litter: ["sparkle", "Litter"] };
export function pets(s) {
  const p = s.pets, a = s.alarm;
  const photo = p.photo ? `<img src="/api/photos/${esc(p.photo)}" alt="">` : `<i class="h-pi">${IC.paw}</i>`;
  const tasks = p.tasks.map((x) => `<button class="plain h-task${x.done ? " done" : x.late ? " late" : x.due ? " due" : ""}" ${act("pets.done", { task: x.id })}>
      <i>${IC[x.done ? "check" : TASK[x.kind][0]]}</i><b>${t(TASK[x.kind][1])}</b><span>${esc(x.time)}</span></button>`).join("");
  return `<div class="h-petp">
    <div class="card h-pet">${photo}<div class="h-pn"><b>${esc(p.name)}</b>
      <button class="plain h-kind" ${act("pets.set", { kind: p.kind === "dog" ? "cat" : "dog" })}>${t(p.kind === "dog" ? "Dog" : "Cat")}</button></div>
      <span>${p.last_seen ? t("Seen {t} in {r}", { t: ago(p.last_seen), r: room(p.room) }) : t("Not seen by the camera yet")}</span>
      <span class="muted">${t(p.seen_today === 1 ? "once today" : "{n} times today", { n: p.seen_today })}${p.alone_since ? ` &middot; ${t("home alone since {t}", { t: new Date(p.alone_since * 1000).toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit" }) })}` : ""}</span></div>
    <div class="h-tasks" style="--span:${1 + (3 - p.tasks.length % 3) % 3}">${tasks}</div>
    <button class="plain card h-pm${a.pet_mode ? " on" : ""}" ${act("alarm.set", { pet_mode: !a.pet_mode })}><i>${IC.shield}</i>
      <b>${t("Pet-safe alarm")}</b><span>${t(a.pet_mode ? "On: the camera tells the pet from a person" : "Off: any motion is an intruder")}</span></button>
  </div>`;
}

// ---------- Security: door, alarm, away, camera, sensors ----------
// Door in the "Smart Door Lock" style: 3D render of the lock (img/lock.webp), swipe to lock / unlock ,
// automatic locking at a time (rule lock_night). A program can never unlock: only a card or a person in the app (actions.py).
const LOCK_RULE = "lock_night";
const lockRule = (time, enabled) => saveRule(LOCK_RULE, "Program: incuie usa la {t}", time, enabled,
  [{ cmd: "lock.set", args: { locked: true }, label: "Lock the door" }]);
let secState = null;
document.addEventListener("click", (ev) => {
  const r = secState && ruleOf(secState, LOCK_RULE), time = r?.when.value || "22:30";
  if (ev.target.closest("[data-lockprog]")) lockRule(time, !r?.enabled);
  else if (ev.target.closest("[data-locktime]")) pickTime(t("Lock the door at"), time, (v) => lockRule(v, true));
});

export function doorCard(s) {
  secState = s;
  const d = s.door, r = ruleOf(s, LOCK_RULE), on = !!r?.enabled;
  const last = d.last_ts ? `${t(d.last_granted === false ? "card refused" : "last card")} ${ago(d.last_ts)}` : t("no card today");
  return `<div class="dv-card dv-door">
      <div>${head(t("Front door"), `${t("RFID card lock")} &middot; ${last}`)}
        <div class="dv-state ${d.locked ? "ok" : "warn"}">${d.locked ? DI.lock : DI.unlock}<b>${t(d.locked ? "Locked" : "Unlocked")}</b></div>
        ${d.locked ? slider("door", t("Unlock"), "lock.set", { locked: false }, DI.lock, DI.unlock)
                   : slider("door", t("Lock"), "lock.set", { locked: true }, DI.unlock, DI.lock, "go")}</div>
      <img class="dv-pic lock" src="img/lock.webp" alt="">
    </div>
    <div class="dv-card"><div class="dv-row"><b>${t("Automatic locking")}</b>${toggle("data-lockprog", on)}</div>
      <div class="dv-chips${on ? "" : " dim"}">${chip(t("Lock at"), r?.when.value || "22:30", "data-locktime")}
        <p class="muted">${t("Unlocking can't be scheduled.")}</p></div></div>`;
}

export function security(s) {
  const d = s.door, a = s.alarm, g = s.gas, aw = s.away || {};
  const back = `${String((new Date().getHours() + 4) % 24).padStart(2, "0")}:00`;  // one tap: away for ~4 h
  const big = (on, icon, name, sub, cmd, args) => `<button class="plain h-sq${on ? " on" : ""}" ${act(cmd, args)}><i>${IC[icon]}</i><b>${name}</b><span>${sub}</span></button>`;
  return `<div class="h-secp">
    ${big(a.armed, "shield", t("Alarm"), t(a.armed ? "Armed" : "Off"), "alarm.set", { armed: !a.armed })}
    ${big(aw.active, "house", t("Away"), t("Back at {t}", { t: esc(aw.active ? aw.until || "" : back) }), aw.active ? "away.stop" : "away.start", aw.active ? {} : { until: back })}
    <button class="plain h-sq h-cam" data-go="camera"><img src="img/camera.webp" alt=""><b>${t("Camera")}</b><span>${t(s.camera.available ? "Live" : "Unavailable")}</span></button>
    <div class="card h-sens">
      <div class="h-kv"><i>${IC.walk}</i><span>${t("Movement")}</span><b>${s.rooms.where ? `${room(s.rooms.where)} &middot; ` : ""}${ago(s.motion.last)}</b></div>
      <div class="h-kv ${g.alarm ? "bad" : ""}"><i>${IC.flame}</i><span>${t("Gas")}</span><b>${t(g.alarm ? "DANGER" : "Normal")}</b></div>
      <div class="h-kv"><i>${IC.lock}</i><span>${t("Last card")}</span><b>${d.last_granted === false ? t("denied") : ago(d.last_ts)}</b></div>
      <div class="h-kv"><i>${IC.thermo}</i><span>${t("Inside")}</span><b>${temp(s.climate)} &middot; ${esc(s.climate.humidity ?? "--")}%</b></div></div>
  </div>`;
}
