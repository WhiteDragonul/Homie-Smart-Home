// Settings > Simulation: show the house reacting without touching a sensor.
// Works with the fake and the real Arduino; gone in the HOMIE_PROD build (state.sim).
import { btn } from "./util.js";
import { t } from "../i18n.js";
const ev = (label, e) => `<button class="off" data-dev='${JSON.stringify(e)}'>${label}</button>`;
export default {
  title: "Simulation",
  show: (s) => !!s.sim,
  render: (s) =>
    ev(t("Motion"), { evt: "motion" }) +
    ev(t("Cold") + " 14C", { evt: "climate", temp_c: 14, humidity: 45 }) +
    ev(t("Normal") + " 22C", { evt: "climate", temp_c: 22.5, humidity: 45 }) +
    ev(t("Hot") + " 31C", { evt: "climate", temp_c: 31, humidity: 45 }) +
    ev(t("Dry") + " 20%", { evt: "climate", temp_c: 22.5, humidity: 20 }) +
    (s.arduino.fake ? ev(t("DHT unplugged"), { evt: "dht", on: false }) : "") +
    ev(t("Gas!"), { evt: "gas", level: 800 }) + ev(t("Gas OK"), { evt: "gas", level: 100 }) +
    ev(t("Good card"), { evt: "rfid", uid: "a1b2c3d4" }) + ev(t("Unknown card"), { evt: "rfid", uid: "deadbeef" }) +
    ev(t("Motion in the bathroom"), { evt: "motion", room: "baie" }) + ev(t("Motion in the kitchen"), { evt: "motion", room: "bucatarie" }) +
    btn(t("Still (fine)"), "inactivity.simulate", { why: "still" }, "off") + btn(t("Too long in the bathroom"), "inactivity.simulate", { why: "bathroom" }, "off") +
    btn(t("Pet seen"), "pets.simulate", { room: "living" }, "off") +
    btn(t("Medication now"), "med.simulate", {}, "off"),
};
