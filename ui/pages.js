// Pages of the touchscreen: home, one room, and the apps behind the home tiles.
// Every value from the hub goes through esc(); buttons carry data-cmd/data-args, forms data-form.
import { attr, clock, esc } from "./app.js";
import { getLang, t } from "./i18n.js";

const ROOMS = ["living", "kitchen", "bedroom", "bathroom", "hallway"];
const HOUSE_LAYER = { living: "living", kitchen: "bucatarie", bedroom: "dormitor", bathroom: "baie", hallway: "hol" };
const HOUSE_DOTS = { bedroom: [47, 24], bathroom: [79, 25], living: [31, 55], kitchen: [70, 55], hallway: [62, 78] };

// room photos: lit / dark, curtains open / drawn, plus glow layers for devices that are on
const PHOTOS = {
  living: { on: "living-full", off: "living-full-off", onShut: "living-full-closed", offShut: "living-full-off-closed",
    fx: [["living-full-tv-fx", (s) => s.devices.tv]] },
  kitchen: { on: "kitchen-full", off: "kitchen-full-off", onShut: "kitchen-full-sheer", offShut: "kitchen-full-off-sheer",
    fx: [["kitchen-full-hood-fx", (s) => s.devices.hood], ["kitchen-full-coffee-fx", (s) => s.devices.coffee !== "off"]] },
  bedroom: { on: "bedroom-full", off: "bedroom-full-off", onShut: "bedroom-full-closed", offShut: "bedroom-full-off-closed",
    fx: [["bedroom-full-lamps-fx", (s) => s.devices.lamps], ["bedroom-full-night-fx", (s) => s.devices.nightlight]] },
  bathroom: { on: "bathroom-full", off: "bathroom-full-off",
    fx: [["bathroom-full-mirror-fx", (s) => s.devices.mirror], ["bathroom-full-towel-fx", (s) => s.devices.towel]] },
  hallway: { on: "hallway-full", off: "hallway-full-off",
    fx: [["hallway-full-locked-fx", (s) => s.door.locked], ["hallway-full-unlocked-fx", (s) => !s.door.locked],
      ["hallway-full-alarm-fx", (s) => s.alarm.armed], ["hallway-full-camera-fx", (s) => s.camera?.available]] },
};

// line icons (24x24, stroke = currentColor)
const PATHS = {
  bulb: "M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10.5c.7.7 1 1.5 1 2.5h6c0-1 .3-1.8 1-2.5A6 6 0 0 0 12 3z",
  curtains: "M3 3h18M5 3v18M19 3v18M5 3c2 6 4 9 6 18M19 3c-2 6-4 9-6 18",
  tv: "M3 5h18v12H3zM8 21h8",
  music: "M9 18V5l12-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM21 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0z",
  thermo: "M14 14.8V4a2 2 0 0 0-4 0v10.8a4 4 0 1 0 4 0z",
  coffee: "M4 8h13v6a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5zM17 10h2a2 2 0 0 1 0 4h-2M8 2v3M12 2v3",
  fan: "M12 12a3 3 0 1 0 0-.01M12 9c0-4 4-6 6-4s0 6-3 7M9 12c-4 0-6 4-4 6s6 0 7-3M15 12c4 0 6-4 4-6M12 15c0 4-4 6-6 4",
  lamp: "M8 3h8l3 8H5zM12 11v8M8 21h8",
  moon: "M21 13A9 9 0 1 1 11 3a7 7 0 0 0 10 10z",
  mirror: "M12 2a6 8 0 1 0 0 16 6 8 0 0 0 0-16zM12 18v4M8 22h8",
  towel: "M6 3h12v14H6zM6 7h12M9 17v4M15 17v4",
  lock: "M6 11h12v10H6zM8 11V7a4 4 0 0 1 8 0v4",
  unlock: "M6 11h12v10H6zM8 11V7a4 4 0 0 1 7.5-2",
  shield: "M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z",
  camera: "M3 7h4l2-3h6l2 3h4v13H3zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z",
  back: "M15 18l-6-6 6-6", gear: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z",
  send: "M22 2L11 13M22 2l-7 20-4-9-9-4z", drop: "M12 3s6 7 6 11a6 6 0 0 1-12 0c0-4 6-11 6-11z",
  check: "M5 12l5 5L20 7", plus: "M12 5v14M5 12h14", x: "M6 6l12 12M18 6L6 18", bell: "M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10 21h4",
  sunrise: "M12 2v4M4.9 10.9l1.4 1.4M2 18h20M19.1 10.9l-1.4 1.4M6 18a6 6 0 0 1 12 0",
  sun: "M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10zM12 1v2M12 21v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M1 12h2M21 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4",
  sunset: "M12 10V2M4.9 10.9l1.4 1.4M2 18h20M19.1 10.9l-1.4 1.4M6 18a6 6 0 0 1 12 0M8 6l4 4 4-4",
  heart: "M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8z",
  house: "M3 11l9-8 9 8M5 10v11h14V10", sparkle: "M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2z",
};
const icon = (n) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${PATHS[n] || PATHS.sparkle}"/></svg>`;
const img = (n) => `<img src="img/icons/${n}.webp" alt="" draggable="false">`;
const go = (r) => `data-go="${attr(r)}"`;
const run = (c, a) => `data-cmd="${c}"${a ? ` data-args="${attr(a)}"` : ""}`;
const time = (ts) => new Date(ts * 1000).toLocaleTimeString(getLang() === "ro" ? "ro-RO" : "en-GB", { hour: "2-digit", minute: "2-digit" });
const day = (iso) => new Date(iso).toLocaleDateString(getLang() === "ro" ? "ro-RO" : "en-GB", { weekday: "short", day: "numeric", month: "short" });
const roomName = (id) => t(id);
const sceneName = (sc) => sc.name || t(sc.id);
const card = (title, body, cls = "") => `<section class="card ${cls}">${title ? `<h3>${title}</h3>` : ""}${body}</section>`;
const toggle = (on, c, a) => `<button class="switch ${on ? "on" : ""}" ${run(c, a)} role="switch" aria-checked="${on}"></button>`;
const empty = (text) => `<p class="muted">${text}</p>`;

