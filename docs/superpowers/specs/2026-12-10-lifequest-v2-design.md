# LifeQuest v2 — game design and data

Status: draft for Samu's approval · 2026-12-10
Builds on: LifeQuest v1 on `main` (FastAPI + SQLite + vanilla JS, Docker Compose).

Marks used below: **[Samu]** = decided by Samu. **[call]** = Claude's call, open to correction.

## 1. Intent

Samu wants to run their life like a video game character sheet. Real actions (reading, meditating, lifting, closing deals, checking in every day) earn XP in specific stats. Drifting into short-term gratification costs XP. Every stat runs from level 0 to level 100, and level 100 means the real-world target is reached. It should be hard. The point is to see honest progress in every area at a glance and to feel the pull to keep every area moving each week.

### Goals
- One character sheet: 7 areas, 17 stats, 1 overall level, plus the Demonic path as the enemy.
- Big, satisfying numbers: a fully committed day gives thousands of XP. **[Samu]**
- Every point traceable: you can see which entry earned or cost it.
- Rules can be tuned later without losing history.

### Non-goals
- Multiple users, social features, leaderboards.
- Automatic imports (wearables, bank, calendar). Everything is logged by hand or via the API.
- Notifications and reminders (possible later).

### Anti-goals (failure even if it works)
- Level 100 reachable without real work. (Critical-hit bonuses can shorten the path to 100 by up to a third; Samu chose that, see section 6.)
- Losing logged history, or a rule change silently corrupting old XP.
- Logging taking more than a few taps a day.

## 2. Structure

| Area | Stats | Kind |
|---|---|---|
| Body | Looks, Strength, Endurance | measured |
| Mind | Books, Learning, Decisions | earned |
| Soul | Meditation, Breathwork, Nature walks | earned (minutes), decays |
| Money | Business | measured |
| | Outreach, Deals | earned |
| Relationships | Family, Sex, Love life | level steps |
| Joy | Activities | earned, decays weekly |
| Consistency | Consistency | daily check-in, decays |
| Demonic path | Drifting | enemy, fed by drain |

- **Stat level**: 0–100, one per stat. **[Samu]**
- **Area level** = average of its stats. **[call]**
- **Overall level** = median of the 17 stat levels (Demonic path excluded). **[Samu]** Shown as at most 99 until every stat is 100, because Samu wants level 100 to require everything. **[call, resolves a conflict between median and "100 needs all"]**
- Levels are shown with one decimal (e.g. 23.4). Integer part is the "level", the decimal is progress to the next.

## 3. The XP curve [call, accepted direction from Samu: "increasingly higher XP per level"]

Same curve for every stat:

- Total XP for level L: `XP(L) = 100 · L²`. Level 100 = 1,000,000 XP. XP is capped at 1,000,000 per stat.
- Level from XP: `L = sqrt(XP / 100)`.
- Cost of the next level from level L: `100 · (2L + 1)`. Level 0→1 costs 100; 99→100 costs 19,900.

| Level | 1 | 10 | 25 | 50 | 75 | 100 |
|---|---|---|---|---|---|---|
| Total XP | 100 | 10,000 | 62,500 | 250,000 | 562,500 | 1,000,000 |

Consequence: for "earned" stats, reaching level L takes (L/100)² of the level-100 amount. Level 50 is a quarter of the way in real units.

**"+N levels"** (used by level-step stats): new XP = `100 · (L + N)²` where L is the current exact level. Works for fractions (¼ level).

### 3.1 XP split: milestones 60%, quests 40% [Samu, 2026-12-11]
Quests were filling levels too fast, so the XP from the starting point to level 100 is split in two pools:

- **Milestones give 60%.** Each predetermined milestone is worth an equal share of the pool (a weight can make one count double). Adding a milestone re-splits the pool; undoing one takes its share back.
- **Quests and logged actions give the other 40%**, and stop there. Penalties come out of this pool.
- Level 100 needs every milestone plus a full quest pool. With quests only, an area tops out at level 63 (40% of the XP).
- An assessment sets the starting point; the split applies to the XP left between it and level 100.

