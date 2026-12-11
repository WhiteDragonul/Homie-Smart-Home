"""House account on the touchscreen: email + password, a door card and a reset card (RFID).

Setup (touchscreen only, once): email, password twice, name -> recovery code (shown once) -> door card -> reset card.
Login: at most MAX_FAILS failed tries per hour per client and per email, stored, so a restart does not clear them.
Password reset: touchscreen only, with the reset card. Lost reset card: the recovery code enrolls a new one.
The reset card never opens the door; tapped at the door it raises the intruder alarm.

Stored: scrypt hashes of the password and recovery code, sha256 of session tokens. Nothing in clear.
Password-bearing calls are HTTP endpoints (web.py), never hub commands, because commands go to the audit log.
Card numbers never leave this module whole: screens see mask(uid) only.
"""
from __future__ import annotations

import asyncio
import hashlib
import hmac
import os
import re
import secrets
import time

from .hub import Hub

ENROLL_S = 30
RESET_S = 120
SESSION_S = 30 * 86400        # log in again after 30 days, however much the session is used
SESSION_IDLE_S = 7 * 86400    # unused for 7 days: ends
SESSION_RENEW_S = 86400       # sliding renewal, at most one write per day
MAX_FAILS, FAIL_WINDOW_S = 5, 3600
PW_MIN, PW_MAX = 10, 128
SCRYPT_N = 17                 # 2^17: ~0.8 s and 128 MB on a Pi 4, once per login
SCRYPT = dict(r=8, p=1, maxmem=256 * 1024 * 1024, dklen=32)
EMAIL_RE = re.compile(r"[^@\s]{1,64}@[^@\s]+\.[^@\s]{2,}")
CODE_ABC = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"   # no 0/O, 1/I: easy to copy by hand

COMMON = set("""
password passwort passw0rd parola parolamea parolanoua qwerty qwertz azerty asdf asdfgh zxcvbn admin administrator
root guest user login test testing letmein welcome hello salut salutare buna bunaziua iloveyou teiubesc love iubire
iubita iubitul dragoste secret master dragon monkey shadow sunshine princess superman batman football fotbal soccer
computer internet google facebook samsung apple iphone android windows linux raspberry raspberrypi arduino smarthome homie
casa casamea acasa home house homie forlink mama tata mami tati bunica bunicul familia familie copii romania
bucuresti cluj iasi timisoara brasov constanta craiova steaua dinamo rapid fcsb ana maria ion ioana andrei alexandru
alex elena mihai gheorghe vasile nicolae florin cristina daniel gabriel doamne noroc soare floare primavara vara toamna
iarna ianuarie februarie martie aprilie iunie iulie august septembrie octombrie noiembrie decembrie luni marti
miercuri joi vineri sambata duminica pisica catel catelus abc abcd abcde abcdef qwe qwer
""".split())
_LEET = str.maketrans("0134578@$!", "oieastbasi")
_RUNS = ("abcdefghijklmnopqrstuvwxyz", "qwertyuiopasdfghjklzxcvbnm", "azertyuiopqsdfghjklmwxcvbn", "qwertzuiopasdfghjklyxcvbnm")


def mask(uid: str) -> str:
    return "••••" + str(uid)[-4:].upper()


# --- hashing: 1 byte log2(N) + 16 bytes salt + 32 bytes key ---
def _kdf(secret: str, salt: bytes, n: int = SCRYPT_N) -> bytes:
    return hashlib.scrypt(secret.encode(), salt=salt, n=2 ** n, **SCRYPT)


def hash_secret(secret: str) -> bytes:
    salt = os.urandom(16)
    return bytes([SCRYPT_N]) + salt + _kdf(secret, salt)


def check_secret(secret: str, blob: bytes | None) -> bool:
    if not blob or len(blob) != 49 or not 14 <= blob[0] <= 20:
        _kdf(secret, b"\0" * 16)   # same time as a real check: no account probing by timing
        return False
    return hmac.compare_digest(_kdf(secret, blob[1:17], blob[0]), blob[17:])