function page(title, body, cls = "") {
  return `<div class="page app ${cls}"><header><button class="round" ${go({ page: "home" })} aria-label="${t("Back")}">${icon("back")}</button>
    <h2>${title}</h2></header><div class="app-body">${body}</div></div>`;
}

// ---------- home ----------
function greeting(s) {
  const h = new Date().getHours();
  const hello = h < 5 || h >= 22 ? "Good night" : h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
  const worry = s.alerts.some((a) => a.level !== "info");
  return [t(hello), t(worry ? "Something needs you" : "All is calm at home")];
}

function tile(app, ico, title, value, cls = "") {
  return `<button class="tile ${cls}" ${go({ page: "app", app })}>${img(ico)}<b>${title}</b>${value !== "" ? `<span>${value}</span>` : ""}</button>`;
}

function houseHtml(s) {
  const lit = ROOMS.filter((r) => s.devices.lights[r]?.on)
    .map((r) => `<img class="lit" src="img/house-${HOUSE_LAYER[r]}.webp" alt="" draggable="false">`).join("");
  const dots = ROOMS.map((r) => `<button class="dot ${s.devices.lights[r]?.on ? "on" : ""}" style="left:${HOUSE_DOTS[r][0]}%;top:${HOUSE_DOTS[r][1]}%"
    ${go({ page: "room", room: r })} aria-label="${roomName(r)}"></button>`).join("");
  return `<div class="house"><img src="img/house-off.webp" alt="" draggable="false">${lit}${dots}</div>`;
}

export function home(s) {
  const [hello, sub] = greeting(s);
  const c = s.climate, m = s.medication;
  const taken = m.today.filter((d) => d.status === "taken").length;
  const temp = c.temp_c == null ? "–" : `${Math.round(c.temp_c)}°`;
  const lockText = s.door.locked ? t("Locked") : t("Unlocked");
  const security = s.alarm.armed ? t("Armed") : s.away.active ? t("Away") : lockText;
  return `<div class="page home">
    <button class="tile sos" ${run("sos.trigger")}>${img("sos")}<b>SOS</b><span>112</span></button>
    ${tile("scenes", "scene", t("Scenes"), s.scenes.active ? esc(sceneName(s.scenes.list.find((x) => x.id === s.scenes.active) || {})) : "")}
    <section class="tile center">
      <div class="hello"><div><b>${hello}</b><span>${sub}</span></div>
        <time class="clock">${clock()}</time><button class="round" ${go({ page: "app", app: "settings" })} aria-label="${t("Settings")}">${icon("gear")}</button></div>
      ${houseHtml(s)}
      <div class="chips"><span>${icon("thermo")}${c.temp_c == null ? "–" : `${c.temp_c.toFixed(0)}°C`}</span>
        <span>${icon("drop")}${c.humidity == null ? "–" : `${c.humidity.toFixed(0)}%`}</span>
        <span>${icon(s.door.locked ? "lock" : "unlock")}${lockText}</span></div>
    </section>
    ${tile("security", s.door.locked ? "lock" : "unlock", t("Security"), security, "warm")}
    ${tile("climate", "temp", t("Climate"), temp)}
    ${tile("pills", "pill", t("Pills"), `${taken}/${m.today.length} ${t("today")}`, m.due.length ? "alert" : "")}
    ${tile("care", "care", t("Care"), s.wellbeing.stage === "ok" ? "" : t("Telling the caregiver"), s.wellbeing.stage === "ok" ? "" : "alert")}
    ${tile("pets", "paw", t("Pets"), "")}
    ${tile("camera", "camera", t("Camera"), "")}
    ${tile("decisions", "decisions", t("Decisions"), `${s.decisions.today} ${t("today")}`, "warm")}
    <section class="tile chat">${homieHead(s)}
      <form data-form="ask" class="ask"><input name="text" maxlength="300" autocomplete="off" placeholder="${t("Tell Homie what to do…")}">
      <button class="send" aria-label="Send">${icon("send")}</button></form></section>
    ${tile("appointments", "appointments", t("Appointments"), s.appointments.upcoming[0] ? esc(day(s.appointments.upcoming[0].at)) : "", "small")}
  </div>`;
}

