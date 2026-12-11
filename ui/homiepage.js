// Homie's own page (apps.js "Homie", opened from the Homie bar on home): Mip big on top, the conversation,
// quick questions and a text field. One conversation for the touchscreen and the phone app (hub hub/homie keeps
// state.chat.history), so a message sent from the phone also shows here. Built once; only the messages and Mip's mood
// follow the state, so typing is never interrupted. With the on-screen keyboard open (osk.js) the page shrinks to the
// space above it: the last messages and the field stay visible. All text from people goes through esc().
import { send, setHTML } from "./core.js";
import { esc } from "./cards/util.js";
import { ICON } from "./tiles.js";
import { speak, isKiosk } from "./voice.js";
import { homie, typeOut } from "./homie.js";
import { QUICK } from "./chatbar.js";
import { t, locale } from "./i18n.js";

const CSS = `
#app[data-view="Homie"] #app-body { padding-bottom: 0; overflow: hidden; }
.hp { height: 100%; display: flex; flex-direction: column; gap: 8px; min-height: 0; }
.hp-mip { flex: none; display: flex; justify-content: center; }
.hp-mip .homie { max-width: 140px; margin: 0; transition: max-width .25s; }
.hp-log { flex: 1; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 8px; padding: 4px 2px; scrollbar-width: none; }
.hp-msg { max-width: 82%; padding: 9px 14px; border-radius: 18px; font-size: 18px; line-height: 1.35; overflow-wrap: anywhere; }
.hp-me { align-self: flex-end; color: #1a0f06; background: linear-gradient(145deg, #ffb066, #ff7a1a); border-bottom-right-radius: 6px; }
.hp-bot { align-self: flex-start; background: rgba(255,255,255,.12); border-bottom-left-radius: 6px; }
.hp-bot.err { background: rgba(255,69,58,.25); }
.hp-from { display: block; font-size: 12px; opacity: .7; margin-bottom: 2px; }
.hp-quick { flex: none; display: flex; gap: 6px; overflow-x: auto; scrollbar-width: none; }
.hp-form { flex: none; display: flex; gap: 8px; padding-bottom: 12px; }
.hp-form input { flex: 1; min-width: 0; font-size: 19px; padding: 12px 18px; border-radius: 24px; border: 0; color: inherit; background: rgba(255,255,255,.12); }
.hp-form button { width: 48px; height: 48px; flex: none; border-radius: 50%; border: 0; display: grid; place-items: center; padding: 0; margin: 0; }
.hp-form button svg { width: 22px; height: 22px; }
.hp-form .hp-send { color: #1a0f06; background: linear-gradient(145deg, #ffb066, #ff7a1a); }
.hp-form .hp-mic { background: rgba(255,255,255,.12); color: inherit; }
.hp-form .hp-mic.on { background: #ff453a; }
body.osk-open #app[data-view="Homie"] #app-content { padding-top: 8px; padding-bottom: var(--osk-h, 272px); }
body.osk-open #app[data-view="Homie"] #app-top, body.osk-open .hp-quick { display: none; }
.hp-mini { display: none; flex: none; align-self: center; }
body.osk-open .hp-mip { display: none; }
body.osk-open .hp-mini { display: block; }   /* typing: Mip moves next to the field, the messages get the space */
body.osk-open .hp-form { padding-bottom: 6px; }`;

let styled = false, pending = null, err = null, mood = null, happyT = null;
// a new answer is typed out while Homie talks; typedTs = the last answer already shown (no typing on page open)
let typedTs = null, talking = false, stopType = null;

function style() {
  if (styled) return;
  const el = document.createElement("style");
  el.textContent = CSS;
  document.head.append(el);
  styled = true;
}

const from = () => (isKiosk() ? "screen" : "phone");
const hhmm = (ts) => new Date(ts * 1000).toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit" });

function setMood(root, m) {
  if (m === mood) return;
  mood = m;
  setHTML(root.querySelector(".hp-mip"), homie(m));   // only on a change: the idle animation keeps running
}

