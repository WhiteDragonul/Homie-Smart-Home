// Homie phone app: sign up or in, join the house with the code from its screen, watch it live, send safe commands,
// get push notifications. Everything goes through Supabase; the house never opens a port to the internet.
import { createClient } from "@supabase/supabase-js";
import "./style.css";

const sb = createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_ANON_KEY);
const VAPID = import.meta.env.VITE_VAPID_PUBLIC_KEY;
const root = document.getElementById("root");

const RO = {
  "Sign in": "Intră în cont", "Create account": "Creează cont", Email: "Email", Password: "Parolă", "Your name": "Numele tău",
  "No account yet?": "Nu ai cont?", "Already have an account?": "Ai deja cont?", "Forgot password?": "Ai uitat parola?",
  "Check your email to confirm the account.": "Verifică emailul ca să confirmi contul.",
  "We sent you a reset link.": "Ți-am trimis un link de resetare.",
  "Join your house": "Intră în casa ta", "On the house screen: Settings › Phones › Invite a phone. Type the code here.":
    "Pe ecranul casei: Setări › Telefoane › Invită un telefon. Scrie codul aici.", Code: "Cod", Join: "Intră",
  "Wrong or expired code": "Cod greșit sau expirat", "Sign out": "Ieși din cont", "Leave this house": "Ieși din casă",
  Door: "Ușă", Locked: "Încuiată", Unlocked: "Descuiată", "Lock now": "Încuie acum", Alarm: "Alarmă", Armed: "Armată",
  Off: "Oprită", "Arm": "Armează", Climate: "Climat", Lights: "Lumini", Scenes: "Scene", Pills: "Pastile", Take: "Am luat",
  "No medicine due": "Niciun medicament de luat", Care: "Grijă", "All good": "Totul e bine", "I'm fine": "Sunt bine",
  "Telling the caregiver": "Anunț aparținătorul", Notifications: "Notificări", "Turn on notifications": "Pornește notificările",
  "Notifications on": "Notificări pornite", "On iPhone: Share › Add to Home Screen first, then open Homie from there.":
    "Pe iPhone: Distribuie › Adaugă pe ecranul principal, apoi deschide Homie de acolo.",
  "Hold for SOS": "Ține apăsat pentru SOS", "Calling 112 in": "Sun la 112 în", "Cancel": "Anulează", "112 was called": "S-a sunat la 112",
  Away: "Plecat", "I'm leaving": "Plec", "I'm back": "M-am întors", "Ask Homie": "Întreabă-l pe Homie",
  "House offline": "Casa e offline", "Last update": "Ultima actualizare", "Doorbell": "Sonerie", Ignore: "Ignoră",
  "Gas detected!": "Gaz detectat!", Sent: "Trimis", "The house did not answer": "Casa nu a răspuns",
  "Not allowed from the phone": "Nu se poate de pe telefon", "Nothing yet": "Nimic încă",
  living: "Living", kitchen: "Bucătărie", bedroom: "Dormitor", bathroom: "Baie", hallway: "Hol",
  morning: "Dimineață", lunch: "Prânz", dinner: "Cină", movie: "Film", sleep: "Somn", away: "Plecat",
};
const EN = { living: "Living room", kitchen: "Kitchen", bedroom: "Bedroom", bathroom: "Bathroom", hallway: "Hallway",
  morning: "Morning", lunch: "Lunch", dinner: "Dinner", movie: "Movie", sleep: "Sleep", away: "Away" };
let lang = localStorage.getItem("lang") || (navigator.language.startsWith("ro") ? "ro" : "en");
const t = (k) => (lang === "ro" ? RO[k] : EN[k]) ?? k;

const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const attr = (o) => esc(JSON.stringify(o));
function put(el, html) {   // DOMParser never runs scripts; all values are escaped
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html");
  el.replaceChildren(...doc.body.childNodes);
}

let toastTimer = 0;
function toast(text) {
  const el = document.getElementById("toast");
  el.textContent = text;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 2800);
}

// ---------- state ----------
let user = null, home = null, house = null, updatedAt = null, notes = [], channel = null, mode = "in";