def _token_hash(token: str) -> bytes:
    return hashlib.sha256(token.encode()).digest()


def norm_email(e) -> str:
    return e.strip().lower() if isinstance(e, str) else ""


def _new_code() -> str:
    raw = "".join(secrets.choice(CODE_ABC) for _ in range(16))
    return "-".join(raw[i:i + 4] for i in range(0, 16, 4))


def _norm_code(code) -> str:
    return re.sub(r"[\s-]", "", code).upper()[:32] if isinstance(code, str) else ""


def too_common(pw: str, email: str = "", name: str = "") -> bool:
    """Letters of the password (digits/symbols around them removed, leetspeak undone) are a common word or a run."""
    core = re.sub(r"^[\W\d_]+|[\W\d_]+$", "", pw.lower()).translate(_LEET)
    letters = re.sub(r"[^a-z]", "", core)
    mine = {re.sub(r"[^a-z]", "", email.split("@")[0].lower()), re.sub(r"[^a-z]", "", (name or "").lower())} - {""}
    return (len(set(letters)) < 3 or letters in COMMON or letters in mine
            or any(letters in run or letters in run[::-1] for run in _RUNS))


def password_problem(pw, pw2, email: str = "", name: str = "") -> str | None:
    """Same rules the screen shows while typing: 10+ characters, an uppercase letter, a digit, a symbol, not common."""
    if not isinstance(pw, str) or pw != pw2:
        return "pw_mismatch"
    if len(pw) < PW_MIN:
        return "pw_short"
    if len(pw) > PW_MAX:
        return "pw_long"
    if not any(c.isupper() for c in pw):
        return "pw_upper"
    if not any(c.isdigit() for c in pw):
        return "pw_digit"
    if all(c.isalnum() for c in pw):
        return "pw_symbol"
    if pw.strip().lower() == email or len(set(pw)) < 4 or too_common(pw, email, name):
        return "pw_common"
    return None


class User:
    __slots__ = ("id", "email", "name")

    def __init__(self, id: int, email: str, name: str):
        self.id, self.email, self.name = id, email, name