function messages(s) {
  const h = s.chat?.history || [];
  const html = h.map((m) => `<div class="hp-msg hp-me">${m.from === "phone" ? `<span class="hp-from">${t("from the phone")}</span>` : ""}${esc(m.q || "")}</div>
      <div class="hp-msg hp-bot"><span class="hp-from">Homie &middot; ${hhmm(m.ts)}</span>${esc(m.reply || "")}</div>`).join("");
  const mine = pending ? `<div class="hp-msg hp-me">${esc(pending)}</div><div class="hp-msg hp-bot">${t("Thinking...")}</div>` : "";
  const bad = err ? `<div class="hp-msg hp-bot err">${esc(err)}</div>` : "";
  return html + mine + bad;
}

function draw(root, s) {
  const log = root.querySelector(".hp-log"), html = messages(s), last = s.chat?.ts;
  if (log._html !== html) {
    stopType?.(); stopType = null; talking = false;
    setHTML(log, html);
    const bot = log.querySelectorAll(".hp-bot:not(.err)");
    const node = !pending && last && last !== typedTs && bot.length && bot[bot.length - 1].lastChild;
    if (node && node.nodeType === Node.TEXT_NODE) {
      typedTs = last;
      talking = true;
      stopType = typeOut(node, node.textContent, () => { talking = false; stopType = null; draw(root, root._s); },
        () => { log.scrollTop = log.scrollHeight; });
    }
    log.scrollTop = log.scrollHeight;
  }
  if (pending) setMood(root, "curious");
  else if (err) setMood(root, "sad");
  else if (talking) setMood(root, "talk");
  else if (last && Date.now() / 1000 - last < 6) {
    setMood(root, "happy");
    clearTimeout(happyT);
    happyT = setTimeout(() => setMood(root, "neutral"), Math.max(500, (last + 6) * 1000 - Date.now()));
  } else setMood(root, "neutral");
}

async function ask(root, args, label) {
  if (pending) return;
  pending = label;
  err = null;
  draw(root, root._s);
  const r = await send("chat.ask", { ...args, from: from() }).catch(() => null);
  pending = null;
  if (!r || r.ok === false) err = t("I can't reach the house right now. Please try again.");
  else if (!isKiosk()) speak(r.reply);   // the kiosk already reads it from the hub (decisions.say)
  draw(root, root._s);
}

function build(body) {
  setHTML(body, `<div class="hp">
      <div class="hp-mip"></div>
      <div class="hp-log" aria-live="polite"></div>
      <div class="hp-quick">${QUICK.map(([q, label, ic]) => `<button class="cb-chip${q === "help" ? " sos" : ""}" data-hp-quick="${q}" data-label="${esc(t(label))}">${ICON[ic]}<span>${esc(t(label))}</span></button>`).join("")}</div>
      <form class="hp-form" autocomplete="off" data-osk-keep>
        <span class="hp-mini cb-av cb-homie">${homie()}</span>
        <input name="q" maxlength="300" placeholder="${t("Write to Homie...")}" enterkeyhint="send">
        <button type="submit" class="hp-send" aria-label="${t("Send")}">${ICON.send}</button>
      </form></div>`);
  const root = body.firstElementChild;
  root.addEventListener("click", async (e) => {
    const q = e.target.closest("[data-hp-quick]");
    if (q) return ask(root, { quick: q.dataset.hpQuick }, q.dataset.label);
  });
  root.querySelector("form").addEventListener("submit", (e) => {
    e.preventDefault();
    const input = root.querySelector("input"), text = input.value.trim();
    if (!text) return;
    input.value = "";
    ask(root, { text }, text);
  });
  // keyboard up: the log got shorter, keep the newest message in view
  root.addEventListener("osk", () => requestAnimationFrame(() => { const l = root.querySelector(".hp-log"); l.scrollTop = l.scrollHeight; }));
  return root;
}

/** apps.js mount(s, body): called on every render with the same #app-body. */
export function homiePage(s, body) {
  style();
  let root = body.querySelector(".hp");
  if (!root) { mood = null; typedTs = s.chat?.ts ?? null; stopType?.(); stopType = null; talking = false; root = build(body); }
  root._s = s;
  draw(root, s);
}
