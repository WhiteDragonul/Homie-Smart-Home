from homie import text
from homie.cloud import phone_check, phone_view
from homie.hub import check_action


def test_automation_never_unlocks_or_disarms():
    assert check_action("lock.set", {"locked": True}) is None
    assert check_action("lock.set", {"locked": False}) == "rule_unlock"
    assert check_action("alarm.set", {"armed": False}) == "rule_disarm"
    assert check_action("intercom.open", {}) == "not_allowed"


def test_phone_cannot_open_the_door():
    assert phone_check("lock.set", {"locked": True}) is None
    assert phone_check("lock.set", {"locked": False}) == "no_remote_unlock"
    assert phone_check("alarm.set", {"armed": False}) == "no_remote_disarm"
    for cmd in ("intercom.open", "auth.card_add", "rfid.allow", "profile.set", "cloud.invite", "lang.set"):
        assert phone_check(cmd, {}) == "not_allowed"


def test_phone_view_hides_private_data(house):
    hub, _, _ = house
    hub.state["profile"]["medical"] = "diabet"
    v = phone_view(hub.state)
    assert "profile" not in v and "auth" not in v and "homie" not in v and "camera" not in v
    assert "message" not in v["emergency"]
    assert "diabet" not in str(v)


def test_texts_exist_in_both_languages():
    for code, pair in text.TEXT.items():
        assert len(pair) == 2 and all(pair), code
    assert text.render("too_cold", "ro", {"t": "15.0"}) == "E frig în casă: 15.0°C."
    assert text.render("unknown_code", "en") == "unknown_code"
    assert text.render("too_cold", "en", {}) == "It is cold inside: {t}°C."


def test_every_code_the_hub_uses_has_a_text():
    import re
    from pathlib import Path
    src = "\n".join(p.read_text() for p in (Path(text.__file__).parent).glob("*.py"))
    used = set(re.findall(r'(?:alert|note|\bt|_t)\(\s*"([a-z0-9_]+)"', src))
    used |= set(re.findall(r'note\(\s*"[a-z_]+",\s*"([a-z0-9_]+)"', src))
    used |= set(re.findall(r'"((?:step|homie|say|why|did)_[a-z0-9_]+)"', src))
    dynamic = {"room_": ["living", "kitchen", "bedroom", "bathroom", "hallway"],
               "reason_": ["sos", "gas", "inactivity", "medication"],
               "why_": ["sos", "gas", "inactivity", "medication", "sos_confirmed", "gas_confirmed",
                        "inactivity_confirmed", "medication_confirmed", "intruder_door", "intruder_motion",
                        "back_card", "back_app", "back_time", "wellbeing_still", "wellbeing_bathroom", "wellbeing_late"],
               "wellbeing_": ["still", "bathroom", "late"], "appt_": ["day_before", "soon"],
               "pet_": ["feed", "walk", "litter"], "card_": ["same_card", "last_door_card", "arduino"],
               "visitor_": ["visitor", "unknown_card", "reset_card"],
               "ids_": ["frame", "confirm_locked", "login", "flood", "out_drop", "scan", "bluetooth", "night_door"],
               "scene_": ["morning", "lunch", "dinner", "movie", "sleep", "away"],
               "dev_": ["light", "tv", "music"]}
    used |= {p + v for p, vs in dynamic.items() for v in vs}
    from homie.automation import TRIGGERS
    used |= {"why_rule_" + k for k in TRIGGERS}
    used -= {"homie_session", "dev_"}   # the cookie name and a prefix, not texts
    missing = sorted(c for c in used if c not in text.TEXT)
    assert not missing, missing
