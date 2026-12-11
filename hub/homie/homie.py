"""Homie, the house assistant: commands and questions in Romanian or English, typed or spoken.

Warm, calm and short on purpose: it talks to seniors and to people with disabilities.
1. Fixed phrases first (no diacritics, no guessing): lights, curtains, door, pills, status, time, SOS, sleep.
2. "When ... then ..." sentences become a proposed rule, saved only after the person confirms.
3. Anything else goes to a small local model (llama.cpp / Ollama on 127.0.0.1) with the house facts. It only talks:
   it never runs commands. Without the model Homie says what it can do.
Commands go through hub.command with the caller's source, so a phone gets the same limits as its own buttons
(a phone can never unlock the door).
"""
from __future__ import annotations

import asyncio
import hashlib
import re
import shlex
import time
import unicodedata
from datetime import datetime
from pathlib import Path

import httpx

from .hub import Hub

# Argument list, text on stdin: nothing typed by a person ever reaches a shell.
spawn = asyncio.create_subprocess_exec

HISTORY = 30
LLM_TIMEOUT_S, LLM_TOKENS = 45, 120
TTS_MAX = 400
ROOM_WORDS = {"living": ("living", "sufragerie", "salon", "living room"), "kitchen": ("bucatari", "kitchen"),
              "bedroom": ("dormitor", "bedroom"), "bathroom": ("baie", "bathroom"), "hallway": ("hol", "hallway", "entrance")}
WINDOWS = {("dimineata", "morning"): ("05:00", "11:00"), ("seara", "evening"): ("18:00", "23:30"),
           ("noaptea", "noapte", "night"): ("22:00", "06:00")}
HELLO = r"(salut(are)?|buna( ziua| dimineata| seara)?|hei|hey|hello|hi|neata|servus)"
CALL = re.compile(rf"^(({HELLO}|ok|te rog|please)\s+)*homie\b\s*")
SYSTEM = {
    "ro": ("Ești Homie, asistentul casei inteligente al unei persoane în vârstă. Răspunzi doar în română, cald și simplu, "
           "în 1-2 propoziții scurte. Folosești doar faptele despre casă primite; dacă nu scrie acolo, spui că nu știi. "
           "Nu dai sfaturi medicale, trimiți la medic. La durere în piept, cădere, miros de gaz sau alt pericol spui să "
           "apese butonul roșu SOS."),
    "en": ("You are Homie, the smart home assistant of an older person. Answer in English, warm and simple, in 1-2 short "
           "sentences. Use only the house facts you are given; if something is not there, say you do not know. "
           "No medical advice: send them to the doctor. For chest pain, a fall, a gas smell or any danger, tell them "
           "to press the red SOS button."),
}


def norm(text: str) -> str:
    t = unicodedata.normalize("NFKD", str(text)).encode("ascii", "ignore").decode().lower()
    return re.sub(r"\s+", " ", re.sub(r"[^a-z0-9: ]+", " ", t)).strip()


def strip_name(t: str) -> tuple[str, bool]:
    m = CALL.match(t)
    return (t[m.end():].strip(), True) if m else (t, False)


def find_room(t: str) -> str | None:
    if re.search(r"\b(peste tot|toate|toata casa|everywhere|all)\b", t):
        return "all"
    for room, words in ROOM_WORDS.items():
        if any(re.search(rf"\b{w}\w*", t) for w in words):
            return room
    return None


def has(t: str, pattern: str) -> bool:
    return re.search(pattern, t) is not None


def parse_actions(t: str) -> list[tuple[str, dict]]:
    """Plain commands in a normalized sentence. Unlock and disarm are never produced here."""
    out = []
    if has(t, r"\b(lumin|bec|light|lamp)"):
        on = has(t, r"\b(aprinde|porneste|turn on|switch on|on)\b")
        off = has(t, r"\b(stinge|opreste|turn off|switch off|off)\b")
        if on != off:
            out.append(("light.set", {"room": find_room(t) or "living", "on": on}))
    if has(t, r"\b(draperi|perdel|curtain)"):
        opened = has(t, r"\b(deschide|ridica|open)\b")
        room = find_room(t)
        for r in ("living", "kitchen", "bedroom") if room in (None, "all") else (room,):
            if r in ("living", "kitchen", "bedroom"):
                out.append(("device.set", {"device": "curtains", "room": r, "value": 100 if opened else 0}))
    if has(t, r"\b(usa|door)\b") and has(t, r"\b(incuie|inchide|lock)\b") and not has(t, r"\b(descuie|unlock)\b"):
        out.append(("lock.set", {"locked": True}))
    if has(t, r"\b(alarm)") and has(t, r"\b(armeaza|porneste|arm|turn on)\b") and not has(t, r"\b(dezarm|disarm)"):
        out.append(("alarm.set", {"armed": True}))
    if has(t, r"\b(tv|televizor)") and (has(t, r"\b(porneste|deschide|on)\b") or has(t, r"\b(opreste|inchide|off)\b")):
        out.append(("device.set", {"device": "tv", "value": has(t, r"\b(porneste|deschide|on)\b")}))
    return out


