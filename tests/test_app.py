import importlib
import os

import pytest
from fastapi.testclient import TestClient

from app import game


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("LIFEQUEST_DB", str(tmp_path / "t.db"))
    monkeypatch.setenv("LIFEQUEST_PASSWORD", "")
    import app.main as m
    importlib.reload(m)
    return TestClient(m.app)


def test_curve():
    assert game.xp_for_level(10) == 1000
    assert game.level_from_xp(999) == 9
    assert game.level_from_xp(1000) == 10
    assert game.level_from_xp(10**9) == 100
    p = game.progress(1050)
    assert p["level"] == 10 and p["into_level"] == 50 and p["level_span"] == 210


def test_metric_score_directions():
    assert game.metric_score(90, 20, 160) == 50
    assert game.metric_score(500, 20, 160) == 100
    # lower is better: body fat 30% = 0, 8% = 100
    assert game.metric_score(19, 30, 8) == 50
    assert game.metric_score(40, 30, 8) == 0


def test_full_flow(client):
    assert client.post("/api/starter").status_code == 200
    s = client.get("/api/state").json()
    assert len(s["areas"]) == 4
    phys = next(a for a in s["areas"] if a["name"] == "Physique")

    # metrics + assessment sets starting level
    m1 = client.post("/api/metrics", json={"area_id": phys["id"], "name": "Bench 1RM", "unit": "kg",
                                           "level0_value": 20, "level100_value": 160}).json()["id"]
    m2 = client.post("/api/metrics", json={"area_id": phys["id"], "name": "Body fat", "unit": "%",
                                           "level0_value": 30, "level100_value": 8, "weight": 1}).json()["id"]
    r = client.post("/api/assessment", json={"area_id": phys["id"], "values": {m1: 90, m2: 19}}).json()
    assert r["level"] == 50 and r["level_after"] == 50

    # milestone that unlocks at level 51
    client.post("/api/milestones", json={"area_id": phys["id"], "title": "Lvl 51", "target_level": 51, "xp_reward": 100})
    # metric milestone
    client.post("/api/milestones", json={"area_id": phys["id"], "title": "Bench 100", "metric_id": m1, "target_value": 100})

    workout = next(a for a in s["actions"] if a["name"] == "Workout")
    # assessed at level 50 = 25,000 XP; the 75,000 left to level 100 splits into
    # 45,000 from milestones (22,500 each here) and at most 30,000 from quests/actions.
    # level 51 = 26,010 → 1,010 XP needed; 26 workouts = 1,040
    r = client.post("/api/log", json={"action_id": workout["id"], "count": 26}).json()
    assert r["level_up"] and r["xp_delta"] == 1040
    assert [m["title"] for m in r["milestones"]] == ["Lvl 51"]
    assert r["milestones"][0]["xp_reward"] == 22500
    assert r["level_after"] == game.level_from_xp(25000 + 1040 + 22500)

    # negative action
    junk = next(a for a in s["actions"] if a["name"] == "Junk food binge")
    r = client.post("/api/log", json={"action_id": junk["id"]}).json()
    assert r["xp_delta"] == -25

    # record-only assessment hits metric milestone without changing the starting point
    xp_before = next(a for a in client.get("/api/state").json()["areas"] if a["id"] == phys["id"])["xp"]
    r = client.post("/api/assessment", json={"area_id": phys["id"], "values": {m1: 100}, "set_level": False}).json()
    assert [m["title"] for m in r["milestones"]] == ["Bench 100"]
    st = client.get("/api/state").json()
    after = next(a for a in st["areas"] if a["id"] == phys["id"])
    assert after["xp"] == xp_before + 22500 == 25000 + 45000 + 1015
    assert after["milestone_xp"] == after["milestone_pool"] == 45000
    assert after["quest_cap"] == 30000
    assert st["streak"] == 1


