"""LifeQuest: a self-hosted gamified life tracker (FastAPI + SQLite)."""
from __future__ import annotations

import hashlib
import hmac
import json
import os
import sqlite3
from contextlib import asynccontextmanager, contextmanager
from datetime import datetime, timedelta
from pathlib import Path
from typing import Optional
from zoneinfo import ZoneInfo

from fastapi import Depends, FastAPI, HTTPException, Request, Response
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from . import api_v2, game

DB_PATH = os.environ.get("LIFEQUEST_DB", str(Path(__file__).resolve().parent.parent / "data" / "lifequest.db"))
PASSWORD = os.environ.get("LIFEQUEST_PASSWORD", "")
SECRET = os.environ.get("LIFEQUEST_SECRET", "") or hashlib.sha256(("lq:" + PASSWORD).encode()).hexdigest()
TZ = ZoneInfo(os.environ.get("LIFEQUEST_TZ", "Europe/Madrid"))
STATIC = Path(__file__).resolve().parent / "static"
if os.environ.get("LIFEQUEST_REQUIRE_PASSWORD", "0") == "1" and not PASSWORD:
    raise RuntimeError("LIFEQUEST_PASSWORD is not set. Set it in the environment before deploying.")

SCHEMA = """
CREATE TABLE IF NOT EXISTS areas (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, icon TEXT DEFAULT 'peak', color TEXT DEFAULT '#71b5ff',
  description TEXT DEFAULT '', xp INTEGER NOT NULL DEFAULT 0, assessed_level REAL,
  sort INTEGER DEFAULT 0, created_at TEXT NOT NULL,
  base_xp INTEGER NOT NULL DEFAULT 0, quest_xp INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS metrics (
  id INTEGER PRIMARY KEY, area_id INTEGER NOT NULL REFERENCES areas(id) ON DELETE CASCADE,
  name TEXT NOT NULL, unit TEXT DEFAULT '', level0_value REAL NOT NULL, level100_value REAL NOT NULL,
  level0_label TEXT DEFAULT '', level100_label TEXT DEFAULT '', weight REAL NOT NULL DEFAULT 1,
  current_value REAL
);
CREATE TABLE IF NOT EXISTS assessments (
  id INTEGER PRIMARY KEY, area_id INTEGER NOT NULL REFERENCES areas(id) ON DELETE CASCADE,
  level REAL NOT NULL, details TEXT NOT NULL, taken_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS actions (
  id INTEGER PRIMARY KEY, area_id INTEGER NOT NULL REFERENCES areas(id) ON DELETE CASCADE,
  name TEXT NOT NULL, xp INTEGER NOT NULL, active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS quests (
  id INTEGER PRIMARY KEY, area_id INTEGER REFERENCES areas(id) ON DELETE CASCADE,
  title TEXT NOT NULL, description TEXT DEFAULT '', xp_reward INTEGER NOT NULL DEFAULT 50,
  xp_penalty INTEGER NOT NULL DEFAULT 0, recurrence TEXT NOT NULL DEFAULT 'once',
  due_date TEXT, active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS milestones (
  id INTEGER PRIMARY KEY, area_id INTEGER REFERENCES areas(id) ON DELETE CASCADE,
  title TEXT NOT NULL, description TEXT DEFAULT '', target_level INTEGER,
  metric_id INTEGER REFERENCES metrics(id) ON DELETE SET NULL, target_value REAL,
  xp_reward INTEGER NOT NULL DEFAULT 200, achieved_at TEXT, weight REAL NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY, area_id INTEGER REFERENCES areas(id) ON DELETE CASCADE,
  kind TEXT NOT NULL, ref_id INTEGER, title TEXT NOT NULL, xp_delta INTEGER NOT NULL DEFAULT 0,
  note TEXT DEFAULT '', created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_events_created ON events(created_at);
"""


def now() -> datetime:
    return datetime.now(TZ)


def iso(dt: Optional[datetime] = None) -> str:
    return (dt or now()).isoformat(timespec="seconds")


def init_db(path: str = None) -> None:
    p = Path(path or DB_PATH)
    p.parent.mkdir(parents=True, exist_ok=True)
    with sqlite3.connect(p) as c:
        c.executescript(SCHEMA)
        migrate(c)


