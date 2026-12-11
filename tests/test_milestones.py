import importlib
import sqlite3

import pytest
from fastapi.testclient import TestClient


def make_client(db, monkeypatch):
    monkeypatch.setenv("LIFEQUEST_DB", str(db))
    monkeypatch.setenv("LIFEQUEST_PASSWORD", "")
    import app.main as m
    importlib.reload(m)
    return TestClient(m.app), m


@pytest.fixture
def client(tmp_path, monkeypatch):
    return make_client(tmp_path / "t.db", monkeypatch)[0]


def area(state, name):
    return next(a for a in state["areas"] if a["name"] == name)


def metric(state, key):
    return next(m for a in state["areas"] for m in a["metrics"] if m["key"] == key)


def test_pack_seeds_values_and_milestones(client):
    client.post("/api/starter")
    r = client.post("/api/milestones/pack").json()
    assert r["areas_added"] == ["Money"]
    assert r["metrics_added"] == 15
    s = client.get("/api/state").json()
    bench = metric(s, "bench")
    assert bench["current_value"] == 85 and bench["level100_value"] == 150
    assert [h[2] for h in bench["history"]] == [85] and bench["history"][0][1] == s["today"]
    run = metric(s, "run_1k")
    assert run["fmt"] == "time" and run["current_value"] == 300
    titles = {m["title"] for m in s["milestones"]}
    assert {"Bench press 100 kg", "1 km run in 3:30", "Body fat 12%", "Earn €100,000 in a month",
            "First deal closed", "10 books read (4,000 pages)"} <= titles
    assert not any(m["achieved_at"] for m in s["milestones"])
    assert area(s, "Money")["icon"] == "gem"
    # a second run adds nothing
    assert client.post("/api/milestones/pack").status_code == 409


def test_pack_reuses_hand_made_metric(client):
    client.post("/api/starter")
    phys = area(client.get("/api/state").json(), "Physique")
    mid = client.post("/api/metrics", json={"area_id": phys["id"], "name": "Bench 1RM", "unit": "kg",
                                            "level0_value": 80, "level100_value": 150}).json()["id"]
    client.post("/api/milestones", json={"area_id": phys["id"], "title": "My bench 100", "metric_id": mid,
                                         "target_value": 100})
    client.post("/api/milestones/pack")
    s = client.get("/api/state").json()
    benches = [m for m in area(s, "Physique")["metrics"] if "ench" in m["name"]]
    assert len(benches) == 1 and benches[0]["key"] == "bench" and benches[0]["level0_value"] == 80
    bench_ms = [m for m in s["milestones"] if m["metric_id"] == mid]
    assert sorted(m["target_value"] for m in bench_ms) == [100, 120, 140, 150]


def test_value_updates_reach_and_undo_milestones(client):
    client.post("/api/starter")
    client.post("/api/milestones/pack")
    s = client.get("/api/state").json()
    bench = metric(s, "bench")
    r = client.post(f"/api/metrics/{bench['id']}/values", json={"value": 102.5}).json()
    assert [m["title"] for m in r["milestones"]] == ["Bench press 100 kg"]
    assert r["xp_delta"] > 0 and r["current_value"] == 102.5
    # same day again replaces the value; a lower one takes the milestone back
    r = client.post(f"/api/metrics/{bench['id']}/values", json={"value": 95}).json()
    s = client.get("/api/state").json()
    assert [h[2] for h in metric(s, "bench")["history"]] == [95]
    assert not next(m for m in s["milestones"] if m["title"] == "Bench press 100 kg")["achieved_at"]
    assert r["xp_delta"] < 0
    assert not any(e["kind"] == "milestone" for e in s["events"])

    # past days build the long-term line; best value ever keeps a milestone
    client.post(f"/api/metrics/{bench['id']}/values", json={"value": 100, "day": "2026-01-05"})
    s = client.get("/api/state").json()
    hist = metric(s, "bench")["history"]
    assert [h[1] for h in hist][0] == "2026-01-05" and metric(s, "bench")["current_value"] == 95
    assert next(m for m in s["milestones"] if m["title"] == "Bench press 100 kg")["achieved_at"]
    # deleting that value removes it again
    client.delete(f"/api/metric-values/{hist[0][0]}")
    s = client.get("/api/state").json()
    assert not next(m for m in s["milestones"] if m["title"] == "Bench press 100 kg")["achieved_at"]
    assert client.post(f"/api/metrics/{bench['id']}/values", json={"value": 1, "day": "2999-01-01"}).status_code == 400


def test_lower_is_better_and_running_totals(client):
    client.post("/api/starter")
    client.post("/api/milestones/pack")
    s = client.get("/api/state").json()
    run = metric(s, "run_1k")
    r = client.post(f"/api/metrics/{run['id']}/values", json={"value": 238}).json()
    assert [m["title"] for m in r["milestones"]] == ["1 km run in 4:00"]

    deals = metric(s, "deals")
    client.post(f"/api/metrics/{deals['id']}/values", json={"add": 1, "day": "2026-12-01"})
    r = client.post(f"/api/metrics/{deals['id']}/values", json={"add": 1}).json()
    assert r["current_value"] == 2
    assert {m["title"] for m in r["milestones"]} == {"2 deals closed"}
    # adding to an earlier day moves the later totals up too
    client.post(f"/api/metrics/{deals['id']}/values", json={"add": 1, "day": "2026-11-01"})
    s = client.get("/api/state").json()
    assert [h[2] for h in metric(s, "deals")["history"]] == [1, 2, 3]


