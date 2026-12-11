---
name: LifeQuest
description: A life character sheet drawn as a mountain range in phosphor light.
colors:
  ground: "#030c07"
  ground-raised: "#08130d"
  ground-high: "#0f1d16"
  hairline: "#1d2f25"
  hairline-strong: "#2d4337"
  text: "#e3f4e6"
  text-muted: "#9ab2a1"
  text-faint: "#7a8f81"
  phosphor: "#52f674"
  phosphor-bright: "#7dfb97"
  phosphor-ink: "#03140a"
  phosphor-dim: "#1f6b37"
  loss: "#ff6b63"
  loss-dim: "#5a1f1c"
  area-amber: "#fcba43"
  area-cyan: "#4ddae9"
  area-violet: "#ba93fb"
  area-rose: "#f886bb"
  area-ice: "#71b5ff"
  area-chartreuse: "#cee747"
  area-jade: "#4fd9b4"
  area-signal: "#f75d57"
typography:
  page-title:
    fontFamily: "Host Grotesk, ui-sans-serif, system-ui, sans-serif"
    fontSize: "26px"
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: "-0.025em"
  headline:
    fontFamily: "Host Grotesk, ui-sans-serif, system-ui, sans-serif"
    fontSize: "20px"
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: "-0.015em"
  title:
    fontFamily: "Host Grotesk, ui-sans-serif, system-ui, sans-serif"
    fontSize: "16px"
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: "-0.015em"
  body:
    fontFamily: "Host Grotesk, ui-sans-serif, system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "Host Grotesk, ui-sans-serif, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 500
    lineHeight: 1.5
  numeral-display:
    fontFamily: "Martian Mono, ui-monospace, monospace"
    fontSize: "30px"
    fontWeight: 600
    lineHeight: 1
    letterSpacing: "-0.02em"
    fontFeature: "tnum"
    fontVariation: "'wdth' 87.5"
  numeral:
    fontFamily: "Martian Mono, ui-monospace, monospace"
    fontSize: "13px"
    fontWeight: 500
    letterSpacing: "-0.02em"
    fontFeature: "tnum"
    fontVariation: "'wdth' 87.5"
  numeral-axis:
    fontFamily: "Martian Mono, ui-monospace, monospace"
    fontSize: "11px"
    fontWeight: 500
    fontVariation: "'wdth' 87.5"
rounded:
  radius: "4px"
  meter: "2px"
  pill: "99px"
spacing:
  xs: "8px"
  sm: "14px"
  md: "16px"
  lg: "20px"
  xl: "28px"
  section: "40px"
components:
  button-primary:
    backgroundColor: "{colors.phosphor}"
    textColor: "{colors.phosphor-ink}"
    rounded: "{rounded.radius}"
    padding: "8px 16px"
    height: "40px"
  button-primary-hover:
    backgroundColor: "{colors.phosphor-bright}"
  button-secondary:
    backgroundColor: "transparent"
    textColor: "{colors.text}"
    rounded: "{rounded.radius}"
    padding: "8px 16px"
    height: "40px"
  button-secondary-hover:
    backgroundColor: "{colors.ground-high}"
  button-good:
    textColor: "{colors.phosphor}"
    rounded: "{rounded.radius}"
    padding: "5px 12px"
    height: "34px"
  button-bad:
    textColor: "{colors.loss}"
    rounded: "{rounded.radius}"
    padding: "5px 12px"
    height: "34px"
  action-button:
    backgroundColor: "{colors.ground-raised}"
    textColor: "{colors.text}"
    rounded: "{rounded.radius}"
    padding: "11px 12px"
    height: "72px"
  input:
    backgroundColor: "{colors.ground}"
    textColor: "{colors.text}"
    typography: "{typography.body}"
    rounded: "{rounded.radius}"
    padding: "9px 12px"
    height: "42px"
  panel:
    backgroundColor: "{colors.ground-raised}"
    rounded: "{rounded.radius}"
    padding: "20px"
  area-tile:
    rounded: "{rounded.radius}"
    size: "40px"
  tag:
    textColor: "{colors.text-muted}"
    rounded: "{rounded.pill}"
    padding: "3px 9px"
  tab:
    textColor: "{colors.text-muted}"
    typography: "{typography.label}"
    padding: "12px 14px 14px"
  tab-active:
    textColor: "{colors.text}"
  toast:
    backgroundColor: "{colors.ground-high}"
    textColor: "{colors.text}"
    rounded: "{rounded.radius}"
    padding: "12px 18px"
