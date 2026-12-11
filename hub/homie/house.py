"""The house: rooms, devices, lights, climate, scenes, energy use and the energy saver.

Only the Arduino sensors are real (DHT11, PIR, MQ-2, RFID, relay, LED D13). The room devices are virtual, drawn on the
screen over the photos of the demo house; the lights are mirrored on the board LED so something real lights up.
Rated watts make the energy numbers an estimate until a current sensor is wired.
"""
from __future__ import annotations

import asyncio
import math
import re
import time
from datetime import date, datetime, timedelta

from .hub import Hub, check_action

ROOMS = ["living", "kitchen", "bedroom", "bathroom", "hallway"]
WINDOWS = ["living", "kitchen", "bedroom"]
PIR_ROOM = "living"   # where the one real PIR is mounted on the demo house
EXTRA = {"living": ["tv", "music", "ac"], "kitchen": ["coffee", "hood"], "bedroom": ["lamps", "nightlight"],
         "bathroom": ["mirror", "towel"], "hallway": ["door", "alarm", "camera"]}
SWITCHES = ("tv", "hood", "lamps", "nightlight", "mirror", "towel")
MUSIC = ("radio", "jazz", "nature")
AC_MODES = ("heat", "cool", "fan")
HVAC = ("heat", "cool", "auto", "off")   # thermostat mode (Climate app)
COFFEE_S = 30
WARM = "#ffd6a0"
COLOR_RE = re.compile(r"#[0-9a-fA-F]{6}")
RATED_W = {"light": 9, "tv": 90, "music": 15, "coffee": 1200, "hood": 120, "lamps": 10, "nightlight": 2,
           "mirror": 12, "towel": 60, "ac": 900}

# DHT11 is +-2 C, so the bands are coarse. Seniors: 18-27 C is comfortable, below 16 or above 30 is a health risk.
TEMP_BANDS = (16.0, 18.0, 27.0, 30.0)
HUM_BAND = (30.0, 70.0)
TEMP_HYST, HUM_HYST = 1.0, 3.0
STALE_S = 30
HISTORY_BUCKET_S, HISTORY_S, CLIMATE_KEEP_DAYS = 600, 24 * 3600, 7
LEVELS = ("ok", "warn", "crit")

SAVER_MAX_H = 4
STEP_PAUSE_S = 0.45
SCENE_ICONS = {"sunrise", "sun", "sunset", "moon", "tv", "lock", "bulb", "heart", "music", "coffee", "shield", "house", "sparkle"}


def kelvin_to_hex(k: int) -> str:
    """Colour temperature to RGB (Tanner Helland approximation)."""
    t = max(1000, min(40000, k)) / 100
    r = 255 if t <= 66 else 329.698727446 * (t - 60) ** -0.1332047592
    g = 99.4708025861 * math.log(t) - 161.1195681661 if t <= 66 else 288.1221695283 * (t - 60) ** -0.0755148492
    b = 255 if t >= 66 else (0 if t <= 19 else 138.5177312231 * math.log(t - 10) - 305.0447927307)
    return "#" + "".join(f"{int(max(0, min(255, v))):02x}" for v in (r, g, b))


def temp_level(t: float, shrink: float = 0.0) -> str:
    crit_lo, warn_lo, warn_hi, crit_hi = TEMP_BANDS
    if t < crit_lo + shrink or t > crit_hi - shrink:
        return "crit"
    if t < warn_lo + shrink or t > warn_hi - shrink:
        return "warn"
    return "ok"


def hum_level(h: float, shrink: float = 0.0) -> str:
    return "warn" if h < HUM_BAND[0] + shrink or h > HUM_BAND[1] - shrink else "ok"


def with_hysteresis(fn, value: float, current: str, hyst: float) -> str:
    """Getting worse is immediate; getting better needs the value `hyst` inside the band."""
    new = fn(value)
    if LEVELS.index(new) >= LEVELS.index(current):
        return new
    return max(new, fn(value, hyst), key=LEVELS.index)


def _num(v) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool)


# --- built-in scenes: id -> hours when suggested, steps (icon, label code, commands) ---
def _lights(on=(), off=(), **props):
    return [("light.set", {"room": r, "on": True, **props}) for r in on] + [("light.set", {"room": r, "on": False}) for r in off]


