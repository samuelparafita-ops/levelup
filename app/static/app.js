const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let S = null;
let prevLevels = null;
let flashAction = null;
let showAllEvents = false;
let msRange = localStorage.getItem('lq-ms-range') || 'all';
const openHist = new Set();
const KIND_ICONS = { milestone: 'i-summit', quest: 'i-quest', quest_fail: 'i-x', assessment: 'i-gauge' };
// Older entries were saved with an emoji in front; drop it and the old prefixes' symbols.
const cleanTitle = (t) => String(t ?? '').replace(/^[\p{Extended_Pictographic}\uFE0F\u200D\s]+/u, '');

// ---------------------------------------------------------------- visual system
// Area colours: eight hues tuned to the same lightness so they read apart on the dark ground.
const PALETTE = [
  { name: 'Amber', hex: '#fcba43' },
  { name: 'Cyan', hex: '#4ddae9' },
  { name: 'Violet', hex: '#ba93fb' },
  { name: 'Rose', hex: '#f886bb' },
  { name: 'Ice', hex: '#71b5ff' },
  { name: 'Chartreuse', hex: '#cee747' },
  { name: 'Jade', hex: '#4fd9b4' },
  { name: 'Signal', hex: '#f75d57' },
];
// Colours saved by the previous design, mapped onto the new palette.
const LEGACY_COLORS = { '#f5a524': '#fcba43', '#3fb4ff': '#ba93fb', '#34d399': '#4ddae9', '#f472b6': '#f886bb', '#7c5cff': '#71b5ff' };

const GLYPHS = [
  ['focus', 'Focus'], ['spark', 'Skill'], ['book', 'Mind'], ['strength', 'Strength'], ['pulse', 'Endurance'],
  ['link', 'Bond'], ['wave', 'Soul'], ['gem', 'Money'], ['sun', 'Joy'], ['flame', 'Streak'], ['drift', 'Drift'], ['peak', 'Peak'],
];
const GLYPH_KEYS = new Set(GLYPHS.map((g) => g[0]));
const LEGACY_ICONS = { '🎯': 'focus', '🧠': 'spark', '💪': 'strength', '❤️': 'link', '❤': 'link', '⭐': 'peak', '📚': 'book', '💰': 'gem', '🧘': 'wave', '🔥': 'flame', '😈': 'drift', '🏃': 'pulse', '😊': 'sun' };
const NAME_HINTS = [
  [/work|consisten|focus|career/i, 'focus'], [/skill|learn/i, 'spark'], [/mind|book|read/i, 'book'],
  [/physique|body|strength|gym/i, 'strength'], [/endur|cardio|run/i, 'pulse'], [/relation|family|love|friend/i, 'link'],
  [/soul|medit|breath/i, 'wave'], [/money|business|deal|finance/i, 'gem'], [/joy|fun|play/i, 'sun'],
  [/demon|drift/i, 'drift'], [/streak|check/i, 'flame'],
];

function areaColor(a) {
  const c = String(a?.color || '').toLowerCase();
  return LEGACY_COLORS[c] || c || '#71b5ff';
}
function glyphKey(a) {
  if (!a) return null;
  if (GLYPH_KEYS.has(a.icon)) return a.icon;
  if (LEGACY_ICONS[a.icon]) return LEGACY_ICONS[a.icon];
  const hint = NAME_HINTS.find(([re]) => re.test(a.name));
  return hint ? hint[1] : null;
}
const icon = (id, cls = 'ic') => `<svg class="${cls}" aria-hidden="true"><use href="#${id}"/></svg>`;
function glyph(a) {
  const k = glyphKey(a);
  return k ? icon('g-' + k, 'glyph') : `<span class="mono-tile">${esc((a?.name || '?').trim().charAt(0).toUpperCase())}</span>`;
}
const cvar = (a) => `--c:${esc(areaColor(a))}`;
const tile = (a, size = '') => `<span class="tile ${size}" style="${cvar(a)}">${glyph(a)}</span>`;
const tagline = (a) => (a ? `<span class="tagline" style="${cvar(a)}">${glyph(a)}${esc(a.name)}</span>` : '');

// ---------------------------------------------------------------- api
async function api(path, opts = {}) {
  const r = await fetch('/api' + path, {
    method: opts.method || (opts.body ? 'POST' : 'GET'),
    headers: opts.body ? { 'Content-Type': 'application/json' } : {},
    body: opts.body ? JSON.stringify(opts.body) : undefined,
    credentials: 'same-origin',
  });
  if (r.status === 401) { showLogin(); throw new Error('Login required'); }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) { toast(data.detail ? (typeof data.detail === 'string' ? data.detail : 'Invalid input') : 'Something went wrong', 'loss', 'i-x'); throw new Error(data.detail); }
  return data;
}

function toast(msg, cls = '', ic = 'i-check') {
  const t = $('#toast');
  t.innerHTML = `${icon(ic)}<span>${msg}</span>`;
  t.className = 'show ' + cls;
  clearTimeout(toast._t); toast._t = setTimeout(() => (t.className = ''), cls === 'levelup' ? 3800 : 2400);
}

function feedback(res) {
  if (!res) return;
  const ms = (res.milestones || []).map((m) => `Milestone: ${esc(m.title)} <span class="num">+${fmtN(m.xp_reward)}</span>`).join(' · ');
  if (res.level_up) toast(`Level up. Now level <span class="num">${res.level_after}</span>` + (ms ? ' · ' + ms : ''), 'levelup', 'i-up');
  else if (res.level_down) toast(`Level lost. Now level <span class="num">${res.level_after}</span>`, 'loss', 'i-down');
  else if (ms) toast(ms, 'levelup', 'i-summit');
  else if (res.xp_delta !== undefined) toast(`<span class="num">${fmtXP(res.xp_delta)}</span> XP`, res.xp_delta < 0 ? 'loss' : '', res.xp_delta < 0 ? 'i-down' : 'i-check');
}