def parse_rule(text: str) -> dict | None:
    """ "cand e miscare seara aprinde lumina in living" -> a rule proposal (validated again by automation.py)."""
    t = norm(text)
    m = re.match(r"^(cand|daca|when|if|whenever)\b(.*)", t)
    if not m:
        return None
    body = m.group(2)
    cut = re.search(r"\b(atunci|then)\b", body)
    trig, act = (body[:cut.start()], body[cut.end():]) if cut else (body, body)
    when: dict | None = None
    if has(trig, r"\b(gaz|gas)\b"):
        when = {"type": "gas"}
    elif mt := re.search(r"\b(peste|above|over|mai mult de)\s+(\d{1,2})", trig):
        when = {"type": "humidity_above" if has(trig, r"umidit|humid") else "temp_above", "value": int(mt.group(2))}
    elif mt := re.search(r"\b(sub|below|under)\s+(\d{1,2})", trig):
        when = {"type": "temp_below", "value": int(mt.group(2))}
    elif has(trig, r"\b(suna|doorbell|rings)\b"):
        when = {"type": "doorbell"}
    elif has(trig, r"\b(descuie|unlocked|se deschide usa)\b"):
        when = {"type": "door_unlocked"}
    elif has(trig, r"\b(miscare|motion|intra cineva|someone)\b"):
        room = find_room(trig)
        when = {"type": "motion", **({"room": room} if room not in (None, "all") else {})}
    elif mt := re.search(r"\b(la|at)\s+(ora\s+)?(\d{1,2})(?::(\d\d))?\b", trig):
        h, mi = int(mt.group(3)), int(mt.group(4) or 0)
        if h < 24 and mi < 60:
            when = {"type": "time", "value": f"{h:02d}:{mi:02d}"}
    if not when:
        return None
    then = [{"cmd": c, "args": a, "label": c} for c, a in parse_actions(act)]
    if not then and has(act, r"\b(anunta|spune|spunemi|tell me|notify|alert)\b"):
        then = [{"cmd": "notify", "args": {"text": text.strip()[:120]}, "label": "notify"}]
    if not then:
        return None
    cond = {}
    for words, (frm, to) in WINDOWS.items():
        if any(has(trig, rf"\b{w}\b") for w in words):
            cond = {"from": frm, "to": to}
    return {"id": f"r{int(time.time())}", "name": text.strip()[:60], "enabled": True, "when": when, "cond": cond, "then": then}


