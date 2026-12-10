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
    # level 50 = 25000, level 51 = 26010 → 1010 XP needed; 26 workouts = 1040
    r = client.post("/api/log", json={"action_id": workout["id"], "count": 26}).json()
    assert r["level_up"] and r["level_after"] == 51
    assert [m["title"] for m in r["milestones"]] == ["Lvl 51"]

    # negative action
    junk = next(a for a in s["actions"] if a["name"] == "Junk food binge")
    r = client.post("/api/log", json={"action_id": junk["id"]}).json()
    assert r["xp_delta"] == -25

    # record-only assessment hits metric milestone without changing game xp
    xp_before = next(a for a in client.get("/api/state").json()["areas"] if a["id"] == phys["id"])["xp"]
    r = client.post("/api/assessment", json={"area_id": phys["id"], "values": {m1: 100}, "set_level": False}).json()
    assert [m["title"] for m in r["milestones"]] == ["Bench 100"]
    st = client.get("/api/state").json()
    after = next(a for a in st["areas"] if a["id"] == phys["id"])
    assert after["xp"] == xp_before + 200
    assert st["streak"] == 1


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