def test_split_60_40(client):
    aid = client.post("/api/areas", json={"name": "Skills"}).json()["id"]
    m1 = client.post("/api/milestones", json={"area_id": aid, "title": "Course A"}).json()["id"]
    m2 = client.post("/api/milestones", json={"area_id": aid, "title": "Course B"}).json()["id"]
    area = lambda: next(a for a in client.get("/api/state").json()["areas"] if a["id"] == aid)

    # quests alone stop at 40% of the 100,000 XP to level 100 (= level 63)
    q = client.post("/api/quests", json={"area_id": aid, "title": "Grind", "xp_reward": 50000}).json()["id"]
    r = client.post(f"/api/quests/{q}/complete").json()
    assert r["xp_delta"] == 40000 and area()["xp"] == 40000 and area()["level"] == 63
    r = client.post("/api/log", json={"area_id": aid, "title": "More", "xp": 500}).json()
    assert r["xp_delta"] == 0

    # each milestone is worth its share of the 60%
    ms = {m["id"]: m for m in client.get("/api/state").json()["milestones"]}
    assert ms[m1]["xp_value"] == ms[m2]["xp_value"] == 30000
    r = client.post(f"/api/milestones/{m1}/achieve").json()
    assert r["xp_reward"] == 30000 and area()["xp"] == 70000
    client.post(f"/api/milestones/{m2}/achieve")
    assert area()["xp"] == 100000 and area()["level"] == 100

    # adding a milestone re-splits the pool: the two done are now worth 20,000 each
    m3 = client.post("/api/milestones", json={"area_id": aid, "title": "Course C"}).json()["id"]
    assert area()["milestone_xp"] == 40000 and area()["xp"] == 80000
    client.delete(f"/api/milestones/{m3}")
    assert area()["xp"] == 100000

    # undoing a milestone takes its share back
    ev = next(e for e in client.get("/api/state").json()["events"] if e["kind"] == "milestone" and e["ref_id"] == m2)
    client.delete(f"/api/events/{ev['id']}")
    assert area()["xp"] == 70000


def test_migrates_old_database(tmp_path, monkeypatch):
    import sqlite3
    db = tmp_path / "old.db"
    old_schema = """
    CREATE TABLE areas (id INTEGER PRIMARY KEY, name TEXT NOT NULL, icon TEXT, color TEXT, description TEXT,
      xp INTEGER NOT NULL DEFAULT 0, assessed_level REAL, sort INTEGER DEFAULT 0, created_at TEXT NOT NULL);
    CREATE TABLE milestones (id INTEGER PRIMARY KEY, area_id INTEGER, title TEXT NOT NULL, description TEXT,
      target_level INTEGER, metric_id INTEGER, target_value REAL, xp_reward INTEGER NOT NULL DEFAULT 200,
      achieved_at TEXT);
    CREATE TABLE events (id INTEGER PRIMARY KEY, area_id INTEGER, kind TEXT NOT NULL, ref_id INTEGER,
      title TEXT NOT NULL, xp_delta INTEGER NOT NULL DEFAULT 0, note TEXT DEFAULT '', created_at TEXT NOT NULL);
    INSERT INTO areas(id, name, xp, created_at) VALUES (1, 'Work', 90200, 'x');
    INSERT INTO milestones(id, area_id, title, xp_reward, achieved_at) VALUES (1, 1, 'Old', 200, 'x');
    INSERT INTO events(area_id, kind, title, xp_delta, created_at) VALUES (1, 'quest', 'q', 90000, 'x');
    INSERT INTO events(area_id, kind, ref_id, title, xp_delta, created_at) VALUES (1, 'milestone', 1, 'm', 200, 'x');
    """
    with sqlite3.connect(db) as c:
        c.executescript(old_schema)
    monkeypatch.setenv("LIFEQUEST_DB", str(db))
    monkeypatch.setenv("LIFEQUEST_PASSWORD", "")
    import app.main as m
    importlib.reload(m)
    a = TestClient(m.app).get("/api/state").json()["areas"][0]
    # quest XP capped at 40,000; the one milestone (done) is the whole 60,000 pool
    assert a["quest_xp"] == 40000 and a["milestone_xp"] == 60000 and a["xp"] == 100000


