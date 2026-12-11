"""Care for an older person living alone: wellbeing, medication, appointments, behaviour log, profile, pets.

Wellbeing is passive: nothing has to be pressed on purpose. Signs of life are motion, the door, a card, any tap on a
screen, a pill taken. The caregiver is told first (push notification on the phone app). If nobody moves and the
caregiver does not answer "I'm handling it", the simulated 112 countdown starts.
Never a diagnosis: the behaviour log only suggests mentioning a change to the doctor.
"""
from __future__ import annotations

import asyncio
import json
import re
import statistics
import time
from datetime import date, datetime, timedelta

from .hub import Hub

HHMM = re.compile(r"([01]\d|2[0-3]):[0-5]\d")
AT_RE = re.compile(r"\d{4}-\d\d-\d\dT([01]\d|2[0-3]):[0-5]\d")

# wellbeing
LATE_MIN = 90               # not up yet this long after the usual wake-up time
BATHROOM_MIN = 40           # last seen in the bathroom and nothing since: possible fall
CAREGIVER_S = 10 * 60       # caregiver has this long to answer before 112
WAKE_DAYS = 14
# medication
REMIND_S, REPEATS = 10 * 60, 3
# behaviour
BASE_MIN_DAYS, RECENT_DAYS = 7, 3
NIGHT_BATH_GAP_S = 10 * 60
# pets
PET_TASKS = {"dog": [("feed", "08:00"), ("walk", "09:00"), ("feed", "18:00"), ("walk", "20:00")],
             "cat": [("feed", "08:00"), ("feed", "18:00"), ("litter", "20:00")]}
PET_LATE_S = 2 * 3600
PET_LOOK_GAP_S = 60
PROFILE_FIELDS = {"address": 120, "person": 60, "birth_year": 4, "medical": 300, "caregiver": 60, "caregiver_phone": 20}


def in_window(t: str, start: str, end: str) -> bool:
    return start <= t < end if start <= end else (t >= start or t < end)


def _clock(t: datetime) -> str:
    return t.strftime("%H:%M")


def _minutes(hhmm: str) -> int:
    h, m = hhmm.split(":")
    return int(h) * 60 + int(m)


def _hhmm(minutes: float) -> str:
    m = int(round(minutes)) % (24 * 60)
    return f"{m // 60:02d}:{m % 60:02d}"


