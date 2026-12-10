const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let S = null;

async function api(path, opts = {}) {
  const r = await fetch('/api' + path, {
    method: opts.method || (opts.body ? 'POST' : 'GET'),
    headers: opts.body ? { 'Content-Type': 'application/json' } : {},
    body: opts.body ? JSON.stringify(opts.body) : undefined,
    credentials: 'same-origin',
  });
  if (r.status === 401) { showLogin(); throw new Error('Login required'); }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) { toast(data.detail ? (typeof data.detail === 'string' ? data.detail : 'Invalid input') : 'Error'); throw new Error(data.detail); }
  return data;
}

function toast(msg, cls = '') {
  const t = $('#toast');
  t.textContent = msg; t.className = 'show ' + cls;
  clearTimeout(toast._t); toast._t = setTimeout(() => (t.className = ''), cls ? 3500 : 2200);
}

function feedback(res) {
  if (!res) return;
  const ms = (res.milestones || []).map((m) => `🏆 ${m.title} +${m.xp_reward}`).join(' · ');
  if (res.level_up) toast(`⬆️ LEVEL UP! Now level ${res.level_after}` + (ms ? ' · ' + ms : ''), 'levelup');
  else if (res.level_down) toast(`⬇️ Level lost… now level ${res.level_after}`);
  else if (ms) toast(ms, 'levelup');
  else if (res.xp_delta !== undefined) toast(`${res.xp_delta >= 0 ? '+' : ''}${res.xp_delta} XP`);
}

const areaById = (id) => S.areas.find((a) => a.id === id);
const fmtXP = (n) => `${n > 0 ? '+' : ''}${n}`;
const when = (iso) => {
  const d = new Date(iso);
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) + ' ' + d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
};

function formData(form) {
  const o = {};
  for (const [k, v] of new FormData(form)) {
    if (v === '') continue;
    o[k] = form.elements[k].type === 'number' || /_id$/.test(k) ? Number(v) : v;
  }
  return o;
}

async function refresh() {
  S = await api('/state');
  render();
}

