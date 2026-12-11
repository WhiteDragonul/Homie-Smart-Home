// Touchscreen app: talks to the hub (/api + /ws), draws pages from pages.js, shows alerts and emergencies.
import { t, setLang } from "./i18n.js";
import { ACTIONS, APPS, FORMS, home, room } from "./pages.js";

const BANNER_S = 30;          // an alert banner hides itself after this long
const $ = (sel) => document.querySelector(sel);

export const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const attr = (obj) => esc(JSON.stringify(obj));

/** Puts markup built from escaped values into el. DOMParser never runs scripts; the CSP blocks inline ones anyway. */
export function put(el, html) {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html");
  el.replaceChildren(...doc.body.childNodes);
}

export async function api(path, body) {
  const r = await fetch(path, body === undefined ? {} : {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  }).catch(() => null);
  const out = r ? await r.json().catch(() => ({ ok: false, err: "offline" })) : { ok: false, err: "offline" };
  if (r?.status === 401 && out.err === "login_required") showAuth();
  return out;
}

export const cmd = (c, args = {}) => api("/api/command", { cmd: c, args });

// --- state and routing ---
let state = null;
let route = { page: "home" };
let auth = null;            // /api/auth/status
let ws = null;
let pending = false;        // a render waits until the user stops typing

export function go(r) {
  route = r;
  draw(true);
}

function draw(force = false) {
  if (!state) return;
  const view = $("#view");
  const a = document.activeElement;
  const typing = view.contains(a) && /INPUT|TEXTAREA|SELECT/.test(a.tagName);
  if (typing && !force) {
    pending = true;
  } else {
    pending = false;
    const page = route.page === "room" ? room(state, route.room)
      : route.page === "app" && APPS[route.app] ? APPS[route.app](state, auth)
        : home(state);
    if (view.dataset.html !== page) {
      const scroll = view.querySelector(".app-body, .pills");
      const top = view.dataset.route === JSON.stringify(route) && scroll ? scroll.scrollTop : 0;
      put(view, page);
      view.dataset.html = page;
      view.dataset.route = JSON.stringify(route);
      const again = view.querySelector(".app-body, .pills");
      if (again) again.scrollTop = top;   // a state update must not jump the list back to the top
    }
  }
  overlays();
  banner();
  look();
}

function look() {
  const ui = state.a11y?.ui || {};
  const b = document.body.classList;
  b.toggle("big", ui.text === "large");
  b.toggle("contrast", !!ui.contrast);
  b.toggle("bold", !!ui.bold);
  b.toggle("calm", !!ui.calm);
  const fx = state.a11y?.effect;
  b.toggle("flash", !!(fx && state.a11y.visual_alerts));
  document.body.style.setProperty("--flash", fx?.color || "transparent");
}

// --- full-screen emergencies: they cover everything until handled ---
function overlays() {
  const e = state.emergency || {}, g = state.gas || {}, intr = state.alerts.find((a) => a.key === "intruder");
  let html = "";
  if (e.active && !e.called) {
    html = `<div class="sos-screen"><h1>${t("Calling 112 in")}</h1><b class="count">${esc(e.remaining_s)}</b>
      <p>${esc(state.alerts.find((a) => a.key === "emergency")?.text || "")}</p>
      <div class="row"><button class="big ok" data-cmd="emergency.cancel">${t("I'm OK, cancel")}</button>
      <button class="big" data-cmd="emergency.confirm">${t("Call now")}</button></div></div>`;
  } else if (e.active) {
    html = `<div class="sos-screen called"><h1>${t("112 was called")}</h1>
      <p>${t("Help is on the way. The door is unlocked for the rescue team.")}</p>
      <button class="big ok" data-cmd="emergency.cancel">${t("End emergency")}</button></div>`;
  } else if (g.alarm) {
    html = `<div class="sos-screen gas"><h1>${t("GAS DETECTED")}</h1><p>${t("Open the windows. Do not use fire or switches.")}</p>
      <div class="row">${g.ringing ? `<button class="big" data-cmd="gas.silence">${t("Silence")}</button>` : ""}
      <button class="big ok" data-cmd="sos.trigger">SOS 112</button></div></div>`;
  } else if (intr) {
    html = `<div class="sos-screen"><h1>${t("INTRUDER")}</h1><p>${esc(intr.text)}</p>
      <button class="big ok" data-ack="${intr.id}">${t("OK")}</button></div>`;
  } else if (state.intercom?.ringing) {
    html = `<div class="sheet"><div class="card ring"><h2>${t("Doorbell")}</h2>
      <p>${t("Someone is at the door")}: ${esc(state.intercom.ringing.visitor || "")}</p>
      ${state.intercom.ringing.photo ? `<img class="ring-photo" src="/api/photos/${encodeURIComponent(state.intercom.ringing.photo)}" alt="">` : ""}
      <div class="row">
      <button data-cmd="intercom.reject">${t("Ignore")}</button>
      <button class="ok" data-cmd="intercom.open">${t("Open door")}</button></div></div></div>`;
  } else if (sheet) {
    html = sheet;
  }
  const o = $("#overlay");
  if (o.dataset.html !== html) {
    put(o, html);
    o.dataset.html = html;
  }
}