def migrate(c) -> None:
    """Bring older databases up to the 60/40 milestone/quest split (idempotent)."""
    c.row_factory = sqlite3.Row
    area_cols = {r[1] for r in c.execute("PRAGMA table_info(areas)")}
    if "weight" not in {r[1] for r in c.execute("PRAGMA table_info(milestones)")}:
        c.execute("ALTER TABLE milestones ADD COLUMN weight REAL NOT NULL DEFAULT 1")
    if "quest_xp" in area_cols:
        return
    c.execute("ALTER TABLE areas ADD COLUMN base_xp INTEGER NOT NULL DEFAULT 0")
    c.execute("ALTER TABLE areas ADD COLUMN quest_xp INTEGER NOT NULL DEFAULT 0")
    for a in c.execute("SELECT id, xp FROM areas").fetchall():
        def total(kind):
            return c.execute("SELECT COALESCE(SUM(xp_delta),0) FROM events WHERE area_id=? AND kind=?",
                             (a["id"], kind)).fetchone()[0]
        own = max(0, a["xp"] - max(0, total("milestone")))  # old flat milestone rewards are replaced
        base = max(0, min(own, total("assessment")))
        c.execute("UPDATE areas SET base_xp=?, quest_xp=? WHERE id=?",
                  (base, game.clamp_quest_xp(own - base, base), a["id"]))
        sync_area(c, a["id"])


@contextmanager
def connect():
    c = sqlite3.connect(DB_PATH)
    c.row_factory = sqlite3.Row
    c.execute("PRAGMA foreign_keys = ON")
    try:
        yield c
        c.commit()
    finally:
        c.close()


def rows(cur) -> list[dict]:
    return [dict(r) for r in cur.fetchall()]


# ---------------------------------------------------------------- auth
def _token() -> str:
    return hmac.new(SECRET.encode(), b"lifequest-session", hashlib.sha256).hexdigest()


def require_auth(request: Request) -> None:
    if not PASSWORD:
        return
    if not hmac.compare_digest(request.cookies.get("lq_session", ""), _token()):
        raise HTTPException(401, "Login required")


@asynccontextmanager
async def lifespan(_app):
    api_v2.start_backups()
    yield
    api_v2.stop_backups()


app = FastAPI(title="LifeQuest", lifespan=lifespan)
app.include_router(api_v2.router, dependencies=[Depends(require_auth)])


class LoginIn(BaseModel):
    password: str


@app.post("/api/login")
def login(body: LoginIn, response: Response):
    if PASSWORD and not hmac.compare_digest(body.password, PASSWORD):
        raise HTTPException(401, "Wrong password")
    response.set_cookie("lq_session", _token(), httponly=True, samesite="lax", max_age=60 * 60 * 24 * 90,
                        secure=os.environ.get("LIFEQUEST_SECURE_COOKIE", "0") == "1")
    return {"ok": True}


@app.get("/api/auth")
def auth_status(request: Request):
    try:
        require_auth(request)
        return {"authenticated": True, "password_required": bool(PASSWORD)}
    except HTTPException:
        return {"authenticated": False, "password_required": True}


# ---------------------------------------------------------------- core XP logic
QUEST_KINDS = ("action", "quest", "quest_fail")


def milestone_weights(c, area_id: int) -> tuple[float, float]:
    r = c.execute("SELECT COALESCE(SUM(CASE WHEN achieved_at IS NOT NULL THEN weight END),0),"
                  " COALESCE(SUM(weight),0) FROM milestones WHERE area_id=?", (area_id,)).fetchone()
    return float(r[0]), float(r[1])


def sync_area(c, area_id: int) -> int:
    """Recompute areas.xp from its parts: assessed start + 60% milestone pool + 40% quest pool."""
    a = c.execute("SELECT base_xp, quest_xp FROM areas WHERE id=?", (area_id,)).fetchone()
    if not a:
        return 0
    done, total = milestone_weights(c, area_id)
    xp = game.area_xp(a[0], a[1], done, total)
    c.execute("UPDATE areas SET xp=? WHERE id=?", (xp, area_id))
    return xp


def area_split(c, area: dict) -> dict:
    """Pool numbers for the UI: how much of each 60/40 pool the area has filled."""
    done, total = milestone_weights(c, area["id"])
    p = game.pools(area["base_xp"])
    return {
        "base_xp": area["base_xp"],
        "milestone_xp": game.milestone_xp(area["base_xp"], done, total),
        "milestone_pool": p["milestone_pool"],
        "quest_xp": game.clamp_quest_xp(area["quest_xp"], area["base_xp"]),
        "quest_cap": p["quest_cap"],
    }