---

# Design System: LifeQuest

## Overview

**Creative North Star: "The Phosphor Range"**

Samu's life areas are a mountain range seen through a green phosphor screen. Each area is a summit whose height is its level, from 0 at the valley floor to 100 at the hard real-world target. The whole interface lives on a near-black ground with a green cast, is drawn in crisp one-pixel rules rather than soft cards, and uses phosphor green as the single shell and action colour. Area hues are the only other colour, and they belong to the areas: a peak, its tile, its meter and its level numeral all share one hue.

The world is cartographic, not theatrical. Contour lines, a dashed datum, triangulation marks at the summits, and every number set in a narrow monospace give it the precision of a survey sheet. It rejects the purple gamer dashboard (tinted cards, gradient badges, emoji icons) and equally rejects the costume hacker terminal (scanlines, glitch type, green-on-black monospace prose). The Matrix reference lives in the colour and the light, never in pastiche.

The surface is built for a few taps a day on a phone: one glance at the range shows the lowest peak, one tap reaches Log, one tap lands XP.

**Key Characteristics:**
- Near-black green-cast ground in three tonal steps; no shadows except the floating toast.
- Phosphor green carries brand, primary action, focus, selection, positive XP and the overall-level datum.
- Eight area hues, each owned by one area and repeated across every surface that area touches.
- Host Grotesk for words; Martian Mono only for digits.
- One 4px corner, one-pixel hairlines, contour ticks at tenths of the scale.
- An authored 1.5px-stroke faceted glyph set; no emoji, no icon packages.

## Colors

A dark field of green-cast neutrals, one phosphor accent, one loss red, and a categorical band of eight bright area hues.