function homieHead(s) {
  const last = s.homie.history.at(-1);
  return `<button class="homie-head" ${go({ page: "app", app: "homie" })}><img src="img/homie.webp" alt=""><b>Homie</b>
    <span>${s.homie.busy ? t("Thinking…") : esc(last?.reply || "")}</span></button>`;
}

// ---------- one room ----------
function pill(ico, name, value, on, action) {
  return `<button class="pill ${on ? "on" : ""}" ${action}><i>${icon(ico)}</i><b>${name}</b><span>${value}</span></button>`;
}

function roomPills(s, r) {
  const d = s.devices, acc = s.rooms.list.find((x) => x.id === r)?.accessories || [];
  const onOff = (v) => t(v ? "On" : "Off");
  const out = [];
  for (const a of acc) {
    if (a === "light") out.push(pill("bulb", t("Light"), onOff(d.lights[r].on), d.lights[r].on, run("light.set", { room: r, on: !d.lights[r].on })));
    if (a === "curtains") out.push(pill("curtains", t("Curtains"), t(d.curtains[r] > 0 ? "Open" : "Closed"), d.curtains[r] > 0,
      run("device.set", { device: "curtains", room: r, value: d.curtains[r] > 0 ? 0 : 100 })));
    if (a === "tv") out.push(pill("tv", t("TV"), onOff(d.tv), d.tv, run("device.set", { device: "tv", value: !d.tv })));
    if (a === "music") out.push(pill("music", t("Music"), d.music ? esc(d.music) : t("Off"), !!d.music,
      run("device.set", { device: "music", value: d.music ? null : "radio" })));
    if (a === "ac") out.push(pill("thermo", t("Heating"), d.ac.on ? t("Set to {t}°", { t: d.ac.target }) : t("Off"), d.ac.on,
      run("device.set", { device: "ac", value: !d.ac.on })));
    if (a === "coffee") out.push(pill("coffee", t("Coffee"), d.coffee === "off" ? t("Off") : t(d.coffee === "ready" ? "Ready" : "Making"),
      d.coffee !== "off", run("device.set", { device: "coffee", value: d.coffee === "off" })));
    for (const [k, ico, name] of [["hood", "fan", "Hood"], ["lamps", "lamp", "Lamps"], ["nightlight", "moon", "Night light"],
      ["mirror", "mirror", "Mirror"], ["towel", "towel", "Towel heater"]]) {
      if (a === k) out.push(pill(ico, t(name), onOff(d[k]), d[k], run("device.set", { device: k, value: !d[k] })));
    }
    if (a === "door") out.push(pill(s.door.locked ? "lock" : "unlock", t("Door"), s.door.locked ? t("Locked") : t("Tap to lock"),
      s.door.locked, s.door.locked ? "" : run("lock.set", { locked: true })));
    if (a === "alarm") out.push(pill("shield", t("Alarm"), s.alarm.armed ? t("Armed") : t("Off"), s.alarm.armed,
      run("alarm.set", { armed: !s.alarm.armed })));
    if (a === "camera") out.push(pill("camera", t("Camera"), "", false, go({ page: "app", app: "camera" })));
  }
  return out.join("");
}