def change_xp(c, area_id: Optional[int], delta: int, kind: str, title: str, ref_id=None, note="") -> dict:
    """Apply an XP change to an area's quest pool (capped at 40%), log an event, check milestones."""
    before = after = None
    if area_id is not None:
        a = c.execute("SELECT xp, base_xp, quest_xp FROM areas WHERE id=?", (area_id,)).fetchone()
        if not a:
            raise HTTPException(404, "Area not found")
        before = a["xp"]
        q = game.clamp_quest_xp(a["quest_xp"], a["base_xp"])
        new_q = game.clamp_quest_xp(q + delta, a["base_xp"])
        delta = new_q - q  # floor at 0 and cap at the quest pool, so undo stays consistent
        c.execute("UPDATE areas SET quest_xp=? WHERE id=?", (new_q, area_id))
        after = sync_area(c, area_id)
    cur = c.execute(
        "INSERT INTO events(area_id, kind, ref_id, title, xp_delta, note, created_at) VALUES (?,?,?,?,?,?,?)",
        (area_id, kind, ref_id, title, delta, note, iso()),
    )
    result = {"event_id": cur.lastrowid, "xp_delta": delta}
    if area_id is not None:
        result["milestones"] = check_milestones(c, area_id)
        after = c.execute("SELECT xp FROM areas WHERE id=?", (area_id,)).fetchone()[0]
        lb, la = game.level_from_xp(before), game.level_from_xp(after)
        result.update(level_before=lb, level_after=la, level_up=la > lb, level_down=la < lb)
    return result


def check_milestones(c, area_id: int) -> list[dict]:
    """Auto-achieve milestones whose target level or metric target is met.

    Repeats because a milestone's XP can lift the area past a level milestone."""
    hit = []
    while True:
        lvl = game.level_from_xp(sync_area(c, area_id))
        new = []
        for m in rows(c.execute("SELECT * FROM milestones WHERE area_id=? AND achieved_at IS NULL", (area_id,))):
            ok = False
            if m["target_level"] is not None and lvl >= m["target_level"]:
                ok = True
            if m["metric_id"] is not None and m["target_value"] is not None:
                met = c.execute("SELECT * FROM metrics WHERE id=?", (m["metric_id"],)).fetchone()
                if met and met["current_value"] is not None:
                    higher_better = met["level100_value"] >= met["level0_value"]
                    v = met["current_value"]
                    ok = ok or (v >= m["target_value"] if higher_better else v <= m["target_value"])
            if ok:
                new.append(achieve_milestone(c, m))
        if not new:
            return hit
        hit += new


def achieve_milestone(c, m: dict) -> dict:
    before = c.execute("SELECT xp FROM areas WHERE id=?", (m["area_id"],)).fetchone() if m["area_id"] else None
    c.execute("UPDATE milestones SET achieved_at=? WHERE id=?", (iso(), m["id"]))
    reward = (sync_area(c, m["area_id"]) - before[0]) if before else 0
    c.execute(
        "INSERT INTO events(area_id, kind, ref_id, title, xp_delta, note, created_at) VALUES (?,?,?,?,?,?,?)",
        (m["area_id"], "milestone", m["id"], f"Milestone: {m['title']}", reward, "", iso()),
    )
    return {"id": m["id"], "title": m["title"], "xp_reward": reward}


def period_start(recurrence: str) -> Optional[datetime]:
    t = now()
    day = t.replace(hour=0, minute=0, second=0, microsecond=0)
    if recurrence == "daily":
        return day
    if recurrence == "weekly":
        return day - timedelta(days=day.weekday())
    return None


def quest_status(c, q: dict) -> dict:
    start = period_start(q["recurrence"])
    sql = "SELECT kind, created_at FROM events WHERE ref_id=? AND kind IN ('quest','quest_fail')"
    args = [q["id"]]
    if start:
        sql += " AND created_at >= ?"
        args.append(iso(start))
    last = c.execute(sql + " ORDER BY id DESC LIMIT 1", args).fetchone()
    q = dict(q)
    q["status"] = ("done" if last["kind"] == "quest" else "failed") if last else "open"
    q["completions"] = c.execute("SELECT COUNT(*) FROM events WHERE ref_id=? AND kind='quest'", (q["id"],)).fetchone()[0]
    return q


def streak(c) -> int:
    """Consecutive days (ending today or yesterday) with at least one positive action/quest."""
    days = {r[0][:10] for r in c.execute(
        "SELECT created_at FROM events WHERE kind IN ('action','quest') AND xp_delta > 0")}
    d = now().date()
    if d.isoformat() not in days:
        d -= timedelta(days=1)
    n = 0
    while d.isoformat() in days:
        n += 1
        d -= timedelta(days=1)
    return n


init_db()  # after sync_area exists, which migrate() needs


