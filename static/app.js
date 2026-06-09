'use strict';

// ── State ─────────────────────────────────────────────────────────────────────
const state = {
  videos: [],
  sounds: [],
  lastRefresh: null,
  sortBy: 'velocity',
  config: { apify_key_set: false, anthropic_key_set: false, usernames: [], hashtags: [] },
  refreshing: false,
};

// ── Utilities ─────────────────────────────────────────────────────────────────
function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function fmtNum(n) {
  n = Number(n) || 0;
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(1) + 'M';
  if (n >= 1_000)     return (n / 1_000).toFixed(1) + 'K';
  return String(Math.round(n));
}

function fmtAge(hours) {
  if (hours < 1)  return `${Math.round(hours * 60)}m`;
  if (hours < 24) return `${hours.toFixed(1)}h`;
  return `${Math.round(hours / 24)}d`;
}

async function copyText(text) {
  if (navigator.clipboard) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const el = Object.assign(document.createElement('textarea'), {
    value: text, style: 'position:fixed;opacity:0'
  });
  document.body.appendChild(el);
  el.select();
  document.execCommand('copy');
  el.remove();
}

function toast(msg, type = 'success') {
  const el = Object.assign(document.createElement('div'), {
    className: `toast toast-${type}`,
    textContent: msg,
  });
  document.getElementById('toast-container').appendChild(el);
  requestAnimationFrame(() => { requestAnimationFrame(() => el.classList.add('show')); });
  setTimeout(() => {
    el.classList.remove('show');
    setTimeout(() => el.remove(), 200);
  }, 3000);
}

