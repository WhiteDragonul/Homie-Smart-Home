// Assistant: quick buttons (answered by the hub from its own data, in the screen language),
// free question on an on-screen keyboard (local AI model, English or Romanian, marked "may be wrong"), settings.
// On top: Homie, the little house (ui/homie.js): sways when idle, thinks, hops at an answer.
import { btn, esc } from "./util.js";
import { t, lang, locale } from "../i18n.js";
import { homie } from "../homie.js";

const LEN = ["short", "medium", "long"];
const hhmm = (ts) => new Date(ts * 1000).toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit" });

export default {
  title: "Assistant",
  render: (s) => {
    const a = s.assistant, en = ["en", "ro"].includes(lang());   // languages the model answers in
    const model = (a.model || a.models[0] || "").replace(/\.gguf$/i, "").replace(/-Instruct.*$/i, "");
    const ai = !a.enabled ? `<span class="muted">${t("Free questions (AI): off")}</span>`
      : !en ? `<span class="muted">${t("Free questions (AI): English or Romanian only")}</span>`
      : a.available ? `<span class="muted">${t("Free questions: local model {m}", { m: esc(model) })}</span>`
      : `<span class="bad">${t("The AI model is not running on the Pi (the buttons still work)")}</span>`;
    const ask = a.busy ? "" : `<div>
        ${btn(t("How is home?"), "assistant.ask", { preset: "casa", lang: lang() }, "sm")}
        ${btn(t("Daily summary"), "assistant.ask", { preset: "rezumat", lang: lang() }, "sm")}
        ${btn(t("Medications"), "assistant.ask", { preset: "medicamente", lang: lang() }, "sm")}
        ${a.enabled && en ? `<button class="sm" data-ui="ask">${t("Ask")}...</button>` : ""}</div>`;
    const q = a.question ? `<div class="muted">&laquo;${esc(a.question)}&raquo;</div>` : "";
    const meta = a.source === "ai" ? `${t("AI answer, may be wrong")} &middot; ${a.took_s} s` : "";
    const body = a.busy ? `<div class="answer thinking">${t("Thinking...")} (${t("up to a minute")})</div>`
      : a.error ? `<div class="answer bad">${esc(a.error)}</div>`
      : a.answer ? `<div class="answer ${a.source === "ai" ? "ai" : ""}">${esc(a.answer)}</div>
          <div class="muted">${meta} ${btn(t("Close"), "assistant.clear", {}, "off sm")}</div>`
      : a.history.length ? `<div class="muted">${t("Last")}: ${hhmm(a.history[0].ts)} &laquo;${esc(a.history[0].q)}&raquo;</div>` : "";
    const next = LEN[(LEN.indexOf(a.length) + 1) % LEN.length];
    const settings = a.answer || a.busy ? "" : `<div class="muted settings">
        ${btn(t(a.enabled ? "Turn AI off" : "Turn AI on"), "assistant.config", { enabled: !a.enabled }, "off sm")}
        ${a.enabled ? btn(`${t("AI answer")}: ${t(a.length)}`, "assistant.config", { length: next }, "off sm") : ""}
        ${a.history.length ? btn(t("Clear history"), "assistant.forget", {}, "off sm") : ""}</div>`;
    const mood = a.busy ? "curious" : a.error ? "sad" : a.answer ? "happy" : "neutral";
    return `${homie(mood)}<div class="big homie-name">Homie</div>${ask}${q}${body}${ai}${settings}`;
  },
};