const areaById = (id) => S.areas.find((a) => a.id === id);
const fmtN = (n) => Number(n).toLocaleString('en-US');
const fmtXP = (n) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${fmtN(Math.abs(n))}`;
const allMetrics = () => S.areas.flatMap((a) => a.metrics);
const metricById = (id) => allMetrics().find((m) => m.id === id);
const higherBetter = (m) => m.level100_value >= m.level0_value;
const score = (m, v) => {
  if (v == null || m.level100_value === m.level0_value) return 0;
  return Math.max(0, Math.min(100, ((v - m.level0_value) / (m.level100_value - m.level0_value)) * 100));
};
const trim = (v) => String(Math.round(v * 100) / 100);
function clock(sec) {
  sec = Math.round(sec);
  const h = Math.floor(sec / 3600), mi = Math.floor((sec % 3600) / 60), se = sec % 60;
  return h ? `${h}:${String(mi).padStart(2, '0')}:${String(se).padStart(2, '0')}` : `${mi}:${String(se).padStart(2, '0')}`;
}
// Plain text of a value (inputs, chart ticks) and its HTML (digits in mono, units in sans).
function plainVal(m, v) {
  if (v == null) return '';
  if (m.fmt === 'time') return clock(v);
  if (m.fmt === 'money') return '€' + fmtN(Math.round(v));
  return trim(v);
}
function tickVal(m, v) {
  if (m.fmt === 'money') return v >= 1000 ? '€' + trim(v / 1000) + 'k' : '€' + trim(v);
  if (m.fmt === 'time') return clock(v);
  if (Math.abs(v) >= 10000) return trim(v / 1000) + 'k';
  return trim(v) + (m.unit === '%' ? '%' : '');
}
function valHTML(m, v) {
  if (v == null) return '<span class="muted">none yet</span>';
  if (m.fmt === 'time') return `<span class="num">${clock(v)}</span>`;
  if (m.fmt === 'money') return `<span class="num">€${fmtN(Math.round(v))}</span>`;
  const u = m.unit ? `<span class="unit-word">${m.unit === '%' ? '%' : ' ' + esc(m.unit)}</span>` : '';
  return `<span class="num">${fmtN(Math.round(v * 100) / 100)}</span>${u}`;
}
// Accepts 4:35, 1:05:00 or a plain number (minutes, for times). Money may carry € and commas.
function parseVal(m, str) {
  const t = String(str ?? '').trim().replace(/[€\s]/g, '').replace(/,/g, m?.fmt === 'money' ? '' : '.');
  if (t === '') return null;
  if (m?.fmt === 'time') {
    if (t.includes(':')) {
      const parts = t.split(':').map(Number);
      if (parts.some((x) => !Number.isFinite(x))) return null;
      return parts.reduce((acc, x) => acc * 60 + x, 0);
    }
    const n = Number(t);
    return Number.isFinite(n) ? n * 60 : null;
  }
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}
const metricMilestones = (m) => S.milestones.filter((x) => x.metric_id === m.id && x.target_value != null)
  .sort((p, q) => (higherBetter(m) ? p.target_value - q.target_value : q.target_value - p.target_value));
const exactLevel = (a) => Math.min(100, a.level + (a.level >= 100 ? 0 : (a.pct || 0) / 100));
const when = (iso) => {
  const d = new Date(iso);
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) + ' ' + d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false });
};

function formData(form) {
  const o = {};
  for (const [k, v] of new FormData(form)) {
    if (v === '') continue;
    o[k] = form.elements[k]?.type === 'number' || /_id$/.test(k) ? Number(v) : v;
  }
  return o;
}

async function refresh() {
  S = await api('/state');
  render();
}

// ---------------------------------------------------------------- range
function niceTop(max) {
  const tops = [[10, 2], [20, 5], [30, 10], [40, 10], [50, 10], [60, 10], [80, 20], [100, 20]];
  return tops.find(([t]) => t >= max * 1.12 + 0.6) || tops[tops.length - 1];
}
function jitter(id, k) { const x = Math.sin(id * 12.9898 + k * 78.233) * 43758.5453; return (x - Math.floor(x)) - 0.5; }

function renderRange() {
  const host = $('#range');
  const areas = S.areas;
  $('#rangePanel').classList.toggle('hidden', !areas.length);
  $('#areaRows').classList.toggle('hidden', !areas.length);
  if (!areas.length) { host.innerHTML = ''; return; }

  const W = Math.max(280, host.clientWidth || 600);
  const H = Math.round(Math.min(280, Math.max(190, W * 0.3)));
  const gutL = 34, gutR = 6, padT = 34, base = H - 2;
  const plotW = W - gutL - gutR, plotH = base - padT;
  const overall = Number(S.overall_level) || 0;
  const levels = areas.map(exactLevel);
  const [top, step] = niceTop(Math.max(...levels, overall));
  const y = (lvl) => base - (Math.min(lvl, top) / top) * plotH;
  const n = areas.length, cw = plotW / n;
  const hw = cw / 2;
  const fine = top / 10;

  let grid = '';
  for (let v = 0; v <= top + 1e-9; v += step) {
    const yy = y(v).toFixed(1);
    grid += `<line x1="${gutL}" x2="${W - gutR}" y1="${yy}" y2="${yy}" class="${v === 0 ? 'base' : ''}"/>`
      + `<text x="${gutL - 8}" y="${(+yy + 4).toFixed(1)}" text-anchor="end">${v}</text>`;
  }

  const order = areas.map((a, i) => ({ a, i, lvl: levels[i] })).sort((p, q) => q.lvl - p.lvl);
  let peaks = '', labels = '';
  for (const { a, i, lvl } of order) {
    const cx = gutL + cw * (i + 0.5);
    const h = Math.max(4, base - y(lvl));
    const j = (k) => jitter(a.id, k);
    const P = [
      [cx - hw, base],
      [cx - hw * (0.62 + j(1) * 0.1), base - h * (0.36 + j(2) * 0.1)],
      [cx - hw * (0.28 + j(3) * 0.08), base - h * (0.8 + j(4) * 0.08)],
      [cx, base - h],
      [cx + hw * (0.22 + j(5) * 0.08), base - h * (0.86 + j(6) * 0.06)],
      [cx + hw * (0.5 + j(7) * 0.1), base - h * (0.44 + j(8) * 0.1)],
      [cx + hw * (0.78 + j(9) * 0.06), base - h * (0.14 + j(10) * 0.06)],
      [cx + hw, base],
    ];
    const pts = P.map((p) => p.map((v) => v.toFixed(1)).join(',')).join(' ');
    const ridge = 'M' + P.map((p) => p.map((v) => v.toFixed(1)).join(',')).join('L');
    let contours = '';
    for (let v = fine; v < lvl - 1e-9; v += fine) {
      const yy = y(v).toFixed(1);
      contours += `<line x1="${(cx - hw).toFixed(1)}" x2="${(cx + hw).toFixed(1)}" y1="${yy}" y2="${yy}"/>`;
    }
    const prev = prevLevels?.[a.id];
    const rising = prev != null && lvl > prev + 1e-6;
    const from = rising ? Math.max(0.05, Math.max(4, base - y(prev)) / h) : 1;
    peaks += `<g class="peak${rising ? ' rise' : ''}" style="${cvar(a)};--from:${from.toFixed(3)}">
      <clipPath id="clip-${a.id}"><polygon points="${pts}"/></clipPath>
      <polygon class="peak-fill" points="${pts}"/>
      <g class="peak-contour" clip-path="url(#clip-${a.id})">${contours}</g>
      <path class="peak-ridge" d="${ridge}"/>
    </g>`;
    const sy = base - h;
    // keep the summit number clear of the dashed overall-level line
    const dyLine = y(overall);
    let ly = sy - 12;
    if (ly > dyLine - 4 && ly - 14 < dyLine + 4) ly = dyLine - 6;
    labels += `<g style="${cvar(a)}"><path class="summit-dot" d="M${cx.toFixed(1)},${(sy - 4.5).toFixed(1)}l4,7h-8z"/>
      <text class="summit-lvl" x="${cx.toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="middle" paint-order="stroke" stroke="var(--ground-2)" stroke-width="5">${a.level}</text></g>`;
  }
  const dy = y(overall).toFixed(1);
  const datum = `<line class="datum" x1="${gutL}" x2="${W - gutR}" y1="${dy}" y2="${dy}"/>`;

  $('.range-note').textContent = Math.max(...levels) < 1
    ? 'Each peak is one area. Log an action or take an assessment to raise your first peak.'
    : 'Each peak is one area. Height is its level, on the way to 100.';
  const desc = areas.map((a, i) => `${a.name} level ${levels[i].toFixed(1)}`).join(', ') + `. Overall level ${overall.toFixed(1)}.`;
  host.setAttribute('aria-label', desc);
  host.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" aria-hidden="true">
    <clipPath id="plot-clip"><rect x="${gutL}" y="0" width="${plotW}" height="${base + 1}"/></clipPath>
    <g class="grid">${grid}</g><g clip-path="url(#plot-clip)">${peaks}</g>${datum}${labels}</svg>
    <div class="range-feet" style="grid-template-columns:${gutL}px repeat(${n}, minmax(0,1fr)) ${gutR}px"><i></i>${areas.map((a) => `<span style="${cvar(a)}">${glyph(a)}<em>${esc(a.name)}</em></span>`).join('')}<i></i></div>`;
}

// ---------------------------------------------------------------- daily check-in
function renderCheckin() {
  const ci = S.checkin || {};
  $('#checkinPanel').classList.toggle('hidden', !S.areas.length);
  const area = areaById(ci.area_id);
  const target = ci.target || 888;
  const pct = Math.min(100, (S.streak / target) * 100);
  $('#ciStreak').textContent = S.streak;
  $('#ciFill').style.width = pct + '%';
  $('#checkinTrack').setAttribute('aria-valuenow', S.streak);
  $('#checkinPanel').classList.toggle('done', !!ci.done_today);
  const best = ci.best > S.streak ? ` Best <span class="num">${fmtN(ci.best)}</span>.` : '';
  $('#checkinNote').innerHTML = ci.done_today
    ? `Checked in today.${best} The next check-in opens at <span class="num">00:00</span>.`
    : `Check in once a day, before <span class="num">00:00</span>, for <span class="num">+${fmtN(ci.xp)}</span> XP${area ? ` in ${esc(area.name)}` : ''}.${best}`;
  const b = $('#checkinBtn');
  b.disabled = !!ci.done_today;
  $('span', b).textContent = ci.done_today ? 'Checked in' : 'Check in';
}

// ---------------------------------------------------------------- render
function render() {
  const overall = Number(S.overall_level) || 0;
  $('#ovLevel').textContent = Math.floor(overall);
  $('#ovExact').textContent = overall.toFixed(1);
  $('#streak').textContent = S.streak;
  $('#xpToday').textContent = fmtXP(S.xp_today);
  $('#xpWeek').textContent = fmtXP(S.xp_week);
  $('#emptyState').classList.toggle('hidden', S.areas.length > 0);
  renderCheckin();

  // area selects
  const opts = S.areas.map((a) => `<option value="${a.id}">${esc(a.name)}</option>`).join('');
  $$('.areaSelect').forEach((sel) => { const v = sel.value; sel.innerHTML = opts; if (v) sel.value = v; });

  renderRange();
  renderDisc();
  prevLevels = Object.fromEntries(S.areas.map((a) => [a.id, exactLevel(a)]));

  // area rows
  $('#areaRows').innerHTML = S.areas.map((a) => `
    <div class="area-row" style="${cvar(a)}">
      ${tile(a)}
      <div class="name">${esc(a.name)}</div>
      <div class="lvl num">${a.level}<small>Level</small></div>
      <div class="sub">${a.level >= 100 ? 'Max level reached' : `<span class="num">${fmtN(a.into_level)} / ${fmtN(a.level_span)}</span> XP to level ${a.level + 1}`}
        · ${a.assessed_level != null ? `Assessed <span class="num">${a.assessed_level.toFixed(1)}</span>` : 'Not assessed yet'}
        <br>Milestones <span class="num">${fmtN(a.milestone_xp)} / ${fmtN(a.milestone_pool)}</span> · Quests <span class="num">${fmtN(a.quest_xp)} / ${fmtN(a.quest_cap)}</span>${a.quest_xp >= a.quest_cap && a.quest_cap > 0 ? ' (quest XP full)' : ''}</div>
      <div class="meter" role="progressbar" aria-label="${esc(a.name)} progress to next level" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(a.pct)}"><i style="width:${a.pct}%"></i></div>
    </div>`).join('');

  const open = S.quests.filter((q) => q.status === 'open');
  $('#homeQuests').innerHTML = open.length ? `<div class="list">${open.map((q) => questRow(q)).join('')}</div>` : '<p class="empty-line">No open quests. Nice.</p>';
  const evs = showAllEvents ? S.events : S.events.slice(0, 8);
  $('#events').innerHTML = evs.map((e) => {
    const a = areaById(e.area_id);
    const kindIc = KIND_ICONS[e.kind] ? icon(KIND_ICONS[e.kind], 'ic kind') : '';
    return `<li><span class="t"><span>${kindIc}${esc(cleanTitle(e.title))}${e.note ? ` <span class="note">· ${esc(e.note)}</span>` : ''}</span>
      <span class="when"><span class="num">${when(e.created_at)}</span>${a ? tagline(a) : ''}</span></span>
      <b class="amt num ${e.xp_delta >= 0 ? 'xp-pos' : 'xp-neg'}">${fmtXP(e.xp_delta)}</b>
      <button class="icon-btn" data-undo="${e.id}" title="Undo" aria-label="Undo ${esc(e.title)}">${icon('i-undo')}</button></li>`;
  }).join('');
  $('#events').classList.toggle('hidden', !S.events.length);
  $('#eventsEmpty').classList.toggle('hidden', S.events.length > 0);
  $('#eventsMore').classList.toggle('hidden', S.events.length <= 8);
  $('#eventsMore').textContent = showAllEvents ? 'Show less' : `Show all ${S.events.length}`;

  // log tab
  $('#logAreas').innerHTML = S.areas.map((a) => {
    const acts = S.actions.filter((x) => x.area_id === a.id);
    return `<section class="log-area" style="${cvar(a)}">
      <div class="log-head">${tile(a, 'sm')}<h3>${esc(a.name)}</h3><span class="lvl-tag">Level<span class="num">${a.level}</span></span></div>
      <div class="action-grid">${acts.map((x) => `
        <button class="action-btn ${x.xp >= 0 ? 'pos' : 'neg'}${flashAction === x.id ? ' flash' : ''}" data-log="${x.id}">${esc(x.name)}<span class="xp"><span class="num">${fmtXP(x.xp)}</span> XP</span></button>`).join('') || '<p class="muted">No actions yet, add some in Setup.</p>'}</div></section>`;
  }).join('') || '<p class="empty-line">Create areas on Home or in Setup first.</p>';
  flashAction = null;

  // quests tab
  $('#questList').innerHTML = ['daily', 'weekly', 'once'].map((r) => {
    const qs = S.quests.filter((q) => q.recurrence === r);
    if (!qs.length) return '';
    return `<h3 class="sec">${{ daily: 'Daily', weekly: 'Weekly', once: 'One-off' }[r]}</h3><div class="list">${qs.map((q) => questRow(q, true)).join('')}</div>`;
  }).join('') || '<p class="empty-line">No quests yet. Create your first one below.</p>';

  // milestones tab
  renderMilestones();
  updateMilestoneMetrics();

  // assess tab
  $('#assessForms').innerHTML = S.areas.map((a) => `
    <form class="panel assess" style="${cvar(a)}" data-area="${a.id}">
      <div class="assess-head">${tile(a, 'sm')}<h3>${esc(a.name)}</h3><span class="muted">${a.assessed_level != null ? 'Last <span class="num">' + a.assessed_level.toFixed(1) + '</span>' : 'Not assessed'} · Game level <span class="num">${a.level}</span></span></div>
      ${a.metrics.length ? a.metrics.map((m) => `
        <div class="metric-row"><div><b>${esc(m.name)}</b><span class="unit">${esc(m.unit)}</span>
          <div class="scale">0 = ${valHTML(m, m.level0_value)}${m.level0_label ? ' (' + esc(m.level0_label) + ')' : ''} · 100 = ${valHTML(m, m.level100_value)}${m.level100_label ? ' (' + esc(m.level100_label) + ')' : ''}${m.weight !== 1 ? ' · weight <span class="num">' + m.weight + '</span>' : ''}</div></div>
          <input ${m.fmt === 'time' ? 'inputmode="numeric" placeholder="m:ss"' : 'type="number" step="any" placeholder="value"'} name="m${m.id}" value="${esc(m.fmt === 'time' ? plainVal(m, m.current_value) : m.current_value ?? '')}" aria-label="${esc(m.name)} current value"></div>`).join('') + `
        <div class="btn-row" style="margin:16px 0 0">
          <button class="btn primary" name="mode" value="set">${a.assessed_level == null ? 'Set starting level' : 'Recalibrate level'}</button>
          ${a.assessed_level == null ? '' : '<button class="btn" name="mode" value="record">Record only</button>'}
        </div>` : '<p class="muted" style="margin:12px 0 0">Add metrics for this area in Setup first.</p>'}
    </form>`).join('');
  loadAssessHistory();

  // setup tab
  $('#setupAreas').innerHTML = S.areas.length ? `<div class="list">${S.areas.map((a) => `<div class="item" data-area-row="${a.id}">${tile(a, 'sm')}<div class="grow"><div class="title">${esc(a.name)}</div><div class="meta"><span><span class="num">${fmtN(a.xp)}</span> XP</span></div></div>
    <button class="icon-btn" data-reset-area="${a.id}" title="Reset XP to 0" aria-label="Reset ${esc(a.name)} XP to 0">${icon('i-undo')}</button>
    <button class="icon-btn" data-edit-area="${a.id}" title="Edit" aria-label="Edit ${esc(a.name)}">${icon('i-edit')}</button>
    <button class="icon-btn danger" data-del-area="${a.id}" title="Delete" aria-label="Delete ${esc(a.name)}">${icon('i-x')}</button></div>`).join('')}</div>` : '<p class="empty-line">No areas yet.</p>';
  const allMetrics = S.areas.flatMap((a) => a.metrics.map((m) => `<div class="item">${tile(a, 'sm')}
    <div class="grow"><div class="title">${esc(m.name)}</div><div class="meta"><span>0 = ${valHTML(m, m.level0_value)}</span><span>100 = ${valHTML(m, m.level100_value)}</span><span>weight <span class="num">${m.weight}</span></span></div></div>
    <button class="icon-btn danger" data-del-metric="${m.id}" title="Delete" aria-label="Delete metric ${esc(m.name)}">${icon('i-x')}</button></div>`));
  $('#setupMetrics').innerHTML = allMetrics.length ? `<div class="list">${allMetrics.join('')}</div>` : '<p class="empty-line">No metrics yet.</p>';
  const actRows = S.areas.flatMap((a) => S.actions.filter((x) => x.area_id === a.id).map((x) => `<div class="item"><span class="dot" style="${cvar(a)}"></span><div class="grow"><div class="title">${esc(x.name)}</div><div class="meta">${tagline(a)}</div></div>
      <b class="num ${x.xp >= 0 ? 'xp-pos' : 'xp-neg'}">${fmtXP(x.xp)}</b><button class="icon-btn danger" data-del-action="${x.id}" title="Delete" aria-label="Delete action ${esc(x.name)}">${icon('i-x')}</button></div>`));
  $('#setupActions').innerHTML = actRows.length ? `<div class="list">${actRows.join('')}</div>` : '<p class="empty-line">No actions yet.</p>';
  const af = $('#areaForm');
  if (!af.contains(document.activeElement)) fillPickers(af);
}

// ---------------------------------------------------------------- milestones
function msCondition(m) {
  const met = metricById(m.metric_id);
  if (met && m.target_value != null) return `${esc(met.name)} ${higherBetter(met) ? 'at' : 'down to'} ${valHTML(met, m.target_value)}`;
  if (m.target_level) return `Area level <span class="num">${m.target_level}</span>`;
  return 'Marked by hand';
}

function trackerCard(a, m) {
  const ms = metricMilestones(m);
  const done = ms.filter((x) => x.achieved_at).length;
  const next = ms.find((x) => !x.achieved_at);
  const cur = m.current_value ?? (m.kind === 'count' ? m.level0_value : null);
  let sub;
  if (!ms.length) sub = 'No milestones on this value yet';
  else if (!next) sub = `All <span class="num">${ms.length}</span> milestones reached`;
  else {
    const gap = cur == null ? null : Math.abs(next.target_value - cur);
    sub = `Next ${valHTML(m, next.target_value)}${gap != null ? ` · ${m.fmt === 'time' ? `<span class="num">${clock(gap)}</span>` : valHTML(m, gap)} to go` : ''}`;
  }
  const chips = ms.map((x) => `<span class="ms-chip${x.achieved_at ? ' done' : x === next ? ' next' : ''}" title="${esc(x.title)} · ${x.achieved_at ? 'reached' : '+' + fmtN(x.xp_value) + ' XP'}"><i></i>${valHTML(m, x.target_value)}</span>`).join('');
  const count = m.kind === 'count';
  const step = m.step || 1;
  const update = count
    ? `<button type="button" class="btn small good" data-add="${step}">+${m.fmt === 'money' ? '€' : ''}${trim(step)}</button>
       <button type="button" class="btn small good" data-add="${step * 5}">+${m.fmt === 'money' ? '€' : ''}${trim(step * 5)}</button>
       <input name="v" inputmode="decimal" placeholder="add" aria-label="Amount to add to ${esc(m.name)}" autocomplete="off">
       <button class="btn small">Add</button>`
    : `<button type="button" class="icon-btn" data-nudge="-1" aria-label="Lower by ${trim(step)}">${icon('i-minus')}</button>
       <input name="v" inputmode="decimal" value="${esc(plainVal(m, cur))}" aria-label="New value for ${esc(m.name)}" autocomplete="off">
       <button type="button" class="icon-btn" data-nudge="1" aria-label="Raise by ${trim(step)}">${icon('i-log')}</button>
       <button class="btn small good">Save</button>`;
  const hist = m.history.slice().reverse();
  const histRows = hist.slice(0, 60).map(([id, day, v]) => `<li><span class="num">${esc(day)}</span><span>${valHTML(m, v)}</span>
    <button type="button" class="icon-btn danger" data-del-value="${id}" title="Delete" aria-label="Delete ${esc(m.name)} value of ${esc(day)}">${icon('i-x')}</button></li>`).join('');
  return `<article class="tracker" style="${cvar(a)}" data-metric="${m.id}">
    <header class="t-head">
      <div class="grow"><h4>${esc(m.name)}</h4><p class="t-sub">${sub}</p></div>
      <div class="t-now">${valHTML(m, cur)}<small>${ms.length ? `<span class="num">${done}/${ms.length}</span> reached` : ''}${m.best != null && m.best !== cur ? ` · best ${valHTML(m, m.best)}` : ''}</small></div>
    </header>
    <div class="chart" data-chart="${m.id}" role="img" aria-label="${esc(m.name)} over time"></div>
    ${chips ? `<div class="ms-chips">${chips}</div>` : ''}
    <form class="t-update" data-metric="${m.id}">${update}</form>
    <details class="t-hist" data-hist="${m.id}"${openHist.has(m.id) ? ' open' : ''}><summary>History <span class="num">${m.history.length}</span></summary>
      <ul>${histRows}</ul>
      <form class="t-past" data-metric="${m.id}">
        <label>Day <input type="date" name="day" max="${S.today}" value="${S.today}" required></label>
        <label>${count ? 'Total that day' : 'Value'} <input name="v" inputmode="decimal" placeholder="${m.fmt === 'time' ? 'm:ss' : ''}" required autocomplete="off"></label>
        <button class="btn small">Save day</button>
      </form>
    </details>
  </article>`;
}

function renderMilestones() {
  const total = S.milestones.length, reached = S.milestones.filter((m) => m.achieved_at).length;
  $('#msCount').innerHTML = total ? `<span class="num">${reached}</span> of <span class="num">${total}</span> reached` : '';
  $$('#msRange button').forEach((b) => b.classList.toggle('on', b.dataset.range === msRange));
  const blocks = S.areas.map((a) => {
    const tracked = a.metrics;
    const loose = S.milestones.filter((m) => m.area_id === a.id && !(m.metric_id && m.target_value != null && tracked.some((t) => t.id === m.metric_id)));
    if (!tracked.length && !loose.length) return '';
    const all = S.milestones.filter((m) => m.area_id === a.id);
    const n = all.filter((m) => m.achieved_at).length;
    return `<section class="ms-area" style="${cvar(a)}">
      <div class="log-head">${tile(a, 'sm')}<h3>${esc(a.name)}</h3><span class="lvl-tag"><span class="num">${n}/${all.length}</span> milestones · Level<span class="num">${a.level}</span></span></div>
      ${tracked.length ? `<div class="trackers">${tracked.map((m) => trackerCard(a, m)).join('')}</div>` : ''}
      ${loose.length ? `<div class="list loose">${loose.map((m) => `<div class="item quest">
        <span class="ms-key${m.achieved_at ? ' done' : ''}" style="${cvar(a)}"></span>
        <div class="grow"><div class="title">${esc(m.title)}</div><div class="meta"><span>${msCondition(m)}</span><span><span class="num xp-pos">+${fmtN(m.xp_value)}</span> XP</span>${m.achieved_at ? `<span>On <span class="num">${when(m.achieved_at)}</span></span>` : ''}</div></div>
        ${m.achieved_at ? `<span class="status">${icon('i-check')}Reached</span>` : `<button class="btn small good" data-achieve="${m.id}">Mark reached</button>`}
        <button class="icon-btn danger" data-del-milestone="${m.id}" title="Delete" aria-label="Delete milestone ${esc(m.title)}">${icon('i-x')}</button></div>`).join('')}</div>` : ''}
    </section>`;
  }).join('');
  const orphan = S.milestones.filter((m) => !areaById(m.area_id));
  $('#milestoneList').innerHTML = (blocks + (orphan.length ? `<div class="list loose">${orphan.map((m) => `<div class="item"><div class="grow"><div class="title">${esc(m.title)}</div></div><button class="icon-btn danger" data-del-milestone="${m.id}" aria-label="Delete milestone ${esc(m.title)}">${icon('i-x')}</button></div>`).join('')}</div>` : ''))
    || '<p class="empty-line">No milestones yet. Restore the pack below, or track a value and add your own.</p>';
  renderCharts();
}

const DAY = 86400000;
const dayMs = (d) => Date.parse(d + 'T00:00:00Z');
const dayLabel = (t, long) => new Date(t).toLocaleDateString('en-GB', long ? { month: 'short', year: 'numeric', timeZone: 'UTC' } : { day: 'numeric', month: 'short', timeZone: 'UTC' });

function renderCharts() {
  if ($('#tab-milestones').classList.contains('hidden')) return;
  $$('[data-chart]').forEach((host) => {
    const m = metricById(Number(host.dataset.chart));
    const a = m && areaById(m.area_id);
    if (m && a) drawChart(host, m, a);
  });
}

function drawChart(host, m, a) {
  const W = Math.max(240, host.clientWidth || 320), H = 150;
  const L = 50, R = 10, T = 10, B = 22;
  const pw = W - L - R, ph = H - T - B;
  const end = dayMs(S.today);
  const pts = m.history.map(([, d, v]) => [dayMs(d), v]);
  const first = pts.length ? pts[0][0] : end;
  let start = msRange === 'all' ? Math.min(first, end - 29 * DAY) : end - (Number(msRange) - 1) * DAY;
  if (start >= end) start = end - 29 * DAY;
  const before = pts.filter((p) => p[0] < start).pop();
  const win = pts.filter((p) => p[0] >= start);
  const line = before ? [[start, before[1]], ...win] : win;
  const ms = metricMilestones(m);
  const vals = [...line.map((p) => p[1]), m.level0_value, m.level100_value];
  let lo = Math.min(...vals), hi = Math.max(...vals);
  if (hi === lo) { hi += 1; lo -= 1; }
  const padV = (hi - lo) * 0.06; lo -= padV; hi += padV;
  const up = higherBetter(m);
  // better is always up: for times and body fat the axis runs downwards
  const y = (v) => T + (up ? (hi - v) / (hi - lo) : (v - lo) / (hi - lo)) * ph;
  const x = (t) => L + ((t - start) / (end - start)) * pw;
  const f = (n) => n.toFixed(1);

  let grid = '', labels = '';
  const marks = [{ v: m.level0_value, cls: 'start', label: tickVal(m, m.level0_value) },
    ...ms.map((x2) => ({ v: x2.target_value, cls: x2.achieved_at ? 'done' : 'goal', label: tickVal(m, x2.target_value) }))];
  if (!ms.some((x2) => x2.target_value === m.level100_value)) marks.push({ v: m.level100_value, cls: 'goal', label: tickVal(m, m.level100_value) });
  marks.sort((p, q) => y(q.v) - y(p.v));
  let lastY = Infinity;
  for (const mk of marks) {
    const yy = y(mk.v);
    grid += `<line class="mk ${mk.cls}" x1="${L}" x2="${W - R}" y1="${f(yy)}" y2="${f(yy)}"/>`;
    if (lastY - yy >= 11) { labels += `<text class="tick ${mk.cls}" x="${L - 7}" y="${f(yy + 3.5)}" text-anchor="end">${esc(mk.label)}</text>`; lastY = yy; }
  }
  const span = end - start, long = span > 400 * DAY;
  const xt = [start, start + span / 2, end].map((t, i) => `<text class="tick" x="${f(x(t))}" y="${H - 6}" text-anchor="${['start', 'middle', 'end'][i]}">${dayLabel(t, long)}</text>`).join('');

  let path = '', fill = '', tail = '', dots = '';
  if (line.length) {
    const P = line.map(([t, v]) => [x(t), y(v)]);
    path = 'M' + P.map((p) => p.map(f).join(',')).join('L');
    const lastP = P[P.length - 1], lastT = line[line.length - 1][0];
    const base = T + ph;
    const ext = lastT < end ? `L${f(x(end))},${f(lastP[1])}` : '';
    fill = `<path class="c-fill" d="${path}${ext}L${f(lastT < end ? x(end) : lastP[0])},${base}L${f(P[0][0])},${base}Z"/>`;
    if (lastT < end) tail = `<line class="c-tail" x1="${f(lastP[0])}" x2="${f(x(end))}" y1="${f(lastP[1])}" y2="${f(lastP[1])}"/>`;
    if (win.length <= 90) dots = win.map(([t, v]) => `<circle class="c-dot" cx="${f(x(t))}" cy="${f(y(v))}" r="2.6"><title>${dayLabel(t)}: ${esc(plainVal(m, v))}</title></circle>`).join('');
    const lw = win[win.length - 1];
    if (lw) dots += `<circle class="c-now" cx="${f(x(lw[0]))}" cy="${f(y(lw[1]))}" r="4"/>`;
  }
  host.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" aria-hidden="true">
    <rect class="c-plot" x="${L}" y="${T}" width="${pw}" height="${ph}"/>
    <g class="c-grid">${grid}</g>${fill}<path class="c-line" d="${path}"/>${tail}${dots}${labels}${xt}</svg>`;
  const cur = m.current_value;
  host.setAttribute('aria-label', `${m.name}: ${line.length} values shown, now ${plainVal(m, cur)}; goal ${plainVal(m, m.level100_value)}.`);
}

