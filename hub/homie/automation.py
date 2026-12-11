"""The house thinks by itself: "if... then..." rules, assistance profiles, adaptive suggestions.

A rule = trigger (sensor or time) + optional condition (time window, home / away) + actions. Actions go through
hub.check_action, so a rule can lock and arm but never unlock, disarm or cancel an emergency.
Every automatic action is a decision with its reason (hub.note), shown on the screen and spoken.
"""
from __future__ import annotations

import asyncio
import re
import time
from datetime import datetime

from .hub import Hub, check_action

TRIGGERS = {"motion", "gas", "temp_above", "temp_below", "humidity_above", "door_unlocked", "door_locked",
            "rfid_denied", "rfid_granted", "time", "doorbell", "intrusion"}
NEEDS_VALUE = {"temp_above", "temp_below", "humidity_above", "time"}
ROOMS = {"living", "kitchen", "bedroom", "bathroom", "hallway"}
HHMM = re.compile(r"([01]\d|2[0-3]):[0-5]\d")
COOLDOWN_S = 60
MAX_RULES = 100
PROFILES = ("", "mobility", "vision", "senior")
ASSIST = {"profile": "", "voice": True, "temp_max": 30, "gas_max": 420}
LIMITS = {"temp_max": (20, 45), "gas_max": (100, 1000)}
DARK = ("20:00", "07:00")

DEFAULT_RULES = [
    {"id": "evening_light", "name": "Evening motion: living room light", "enabled": True,
     "when": {"type": "motion"}, "cond": {"from": "18:00", "to": "23:30", "mode": "home"},
     "then": [{"cmd": "light.set", "args": {"room": "living", "on": True, "kelvin": 2700}, "label": "Living room light"}]},
    {"id": "hot_alert", "name": "Too hot: tell me", "enabled": True,
     "when": {"type": "temp_above", "value": 28}, "cond": {},
     "then": [{"cmd": "notify", "args": {"text": "It is too hot inside: open a window"}, "label": "Message"}]},
    {"id": "lock_night", "name": "Lock the door at 22:30", "enabled": False,
     "when": {"type": "time", "value": "22:30"}, "cond": {},
     "then": [{"cmd": "lock.set", "args": {"locked": True}, "label": "Lock the door"}]},
    {"id": "arm_night", "name": "Arm the alarm at 23:00", "enabled": False,
     "when": {"type": "time", "value": "23:00"}, "cond": {},
     "then": [{"cmd": "alarm.set", "args": {"armed": True}, "label": "Arm the alarm"}]},
]


def in_window(now: datetime, frm: str | None, to: str | None) -> bool:
    if not frm or not to:
        return True
    t = now.strftime("%H:%M")
    return frm <= t < to if frm <= to else (t >= frm or t < to)


def clean_rule(r) -> dict:
    """Validated copy of a rule, or ValueError with the reason."""
    if not isinstance(r, dict):
        raise ValueError("bad_rule")
    when, cond = r.get("when") or {}, r.get("cond") or {}
    kind = when.get("type")
    if kind not in TRIGGERS:
        raise ValueError("bad_trigger")
    if when.get("room") is not None and (kind != "motion" or when["room"] not in ROOMS):
        raise ValueError("bad_room")
    if kind in NEEDS_VALUE:
        v = when.get("value")
        ok = isinstance(v, str) and HHMM.fullmatch(v) if kind == "time" else isinstance(v, (int, float)) and not isinstance(v, bool)
        if not ok:
            raise ValueError("bad_trigger_value")
    for k in ("from", "to"):
        if cond.get(k) is not None and not (isinstance(cond[k], str) and HHMM.fullmatch(cond[k])):
            raise ValueError("bad_time")
    if cond.get("mode", "any") not in ("any", "home", "away"):
        raise ValueError("bad_mode")
    rid, name = str(r.get("id") or ""), str(r.get("name") or "").strip()[:60]
    if not re.fullmatch(r"[a-z0-9_]{1,32}", rid) or not name:
        raise ValueError("bad_rule")
    then = r.get("then")
    if not isinstance(then, list) or not 1 <= len(then) <= 10:
        raise ValueError("bad_actions")
    actions = []
    for a in then:
        if not isinstance(a, dict):
            raise ValueError("bad_actions")
        if err := check_action(a.get("cmd"), a.get("args")):
            raise ValueError(err)
        if a["cmd"] == "notify" and not (isinstance(a["args"].get("text"), str) and 0 < len(a["args"]["text"]) <= 120):
            raise ValueError("bad_actions")
        actions.append({"cmd": a["cmd"], "args": a["args"], "label": str(a.get("label") or a["cmd"])[:40]})
    return {"id": rid, "name": name, "enabled": bool(r.get("enabled", True)),
            "when": {"type": kind, **({"value": when["value"]} if "value" in when else {}),
                     **({"room": when["room"]} if when.get("room") else {})},
            "cond": {k: cond[k] for k in ("from", "to", "mode") if cond.get(k) is not None},
            "then": actions}


