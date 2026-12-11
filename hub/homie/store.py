"""Local database: one SQLite file (SQLCipher AES-256 when HOMIE_DB_KEY is set), settings as JSON, daily backups.

Only ? parameters, never values formatted into SQL. One connection guarded by a lock: the hub runs on one event loop,
the lock covers the few calls made from worker threads.
"""
from __future__ import annotations

import json
import os
import sqlite3
import threading
import time
from pathlib import Path
from typing import Any

BACKUP_KEEP = 7


def _connect(path: Path, key: str | None):
    if key:
        import sqlcipher3   # pip install sqlcipher3-binary
        conn = sqlcipher3.connect(str(path), check_same_thread=False, isolation_level=None)
        conn.execute(f"PRAGMA key = \"x'{key}'\"")   # key is validated as 64 hex chars in config.py
    else:
        conn = sqlite3.connect(str(path), check_same_thread=False, isolation_level=None)
    conn.execute("PRAGMA journal_mode = WAL")
    conn.execute("PRAGMA synchronous = NORMAL")
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


class Store:
    def __init__(self, data_dir: Path, key: str | None = None):
        self.dir = data_dir
        self.dir.mkdir(parents=True, exist_ok=True)
        os.chmod(self.dir, 0o700)
        self.path = self.dir / "homie.db"
        self._key = key
        self._lock = threading.RLock()
        self._conn = _connect(self.path, key)
        try:
            self._conn.execute("SELECT count(*) FROM sqlite_master").fetchone()
        except sqlite3.DatabaseError:
            raise SystemExit("Cannot open the database: wrong HOMIE_DB_KEY?") from None
        os.chmod(self.path, 0o600)
        self.schema("CREATE TABLE IF NOT EXISTS settings (name TEXT PRIMARY KEY, value TEXT NOT NULL)")

    # --- SQL ---
    def schema(self, *statements: str):
        with self._lock:
            for s in statements:
                self._conn.execute(s)

    def run(self, sql: str, params: tuple = ()) -> int:
        """INSERT / UPDATE / DELETE. Returns lastrowid."""
        with self._lock:
            return self._conn.execute(sql, params).lastrowid

    def all(self, sql: str, params: tuple = ()) -> list[tuple]:
        with self._lock:
            return self._conn.execute(sql, params).fetchall()

    def one(self, sql: str, params: tuple = ()) -> tuple | None:
        with self._lock:
            return self._conn.execute(sql, params).fetchone()

    # --- settings (small JSON documents) ---
    def get(self, name: str, default: Any = None) -> Any:
        row = self.one("SELECT value FROM settings WHERE name = ?", (name,))
        return json.loads(row[0]) if row else default

    def put(self, name: str, value: Any):
        self.run("INSERT INTO settings VALUES (?, ?) ON CONFLICT(name) DO UPDATE SET value = excluded.value",
                 (name, json.dumps(value)))

    # --- backups ---
    def backup(self) -> Path:
        """Consistent copy while the hub keeps writing (SQLite online backup), same encryption key."""
        folder = self.dir / "backups"
        folder.mkdir(mode=0o700, exist_ok=True)
        dest = folder / time.strftime("homie-%Y%m%d-%H%M%S.db")
        with self._lock:
            target = _connect(dest, self._key)
            try:
                self._conn.backup(target)
            finally:
                target.close()
        os.chmod(dest, 0o600)
        for old in sorted(folder.glob("homie-*.db"))[:-BACKUP_KEEP]:
            old.unlink(missing_ok=True)
        return dest

    def close(self):
        with self._lock:
            self._conn.close()
