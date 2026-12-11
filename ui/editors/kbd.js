// Shared on-screen keyboard (the kiosk has no physical one). keyboard({title, hints, value, onSubmit}).
// onSubmit(text) returns an error string to show, or nothing to close. Everything shown is escaped.
import { t } from "../i18n.js";
import { esc } from "../cards/util.js";

const KEYS = ["1234567890", "QWERTYUIOP", "ASDFGHJKL", "ZXCVBNM", ":-,.#/@"];

export function keyboard({ title, hints = [], value = "", max = 200, onSubmit }) {
  const el = document.createElement("div");
  el.id = "editor";
  let q = value, msg = "";
  const draw = () => {
    el.innerHTML = `<div class="big">${esc(title)}</div>
      <div class="field on">${esc(q) || '<span class="muted">...</span>'}</div>
      <div>${hints.map((s, i) => `<button class="off sm" data-a="hint" data-i="${i}">${esc(s)}</button>`).join("")}</div>
      <div class="kbd">${KEYS.map((r) => `<div>${[...r].map((k) => `<button class="off" data-a="key" data-v="${esc(k)}">${esc(k)}</button>`).join("")}</div>`).join("")}
        <div><button class="off space" data-a="key" data-v=" ">${esc(t("space"))}</button><button class="off" data-a="back">&#9003;</button></div></div>
      <div><button data-a="ok">OK</button><button class="off" data-a="close">${esc(t("Close"))}</button> <span class="bad">${esc(msg)}</span></div>`;
  };
  el.onclick = async (ev) => {
    const b = ev.target.closest("[data-a]");
    if (!b) return;
    const a = b.dataset.a;
    msg = "";
    if (a === "close") return el.remove();
    if (a === "hint") q = hints[+b.dataset.i];
    else if (a === "key" && q.length < max) q += !q.trim() ? b.dataset.v : b.dataset.v.toLowerCase();
    else if (a === "back") q = q.slice(0, -1);
    else if (a === "ok") {
      const err = await onSubmit(q.trim());
      if (!err) return el.remove();
      msg = err;
    }
    draw();
  };
  draw();
  document.body.append(el);
}
