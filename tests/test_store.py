import importlib
import sqlite3

import pytest
from fastapi.testclient import TestClient

from app import store as st


@pytest.fixture
def s(tmp_path):
    return st.Store(tmp_path / "s.db")


def test_schema_created_and_versioned(s):
    assert s.schema_version() == st.SCHEMA_VERSION
    # Re-opening an existing store is a no-op migration.
    assert st.Store(s.path).schema_version() == st.SCHEMA_VERSION


def test_refuses_newer_schema(tmp_path):
    p = tmp_path / "x.db"
    with sqlite3.connect(p) as c:
        c.execute(f"PRAGMA user_version = {st.SCHEMA_VERSION + 1}")
    with pytest.raises(RuntimeError):
        st.Store(p)


def test_add_and_list_in_replay_order(s):
    b = s.add_entry("books", "log", 50, occurred_on="2026-12-09", note="Dune")
    a = s.add_entry("meditation", "log", 20, occurred_on="2026-12-08")
    c = s.add_entry("strength", "measure", 100, metric="bench_1rm", occurred_on="2026-12-09")
    assert [e["id"] for e in s.list_entries()] == [a["id"], b["id"], c["id"]]
    assert [e["id"] for e in s.list_entries(stat="books")] == [b["id"]]
    assert [e["id"] for e in s.list_entries(since="2026-12-09", newest_first=True)] == [c["id"], b["id"]]
    assert b["created_at"].endswith("+00:00") and b["source"] == "app" and b["note"] == "Dune"


def test_defaults(s):
    e = s.add_entry("consistency", "checkin")
    assert e["amount"] == 1 and e["occurred_on"] == s.today()


@pytest.mark.parametrize("args,kw", [
    (("nope", "log", 1), {}),
    (("books", "nope", 1), {}),
    (("books", "log"), {}),
    (("books", "log", -5), {}),
    (("books", "log", float("nan")), {}),
    (("strength", "measure", 100), {}),
    (("strength", "measure", 100), {"metric": "Bench Press"}),
    (("books", "log", 5), {"occurred_on": "10/12/2026"}),
])
def test_validation(s, args, kw):
    with pytest.raises(st.StoreError):
        s.add_entry(*args, **kw)


def test_one_checkin_per_day(s):
    s.add_entry("consistency", "checkin", occurred_on="2026-12-10")
    with pytest.raises(st.StoreError):
        s.add_entry("consistency", "checkin", occurred_on="2026-12-10")
    s.add_entry("consistency", "checkin", occurred_on="2026-12-11")


def test_void_hides_but_keeps(s):
    e = s.add_entry("books", "log", 10)
    v = s.void_entry(e["id"])
    assert v["voided_at"]
    assert s.list_entries() == []
    assert len(s.list_entries(include_voided=True)) == 1
    with pytest.raises(st.StoreError):
        s.void_entry(e["id"])
    with pytest.raises(KeyError):
        s.void_entry(999)


def test_voided_checkin_can_be_redone(s):
    e = s.add_entry("consistency", "checkin", occurred_on="2026-12-10")
    s.void_entry(e["id"])
    s.add_entry("consistency", "checkin", occurred_on="2026-12-10")


def test_database_enforces_append_only(s):
    e = s.add_entry("books", "log", 10)
    with s.connect() as c:
        with pytest.raises(sqlite3.IntegrityError):
            c.execute("UPDATE entries SET amount=999 WHERE id=?", (e["id"],))
        with pytest.raises(sqlite3.IntegrityError):
            c.execute("DELETE FROM entries WHERE id=?", (e["id"],))
        c.execute("UPDATE entries SET voided_at='x' WHERE id=?", (e["id"],))
        with pytest.raises(sqlite3.IntegrityError):
            c.execute("UPDATE entries SET voided_at=NULL WHERE id=?", (e["id"],))


