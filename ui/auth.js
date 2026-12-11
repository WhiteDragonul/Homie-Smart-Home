// Login / register / reset screens, shown in #lock before the app starts.
// Hub side: hub/homie/auth.py + /api/auth/* in app.py. The session lives in an HttpOnly cookie:
// this file never sees it. Register and password reset only work on the touchscreen (loopback), not from phones.
// Every value shown is escaped with esc() before it goes into the page.
import { esc } from "./cards/util.js";
import { setHTML, toast } from "./core.js";
import { t, addTexts } from "./i18n.js";
import { kbdHTML, put } from "./osk.js";
// Eye icon on password fields: open = show the password, crossed = hide it again.
const EYE = ['<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
  '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.6 5.1A10.7 10.7 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-2.9 3.7M6.6 6.6C3.7 8.4 2 12 2 12s3.6 7 10 7c1.9 0 3.6-.6 5-1.5M9.9 9.9a3 3 0 0 0 4.2 4.2M3 3l18 18"/></svg>'];

const $ = (s) => document.querySelector(s);
const MIN = 10;   // same as auth.PW_MIN
let st = {};      // last /api/auth/status
let S = { step: "", msg: "", f: {} };   // f = typed values, kept across redraws
let timer = null;

async function api(path, body) {
  const r = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}) });
  return r.json().catch(() => ({ ok: false, err: "offline" }));
}

function errText(r) {
  S.refused = r.err === "pw_common" ? S.f.pw : S.refused;
  const E = {
    bad_email: t("Enter a valid email address"), bad_name: t("Type your name"),
    pw_mismatch: t("The passwords are different"), pw_short: t("The password needs at least {n} characters", { n: MIN }),
    pw_long: t("The password is too long"), pw_weak: t("The password is too simple"),
    pw_upper: t("Add an uppercase letter (A-Z)"), pw_digit: t("Add a digit (0-9)"), pw_symbol: t("Add a symbol, for example - ! ?"),
    pw_common: t("This password is too easy to guess. Try three words with a dash, for example Masa-Verde-Copac-7"),
    password_needed: t("Type the password first"),
    bad_login: t("Wrong email or password"),
    locked: t("Too many tries. Wait {m} min or reset the password with the reset card.", { m: Math.ceil((r.retry_s || 60) / 60) }),
    bad_password: t("Wrong password"), bad_code: t("Wrong email or recovery code"),
    touchscreen_only: t("This works only on the screen in the house"), no_reset_card: t("No reset card is set up"),
    busy: t("A reset is already in progress, try again in a minute"), card_needed: t("Tap the reset card first"),
    already_setup: t("This house has one account. Sign in with its email."), not_paired: t("Pair this phone from the screen in the house first"),
    window_closed: t("Time is up. Type the password again."),
  };
  return E[r.err] || t("Something went wrong ({e})", { e: r.err });
}

// ---------- screens ----------
const field = (id, label, type = "text", auto = "off") => `<label class="au-f"><span>${esc(label)}</span>
  <input id="au-${id}" type="${type}" autocomplete="${auto}" autocapitalize="off" spellcheck="false" maxlength="128"
    ${st.touchscreen ? 'inputmode="none"' : ""} value="${esc(S.f[id] || "")}">
  ${type === "password" ? `<button type="button" class="au-eye" data-au="eye" data-for="au-${id}" title="${esc(t("Show"))}" aria-label="${esc(t("Show"))}">${EYE[0]}</button>` : ""}</label>`;