// ---------------------------------------------------------------- disc
// A radar scope: each area is a sector, hatched out to its level; tracked values are bearings,
// their milestones the contacts along them. The overall level is the dashed ring.
function renderDisc() {
  const host = $('#disc');
  const areas = S.areas;
  $('#discPanel').classList.toggle('hidden', !areas.length);
  if (!areas.length) { host.innerHTML = ''; return; }
  const size = Math.max(300, Math.min(500, host.clientWidth || 380));
  const c = size / 2, Rb = c - 40, R = Rb - 8, r0 = Math.max(19, R * 0.16);
  const rr = (l) => r0 + (R - r0) * Math.max(0, Math.min(100, l)) / 100;
  const pol = (r, ang) => [c + r * Math.cos(ang), c + r * Math.sin(ang)];
  const f = (n) => n.toFixed(1);
  const P = (r, ang) => pol(r, ang).map(f).join(',');
  const ln = (r1, r2, ang, cls) => `<line class="${cls}" x1="${f(pol(r1, ang)[0])}" y1="${f(pol(r1, ang)[1])}" x2="${f(pol(r2, ang)[0])}" y2="${f(pol(r2, ang)[1])}"/>`;
  const sector = (ri, ro, a0, a1) => {
    const lg = a1 - a0 > Math.PI ? 1 : 0;
    return `M${P(ri, a0)}L${P(ro, a0)}A${f(ro)},${f(ro)} 0 ${lg} 1 ${P(ro, a1)}L${P(ri, a1)}A${f(ri)},${f(ri)} 0 ${lg} 0 ${P(ri, a0)}Z`;
  };
  const arc = (r, a0, a1) => `M${P(r, a0)}A${f(r)},${f(r)} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${P(r, a1)}`;
  const diamond = (r, ang, s) => { const [px, py] = pol(r, ang); return `M${f(px)},${f(py - s)}L${f(px + s)},${f(py)}L${f(px)},${f(py + s)}L${f(px - s)},${f(py)}Z`; };
  const TAU = Math.PI * 2, UP = -Math.PI / 2;

  // bezel: degree ticks, longer every 10 and 30
  let bezel = `<circle class="d-bezel" cx="${c}" cy="${c}" r="${f(Rb)}"/><circle class="d-bezel" cx="${c}" cy="${c}" r="${f(Rb + 13)}"/>`;
  for (let d = 0; d < 360; d += 2) {
    const ang = UP + (d * Math.PI) / 180;
    const len = d % 30 === 0 ? 9 : d % 10 === 0 ? 6 : 3;
    bezel += ln(Rb + 13 - len, Rb + 13, ang, d % 30 === 0 ? 'd-tick major' : 'd-tick');
  }
  // range rings, crosshair and range labels
  let grid = `<circle class="d-glass" cx="${c}" cy="${c}" r="${f(R)}"/>`;
  for (const v of [25, 50, 75]) grid += `<circle class="d-ring" cx="${c}" cy="${c}" r="${f(rr(v))}"/>`;
  grid += `<circle class="d-ring edge" cx="${c}" cy="${c}" r="${f(R)}"/>`;
  for (let k = 0; k < 4; k++) grid += ln(r0, R, UP + (k * Math.PI) / 2, 'd-cross');
  for (let k = 0; k < 4; k++) grid += ln(r0, R, UP + Math.PI / 4 + (k * Math.PI) / 2, 'd-cross faint');
  let rangeLbl = '';
  for (const v of [25, 50, 75, 100]) {
    const [lx, ly] = pol(rr(v), UP + 0.13);
    rangeLbl += `<text class="d-range-n" x="${f(lx)}" y="${f(ly + 3)}" text-anchor="middle">${v}</text>`;
  }

  const n = areas.length, span = TAU / n, gap = Math.min(0.045, span * 0.05);
  let defs = '', sectors = '', contacts = '', band = '', feet = '';
  areas.forEach((a, i) => {
    const hue = areaColor(a);
    const a0 = UP - span / 2 + i * span + gap, a1 = a0 + span - 2 * gap, mid = (a0 + a1) / 2;
    const lvl = exactLevel(a), rl = rr(lvl);
    defs += `<pattern id="dh${a.id}" width="4.5" height="4.5" patternUnits="userSpaceOnUse" patternTransform="rotate(${f(((mid * 180) / Math.PI) + 45)})"><line x1="0" y1="0" x2="0" y2="4.5" stroke="${esc(hue)}" stroke-width="1"/></pattern>`;
    // sector edges, then the hatched return out to the level with a hard edge and end brackets
    let sg = ln(r0, R, a0, 'd-edge') + ln(r0, R, a1, 'd-edge');
    if (lvl > 0.05) {
      sg += `<path class="d-wash" d="${sector(r0, rl, a0, a1)}"/><path class="d-hatch" d="${sector(r0, rl, a0, a1)}" fill="url(#dh${a.id})"/>`
        + `<path class="d-front" d="${arc(rl, a0, a1)}"/>` + ln(rl - 5, rl + 5, a0, 'd-bracket') + ln(rl - 5, rl + 5, a1, 'd-bracket');
    }
    sectors += `<g style="${cvar(a)}">${sg}</g>`;
    // the area's band on the bezel
    band += `<g style="${cvar(a)}"><path class="d-band" d="${sector(Rb + 1.5, Rb + 4.5, a0, a1)}"/></g>`;
    // bearings (one per tracked value) and their milestones as contacts
    const mets = a.metrics;
    const k = mets.length, inset = (a1 - a0) * (k > 1 ? 0.1 : 0.5);
    let cg = '';
    mets.forEach((m, j) => {
      const ang = k === 1 ? mid : a0 + inset + ((a1 - a0 - 2 * inset) * j) / (k - 1);
      const sc = score(m, m.current_value);
      cg += ln(r0, R, ang, 'd-bearing');
      if (sc > 0.2) cg += ln(r0, rr(sc), ang, 'd-prog') + `<circle class="d-head" cx="${f(pol(rr(sc), ang)[0])}" cy="${f(pol(rr(sc), ang)[1])}" r="1.8"/>`;
      const list = metricMilestones(m);
      const next = list.find((x) => !x.achieved_at);
      for (const x2 of list) {
        const r = rr(score(m, x2.target_value));
        cg += `<path class="d-ms${x2.achieved_at ? ' done' : x2 === next ? ' next' : ''}" d="${diamond(r, ang, x2.achieved_at ? 3.4 : 3)}"><title>${esc(x2.title)}${x2.achieved_at ? ' · reached' : ''}</title></path>`;
        if (x2 === next) { const [px, py] = pol(r, ang); cg += `<circle class="d-lock" cx="${f(px)}" cy="${f(py)}" r="5.6"/>`; }
      }
    });
    const loose = S.milestones.filter((m) => m.area_id === a.id && !(m.metric_id && m.target_value != null && mets.some((t) => t.id === m.metric_id)));
    loose.forEach((m, j) => {
      const r = m.target_level ? rr(m.target_level) : R - 6;
      const ang = m.target_level ? mid : a0 + ((a1 - a0) * (j + 1)) / (loose.length + 1);
      cg += `<path class="d-ms${m.achieved_at ? ' done' : ''}" d="${diamond(r, ang, 3)}"><title>${esc(m.title)}${m.achieved_at ? ' · reached' : ''}</title></path>`;
    });
    contacts += `<g style="${cvar(a)}">${cg}</g>`;
    const [gx, gy] = pol(Rb + 27, mid);
    feet += `<g style="${cvar(a)}"><use href="#g-${glyphKey(a) || 'peak'}" class="d-glyph" x="${f(gx - 7.5)}" y="${f(gy - 7.5)}" width="15" height="15"/></g>`;
  });

  // sweep: a phosphor beam with a fading trail
  let trail = '';
  const steps = 14, trailSpan = 0.62;
  for (let k = 0; k < steps; k++) {
    const b1 = UP - (k * trailSpan) / steps, b0 = b1 - trailSpan / steps - 0.004;
    trail += `<path d="${sector(r0, R, b0, b1)}" fill-opacity="${(0.13 * (1 - k / steps) ** 1.6).toFixed(3)}"/>`;
  }
  const sweep = `<g class="d-sweep" style="transform-origin:${c}px ${c}px">${trail}${ln(r0, R, UP, 'd-beam')}</g>`;

  const overall = Number(S.overall_level) || 0, ro = rr(overall);
  const datum = `<circle class="d-datum" cx="${c}" cy="${c}" r="${f(ro)}"/>`;
  // reticle hub
  let hub = `<circle class="d-hub" cx="${c}" cy="${c}" r="${f(r0)}"/>`;
  for (let k = 0; k < 4; k++) hub += ln(r0, r0 + 5, UP + (k * Math.PI) / 2, "d-reticle");
  const hubFont = Math.min(13, r0 * 0.6);
  hub += `<text class="d-hub-n" x="${c}" y="${f(c + hubFont * 0.36)}" text-anchor="middle" style="font-size:${f(hubFont)}px">${overall.toFixed(1)}</text>`;

  const reached = S.milestones.filter((m) => m.achieved_at).length;
  const cb = (x, y, dx, dy) => `<path class="d-corner" d="M${x},${y + dy * 12}V${y}H${x + dx * 12}"/>`;
  const hud = cb(1, 1, 1, 1) + cb(size - 1, 1, -1, 1) + cb(1, size - 1, 1, -1) + cb(size - 1, size - 1, -1, -1)
    + `<text class="d-hud" x="8" y="20"><tspan class="w">AREAS</tspan><tspan class="n" x="8" dy="14">${String(n).padStart(2, '0')}</tspan></text>`
    + `<text class="d-hud" x="${size - 8}" y="20" text-anchor="end"><tspan class="w">MILESTONES</tspan><tspan class="n" x="${size - 8}" dy="14">${reached}/${S.milestones.length}</tspan></text>`
    + `<text class="d-hud" x="8" y="${size - 22}"><tspan class="w">OVERALL</tspan><tspan class="n" x="8" dy="14">${overall.toFixed(1)}</tspan></text>`
    + `<text class="d-hud" x="${size - 8}" y="${size - 22}" text-anchor="end"><tspan class="w">RANGE</tspan><tspan class="n" x="${size - 8}" dy="14">0–100</tspan></text>`;

  host.innerHTML = `<svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" aria-hidden="true">
    <defs>${defs}</defs>${hud}${grid}${bezel}${band}${sectors}${sweep}${contacts}${rangeLbl}${datum}${hub}${feet}</svg>`;
  const reachedOf = (a) => { const all = S.milestones.filter((m) => m.area_id === a.id); return [all.filter((m) => m.achieved_at), all]; };
  host.setAttribute('aria-label', areas.map((a) => { const [d, t] = reachedOf(a); return `${a.name} level ${exactLevel(a).toFixed(1)}, ${d.length} of ${t.length} milestones`; }).join('; ') + `. Overall ${overall.toFixed(1)}.`);
  $('#discLegend').innerHTML = areas.map((a) => {
    const [d, t] = reachedOf(a);
    const ticks = t.length ? `<div class="dl-ticks" aria-hidden="true">${t.map((m) => `<i${m.achieved_at ? ' class="on"' : ''}></i>`).join('')}</div>` : '<span class="dl-none">No milestones yet</span>';
    return `<div class="dl-row" style="${cvar(a)}"><span class="dl-name">${glyph(a)}${esc(a.name)}</span>
      <span class="dl-lvl num">${exactLevel(a).toFixed(1)}</span>
      ${ticks}<span class="dl-ms">${t.length ? `<span class="num">${d.length}/${t.length}</span>` : ''}</span></div>`;
  }).join('');
}