class Automation:
    def __init__(self, hub: Hub):
        self.hub, self.store = hub, hub.store
        rules = self.store.get("rules")
        if rules is None:
            rules = [clean_rule(r) for r in DEFAULT_RULES]
            self.store.put("rules", rules)
        hub.state["rules"] = {"list": rules, "proposal": None}
        hub.state["assist"] = {**ASSIST, **self.store.get("assist", {}), "dark": False}
        hub.state["adaptive"] = {"suggestion": None}
        self._fired: dict[str, float] = {}
        self._dismissed = self.store.get("adaptive_dismissed")
        self._last_levels: dict[str, str] = {}
        self._bedtime_day = None

        for cmd, fn in {"rule.save": self._save, "rule.delete": self._delete, "rule.toggle": self._toggle,
                        "rule.propose": self._propose, "rule.dismiss": self._dismiss, "notify": self._notify,
                        "assist.set": self._assist_set, "adaptive.accept": self._accept,
                        "adaptive.dismiss": self._adaptive_dismiss}.items():
            hub.handle(cmd, fn)
        hub.on("motion", self._on_motion)
        hub.on("gas", self._on_gas)
        hub.on("climate", self._on_climate)
        hub.on("lock", self._on_lock)
        hub.on("rfid", self._on_rfid)
        hub.on("_doorbell", lambda m: self._trigger("doorbell"))
        hub.on("_intrusion", lambda m: self._trigger("intrusion"))
        hub.on("_tick", self._on_tick)

    # --- rules ---
    def _rules(self) -> list[dict]:
        return self.hub.state["rules"]["list"]

    def _store_rules(self, rules: list[dict]):
        self.hub.state["rules"]["list"] = rules
        self.store.put("rules", rules)
        self.hub.changed()

    def _save(self, args):
        try:
            rule = clean_rule(args.get("rule"))
        except ValueError as e:
            return {"ok": False, "err": str(e)}
        rules = [r for r in self._rules() if r["id"] != rule["id"]]
        if len(rules) >= MAX_RULES:
            return {"ok": False, "err": "too_many"}
        self._store_rules(rules + [rule])
        self.hub.state["rules"]["proposal"] = None

    def _delete(self, args):
        rules = [r for r in self._rules() if r["id"] != args.get("id")]
        if len(rules) == len(self._rules()):
            return {"ok": False, "err": "not_found"}
        self._store_rules(rules)

    def _toggle(self, args):
        for r in self._rules():
            if r["id"] == args.get("id"):
                r["enabled"] = bool(args.get("enabled", not r["enabled"]))
                return self._store_rules(self._rules())
        return {"ok": False, "err": "not_found"}

    def _propose(self, args):
        """A rule made from a sentence (homie.py): shown for confirmation, saved only after the person says yes."""
        try:
            self.hub.state["rules"]["proposal"] = clean_rule(args.get("rule"))
        except ValueError as e:
            return {"ok": False, "err": str(e)}
        self.hub.changed()

    def _dismiss(self, args):
        self.hub.state["rules"]["proposal"] = None
        self.hub.changed()

    def _notify(self, args):
        t = args.get("text")
        if not isinstance(t, str) or not 0 < len(t) <= 120:
            return {"ok": False, "err": "bad_args"}
        self.hub.alert("rule_message", "info", key=f"notify_{hash(t) % 10000}", push=True, text=t)
        self.hub.say(t)

    def _matches(self, rule: dict, kind: str, value=None, room: str | None = None) -> bool:
        w = rule["when"]
        if not rule["enabled"] or w["type"] != kind:
            return False
        if kind == "motion" and w.get("room") and w["room"] != room:
            return False
        if kind == "temp_above" or kind == "humidity_above":
            return value is not None and value > w["value"]
        if kind == "temp_below":
            return value is not None and value < w["value"]
        if kind == "time":
            return value == w["value"]
        return True

    def _trigger(self, kind: str, value=None, room: str | None = None):
        if self.hub.paused() and kind not in ("gas", "intrusion", "doorbell"):
            return
        now, mono = datetime.now(), time.monotonic()
        away = self.hub.state.get("away", {}).get("active")
        for r in self._rules():
            if not self._matches(r, kind, value, room):
                continue
            c = r["cond"]
            if not in_window(now, c.get("from"), c.get("to")):
                continue
            if c.get("mode") == "home" and away or c.get("mode") == "away" and not away:
                continue
            if mono - self._fired.get(r["id"], -COOLDOWN_S) < COOLDOWN_S:
                continue
            self._fired[r["id"]] = mono
            asyncio.ensure_future(self._run(r, kind, value))

    async def _run(self, rule: dict, kind: str, value):
        for a in rule["then"]:
            if check_action(a["cmd"], a["args"]) is None:   # checked again: a stored rule may predate a rule change
                await self.hub.command(a["cmd"], a["args"])
        self.hub.note("did_rule", f"why_rule_{kind}", name=rule["name"], v=value if value is not None else "")

    # --- sensors -> rules and assistance profiles ---
    def _dark(self) -> bool:
        return in_window(datetime.now(), *DARK)

    def _on_motion(self, m):
        room = m.get("room") or self.hub.state["rooms"]["pir_room"]
        self._trigger("motion", room=room)
        profile = self.hub.state["assist"]["profile"]
        if profile == "mobility" and self._dark() and not self.hub.state["devices"]["lights"][room]["on"]:
            asyncio.ensure_future(self.hub.command("light.set", {"room": room, "on": True, "brightness": 60}))
            self.hub.note("did_light", "why_dark_motion", room=self.hub.t(f"room_{room}"))

    def _on_gas(self, m):
        alarm = bool(self.hub.state["gas"]["alarm"])
        if alarm and self._last_levels.get("gas") != "alarm":
            self._trigger("gas")
            profile = self.hub.state["assist"]["profile"]
            if profile == "senior":
                for r in ("living", "kitchen", "bedroom"):
                    asyncio.ensure_future(self.hub.command("device.set", {"device": "curtains", "room": r, "value": 100}))
                self.hub.note("did_curtains", "why_gas_air")
            if profile == "vision":
                self.hub.say(self.hub.t("say_gas"))
        self._last_levels["gas"] = "alarm" if alarm else "ok"

    def _on_climate(self, m):
        t, h = m.get("temp_c"), m.get("humidity")
        if isinstance(t, (int, float)):
            self._trigger("temp_above", t)
            self._trigger("temp_below", t)
        if isinstance(h, (int, float)):
            self._trigger("humidity_above", h)
        if isinstance(t, (int, float)):
            limit = self.hub.state["assist"]["temp_max"]
            hot = t >= limit or (self._last_levels.get("hot") == "yes" and t > limit - 1)
            if hot and self._last_levels.get("hot") != "yes":
                asyncio.ensure_future(self.hub.command("device.set", {"device": "ac_mode", "value": "cool"}))
                self.hub.note("did_ac_cool", "why_temp_max", t=f"{t:.0f}", max=limit)
            self._last_levels["hot"] = "yes" if hot else "no"
        level = self.hub.state["climate"]["temp_level"]
        if self.hub.state["assist"]["profile"] == "vision" and level != self._last_levels.get("temp", "ok") and level != "ok":
            self.hub.say(self.hub.t("say_temp", t=t))
        self._last_levels["temp"] = level

    def _on_lock(self, m):
        if not isinstance(m.get("locked"), bool):
            return
        self._trigger("door_locked" if m["locked"] else "door_unlocked")
        if self.hub.state["assist"]["profile"] == "vision":
            self.hub.say(self.hub.t("say_locked" if m["locked"] else "say_unlocked"))

    def _on_rfid(self, m):
        if m.get("handled"):
            return
        self._trigger("rfid_granted" if m.get("granted") else "rfid_denied")
        if m.get("granted") and self.hub.state["assist"]["profile"] == "mobility":
            asyncio.ensure_future(self.hub.command("light.set", {"room": "hallway", "on": True}))
            self.hub.note("did_light", "why_card_mobility", room=self.hub.t("room_hallway"))

    def _assist_set(self, args):
        a, new = self.hub.state["assist"], {}
        if "profile" in args:
            if args["profile"] not in PROFILES:
                return {"ok": False, "err": "bad_args"}
            new["profile"] = args["profile"]
        if "voice" in args:
            if not isinstance(args["voice"], bool):
                return {"ok": False, "err": "bad_args"}
            new["voice"] = args["voice"]
        for k, (lo, hi) in LIMITS.items():
            if k in args:
                v = args[k]
                if not (isinstance(v, (int, float)) and not isinstance(v, bool) and lo <= v <= hi):
                    return {"ok": False, "err": "bad_args"}
                new[k] = round(v)
        if not new:
            return {"ok": False, "err": "bad_args"}
        a.update(new)
        self.store.put("assist", {k: a[k] for k in ASSIST})
        self.hub.changed()

    # --- adaptive: "You usually wake up at 7:10. Start Morning at 7:00?" Nothing changes without a yes. ---
    def _suggest(self):
        s = self.hub.state
        usual = s.get("wellbeing", {}).get("usual_wake")
        auto = s.get("scenes", {}).get("auto", {})
        suggestion = None
        if usual and not auto.get("morning_time") and self._dismissed != usual:
            h, m = map(int, usual.split(":"))
            start = max(0, h * 60 + m - 10)
            suggestion = {"usual": usual, "time": f"{start // 60:02d}:{start % 60:02d}"}
        if suggestion != s["adaptive"]["suggestion"]:
            s["adaptive"]["suggestion"] = suggestion
            self.hub.changed()

    async def _accept(self, args):
        sug = self.hub.state["adaptive"]["suggestion"]
        if not sug:
            return {"ok": False, "err": "nothing_to_accept"}
        await self.hub.command("scene.auto", {"morning_time": sug["time"]})
        self.hub.state["adaptive"]["suggestion"] = None
        self.hub.changed()

    def _adaptive_dismiss(self, args):
        sug = self.hub.state["adaptive"]["suggestion"]
        if sug:
            self._dismissed = sug["usual"]
            self.store.put("adaptive_dismissed", sug["usual"])
        self.hub.state["adaptive"]["suggestion"] = None
        self.hub.changed()

    def _on_tick(self, _):
        now = datetime.now()
        dark = self._dark()
        if dark != self.hub.state["assist"]["dark"]:
            self.hub.state["assist"]["dark"] = dark
            self.hub.changed()
        if now.second != 0:
            return
        self._trigger("time", now.strftime("%H:%M"))
        self._suggest()
        sleep_start = self.hub.state.get("wellbeing", {}).get("sleep_start", "22:00")
        if (now.strftime("%H:%M") == sleep_start and self._bedtime_day != now.date()
                and not self.hub.state["door"]["locked"] and not self.hub.paused()):
            self._bedtime_day = now.date()
            self.hub.alert("bedtime_door", "warning", key="bedtime_door")
            self.hub.say(self.hub.t("bedtime_door"))