// Strength meter + checklist under a new password. Same rules as auth.password_problem on the hub; the hub also
// refuses common words ("Parola2024!"). Updated live while typing (no redraw: the cursor and keyboard stay put).
const RULES = [
  ["len", (p) => p.length >= MIN, () => t("At least {n} characters", { n: MIN })],
  ["up", (p) => /\p{Lu}/u.test(p), () => t("An uppercase letter (A-Z)")],
  ["dig", (p) => /\d/.test(p), () => t("A digit (0-9)")],
  ["sym", (p) => /[^\p{L}\d]/u.test(p), () => t("A symbol, for example - ! ?")],
];
function pwHelpHTML(p = "", p2 = "") {
  const met = RULES.filter(([, ok]) => ok(p)).length;
  const refused = p && p === S.refused;   // the hub just said "too easy to guess" for exactly this password
  const lvl = !p ? "none" : refused || met < RULES.length ? "weak" : p.length >= 14 ? "strong" : "good";
  const word = refused ? t("Too easy to guess") : { none: "", weak: t("Weak"), good: t("Good"), strong: t("Strong") }[lvl];
  const li = (ok, label) => `<li class="${ok ? "ok" : ""}"><b aria-hidden="true">${ok ? "✓" : "○"}</b>${esc(label)}</li>`;
  return `<div class="au-meter lv-${lvl}" aria-live="polite"><i></i><span>${esc(word)}</span></div>
    <ul class="au-rules">${RULES.map(([, ok, label]) => li(ok(p), label())).join("")}${li(p && p === p2, t("Both passwords are the same"))}</ul>`;
}
const pwHelp = () => `<div id="au-pwhelp">${pwHelpHTML(S.f.pw, S.f.pw2)}</div>`;
document.addEventListener("input", (ev) => {
  if (!["au-pw", "au-pw2"].includes(ev.target.id)) return;
  const box = document.getElementById("au-pwhelp");
  if (box) setHTML(box, pwHelpHTML(document.getElementById("au-pw")?.value || "", document.getElementById("au-pw2")?.value || ""));
});

const btn = (a, label, cls = "") => `<button type="button" class="au-btn ${cls}" data-au="${a}">${esc(label)}</button>`;
const link = (a, label) => `<button type="button" class="au-link" data-au="${a}">${esc(label)}</button>`;
const card = (icon, title, sub, body) => `<div class="au-card"><div class="au-icon">${icon}</div>
  <h1>${esc(title)}</h1>${sub ? `<p class="au-sub">${esc(sub)}</p>` : ""}${body}
  <p class="au-msg" role="alert">${esc(S.msg)}</p></div>`;

const I = {
  home: `<img class="au-logo" src="img/logo-192.png" alt="">`,   // Homie, the app logo
  key: `<svg viewBox="0 0 24 24"><circle cx="8" cy="12" r="4"/><path d="M12 12h9m-3 0v3m-3-3v2"/></svg>`,
  card: `<svg viewBox="0 0 24 24"><rect x="3" y="6" width="18" height="12" rx="2.5"/><path d="M7 10h4m-4 3h6"/><path d="M15.5 9.5a3.5 3.5 0 0 1 0 5m2-7a6 6 0 0 1 0 9"/></svg>`,
  shield: `<svg viewBox="0 0 24 24"><path d="M12 3 5 6v5c0 4.5 3 8.5 7 10 4-1.5 7-5.5 7-10V6z"/><path d="m9 12 2 2 4-4"/></svg>`,
};

const pulse = (text, icon = I.card) => `<div class="au-tap"><div class="au-pulse">${icon}</div><div class="au-count">${esc(text)}</div></div>`;

function tapWait(role) {
  const e = st.enroll;
  return e && e.role === role && e.left_s ? pulse(t("{n} s", { n: e.left_s }))
    : `<div class="au-tap idle">${btn(role === "door" ? "arm-door" : "arm-reset", t("Read the card"), "main")}</div>`;
}

