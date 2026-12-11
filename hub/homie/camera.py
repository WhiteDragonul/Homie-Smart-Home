"""Pi Camera: live view, photos on alarm / doorbell / motion, gallery, person and pet detection. Photos never leave the Pi.

Uses the Pi OS camera tools (rpicam-still / rpicam-vid). Detection is offline: MobileNet-SSD (person / dog / cat) when
the model files are in <data>/models, else the OpenCV HOG person detector, else "person" to stay on the safe side.
Without a camera (laptop) everything still works: available=False and the gallery records the event without a photo.
"""
from __future__ import annotations

import asyncio
import re
import shutil
import subprocess
import threading
import time
from pathlib import Path

from .hub import Hub

KEEP_FILES, GALLERY = 300, 12
MOTION_GAP_S = 60
MOTION_MODES = ("always", "armed", "off")
KEEP_DAYS = (1, 3, 7, 14, 30)
REASONS = re.compile(r"[a-z0-9_-]{1,20}")
PHOTO_NAME = re.compile(r"[\w.-]+\.jpg")
SSD_LABELS = {8: "cat", 12: "dog", 15: "person"}
IDLE_STOP_S = 3


def _tool(name: str) -> str | None:
    return shutil.which(f"rpicam-{name}") or shutil.which(f"libcamera-{name}")