function render() {
  $('#ovLevel').textContent = Math.floor(S.overall_level);
  $('#streak').textContent = S.streak;
  $('#xpToday').textContent = fmtXP(S.xp_today);
  $('#xpWeek').textContent = fmtXP(S.xp_week);
  $('#emptyState').classList.toggle('hidden', S.areas.length > 0);

  // area selects
  const opts = S.areas.map((a) => `<option value="${a.id}">${esc(a.icon)} ${esc(a.name)}</option>`).join('');
  $$('.areaSelect').forEach((sel) => { const v = sel.value; sel.innerHTML = opts; if (v) sel.value = v; });

  // home cards
  $('#areaCards').innerHTML = S.areas.map((a) => `
    <div class="card area" style="--c:${esc(a.color)}">
      <div class="area-head"><span class="area-name">${esc(a.icon)} ${esc(a.name)}</span><span class="area-lvl">${a.level}</span></div>
      <div class="bar"><i style="width:${a.pct}%"></i></div>
      <div class="muted">${a.into_level} / ${a.level_span} XP to level ${Math.min(a.level + 1, 100)}</div>
      <div class="muted">${a.assessed_level != null ? `Last assessed: ${a.assessed_level.toFixed(1)}` : '<i>Not assessed yet</i>'}</div>
    </div>`).join('');

  const open = S.quests.filter((q) => q.status === 'open');
  $('#homeQuests').innerHTML = open.length ? `<div class="card">${open.map((q) => questRow(q)).join('')}</div>` : '<p class="muted">No open quests. Nice.</p>';
  $('#events').innerHTML = S.events.map((e) => `
    <li><span class="t">${esc(e.title)}${e.note ? ` <span class="muted">— ${esc(e.note)}</span>` : ''}<br><span class="when">${when(e.created_at)}${e.area_id ? ' · ' + esc(areaById(e.area_id)?.name || '') : ''}</span></span>
      <b class="${e.xp_delta >= 0 ? 'pos' : 'neg'}">${fmtXP(e.xp_delta)}</b>
      <button class="btn link" data-undo="${e.id}" title="Undo">↶</button></li>`).join('') || '<p class="muted">Nothing logged yet.</p>';

  // log tab
  $('#logAreas').innerHTML = S.areas.map((a) => {
    const acts = S.actions.filter((x) => x.area_id === a.id);
    return `<div class="card area" style="--c:${esc(a.color)}"><div class="area-head"><span class="area-name">${esc(a.icon)} ${esc(a.name)}</span><span class="muted">Lvl ${a.level}</span></div>
      <div class="action-grid" style="margin-top:10px">${acts.map((x) => `
        <button class="action-btn ${x.xp >= 0 ? 'pos' : 'neg'}" data-log="${x.id}">${esc(x.name)}<span class="xp">${fmtXP(x.xp)} XP</span></button>`).join('') || '<span class="muted">No actions yet, add some in Setup.</span>'}</div></div>`;
  }).join('');

  // quests tab
  $('#questList').innerHTML = ['daily', 'weekly', 'once'].map((r) => {
    const qs = S.quests.filter((q) => q.recurrence === r);
    if (!qs.length) return '';
    return `<h3>${{ daily: 'Daily', weekly: 'Weekly', once: 'One-off' }[r]}</h3><div class="card">${qs.map((q) => questRow(q, true)).join('')}</div>`;
  }).join('') || '<p class="muted">No quests yet. Create your first one below.</p>';

  // milestones tab
  $('#milestoneList').innerHTML = S.milestones.length ? `<div class="card">${S.milestones.map((m) => {
    const a = areaById(m.area_id); const met = S.areas.flatMap((x) => x.metrics).find((x) => x.id === m.metric_id);
    const cond = [m.target_level ? `Level ${m.target_level}` : '', met && m.target_value != null ? `${esc(met.name)} ≥/≤ ${m.target_value}${esc(met.unit)}` : ''].filter(Boolean).join(' or ') || 'Manual';
    return `<div class="item ${m.achieved_at ? 'achieved' : ''}"><span style="font-size:1.4rem">${m.achieved_at ? '🏆' : '🔒'}</span>
      <div class="grow"><b>${esc(m.title)}</b><div class="muted">${a ? esc(a.icon + ' ' + a.name) + ' · ' : ''}${cond} · +${m.xp_reward} XP${m.achieved_at ? ' · achieved ' + when(m.achieved_at) : ''}</div></div>
      ${m.achieved_at ? '' : `<button class="btn small good" data-achieve="${m.id}">Achieved</button>`}
      <button class="btn link" data-del-milestone="${m.id}">✕</button></div>`;
  }).join('')}</div>` : '<p class="muted">No milestones yet.</p>';
  updateMilestoneMetrics();

  // assess tab
  $('#assessForms').innerHTML = S.areas.map((a) => `
    <form class="card area assess" style="--c:${esc(a.color)}" data-area="${a.id}">
      <div class="area-head"><span class="area-name">${esc(a.icon)} ${esc(a.name)}</span><span class="muted">${a.assessed_level != null ? 'Last: ' + a.assessed_level.toFixed(1) : 'Not assessed'} · Game lvl ${a.level}</span></div>
      ${a.metrics.length ? a.metrics.map((m) => `
        <div class="metric-row"><div><b>${esc(m.name)}</b> <span class="muted">${esc(m.unit)}</span>
          <div class="scale">0 = ${m.level0_value}${esc(m.unit)}${m.level0_label ? ' (' + esc(m.level0_label) + ')' : ''} · 100 = ${m.level100_value}${esc(m.unit)}${m.level100_label ? ' (' + esc(m.level100_label) + ')' : ''}${m.weight !== 1 ? ' · weight ' + m.weight : ''}</div></div>
          <input type="number" step="any" name="m${m.id}" value="${m.current_value ?? ''}" placeholder="value"></div>`).join('') + `
        <div class="form inline">
          <button class="btn primary" name="mode" value="set">${a.assessed_level == null ? 'Set starting level' : 'Recalibrate level'}</button>
          ${a.assessed_level == null ? '' : '<button class="btn" name="mode" value="record">Record only</button>'}
        </div>` : '<p class="muted">Add metrics for this area in Setup first.</p>'}
    </form>`).join('');
  loadAssessHistory();

  // setup tab
  $('#setupAreas').innerHTML = S.areas.map((a) => `<div class="item"><span>${esc(a.icon)}</span><div class="grow"><b>${esc(a.name)}</b> <span class="muted">${a.xp} XP</span></div>
    <button class="btn link" data-del-area="${a.id}">✕</button></div>`).join('');
  $('#setupMetrics').innerHTML = S.areas.flatMap((a) => a.metrics.map((m) => `<div class="item"><span>${esc(a.icon)}</span>
    <div class="grow"><b>${esc(m.name)}</b> <span class="muted">0 = ${m.level0_value}${esc(m.unit)} → 100 = ${m.level100_value}${esc(m.unit)} · w ${m.weight}</span></div>
    <button class="btn link" data-del-metric="${m.id}">✕</button></div>`)).join('') || '<p class="muted">No metrics yet.</p>';
  $('#setupActions').innerHTML = S.areas.map((a) => {
    const acts = S.actions.filter((x) => x.area_id === a.id);
    return acts.length ? `<div class="muted" style="margin-top:8px">${esc(a.icon)} ${esc(a.name)}</div>` + acts.map((x) => `<div class="item"><div class="grow">${esc(x.name)}</div>
      <b class="${x.xp >= 0 ? 'pos' : 'neg'}">${fmtXP(x.xp)}</b><button class="btn link" data-del-action="${x.id}">✕</button></div>`).join('') : '';
  }).join('');
}

