"""HTTP API for the v2 event-log store, plus the automatic backup loop."""
from __future__ import annotations

import logging
import os
import threading
from datetime import timedelta
from pathlib import Path
from typing import Literal, Optional

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from starlette.background import BackgroundTask

from . import store as st

log = logging.getLogger("lifequest.store")

DATA_DIR = Path(os.environ.get("LIFEQUEST_DATA_DIR", str(Path(__file__).resolve().parent.parent / "data")))
STORE_PATH = os.environ.get("LIFEQUEST_STORE_DB", str(DATA_DIR / "lifequest-v2.db"))
BACKUP_DIR = os.environ.get("LIFEQUEST_BACKUP_DIR", str(DATA_DIR / "backups"))
BACKUP_KEEP = int(os.environ.get("LIFEQUEST_BACKUP_KEEP", "30"))          # 0 disables automatic backups
BACKUP_EVERY_HOURS = float(os.environ.get("LIFEQUEST_BACKUP_EVERY_HOURS", "24"))
TZ = os.environ.get("LIFEQUEST_TZ", "Europe/Madrid")

store = st.Store(STORE_PATH, tz=TZ)
router = APIRouter(prefix="/api/v2", tags=["v2 store"])


def _bad(e: Exception):
    raise HTTPException(400, str(e))


class EntryIn(BaseModel):
    stat: str
    type: str
    amount: Optional[float] = None
    occurred_on: Optional[str] = Field(None, description="Local date YYYY-MM-DD; defaults to today")
    metric: Optional[str] = None
    note: str = ""
    source: Literal["app", "api"] = "api"


@router.post("/entries", status_code=201)
def add_entry(body: EntryIn):
    try:
        return store.add_entry(body.stat, body.type, body.amount, occurred_on=body.occurred_on,
                               metric=body.metric, note=body.note, source=body.source)
    except st.StoreError as e:
        _bad(e)


@router.get("/entries")
def list_entries(stat: Optional[str] = None, type: Optional[str] = None, since: Optional[str] = None,
                 until: Optional[str] = None, include_voided: bool = False, limit: int = 200, offset: int = 0,
                 newest_first: bool = True):
    try:
        return store.list_entries(stat=stat, type=type, since=since, until=until, include_voided=include_voided,
                                  limit=max(1, min(limit, 5000)), offset=max(0, offset), newest_first=newest_first)
    except st.StoreError as e:
        _bad(e)


@router.get("/entries/{entry_id}")
def get_entry(entry_id: int):
    e = store.get_entry(entry_id)
    if not e:
        raise HTTPException(404, "Entry not found")
    return e


@router.post("/entries/{entry_id}/void")
def void_entry(entry_id: int):
    try:
        return store.void_entry(entry_id)
    except KeyError:
        raise HTTPException(404, "Entry not found")
    except st.StoreError as e:
        raise HTTPException(409, str(e))


@router.get("/export")
def export_json():
    return store.export_json()


@router.post("/import")
async def import_json(request: Request):
    try:
        return {"imported": store.import_json(await request.json())}
    except st.StoreError as e:
        raise HTTPException(409, str(e))


@router.get("/backup")
def download_backup():
    """Download a consistent copy of the whole database file."""
    tmp = Path(BACKUP_DIR) / ".download.db"
    store.backup_to(tmp)
    return FileResponse(tmp, filename="lifequest-backup.db", media_type="application/vnd.sqlite3",
                        background=BackgroundTask(lambda: tmp.unlink(missing_ok=True)))


@router.post("/backups", status_code=201)
def backup_now():
    p = st.make_backup(store, BACKUP_DIR, max(BACKUP_KEEP, 1))
    return {"file": p.name, "bytes": p.stat().st_size}


@router.get("/backups")
def list_backups():
    return [{"file": p.name, "bytes": p.stat().st_size} for p in reversed(st.list_backups(BACKUP_DIR))]


@router.get("/status")
def status():
    files = st.list_backups(BACKUP_DIR)
    return {"schema_version": store.schema_version(), "entries": store.count_entries(),
            "store_path": str(store.path), "backups": len(files),
            "latest_backup": files[-1].name if files else None,
            "auto_backup": BACKUP_KEEP > 0, "integrity_ok": store.integrity_ok()}


# ---------------------------------------------------------------- automatic backups
_stop = threading.Event()


def _backup_loop() -> None:
    every = timedelta(hours=BACKUP_EVERY_HOURS)
    while not _stop.is_set():
        try:
            if st.backup_due(BACKUP_DIR, every):
                p = st.make_backup(store, BACKUP_DIR, BACKUP_KEEP)
                log.info("backup written: %s", p)
        except Exception:  # keep the loop alive; the next tick retries
            log.exception("automatic backup failed")
        _stop.wait(600)


def stop_backups() -> None:
    _stop.set()


def start_backups() -> Optional[threading.Thread]:
    if BACKUP_KEEP <= 0:
        return None
    _stop.clear()
    t = threading.Thread(target=_backup_loop, name="lifequest-backups", daemon=True)
    t.start()
    return t