Built in v1 (PR after #3). For v2 this replaces "milestones are trophies" (4.4): per-unit rates in 4.1 scale to 400,000 XP (e.g. Books 10 XP per page), and each stat needs a milestone list worth 600,000. How it applies to measured stats, whose level is the measurement, is still open.

## 4. Stats and numbers

### 4.1 Earned stats (fixed XP per unit)
Rate = 1,000,000 ÷ units needed for level 100.

| Stat | Level 100 [Samu] | XP per unit |
|---|---|---|
| Books | 40,000 pages (100 books × 400) | 2,500 per 100 pages (25 per page) |
| Learning | 400 new things learned | 2,500 each [Samu: same as 100 pages] |
| Decisions | 400 good decisions | +2,500 good, **−7,500 bad** (= 300 pages) [Samu] |
| Meditation | 9,000 min (150 h) | 111.11 per minute |
| Breathwork | 9,000 min | 111.11 per minute |
| Nature walks | 9,000 min | 111.11 per minute **[call: same as the other Soul stats]** |
| Outreach | 100 contacts | 10,000 per contact |
| Deals | 5 deals | 200,000 per deal (1st deal ≈ level 44.7) |
| Joy | 500 activities | 2,000 per activity |
| Consistency | 888 check-ins | 1,126.13 per daily check-in (one per day max) |

Pages are logged as a number (any amount), XP is pro-rata. Minutes likewise.

Example committed day: 50 pages, 20 min meditation, 10 min breathwork, 30 min walk, 1 thing learned, 1 good decision, check-in ≈ 14,000 XP.

### 4.2 Level-step stats [Samu]
| Stat | Event | Effect |
|---|---|---|
| Family | noticeable improvement | +1 level |
| Sex | each time | +¼ level |
| Love life | long-term partner found | +25 levels |
| Face (metric inside Looks) | quest "Improved skin condition" or "Facial symmetry" completed | +1 level to the Face metric, at most once per quest per 30 days **[call]** |

Self-reported; the app trusts the user. Face `step` entries carry `metric = face`, so a level-step value can live inside the measured Looks stat. **[call]**

**"Earned" in the rest of this doc** means every stat that is not measured: the per-unit stats in 4.1 and the level-step stats here. They all take part in loss averages, Drifting drain and the critical-hit share. **[call]** How Love life goes beyond 25 is open (section 10).

### 4.3 Measured stats
Each metric scores linearly between its level-0 and level-100 value (lower-is-better works by putting the bigger number at level 0), clamped to 0–100. The stat level is the average of its metrics (equal weights **[call]**). The stat's XP is shown as `100 · L²` so XP bars look the same everywhere.

| Stat | Metric | Level 0 [Samu] | Level 100 [Samu] | 1 level ≈ |
|---|---|---|---|---|
| Strength | Bench press 1RM | 85 kg | 150 kg | 0.65 kg |
| | Deadlift 1RM | 160 kg | 200 kg | 0.4 kg |
| | Squat 1RM | 110 kg | 180 kg | 0.7 kg |
| | Shoulder press 1RM | 50 kg | 90 kg | 0.4 kg |
| | Barbell row, 6 reps | 100 kg | 140 kg | 0.4 kg |
| Endurance | 1 km | 5:00 | 3:30 | 0.9 s |
| | 5 km | 35:00 | 22:00 | 7.8 s |
| | 10 km | 1:20:00 | 45:00 | 21 s |
| Looks | Body fat | 18% | 12% | 0.06% |
| | Weight | 86 kg | 90 kg | 0.04 kg |
| | Face | (level-step, see 4.2) | | |
| Business | Earnings in a month (one total per calendar month; a later entry for the same month replaces it) **[call]** | €0 | €100,000 | €1,000 |

- The lifts other than the row are assumed to be 1-rep maxes. **[call]**
- Body metrics use the **latest** measurement (you can go down). **[call]** Business uses the **best month ever** (Samu framed it as milestones). **[call]**
- Weight above 90 kg is clamped at 100 for that metric. **[call]**
- Until a metric has its first measurement it scores 0. The first measurement is the starting assessment.

### 4.4 Milestones
- **Body and Business milestones are trophies**, not extra XP, because the measured level already includes the jump; adding XP would count a PR twice. **[call]** Defaults: bench 100/120/140/150, deadlift 180/200, squat 140/160/180, shoulder press 60/70/80/90, row 120/140, 1 km 4:00/3:30, 5 km 25:00/22:00, 10 km 50:00/45:00, body fat 15%/12%, earnings €1k/5k/10k/25k/50k/100k.
- **Soul streak milestones** (7, 30, 100, 365 days in a row per stat) are trophies too, because Samu set Soul level 100 = exactly 150 hours. **[call]**
- Milestones are editable in Setup. They are **derived state**, not entries: replay decides whether each is reached and caches `achieved_at`. If an undo or rule change means one was never reached, the trophy disappears. **[call]**

## 5. Losses

"N days of XP" for a stat = N × that stat's average daily **earned** XP over the 30 days before the gap began (earned = positive XP from entries, excluding bonuses). **[call]** This avoids "3 days of XP" meaning zero right after 3 empty days. All stats floor at 0 XP.

| Rule | Trigger | Effect |
|---|---|---|
| Soul decay [Samu] | each full run of 3 consecutive local days with no entry for that Soul stat (only after its first entry) | lose 3 days of that stat's XP; repeats every further 3 days |
| Joy decay [Samu] | a Mon–Sun week with no Joy entry | lose 2 weeks of Joy XP (2 × avg weekly earned Joy XP over the 8 weeks before) **[call on the average]** |
| Consistency decay [Samu] | each full run of 3 consecutive days with no check-in | Consistency XP × 0.5 |
| Bad decision [Samu] | logged | −7,500 Decisions XP |
| Drifting [Samu] | each drifting entry (weed, lust, too much alcohol, avoiding responsibility; free text + category) | lose 2 days of **overall** XP: D = 2 × average daily earned XP across all earned stats over the last 30 days. D is taken from the earned stats in proportion to their current XP. **[call]** |

- Measured stats (Body, Business) are not drained: their level is the real number. **[call]**
- **Demonic path** gains every XP point drained by Drifting and uses the same curve, so its level shows how much drifting has cost in total. It never goes down. **[call]** It's shown as the enemy bar and excluded from the overall level.

## 6. Critical hit [Samu]

A week (Monday 00:00 to Sunday 23:59, Europe/Madrid) where **every area improved** gets +50% of that week's earned XP, added when the week closes.

- "Improved" per area: any earned stat gained XP from an entry that week, or a measured stat's level went up. For **Body**, logging a measurement that week that doesn't lower the stat also counts, since a PR every week is unrealistic. **[call]** Consistency improves with ≥1 check-in.
- **Bonus counts toward levels. [Samu]** The bonus is split across the earned stats in proportion to what each earned that week (measured stats get none), and is capped at 1,000,000 XP per stat like any XP. So strong weeks reach level 100 sooner than the raw targets (e.g. 4 deals, or about 27,000 pages, if every week is a critical hit). Samu chose this knowingly.
- The daily ×2 is dropped. **[Samu]**

## 7. Data the app keeps (approach A, chosen)

### Approaches considered
- **A. Append-only log, XP derived from rules (chosen).** Every input is stored with its real amount and time; levels, decay, drain and bonuses are calculated by replaying the log through one rules file. Rule changes re-flow history; every point is explainable.
- B. Running XP totals as in v1. Simpler, but decay/drain/bonuses would mutate totals and any rule change leaves old XP wrong.
- C. Postgres server. More to operate, no benefit for one user.

### Tables (SQLite, one file on the VPS)

**entries** — the source of truth. Never updated except to void.
| column | notes |
|---|---|
| id | |
| created_at | UTC timestamp when it was recorded |
| occurred_on | local date (Europe/Madrid) it counts for; can be backdated |
| stat | stat key, e.g. `books`, `meditation`, `strength` |
| type | `log` (amount of units), `measure` (metric value), `step` (level-step event), `checkin`, `decision_good`, `decision_bad`, `drift`, `quest`, `baseline` |
| metric | metric key for `measure`, e.g. `bench_1rm` |
| amount | number in the stat's unit (pages, minutes, kg, seconds, €, contacts, levels for `step`) |
| note | free text (book title, what was learned, drift category) |
| source | `app` or `api` |
| voided_at | set on undo; voided entries are ignored |

**metrics** — definitions for measured stats: key, stat, name, unit, level0_value, level100_value, weight.
**milestones** — key, stat, title, condition (metric + target, or level, or streak length), achieved_at (derived, cached).
**quests** — key, stat, title, recurrence (once/daily/weekly), effect (e.g. Face +1 level). Completing one writes an entry.
**rules** — not a table: `rules.yaml` in the repo with every number in sections 3–6 and a version string.
**snapshots** (cache, rebuildable) — per day × stat: xp, level, plus daily totals. Rebuilt from entries whenever entries or rules change. Used for charts and the home screen.
**bonuses** (cache, rebuildable) — per week: earned XP, areas improved, bonus awarded and how it was split.
**settings** — timezone, password hash, start date.

Replay order: entries sorted by occurred_on then created_at; daily and weekly rules (decay, critical hit) evaluated at each day/week boundary up to today. At one user's volume (a few thousand entries a year) a full replay takes milliseconds, so there's no incremental bookkeeping. **[call]**

Starting point: Body and Business start from their first measurements. Earned stats start at 0 unless Samu enters a `baseline` (e.g. minutes meditated before today). **[call]**

v1 was never deployed and holds no real data, so v2 replaces its schema; no migration.

## 8. Screens (layout left to the builder)
- **Home**: overall level, the 7 area cards with level and bar, Demonic path bar, today's check-in button, current week's critical-hit tracker (which areas have improved), current streak.
- **Quick log**: one tap per common entry (pages, minutes, joy, outreach, good/bad decision, drift), with amount.
- **Measure**: enter lifts, run times, body fat, weight, month's earnings.
- **Stat detail**: level history chart, entries that moved it, milestones.
- **History**: all entries, with undo (void).
- **Setup**: metrics, milestones, quests, backup/restore (JSON export of entries + config).

API: everything is available under `/api` as in v1, so scripts or Claude can log entries.

## 9. Left to the builder
Visual design, exact API shapes, chart library, rounding/display of XP, how the replay is cached, test layout.

## 10. Open items (not blocking the build)
- How Love life progresses beyond +25 levels.
- Final list of default milestones (section 4.4 gives starting values).
- VPS storage, backups and deployment: separate thread, after this design.
