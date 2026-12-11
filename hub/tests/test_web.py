from conftest import PW, setup_account


def test_everything_needs_login(house):
    _, screen, laptop = house
    for c in (screen, laptop):
        assert c.get("/api/state").status_code == 401
        assert c.post("/api/command", json={"cmd": "light.set", "args": {"room": "all", "on": True}}).status_code == 401


def test_account_is_created_on_the_touchscreen_only(house):
    _, screen, laptop = house
    r = laptop.post("/api/auth/register", json={"email": "x@example.com", "name": "X", "password": PW, "password2": PW})
    assert r.status_code == 403
    out = setup_account(screen)
    assert out["recovery_code"] and "token" not in out
    assert screen.get("/api/state").status_code == 200


def test_login_from_the_laptop(house):
    _, screen, laptop = house
    setup_account(screen)
    assert laptop.post("/api/auth/login", json={"email": "ana@example.com", "password": PW}).status_code == 200
    assert laptop.get("/api/state").status_code == 200


def test_login_locks_after_five_wrong_tries(house):
    _, screen, laptop = house
    setup_account(screen)
    for _ in range(5):
        assert laptop.post("/api/auth/login", json={"email": "ana@example.com", "password": "nope"}).status_code == 400
    r = laptop.post("/api/auth/login", json={"email": "ana@example.com", "password": PW})
    assert r.status_code == 429 and r.json()["err"] == "locked"


def test_weak_password_is_refused(house):
    _, screen, _ = house
    r = screen.post("/api/auth/register", json={"email": "a@example.com", "name": "A", "password": "parola", "password2": "parola"})
    assert r.status_code == 400 and r.json()["err"].startswith("pw_")


def test_security_headers_and_host_check(house):
    _, screen, _ = house
    r = screen.get("/api/auth/status")
    assert "script-src 'self'" in r.headers["content-security-policy"]
    assert r.headers["x-frame-options"] == "DENY" and r.headers["cache-control"] == "no-store"
    assert screen.get("/api/auth/status", headers={"host": "evil.example"}).status_code == 400
    assert screen.get("/openapi.json").status_code == 404


def test_cards_and_hub_events_cannot_be_sent_as_commands(house):
    _, screen, _ = house
    setup_account(screen)
    assert screen.post("/api/command", json={"cmd": "rfid.allow", "args": {"uid": "deadbeef"}}).status_code == 403
    assert screen.post("/api/command", json={"cmd": "_started", "args": {}}).status_code == 400


def test_simulator_is_touchscreen_only(house):
    _, screen, laptop = house
    setup_account(screen)
    laptop.post("/api/auth/login", json={"email": "ana@example.com", "password": PW})
    assert laptop.post("/api/dev/event", json={"evt": "gas", "level": 700}).status_code == 403
    assert screen.post("/api/dev/event", json={"evt": "gas", "level": 700}).status_code == 200
    assert screen.post("/api/dev/event", json={"evt": "_alert"}).status_code == 400


def test_websocket_refuses_other_sites(house):
    import pytest
    from starlette.websockets import WebSocketDisconnect
    _, screen, _ = house
    setup_account(screen)
    cookie = f"homie_session={screen.cookies['homie_session']}"   # the test client does not send cookies on sockets
    with pytest.raises(WebSocketDisconnect):
        with screen.websocket_connect("/ws", headers={"host": "localhost", "origin": "http://evil.example", "cookie": cookie}) as ws:
            ws.receive_json()
    with screen.websocket_connect("/ws", headers={"host": "localhost", "origin": "http://localhost", "cookie": cookie}) as ws:
        assert ws.receive_json()["type"] == "state"


def test_invite_code_is_hidden_from_other_screens(house):
    hub, screen, laptop = house
    setup_account(screen)
    laptop.post("/api/auth/login", json={"email": "ana@example.com", "password": PW})
    hub.state["cloud"]["invite"] = {"code": "ABCD2345", "until": 0}
    assert laptop.get("/api/state").json()["cloud"]["invite"] is None
    assert screen.get("/api/state").json()["cloud"]["invite"]["code"] == "ABCD2345"
