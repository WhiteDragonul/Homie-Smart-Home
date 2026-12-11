// Simulated lights / curtains / TV / coffee / thermostat / music (what the scenes switch).
import { btn, esc } from "./util.js";
import { t, tn } from "../i18n.js";

const MUSIC = [null, "radio", "jazz", "natura"];
const COFFEE = { off: "Off", brewing: "Brewing...", ready: "Ready" };

export default {
  title: "Lumini (simulat)",
  render: (s) => {
    const sim = s.sim;
    const lights = Object.entries(sim.lights).map(([room, on]) =>
      btn(`${esc(tn(room))}: ${t(on ? "On" : "Off")}`, "sim.set", { device: "lights", room, value: !on }, on ? "" : "off")).join("");
    const curtains = Object.entries(sim.curtains || {}).map(([room, v]) =>
      btn(`${esc(tn(room))}: ${v ? `${v}%` : t("Closed")}`, "sim.set", { device: "curtains", room, value: v ? 0 : 100 }, v ? "" : "off")).join("");
    const nextMusic = MUSIC[(MUSIC.indexOf(sim.music ?? null) + 1) % MUSIC.length];
    return `<div class="muted">${t("Lights")}</div>${lights}
      <div class="muted">${t("Curtains")}</div>${curtains}
      <div class="muted">${t("Other")}</div>
      ${btn(`TV: ${t(sim.tv ? "On" : "Off")}`, "sim.set", { device: "tv", value: !sim.tv }, sim.tv ? "" : "off")}
      ${btn(`${t("Coffee")}: ${t(COFFEE[sim.coffee] || "Off")}`, "sim.set", { device: "coffee", value: sim.coffee === "off" }, sim.coffee === "off" ? "off" : "")}
      ${btn(`${t("Music")}: ${sim.music ? esc(tn(sim.music)) : t("Off")}`, "sim.set", { device: "music", value: nextMusic }, sim.music ? "" : "off")}
      <div class="row"><span>${t("Thermostat")}</span><b>${sim.thermostat}&deg;</b>
        ${btn("&minus;", "sim.set", { device: "thermostat", value: sim.thermostat - 1 }, "off sm")}
        ${btn("+", "sim.set", { device: "thermostat", value: sim.thermostat + 1 }, "off sm")}</div>`;
  },
};