const SCREENS = {
  phone: () => card(I.home, t("Smart Home"), errText({ err: S.err }), ""),
  register: () => card(I.home, t("Create the account"), st.touchscreen ? t("Only once, on this screen.") : "",
    `${field("name", t("Your name"), "text", "name")}${field("email", t("Email"), "email", "username")}
     ${field("pw", t("Password"), "password", "new-password")}
     ${field("pw2", t("Password again"), "password", "new-password")}${pwHelp()}
     ${btn("register", t("Create account"), "main")}
     ${link("to-login", t("Already have an account? Tap to sign in"))}`),
  code: () => card(I.shield, t("Your recovery code"), t("Write it down. It is shown only now."),
    `<div class="au-code">${esc(S.code)}</div>
     <p class="au-note">${esc(t("For when you lose the reset card."))}</p>
     ${btn(S.after, t("I wrote it down"), "main")}`),
  door: () => card(I.card, t("Door card"), t("Tap the door card on the reader."), tapWait("door")),
  reset: () => card(I.key, t("Reset card"), t("Tap a second card. It only resets the password."), tapWait("reset")),
  login: () => card(I.home, t("Sign in"), "",
    `${field("email", t("Email"), "email", "username")}${field("pw", t("Password"), "password", "current-password")}
     ${btn("login", t("Sign in"), "main")}
     ${st.account ? `<p class="au-note">${esc(t("This house has one account. Sign in with its email."))}</p>`
       : link("to-register", t("No account? Sign up"))}
     ${st.touchscreen ? link("forgot", t("Forgot the password?")) : `<p class="au-note">${esc(t("Reset it on the house screen with the reset card."))}</p>`}`),
  forgot: () => card(I.key, t("Reset the password"), t("Tap the reset card on the door reader."),
    `${S.wait ? pulse(t("{n} s", { n: S.wait })) : btn("reset-start", t("Start"), "main")}
     ${link("lost", t("I lost the reset card"))}${link("to-login", t("Back"))}`),
  lost: () => card(I.shield, t("Lost reset card"), t("Enter the code, then tap a new reset card."),
    `${field("email", t("Email"), "email", "username")}${field("code", t("Recovery code"))}
     ${S.wait ? pulse(t("Tap the new card... {n} s", { n: S.wait })) : btn("recover-start", t("Continue"), "main")}
     ${link("to-login", t("Back"))}`),
  account: () => card(I.shield, t("Account"), t("Signed in as {e}", { e: st.email || "" }),
    `${btn("to-chpw", t("Change password"))}${btn("to-adddoor", t("Add door card"))}${btn("to-newcode", t("New recovery code"))}
     ${st.touchscreen ? btn("to-swap", t("Replace the reset card")) : ""}${btn("logout", t("Sign out"), "danger")}
     ${link("close", t("Back"))}`),
  chpw: () => card(I.key, t("Change password"), t("Every other device is signed out."),
    `${field("old", t("Current password"), "password", "current-password")}
     ${field("pw", t("New password"), "password", "new-password")}
     ${field("pw2", t("Password again"), "password", "new-password")}${pwHelp()}${btn("chpw", t("Save"), "main")}${link("to-account", t("Back"))}`),
  newcode: () => card(I.shield, t("New recovery code"), t("The old code stops working."),
    `${field("old", t("Current password"), "password", "current-password")}${btn("newcode", t("Continue"), "main")}${link("to-account", t("Back"))}`),
  swap: () => card(I.key, t("Replace the reset card"), t("The old reset card stops working."),
    `${st.enroll?.role === "reset" ? tapWait("reset") : `${field("old", t("Current password"), "password", "current-password")}${btn("swap", t("Continue"), "main")}`}
     ${link("to-account", t("Back"))}`),
  adddoor: () => card(I.card, t("New door card"), t("A door card opens the door, so your password is needed."),
    `${st.enroll?.role === "door" ? tapWait("door") : `${field("old", t("Current password"), "password", "current-password")}${btn("adddoor", t("Continue"), "main")}`}
     ${link("close", t("Back"))}`),
  doorok: () => card(I.card, t("Door card saved"), t("It opens the door from now on."), btn("close", t("OK"), "main")),
  // Leave the kiosk (Settings > Minimize): the Pi desktop behind it has a terminal, so the password is needed
  kioskexit: () => card(I.key, t("Minimize"), t("Shows the Pi desktop. Your password is needed."),
    `${field("old", t("Current password"), "password", "current-password")}${btn("kioskexit", t("Minimize"), "main")}${link("close", t("Back"))}`),
  newpw: () => card(I.key, t("New password"), t("The card was read. Choose a new password."),
    `${field("pw", t("New password"), "password", "new-password")}
     ${field("pw2", t("Password again"), "password", "new-password")}${pwHelp()}${btn("reset-finish", t("Save"), "main")}`),
};

