# Deploy LifeQuest on Easypanel

LifeQuest runs as one Easypanel **App** service built from this GitHub repo's `Dockerfile`.
All data lives in one persistent volume mounted at `/data`. Nobody needs your VPS password:
you do every step below in your own Easypanel dashboard.

## What gets stored where

| Path in the container | What it is |
|---|---|
| `/data/lifequest-v2.db` | The v2 event log (SQLite, WAL mode): every entry you log, plus metrics, milestones, quests and settings. |
| `/data/backups/lifequest-YYYYMMDD-HHMMSS.db` | Automatic daily copies, newest 30 kept. |
| `/data/lifequest.db` | The v1 app's database (still served at `/` until the v2 screens replace it). |

Entries are append-only: the database refuses to edit or delete them, and undo only marks an entry as voided.
That's what lets rule changes re-flow history without losing anything.

## 1. Let Easypanel read the private repo (once)

1. On GitHub, create a **fine-grained token**: Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token.
   - Repository access: **Only select repositories** → `samuelparafita-ops/levelup`.
   - Permissions: **Contents: Read-only**, **Metadata: Read-only**. Add **Webhooks: Read and write** if you want auto-deploy on every push, and **Commit statuses: Read and write** if you want deploy status shown on GitHub.
2. In Easypanel: **Settings → Github**, paste the token and save. Keep the token out of chat and out of the repo.

## 2. Create the service

1. Easypanel → **Create project** (e.g. `lifequest`) → **+ Service** → **App**, name it `lifequest`.
2. **Source** tab → **GitHub**:
   - Owner: `samuelparafita-ops`, Repository: `levelup`, Branch: `main`, Build path: `/`.
3. **Build** → **Dockerfile** (file: `Dockerfile`).

## 3. Environment

**Environment** tab, paste and fill in:

```
LIFEQUEST_PASSWORD=<a long password you choose>
LIFEQUEST_SECRET=<64 random hex characters>
LIFEQUEST_SECURE_COOKIE=1
```

- `LIFEQUEST_PASSWORD` is required. The container refuses to start without it, so the app is never public without a login.
- `LIFEQUEST_SECRET` signs your login cookie. Generate one with `openssl rand -hex 32` on any computer, or a password manager's 64-char generator. Changing it logs you out everywhere.

Optional (defaults are fine):

| Variable | Default | Meaning |
|---|---|---|
| `LIFEQUEST_TZ` | `Europe/Madrid` | Day and week boundaries |
| `LIFEQUEST_BACKUP_KEEP` | `30` | How many automatic backups to keep (`0` turns them off) |
| `LIFEQUEST_BACKUP_EVERY_HOURS` | `24` | How often to take one |

## 4. Persistent storage (don't skip)

**Storage** tab → **Add Volume**:
- Name: `lifequest-data`
- Mount path: `/data`

Without this volume every redeploy starts from an empty database.

## 5. Domain and HTTPS

**Domains** tab → add a domain:
- Use the free domain Easypanel suggests, or your own (first point its DNS **A record** to `187.124.50.216`).
- HTTPS on; **Port: 8000** (the port the app listens on inside the container).

## 6. Deploy and check

1. Click **Deploy** and watch the build log until it finishes.
2. Open `https://<your-domain>/api/health` → should show `{"ok":true}`.
3. Open `https://<your-domain>/`, log in with your password.
4. Open `https://<your-domain>/api/v2/status` (while logged in) → shows the schema version, entry count, latest backup and `"integrity_ok": true`.

To ship new code later: merge to `main`, then **Deploy** (or turn on **Auto Deploy** in the Source tab).
The volume, and so all your data, stays across deploys.

## Backups and restore

- **Automatic:** a consistent copy is written to `/data/backups/` every 24 h; the newest 30 are kept.
  These protect against bad writes and bugs, but they sit on the same disk as the live data.
- **Off-server copy (recommended weekly):** while logged in, open `https://<your-domain>/api/v2/backup`
  to download the whole database as one file, and keep it somewhere else (cloud drive, laptop).
  `https://<your-domain>/api/v2/export` gives the same data as readable JSON.
- **Back up now:** `POST /api/v2/backups` (or use the API docs page at `/docs`).
- **Restore from a `.db` file:** stop the service in Easypanel, replace `/data/lifequest-v2.db` in the
  volume with the backup file (Easypanel's volume file browser, or `docker cp` over SSH), delete any
  `lifequest-v2.db-wal` / `-shm` files next to it, then start the service again.
- **Restore from a JSON export:** on a fresh, empty volume, `POST` the JSON to `/api/v2/import`.
  It refuses to run when entries already exist, so it can never overwrite history.

## API quick reference (v2 store)

All under `/api/v2`, login cookie required (`POST /api/login` with `{"password": "..."}`). Interactive docs at `/docs`.

| Method | Path | Does |
|---|---|---|
| POST | `/entries` | Append an entry: `{"stat":"books","type":"log","amount":40,"note":"Dune","occurred_on":"2026-12-10"}` |
| GET | `/entries` | List; filters `stat`, `type`, `since`, `until`, `include_voided`, `limit`, `offset`, `newest_first` |
| GET | `/entries/{id}` | One entry |
| POST | `/entries/{id}/void` | Undo (marks voided, keeps the row) |
| GET | `/export` · POST `/import` | JSON backup / restore into an empty store |
| GET | `/backup` | Download the database file |
| GET · POST | `/backups` | List / take a server-side backup |
| GET | `/status` | Schema version, counts, latest backup, integrity check |

Stat keys: `looks strength endurance books learning decisions meditation breathwork nature_walks business outreach deals family sex love_life joy consistency drifting`.
Entry types: `log measure step checkin decision_good decision_bad drift quest baseline`.
