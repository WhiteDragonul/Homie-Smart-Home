import asyncio
import time

from conftest import setup_account


def run(hub, cmd, args=None, source="screen"):
    return asyncio.run_coroutine_threadsafe(hub.command(cmd, args or {}, source=source), hub._loop).result(5)


def wait_for(cond, s=3.0):
    end = time.time() + s
    while time.time() < end:
        if cond():
            return True
        time.sleep(0.05)
    return False


def test_gas_starts_the_alarm_and_closes_the_valve(house):
    hub, screen, _ = house
    setup_account(screen)
    screen.post("/api/dev/event", json={"evt": "gas", "level": 700})
    assert wait_for(lambda: hub.state["gas"]["alarm"])
    assert any(a["code"] == "gas_detected" for a in hub.state["alerts"])
    assert hub.state["gas"]["valve"] == "closed"


def test_sos_countdown_can_be_cancelled(house):
    hub, screen, _ = house
    setup_account(screen)
    assert run(hub, "sos.trigger")["ok"]
    assert hub.state["emergency"]["active"]
    run(hub, "emergency.cancel")
    assert not hub.state["emergency"]["active"]


def test_light_command_and_bad_args(house):
    hub, screen, _ = house
    setup_account(screen)
    assert run(hub, "light.set", {"room": "kitchen", "on": True})["ok"]
    assert hub.state["devices"]["lights"]["kitchen"]["on"]
    assert run(hub, "light.set", {"room": "garage", "on": True})["ok"] is False


def test_language_switch_rerenders_new_alerts(house):
    hub, screen, _ = house
    setup_account(screen)
    run(hub, "lang.set", {"lang": "ro"})
    hub._loop.call_soon_threadsafe(lambda: hub.alert("too_cold", t="15.0"))
    assert wait_for(lambda: any(a["text"].startswith("E frig") for a in hub.state["alerts"]))
