// Photos taken on alarm, refused card, intercom, away mode. Local only.
import { btn, esc } from "./util.js";
import { t, th, locale } from "../i18n.js";

export default {
  title: "Camera gallery",
  render: (s) => {
    const c = s.camera;
    return `${btn(t("Take a photo"), "camera.snapshot", { reason: "manual" }, "sm")}
      ${c.available ? "" : `<span class="muted">${t("No camera: events are recorded without a photo")}</span>`}
      <div>${c.gallery.map((g) => `<figure style="display:inline-block;margin:4px;text-align:center">
        ${g.name ? `<img src="/api/photos/${esc(g.name)}" alt="" style="height:90px;border-radius:10px">` : `<div class="muted" style="height:90px;width:120px">&#128247;</div>`}
        <figcaption class="muted">${esc(th(g.reason))} ${new Date(g.ts * 1000).toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit" })}${g.person === 0 ? " &middot; " + t("animal") : g.person ? " &middot; " + t("person") : ""}</figcaption></figure>`).join("")}</div>`;
  },
};