# ---------------------------------------------------------------- state
@app.get("/api/state", dependencies=[Depends(require_auth)])
def state():
    with connect() as c:
        areas = rows(c.execute("SELECT * FROM areas ORDER BY sort, id"))
        metrics = rows(c.execute("SELECT * FROM metrics ORDER BY id"))
        for a in areas:
            a.update(game.progress(a["xp"]))
            a.update(area_split(c, a))
            a["metrics"] = [m for m in metrics if m["area_id"] == a["id"]]
            last = c.execute("SELECT level, taken_at FROM assessments WHERE area_id=? ORDER BY id DESC LIMIT 1",
                             (a["id"],)).fetchone()
            a["last_assessment"] = dict(last) if last else None
        overall = round(sum(a["level"] for a in areas) / len(areas), 1) if areas else 0
        today = iso(now().replace(hour=0, minute=0, second=0, microsecond=0))
        week = iso(period_start("weekly"))
        xp_today = c.execute("SELECT COALESCE(SUM(xp_delta),0) FROM events WHERE created_at>=? AND kind!='assessment'",
                             (today,)).fetchone()[0]
        xp_week = c.execute("SELECT COALESCE(SUM(xp_delta),0) FROM events WHERE created_at>=? AND kind!='assessment'",
                            (week,)).fetchone()[0]
        quests = [quest_status(c, q) for q in rows(c.execute("SELECT * FROM quests WHERE active=1 ORDER BY id"))]
        return {
            "areas": areas,
            "overall_level": overall,
            "total_xp": sum(a["xp"] for a in areas),
            "xp_today": xp_today,
            "xp_week": xp_week,
            "streak": streak(c),
            "actions": rows(c.execute("SELECT * FROM actions WHERE active=1 ORDER BY area_id, xp DESC")),
            "quests": quests,
            "milestones": milestone_rows(c),
            "events": rows(c.execute("SELECT * FROM events ORDER BY id DESC LIMIT 50")),
            "xp_curve": {"factor": game.XP_FACTOR, "max_level": game.MAX_LEVEL,
                         "milestone_share": game.MILESTONE_SHARE, "quest_share": game.QUEST_SHARE},
        }


def milestone_rows(c) -> list[dict]:
    """Milestones with the XP each one is worth now (its share of its area's 60% pool)."""
    ms = rows(c.execute("SELECT * FROM milestones ORDER BY achieved_at IS NOT NULL, id"))
    cache = {}
    for m in ms:
        aid = m["area_id"]
        if aid is None:
            m["xp_value"] = 0
            continue
        if aid not in cache:
            base = c.execute("SELECT base_xp FROM areas WHERE id=?", (aid,)).fetchone()
            cache[aid] = (game.pools(base[0] if base else 0)["milestone_pool"], milestone_weights(c, aid)[1])
        pool, total = cache[aid]
        m["xp_value"] = int(round(pool * m["weight"] / total)) if total else 0
    return ms


@app.get("/api/history", dependencies=[Depends(require_auth)])
def history(days: int = 30):
    since = iso(now() - timedelta(days=days))
    with connect() as c:
        return rows(c.execute(
            "SELECT substr(created_at,1,10) AS day, area_id, SUM(xp_delta) AS xp FROM events "
            "WHERE created_at>=? AND kind!='assessment' GROUP BY day, area_id ORDER BY day", (since,)))


# ---------------------------------------------------------------- areas & metrics
class AreaIn(BaseModel):
    name: str
    icon: str = "peak"
    color: str = "#71b5ff"
    description: str = ""
    sort: int = 0


@app.post("/api/areas", dependencies=[Depends(require_auth)])
def create_area(a: AreaIn):
    with connect() as c:
        cur = c.execute("INSERT INTO areas(name, icon, color, description, sort, created_at) VALUES (?,?,?,?,?,?)",
                        (a.name, a.icon, a.color, a.description, a.sort, iso()))
        return {"id": cur.lastrowid}


@app.put("/api/areas/{area_id}", dependencies=[Depends(require_auth)])
def update_area(area_id: int, a: AreaIn):
    with connect() as c:
        c.execute("UPDATE areas SET name=?, icon=?, color=?, description=?, sort=? WHERE id=?",
                  (a.name, a.icon, a.color, a.description, a.sort, area_id))
    return {"ok": True}


@app.delete("/api/areas/{area_id}", dependencies=[Depends(require_auth)])
def delete_area(area_id: int):
    with connect() as c:
        c.execute("DELETE FROM areas WHERE id=?", (area_id,))
    return {"ok": True}


class MetricIn(BaseModel):
    area_id: int
    name: str
    unit: str = ""
    level0_value: float
    level100_value: float
    level0_label: str = ""
    level100_label: str = ""
    weight: float = Field(1.0, gt=0)


@app.post("/api/metrics", dependencies=[Depends(require_auth)])
def create_metric(m: MetricIn):
    with connect() as c:
        cur = c.execute(
            "INSERT INTO metrics(area_id, name, unit, level0_value, level100_value, level0_label, level100_label, weight)"
            " VALUES (?,?,?,?,?,?,?,?)",
            (m.area_id, m.name, m.unit, m.level0_value, m.level100_value, m.level0_label, m.level100_label, m.weight))
        return {"id": cur.lastrowid}