function pickers(form, iconKey, color) {
  $('[data-picker=icon]', form).innerHTML = GLYPHS.map(([k, label]) => `<label title="${label}"><input type="radio" name="icon" value="${k}" ${k === iconKey ? 'checked' : ''} aria-label="${label}"><span>${icon('g-' + k, 'glyph')}</span></label>`).join('');
  $('[data-picker=color]', form).innerHTML = PALETTE.map((p) => `<label title="${p.name}" style="--c:${p.hex}"><input type="radio" name="color" value="${p.hex}" ${p.hex === color ? 'checked' : ''} aria-label="${p.name}"><span></span></label>`).join('');
}
function fillPickers(form) {
  const used = new Set(S.areas.map((a) => areaColor(a)));
  const free = PALETTE.find((p) => !used.has(p.hex)) || PALETTE[S.areas.length % PALETTE.length];
  pickers(form, 'peak', free.hex);
}

function questRow(q, full = false) {
  const a = areaById(q.area_id);
  const meta = [tagline(a), `<span><span class="num xp-pos">+${fmtN(q.xp_reward)}</span> XP</span>`, q.xp_penalty ? `<span><span class="num xp-neg">−${fmtN(q.xp_penalty)}</span> if failed</span>` : '', q.due_date ? `<span>Due <span class="num">${esc(q.due_date)}</span></span>` : '', full && q.completions ? `<span>${q.completions}× done</span>` : ''].filter(Boolean).join('');
  const btns = q.status === 'open'
    ? `<button class="btn small good" data-done="${q.id}">${icon('i-check')}Done</button>${q.xp_penalty ? `<button class="btn small bad" data-fail="${q.id}">Failed</button>` : ''}`
    : `<span class="tag ${q.status}">${q.status === 'done' ? icon('i-check') : ''}${q.status === 'done' ? 'Done' : q.status === 'failed' ? 'Failed' : esc(q.status)}</span>`;
  return `<div class="item quest"><div class="grow"><div class="title">${esc(q.title)}</div>${q.description ? `<div class="desc">${esc(q.description)}</div>` : ''}<div class="meta">${meta}</div></div>${btns}
    ${full ? `<button class="icon-btn danger" data-del-quest="${q.id}" title="Delete" aria-label="Delete quest ${esc(q.title)}">${icon('i-x')}</button>` : ''}</div>`;
}

