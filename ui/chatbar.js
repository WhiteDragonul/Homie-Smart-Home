// Homie, the assistant bar on the home screen (under the 3D house): Mip, last answer, text box.
// The quick questions (QUICK) live on Homie's own page (homiepage.js).
// Built once (typing is never interrupted by a state update); only the answer line follows the state.
// Answers come from the hub (hub/homie, "chat.ask"). Text only: no microphone anywhere (project rule).
import { send, toast } from "./core.js";
import { ICON } from "./tiles.js";
import { speak, isKiosk } from "./voice.js";
import { homie, typeOut } from "./homie.js";   // Homie = the little smiling house
import { t } from "./i18n.js";

export const QUICK = [["sleep", "Get the house ready for sleep", "moon"], ["status", "How is the house?", "house"], ["help", "I need help", "sos"]];
let busy = false;

export function chatHTML() {
  return `<div class="cb" data-osk-lift>
    <div class="cb-top"><span class="cb-badge" data-go="homie" title="${t("Open Homie's page")}"><span class="cb-av cb-homie">${homie()}</span><b>Homie</b></span></div>
    <div class="cb-reply" aria-live="polite" data-go="homie"><span class="cb-dot"></span><span class="cb-txt"></span></div>
    <form class="cb-form" autocomplete="off">
      <input name="q" maxlength="300" placeholder="${t("Tell Homie what to do...")}" enterkeyhint="send">
      <button type="submit" class="cb-send" title="${t("Send")}" aria-label="${t("Send")}">${ICON.send}</button>
    </form></div>`;
}

// An answer ("ok") is typed out while Homie's mouth moves; anything else shows at once.
function setReply(root, text, state = "") {
  const r = root.querySelector(".cb-reply"), h = root.querySelector(".homie");
  r.className = `cb-reply ${state}`;
  root._stopType?.();
  h?.classList.remove("talk");
  if (state !== "ok") { r.querySelector(".cb-txt").textContent = text; return; }
  h?.classList.add("talk");
  root._stopType = typeOut(r.querySelector(".cb-txt"), text, () => h?.classList.remove("talk"));
}

async function ask(root, args) {
  if (busy) return;
  busy = true;
  setReply(root, t("Homie is thinking..."), "wait");
  const r = await send("chat.ask", { ...args, from: isKiosk() ? "screen" : "phone" }).catch(() => null);
  busy = false;
  if (!r || r.ok === false) return setReply(root, t("I can't reach the house right now. Please try again."), "err");
  root._last = r.reply;   // updateChat must not type it a second time
  setReply(root, r.reply, "ok");
  if (!isKiosk()) speak(r.reply);   // the kiosk already reads it from the hub (decisions.say)
}

// Mount once into the grid cell; events stay on the element.
export function mountChat(el) {
  if (el._chat) return;
  el._chat = true;
  el.innerHTML = chatHTML();
  el.addEventListener("click", (e) => {
    if (e.target.closest("[data-go]")) return;   // Mip, the name or the answer: let app.js open Homie's page
    e.stopPropagation();   // the grid's tile / long-press handlers must not see these taps
    const q = e.target.closest("[data-chat-quick]");
    if (q) return ask(el, { quick: q.dataset.chatQuick });
  });
  el.addEventListener("pointerdown", (e) => e.stopPropagation());
  el.querySelector("form").addEventListener("submit", (e) => {
    e.preventDefault();
    const input = el.querySelector("input"), text = input.value.trim();
    if (!text) return toast(t("Write Homie what to do"));
    input.value = "";
    ask(el, { text });
  });
}

// The last answer, also when it was asked from another screen (phone -> kiosk).
export function updateChat(el, s) {
  const c = s.chat;
  if (!el._chat || !c?.reply || busy || el._last === c.reply) return;
  const first = el._last === undefined;   // page just opened: show the old answer, do not type it again
  el._last = c.reply;
  if (first) { el.querySelector(".cb-reply").className = "cb-reply ok"; el.querySelector(".cb-txt").textContent = c.reply; return; }
  setReply(el, c.reply, "ok");
}