export function room(s, r) {
  const p = PHOTOS[r], lit = s.devices.lights[r]?.on, shut = p.onShut && !(s.devices.curtains[r] > 0);
  const base = shut ? (lit ? p.onShut : p.offShut) : (lit ? p.on : p.off);
  const fx = p.fx.map(([f, on]) => `<img class="fx ${on(s) ? "on" : ""}" src="img/${f}.webp" alt="">`).join("");
  const sub = [t(lit ? "Light on" : "Light off"), p.onShut ? t(shut ? "curtains drawn" : "curtains open") : ""].filter(Boolean).join(" · ");
  const fl = s.a11y?.effect;
  return `<div class="page room"><div class="photo"><img src="img/${base}.webp" alt="">${fx}
      ${fl ? `<i class="flash-layer" style="background:${esc(fl.color)}"></i>` : ""}</div>
    <button class="round back" ${go({ page: "home" })} aria-label="${t("Back")}">${icon("back")}</button>
    <div class="room-title"><h1>${roomName(r)}</h1><span>${sub}</span></div>
    <div class="pills">${roomPills(s, r)}</div></div>`;
}

// ---------- apps ----------
function scenes(s) {
  const list = s.scenes.list.map((sc) => {
    const runNow = s.scenes.run?.id === sc.id && !s.scenes.run.finished;
    return `<button class="scene ${s.scenes.active === sc.id ? "on" : ""}" ${run("scene.run", { scene: sc.id })}>
      <i>${icon(sc.icon)}</i><b>${esc(sceneName(sc))}</b><span>${runNow ? t("Running") : `${sc.hours[0]}–${sc.hours[1]}`}</span></button>`;
  }).join("");
  const r = s.scenes.run;
  const steps = r && !r.finished ? card(esc(sceneName(s.scenes.list.find((x) => x.id === r.id) || {})),
    `<ol class="steps">${(s.scenes.list.find((x) => x.id === r.id)?.steps || []).map((st, i) =>
      `<li class="${i < r.done ? "done" : i === r.done ? "now" : ""}">${icon(st.icon)}${esc(st.text)}</li>`).join("")}</ol>`) : "";
  const auto = s.scenes.auto;
  return page(t("Scenes"), `<div class="scenes">${list}</div>${steps}
    ${card(t("Automatic morning"), `<div class="row"><span>${t("At first motion")}</span>
      ${toggle(auto.on_first_motion, "scene.auto", { on_first_motion: !auto.on_first_motion })}</div>`)}`);
}

function security(s) {
  const a = s.alarm, away = s.away, v = s.vacation;
  const ids = s.ids.events.slice(0, 5).map((e) => `<li><time>${time(e.ts)}</time>${esc(e.text)}</li>`).join("");
  const visitors = s.intercom.history.slice(0, 5).map((h) => `<li><time>${time(h.ts)}</time>${esc(h.visitor)} · ${esc(h.result)}</li>`).join("");
  return page(t("Security"), `<div class="cols">
    ${card(t(s.door.locked ? "Door locked" : "Door unlocked"), s.door.locked ? empty(t("Unlock with a door card"))
      : `<button class="ok wide" ${run("lock.set", { locked: true })}>${icon("lock")}${t("Lock the door")}</button>`, s.door.locked ? "" : "alert")}
    ${card(t("Alarm"), `<div class="row"><span>${t(a.armed ? "Armed" : "Off")}</span>${toggle(a.armed, "alarm.set", { armed: !a.armed })}</div>
      <div class="row"><span>${t("Pet mode")}</span>${toggle(a.pet_mode, "alarm.set", { pet_mode: !a.pet_mode })}</div>`)}
    ${card(t("Away mode"), away.active ? `<p>${t("Back at")} ${esc(away.until || "–")}</p><button ${run("away.stop")}>${t("Stop")}</button>`
      : `<form data-form="away" class="row"><input name="until" type="time" required><button class="ok">${t("Start")}</button></form>`)}
    ${card(t("Vacation"), v.on ? `<p>${t("Until")} ${esc((v.until || "–").replace("T", " "))}</p><button ${run("vacation.stop")}>${t("Stop")}</button>`
      : `<form data-form="vacation"><input name="until" type="datetime-local" required>
        <label class="row"><span>${t("Simulate presence")}</span><input type="checkbox" name="presence" checked></label>
        <button class="ok">${t("Start")}</button></form>`)}
    ${card(t("Recent visitors"), visitors ? `<ul class="log">${visitors}</ul>` : empty(t("Nobody yet")))}
    ${card(t("Security events"), ids ? `<ul class="log">${ids}</ul>` : empty("–"))}</div>`);
}