// ── API ───────────────────────────────────────────────────────────────────────
async function api(method, path, body = null) {
  const opts = { method, headers: { 'Content-Type': 'application/json' } };
  if (body) opts.body = JSON.stringify(body);
  const res = await fetch(`/api${path}`, opts);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

// ── Data loading ──────────────────────────────────────────────────────────────
async function loadConfig() {
  try {
    state.config = await api('GET', '/config');
  } catch (e) {
    console.error('config load failed:', e);
  }
}

async function loadVideos() {
  try {
    const data = await api('GET', '/videos');
    state.videos = data.videos || [];
    state.lastRefresh = data.last_refresh || null;
    renderVideos();
    renderLastRefresh();
  } catch (e) {
    console.error('videos load failed:', e);
  }
}

async function loadSounds() {
  try {
    state.sounds = await api('GET', '/sounds');
    renderSounds();
  } catch (e) {
    console.error('sounds load failed:', e);
  }
}

// ── Refresh ───────────────────────────────────────────────────────────────────
async function doRefresh() {
  if (state.refreshing) return;
  state.refreshing = true;

  const btn = document.getElementById('btn-refresh');
  btn.innerHTML = '<span class="refreshing-spin">↻</span> fetching…';
  btn.disabled = true;

  try {
    const result = await api('POST', '/refresh');
    toast(`pulled ${result.count} video${result.count === 1 ? '' : 's'}`);
    await Promise.all([loadVideos(), loadSounds()]);
  } catch (e) {
    toast(e.message, 'error');
  } finally {
    state.refreshing = false;
    btn.innerHTML = '↻ refresh';
    btn.disabled = false;
  }
}

// ── Render: last refresh ──────────────────────────────────────────────────────
function renderLastRefresh() {
  const el  = document.getElementById('last-refresh-text');
  const stale = document.getElementById('stale-badge');

  if (!state.lastRefresh) {
    el.textContent = 'never refreshed';
    stale.style.display = 'none';
    return;
  }

  // Parse UTC ISO string
  const ts = new Date(state.lastRefresh + (state.lastRefresh.endsWith('Z') ? '' : 'Z')).getTime();
  const diffSec = (Date.now() - ts) / 1000;

  if      (diffSec < 60)    el.textContent = 'just now';
  else if (diffSec < 3600)  el.textContent = `${Math.round(diffSec / 60)}m ago`;
  else if (diffSec < 86400) el.textContent = `${Math.round(diffSec / 3600)}h ago`;
  else                       el.textContent = `${Math.round(diffSec / 86400)}d ago`;

  stale.style.display = diffSec > 86400 ? '' : 'none';
}

// ── Render: videos ────────────────────────────────────────────────────────────
function velocityClass(vph) {
  if (vph >= 10000) return 'fire';
  if (vph >= 1000)  return 'hot';
  if (vph >= 100)   return 'warm';
  return 'cool';
}

function renderVideos() {
  const list    = document.getElementById('video-list');
  const countEl = document.getElementById('video-count');

  const sorted = [...state.videos].sort((a, b) =>
    state.sortBy === 'velocity' ? b.velocity - a.velocity : b.views - a.views
  );

  countEl.textContent = sorted.length ? `(${sorted.length})` : '';

  if (!sorted.length) {
    list.innerHTML = `
      <div class="empty-state">
        <span class="empty-headline">no data yet</span>
        <span>open settings (⚙), add creators &amp; hashtags, then hit refresh</span>
      </div>`;
    return;
  }

  list.innerHTML = sorted.map((v, i) => {
    const vc   = velocityClass(v.velocity);
    const hook = v.hook || v.caption?.slice(0, 100) || '';
    const vphLabel = `${fmtNum(Math.round(v.velocity))}/hr`;
    const titles = { fire: '> 10K views/hr', hot: '> 1K views/hr', warm: '> 100 views/hr', cool: '< 100 views/hr' };

    return `
    <div class="video-card">
      <div class="card-rank">${String(i + 1).padStart(2, '0')}</div>
      <div class="card-body">
        <div class="hook-text">${hook ? esc(hook) : '<em class="no-caption">no caption</em>'}</div>
        <div class="card-meta">
          <span class="username">@${esc(v.username)}</span>
          ${v.sound ? `<span class="sep">·</span><span class="sound-name" title="${esc(v.sound)}">♪ ${esc(v.sound)}</span>` : ''}
        </div>
        <div class="card-stats">
          <span class="stat views">${fmtNum(v.views)}</span>
          <span class="velocity-badge ${vc}" title="${titles[vc]}">${vphLabel}</span>
          <span class="stat age">${fmtAge(v.hours_live)}</span>
          ${v.url ? `<a href="${esc(v.url)}" target="_blank" rel="noopener noreferrer" class="tiktok-link">↗</a>` : ''}
          <button class="btn-remix" data-hook="${esc(hook)}">remix</button>
        </div>
      </div>
    </div>`;
  }).join('');

  list.querySelectorAll('.btn-remix').forEach(btn => {
    btn.addEventListener('click', () => openRemix(btn.dataset.hook));
  });
}

// ── Render: sounds ────────────────────────────────────────────────────────────
function renderSounds() {
  const list = document.getElementById('sounds-list');

  if (!state.sounds.length) {
    list.innerHTML = '<div class="empty-sounds">sounds appear after refresh</div>';
    return;
  }

  list.innerHTML = state.sounds.map((s, i) => `
    <div class="sound-item">
      <span class="sound-rank">${String(i + 1).padStart(2, '0')}</span>
      <div class="sound-info">
        <span class="sound-name-text" title="${esc(s.name)}">${esc(s.name)}</span>
        <span class="sound-count">× ${s.count} video${s.count !== 1 ? 's' : ''}</span>
      </div>
      <button class="btn-copy-sound" data-text="${esc(s.name)}" title="copy name">⎘</button>
    </div>
  `).join('');

  list.querySelectorAll('.btn-copy-sound').forEach(btn => {
    btn.addEventListener('click', async () => {
      await copyText(btn.dataset.text);
      toast(`copied: ${btn.dataset.text}`);
    });
  });
}

// ── Remix panel ───────────────────────────────────────────────────────────────
function openRemix(hook) {
  document.getElementById('remix-original').textContent = hook || '(no caption)';
  document.getElementById('remix-content').innerHTML = '<div class="remix-loading">generating remixes…</div>';
  document.getElementById('remix-panel').classList.add('open');
  document.getElementById('remix-overlay').classList.add('open');

  api('POST', '/remix', { hook })
    .then(data => {
      if (!data.remixes?.length) {
        document.getElementById('remix-content').innerHTML = '<div class="remix-error">no remixes returned</div>';
        return;
      }
      const labels = ['curiosity gap', 'bold statement', 'direct address'];
      document.getElementById('remix-content').innerHTML = data.remixes.map((r, i) => `
        <div class="remix-card">
          <div class="remix-label">${labels[i] ?? `option ${i + 1}`}</div>
          <div class="remix-text">${esc(r)}</div>
          <button class="btn-copy-remix" data-text="${esc(r)}">copy</button>
        </div>
      `).join('');

      document.getElementById('remix-content').querySelectorAll('.btn-copy-remix').forEach(btn => {
        btn.addEventListener('click', async () => {
          await copyText(btn.dataset.text);
          btn.textContent = 'copied!';
          btn.classList.add('copied');
          setTimeout(() => { btn.textContent = 'copy'; btn.classList.remove('copied'); }, 1600);
        });
      });
    })
    .catch(e => {
      document.getElementById('remix-content').innerHTML = `<div class="remix-error">${esc(e.message)}</div>`;
    });
}

function closeRemix() {
  document.getElementById('remix-panel').classList.remove('open');
  document.getElementById('remix-overlay').classList.remove('open');
}

// ── Settings modal ────────────────────────────────────────────────────────────
function openSettings() {
  const apifyInput     = document.getElementById('apify-key');
  const anthropicInput = document.getElementById('anthropic-key');

  apifyInput.value     = '';
  anthropicInput.value = '';
  apifyInput.placeholder     = state.config.apify_key_set     ? '●●●●●●● (already set — leave blank to keep)' : 'apify_api_…';
  anthropicInput.placeholder = state.config.anthropic_key_set ? '●●●●●●● (already set — leave blank to keep)' : 'sk-ant-…';

  document.getElementById('usernames').value = (state.config.usernames || []).join('\n');
  document.getElementById('hashtags').value  = (state.config.hashtags  || []).join('\n');

  document.getElementById('settings-overlay').classList.add('open');
  apifyInput.focus();
}

function closeSettings() {
  document.getElementById('settings-overlay').classList.remove('open');
}

async function saveSettings() {
  const apifyKey     = document.getElementById('apify-key').value.trim();
  const anthropicKey = document.getElementById('anthropic-key').value.trim();
  const usernames    = document.getElementById('usernames').value.split('\n').map(u => u.trim().replace(/^@/, '')).filter(Boolean);
  const hashtags     = document.getElementById('hashtags').value.split('\n').map(h => h.trim().replace(/^#/, '')).filter(Boolean);

  const payload = { usernames, hashtags };
  if (apifyKey)     payload.apify_key     = apifyKey;
  if (anthropicKey) payload.anthropic_key = anthropicKey;

  try {
    await api('POST', '/config', payload);
    toast('settings saved');
    await loadConfig();
    closeSettings();
  } catch (e) {
    toast(e.message, 'error');
  }
}

// ── Events ────────────────────────────────────────────────────────────────────
function attachEvents() {
  document.getElementById('btn-refresh').addEventListener('click', doRefresh);
  document.getElementById('btn-settings').addEventListener('click', openSettings);
  document.getElementById('btn-close-settings').addEventListener('click', closeSettings);
  document.getElementById('btn-save-settings').addEventListener('click', saveSettings);
  document.getElementById('btn-close-remix').addEventListener('click', closeRemix);
  document.getElementById('remix-overlay').addEventListener('click', closeRemix);

  document.getElementById('settings-overlay').addEventListener('click', e => {
    if (e.target === e.currentTarget) closeSettings();
  });

  // Enter to save settings
  document.getElementById('settings-overlay').addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.target.matches('textarea')) saveSettings();
  });

  // Sort buttons
  document.querySelectorAll('.sort-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.sort-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      state.sortBy = btn.dataset.sort;
      renderVideos();
    });
  });

  // Global keyboard shortcuts
  document.addEventListener('keydown', e => {
    if (e.target.matches('input, textarea')) return;
    if (e.key === 'Escape') { closeRemix(); closeSettings(); }
    if (e.key === 'r' && !e.metaKey && !e.ctrlKey) doRefresh();
    if (e.key === 's' && !e.metaKey && !e.ctrlKey) openSettings();
  });
}

// ── Init ──────────────────────────────────────────────────────────────────────
async function init() {
  attachEvents();
  await loadConfig();
  await Promise.all([loadVideos(), loadSounds()]);

  // Update relative timestamps every minute
  setInterval(renderLastRefresh, 60_000);

  // Auto-open settings if not configured
  if (!state.config.apify_key_set) {
    openSettings();
  }
}

document.addEventListener('DOMContentLoaded', init);