@app.put("/api/metrics/{metric_id}", dependencies=[Depends(require_auth)])
def update_metric(metric_id: int, m: MetricIn):
    with connect() as c:
        c.execute("UPDATE metrics SET area_id=?, name=?, unit=?, level0_value=?, level100_value=?, level0_label=?,"
                  " level100_label=?, weight=? WHERE id=?",
                  (m.area_id, m.name, m.unit, m.level0_value, m.level100_value, m.level0_label, m.level100_label,
                   m.weight, metric_id))
    return {"ok": True}


@app.delete("/api/metrics/{metric_id}", dependencies=[Depends(require_auth)])
def delete_metric(metric_id: int):
    with connect() as c:
        c.execute("DELETE FROM metrics WHERE id=?", (metric_id,))
    return {"ok": True}


# ---------------------------------------------------------------- assessment
class AssessmentIn(BaseModel):
    area_id: int
    values: dict[int, float]
    set_level: bool = True  # True: game level becomes the assessed level (first assessment / recalibration)


@app.post("/api/assessment", dependencies=[Depends(require_auth)])
def take_assessment(body: AssessmentIn):
    with connect() as c:
        metrics = rows(c.execute("SELECT * FROM metrics WHERE area_id=?", (body.area_id,)))
        if not metrics:
            raise HTTPException(400, "This area has no metrics yet. Add metrics with level 0 and level 100 values first.")
        result = game.assess(metrics, body.values)
        if not result["breakdown"]:
            raise HTTPException(400, "No metric values given")
        for mid, v in body.values.items():
            c.execute("UPDATE metrics SET current_value=? WHERE id=? AND area_id=?", (v, mid, body.area_id))
        c.execute("INSERT INTO assessments(area_id, level, details, taken_at) VALUES (?,?,?,?)",
                  (body.area_id, result["level"], json.dumps(result["breakdown"]), iso()))
        c.execute("UPDATE areas SET assessed_level=? WHERE id=?", (result["level"], body.area_id))
        area = c.execute("SELECT name, xp, base_xp, quest_xp FROM areas WHERE id=?", (body.area_id,)).fetchone()
        out = {**result, "game_level_before": game.level_from_xp(area["xp"])}
        if body.set_level:
            # The assessment says where the area really stands: it becomes the new starting point,
            # quest XP restarts from there and milestones already reached keep their share.
            target = game.xp_for_level(result["level"])
            base = game.base_for_target(target, *milestone_weights(c, body.area_id))
            c.execute("UPDATE areas SET base_xp=?, quest_xp=0 WHERE id=?", (base, body.area_id))
            after = sync_area(c, body.area_id)
            cur = c.execute(
                "INSERT INTO events(area_id, kind, ref_id, title, xp_delta, note, created_at) VALUES (?,?,?,?,?,?,?)",
                (body.area_id, "assessment", None, f"Assessment: {area['name']} → level {result['level']:.1f}",
                 after - area["xp"], json.dumps({"base_xp": area["base_xp"], "quest_xp": area["quest_xp"]}), iso()))
            out.update(event_id=cur.lastrowid, xp_delta=after - area["xp"],
                       milestones=check_milestones(c, body.area_id))
            la = game.level_from_xp(c.execute("SELECT xp FROM areas WHERE id=?", (body.area_id,)).fetchone()[0])
            lb = out["game_level_before"]
            out.update(level_before=lb, level_after=la, level_up=la > lb, level_down=la < lb)
        else:
            out["milestones"] = check_milestones(c, body.area_id)
        return out


@app.get("/api/assessments", dependencies=[Depends(require_auth)])
def list_assessments(area_id: Optional[int] = None):
    with connect() as c:
        if area_id:
            r = rows(c.execute("SELECT * FROM assessments WHERE area_id=? ORDER BY id", (area_id,)))
        else:
            r = rows(c.execute("SELECT * FROM assessments ORDER BY id"))
        for x in r:
            x["details"] = json.loads(x["details"])
        return r


# ---------------------------------------------------------------- actions & logging
class ActionIn(BaseModel):
    area_id: int
    name: str
    xp: int


@app.post("/api/actions", dependencies=[Depends(require_auth)])
def create_action(a: ActionIn):
    with connect() as c:
        cur = c.execute("INSERT INTO actions(area_id, name, xp) VALUES (?,?,?)", (a.area_id, a.name, a.xp))
        return {"id": cur.lastrowid}