function draw() {
  const el = $("#lock");
  el.hidden = false;
  setHTML(el, `<div class="au-wrap">${SCREENS[S.step]()}</div><div id="au-kbdbox">${st.touchscreen ? kbd() : ""}</div>`);
  if (S.step !== drawn) el.querySelector(".au-card")?.classList.add("enter");
  drawn = S.step;
  const inp = target();
  if (!inp) kbOpen = false;
  el.className = "au" + (kbOpen ? " kb-open" : "");
  if (inp && kbOpen) inp.focus();
  else if (!st.touchscreen && !document.activeElement?.closest?.("#lock input")) el.querySelector("input")?.focus();   // phone / PC: native keyboard
}

// On-screen keyboard state (touchscreen): it opens when a field is tapped and always types into that field.
let kbOpen = false, lastId = null, drawn = "";
const target = () => (lastId && document.getElementById(lastId)) || null;

function showKbd(inp) {
  lastId = inp.id;
  kbOpen = true;
  $("#lock").classList.add("kb-open");
  setTimeout(() => inp.scrollIntoView({ block: "center" }), 0);   // keep the field above the keyboard
}

function hideKbd() {
  kbOpen = false;
  $("#lock")?.classList.remove("kb-open");
  document.activeElement?.closest?.("#lock input")?.blur();
}

function go(step, extra = {}) {
  clearInterval(timer);
  timer = null;
  S = { ...S, step, msg: "", wait: 0, ...extra };
  draw();
}

function read() { document.querySelectorAll("#lock input").forEach((i) => { S.f[i.id.slice(3)] = i.value; }); }

// ---------- on-screen keyboard (the kiosk has no physical one) ----------
let layer = "a";
const kbd = () => kbdHTML(layer);
const redrawKbd = () => setHTML($("#au-kbdbox"), kbd());

function next(inp) {
  const all = [...document.querySelectorAll("#lock input")], i = all.indexOf(inp);
  if (all[i + 1]) { all[i + 1].focus(); if (st.touchscreen) showKbd(all[i + 1]); }
  else { hideKbd(); document.querySelector("#lock .au-btn.main")?.click(); }
}

function typeKey(b) {
  if (b.dataset.kx === "hide") return hideKbd();
  const inp = target();
  if (!inp) return;
  if (b.dataset.k !== undefined) {
    put(inp, b.dataset.k, false);
    if (layer === "A") { layer = "a"; redrawKbd(); }
  } else if (b.dataset.kx === "back") put(inp, "", true);
  else if (b.dataset.kx === "shift") { layer = layer === "A" ? "a" : "A"; redrawKbd(); }
  else if (b.dataset.kx === "sym") { layer = layer === "s" ? "a" : "s"; redrawKbd(); }
  else if (b.dataset.kx === "next") return next(inp);
  inp.focus();
}