class Homie:
    def __init__(self, hub: Hub, llm_url: str, piper: str | None, voice_dir: Path | None):
        self.hub, self.llm_url, self.piper, self.voice_dir = hub, llm_url, piper, voice_dir
        self.tts_dir = hub.store.dir / "tts"
        hub.state["homie"] = {"history": [], "busy": False, "llm": False}
        hub.handle("homie.ask", self._ask)
        hub.handle("voice.test", lambda a: hub.say(hub.t("say_test")))
        hub.handle("homie.clear", self._clear)
        hub.on("_started", lambda _: asyncio.ensure_future(self._check_llm()))

    def _t(self, code: str, **p) -> str:
        return self.hub.t(code, **p)

    async def _do(self, cmd: str, args: dict, source: str) -> bool:
        return (await self.hub.command(cmd, args, source=source)).get("ok", True) is not False

    # --- answers ---
    async def answer(self, text: str, source: str) -> str:
        s = self.hub.state
        t, _ = strip_name(norm(text))
        if not t or re.fullmatch(HELLO, t):
            return self._t("homie_hello")
        if has(t, r"\b(ajutor|sos|urgenta|help me|emergency)\b"):
            await self._do("sos.trigger", {}, source)
            return self._t("homie_sos")
        if (rule := parse_rule(text)) is not None:
            res = await self.hub.command("rule.propose", {"rule": rule}, source=source)
            return self._t("homie_rule_proposed" if res.get("ok", True) else "homie_rule_bad")
        if has(t, r"\b(somn|noapte buna|ma culc|good night|going to bed)\b"):
            await self._do("scene.run", {"id": "sleep"}, source)
            return self._t("homie_sleep")
        if has(t, r"\b(starea|stare|cum e casa|how is the house|status)\b"):
            return self._status()
        if has(t, r"\b(cat e ceasul|ce ora e|what time)\b"):
            return self._t("homie_time", t=datetime.now().strftime("%H:%M"))
        if has(t, r"\b(cine esti|cum te cheama|who are you)\b"):
            return self._t("homie_who")
        if has(t, r"\b(ce poti|ce stii|what can you)\b"):
            return self._t("homie_can")
        if has(t, r"\b(multumesc|mersi|thank)"):
            return self._t("homie_thanks")
        if has(t, r"\b(pastil|medicament|pill|medicine)") and has(t, r"\b(am luat|luat|took|taken)\b"):
            due = s["medication"]["due"]
            if not due:
                return self._t("homie_no_pills_due")
            for d in due:
                await self._do("med.taken", {"med_id": d["med_id"], "time": d["time"]}, source)
            return self._t("homie_pills_taken", names=", ".join(d["name"] for d in due))
        if has(t, r"\b(pastil|medicament|pill|medicine)"):
            return self._next_pill()
        if has(t, r"\b(programar|doctor|medic|appointment)"):
            up = s["appointments"]["upcoming"]
            return self._t("homie_next_appt", title=up[0]["title"], at=up[0]["at"].replace("T", " ")) if up else self._t("homie_no_appt")
        if has(t, r"\b(gaz|gas|miros|smell)"):
            g = s["gas"]
            return self._t("homie_gas_yes" if g["alarm"] else "homie_gas_no" if g["level"] is not None else "homie_no_reading")
        if has(t, r"\b(temperatur|grade|cald|frig|hot|cold|warm)"):
            c = s["climate"]
            return self._t("homie_temp", t=f"{c['temp_c']:.1f}") if c["temp_c"] is not None else self._t("homie_no_reading")
        if has(t, r"\b(usa|door)\b") and has(t, r"\b(descuie|deschide|unlock|open)\b"):
            if source.startswith("phone"):
                return self._t("homie_no_remote_unlock")
            await self._do("lock.set", {"locked": False}, source)
            return self._t("homie_unlocked")
        if actions := parse_actions(t):
            ok = [await self._do(c, a, source) for c, a in actions]
            return self._t("homie_done" if all(ok) else "homie_failed")
        return await self._llm(text) or self._t("homie_not_understood")

    def _status(self) -> str:
        s = self.hub.state
        parts = []
        if s["climate"]["temp_c"] is not None:
            parts.append(self._t("homie_st_temp", t=f"{s['climate']['temp_c']:.0f}"))
        parts.append(self._t("homie_st_locked" if s["door"]["locked"] else "homie_st_unlocked"))
        due = [d["name"] for d in s["medication"]["due"]]
        parts.append(self._t("homie_st_pills", names=", ".join(due)) if due else self._t("homie_st_no_pills"))
        if s["emergency"]["active"]:
            parts.append(self._t("homie_st_emergency"))
        return self._t("homie_status", parts=", ".join(parts))

    def _next_pill(self) -> str:
        today = self.hub.state["medication"]["today"]
        left = [d for d in today if d["status"] in ("due", "upcoming")]
        if not today:
            return self._t("homie_no_pills_today")
        if not left:
            return self._t("homie_all_pills")
        d = left[0]
        return self._t("homie_pill_now" if d["status"] == "due" else "homie_pill_next", name=d["name"], t=d["time"])

    # --- local model ---
    def _facts(self) -> str:
        s = self.hub.state
        c, g, d = s["climate"], s["gas"], s["door"]
        lines = [f"time: {datetime.now():%A %H:%M}", f"temperature: {c['temp_c']} C, humidity {c['humidity']} %",
                 f"gas: {'ALARM' if g['alarm'] else 'normal'}", f"door: {'locked' if d['locked'] else 'unlocked'}",
                 f"alarm: {'armed' if s['alarm']['armed'] else 'off'}",
                 "lights on: " + (", ".join(r for r, v in s["devices"]["lights"].items() if v["on"]) or "none"),
                 "medication today: " + "; ".join(f"{x['name']} {x['time']} {x['status']}" for x in s["medication"]["today"]),
                 "appointments: " + "; ".join(f"{a['title']} {a['at']}" for a in s["appointments"]["upcoming"][:3])]
        return "\n".join(lines)

    async def _check_llm(self):
        try:
            async with httpx.AsyncClient(timeout=3) as cl:
                ok = (await cl.get(f"{self.llm_url}/v1/models")).status_code == 200
        except httpx.HTTPError:
            ok = False
        self.hub.state["homie"]["llm"] = ok
        self.hub.changed()

    async def _llm(self, question: str) -> str | None:
        if not self.hub.state["homie"]["llm"]:
            return None
        lang = self.hub.state["lang"]
        body = {"model": "local", "stream": False, "max_tokens": LLM_TOKENS, "temperature": 0.3,
                "chat_template_kwargs": {"enable_thinking": False},
                "messages": [{"role": "system", "content": SYSTEM.get(lang, SYSTEM["en"])},
                             {"role": "user", "content": f"House now:\n{self._facts()}\n\nQuestion: {question}"}]}
        try:
            async with httpx.AsyncClient(timeout=LLM_TIMEOUT_S) as cl:
                r = await cl.post(f"{self.llm_url}/v1/chat/completions", json=body)
                r.raise_for_status()
                out = ((r.json().get("choices") or [{}])[0].get("message") or {}).get("content", "")
        except (httpx.HTTPError, ValueError):
            return None
        out = re.sub(r"<think>.*?</think>", "", out, flags=re.S).strip()
        return out[:500] or None

    # --- commands ---
    async def _ask(self, args):
        text, quick = args.get("text"), args.get("quick")
        phrases = {"sleep": "noapte buna", "status": "starea casei", "help": "ajutor"}
        if quick is not None:
            if quick not in phrases:
                return {"ok": False, "err": "bad_args"}
            text = phrases[quick]
        if not isinstance(text, str) or not 0 < len(text) <= 300:
            return {"ok": False, "err": "bad_args"}
        source = self.hub.source()
        h = self.hub.state["homie"]
        h["busy"] = True
        self.hub.changed()
        try:
            reply = await self.answer(text, source)
        finally:
            h["busy"] = False
        h["history"] = (h["history"] + [{"ts": time.time(), "q": text, "reply": reply,
                                         "from": "phone" if source.startswith("phone") else "screen"}])[-HISTORY:]
        if not source.startswith("phone"):   # an answer for the phone is not spoken in the house
            self.hub.say(reply)
        self.hub.changed()
        return {"ok": True, "reply": reply}

    def _clear(self, args):
        self.hub.state["homie"]["history"] = []
        self.hub.changed()

    # --- voice (Piper) ---
    async def tts(self, line: str) -> Path | None:
        """WAV in the Piper voice, cached by text. None without Piper: the screen uses the browser voice."""
        if not (self.piper and self.voice_dir) or not isinstance(line, str) or not 0 < len(line) <= TTS_MAX:
            return None
        model = next(self.voice_dir.glob("*.onnx"), None)
        if not model:
            return None
        self.tts_dir.mkdir(mode=0o700, exist_ok=True)
        out = self.tts_dir / (hashlib.sha256(f"{model.name}:{line}".encode()).hexdigest()[:24] + ".wav")
        if out.is_file():
            return out
        proc = await spawn(*shlex.split(self.piper), "--model", str(model), "--output_file", str(out),
                           stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.DEVNULL, stderr=asyncio.subprocess.DEVNULL)
        try:
            await asyncio.wait_for(proc.communicate(line.encode()), 30)
        except asyncio.TimeoutError:
            proc.kill()
            return None
        for old in sorted(self.tts_dir.glob("*.wav"), key=lambda p: p.stat().st_mtime)[:-200]:
            old.unlink(missing_ok=True)
        return out if out.is_file() else None
