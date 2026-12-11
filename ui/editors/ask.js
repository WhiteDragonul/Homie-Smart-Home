// Free question for the assistant, typed on an on-screen keyboard (the kiosk has no physical one).
// English or Romanian (screen language ro): the local model (Qwen3 1.7B) answers well in both; the hub refuses others
// (err lang_unsupported), so other screen languages ask in English.
import { lang } from "../i18n.js";

const KEYS = ["1234567890", "QWERTYUIOP", "ASDFGHJKL", "ZXCVBNM", "?,.'"];
const TX = {
  en: { title: "Ask the assistant", hint: "Type your question in English...", space: "space", ask: "Ask", close: "Close",
    starts: ["What ", "When ", "How ", "Did I ", "Is the ", "Should I "], extra: "",
    err: { bad_question: "Type a question", busy: "The assistant is already answering",
      lang_unsupported: "Please ask in English", assistant_off: "The assistant is off" } },
  ro: { title: "Întreabă asistentul", hint: "Scrie întrebarea...", space: "spațiu", ask: "Întreabă", close: "Închide",
    starts: ["Ce ", "Când ", "Cum ", "Am luat ", "Este ", "Câte "], extra: "ĂÂÎȘȚ",
    err: { bad_question: "Scrie o întrebare", busy: "Asistentul răspunde deja",
      lang_unsupported: "Întreabă în română sau engleză", assistant_off: "Asistentul e oprit" } },
};
const MAX = 300;

export function open({ send }) {
  const el = document.createElement("div");
  el.id = "editor";
  const L = lang() === "ro" ? "ro" : "en", X = TX[L];
  let q = "", msg = "";
  const esc = (v) => v.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const draw = () => {
    el.innerHTML = `<div class="big">${X.title}</div>
      <div class="field on">${esc(q) || `<span class="muted">${X.hint}</span>`}</div>
      <div>${X.starts.map((s) => `<button class="off sm" data-a="start" data-v="${s}">${s.trim()}</button>`).join("")}</div>
      <div class="kbd">${[...KEYS, X.extra].filter(Boolean).map((r) => `<div>${[...r].map((k) => `<button class="off" data-a="key" data-v="${esc(k)}">${esc(k)}</button>`).join("")}</div>`).join("")}
        <div><button class="off space" data-a="key" data-v=" ">${X.space}</button><button class="off" data-a="back">&#9003;</button></div></div>
      <div><button data-a="ask">${X.ask}</button><button class="off" data-a="close">${X.close}</button> <span class="bad">${esc(msg)}</span></div>`;
  };
  el.onclick = async (ev) => {
    const b = ev.target.closest("[data-a]");
    if (!b) return;
    const a = b.dataset.a, v = b.dataset.v;
    msg = "";
    if (a === "close") return el.remove();
    if (a === "start") q = v;
    else if (a === "key" && q.length < MAX) q += !q.trim() || /[.?!]\s*$/.test(q) ? v : v.toLowerCase();  // capital only at a sentence start
    else if (a === "back") q = q.slice(0, -1);
    else if (a === "ask") {
      const r = await send("assistant.ask", { question: q, lang: L });
      if (r.ok) return el.remove();
      msg = X.err[r.err] || `Error: ${r.err}`;
    }
    draw();
  };
  draw();
  document.body.append(el);
}