function climate(s) {
  const c = s.climate, ac = s.devices.ac, e = s.energy;
  const hist = c.history.slice(-48);
  const spark = hist.filter((h) => h[1] != null).length > 1 ? sparkline(hist.map((h) => h[1]).filter((v) => v != null)) : "";
  const modes = ["heat", "cool", "fan"].map((m) => `<button class="chip ${ac.on && ac.mode === m ? "on" : ""}" ${run("device.set", { device: "ac_mode", value: m })}>${t(m)}</button>`).join("");
  return page(t("Climate"), `<div class="cols">
    ${card(t("Temperature"), `<b class="big-num">${c.temp_c == null ? "–" : c.temp_c.toFixed(1)}<small>°C</small></b>
      <p class="muted">${t("Humidity")} ${c.humidity == null ? "–" : `${c.humidity.toFixed(0)}%`}</p>${spark}`)}
    ${card(t("Air conditioning"), `<div class="row"><span>${t(ac.on ? "On" : "Off")}</span>${toggle(ac.on, "device.set", { device: "ac", value: !ac.on })}</div>
      <div class="row stepper"><button class="round" ${run("device.set", { device: "target", value: ac.target - 1 })}>−</button>
      <b>${esc(ac.target)}°</b><button class="round" ${run("device.set", { device: "target", value: ac.target + 1 })}>+</button></div>
      <div class="row">${modes}</div>`)}
    ${card(t("Energy today"), `<b class="big-num">${(e.today_wh / 1000).toFixed(2)}<small> kWh</small></b>
      <p class="muted">${t("Now")} ${esc(e.watts)} W · ${(e.today_wh / 1000 * e.price).toFixed(2)} lei</p>
      ${bars(e.week.map((w) => w.wh))}`)}
    ${card(t("Energy saver"), `<div class="row"><span>${t(e.saver.enabled ? "On" : "Off")}</span>
      ${toggle(e.saver.enabled, "energy.config", { saver: { enabled: !e.saver.enabled } })}</div>
      <p class="muted">${t("Saved today")}: ${esc(e.saver.saved_today_wh)} Wh</p>`)}</div>`);
}

function sparkline(vals) {
  const lo = Math.min(...vals) - 0.5, hi = Math.max(...vals) + 0.5;
  const pts = vals.map((v, i) => `${(i / (vals.length - 1)) * 100},${30 - ((v - lo) / (hi - lo)) * 30}`).join(" ");
  return `<svg class="spark" viewBox="0 0 100 30" preserveAspectRatio="none"><polyline points="${pts}"/></svg>`;
}

function bars(vals) {
  const hi = Math.max(1, ...vals);
  return `<div class="bars">${vals.map((v) => `<i style="height:${Math.max(4, (v / hi) * 100)}%"></i>`).join("")}</div>`;
}

function pills(s) {
  const m = s.medication;
  const status = { taken: "Taken", missed: "Missed", due: "Due now", upcoming: "Later", skipped: "Skipped" };
  const today = m.today.map((d) => `<li class="${esc(d.status)}"><time>${esc(d.time)}</time><b>${esc(d.name)}</b>
    ${d.status === "due" || d.status === "missed" ? `<button class="ok" ${run("med.taken", { med_id: d.med_id, time: d.time })}>${icon("check")}${t("Take")}</button>`
      : `<span>${t(status[d.status] || d.status)}</span>`}</li>`).join("");
  const items = m.items.map((x) => `<li><b>${esc(x.name)}</b><span>${esc(x.times.join(", "))}${x.critical ? ` · ${t("Critical")}` : ""}</span>
    <button class="round" ${run("med.remove", { id: x.id })} aria-label="${t("Remove")}">${icon("x")}</button></li>`).join("");
  return page(t("Pills"), `<div class="cols">
    ${card(t("today"), today ? `<ul class="doses">${today}</ul>` : empty(t("No medicine")))}
    ${card(t("Add medicine"), `<form data-form="med"><input name="name" placeholder="${t("Name")}" maxlength="40" required>
      <input name="times" placeholder="${t("e.g. 08:00, 20:00")}" required>
      <label class="row"><span>${t("Critical")}</span><input type="checkbox" name="critical"></label>
      <button class="ok">${t("Add")}</button></form>${items ? `<ul class="list">${items}</ul>` : ""}`)}</div>`);
}

