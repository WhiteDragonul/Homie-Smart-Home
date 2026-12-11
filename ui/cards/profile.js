// Profile for the 112 message: address, person, medical notes.
import { esc } from "./util.js";
import { t } from "../i18n.js";

export default {
  title: "Profile and configuration",
  render: (s) => {
    const p = s.profile;
    return `<div class="muted">${esc(p.address || t("No address yet"))}${p.person ? " &middot; " + esc(p.person) : ""}${p.medical ? " &middot; " + esc(p.medical) : ""}</div>
      <button class="sm" data-ui="profile">${t("Edit profile")}</button>`;
  },
};
