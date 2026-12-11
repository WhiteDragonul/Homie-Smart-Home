"""Hub core: shared state, event bus, command routing, alerts, audit log, decisions, house voice.

Feature modules never import each other. They:
  - own one or more top-level keys of hub.state (sent to every screen, so never a secret in it)
  - hub.on("motion", fn)            react to Arduino events and hub events ("_tick", "_command", ...)
  - hub.handle("scene.run", fn)     add a command; fn(args) -> dict | None, may be async
  - hub.command(...)                use another feature, with the same checks a button press gets
  - hub.alert / hub.note / hub.say / hub.log / hub.changed
"""
from __future__ import annotations

import asyncio
import itertools
import threading
import time
from collections import defaultdict
from contextvars import ContextVar
from typing import Any, Callable

from . import __version__, text
from .link import Link, LinkError
from .store import Store

ARDUINO_COMMANDS = {"ping", "lock.set", "led.set", "rfid.allow"}
ARDUINO_RX_STEP = 1024        # RX_SAVE_STEP in firmware/homie/link.cpp
REPLY_TIMEOUT_S = 2.0
HEARTBEAT_TIMEOUT_S = 10.0
DECISIONS_KEPT = 60
AUDIT_SHOWN = 30   # newest audit lines on the screen (Settings > History)
# Commands whose arguments are private (health, chat, profile): the audit log keeps that they happened, not what.
PRIVATE = ("med.", "appt.", "homie.", "profile.", "care.")
_source: ContextVar[str] = ContextVar("source", default="hub")
QUIET = {"ping", "led.set"}   # not worth an audit line
# What scenes, rules and Homie may do on their own. Safety first: they may lock and arm, never unlock or disarm,
# and never cancel an emergency. Only a person can do those.
AUTOMATION_SAFE = {"light.set", "device.set", "room.off", "scene.run", "lock.set", "alarm.set", "notify"}


def check_action(cmd, args) -> str | None:
    """None if an automated action is allowed, else the reason."""
    if cmd not in AUTOMATION_SAFE or not isinstance(args, dict):
        return "not_allowed"
    if cmd == "lock.set" and args.get("locked") is not True:
        return "rule_unlock"
    if cmd == "alarm.set" and args.get("armed") is not True:
        return "rule_disarm"
    return None


