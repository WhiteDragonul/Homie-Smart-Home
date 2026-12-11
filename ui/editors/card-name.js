// Name the last card seen at the door ("Vecina Ana"): the intercom shows it when that card rings.
import { keyboard } from "./kbd.js";
import { t } from "../i18n.js";

export function open({ getState, send }) {
  const uid = getState().door.last_uid;
  if (!uid) return;
  keyboard({ title: `${t("Name for card")} ${uid}`, max: 30, value: (getState().intercom.cards || {})[uid.toUpperCase()] || "",
    onSubmit: async (name) => {
      const r = await send("card.name", { uid, name });
      return r.ok ? null : r.err;
    } });
}