@app.put("/api/actions/{action_id}", dependencies=[Depends(require_auth)])
def update_action(action_id: int, a: ActionIn):
    with connect() as c:
        c.execute("UPDATE actions SET area_id=?, name=?, xp=? WHERE id=?", (a.area_id, a.name, a.xp, action_id))
    return {"ok": True}


@app.delete("/api/actions/{action_id}", dependencies=[Depends(require_auth)])
def delete_action(action_id: int):
    with connect() as c:
        c.execute("UPDATE actions SET active=0 WHERE id=?", (action_id,))
    return {"ok": True}


class LogIn(BaseModel):
    action_id: Optional[int] = None
    area_id: Optional[int] = None  # for a custom one-off entry
    title: Optional[str] = None
    xp: Optional[int] = None
    count: int = Field(1, ge=1, le=100)
    note: str = ""


@app.post("/api/log", dependencies=[Depends(require_auth)])
def log_action(body: LogIn):
    with connect() as c:
        if body.action_id:
            a = c.execute("SELECT * FROM actions WHERE id=?", (body.action_id,)).fetchone()
            if not a:
                raise HTTPException(404, "Action not found")
            area_id, title, xp = a["area_id"], a["name"], a["xp"]
        else:
            if body.area_id is None or body.xp is None or not body.title:
                raise HTTPException(400, "Give action_id, or area_id + title + xp")
            area_id, title, xp = body.area_id, body.title, body.xp
        label = f"{title} ×{body.count}" if body.count > 1 else title
        return change_xp(c, area_id, xp * body.count, "action", label, body.action_id, body.note)


@app.delete("/api/events/{event_id}", dependencies=[Depends(require_auth)])
def undo_event(event_id: int):
    with connect() as c:
        e = c.execute("SELECT * FROM events WHERE id=?", (event_id,)).fetchone()
        if not e:
            raise HTTPException(404, "Event not found")
        aid = e["area_id"]
        if e["kind"] == "milestone":
            c.execute("UPDATE milestones SET achieved_at=NULL WHERE id=?", (e["ref_id"],))
        elif aid is not None and e["kind"] == "assessment":
            try:
                prev = json.loads(e["note"] or "{}")
            except ValueError:
                prev = {}
            if "base_xp" in prev:
                c.execute("UPDATE areas SET base_xp=?, quest_xp=? WHERE id=?", (prev["base_xp"], prev["quest_xp"], aid))
        elif aid is not None:
            c.execute("UPDATE areas SET quest_xp = MAX(0, quest_xp - ?) WHERE id=?", (e["xp_delta"], aid))
        c.execute("DELETE FROM events WHERE id=?", (event_id,))
        if aid is not None:
            sync_area(c, aid)
    return {"ok": True}


# ---------------------------------------------------------------- quests
class QuestIn(BaseModel):
    area_id: Optional[int] = None
    title: str
    description: str = ""
    xp_reward: int = 50
    xp_penalty: int = 0
    recurrence: str = Field("once", pattern="^(once|daily|weekly)$")
    due_date: Optional[str] = None


@app.post("/api/quests", dependencies=[Depends(require_auth)])
def create_quest(q: QuestIn):
    with connect() as c:
        cur = c.execute("INSERT INTO quests(area_id, title, description, xp_reward, xp_penalty, recurrence, due_date,"
                        " created_at) VALUES (?,?,?,?,?,?,?,?)",
                        (q.area_id, q.title, q.description, q.xp_reward, q.xp_penalty, q.recurrence, q.due_date, iso()))
        return {"id": cur.lastrowid}


@app.put("/api/quests/{quest_id}", dependencies=[Depends(require_auth)])
def update_quest(quest_id: int, q: QuestIn):
    with connect() as c:
        c.execute("UPDATE quests SET area_id=?, title=?, description=?, xp_reward=?, xp_penalty=?, recurrence=?,"
                  " due_date=? WHERE id=?",
                  (q.area_id, q.title, q.description, q.xp_reward, q.xp_penalty, q.recurrence, q.due_date, quest_id))
    return {"ok": True}


@app.delete("/api/quests/{quest_id}", dependencies=[Depends(require_auth)])
def delete_quest(quest_id: int):
    with connect() as c:
        c.execute("UPDATE quests SET active=0 WHERE id=?", (quest_id,))
    return {"ok": True}


