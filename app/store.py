"""LifeQuest v2 storage: one append-only event log in SQLite (design section 7, approach A).

`entries` is the source of truth. Rows are only ever inserted, or voided once (undo).
The database itself enforces that with triggers, so no code path can rewrite history.
Levels, decay, drain and bonuses are derived by replaying entries through the rules;
`snapshots` and `bonuses` are caches that are wiped whenever entries change.
"""
from __future__ import annotations

import json
import os
import re
import sqlite3
from contextlib import contextmanager
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Iterator, Optional
from zoneinfo import ZoneInfo

# Stat keys from the v2 design (section 2). `drifting` is the Demonic path.
STATS = {
    "looks", "strength", "endurance",                 # Body (measured)
    "books", "learning", "decisions",                 # Mind
    "meditation", "breathwork", "nature_walks",       # Soul
    "business", "outreach", "deals",                  # Money
    "family", "sex", "love_life",                     # Relationships
    "joy",                                            # Joy
    "consistency",                                    # Consistency
    "drifting",                                       # Demonic path
}
ENTRY_TYPES = {"log", "measure", "step", "checkin", "decision_good", "decision_bad", "drift", "quest", "baseline"}
SOURCES = {"app", "api"}
# Types where `amount` is required (others default to 1).
AMOUNT_REQUIRED = {"log", "measure", "step", "baseline"}

KEY_RE = re.compile(r"^[a-z][a-z0-9_]{0,63}$")

# Each migration moves the schema from version i to i+1. Never edit a released one; append.
MIGRATIONS = [
    """
    CREATE TABLE entries (
      id          INTEGER PRIMARY KEY,
      created_at  TEXT NOT NULL,                 -- UTC ISO-8601, when it was recorded
      occurred_on TEXT NOT NULL,                 -- local date YYYY-MM-DD it counts for
      stat        TEXT NOT NULL,
      type        TEXT NOT NULL,
      metric      TEXT,
      amount      REAL NOT NULL DEFAULT 1,
      note        TEXT NOT NULL DEFAULT '',
      source      TEXT NOT NULL DEFAULT 'app',
      voided_at   TEXT
    );
    CREATE INDEX idx_entries_replay ON entries(occurred_on, created_at, id);
    CREATE INDEX idx_entries_stat ON entries(stat, occurred_on);

    -- Append-only: only allow setting voided_at once, nothing else; never delete.
    CREATE TRIGGER entries_no_update BEFORE UPDATE ON entries
    WHEN OLD.voided_at IS NOT NULL OR NEW.voided_at IS NULL
      OR NEW.id IS NOT OLD.id OR NEW.created_at IS NOT OLD.created_at
      OR NEW.occurred_on IS NOT OLD.occurred_on OR NEW.stat IS NOT OLD.stat
      OR NEW.type IS NOT OLD.type OR NEW.metric IS NOT OLD.metric
      OR NEW.amount IS NOT OLD.amount OR NEW.note IS NOT OLD.note OR NEW.source IS NOT OLD.source
    BEGIN SELECT RAISE(ABORT, 'entries are append-only; only voiding is allowed'); END;
    CREATE TRIGGER entries_no_delete BEFORE DELETE ON entries
    BEGIN SELECT RAISE(ABORT, 'entries are append-only; void instead of deleting'); END;

    CREATE TABLE metrics (
      key            TEXT PRIMARY KEY,
      stat           TEXT NOT NULL,
      name           TEXT NOT NULL,
      unit           TEXT NOT NULL DEFAULT '',
      level0_value   REAL,                       -- NULL for level-step metrics such as face
      level100_value REAL,
      weight         REAL NOT NULL DEFAULT 1
    );
    CREATE TABLE milestones (
      key         TEXT PRIMARY KEY,
      stat        TEXT NOT NULL,
      title       TEXT NOT NULL,
      condition   TEXT NOT NULL,                 -- JSON, e.g. {"metric":"bench_1rm","target":100}
      achieved_at TEXT                           -- derived by replay, cached here
    );
    CREATE TABLE quests (
      key        TEXT PRIMARY KEY,
      stat       TEXT NOT NULL,
      title      TEXT NOT NULL,
      recurrence TEXT NOT NULL DEFAULT 'once' CHECK (recurrence IN ('once','daily','weekly')),
      effect     TEXT NOT NULL DEFAULT '{}',     -- JSON, e.g. {"metric":"face","levels":1}
      active     INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE settings (
      key   TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
    -- Caches, rebuildable from entries + rules at any time.
    CREATE TABLE snapshots (
      day   TEXT NOT NULL,
      stat  TEXT NOT NULL,
      xp    REAL NOT NULL,
      level REAL NOT NULL,
      PRIMARY KEY (day, stat)
    );
    CREATE TABLE bonuses (
      week_start     TEXT PRIMARY KEY,           -- Monday, local date
      earned_xp      REAL NOT NULL,
      areas_improved TEXT NOT NULL,              -- JSON list
      bonus_xp       REAL NOT NULL,
      split          TEXT NOT NULL               -- JSON {stat: xp}
    );
    """,
]
SCHEMA_VERSION = len(MIGRATIONS)
CONFIG_TABLES = ["metrics", "milestones", "quests", "settings"]
CACHE_TABLES = ["snapshots", "bonuses"]


