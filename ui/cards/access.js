// Access: door cards + the account screen (password, recovery code, reset card, sign out). Hub: hub/homie.
// Adding a card: press the button, then tap the card on the door reader within 30 s (no UID to type).
import { btn, esc } from "./util.js";
import { t } from "../i18n.js";

const ROLE = { door: "Door card" };

export default {
  title: "Access",
  show: (s) => s.auth?.configured,
  render: (s) => {
    const a = s.auth;
    const cards = a.cards.map((c) => `<div>${esc(t(ROLE[c.role]))} &middot; <span class="muted">${esc(c.uid)}</span>
        ${btn(t("Remove"), "auth.card_remove", { card: c.uid }, "off sm")}</div>`).join("") || `<div class="muted">${t("No cards yet")}</div>`;
    const enroll = a.enroll
      ? `<div class="answer">${t("Tap the {role} on the door reader... {n} s", { role: t(ROLE[a.enroll.role]).toLowerCase(), n: a.enroll.left_s })}
          ${btn(t("Cancel"), "auth.card_cancel", {}, "off sm")}</div>`
      : `<div><button class="sm" data-ui="door-card">${t("Add door card")}</button></div>`;   // asks for the password
    return `${cards}${enroll}
      <div class="muted">${a.reset_card ? t("Reset card: set") : ""}</div>`;   // the Account button: Settings > Account has it
  },
};