def _dev(device, value, **kw):
    return [("device.set", {"device": device, "value": value, **kw})]


def _curtains(value, rooms=WINDOWS):
    return [("device.set", {"device": "curtains", "room": r, "value": value}) for r in rooms]


SCENES = {
    "morning": {"icon": "sunrise", "hours": (5, 11), "steps": [
        ("curtains", "step_curtains", _curtains(100)),
        ("moon", "step_nightlight", _dev("nightlight", False)),
        ("bulb", "step_kitchen_bath", _lights(["kitchen", "bathroom"], ["bedroom"], kelvin=5000, brightness=100)),
        ("towel", "step_towel", _dev("towel", True)),
        ("coffee", "step_coffee", _dev("coffee", True)),
        ("thermo", "step_22", _dev("target", 22)),
        ("music", "step_radio", _dev("music", "radio")),
    ]},
    "lunch": {"icon": "sun", "hours": (11, 16), "steps": [
        ("curtains", "step_shade", _curtains(50, ["living", "kitchen"])),
        ("bulb", "step_kitchen", _lights(["kitchen"], ["bedroom", "living"])),
        ("hood", "step_hood", _dev("hood", True)),
        ("tv", "step_tv_off", _dev("tv", False)),
        ("music", "step_quiet", _dev("music", None)),
    ]},
    "dinner": {"icon": "sunset", "hours": (16, 21), "steps": [
        ("curtains", "step_curtains", _curtains(0)),
        ("bulb", "step_warm", _lights(["living", "kitchen"], ["bedroom"], kelvin=2700, brightness=70)),
        ("hood", "step_hood", _dev("hood", True)),
        ("music", "step_jazz", _dev("music", "jazz")),
        ("thermo", "step_22", _dev("target", 22)),
    ]},
    "movie": {"icon": "tv", "hours": (19, 23), "steps": [
        ("curtains", "step_curtains", _curtains(0, ["living"])),
        ("bulb", "step_dim", _lights(["living"], ["kitchen", "bedroom", "hallway"], color="#5b4bff", brightness=15)),
        ("music", "step_quiet", _dev("music", None)),
        ("tv", "step_tv_on", _dev("tv", True)),
    ]},
    "sleep": {"icon": "moon", "hours": (21, 5), "steps": [
        ("bulb", "step_lights_off", _lights(off=ROOMS)),
        ("lamp", "step_lamps", _dev("lamps", False)),
        ("moon", "step_nightlight", _dev("nightlight", True)),
        ("curtains", "step_curtains", _curtains(0)),
        ("tv", "step_tv_music", _dev("tv", False) + _dev("music", None)),
        ("coffee", "step_kitchen_off", _dev("coffee", False) + _dev("hood", False)),
        ("thermo", "step_19", _dev("target", 19)),
        ("lock", "step_door", [("lock.set", {"locked": True})]),
    ]},
    "away": {"icon": "shield", "hours": (0, 0), "steps": [
        ("bulb", "step_lights_off", _lights(off=ROOMS) + _dev("lamps", False) + _dev("nightlight", False)),
        ("tv", "step_tv_music", _dev("tv", False) + _dev("music", None)),
        ("coffee", "step_kitchen_off", _dev("coffee", False) + _dev("hood", False)),
        ("thermo", "step_18", _dev("target", 18)),
        ("lock", "step_door", [("lock.set", {"locked": True})]),
        ("shield", "step_alarm", [("alarm.set", {"armed": True})]),
    ]},
}


