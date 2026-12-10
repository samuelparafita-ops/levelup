"""Pure game rules: levels, XP curve, assessment scoring. No I/O here."""
from __future__ import annotations

import math

MAX_LEVEL = 100
XP_FACTOR = 10  # total XP needed to reach level L is XP_FACTOR * L^2


def xp_for_level(level: float) -> int:
    """Total XP needed to stand at `level` (accepts fractional levels)."""
    level = max(0.0, min(float(level), MAX_LEVEL))
    return int(round(XP_FACTOR * level * level))


def level_from_xp(xp: int) -> int:
    """Whole level reached with `xp` total XP, clamped to 0..100."""
    if xp <= 0:
        return 0
    lvl = int(math.floor(math.sqrt(xp / XP_FACTOR) + 1e-9))
    return min(lvl, MAX_LEVEL)


def progress(xp: int) -> dict:
    """Level, XP inside the current level and XP needed for the next one."""
    xp = max(0, int(xp))
    lvl = level_from_xp(xp)
    floor_xp = xp_for_level(lvl)
    if lvl >= MAX_LEVEL:
        return {"level": MAX_LEVEL, "xp": xp, "into_level": 0, "level_span": 0, "pct": 100.0}
    span = xp_for_level(lvl + 1) - floor_xp
    into = xp - floor_xp
    return {
        "level": lvl,
        "xp": xp,
        "into_level": into,
        "level_span": span,
        "pct": round(100.0 * into / span, 1) if span else 100.0,
    }


def metric_score(value: float, level0: float, level100: float) -> float:
    """Map a raw metric value onto 0..100 using the level-0 and level-100 anchors.

    Works whether higher or lower is better: if level0 > level100 (e.g. body fat %),
    lower values score higher automatically.
    """
    if level100 == level0:
        return MAX_LEVEL if value == level100 else 0.0
    score = (value - level0) / (level100 - level0) * MAX_LEVEL
    return max(0.0, min(float(MAX_LEVEL), score))


def assess(metrics: list[dict], values: dict[int, float]) -> dict:
    """Weighted average of metric scores. `metrics` rows need id, weight, level0_value, level100_value."""
    total_w = 0.0
    acc = 0.0
    breakdown = []
    for m in metrics:
        if m["id"] not in values or values[m["id"]] is None:
            continue
        v = float(values[m["id"]])
        s = metric_score(v, m["level0_value"], m["level100_value"])
        w = float(m.get("weight") or 1.0)
        acc += s * w
        total_w += w
        breakdown.append({"metric_id": m["id"], "name": m.get("name"), "value": v, "score": round(s, 1), "weight": w})
    level = acc / total_w if total_w else 0.0
    return {"level": round(level, 2), "breakdown": breakdown}
