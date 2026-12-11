const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let S = null;
let prevLevels = null;
let flashAction = null;
let showAllEvents = false;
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
  const ms = (res.milestones || []).map((m) => `Milestone: ${esc(m.title)} <span class="num">+${m.xp_reward}</span>`).join(' · ');
  if (res.level_up) toast(`Level up. Now level <span class="num">${res.level_after}</span>` + (ms ? ' · ' + ms : ''), 'levelup', 'i-up');
  else if (res.level_down) toast(`Level lost. Now level <span class="num">${res.level_after}</span>`, 'loss', 'i-down');
  else if (ms) toast(ms, 'levelup', 'i-summit');
  else if (res.xp_delta !== undefined) toast(`<span class="num">${fmtXP(res.xp_delta)}</span> XP`, res.xp_delta < 0 ? 'loss' : '', res.xp_delta < 0 ? 'i-down' : 'i-check');
}

const areaById = (id) => S.areas.find((a) => a.id === id);
const fmtN = (n) => Number(n).toLocaleString('en-US');
const fmtXP = (n) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${fmtN(Math.abs(n))}`;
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

// ---------------------------------------------------------------- render
function render() {
  const overall = Number(S.overall_level) || 0;
  $('#ovLevel').textContent = Math.floor(overall);
  $('#ovExact').textContent = overall.toFixed(1);
  $('#streak').textContent = S.streak;
  $('#xpToday').textContent = fmtXP(S.xp_today);
  $('#xpWeek').textContent = fmtXP(S.xp_week);
  $('#emptyState').classList.toggle('hidden', S.areas.length > 0);

  // area selects
  const opts = S.areas.map((a) => `<option value="${a.id}">${esc(a.name)}</option>`).join('');
  $$('.areaSelect').forEach((sel) => { const v = sel.value; sel.innerHTML = opts; if (v) sel.value = v; });

  renderRange();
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
  $('#milestoneList').innerHTML = S.milestones.length ? `<div class="list">${S.milestones.map((m) => {
    const a = areaById(m.area_id); const met = S.areas.flatMap((x) => x.metrics).find((x) => x.id === m.metric_id);
    const cond = [m.target_level ? `Level ${m.target_level}` : '', met && m.target_value != null ? `${esc(met.name)} ≥/≤ ${m.target_value}${esc(met.unit)}` : ''].filter(Boolean).join(' or ') || 'Manual';
    const badge = m.achieved_at
      ? `<span class="tile" style="${cvar(a || { color: '#52f674' })}">${icon('i-summit', 'glyph')}</span>`
      : `<span class="tile" style="--c:var(--faint)">${icon('i-lock', 'glyph')}</span>`;
    return `<div class="item quest">${badge}
      <div class="grow"><div class="title">${esc(m.title)}</div><div class="meta">${tagline(a)}<span>${cond}</span><span><span class="num xp-pos">+${fmtN(m.xp_value)}</span> XP</span>${m.achieved_at ? `<span>On <span class="num">${when(m.achieved_at)}</span></span>` : ''}</div></div>
      ${m.achieved_at ? `<span class="status">${icon('i-check')}Achieved</span>` : `<button class="btn small good" data-achieve="${m.id}">Mark achieved</button>`}
      <button class="icon-btn danger" data-del-milestone="${m.id}" title="Delete" aria-label="Delete milestone ${esc(m.title)}">${icon('i-x')}</button></div>`;
  }).join('')}</div>` : '<p class="empty-line">No milestones yet.</p>';
  updateMilestoneMetrics();

  // assess tab
  $('#assessForms').innerHTML = S.areas.map((a) => `
    <form class="panel assess" style="${cvar(a)}" data-area="${a.id}">
      <div class="assess-head">${tile(a, 'sm')}<h3>${esc(a.name)}</h3><span class="muted">${a.assessed_level != null ? 'Last <span class="num">' + a.assessed_level.toFixed(1) + '</span>' : 'Not assessed'} · Game level <span class="num">${a.level}</span></span></div>
      ${a.metrics.length ? a.metrics.map((m) => `
        <div class="metric-row"><div><b>${esc(m.name)}</b><span class="unit">${esc(m.unit)}</span>
          <div class="scale">0 = <span class="num">${m.level0_value}</span>${esc(m.unit)}${m.level0_label ? ' (' + esc(m.level0_label) + ')' : ''} · 100 = <span class="num">${m.level100_value}</span>${esc(m.unit)}${m.level100_label ? ' (' + esc(m.level100_label) + ')' : ''}${m.weight !== 1 ? ' · weight <span class="num">' + m.weight + '</span>' : ''}</div></div>
          <input type="number" step="any" name="m${m.id}" value="${m.current_value ?? ''}" placeholder="value" aria-label="${esc(m.name)} current value"></div>`).join('') + `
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
    <div class="grow"><div class="title">${esc(m.name)}</div><div class="meta"><span>0 = <span class="num">${m.level0_value}</span>${esc(m.unit)}</span><span>100 = <span class="num">${m.level100_value}</span>${esc(m.unit)}</span><span>weight <span class="num">${m.weight}</span></span></div></div>
    <button class="icon-btn danger" data-del-metric="${m.id}" title="Delete" aria-label="Delete metric ${esc(m.name)}">${icon('i-x')}</button></div>`));
  $('#setupMetrics').innerHTML = allMetrics.length ? `<div class="list">${allMetrics.join('')}</div>` : '<p class="empty-line">No metrics yet.</p>';
  const actRows = S.areas.flatMap((a) => S.actions.filter((x) => x.area_id === a.id).map((x) => `<div class="item"><span class="dot" style="${cvar(a)}"></span><div class="grow"><div class="title">${esc(x.name)}</div><div class="meta">${tagline(a)}</div></div>
      <b class="num ${x.xp >= 0 ? 'xp-pos' : 'xp-neg'}">${fmtXP(x.xp)}</b><button class="icon-btn danger" data-del-action="${x.id}" title="Delete" aria-label="Delete action ${esc(x.name)}">${icon('i-x')}</button></div>`));
  $('#setupActions').innerHTML = actRows.length ? `<div class="list">${actRows.join('')}</div>` : '<p class="empty-line">No actions yet.</p>';
  const af = $('#areaForm');
  if (!af.contains(document.activeElement)) fillPickers(af);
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
  $('#msMetric').innerHTML = '<option value="">(none)</option>' + (a ? a.metrics.map((m) => `<option value="${m.id}">${esc(m.name)} (${esc(m.unit)})</option>`).join('') : '');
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
    else if (b.id === 'starterBtn') { await api('/starter', { method: 'POST' }); toast('Starter areas loaded'); await refresh(); }
    else if (b.id === 'exportBtn') {
      const data = await api('/export');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
      a.download = `lifequest-backup-${new Date().toISOString().slice(0, 10)}.json`; a.click();
    }
  } catch (e) { console.error(e); }
});