def test_quests_and_undo(client):
    aid = client.post("/api/areas", json={"name": "Work"}).json()["id"]
    q = client.post("/api/quests", json={"area_id": aid, "title": "Plan day", "recurrence": "daily",
                                         "xp_reward": 30, "xp_penalty": 20}).json()["id"]
    r = client.post(f"/api/quests/{q}/complete").json()
    assert r["xp_delta"] == 30
    assert client.post(f"/api/quests/{q}/complete").status_code == 409
    st = client.get("/api/state").json()
    assert st["quests"][0]["status"] == "done"
    # undo restores
    client.delete(f"/api/events/{r['event_id']}")
    st = client.get("/api/state").json()
    assert st["areas"][0]["xp"] == 0 and st["quests"][0]["status"] == "open"
    r = client.post(f"/api/quests/{q}/fail").json()
    assert r["xp_delta"] == 0  # floored at 0 XP
    once = client.post("/api/quests", json={"area_id": aid, "title": "Ship v1", "xp_reward": 100}).json()["id"]
    client.post(f"/api/quests/{once}/complete")
    assert all(x["id"] != once for x in client.get("/api/state").json()["quests"])


def test_export_import_roundtrip(client):
    client.post("/api/starter")
    dump = client.get("/api/export").json()
    client.post("/api/import", json={"areas": []})
    assert client.get("/api/state").json()["areas"] == []
    client.post("/api/import", json=dump)
    assert len(client.get("/api/state").json()["areas"]) == 4


def test_password(tmp_path, monkeypatch):
    monkeypatch.setenv("LIFEQUEST_DB", str(tmp_path / "p.db"))
    monkeypatch.setenv("LIFEQUEST_PASSWORD", "hunter2")
    import app.main as m
    importlib.reload(m)
    c = TestClient(m.app)
    assert c.get("/api/state").status_code == 401
    assert c.post("/api/login", json={"password": "nope"}).status_code == 401
    assert c.post("/api/login", json={"password": "hunter2"}).status_code == 200
    assert c.get("/api/state").status_code == 200


def test_restore_deleted_starter_area(client):
    client.post("/api/starter")
    areas = client.get("/api/state").json()["areas"]
    work = next(a for a in areas if a["name"] == "Work & Consistency")
    client.delete(f"/api/areas/{work['id']}")
    r = client.post("/api/starter")
    assert r.status_code == 200 and r.json()["added"] == ["Work & Consistency"]
    s = client.get("/api/state").json()
    assert sorted(a["name"] for a in s["areas"]) == sorted(["Work & Consistency", "Skills", "Physique", "Relationships"])
    new = next(a for a in s["areas"] if a["name"] == "Work & Consistency")
    assert any(x["area_id"] == new["id"] for x in s["actions"])
    assert client.post("/api/starter").status_code == 409


def test_reset_xp(client):
    client.post("/api/starter")
    s = client.get("/api/state").json()
    a, b = s["areas"][0], s["areas"][1]
    for area in (a, b):
        client.post("/api/log", json={"area_id": area["id"], "title": "oops", "xp": 500})
    assert client.post("/api/reset-xp", json={"area_id": a["id"]}).status_code == 200
    s = client.get("/api/state").json()
    xp = {x["id"]: x["xp"] for x in s["areas"]}
    assert xp[a["id"]] == 0 and xp[b["id"]] == 500
    client.post("/api/reset-xp", json={})
    s = client.get("/api/state").json()
    assert all(x["xp"] == 0 and x["level"] == 0 for x in s["areas"])
    assert s["events"] == [] and s["xp_today"] == 0
    assert client.post("/api/reset-xp", json={"area_id": 9999}).status_code == 404


def test_restore_fills_actions_for_hand_made_area(client):
    client.post("/api/starter")
    s = client.get("/api/state").json()
    work = next(a for a in s["areas"] if a["name"] == "Work & Consistency")
    client.delete(f"/api/areas/{work['id']}")
    aid = client.post("/api/areas", json={"name": "Work&Consistency"}).json()["id"]
    r = client.post("/api/starter").json()
    assert r["added"] == [] and r["actions_added"] == 5
    s = client.get("/api/state").json()
    assert len(s["areas"]) == 4
    assert len([x for x in s["actions"] if x["area_id"] == aid]) == 5
    assert client.post("/api/starter").status_code == 409