def test_caches_invalidated_on_change(s):
    s.put_config("milestones", {"key": "b100", "stat": "strength", "title": "Bench 100",
                                "condition": {"metric": "bench_1rm", "target": 100}})
    s.write_cache([{"day": "2026-12-10", "stat": "books", "xp": 1, "level": 0.1}],
                  [{"week_start": "2026-12-07", "earned_xp": 1, "areas_improved": ["mind"], "bonus_xp": 0.5,
                    "split": {"books": 0.5}}])
    with s.connect() as c:
        c.execute("UPDATE milestones SET achieved_at='2026-12-10'")
    assert len(s.get_config("snapshots")) == 1
    s.add_entry("books", "log", 10)
    assert s.get_config("snapshots") == [] and s.get_config("bonuses") == []
    assert s.get_config("milestones")[0]["achieved_at"] is None


def test_settings_roundtrip(s):
    s.set_setting("start_date", "2026-12-10")
    assert s.get_setting("start_date") == "2026-12-10"
    assert s.get_setting("missing", 7) == 7


def test_export_import_roundtrip(s, tmp_path):
    s.put_config("metrics", {"key": "bench_1rm", "stat": "strength", "name": "Bench press 1RM", "unit": "kg",
                             "level0_value": 85, "level100_value": 150})
    e = s.add_entry("books", "log", 10)
    s.void_entry(s.add_entry("joy", "log", 1)["id"])
    data = s.export_json()
    fresh = st.Store(tmp_path / "fresh.db")
    assert fresh.import_json(data)["entries"] == 2
    assert fresh.list_entries(include_voided=True) == s.list_entries(include_voided=True)
    assert fresh.get_config("metrics") == s.get_config("metrics")
    with pytest.raises(st.StoreError):  # never overwrites existing history
        fresh.import_json(data)
    assert fresh.get_entry(e["id"])["amount"] == 10


def test_backup_and_rotation(s, tmp_path):
    s.add_entry("books", "log", 10)
    d = tmp_path / "backups"
    for _ in range(4):
        p = s.backup_to(d / f"lifequest-2026121{_}-000000.db")
    st.prune_backups(d, keep=2)
    files = st.list_backups(d)
    assert [f.name for f in files] == ["lifequest-20261212-000000.db", "lifequest-20261213-000000.db"]
    copy = st.Store(files[-1])
    assert copy.count_entries() == 1 and copy.integrity_ok()
    assert not st.backup_due(d, st.timedelta(hours=24))


# ---------------------------------------------------------------- HTTP
@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("LIFEQUEST_DB", str(tmp_path / "v1.db"))
    monkeypatch.setenv("LIFEQUEST_DATA_DIR", str(tmp_path))
    monkeypatch.delenv("LIFEQUEST_STORE_DB", raising=False)
    monkeypatch.delenv("LIFEQUEST_BACKUP_DIR", raising=False)
    monkeypatch.setenv("LIFEQUEST_BACKUP_KEEP", "0")
    monkeypatch.setenv("LIFEQUEST_PASSWORD", "pw")
    import app.api_v2 as v2
    import app.main as m
    importlib.reload(v2)
    importlib.reload(m)
    return TestClient(m.app)


def test_api_requires_login(client):
    assert client.get("/api/v2/entries").status_code == 401
    assert client.get("/api/health").json() == {"ok": True}


def test_api_flow(client):
    client.post("/api/login", json={"password": "pw"})
    r = client.post("/api/v2/entries", json={"stat": "books", "type": "log", "amount": 30, "note": "Dune"})
    assert r.status_code == 201 and r.json()["source"] == "api"
    eid = r.json()["id"]
    assert client.post("/api/v2/entries", json={"stat": "books", "type": "log"}).status_code == 400
    assert [e["id"] for e in client.get("/api/v2/entries").json()] == [eid]
    assert client.post(f"/api/v2/entries/{eid}/void").status_code == 200
    assert client.post(f"/api/v2/entries/{eid}/void").status_code == 409
    assert client.get("/api/v2/entries").json() == []
    assert client.get("/api/v2/export").json()["entries"][0]["voided_at"]
    assert client.post("/api/v2/backups").status_code == 201
    status = client.get("/api/v2/status").json()
    assert status["entries"] == 1 and status["backups"] == 1 and status["integrity_ok"]
    r = client.get("/api/v2/backup")
    assert r.status_code == 200 and r.content.startswith(b"SQLite format 3")