def test_pack_runs_once_on_startup_for_existing_data(tmp_path, monkeypatch):
    db = tmp_path / "live.db"
    c, _ = make_client(db, monkeypatch)
    c.post("/api/starter")
    assert not c.get("/api/state").json()["milestones"]
    c, _ = make_client(db, monkeypatch)  # redeploy
    s = c.get("/api/state").json()
    assert len(s["milestones"]) > 30 and any(a["name"] == "Money" for a in s["areas"])
    gone = s["milestones"][0]["id"]
    c.delete(f"/api/milestones/{gone}")
    c, _ = make_client(db, monkeypatch)  # a later redeploy doesn't bring back what was deleted
    assert all(m["id"] != gone for m in c.get("/api/state").json()["milestones"])


def test_old_database_gets_history_columns(tmp_path, monkeypatch):
    db = tmp_path / "old.db"
    with sqlite3.connect(db) as c:
        c.executescript("""
        CREATE TABLE areas (id INTEGER PRIMARY KEY, name TEXT NOT NULL, icon TEXT, color TEXT, description TEXT,
          xp INTEGER NOT NULL DEFAULT 0, assessed_level REAL, sort INTEGER DEFAULT 0, created_at TEXT NOT NULL,
          base_xp INTEGER NOT NULL DEFAULT 0, quest_xp INTEGER NOT NULL DEFAULT 0);
        CREATE TABLE metrics (id INTEGER PRIMARY KEY, area_id INTEGER NOT NULL, name TEXT NOT NULL, unit TEXT,
          level0_value REAL NOT NULL, level100_value REAL NOT NULL, level0_label TEXT, level100_label TEXT,
          weight REAL NOT NULL DEFAULT 1, current_value REAL);
        CREATE TABLE milestones (id INTEGER PRIMARY KEY, area_id INTEGER, title TEXT NOT NULL, description TEXT,
          target_level INTEGER, metric_id INTEGER, target_value REAL, xp_reward INTEGER NOT NULL DEFAULT 200,
          achieved_at TEXT, weight REAL NOT NULL DEFAULT 1);
        INSERT INTO areas(id, name, created_at) VALUES (1, 'Physique', '2026-12-10T10:00:00+01:00');
        INSERT INTO metrics(area_id, name, unit, level0_value, level100_value, current_value)
          VALUES (1, 'Squat', 'kg', 110, 180, 120);
        """)
    c, _ = make_client(db, monkeypatch)
    s = c.get("/api/state").json()
    squat = metric(s, "squat")
    assert squat["current_value"] == 120 and [h[2] for h in squat["history"]] == [120]


def test_daily_checkin_once_per_day_and_streak(tmp_path, monkeypatch):
    from datetime import datetime, timedelta
    client, m = make_client(tmp_path / "c.db", monkeypatch)
    day = [datetime(2026, 12, 10, 23, 58, tzinfo=m.TZ)]
    monkeypatch.setattr(m, "now", lambda: day[0])
    client.post("/api/starter")

    r = client.post("/api/checkin")
    assert r.status_code == 200 and r.json()["streak"] == 1
    assert r.json()["xp_delta"] == m.CHECKIN_XP == 45
    assert client.post("/api/checkin").status_code == 409  # same day
    s = client.get("/api/state").json()
    assert s["checkin"]["done_today"] and s["streak"] == 1
    assert area(s, "Work & Consistency")["id"] == s["checkin"]["area_id"]

    day[0] += timedelta(minutes=3)  # 00:01, a new day: check-in open again, streak kept
    s = client.get("/api/state").json()
    assert not s["checkin"]["done_today"] and s["streak"] == 1
    assert client.post("/api/checkin").json()["streak"] == 2
    met = metric(client.get("/api/state").json(), "checkin_streak")
    assert [h[1:] for h in met["history"]][-2:] == [["2026-12-10", 1], ["2026-12-11", 2]]

    day[0] += timedelta(days=2)  # skipped a whole day: streak is gone
    assert client.get("/api/state").json()["streak"] == 0


def test_any_logged_entry_keeps_the_streak(tmp_path, monkeypatch):
    from datetime import datetime, timedelta
    client, m = make_client(tmp_path / "d.db", monkeypatch)
    day = [datetime(2026, 12, 10, 12, 0, tzinfo=m.TZ)]
    monkeypatch.setattr(m, "now", lambda: day[0])
    client.post("/api/starter")
    s = client.get("/api/state").json()
    act = next(a for a in s["actions"] if a["xp"] > 0)
    client.post("/api/log", json={"action_id": act["id"]})
    day[0] += timedelta(days=1)
    assert client.get("/api/state").json()["streak"] == 1  # used it yesterday


def test_undo_checkin(client):
    client.post("/api/starter")
    r = client.post("/api/checkin").json()
    client.delete(f"/api/events/{r['event_id']}")
    s = client.get("/api/state").json()
    assert not s["checkin"]["done_today"]
    assert client.post("/api/checkin").status_code == 200