def _resolve_quest(quest_id: int, success: bool):
    with connect() as c:
        q = c.execute("SELECT * FROM quests WHERE id=? AND active=1", (quest_id,)).fetchone()
        if not q:
            raise HTTPException(404, "Quest not found")
        st = quest_status(c, dict(q))
        if st["status"] != "open":
            raise HTTPException(409, f"Quest already {st['status']} for this period")
        if success:
            out = change_xp(c, q["area_id"], q["xp_reward"], "quest", f"Quest: {q['title']}", q["id"])
            if q["recurrence"] == "once":
                c.execute("UPDATE quests SET active=0 WHERE id=?", (q["id"],))
        else:
            out = change_xp(c, q["area_id"], -abs(q["xp_penalty"]), "quest_fail", f"Quest failed: {q['title']}", q["id"])
            if q["recurrence"] == "once":
                c.execute("UPDATE quests SET active=0 WHERE id=?", (q["id"],))
        return out


@app.post("/api/quests/{quest_id}/complete", dependencies=[Depends(require_auth)])
def complete_quest(quest_id: int):
    return _resolve_quest(quest_id, True)


@app.post("/api/quests/{quest_id}/fail", dependencies=[Depends(require_auth)])
def fail_quest(quest_id: int):
    return _resolve_quest(quest_id, False)


# ---------------------------------------------------------------- milestones
class MilestoneIn(BaseModel):
    area_id: Optional[int] = None
    title: str
    description: str = ""
    target_level: Optional[int] = Field(None, ge=1, le=100)
    metric_id: Optional[int] = None
    target_value: Optional[float] = None
    xp_reward: int = 0  # unused since the 60/40 split; kept so old clients still work
    weight: float = Field(1, gt=0)


@app.post("/api/milestones", dependencies=[Depends(require_auth)])
def create_milestone(m: MilestoneIn):
    with connect() as c:
        cur = c.execute("INSERT INTO milestones(area_id, title, description, target_level, metric_id, target_value,"
                        " xp_reward, weight) VALUES (?,?,?,?,?,?,?,?)",
                        (m.area_id, m.title, m.description, m.target_level, m.metric_id, m.target_value, m.xp_reward,
                         m.weight))
        if m.area_id:
            sync_area(c, m.area_id)  # a new milestone shrinks the share of the ones already reached
        hit = check_milestones(c, m.area_id) if m.area_id else []
        return {"id": cur.lastrowid, "achieved_now": hit}


@app.put("/api/milestones/{mid}", dependencies=[Depends(require_auth)])
def update_milestone(mid: int, m: MilestoneIn):
    with connect() as c:
        c.execute("UPDATE milestones SET area_id=?, title=?, description=?, target_level=?, metric_id=?,"
                  " target_value=?, xp_reward=?, weight=? WHERE id=?",
                  (m.area_id, m.title, m.description, m.target_level, m.metric_id, m.target_value, m.xp_reward,
                   m.weight, mid))
        for (aid,) in c.execute("SELECT id FROM areas").fetchall():
            sync_area(c, aid)
        if m.area_id:
            check_milestones(c, m.area_id)
    return {"ok": True}


@app.delete("/api/milestones/{mid}", dependencies=[Depends(require_auth)])
def delete_milestone(mid: int):
    with connect() as c:
        row = c.execute("SELECT area_id FROM milestones WHERE id=?", (mid,)).fetchone()
        c.execute("DELETE FROM milestones WHERE id=?", (mid,))
        if row and row[0] is not None:
            sync_area(c, row[0])
    return {"ok": True}


@app.post("/api/milestones/{mid}/achieve", dependencies=[Depends(require_auth)])
def manual_achieve(mid: int):
    with connect() as c:
        m = c.execute("SELECT * FROM milestones WHERE id=?", (mid,)).fetchone()
        if not m:
            raise HTTPException(404, "Milestone not found")
        if m["achieved_at"]:
            raise HTTPException(409, "Already achieved")
        out = achieve_milestone(c, dict(m))
        if m["area_id"] is not None:
            check_milestones(c, m["area_id"])
        return out


# ---------------------------------------------------------------- backup / starter
TABLES = ["areas", "metrics", "assessments", "actions", "quests", "milestones", "events"]


@app.get("/api/export", dependencies=[Depends(require_auth)])
def export_all():
    with connect() as c:
        return {t: rows(c.execute(f"SELECT * FROM {t}")) for t in TABLES} | {"exported_at": iso()}


@app.post("/api/import", dependencies=[Depends(require_auth)])
async def import_all(request: Request):
    data = await request.json()
    with connect() as c:
        c.execute("PRAGMA foreign_keys = OFF")
        for t in reversed(TABLES):
            c.execute(f"DELETE FROM {t}")
        for t in TABLES:
            cols = [r[1] for r in c.execute(f"PRAGMA table_info({t})")]
            for r in data.get(t, []):
                keys = [k for k in r if k in cols]
                c.execute(f"INSERT INTO {t}({','.join(keys)}) VALUES ({','.join('?' * len(keys))})",
                          [r[k] for k in keys])
        for a in data.get("areas", []):
            if "quest_xp" not in a:  # backup from before the 60/40 split: treat its XP as quest XP
                c.execute("UPDATE areas SET quest_xp=? WHERE id=?",
                          (game.clamp_quest_xp(a.get("xp", 0)), a["id"]))
        for (aid,) in c.execute("SELECT id FROM areas").fetchall():
            sync_area(c, aid)
    return {"ok": True}