function updateMilestoneMetrics() {
  const aid = Number($('#msArea').value);
  const a = areaById(aid);
  const keep = $('#msMetric').value;
  $('#msMetric').innerHTML = '<option value="">(none)</option>' + (a ? a.metrics.map((m) => `<option value="${m.id}">${esc(m.name)}${m.unit ? ' (' + esc(m.unit) + ')' : ''}</option>`).join('') : '');
  if (keep && a?.metrics.some((m) => String(m.id) === keep)) $('#msMetric').value = keep;
  updateTargetHint();
}
function updateTargetHint() {
  const m = metricById(Number($('#msMetric').value));
  $('#msTargetHint').textContent = m ? (m.fmt === 'time' ? 'a time like 3:45' : m.unit || '') : 'pick a value first';
  $('#msTarget').placeholder = m ? plainVal(m, m.level100_value) : '';
}

async function loadAssessHistory() {
  const hist = await api('/assessments');
  $('#assessHistory').innerHTML = hist.length ? `<div class="list">${hist.slice().reverse().map((h) => {
    const a = areaById(h.area_id);
    return `<div class="item">${a ? tile(a, 'sm') : ''}<div class="grow"><div class="title">${a ? esc(a.name) : 'Deleted area'} <span class="num" style="${cvar(a)};color:var(--c)">${h.level.toFixed(1)}</span></div>
      <div class="meta">${h.details.map((d) => `<span>${esc(d.name)}: <span class="num">${d.value}</span> (${d.score})</span>`).join('')}</div></div><span class="num muted" style="font-size:12px">${when(h.taken_at)}</span></div>`;
  }).join('')}</div>` : '<p class="empty-line">No assessments yet.</p>';
}