function care(s) {
  const w = s.wellbeing, p = s.profile, b = s.behavior;
  const field = (k, label, type = "text") => `<label><span>${t(label)}</span><input name="${k}" type="${type}" value="${esc(p[k])}"></label>`;
  const insights = b.insights.map((i) => `<li><b>${t(i.id)}</b>
    <span>${t("usual")} ${esc(i.usual)} · ${t("now")} ${esc(i.now)}</span></li>`).join("");
  return page(t("Care"), `<div class="cols">
    ${card(t("Wellbeing"), `<p class="state ${w.stage === "ok" ? "good" : "bad"}">${t(w.stage === "ok" ? "All good" : "Telling the caregiver")}</p>
      <p class="muted">${t("Last activity")}: ${w.last_activity ? time(w.last_activity) : "–"}${w.last_room ? ` · ${roomName(w.last_room)}` : ""}</p>
      ${w.stage !== "ok" ? `<button class="ok wide" ${run("wellbeing.ok")}>${t("I'm fine")}</button>` : ""}
      <div class="row"><span>${t("Watch for inactivity")}</span>${toggle(w.enabled, "wellbeing.config", { enabled: !w.enabled })}</div>`)}
    ${card(t("Routine"), `<p class="muted">${t("Usual wake-up")}: ${esc(w.usual_wake || "–")}</p>
      ${insights ? `<ul class="list">${insights}</ul>` : empty(t("Nothing unusual"))}`)}
    ${card(t("Profile for 112"), `<form data-form="profile" class="grid2">${field("person", "Person")}${field("birth_year", "Birth year")}
      ${field("address", "Address")}${field("medical", "Medical notes")}${field("caregiver", "Caregiver")}
      ${field("caregiver_phone", "Caregiver phone", "tel")}<button class="ok">${t("Save")}</button></form>`, "span2")}</div>`);
}

function pets(s) {
  const p = s.pets;
  const tasks = p.tasks.map((x) => `<li class="${x.done ? "taken" : x.late ? "missed" : x.due ? "due" : ""}"><time>${esc(x.time)}</time>
    <b>${t(x.kind)}</b>${x.done ? `<span>${t("Done")}</span>` : `<button class="ok" ${run("pets.done", { task: x.id })}>${icon("check")}</button>`}</li>`).join("");
  return page(t("Pets"), `<div class="cols">
    ${card(esc(p.name), `<p class="muted">${t(p.kind)} · ${t("Seen today")}: ${esc(p.seen_today)}</p><ul class="doses">${tasks}</ul>`)}
    ${card(t("Settings"), `<form data-form="pet"><input name="name" value="${esc(p.name)}" maxlength="20" required>
      <select name="kind"><option value="dog" ${p.kind === "dog" ? "selected" : ""}>${t("dog")}</option>
      <option value="cat" ${p.kind === "cat" ? "selected" : ""}>${t("cat")}</option></select>
      <button class="ok">${t("Save")}</button></form>`)}</div>`);
}

function camera(s) {
  const c = s.camera;
  const gallery = c.gallery.map((n) => `<img src="/api/photos/${encodeURIComponent(n)}" alt="" loading="lazy">`).join("");
  const modes = ["always", "armed", "off"].map((m) => `<button class="chip ${c.motion_photos === m ? "on" : ""}" ${run("camera.config", { motion_photos: m })}>${t(m)}</button>`).join("");
  return page(t("Camera"), c.available ? `<div class="cols">
    ${card(t("Live"), `<img class="live" src="/api/camera/stream" alt=""><button ${run("camera.snapshot", { reason: "manual" })}>${icon("camera")}${t("Snapshot")}</button>`, "span2")}
    ${card(t("Photos"), gallery ? `<div class="gallery">${gallery}</div><button ${run("camera.delete", { all: true })}>${t("Delete all")}</button>` : empty("–"))}
    ${card(t("Motion photos"), `<div class="row">${modes}</div>`)}</div>` : card("", empty(t("No camera"))));
}

function decisions(s) {
  const items = s.decisions.items.map((d) => `<li><time>${time(d.ts)}</time><b>${esc(d.action)}</b><span>${t("because")} ${esc(d.why)}</span></li>`).join("");
  return page(t("Decisions"), card(t("What the house did"), items ? `<ul class="log big-log">${items}</ul>` : empty(t("Nothing yet today"))));
}

function homie(s) {
  const h = s.homie.history.map((x) => `<li class="q">${esc(x.q)}</li><li class="a">${esc(x.reply)}</li>`).join("");
  const p = s.rules.proposal;
  return page("Homie", `${p ? card(t("New rule from Homie"), `<p>${esc(p.name)}</p><div class="row">
      <button ${run("rule.dismiss")}>${t("Dismiss")}</button><button class="ok" ${run("rule.save", { rule: p })}>${t("Keep")}</button></div>`) : ""}
    <section class="card chatlog"><ul>${h}${s.homie.busy ? `<li class="a">${t("Thinking…")}</li>` : ""}</ul>
    <form data-form="ask" class="ask"><input name="text" maxlength="300" autocomplete="off" placeholder="${t("Tell Homie what to do…")}">
    <button class="send" aria-label="Send">${icon("send")}</button></form></section>`);
}

