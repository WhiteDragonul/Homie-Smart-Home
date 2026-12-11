"""Signed serial link to the Arduino (docs/protocol.md) and a simulated Arduino for development.

Every frame is one JSON line: body + ,"mac":"<HMAC-SHA256 of the body>"}. The MAC is checked on the exact received
bytes (never re-serialized JSON), and a strictly increasing counter rejects replays. Both counters survive restarts.
Must stay byte-compatible with firmware/homie/link.cpp.
"""
from __future__ import annotations

import hashlib
import hmac
import json
import math
import queue
import random
import threading
import time
from pathlib import Path

MAC_SEP = ',"mac":"'
MAX_LINE = 1024
BOOT_WAIT_S = 2.0        # opening the port resets the Mega (DTR): wait for the bootloader


class LinkError(Exception):
    """err: bad_frame | bad_mac | replay"""

    def __init__(self, err: str, raw: bytes = b""):
        super().__init__(err)
        self.err = err
        self.raw = raw


def sign(obj: dict, key: bytes) -> bytes:
    body = json.dumps(obj, separators=(",", ":"))
    mac = hmac.new(key, body.encode(), hashlib.sha256).hexdigest()
    return (body[:-1] + MAC_SEP + mac + '"}\n').encode()


def verify(line: bytes, key: bytes) -> dict:
    """Checks the MAC of exactly these bytes, then parses. Does not check the counter."""
    try:
        s = line.decode().strip()
    except UnicodeDecodeError:
        raise LinkError("bad_frame", line) from None
    i = s.rfind(MAC_SEP)
    if i < 0 or not s.endswith('"}'):
        raise LinkError("bad_mac", line)
    body, mac = s[:i] + "}", s[i + len(MAC_SEP):-2]
    if not hmac.compare_digest(mac, hmac.new(key, body.encode(), hashlib.sha256).hexdigest()):
        raise LinkError("bad_mac", line)
    try:
        msg = json.loads(body)
    except ValueError:
        raise LinkError("bad_frame", line) from None
    if not isinstance(msg, dict):
        raise LinkError("bad_frame", line)
    return msg


class Counter:
    """Strictly increasing counter that survives restarts. Reserves blocks on disk so the SD card is written rarely."""

    BLOCK = 1000

    def __init__(self, path: Path | None):
        self.path = path
        try:
            self.value = int(path.read_text().strip() or 0) if path else 0
        except (FileNotFoundError, ValueError):   # missing or cut by a power loss: "hello" raises it again
            self.value = 0
        self._reserve()

    def _reserve(self):
        self._reserved = self.value + self.BLOCK
        if self.path:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            self.path.write_text(str(self._reserved))

    def next(self) -> int:
        self.value += 1
        if self.value >= self._reserved:
            self._reserve()
        return self.value

    def bump(self, floor: int):
        """Next value goes above `floor` (the Arduino's saved receive counter, e.g. after the SD card was replaced)."""
        if floor > self.value:
            self.value = floor
            if self.value >= self._reserved:
                self._reserve()


class Link:
    """Wraps a serial-like port: write(bytes), readline() -> bytes (with timeout), close()."""

    RX_SAVE_STEP = 256

    def __init__(self, port, key: bytes, counter: Counter, opener=None, rx_path: Path | None = None):
        self.port, self.key, self.counter, self.opener, self.rx_path = port, key, counter, opener, rx_path
        self.rx_ctr = 0
        if rx_path:
            try:
                self.rx_ctr = int(rx_path.read_text().strip() or 0)
            except (FileNotFoundError, ValueError):
                pass
        self._rx_saved = self.rx_ctr
        self._next_id = 0
        self._send_lock = threading.Lock()
        self._part = b""

    def send(self, cmd: str, args: dict | None = None) -> int:
        with self._send_lock:   # counter order must match write order
            self._next_id += 1
            self.port.write(sign({"id": self._next_id, "ctr": self.counter.next(), "cmd": cmd, "args": args or {}}, self.key))
            return self._next_id

    def read(self) -> dict | None:
        """One verified frame, or None on timeout. Raises LinkError for forged, broken or replayed frames."""
        chunk = self.port.readline()
        if not chunk:
            return None
        if not chunk.endswith(b"\n"):   # readline() timed out mid-frame: keep the half line for the next read
            self._part += chunk
            if len(self._part) > MAX_LINE:
                line, self._part = self._part, b""
                raise LinkError("bad_frame", line)
            return None
        line, self._part = self._part + chunk, b""
        start = line.find(b"{")
        if start > 0:   # bootloader noise before the frame
            line = line[start:]
        if not line.strip():
            return None
        msg = verify(line, self.key)
        ctr = msg.get("ctr")
        if type(ctr) is not int or ctr <= self.rx_ctr:   # type(): True is not a counter
            raise LinkError("replay", line)
        self.rx_ctr = ctr
        if self.rx_path and ctr - self._rx_saved >= self.RX_SAVE_STEP:
            self._rx_saved = ctr
            self.rx_path.write_text(str(ctr))
        if msg.get("evt") == "hello":
            self.counter.bump(int(msg.get("rx") or 0))
        return msg

    def reopen(self) -> bool:
        """After a USB error: open the port again. False when there is no opener or it failed."""
        if not self.opener:
            return False
        try:
            self.port.close()
        except Exception:
            pass
        try:
            self.port = self.opener()
        except Exception:
            return False
        self._part = b""
        time.sleep(BOOT_WAIT_S)
        return True