function questRow(q, full = false) {
  const a = areaById(q.area_id);
  const meta = [a ? esc(a.icon + ' ' + a.name) : '', `+${q.xp_reward} XP`, q.xp_penalty ? `−${q.xp_penalty} if failed` : '', q.due_date ? 'due ' + esc(q.due_date) : '', full && q.completions ? `${q.completions}× done` : ''].filter(Boolean).join(' · ');
  const btns = q.status === 'open'
    ? `<button class="btn small good" data-done="${q.id}">Done</button>${q.xp_penalty ? `<button class="btn small bad" data-fail="${q.id}">Failed</button>` : ''}`
    : `<span class="tag ${q.status}">${q.status}</span>`;
  return `<div class="item"><div class="grow"><b>${esc(q.title)}</b>${q.description ? `<div class="muted">${esc(q.description)}</div>` : ''}<div class="muted">${meta}</div></div>${btns}
    ${full ? `<button class="btn link" data-del-quest="${q.id}">✕</button>` : ''}</div>`;
}

function updateMilestoneMetrics() {
  const aid = Number($('#msArea').value);
  const a = areaById(aid);
  $('#msMetric').innerHTML = '<option value="">(none)</option>' + (a ? a.metrics.map((m) => `<option value="${m.id}">${esc(m.name)} (${esc(m.unit)})</option>`).join('') : '');
}

async function loadAssessHistory() {
  const hist = await api('/assessments');
  $('#assessHistory').innerHTML = hist.length ? `<div class="card">${hist.slice().reverse().map((h) => {
    const a = areaById(h.area_id);
    return `<div class="item"><div class="grow"><b>${a ? esc(a.icon + ' ' + a.name) : 'Deleted area'}</b> → <b>${h.level.toFixed(1)}</b>
      <div class="muted">${h.details.map((d) => `${esc(d.name)}: ${d.value} (${d.score})`).join(' · ')}</div></div><span class="when muted">${when(h.taken_at)}</span></div>`;
  }).join('')}</div>` : '<p class="muted">No assessments yet.</p>';
}

// ---------------------------------------------------------------- events
document.addEventListener('click', async (ev) => {
  const b = ev.target.closest('button, [data-tab]');
  if (!b) return;
  const d = b.dataset;
  try {
    if (d.tab) {
      showTab(d.tab);
    } else if (d.log) { feedback(await api('/log', { body: { action_id: Number(d.log) } })); await refresh(); }
    else if (d.undo) { if (confirm('Undo this entry?')) { await api('/events/' + d.undo, { method: 'DELETE' }); await refresh(); } }
    else if (d.done) { feedback(await api(`/quests/${d.done}/complete`, { method: 'POST' })); await refresh(); }
    else if (d.fail) { feedback(await api(`/quests/${d.fail}/fail`, { method: 'POST' })); await refresh(); }
    else if (d.achieve) { const r = await api(`/milestones/${d.achieve}/achieve`, { method: 'POST' }); toast(`🏆 ${r.title} +${r.xp_reward} XP`, 'levelup'); await refresh(); }
    else if (d.delQuest) { if (confirm('Delete quest?')) { await api('/quests/' + d.delQuest, { method: 'DELETE' }); await refresh(); } }
    else if (d.delMilestone) { if (confirm('Delete milestone?')) { await api('/milestones/' + d.delMilestone, { method: 'DELETE' }); await refresh(); } }
    else if (d.delArea) { if (confirm('Delete this area and ALL its history?')) { await api('/areas/' + d.delArea, { method: 'DELETE' }); await refresh(); } }
    else if (d.delMetric) { if (confirm('Delete metric?')) { await api('/metrics/' + d.delMetric, { method: 'DELETE' }); await refresh(); } }
    else if (d.delAction) { await api('/actions/' + d.delAction, { method: 'DELETE' }); await refresh(); }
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
onSubmit('#milestoneForm', async (f) => { const r = await api('/milestones', { body: formData(f) }); f.reset(); toast(r.achieved_now?.length ? '🏆 Already achieved!' : 'Milestone created'); await refresh(); });
onSubmit('#areaForm', async (f) => { await api('/areas', { body: formData(f) }); f.reset(); await refresh(); });
onSubmit('#metricForm', async (f) => { await api('/metrics', { body: formData(f) }); const aid = f.area_id.value; f.reset(); f.area_id.value = aid; f.weight.value = 1; toast('Metric added'); await refresh(); });
onSubmit('#actionForm', async (f) => { await api('/actions', { body: formData(f) }); const aid = f.area_id.value; f.reset(); f.area_id.value = aid; await refresh(); });
onSubmit('form.assess', async (f, submitter) => {
  const values = {};
  $$('input', f).forEach((i) => { if (i.value !== '') values[i.name.slice(1)] = Number(i.value); });
  const set = !submitter || submitter.value !== 'record';
  const r = await api('/assessment', { body: { area_id: Number(f.dataset.area), values, set_level: set } });
  toast(`📋 Assessed level ${r.level.toFixed(1)}` + (set ? ` → game level ${r.level_after}` : ''), 'levelup');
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

function showTab(name) {
  if (!$('#tab-' + name)) name = 'home';
  $$('#tabs button').forEach((x) => x.classList.toggle('active', x.dataset.tab === name));
  $$('.tab').forEach((t) => t.classList.toggle('hidden', t.id !== 'tab-' + name));
  history.replaceState(null, '', '#' + name);
  window.scrollTo(0, 0);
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