STARTER = [
    ("Work & Consistency", "focus", "#fcba43", "Showing up, deep work, finishing what I start",
     [("Deep work block (90 min)", 30), ("Hit daily top-3 priorities", 40), ("Planned tomorrow", 10),
      ("Procrastinated 1h+", -25), ("Missed a deadline", -60)]),
    ("Skills", "spark", "#ba93fb", "Learning and practising skills",
     [("Study/practice 30 min", 20), ("Finished a course module", 50), ("Built/shipped something", 80),
      ("Doom-scrolled 1h+", -20)]),
    ("Physique", "strength", "#4ddae9", "Strength, cardio, nutrition, sleep",
     [("Workout", 40), ("Cardio 30 min", 25), ("Hit protein target", 15), ("Slept 7h+", 15),
      ("Junk food binge", -25), ("Slept under 6h", -15), ("Skipped planned workout", -30)]),
    ("Relationships", "link", "#f886bb", "Family, friends, partner, network",
     [("Quality time (phone away)", 30), ("Reached out to a friend", 15), ("Helped someone", 20),
      ("Lost temper / was rude", -30), ("Ignored messages for days", -15)]),
]


def _norm(name: str) -> str:
    """Loose name match, so 'Work&Consistency' or 'work and consistency' finds the starter area."""
    n = name.lower().replace("&", " and ")
    return "".join(ch for ch in n.replace(" and ", " ") if ch.isalnum())


@app.post("/api/starter", dependencies=[Depends(require_auth)])
def load_starter():
    """Bring back the starter areas and their example XP actions.

    A missing starter area is re-created. An area that already exists under that name (also one
    re-created by hand) keeps its XP and gets back any starter action it lacks."""
    with connect() as c:
        have = {_norm(r["name"]): r["id"] for r in c.execute("SELECT id, name FROM areas ORDER BY id")}
        added, actions_added = [], 0
        for i, (name, icon, color, desc, acts) in enumerate(STARTER):
            aid = have.get(_norm(name))
            if aid is None:
                aid = c.execute("INSERT INTO areas(name, icon, color, description, sort, created_at) VALUES (?,?,?,?,?,?)",
                                (name, icon, color, desc, i, iso())).lastrowid
                added.append(name)
            existing = {r[0].strip().lower() for r in
                        c.execute("SELECT name FROM actions WHERE area_id=? AND active=1", (aid,))}
            for an, xp in acts:
                if an.lower() not in existing:
                    c.execute("INSERT INTO actions(area_id, name, xp) VALUES (?,?,?)", (aid, an, xp))
                    actions_added += 1
        if not added and not actions_added:
            raise HTTPException(409, "All starter areas and actions already exist")
    return {"ok": True, "added": added, "actions_added": actions_added}


class ResetIn(BaseModel):
    area_id: Optional[int] = None  # None = every area


@app.post("/api/reset-xp", dependencies=[Depends(require_auth)])
def reset_xp(body: ResetIn):
    """Put XP back to 0 (level 0): clears logged entries, start/quest XP and achieved milestones.

    Areas, actions, quests, milestone definitions, metrics and assessment history are kept."""
    with connect() as c:
        if body.area_id is None:
            ids = [r[0] for r in c.execute("SELECT id FROM areas")]
            c.execute("DELETE FROM events")
        else:
            if not c.execute("SELECT 1 FROM areas WHERE id=?", (body.area_id,)).fetchone():
                raise HTTPException(404, "Area not found")
            ids = [body.area_id]
            c.execute("DELETE FROM events WHERE area_id=?", (body.area_id,))
        for aid in ids:
            c.execute("UPDATE areas SET base_xp=0, quest_xp=0 WHERE id=?", (aid,))
            c.execute("UPDATE milestones SET achieved_at=NULL WHERE area_id=?", (aid,))
            sync_area(c, aid)
    return {"ok": True, "areas": len(ids)}


@app.get("/api/health")
def health():
    """Liveness check for Docker / Easypanel. No auth, no data in the response."""
    try:
        api_v2.store.schema_version()
    except Exception:
        raise HTTPException(503, "Store unavailable")
    return {"ok": True}


# ---------------------------------------------------------------- frontend
app.mount("/static", StaticFiles(directory=STATIC), name="static")


@app.get("/")
def index():
    return FileResponse(STATIC / "index.html")