### Primary
- **Phosphor** (#52f674, oklch 0.86 0.22 147): the shell colour. Brand mark, primary button fill, focus ring, caret, selection, active tab indicator, positive XP, the overall-level datum, achieved status.
- **Phosphor Bright** (#7dfb97): primary button hover only.
- **Phosphor Ink** (#03140a): text on phosphor fills and selection.
- **Phosphor Dim** (#1f6b37): border for "good" outline buttons, done tags and positive action hover.

### Secondary
- **Loss** (#ff6b63): negative XP, failed quests, destructive hover, errors, level-lost toast. **Loss Dim** (#5a1f1c) is its border partner.

### Tertiary: the area band
Eight hues stored per area and exposed to every component as `--c`: **Amber** (#fcba43), **Cyan** (#4ddae9), **Violet** (#ba93fb), **Rose** (#f886bb), **Ice** (#71b5ff), **Chartreuse** (#cee747), **Jade** (#4fd9b4), **Signal** (#f75d57, reserved for drift and the Demonic path). They sit in a high-lightness band (OKLCH L 0.68 to 0.88, chroma 0.12 to 0.19) so each reads on the dark ground; the setup picker offers them in this order and a new area takes the first unused hue. Colours saved by the discarded purple design are remapped on read (#f5a524 to Amber, #3fb4ff to Violet, #34d399 to Cyan, #f472b6 to Rose, #7c5cff to Ice); an unknown or missing colour falls back to Ice.

### Neutral
- **Ground** (#030c07, oklch 0.14 0.02 160): page background and input wells.
- **Ground Raised** (#08130d): panels, lists, ledger, action buttons, the halo behind summit numerals.
- **Ground High** (#0f1d16): hover fills, the toast, empty meter track.
- **Hairline** (#1d2f25): every structural rule: panel borders, row dividers, header and tab-bar edges, range grid.
- **Hairline Strong** (#2d4337): control borders, the range baseline, dashed empty states, scrollbar thumb.
- **Text** (#e3f4e6), **Text Muted** (#9ab2a1) for secondary copy and labels, **Text Faint** (#7a8f81) for axis labels, hints and placeholders.

### Named Rules
**The One Shell Rule.** Phosphor is the only interface accent. Anything that is chrome, action or system state is phosphor (or loss for negatives); it is never an area hue.

**The Owned Hue Rule.** An area hue appears only where that area is the subject: its peak, tile border, glyph, meter fill, level numeral and tagline. Area hues never colour chrome, buttons or headings.

**The Signal Reservation Rule.** Signal red belongs to drift. Loss red (#ff6b63) marks lost XP; neither stands in for a regular area.

## Typography

**UI Font:** Host Grotesk (self-hosted variable woff2, weights 300 to 800, fallback ui-sans-serif, system-ui). A clean grotesk with a slightly technical cut; carries every word.
**Numeral Font:** Martian Mono (self-hosted variable woff2, set at 87.5% width), applied through the `.num` class with tabular figures. It sets levels, XP, streaks, dates, axis ticks and number inputs, and nothing else.

### Hierarchy
- **Page title** (600, 26px, 1.2, -0.025em; 22px on phone): one per tab.
- **Headline** (600, 20px, 1.2, -0.015em): panel heads such as "Your range"; empty-state heading at 22px.
- **Title** (600, 16px, 1.2): section heads, area names, log and assess heads.
- **Body** (400, 15px, 1.5; prose capped at 62 to 68ch): default copy; list titles at 500.
- **Label** (500, 13px): form labels, tab labels (14px desktop, 11px phone), meta lines and legends in Text Muted.
- **Numeral display** (Martian Mono 600, 30px, line-height 1): area level on rows; overall level in the header at 26px (22px phone) in phosphor; summit numerals at 17px in the area hue.
- **Numeral** (Martian Mono 500, 11 to 15px): inline XP, counts and dates; axis ticks at 11px in Text Faint.

### Named Rules
**The Digits Only Rule.** Martian Mono sets digits and numeric signs only. Unit words next to a number ("XP", "day streak", "Level") revert to Host Grotesk via `.unit-word` or plain spans; mono is never used for prose, labels or headings. The single exception is the fallback initial shown in an area tile that has no glyph.

## Layout

A single centred column, max 1080px with 20px gutters (16px on phone). Content opens 28px below the header (20px on phone). The header is sticky: a 60px row (54px on phone) with the mark and wordmark on the left and the vitals (overall level, streak, today, week) on the right, then the tab row beneath it on desktop.

Spacing steps observed in use: 8px for tight icon gaps, 14px for row and form gaps, 16px for panel spacing and phone padding, 20px for panel padding, 28px for column gutters, 40px (32px on phone) above section heads. Rows are separated by hairlines and 14 to 16px vertical padding rather than by gaps between cards.

Home is the Range panel full width, then area rows in two columns (one on phone), then quests and the ledger. Log is two columns of area blocks with an auto-filling action grid (min 150px; fixed two columns on phone).

Breakpoints: 760px switches to phone layout (single column, fixed bottom tab bar 64px tall plus safe area, header blur dropped); 520px stacks range-foot labels; 380px hides the wordmark and tightens vitals.

## Elevation & Depth

Flat. Depth comes from three tonal grounds (Ground, Ground Raised, Ground High) and hairline borders, never from shadow. The sticky header and phone tab bar use a translucent ground with `saturate(1.4) blur(14px)`; the toast is the only element with a shadow.

**Shadow Vocabulary**
- `0 12px 32px -8px rgb(0 0 0 / .7)`: the toast, the one floating element.
- `0 0 0 3px` phosphor at 22%: input focus halo (a ring, not elevation).

**The Hairline Rule.** Structure is drawn, not lifted: separate with a 1px Hairline rule or a tonal step. If a surface needs a shadow to be seen, it is in the wrong tone.

## Shapes

One corner: 4px on panels, lists, buttons, inputs, tiles, the toast and the login card. Meters use 2px. Two deliberate round exceptions: status tags are full pills and colour swatches are circles. Diamonds (a 7px square rotated 45 degrees) mark area dots in lists. Meters carry 1px ground-coloured ticks at every tenth, echoing the contour interval.

Glyphs are drawn on a 24px grid with a 1.5px round-capped stroke and no fill (the mark uses 1.6px on 32px). The vocabulary is faceted: diamonds, peaks, chevrons and straight segments, few curves. Area glyphs (`g-*`: focus, spark, book, strength, pulse, link, wave, gem, sun, flame, drift, peak) and interface icons (`i-*`) live in one inline sprite. Old emoji icons are remapped to glyph keys on read; an area with no glyph shows its initial in Martian Mono inside the tile.

## Components

### The Range (signature)
*The home view's reason to exist: every area drawn as a summit on one survey sheet.* An SVG plot whose vertical scale auto-picks a top (10 to 100) just above the highest level. Each area is a jittered polygon peak whose apex height equals its exact level, filled with its hue at OKLCH L 0.23 C 0.04, ridged in the hue at 1.75px, and banded inside by contour lines at every tenth of the scale (1px, 42% opacity). A triangle trig mark (ground fill, hue stroke) sits on each summit with the level numeral above it, haloed in Ground Raised. The overall level is a dashed phosphor datum line (1.5px, 5/5 dash) across all peaks, keyed in the panel legend. Grid lines are Hairline, the baseline Hairline Strong, axis ticks 11px mono Text Faint. Area glyphs and names sit beneath each peak. The SVG is `aria-hidden`; the host carries an aria-label listing every level.

### The Disc (radar scope)
*The second home view: the whole character as a tactical radar scope.* A Ground "glass" circle with dotted Hairline range rings at 25/50/75, a solid Hairline Strong edge at 100, a Hairline crosshair (diagonals dashed) and tiny mono range numbers along the top bearing. Around it a bezel of two Hairline Strong circles with degree ticks every 2° (longer every 10°, Text Faint every 30°), and each area's hue as a 3px band on the bezel. Each area owns an equal sector: faint hue edges, and from the hub out to its exact level a 7% hue wash plus a 1px diagonal hatch in the hue (38%), closed by a 2px hue front arc with end brackets. Tracked values are dotted hue bearings, lit solid up to their current score with a small head dot; milestones are 3px diamonds on the bearing (filled when reached, the next one ringed by a dashed hue circle). A phosphor sweep beam with a 14-step fading trail rotates every 7s (stopped under reduced motion). The overall level is a dashed phosphor ring; the hub is a reticle with the overall numeral in phosphor. HUD corner brackets carry readouts (areas, milestones reached, overall, range) as letter-spaced uppercase labels over mono numerals. The legend beside it lists each area as a hue-ruled readout: glyph and uppercase name, level numeral in the hue, and one tick per milestone (filled when reached).

### Tracker card (Milestones)
One card per tracked value, two per row (one on phone), grouped under the area's Log-style head. Name as Title 15px with a muted "Next … · … to go" line; current value as a 24px numeral in the hue. A 150px line chart: plot framed in Hairline, milestone targets as dashed hue rules (32% ahead, 70% reached) with mono tick labels in the gutter, the starting value as a solid Hairline Strong rule, the line in the hue at 1.75px over an L 0.23 C 0.04 fill, ground-filled dots per day and a solid dot for the latest value, then a dotted carry-forward to today. Better is always up: for times and body fat the axis runs downwards. Milestone chips are pills with a diamond (filled when reached; the next one gets a Text Faint border). Updating is one row: − / value / + (by the value's step) and a Good button, or +step / +5×step buttons for running totals. A History fold lists daily values with delete and takes a value for a past day. A segmented control (30 days, 90 days, 1 year, All) sets the chart window for every card.

### Area row
40px tile (hue glyph, hue border at 45% mix, no fill), name as Title, level as 30px mono numeral in the hue, a muted sub-line with XP to next level, and a full-width 4px meter in the hue with tenth ticks. Rows divided by hairlines.

### Buttons
*Outlined by default, filled only for the one primary action.* 40px min height, 8px 16px padding, 4px corner, label 500 14px.
- **Primary:** phosphor fill, Phosphor Ink text, 600; hover Phosphor Bright.
- **Secondary:** transparent, Hairline Strong border; hover Ground High fill and muted border.
- **Good / Bad:** small (34px) outlines in phosphor or loss with dim borders; hover 12% tint and full-colour border.
- **Icon button:** 32px square, faint glyph, border appears on hover (loss on danger).
- Active presses down 1px; disabled at 45% opacity.

### Action button (Log)
Ground Raised tile, 72px min height, name over a signed XP numeral (phosphor for gains, loss for drift). Hover tints 6% toward phosphor or loss; press scales to 0.98; a just-logged action flashes phosphor for 600ms.

### Inputs
Ground well, Hairline Strong border, 42px min height, 4px corner. Hover lifts border to Text Faint; focus switches to phosphor border plus 3px phosphor halo. Number inputs set in Martian Mono. Selects use an inline chevron in Text Muted.

### Navigation
Desktop: text-and-icon tabs under the header; active tab turns Text with a phosphor icon and a 2px phosphor underline that scales in. Phone: a fixed bottom bar of six equal icon-over-label tabs, the indicator moving to the top edge.

### Panels and lists
Ground Raised, 1px Hairline, 4px corner, 20px padding. A list inside a panel drops its own box and keeps only top and bottom hairlines. The ledger is a three-column grid (text, signed amount, undo).

### Tags, toast, empty states
Tags are 12px pills with a Hairline Strong border; done in phosphor, failed in loss. The toast floats bottom-centre above the tab bar on Ground High, slides up 16px over 350ms, and takes a phosphor border on level-up or a loss border on loss. Empty states are a dashed Hairline Strong box with muted copy.

### Motion
Ease `cubic-bezier(.16, 1, .3, 1)` throughout. State transitions on colour, border and background run 180ms; indicators and folds 250ms; the toast 350ms; meters fill over 700ms. When an area's level rises, its peak grows from its previous height to the new one over 900ms, anchored at the base. `prefers-reduced-motion: reduce` collapses every animation and transition to 0.01ms.

### HUD accents (light touch, from the radar disc)
Panels and tracker cards carry 10px corner brackets, 1px, a step brighter than their border (Text Faint at 70%; a tracker's in its hue at 55%). Section heads (`.sec`) are HUD labels: 600 12px, 0.14em letter-spacing, uppercase, Text Muted, led by a 6px phosphor square. Small labels next to numbers (header vitals, "Level" under area levels and in log heads) are uppercase with 0.12em spacing. Page titles, panel headlines and body copy stay as they are. Nothing more: no scanlines, glows or terminal type.

## Do's and Don'ts

### Do:
- **Do** keep phosphor (#52f674) as the only chrome and action accent, and loss (#ff6b63) as the only negative.
- **Do** pass an area's hue as `--c` and let every part of that area (peak, tile, meter, numeral, tagline) read from it.
- **Do** set every number in Martian Mono with tabular figures at 87.5% width, and every word in Host Grotesk.
- **Do** separate content with 1px Hairline (#1d2f25) rules and tonal steps between Ground, Ground Raised and Ground High.
- **Do** use the 4px corner everywhere except pill tags, circular swatches and 2px meters.
- **Do** draw new icons as 1.5px round-capped strokes on a 24px grid in the faceted vocabulary, added to the inline sprite.
- **Do** mark progress at tenths of the scale, matching the contour interval.
- **Do** honour `prefers-reduced-motion` for any new animation.

### Don't:
- **Don't** use emoji or icon-package glyphs anywhere, including stored area icons.
- **Don't** colour buttons, headings or navigation with an area hue.
- **Don't** introduce soft drop shadows, glows or gradient-tinted cards; the toast is the only shadowed surface.
- **Don't** set prose, labels or headings in Martian Mono, or add scanlines, glitch effects or terminal pastiche.
- **Don't** bring back the purple dashboard palette; legacy colours are remapped, not displayed.
- **Don't** use Signal red for an ordinary area; it is reserved for drift.
