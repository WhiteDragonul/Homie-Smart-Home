// Audit log: who did what and when (read-only).
import { esc } from "./util.js";
import { t, th, locale } from "../i18n.js";

export default {
  title: "History",
  render: (s) => (s.audit.recent.slice(0, 20).map((a) => `<div class="row"><small class="muted">${new Date(a.ts * 1000).toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit" })}</small>
    <span class="${a.ok ? "" : "bad"}">${esc(th(a.text))}</span><small class="muted">${esc(t(a.source))}</small></div>`).join("") || `<div class="muted">-</div>`),
};
