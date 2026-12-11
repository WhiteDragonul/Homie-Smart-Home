"""Property security: door + cards, alarm, away and vacation modes, intercom, intrusion detection (IDS).

The Arduino decides on its own whether a card opens the door (whitelist in EEPROM), so the door works with the Pi down.
The IDS alerts and logs; it never blocks the touchscreen, and a door opened at night is only a soft warning.
"""
from __future__ import annotations

import asyncio
import random
import re
import shutil
import subprocess
import threading
import time
from collections import defaultdict, deque
from datetime import datetime
from functools import partial

from .auth import mask
from .hub import Hub

RING_S = 60
INTERCOM_HISTORY = 20
FLOOD_PER_S = 20
LOGIN_ALERT_AFTER = 3
LEGIT_S, LEGIT_WAIT_S = 5, 1.5     # an unlock this close to a card or an unlock command has a known cause
SCAN_DROPS, SCAN_WINDOW_S = 10, 30
BT_QUIET_S, BT_STARTUP_S = 600, 5
DROP_RE = re.compile(r"IDS-(IN|OUT)-DROP .*?SRC=(\S+)")
USB_NEW_RE = re.compile(r"usb (\S+): New USB device found, idVendor=([0-9a-f]{4}), idProduct=([0-9a-f]{4})")
USB_DENY_RE = re.compile(r"usb (\S+): Device is not authorized for usage")
BT_RE = re.compile(r"\[(NEW|CHG)\] Device ((?:[0-9A-F]{2}:){5}[0-9A-F]{2})\b ?(.*)")
ANSI = re.compile(r"\x1b\[[0-9;]*m|\x01|\x02")
HHMM = re.compile(r"([01]\d|2[0-3]):[0-5]\d")
DAY_TIME = re.compile(r"\d{4}-\d\d-\d\dT([01]\d|2[0-3]):[0-5]\d")
PRESENCE_HOURS = (19, 23)
VISITOR_CODES = {"visitor", "unknown_card", "reset_card"}


def in_window(now: datetime, start: str, end: str) -> bool:
    t = now.strftime("%H:%M")
    return start <= t < end if start <= end else (t >= start or t < end)


