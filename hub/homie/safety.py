"""Life safety: gas, SOS / emergency (simulated 112 call), and visual alerts for deaf or hard-of-hearing people.

Safety beats security: on gas the Arduino opens the door by itself (firmware), and a confirmed SOS or gas emergency
keeps the door open for rescuers until the emergency is closed on the screen. Never before confirmation: a sentence
or a rule alone cannot open the door.
"""
from __future__ import annotations

import asyncio
import time
from datetime import datetime

from .hub import Hub

# MQ-2 analog 0-1023, same thresholds as firmware/homie/sensors.cpp (the board decides; these are the fallback).
GAS_ON, GAS_OFF = 420, 350
GAS_FAULT_LOW, GAS_FAULT_HIGH = 5, 1015    # a working MQ-2 never reads the rails: cut or shorted wire
COUNTDOWN_S = 30
LOW_PRIORITY = {"inactivity", "medication"}   # a gas or SOS emergency overrides these
UNLOCK_FOR = {"sos", "gas"}
REMIND_FLASH_S = 20
UI_OPTIONS = {"text": ("normal", "large", "huge"), "contrast": (False, True), "bold": (False, True),
              "calm": (False, True), "reader": (False, True)}


def _gas_fault(level) -> bool:
    return isinstance(level, (int, float)) and not isinstance(level, bool) and (level <= GAS_FAULT_LOW or level >= GAS_FAULT_HIGH)


