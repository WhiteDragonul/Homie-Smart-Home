// Clima page in the "Smart AC" style: arc dial for the desired temperature (sim.thermostat, 16-28 C),
// what the DHT11 reads now, mode (heat / cool / fan), swipe to turn the unit on/off, daily on/off program, 24 h chart.
// Gas (MQ-2) is not shown here: it only raises an alert when there is a leak.
import { btn, esc } from "./util.js";
import { DI, head, arc, onArc, slider, toggle, chip, ruleOf, saveRule, pickTime } from "../devpage.js";
import { send } from "../core.js";
import { t } from "../i18n.js";

const COLOR = { ok: "var(--fg)", warn: "var(--warn)", crit: "var(--bad)" };

// Tiny line chart, no library. points: [[ts, value], ...]; band: [lo, hi] comfort zone drawn behind the line.
function spark(points, band, unit, color) {
  const W = 240, H = 44;
  if (points.length < 2) return "";
  const vals = points.map((p) => p[1]);
  let lo = Math.min(...vals), hi = Math.max(...vals);
  if (hi - lo < 4) { const m = (hi + lo) / 2; lo = m - 2; hi = m + 2; }  // min 4 units tall, so noise looks like noise
  const t0 = points[0][0], t1 = points[points.length - 1][0] || t0 + 1;
  const x = (t) => ((t - t0) / Math.max(1, t1 - t0)) * W;
  const y = (v) => H - ((v - lo) / (hi - lo)) * H;
  const line = points.map((p) => `${x(p[0]).toFixed(1)},${y(p[1]).toFixed(1)}`).join(" ");
  const b0 = Math.max(lo, band[0]), b1 = Math.min(hi, band[1]);
  const bandRect = b1 > b0 ? `<rect x="0" y="${y(b1).toFixed(1)}" width="${W}" height="${(y(b0) - y(b1)).toFixed(1)}" fill="var(--ok)" opacity=".15"/>` : "";
  return `<div class="spark"><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">${bandRect}
      <polyline points="${line}" fill="none" stroke="${color}" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>
    <span class="muted">${Math.min(...vals).toFixed(1)}&ndash;${Math.max(...vals).toFixed(1)}${unit}</span></div>`;
}

const MIN = 16, MAX = 28;
const MODES = [["heat", "sun", "Heating"], ["cool", "snow", "Cooling"], ["fan", "wind", "Fan"]];
const PROG = { on: ["ac_on", "Program: porneste clima la {t}", true, "07:00"], off: ["ac_off", "Program: opreste clima la {t}", false, "23:00"] };
const progRule = ([id, name, value]) => (time, enabled) =>
  saveRule(id, name, time, enabled, [{ cmd: "sim.set", args: { device: "ac", value }, label: value ? "Turn the AC on" : "Turn the AC off" }]);

onArc("thermo", (v) => send("sim.set", { device: "thermostat", value: v }));

function status(s) {
  const ac = s.sim.ac, want = s.sim.thermostat, c = s.climate;
  if (!ac.on) return t("Off");
  if (ac.mode === "fan") return t("Fan only");
  if (c.stale || c.temp_c == null) return t("No data from the sensor");
  if (ac.mode === "heat" && c.temp_c < want - 0.5) return t("Heating to {n}&deg;C", { n: want });
  if (ac.mode === "cool" && c.temp_c > want + 0.5) return t("Cooling to {n}&deg;C", { n: want });
  return t("Target temperature reached");
}

function program(s) {
  const on = ruleOf(s, PROG.on[0]), off = ruleOf(s, PROG.off[0]);
  const enabled = !!(on?.enabled || off?.enabled);
  const tOn = on?.when.value || PROG.on[3], tOff = off?.when.value || PROG.off[3];
  return `<div class="dv-card"><div class="dv-row"><b>${t("Daily schedule")}</b>${toggle(`data-acprog="${enabled ? 0 : 1}"`, enabled)}</div>
    <div class="dv-chips${enabled ? "" : " dim"}">${chip(t("Turn on at"), tOn, 'data-actime="on"')}${chip(t("Turn off at"), tOff, 'data-actime="off"')}</div></div>`;
}

document.addEventListener("click", (ev) => {
  const s = window.__dvState;
  const p = ev.target.closest("[data-acprog]");
  if (p && s) {
    const en = p.dataset.acprog === "1";
    progRule(PROG.on)(ruleOf(s, "ac_on")?.when.value || PROG.on[3], en);
    progRule(PROG.off)(ruleOf(s, "ac_off")?.when.value || PROG.off[3], en);
    return;
  }
  const tm = ev.target.closest("[data-actime]");
  if (tm && s) {
    const P = PROG[tm.dataset.actime], r = ruleOf(s, P[0]);
    pickTime(tm.dataset.actime === "on" ? t("Turn the AC on at") : t("Turn the AC off at"), r?.when.value || P[3],
      (time) => progRule(P)(time, true));
  }
});

export default {
  title: "Clima si aer",
  bare: true,
  render: (s) => {
    window.__dvState = s;
    const c = s.climate, ac = s.sim.ac, want = s.sim.thermostat;
    const hist = c.history || [];
    const live = c.ts ? [[c.ts, c.temp_c, c.humidity]] : [];  // last reading, even when stale
    const pts = [...hist, ...live];
    const now = c.stale || c.temp_c == null ? "--" : esc(c.temp_c);
    const charts = pts.length >= 2
      ? spark(pts.map((p) => [p[0], p[1]]), [18, 27], "&deg;C", "var(--accent)") + spark(pts.map((p) => [p[0], p[2]]), [30, 70], "%", "#8b8b90")
      : `<div class="muted">${t("The chart appears after the first few minutes")}</div>`;
    return `<div class="dv">
      <div class="dv-card dv-main${ac.on ? "" : " off"}">
        <div class="dv-hero">${head(t("Air conditioner"), `${t("Thermostat")} &middot; ${ac.on ? t("on") : t("off")}`)}<img class="dv-pic ac" src="img/ac.webp" alt=""></div>
        ${arc("thermo", want, MIN, MAX, t("Target temperature"))}
        <div class="dv-now">${btn("&minus;", "sim.set", { device: "thermostat", value: want - 1 }, "plain dv-rb")}
          <div><small>${t("Indoors now")}</small><b style="color:${COLOR[c.temp_level] || "inherit"}">${now}&deg;C</b>
            <span>${t("Humidity")} ${esc(c.humidity ?? "--")}% &middot; ${status(s)}</span></div>
          ${btn("+", "sim.set", { device: "thermostat", value: want + 1 }, "plain dv-rb")}</div>
        <div class="dv-modes">${MODES.map(([m, ic, name]) =>
          `<button class="plain${ac.on && ac.mode === m ? " on" : ""}" data-cmd="sim.set" data-args="${esc(JSON.stringify({ device: "ac_mode", value: m }))}">${DI[ic]}<span>${t(name)}</span></button>`).join("")}</div>
        ${ac.on ? slider("ac", t("Turn off"), "sim.set", { device: "ac", value: false }, DI.bolt, DI.boltOff)
                : slider("ac", t("Turn on"), "sim.set", { device: "ac", value: true }, DI.boltOff, DI.bolt, "go")}
      </div>
      ${program(s)}
      <div class="dv-card"><div class="dv-row"><b>${t("Last 24 h")}</b></div>${charts}</div>
    </div>`;
  },
};