class Security:
    def __init__(self, hub: Hub, auth):
        self.hub, self.store, self.auth = hub, hub.store, auth
        s = hub.state
        s["door"] = {"locked": True, "ts": None, "last": None}
        s["motion"] = {"last": None}
        s["alarm"] = {"armed": False, "pet_mode": True, **self.store.get("alarm", {})}
        s["away"] = {"active": False, "until": None, "pet_min": 18, "pet_max": 28, **self.store.get("away", {})}
        s["vacation"] = {"on": False, "until": None, "presence": True, "light": None, **self.store.get("vacation", {})}
        s["intercom"] = {"ringing": None, "history": [], "names": {}}
        s["ids"] = {"blocked": 0, "events": [], "counts": {}}   # counts: per kind since boot
        self.store.schema("CREATE TABLE IF NOT EXISTS card_names (uid TEXT PRIMARY KEY, name TEXT)")
        self._names = dict(self.store.all("SELECT uid, name FROM card_names"))
        self._last_denied: str | None = None
        self._ring_until = 0.0
        self._legit = -1e9
        self._was_online = False
        self._cmd_times: deque[float] = deque()
        self._drops: dict[str, deque] = defaultdict(deque)
        self._bt_seen: dict[str, float] = {}
        self._presence_off = 0.0
        self._publish_names()

        for cmd, fn in {"alarm.set": self._alarm_set, "alarm.intruder": self._intruder,
                        "away.start": self._away_start, "away.stop": lambda a: self._away_stop("app"),
                        "away.config": self._away_config, "vacation.start": self._vacation_start,
                        "vacation.stop": lambda a: self._vacation_stop("app"), "vacation.presence": self._vacation_presence,
                        "intercom.ring": self._cmd_ring, "intercom.open": self._open, "intercom.reject": self._reject,
                        "card.name": self._card_name}.items():
            hub.handle(cmd, fn)
        hub.on("motion", self._on_motion)
        hub.on("lock", self._on_lock)
        hub.on("rfid", self._on_rfid)
        hub.on("doorbell", lambda m: asyncio.ensure_future(self.ring("visitor")))
        hub.on("climate", self._on_climate)
        hub.on("_tick", self._on_tick)
        hub.on("_command", self._on_command)
        hub.on("_card_removed", self._on_card_removed)
        hub.on("_link_error", self._blocked)
        hub.on("_rejected", self._blocked)
        hub.on("_auth_fail", self._on_auth_fail)
        hub.on("_started", self._on_started)

    # --- door ---
    def _on_lock(self, m):
        locked = m.get("locked")
        if not isinstance(locked, bool):
            return
        d = self.hub.state["door"]
        d.update(locked=locked, ts=time.time())
        if not locked:
            sleep = self.hub.state.get("wellbeing", {})
            if in_window(datetime.now(), sleep.get("sleep_start", "22:00"), sleep.get("sleep_end", "07:00")):
                # decided a moment later: the command that opened it is reported after its answer
                asyncio.get_running_loop().call_later(LEGIT_WAIT_S, self._night_unlock, time.monotonic())
            if self.hub.state["away"]["active"] and time.monotonic() - self._legit > LEGIT_S:
                asyncio.ensure_future(self._intrusion("door"))
        self.hub.changed()

    def _on_rfid(self, m):
        uid = m.get("uid")
        if not isinstance(uid, str):
            return
        granted = bool(m.get("granted"))
        name = self._names.get(uid)
        self.hub.state["door"]["last"] = {"card": mask(uid), "granted": granted, "name": name, "ts": time.time()}
        self.hub.log("door", f"Card {mask(uid)} {'accepted' if granted else 'refused'}", ok=granted)
        if m.get("handled"):   # enrolment or the reset card: not a visitor
            self.hub.changed()
            return
        if granted:
            self._legit = time.monotonic()
            if self.hub.state["vacation"]["on"]:
                self._vacation_stop("card")
            if self.hub.state["away"]["active"]:
                self._away_stop("card")
            elif self.hub.state["alarm"]["armed"]:
                self._alarm_set({"armed": False})
                self.hub.note("did_disarm", "why_card", name=name or mask(uid))
        else:
            self._last_denied = uid
            asyncio.ensure_future(self.ring(name or "unknown_card"))
        self.hub.changed()

    def _night_unlock(self, at: float):
        s = self.hub.state
        if abs(self._legit - at) < LEGIT_S or s.get("gas", {}).get("alarm") or s.get("emergency", {}).get("called"):
            return   # a valid card, a command from a person, the gas fail-open or rescuers
        self._event("night_door", "warning", key="ids_night")

    # --- alarm ---
    def _alarm_set(self, args):
        a = self.hub.state["alarm"]
        for k in ("armed", "pet_mode"):
            if k in args:
                if not isinstance(args[k], bool):
                    return {"ok": False, "err": "bad_args"}
                a[k] = args[k]
        if not a["armed"]:
            self.hub.clear_alert(key="intruder")
        self.store.put("alarm", {"armed": a["armed"], "pet_mode": a["pet_mode"]})
        self.hub.changed()

    def _on_motion(self, m):
        self.hub.state["motion"]["last"] = time.time()
        if self.hub.state["alarm"]["armed"]:
            asyncio.ensure_future(self._check_motion())

    async def _check_motion(self):
        if self.hub.state["alarm"]["pet_mode"]:
            res = await self.hub.command("camera.classify")
            if not res.get("person", True):
                return   # the pet: the camera already logged it
        await self._intrusion("motion")

    async def _intrusion(self, what: str):
        self.hub.alert("intruder", "critical", key="intruder")
        self.hub.log("alarm", f"Intruder ({what})", ok=False)
        self.hub.note("did_alarm", f"why_intruder_{what}")
        self.hub.emit("_intrusion", {"what": what})
        await self.hub.command("camera.snapshot", {"reason": "alarm"})

    async def _intruder(self, args):
        """From auth: the reset card was tapped at the door. Raises the alarm even when it is not armed."""
        self.hub.alert("intruder_reset_card", "critical", key="intruder")
        self.hub.log("alarm", "Intruder: reset card at the door", ok=False)
        self.hub.note("did_alarm", "why_reset_card")
        res = await self.hub.command("camera.snapshot", {"reason": "alarm"})
        await self.ring("reset_card", res.get("photo"))

    # --- away ---
    def _away_start(self, args):
        until = args.get("until")
        if until is not None and not (isinstance(until, str) and HHMM.fullmatch(until)):
            return {"ok": False, "err": "bad_time"}
        self.hub.state["away"].update(active=True, until=until)
        self._alarm_set({"armed": True})
        self._save_away()
        asyncio.ensure_future(self.hub.command("scene.run", {"id": "away"}))
        self.hub.log("away", f"Away until {until or '-'}")

    def _away_stop(self, why: str):
        a = self.hub.state["away"]
        if not a["active"]:
            return
        a.update(active=False, until=None)
        self._alarm_set({"armed": False})
        self.hub.clear_alert(key="pet_comfort")
        self._save_away()
        self.hub.note("did_welcome", f"why_back_{why}")

    def _away_config(self, args):
        a = self.hub.state["away"]
        lo, hi = args.get("pet_min", a["pet_min"]), args.get("pet_max", a["pet_max"])
        if not (isinstance(lo, int) and isinstance(hi, int) and 10 <= lo < hi <= 35):
            return {"ok": False, "err": "bad_args"}
        a.update(pet_min=lo, pet_max=hi)
        self._save_away()

    def _save_away(self):
        a = self.hub.state["away"]
        self.store.put("away", {k: a[k] for k in ("active", "until", "pet_min", "pet_max")})
        self.hub.changed()

    def _on_climate(self, m):
        a, t = self.hub.state["away"], m.get("temp_c")
        if not a["active"] or not isinstance(t, (int, float)) or self.hub.state.get("pets") is None:
            return
        if t < a["pet_min"] or t > a["pet_max"]:
            self.hub.alert("pet_comfort", "warning", key="pet_comfort", t=f"{t:.0f}")
        else:
            self.hub.clear_alert(key="pet_comfort")

    # --- vacation: the daily routine stops, security stays, presence simulated in the evening ---
    def _vacation_start(self, args):
        until, presence = args.get("until"), args.get("presence", True)
        if (until is not None and not (isinstance(until, str) and DAY_TIME.fullmatch(until))) or not isinstance(presence, bool):
            return {"ok": False, "err": "bad_args"}
        self.hub.state["vacation"].update(on=True, until=until, presence=presence, light=None)
        self._alarm_set({"armed": True})
        asyncio.ensure_future(self.hub.command("lock.set", {"locked": True}))
        self._save_vacation()
        self.hub.log("vacation", f"Vacation until {until or '-'}")

    def _vacation_presence(self, args):
        if not isinstance(args.get("on"), bool):
            return {"ok": False, "err": "bad_args"}
        self.hub.state["vacation"]["presence"] = args["on"]
        self._save_vacation()
        self.hub.changed()

    def _vacation_stop(self, why: str):
        v = self.hub.state["vacation"]
        if not v["on"]:
            return
        if v["light"]:
            asyncio.ensure_future(self.hub.command("light.set", {"room": v["light"], "on": False}))
        v.update(on=False, until=None, light=None)
        self._save_vacation()
        self.hub.note("did_vacation_end", f"why_back_{why}")

    def _save_vacation(self):
        v = self.hub.state["vacation"]
        self.store.put("vacation", {k: v[k] for k in ("on", "until", "presence")})
        self.hub.changed()

    def _presence(self, now: datetime):
        v = self.hub.state["vacation"]
        if not (v["on"] and v["presence"]):
            return
        evening = PRESENCE_HOURS[0] <= now.hour < PRESENCE_HOURS[1]
        if v["light"] and (not evening or time.monotonic() > self._presence_off):
            asyncio.ensure_future(self.hub.command("light.set", {"room": v["light"], "on": False}))
            v["light"] = None
            self.hub.changed()
        elif evening and not v["light"] and random.random() < 1 / 600:   # about every 10 minutes
            room = random.choice(["living", "kitchen", "bedroom"])
            v["light"] = room
            self._presence_off = time.monotonic() + random.randint(20, 40) * 60
            asyncio.ensure_future(self.hub.command("light.set", {"room": room, "on": True}))
            self.hub.changed()

    # --- intercom ---
    async def ring(self, visitor: str, photo: str | None = None):
        if photo is None:
            photo = (await self.hub.command("camera.snapshot", {"reason": "doorbell"})).get("photo")
        label = self.hub.t(f"visitor_{visitor}") if visitor in VISITOR_CODES else visitor
        self.hub.state["intercom"]["ringing"] = {"visitor": label, "photo": photo, "since": time.time()}
        self._ring_until = time.monotonic() + RING_S
        self.hub.alert("doorbell", "info", key="doorbell", push=True, visitor=label)
        self.hub.emit("_doorbell", {"visitor": visitor})
        self.hub.changed()

    async def _cmd_ring(self, args):
        await self.ring("visitor")

    def _finish(self, result: str):
        ic = self.hub.state["intercom"]
        r = ic["ringing"]
        if not r:
            return {"ok": False, "err": "not_ringing"}
        ic["history"].insert(0, {**r, "result": result, "ts": time.time()})
        del ic["history"][INTERCOM_HISTORY:]
        ic["ringing"] = None
        self.hub.clear_alert(key="doorbell")
        self.hub.log("intercom", f"Visitor {result}")
        self.hub.changed()
        return None

    async def _open(self, args):
        if err := self._finish("opened"):
            return err
        self._legit = time.monotonic()
        return await self.hub.command("lock.set", {"locked": False})

    def _reject(self, args):
        return self._finish("refused")

    def _card_name(self, args):
        name = str(args.get("name") or "").strip()[:24]
        card = args.get("card")
        known = {mask(u): u for u in [*self._names, *self.auth.cards("door"), *([self._last_denied] if self._last_denied else [])]}
        uid = known.get(card)
        if not uid or self.auth.is_reset_card(uid) or any(ord(c) < 32 for c in name):
            return {"ok": False, "err": "bad_args"}
        if name:
            self._names[uid] = name
            self.store.run("INSERT OR REPLACE INTO card_names VALUES (?, ?)", (uid, name))
        else:
            self._names.pop(uid, None)
            self.store.run("DELETE FROM card_names WHERE uid = ?", (uid,))
        self._publish_names()

    def _on_card_removed(self, m):
        for uid in [u for u in self._names if mask(u) == m.get("card")]:
            del self._names[uid]
            self.store.run("DELETE FROM card_names WHERE uid = ?", (uid,))
        self._publish_names()

    def _publish_names(self):
        self.hub.state["intercom"]["names"] = {mask(u): n for u, n in self._names.items()}
        self.hub.changed()

    # --- IDS ---
    def _event(self, kind: str, level: str = "critical", key: str = "ids", alert: bool = True, **params):
        ids = self.hub.state["ids"]
        ids["events"].insert(0, {"ts": time.time(), "kind": kind, "text": self.hub.t(f"ids_{kind}", **params)})
        ids["counts"][kind] = ids["counts"].get(kind, 0) + 1
        del ids["events"][20:]
        if alert:
            self.hub.alert(f"ids_{kind}", level, key=key, **params)
        self.hub.log("security", self.hub.t(f"ids_{kind}", **params), ok=False)
        self.hub.changed()

    def _blocked(self, m):
        # Forged or replayed serial frames. A noisy USB link makes some too: counted and logged, no screen alert.
        self.hub.state["ids"]["blocked"] += 1
        self._event("frame", alert=False, err=str(m.get("err")))

    def _on_auth_fail(self, m):
        if m.get("what") == "password check":
            if m.get("locked"):
                self._event("confirm_locked", "warning", key="ids_confirm", n=m.get("fails"))
        elif m.get("fails", 0) >= LOGIN_ALERT_AFTER or m.get("locked"):
            self._event("login", "warning", key="ids_login", n=m.get("fails"))

    def _on_command(self, m):
        if m.get("cmd") in ("lock.set", "intercom.open") and m.get("source") != "hub":
            self._legit = time.monotonic()
        if m.get("source") == "hub":
            return
        now = time.monotonic()
        self._cmd_times.append(now)
        while self._cmd_times and now - self._cmd_times[0] > 1:
            self._cmd_times.popleft()
        if len(self._cmd_times) > FLOOD_PER_S:
            self._cmd_times.clear()
            self._event("flood", key="ids_flood", n=FLOOD_PER_S)

    def _on_drop(self, direction: str, src: str):
        if direction == "OUT":
            self._event("out_drop")
            return
        q, now = self._drops[src], time.monotonic()
        q.append(now)
        while q and now - q[0] > SCAN_WINDOW_S:
            q.popleft()
        if len(q) == SCAN_DROPS:
            self._event("scan", key="ids_scan", src=src)

    def _on_bt(self, mac: str, paired: set[str]):
        if mac in paired or time.monotonic() - self._bt_seen.get(mac, -BT_QUIET_S) < BT_QUIET_S:
            return
        self._bt_seen[mac] = time.monotonic()
        self._event("bluetooth", "warning", key="ids_bt", mac=mac)

    def _watch_kernel_log(self, loop):
        """Firewall drops (deploy/nftables-pi.conf) and USB devices USBGuard refused (deploy/harden-pi.sh)."""
        usb_ids: dict[str, str] = {}
        try:
            proc = subprocess.Popen(["journalctl", "-k", "-f", "-n", "0", "-o", "cat"], stdout=subprocess.PIPE,
                                    stderr=subprocess.DEVNULL, text=True)
        except OSError:
            return
        for line in proc.stdout:
            if m := DROP_RE.search(line):
                loop.call_soon_threadsafe(self._on_drop, m.group(1), m.group(2))
            elif u := USB_NEW_RE.search(line):
                usb_ids[u.group(1)] = f"{u.group(2)}:{u.group(3)}"
            elif u := USB_DENY_RE.search(line):
                loop.call_soon_threadsafe(partial(self._event, "usb", key="ids_usb", dev=usb_ids.pop(u.group(1), "?"),
                                                  port=u.group(1)))

    def _watch_bluetooth(self, loop):
        """Only the speaker is paired and the Pi is not pairable (deploy/bt-lock.sh): any other device is an attempt."""
        def paired() -> set[str]:
            try:
                out = subprocess.run(["bluetoothctl", "devices", "Paired"], capture_output=True, text=True, timeout=10).stdout
            except (OSError, subprocess.TimeoutExpired):
                return set()
            return set(re.findall(r"Device ((?:[0-9A-F]{2}:){5}[0-9A-F]{2})", out))
        try:
            proc = subprocess.Popen(["bluetoothctl"], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                    stderr=subprocess.DEVNULL, text=True)
        except OSError:
            return
        start, known = time.monotonic(), paired()
        for line in proc.stdout:
            m = BT_RE.search(ANSI.sub("", line))
            if not m or time.monotonic() - start < BT_STARTUP_S:
                continue
            kind, mac, rest = m.groups()
            if kind == "CHG" and not rest.startswith(("Connected: yes", "Paired: yes", "Bonded: yes")):
                continue
            if mac not in known:
                known = paired()
            loop.call_soon_threadsafe(self._on_bt, mac, known)

    def _on_started(self, _):
        if self.hub.fake:
            return
        loop = asyncio.get_running_loop()
        if shutil.which("journalctl"):
            threading.Thread(target=self._watch_kernel_log, args=(loop,), name="ids-kernel", daemon=True).start()
        if shutil.which("bluetoothctl"):
            threading.Thread(target=self._watch_bluetooth, args=(loop,), name="ids-bt", daemon=True).start()

    # --- every second ---
    def _on_tick(self, _):
        s, now = self.hub.state, datetime.now()
        if s["intercom"]["ringing"] and time.monotonic() > self._ring_until:
            self._finish("missed")
        online = s["arduino"]["online"]
        if self._was_online and not online and s["alarm"]["armed"]:   # someone pulled the board's cable
            self.hub.alert("sabotage", "critical", key="intruder")
            self.hub.log("alarm", "Arduino offline while armed", ok=False)
            asyncio.ensure_future(self.hub.command("camera.snapshot", {"reason": "alarm"}))
        self._was_online = online
        hhmm = now.strftime("%H:%M")
        if s["away"]["active"] and s["away"]["until"] == hhmm and now.second == 0:
            self._away_stop("time")
        v = s["vacation"]
        if v["on"] and v["until"] and now.strftime("%Y-%m-%dT%H:%M") >= v["until"]:
            self._vacation_stop("time")
        self._presence(now)
