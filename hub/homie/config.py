"""Runtime settings, read once from HOMIE_* environment variables."""
from __future__ import annotations

import os
import re
from dataclasses import dataclass, field
from pathlib import Path

HUB_DIR = Path(__file__).resolve().parent.parent
REPO_DIR = HUB_DIR.parent
DEV_HMAC_KEY = b"dev-key-not-secret"


@dataclass(frozen=True)
class Settings:
    serial: str = "fake"                 # "fake" (simulated Arduino) or a port such as /dev/homie-arduino
    hmac_key: bytes = DEV_HMAC_KEY
    data_dir: Path = HUB_DIR / "data"
    ui_dir: Path = REPO_DIR / "ui"
    host: str = "127.0.0.1"
    port: int = 8000
    prod: bool = False                   # final build: real Arduino, real key, no sensor simulator
    db_key: str | None = None            # 64 hex chars: SQLCipher (AES-256) database
    llm_url: str = "http://127.0.0.1:8080"
    piper: str | None = None             # command that runs Piper TTS, e.g. "piper"
    voice_dir: Path | None = None
    extra_hosts: frozenset[str] = field(default_factory=frozenset)
    supabase_url: str | None = None
    supabase_key: str | None = None      # anon (publishable) key: the hub signs in as its own user, RLS applies
    hub_email: str | None = None
    hub_password: str | None = None
    app_url: str | None = None           # phone app address, put in the join QR code

    @property
    def fake(self) -> bool:
        return self.serial == "fake"

    @property
    def cloud(self) -> bool:
        return bool(self.supabase_url and self.supabase_key and self.hub_email and self.hub_password)


def load(env: dict[str, str] | None = None) -> Settings:
    env = os.environ if env is None else env
    get = env.get
    serial = get("HOMIE_SERIAL", "fake")
    key = get("HOMIE_HMAC_KEY", "").encode() or (DEV_HMAC_KEY if serial == "fake" else b"")
    s = Settings(
        serial=serial,
        hmac_key=key,
        data_dir=Path(get("HOMIE_DATA", HUB_DIR / "data")),
        ui_dir=Path(get("HOMIE_UI", REPO_DIR / "ui")),
        host=get("HOMIE_HOST", "127.0.0.1"),
        port=int(get("HOMIE_PORT", "8000")),
        prod=get("HOMIE_PROD") == "1",
        db_key=get("HOMIE_DB_KEY") or None,
        llm_url=get("HOMIE_LLM_URL", "http://127.0.0.1:8080"),
        piper=get("HOMIE_PIPER") or None,
        voice_dir=Path(get("HOMIE_VOICE_DIR")) if get("HOMIE_VOICE_DIR") else None,
        extra_hosts=frozenset(h.strip().lower() for h in get("HOMIE_HOSTS", "").split(",") if h.strip()),
        supabase_url=(get("SUPABASE_URL") or "").rstrip("/") or None,
        supabase_key=get("SUPABASE_ANON_KEY") or None,
        hub_email=get("HOMIE_CLOUD_EMAIL") or None,
        hub_password=get("HOMIE_CLOUD_PASSWORD") or None,
        app_url=(get("HOMIE_APP_URL") or "").rstrip("/") or None,
    )
    validate(s)
    return s


def validate(s: Settings) -> None:
    if not s.hmac_key:
        raise SystemExit("HOMIE_HMAC_KEY is required with a real serial port")
    if s.prod and (s.fake or s.hmac_key == DEV_HMAC_KEY):
        raise SystemExit("HOMIE_PROD=1 needs a real HOMIE_SERIAL and a real HOMIE_HMAC_KEY")
    if s.db_key is not None and not re.fullmatch(r"[0-9a-fA-F]{64}", s.db_key):
        raise SystemExit("HOMIE_DB_KEY must be 64 hex characters")
    if s.supabase_url and not s.supabase_url.startswith("https://") and not s.supabase_url.startswith("http://127.0.0.1"):
        raise SystemExit("SUPABASE_URL must use https")