async function boot() {
  const { data } = await sb.auth.getSession();
  user = data.session?.user ?? null;
  if (!user) return drawAuth();
  const { data: rows } = await sb.from("home_members").select("home_id").eq("user_id", user.id).eq("role", "member").limit(1);
  home = rows?.[0]?.home_id ?? null;
  if (!home) return drawJoin();
  await loadHouse();
}

sb.auth.onAuthStateChange((event) => {
  if (event === "SIGNED_IN" || event === "SIGNED_OUT") boot();
});

async function loadHouse() {
  const [{ data: st }, { data: n }] = await Promise.all([
    sb.from("home_state").select("state, updated_at").eq("home_id", home).maybeSingle(),
    sb.from("notifications").select("id, level, body, created_at").eq("home_id", home).order("id", { ascending: false }).limit(20),
  ]);
  house = st?.state ?? null;
  updatedAt = st?.updated_at ?? null;
  notes = n ?? [];
  if (house?.lang) lang = house.lang;
  if (channel) sb.removeChannel(channel);
  channel = sb.channel(`home-${home}`)
    .on("postgres_changes", { event: "*", schema: "public", table: "home_state", filter: `home_id=eq.${home}` }, (p) => {
      house = p.new.state;
      updatedAt = p.new.updated_at;
      drawHouse();
    })
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "notifications", filter: `home_id=eq.${home}` }, (p) => {
      notes = [p.new, ...notes].slice(0, 20);
      drawHouse();
    })
    .subscribe();
  drawHouse();
}

// ---------- commands: queued in Supabase, run by the hub, answer read back ----------
async function send(cmd, args = {}) {
  const { data, error } = await sb.from("commands").insert({ home_id: home, cmd, args }).select("id").single();
  if (error) return toast(t("Not allowed from the phone"));
  for (let i = 0; i < 20; i++) {
    await new Promise((r) => setTimeout(r, 500));
    const { data: row } = await sb.from("commands").select("status, result").eq("id", data.id).single();
    if (row && row.status !== "pending") {
      if (row.result?.reply) toast(row.result.reply);
      else if (row.status !== "done") toast(row.result?.err === "no_remote_unlock" ? t("Not allowed from the phone") : t("The house did not answer"));
      return row.result;
    }
  }
  toast(t("The house did not answer"));
}

// ---------- screens ----------
function drawAuth(msg = "") {
  const up = mode === "up";
  put(root, `<section class="auth"><img src="homie.webp" alt="" class="logo"><h1>Homie</h1>
    <form id="auth-form">${up ? `<input name="name" placeholder="${t("Your name")}" maxlength="40" required>` : ""}
    <input name="email" type="email" autocomplete="username" placeholder="${t("Email")}" required>
    <input name="password" type="password" autocomplete="${up ? "new-password" : "current-password"}" minlength="10" placeholder="${t("Password")}" required>
    <p class="msg">${esc(msg)}</p><button class="ok">${t(up ? "Create account" : "Sign in")}</button></form>
    <button class="link" data-mode="${up ? "in" : "up"}">${t(up ? "Already have an account?" : "No account yet?")}</button>
    ${up ? "" : `<button class="link" data-act="forgot">${t("Forgot password?")}</button>`}</section>`);
}

function drawJoin(msg = "") {
  const code = new URLSearchParams(location.hash.slice(1)).get("join") || "";
  put(root, `<section class="auth"><img src="homie.webp" alt="" class="logo"><h1>${t("Join your house")}</h1>
    <p class="muted">${t("On the house screen: Settings › Phones › Invite a phone. Type the code here.")}</p>
    <form id="join-form"><input name="code" value="${esc(code)}" placeholder="${t("Code")}" maxlength="12" autocapitalize="characters" required>
    <input name="name" value="${esc(user.user_metadata?.name || "")}" placeholder="${t("Your name")}" maxlength="40" required>
    <p class="msg">${esc(msg)}</p><button class="ok">${t("Join")}</button></form>
    <button class="link" data-act="signout">${t("Sign out")}</button></section>`);
}

function card(title, body, cls = "") {
  return `<section class="card ${cls}"><h3>${title}</h3>${body}</section>`;
}

