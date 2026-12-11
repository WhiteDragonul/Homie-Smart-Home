// RFID + relay door lock.
import { btn, ago, esc } from "./util.js";
import { t } from "../i18n.js";
export default {
  title: "Usa",
  render: (s) => `
    <div class="big">${t(s.door.locked ? "Locked" : "Unlocked")}</div>
    ${s.door.locked ? btn(t("Unlock"), "lock.set", { locked: false }) : btn(t("Lock"), "lock.set", { locked: true })}
    <div class="muted">${t("Last card")}: ${esc(s.door.last_uid ?? "-")} ${s.door.last_granted === false ? `(${t("denied")})` : ""} ${ago(s.door.last_ts)}</div>
    ${s.door.last_uid && s.door.last_uid !== "reset" && s.door.last_granted === false ? btn(t("Allow this card"), "rfid.allow", { uid: s.door.last_uid, allow: true }, "ok") : ""}
    ${s.door.last_uid && s.door.last_uid !== "reset" && s.door.last_granted ? btn(t("Remove this card's access"), "rfid.allow", { uid: s.door.last_uid, allow: false }, "off") : ""}`,
};