// ---------- actions ----------
let busy = false;
async function act(a, b) {
  read();
  S.msg = "";
  const f = S.f;
  if (a === "eye") {
    const i = document.getElementById(b.dataset.for);
    i.type = i.type === "password" ? "text" : "password";
    const shown = i.type === "text";
    b.innerHTML = EYE[shown ? 1 : 0];   // fixed SVG, no user text
    b.title = b.ariaLabel = shown ? t("Hide") : t("Show");
    return;
  }
  if (a === "to-login") return go("login");
  if (a === "to-register" && !st.touchscreen) { S.msg = t("The account is made on the screen in the house. Ask the family to help."); return draw(); }   // SECURITY.md: account only on the touchscreen
  if (a === "to-register" && st.account) return go("login", { msg: t("This house has one account. Sign in with its email.") });
  if (a === "to-register") return go("register");
  if (a === "close") { clearInterval(timer); S = { step: "", msg: "", f: {} }; $("#lock").hidden = true; return; }
  if (a.startsWith("to-") && SCREENS[a.slice(3)]) { S.f = {}; return go(a.slice(3)); }
  if (a === "logout") return logout();
  if (a === "forgot") return go("forgot");
  if (a === "lost") return go("lost");
  if (busy) return;
  busy = true;
  try {
    if (a === "register") {
      if (f.pw !== f.pw2) { S.msg = t("The passwords are different"); return draw(); }
      const r = await api("/api/auth/register", { name: f.name, email: f.email, password: f.pw, password2: f.pw2 });
      if (!r.ok) { S.msg = errText(r); return draw(); }
      S.f = {};
      return go("code", { code: r.recovery_code, after: st.touchscreen ? "start-door" : "done" });   // cards are read later on the house screen
    }
    if (a === "start-door") { await refresh(); go("door"); return arm("door"); }
    if (a === "arm-door" || a === "arm-reset") return arm(a === "arm-door" ? "door" : "reset");
    if (a === "login") {
      const r = await api("/api/auth/login", { email: f.email, password: f.pw });
      if (!r.ok) { S.f.pw = ""; S.msg = errText(r); return draw(); }
      return location.reload();
    }
    if (a === "reset-start" || a === "recover-start") {
      const r = await api("/api/auth/reset/start", a === "recover-start" ? { email: f.email, code: f.code } : {});
      if (!r.ok) { S.msg = errText(r); return draw(); }
      S.rid = r.reset_id;
      S.wait = r.wait_s;
      draw();
      return pollReset();
    }
    if (a === "reset-finish") {
      const r = await api("/api/auth/reset/finish", { reset_id: S.rid, password: f.pw, password2: f.pw2 });
      if (!r.ok) { S.msg = errText(r); return draw(); }
      S.f = {};
      if (r.recovery_code) return go("code", { code: r.recovery_code, after: "done" });
      return location.reload();
    }
    if (a === "done") return location.reload();
    if (a === "chpw") {
      const r = await api("/api/auth/password", { old: f.old, password: f.pw, password2: f.pw2 });
      if (!r.ok) { S.f.old = ""; S.msg = errText(r); return draw(); }
      S.f = {};
      return go("account", { msg: t("Done") });
    }
    if (a === "newcode") {
      const r = await api("/api/auth/recovery-code", { password: f.old });
      if (!r.ok) { S.f.old = ""; S.msg = errText(r); return draw(); }
      S.f = {};
      return go("code", { code: r.recovery_code, after: "to-account" });
    }
    if (a === "adddoor") {
      const r = await api("/api/auth/door-card", { password: f.old });
      if (!r.ok) { S.f.old = ""; S.msg = errText(r); return draw(); }
      S.f = {};
      await refresh();
      draw();
      return waitCard("door", () => go("doorok"), (msg) => { S.msg = msg; draw(); });
    }
    if (a === "kioskexit") {
      const r = await api("/api/auth/kiosk-exit", { password: f.old });
      if (!r.ok) { S.f.old = ""; S.msg = errText(r); return draw(); }
      S = { step: "", msg: "", f: {} };
      $("#lock").hidden = true;
      return;
    }
    if (a === "swap") {
      const r = await api("/api/auth/reset-card", { password: f.old });
      if (!r.ok) { S.f.old = ""; S.msg = errText(r); return draw(); }
      S.f = {};
      return watchSwap();
    }
  } finally { busy = false; }
}

