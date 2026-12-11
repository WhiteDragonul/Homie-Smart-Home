"""HTTP + WebSocket API for the touchscreen (and a browser on the home network).

Every route needs a logged-in session. Account setup, password reset, kiosk exit and the sensor simulator
work only on the touchscreen itself (loopback). Phones never come here: they use the cloud app (cloud.py).
"""
from __future__ import annotations

import asyncio
import ipaddress
import os
import socket
import time
from contextlib import asynccontextmanager
from pathlib import Path
from urllib.parse import urlsplit

from fastapi import FastAPI, Request, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from starlette.middleware.gzip import GZipMiddleware

from .auth import SESSION_S, Auth
from .hub import Hub

LOOPBACK = {"127.0.0.1", "::1"}
COOKIE = "homie_session"
RECHECK_S = 10                 # open sockets and camera streams check the session again this often
SIM_EVENTS = {"motion", "climate", "gas", "rfid", "light"}
KIOSK_PATTERN = "[c]hromium.*127.0.0.1:8000"   # the browser started by deploy/kiosk/kiosk.sh
spawn = asyncio.create_subprocess_exec         # argument list, never a shell


def allowed_hosts(extra=()) -> set[str]:
    me = socket.gethostname().lower()
    return {"localhost", me, me + ".local", *extra}


def host_ok(value: str | None, hosts: set[str]) -> bool:
    """Host header check: blocks DNS rebinding (a web page that points its own name at the hub). An IP always works."""
    h = (value or "").strip().lower()
    if h.startswith("["):
        h = h[1:h.find("]")]
    elif h.count(":") == 1:
        h = h.split(":")[0]
    try:
        ipaddress.ip_address(h)
        return True
    except ValueError:
        return h in hosts


def csp(host: str) -> str:
    """No inline or foreign scripts: even text that slips into the page unescaped cannot run."""
    return ("default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; "
            f"media-src 'self' blob:; connect-src 'self' ws://{host} wss://{host}; font-src 'self'; object-src 'none'; "
            "base-uri 'none'; form-action 'self'; frame-ancestors 'none'")


def view(state: dict, local: bool) -> dict:
    """What one screen may see. The cloud invite code is read on the touchscreen only."""
    if local or not isinstance(state.get("cloud"), dict):
        return state
    return {**state, "cloud": {**state["cloud"], "invite": None}}


class TextGZip:
    """Gzip the UI text files only, never the camera stream: gzip would buffer it."""
    TEXT = (".js", ".css", ".html", ".svg", ".json", "/")

    def __init__(self, app):
        self.app, self.gz = app, GZipMiddleware(app, minimum_size=1000)

    async def __call__(self, scope, receive, send):
        path = scope.get("path", "") if scope["type"] == "http" else ""
        text = path.endswith(self.TEXT) and not path.startswith("/api")
        await (self.gz if text else self.app)(scope, receive, send)


