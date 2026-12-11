---
version: 1
slug: "app-static-index-html"
primary_target: "app/static/index.html"
related_targets: ["app/static/style.css","app/static/app.js"]
---

# Surface: LifeQuest app shell (all tabs)

- Scope: app/static/index.html, style.css, app.js (home, log, quests, milestones, assess, setup, login, toast).
- Mode: Operate.
- Audience/job: Samu logs actions in a few taps through the day on a phone, reviews levels on desktop.
- Constraints: keep all function, copy meaning and API; vanilla JS, no build step; self-hosted fonts.
- Brief pin (Samu, 2026-12-10): "I like dark and green colours, like the matrix movie. I want it to look flawless, cristaline, and still have colour contrast to distinguish the different areas. Also, avoid the normie emojis."
- Roll: degraded (no challengers, no quality-bar boards). Presented via decision card: Contour range (assigned, recommended), Code rain (pick), The usual (canon). Building assigned while waiting.

## Direction contract

THESIS: Your life areas are a mountain range in phosphor light: each area is a summit whose height is its level, 0 to 100 as elevation. It refuses the purple gamer dashboard of tinted cards and emoji badges, and refuses the costume hacker terminal.

OWN-WORLD: Near-black ground with a green cast (oklch ~0.14 0.02 160), phosphor-green as the shell colour and primary action, hairline contour lines at 10-level intervals, crisp 1px rules instead of soft cards. Eight tuned area hues at equal lightness (amber, cyan, ice, violet, rose, lime, jade, signal red for drift) so areas read apart. Host Grotesk for UI (Geist dropped as overused), Martian Mono for every digit. Custom 1.5px-stroke faceted glyphs; no emoji anywhere.

STORY: Samu opens the app and sees which peak is lowest, taps Log, taps an action, sees XP land and the level move, and leaves within seconds.

FIRST VIEWPORT: Sticky header with mark, overall level as large mono numeral with today/week/streak, icon tab bar (bottom on phone). Below: the Range panel, full width, area summits drawn as contour-banded peaks with level labels, then area rows with level, progress to next level and XP.

FORM: candidate 4 of 7 (topographic contour map, fused with the pinned Matrix palette). seed:4c13e53b9dd9cfcc

FINISH: "unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance"