function appointments(s) {
  const up = s.appointments.upcoming.map((a) => `<li><time>${esc(day(a.at))} ${esc(a.at.slice(11))}</time><b>${esc(a.title)}</b>
    <button class="round" ${run("appt.delete", { id: a.id })} aria-label="${t("Delete")}">${icon("x")}</button></li>`).join("");
  return page(t("Appointments"), `<div class="cols">
    ${card(t("Upcoming"), up ? `<ul class="list">${up}</ul>` : empty(t("No appointments")))}
    ${card(t("Add"), `<form data-form="appt"><input name="title" placeholder="${t("Title")}" maxlength="60" required>
      <input name="at" type="datetime-local" required><select name="repeat"><option value="">${t("Never")}</option>
      <option value="weekly">${t("weekly")}</option><option value="monthly">${t("monthly")}</option></select>
      <button class="ok">${t("Add")}</button></form>`)}</div>`);
}

function settings(s, auth) {
  const ui = s.a11y.ui, a = s.auth, cl = s.cloud || {};
  const touch = auth?.touchscreen;
  const uiToggle = (k, label) => `<div class="row"><span>${t(label)}</span>${toggle(!!ui[k], "a11y.set", { ui: { [k]: !ui[k] } })}</div>`;
  const langs = ["en", "ro"].map((l) => `<button class="chip ${s.lang === l ? "on" : ""}" ${run("lang.set", { lang: l })}>${l === "en" ? "English" : "Română"}</button>`).join("");
  const profiles = ["", "mobility", "vision", "senior"].map((p) => `<button class="chip ${s.assist.profile === p ? "on" : ""}" ${run("assist.set", { profile: p })}>${t(p || "None")}</button>`).join("");
  const cards = a.cards.map((c) => `<li><b>${esc(c)}</b><button class="round" ${run("auth.card_remove", { card: c })} aria-label="${t("Remove")}">${icon("x")}</button></li>`).join("");
  const enroll = a.enroll ? `<p class="state">${t("Hold the card to the reader")} (${esc(a.enroll.left_s)}s)</p>
    <button ${run("auth.card_cancel")}>${t("Cancel")}</button>` : "";
  const pw = (form, label) => `<form data-form="${form}" class="row"><input name="password" type="password" autocomplete="current-password"
    placeholder="${t("Password")}" required><button class="ok">${t(label)}</button></form>`;
  const rules = s.rules.list.map((r) => `<li><b>${esc(r.name)}</b>${toggle(r.enabled, "rule.toggle", { id: r.id })}
    <button class="round" ${run("rule.delete", { id: r.id })} aria-label="${t("Delete")}">${icon("x")}</button></li>`).join("");
  const sim = s.simulator && touch ? card(t("Simulator"), `<div class="chips-row">
    <button class="chip" data-act="sim" data-evt="motion">${t("Motion")}</button>
    <button class="chip" data-act="sim" data-evt="gas" data-level="700">${t("Gas leak")}</button>
    <button class="chip" data-act="sim" data-evt="gas" data-level="120">${t("Gas normal")}</button>
    <button class="chip" data-act="sim" data-evt="rfid" data-uid="a1b2c3d4">${t("Good card")}</button>
    <button class="chip" data-act="sim" data-evt="rfid" data-uid="deadbeef">${t("Unknown card")}</button>
    <button class="chip" ${run("intercom.ring")}>${t("Ring")}</button></div>`) : "";
  return page(t("Settings"), `<div class="cols">
    ${card(t("Language"), `<div class="row">${langs}</div>`)}
    ${card(t("Accessibility"), `<div class="row"><span>${t("Large text")}</span>${toggle(ui.text !== "normal", "a11y.set", { ui: { text: ui.text === "normal" ? "large" : "normal" } })}</div>
      ${uiToggle("contrast", "High contrast")}${uiToggle("bold", "Bold text")}${uiToggle("calm", "Calm mode")}
      <div class="row"><span>${t("Flash alerts")}</span>${toggle(s.a11y.visual_alerts, "a11y.set", { visual_alerts: !s.a11y.visual_alerts })}</div>
      <div class="row"><span>${t("Open the door for SOS")}</span>${toggle(s.a11y.sos_unlock, "a11y.set", { sos_unlock: !s.a11y.sos_unlock })}</div>
      <p class="muted">${t("Assist profile")}</p><div class="row">${profiles}</div>`)}
    ${card(t("Phones"), phones(cl, touch))}
    ${card(t("Door cards"), `${cards ? `<ul class="list">${cards}</ul>` : ""}${enroll || (a.cards.length ? pw("doorcard", "Add door card")
      : `<button class="ok" data-act="doorcard">${t("Add door card")}</button>`)}`)}
    ${touch ? card(t("Reset card"), `<p class="muted">${t(a.reset_card ? "On" : "Off")}</p>${a.reset_card ? pw("resetcard", "Set reset card")
      : `<button class="ok" data-act="resetcard">${t("Set reset card")}</button>`}`) : ""}
    ${card(t("Account"), `<p class="muted">${esc(auth?.name || "")} · ${esc(auth?.email || "")}</p>
      <form data-form="password"><input name="old" type="password" autocomplete="current-password" placeholder="${t("Current password")}" required>
      <input name="password" type="password" autocomplete="new-password" placeholder="${t("New password")}" required>
      <input name="password2" type="password" autocomplete="new-password" placeholder="${t("Repeat password")}" required>
      <button class="ok">${t("Change password")}</button></form>
      <p class="muted">${t("New recovery code")}</p>${pw("recovery", "Confirm")}
      <button class="wide" data-act="logout">${t("Log out")}</button>`)}
    ${card(t("Rules"), rules ? `<ul class="list">${rules}</ul>` : empty("–"))}
    ${sim}
    ${touch ? card(t("Exit kiosk"), pw("kiosk", "Exit kiosk")) : ""}
    ${card(t("Version"), `<p class="muted">Homie ${esc(s.version)} · ${t("Board")}: ${t(s.arduino.fake ? "simulated" : s.arduino.online ? "online" : "offline")}</p>`)}
    </div>`);
}