function drawHouse() {
  if (!house) {
    put(root, `<section class="auth"><h1>Homie</h1><p class="muted">${t("House offline")}</p>
      <button class="link" data-act="signout">${t("Sign out")}</button></section>`);
    return;
  }
  const s = house, e = s.emergency || {};
  const stale = updatedAt && Date.now() - new Date(updatedAt).getTime() > 60000;
  const due = (s.medication?.today || []).filter((d) => d.status === "due" || d.status === "missed");
  const lights = (s.rooms?.list || []).map((r) => {
    const on = s.devices?.lights?.[r.id]?.on;
    return `<button class="chip ${on ? "on" : ""}" data-cmd="light.set" data-args="${attr({ room: r.id, on: !on })}">${t(r.id)}</button>`;
  }).join("");
  const scenes = (s.scenes?.list || []).map((sc) => `<button class="chip ${s.scenes.active === sc.id ? "on" : ""}"
    data-cmd="scene.run" data-args="${attr({ scene: sc.id })}">${esc(sc.name || t(sc.id))}</button>`).join("");
  const alerts = (s.alerts || []).filter((a) => a.level !== "info").slice(-3).reverse()
    .map((a) => `<li class="${esc(a.level)}">${esc(a.text)}</li>`).join("");
  const pushOn = localStorage.getItem("push") === "on";
  put(root, `<header class="top"><div><h1>Homie</h1><span class="muted">${stale ? t("House offline") : `${t("Last update")} ${new Date(updatedAt).toLocaleTimeString()}`}</span></div>
    <button class="sos" data-act="sos">SOS</button></header>
    ${e.active ? `<section class="card danger"><h3>${e.called ? t("112 was called") : `${t("Calling 112 in")} ${esc(e.remaining_s)}s`}</h3>
      <button class="ok wide" data-cmd="emergency.cancel">${t("Cancel")}</button></section>` : ""}
    ${s.gas?.alarm ? `<section class="card danger"><h3>${t("Gas detected!")}</h3></section>` : ""}
    ${s.intercom?.ringing ? `<section class="card warn"><h3>${t("Doorbell")}</h3><button class="wide" data-cmd="intercom.reject">${t("Ignore")}</button></section>` : ""}
    ${alerts ? `<ul class="alerts">${alerts}</ul>` : ""}
    <div class="grid">
    ${card(t("Door"), `<b class="big">${t(s.door?.locked ? "Locked" : "Unlocked")}</b>
      ${s.door?.locked ? "" : `<button class="ok wide" data-cmd="lock.set" data-args="${attr({ locked: true })}">${t("Lock now")}</button>`}`, s.door?.locked ? "" : "warn")}
    ${card(t("Alarm"), `<b class="big">${t(s.alarm?.armed ? "Armed" : "Off")}</b>
      ${s.alarm?.armed ? "" : `<button class="wide" data-cmd="alarm.set" data-args="${attr({ armed: true })}">${t("Arm")}</button>`}`)}
    ${card(t("Climate"), `<b class="big">${s.climate?.temp_c == null ? "–" : `${s.climate.temp_c.toFixed(1)}°`}</b>
      <span class="muted">${s.climate?.humidity == null ? "" : `${s.climate.humidity.toFixed(0)}%`}</span>`)}
    ${card(t("Care"), s.wellbeing?.stage === "ok" ? `<b class="big good">${t("All good")}</b>`
      : `<b class="warn-text">${t("Telling the caregiver")}</b><button class="ok wide" data-cmd="wellbeing.ok">${t("I'm fine")}</button>`)}
    </div>
    ${card(t("Pills"), due.length ? due.map((d) => `<div class="row"><span>${esc(d.time)} · ${esc(d.name)}</span>
      <button class="ok" data-cmd="med.taken" data-args="${attr({ med_id: d.med_id, time: d.time })}">${t("Take")}</button></div>`).join("")
      : `<p class="muted">${t("No medicine due")}</p>`)}
    ${card(t("Lights"), `<div class="chips">${lights}</div>`)}
    ${card(t("Scenes"), `<div class="chips">${scenes}</div>`)}
    ${card(t("Away"), s.away?.active ? `<button class="wide" data-cmd="away.stop">${t("I'm back")}</button>`
      : `<button class="wide" data-act="away">${t("I'm leaving")}</button>`)}
    ${card(t("Ask Homie"), `<form id="ask"><input name="text" maxlength="300" autocomplete="off"><button class="ok">›</button></form>`)}
    ${card(t("Notifications"), `${pushOn ? `<p class="good">${t("Notifications on")}</p>` : `<button class="ok wide" data-act="push">${t("Turn on notifications")}</button>
      <p class="muted small">${t("On iPhone: Share › Add to Home Screen first, then open Homie from there.")}</p>`}
      <ul class="notes">${notes.map((n) => `<li class="${esc(n.level)}"><time>${new Date(n.created_at).toLocaleString()}</time>${esc(n.body)}</li>`).join("")
        || `<li class="muted">${t("Nothing yet")}</li>`}</ul>`)}
    <footer><button class="link" data-act="leave">${t("Leave this house")}</button><button class="link" data-act="signout">${t("Sign out")}</button></footer>`);
}

