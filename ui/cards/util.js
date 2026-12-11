// Small helpers shared by cards.
import { t } from "../i18n.js";
export const btn = (label, cmd, args = {}, cls = "") =>
  `<button class="${cls}" data-cmd="${cmd}" data-args="${esc(JSON.stringify(args))}">${label}</button>`;
export const ago = (ts) => (ts ? t("{n}s ago", { n: Math.round(Date.now() / 1000 - ts) }) : t("never"));
// Escape anything that comes from state before putting it in innerHTML (alert text, UIDs, reasons).
export const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