class House:
    def __init__(self, hub: Hub):
        self.hub, self.store = hub, hub.store
        s = hub.state
        s["rooms"] = {"list": [{"id": r, "accessories": self._accessories(r), "motion": None} for r in ROOMS],
                      "where": None, "pir_room": PIR_ROOM}
        s["devices"] = {"lights": {r: {"on": False, "brightness": 100, "color": WARM} for r in ROOMS},
                        "curtains": {r: 0 for r in WINDOWS}, "music": None, "coffee": "off",
                        "ac": {"on": False, "mode": "heat", "target": 21}, "hvac": "auto", "fan": 60, **{d: False for d in SWITCHES}}
        s["climate"] = {"temp_c": None, "humidity": None, "ts": None, "stale": False,
                        "temp_level": "ok", "hum_level": "ok", "history": []}
        s["scenes"] = {"list": [], "run": None, "active": None,
                       "auto": self.store.get("scene_auto", {"morning_time": None, "on_first_motion": False})}
        energy_cfg = self.store.get("energy", {})
        s["energy"] = {"price": energy_cfg.get("price", 1.3), "rated": {**RATED_W, **energy_cfg.get("rated", {})},
                       "watts": 0, "today_wh": 0.0, "week": [], "by_device": {},
                       "saver": {"enabled": energy_cfg.get("saver", True), "idle_min": energy_cfg.get("idle_min", 20),
                                 "saved_today_wh": 0.0, "actions_today": 0, "off": []}}
        self.store.schema(
            "CREATE TABLE IF NOT EXISTS climate (ts INTEGER PRIMARY KEY, temp_c REAL, humidity REAL)",
            "CREATE TABLE IF NOT EXISTS energy (hour INTEGER, device TEXT, wh REAL, PRIMARY KEY (hour, device))",
            "CREATE TABLE IF NOT EXISTS energy_saved (day TEXT PRIMARY KEY, wh REAL, actions INTEGER)",
        )
        self._brew: asyncio.Task | None = None
        self._scene_task: asyncio.Task | None = None
        self._morning_done: date | None = None
        self._climate_acc: dict = {"minute": None, "t": [], "h": []}
        self._climate_seen = time.monotonic()
        self._energy_hour: dict[str, float] = {}
        self._saving: dict[str, tuple[str, float]] = {}   # device key -> (room, since)
        self._started = time.time()
        self._load_climate_history()
        self._load_energy()
        self._publish_scenes()

        for cmd, fn in {"device.set": self._device_set, "light.set": self._light_set, "room.off": self._room_off,
                        "scene.run": self._scene_run, "scene.save": self._scene_save, "scene.delete": self._scene_delete,
                        "scene.auto": self._scene_auto, "energy.config": self._energy_config}.items():
            hub.handle(cmd, fn)
        hub.on("motion", self._on_motion)
        hub.on("climate", self._on_climate)
        hub.on("_tick", self._on_tick)
        hub.on("_lang", lambda _: self._publish_scenes())

    @staticmethod
    def _accessories(room: str) -> list[str]:
        return ["light"] + (["curtains"] if room in WINDOWS else []) + EXTRA.get(room, []) + ["presence"]

    # --- devices ---
    def _device_set(self, args):
        d, dev, value = self.hub.state["devices"], args.get("device"), args.get("value")
        if dev in SWITCHES and isinstance(value, bool):
            d[dev] = value
        elif dev == "curtains" and args.get("room") in d["curtains"] and _num(value):
            d["curtains"][args["room"]] = max(0, min(100, round(value)))
        elif dev == "music" and (value in MUSIC or value is None):
            d["music"] = value
        elif dev == "coffee" and isinstance(value, bool):
            self._coffee(value)
        elif dev == "ac" and isinstance(value, bool):
            d["ac"]["on"] = value
        elif dev == "ac_mode" and value in AC_MODES:
            d["ac"].update(mode=value, on=True)
        elif dev == "target" and _num(value):
            d["ac"]["target"] = max(16, min(28, round(value)))
        elif dev == "hvac" and value in HVAC:
            d["hvac"] = value
        elif dev == "fan" and _num(value):
            d["fan"] = max(0, min(100, round(value)))
        else:
            return {"ok": False, "err": "bad_args"}
        self._saving.pop(dev, None)
        self.hub.changed()

    def _coffee(self, on: bool):
        d = self.hub.state["devices"]
        if self._brew:
            self._brew.cancel()
            self._brew = None
        if on and d["coffee"] != "ready":
            d["coffee"] = "brewing"

            async def brew():
                await asyncio.sleep(COFFEE_S)
                d["coffee"] = "ready"
                self.hub.alert("coffee_ready", "info", key="coffee")
            self._brew = asyncio.ensure_future(brew())
        elif not on:
            d["coffee"] = "off"
            self.hub.clear_alert(key="coffee")

    async def _light_set(self, args):
        room = args.get("room")
        rooms = ROOMS if room == "all" else [room]
        lights = self.hub.state["devices"]["lights"]
        if any(r not in lights for r in rooms):
            return {"ok": False, "err": "bad_args"}
        props = {}
        if "brightness" in args:
            if not _num(args["brightness"]):
                return {"ok": False, "err": "bad_args"}
            props["brightness"] = max(1, min(100, round(args["brightness"])))
        if "kelvin" in args:
            if not isinstance(args["kelvin"], int):
                return {"ok": False, "err": "bad_args"}
            props["color"] = kelvin_to_hex(args["kelvin"])
        if "color" in args:
            if not (isinstance(args["color"], str) and COLOR_RE.fullmatch(args["color"])):
                return {"ok": False, "err": "bad_args"}
            props["color"] = args["color"].lower()
        on = bool(args["on"]) if "on" in args else (True if props else None)   # dimming an off bulb turns it on
        for r in rooms:
            lights[r].update(props)
            if on is not None:
                lights[r]["on"] = on
                self._saving.pop(f"light:{r}", None)
        await self.hub.command("led.set", {"on": any(v["on"] for v in lights.values())})
        self.hub.changed()

    async def _room_off(self, args):
        room = args.get("room")
        if room not in ROOMS:
            return {"ok": False, "err": "bad_args"}
        await self._light_set({"room": room, "on": False})
        for dev in self._accessories(room):
            if dev in SWITCHES or dev == "music":
                self._device_set({"device": dev, "value": None if dev == "music" else False})
            elif dev == "coffee":
                self._coffee(False)

    def _room(self, rid):
        return next((r for r in self.hub.state["rooms"]["list"] if r["id"] == rid), None)

    def _on_motion(self, m):
        r = self._room(m.get("room") or PIR_ROOM)
        if not r:
            return
        r["motion"] = time.time()
        self.hub.state["rooms"]["where"] = r["id"]
        for key, (room, _) in list(self._saving.items()):   # someone is back: stop counting the saving
            if room == r["id"]:
                del self._saving[key]
        now = datetime.now()
        auto = self.hub.state["scenes"]["auto"]
        if (auto.get("on_first_motion") and 5 <= now.hour < 11 and self._morning_done != now.date()
                and not self.hub.paused() and not self.hub.state.get("away", {}).get("active")):
            self._morning_done = now.date()
            self._start_scene("morning", why="why_first_motion")
        self.hub.changed()

    # --- climate (DHT11) ---
    def _load_climate_history(self):
        since = int(time.time()) - HISTORY_S
        rows = self.store.all("SELECT (ts / ?) * ?, ROUND(AVG(temp_c), 1), ROUND(AVG(humidity), 1) FROM climate "
                              "WHERE ts >= ? GROUP BY ts / ? ORDER BY 1",
                              (HISTORY_BUCKET_S, HISTORY_BUCKET_S, since, HISTORY_BUCKET_S))
        self.hub.state["climate"]["history"] = [list(r) for r in rows]

    def _flush_minute(self):
        acc = self._climate_acc
        if acc["minute"] is None or not acc["t"]:
            return
        t, h = sum(acc["t"]) / len(acc["t"]), sum(acc["h"]) / len(acc["h"])
        self.store.run("INSERT OR REPLACE INTO climate VALUES (?, ?, ?)", (acc["minute"], round(t, 2), round(h, 2)))
        if acc["minute"] % 3600 == 0:
            self.store.run("DELETE FROM climate WHERE ts < ?", (acc["minute"] - CLIMATE_KEEP_DAYS * 86400,))
        acc["t"].clear()
        acc["h"].clear()
        self._load_climate_history()

    def _on_climate(self, m):
        t, h = m.get("temp_c"), m.get("humidity")
        if not (_num(t) and _num(h) and -10 <= t <= 60 and 0 <= h <= 100):
            return   # a garbage read counts as no read: the stale check catches a dead sensor
        c, acc = self.hub.state["climate"], self._climate_acc
        minute = int(time.time()) // 60 * 60
        if acc["minute"] != minute:
            self._flush_minute()
            acc["minute"] = minute
        acc["t"].append(t)
        acc["h"].append(h)
        self._climate_seen = time.monotonic()
        c.update(temp_c=round(t, 1), humidity=round(h, 1), ts=time.time())
        if c["stale"]:
            c["stale"] = False
            self.hub.clear_alert(key="climate_stale")
        t_lvl = with_hysteresis(temp_level, t, c["temp_level"], TEMP_HYST)
        h_lvl = with_hysteresis(hum_level, h, c["hum_level"], HUM_HYST)
        if t_lvl != c["temp_level"]:
            if t_lvl == "ok":
                self.hub.clear_alert(key="climate_temp")
            else:
                self.hub.alert("too_cold" if t < TEMP_BANDS[1] else "too_hot", "critical" if t_lvl == "crit" else "warning",
                               key="climate_temp", t=f"{t:.1f}")
        if h_lvl != c["hum_level"]:
            if h_lvl == "ok":
                self.hub.clear_alert(key="climate_hum")
            else:
                self.hub.alert("too_dry" if h < HUM_BAND[0] else "too_humid", "warning", key="climate_hum", h=f"{h:.0f}")
        c["temp_level"], c["hum_level"] = t_lvl, h_lvl
        self.hub.changed()

    def _check_climate_stale(self):
        c = self.hub.state["climate"]
        if self._climate_acc["minute"] is not None and int(time.time()) // 60 * 60 != self._climate_acc["minute"]:
            self._flush_minute()
            self._climate_acc["minute"] = None
        online = self.hub.state["arduino"]["online"]
        stale = online and time.monotonic() - self._climate_seen > STALE_S   # offline: "Arduino offline" says it already
        if stale and not c["stale"]:
            c.update(stale=True, temp_level="ok", hum_level="ok")
            self.hub.alert("climate_stale", "warning", key="climate_stale")
            self.hub.clear_alert(key="climate_temp")
            self.hub.clear_alert(key="climate_hum")
        elif c["stale"] and not online:
            c["stale"] = False
            self.hub.clear_alert(key="climate_stale")

    # --- scenes ---
    def _definitions(self) -> dict:
        custom = self.store.get("scenes", {})
        out = {k: {**v, "custom": False} for k, v in SCENES.items()}
        for sid, sc in custom.items():
            out[sid] = {"icon": sc["icon"], "hours": tuple(sc["hours"]), "name": sc["name"], "custom": True,
                        "steps": [("sparkle", st["label"], [(st["cmd"], st["args"])]) for st in sc["steps"]]}
        return out

    def _publish_scenes(self):
        self.hub.state["scenes"]["list"] = [
            {"id": k, "name": v.get("name"), "icon": v["icon"], "hours": list(v["hours"]), "custom": v["custom"],
             "steps": [{"icon": i, "text": self.hub.t(label)} for i, label, _ in v["steps"]]}
            for k, v in self._definitions().items()]
        self.hub.changed()

    async def _run_scene(self, sid: str):
        sc = self.hub.state["scenes"]
        steps = self._definitions()[sid]["steps"]
        sc["run"] = {"id": sid, "done": 0, "total": len(steps), "failed": [], "finished": False}
        self.hub.changed()
        for n, (_, _, cmds) in enumerate(steps):
            await asyncio.sleep(STEP_PAUSE_S)   # one step at a time, so the screen can tick them off
            for cmd, args in cmds:
                if not (await self.hub.command(cmd, args)).get("ok", True) and n not in sc["run"]["failed"]:
                    sc["run"]["failed"].append(n)
            sc["run"]["done"] = n + 1
            self.hub.changed()
        sc["run"]["finished"] = True
        sc["active"] = sid
        self.hub.changed()

    def _start_scene(self, sid: str, why: str | None = None, **params):
        if self._scene_task and not self._scene_task.done():
            self._scene_task.cancel()   # a new tap wins over a scene still running
        if why:
            self.hub.note("did_scene", why, scene=self.hub.t(f"scene_{sid}"), **params)
        self._scene_task = asyncio.ensure_future(self._run_scene(sid))

    def _scene_run(self, args):
        if args.get("id") not in self._definitions():
            return {"ok": False, "err": "bad_args"}
        self._start_scene(args["id"])

    def _scene_save(self, args):
        name = str(args.get("name") or "").strip()[:24]
        sid = args.get("id") or re.sub(r"[^a-z0-9_]", "", name.lower().replace(" ", "_"))[:24]
        hours = args.get("hours", [0, 0])
        steps = args.get("steps")
        if (not name or not re.fullmatch(r"[a-z0-9_]{1,24}", str(sid)) or sid in SCENES
                or not (isinstance(hours, list) and len(hours) == 2 and all(isinstance(h, int) and 0 <= h < 24 for h in hours))
                or not isinstance(steps, list) or not 1 <= len(steps) <= 20):
            return {"ok": False, "err": "bad_args"}
        clean = []
        for st in steps:
            if not isinstance(st, dict) or not isinstance(st.get("args"), dict):
                return {"ok": False, "err": "bad_args"}
            if err := check_action(st.get("cmd"), st["args"]):
                return {"ok": False, "err": err}
            clean.append({"cmd": st["cmd"], "args": st["args"], "label": str(st.get("label") or st["cmd"])[:32]})
        custom = self.store.get("scenes", {})
        if sid not in custom and len(custom) >= 30:
            return {"ok": False, "err": "too_many"}
        custom[sid] = {"name": name, "icon": args.get("icon") if args.get("icon") in SCENE_ICONS else "sparkle",
                       "hours": hours, "steps": clean}
        self.store.put("scenes", custom)
        self._publish_scenes()
        return {"ok": True, "id": sid}

    def _scene_delete(self, args):
        custom = self.store.get("scenes", {})
        if custom.pop(args.get("id"), None) is None:
            return {"ok": False, "err": "bad_args"}   # built-in scenes cannot be deleted
        self.store.put("scenes", custom)
        self._publish_scenes()

    def _scene_auto(self, args):
        auto = dict(self.hub.state["scenes"]["auto"])
        if "morning_time" in args:
            t = args["morning_time"]
            if t is not None and not (isinstance(t, str) and re.fullmatch(r"([01]\d|2[0-3]):[0-5]\d", t)):
                return {"ok": False, "err": "bad_time"}
            auto["morning_time"] = t
        if "on_first_motion" in args:
            auto["on_first_motion"] = bool(args["on_first_motion"])
        self.hub.state["scenes"]["auto"] = auto
        self.store.put("scene_auto", auto)
        self.hub.changed()

    # --- energy ---
    def _load_energy(self):
        e = self.hub.state["energy"]
        today = date.today()
        start = int(time.mktime(today.timetuple())) // 3600
        rows = self.store.all("SELECT device, SUM(wh) FROM energy WHERE hour >= ? GROUP BY device", (start,))
        e["by_device"] = {d: round(w, 1) for d, w in rows}
        e["today_wh"] = round(sum(e["by_device"].values()), 1)
        week = []
        for i in range(6, -1, -1):
            day = today - timedelta(days=i)
            a = int(time.mktime(day.timetuple())) // 3600
            wh = self.store.one("SELECT COALESCE(SUM(wh), 0) FROM energy WHERE hour >= ? AND hour < ?", (a, a + 24))[0]
            week.append({"day": day.isoformat(), "wh": round(wh, 1)})
        e["week"] = week
        saved = self.store.one("SELECT wh, actions FROM energy_saved WHERE day = ?", (today.isoformat(),))
        e["saver"]["saved_today_wh"], e["saver"]["actions_today"] = (round(saved[0], 1), saved[1]) if saved else (0.0, 0)

    def _consumers(self) -> dict[str, float]:
        """device -> watts drawn right now."""
        d, rated = self.hub.state["devices"], self.hub.state["energy"]["rated"]
        out = {}
        for r, light in d["lights"].items():
            if light["on"]:
                out[f"light:{r}"] = rated["light"] * light["brightness"] / 100
        for dev in SWITCHES:
            if d[dev]:
                out[dev] = rated[dev]
        if d["music"]:
            out["music"] = rated["music"]
        if d["coffee"] == "brewing":
            out["coffee"] = rated["coffee"]
        if d["ac"]["on"]:
            out["ac"] = rated["ac"]
        return out

    def _tick_energy(self):
        e, now = self.hub.state["energy"], time.time()
        hour = int(now) // 3600
        draw = self._consumers()
        e["watts"] = round(sum(draw.values()))
        for dev, w in draw.items():
            self._energy_hour[dev] = self._energy_hour.get(dev, 0.0) + w / 3600
            group = dev.split(":")[0]
            e["by_device"][group] = round(e["by_device"].get(group, 0.0) + w / 3600, 2)
        e["today_wh"] = round(e["today_wh"] + sum(draw.values()) / 3600, 2)
        if int(now) % 60 == 0 and self._energy_hour:   # write once a minute
            for dev, wh in self._energy_hour.items():
                self.store.run("INSERT INTO energy VALUES (?, ?, ?) ON CONFLICT(hour, device) DO UPDATE SET wh = wh + excluded.wh",
                               (hour, dev.split(":")[0], wh))
            self._energy_hour.clear()
            if datetime.now().strftime("%H:%M") == "00:00":
                self.store.run("DELETE FROM energy WHERE hour < ?", (hour - 31 * 24,))
                self._load_energy()

    def _tick_saver(self):
        """Turns off what nobody uses: a light, the TV or music on in a room without motion for idle_min minutes."""
        s, e = self.hub.state, self.hub.state["energy"]
        saver = e["saver"]
        now = time.time()
        for key, (room, since) in list(self._saving.items()):   # count what stays off
            if now - since > SAVER_MAX_H * 3600:
                del self._saving[key]
                continue
            w = e["rated"]["light" if key.startswith("light:") else key]
            saver["saved_today_wh"] = round(saver["saved_today_wh"] + w / 3600, 2)
        saver["off"] = sorted(self._saving)
        if (not saver["enabled"] or self.hub.paused() or s.get("emergency", {}).get("active")
                or s.get("gas", {}).get("alarm")):
            return
        idle_s = saver["idle_min"] * 60
        for room in s["rooms"]["list"]:
            if room["motion"] and now - room["motion"] < idle_s:
                continue
            if room["motion"] is None and now - self._started < idle_s:
                continue
            rid, d = room["id"], s["devices"]
            if d["lights"][rid]["on"]:
                asyncio.ensure_future(self._saver_off(rid, f"light:{rid}", "light.set", {"room": rid, "on": False}))
            for dev in ("tv", "music"):
                if dev in room["accessories"] and d[dev]:
                    value = None if dev == "music" else False
                    asyncio.ensure_future(self._saver_off(rid, dev, "device.set", {"device": dev, "value": value}))

    async def _saver_off(self, room: str, key: str, cmd: str, args: dict):
        await self.hub.command(cmd, args)
        self._saving[key] = (room, time.time())
        saver = self.hub.state["energy"]["saver"]
        saver["actions_today"] += 1
        self.hub.note("did_saver_off", "why_nobody_in_room", room=self.hub.t(f"room_{room}"), device=self.hub.t("dev_" + key.split(":")[0]), min=saver["idle_min"])

    def _energy_config(self, args):
        e = self.hub.state["energy"]
        if "price" in args:
            if not (_num(args["price"]) and 0 <= args["price"] <= 10):
                return {"ok": False, "err": "bad_args"}
            e["price"] = round(args["price"], 2)
        if "saver" in args:
            e["saver"]["enabled"] = bool(args["saver"])
        if "idle_min" in args:
            if not (isinstance(args["idle_min"], int) and 5 <= args["idle_min"] <= 240):
                return {"ok": False, "err": "bad_args"}
            e["saver"]["idle_min"] = args["idle_min"]
        if "rated" in args:
            r = args["rated"]
            if not (isinstance(r, dict) and all(k in RATED_W and _num(v) and 0 <= v <= 5000 for k, v in r.items())):
                return {"ok": False, "err": "bad_args"}
            e["rated"].update(r)
        self.store.put("energy", {"price": e["price"], "saver": e["saver"]["enabled"], "idle_min": e["saver"]["idle_min"],
                                  "rated": {k: v for k, v in e["rated"].items() if RATED_W.get(k) != v}})
        self.hub.changed()

    # --- every second ---
    def _on_tick(self, _):
        self._check_climate_stale()
        self._tick_energy()
        self._tick_saver()
        now = datetime.now()
        t = self.hub.state["scenes"]["auto"].get("morning_time")
        if t and now.strftime("%H:%M") == t and self._morning_done != now.date() and not self.hub.paused():
            self._morning_done = now.date()
            self._start_scene("morning", why="why_wake_time", t=t)
        if now.second == 0:
            today = now.date().isoformat()
            saver = self.hub.state["energy"]["saver"]
            self.store.run("INSERT INTO energy_saved VALUES (?, ?, ?) ON CONFLICT(day) DO UPDATE SET wh = excluded.wh, "
                           "actions = excluded.actions", (today, saver["saved_today_wh"], saver["actions_today"]))
            if now.hour == 0 and now.minute == 0:
                saver.update(saved_today_wh=0.0, actions_today=0)
                self._load_energy()
