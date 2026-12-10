# LifeQuest — gamified life tracker

Self-hosted web app (FastAPI + SQLite, no build step). Works on phone and desktop; add it to your home screen.

## How the game works
- **Areas**: the parts of life you level up (starter set: Work & Consistency, Skills, Physique, Relationships).
- **Levels 0–100 per area.** Overall level = average of all areas.
- **Metrics** define what level 0 and level 100 mean, e.g. *Bench 1RM: 0 = 20 kg, 100 = 160 kg*.
  Lower-is-better metrics (body fat, screen time) just put the bigger number at level 0. Each metric has a weight.
- **Assessment**: enter current values → each metric is scored 0–100 on the line between its anchors →
  area level = weighted average. The first assessment sets your starting level. Later ones can *recalibrate*
  (game level jumps to the measured level) or *record only* (keep your XP level, track real progress).
- **XP**: reaching level L needs 10·L² total XP (L10 = 1,000 · L50 = 25,000 · L100 = 100,000). Higher levels are harder.
- **Actions**: one-tap log, positive or negative XP. You can lose levels. Everything can be undone (↶).
- **Quests**: daily / weekly / one-off, with a reward and an optional penalty if failed.
- **Milestones**: unlock automatically at an area level or when a metric hits a target, and give bonus XP.
- **Streak**: consecutive days with at least one positive action or quest.
- **Backup**: Setup → Download backup (JSON) / Restore.

## Run locally
    pip install -r requirements.txt
    uvicorn app.main:app --reload     # http://localhost:8000

## Deploy on Easypanel
See [docs/deploy-easypanel.md](docs/deploy-easypanel.md): GitHub source, Dockerfile build, a volume at `/data`,
three env vars, done. It also covers backups, restore and the v2 storage API.

## Deploy on a VPS (plain Docker)
    git clone <this repo> lifequest && cd lifequest
    echo "LIFEQUEST_PASSWORD=choose-a-strong-password" > .env
    echo "LIFEQUEST_SECRET=$(openssl rand -hex 32)" >> .env
    docker compose up -d --build

The app listens on 127.0.0.1:8000. Put Caddy in front for HTTPS (see `Caddyfile.example`).
Data lives in `./data/` (`lifequest-v2.db` is the v2 event log, `backups/` holds daily copies).

### Settings (env vars)
| Var | Default | Meaning |
|---|---|---|
| LIFEQUEST_PASSWORD | (empty = no login) | Login password. Always set it on a public server. |
| LIFEQUEST_SECRET | derived from password | Session signing key |
| LIFEQUEST_TZ | Europe/Madrid | Day/week boundaries for quests and streaks |
| LIFEQUEST_DB | data/lifequest.db | SQLite path |
| LIFEQUEST_SECURE_COOKIE | 0 | Set 1 when served over HTTPS |
| LIFEQUEST_DATA_DIR | data | Folder for the v2 store and backups (`/data` in Docker) |
| LIFEQUEST_STORE_DB | DATA_DIR/lifequest-v2.db | v2 event-log SQLite path |
| LIFEQUEST_BACKUP_DIR | DATA_DIR/backups | Automatic backup folder |
| LIFEQUEST_BACKUP_KEEP | 30 | Backups kept (0 = off) |
| LIFEQUEST_BACKUP_EVERY_HOURS | 24 | Backup interval |
| LIFEQUEST_REQUIRE_PASSWORD | 0 (1 in Docker) | Refuse to start without LIFEQUEST_PASSWORD |

## API
All features are available as JSON under `/api` (see `/docs`), so scripts or Claude can log actions too.

## Tests
    pytest -q