let sheet = "";   // a dialog the user opened (recovery code, password prompt)
export function openSheet(html) {
  sheet = html ? `<div class="sheet"><div class="card">${html}</div></div>` : "";
  if (state) overlays();
}

// --- alert banner: newest alert over a blurred backdrop, gone after 30 s or on OK ---
const seen = new Set();
let bannerTimer = 0;

function banner() {
  const b = $("#banner");
  if (b.dataset.id && !state.alerts.some((a) => String(a.id) === b.dataset.id)) hideBanner();
  const fresh = state.alerts.filter((x) => !seen.has(x.id));
  fresh.forEach((x) => seen.add(x.id));
  const a = fresh.reverse().find((x) => !["emergency", "gas", "intruder"].includes(x.key));
  if (!a || bootAlerts) {
    bootAlerts = false;   // alerts already there when the page loads are not popped up again
    return;
  }
  put(b, `<i class="dot ${esc(a.level)}"></i><span>${esc(a.text)}</span><button data-ack="${a.id}">${t("OK")}</button>`);
  b.dataset.id = a.id;
  b.classList.add("show");
  clearTimeout(bannerTimer);
  bannerTimer = setTimeout(hideBanner, BANNER_S * 1000);
}
let bootAlerts = true;

function hideBanner() {
  const b = $("#banner");
  b.classList.remove("show");
  delete b.dataset.id;
}

// --- voice: the hub's Piper voice if it has one, else the browser's ---
let lastVoice;
async function speak(v) {
  if (!v || v.id === lastVoice) return;
  const first = lastVoice === undefined;
  lastVoice = v.id;
  if (first || state.a11y?.ui?.calm) return;   // no old sentence on page load
  const r = await fetch("/api/tts", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text: v.text }) }).catch(() => null);
  if (r?.ok) {
    new Audio(URL.createObjectURL(await r.blob())).play().catch(() => {});
  } else if ("speechSynthesis" in window) {
    const u = new SpeechSynthesisUtterance(v.text);
    u.lang = state.lang === "ro" ? "ro-RO" : "en-US";
    speechSynthesis.speak(u);
  }
}