def create_app(hub: Hub, auth: Auth, *, ui_dir: Path | None, camera=None, homie=None,
               extra_hosts=(), on_start=None, on_stop=None) -> FastAPI:
    hosts = allowed_hosts(extra_hosts)
    kiosk_flag = Path("/run/user") / str(os.getuid()) / "homie-kiosk-off"

    @asynccontextmanager
    async def lifespan(app):
        hub.start(asyncio.get_running_loop())
        if on_start:
            await on_start()
        yield
        if on_stop:
            await on_stop()
        hub.stop()

    # No /docs or /openapi.json: no free map of the API.
    app = FastAPI(title="Homie hub", lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
    app.add_middleware(TextGZip)

    def peer(req) -> str:
        return (req.client and req.client.host) or ""

    def local(req) -> bool:
        return peer(req) in LOOPBACK

    def user(req):
        return auth.session_user(req.cookies.get(COOKIE))

    def touchscreen_only(req) -> JSONResponse | None:
        if not local(req):
            return JSONResponse({"ok": False, "err": "touchscreen_only"}, status_code=403)
        return None

    def deny(req, touchscreen: bool = False) -> JSONResponse | None:
        if touchscreen and (no := touchscreen_only(req)):
            return no
        if not user(req):
            return JSONResponse({"ok": False, "err": "login_required"}, status_code=401)
        return None

    def answer(req, res: dict) -> JSONResponse:
        """Moves the session token into an HttpOnly cookie: page scripts never see it."""
        token = res.pop("token", None)
        code = 200 if res.get("ok") else 429 if res.get("err") == "locked" else 400
        resp = JSONResponse(res, status_code=code)
        if token:
            resp.set_cookie(COOKIE, token, max_age=SESSION_S, httponly=True, samesite="strict",
                            secure=req.url.scheme == "https", path="/")
        return resp

    @app.middleware("http")
    async def headers(request: Request, call_next):
        host = request.headers.get("host") or ""
        if not host_ok(host, hosts):
            return JSONResponse({"ok": False, "err": "bad_host"}, status_code=400)
        resp = await call_next(request)
        resp.headers["Cache-Control"] = "no-store" if request.url.path.startswith("/api") else "no-cache"
        resp.headers["X-Frame-Options"] = "DENY"
        resp.headers["X-Content-Type-Options"] = "nosniff"
        resp.headers["Referrer-Policy"] = "no-referrer"
        resp.headers["Content-Security-Policy"] = csp(host)
        return resp

    # --- account ---
    @app.get("/api/auth/status")
    def auth_status(request: Request):
        return {**auth.status(user(request)), "touchscreen": local(request)}

    @app.post("/api/auth/register")
    async def register(body: dict, request: Request):
        if no := touchscreen_only(request):
            return no
        return answer(request, await auth.register(body.get("email"), body.get("password"), body.get("password2"),
                                                   body.get("name"), peer(request)))

    @app.post("/api/auth/login")
    async def login(body: dict, request: Request):
        return answer(request, await auth.login(body.get("email"), body.get("password"), peer(request)))

    @app.post("/api/auth/logout")
    def logout(request: Request):
        auth.logout(request.cookies.get(COOKIE))
        resp = JSONResponse({"ok": True})
        resp.delete_cookie(COOKIE, path="/")
        return resp

    @app.post("/api/auth/password")
    async def password(body: dict, request: Request):
        if no := deny(request):
            return no
        return answer(request, await auth.change_password(user(request), body.get("old"), body.get("password"),
                                                          body.get("password2"), request.cookies.get(COOKIE)))

    @app.post("/api/auth/recovery-code")
    async def recovery_code(body: dict, request: Request):
        if no := deny(request):
            return no
        return answer(request, await auth.new_recovery_code(user(request), body.get("password")))

    @app.post("/api/auth/door-card")
    async def door_card(body: dict, request: Request):
        """A card opens the door: once one exists, a new one needs the password."""
        if no := deny(request):
            return no
        if auth.has_door_card() and (err := await auth.check_password(user(request), body.get("password"))):
            return answer(request, err)
        return answer(request, auth.arm_enroll("door"))

    @app.post("/api/auth/reset-card")
    async def reset_card(body: dict, request: Request):
        if no := deny(request, touchscreen=True):
            return no
        if auth.cards("reset") and (err := await auth.check_password(user(request), body.get("password"))):
            return answer(request, err)
        return answer(request, auth.arm_enroll("reset"))

    @app.post("/api/auth/kiosk-exit")
    async def kiosk_exit(body: dict, request: Request):
        """Closes the full-screen kiosk and shows the Pi desktop. The desktop has a terminal: password first."""
        if no := deny(request, touchscreen=True):
            return no
        if err := await auth.check_password(user(request), body.get("password")):
            return answer(request, err)
        if not kiosk_flag.parent.is_dir():
            return answer(request, {"ok": False, "err": "not_kiosk"})

        async def close_later():
            kiosk_flag.touch()   # deploy/kiosk/kiosk.sh does not restart a kiosk closed on purpose
            await asyncio.sleep(0.5)
            proc = await spawn("pkill", "-f", KIOSK_PATTERN)
            await proc.wait()
        asyncio.ensure_future(close_later())
        hub.log("security", "Kiosk closed with the password")
        return {"ok": True}

    @app.post("/api/auth/reset/start")
    async def reset_start(body: dict, request: Request):
        if no := touchscreen_only(request):
            return no
        return answer(request, await auth.reset_start(peer(request), body.get("email"), body.get("code")))

    @app.post("/api/auth/reset/status")
    def reset_status(body: dict, request: Request):
        if no := touchscreen_only(request):
            return no
        return auth.reset_status(body.get("reset_id"))

    @app.post("/api/auth/reset/finish")
    async def reset_finish(body: dict, request: Request):
        if no := touchscreen_only(request):
            return no
        return answer(request, await auth.reset_finish(body.get("reset_id"), body.get("password"),
                                                       body.get("password2"), peer(request)))

    # --- house ---
    @app.get("/api/state")
    def state(request: Request):
        if no := deny(request):
            return no
        return view(hub.state, local(request))

    @app.post("/api/command")
    async def command(body: dict, request: Request):
        if no := deny(request):
            return no
        cmd, args = body.get("cmd"), body.get("args") or {}
        if not isinstance(cmd, str) or not isinstance(args, dict) or cmd.startswith("_"):
            return JSONResponse({"ok": False, "err": "bad_args"}, status_code=400)
        if cmd == "rfid.allow":   # cards are added and removed through auth.* only
            return JSONResponse({"ok": False, "err": "password_needed"}, status_code=403)
        return await hub.command(cmd, args, source="screen" if local(request) else "browser")

    @app.post("/api/alerts/{aid}/ack")
    def ack(aid: int, request: Request):
        if no := deny(request):
            return no
        hub.clear_alert(aid)
        return {"ok": True}

    @app.get("/api/photos/{name}")
    def photo(name: str, request: Request):
        if no := deny(request):
            return no
        path = camera.photo_path(name) if camera else None
        if not path:
            return JSONResponse({"ok": False, "err": "not_found"}, status_code=404)
        return FileResponse(path, media_type="image/jpeg")

    @app.get("/api/camera/stream")
    def stream(request: Request):
        if no := deny(request):
            return no
        if not camera or not hub.state.get("camera", {}).get("available"):
            return JSONResponse({"ok": False, "err": "no_camera"}, status_code=404)
        token = request.cookies.get(COOKIE)
        return StreamingResponse(_guarded(camera.stream(), lambda: auth.session_user(token) is not None),
                                 media_type="multipart/x-mixed-replace; boundary=frame")

    @app.post("/api/tts")
    async def tts(body: dict, request: Request):
        if no := deny(request):
            return no
        path = await homie.tts(body.get("text")) if homie else None
        if not path:
            return JSONResponse({"ok": False, "err": "no_voice"}, status_code=404)
        return FileResponse(path, media_type="audio/wav")

    @app.post("/api/dev/event")
    def dev_event(body: dict, request: Request):
        """Sensor simulator (Settings > Simulator): touchscreen only, never in the production build."""
        if not hub.simulator:
            return JSONResponse({"ok": False, "err": "simulator_off"}, status_code=403)
        if no := deny(request, touchscreen=True):
            return no
        evt = body.get("evt")
        if not isinstance(evt, str) or evt not in SIM_EVENTS:
            return JSONResponse({"ok": False, "err": "bad_event"}, status_code=400)
        if hub.fake:
            hub.link.port.inject(body)
        else:   # real board: the simulated reading goes to the features, never to the board
            hub.dispatch({**body, **({"granted": False} if evt == "rfid" else {})})
        return {"ok": True}

    @app.websocket("/ws")
    async def ws(sock: WebSocket):
        host, origin = sock.headers.get("host") or "", sock.headers.get("origin")
        is_local = (sock.client and sock.client.host) in LOOPBACK

        def allowed() -> bool:
            return auth.session_user(sock.cookies.get(COOKIE)) is not None

        # Another site must not open our socket with the user's cookie (cross-site WebSocket hijacking).
        if not host_ok(host, hosts) or (origin and urlsplit(origin).netloc.lower() != host.lower()):
            await sock.close(code=4403)
            return
        if not allowed():
            await sock.close(code=4401)
            return
        await sock.accept()
        q = hub.subscribe()
        try:
            await sock.send_json({"type": "state", "state": view(hub.state, is_local)})
            while True:
                try:
                    st = await asyncio.wait_for(q.get(), RECHECK_S)
                except asyncio.TimeoutError:
                    st = None
                if not allowed():   # logged out, password changed or session expired
                    await sock.close(code=4401)
                    break
                if st is None:
                    continue
                while not q.empty():
                    st = q.get_nowait()
                await sock.send_json({"type": "state", "state": view(st, is_local)})
        except WebSocketDisconnect:
            pass
        finally:
            hub.unsubscribe(q)

    if ui_dir and ui_dir.is_dir():
        app.mount("/", StaticFiles(directory=ui_dir, html=True), name="ui")
    return app


async def _guarded(gen, ok):
    """Stops the camera stream once its session ends (logout, password change)."""
    last = time.monotonic()
    try:
        async for chunk in gen:
            if time.monotonic() - last > RECHECK_S:
                if not ok():
                    break
                last = time.monotonic()
            yield chunk
    finally:
        await gen.aclose()