class Auth:
    def __init__(self, hub: Hub):
        self.hub, self.store = hub, hub.store
        self.lock = asyncio.Lock()
        self._enroll: tuple[str, float] | None = None
        self._reset: dict | None = None
        self.last_card = {"seq": 0, "role": None, "err": None}   # result of the last enrolment tap
        self.store.schema(
            "CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, email TEXT UNIQUE, name TEXT, pw BLOB, rc BLOB, created REAL)",
            "CREATE TABLE IF NOT EXISTS auth_cards (uid TEXT PRIMARY KEY, role TEXT NOT NULL, ts REAL)",
            "CREATE TABLE IF NOT EXISTS auth_sessions (token BLOB PRIMARY KEY, user_id INTEGER, created REAL, expires REAL, ip TEXT)",
            "CREATE TABLE IF NOT EXISTS auth_fails (key TEXT, ts REAL)",
            "CREATE INDEX IF NOT EXISTS auth_fails_key ON auth_fails (key, ts)",
        )
        hub.state["auth"] = {}
        self._publish()
        hub.handle("auth.card_add", self._cmd_card_add)
        hub.handle("auth.card_cancel", self._cmd_card_cancel)
        hub.handle("auth.card_remove", self._cmd_card_remove)
        hub.on("rfid", self._on_rfid)
        hub.on("_tick", self._on_tick)
        hub.on("_started", lambda _: asyncio.ensure_future(self._sync_cards()))

    # --- queries ---
    def _user_row(self):
        return self.store.one("SELECT id, email, name, pw, rc FROM users LIMIT 1")

    def cards(self, role: str) -> list[str]:
        return [r[0] for r in self.store.all("SELECT uid FROM auth_cards WHERE role = ? ORDER BY ts", (role,))]

    def configured(self) -> bool:
        return self._user_row() is not None

    def has_door_card(self) -> bool:
        return bool(self.cards("door"))

    def resolve_card(self, masked: str, role: str = "door") -> str | None:
        """A screen only knows ••••C3D4: find the one card it means, never a reset card."""
        found = [u for u in self.cards(role) if mask(u) == masked]
        return found[0] if len(found) == 1 else None

    def is_reset_card(self, uid: str) -> bool:
        return uid in self.cards("reset")

    # --- rate limit: failed tries per key in a sliding hour ---
    def locked_for(self, keys: list[str]) -> int:
        now, worst = time.time(), 0
        for k in keys:
            rows = [r[0] for r in self.store.all("SELECT ts FROM auth_fails WHERE key = ? AND ts > ? ORDER BY ts",
                                                 (k, now - FAIL_WINDOW_S))]
            if len(rows) >= MAX_FAILS:
                worst = max(worst, int(rows[-MAX_FAILS] + FAIL_WINDOW_S - now) + 1)
        return worst

    def _fail(self, keys: list[str], what: str):
        now = time.time()
        for k in keys:
            self.store.run("INSERT INTO auth_fails VALUES (?, ?)", (k, now))
        self.store.run("DELETE FROM auth_fails WHERE ts < ?", (now - FAIL_WINDOW_S,))
        self.hub.log("auth", f"Failed {what}", ok=False)
        n = max(self.store.one("SELECT count(*) FROM auth_fails WHERE key = ?", (k,))[0] for k in keys)
        self.hub.emit("_auth_fail", {"what": what, "fails": n, "locked": n >= MAX_FAILS})

    def _clear_fails(self, keys: list[str]):
        for k in keys:
            self.store.run("DELETE FROM auth_fails WHERE key = ?", (k,))

    @staticmethod
    def _keys(ip: str, email: str | None = None) -> list[str]:
        return [f"ip:{ip}"] + ([f"email:{email}"] if email else [])

    # --- sessions ---
    def new_session(self, user_id: int, ip: str) -> str:
        token, now = secrets.token_urlsafe(32), time.time()
        self.store.run("DELETE FROM auth_sessions WHERE expires < ?", (now,))
        self.store.run("INSERT INTO auth_sessions VALUES (?, ?, ?, ?, ?)", (_token_hash(token), user_id, now, now + SESSION_IDLE_S, ip))
        return token

    def session_user(self, token) -> User | None:
        if not isinstance(token, str) or not token:
            return None
        now, h = time.time(), _token_hash(token)
        row = self.store.one("SELECT u.id, u.email, u.name, s.created, s.expires FROM auth_sessions s JOIN users u ON u.id = s.user_id "
                             "WHERE s.token = ? AND s.expires > ? AND s.created > ?", (h, now, now - SESSION_S))
        if not row:
            return None
        if row[4] < now + SESSION_IDLE_S - SESSION_RENEW_S:
            self.store.run("UPDATE auth_sessions SET expires = ? WHERE token = ?", (min(now + SESSION_IDLE_S, row[3] + SESSION_S), h))
        return User(row[0], row[1], row[2])

    def logout(self, token):
        if isinstance(token, str):
            self.store.run("DELETE FROM auth_sessions WHERE token = ?", (_token_hash(token),))

    # --- account ---
    async def register(self, email, pw, pw2, name, ip: str) -> dict:
        async with self.lock:
            if self.configured():
                return {"ok": False, "err": "already_setup"}
            email = norm_email(email)
            if len(email) > 254 or not EMAIL_RE.fullmatch(email):
                return {"ok": False, "err": "bad_email"}
            name = name.strip() if isinstance(name, str) else ""
            if not name or len(name) > 40 or any(ord(c) < 32 for c in name):
                return {"ok": False, "err": "bad_name"}
            if err := password_problem(pw, pw2, email, name):
                return {"ok": False, "err": err}
            code = _new_code()
            pw_h, rc_h = await asyncio.to_thread(hash_secret, pw), await asyncio.to_thread(hash_secret, _norm_code(code))
            for uid in self.cards("door"):   # a new account starts with no cards: old ones stop opening the door
                await self.hub.command("rfid.allow", {"uid": uid, "allow": False})
            self.store.run("DELETE FROM auth_cards")
            uid = self.store.run("INSERT INTO users (email, name, pw, rc, created) VALUES (?, ?, ?, ?, ?)",
                                 (email, name, pw_h, rc_h, time.time()))
            self.hub.log("auth", "Account created")
            self._publish()
            return {"ok": True, "token": self.new_session(uid, ip), "recovery_code": code}

    async def login(self, email, pw, ip: str) -> dict:
        async with self.lock:   # one check at a time: parallel requests cannot slip past the limit
            email = norm_email(email)
            keys = self._keys(ip, email)
            if wait := self.locked_for(keys):
                return {"ok": False, "err": "locked", "retry_s": wait}
            u = self._user_row()
            good = isinstance(pw, str) and len(pw) <= PW_MAX and \
                await asyncio.to_thread(check_secret, pw, u[3] if u and u[1] == email else None)
            if not good:
                self._fail(keys, "login")
                return {"ok": False, "err": "bad_login"}
            self._clear_fails([f"email:{email}"])
            self.hub.clear_alert(key="ids_login")
            self.hub.log("auth", f"Login from {ip}")
            return {"ok": True, "token": self.new_session(u[0], ip)}

    async def check_password(self, user: User, pw) -> dict | None:
        """Password again for a sensitive change. None = ok. Own counter, so mistakes here never lock the login."""
        async with self.lock:
            keys = [f"confirm:{user.email}"]
            if wait := self.locked_for(keys):
                return {"ok": False, "err": "locked", "retry_s": wait}
            if not isinstance(pw, str) or not pw:
                return {"ok": False, "err": "bad_password"}
            u = self._user_row()
            if not (len(pw) <= PW_MAX and await asyncio.to_thread(check_secret, pw, u[3])):
                self._fail(keys, "password check")
                return {"ok": False, "err": "bad_password"}
            return None

    async def change_password(self, user: User, old, pw, pw2, token: str) -> dict:
        if err := await self.check_password(user, old):
            return err
        if bad := password_problem(pw, pw2, user.email, user.name):
            return {"ok": False, "err": bad}
        self.store.run("UPDATE users SET pw = ? WHERE id = ?", (await asyncio.to_thread(hash_secret, pw), user.id))
        self.store.run("DELETE FROM auth_sessions WHERE token != ?", (_token_hash(token),))   # sign out every other device
        self.hub.log("auth", "Password changed")
        return {"ok": True}

    async def new_recovery_code(self, user: User, pw) -> dict:
        if err := await self.check_password(user, pw):
            return err
        code = _new_code()
        self.store.run("UPDATE users SET rc = ? WHERE id = ?", (await asyncio.to_thread(hash_secret, _norm_code(code)), user.id))
        self.hub.log("auth", "New recovery code")
        return {"ok": True, "recovery_code": code}

    def arm_enroll(self, role: str) -> dict:
        if role not in ("door", "reset"):
            return {"ok": False, "err": "bad_args"}
        if self._reset_open():
            return {"ok": False, "err": "busy"}
        self._enroll = (role, time.monotonic() + ENROLL_S)
        self._publish()
        return {"ok": True}

    # --- password reset (touchscreen only) ---
    def _reset_open(self) -> bool:
        r = self._reset
        return bool(r and r["state"] in ("wait", "ok") and r["deadline"] > time.monotonic())

    async def reset_start(self, ip: str, email=None, code=None) -> dict:
        """No code: with the reset card. Email + recovery code: the card was lost, a new one is enrolled."""
        async with self.lock:
            u = self._user_row()
            if not u:
                return {"ok": False, "err": "no_account"}
            mode = "recover" if isinstance(code, str) else "reset"
            keys = self._keys(ip, u[1]) if mode == "recover" else ["card"]   # a login lockout never blocks the card
            if wait := self.locked_for(keys):
                return {"ok": False, "err": "locked", "retry_s": wait}
            if self._reset_open():
                return {"ok": False, "err": "busy"}
            if mode == "reset" and not self.cards("reset"):
                return {"ok": False, "err": "no_reset_card"}
            if mode == "recover" and not (norm_email(email) == u[1] and await asyncio.to_thread(check_secret, _norm_code(code), u[4])):
                self._fail(keys, "recovery code")
                return {"ok": False, "err": "bad_code"}
            self._enroll = None
            self._reset = {"id": secrets.token_urlsafe(24), "mode": mode, "deadline": time.monotonic() + ENROLL_S,
                           "state": "wait", "uid": None, "keys": keys}
            self.hub.log("auth", f"Password reset started ({mode})")
            self._publish()
            return {"ok": True, "reset_id": self._reset["id"], "wait_s": ENROLL_S}

    def _ticket(self, rid) -> dict | None:
        r = self._reset
        if not (r and isinstance(rid, str) and hmac.compare_digest(rid.encode(), r["id"].encode())):
            return None
        if r["deadline"] < time.monotonic() and r["state"] != "failed":
            r["state"] = "expired"
        return r

    def reset_status(self, rid) -> dict:
        r = self._ticket(rid)
        return {"ok": True, "state": r["state"] if r else "expired",
                "left_s": max(0, int(r["deadline"] - time.monotonic())) if r else 0}

    async def reset_finish(self, rid, pw, pw2, ip: str) -> dict:
        async with self.lock:
            r = self._ticket(rid)
            if not r or r["state"] != "ok":
                return {"ok": False, "err": "card_needed"}
            u = self._user_row()
            if bad := password_problem(pw, pw2, u[1], u[2]):
                return {"ok": False, "err": bad}
            out = {"ok": True}
            self.store.run("UPDATE users SET pw = ? WHERE id = ?", (await asyncio.to_thread(hash_secret, pw), u[0]))
            if r["mode"] == "recover":   # the lost card and the used code stop working
                self.store.run("DELETE FROM auth_cards WHERE role = 'reset'")
                self.store.run("INSERT OR REPLACE INTO auth_cards VALUES (?, 'reset', ?)", (r["uid"], time.time()))
                code = _new_code()
                self.store.run("UPDATE users SET rc = ? WHERE id = ?", (await asyncio.to_thread(hash_secret, _norm_code(code)), u[0]))
                out["recovery_code"] = code
            self.store.run("DELETE FROM auth_sessions")
            self._clear_fails(r["keys"] + self._keys(ip, u[1]))
            self.hub.clear_alert(key="ids_login")
            self._reset = None
            self.hub.log("auth", f"Password reset done ({r['mode']})")
            self._publish()
            out["token"] = self.new_session(u[0], ip)
            return out

    # --- state shown on the screens ---
    def _publish(self):
        u = self._user_row()
        resets = self.cards("reset") if u else []
        doors = self.cards("door") if u else []
        self.hub.state["auth"] = {
            "configured": u is not None, "name": u[2] if u else None, "email": u[1] if u else None,
            "cards": [{"uid": mask(c), "role": "door"} for c in doors], "reset_card": bool(resets),
            "complete": bool(u and doors and resets),
            "enroll": {"role": self._enroll[0], "left_s": max(0, int(self._enroll[1] - time.monotonic()))} if self._enroll else None,
        }
        self.hub.changed()

    def status(self, user: User | None) -> dict:
        a = self.hub.state["auth"]
        out = {"account": a["configured"], "complete": a["complete"], "logged_in": user is not None}
        if user:
            out.update(name=user.name, email=user.email, door_cards=len(a["cards"]), reset_card=a["reset_card"],
                       enroll=a["enroll"], last_card=dict(self.last_card))
        return out

    # --- commands and card taps ---
    def _cmd_card_add(self, args):   # the first door card only (setup); later ones need the password (web.py)
        if args.get("role") != "door":
            return {"ok": False, "err": "bad_args"}
        if self.has_door_card():
            return {"ok": False, "err": "password_needed"}
        return self.arm_enroll("door")

    def _cmd_card_cancel(self, args):
        self._enroll = None
        self._publish()

    async def _cmd_card_remove(self, args):
        uid = self.resolve_card(args.get("card"))
        if not uid:
            return {"ok": False, "err": "not_found"}
        if len(self.cards("door")) == 1:
            return {"ok": False, "err": "last_card"}
        res = await self.hub.command("rfid.allow", {"uid": uid, "allow": False})
        if not res.get("ok"):
            return res   # the board still opens for it: keep it listed
        self.store.run("DELETE FROM auth_cards WHERE uid = ?", (uid,))
        self.hub.emit("_card_removed", {"card": mask(uid)})
        self.hub.log("auth", f"Card removed {mask(uid)}")
        self._publish()

    def _enrolled(self, role: str, err: str | None = None, retry: bool = False):
        if retry:   # wrong card for this step: say why and keep reading
            self._enroll = (role, time.monotonic() + ENROLL_S)
        self.last_card.update(seq=self.last_card["seq"] + 1, role=role, err=err)
        if err:
            self.hub.alert(f"card_{err}", "warning", key="card_add")
        self._publish()

    async def _enroll_card(self, uid: str, role: str):
        if role == "door" and uid in self.cards("reset"):
            return self._enrolled(role, "same_card", retry=True)
        if role == "reset" and uid in self.cards("door") and len(self.cards("door")) < 2:
            return self._enrolled(role, "last_door_card", retry=True)
        res = await self.hub.command("rfid.allow", {"uid": uid, "allow": role == "door"})
        if not res.get("ok"):
            return self._enrolled(role, "arduino")
        if role == "reset":   # one reset card; it never opens the door
            self.store.run("DELETE FROM auth_cards WHERE role = 'reset' OR uid = ?", (uid,))
        self.store.run("INSERT OR REPLACE INTO auth_cards VALUES (?, ?, ?)", (uid, role, time.time()))
        self.hub.clear_alert(key="card_add")
        self.hub.log("auth", f"Card added ({role})")
        self._enrolled(role)

    def _on_rfid(self, m: dict):
        uid = m.get("uid")
        if not isinstance(uid, str):
            return
        now = time.monotonic()
        r = self._reset
        if r and r["state"] == "wait" and now < r["deadline"]:
            m["handled"] = True   # not a visitor: the intercom stays quiet
            ok = uid in self.cards("reset") if r["mode"] == "reset" else uid not in self.cards("door")
            r.update(state="ok" if ok else "failed", uid=uid if ok else None)
            if ok:
                r["deadline"] = now + RESET_S
            else:
                self._fail(r["keys"], "reset card")
        elif self._enroll and now < self._enroll[1]:
            role, self._enroll = self._enroll[0], None
            m["handled"] = True
            asyncio.ensure_future(self._enroll_card(uid, role))
        elif uid in self.cards("reset"):
            # The reset card only belongs on the "forgot password" screen. At the door it means someone is trying it.
            m["handled"] = True
            if not (r and r["deadline"] > now):
                self.hub.log("auth", "Reset card tapped at the door", ok=False)
                asyncio.ensure_future(self.hub.command("alarm.intruder", {"why": "reset_card"}))
            if m.get("granted"):   # the board still had it: take it off
                asyncio.ensure_future(self.hub.command("rfid.allow", {"uid": uid, "allow": False}))
        self._publish()

    def _on_tick(self, _):
        if self._enroll:
            if time.monotonic() >= self._enroll[1]:
                self._enroll = None
            self._publish()

    async def _sync_cards(self):
        """The board's whitelist must match this list (e.g. after a firmware reflash)."""
        for uid in self.cards("door"):
            await self.hub.command("rfid.allow", {"uid": uid, "allow": True})
        for uid in self.cards("reset"):
            await self.hub.command("rfid.allow", {"uid": uid, "allow": False})
