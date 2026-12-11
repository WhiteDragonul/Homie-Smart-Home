// Phones: a one-time code + QR (10 minutes) for the Homie app, and the phones that joined the house.
import { btn, esc } from "./util.js";
import { t } from "../i18n.js";

export default {
  title: "Phone",
  render: (s) => {
    const c = s.cloud || {}, inv = c.invite;
    if (!c.enabled) return `<div class="muted">${t("Phones need the cloud: set SUPABASE_URL in homie.env")}</div>`;
    return `${inv ? `<div class="big">${esc(inv.code)}</div>${inv.link ? `<div class="muted">${esc(inv.link)}</div>` : ""}
        ${inv.qr ? `<img class="qr" src="${esc(inv.qr)}" alt="">` : ""}`
        : btn(t("Pair a phone"), "cloud.invite", {}, "sm")}
      ${c.members.map((x) => `<div class="row"><span>${esc(x.name)}</span>${btn(t("Remove"), "cloud.remove", { user_id: x.user_id }, "off sm")}</div>`).join("")}
      ${c.online ? "" : `<div class="muted">${t("Offline: phones get the news when the internet is back")}</div>`}`;
  },
};