function onSubmit(sel, fn) {
  document.addEventListener('submit', async (ev) => {
    if (!ev.target.matches(sel)) return;
    ev.preventDefault();
    try { await fn(ev.target, ev.submitter); } catch (e) { console.error(e); }
  });
}

onSubmit('#customLog', async (f) => { feedback(await api('/log', { body: formData(f) })); f.reset(); await refresh(); });
onSubmit('#questForm', async (f) => { await api('/quests', { body: formData(f) }); f.reset(); toast('Quest created'); await refresh(); });
onSubmit('#milestoneForm', async (f) => { const r = await api('/milestones', { body: formData(f) }); f.reset(); toast(r.achieved_now?.length ? 'Already achieved' : 'Milestone created', r.achieved_now?.length ? 'levelup' : '', r.achieved_now?.length ? 'i-summit' : 'i-check'); await refresh(); });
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
  $$('input', f).forEach((i) => { if (i.value !== '') values[i.name.slice(1)] = Number(i.value); });
  const set = !submitter || submitter.value !== 'record';
  const r = await api('/assessment', { body: { area_id: Number(f.dataset.area), values, set_level: set } });
  toast(`Assessed level <span class="num">${r.level.toFixed(1)}</span>` + (set ? ` · game level <span class="num">${r.level_after}</span>` : ''), 'levelup', 'i-gauge');
  await refresh();
});
onSubmit('#loginForm', async () => {
  try { await api('/login', { body: { password: $('#pw').value } }); $('#login').classList.add('hidden'); start(); }
  catch { $('#loginErr').textContent = 'Wrong password'; }
});
document.addEventListener('change', (ev) => { if (ev.target.id === 'msArea') updateMilestoneMetrics(); });
$('#importFile').addEventListener('change', async (ev) => {
  const file = ev.target.files[0]; if (!file) return;
  if (!confirm('Restoring replaces ALL current data. Continue?')) return;
  await api('/import', { body: JSON.parse(await file.text()) }); toast('Backup restored'); await refresh();
});

let resizeT;
window.addEventListener('resize', () => { clearTimeout(resizeT); resizeT = setTimeout(() => S && renderRange(), 120); });

function showTab(name) {
  if (!$('#tab-' + name)) name = 'home';
  $$('#tabs button').forEach((x) => { const on = x.dataset.tab === name; x.classList.toggle('active', on); x.toggleAttribute('aria-current', on); });
  $$('.tab').forEach((t) => t.classList.toggle('hidden', t.id !== 'tab-' + name));
  history.replaceState(null, '', '#' + name);
  window.scrollTo(0, 0);
  if (name === 'home' && S) renderRange();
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