// ---------- actions ----------
async function enablePush() {
  if (!("serviceWorker" in navigator) || !("PushManager" in window)) return toast(t("On iPhone: Share › Add to Home Screen first, then open Homie from there."));
  const reg = await navigator.serviceWorker.register("sw.js");
  if (await Notification.requestPermission() !== "granted") return;
  const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlKey(VAPID) });
  const j = sub.toJSON();
  const { error } = await sb.from("push_subscriptions").upsert({ endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth },
    { onConflict: "endpoint" });
  if (error) return toast(error.message);
  localStorage.setItem("push", "on");
  drawHouse();
}

function urlKey(b64) {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

let sosTimer = 0;
document.addEventListener("pointerdown", (ev) => {   // SOS needs a 1.5 s hold, never a pocket tap
  const el = ev.target.closest("[data-act=sos]");
  if (!el) return;
  el.classList.add("hold");
  sosTimer = setTimeout(() => { el.classList.remove("hold"); send("sos.trigger"); }, 1500);
});
document.addEventListener("pointerup", () => {
  clearTimeout(sosTimer);
  document.querySelector(".sos.hold")?.classList.remove("hold");
});

document.addEventListener("click", async (ev) => {
  const el = ev.target.closest("[data-cmd],[data-act],[data-mode]");
  if (!el) return;
  const d = el.dataset;
  if (d.mode) {
    mode = d.mode;
    return drawAuth();
  }
  if (d.cmd) {
    el.disabled = true;
    await send(d.cmd, d.args ? JSON.parse(d.args) : {});
    el.disabled = false;
    return;
  }
  if (d.act === "sos") return toast(t("Hold for SOS"));
  if (d.act === "push") return enablePush().catch((e) => toast(e.message));
  if (d.act === "away") {
    const back = new Date(Date.now() + 4 * 3600e3);
    return send("away.start", { until: back.toTimeString().slice(0, 5) });
  }
  if (d.act === "signout") {
    localStorage.removeItem("push");
    return sb.auth.signOut();
  }
  if (d.act === "leave") {
    await sb.from("home_members").delete().eq("home_id", home).eq("user_id", user.id);
    home = null;
    return drawJoin();
  }
  if (d.act === "forgot") {
    const email = root.querySelector("[name=email]").value;
    if (!email) return;
    await sb.auth.resetPasswordForEmail(email, { redirectTo: location.href.split("#")[0] });
    return drawAuth(t("We sent you a reset link."));
  }
});

document.addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const f = Object.fromEntries(new FormData(ev.target));
  if (ev.target.id === "auth-form") {
    const res = mode === "up"
      ? await sb.auth.signUp({ email: f.email, password: f.password, options: { data: { name: f.name } } })
      : await sb.auth.signInWithPassword({ email: f.email, password: f.password });
    if (res.error) return drawAuth(res.error.message);
    if (mode === "up" && !res.data.session) return drawAuth(t("Check your email to confirm the account."));
  } else if (ev.target.id === "join-form") {
    const { data, error } = await sb.rpc("join_home", { p_code: f.code, p_name: f.name });
    if (error || !data) return drawJoin(error?.message || t("Wrong or expired code"));
    history.replaceState(null, "", location.pathname);
    home = data;
    await loadHouse();
  } else if (ev.target.id === "ask" && f.text.trim()) {
    ev.target.reset();
    await send("homie.ask", { text: f.text.trim() });
  }
});

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
boot();
