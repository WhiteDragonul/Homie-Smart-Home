// "Defense": what the IDS blocked: scans, forged frames, login brute force, floods, USB.
import { esc } from "./util.js";
import { t, th, locale } from "../i18n.js";

export default {
  title: "Defense",
  render: (s) => {
    const i = s.ids;
    return `<div class="row"><span>${t("Forged frames blocked")}</span><b>${i.blocked}</b></div>
      <div class="row"><span>${t("Scans blocked")}</span><b>${i.scans}</b></div>
      <div class="row"><span>${t("Failed logins")}</span><b>${i.login_fails}</b></div>
      <div class="row"><span>${t("Command floods")}</span><b>${i.floods}</b></div>
      <div class="row"><span>${t("USB devices blocked")}</span><b>${i.usb || 0}</b></div>
      <div class="row"><span>${t("Blocked outgoing traffic")}</span><b class="${i.exfil ? "bad" : ""}">${i.exfil}</b></div>
      ${i.events.slice(0, 5).map((e) => `<div class="muted">${new Date(e.ts * 1000).toLocaleTimeString(locale())} &middot; ${esc(th(e.text))}</div>`).join("")}
`;
  },
};