class Safety:
    def __init__(self, hub: Hub):
        self.hub, self.store = hub, hub.store
        s = hub.state
        s["gas"] = {"level": None, "alarm": False, "valve": "open", "ringing": False, "fault": False}
        s["emergency"] = {"active": False, "reason": None, "remaining_s": None, "called": False, "message": None}
        cfg = self.store.get("a11y", {})
        s["a11y"] = {"visual_alerts": cfg.get("visual_alerts", False), "sos_unlock": cfg.get("sos_unlock", False),
                     "ui": {**{k: v[0] for k, v in UI_OPTIONS.items()}, **cfg.get("ui", {})}, "effect": None}
        self._deadline = 0.0
        self._remind_until = 0.0
        for cmd, fn in {"gas.valve": self._valve, "gas.silence": self._silence, "sos.trigger": self._sos,
                        "emergency.start": self._start, "emergency.cancel": self._cancel,
                        "emergency.confirm": self._confirm, "a11y.set": self._a11y_set}.items():
            hub.handle(cmd, fn)
        hub.on("gas", self._on_gas)
        hub.on("_tick", self._on_tick)
        hub.on("_reminder", lambda m: setattr(self, "_remind_until", time.monotonic() + REMIND_FLASH_S))

    # --- gas: like an apartment gas detector, it sounds until someone stops it ---
    def _on_gas(self, m):
        g, level = self.hub.state["gas"], m.get("level")
        was = g["alarm"]
        fault = _gas_fault(level)
        if isinstance(m.get("alarm"), bool):
            alarm = m["alarm"] and not fault
        else:
            on = self.hub.state.get("assist", {}).get("gas_max", GAS_ON)
            alarm = not fault and isinstance(level, (int, float)) and (level >= on or (was and level >= on - (GAS_ON - GAS_OFF)))
        if fault and not g["fault"]:
            self.hub.alert("gas_fault", "critical", key="gas_fault")
            self.hub.log("security", f"Gas sensor impossible value ({level})", ok=False)
        elif g["fault"] and not fault:
            self.hub.clear_alert(key="gas_fault")
        g.update(level=level, alarm=alarm, fault=fault)
        if alarm and not was:
            g.update(valve="closed", ringing=True)   # the valve is simulated until a solenoid valve is wired
            self.hub.alert("gas_detected", "critical", key="gas")
            self.hub.log("gas", f"Gas detected ({level})", ok=False)
            self.hub.note("did_gas", "why_gas", level=level)
        elif was and not alarm:
            self.hub.clear_alert(key="gas")
            self.hub.alert("gas_cleared", "info", key="gas_ok")
        self.hub.changed()

    def _valve(self, args):
        if not isinstance(args.get("open"), bool):
            return {"ok": False, "err": "bad_args"}
        g = self.hub.state["gas"]
        if args["open"] and g["alarm"]:
            return {"ok": False, "err": "gas_present"}
        g["valve"] = "open" if args["open"] else "closed"
        if args["open"]:
            self.hub.clear_alert(key="gas_ok")
        self.hub.changed()

    def _silence(self, args):
        self.hub.state["gas"]["ringing"] = False
        self.hub.changed()

    # --- emergency ---
    def _message(self, reason: str) -> str:
        """What the 112 call / SMS would carry: address, what happened, the person, medical info, live readings."""
        s = self.hub.state
        p, g, c = s.get("profile", {}), s["gas"], s.get("climate", {})
        parts = [self.hub.t("msg_emergency", reason=self.hub.t(f"reason_{reason}")),
                 self.hub.t("msg_time", t=datetime.now().strftime("%H:%M")),
                 self.hub.t("msg_address", a=p.get("address") or "-")]
        if p.get("person"):
            parts.append(self.hub.t("msg_person", p=p["person"], y=p.get("birth_year") or "-"))
        if p.get("medical"):
            parts.append(self.hub.t("msg_medical", m=p["medical"]))
        parts.append(self.hub.t("msg_readings", g=g.get("level", "-"), t=c.get("temp_c", "-")))
        if p.get("caregiver"):
            parts.append(self.hub.t("msg_caregiver", c=f"{p['caregiver']} {p.get('caregiver_phone', '')}".strip()))
        return " | ".join(parts)

    def _sos(self, args):
        self._start({"reason": "sos"})
        if self.hub.state["a11y"]["sos_unlock"]:   # opt-in (Settings): the door opens at once so help can get in
            asyncio.ensure_future(self.hub.command("lock.set", {"locked": False, "hold": True}))

    def _start(self, args):
        e, reason = self.hub.state["emergency"], args.get("reason", "sos")
        if reason not in ("sos", "gas", "inactivity", "medication"):
            return {"ok": False, "err": "bad_args"}
        overrides = e["active"] and e["reason"] in LOW_PRIORITY and reason not in LOW_PRIORITY
        if e["active"] and not overrides:
            return
        self._deadline = time.monotonic() + COUNTDOWN_S   # monotonic: changing the clock cannot skip the countdown
        e.update(active=True, reason=reason, remaining_s=COUNTDOWN_S, called=False, message=None)
        self.hub.log("emergency", f"Emergency started: {reason}")
        self.hub.alert("emergency_countdown", "critical", key="emergency", reason=self.hub.t(f"reason_{reason}"))
        if reason != "sos":
            self.hub.note("did_countdown", f"why_{reason}")
        self.hub.changed()

    def _cancel(self, args):
        e = self.hub.state["emergency"]
        if not e["active"]:
            return
        self.hub.log("emergency", f"Emergency cancelled: {e['reason']}")
        if e["reason"] in UNLOCK_FOR and (e["called"] or self.hub.state["a11y"]["sos_unlock"]):
            asyncio.ensure_future(self.hub.command("lock.set", {"locked": True}))   # it was held open: lock again
        self.hub.emit("_emergency_over", {"reason": e["reason"]})
        e.update(active=False, reason=None, remaining_s=None, called=False, message=None)
        self.hub.clear_alert(key="emergency")
        self.hub.changed()

    def _confirm(self, args):
        e = self.hub.state["emergency"]
        if not e["active"]:
            return {"ok": False, "err": "no_emergency"}
        if not e["called"]:
            self._call()

    def _call(self):
        e = self.hub.state["emergency"]
        e.update(called=True, remaining_s=0, message=self._message(e["reason"]))
        self.hub.log("emergency", "Simulated 112 call", ok=False)
        self.hub.alert("emergency_called", "critical", key="emergency", reason=self.hub.t(f"reason_{e['reason']}"))
        if e["reason"] in UNLOCK_FOR:
            asyncio.ensure_future(self.hub.command("lock.set", {"locked": False, "hold": True}))
            self.hub.note("did_unlock_rescue", f"why_{e['reason']}_confirmed")
        self.hub.changed()

    # --- accessibility ---
    def _a11y_set(self, args):
        a = self.hub.state["a11y"]
        for k in ("visual_alerts", "sos_unlock"):
            if k in args:
                if not isinstance(args[k], bool):
                    return {"ok": False, "err": "bad_args"}
                a[k] = args[k]
        for k, v in (args.get("ui") or {}).items():
            if k not in UI_OPTIONS or v not in UI_OPTIONS[k]:
                return {"ok": False, "err": "bad_args"}
            a["ui"][k] = v
        self.store.put("a11y", {"visual_alerts": a["visual_alerts"], "sos_unlock": a["sos_unlock"], "ui": a["ui"]})
        self.hub.changed()

    def _effect(self) -> dict | None:
        """One colour per event, drawn by the screens over the room lights (and the board LED blinks on gas)."""
        s = self.hub.state
        if not s["a11y"]["visual_alerts"]:
            return None
        if s["gas"]["alarm"] or any(a.get("key") == "intruder" for a in s["alerts"]):
            return {"color": "#ff3b30", "flash": True}
        if s["emergency"]["active"]:
            return {"color": "#ff9f0a", "flash": True}
        if s.get("intercom", {}).get("ringing"):
            return {"color": "#0a84ff", "flash": False}
        if time.monotonic() < self._remind_until:
            return {"color": "#30d158", "flash": False}
        return None

    def _on_tick(self, _):
        e = self.hub.state["emergency"]
        if e["active"] and not e["called"]:
            e["remaining_s"] = max(0, int(self._deadline - time.monotonic() + 0.999))
            if e["remaining_s"] == 0:
                self._call()
            self.hub.changed()
        effect = self._effect()
        if effect != self.hub.state["a11y"]["effect"]:
            self.hub.state["a11y"]["effect"] = effect
            self.hub.changed()
