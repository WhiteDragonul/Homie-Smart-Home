// New scene: pick actions from a list, then type a name (scene.save). No code, no config file.
import { keyboard } from "./kbd.js";
import { t } from "../i18n.js";

const ROOMS = ["living", "bucatarie", "dormitor", "baie", "hol"];
const WINDOWS = ["living", "bucatarie", "dormitor"];  // rooms with curtains
const OPTIONS = [
  ...ROOMS.flatMap((r) => [
    { label: `Light ${r} on`, cmd: "light.set", args: { room: r, on: true } },
    { label: `Light ${r} off`, cmd: "light.set", args: { room: r, on: false } },
    ...(WINDOWS.includes(r) ? [
      { label: `Curtains ${r} open`, cmd: "sim.set", args: { device: "curtains", room: r, value: 100 } },
      { label: `Curtains ${r} closed`, cmd: "sim.set", args: { device: "curtains", room: r, value: 0 } },
    ] : []),
  ]),
  // the other software devices, each in its room (hub hub/homie EXTRA)
  ...[["lamps", "Bedside lamps"], ["nightlight", "Night light"], ["mirror", "Mirror light"], ["towel", "Towel rail"], ["hood", "Hood"]]
    .flatMap(([device, name]) => [
      { label: `${name} on`, cmd: "sim.set", args: { device, value: true } },
      { label: `${name} off`, cmd: "sim.set", args: { device, value: false } },
    ]),
  { label: "Warm light everywhere", cmd: "light.set", args: { room: "all", on: true, kelvin: 2700 } },
  { label: "Coffee", cmd: "sim.set", args: { device: "coffee", value: true } },
  { label: "TV on", cmd: "sim.set", args: { device: "tv", value: true } },
  { label: "TV off", cmd: "sim.set", args: { device: "tv", value: false } },
  { label: "Music: jazz", cmd: "sim.set", args: { device: "music", value: "jazz" } },
  { label: "Music off", cmd: "sim.set", args: { device: "music", value: null } },
  { label: "Thermostat 22", cmd: "sim.set", args: { device: "thermostat", value: 22 } },
  { label: "Thermostat 19", cmd: "sim.set", args: { device: "thermostat", value: 19 } },
  { label: "Lock the door", cmd: "lock.set", args: { locked: true } },
  { label: "Arm the alarm", cmd: "alarm.set", args: { armed: true } },
];

export function open({ send }) {
  const el = document.createElement("div");
  el.id = "editor";
  const picked = new Set();
  const draw = () => {
    el.innerHTML = `<div class="big">${t("New scene")}: ${t("pick the actions")}</div>
      <div>${OPTIONS.map((o, i) => `<button class="sm ${picked.has(i) ? "ok" : "off"}" data-i="${i}">${o.label}</button>`).join("")}</div>
      <div><button data-a="next" ${picked.size ? "" : "disabled"}>${t("Next")}</button><button class="off" data-a="close">${t("Close")}</button></div>`;
  };
  el.onclick = (ev) => {
    const b = ev.target.closest("button");
    if (!b) return;
    if (b.dataset.a === "close") return el.remove();
    if (b.dataset.a === "next") {
      el.remove();
      const steps = [...picked].map((i) => ({ cmd: OPTIONS[i].cmd, args: OPTIONS[i].args, label: OPTIONS[i].label }));
      return keyboard({ title: t("Scene name"), max: 24, onSubmit: async (name) => {
        if (!name) return t("Type a name");
        const r = await send("scene.save", { name, icon: "sparkle", steps });
        return r.ok ? null : r.err;
      } });
    }
    const i = +b.dataset.i;
    picked.has(i) ? picked.delete(i) : picked.add(i);
    draw();
  };
  draw();
  document.body.append(el);
}
