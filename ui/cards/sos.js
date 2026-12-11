// Big SOS button.
import { btn } from "./util.js";
import { t } from "../i18n.js";
export default {
  title: "Ajutor",
  render: () => btn("SOS", "sos.trigger", {}, "danger big") + `<div class="muted">${t("Starts the countdown for 112 (simulated)")}</div>`,
};