// Waits for the hub to read a card for {role}. The hub counts every tap while enrolling (last_card.seq), so a card
// that was already saved still counts. ok() / fail(msg) are called once.
function waitCard(role, ok, fail) {
  let seq = st.last_card?.seq ?? 0;
  let gone = 0;
  clearInterval(timer);
  timer = setInterval(async () => {
    await refresh();
    const lc = st.last_card || {};
    if (lc.seq > seq && lc.role === role) {
      if (lc.err && st.enroll?.role === role) {   // wrong card: the hub keeps reading, the next tap counts
        seq = lc.seq;
        S.msg = cardErr(lc.err);
        return draw();
      }
      clearInterval(timer);
      return lc.err ? fail(cardErr(lc.err)) : ok();
    }
    if (!st.enroll) {   // the window closes on the tap, a moment before the card is saved: give it one more second
      if (++gone < 2) return;
      clearInterval(timer);
      return fail(t("No card was read. Try again."));
    }
    count(t("{n} s", { n: st.enroll.left_s }));
  }, 1000);
}

const cardErr = (e) => ({
  same_card: t("That is the reset card. Use a different card for the door."),
  last_door_card: t("That is your only door card. Use another card as the reset card."),
}[e] || t("The card could not be saved ({e})", { e }));

async function arm(role) {
  const r = role === "door"
    ? await api("/api/command", { cmd: "auth.card_add", args: { role: "door" } })
    : await api("/api/auth/reset-card", {});
  if (r.ok === false) { S.msg = errText(r); return draw(); }
  await refresh();
  S.msg = "";
  draw();
  waitCard(role, async () => {
    await refresh();
    if (st.complete) return location.reload();
    if (role === "door") { go("reset"); return arm("reset"); }
    draw();
  }, (msg) => { S.msg = msg; draw(); });
}

async function watchSwap() {   // reset card replaced from the Account screen
  await refresh();
  draw();
  waitCard("reset", () => go("account", { msg: t("Done") }), (msg) => go("account", { msg }));
}

// Countdown only: change the number, not the whole screen (a full redraw makes the Pi screen flash).
function count(text) {
  const el = $("#lock .au-count");
  if (el) el.textContent = text; else draw();
}

function pollReset() {
  clearInterval(timer);
  timer = setInterval(async () => {
    const r = await api("/api/auth/reset/status", { reset_id: S.rid });
    if (r.state === "ok") return go("newpw", { rid: S.rid });
    if (r.state === "wait") { S.wait = r.left_s; return count(S.step === "lost" ? t("Tap the new card... {n} s", { n: r.left_s }) : t("{n} s", { n: r.left_s })); }
    clearInterval(timer);
    S.wait = 0;
    S.msg = r.state === "failed" ? t("That is not the right card") : t("Time is up, try again");
    draw();
  }, 1000);
}

async function refresh() {
  const r = await fetch("/api/auth/status");
  st = await r.json().catch(() => ({ err: "offline" }));
  if (!r.ok) st.err = st.err || "not_paired";
  return st;
}

document.addEventListener("pointerdown", (ev) => {
  if (!ev.target.closest?.("#lock.au")) return;
  const b = ev.target.closest(".au-kbd button");
  if (b) { ev.preventDefault(); return typeKey(b); }   // keys never take the focus from the field
  if (!st.touchscreen) return;
  const inp = ev.target.closest("input");
  if (inp) showKbd(inp);
  else if (!ev.target.closest("#au-kbdbox")) hideKbd();   // one tap anywhere else closes the keyboard
});
document.addEventListener("click", (ev) => {
  const b = ev.target.closest("#lock [data-au]");
  if (b) act(b.dataset.au, b);
});
document.addEventListener("keydown", (ev) => {
  if (ev.key === "Enter" && ev.target.closest?.("#lock input")) next(ev.target);
});

