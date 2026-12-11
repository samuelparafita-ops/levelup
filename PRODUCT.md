# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

One person: Samu, the owner. They log real-life actions through the day, mostly on a phone (installed as a home-screen web app) and sometimes on a laptop, and check their levels at a glance. Single user, password-protected, self-hosted.

## Product Purpose

LifeQuest runs Samu's life like a video game character sheet. Real actions (reading, meditating, lifting, outreach, daily check-ins) earn XP in specific life areas; drifting into short-term gratification costs XP. Every area runs from level 0 to level 100, where level 100 means a hard real-world target is reached. Success: honest progress in every area visible at a glance, and a pull to keep every area moving each week.

## Positioning

Levels are anchored to Samu's own measured metrics (level 0 and level 100 values he supplied), with an assessment that sets the starting level. It is not a habit streak app: XP can be lost, and level 100 needs real work.

## Operating Context

Logging must take only a few taps a day. Used throughout the day on a phone, plus review sessions on desktop. Timezone Europe/Madrid for daily and weekly quests and streaks.

## Capabilities and Constraints

- Current app (v1, on `main`): areas with level 0 to 100 (total XP for level L = 10·L²), metrics with level-0 and level-100 anchors, assessments, positive and negative XP actions, custom entries, daily/weekly/one-off quests with rewards and penalties, milestones, streak, backup export/import.
- Stack: FastAPI + SQLite + vanilla JS single page (`app/static/`), Docker Compose, deployed by Samu through Easypanel on his VPS.
- Areas are user-defined: name, icon, colour. Starter set: Work & Consistency, Skills, Physique, Relationships.
- v2 (approved spec in `docs/superpowers/specs/2026-12-10-lifequest-v2-design.md`, not built yet): 7 areas (Body, Mind, Soul, Money, Relationships, Joy, Consistency), 17 stats, overall level = median, plus the Demonic path as the enemy bar. The visual system must stretch to 8 distinguishable area colours.
- Terminology: XP, level, area, quest, milestone, assessment, streak, Demonic path / drifting.

## Brand Commitments

- Name: LifeQuest.
- Binding look from Samu (2026-12-10): dark and green "like the Matrix movie", flawless and crystalline, with enough colour contrast to tell the life areas apart. No stock emojis as icons.

## Evidence on Hand

Samu's real level 0 / level 100 metrics are recorded in the v2 spec. No other content to fabricate.

## Product Principles

1. Honest numbers: every point traceable, no inflated progress.
2. A few taps a day: logging is the primary action and must stay fast.
3. Every area visible at a glance, each with its own identity.
4. Losing XP is real and should be felt, not hidden.

## Accessibility & Inclusion

No specific needs stated. Keep WCAG AA contrast for text, since the app is read on a phone in mixed light.