// --- live connection ---
function connect() {
  ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`);
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    if (msg.type !== "state") return;
    if (!state) {
      $("#auth").hidden = true;
      $("#app").hidden = false;
    }
    state = msg.state;
    setLang(state.lang);
    speak(state.voice);
    draw();
  };
  ws.onclose = (e) => {
    ws = null;
    if (e.code === 4401) showAuth();
    else setTimeout(connect, 2000);
  };
}

// --- sign in, first setup, password reset ---
async function showAuth(mode) {
  if (ws) {
    ws.onclose = null;
    ws.close();
    ws = null;
  }
  state = null;
  auth = await api("/api/auth/status");
  if (auth.logged_in && !mode) return start();
  $("#app").hidden = true;
  const box = $("#auth");
  box.hidden = false;
  mode = mode || (auth.account ? "login" : "register");
  const err = `<p class="err" id="auth-err"></p>`;
  const forms = {
    login: `<h1>${t("Sign in")}</h1><form data-auth="login">
      <input name="email" type="email" autocomplete="username" placeholder="${t("Email")}" required>
      <input name="password" type="password" autocomplete="current-password" placeholder="${t("Password")}" required>
      ${err}<button class="ok">${t("Sign in")}</button></form>
      ${auth.touchscreen ? `<button class="link" data-auth-mode="reset">${t("Forgot password?")}</button>` : ""}`,
    register: auth.touchscreen ? `<h1>${t("Create the house account")}</h1><form data-auth="register">
      <input name="name" placeholder="${t("Your name")}" maxlength="40" required>
      <input name="email" type="email" placeholder="${t("Email")}" required>
      <input name="password" type="password" autocomplete="new-password" placeholder="${t("Password")}" required>
      <input name="password2" type="password" autocomplete="new-password" placeholder="${t("Repeat password")}" required>
      ${err}<button class="ok">${t("Create account")}</button></form>` : `<h1>Homie</h1><p>${t("touchscreen_only")}</p>`,
    reset: `<h1>${t("Reset password")}</h1><button class="ok" data-auth-reset="card">${t("Use the reset card")}</button>
      <form data-auth="recover"><p class="muted">${t("Lost the card? Use the recovery code")}</p>
      <input name="email" type="email" placeholder="${t("Email")}" required>
      <input name="code" placeholder="${t("Recovery code")}" required>${err}<button>${t("Confirm")}</button></form>
      <button class="link" data-auth-mode="login">${t("Back")}</button>`,
  };
  put(box, `<div class="auth-card"><img src="img/homie.webp" alt="" class="auth-logo">${forms[mode]}</div>`);
}

function authError(res) {
  const p = $("#auth-err");
  if (p) p.textContent = t(res.err, { m: Math.ceil((res.retry_s || 60) / 60) });
}

function recoveryHtml(code) {
  return `<h2>${t("Recovery code")}</h2><p class="code">${esc(code)}</p>
    <p>${t("Save this recovery code somewhere safe. It is shown only once.")}</p>`;
}

function showRecovery(code) {
  put($("#auth"), `<div class="auth-card">${recoveryHtml(code)}
    <button class="ok" data-auth-mode="done">${t("I saved it")}</button></div>`);
}

async function resetFlow(res, mode) {
  if (!res.ok) return authError(res);
  const box = $("#auth");
  put(box, `<div class="auth-card"><h1>${t("Reset password")}</h1><p>${t(mode === "recover"
    ? "Then hold a new reset card to the reader" : "Hold the card to the reader")}</p>
    <p class="muted">${t("Waiting for the card…")}</p></div>`);
  for (;;) {
    await new Promise((r) => setTimeout(r, 1000));
    const st = await api("/api/auth/reset/status", { reset_id: res.reset_id });
    if (st.state === "ok") break;
    if (st.state !== "wait") return showAuth("reset");
  }
  put(box, `<div class="auth-card"><h1>${t("Reset password")}</h1><p>${t("Card accepted. Choose a new password.")}</p>
    <form data-auth="finish" data-reset="${esc(res.reset_id)}">
    <input name="password" type="password" autocomplete="new-password" placeholder="${t("New password")}" required>
    <input name="password2" type="password" autocomplete="new-password" placeholder="${t("Repeat password")}" required>
    <p class="err" id="auth-err"></p><button class="ok">${t("Save")}</button></form></div>`);
}

async function onAuthSubmit(form) {
  const f = Object.fromEntries(new FormData(form));
  const kind = form.dataset.auth;
  if (kind === "login") {
    const res = await api("/api/auth/login", f);
    return res.ok ? start() : authError(res);
  }
  if (kind === "register") {
    const res = await api("/api/auth/register", f);
    return res.ok ? showRecovery(res.recovery_code) : authError(res);
  }
  if (kind === "recover") return resetFlow(await api("/api/auth/reset/start", f), "recover");
  if (kind === "finish") {
    const res = await api("/api/auth/reset/finish", { ...f, reset_id: form.dataset.reset });
    if (!res.ok) return authError(res);
    return res.recovery_code ? showRecovery(res.recovery_code) : start();
  }
}

async function start() {
  $("#auth").hidden = true;
  auth = await api("/api/auth/status");
  connect();
}

// --- one click handler for the whole page ---
const ctx = () => ({ api, cmd, state, auth, go, toast, openSheet, recoveryHtml });

document.addEventListener("click", async (ev) => {
  const el = ev.target.closest("[data-cmd],[data-go],[data-ack],[data-act],[data-auth-mode],[data-auth-reset]");
  if (!el) return;
  const d = el.dataset;
  if (d.authMode) return d.authMode === "done" ? start() : showAuth(d.authMode);
  if (d.authReset) return resetFlow(await api("/api/auth/reset/start", {}), "reset");
  if (d.go) return go(JSON.parse(d.go));
  if (d.ack) {
    hideBanner();
    return api(`/api/alerts/${d.ack}/ack`, {});
  }
  if (d.cmd) {
    el.classList.add("busy");
    const res = await cmd(d.cmd, d.args ? JSON.parse(d.args) : {});
    el.classList.remove("busy");
    if (res && res.ok === false) toast(t(res.err));
    return;
  }
  if (d.act === "close-sheet") return openSheet("");
  if (d.act) await ACTIONS[d.act]?.(el, ctx());
});

document.addEventListener("submit", async (ev) => {
  const form = ev.target;
  ev.preventDefault();
  if (form.dataset.auth) return onAuthSubmit(form);
  const make = FORMS[form.dataset.form];
  if (!make) return;
  const res = await make(Object.fromEntries(new FormData(form)), ctx(), form);
  if (res && res.ok === false) return toast(t(res.err, { m: Math.ceil((res.retry_s || 60) / 60) }));
  form.reset();
  document.activeElement?.blur();
  if (res?.recovery_code) return openSheet(`${recoveryHtml(res.recovery_code)}
    <button class="ok" data-act="close-sheet">${t("I saved it")}</button>`);
  if (!res?.quiet) toast(t("Saved"));
  draw(true);
});

document.addEventListener("focusout", () => setTimeout(() => pending && draw(), 50));

let toastTimer = 0;
export function toast(text) {
  const el = $("#toast");
  el.textContent = text;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 2500);
}

setInterval(() => {   // keep the clock right between state updates
  const c = $(".clock");
  if (c) c.textContent = clock();
}, 10000);

export const clock = () => new Date().toLocaleTimeString(state?.lang === "ro" ? "ro-RO" : "en-GB",
  { hour: "2-digit", minute: "2-digit" });

showAuth();