class Care:
    def __init__(self, hub: Hub):
        self.hub, self.store = hub, hub.store
        self.store.schema(
            "CREATE TABLE IF NOT EXISTS meds (id INTEGER PRIMARY KEY, name TEXT, note TEXT, times TEXT, days TEXT, critical INTEGER, created REAL)",
            "CREATE TABLE IF NOT EXISTS doses (med_id INTEGER, day TEXT, time TEXT, status TEXT, ts REAL, PRIMARY KEY (med_id, day, time))",
            "CREATE TABLE IF NOT EXISTS appts (id INTEGER PRIMARY KEY, title TEXT, at TEXT, place TEXT, note TEXT, repeat TEXT, sent TEXT)",
            "CREATE TABLE IF NOT EXISTS behavior_days (day TEXT PRIMARY KEY, wake TEXT, night_bath INTEGER, kitchen INTEGER, active INTEGER)",
        )
        cfg = self.store.get("wellbeing", {})
        s = hub.state
        s["wellbeing"] = {"enabled": cfg.get("enabled", True), "hours": cfg.get("hours", 3),
                          "sleep_start": cfg.get("sleep_start", "22:00"), "sleep_end": cfg.get("sleep_end", "07:00"),
                          "stage": "ok", "why": None, "last_activity": time.time(), "last_room": None,
                          "usual_wake": None, "remaining_s": None}
        s["profile"] = self.store.get("profile", {k: "" for k in PROFILE_FIELDS})
        s["medication"] = {"items": [], "due": [], "today": [], "week": []}
        s["appointments"] = {"upcoming": [], "past": []}
        s["behavior"] = {"days": [], "insights": []}
        pet = self.store.get("pet", {"name": "Rex", "kind": "dog"})
        s["pets"] = {**pet, "last_seen": None, "room": None, "photo": None, "seen_today": 0, "tasks": []}

        self._caregiver_deadline = 0.0
        self._handled = False
        self._due: dict[tuple[int, str], dict] = {}
        self._today_bd = {"wake": None, "night_bath": 0, "kitchen": set(), "active": set(), "last_bath": 0.0}
        self._pet_done: dict[str, bool] = {}
        self._pet_alerted: dict[str, str] = {}
        self._pet_look = 0.0
        self._insight_week: str | None = self.store.get("insight_week")
        self._day = self._care_day(datetime.now())

        for cmd, fn in {"wellbeing.ok": self._ok, "wellbeing.config": self._wellbeing_config,
                        "med.add": self._med_add, "med.remove": self._med_remove, "med.taken": self._med_taken,
                        "med.snooze": self._med_snooze, "appt.add": self._appt_add, "appt.delete": self._appt_delete,
                        "profile.set": self._profile_set, "behavior.clear": self._behavior_clear,
                        "pets.set": self._pets_set, "pets.done": self._pets_done}.items():
            hub.handle(cmd, fn)
        hub.on("motion", lambda m: self._activity(m.get("room") or hub.state["rooms"]["pir_room"], motion=True))
        hub.on("rfid", lambda m: self._activity("hallway"))
        hub.on("lock", self._on_lock)
        # a tap on the house screen is a sign of life; a command from a phone outside is not
        hub.on("_command", lambda m: self._activity(None) if m.get("source") == "screen" else None)
        hub.on("_tick", self._on_tick)
        hub.on("motion", self._look_for_pet)
        hub.on("_emergency_over", lambda m: self._reset_stage() if m.get("reason") == "inactivity" else None)
        self._load_meds()
        self._load_appts()
        self._load_behavior()
        self._pet_tasks()

    # ================= wellbeing =================
    def _awake(self, now: datetime) -> bool:
        w = self.hub.state["wellbeing"]
        return not in_window(_clock(now), w["sleep_start"], w["sleep_end"])

    def _care_day(self, now: datetime) -> str:
        """A night belongs to the evening it started on: the day turns at the end of the sleep window."""
        end = self.hub.state["wellbeing"]["sleep_end"]
        return (now.date() - timedelta(days=1) if _clock(now) < end else now.date()).isoformat()

    def _activity(self, room: str | None, motion: bool = False):
        now = datetime.now()
        w = self.hub.state["wellbeing"]
        w["last_activity"] = time.time()
        if room:
            w["last_room"] = room
        self._behavior_sample(now, room, motion)
        if w["stage"] in ("caregiver", "handled"):
            self.hub.alert("wellbeing_ok", "info", key="wellbeing", push=True, room=self.hub.t(f"room_{room}") if room else "-")
            self._reset_stage()
        self.hub.changed()

    def _reset_stage(self):
        self.hub.state["wellbeing"].update(stage="ok", why=None, remaining_s=None)
        self._handled = False
        self.hub.changed()

    def _on_lock(self, m):
        self._activity("hallway")
        w = self.hub.state["wellbeing"]
        if m.get("locked") is False and w["enabled"] and not self._awake(datetime.now()) and not self.hub.paused():
            self.hub.alert("wellbeing_night_door", "warning", key="night_door", push=True)

    def _check_wellbeing(self, now: datetime):
        s = self.hub.state
        w = s["wellbeing"]
        if not w["enabled"] or self.hub.paused() or s["emergency"]["active"] or not self._awake(now):
            return
        if w["stage"] == "caregiver":
            w["remaining_s"] = max(0, int(self._caregiver_deadline - time.monotonic()))
            if w["remaining_s"] == 0 and not self._handled:
                w["stage"] = "emergency"
                asyncio.ensure_future(self.hub.command("emergency.start", {"reason": "inactivity"}))
            self.hub.changed()
            return
        if w["stage"] != "ok":
            return
        idle_min = (time.time() - w["last_activity"]) / 60
        why = None
        if w["last_room"] == "bathroom" and idle_min >= BATHROOM_MIN:
            why = "bathroom"
        elif idle_min >= w["hours"] * 60:
            why = "still"
        elif (w["usual_wake"] and self._today_bd["wake"] is None
              and _minutes(_clock(now)) >= _minutes(w["usual_wake"]) + LATE_MIN):
            why = "late"
        if why:
            w.update(stage="caregiver", why=why, remaining_s=CAREGIVER_S)
            self._caregiver_deadline = time.monotonic() + CAREGIVER_S
            self.hub.alert(f"wellbeing_{why}", "critical", key="wellbeing", push=True,
                           h=w["hours"], room=self.hub.t(f"room_{w['last_room']}") if w["last_room"] else "-")
            self.hub.note("did_caregiver", f"why_wellbeing_{why}")

    def _ok(self, args):
        """The caregiver answers from the phone: "I'm handling it". No 112 from this episode."""
        w = self.hub.state["wellbeing"]
        if w["stage"] != "caregiver":
            return {"ok": False, "err": "nothing_to_answer"}
        self._handled = True
        w.update(stage="handled", remaining_s=None)
        self.hub.alert("wellbeing_handled", "info", key="wellbeing")
        self.hub.changed()

    def _wellbeing_config(self, args):
        w = self.hub.state["wellbeing"]
        new = {k: args.get(k, w[k]) for k in ("enabled", "hours", "sleep_start", "sleep_end")}
        if (not isinstance(new["enabled"], bool) or not (isinstance(new["hours"], int) and 1 <= new["hours"] <= 12)
                or not all(isinstance(new[k], str) and HHMM.fullmatch(new[k]) for k in ("sleep_start", "sleep_end"))):
            return {"ok": False, "err": "bad_args"}
        w.update(new)
        if not new["enabled"]:
            self.hub.clear_alert(key="wellbeing")
            self._reset_stage()
        self.store.put("wellbeing", new)
        self.hub.changed()

    # ================= medication =================
    def _load_meds(self):
        rows = self.store.all("SELECT id, name, note, times, days, critical, created FROM meds ORDER BY id")
        self._meds = [{"id": r[0], "name": r[1], "note": r[2], "times": json.loads(r[3]), "days": json.loads(r[4]),
                       "critical": bool(r[5]), "created": r[6]} for r in rows]
        self.hub.state["medication"]["items"] = [{k: m[k] for k in ("id", "name", "note", "times", "days", "critical")}
                                                 for m in self._meds]
        self._publish_meds()

    def _publish_meds(self):
        now = datetime.now()
        day, wd, hhmm = now.date().isoformat(), now.weekday(), _clock(now)
        done = {(r[0], r[1]): r[2] for r in self.store.all("SELECT med_id, time, status FROM doses WHERE day = ?", (day,))}
        today = []
        for m in self._meds:
            if wd not in m["days"]:
                continue
            for t in sorted(m["times"]):
                status = done.get((m["id"], t)) or ("due" if (m["id"], t) in self._due else "upcoming" if t > hhmm else "skipped")
                today.append({"med_id": m["id"], "time": t, "name": m["name"], "status": status})
        med = self.hub.state["medication"]
        med["today"] = sorted(today, key=lambda d: d["time"])
        med["due"] = [{"med_id": k[0], "time": k[1], **v["public"]} for k, v in self._due.items()]
        week = []
        for i in range(6, -1, -1):
            d = (now.date() - timedelta(days=i)).isoformat()
            rows = dict(self.store.all("SELECT status, count(*) FROM doses WHERE day = ? GROUP BY status", (d,)))
            week.append({"day": d, "taken": rows.get("taken", 0), "missed": rows.get("missed", 0)})
        med["week"] = week
        self.hub.changed()

    def _med_add(self, args):
        name, note = str(args.get("name") or "").strip()[:40], str(args.get("note") or "").strip()[:80]
        times, days = args.get("times"), args.get("days", list(range(7)))
        if (not name or not isinstance(times, list) or not 1 <= len(times) <= 8
                or not all(isinstance(t, str) and HHMM.fullmatch(t) for t in times)
                or not isinstance(days, list) or not days or not all(isinstance(d, int) and 0 <= d <= 6 for d in days)):
            return {"ok": False, "err": "bad_args"}
        self.store.run("INSERT INTO meds (name, note, times, days, critical, created) VALUES (?, ?, ?, ?, ?, ?)",
                       (name, note, json.dumps(sorted(set(times))), json.dumps(sorted(set(days))),
                        int(bool(args.get("critical"))), time.time()))
        self._load_meds()

    def _med_remove(self, args):
        mid = args.get("id")
        if not isinstance(mid, int):
            return {"ok": False, "err": "bad_args"}
        self.store.run("DELETE FROM meds WHERE id = ?", (mid,))
        for key in [k for k in self._due if k[0] == mid]:
            self._clear_due(key)
        self._load_meds()

    def _clear_due(self, key):
        self._due.pop(key, None)
        self.hub.clear_alert(key=f"med_{key[0]}_{key[1]}")

    def _med_taken(self, args):
        key = (args.get("med_id"), args.get("time"))
        if not any(m["id"] == key[0] for m in self._meds) or not (isinstance(key[1], str) and HHMM.fullmatch(key[1])):
            return {"ok": False, "err": "bad_args"}
        day = date.today().isoformat()
        self.store.run("INSERT INTO doses VALUES (?, ?, ?, 'taken', ?) ON CONFLICT(med_id, day, time) "
                       "DO UPDATE SET status = 'taken', ts = excluded.ts", (key[0], day, key[1], time.time()))
        self._clear_due(key)
        self._activity(None)
        self._publish_meds()

    def _med_snooze(self, args):
        key = (args.get("med_id"), args.get("time"))
        d = self._due.get(key)
        if not d:
            return {"ok": False, "err": "not_due"}
        d["next"] = time.monotonic() + REMIND_S
        d["public"]["ringing"] = False
        self.hub.clear_alert(key=f"med_{key[0]}_{key[1]}")
        self._publish_meds()

    def _check_meds(self, now: datetime):
        if self.hub.paused():
            return
        day, wd, hhmm = now.date().isoformat(), now.weekday(), _clock(now)
        done = {(r[0], r[1]) for r in self.store.all("SELECT med_id, time FROM doses WHERE day = ?", (day,))}
        midnight = datetime.combine(now.date(), datetime.min.time()).timestamp()
        for m in self._meds:   # doses that just became due
            if wd not in m["days"]:
                continue
            for t in m["times"]:
                key = (m["id"], t)
                scheduled = midnight + _minutes(t) * 60
                if t <= hhmm and key not in done and key not in self._due and scheduled >= m["created"] \
                        and now.timestamp() - scheduled < REMIND_S * (REPEATS + 1):
                    self._due[key] = {"reminders": 0, "next": 0.0, "critical": m["critical"],
                                      "public": {"name": m["name"], "note": m["note"], "critical": m["critical"], "ringing": False}}
        changed = False
        for key, d in list(self._due.items()):
            if time.monotonic() < d["next"]:
                continue
            if d["reminders"] >= REPEATS:
                self._missed(key, d, day)
            else:
                d["reminders"] += 1
                d["next"] = time.monotonic() + REMIND_S
                d["public"]["ringing"] = True
                self.hub.alert("med_due", "info", key=f"med_{key[0]}_{key[1]}", push=d["reminders"] == 1,
                               name=d["public"]["name"], t=key[1])
                self.hub.say(self.hub.t("say_med", name=d["public"]["name"]))
                self.hub.emit("_reminder", {"what": "medication"})
            changed = True
        if changed:
            self._publish_meds()

    def _missed(self, key, d, day):
        self.store.run("INSERT OR IGNORE INTO doses VALUES (?, ?, ?, 'missed', ?)", (key[0], day, key[1], time.time()))
        self._clear_due(key)
        self.hub.alert("med_missed", "warning", key=f"missed_{key[0]}_{key[1]}", push=True, name=d["public"]["name"], t=key[1])
        self.hub.log("medication", "Dose missed (details hidden)", ok=False)
        if d["critical"]:
            asyncio.ensure_future(self.hub.command("emergency.start", {"reason": "medication"}))

    # ================= appointments =================
    def _load_appts(self):
        rows = self.store.all("SELECT id, title, at, place, note, repeat, sent FROM appts ORDER BY at")
        now = datetime.now().strftime("%Y-%m-%dT%H:%M")
        items = [{"id": r[0], "title": r[1], "at": r[2], "place": r[3], "note": r[4], "repeat": r[5]} for r in rows]
        self._appts = {r[0]: json.loads(r[6] or "[]") for r in rows}
        self.hub.state["appointments"] = {"upcoming": [a for a in items if a["at"] >= now],
                                          "past": [a for a in items if a["at"] < now]}
        self.hub.changed()

    def _appt_add(self, args):
        title = str(args.get("title") or "").strip()[:60]
        at, repeat = args.get("at"), args.get("repeat", "")
        if not title or not (isinstance(at, str) and AT_RE.fullmatch(at)) or repeat not in ("", "weekly", "monthly"):
            return {"ok": False, "err": "bad_args"}
        start = datetime.fromisoformat(at)
        now = datetime.now()
        if start < now:
            return {"ok": False, "err": "in_past"}
        sent = [kind for kind, moment in self._reminder_moments(start) if moment <= now]   # already passed: skipped
        if "soon" in sent and start - now <= timedelta(hours=1):   # added less than an hour before: one reminder now
            sent.remove("soon")
        self.store.run("INSERT INTO appts (title, at, place, note, repeat, sent) VALUES (?, ?, ?, ?, ?, ?)",
                       (title, at, str(args.get("place") or "")[:60], str(args.get("note") or "")[:120], repeat, json.dumps(sent)))
        self._load_appts()

    def _appt_delete(self, args):
        if not isinstance(args.get("id"), int):
            return {"ok": False, "err": "bad_args"}
        self.store.run("DELETE FROM appts WHERE id = ?", (args["id"],))
        self.hub.clear_alert(key=f"appt_{args['id']}")
        self._load_appts()

    @staticmethod
    def _reminder_moments(start: datetime):
        yield "day_before", datetime.combine(start.date() - timedelta(days=1), datetime.min.time()).replace(hour=18)
        yield "soon", start - timedelta(hours=1)

    @staticmethod
    def _next_date(at: datetime, repeat: str) -> datetime:
        if repeat == "weekly":
            return at + timedelta(days=7)
        month = at.month % 12 + 1
        year = at.year + (at.month == 12)
        for day in (at.day, 30, 29, 28):
            try:
                return at.replace(year=year, month=month, day=day)
            except ValueError:
                continue
        return at + timedelta(days=30)

    def _check_appts(self, now: datetime):
        changed = False
        for a in self.hub.state["appointments"]["upcoming"]:
            start = datetime.fromisoformat(a["at"])
            sent = self._appts.get(a["id"], [])
            for kind, moment in self._reminder_moments(start):
                if kind not in sent and moment <= now < start and not self.hub.paused():
                    sent.append(kind)
                    self.hub.alert(f"appt_{kind}", "info", key=f"appt_{a['id']}", push=True, title=a["title"], t=a["at"][11:])
                    self.hub.say(self.hub.t(f"appt_{kind}", title=a["title"], t=a["at"][11:]))
                    self.hub.emit("_reminder", {"what": "appointment"})
                    self.store.run("UPDATE appts SET sent = ? WHERE id = ?", (json.dumps(sent), a["id"]))
                    changed = True
            if start <= now and a["repeat"]:
                self.store.run("UPDATE appts SET at = ?, sent = '[]' WHERE id = ?",
                               (self._next_date(start, a["repeat"]).strftime("%Y-%m-%dT%H:%M"), a["id"]))
                changed = True
        cutoff = (now - timedelta(days=1)).strftime("%Y-%m-%dT%H:%M")
        if self.store.one("SELECT count(*) FROM appts WHERE at < ? AND repeat = ''", (cutoff,))[0]:
            self.store.run("DELETE FROM appts WHERE at < ? AND repeat = ''", (cutoff,))
            changed = True
        if changed or any(a["at"] <= now.strftime("%Y-%m-%dT%H:%M") for a in self.hub.state["appointments"]["upcoming"]):
            self._load_appts()

    # ================= profile =================
    def _profile_set(self, args):
        p = dict(self.hub.state["profile"])
        for k, v in args.items():
            if k not in PROFILE_FIELDS or not isinstance(v, str) or len(v) > PROFILE_FIELDS[k] or any(ord(c) < 32 for c in v):
                return {"ok": False, "err": "bad_args"}
            p[k] = v.strip()
        self.hub.state["profile"] = p
        self.store.put("profile", p)
        self.hub.changed()

    # ================= behaviour log =================
    def _behavior_sample(self, now: datetime, room: str | None, motion: bool):
        day = self._care_day(now)
        if day != self._day:
            self._close_day()
            self._day = day
        bd, hhmm = self._today_bd, _clock(now)
        if self._awake(now):
            if bd["wake"] is None and not self.hub.paused():
                bd["wake"] = hhmm
            bd["active"].add(hhmm)
            if motion and room == "kitchen":
                bd["kitchen"].add(hhmm)
        elif motion and room == "bathroom" and now.timestamp() - bd["last_bath"] > NIGHT_BATH_GAP_S:
            bd["night_bath"] += 1
            bd["last_bath"] = now.timestamp()

    def _close_day(self):
        bd = self._today_bd
        if not self.hub.paused():
            self.store.run("INSERT OR REPLACE INTO behavior_days VALUES (?, ?, ?, ?, ?)",
                           (self._day, bd["wake"], bd["night_bath"], len(bd["kitchen"]), len(bd["active"])))
        self._today_bd = {"wake": None, "night_bath": 0, "kitchen": set(), "active": set(), "last_bath": 0.0}
        self._load_behavior()

    def _load_behavior(self):
        rows = self.store.all("SELECT day, wake, night_bath, kitchen, active FROM behavior_days ORDER BY day DESC LIMIT 30")
        days = [{"day": r[0], "wake": r[1], "night_bath": r[2], "kitchen": r[3], "active": r[4]} for r in reversed(rows)]
        b = self.hub.state["behavior"]
        b["days"] = days
        wakes = [_minutes(d["wake"]) for d in days[-WAKE_DAYS:] if d["wake"]]
        self.hub.state["wellbeing"]["usual_wake"] = _hhmm(statistics.median(wakes)) if len(wakes) >= 3 else None
        b["insights"] = self._insights(days)
        week = date.today().strftime("%G-W%V")
        if b["insights"] and self._insight_week != week:   # a new finding at most once a week
            self._insight_week = week
            self.store.put("insight_week", week)
            self.hub.alert("insight", "info", key="insight", push=True)
            self.hub.log("behavior", "New behaviour insight (details hidden)")
        self.hub.changed()

    @staticmethod
    def _insights(days: list[dict]) -> list[dict]:
        if len(days) < BASE_MIN_DAYS + RECENT_DAYS:
            return []
        base, recent = days[:-RECENT_DAYS], days[-RECENT_DAYS:]

        def med(key, rows):
            vals = [r[key] for r in rows if r[key] is not None]
            return statistics.median(vals) if vals else None
        out = []
        wake_b = med("wake", [{"wake": _minutes(d["wake"]) if d["wake"] else None} for d in base])
        wake_r = med("wake", [{"wake": _minutes(d["wake"]) if d["wake"] else None} for d in recent])
        if wake_b is not None and wake_r is not None and wake_r - wake_b >= 60:
            out.append({"id": "wake_later", "usual": _hhmm(wake_b), "now": _hhmm(wake_r)})
        nb_b, nb_r = med("night_bath", base), med("night_bath", recent)
        if nb_b is not None and nb_r is not None and nb_r >= max(2, nb_b * 2) and nb_r - nb_b >= 2:
            out.append({"id": "night_bath", "usual": nb_b, "now": nb_r})
        for key in ("kitchen", "active"):
            b, r = med(key, base), med(key, recent)
            if b and r is not None and r < b / 2:
                out.append({"id": f"less_{key}", "usual": b, "now": r})
        return out

    def _behavior_clear(self, args):
        self.store.run("DELETE FROM behavior_days")
        self._load_behavior()

    # ================= pets =================
    def _pets_set(self, args):
        p = self.hub.state["pets"]
        name = str(args.get("name", p["name"])).strip()[:20]
        kind = args.get("kind", p["kind"])
        if not name or kind not in PET_TASKS:
            return {"ok": False, "err": "bad_args"}
        p.update(name=name, kind=kind)
        self.store.put("pet", {"name": name, "kind": kind})
        self._pet_done.clear()
        self._pet_tasks()

    def _pets_done(self, args):
        tid = args.get("task")
        if tid not in {t["id"] for t in self.hub.state["pets"]["tasks"]}:
            return {"ok": False, "err": "bad_args"}
        self._pet_done[tid] = True
        self.hub.clear_alert(key=f"pet_{tid}")
        self._pet_tasks()

    def _pet_tasks(self, now: datetime | None = None):
        now = now or datetime.now()
        p, hhmm = self.hub.state["pets"], _clock(now)
        tasks = []
        for kind, t in PET_TASKS[p["kind"]]:
            tid = f"{kind}_{t}"
            done = self._pet_done.get(tid, False)
            late = not done and _minutes(hhmm) * 60 - _minutes(t) * 60 >= PET_LATE_S
            tasks.append({"id": tid, "kind": kind, "time": t, "done": done, "due": not done and t <= hhmm, "late": late})
            if not done and t <= hhmm and not self.hub.paused():
                level = "late" if late else "due"
                if self._pet_alerted.get(tid) != level:
                    self._pet_alerted[tid] = level
                    self.hub.alert(f"pet_{kind}", "warning" if late else "info", key=f"pet_{tid}", push=late, name=p["name"])
        p["tasks"] = tasks
        self.hub.changed()

    async def _pet_seen(self):
        res = await self.hub.command("camera.classify")
        if res.get("kind") in ("dog", "cat"):
            p = self.hub.state["pets"]
            p.update(last_seen=time.time(), room=self.hub.state["rooms"]["where"], photo=res.get("photo"),
                     seen_today=p["seen_today"] + 1)
            self.hub.changed()

    def _look_for_pet(self, m):
        s = self.hub.state
        if (s.get("camera", {}).get("available") and not s["alarm"]["armed"]
                and time.monotonic() - self._pet_look > PET_LOOK_GAP_S):
            self._pet_look = time.monotonic()
            asyncio.ensure_future(self._pet_seen())

    # ================= every second =================
    def _on_tick(self, _):
        now = datetime.now()
        self._check_wellbeing(now)
        if now.second == 0:   # once a minute
            if self._care_day(now) != self._day:
                self._close_day()
                self._day = self._care_day(now)
                self._pet_done.clear()
                self._pet_alerted.clear()
                self.hub.state["pets"]["seen_today"] = 0
            self._check_meds(now)
            self._check_appts(now)
            self._pet_tasks(now)