// Resolves when the user is logged in and the account has both cards; until then the screens above are shown.
export async function authGate() {
  await refresh();
  if (st.logged_in && st.complete) { $("#lock").hidden = true; return; }
  if (st.err || (!st.account && !st.touchscreen)) { S.err = st.err || "touchscreen_only"; go("phone"); }
  else if (!st.account) go("register");
  else if (!st.logged_in) go("login");
  else if (!st.door_cards) { go("door"); arm("door"); }
  else { go("reset"); arm("reset"); }
  return new Promise(() => {});   // the page reloads once everything is done
}

// Account screen (Settings > Access): change password, new recovery code, new reset card, sign out.
export async function openAccount() {
  await refresh();
  S = { step: "", msg: "", f: {} };
  go("account");
}

// "Add door card" (Access card): the password, then the tap.
export async function openDoorCard() {
  await refresh();
  S = { step: "", msg: "", f: {} };
  go("adddoor");
}

// Settings > Minimize on the Pi: the password, then the kiosk closes (hub/homie/web.py kiosk-exit).
export async function openKioskExit() {
  await refresh();
  S = { step: "", msg: "", f: {} };
  go("kioskexit");
}

export async function logout() {
  await api("/api/auth/logout");
  location.replace(location.pathname);
}

addTexts({ ro: {
  "Test": "Testează", "Cancel": "Anulează",
  "Shows the Pi desktop. Your password is needed.": "Arată desktopul Pi. E nevoie de parola ta.", "Minimize": "Minimizează",
  "Time is up. Type the password again.": "Timpul a expirat. Scrie parola din nou.",
  "The phone is signed in": "Telefonul e conectat",
  "Enter a valid email address": "Scrie o adresă de email validă", "Type your name": "Scrie-ți numele",
  "The passwords are different": "Parolele sunt diferite", "The password needs at least {n} characters": "Parola trebuie să aibă cel puțin {n} caractere",
  "The password is too long": "Parola e prea lungă", "The password is too simple": "Parola e prea simplă",
  "Wrong email or password": "Email sau parolă greșită",
  "Too many tries. Wait {m} min or reset the password with the reset card.": "Prea multe încercări. Așteaptă {m} min sau resetează parola cu cartela de resetare.",
  "Wrong password": "Parolă greșită", "Wrong email or recovery code": "Email sau cod de recuperare greșit",
  "This works only on the screen in the house": "Merge doar de pe ecranul din casă", "No reset card is set up": "Nu există cartelă de resetare",
  "A reset is already in progress, try again in a minute": "O resetare e deja în curs, încearcă peste un minut",
  "Tap the reset card first": "Apropie întâi cartela de resetare", "The account already exists": "Contul există deja",
  "This house has one account. Sign in with its email.": "Casa are un singur cont. Intră cu emailul lui.",
  "Pair this phone from the screen in the house first": "Asociază întâi telefonul de pe ecranul din casă",
  "Something went wrong ({e})": "Ceva n-a mers ({e})", "Show": "Arată", "Hide": "Ascunde",
  "Smart Home": "Casa", "Create the account": "Creează contul",
  "Only once, on this screen.": "O singură dată, pe acest ecran.",
  "Your name": "Numele tău", "Email": "Email", "Password (at least {n} characters)": "Parolă (minim {n} caractere)",
  "Already have an account? Tap to sign in": "Ai deja un cont? Apasă ca să te loghezi",
  "No account yet? Create one": "Nu ai cont? Creează unul", "No account? Sign up": "Nu ai cont? Înregistrează-te",
  "The account is made on the screen in the house. Ask the family to help.": "Contul se face pe ecranul din casă. Roagă familia să te ajute.",
  "Password again": "Parola din nou", "Create account": "Creează contul", "Your recovery code": "Codul tău de recuperare",
  "Write it down. It is shown only now.": "Notează-l. Apare doar acum.",
  "For when you lose the reset card.": "Pentru când pierzi cartela de resetare.",
  "I wrote it down": "L-am notat", "Door card": "Cartela pentru ușă", "Tap the door card on the reader.": "Apropie cartela pentru ușă de cititor.",
  "Reset card": "Cartela de resetare",
  "Tap a second card. It only resets the password.": "Apropie a doua cartelă. Ea doar resetează parola.",
  "Read the card": "Citește cartela", "Sign in": "Intră în cont", "Password": "Parolă",
  "Forgot the password?": "Ai uitat parola?", "Reset it on the house screen with the reset card.": "Se resetează pe ecranul din casă, cu cartela de resetare.",
  "Reset the password": "Resetează parola", "Tap the reset card on the door reader.": "Apropie cartela de resetare de cititorul de la ușă.",
  "Start": "Începe", "I lost the reset card": "Am pierdut cartela de resetare", "Back": "Înapoi", "Lost reset card": "Cartelă de resetare pierdută",
  "Enter the code, then tap a new reset card.": "Scrie codul, apoi apropie o cartelă nouă de resetare.",
  "Recovery code": "Cod de recuperare", "Tap the new card... {n} s": "Apropie cartela nouă... {n} s", "Continue": "Continuă",
  "New password": "Parolă nouă", "The card was read. Choose a new password.": "Cartela a fost citită. Alege o parolă nouă.", "Save": "Salvează",
  "No card was saved. Try again (the two cards must be different).": "Nicio cartelă salvată. Încearcă din nou (cele două cartele trebuie să fie diferite).",
  "That is not the right card": "Nu e cartela potrivită", "Time is up, try again": "Timpul a expirat, încearcă din nou",
  "Hide keyboard": "Ascunde tastatura", "Account": "Cont", "No card was read. Try again.": "Nicio cartelă citită. Încearcă din nou.",
  "That is the reset card. Use a different card for the door.": "Aceasta e cartela de resetare. Folosește altă cartelă pentru ușă.",
  "That is your only door card. Use another card as the reset card.": "E singura ta cartelă de ușă. Folosește altă cartelă pentru resetare.",
  "The card could not be saved ({e})": "Cartela nu a putut fi salvată ({e})", "Sign out": "Ieși din cont", "Change password": "Schimbă parola", "New recovery code": "Cod de recuperare nou",
  "Replace the reset card": "Înlocuiește cartela de resetare", "Current password": "Parola actuală",
  "Signed in as {e}": "Conectat ca {e}", "Reset card: set": "Cartelă de resetare: setată", "Done": "Gata",
  "Add an uppercase letter (A-Z)": "Adaugă o literă mare (A-Z)", "Add a digit (0-9)": "Adaugă o cifră (0-9)",
  "Add a symbol, for example - ! ?": "Adaugă un simbol, de exemplu - ! ?",
  "This password is too easy to guess. Try three words with a dash, for example Masa-Verde-Copac-7": "Parola e prea ușor de ghicit. Încearcă trei cuvinte cu liniuță, de exemplu Masa-Verde-Copac-7",
  "Type the password first": "Scrie întâi parola", "At least {n} characters": "Cel puțin {n} caractere",
  "An uppercase letter (A-Z)": "O literă mare (A-Z)", "A digit (0-9)": "O cifră (0-9)", "A symbol, for example - ! ?": "Un simbol, de exemplu - ! ?",
  "Both passwords are the same": "Cele două parole sunt la fel", "Weak": "Slabă", "Good": "Bună", "Strong": "Puternică", "Too easy to guess": "Prea ușor de ghicit",
  "Add door card": "Adaugă cartelă de ușă", "New door card": "Cartelă nouă pentru ușă",
  "A door card opens the door, so your password is needed.": "O cartelă deschide ușa, de aceea e nevoie de parolă.",
  "Door card saved": "Cartela pentru ușă a fost salvată", "It opens the door from now on.": "De acum deschide ușa.", "OK": "OK",
} });
