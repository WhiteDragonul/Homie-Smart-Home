// "If... then..." rule from a sentence (rule.parse). The proposal is shown in the Rules card to confirm.
import { keyboard } from "./kbd.js";
import { t } from "../i18n.js";

export function open({ send }) {
  keyboard({
    title: t("Describe the rule"),
    hints: ["Aprinde lumina in living cand intru seara", "La 22:30 incuie usa", "Daca temperatura e peste 27 trage draperiile",
      "Turn on the kitchen light when motion in the morning"],
    onSubmit: async (text) => {
      const r = await send("rule.parse", { text });
      return r.ok ? null : t("Not understood: try a sensor (motion, gas, temperature, door, card) or a time");
    },
  });
}