function openAreaEdit(id) {
  $$('.area-edit').forEach((f) => f.remove());
  const a = areaById(id);
  const row = $(`[data-area-row="${id}"]`);
  if (!a || !row) return;
  row.insertAdjacentHTML('afterend', `<form class="form area-edit item" data-id="${id}" style="display:flex;flex-direction:column;align-items:stretch;margin:0">
    <label>Name <input name="name" value="${esc(a.name)}" required></label>
    <fieldset class="picker"><legend>Icon</legend><div class="glyph-pick" data-picker="icon"></div></fieldset>
    <fieldset class="picker"><legend>Colour</legend><div class="swatch-pick" data-picker="color"></div></fieldset>
    <div class="btn-row" style="margin:0"><button class="btn primary">Save</button><button type="button" class="btn" data-cancel-edit>Cancel</button></div></form>`);
  pickers(row.nextElementSibling, glyphKey(a) || 'peak', areaColor(a));
}

// ---------------------------------------------------------------- events
document.addEventListener('click', async (ev) => {
  const b = ev.target.closest('button, [data-tab]');
  if (!b) return;
  const d = b.dataset;
  try {
    if (d.tab) {
      showTab(d.tab);
    } else if (d.log) { const r = await api('/log', { body: { action_id: Number(d.log) } }); flashAction = Number(d.log); feedback(r); await refresh(); }
    else if (d.undo) { if (confirm('Undo this entry?')) { await api('/events/' + d.undo, { method: 'DELETE' }); await refresh(); } }
    else if (d.done) { feedback(await api(`/quests/${d.done}/complete`, { method: 'POST' })); await refresh(); }
    else if (d.fail) { feedback(await api(`/quests/${d.fail}/fail`, { method: 'POST' })); await refresh(); }
    else if (d.achieve) { const r = await api(`/milestones/${d.achieve}/achieve`, { method: 'POST' }); toast(`Milestone: ${esc(r.title)} <span class="num">+${r.xp_reward}</span> XP`, 'levelup', 'i-summit'); await refresh(); }
    else if (d.delQuest) { if (confirm('Delete quest?')) { await api('/quests/' + d.delQuest, { method: 'DELETE' }); await refresh(); } }
    else if (d.delMilestone) { if (confirm('Delete milestone?')) { await api('/milestones/' + d.delMilestone, { method: 'DELETE' }); await refresh(); } }
    else if (d.delArea) { if (confirm('Delete this area and ALL its history?')) { await api('/areas/' + d.delArea, { method: 'DELETE' }); await refresh(); } }
    else if (d.delMetric) { if (confirm('Delete metric?')) { await api('/metrics/' + d.delMetric, { method: 'DELETE' }); await refresh(); } }
    else if (d.delAction) { await api('/actions/' + d.delAction, { method: 'DELETE' }); await refresh(); }
    else if (b.id === 'eventsMore') { showAllEvents = !showAllEvents; render(); }
    else if (d.editArea) { openAreaEdit(Number(d.editArea)); }
    else if ('cancelEdit' in d) { b.closest('.area-edit').remove(); }
    else if (d.resetArea) { if (confirm(`Reset ${areaById(Number(d.resetArea)).name} to 0 XP? Its logged entries are removed.`)) { await api('/reset-xp', { body: { area_id: Number(d.resetArea) } }); toast('XP reset to 0'); await refresh(); } }
    else if (b.id === 'resetAllBtn') { if (confirm('Reset ALL areas to 0 XP? Every logged entry is removed. Areas, actions, quests and milestones stay.')) { await api('/reset-xp', { body: {} }); toast('All XP reset to 0'); await refresh(); } }
    else if (b.id === 'restoreStarterBtn') {
      const r = await api('/starter', { method: 'POST' }); toast(r.added.length ? 'Restored ' + r.added.map(esc).join(', ') : `Restored ${r.actions_added} XP actions`); await refresh();
    }
    else if (b.id === 'checkinBtn') {
      b.disabled = true;
      const r = await api('/checkin', { method: 'POST' }).catch(() => null);
      if (r) {
        if (r.milestones?.length || r.level_up) feedback(r);
        else toast(`Checked in · day <span class="num">${r.streak}</span> · <span class="num">${fmtXP(r.xp_delta)}</span> XP`, '', 'i-flame');
      }
      await refresh();
    }
    else if (b.id === 'starterBtn') {
      await api('/starter', { method: 'POST' });
      await api('/milestones/pack', { method: 'POST' }).catch(() => {});
      toast('Starter areas and milestones loaded'); await refresh();
    }
    else if (b.id === 'packBtn') {
      const r = await api('/milestones/pack', { method: 'POST' });
      toast(`Added ${r.milestones_added} milestones` + (r.metrics_added ? ` and ${r.metrics_added} tracked values` : ''), 'levelup', 'i-summit'); await refresh();
    }
    else if (d.range) { msRange = d.range; localStorage.setItem('lq-ms-range', msRange); renderMilestones(); }
    else if (d.nudge) {
      const form = b.closest('form'); const m = metricById(Number(form.dataset.metric)); const inp = form.elements.v;
      const cur = parseVal(m, inp.value) ?? m.current_value ?? m.level0_value;
      const nv = Math.round((cur + Number(d.nudge) * (m.step || 1)) * 1000) / 1000;
      inp.value = plainVal(m, nv); inp.focus();
    }
    else if (d.add) { const m = metricById(Number(b.closest('form').dataset.metric)); await saveValue(m, { add: Number(d.add) }); }
    else if (d.delValue) { if (confirm('Delete this value?')) { await api('/metric-values/' + d.delValue, { method: 'DELETE' }); toast('Value deleted'); await refresh(); } }
    else if (b.id === 'exportBtn') {
      const data = await api('/export');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
      a.download = `lifequest-backup-${new Date().toISOString().slice(0, 10)}.json`; a.click();
    }
  } catch (e) { console.error(e); }
});