def open_serial(path: str):
    import serial   # pyserial, only needed with a real board
    return serial.Serial(path, 115200, timeout=0.5)


class FakeArduino:
    """Behaves like firmware/homie: verifies HMAC + counter, signs replies, heartbeats, DHT11 drift, relock after 5 s.
    inject({"evt": "gas", "level": 700}) simulates a sensor."""

    GOOD_CARD = "a1b2c3d4"
    CLIMATE_EVERY_S = 5
    RELOCK_S = 5

    def __init__(self, key: bytes, timeout: float = 0.5):
        self.key, self.timeout = key, timeout
        self.locked, self.hold, self.led = True, False, False
        self.whitelist = {self.GOOD_CARD}
        self.climate = (22.5, 45.0)
        self.dht_on = True
        self._rx_ctr = self._ctr = 0
        self._out: queue.Queue[bytes] = queue.Queue()
        self._start = time.monotonic()
        self._last_hb = self._last_climate = self._unlocked_at = 0.0
        self._emit({"evt": "hello", "fw": "fake", "rx": 0})

    def write(self, data: bytes) -> int:
        try:
            msg = verify(data, self.key)
        except LinkError as e:
            self._emit({"re": None, "ok": False, "err": e.err})
            return len(data)
        if type(msg.get("ctr")) is not int or msg["ctr"] <= self._rx_ctr:
            self._emit({"re": msg.get("id"), "ok": False, "err": "replay"})
            return len(data)
        self._rx_ctr = msg["ctr"]
        ok = self._execute(msg.get("cmd"), msg.get("args") or {})
        self._emit({"re": msg.get("id"), "ok": ok is None, **({"err": ok} if ok else {})})
        return len(data)

    def readline(self) -> bytes:
        now = time.monotonic()
        if now - self._last_hb >= 2:
            self._last_hb = now
            self._emit({"evt": "heartbeat", "uptime_s": int(now - self._start), "failsafe": False})
        if self.dht_on and now - self._last_climate >= self.CLIMATE_EVERY_S:
            self._send_climate(drift=True)
        if not self.locked and not self.hold and now - self._unlocked_at > self.RELOCK_S:
            self._set_lock(True)
        try:
            return self._out.get(timeout=self.timeout)
        except queue.Empty:
            return b""

    def close(self):
        pass

    def inject(self, evt: dict):
        evt = dict(evt)
        kind = evt.get("evt")
        if kind == "dht":
            self.dht_on = bool(evt.get("on"))
        elif kind == "climate":
            self.climate = (float(evt.get("temp_c", 22.5)), float(evt.get("humidity", 45.0)))
            self.dht_on = True
            self._send_climate(drift=False)
        elif kind == "rfid":
            evt["granted"] = evt.get("uid") in self.whitelist
            self._emit(evt)
            if evt["granted"]:
                self._set_lock(False)
        else:
            self._emit(evt)

    def _execute(self, cmd, args) -> str | None:
        if cmd == "ping":
            return None
        if cmd == "lock.set" and isinstance(args.get("locked"), bool):
            self._set_lock(args["locked"], args.get("hold") is True)
        elif cmd == "led.set" and isinstance(args.get("on"), bool):
            self.led = args["on"]
        elif cmd == "rfid.allow" and isinstance(args.get("uid"), str):
            (self.whitelist.add if args.get("allow", True) else self.whitelist.discard)(args["uid"])
        elif cmd in ("lock.set", "led.set", "rfid.allow"):
            return "bad_args"
        else:
            return "unknown_cmd"
        return None

    def _send_climate(self, drift: bool):
        self._last_climate = time.monotonic()
        t, h = self.climate
        if drift:
            phase = time.monotonic() / 300
            t += 0.6 * math.sin(phase) + random.uniform(-0.1, 0.1)
            h += 2.0 * math.cos(phase) + random.uniform(-0.5, 0.5)
        self._emit({"evt": "climate", "temp_c": round(t, 1), "humidity": round(max(0.0, min(100.0, h)), 1)})

    def _set_lock(self, locked: bool, keep: bool = False):
        self.locked = locked
        self.hold = not locked and (self.hold or keep)
        if not locked:
            self._unlocked_at = time.monotonic()
        self._emit({"evt": "lock", "locked": locked})

    def _emit(self, msg: dict):
        self._ctr += 1
        self._out.put(sign({**msg, "ctr": self._ctr}, self.key))
