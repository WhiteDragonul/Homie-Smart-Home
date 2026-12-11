// Energy use ("Consum"): today's total, per hour, last 7 days, per device.
// No current sensor yet: values are estimated (on-time x rated watts) and labelled "estimat".
// Until hub/homie exists the card shows SAMPLE below; the hub will fill state.energy
// with the same shape (docs/software/contract-consum.md), so the card needs no change then.
import { esc } from "./util.js";
import { t, tn, locale } from "../i18n.js";

export const SAMPLE = {
  estimated: true,
  sample: true,
  day: "2026-12-09",
  hourly_wh: [62, 60, 60, 61, 60, 63, 140, 1180, 210, 95, 90, 92, 110, 98, 96, 94, 120, 260, 340, 380, 360, 290, 150, 70],
  days: [
    { day: "2026-12-03", wh: 4900 }, { day: "2026-12-04", wh: 5300 }, { day: "2026-12-05", wh: 6100 },
    { day: "2026-12-06", wh: 5800 }, { day: "2026-12-07", wh: 4700 }, { day: "2026-12-08", wh: 5200 },
    { day: "2026-12-09", wh: 4541 },
  ],
  devices: [
    { id: "fridge", name: "Frigider", room: "bucatarie", watts: 120, on: true, today_wh: 1440 },
    { id: "coffee", name: "Aparat cafea", room: "bucatarie", watts: 1000, on: false, today_wh: 1000 },
    { id: "tv", name: "TV", room: "living", watts: 80, on: true, today_wh: 320 },
    { id: "light.living", name: "Lumina living", room: "living", watts: 9, on: true, today_wh: 54 },
    { id: "light.dormitor", name: "Lumina dormitor", room: "dormitor", watts: 9, on: false, today_wh: 27 },
    { id: "light.bucatarie", name: "Lumina bucatarie", room: "bucatarie", watts: 9, on: false, today_wh: 18 },
  ],
};

const kwh = (wh) => (wh / 1000).toFixed(wh < 10000 ? 1 : 0);

// Bar chart, no library. hi: index drawn in the accent colour (current hour / today).
// labels: text under the bars, spread across the width (first, ..., last).
function bars(vals, hi, labels) {
  const W = 240, H = 44, n = vals.length, gap = n > 10 ? 1 : 4;
  const max = Math.max(1, ...vals), bw = W / n - gap;
  const rects = vals.map((v, i) => {
    const h = Math.max(1, (v / max) * H);
    return `<rect x="${(i * (W / n)).toFixed(1)}" y="${(H - h).toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}"
      fill="${i === hi ? "var(--accent)" : "var(--muted)"}"/>`;
  }).join("");
  return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true" style="width:100%;height:44px;margin-top:8px">${rects}</svg>
    <div class="muted" style="display:flex;justify-content:space-between">${labels.map((l) => `<span>${l}</span>`).join("")}</div>`;
}

export default {
  title: "Consum",
  render: (s) => {
    const e = s.energy || SAMPLE;
    const hourly = e.hourly_wh || [];
    const total = hourly.reduce((a, b) => a + b, 0);
    const now = new Date().getHours();
    const days = e.days || [];
    const devs = [...(e.devices || [])].sort((a, b) => b.today_wh - a.today_wh);
    const tag = e.estimated ? `${t("estimated")}, ` : "";
    const sample = e.sample ? `<div class="muted">${t("Test data, no hub")}</div>` : "";
    const list = devs.slice(0, 4).map((d) =>
      `<div class="row"><span>${d.on ? "&#9679;" : "&#9675;"} ${esc(d.id.startsWith("light.") ? t("{room} light", { room: tn(d.id.slice(6)) }) : tn(d.id, d.name))}</span>
        <b>${kwh(d.today_wh)} kWh</b></div>`).join("");
    return `<div class="big">${kwh(total)} kWh</div><div class="muted">${tag}${t("today")}</div>
      ${bars(hourly, now, ["0", "6", "12", "18", "23"])}
      ${days.length ? bars(days.map((d) => d.wh), days.length - 1,
        days.map((d) => new Date(d.day + "T12:00").toLocaleDateString(locale(), { weekday: "short" }))) : ""}
      ${list}${sample}`;
  },
};