class StoreError(ValueError):
    """Bad input or a forbidden operation. The message is safe to show the user."""


def utcnow() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


class Store:
    def __init__(self, path: str | os.PathLike, tz: str = "Europe/Madrid"):
        self.path = Path(path)
        self.tz = ZoneInfo(tz)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with self.connect() as c:
            c.execute("PRAGMA journal_mode = WAL")
            self._migrate(c)

    # ------------------------------------------------------------ connection
    @contextmanager
    def connect(self) -> Iterator[sqlite3.Connection]:
        c = sqlite3.connect(self.path, timeout=10, isolation_level=None)
        c.row_factory = sqlite3.Row
        c.execute("PRAGMA foreign_keys = ON")
        c.execute("PRAGMA busy_timeout = 10000")
        c.execute("PRAGMA synchronous = NORMAL")
        try:
            yield c
        finally:
            c.close()

    @contextmanager
    def tx(self) -> Iterator[sqlite3.Connection]:
        with self.connect() as c:
            c.execute("BEGIN IMMEDIATE")
            try:
                yield c
                c.execute("COMMIT")
            except BaseException:
                c.execute("ROLLBACK")
                raise

    def _migrate(self, c: sqlite3.Connection) -> None:
        version = c.execute("PRAGMA user_version").fetchone()[0]
        if version > SCHEMA_VERSION:
            raise RuntimeError(f"Database schema v{version} is newer than this app (v{SCHEMA_VERSION}).")
        for i in range(version, SCHEMA_VERSION):
            # executescript runs the whole migration and the version bump as one transaction.
            try:
                c.executescript(f"BEGIN IMMEDIATE;\n{MIGRATIONS[i]}\nPRAGMA user_version = {i + 1};\nCOMMIT;")
            except BaseException:
                if c.in_transaction:
                    c.execute("ROLLBACK")
                raise

    def schema_version(self) -> int:
        with self.connect() as c:
            return c.execute("PRAGMA user_version").fetchone()[0]

    # ------------------------------------------------------------ entries
    def today(self) -> str:
        return datetime.now(self.tz).date().isoformat()

    def add_entry(self, stat: str, type: str, amount: Optional[float] = None, *, occurred_on: Optional[str] = None,
                  metric: Optional[str] = None, note: str = "", source: str = "app") -> dict:
        if stat not in STATS:
            raise StoreError(f"Unknown stat '{stat}'.")
        if type not in ENTRY_TYPES:
            raise StoreError(f"Unknown entry type '{type}'.")
        if source not in SOURCES:
            raise StoreError(f"Unknown source '{source}'.")
        if type == "measure" and not metric:
            raise StoreError("A measure entry needs a metric.")
        if metric is not None and not KEY_RE.match(metric):
            raise StoreError("Metric keys are lowercase letters, digits and underscores.")
        if amount is None:
            if type in AMOUNT_REQUIRED:
                raise StoreError(f"A {type} entry needs an amount.")
            amount = 1
        try:
            amount = float(amount)
        except (TypeError, ValueError):
            raise StoreError("Amount must be a number.") from None
        if amount != amount or amount in (float("inf"), float("-inf")):
            raise StoreError("Amount must be a finite number.")
        if type in ("log", "step", "baseline") and amount <= 0:
            raise StoreError("Amount must be positive.")
        occurred_on = self._check_date(occurred_on or self.today())
        if len(note) > 2000:
            raise StoreError("Note is too long (2000 characters max).")
        with self.tx() as c:
            if type == "checkin" and c.execute(
                    "SELECT 1 FROM entries WHERE stat=? AND type='checkin' AND occurred_on=? AND voided_at IS NULL",
                    (stat, occurred_on)).fetchone():
                raise StoreError("Already checked in for that day.")
            cur = c.execute(
                "INSERT INTO entries(created_at, occurred_on, stat, type, metric, amount, note, source)"
                " VALUES (?,?,?,?,?,?,?,?)",
                (utcnow(), occurred_on, stat, type, metric, amount, note, source))
            self._invalidate(c)
            return dict(c.execute("SELECT * FROM entries WHERE id=?", (cur.lastrowid,)).fetchone())

    def void_entry(self, entry_id: int) -> dict:
        with self.tx() as c:
            row = c.execute("SELECT * FROM entries WHERE id=?", (entry_id,)).fetchone()
            if not row:
                raise KeyError(entry_id)
            if row["voided_at"]:
                raise StoreError("Entry is already voided.")
            c.execute("UPDATE entries SET voided_at=? WHERE id=?", (utcnow(), entry_id))
            self._invalidate(c)
            return dict(c.execute("SELECT * FROM entries WHERE id=?", (entry_id,)).fetchone())

    def get_entry(self, entry_id: int) -> Optional[dict]:
        with self.connect() as c:
            r = c.execute("SELECT * FROM entries WHERE id=?", (entry_id,)).fetchone()
            return dict(r) if r else None

    def list_entries(self, *, stat: Optional[str] = None, type: Optional[str] = None,
                     since: Optional[str] = None, until: Optional[str] = None,
                     include_voided: bool = False, limit: Optional[int] = None, offset: int = 0,
                     newest_first: bool = False) -> list[dict]:
        """Entries in replay order (occurred_on, created_at, id) unless newest_first."""
        where, args = [], []
        if stat:
            where.append("stat=?"); args.append(stat)
        if type:
            where.append("type=?"); args.append(type)
        if since:
            where.append("occurred_on>=?"); args.append(self._check_date(since))
        if until:
            where.append("occurred_on<=?"); args.append(self._check_date(until))
        if not include_voided:
            where.append("voided_at IS NULL")
        sql = "SELECT * FROM entries"
        if where:
            sql += " WHERE " + " AND ".join(where)
        order = "DESC" if newest_first else "ASC"
        sql += f" ORDER BY occurred_on {order}, created_at {order}, id {order}"
        if limit is not None:
            sql += " LIMIT ? OFFSET ?"; args += [int(limit), int(offset)]
        with self.connect() as c:
            return [dict(r) for r in c.execute(sql, args)]

    def count_entries(self, include_voided: bool = True) -> int:
        with self.connect() as c:
            sql = "SELECT COUNT(*) FROM entries" + ("" if include_voided else " WHERE voided_at IS NULL")
            return c.execute(sql).fetchone()[0]

    # ------------------------------------------------------------ config tables
    def put_config(self, table: str, row: dict) -> None:
        """Insert or replace one row of metrics / milestones / quests / settings."""
        if table not in CONFIG_TABLES:
            raise StoreError(f"Unknown config table '{table}'.")
        row = {k: (json.dumps(v) if isinstance(v, (dict, list)) else v) for k, v in row.items()}
        with self.tx() as c:
            cols = self._columns(c, table)
            bad = set(row) - set(cols)
            if bad:
                raise StoreError(f"Unknown columns for {table}: {', '.join(sorted(bad))}.")
            keys = list(row)
            c.execute(f"INSERT OR REPLACE INTO {table}({','.join(keys)}) VALUES ({','.join('?' * len(keys))})",
                      [row[k] for k in keys])
            self._invalidate(c)

    def get_config(self, table: str) -> list[dict]:
        if table not in CONFIG_TABLES + CACHE_TABLES:
            raise StoreError(f"Unknown table '{table}'.")
        with self.connect() as c:
            return [dict(r) for r in c.execute(f"SELECT * FROM {table}")]

    def get_setting(self, key: str, default: Any = None) -> Any:
        with self.connect() as c:
            r = c.execute("SELECT value FROM settings WHERE key=?", (key,)).fetchone()
            return json.loads(r["value"]) if r else default

    def set_setting(self, key: str, value: Any) -> None:
        self.put_config("settings", {"key": key, "value": json.dumps(value)})

    # ------------------------------------------------------------ caches
    def _invalidate(self, c: sqlite3.Connection) -> None:
        for t in CACHE_TABLES:
            c.execute(f"DELETE FROM {t}")
        c.execute("UPDATE milestones SET achieved_at=NULL")

    def write_cache(self, snapshots: list[dict], bonuses: list[dict]) -> None:
        """Replace the caches with a fresh replay result."""
        with self.tx() as c:
            for t in CACHE_TABLES:
                c.execute(f"DELETE FROM {t}")
            c.executemany("INSERT INTO snapshots(day, stat, xp, level) VALUES (:day,:stat,:xp,:level)", snapshots)
            c.executemany(
                "INSERT INTO bonuses(week_start, earned_xp, areas_improved, bonus_xp, split)"
                " VALUES (:week_start,:earned_xp,:areas_improved,:bonus_xp,:split)",
                [{**b, "areas_improved": json.dumps(b["areas_improved"]), "split": json.dumps(b["split"])}
                 for b in bonuses])

    # ------------------------------------------------------------ export / import
    def export_json(self) -> dict:
        with self.connect() as c:
            data = {t: [dict(r) for r in c.execute(f"SELECT * FROM {t}")] for t in ["entries", *CONFIG_TABLES]}
        return {"format": "lifequest-v2", "schema_version": SCHEMA_VERSION, "exported_at": utcnow(), **data}

    def import_json(self, data: dict) -> dict:
        """Load an export into an empty store (restore onto a fresh volume). Never overwrites history."""
        if data.get("format") != "lifequest-v2":
            raise StoreError("Not a LifeQuest v2 export.")
        with self.tx() as c:
            if c.execute("SELECT COUNT(*) FROM entries").fetchone()[0]:
                raise StoreError("This store already has entries. Restore only into an empty store.")
            counts = {}
            for t in ["entries", *CONFIG_TABLES]:
                cols = self._columns(c, t)
                n = 0
                for r in data.get(t, []):
                    keys = [k for k in r if k in cols]
                    c.execute(f"INSERT OR REPLACE INTO {t}({','.join(keys)}) VALUES ({','.join('?' * len(keys))})",
                              [r[k] for k in keys])
                    n += 1
                counts[t] = n
            self._invalidate(c)
        return counts

    # ------------------------------------------------------------ backups
    def backup_to(self, dest: str | os.PathLike) -> Path:
        """Consistent online copy using SQLite's backup API (safe while the app is writing)."""
        dest = Path(dest)
        dest.parent.mkdir(parents=True, exist_ok=True)
        tmp = dest.with_suffix(dest.suffix + ".tmp")
        with self.connect() as src:
            out = sqlite3.connect(tmp)
            try:
                src.backup(out)
                out.execute("PRAGMA journal_mode = DELETE")
            finally:
                out.close()
        os.replace(tmp, dest)
        return dest

    def integrity_ok(self) -> bool:
        with self.connect() as c:
            return c.execute("PRAGMA quick_check").fetchone()[0] == "ok"

    # ------------------------------------------------------------ helpers
    @staticmethod
    def _columns(c: sqlite3.Connection, table: str) -> list[str]:
        return [r[1] for r in c.execute(f"PRAGMA table_info({table})")]

    @staticmethod
    def _check_date(s: str) -> str:
        try:
            return date.fromisoformat(s).isoformat()
        except (TypeError, ValueError):
            raise StoreError(f"'{s}' is not a date (YYYY-MM-DD).") from None


# ---------------------------------------------------------------- backup rotation
def make_backup(store: Store, backup_dir: str | os.PathLike, keep: int) -> Path:
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")
    path = store.backup_to(Path(backup_dir) / f"lifequest-{stamp}.db")
    prune_backups(backup_dir, keep)
    return path


def list_backups(backup_dir: str | os.PathLike) -> list[Path]:
    d = Path(backup_dir)
    return sorted(d.glob("lifequest-*.db")) if d.is_dir() else []


def prune_backups(backup_dir: str | os.PathLike, keep: int) -> None:
    files = list_backups(backup_dir)
    for f in files[:-keep] if keep > 0 else []:
        f.unlink(missing_ok=True)


def backup_due(backup_dir: str | os.PathLike, every: timedelta) -> bool:
    files = list_backups(backup_dir)
    if not files:
        return True
    age = datetime.now(timezone.utc).timestamp() - files[-1].stat().st_mtime
    return age >= every.total_seconds()
