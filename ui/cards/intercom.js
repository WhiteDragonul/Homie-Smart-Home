// Intercom: history, card names, test doorbell. The ringing screen itself is a full-screen overlay (core.js).
import { btn, esc } from "./util.js";
import { t, th, locale } from "../i18n.js";

const hm = (ts) => new Date(ts * 1000).toLocaleString(locale(), { hour: "2-digit", minute: "2-digit", day: "numeric", month: "short" });
export default {
  title: "Intercom",
  render: (s) => {
    const ic = s.intercom;
    return `${btn(t("Ring the doorbell (test)"), "intercom.ring", { visitor: "test" }, "sm")}
      ${s.door.last_uid && s.door.last_uid !== "reset" ? `<button class="off sm" data-ui="card-name">${t("Name the last card")} (${esc(s.door.last_uid)})</button>` : ""}
      ${ic.history.map((h) => `<div class="row">${h.photo ? `<img src="/api/photos/${esc(h.photo)}" alt="" style="height:48px;border-radius:8px">` : ""}
        <span>${esc(hm(h.ts))} &middot; ${esc(th(h.visitor))}</span><b>${esc(th(h.outcome))}</b></div>`).join("")}
      ${Object.entries(ic.cards || {}).map(([u, n]) => `<div class="row muted">${esc(u)}: ${esc(n)} ${btn("&times;", "card.name", { uid: u, name: "" }, "off sm")}</div>`).join("")}`;
  },
};