class Camera:
    def __init__(self, hub: Hub):
        self.hub = hub
        self.dir = hub.store.dir / "snapshots"
        self.dir.mkdir(mode=0o700, exist_ok=True)
        self.models = hub.store.dir / "models"
        cfg = hub.store.get("camera", {"motion_photos": "armed", "keep_days": 7})
        hub.state["camera"] = {"available": False, "gallery": [], **cfg}
        self._lock = threading.Lock()
        self._frame: tuple[bytes | None, float] = (None, 0.0)
        self._viewers = 0
        self._thread: threading.Thread | None = None
        self._net = None
        self._last_motion = 0.0
        self._refresh_gallery()
        hub.handle("camera.snapshot", self._snapshot)
        hub.handle("camera.classify", self._classify)
        hub.handle("camera.config", self._config)
        hub.handle("camera.delete", self._delete)
        hub.on("motion", self._on_motion)
        hub.on("_started", lambda _: asyncio.ensure_future(self._detect()))
        hub.on("_tick", self._on_tick)

    # --- helpers that run in a worker thread ---
    def _capture(self, path: Path) -> bool:
        with self._lock:   # the camera cannot be opened twice: reuse the live frame when the stream runs
            frame, t = self._frame
            if frame and time.monotonic() - t < 2:
                path.write_bytes(frame)
                return True
        exe = _tool("still")
        if not exe:
            return False
        try:
            subprocess.run([exe, "-n", "--immediate", "-t", "1", "--width", "1280", "--height", "720", "-o", str(path)],
                           capture_output=True, timeout=15)
        except (OSError, subprocess.TimeoutExpired):
            return False
        return path.is_file()

    def _objects(self, path: Path) -> set[str] | None:
        proto, model = self.models / "MobileNetSSD_deploy.prototxt", self.models / "MobileNetSSD_deploy.caffemodel"
        try:
            import cv2
        except ImportError:
            return None
        img = cv2.imread(str(path))
        if img is None:
            return None
        if proto.is_file() and model.is_file():
            if self._net is None:
                self._net = cv2.dnn.readNetFromCaffe(str(proto), str(model))
            self._net.setInput(cv2.dnn.blobFromImage(cv2.resize(img, (300, 300)), 0.007843, (300, 300), 127.5))
            out = self._net.forward()
            return {SSD_LABELS[int(o[1])] for o in out[0, 0] if o[2] >= 0.5 and int(o[1]) in SSD_LABELS}
        hog = cv2.HOGDescriptor()
        hog.setSVMDetector(cv2.HOGDescriptor_getDefaultPeopleDetector())
        found, _ = hog.detectMultiScale(cv2.resize(img, (640, 360)), winStride=(8, 8), padding=(8, 8), scale=1.05)
        return {"person"} if len(found) else set()

    # --- commands ---
    async def _detect(self):
        exe = _tool("still")
        ok = False
        if exe:
            try:
                out = await asyncio.to_thread(subprocess.run, [exe, "--list-cameras"], capture_output=True, text=True, timeout=8)
                text = out.stdout + out.stderr
                ok = "Available cameras" in text and "No cameras available" not in text
            except (OSError, subprocess.TimeoutExpired):
                pass
        self.hub.state["camera"]["available"] = ok
        self.hub.changed()

    async def _snapshot(self, args):
        reason = args.get("reason", "manual")
        if not (isinstance(reason, str) and REASONS.fullmatch(reason)):
            return {"ok": False, "err": "bad_args"}
        name = time.strftime("%Y%m%d-%H%M%S") + f"-{reason}.jpg"
        ok = self.hub.state["camera"]["available"] and await asyncio.to_thread(self._capture, self.dir / name)
        self.hub.log("camera", f"Photo ({reason})" if ok else f"Photo ({reason}): no camera")
        self._refresh_gallery()
        return {"ok": True, "photo": name if ok else None}

    async def _classify(self, args):
        """{person, kind, photo}. No camera or no detector: person=True (safe side)."""
        snap = await self._snapshot({"reason": "motion"})
        if not snap["photo"]:
            return {"ok": True, "person": True, "kind": None, "photo": None}
        found = await asyncio.to_thread(self._objects, self.dir / snap["photo"])
        if found is None:
            return {"ok": True, "person": True, "kind": None, "photo": snap["photo"]}
        kind = "person" if "person" in found else "dog" if "dog" in found else "cat" if "cat" in found else None
        return {"ok": True, "person": "person" in found, "kind": kind, "photo": snap["photo"]}

    def _config(self, args):
        c = self.hub.state["camera"]
        mode, keep = args.get("motion_photos", c["motion_photos"]), args.get("keep_days", c["keep_days"])
        if mode not in MOTION_MODES or keep not in KEEP_DAYS:
            return {"ok": False, "err": "bad_args"}
        c.update(motion_photos=mode, keep_days=keep)
        self.hub.store.put("camera", {"motion_photos": mode, "keep_days": keep})
        self.hub.changed()

    def _delete(self, args):
        name = args.get("name")
        if name == "all":
            for p in self.dir.glob("*.jpg"):
                p.unlink(missing_ok=True)
        elif isinstance(name, str) and PHOTO_NAME.fullmatch(name):
            (self.dir / name).unlink(missing_ok=True)
        else:
            return {"ok": False, "err": "bad_args"}
        self.hub.log("camera", "Photos deleted")
        self._refresh_gallery()

    def photo_path(self, name: str) -> Path | None:
        """File for GET /api/photos/{name}: only a plain .jpg name, never a path from the client."""
        if not PHOTO_NAME.fullmatch(name):
            return None
        p = self.dir / name
        return p if p.is_file() else None

    def _refresh_gallery(self):
        files = sorted(self.dir.glob("*.jpg"), reverse=True)
        for old in files[KEEP_FILES:]:
            old.unlink(missing_ok=True)
        self.hub.state["camera"]["gallery"] = [p.name for p in files[:GALLERY]]
        self.hub.changed()

    def _on_motion(self, m):
        c, now = self.hub.state["camera"], time.monotonic()
        if not c["available"] or now - self._last_motion < MOTION_GAP_S or self.hub.state["alarm"]["armed"]:
            return   # when armed, the alarm takes its own photo
        if c["motion_photos"] == "always":
            self._last_motion = now
            asyncio.ensure_future(self._snapshot({"reason": "motion"}))

    def _on_tick(self, _):
        if int(time.time()) % 3600 == 0:
            cutoff = time.time() - self.hub.state["camera"]["keep_days"] * 86400
            for p in self.dir.glob("*.jpg"):
                if p.stat().st_mtime < cutoff:
                    p.unlink(missing_ok=True)
            self._refresh_gallery()

    # --- live view: one rpicam-vid for every viewer ---
    def _reader(self):
        idle_since = None
        while True:
            with self._lock:
                if self._viewers == 0:
                    idle_since = idle_since or time.monotonic()
                    if time.monotonic() - idle_since > IDLE_STOP_S:
                        self._thread, self._frame = None, (None, 0.0)
                        return
                else:
                    idle_since = None
            if self._viewers == 0:
                time.sleep(0.5)
                continue
            proc = subprocess.Popen([_tool("vid"), "-n", "-t", "0", "--codec", "mjpeg", "--width", "640", "--height", "360",
                                     "--framerate", "10", "-o", "-"], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
            buf = b""
            try:
                while self._viewers:
                    chunk = proc.stdout.read1(65536)
                    if not chunk:
                        break
                    buf += chunk
                    while (a := buf.find(b"\xff\xd8")) != -1 and (b := buf.find(b"\xff\xd9", a)) != -1:
                        with self._lock:
                            self._frame = (buf[a:b + 2], time.monotonic())
                        buf = buf[b + 2:]
            finally:
                proc.kill()
                proc.wait()
            time.sleep(1)

    async def stream(self):
        """MJPEG frames for GET /api/camera/stream."""
        with self._lock:
            self._viewers += 1
            if not self._thread:
                self._thread = threading.Thread(target=self._reader, name="camera", daemon=True)
                self._thread.start()
        last = 0.0
        try:
            while True:
                frame, t = self._frame
                if frame and t != last:
                    last = t
                    yield b"--frame\r\nContent-Type: image/jpeg\r\n\r\n" + frame + b"\r\n"
                await asyncio.sleep(0.05)
        finally:
            with self._lock:
                self._viewers -= 1