async function saveValue(m, body) {
  const r = await api(`/metrics/${m.id}/values`, { body });
  if (r.milestones?.length || r.level_up || r.level_down) feedback(r);
  else if (r.xp_delta < 0) toast(`${esc(m.name)}: ${valHTML(m, r.current_value)} · milestone taken back`, 'loss', 'i-down');
  else toast(`${esc(m.name)}: ${valHTML(m, r.current_value)}`);
  await refresh();
}

function onSubmit(sel, fn) {
  document.addEventListener('submit', async (ev) => {
    if (!ev.target.matches(sel)) return;
    ev.preventDefault();
    try { await fn(ev.target, ev.submitter); } catch (e) { console.error(e); }
  });
}

onSubmit('#customLog', async (f) => { feedback(await api('/log', { body: formData(f) })); f.reset(); await refresh(); });
onSubmit('#questForm', async (f) => { await api('/quests', { body: formData(f) }); f.reset(); toast('Quest created'); await refresh(); });
onSubmit('form.t-update', async (f) => {
  const m = metricById(Number(f.dataset.metric));
  const v = parseVal(m, f.elements.v.value);
  if (v == null) { toast('Enter a number' + (m.fmt === 'time' ? ' or a time like 4:35' : ''), 'loss', 'i-x'); return; }
  await saveValue(m, m.kind === 'count' ? { add: v } : { value: v });
});
onSubmit('form.t-past', async (f) => {
  const m = metricById(Number(f.dataset.metric));
  const v = parseVal(m, f.elements.v.value);
  if (v == null) { toast('Enter a number' + (m.fmt === 'time' ? ' or a time like 4:35' : ''), 'loss', 'i-x'); return; }
  openHist.add(m.id);
  await saveValue(m, { value: v, day: f.elements.day.value });
});
onSubmit('#trackForm', async (f) => {
  const o = formData(f);
  const m = { fmt: o.fmt || '' };
  const l0 = parseVal(m, f.elements.level0_value.value), l100 = parseVal(m, f.elements.level100_value.value);
  if (l0 == null || l100 == null || l0 === l100) { toast('Give a starting value and a different goal', 'loss', 'i-x'); return; }
  await api('/metrics', { body: { area_id: o.area_id, name: o.name, unit: o.unit || '', kind: o.kind, fmt: o.fmt || '', step: o.step || null, level0_value: l0, level100_value: l100 } });
  f.reset(); toast('Now tracking ' + esc(o.name)); await refresh();
});
onSubmit('#milestoneForm', async (f) => {
  const body = formData(f);
  const met = metricById(body.metric_id);
  if (f.elements.target_value.value.trim()) {
    body.target_value = parseVal(met, f.elements.target_value.value);
    if (body.target_value == null) { toast('Target is not a number', 'loss', 'i-x'); return; }
  }
  const r = await api('/milestones', { body }); f.reset(); toast(r.achieved_now?.length ? 'Already achieved' : 'Milestone created', r.achieved_now?.length ? 'levelup' : '', r.achieved_now?.length ? 'i-summit' : 'i-check'); await refresh(); });
