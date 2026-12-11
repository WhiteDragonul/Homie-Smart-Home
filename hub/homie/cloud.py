"""Bridge to Supabase: the phone app works from anywhere, the house keeps working without it.

The hub signs in as its own Supabase user (anon key + row level security, never the service key):
  - pushes a reduced copy of the state to home_state (the phone reads it live),
  - runs the commands the phones queued in `commands`, only the ones on PHONE_COMMANDS,
  - sends push notifications through the `notify` edge function,
  - makes one-time invite codes for new phones (shown on the touchscreen only).
No internet: everything local keeps running, notifications wait in a small queue.
"""
from __future__ import annotations

import asyncio
import time
from collections import deque
from datetime import datetime, timezone

import httpx

from .config import Settings
from .hub import Hub

POLL_S = 1.5
PUSH_EVERY_S = 2.0          # state upload at most this often
COMMAND_MAX_AGE_S = 120     # a command older than this is not run (the phone was offline, the hub was down)
MEMBERS_EVERY_S = 60
RETRY_MAX_S = 60
QUEUE_MAX = 50
INVITE_S = 600

# What a phone sees. No profile (address, medical notes), no camera photos, no assistant history, no card list.
PHONE_KEYS = ("version", "arduino", "lang", "alerts", "decisions", "rooms", "devices", "climate", "scenes", "energy",
              "door", "alarm", "away", "vacation", "gas", "wellbeing", "medication", "appointments")

# What a phone may do. Never open the door or disarm from far away: the card does that.
PHONE_COMMANDS = {"light.set", "device.set", "room.off", "scene.run", "lock.set", "alarm.set", "sos.trigger",
                  "emergency.cancel", "med.taken", "wellbeing.ok", "away.start", "away.stop", "vacation.start",
                  "vacation.stop", "intercom.reject", "homie.ask"}


def phone_check(cmd, args) -> str | None:
    """None if a phone may send this command, else the reason."""
    if cmd not in PHONE_COMMANDS or not isinstance(args, dict):
        return "not_allowed"
    if cmd == "lock.set" and args.get("locked") is not True:
        return "no_remote_unlock"
    if cmd == "alarm.set" and args.get("armed") is not True:
        return "no_remote_disarm"
    return None


def phone_view(state: dict) -> dict:
    out = {k: state[k] for k in PHONE_KEYS if k in state}
    out["intercom"] = {"ringing": state.get("intercom", {}).get("ringing")}
    e = state.get("emergency") or {}
    out["emergency"] = {k: e.get(k) for k in ("active", "reason", "remaining_s", "called")}
    p = state.get("pets") or {}
    out["pets"] = {k: p.get(k) for k in ("name", "kind", "tasks")}
    if "climate" in out:
        out["climate"] = {**out["climate"], "history": out["climate"].get("history", [])[-48:]}
    return out


class CloudError(Exception):
    pass