function phones(cl, touch) {
  if (!cl.enabled) return empty(t("Cloud not set up"));
  const members = (cl.members || []).map((m) => `<li><b>${esc(m.name)}</b><span>${esc(m.since)}</span>
    ${touch ? `<button class="round" ${run("cloud.remove", { user_id: m.user_id })} aria-label="${t("Remove")}">${icon("x")}</button>` : ""}</li>`).join("");
  const inv = cl.invite;
  const invite = inv ? `<div class="invite">${inv.qr ? `<img src="${esc(inv.qr)}" alt="">` : ""}<div><b class="code">${esc(inv.code)}</b>
    <p class="muted">${t("Scan with the phone or type the code in the Homie app")}</p>
    <p class="muted">${t("Expires in {m} min", { m: Math.max(1, Math.round((inv.until - Date.now() / 1000) / 60)) })}</p></div></div>` : "";
  return `<p class="state ${cl.online ? "good" : "bad"}">${t(cl.online ? "Cloud connected" : "Cloud offline")}</p>
    ${members ? `<ul class="list">${members}</ul>` : empty(t("No phones yet"))}${invite}
    ${touch && !inv ? `<button class="ok wide" ${run("cloud.invite")}>${icon("plus")}${t("Invite a phone")}</button>` : ""}`;
}

export const APPS = { scenes, security, climate, pills, care, pets, camera, decisions, homie, appointments, settings };

// ---------- forms (data-form) and actions (data-act) ----------
export const FORMS = {
  ask: (f, { cmd }) => f.text.trim() ? cmd("homie.ask", { text: f.text.trim() }).then((r) => ({ ...r, quiet: true })) : null,
  med: (f, { cmd }) => cmd("med.add", { name: f.name, critical: !!f.critical,
    times: f.times.split(/[,\s]+/).filter(Boolean).map((x) => x.padStart(5, "0")) }),
  appt: (f, { cmd }) => cmd("appt.add", { title: f.title, at: f.at, repeat: f.repeat }),
  profile: (f, { cmd }) => cmd("profile.set", f),
  pet: (f, { cmd }) => cmd("pets.set", { name: f.name, kind: f.kind }),
  away: (f, { cmd }) => cmd("away.start", { until: f.until }),
  vacation: (f, { cmd }) => cmd("vacation.start", { until: f.until, presence: !!f.presence }),
  password: (f, { api }) => api("/api/auth/password", f),
  recovery: (f, { api }) => api("/api/auth/recovery-code", f),
  doorcard: (f, { api }) => api("/api/auth/door-card", f),
  resetcard: (f, { api }) => api("/api/auth/reset-card", f),
  kiosk: (f, { api }) => api("/api/auth/kiosk-exit", f),
};

export const ACTIONS = {
  sim: (el, { api }) => {
    const d = el.dataset, ev = { evt: d.evt };
    if (d.level) ev.level = Number(d.level);
    if (d.uid) ev.uid = d.uid;
    if (d.evt === "motion") ev.room = "living";
    return api("/api/dev/event", ev);
  },
  doorcard: (el, { api, toast }) => api("/api/auth/door-card", {}).then((r) => r.ok || toast(t(r.err))),
  resetcard: (el, { api, toast }) => api("/api/auth/reset-card", {}).then((r) => r.ok || toast(t(r.err))),
  logout: (el, { api }) => api("/api/auth/logout", {}).then(() => location.reload()),
};