onSubmit('#areaForm', async (f) => { await api('/areas', { body: formData(f) }); f.reset(); f.querySelector('input').blur(); toast('Area added'); await refresh(); });
onSubmit('.area-edit', async (f) => {
  const a = areaById(Number(f.dataset.id));
  const o = formData(f);
  await api('/areas/' + a.id, { method: 'PUT', body: { name: o.name, icon: o.icon, color: o.color, description: a.description || '', sort: a.sort || 0 } });
  toast('Area saved'); await refresh();
});
onSubmit('#metricForm', async (f) => { await api('/metrics', { body: formData(f) }); const aid = f.area_id.value; f.reset(); f.area_id.value = aid; f.weight.value = 1; toast('Metric added'); await refresh(); });
onSubmit('#actionForm', async (f) => { await api('/actions', { body: formData(f) }); const aid = f.area_id.value; f.reset(); f.area_id.value = aid; await refresh(); });
onSubmit('form.assess', async (f, submitter) => {
  const values = {};
  $$('input', f).forEach((i) => { if (i.value !== '') { const v = parseVal(metricById(Number(i.name.slice(1))), i.value); if (v != null) values[i.name.slice(1)] = v; } });
  const set = !submitter || submitter.value !== 'record';
  const r = await api('/assessment', { body: { area_id: Number(f.dataset.area), values, set_level: set } });
  toast(`Assessed level <span class="num">${r.level.toFixed(1)}</span>` + (set ? ` · game level <span class="num">${r.level_after}</span>` : ''), 'levelup', 'i-gauge');
  await refresh();
});
onSubmit('#loginForm', async () => {
  try { await api('/login', { body: { password: $('#pw').value } }); $('#login').classList.add('hidden'); start(); }
  catch { $('#loginErr').textContent = 'Wrong password'; }
});
document.addEventListener('change', (ev) => {
  if (ev.target.id === 'msArea') updateMilestoneMetrics();
  if (ev.target.id === 'msMetric') updateTargetHint();
});
document.addEventListener('toggle', (ev) => {
  const h = ev.target.dataset?.hist; if (!h) return;
  if (ev.target.open) openHist.add(Number(h)); else openHist.delete(Number(h));
}, true);
$('#importFile').addEventListener('change', async (ev) => {
  const file = ev.target.files[0]; if (!file) return;
  if (!confirm('Restoring replaces ALL current data. Continue?')) return;
  await api('/import', { body: JSON.parse(await file.text()) }); toast('Backup restored'); await refresh();
});

let resizeT;
window.addEventListener('resize', () => { clearTimeout(resizeT); resizeT = setTimeout(() => { if (S) { renderRange(); renderDisc(); renderCharts(); } }, 120); });

function showTab(name) {
  if (!$('#tab-' + name)) name = 'home';
  $$('#tabs button').forEach((x) => { const on = x.dataset.tab === name; x.classList.toggle('active', on); x.toggleAttribute('aria-current', on); });
  $$('.tab').forEach((t) => t.classList.toggle('hidden', t.id !== 'tab-' + name));
  history.replaceState(null, '', '#' + name);
  window.scrollTo(0, 0);
  if (name === 'home' && S) { renderRange(); renderDisc(); }
  if (name === 'milestones' && S) renderCharts();
}

function showLogin() { $('#app').classList.add('hidden'); $('#login').classList.remove('hidden'); }
async function start() {
  const a = await fetch('/api/auth').then((r) => r.json());
  if (!a.authenticated) return showLogin();
  $('#app').classList.remove('hidden');
  showTab(location.hash.slice(1) || 'home');
  await refresh();
}
start();