class Cloud:
    def __init__(self, hub: Hub, s: Settings):
        self.hub, self.s = hub, s
        self.enabled = s.cloud
        self.home_id: str | None = hub.store.get("cloud_home")
        self._token: str | None = None
        self._refresh: str | None = None
        self._expires = 0.0
        self._client: httpx.AsyncClient | None = None
        self._task: asyncio.Task | None = None
        self._queue: deque[dict] = deque(maxlen=QUEUE_MAX)
        self._sub: asyncio.Queue | None = None
        self._pushed = self._members_at = 0.0
        self._dirty = True
        hub.state["cloud"] = {"enabled": self.enabled, "online": False, "home_id": self.home_id,
                              "members": [], "invite": None, "app_url": s.app_url}
        hub.handle("cloud.invite", self._invite)
        hub.handle("cloud.remove", self._remove)
        hub.on("_alert", self._on_alert)
        hub.on("_tick", self._on_tick)

    # --- lifecycle ---
    async def start(self):
        if not self.enabled:
            return
        self._client = httpx.AsyncClient(base_url=self.s.supabase_url, timeout=10,
                                         headers={"apikey": self.s.supabase_key})
        self._sub = self.hub.subscribe()
        self._task = asyncio.create_task(self._run())

    async def stop(self):
        if self._task:
            self._task.cancel()
        if self._sub:
            self.hub.unsubscribe(self._sub)
        if self._client:
            await self._client.aclose()

    async def _run(self):
        wait = 1.0
        while True:
            try:
                await self._login()
                if not self.home_id:
                    await self._register()
                await self._sync()
                self._online(True)
                wait = 1.0
                await asyncio.sleep(POLL_S)
            except asyncio.CancelledError:
                raise
            except (httpx.HTTPError, CloudError, ValueError) as e:
                if self.hub.state["cloud"]["online"] or wait == 1.0:
                    print(f"[cloud] offline: {e!r}", flush=True)
                self._online(False)
                await asyncio.sleep(wait)
                wait = min(wait * 2, RETRY_MAX_S)

    def _online(self, on: bool):
        if self.hub.state["cloud"]["online"] != on:
            self.hub.state["cloud"]["online"] = on
            self.hub.changed()

    # --- Supabase calls ---
    async def _call(self, method: str, path: str, *, json=None, params=None, prefer: str | None = None):
        headers = {"Authorization": f"Bearer {self._token}"}
        if prefer:
            headers["Prefer"] = prefer
        r = await self._client.request(method, path, json=json, params=params, headers=headers)
        if r.status_code == 401:
            self._expires = 0   # sign in again on the next turn
        if r.status_code >= 400:
            raise CloudError(f"{method} {path}: {r.status_code}")
        return r.json() if r.content else None

    async def _login(self):
        if self._token and time.time() < self._expires - 60:
            return
        if self._refresh:
            r = await self._client.post("/auth/v1/token", params={"grant_type": "refresh_token"},
                                        json={"refresh_token": self._refresh})
        else:
            r = None
        if r is None or r.status_code >= 400:
            r = await self._client.post("/auth/v1/token", params={"grant_type": "password"},
                                        json={"email": self.s.hub_email, "password": self.s.hub_password})
        if r.status_code >= 400:
            raise CloudError(f"login: {r.status_code}")
        d = r.json()
        self._token, self._refresh = d["access_token"], d["refresh_token"]
        self._expires = time.time() + int(d.get("expires_in", 3600))

    async def _register(self):
        home = await self._call("POST", "/rest/v1/rpc/register_hub", json={"p_name": "Homie"})
        if not isinstance(home, str):
            raise CloudError("register_hub: no home id")
        self.home_id = home
        self.hub.store.put("cloud_home", home)
        self.hub.state["cloud"]["home_id"] = home
        self.hub.log("cloud", "Hub registered in the cloud")
        self.hub.changed()

    async def _sync(self):
        while self._sub and not self._sub.empty():
            self._sub.get_nowait()
            self._dirty = True
        now = time.monotonic()
        if self._dirty and now - self._pushed >= PUSH_EVERY_S:
            await self._call("POST", "/rest/v1/home_state", prefer="resolution=merge-duplicates,return=minimal",
                             json={"home_id": self.home_id, "state": phone_view(self.hub.state),
                                   "updated_at": datetime.now(timezone.utc).isoformat()})
            self._dirty, self._pushed = False, now
        await self._run_commands()
        while self._queue:
            await self._call("POST", "/functions/v1/notify", json={"home_id": self.home_id, **self._queue[0]})
            self._queue.popleft()
        if now - self._members_at >= MEMBERS_EVERY_S:
            await self._load_members()
            self._members_at = now

    async def _run_commands(self):
        rows = await self._call("GET", "/rest/v1/commands", params={
            "select": "id,cmd,args,user_id,created_at", "home_id": f"eq.{self.home_id}",
            "status": "eq.pending", "order": "id.asc", "limit": "20"})
        names = {m["user_id"]: m["name"] for m in self.hub.state["cloud"]["members"]}
        for row in rows or []:
            age = time.time() - datetime.fromisoformat(row["created_at"]).timestamp()
            if age > COMMAND_MAX_AGE_S:
                status, result = "expired", {"ok": False, "err": "expired"}
            elif err := phone_check(row["cmd"], row["args"]):
                status, result = "failed", {"ok": False, "err": err}
                self.hub.log("cloud", f"Phone command refused: {row['cmd']} ({err})", ok=False)
            else:
                who = names.get(row["user_id"], "member")
                result = await self.hub.command(row["cmd"], row["args"], source=f"phone:{who}")
                status = "done" if result.get("ok", True) else "failed"
            await self._call("PATCH", "/rest/v1/commands", params={"id": f"eq.{row['id']}"},
                             prefer="return=minimal",
                             json={"status": status, "result": result,
                                   "done_at": datetime.now(timezone.utc).isoformat()})

    async def _load_members(self):
        rows = await self._call("GET", "/rest/v1/home_members", params={
            "select": "user_id,name,role,created_at", "home_id": f"eq.{self.home_id}", "role": "eq.member",
            "order": "created_at.asc"})
        members = [{"user_id": r["user_id"], "name": r["name"], "since": r["created_at"][:10]} for r in rows or []]
        if members != self.hub.state["cloud"]["members"]:
            self.hub.state["cloud"]["members"] = members
            self.hub.changed()

    # --- events and commands ---
    def _on_alert(self, a: dict):
        if self.enabled and a.get("push"):
            self._queue.append({"level": a["level"], "code": a["code"], "body": a["text"]})

    def _on_tick(self, _):
        inv = self.hub.state["cloud"]["invite"]
        if inv and time.time() > inv["until"]:
            self.hub.state["cloud"]["invite"] = None
            self.hub.changed()

    async def _invite(self, args):
        """A one-time code (10 min) for a new phone. Made on the touchscreen only, shown only there."""
        if self.hub.source() != "screen":
            return {"ok": False, "err": "touchscreen_only"}
        if not (self.enabled and self.home_id and self.hub.state["cloud"]["online"]):
            return {"ok": False, "err": "offline"}
        try:
            code = await self._call("POST", "/rest/v1/rpc/create_invite", json={"p_home": self.home_id})
        except (httpx.HTTPError, CloudError):
            return {"ok": False, "err": "offline"}
        link = f"{self.s.app_url.rstrip('/')}/#join={code}" if self.s.app_url else None
        self.hub.state["cloud"]["invite"] = {"code": code, "until": time.time() + INVITE_S, "link": link,
                                             "qr": _qr_svg(link or code)}
        self.hub.log("cloud", "Phone invite created")
        self.hub.changed()
        return {"ok": True}

    async def _remove(self, args):
        """Removes a phone account from the house (touchscreen only)."""
        uid = args.get("user_id")
        if self.hub.source() != "screen":
            return {"ok": False, "err": "touchscreen_only"}
        if not any(m["user_id"] == uid for m in self.hub.state["cloud"]["members"]):
            return {"ok": False, "err": "bad_args"}
        try:
            await self._call("DELETE", "/rest/v1/home_members", prefer="return=minimal",
                             params={"home_id": f"eq.{self.home_id}", "user_id": f"eq.{uid}"})
        except (httpx.HTTPError, CloudError):
            return {"ok": False, "err": "offline"}
        self._members_at = 0
        self.hub.log("cloud", "Phone removed")
        return {"ok": True}


def _qr_svg(data: str) -> str | None:
    """QR code as an SVG data URI (segno, optional). The screen shows the code as text anyway."""
    try:
        import segno
    except ImportError:
        return None
    return segno.make(data, error="m").svg_data_uri(scale=6, border=2, dark="#1b1410", light="#ffffff")