class Hub:
    def __init__(self, link: Link, store: Store, *, fake: bool = False, simulator: bool = False):
        self.link, self.store, self.fake, self.simulator = link, store, fake, simulator
        lang = store.get("lang", "en")
        self.state: dict[str, Any] = {
            "version": __version__,
            "arduino": {"online": False, "fake": fake},
            "simulator": simulator,
            "lang": lang if lang in text.LANGS else "en",
            "alerts": [],
            "decisions": {"today": 0, "items": []},
            "voice": None,
        }
        self._listeners: dict[str, list[Callable]] = defaultdict(list)
        self._handlers: dict[str, Callable] = {}
        self._pending: dict[int, asyncio.Future] = {}
        self._subscribers: set[asyncio.Queue] = set()
        self._ids = itertools.count(1)
        self._last_heartbeat = 0.0
        self._loop: asyncio.AbstractEventLoop | None = None
        self._stop = threading.Event()
        self._flush_scheduled = False
        store.schema(
            "CREATE TABLE IF NOT EXISTS audit (id INTEGER PRIMARY KEY, ts REAL, kind TEXT, text TEXT, source TEXT, ok INTEGER)",
            "CREATE INDEX IF NOT EXISTS audit_ts ON audit (ts)",
        )
        self.handle("lang.set", self._set_lang)
        self.handle("audit.page", self._audit_page)

    # --- feature API ---
    def on(self, evt: str, fn: Callable):
        """fn(msg). Hub events: _tick (1 s), _started, _command, _alert, _link_error, _rejected, _auth_fail."""
        self._listeners[evt].append(fn)

    def handle(self, cmd: str, fn: Callable):
        if cmd in self._handlers:
            raise ValueError(f"command {cmd} registered twice")
        self._handlers[cmd] = fn

    @staticmethod
    def source() -> str:
        """Who sent the command being handled: "screen", "phone:<email>" or "hub"."""
        return _source.get()

    def paused(self) -> bool:
        """Vacation mode: the daily routine (scenes, rules, reminders, wellbeing) stops; security keeps running."""
        return bool(self.state.get("vacation", {}).get("on"))

    def t(self, code: str, **params) -> str:
        return text.render(code, self.state["lang"], params)

    def alert(self, code: str, level: str = "warning", key: str | None = None, push: bool | None = None, **params) -> int:
        """level: info | warning | critical. Same key replaces the old alert. push: also to the phones (default: not info)."""
        alerts = self.state["alerts"]
        if key:
            alerts[:] = [a for a in alerts if a.get("key") != key]
        aid = next(self._ids)
        a = {"id": aid, "level": level, "code": code, "params": params, "text": self.t(code, **params),
             "ts": time.time(), "key": key}
        alerts.append(a)
        del alerts[:-30]
        self.emit("_alert", {**a, "push": level != "info" if push is None else push})
        self.changed()
        return aid

    def clear_alert(self, aid: int | None = None, key: str | None = None):
        before = len(self.state["alerts"])
        self.state["alerts"] = [a for a in self.state["alerts"]
                                if not ((aid is not None and a["id"] == aid) or (key is not None and a.get("key") == key))]
        if len(self.state["alerts"]) != before:
            self.changed()

    def log(self, kind: str, line: str, ok: bool = True, source: str = "hub"):
        """Audit log: append only, nothing in the UI can edit it. Never a password, code, token or full card number."""
        row = {"ts": time.time(), "kind": kind, "text": line[:300], "source": source, "ok": ok}
        self.store.run("INSERT INTO audit (ts, kind, text, source, ok) VALUES (?, ?, ?, ?, ?)",
                       (row["ts"], kind, row["text"], source, int(ok)))
        recent = self.state.setdefault("audit", {"recent": []})["recent"]
        recent.insert(0, row)
        del recent[AUDIT_SHOWN:]
        self.changed()

    def note(self, action: str, why: str, **params):
        """A decision the house took on its own (sensor -> rule -> action), shown with its reason and spoken."""
        d = self.state["decisions"]
        item = {"ts": time.time(), "action": self.t(action, **params), "why": self.t(why, **params)}
        d["items"].insert(0, item)
        del d["items"][DECISIONS_KEPT:]
        start = time.mktime(time.localtime()[:3] + (0, 0, 0, 0, 0, -1))
        d["today"] = sum(1 for i in d["items"] if i["ts"] >= start)
        self.log("decision", f"{item['action']} ({item['why']})")
        self.say(item["action"])
        self.changed()

    def say(self, line: str):
        """The kiosk reads this aloud (ui: voice). A new id each time so the same sentence is spoken again."""
        self.state["voice"] = {"id": next(self._ids), "text": line}
        self.changed()

    def changed(self):
        """State changed: push it to the screens once per loop turn, however many features changed it."""
        if self._loop is None:
            return
        if not self._flush_scheduled:
            self._flush_scheduled = True
            self._loop.call_soon(self._flush)

    def _flush(self):
        self._flush_scheduled = False
        for q in list(self._subscribers):
            if q.qsize() < 2:
                q.put_nowait(self.state)

    def emit(self, evt: str, msg: dict):
        for fn in list(self._listeners.get(evt, ())):
            try:
                res = fn(msg)
                if asyncio.iscoroutine(res):
                    asyncio.ensure_future(res)
            except Exception as e:   # one broken feature must not stop the others
                print(f"[hub] listener for {evt} failed: {e!r}", flush=True)

    # --- commands ---
    async def command(self, cmd: str, args: dict | None = None, source: str = "hub") -> dict:
        """source: "screen", "phone:<email>" for a person, "hub" for features (scenes, rules)."""
        args = args or {}
        if cmd in self._handlers:
            token = _source.set(source)
            try:
                res = self._handlers[cmd](args)
                if asyncio.iscoroutine(res):
                    res = await res
            except (TypeError, ValueError, KeyError, AttributeError) as e:   # a value of the wrong kind inside args
                print(f"[hub] {cmd} refused: {e!r}", flush=True)
                res = {"ok": False, "err": "bad_args"}
            finally:
                _source.reset(token)
            res = res or {"ok": True}
        elif cmd in ARDUINO_COMMANDS:
            res = await self._arduino(cmd, args)
        else:
            res = {"ok": False, "err": "unknown_cmd"}
        if cmd not in QUIET:
            shown = "(details hidden)" if cmd.startswith(PRIVATE) else _brief(args)
            self.log("command", f"{cmd} {shown}".strip(), ok=res.get("ok", True), source=source)
            self.emit("_command", {"cmd": cmd, "args": args, "ok": res.get("ok", True), "source": source})
        return res

    async def _arduino(self, cmd: str, args: dict) -> dict:
        # A command whose bytes were lost on the wire gets no answer: sent once more with a new counter.
        # Every Arduino command is idempotent; ping is not retried.
        for _ in range(1 if cmd == "ping" else 2):
            fut = asyncio.get_running_loop().create_future()
            mid = self.link.send(cmd, args)
            self._pending[mid] = fut
            try:
                return await asyncio.wait_for(fut, REPLY_TIMEOUT_S)
            except asyncio.TimeoutError:
                pass
            finally:
                self._pending.pop(mid, None)
        return {"ok": False, "err": "timeout"}

    def dispatch(self, msg: dict):
        """A verified frame from the Arduino, on the event loop."""
        if "re" in msg:
            fut = self._pending.get(msg["re"]) if isinstance(msg["re"], int) else None
            res = {"ok": msg.get("ok", False), **({"err": msg["err"]} if "err" in msg else {})}
            if fut and not fut.done():
                if res.get("err") == "replay":   # the board jumped its counter at boot and its hello was lost
                    self.link.counter.bump(self.link.counter.value + ARDUINO_RX_STEP)
                fut.set_result(res)
            elif not res["ok"]:
                self.emit("_rejected", msg)    # the board refused something the hub never sent
            return
        evt = msg.get("evt")
        if not isinstance(evt, str) or evt.startswith("_"):
            return
        if evt == "heartbeat":
            self._last_heartbeat = time.monotonic()
            if not self.state["arduino"]["online"]:
                self.state["arduino"]["online"] = True
                self.clear_alert(key="arduino_offline")
                self.changed()
        self.emit(evt, msg)

    # --- built-in commands ---
    def _set_lang(self, args):
        lang = args.get("lang")
        if lang not in text.LANGS:
            return {"ok": False, "err": "bad_args"}
        self.state["lang"] = lang
        self.store.put("lang", lang)
        for a in self.state["alerts"]:
            a["text"] = self.t(a["code"], **a["params"])
        self.emit("_lang", {"lang": lang})
        self.changed()

    def _audit_page(self, args):
        before = args.get("before") or time.time() + 1
        if not isinstance(before, (int, float)):
            return {"ok": False, "err": "bad_args"}
        rows = self.store.all("SELECT ts, kind, text, source, ok FROM audit WHERE ts < ? ORDER BY ts DESC LIMIT 50", (before,))
        return {"ok": True, "items": [{"ts": r[0], "kind": r[1], "text": r[2], "source": r[3], "ok": bool(r[4])} for r in rows]}

    # --- lifecycle ---
    def start(self, loop: asyncio.AbstractEventLoop):
        self._loop = loop
        threading.Thread(target=self._reader, name="serial", daemon=True).start()
        loop.create_task(self._ticker())
        loop.call_soon(self.emit, "_started", {})

    def stop(self):
        self._stop.set()

    def _reader(self):
        last_err = 0.0
        while not self._stop.is_set():
            try:
                msg = self.link.read()
            except LinkError as e:
                now = time.monotonic()
                if now - last_err >= 1.0:   # a flood of bad frames must not flood the event loop
                    last_err = now
                    print(f"[link] {e.err}", flush=True)
                    self._loop.call_soon_threadsafe(self.emit, "_link_error", {"err": e.err})
                continue
            except Exception as e:
                print(f"[link] serial read failed: {e!r}", flush=True)
                time.sleep(1)
                self.link.reopen()   # USB glitch: keep trying until the port is back
                continue
            if msg:
                self._loop.call_soon_threadsafe(self.dispatch, msg)

    async def _ticker(self):
        n = 0
        while not self._stop.is_set():
            await asyncio.sleep(1)
            n += 1
            if n % 2 == 0:
                asyncio.ensure_future(self.command("ping"))
            online = time.monotonic() - self._last_heartbeat < HEARTBEAT_TIMEOUT_S
            if self.state["arduino"]["online"] and not online:
                self.state["arduino"]["online"] = False
                self.alert("arduino_offline", "critical", key="arduino_offline")
            self.emit("_tick", {})

    def subscribe(self) -> asyncio.Queue:
        q: asyncio.Queue = asyncio.Queue()
        self._subscribers.add(q)
        return q

    def unsubscribe(self, q: asyncio.Queue):
        self._subscribers.discard(q)


def _brief(args: dict) -> str:
    """Short, safe rendering of command arguments for the audit log."""
    parts = []
    for k, v in list(args.items())[:4]:
        if k in ("uid", "code", "password", "token"):
            continue
        parts.append(f"{k}={str(v)[:24]}")
    return " ".join(parts)
