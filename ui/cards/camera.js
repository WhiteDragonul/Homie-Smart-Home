// Pi Camera live view / last snapshot.
import { t } from "../i18n.js";
export default {
  title: "Camera",
  render: (s) => s.camera.available
    ? `<img src="/api/camera/stream" style="width:100%;border-radius:8px" alt="camera">`
    : `<div class="muted">${t("Camera unavailable")}</div>`,
};
