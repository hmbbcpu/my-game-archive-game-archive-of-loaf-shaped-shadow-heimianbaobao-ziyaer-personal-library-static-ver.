'use strict';

/* ============================================================
   STATE, SCORE NORMALIZATION & SHARED UTILITIES
   ============================================================ */
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const rdEsc = esc;
const rd$ = id => document.getElementById(id);
const rdStatic = document.querySelector('meta[name="archive-mode"]')?.content === 'static';

const rd = {
  games: [],
  gamesById: new Map(),
  developers: [],
  developersById: new Map(),
  tags: [],
  tagsById: new Map(),
  notes: {},
  issues: [],
  readonly: true,
  stats: {},
  jobs: {},
  jobTimers: {},
  backups: null,
  history: null,
  staticSnapshot: null,
  staticExporting: false,
  detailCache: new Map(),
  devCache: new Map(),
  editPreview: null,
  lastRoute: '',
};

const SCORE_COLORS = Object.freeze([
  '#CE4F5C', '#D76666', '#E07D70', '#E2956F', '#E2BC85',
  '#DCCC81', '#D6DB7D', '#C2DD7D', '#A8DD7C', '#8ADB72', '#6CD968',
]);

const DLSITE_ANCHORS = Object.freeze([
  [3.20, 4], [3.60, 10], [3.80, 20], [4.00, 30], [4.15, 40], [4.30, 50],
  [4.45, 60], [4.55, 70], [4.65, 80], [4.70, 90], [4.78, 96], [5.00, 100],
]);

const ISSUE_LABELS = Object.freeze({
  rating_recheck: 'DLsite Ratings & Tags Recheck',
  untracked_folder: 'Untracked Folder',
  missing_local_path: 'Missing Folder',
  missing_rj: 'Missing RJ Code',
  incomplete_info: 'Incomplete Metadata',
  scan_error: 'Scan Error',
});

function rdNum(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function rdBase(v) {
  const m = String(v ?? '').trim().match(/^(10|[0-9])([+-]?)$/);
  return m ? Number(m[1]) : null;
}

function rdMod(v) {
  const m = String(v ?? '').trim().match(/^(10|[0-9])([+-]?)$/);
  return m ? m[2] : '';
}

function rdScore(v) {
  const m = String(v ?? '').trim().match(/^(10|[0-9])([+-]?)$/);
  if (!m) return null;
  return Number(m[1]) + (m[2] === '+' ? 0.3 : m[2] === '-' ? -0.3 : 0);
}

function rdPersonalFill(v) {
  const s = rdScore(v);
  return s === null ? 0 : Math.max(4, Math.min(100, Math.round(s * 100) / 10));
}

function rdDlsiteLevel(v) {
  const s = rdNum(v);
  if (s === null) return null;
  if (s >= 4.78) return 10;
  if (s >= 4.70) return 9;
  if (s >= 4.65) return 8;
  if (s >= 4.55) return 7;
  if (s >= 4.45) return 6;
  if (s >= 4.30) return 5;
  if (s >= 4.15) return 4;
  if (s >= 4.00) return 3;
  if (s >= 3.80) return 2;
  if (s >= 3.60) return 1;
  return 0;
}

function rdDlsiteFill(v) {
  const s = rdNum(v);
  if (s === null) return 0;
  if (s <= DLSITE_ANCHORS[0][0]) return DLSITE_ANCHORS[0][1];
  for (let i = 1; i < DLSITE_ANCHORS.length; i++) {
    const [x1, y1] = DLSITE_ANCHORS[i];
    if (s <= x1) {
      const [x0, y0] = DLSITE_ANCHORS[i - 1];
      const t = (s - x0) / (x1 - x0);
      return Math.round((y0 + t * (y1 - y0)) * 10) / 10;
    }
  }
  return 100;
}

function rdDistinction(game) {
  const base = rdBase(game?.score);
  const personal = base !== null && base >= 8;
  const dlScore = rdNum(game?.dlsite_score);
  const dlCount = rdNum(game?.dlsite_rating_count);
  const dlsite = dlScore !== null && dlScore >= 4.65 && dlCount !== null && dlCount >= 100;
  if (personal && dlsite) return { key: 'both', cls: 'is-both', label: 'Dual Acclaim (Personal ≥ 8- & DLsite ≥ 4.65, n ≥ 100)' };
  if (personal) return { key: 'personal', cls: 'is-personal', label: 'Personal Pick (Score ≥ 8-)' };
  if (dlsite) return { key: 'dlsite', cls: 'is-dlsite', label: 'DLsite Acclaim (≥ 4.65 & ≥ 100 ratings)' };
  return null;
}

const rdFmt = v => { const n = rdNum(v); return n === null ? '—' : n.toLocaleString('en-US'); };
const rdFixed = (v, d = 2) => { const n = rdNum(v); return n === null ? '—' : n.toFixed(d); };
function rdMakerProfileUrl(makerId) {
  const id = String(makerId || '').trim().toUpperCase();
  if (!id) return '';
  const site = id.startsWith('VG') ? 'pro' : 'maniax';
  return `https://www.dlsite.com/${site}/circle/profile/=/maker_id/${encodeURIComponent(id)}.html`;
}
function rdMean(values) {
  const nums = values.map(rdNum).filter(v => v !== null);
  return nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : null;
}

const rdDateKey = g => g?.release_date || (g?.release_year ? `${String(g.release_year).padStart(4, '0')}-00-00` : '');
const rdReleaseLabel = g => g?.release_date || (g?.release_year ? String(g.release_year) : 'TBA');
const rdGameHref = id => `#game/${encodeURIComponent(id)}`;
const rdDevHref = id => `#developer/${encodeURIComponent(id)}`;
const rdTagHref = id => `#tag/${encodeURIComponent(id)}`;

function rdHref(page, values = {}) {
  const q = new URLSearchParams();
  Object.entries(values).forEach(([k, val]) => {
    if (Array.isArray(val)) val.forEach(item => { if (item !== '' && item != null) q.append(k, item); });
    else if (val !== '' && val !== null && val !== undefined) q.set(k, val);
  });
  return `#${page}${q.size ? '?' + q.toString() : ''}`;
}

function notice(msg, isError = false) {
  const el = rd$('toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.toggle('is-error', Boolean(isError));
  el.hidden = false;
  clearTimeout(notice._t);
  notice._t = setTimeout(() => { el.hidden = true; }, 4500);
}

function showUndo(token, msg = 'Action completed') {
  const el = rd$('undoBubble');
  if (!el || !token) return;
  clearTimeout(showUndo._t);
  el.innerHTML = `<span>${esc(msg)}</span><button type="button" data-undo-token="${esc(token)}">${icon('undo', 'icon-sm')} Undo</button>`;
  el.hidden = false;
  showUndo._t = setTimeout(() => { el.hidden = true; }, 11500);
}

async function rdApi(url, options = {}) {
  if (rdStatic) {
    const files = { '/api/library': './data/library.json', '/api/notes': './data/notes.json' };
    if (!Object.hasOwn(files, url) || (options.method && options.method !== 'GET')) {
      throw new Error('This archive is read-only.');
    }
    url = files[url];
  }
  const headers = { ...(options.headers || {}) };
  let body = options.body;
  if (body && typeof body === 'object' && !(body instanceof ArrayBuffer) && !(body instanceof Blob) && !(body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(body);
  }
  const res = await fetch(url, { ...options, headers, body });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

function rebuildIndexes() {
  rd.gamesById = new Map(rd.games.map(g => [g.id, g]));
  rd.developersById = new Map(rd.developers.map(d => [d.id, d]));
  rd.tagsById = new Map([...rdFormatTags(), ...rd.tags].map(t => [String(t.id), t]));
}

async function loadRedesignArchive() {
  const [lib, notesRes] = await Promise.all([rdApi('/api/library'), rdApi('/api/notes')]);
  rd.games = lib.games || [];
  rd.developers = lib.developers || [];
  rd.tags = lib.tag_definitions || [];
  rd.readonly = rdStatic || Boolean(lib.readonly);
  rd.stats = lib.stats || {};
  rd.notes = notesRes.notes || {};
  rd.detailCache.clear();
  rd.devCache.clear();
  rebuildIndexes();
  const rechecks = (lib.rating_rechecks || []).map(row => {
    const count = rd.gamesById.get(row.id)?.dlsite_rating_count;
    const details = [row.reason, count == null ? 'Rating count unknown' : `${rdFmt(count)} ratings`];
    if (row.checked_at) details.push(`last checked ${row.checked_at.slice(0, 10)} (UTC)`);
    return { kind: 'rating_recheck', game_id: row.id, path: row.rj_code, message: details.join(' · ') };
  });
  rd.issues = [...(lib.issues || []), ...rechecks];
  syncHeaderBadges();
}

function syncHeaderBadges() {
  const maint = rd$('maintenanceNav');
  if (maint) maint.hidden = rd.readonly;
  const count = rd$('issueCount');
  if (count) count.textContent = rd.issues.length ? String(rd.issues.length) : '';
  const ro = rd$('readonlyBadge');
  if (ro) ro.hidden = !rd.readonly;
}

const TAG_CATEGORY_ORDER = Object.freeze([
  '剧情/系统',
  '角色',
  '玩法/H倾向',
  '偏好/需求',
  '外貌/身体特征',
  '制服/衣着/职业',
  '物品/道具',
  'R-18G/猎奇',
]);

const FORMAT_TAG_PREFIX = 'format:';

function rdFormatTagId(label) {
  return `${FORMAT_TAG_PREFIX}${String(label || '').trim()}`;
}

function rdFormatTagForGame(game) {
  const label = String(game?.work_type_label || '').trim();
  if (!label) return null;
  return {
    id: rdFormatTagId(label),
    name: label,
    name_ja: '',
    source: 'format',
    category: '作品形式',
    hidden: false,
  };
}

function rdFormatTags() {
  const map = new Map();
  for (const g of rd.games) {
    const label = String(g.work_type_label || '').trim();
    if (!label) continue;
    let cur = map.get(label);
    if (!cur) {
      cur = {
        id: rdFormatTagId(label),
        name: label,
        name_ja: '',
        source: 'format',
        category: '作品形式',
        hidden: false,
        game_count: 0,
        _scores: [],
      };
      map.set(label, cur);
    }
    cur.game_count += 1;
    const sc = rdScore(g.score);
    if (sc !== null) cur._scores.push(sc);
  }
  return [...map.values()].map(item => ({
    id: item.id,
    name: item.name,
    name_ja: item.name_ja,
    source: item.source,
    category: item.category,
    hidden: false,
    game_count: item.game_count,
    average_score: rdMean(item._scores),
  }));
}

function rdAllDirectoryTags() {
  return [...rdFormatTags(), ...rd.tags];
}

function rdTagCategoryRank(category) {
  const idx = TAG_CATEGORY_ORDER.indexOf(category || '');
  return idx >= 0 ? idx : TAG_CATEGORY_ORDER.length;
}

function rdSplitGameTags(game) {
  const formatTag = rdFormatTagForGame(game);
  const custom = [...(game?.custom_tags || [])];
  const primary = [];
  const seenPrimary = new Set();
  const pushPrimary = tag => {
    if (!tag) return;
    const key = String(tag.name || '').trim().toLowerCase();
    if (!key || seenPrimary.has(key)) return;
    seenPrimary.add(key);
    primary.push(tag);
  };
  if (formatTag) pushPrimary(formatTag);
  custom.forEach(pushPrimary);

  // Use written reviews, not ratings. Smooth small samples with 10 prior reviews.
  const tags = (game?.official_tags || []).filter(t => !t.hidden);
  const votes = t => Math.max(0, Number(t.reviewer_count) || 0);
  const reviews = Math.max(Number(game?.review_count) || 0, 0, ...tags.map(votes));
  // Ten percentage point bands keep minor vote differences below category priority.
  const weight = t => (t.is_official === false || t.is_official === 0 ? 0 : 10) +
    Math.floor(10 * votes(t) / (reviews + 10));
  const byCategoryAndName = (a, b) => weight(b) - weight(a) ||
    rdTagCategoryRank(a.category) - rdTagCategoryRank(b.category) || a.name.localeCompare(b.name, 'ja');
  const secondary = tags.sort(byCategoryAndName);
  return { primary, secondary };
}

function renderSecondaryTags(tags, limit = 5, label = false) {
  const links = tags.map((t, i) => {
    const count = Math.max(0, Number(t.reviewer_count) || 0);
    const title = `${t.is_official === false || t.is_official === 0 ? 'Reviewer genre' : 'Official genre'}${count ? ` · ${count} reviewers` : ''}`;
    return `<span${i >= limit ? ' class="secondary-tags-overflow" hidden' : ''}>${i ? ', ' : ''}<a href="${rdTagHref(t.id)}" title="${esc(title)}">${esc(t.name)}</a></span>`;
  }).join('');
  return `<span class="secondary-tags">${links}<span class="tag-line-suffix">${label ? ' <span class="dev-detail-lbl">/ tags</span>' : ''}${tags.length > limit ? ` <button type="button" class="tag-expand" data-expand-tags aria-expanded="false" aria-label="Show all ${tags.length} secondary tags" title="Show all ${tags.length} secondary tags">⊞</button>` : ''}</span></span>`;
}

function rdGameTags(g) {
  const fmt = rdFormatTagForGame(g);
  return [...(fmt ? [fmt] : []), ...(g?.custom_tags || []), ...(g?.official_tags || [])];
}

function rdGameAllTags(g) {
  const fmt = rdFormatTagForGame(g);
  return [...(fmt ? [fmt] : []), ...(g?.custom_tags || []), ...(g?.official_tags_all || g?.official_tags || [])];
}

const rdVisibleTags = () => [...rdFormatTags(), ...rd.tags.filter(t => !t.hidden || t.source === 'custom')];

function rdTextMatch(fields, query) {
  const words = String(query || '').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const keys = fields.filter(v => v != null && v !== '').flatMap(v => longSoundForms(fieldSearchKey(v), true));
  return words.every(w => querySearchKeys(w).some(q => keys.some(field => field.key.includes(q))));
}

function rdMatchGame(game, query) {
  if (!query || !query.trim()) return true;
  const dev = rd.developersById.get(game.developer_id);
  const tagFields = rdGameAllTags(game).flatMap(t => [t.name, t.name_ja]);
  const creatorNames = Object.values(game.creators || {}).flat();
  return rdTextMatch([
    game.game_name, game.developer, game.rj_code, game.series_name,
    game.work_type_label, game.release_year, game.release_date,
    dev?.kana, ...tagFields, ...creatorNames,
  ], query);
}

const rdHighlight = (text, query = '') => (query && query.trim() && typeof highlightSearchText === 'function')
  ? highlightSearchText(text, query)
  : esc(text ?? '');

function rdSortGames(list, by = 'date') {
  const arr = [...list];
  return arr.sort((a, b) => {
    if (by === 'score') {
      const d = (rdScore(b.score) ?? -1) - (rdScore(a.score) ?? -1);
      if (d) return d;
    } else if (by === 'dlsite') {
      const d = (rdNum(b.dlsite_score) ?? -1) - (rdNum(a.dlsite_score) ?? -1);
      if (d) return d;
      const c = (rdNum(b.dlsite_rating_count) ?? 0) - (rdNum(a.dlsite_rating_count) ?? 0);
      if (c) return c;
    } else if (by === 'count') {
      const d = (rdNum(b.dlsite_rating_count) ?? -1) - (rdNum(a.dlsite_rating_count) ?? -1);
      if (d) return d;
    } else if (by === 'sales') {
      const d = (rdNum(b.dl_count) ?? -1) - (rdNum(a.dl_count) ?? -1);
      if (d) return d;
    } else if (by === 'added') {
      const d = String(b.created_at || '').localeCompare(String(a.created_at || ''));
      if (d) return d;
    } else if (by === 'name') {
      return String(a.game_name || '').localeCompare(String(b.game_name || ''), 'ja');
    }
    const dt = rdDateKey(b).localeCompare(rdDateKey(a));
    if (dt) return dt;
    return String(a.game_name || '').localeCompare(String(b.game_name || ''), 'ja') || String(a.id).localeCompare(String(b.id));
  });
}

/* ============================================================
   REUSABLE AOTY VISUAL COMPONENTS
   ============================================================ */
function renderRibbon(game) {
  const d = rdDistinction(game);
  if (!d) return '';
  return `<span class="cover-ribbon ${d.cls}" title="${esc(d.label)}" aria-label="${esc(d.label)}">${icon('star')}</span>`;
}

function renderCover(game, ratio = '1x1', link = true, showRibbon = true) {
  const inner = `${game.cover_url
    ? `<img src="${esc(game.cover_url)}" alt="" loading="lazy">`
    : `<span class="cover-placeholder">${icon('image')}<span>${esc(game.non_dl ? 'Manual Entry' : (game.rj_code || 'No Cover'))}</span></span>`
  }${showRibbon ? renderRibbon(game) : ''}`;
  return link
    ? `<a class="cover-frame ratio-${ratio}" href="${rdGameHref(game.id)}">${inner}</a>`
    : `<div class="cover-frame ratio-${ratio}">${inner}</div>`;
}

function renderScoreRow(label, value, isDlsite = false, count = null) {
  if (isDlsite) {
    const n = rdNum(value);
    const lvl = rdDlsiteLevel(n);
    const fill = rdDlsiteFill(n);
    const color = lvl === null ? 'var(--score-empty)' : SCORE_COLORS[lvl];
    const sub = count != null && count !== '' ? ` (${rdFmt(count)})` : '';
    return `<div class="score-row">
      <div class="score-meter">
        <span class="score-val${n === null ? ' is-empty' : ''}">${n === null ? 'NR' : n.toFixed(2)}</span>
        <div class="score-track"><span class="score-fill" style="width:${fill}%;background:${color}"></span></div>
      </div>
      <span class="score-label">${esc(label.toLowerCase())}${esc(sub)}</span>
    </div>`;
  }
  const base = rdBase(value);
  const mod = rdMod(value);
  const fill = rdPersonalFill(value);
  const color = base === null ? 'var(--score-empty)' : SCORE_COLORS[base];
  const disp = base === null ? 'NR' : `${base}${mod ? `<sup>${esc(mod)}</sup>` : ''}`;
  return `<div class="score-row">
    <div class="score-meter">
      <span class="score-val${base === null ? ' is-empty' : ''}">${disp}</span>
      <div class="score-track"><span class="score-fill" style="width:${fill}%;background:${color}"></span></div>
    </div>
    <span class="score-label">${esc(label.toLowerCase())}</span>
  </div>`;
}

function renderScorePill(value, isDlsite = false) {
  if (isDlsite) {
    const n = rdNum(value);
    const lvl = rdDlsiteLevel(n);
    if (lvl === null) return '<span class="score-pill is-empty">NR</span>';
    return `<span class="score-pill" style="background:${SCORE_COLORS[lvl]}">${n.toFixed(2)}</span>`;
  }
  const base = rdBase(value);
  if (base === null) return '<span class="score-pill is-empty">NR</span>';
  return `<span class="score-pill" style="background:${SCORE_COLORS[base]}">${esc(value)}</span>`;
}

function renderDevLink(game, query = '', cls = 'card-dev') {
  const name = game.developer || 'Unknown Circle';
  if (game.developer_id && game.developer) {
    return `<a class="${cls}" href="${rdDevHref(game.developer_id)}" title="${esc(name)}">${rdHighlight(name, query)}</a>`;
  }
  return `<span class="${cls}">${rdHighlight(name, query)}</span>`;
}

function renderTagChip(tag, query = '', showCount = false, active = false) {
  const id = tag.id ?? rd.tags.find(t => t.name === tag.name && t.source === tag.source)?.id ?? '';
  const isCustom = tag.source === 'custom';
  const isFormat = tag.source === 'format';
  const countHtml = showCount && tag.game_count != null ? `<span class="tag-chip-count">${rdFmt(tag.game_count)}</span>` : '';
  const jaNote = !isCustom && !isFormat && tag.name_ja && tag.name_ja !== tag.name ? ` (${tag.name_ja})` : '';
  const tip = isFormat
    ? `${tag.name} · DLsite Format (Primary Tag)`
    : isCustom
      ? `${tag.name} · Custom Tag (Primary Tag)`
      : `${tag.name}${jaNote} · DLsite Genre`;
  const kindCls = isFormat ? ' is-format' : isCustom ? ' is-custom' : '';
  return `<a class="tag-chip${kindCls}${active ? ' is-active' : ''}" href="${rdTagHref(id)}" title="${esc(tip)}">${rdHighlight(tag.name, query)}${countHtml}</a>`;
}

function renderGameCard(game, query = '', showDev = true) {
  const hasDl = !game.non_dl || game.dlsite_score != null;
  const subParts = [rdReleaseLabel(game), game.work_type_label || (game.non_dl ? 'Indie / Non-DL' : '')].filter(Boolean);
  return `<article class="game-card">
    ${renderCover(game, '1x1')}
    <div class="card-meta">
      ${showDev ? renderDevLink(game, query) : ''}
      <a class="card-title" href="${rdGameHref(game.id)}" title="${esc(game.game_name)}">${rdHighlight(game.game_name, query)}</a>
      <span class="card-sub">${esc(subParts.join(' · '))}</span>
    </div>
    <div class="card-scores">
      ${renderScoreRow('personal score', game.score, false)}
      ${hasDl ? renderScoreRow('dlsite score', game.dlsite_score, true, game.dlsite_rating_count) : ''}
    </div>
  </article>`;
}

function renderGameGrid(games, query = '', cols = 6, showDev = true) {
  if (!games.length) return '<div class="aoty-empty-box">No matching games found.</div>';
  const cls = cols === 5 ? 'game-grid game-grid-5' : cols === 4 ? 'game-grid game-grid-4' : 'game-grid';
  return `<div class="${cls}">${games.map(g => renderGameCard(g, query, showDev)).join('')}</div>`;
}

function renderAvatar(dev, cls = 'dev-card-avatar') {
  const initials = String(dev?.name || '?').trim().slice(0, 2).toUpperCase();
  const url = rdStatic ? dev?.avatar_url : (dev?.has_avatar ? `/api/developers/${encodeURIComponent(dev.id)}/avatar` : '');
  if (url) {
    return `<div class="${cls}"><img src="${esc(url)}" alt="" loading="lazy"></div>`;
  }
  return `<div class="${cls}"><span class="dev-avatar-fallback" style="font-size:inherit">${esc(initials)}</span></div>`;
}

function renderDevCards(devs, query = '') {
  if (!devs.length) return '<div class="aoty-empty-box">No matching developers found.</div>';
  return `<div class="dev-row-grid">${devs.map(dev => `<a class="dev-card" href="${rdDevHref(dev.id)}">
    ${renderAvatar(dev, 'dev-card-avatar')}
    <div class="dev-card-body">
      <div class="dev-card-name">${rdHighlight(dev.name, query)}</div>
      <div class="dev-card-meta">${rdFmt(dev.game_count)} works · Avg ${rdFixed(dev.average_score, 1)}</div>
    </div>
  </a>`).join('')}</div>`;
}

function renderPagination(page, total, perPage, makeHref) {
  const pages = Math.ceil(total / perPage);
  if (pages <= 1) return '';
  const nums = [];
  for (let p = 1; p <= pages; p++) {
    if (p === 1 || p === pages || Math.abs(p - page) <= 2) nums.push(p);
    else if (nums[nums.length - 1] !== '...') nums.push('...');
  }
  return `<nav class="pagination-bar" aria-label="Pagination">
    <a class="btn btn-sm" ${page <= 1 ? 'aria-disabled="true" style="pointer-events:none;opacity:.4"' : `href="${esc(makeHref(page - 1))}"`}>${icon('chevronLeft', 'icon-sm')} Prev</a>
    ${nums.map(n => n === '...' ? '<span class="filter-meta" style="padding:0 4px">…</span>' : `<a class="page-btn${n === page ? ' is-active' : ''}" style="display:inline-flex;align-items:center;justify-content:center" href="${esc(makeHref(n))}">${n}</a>`).join('')}
    <a class="btn btn-sm" ${page >= pages ? 'aria-disabled="true" style="pointer-events:none;opacity:.4"' : `href="${esc(makeHref(page + 1))}"`}>Next ${icon('chevronRight', 'icon-sm')}</a>
  </nav>`;
}

/* ============================================================
   1. HOME PAGE (#home) & 2. SEARCH PAGE (#search)
   ============================================================ */
function plainExcerpt(md, max = 150) {
  const clean = String(md || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[*_`#>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return clean.length > max ? clean.slice(0, max).trim() + '…' : clean;
}

function renderHomeView(params) {
  const sortMode = params.get('sort') === 'added' ? 'added' : 'date';
  const recent = rdSortGames(rd.games, sortMode).slice(0, 12);
  const mustPlay = rdSortGames(rd.games.filter(g => rdDistinction(g)), 'score').slice(0, 6);
  const rated = rd.games.filter(g => g.score != null);
  const reviewGames = rdSortGames(rd.games.filter(g => rd.notes[g.id]?.content), 'date').slice(0, 3);
  const hotTags = rdVisibleTags().filter(t => t.game_count > 0).sort((a, b) => b.game_count - a.game_count).slice(0, 24);
  const avgScore = rdMean(rated.map(g => rdScore(g.score)));

  return `<div class="home-view">
    <div class="home-summary-bar">
      <div class="home-kpis">
        <span class="home-kpi"><strong>${rdFmt(rd.games.length)}</strong> Archived</span>
        <span class="home-kpi"><strong>${rdFmt(rated.length)}</strong> Rated</span>
        <span class="home-kpi"><strong>${rdFixed(avgScore, 2)}</strong> Avg Score</span>
        <span class="home-kpi"><strong>${rdFmt(Object.keys(rd.notes).length)}</strong> Reviews</span>
        <span class="home-kpi"><strong>${rdFmt(rd.developers.length)}</strong> Circles</span>
      </div>
      <div class="page-title-actions">
        ${!rd.readonly ? `<a class="btn btn-sm" href="#edit">${icon('plus', 'icon-sm')} Add Game</a>` : ''}
        <a class="btn btn-sm" href="#search?tab=games">${icon('search', 'icon-sm')} Browse All</a>
      </div>
    </div>

    <section class="section-block">
      <div class="section-head">
        <h2>${sortMode === 'added' ? 'RECENTLY ARCHIVED' : 'NEW RELEASES'} <span class="section-count">${rdFmt(rd.games.length)} total</span></h2>
        <div style="display:flex;align-items:center;gap:14px">
          <a class="view-all-link" style="${sortMode === 'date' ? 'color:var(--ink-primary);text-decoration:underline' : ''}" href="#home">BY RELEASE</a>
          <a class="view-all-link" style="${sortMode === 'added' ? 'color:var(--ink-primary);text-decoration:underline' : ''}" href="#home?sort=added">RECENTLY ADDED</a>
          <a class="view-all-link" href="${esc(rdHref('search', { tab: 'games', sort: sortMode }))}">VIEW ALL →</a>
        </div>
      </div>
      ${renderGameGrid(recent)}
    </section>

    <section class="section-block">
      <div class="section-head">
        <h2>ACCLAIMED PICKS <span class="section-count">Personal ≥ 8- or DLsite Acclaim</span></h2>
        <a class="view-all-link" href="#ranking">BEST GAMES →</a>
      </div>
      ${renderGameGrid(mustPlay)}
    </section>

    <section class="section-block">
      <div class="section-head">
        <h2>FEATURED REVIEWS <span class="section-count">${rdFmt(Object.keys(rd.notes).length)} written</span></h2>
        <a class="view-all-link" href="#reviews">ALL REVIEWS →</a>
      </div>
      ${reviewGames.length ? `<div class="home-review-grid">${reviewGames.map(g => {
        const note = rd.notes[g.id];
        return `<article class="mini-review-card">
          ${renderCover(g, '1x1')}
          <div class="mini-review-body">
            <div class="mini-review-head">
              <div style="min-width:0">
                <a class="mini-review-title" href="${rdGameHref(g.id)}">${esc(g.game_name)}</a>
                <div class="mini-review-dev">${esc(g.developer || 'Unknown Circle')}</div>
              </div>
              ${renderScorePill(g.score)}
            </div>
            <p class="mini-review-excerpt">${esc(plainExcerpt(note.content, 125))}</p>
            <span class="mini-review-date">${esc(rdReleaseLabel(g))}</span>
          </div>
        </article>`;
      }).join('')}</div>` : '<div class="aoty-empty-box">No reviews written yet.</div>'}
    </section>

    <section class="section-block">
      <div class="section-head">
        <h2>POPULAR TAGS</h2>
        <a class="view-all-link" href="#tags">TAG DIRECTORY →</a>
      </div>
      ${hotTags.length ? `<div class="pill-list">${hotTags.map(t => renderTagChip(t, '', true)).join('')}</div>` : '<div class="aoty-empty-box">No visible tags yet. Run metadata backfill in Maintenance to populate official DLsite tags.</div>'}
    </section>
  </div>`;
}


function getWorkTypes() {
  return [...new Set(rd.games.map(g => g.work_type_label).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ja'));
}

function filterSearchGames(params) {
  const q = (params.get('q') || '').trim();
  const minS = rdNum(params.get('min'));
  const maxS = rdNum(params.get('max'));
  const dlMin = rdNum(params.get('dlmin'));
  const dlMax = rdNum(params.get('dlmax'));
  const yrMin = rdNum(params.get('yrmin'));
  const yrMax = rdNum(params.get('yrmax'));
  const fromDate = params.get('from') || '';
  const toDate = params.get('to') || '';
  const level = params.get('level') !== null && params.get('level') !== '' ? Number(params.get('level')) : null;
  const exactYear = params.get('year') || '';
  const type = params.get('type') || '';
  const rated = params.get('rated') || '';
  const source = params.get('source') || '';
  const local = params.get('local') || '';
  const acclaim = params.get('acclaim') || '';
  const incTag = params.get('include') || '';
  const excTag = params.get('exclude') || '';

  const filtered = rd.games.filter(g => {
    if (!rdMatchGame(g, q)) return false;
    const ps = rdScore(g.score);
    if (minS !== null && (ps === null || ps < minS)) return false;
    if (maxS !== null && (ps === null || ps > maxS)) return false;
    const ds = rdNum(g.dlsite_score);
    if (dlMin !== null && (ds === null || ds < dlMin)) return false;
    if (dlMax !== null && (ds === null || ds > dlMax)) return false;
    const yr = rdNum(g.release_year);
    if (yrMin !== null && (yr === null || yr < yrMin)) return false;
    if (yrMax !== null && (yr === null || yr > yrMax)) return false;
    if (fromDate && (!g.release_date || g.release_date < fromDate)) return false;
    if (toDate && (!g.release_date || g.release_date > toDate)) return false;
    if (level !== null && rdBase(g.score) !== level) return false;
    if (exactYear && String(g.release_year || '') !== exactYear) return false;
    if (type && g.work_type_label !== type) return false;
    if (rated === 'yes' && g.score == null) return false;
    if (rated === 'no' && g.score != null) return false;
    if (source === 'dlsite' && g.non_dl) return false;
    if (source === 'manual' && !g.non_dl) return false;
    if (!rd.readonly && local === 'yes' && !g.local_exists) return false;
    if (!rd.readonly && local === 'no' && g.local_exists) return false;
    if (acclaim) {
      const d = rdDistinction(g);
      if (!d || (acclaim !== 'any' && d.key !== acclaim)) return false;
    }
    const tagIds = rdGameAllTags(g).map(t => String(t.id));
    if (incTag && !tagIds.includes(String(incTag))) return false;
    if (excTag && tagIds.includes(String(excTag))) return false;
    return true;
  });

  const sort = params.get('sort') || '';
  if (sort) return rdSortGames(filtered, sort);
  if (!q) return rdSortGames(filtered, 'date');
  const k = searchKey(q);
  const rel = g => {
    const gn = searchKey(g.game_name || '');
    if (gn === k || String(g.rj_code || '').toLowerCase() === q.toLowerCase()) return 4;
    if (gn.startsWith(k)) return 3;
    if (gn.includes(k)) return 2;
    return 1;
  };
  return rdSortGames(filtered, 'date').sort((a, b) => rel(b) - rel(a));
}


function renderSearchFilterPanel(params, q, tab) {
  const sort = params.get('sort') || '';
  const advKeys = ['min', 'max', 'dlmin', 'dlmax', 'yrmin', 'yrmax', 'from', 'to', 'level', 'year', 'type', 'rated', 'source', 'local', 'acclaim', 'include', 'exclude'];
  const hasAdv = advKeys.some(k => params.get(k));
  const tagOpts = sel => '<option value="">Any Tag</option>' + rdAllDirectoryTags().map(t => {
    const ja = t.source === 'dlsite' && t.name_ja && t.name_ja !== t.name ? ` / ${t.name_ja}` : '';
    const prefix = t.source === 'format' ? 'Format' : t.source === 'custom' ? 'Custom' : 'DLsite';
    return `<option value="${esc(t.id)}" ${String(t.id) === String(sel) ? 'selected' : ''}>[${prefix}] ${esc(t.name + ja)} (${t.game_count})</option>`;
  }).join('');
  const sortOpts = [['', 'Relevance / Date'], ['date', 'Release Date'], ['added', 'Recently Added'], ['score', 'Personal Score'], ['dlsite', 'DLsite Score'], ['count', 'Rating Count'], ['sales', 'DL Sales']]
    .map(([v, l]) => `<option value="${v}" ${sort === v ? 'selected' : ''}>Sort: ${l}</option>`).join('');
  const inp = (lbl, name, type = 'number', extra = '') => `<label class="field-label">${lbl}<input class="field-input" type="${type}" name="${name}" value="${esc(params.get(name) || '')}" ${extra}></label>`;
  const sel = (lbl, name, opts) => `<label class="field-label">${lbl}<select class="field-select" name="${name}">${opts.map(([v, l]) => `<option value="${esc(v)}" ${(params.get(name) || '') === String(v) ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>`;

  return `<form class="adv-filter-box" data-search-filter-form>
    <input type="hidden" name="q" value="${esc(q)}"><input type="hidden" name="tab" value="${esc(tab === 'all' ? '' : tab)}">
    ${params.get('year') ? `<input type="hidden" name="year" value="${esc(params.get('year'))}">` : ''}
    <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">
      <strong style="font-size:12px;display:inline-flex;align-items:center;gap:6px">${icon('sliders', 'icon-sm')} Filter & Sort Games</strong>
      <div style="display:flex;align-items:center;gap:8px">
        <select name="sort" class="field-select" style="width:auto;height:30px;font-size:12px" aria-label="Sort order">${sortOpts}</select>
        ${hasAdv || sort ? `<a class="btn btn-sm" href="${esc(rdHref('search', { q, tab: tab === 'all' ? '' : tab }))}">Reset</a>` : ''}
      </div>
    </div>
    <details ${hasAdv ? 'open' : ''}>
      <summary style="cursor:pointer;font-size:12px;color:var(--ink-secondary);font-weight:600;user-select:none">Advanced Filters ${hasAdv ? '(Active)' : ''}</summary>
      <div class="adv-filter-grid" style="margin-top:10px">
        ${inp('Personal Min', 'min', 'number', 'min="0" max="10" step="0.1" placeholder="0"')}
        ${inp('Personal Max', 'max', 'number', 'min="0" max="10" step="0.1" placeholder="10"')}
        ${inp('DLsite Min', 'dlmin', 'number', 'min="0" max="5" step="0.01" placeholder="0.00"')}
        ${inp('DLsite Max', 'dlmax', 'number', 'min="0" max="5" step="0.01" placeholder="5.00"')}
        ${inp('Year From', 'yrmin', 'number', 'min="1990" max="2100" placeholder="2015"')}
        ${inp('Year To', 'yrmax', 'number', 'min="1990" max="2100" placeholder="2026"')}
        ${sel('Score Tier', 'level', [['', 'Any Tier'], ...Array.from({ length: 11 }, (_, i) => [String(10 - i), `Tier ${10 - i}`])])}
        ${sel('Acclaim', 'acclaim', [['', 'All'], ['any', 'Any ★'], ['both', 'Dual (Purple)'], ['personal', 'Personal ≥ 8-'], ['dlsite', 'DLsite ≥ 4.65']])}
        ${sel('Work Type', 'type', [['', 'All Types'], ...getWorkTypes().map(t => [t, t])])}
        ${sel('Status', 'rated', [['', 'All'], ['yes', 'Rated'], ['no', 'Unrated']])}
        ${sel('Source', 'source', [['', 'All'], ['dlsite', 'DLsite'], ['manual', 'Non-DLsite']])}
        ${!rd.readonly ? sel('Local Folder', 'local', [['', 'Any'], ['yes', 'Present'], ['no', 'Missing']]) : ''}
        <label class="field-label">Include Tag<select class="field-select" name="include">${tagOpts(params.get('include'))}</select></label>
        <label class="field-label">Exclude Tag<select class="field-select" name="exclude">${tagOpts(params.get('exclude'))}</select></label>
        ${inp('Date From', 'from', 'date')}
        ${inp('Date To', 'to', 'date')}
      </div>
      <div class="adv-filter-actions">
        <span class="field-hint">Supports Romaji, Kana, Traditional/Simplified Chinese & Japanese Kanji variants.</span>
        <button type="submit" class="btn btn-primary btn-sm">Apply Filters</button>
      </div>
    </details>
  </form>`;
}


function renderReviewFeedItems(games, query = '') {
  if (!games.length) return '<div class="aoty-empty-box">No matching reviews found.</div>';
  return `<div class="review-list">${games.map(g => {
    const note = rd.notes[g.id];
    if (!note) return '';
    return `<article class="review-list-item">
      ${renderCover(g, '1x1')}
      <div style="min-width:0">
        <div class="review-list-head">
          <div style="min-width:0">
            <a class="review-list-title" href="${rdGameHref(g.id)}">${rdHighlight(g.game_name, query)}</a>
            <div class="review-list-sub">${renderDevLink(g, query, '')} · ${esc(rdReleaseLabel(g))}</div>
          </div>
          <div style="display:flex;align-items:center;gap:6px;flex-shrink:0">
            ${renderScorePill(g.score, false)}
            ${!g.non_dl || g.dlsite_score != null ? renderScorePill(g.dlsite_score, true) : ''}
            ${!rd.readonly ? `<button type="button" class="btn btn-sm btn-icon-only" data-edit-review="${esc(g.id)}" title="Edit Review" aria-label="Edit Review">${icon('edit', 'icon-sm')}</button>` : ''}
          </div>
        </div>
        <div class="review-content">${typeof reviewHtml === 'function' ? reviewHtml(note.content) : esc(note.content)}</div>
      </div>
    </article>`;
  }).join('')}</div>`;
}

function renderSearchView(params) {
  const q = (params.get('q') || '').trim();
  const tab = params.get('tab') || 'all';
  const games = filterSearchGames(params);
  const devs = rd.developers.filter(d => rdTextMatch([d.name, d.kana, d.maker_id], q));
  const tags = rdAllDirectoryTags().filter(t => rdTextMatch([t.name, t.name_ja, t.category], q)).sort((a, b) => b.game_count - a.game_count);
  const reviews = rdSortGames(rd.games.filter(g => rd.notes[g.id]?.content && rdTextMatch([g.game_name, g.developer, rd.notes[g.id].content], q)), 'score');

  const baseObj = Object.fromEntries(params.entries());
  const tabHref = t => rdHref('search', { ...baseObj, tab: t === 'all' ? '' : t, page: '' });
  const perPage = tab === 'reviews' ? 12 : 36;
  const page = Math.max(1, Number(params.get('page')) || 1);

  let bodyHtml = '';
  if (tab === 'all') {
    bodyHtml = `
      ${devs.length ? `<section class="search-group"><div class="section-head"><h2>Developers <span class="section-count">${rdFmt(devs.length)}</span></h2>${devs.length > 6 ? `<a class="view-all-link" href="${esc(tabHref('developers'))}">View All →</a>` : ''}</div>${renderDevCards(devs.slice(0, 6), q)}</section>` : ''}
      <section class="search-group"><div class="section-head"><h2>Games <span class="section-count">${rdFmt(games.length)}</span></h2>${games.length > 24 ? `<a class="view-all-link" href="${esc(tabHref('games'))}">View All (${rdFmt(games.length)}) →</a>` : ''}</div>${renderGameGrid(games.slice(0, 24), q)}</section>
      ${tags.length ? `<section class="search-group"><div class="section-head"><h2>Tags <span class="section-count">${rdFmt(tags.length)}</span></h2>${tags.length > 24 ? `<a class="view-all-link" href="${esc(tabHref('tags'))}">View All →</a>` : ''}</div><div class="pill-list">${tags.slice(0, 24).map(t => renderTagChip(t, q, true)).join('')}</div></section>` : ''}
      ${reviews.length ? `<section class="search-group"><div class="section-head"><h2>Reviews <span class="section-count">${rdFmt(reviews.length)}</span></h2><a class="view-all-link" href="${esc(tabHref('reviews'))}">View All →</a></div>${renderReviewFeedItems(reviews.slice(0, 4), q)}</section>` : ''}
    `;
  } else if (tab === 'games') {
    bodyHtml = renderGameGrid(games.slice((page - 1) * perPage, page * perPage), q) + renderPagination(page, games.length, perPage, p => rdHref('search', { ...baseObj, page: p }));
  } else if (tab === 'developers') {
    bodyHtml = renderDevCards(devs.slice((page - 1) * perPage, page * perPage), q) + renderPagination(page, devs.length, perPage, p => rdHref('search', { ...baseObj, page: p }));
  } else if (tab === 'tags') {
    bodyHtml = tags.length ? `<div class="pill-list">${tags.map(t => renderTagChip(t, q, true)).join('')}</div>` : '<div class="aoty-empty-box">No matching tags found.</div>';
  } else if (tab === 'reviews') {
    bodyHtml = renderReviewFeedItems(reviews.slice((page - 1) * perPage, page * perPage), q) + renderPagination(page, reviews.length, perPage, p => rdHref('search', { ...baseObj, page: p }));
  }

  const sub = [];
  if (params.get('level') !== null && params.get('level') !== '') sub.push(`Personal Score Tier ${params.get('level')}`);
  if (params.get('year')) sub.push(`Release Year ${params.get('year')}`);

  return `<div class="search-view">
    <div class="page-title-bar">
      <div>
        <h1>${q ? `Search: “${esc(q)}”` : 'Search & Browse Archive'}</h1>
        ${sub.length ? `<p class="page-subtitle">${esc(sub.join(' · '))}</p>` : ''}
      </div>
      <span class="filter-meta">${rdFmt(games.length)} games · ${rdFmt(devs.length)} circles · ${rdFmt(tags.length)} tags</span>
    </div>
    <form class="search-hero-form" data-search-form>
      <input type="search" name="q" value="${esc(q)}" placeholder="Search title, circle, RJ/VJ code, romaji / kana / kanji, tag, or creator..." aria-label="Search query">
      <input type="hidden" name="tab" value="${esc(tab === 'all' ? '' : tab)}">
      <button type="submit" class="btn btn-primary">${icon('search', 'icon-sm')} Search</button>
    </form>
    <nav class="aoty-tabs" aria-label="Search categories">
      ${[['all', 'All', games.length + devs.length + tags.length + reviews.length], ['games', 'Games', games.length], ['developers', 'Developers', devs.length], ['tags', 'Tags', tags.length], ['reviews', 'Reviews', reviews.length]]
        .map(([k, lbl, cnt]) => `<a class="aoty-tab${tab === k ? ' is-active' : ''}" href="${esc(tabHref(k))}">${lbl} <span class="aoty-tab-count">${rdFmt(cnt)}</span></a>`).join('')}
    </nav>
    ${tab === 'all' || tab === 'games' ? renderSearchFilterPanel(params, q, tab) : ''}
    ${bodyHtml}
  </div>`;
}

/* ============================================================
   3. GAME DETAIL PAGE (#game/:id)
   ============================================================ */
function computeRank(game, by = 'score', year = '') {
  const val = g => by === 'dlsite' ? rdNum(g.dlsite_score) : rdScore(g.score);
  const target = val(game);
  if (target === null) return null;
  const pool = rd.games.filter(g => val(g) !== null && (!year || String(g.release_year || '') === String(year)));
  if (!pool.length) return null;
  return { rank: pool.filter(g => val(g) > target).length + 1, total: pool.length };
}

function renderGameScoreStack(game) {
  const id = game.id;
  const base = rdBase(game.score);
  const mod = rdMod(game.score);
  const pColor = base === null ? 'var(--score-empty)' : SCORE_COLORS[base];
  const dlScore = rdNum(game.dlsite_score);
  const dlLvl = rdDlsiteLevel(dlScore);
  const dlColor = dlLvl === null ? 'var(--score-empty)' : SCORE_COLORS[dlLvl];
  const rankAll = computeRank(game, 'score');
  const rankYear = game.release_year ? computeRank(game, 'score', game.release_year) : null;
  const dlRankAll = computeRank(game, 'dlsite');
  const dlRankYear = game.release_year ? computeRank(game, 'dlsite', game.release_year) : null;

  const rateDetail = game.rate_detail || {};
  const starCounts = [5, 4, 3, 2, 1].map(s => [s, Number(rateDetail[String(s)] || 0)]);
  const maxStar = Math.max(...starCounts.map(([, c]) => c), 1);
  const hasStars = starCounts.some(([, c]) => c > 0);

  return `<div class="detail-score-stack">
    <div class="dev-score-card">
      <div class="dev-score-item">
        <div class="dev-score-head">PERSONAL SCORE</div>
        <div class="dev-score-main">
          <div class="dev-score-meter">
            <span class="dev-score-num${base === null ? ' is-empty' : ''}">${base === null ? 'NR' : `${base}${mod ? `<sup style="font-size:17px">${esc(mod)}</sup>` : ''}`}</span>
            <div class="dev-score-bar"><span style="width:${rdPersonalFill(game.score)}%;background:${pColor}"></span></div>
          </div>
          <div class="dev-score-caption">
            <div>${base === null ? 'Not yet rated' : 'Out of <strong>10</strong>'}</div>
            ${rankYear || rankAll ? `<div class="detail-score-rank">${[
              rankYear ? `<a href="${esc(rdHref('ranking', { year: game.release_year }))}">${esc(game.release_year)}: <strong>#${rankYear.rank}</strong></a>` : '',
              rankAll ? `<a href="#ranking">All Time: <strong>#${rankAll.rank}</strong></a>` : '',
            ].filter(Boolean).join(' · ')}</div>` : ''}
          </div>
        </div>
      </div>

      <div class="dev-score-item">
        <div class="dev-score-head">DLSITE USER SCORE</div>
        ${game.non_dl && dlScore === null ? `
          <div class="dev-score-main">
            <div class="dev-score-meter">
              <span class="dev-score-num is-empty">—</span>
              <div class="dev-score-bar"><span style="width:0%"></span></div>
            </div>
            <div class="dev-score-caption">Non-DLsite entry<br><span class="field-hint">No store user rating</span></div>
          </div>
        ` : `
          <div class="dev-score-main">
            <div class="dev-score-meter">
              <span class="dev-score-num${dlScore === null ? ' is-empty' : ''}">${dlScore === null ? 'NR' : dlScore.toFixed(2)}</span>
              <div class="dev-score-bar"><span style="width:${rdDlsiteFill(dlScore)}%;background:${dlColor}"></span></div>
            </div>
            <div class="dev-score-caption">
              <div>${game.dlsite_rating_count != null ? `Based on <strong>${rdFmt(game.dlsite_rating_count)}</strong> ratings` : 'Not fetched yet'}</div>
              ${dlRankYear || dlRankAll ? `<div class="detail-score-rank">${[
                dlRankYear ? `<a href="${esc(rdHref('ranking', { by: 'dlsite', year: game.release_year }))}">${esc(game.release_year)}: <strong>#${dlRankYear.rank}</strong></a>` : '',
                dlRankAll ? `<a href="#ranking?by=dlsite">All Time: <strong>#${dlRankAll.rank}</strong></a>` : '',
              ].filter(Boolean).join(' · ')}</div>` : `<div class="detail-score-rank">0.00 – 5.00 · Tier ${dlLvl ?? '—'}</div>`}
            </div>
          </div>
          ${hasStars || game.dl_count != null || game.wishlist_count != null ? `<details class="detail-dist-details">
            <summary>${icon('sliders', 'icon-sm')} Breakdown & Stats ▾</summary>
            ${hasStars ? `<div class="dlsite-dist">${starCounts.map(([star, cnt]) => `<div class="dlsite-dist-row"><span>${star}★</span><div class="dlsite-dist-track"><span class="dlsite-dist-fill" style="width:${cnt / maxStar * 100}%"></span></div><span style="text-align:right">${rdFmt(cnt)}</span></div>`).join('')}</div>` : ''}
            <div class="dlsite-meta-row">
              ${game.dl_count != null ? `<span>Sales: <strong>${rdFmt(game.dl_count)}</strong></span>` : ''}
              ${game.wishlist_count != null ? `<span>Wishlist: <strong>${rdFmt(game.wishlist_count)}</strong></span>` : ''}
              ${game.review_count != null ? `<span>Reviews: <strong>${rdFmt(game.review_count)}</strong></span>` : ''}
            </div>
          </details>` : ''}
        `}
      </div>
    </div>
    ${!rd.readonly ? `<div class="detail-score-actions">
      <button type="button" class="btn btn-primary btn-sm" data-open-rate="${esc(id)}">${icon('star', 'icon-sm')} ${base === null ? 'Rate Game' : `Rate (${esc(game.score)})`}</button>
      <button type="button" class="btn btn-sm" data-edit-review="${esc(id)}">${icon('comment', 'icon-sm')} ${rd.notes[id]?.content ? 'Edit Review' : 'Write Review'}</button>
    </div>` : ''}
  </div>`;
}




const CREATOR_ROLE_LABELS = {
  created_by: 'creator',
  scenario_by: 'scenario',
  illust_by: 'illustration',
  voice_by: 'voice',
  music_by: 'music',
};
const CREATOR_ROLE_ORDER = ['created_by', 'scenario_by', 'illust_by', 'voice_by', 'music_by'];

function renderGameHeroPanels(game) {
  const id = game.id;
  const coverRatio = game.cover_url && /^VJ/i.test(game.rj_code) ? 'auto' : '4x3';
  const { primary: primaryTags, secondary: secondaryTags } = rdSplitGameTags(game);
  const linkTags = list => list.map(t => `<a href="${rdTagHref(t.id)}">${esc(t.name)}</a>`).join(', ');
  const creators = game.creators || {};
  const roleKeys = [
    ...CREATOR_ROLE_ORDER.filter(r => Array.isArray(creators[r]) && creators[r].length),
    ...Object.keys(creators).filter(r => !CREATOR_ROLE_ORDER.includes(r) && Array.isArray(creators[r]) && creators[r].length),
  ];
  const creditLinesHtml = roleKeys.map(role => {
    const label = CREATOR_ROLE_LABELS[role] || role.replace(/_/g, ' ').toLowerCase();
    const people = creators[role].map(name => `<a href="${esc(rdHref('search', { q: name }))}">${esc(name)}</a>`).join(', ');
    return `<div class="dev-detail-line">${people} <span class="dev-detail-lbl">/ ${esc(label)}</span></div>`;
  }).join('');
  const hasTags = primaryTags.length > 0 || secondaryTags.length > 0;
  const tagsBlockHtml = hasTags
    ? `<div class="dev-detail-line dev-detail-tags">
        ${primaryTags.length ? `<div class="dev-detail-tags-primary">${linkTags(primaryTags)}${!secondaryTags.length ? ' <span class="dev-detail-lbl">/ tags</span>' : ''}</div>` : ''}
        ${secondaryTags.length ? `<div class="dev-detail-tags-secondary">${renderSecondaryTags(secondaryTags, 5, true)}</div>` : ''}
      </div>`
    : `<div class="dev-detail-line"><span style="color:var(--ink-muted)">—</span> <span class="dev-detail-lbl">/ tags</span></div>`;

  return `<section class="detail-hero-grid">
    <div class="detail-cover-col">
      <div class="detail-cover-wrap">${renderCover(game, coverRatio, false, false)}</div>
      <div class="detail-cover-actions">
        ${game.dlsite_url ? `<a class="btn btn-sm" href="${esc(game.dlsite_url)}" target="_blank" rel="noopener noreferrer" title="Open on DLsite">${icon('external', 'icon-sm')} DLsite</a>` : ''}
        ${!rd.readonly && game.local_exists ? `<button type="button" class="btn btn-sm" data-open-folder="${esc(id)}" title="Open Local Folder">${icon('folder', 'icon-sm')} Folder</button>` : ''}
        ${!rd.readonly && game.rj_code ? `<button type="button" class="btn btn-sm" data-refresh-game="${esc(id)}" title="Sync DLsite Metadata, Stats & Cover">${icon('refresh', 'icon-sm')} Sync</button>` : ''}
        ${!rd.readonly ? `<label class="btn btn-sm" style="cursor:pointer" title="Upload cover (Drop or Ctrl+V paste also supported)">
          ${icon('upload', 'icon-sm')} Cover
          <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" data-cover-upload="${esc(id)}" hidden>
        </label>` : ''}
      </div>
    </div>
    ${renderGameScoreStack(game)}
    <section class="dev-details-card">
      <div class="dev-details-head">
        <h2>DETAILS</h2>
        ${!rd.readonly ? `<a class="view-all-link" href="${esc(rdHref('edit', { id }))}">EDIT RECORD</a>` : ''}
      </div>
      <div class="dev-detail-list">
        <div class="dev-detail-line">${esc(rdReleaseLabel(game))} <span class="dev-detail-lbl">/ release date</span></div>
        <div class="dev-detail-line">${renderDevLink(game, '', '')} <span class="dev-detail-lbl">/ developer</span></div>
        ${creditLinesHtml}
        ${tagsBlockHtml}
      </div>
    </section>
  </section>`;
}

function renderGameDetailSidebar(game) {
  const dev = rd.developersById.get(game.developer_id);
  const circleUrl = rdMakerProfileUrl(game.maker_id);
  const fetchedDate = game.dlsite_fetched_at ? String(game.dlsite_fetched_at).slice(0, 10) : '';

  const infoRows = [];
  if (game.series_name) {
    infoRows.push(`<div class="meta-row"><dt>Series</dt><dd><a href="${esc(rdHref('search', { q: game.series_name }))}">${esc(game.series_name)}</a>${game.series_id ? ` <span class="meta-mono">(${esc(game.series_id)})</span>` : ''}</dd></div>`);
  }
  if (game.work_type || game.work_type_label) {
    const typeText = game.work_type_label
      ? `<a href="${rdTagHref(rdFormatTagId(game.work_type_label))}">${esc(game.work_type_label)}</a>${game.work_type ? ` <span class="meta-mono">(${esc(game.work_type)})</span>` : ''}`
      : `<span class="meta-mono">${esc(game.work_type)}</span>`;
    infoRows.push(`<div class="meta-row"><dt>Work Type</dt><dd>${typeText}</dd></div>`);
  }
  if (game.rj_code) {
    const rjHtml = game.dlsite_url
      ? `<a class="meta-mono" href="${esc(game.dlsite_url)}" target="_blank" rel="noopener noreferrer">${esc(game.rj_code)}</a>`
      : `<span class="meta-mono">${esc(game.rj_code)}</span>`;
    infoRows.push(`<div class="meta-row"><dt>Product ID</dt><dd>${rjHtml}</dd></div>`);
  }
  if (game.maker_id) {
    const makerHtml = `<a class="meta-mono" href="${esc(circleUrl)}" target="_blank" rel="noopener noreferrer">${esc(game.maker_id)}</a>`;
    const cienHtml = dev?.cien_url ? ` · <a href="${esc(dev.cien_url)}" target="_blank" rel="noopener noreferrer">Ci-en</a>` : '';
    infoRows.push(`<div class="meta-row"><dt>Circle ID</dt><dd>${makerHtml}${cienHtml}</dd></div>`);
  }
  if (game.release_date) {
    infoRows.push(`<div class="meta-row"><dt>Released</dt><dd>${esc(game.release_date)}</dd></div>`);
  }
  if (game.on_sale === 0 || game.on_sale === 1) {
    infoRows.push(`<div class="meta-row"><dt>Store Status</dt><dd>${game.on_sale === 1 ? 'On Sale' : 'Discontinued / Off Sale'}</dd></div>`);
  }
  if (game.dl_count != null) {
    infoRows.push(`<div class="meta-row"><dt>Sales</dt><dd>${rdFmt(game.dl_count)}</dd></div>`);
  }
  if (game.wishlist_count != null) {
    infoRows.push(`<div class="meta-row"><dt>Wishlist</dt><dd>${rdFmt(game.wishlist_count)}</dd></div>`);
  }
  if (game.review_count != null) {
    infoRows.push(`<div class="meta-row"><dt>Store Reviews</dt><dd>${rdFmt(game.review_count)}</dd></div>`);
  }
  if (fetchedDate) {
    infoRows.push(`<div class="meta-row"><dt>Last Synced</dt><dd class="meta-mono">${esc(fetchedDate)}</dd></div>`);
  }

  return `<aside class="detail-sidebar">
    <section>
      <div class="section-head"><h3>DLSITE INFO</h3></div>
      ${infoRows.length
        ? `<dl class="meta-table">${infoRows.join('')}</dl>`
        : `<p class="field-hint" style="margin:0">${game.non_dl ? 'Non-DLsite entry.' : 'No DLsite metadata cached yet. Sync DLsite to populate.'}</p>`}
    </section>
  </aside>`;
}

function renderGameDetailView(id) {
  const game = rd.gamesById.get(id);
  if (!game) return `<div class="aoty-empty-box"><h1>Game Not Found</h1><p>No record matches ID <code>${esc(id)}</code>.</p><a class="btn btn-primary" href="#home" style="margin-top:10px">Return Home</a></div>`;

  const distinction = rdDistinction(game);
  const note = rd.notes[id];
  const customTags = rd.tags.filter(t => t.source === 'custom');
  const selectedIds = new Set((game.custom_tags || []).map(t => Number(t.id)));
  const allOfficialTags = game.official_tags_all || game.official_tags || [];
  const sameSeries = game.series_id ? rdSortGames(rd.games.filter(g => g.id !== id && g.series_id === game.series_id), 'date') : [];
  const sameDev = game.developer_id ? rdSortGames(rd.games.filter(g => g.id !== id && g.developer_id === game.developer_id), 'date') : [];

  return `<article class="game-detail-view" data-game-dropzone="${esc(id)}">
    <header class="detail-top-bar">
      <div class="detail-heading">
        <div class="detail-dev-line">${renderDevLink(game, '', '')}</div>
        <h1 class="detail-title">${esc(game.game_name)}</h1>
        ${distinction || (!rd.readonly && !game.local_exists) ? `<div class="detail-badges">
          ${distinction ? `<span class="meta-badge is-must ${distinction.cls}">${icon('star', 'icon-sm')} ${esc(distinction.label.split('(')[0].trim().toUpperCase())}</span>` : ''}
          ${!rd.readonly && !game.local_exists ? '<span class="meta-badge is-warn">Local Folder Missing</span>' : ''}
        </div>` : ''}
      </div>
    </header>
    ${renderGameHeroPanels(game)}
    <div class="detail-body-grid">
      <div class="detail-main-col">
        <section>
          <div class="section-head"><h2>SYNOPSIS</h2></div>
          ${game.summary
            ? `<div class="detail-summary-box">${esc(game.summary)}</div>`
            : `<p class="field-hint" style="margin:0">${game.non_dl ? 'No synopsis recorded for this entry.' : 'No synopsis cached yet. Sync DLsite to fetch official description.'}</p>`}
        </section>

        <section>
          <div class="section-head">
            <h2>PERSONAL REVIEW</h2>
            ${!rd.readonly ? `<button type="button" class="btn btn-sm" data-edit-review="${esc(id)}">${icon('edit', 'icon-sm')} ${note ? 'Edit Review' : 'Write Review'}</button>` : ''}
          </div>
          ${note?.content ? `<div class="review-box">
            <div class="review-box-head"><div class="review-box-meta">${renderScorePill(game.score)} <span>Personal Archive Review</span></div></div>
            <div class="review-content">${typeof reviewHtml === 'function' ? reviewHtml(note.content) : esc(note.content)}</div>
          </div>` : `<div class="aoty-empty-box">${rd.readonly ? 'No personal review written for this entry.' : `No review recorded yet. <button type="button" class="btn btn-sm" style="margin-left:8px" data-edit-review="${esc(id)}">${icon('comment', 'icon-sm')} Write Review</button>`}</div>`}
        </section>

        ${sameDev.length ? `<section><div class="section-head"><h2>More from ${esc(game.developer || 'Developer')} <span class="section-count">${rdFmt(sameDev.length)}</span></h2>${game.developer_id ? `<a class="view-all-link" href="${rdDevHref(game.developer_id)}">DEVELOPER PROFILE →</a>` : ''}</div>${renderGameGrid(sameDev.slice(0, 5), '', 5, false)}</section>` : ''}
        ${sameSeries.length ? `<section><div class="section-head"><h2>More in ${esc(game.series_name || 'Series')}</h2></div>${renderGameGrid(sameSeries.slice(0, 5), '', 5, false)}</section>` : ''}

        <section>
          <div class="section-head">
            <h2>OFFICIAL TAGS</h2>
            <span class="section-count">DLsite${allOfficialTags.length ? ` · ${rdFmt(allOfficialTags.length)}` : ''}</span>
          </div>
          ${allOfficialTags.length
            ? `<div class="pill-list">${allOfficialTags.map(t => renderTagChip(t)).join('')}</div>`
            : `<p class="field-hint" style="margin:0">${game.non_dl ? 'Not applicable for non-DLsite works.' : 'No official tags cached yet.'}</p>`}
        </section>

        <section>
          <div class="section-head">
            <h2>CUSTOM TAGS</h2>
            ${!rd.readonly ? `<a class="view-all-link" href="#maintenance?tab=tags">DICTIONARY</a>` : ''}
          </div>
          ${(game.custom_tags || []).length
            ? `<div class="pill-list">${game.custom_tags.map(t => renderTagChip(t)).join('')}</div>`
            : '<p class="field-hint" style="margin:0">No custom tags assigned.</p>'}
          ${!rd.readonly && customTags.length ? `<details class="tag-picker-panel">
            <summary style="cursor:pointer;font-size:12px;font-weight:600;color:var(--ink-secondary)">Assign Custom Tags (${selectedIds.size})</summary>
            <form data-custom-tags-form="${esc(id)}" style="margin-top:8px;display:flex;flex-direction:column;gap:8px">
              <div class="tag-picker-grid">
                ${customTags.map(t => `<label class="tag-picker-opt"><input type="checkbox" name="tag_id" value="${t.id}" ${selectedIds.has(Number(t.id)) ? 'checked' : ''}><span>${esc(t.name)}</span></label>`).join('')}
              </div>
              <div><button type="submit" class="btn btn-primary btn-sm">Save Tags</button></div>
            </form>
          </details>` : ''}
        </section>
      </div>
      ${renderGameDetailSidebar(game)}
    </div>
  </article>`;
}



/* ============================================================
   4. DEVELOPER PAGE (#developer/:id) & 5. BEST GAMES (#ranking)
   ============================================================ */
function renderDevHeroSection(dev, ctx) {
  const { id, allGames, rated, dlRated, acclaimed, avgP, avgD, pLvl, pFill, dLvl, dFill, totalDlRatings, yrs, span, topTags, topCreators, circleUrl } = ctx;
  return `<div class="dev-hero-top">
    <h1>${esc(dev.name)}${dev.kana ? `<span class="dev-kana">${esc(dev.kana)}</span>` : ''}</h1>
  </div>
  <header class="dev-hero-grid">
    ${renderAvatar(dev, 'dev-avatar')}
    <div class="dev-score-stack">
      <div class="dev-score-card">
        <div class="dev-score-item">
          <div class="dev-score-head">PERSONAL SCORE</div>
          <div class="dev-score-main">
            <div class="dev-score-meter">
              <span class="dev-score-num${avgP === null ? ' is-empty' : ''}">${avgP === null ? 'NR' : rdFixed(avgP, 2)}</span>
              <div class="dev-score-bar"><span style="width:${pFill}%;background:${pLvl === null ? 'var(--score-empty)' : SCORE_COLORS[pLvl]}"></span></div>
            </div>
            <div class="dev-score-caption">Based on <strong>${rdFmt(rated.length)}</strong> rated ${rated.length === 1 ? 'work' : 'works'}</div>
          </div>
        </div>
        <div class="dev-score-item">
          <div class="dev-score-head">DLSITE SCORE</div>
          <div class="dev-score-main">
            <div class="dev-score-meter">
              <span class="dev-score-num${avgD === null ? ' is-empty' : ''}">${avgD === null ? 'NR' : rdFixed(avgD, 2)}</span>
              <div class="dev-score-bar"><span style="width:${dFill}%;background:${dLvl === null ? 'var(--score-empty)' : SCORE_COLORS[dLvl]}"></span></div>
            </div>
            <div class="dev-score-caption">${dlRated.length ? `Across <strong>${rdFmt(dlRated.length)}</strong> works (${rdFmt(totalDlRatings)} ratings)` : 'No DLsite ratings synced'}</div>
          </div>
        </div>
      </div>
      <div class="dev-action-strip">
        ${circleUrl ? `<a class="btn btn-sm" href="${esc(circleUrl)}" target="_blank" rel="noopener noreferrer">${icon('external', 'icon-sm')} DLsite</a>` : ''}
        ${dev.cien_url ? `<a class="btn btn-sm" href="${esc(dev.cien_url)}" target="_blank" rel="noopener noreferrer">${icon('external', 'icon-sm')} Ci-en</a>` : ''}
        ${!rd.readonly && dev.maker_id ? `<button type="button" class="btn btn-sm" data-refresh-dev="${esc(id)}">${icon('refresh', 'icon-sm')} Sync</button>` : ''}
      </div>
    </div>
    <section class="dev-details-card">
      <div class="dev-details-head">
        <h2>DETAILS</h2>
        ${!rd.readonly ? `<button type="button" class="view-all-link" style="background:none;border:0;padding:0" data-edit-dev="${esc(id)}">EDIT PROFILE</button>` : ''}
      </div>
      <div class="dev-detail-list">
        <div class="dev-detail-line">${esc(span)} <span class="dev-detail-lbl">/ active years</span></div>
        <div class="dev-detail-line">${dev.maker_id ? `<a class="meta-mono" href="${esc(circleUrl)}" target="_blank" rel="noopener noreferrer">${esc(dev.maker_id)}</a>` : '<span style="color:var(--ink-muted)">—</span>'} <span class="dev-detail-lbl">/ maker id</span></div>
        <div class="dev-detail-line">${topTags.length ? topTags.map(({ tag }) => `<a href="${rdTagHref(tag.id)}">${esc(tag.name)}</a>`).join(', ') : '<span style="color:var(--ink-muted)">—</span>'} <span class="dev-detail-lbl">/ tags</span></div>
      </div>
      ${!rd.readonly && dev.notes ? `<div class="dev-notes-box">${esc(dev.notes)}</div>` : ''}
    </section>
  </header>`;
}

function renderDeveloperView(id, params) {
  const dev = rd.developersById.get(id);
  if (!dev) return `<div class="aoty-empty-box"><h1>Developer Not Found</h1><a class="btn btn-primary" href="#home" style="margin-top:10px">Return Home</a></div>`;

  const allGames = rd.games.filter(g => g.developer_id === id);
  const rated = allGames.filter(g => g.score != null);
  const dlRated = allGames.filter(g => g.dlsite_score != null);
  const acclaimed = allGames.filter(g => rdDistinction(g));
  const avgP = rdMean(rated.map(g => rdScore(g.score)));
  const avgD = rdMean(dlRated.map(g => rdNum(g.dlsite_score)));
  const pLvl = avgP === null ? null : Math.max(0, Math.min(10, Math.round(avgP)));
  const pFill = avgP === null ? 0 : Math.max(4, Math.min(100, avgP * 10));
  const dLvl = rdDlsiteLevel(avgD);
  const dFill = rdDlsiteFill(avgD);
  const totalDlRatings = dlRated.reduce((s, g) => s + (rdNum(g.dlsite_rating_count) || 0), 0);

  const yrs = allGames.map(g => g.release_year).filter(Boolean).sort((a, b) => a - b);
  const span = yrs.length ? (yrs[0] === yrs.at(-1) ? String(yrs[0]) : `${yrs[0]}–${yrs.at(-1)}`) : '—';
  const tc = new Map();
  allGames.forEach(g => rdGameTags(g).forEach(t => tc.set(t.id, { tag: t, n: (tc.get(t.id)?.n || 0) + 1 })));
  const topTags = [...tc.values()].sort((a, b) => b.n - a.n).slice(0, 8);
  const creatorCount = new Map();
  allGames.forEach(g => Object.values(g.creators || {}).flat().forEach(c => { if (c) creatorCount.set(c, (creatorCount.get(c) || 0) + 1); }));
  const topCreators = [...creatorCount.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([name]) => name);
  const circleUrl = rdMakerProfileUrl(dev.maker_id);

  const sort = params.get('sort') || 'date';
  const fRated = params.get('rated') || '', fAcc = params.get('acclaim') || '', fType = params.get('type') || '';
  const types = [...new Set(allGames.map(g => g.work_type_label).filter(Boolean))];
  const shown = rdSortGames(allGames.filter(g => (fRated !== 'yes' || g.score != null) && (fRated !== 'no' || g.score == null) && (fAcc !== 'yes' || rdDistinction(g)) && (!fType || g.work_type_label === fType)), sort);
  const baseObj = Object.fromEntries(params.entries());
  const devLink = patch => {
    const q = new URLSearchParams();
    Object.entries({ ...baseObj, ...patch }).forEach(([k, v]) => { if (v !== '' && v != null) q.set(k, String(v)); });
    return `#developer/${encodeURIComponent(id)}${q.size ? '?' + q.toString() : ''}`;
  };
  const ratedPct = allGames.length ? Math.round((rated.length / allGames.length) * 100) : 0;

  return `<div class="developer-view">
    ${renderDevHeroSection(dev, { id, allGames, rated, dlRated, acclaimed, avgP, avgD, pLvl, pFill, dLvl, dFill, totalDlRatings, yrs, span, topTags, topCreators, circleUrl })}
    ${renderDevWorksSection({ id, allGames, rated, acclaimed, types, shown, sort, fRated, fAcc, fType, devLink, ratedPct })}
  </div>`;
}

function renderDevWorksSection(ctx) {
  const { id, allGames, rated, acclaimed, types, shown, sort, fRated, fAcc, fType, devLink, ratedPct } = ctx;
  const facet = (active, href, lbl, cnt) => `<a class="dev-facet-link${active ? ' is-active' : ''}" href="${esc(href)}"><span>${esc(lbl)}</span><span class="dev-facet-count">${rdFmt(cnt)}</span></a>`;
  return `<div class="dev-works-layout">
    <aside class="dev-filter-rail" aria-label="Filter developer works">
      <div class="dev-facet-group">
        <div class="dev-facet-head"><span>Works</span>${fRated || fAcc || fType ? `<a href="${esc(devLink({ rated: '', acclaim: '', type: '' }))}">Clear</a>` : ''}</div>
        ${facet(!fRated && !fAcc, devLink({ rated: '', acclaim: '' }), 'All', allGames.length)}
        ${facet(fAcc === 'yes', devLink({ acclaim: fAcc === 'yes' ? '' : 'yes', rated: '' }), 'Acclaimed ★', acclaimed.length)}
        ${facet(fRated === 'yes', devLink({ rated: fRated === 'yes' ? '' : 'yes', acclaim: '' }), 'Rated', rated.length)}
        ${allGames.length - rated.length > 0 ? facet(fRated === 'no', devLink({ rated: fRated === 'no' ? '' : 'no', acclaim: '' }), 'Unrated', allGames.length - rated.length) : ''}
      </div>
      ${types.length ? `<div class="dev-facet-group">
        <div class="dev-facet-head"><span>Format</span>${fType ? `<a href="${esc(devLink({ type: '' }))}">Clear</a>` : ''}</div>
        ${types.map(t => facet(fType === t, devLink({ type: fType === t ? '' : t }), t, allGames.filter(g => g.work_type_label === t).length)).join('')}
      </div>` : ''}
    </aside>
    <div>
      <div class="dev-works-head">
        <h2>Games <span class="section-count">${rdFmt(shown.length)}${shown.length !== allGames.length ? ` / ${rdFmt(allGames.length)}` : ''}</span></h2>
        <div style="display:flex;align-items:center;gap:14px;flex-wrap:wrap">
          <span class="filter-meta">Rated ${rdFmt(rated.length)} of ${rdFmt(allGames.length)} · <strong>${ratedPct}%</strong></span>
          <form data-dev-filter-form="${esc(id)}" style="margin:0">
            ${fRated ? `<input type="hidden" name="rated" value="${esc(fRated)}">` : ''}
            ${fAcc ? `<input type="hidden" name="acclaim" value="${esc(fAcc)}">` : ''}
            ${fType ? `<input type="hidden" name="type" value="${esc(fType)}">` : ''}
            <select name="sort" class="field-select" style="width:auto;height:30px;font-size:12px;padding:0 10px" aria-label="Sort works">
              <option value="date" ${sort === 'date' ? 'selected' : ''}>↕ Release</option>
              <option value="score" ${sort === 'score' ? 'selected' : ''}>↕ Personal Score</option>
              <option value="dlsite" ${sort === 'dlsite' ? 'selected' : ''}>↕ DLsite Score</option>
              <option value="count" ${sort === 'count' ? 'selected' : ''}>↕ Popularity</option>
            </select>
          </form>
        </div>
      </div>
      ${renderGameGrid(shown, '', 5, false)}
    </div>
  </div>`;
}

function renderRankScoreBox(kind, g, secondary) {
  if (kind === 'score') {
    const base = rdBase(g.score);
    const mod = rdMod(g.score);
    const color = base === null ? 'var(--score-empty)' : SCORE_COLORS[base];
    const fill = rdPersonalFill(g.score);
    return `<div class="rank-score-box${secondary ? ' is-secondary' : ''}" title="Personal Score">
      <span class="rank-score-box-lbl">Mine</span>
      <span class="rank-score-box-val${base === null ? ' is-empty' : ''}">${base === null ? 'NR' : `${base}${mod ? `<sup>${esc(mod)}</sup>` : ''}`}</span>
      <span class="rank-score-box-sub">/10</span>
      <div class="rank-score-box-track"><span style="width:${fill}%;background:${color}"></span></div>
    </div>`;
  }
  const dl = rdNum(g.dlsite_score);
  const lvl = rdDlsiteLevel(dl);
  const color = lvl === null ? 'var(--score-empty)' : SCORE_COLORS[lvl];
  const fill = rdDlsiteFill(dl);
  return `<div class="rank-score-box${secondary ? ' is-secondary' : ''}" title="DLsite User Score">
    <span class="rank-score-box-lbl">DL</span>
    <span class="rank-score-box-val${dl === null ? ' is-empty' : ''}">${dl === null ? 'NR' : dl.toFixed(2)}</span>
    ${g.dlsite_rating_count != null ? `<span class="rank-score-box-sub">(${rdFmt(g.dlsite_rating_count)})</span>` : ''}
    <div class="rank-score-box-track"><span style="width:${fill}%;background:${color}"></span></div>
  </div>`;
}

function renderRankEntry({ g, rank }, by) {
  const { primary: primaryTags, secondary: allSecondary } = rdSplitGameTags(g);
  const secondaryTags = allSecondary;
  const linkList = arr => arr.map(t => `<a href="${rdTagHref(t.id)}">${esc(t.name)}</a>`).join(', ');
  const scoreOrder = by === 'dlsite' ? ['dlsite', 'score'] : ['score', 'dlsite'];
  const scoreBoxes = scoreOrder.filter(k => k === by || (k === 'score' ? g.score != null : g.dlsite_score != null))
    .map((k, i) => renderRankScoreBox(k, g, i > 0)).join('');

  return `<article class="rank-entry">
    <div class="rank-entry-head">
      <h2 class="rank-entry-heading">
        <span class="rank-entry-num">${rank}.</span>${renderDevLink(g, '', 'rank-entry-dev')}<span class="rank-entry-sep"> - </span><a class="rank-entry-title" href="${rdGameHref(g.id)}">${esc(g.game_name)}</a>
      </h2>
      <a class="rank-entry-more" href="${rdGameHref(g.id)}" title="Open game details" aria-label="Open game details">···</a>
    </div>
    <div class="rank-entry-body">
      ${renderCover(g, '1x1')}
      <div class="rank-entry-info">
        <div class="rank-entry-date">
          <span>${esc(rdReleaseLabel(g))}</span>
          ${g.rj_code ? `<span class="meta-mono">· ${esc(g.rj_code)}</span>` : g.non_dl ? '<span>· Non-DLsite</span>' : ''}
        </div>
        ${primaryTags.length ? `<div class="rank-entry-tags-primary">${linkList(primaryTags)}</div>` : ''}
        ${secondaryTags.length ? `<div class="rank-entry-tags-secondary">${renderSecondaryTags(secondaryTags)}</div>` : ''}
        <div class="rank-score-boxes">${scoreBoxes}</div>
        <div class="rank-entry-actions">
          ${g.dlsite_url ? `<a class="rank-icon-btn" href="${esc(g.dlsite_url)}" target="_blank" rel="noopener noreferrer" title="Open on DLsite" aria-label="Open on DLsite">${icon('external', 'icon-sm')}</a>` : ''}
          ${rd.notes[g.id]?.content ? `<a class="rank-icon-btn" href="${rdGameHref(g.id)}" title="Read Personal Review" aria-label="Read Personal Review">${icon('comment', 'icon-sm')}</a>` : ''}
          ${!rd.readonly ? `<button type="button" class="rank-icon-btn" data-open-rate="${esc(g.id)}" title="Rate Game" aria-label="Rate Game">${icon('star', 'icon-sm')}</button>` : ''}
          ${!rd.readonly ? `<a class="rank-icon-btn" href="${esc(rdHref('edit', { id: g.id }))}" title="Edit Record" aria-label="Edit Record">${icon('edit', 'icon-sm')}</a>` : ''}
        </div>
      </div>
    </div>
  </article>`;
}

function renderRankSidebar(by, baseObj) {
  const recentGames = rdSortGames(rd.games, 'date').slice(0, 6);
  const renderItem = g => {
    const isDl = by === 'dlsite';
    const base = rdBase(g.score);
    const mod = rdMod(g.score);
    const dl = rdNum(g.dlsite_score);
    const valHtml = isDl
      ? (dl === null ? 'NR' : dl.toFixed(2))
      : (base === null ? 'NR' : `${base}${mod ? `<sup>${esc(mod)}</sup>` : ''}`);
    const empty = isDl ? dl === null : base === null;
    const fill = isDl ? rdDlsiteFill(dl) : rdPersonalFill(g.score);
    const lvl = isDl ? rdDlsiteLevel(dl) : base;
    const color = lvl === null ? 'var(--score-empty)' : SCORE_COLORS[lvl];
    return `<a class="rank-side-item" href="${rdGameHref(g.id)}">
      <div class="rank-side-score">
        <span class="rank-side-score-val${empty ? ' is-empty' : ''}">${valHtml}</span>
        <div class="score-track"><span class="score-fill" style="width:${fill}%;background:${color}"></span></div>
      </div>
      <div class="rank-side-meta">
        <span class="rank-side-dev">${esc(g.developer || 'Unknown')}</span>
        <span class="rank-side-title">${esc(g.game_name)}</span>
      </div>
    </a>`;
  };
  return `<aside class="rank-sidebar" aria-label="Ranking sidebar">
    <div class="rank-mode-panel">
      <div class="rank-mode-card">
        <a class="rank-mode-opt${by === 'score' ? ' is-active' : ''}" href="${esc(rdHref('ranking', { ...baseObj, by: '', min_count: '', page: '' }))}">Personal Score</a>
        <a class="rank-mode-opt${by === 'dlsite' ? ' is-active' : ''}" href="${esc(rdHref('ranking', { ...baseObj, by: 'dlsite', page: '' }))}">DLsite Score</a>
      </div>
    </div>
    ${recentGames.length ? `<section class="rank-side-module">
      <h2 class="rank-side-head">New Releases</h2>
      <div class="rank-side-list">${recentGames.map(renderItem).join('')}</div>
      <a class="rank-side-more" href="#search?tab=games&sort=date">More Releases</a>
    </section>` : ''}
  </aside>`;
}

function renderRankingView(params) {
  const by = params.get('by') === 'dlsite' ? 'dlsite' : 'score';
  const year = params.get('year') || '';
  const tagId = params.get('tag') || '';
  const type = params.get('type') || '';
  const acclaim = params.get('acclaim') || '';
  const reviewed = params.get('reviewed') === 'yes';
  const minCount = rdNum(params.get('min_count')) ?? 0;

  const years = [...new Set(rd.games.map(g => g.release_year).filter(Boolean))].sort((a, b) => b - a);
  const workTypes = getWorkTypes();
  const baseObj = Object.fromEntries(params.entries());

  const pool = rdSortGames(rd.games.filter(g => {
    if (by === 'dlsite' ? g.dlsite_score == null : g.score == null) return false;
    if (year === '2019') { if (!g.release_year || g.release_year > 2019) return false; }
    else if (year && String(g.release_year || '') !== year) return false;
    if (tagId && !rdGameAllTags(g).some(t => String(t.id) === tagId)) return false;
    if (type && g.work_type_label !== type) return false;
    if (acclaim) {
      const d = rdDistinction(g);
      if (!d || (acclaim !== 'any' && d.key !== acclaim)) return false;
    }
    if (reviewed && !rd.notes[g.id]?.content) return false;
    if (by === 'dlsite' && minCount > 0 && (rdNum(g.dlsite_rating_count) ?? 0) < minCount) return false;
    return true;
  }), by === 'dlsite' ? 'dlsite' : 'score');

  let curRank = 0, prevVal = null;
  const ranked = pool.map((g, idx) => {
    const val = by === 'dlsite' ? rdNum(g.dlsite_score) : rdScore(g.score);
    if (val !== prevVal) { curRank = idx + 1; prevVal = val; }
    return { g, rank: curRank };
  });

  const perPage = 25;
  const page = Math.max(1, Number(params.get('page')) || 1);
  const slice = ranked.slice((page - 1) * perPage, page * perPage);
  const yearLabel = year ? (year === '2019' ? '2019 & Earlier' : year) : 'All Time';
  const headingText = reviewed
    ? `Reviewed Games of ${yearLabel}`
    : acclaim
      ? `Acclaimed Games of ${yearLabel}`
      : `The Highest Rated Games of ${yearLabel}`;

  return `<div class="ranking-view">
    <nav class="rank-subtabs" aria-label="Ranking views">
      <a class="rank-subtab${!acclaim && !reviewed ? ' is-active' : ''}" href="${esc(rdHref('ranking', { ...baseObj, acclaim: '', reviewed: '', page: '' }))}">Best Games</a>
      <a class="rank-subtab${acclaim && !reviewed ? ' is-active' : ''}" href="${esc(rdHref('ranking', { ...baseObj, acclaim: 'any', reviewed: '', page: '' }))}">Acclaimed</a>
      <a class="rank-subtab${reviewed ? ' is-active' : ''}" href="${esc(rdHref('ranking', { ...baseObj, acclaim: '', reviewed: 'yes', page: '' }))}">Reviewed</a>
    </nav>

    <h1 class="rank-page-title">${esc(headingText)}</h1>

    <form class="rank-filter-bar" data-ranking-form>
      ${year ? `<input type="hidden" name="year" value="${esc(year)}">` : ''}
      ${by === 'dlsite' ? '<input type="hidden" name="by" value="dlsite">' : ''}
      ${reviewed ? '<input type="hidden" name="reviewed" value="yes">' : ''}
      <div class="rank-filter-controls">
        <select name="tag" class="rank-inline-select" aria-label="Filter by tag"><option value="">Genre / Tag: All</option>${rdAllDirectoryTags().map(t => `<option value="${esc(t.id)}" ${String(t.id) === tagId ? 'selected' : ''}>${t.source === 'format' ? '[Format] ' : t.source === 'custom' ? '[Custom] ' : ''}${esc(t.name)}${t.source === 'dlsite' && t.name_ja && t.name_ja !== t.name ? ` / ${esc(t.name_ja)}` : ''} (${t.game_count})</option>`).join('')}</select>
        ${workTypes.length ? `<select name="type" class="rank-inline-select" aria-label="Filter by format"><option value="">Format: All</option>${workTypes.map(t => `<option value="${esc(t)}" ${type === t ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>` : ''}
        <select name="acclaim" class="rank-inline-select" aria-label="Filter by acclaim tier"><option value="">Tier: All</option><option value="any" ${acclaim === 'any' ? 'selected' : ''}>Any Acclaim ★</option><option value="both" ${acclaim === 'both' ? 'selected' : ''}>Dual Acclaim ★</option><option value="personal" ${acclaim === 'personal' ? 'selected' : ''}>Personal ≥ 8-</option><option value="dlsite" ${acclaim === 'dlsite' ? 'selected' : ''}>DLsite ≥ 4.65</option></select>
        ${by === 'dlsite' ? `<label class="rank-inline-group">Min. Ratings <select name="min_count" class="rank-inline-select">${[[0, 'Any'], [30, '30'], [100, '100'], [300, '300'], [1000, '1,000']].map(([v, l]) => `<option value="${v}" ${minCount === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>` : ''}
        ${tagId || type || acclaim || reviewed || minCount ? `<a class="view-all-link" href="${esc(rdHref('ranking', { year, by: by === 'dlsite' ? 'dlsite' : '' }))}">Reset</a>` : ''}
      </div>
      <span class="filter-meta">${rdFmt(ranked.length)} entries</span>
    </form>

    <div class="rank-layout">
      <div class="rank-main">
        <div class="rank-year-bar" role="navigation" aria-label="Filter by year">
          <a class="rank-year-cell${!year ? ' is-active' : ''}" href="${esc(rdHref('ranking', { ...baseObj, year: '', page: '' }))}">All Time</a>
          ${years.filter(y => y >= 2020).map(y => `<a class="rank-year-cell${String(y) === year ? ' is-active' : ''}" href="${esc(rdHref('ranking', { ...baseObj, year: y, page: '' }))}">${y}</a>`).join('')}
          ${years.some(y => y <= 2019) ? `<a class="rank-year-cell${year === '2019' ? ' is-active' : ''}" href="${esc(rdHref('ranking', { ...baseObj, year: '2019', page: '' }))}">≤ 2019</a>` : ''}
        </div>

        ${slice.length ? `<div class="rank-list">${slice.map(item => renderRankEntry(item, by)).join('')}</div>` : '<div class="aoty-empty-box">No ranked games match your filters.</div>'}
        ${renderPagination(page, ranked.length, perPage, p => rdHref('ranking', { ...baseObj, page: p }))}
      </div>

      ${renderRankSidebar(by, baseObj)}
    </div>
  </div>`;
}


/* ============================================================
   6. TAGS (#tags, #tag/:id) & 7. REVIEWS (#reviews)
   ============================================================ */
function renderTagsDirectoryView(params) {
  const q = (params.get('q') || '').trim();
  const sort = params.get('sort') || 'count';
  const catFilter = (params.get('cat') || '').trim();
  const allTags = rdAllDirectoryTags().filter(t => rdTextMatch([t.name, t.name_ja, t.category], q));
  const sorter = (a, b) => sort === 'score'
    ? (rdNum(b.average_score) ?? -1) - (rdNum(a.average_score) ?? -1) || b.game_count - a.game_count
    : sort === 'name'
      ? a.name.localeCompare(b.name, 'ja')
      : b.game_count - a.game_count || a.name.localeCompare(b.name, 'ja');

  const formats = allTags.filter(t => t.source === 'format').sort(sorter);
  const custom = allTags.filter(t => t.source === 'custom').sort(sorter);
  const official = allTags.filter(t => t.source === 'dlsite').sort(sorter);

  const groupedOfficial = new Map();
  official.forEach(t => {
    const key = t.category || '未分类';
    if (!groupedOfficial.has(key)) groupedOfficial.set(key, []);
    groupedOfficial.get(key).push(t);
  });
  const orderedCategories = [...groupedOfficial.keys()].sort((a, b) => {
    const ra = rdTagCategoryRank(a);
    const rb = rdTagCategoryRank(b);
    return ra - rb || a.localeCompare(b, 'zh');
  });
  const shownCategories = catFilter && catFilter !== 'custom' && catFilter !== 'format'
    ? orderedCategories.filter(c => c === catFilter)
    : orderedCategories;

  const renderTiles = (list, showCategory = false) => list.length ? `<div class="tag-cloud-grid">${list.map(t => {
    const ja = t.source === 'dlsite' && t.name_ja && t.name_ja !== t.name ? t.name_ja : '';
    const isPrimary = t.source === 'format' || t.source === 'custom';
    return `<a class="tag-tile${isPrimary ? ' is-primary-cat' : ''}" href="${rdTagHref(t.id)}">
      <div class="tag-tile-body">
        <div class="tag-tile-head">
          <span class="tag-tile-name">${rdHighlight(t.name, q)}</span>
          ${ja ? `<span class="tag-tile-ja" lang="ja">${rdHighlight(ja, q)}</span>` : ''}
        </div>
        <div class="tag-tile-meta">${showCategory && t.category ? `${esc(t.category)} · ` : ''}${rdFmt(t.game_count)} works${t.hidden ? ' · Hidden in Details' : ''}</div>
      </div>
      <div class="tag-tile-right">${renderScorePill(t.average_score != null ? Math.round(t.average_score) : null, false)}<div class="tag-tile-meta">Avg ${rdFixed(t.average_score, 1)}</div></div>
    </a>`;
  }).join('')}</div>` : '<div class="aoty-empty-box">No tags in this group.</div>';

  const catHref = c => rdHref('tags', { q, sort: sort === 'count' ? '' : sort, cat: c });

  return `<div class="tags-view">
    <div class="page-title-bar">
      <div>
        <h1>Tags Directory</h1>
        <p class="page-subtitle">Primary tags (DLsite formats & custom tags) and secondary DLsite genres grouped by category</p>
      </div>
      ${!rd.readonly ? `<a class="btn btn-sm" href="#maintenance?tab=tags">${icon('wrench', 'icon-sm')} Manage Dictionary</a>` : ''}
    </div>

    <form class="filter-toolbar" data-tags-filter-form>
      <div class="filter-controls">
        <input class="field-input" type="search" name="q" value="${esc(q)}" placeholder="Filter tags (Chinese / 日本語 / Romaji)..." aria-label="Filter tags">
        ${catFilter ? `<input type="hidden" name="cat" value="${esc(catFilter)}">` : ''}
        <select name="sort" class="field-select" aria-label="Sort tags">
          <option value="count" ${sort === 'count' ? 'selected' : ''}>Sort: Work Count</option>
          <option value="score" ${sort === 'score' ? 'selected' : ''}>Sort: Avg Score</option>
          <option value="name" ${sort === 'name' ? 'selected' : ''}>Sort: Name</option>
        </select>
        <button type="submit" class="btn btn-sm btn-primary">Filter</button>
      </div>
      <span class="filter-meta">${rdFmt(formats.length)} formats · ${rdFmt(custom.length)} custom · ${rdFmt(official.length)} official</span>
    </form>

    <nav class="tag-cat-pills" aria-label="Filter by tag category">
      <a class="tag-chip${!catFilter ? ' is-active' : ''}" href="${esc(catHref(''))}">All <span class="tag-chip-count">${rdFmt(formats.length + custom.length + official.length)}</span></a>
      ${formats.length ? `<a class="tag-chip${catFilter === 'format' ? ' is-active' : ''}" href="${esc(catHref('format'))}">Format <span class="tag-tier-dot" title="Primary tag">★</span> <span class="tag-chip-count">${rdFmt(formats.length)}</span></a>` : ''}
      ${custom.length ? `<a class="tag-chip${catFilter === 'custom' ? ' is-active' : ''}" href="${esc(catHref('custom'))}">Custom <span class="tag-tier-dot" title="Primary tag">★</span> <span class="tag-chip-count">${rdFmt(custom.length)}</span></a>` : ''}
      ${orderedCategories.map(c => `<a class="tag-chip${catFilter === c ? ' is-active' : ''}" href="${esc(catHref(c))}">${esc(c)} <span class="tag-chip-count">${rdFmt(groupedOfficial.get(c).length)}</span></a>`).join('')}
    </nav>

    ${(!catFilter || catFilter === 'format') && formats.length ? `<section class="section-block">
      <div class="section-head">
        <h2>Format Tags <span class="section-count">${rdFmt(formats.length)}</span></h2>
        <span class="tag-tier-badge is-primary">Primary Tier</span>
      </div>
      ${renderTiles(formats, false)}
    </section>` : ''}

    ${!catFilter || catFilter === 'custom' ? `<section class="section-block">
      <div class="section-head">
        <h2>Custom Tags <span class="section-count">${rdFmt(custom.length)}</span></h2>
        <span class="tag-tier-badge is-primary">Primary Tier</span>
      </div>
      ${renderTiles(custom, true)}
    </section>` : ''}

    ${catFilter !== 'custom' && catFilter !== 'format' ? (shownCategories.length ? shownCategories.map(cat => {
      const list = groupedOfficial.get(cat) || [];
      return `<section class="section-block">
        <div class="section-head">
          <h2>${esc(cat)} <span class="section-count">${rdFmt(list.length)}</span></h2>
          <span class="tag-tier-badge">Secondary Tier</span>
        </div>
        ${renderTiles(list, false)}
      </section>`;
    }).join('') : '<div class="aoty-empty-box">No official DLsite genres match your filter.</div>') : ''}
  </div>`;
}

function renderSingleTagView(id, params) {
  const tag = rd.tagsById.get(String(id));
  if (!tag) {
    return `<div class="aoty-empty-box"><h1>Tag Not Found</h1><a class="btn btn-primary" href="#tags" style="margin-top:10px">All Tags</a></div>`;
  }
  const sort = params.get('sort') || 'score';
  const allGames = rdSortGames(rd.games.filter(g => rdGameAllTags(g).some(t => String(t.id) === String(id))), sort);
  const rated = allGames.filter(g => g.score != null);
  const dlRated = allGames.filter(g => g.dlsite_score != null);
  const avgP = rdMean(rated.map(g => rdScore(g.score)));
  const avgD = rdMean(dlRated.map(g => rdNum(g.dlsite_score)));
  const sideTags = rdAllDirectoryTags().filter(t => t.game_count > 0).sort((a, b) => b.game_count - a.game_count).slice(0, 28);
  const tagJa = tag.source === 'dlsite' && tag.name_ja && tag.name_ja !== tag.name ? tag.name_ja : '';
  const sourceBadge = tag.source === 'format' ? 'DLsite Format' : tag.source === 'custom' ? 'Custom Tag' : 'DLsite Genre';
  const tierBadge = tag.source === 'format' || tag.source === 'custom' ? 'Primary Tag' : 'Secondary Tag';

  return `<div class="single-tag-view">
    <div class="page-title-bar">
      <div>
        <div class="detail-badges" style="margin:0 0 6px"><span class="meta-badge">${sourceBadge}</span><span class="meta-badge">${tierBadge}</span>${tag.category && tag.source === 'dlsite' ? `<span class="meta-badge">${esc(tag.category)}</span>` : ''}</div>
        <h1>${esc(tag.name)}${tagJa ? `<span class="tag-title-ja" lang="ja">${esc(tagJa)}</span>` : ''}</h1>
        <p class="page-subtitle">${rdFmt(allGames.length)} works · Personal Avg ${rdFixed(avgP, 2)} · DLsite Avg ${rdFixed(avgD, 2)}</p>
      </div>
      <a class="btn btn-sm" href="#tags">← All Tags</a>
    </div>

    <div class="tags-layout">
      <div>
        <form class="filter-toolbar" data-single-tag-form="${esc(id)}">
          <div class="filter-controls">
            <select name="sort" class="field-select" aria-label="Sort">
              <option value="score" ${sort === 'score' ? 'selected' : ''}>Sort: Personal Score</option>
              <option value="dlsite" ${sort === 'dlsite' ? 'selected' : ''}>Sort: DLsite Score</option>
              <option value="date" ${sort === 'date' ? 'selected' : ''}>Sort: Release Date</option>
              <option value="count" ${sort === 'count' ? 'selected' : ''}>Sort: Rating Count</option>
            </select>
          </div>
          <span class="filter-meta">${rdFmt(allGames.length)} works</span>
        </form>
        ${renderGameGrid(allGames, '', 4)}
      </div>

      <aside class="tags-sidebar">
        <section>
          <div class="section-head"><h3>TAG DIRECTORY</h3></div>
          <div class="tags-dir-list">
            ${sideTags.map(t => {
              const sJa = t.source === 'dlsite' && t.name_ja && t.name_ja !== t.name ? t.name_ja : '';
              return `<a class="tags-dir-row${String(t.id) === String(id) ? ' is-active' : ''}" href="${rdTagHref(t.id)}"><span class="tags-dir-label"><span>${esc(t.name)}</span>${sJa ? `<span class="tags-dir-ja" lang="ja">${esc(sJa)}</span>` : ''}</span><span class="tags-dir-count">${rdFmt(t.game_count)}</span></a>`;
            }).join('')}
          </div>
        </section>
      </aside>
    </div>
  </div>`;
}

function renderReviewsView(params) {
  const q = (params.get('q') || '').trim();
  const sort = params.get('sort') || 'date';
  const games = rdSortGames(rd.games.filter(g => rd.notes[g.id]?.content && rdTextMatch([g.game_name, g.developer, rd.notes[g.id].content], q)), sort);

  return `<div class="reviews-view">
    <div class="page-title-bar">
      <div>
        <h1>Reviews</h1>
        <p class="page-subtitle">${rdFmt(Object.keys(rd.notes).length)} personal archive reviews</p>
      </div>
      ${!rd.readonly ? `<button type="button" class="btn btn-sm btn-primary" data-open-review-picker>${icon('plus', 'icon-sm')} Write Review</button>` : ''}
    </div>
    <form class="filter-toolbar" data-reviews-filter-form>
      <div class="filter-controls">
        <input class="field-input" type="search" name="q" value="${esc(q)}" placeholder="Search reviews, titles, circles..." aria-label="Search reviews">
        <select name="sort" class="field-select" aria-label="Sort reviews">
          <option value="score" ${sort === 'score' ? 'selected' : ''}>Sort: Personal Score</option>
          <option value="dlsite" ${sort === 'dlsite' ? 'selected' : ''}>Sort: DLsite Score</option>
          <option value="date" ${sort === 'date' ? 'selected' : ''}>Sort: Release Date</option>
          <option value="name" ${sort === 'name' ? 'selected' : ''}>Sort: Title</option>
        </select>
        <button type="submit" class="btn btn-sm btn-primary">Filter</button>
      </div>
      <span class="filter-meta">Showing ${rdFmt(games.length)} of ${rdFmt(Object.keys(rd.notes).length)}</span>
    </form>
    ${renderReviewFeedItems(games, q)}
  </div>`;
}

/* ============================================================
   8. PROFILE / STATS PAGE (#stats)
   ============================================================ */
function renderStatsView() {
  const rated = rd.games.filter(g => g.score != null);
  const personalHigh = rd.games.filter(g => (rdBase(g.score) ?? -1) >= 8);
  const avgScore = rdMean(rated.map(g => rdScore(g.score)));
  const tierCounts = Array.from({ length: 11 }, (_, i) => ({ tier: 10 - i, count: rated.filter(g => rdBase(g.score) === 10 - i).length }));
  const maxTier = Math.max(...tierCounts.map(t => t.count), 1);

  const contrib = [-8, -7, -4, -2, -1, 0, 2, 4, 7, 14, 16];
  const favDevs = rd.developers.map(dev => {
    const works = rd.games.filter(g => g.developer_id === dev.id);
    const rWorks = works.filter(g => g.score != null);
    const pts = rWorks.reduce((s, g) => s + (contrib[rdBase(g.score)] || 0), 0);
    return { dev, total: works.length, rated: rWorks.length, pts, avg: rdMean(rWorks.map(g => rdScore(g.score))) };
  }).filter(x => x.rated >= 1 && x.pts > 0).sort((a, b) => b.pts - a.pts || (b.avg ?? 0) - (a.avg ?? 0)).slice(0, 12);

  const yearMap = new Map();
  rd.games.forEach(g => {
    if (!g.release_year) return;
    const cur = yearMap.get(g.release_year) || { year: g.release_year, total: 0, scores: [] };
    cur.total += 1;
    if (g.score != null) cur.scores.push(rdScore(g.score));
    yearMap.set(g.release_year, cur);
  });
  const yearRows = [...yearMap.values()].sort((a, b) => b.year - a.year);
  const maxYear = Math.max(...yearRows.map(y => y.total), 1);

  const fmtMap = new Map();
  rd.games.forEach(g => {
    const hasFormat = Boolean(String(g.work_type_label || '').trim());
    const f = String(g.work_type_label || '').trim() || (g.non_dl ? 'Indie / Non-DL' : '');
    if (!f) return;
    const cur = fmtMap.get(f) || { name: f, isFormat: hasFormat, count: 0, scores: [] };
    cur.count += 1;
    if (g.score != null) cur.scores.push(rdScore(g.score));
    fmtMap.set(f, cur);
  });
  const fmtRows = [...fmtMap.values()].sort((a, b) => b.count - a.count);
  const tagPref = rdVisibleTags().filter(t => t.game_count >= 1).sort((a, b) => b.game_count - a.game_count || (b.average_score ?? 0) - (a.average_score ?? 0)).slice(0, 14);

  return `<div class="stats-view">
    <header class="profile-header">
      <div class="profile-avatar" aria-hidden="true">GA</div>
      <div>
        <h1 style="margin:0;font-size:24px;font-weight:700;letter-spacing:-0.025em">Curator Profile</h1>
        <div class="profile-kpis">
          <div class="profile-kpi"><strong>${rdFmt(rd.games.length)}</strong><span>Archived</span></div>
          <div class="profile-kpi"><strong>${rdFmt(rated.length)}</strong><span>Rated</span></div>
          <div class="profile-kpi"><strong>${rdFmt(personalHigh.length)}</strong><span>Picks</span></div>
          <div class="profile-kpi"><strong>${rdFmt(Object.keys(rd.notes).length)}</strong><span>Reviews</span></div>
          <div class="profile-kpi"><strong>${rdFixed(avgScore, 2)}</strong><span>Mean Score</span></div>
        </div>
      </div>
    </header>
    <div class="stats-grid-2">
      <section>
        <div class="section-head"><h2>Personal Score Distribution</h2><span class="section-count">Click tier</span></div>
        <div class="dist-chart">${tierCounts.map(({ tier, count }) => `<div class="dist-row">
          <a href="${esc(rdHref('search', { tab: 'games', level: tier, sort: 'score' }))}">${tier}</a>
          <a class="dist-bar-track" href="${esc(rdHref('search', { tab: 'games', level: tier, sort: 'score' }))}"><span class="dist-bar-fill" style="width:${count ? Math.max(2, count / maxTier * 100) : 0}%;background:${SCORE_COLORS[tier]}"></span></a>
          <span class="dist-count">${rdFmt(count)}</span>
        </div>`).join('')}</div>
      </section>
      <section>
        <div class="section-head"><h2>Favorite Developers</h2></div>
        ${favDevs.length ? `<table class="data-table"><thead><tr><th>Developer</th><th class="num-col">Works</th><th class="num-col">Avg</th></tr></thead><tbody>
          ${favDevs.map(({ dev, total, rated: r, avg }) => `<tr><td><a href="${rdDevHref(dev.id)}" style="font-weight:600">${esc(dev.name)}</a></td><td class="num-col">${r}/${total}</td><td class="num-col">${renderScorePill(avg != null ? Math.round(avg) : null)} <b style="margin-left:4px">${rdFixed(avg, 2)}</b></td></tr>`).join('')}
        </tbody></table>` : '<div class="aoty-empty-box">No developer ratings yet.</div>'}
      </section>
    </div>
    ${renderStatsBottomGrid(yearRows, maxYear, fmtRows, tagPref)}
  </div>`;
}


function renderStatsBottomGrid(yearRows, maxYear, fmtRows, tagPref) {
  return `<div class="stats-grid-2 section-block">
    <section>
      <div class="section-head"><h2>Release Year Breakdown</h2></div>
      ${yearRows.length ? `<table class="data-table"><thead><tr><th>Year</th><th>Volume</th><th class="num-col">Works</th><th class="num-col">Avg</th></tr></thead><tbody>
        ${yearRows.map(y => `<tr><td><a href="${esc(rdHref('ranking', { year: y.year }))}" style="font-weight:700">${y.year}</a></td><td style="width:42%"><div class="dist-bar-track"><span class="dist-bar-fill" style="width:${y.total / maxYear * 100}%;background:var(--accent)"></span></div></td><td class="num-col">${rdFmt(y.total)}</td><td class="num-col">${rdFixed(rdMean(y.scores), 2)}</td></tr>`).join('')}
      </tbody></table>` : '<div class="aoty-empty-box">No release years yet.</div>'}
    </section>
    <section>
      <div class="section-head"><h2>Formats & Tag Preferences</h2><a class="view-all-link" href="#tags">All Tags →</a></div>
      ${fmtRows.length ? `<div class="pill-list" style="margin-bottom:12px">${fmtRows.map(f => `<a class="tag-chip is-format" href="${f.isFormat ? rdTagHref(rdFormatTagId(f.name)) : esc(rdHref('search', { tab: 'games', source: 'manual' }))}">${esc(f.name)} <span class="tag-chip-count">${f.count} · ${rdFixed(rdMean(f.scores), 1)}</span></a>`).join('')}</div>` : ''}
      ${tagPref.length ? `<table class="data-table"><thead><tr><th>Tag</th><th>Source</th><th class="num-col">Works</th><th class="num-col">Avg</th></tr></thead><tbody>
        ${tagPref.map(t => `<tr><td><a href="${rdTagHref(t.id)}" style="font-weight:600">${esc(t.name)}</a></td><td><span class="meta-badge">${t.source === 'format' ? 'Format' : t.source === 'custom' ? 'Custom' : 'DLsite'}</span></td><td class="num-col">${rdFmt(t.game_count)}</td><td class="num-col">${rdFixed(t.average_score, 2)}</td></tr>`).join('')}
      </tbody></table>` : '<div class="aoty-empty-box">No tag statistics yet.</div>'}
    </section>
  </div>`;
}

/* ============================================================
   9. RECORD EDITOR (#edit)
   ============================================================ */
function renderEditView(params) {
  if (rdStatic) return '<div class="aoty-empty-box"><h1>Read-Only Mode</h1><p>This is a published snapshot.</p></div>';
  if (rd.readonly) return '<div class="aoty-empty-box"><h1>Read-Only Mode</h1><p>Editing is restricted to localhost requests.</p></div>';
  const id = params.get('id') || '';
  const existing = id ? rd.gamesById.get(id) : null;
  if (id && !existing) return '<div class="aoty-empty-box"><h1>Record Not Found</h1><a class="btn btn-primary" href="#home">Return Home</a></div>';

  const folderPrefill = params.get('folder') || '';
  const rjMatch = folderPrefill.match(/((?:RJ|VJ)(?:\d{6}|\d{8}))/i);
  const g = existing || {
    rj_code: rjMatch ? rjMatch[1].toUpperCase() : '',
    game_name: folderPrefill ? folderPrefill.replace(/^\[[^\]]+\]\s*/, '').trim() : '',
    developer: '', release_year: '', release_date: '', relative_path: folderPrefill,
    non_dl: false, work_type_label: '', series_name: '', summary: '', score: '', custom_tags: [],
  };

  const customTags = rd.tags.filter(t => t.source === 'custom');
  const selectedIds = new Set((g.custom_tags || []).map(t => Number(t.id)));
  const scoreSteps = ['0', ...Array.from({ length: 9 }, (_, i) => [`${i + 1}-`, `${i + 1}`, `${i + 1}+`]).flat(), '10'];

  return `<div class="edit-view">
    <div class="page-title-bar">
      <div>
        <h1>${id ? 'Edit Game Record' : 'Add Game to Archive'}</h1>
        <p class="page-subtitle">${id ? 'Manual edits are automatically protected from batch DLsite overwrites.' : 'Fetch DLsite metadata by RJ/VJ code or create a manual non-DLsite entry.'}</p>
      </div>
      <a class="btn btn-sm" href="${id ? rdGameHref(id) : '#maintenance'}">Cancel</a>
    </div>

    <form data-game-editor-form data-game-id="${esc(id)}">
      <div class="edit-form-grid">
        <label class="field-label">
          <span>DLsite Catalog Code (RJ / VJ)</span>
          <div style="display:flex;gap:6px">
            <input class="field-input" name="RJCode" value="${esc(g.rj_code || '')}" placeholder="RJ01000000 / VJ01000000" data-rj-input>
            <button type="button" class="btn" data-preview-rj>${icon('refresh', 'icon-sm')} Preview DLsite</button>
          </div>
          <span class="field-hint">Leave blank if Non-DLsite is checked.</span>
        </label>
        <label class="field-label">
          <span>Local Folder Name (1st-level under game root) *</span>
          <input class="field-input" required name="RelativePath" value="${esc(g.relative_path || '')}" placeholder="FolderName">
        </label>
        <label class="field-label edit-form-full">
          <span>Game Title *</span>
          <input class="field-input" required name="GameName" value="${esc(g.game_name || '')}">
        </label>
        <label class="field-label"><span>Developer / Circle</span><input class="field-input" name="Developer" value="${esc(g.developer || '')}"></label>
        <label class="field-label"><span>Personal Score</span><select class="field-select" name="score"><option value="">Unrated</option>${scoreSteps.map(s => `<option value="${s}" ${String(g.score || '') === s ? 'selected' : ''}>${s}</option>`).join('')}</select></label>
        <label class="field-label"><span>Exact Release Date</span><input class="field-input" type="date" name="ReleaseDate" value="${esc(g.release_date || '')}"></label>
        <label class="field-label"><span>Release Year</span><input class="field-input" name="ReleaseYear" value="${esc(g.release_year || '')}" placeholder="2024" maxlength="4"></label>
        <div class="edit-form-full"><label class="checkbox-inline"><input type="checkbox" name="non_dl" ${g.non_dl ? 'checked' : ''}> Non-DLsite Release (Indie / Booth / Steam / Fanbox)</label></div>
        ${customTags.length ? `<div class="field-label edit-form-full"><span>Custom Tags</span><div class="tag-picker-grid" style="padding:8px;border:1px solid var(--border-light);background:var(--bg-muted)">${customTags.map(t => `<label class="tag-picker-opt"><input type="checkbox" name="custom_tag_id" value="${t.id}" ${selectedIds.has(Number(t.id)) ? 'checked' : ''}><span>${esc(t.name)}</span></label>`).join('')}</div></div>` : ''}
        <label class="field-label edit-form-full"><span>Synopsis / Notes</span><textarea class="field-textarea" name="summary">${esc(g.summary || '')}</textarea></label>
        ${!id ? `<label class="field-label edit-form-full"><span>Optional Local Cover Image (PNG/JPG/WEBP/GIF, max 10MB)</span><input class="field-input" type="file" name="cover_file" accept="image/png,image/jpeg,image/webp,image/gif" style="padding:4px 8px"></label>` : ''}
      </div>
      <div id="rjPreviewBox" hidden></div>
      <div class="edit-form-footer">
        <div style="display:flex;gap:8px;align-items:center">
          <button type="submit" class="btn btn-primary">${icon('check', 'icon-sm')} ${id ? 'Save Changes' : 'Create Game'}</button>
          <a class="btn" href="${id ? rdGameHref(id) : '#maintenance'}">Cancel</a>
        </div>
        ${id ? `<button type="button" class="btn btn-danger" data-delete-game="${esc(id)}">${icon('trash', 'icon-sm')} Delete Record</button>` : ''}
      </div>
    </form>
  </div>`;
}


/* ============================================================
   10. MAINTENANCE WORKBENCH (#maintenance — 4 Tabs)
   ============================================================ */
function renderJobBanners() {
  return Object.values(rd.jobs).map(job => {
    const pct = job.total ? Math.round((job.current / job.total) * 100) : 0;
    const label = { stats: 'DLsite Batch Stats Sync', 'due-stats': 'DLsite Ratings & Tags Recheck', tags: 'DLsite Batch Tag Refresh' }[job.action] || `DLsite Metadata Backfill (${job.phase || 'queued'})`;
    const errCnt = Array.isArray(job.errors) ? job.errors.length : 0;
    return `<div class="job-banner">
      <div><strong>${esc(label)}</strong> · Status: <b>${esc(job.status)}</b> (${rdFmt(job.current)} / ${rdFmt(job.total)})${errCnt ? ` · ${errCnt} transient warnings` : ''}</div>
      <div class="job-progress-bar"><span style="width:${job.status === 'completed' ? 100 : pct}%"></span></div>
    </div>`;
  }).join('');
}

function renderMaintAuditTab(params) {
  const kindFilter = params.get('kind') || '';
  const groups = {};
  rd.issues.forEach(i => { groups[i.kind] = (groups[i.kind] || 0) + 1; });
  const shown = kindFilter ? rd.issues.filter(i => i.kind === kindFilter) : rd.issues;

  return `<div>
    <div class="filter-toolbar">
      <div class="filter-controls">
        <a class="tag-chip${!kindFilter ? ' is-active' : ''}" href="#maintenance?tab=audit">All <span class="tag-chip-count">${rd.issues.length}</span></a>
        ${Object.entries(groups).map(([k, n]) => `<a class="tag-chip${kindFilter === k ? ' is-active' : ''}" href="${esc(rdHref('maintenance', { tab: 'audit', kind: k }))}">${esc(ISSUE_LABELS[k] || k)} <span class="tag-chip-count">${n}</span></a>`).join('')}
      </div>
      ${groups.rating_recheck && (!kindFilter || kindFilter === 'rating_recheck') ? `<button type="button" class="btn btn-sm btn-accent" data-start-job="due-stats">${icon('refresh', 'icon-sm')} Refresh due ratings & tags (${rdFmt(groups.rating_recheck)})</button>` : ''}
      <button type="button" class="btn btn-sm btn-primary" data-maint-scan>${icon('refresh', 'icon-sm')} Rescan Folders</button>
    </div>

    ${shown.length ? `<div class="issue-list">${shown.map(issue => {
      const game = issue.game_id ? rd.gamesById.get(issue.game_id) : null;
      return `<article class="issue-card">
        <div class="issue-card-top">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
            <span class="issue-kind">${esc(ISSUE_LABELS[issue.kind] || issue.kind)}</span>
            <span class="issue-msg">${esc(game ? game.game_name : issue.path)}</span>
          </div>
          <div class="issue-actions">
            ${game ? `<a class="btn btn-sm" href="${rdGameHref(game.id)}">Open</a>` : ''}
            ${issue.kind === 'incomplete_info' && game?.rj_code ? `<button type="button" class="btn btn-sm btn-accent" data-refresh-game="${esc(game.id)}">${icon('refresh', 'icon-sm')} Sync DLsite</button>` : ''}
            ${issue.kind === 'missing_rj' && game ? `<button type="button" class="btn btn-sm" data-issue-action="mark_non_dl" data-issue-id="${issue.id}">Mark Non-DLsite</button><a class="btn btn-sm" href="${esc(rdHref('edit', { id: game.id }))}">Edit RJ</a>` : ''}
            ${issue.kind === 'untracked_folder' ? `<a class="btn btn-sm btn-primary" href="${esc(rdHref('edit', { folder: issue.path }))}">${icon('plus', 'icon-sm')} Create Record</a>` : ''}
            ${issue.id != null ? `<button type="button" class="btn btn-sm" data-issue-action="ignore" data-issue-id="${issue.id}">Ignore</button>` : ''}
          </div>
        </div>
        <div class="issue-path">${esc(issue.path)} — ${esc(issue.message)}</div>
        ${issue.kind === 'untracked_folder' && Array.isArray(issue.candidates) && issue.candidates.length ? `<form class="issue-inline-form" data-bind-folder-form="${issue.id}">
          <select name="game_id" class="field-select" required>
            <option value="">Bind to existing missing-folder record...</option>
            ${issue.candidates.map(c => `<option value="${esc(c.id)}">${esc(c.game_name)}${c.rj_code ? ` (${c.rj_code})` : ''}</option>`).join('')}
          </select>
          <button type="submit" class="btn btn-sm">${icon('link', 'icon-sm')} Bind Folder</button>
        </form>` : ''}
      </article>`;
    }).join('')}</div>` : '<div class="aoty-empty-box">No matching issues.</div>'}
  </div>`;
}

function renderMaintBatchTab() {
  const rjTotal = rd.games.filter(g => g.rj_code).length;
  const missingDate = rd.games.filter(g => g.rj_code && !g.release_date).length;
  return `<div>
    <div class="maint-grid">
      <div class="maint-card">
        <h3>Add New Game</h3>
        <p>Register a DLsite RJ title with automatic metadata/cover preview, or manually archive an indie / non-DLsite game.</p>
        <div class="maint-card-actions"><a class="btn btn-primary btn-sm" href="#edit">${icon('plus', 'icon-sm')} Open Game Editor</a></div>
      </div>
      <div class="maint-card">
        <h3>Backfill DLsite Metadata & Ci-en</h3>
        <p>Resumable background job for ${rdFmt(rjTotal)} RJ entries (${rdFmt(missingDate)} missing exact release dates / official genres / Ci-en avatars). Never overwrites personal scores, reviews, or manual edits.</p>
        <div class="maint-card-actions"><button type="button" class="btn btn-accent btn-sm" data-start-job="backfill">${icon('refresh', 'icon-sm')} Run Metadata Backfill</button></div>
      </div>
      <div class="maint-card">
        <h3>Batch Refresh DLsite Ratings</h3>
        <p>Fast comma-batched refresh (30 RJs/request) for store user averages, rating counts, sales, wishlists, and 1–5★ breakdowns.</p>
        <div class="maint-card-actions"><button type="button" class="btn btn-sm" data-start-job="stats">${icon('chart', 'icon-sm')} Refresh Store Stats</button></div>
      </div>
      <div class="maint-card">
        <h3>Batch Refresh DLsite Tags</h3>
        <p>Refresh official and popular reviewer tags for all ${rdFmt(rjTotal)} DLsite entries. Keeps custom tags and hidden settings. Failed reviewer requests retain existing tags. Run again to retry.</p>
        <div class="maint-card-actions"><button type="button" class="btn btn-sm" data-start-job="tags">${icon('refresh', 'icon-sm')} Refresh Tags</button></div>
      </div>
    </div>
  </div>`;
}




function renderMaintTagsTab() {
  const custom = rd.tags.filter(t => t.source === 'custom').sort((a, b) => a.name.localeCompare(b.name, 'ja'));
  const official = rd.tags.filter(t => t.source === 'dlsite').sort((a, b) => b.game_count - a.game_count || a.name.localeCompare(b.name, 'ja'));

  return `<div>
    <section class="section-block">
      <div class="section-head"><h2>Custom Tag Dictionary <span class="section-count">${rdFmt(custom.length)}</span></h2></div>
      <form class="inline-form-bar" data-create-tag-form>
        <input class="field-input" name="name" required maxlength="100" placeholder="New custom tag (e.g. roguelite)">
        <input class="field-input" name="category" maxlength="80" placeholder="Category (optional, e.g. Mechanics)">
        <button type="submit" class="btn btn-primary btn-sm">${icon('plus', 'icon-sm')} Add Tag</button>
      </form>

      ${custom.length >= 2 ? `<form class="inline-form-bar" data-merge-tag-form>
        <strong style="font-size:12px">${icon('merge', 'icon-sm')} Merge Custom Tags:</strong>
        <select name="source_id" class="field-select" required><option value="">Merge from...</option>${custom.map(t => `<option value="${t.id}">${esc(t.name)} (${t.game_count})</option>`).join('')}</select>
        <span style="font-size:12px;color:var(--ink-muted)">into</span>
        <select name="target_id" class="field-select" required><option value="">Target tag...</option>${custom.map(t => `<option value="${t.id}">${esc(t.name)} (${t.game_count})</option>`).join('')}</select>
        <button type="submit" class="btn btn-sm">Merge</button>
      </form>` : ''}

      <div style="border-top:1px solid var(--border-light)">
        ${custom.map(t => `<div class="tag-admin-row">
          <div class="tag-admin-info">
            <a href="${rdTagHref(t.id)}" style="font-weight:700">${esc(t.name)}</a>
            ${t.category ? `<span class="meta-badge">${esc(t.category)}</span>` : ''}
            <span class="filter-meta">${rdFmt(t.game_count)} games</span>
          </div>
          <div class="tag-admin-actions">
            <button type="button" class="btn btn-sm" data-edit-tag="${t.id}">${icon('edit', 'icon-sm')} Rename</button>
            <button type="button" class="btn btn-sm btn-danger" data-delete-tag="${t.id}">${icon('trash', 'icon-sm')} Delete</button>
          </div>
        </div>`).join('') || '<div class="aoty-empty-box">No custom tags defined yet.</div>'}
      </div>
    </section>

    <section class="section-block">
      <div class="section-head"><h2>Official DLsite Genres <span class="section-count">${rdFmt(official.length)}</span></h2><span class="section-count">Read-only names · Hide broad genres from DETAILS cards</span></div>
      ${official.length ? `<div style="border-top:1px solid var(--border-light)">
        ${official.map(t => `<div class="tag-admin-row">
          <div class="tag-admin-info">
            <a href="${rdTagHref(t.id)}" style="font-weight:600;${t.hidden ? 'color:var(--ink-muted)' : ''}">${esc(t.name)}</a>
            ${t.name_ja && t.name_ja !== t.name ? `<span class="filter-meta" lang="ja">(${esc(t.name_ja)})</span>` : ''}
            ${t.category ? `<span class="meta-badge">${esc(t.category)}</span>` : ''}
            <span class="filter-meta">${rdFmt(t.game_count)} games</span>
            ${t.hidden ? '<span class="meta-badge">Hidden in Details</span>' : ''}
          </div>
          <div class="tag-admin-actions">
            <button type="button" class="btn btn-sm" data-toggle-official-tag="${t.id}" data-next-hidden="${t.hidden ? '0' : '1'}">${icon(t.hidden ? 'eye' : 'eyeOff', 'icon-sm')} ${t.hidden ? 'Show in Details' : 'Hide in Details'}</button>
          </div>
        </div>`).join('')}
      </div>` : '<div class="aoty-empty-box">No official DLsite genres synced yet.</div>'}
    </section>
  </div>`;
}


function renderMaintBackupTab() {
  const backups = rd.backups || [];
  const ops = rd.history?.operations || [];
  const snapshot = rd.staticSnapshot;
  const fmtSize = b => b ? `${(b / (1024 * 1024)).toFixed(2)} MB` : '—';

  return `<div>
    <div class="maint-grid">
      <div class="maint-card">
        <h3>Paired Snapshot Backup</h3>
        <p>Create an atomic timestamped pair of <code>library.db</code> + <code>notes.json</code> in <code>data/backups/</code>.</p>
        <div class="maint-card-actions"><button type="button" class="btn btn-primary btn-sm" data-create-backup>${icon('database', 'icon-sm')} Create Backup Now</button></div>
      </div>
      <div class="maint-card">
        <h3>Export JSON</h3>
        <p>Download full serialized game archive records including tags, scores, and metadata.</p>
        <div class="maint-card-actions"><a class="btn btn-sm" href="/api/export?format=json">${icon('download', 'icon-sm')} Download JSON</a></div>
      </div>
      <div class="maint-card">
        <h3>Export CSV</h3>
        <p>Download spreadsheet-ready UTF-8 CSV export of all archived games.</p>
        <div class="maint-card-actions"><a class="btn btn-sm" href="/api/export?format=csv">${icon('download', 'icon-sm')} Download CSV</a></div>
      </div>
      <div class="maint-card">
        <h3>Static Site Export</h3>
        <p>Sync a read-only snapshot of all archived games, synopses, reviews, covers, and avatars to the GitHub Pages repository.</p>
        <div class="maint-card-actions"><button type="button" class="btn btn-primary btn-sm" data-sync-static-site ${rd.staticExporting || !rd.games.length ? 'disabled' : ''}>${icon('refresh', 'icon-sm')} ${rd.staticExporting ? 'Syncing…' : 'Sync Static Site'}</button></div>
      </div>
    </div>

    ${snapshot ? `<div class="maint-card" role="status" style="margin-bottom:20px">
      <h3>Static site synced</h3>
      <p><code>${esc(snapshot.path)}</code></p>
      <p>${rdFmt(snapshot.games)} games · ${rdFmt(snapshot.reviews)} reviews · ${rdFmt(snapshot.images)} images · ${rdFixed(snapshot.bytes / (1024 * 1024), 1)} MB</p>
      ${snapshot.skipped_covers || snapshot.skipped_avatars ? `<p>${rdFmt(snapshot.skipped_covers)} covers and ${rdFmt(snapshot.skipped_avatars)} avatars could not be copied.</p>` : ''}
      <p>Review changes in the Pages repository, then commit and push to publish on GitHub Pages.</p>
    </div>` : ''}

    <section class="section-block">
      <div class="section-head"><h2>Available Paired Backups <span class="section-count">${rdFmt(backups.length)}</span></h2></div>
      ${backups.length ? `<table class="data-table">
        <thead><tr><th>Database Snapshot</th><th>Notes Pair</th><th class="num-col">Size</th><th>Action</th></tr></thead>
        <tbody>
          ${backups.map(b => `<tr>
            <td class="meta-mono">${esc(b.database)}</td>
            <td>${b.has_notes ? `<span class="meta-mono">${esc(b.notes)} ✓</span>` : '<span class="meta-badge is-warn">Missing notes JSON</span>'}</td>
            <td class="num-col">${fmtSize(b.bytes)}</td>
            <td><button type="button" class="btn btn-sm" data-restore-backup="${esc(b.database)}" ${!b.has_notes ? 'disabled' : ''}>Restore</button></td>
          </tr>`).join('')}
        </tbody>
      </table>` : '<div class="aoty-empty-box">No snapshots loaded yet.</div>'}
    </section>

    <section class="section-block">
      <div class="section-head"><h2>Recent Profile Operations</h2></div>
      ${ops.length ? `<table class="data-table">
        <thead><tr><th>Time (UTC)</th><th>Action</th><th>Record</th></tr></thead>
        <tbody>${ops.slice(0, 20).map(op => `<tr><td class="meta-mono">${esc(op.created_at)}</td><td><span class="meta-badge">${esc(op.operation)}</span></td><td>${esc(op.details || op.entity_id)}</td></tr>`).join('')}</tbody>
      </table>` : '<div class="aoty-empty-box">No recent profile operations logged.</div>'}
    </section>
  </div>`;
}

async function syncStaticSite() {
  if (rd.readonly || rd.staticExporting) return;
  rd.staticExporting = true;
  renderRedesign();
  try {
    const result = await rdApi('/api/maintenance/static-site', {
      method: 'POST',
      body: { include_summaries: true },
    });
    rd.staticSnapshot = result.snapshot;
    notice('Static site synced');
  } catch (err) {
    notice(err.message, true);
  } finally {
    rd.staticExporting = false;
    const route = parseRoute();
    if (route.page === 'maintenance' && route.params.get('tab') === 'backup') renderRedesign();
  }
}

function renderMaintenanceView(params) {
  if (rdStatic) return '<div class="aoty-empty-box"><h1>Read-Only Mode</h1><p>This is a published snapshot.</p></div>';
  if (rd.readonly) return '<div class="aoty-empty-box"><h1>Read-Only Mode</h1><p>Maintenance workbench is only accessible from localhost.</p></div>';
  const tab = params.get('tab') || 'audit';
  if (tab === 'backup' && (!rd.backups || !rd.history)) {
    loadBackupAndHistory();
  }
  return `<div class="maintenance-view">
    <div class="page-title-bar">
      <div>
        <h1>Maintenance Workbench</h1>
        <p class="page-subtitle">Archive audit, DLsite/Ci-en sync, backups, and static site export</p>
      </div>
      <a class="btn btn-sm btn-primary" href="#edit">${icon('plus', 'icon-sm')} Add Game</a>
    </div>
    <div id="maintJobArea">${renderJobBanners()}</div>
    <nav class="aoty-tabs" aria-label="Maintenance sections">
      ${[
        ['audit', 'Archive Audit', rd.issues.length],
        ['batch', 'Batch Sync & Entry', null],
        ['tags', 'Tag Dictionary', rd.tags.length],
        ['backup', 'Data & Backups', null],
      ].map(([k, lbl, cnt]) => `<a class="aoty-tab${tab === k ? ' is-active' : ''}" href="${esc(rdHref('maintenance', { tab: k }))}">${lbl}${cnt != null ? ` <span class="aoty-tab-count">${rdFmt(cnt)}</span>` : ''}</a>`).join('')}
    </nav>
    ${tab === 'batch' ? renderMaintBatchTab() : tab === 'tags' ? renderMaintTagsTab() : tab === 'backup' ? renderMaintBackupTab() : renderMaintAuditTab(params)}
  </div>`;
}


/* ============================================================
   ROUTER & MODALS
   ============================================================ */
function parseRoute() {
  const raw = location.hash.replace(/^#/, '') || 'home';
  const qIdx = raw.indexOf('?');
  const pathPart = qIdx >= 0 ? raw.slice(0, qIdx) : raw;
  const queryPart = qIdx >= 0 ? raw.slice(qIdx + 1) : '';
  const segs = pathPart.split('/').filter(Boolean);
  return {
    page: segs[0] || 'home',
    subId: segs[1] ? decodeURIComponent(segs[1]) : '',
    params: new URLSearchParams(queryPart),
    raw,
  };
}

function renderRedesign(scrollTop = false) {
  const route = parseRoute();
  if (route.page !== 'edit') rd.editPreview = null;

  let html = '';
  if (route.page === 'search') html = renderSearchView(route.params);
  else if (route.page === 'game') html = renderGameDetailView(route.subId);
  else if (route.page === 'developer') html = renderDeveloperView(route.subId, route.params);
  else if (route.page === 'ranking') html = renderRankingView(route.params);
  else if (route.page === 'tags') html = renderTagsDirectoryView(route.params);
  else if (route.page === 'tag') html = renderSingleTagView(route.subId, route.params);
  else if (route.page === 'reviews') html = renderReviewsView(route.params);
  else if (route.page === 'stats') html = renderStatsView();
  else if (route.page === 'edit') html = renderEditView(route.params);
  else if (route.page === 'maintenance') html = renderMaintenanceView(route.params);
  else html = renderHomeView(route.params);

  const app = rd$('app');
  if (app) app.innerHTML = html;

  const activeNav = route.page === 'tag' ? 'tags' : route.page;
  document.querySelectorAll('#mainNav a[data-page]').forEach(a => {
    const active = a.dataset.page === activeNav;
    a.classList.toggle('is-active', active);
    if (active) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });

  const gq = rd$('globalQuery');
  if (gq && document.activeElement !== gq) {
    gq.value = route.page === 'search' ? (route.params.get('q') || '') : '';
  }

  syncHeaderBadges();
  if (route.raw !== rd.lastRoute) {
    closeModal();
    if (scrollTop) window.scrollTo(0, 0);
  }
  rd.lastRoute = route.raw;
}

function openModal(html) {
  const dlg = rd$('editDialog');
  const body = rd$('editorBody');
  if (!dlg || !body) return;
  body.innerHTML = html;
  if (!dlg.open) dlg.showModal();
}

function closeModal() {
  const dlg = rd$('editDialog');
  if (dlg?.open) dlg.close();
}


function openRateModal(gameId) {
  if (rd.readonly) return;
  const game = rd.gamesById.get(gameId);
  if (!game) return;
  const base = rdBase(game.score);
  const mod = rdMod(game.score);
  const color = base === null ? 'var(--score-empty)' : SCORE_COLORS[base];
  openModal(`<div class="review-editor-form" data-quick-rate="${esc(gameId)}" data-rate-modal="1">
    <div>
      <div class="section-count" style="text-transform:uppercase;letter-spacing:.06em">Personal Score</div>
      <h2 id="editorTitle" style="margin:4px 0 0;font-size:22px;font-weight:400">${esc(game.game_name)}</h2>
      <div class="field-hint">${esc(game.developer || 'Unknown Circle')} · ${esc(rdReleaseLabel(game))}</div>
    </div>
    <div class="dev-score-card" style="padding:14px 18px">
      <div class="dev-score-main">
        <div class="dev-score-meter">
          <span class="dev-score-num${base === null ? ' is-empty' : ''}">${base === null ? 'NR' : `${base}${mod ? `<sup style="font-size:17px">${esc(mod)}</sup>` : ''}`}</span>
          <div class="dev-score-bar"><span style="width:${rdPersonalFill(game.score)}%;background:${color}"></span></div>
        </div>
        <div class="dev-score-caption">${base === null ? 'Select a base score (0–10) below.' : `Current personal rating: <strong>${esc(game.score)}</strong> / 10`}</div>
      </div>
    </div>
    <div class="rating-quick-form">
      <div class="field-label"><span>Base Score (0 – 10)</span>
        <div class="rating-steps" role="group" aria-label="Base score 0 to 10">
          ${Array.from({ length: 11 }, (_, i) => `<button type="button" class="rating-step-btn${base === i ? ' is-active' : ''}" data-rate-base="${i}" title="Score ${i}">${i}</button>`).join('')}
        </div>
      </div>
      <div class="field-label"><span>Modifier (for 1 – 9)</span>
        <div class="rating-mod-row">
          <div class="rating-mod-group" role="group" aria-label="Score modifier">
            ${[['-', '− (Minus)'], ['', 'Plain'], ['+', '+ (Plus)']].map(([m, lbl]) => `<button type="button" class="rating-mod-btn${base !== null && base >= 1 && base <= 9 && mod === m ? ' is-active' : ''}" data-rate-mod="${m}" ${base === null || base === 0 || base === 10 ? 'disabled' : ''}>${lbl}</button>`).join('')}
          </div>
          <div style="display:flex;gap:8px">
            ${base !== null ? `<button type="button" class="btn btn-danger btn-sm" data-rate-clear="${esc(gameId)}">Clear Score</button>` : ''}
            <button type="button" class="btn btn-primary btn-sm" data-close-modal>Done</button>
          </div>
        </div>
      </div>
    </div>
  </div>`);
}

function openReviewModal(gameId) {
  if (rd.readonly) return;
  const game = rd.gamesById.get(gameId);
  if (!game) return;
  const note = rd.notes[gameId] || {};
  openModal(`<form class="review-editor-form" data-review-modal-form="${esc(gameId)}">
    <div>
      <div class="section-count" style="text-transform:uppercase;letter-spacing:.06em">${note.content ? 'Edit Review' : 'New Review'}</div>
      <h2 id="editorTitle" style="margin:4px 0 0;font-size:22px;font-weight:400">${esc(game.game_name)}</h2>
      <div class="field-hint">${esc(game.developer || 'Unknown Circle')} · ${esc(rdReleaseLabel(game))}</div>
    </div>
    <div class="review-editor-bar">
      <div style="display:flex;gap:4px">
        <button type="button" class="btn btn-sm btn-primary" data-rev-tab="write">Write</button>
        <button type="button" class="btn btn-sm" data-rev-tab="preview">Preview</button>
      </div>
      <span class="field-hint">Markdown supported (*Headline* on first line)</span>
    </div>
    <textarea class="field-textarea" style="min-height:220px" name="content" required maxlength="500000" placeholder="*One-line italic headline*&#10;&#10;Write your review...">${esc(note.content || '')}</textarea>
    <div class="review-box review-content" data-rev-preview hidden style="min-height:180px"></div>
    <div class="edit-form-footer" style="margin-top:6px">
      <div class="review-editor-actions">
        <button type="submit" class="btn btn-primary">${icon('check', 'icon-sm')} Save Review</button>
        <button type="button" class="btn" data-close-modal>Cancel</button>
      </div>
      ${note.content ? `<button type="button" class="btn btn-danger" data-delete-review="${esc(gameId)}">${icon('trash', 'icon-sm')} Delete</button>` : ''}
    </div>
  </form>`);
}

function openReviewPickerModal() {
  if (rd.readonly) return;
  const renderItems = (term = '') => {
    const pool = term.trim()
      ? rd.games.filter(g => rdMatchGame(g, term)).slice(0, 30)
      : rdSortGames(rd.games.filter(g => g.score != null && !rd.notes[g.id]?.content), 'score').slice(0, 30);
    return pool.length ? pool.map(g => `<div class="tag-admin-row">
      <div style="min-width:0"><strong>${esc(g.game_name)}</strong> <span class="filter-meta">· ${esc(g.developer || 'Unknown')} ${rd.notes[g.id] ? '(Has review)' : ''}</span></div>
      <button type="button" class="btn btn-sm btn-primary" data-pick-review-game="${esc(g.id)}">Select</button>
    </div>`).join('') : '<div class="aoty-empty">No matching games found.</div>';
  };
  openModal(`<div>
    <h2 id="editorTitle" style="margin:0 0 10px;font-size:18px">Select a Game to Review</h2>
    <input class="field-input" type="search" placeholder="Search title, circle, or RJ/VJ code..." data-picker-search aria-label="Search game to review">
    <div data-picker-list style="margin-top:10px;max-height:340px;overflow-y:auto;border-top:1px solid var(--border-light)">${renderItems('')}</div>
  </div>`);
  rd$('editorBody')._renderPicker = renderItems;
}

function openDevEditModal(devId) {
  if (rd.readonly) return;
  const dev = rd.developersById.get(devId);
  if (!dev) return;
  openModal(`<form class="review-editor-form" data-dev-edit-form="${esc(devId)}">
    <h2 id="editorTitle" style="margin:0;font-size:18px">Edit Developer Profile</h2>
    <label class="field-label"><span>Display Name *</span><input class="field-input" name="name" required maxlength="200" value="${esc(dev.name)}"></label>
    <label class="field-label"><span>Curator Notes</span><textarea class="field-textarea" name="notes" maxlength="10000" placeholder="Private notes on this circle...">${esc(dev.notes || '')}</textarea></label>
    <div class="edit-form-footer" style="margin-top:6px">
      <div style="display:flex;gap:8px"><button type="submit" class="btn btn-primary">Save</button><button type="button" class="btn" data-close-modal>Cancel</button></div>
    </div>
  </form>`);
}

function openTagEditModal(tagId) {
  if (rd.readonly) return;
  const tag = rd.tagsById.get(String(tagId));
  if (!tag || tag.source !== 'custom') return;
  openModal(`<form class="review-editor-form" data-tag-edit-form="${tag.id}">
    <h2 id="editorTitle" style="margin:0;font-size:18px">Edit Custom Tag</h2>
    <label class="field-label"><span>Tag Name *</span><input class="field-input" name="name" required maxlength="100" value="${esc(tag.name)}"></label>
    <label class="field-label"><span>Category</span><input class="field-input" name="category" maxlength="80" value="${esc(tag.category || '')}"></label>
    <div class="edit-form-footer" style="margin-top:6px">
      <div style="display:flex;gap:8px"><button type="submit" class="btn btn-primary">Save</button><button type="button" class="btn" data-close-modal>Cancel</button></div>
    </div>
  </form>`);
}


/* ============================================================
   ASYNC ACTIONS & DELEGATED DOM LISTENERS
   ============================================================ */
function upsertGameInState(game) {
  const withBust = game.cover_url ? { ...game, cover_url: `${game.cover_url.split('?')[0]}?v=${Date.now()}` } : game;
  const idx = rd.games.findIndex(g => g.id === withBust.id);
  if (idx >= 0) rd.games[idx] = withBust;
  else rd.games.unshift(withBust);
  rebuildIndexes();
}

async function uploadGameCoverFile(gameId, file) {
  if (!file || rd.readonly) return;
  if (!/^image\/(png|jpeg|webp|gif)$/i.test(file.type)) {
    notice('Cover must be PNG, JPEG, WEBP, or GIF', true);
    return;
  }
  if (file.size > 10_000_000) {
    notice('Cover image exceeds 10 MB limit', true);
    return;
  }
  const buf = await file.arrayBuffer();
  const res = await rdApi(`/api/games/${encodeURIComponent(gameId)}/cover/upload`, {
    method: 'POST',
    headers: { 'Content-Type': file.type || 'application/octet-stream' },
    body: buf,
  });
  upsertGameInState(res.game);
  renderRedesign();
  notice('Cover updated');
}

async function saveQuickScore(gameId, scoreStr) {
  const res = await rdApi(`/api/games/${encodeURIComponent(gameId)}`, { method: 'PUT', body: { score: scoreStr } });
  upsertGameInState(res.game);
  renderRedesign();
  if (rd$('editDialog')?.open && rd$('editorBody')?.querySelector('[data-rate-modal]')) {
    openRateModal(gameId);
  }
  notice(scoreStr ? `Rated ${scoreStr}` : 'Score cleared');
}

async function loadBackupAndHistory() {
  try {
    const [bRes, hRes] = await Promise.all([rdApi('/api/maintenance/backups'), rdApi('/api/history')]);
    rd.backups = bRes.backups || [];
    rd.history = hRes || { scans: [], operations: [] };
    if (parseRoute().page === 'maintenance') renderRedesign();
  } catch (err) {
    notice(err.message, true);
  }
}

function pollMaintenanceJob(job) {
  rd.jobs[job.job_id] = job;
  const area = rd$('maintJobArea');
  if (area) area.innerHTML = renderJobBanners();
  if (job.status === 'completed' || job.status === 'failed') {
    clearTimeout(rd.jobTimers[job.job_id]);
    delete rd.jobTimers[job.job_id];
    loadRedesignArchive().then(() => {
      renderRedesign();
      notice(job.status === 'completed' ? 'Batch sync completed' : `Batch job failed: ${job.error || ''}`, job.status === 'failed');
    });
    return;
  }
  clearTimeout(rd.jobTimers[job.job_id]);
  rd.jobTimers[job.job_id] = setTimeout(async () => {
    try {
      const res = await rdApi(`/api/maintenance/job/${encodeURIComponent(job.job_id)}`);
      if (res.job) pollMaintenanceJob(res.job);
    } catch (err) {
      notice(err.message, true);
    }
  }, 1500);
}


async function handleRedesignClick(event) {
  const btn = event.target.closest('button, a');
  if (!btn) return;

  if (btn.hasAttribute('data-expand-tags')) {
    const expanded = btn.getAttribute('aria-expanded') !== 'true';
    btn.closest('.secondary-tags').querySelectorAll('.secondary-tags-overflow').forEach(el => { el.hidden = !expanded; });
    btn.setAttribute('aria-expanded', String(expanded));
    btn.textContent = expanded ? '⊟' : '⊞';
    btn.title = expanded ? 'Show fewer tags' : 'Show all tags';
    btn.setAttribute('aria-label', btn.title);
    return;
  }

  if (btn.hasAttribute('data-close-modal')) { event.preventDefault(); closeModal(); return; }

  if (btn.hasAttribute('data-sync-static-site')) {
    await syncStaticSite();
    return;
  }

  if (btn.hasAttribute('data-undo-token')) {
    event.preventDefault();
    try {
      await rdApi(`/api/undo/${encodeURIComponent(btn.dataset.undoToken)}`, { method: 'POST', body: {} });
      rd$('undoBubble').hidden = true;
      await loadRedesignArchive();
      renderRedesign();
      notice('Action undone');
    } catch (err) { notice(err.message, true); }
    return;
  }

  if (btn.hasAttribute('data-open-folder')) {
    event.preventDefault();
    rdApi(`/api/games/${encodeURIComponent(btn.dataset.openFolder)}/open-path`, { method: 'POST', body: {} })
      .then(() => notice('Opened folder'))
      .catch(err => notice(err.message, true));
    return;
  }

  if (btn.hasAttribute('data-refresh-game')) {
    event.preventDefault();
    const id = btn.dataset.refreshGame;
    btn.disabled = true;
    try {
      const res = await rdApi(`/api/games/${encodeURIComponent(id)}/information/refresh`, { method: 'POST', body: {} });
      await loadRedesignArchive();
      renderRedesign();
      const warns = res.updated?.warnings?.length ? ` (${res.updated.warnings.join('; ')})` : '';
      notice(`DLsite metadata synced${warns}`);
    } catch (err) { btn.disabled = false; notice(err.message, true); }
    return;
  }

  const rateWrap = btn.closest('[data-quick-rate]');
  if (rateWrap) {
    const id = rateWrap.dataset.quickRate;
    const game = rd.gamesById.get(id);
    if (!game) return;
    if (btn.hasAttribute('data-rate-base')) {
      const nextBase = Number(btn.dataset.rateBase);
      const curMod = rdMod(game.score);
      const keepMod = (nextBase >= 1 && nextBase <= 9 && rdBase(game.score) === nextBase) ? curMod : '';
      saveQuickScore(id, `${nextBase}${keepMod}`).catch(err => notice(err.message, true));
      return;
    }
    if (btn.hasAttribute('data-rate-mod')) {
      const base = rdBase(game.score);
      if (base === null || base === 0 || base === 10) return;
      saveQuickScore(id, `${base}${btn.dataset.rateMod}`).catch(err => notice(err.message, true));
      return;
    }
    if (btn.hasAttribute('data-rate-clear')) {
      saveQuickScore(id, '').catch(err => notice(err.message, true));
      return;
    }
  }

  if (btn.hasAttribute('data-open-rate')) { event.preventDefault(); openRateModal(btn.dataset.openRate); return; }
  if (btn.hasAttribute('data-edit-review')) { event.preventDefault(); openReviewModal(btn.dataset.editReview); return; }
  if (btn.hasAttribute('data-open-review-picker')) { event.preventDefault(); openReviewPickerModal(); return; }
  if (btn.hasAttribute('data-pick-review-game')) { event.preventDefault(); openReviewModal(btn.dataset.pickReviewGame); return; }

  if (btn.hasAttribute('data-rev-tab')) {
    const form = btn.closest('[data-review-modal-form]');
    if (!form) return;
    const isPrev = btn.dataset.revTab === 'preview';
    const ta = form.querySelector('textarea[name="content"]');
    const pv = form.querySelector('[data-rev-preview]');
    if (isPrev) pv.innerHTML = typeof reviewHtml === 'function' ? reviewHtml(ta.value) : esc(ta.value);
    ta.hidden = isPrev;
    pv.hidden = !isPrev;
    form.querySelectorAll('[data-rev-tab]').forEach(b => b.classList.toggle('btn-primary', b === btn));
    return;
  }

  if (btn.hasAttribute('data-delete-review')) {
    const id = btn.dataset.deleteReview;
    if (!window.confirm('Delete this review permanently?')) return;
    try {
      await rdApi(`/api/notes/${encodeURIComponent(id)}`, { method: 'DELETE' });
      delete rd.notes[id];
      closeModal();
      renderRedesign();
      notice('Review deleted');
    } catch (err) { notice(err.message, true); }
    return;
  }

  await handleMaintAndEditorButtons(btn);
}

async function handleMaintAndEditorButtons(btn) {
  if (btn.hasAttribute('data-refresh-dev')) {
    btn.disabled = true;
    try {
      await rdApi(`/api/developers/${encodeURIComponent(btn.dataset.refreshDev)}/refresh`, { method: 'POST', body: {} });
      await loadRedesignArchive();
      renderRedesign();
      notice('Circle metadata & Ci-en synced');
    } catch (err) { btn.disabled = false; notice(err.message, true); }
    return;
  }

  if (btn.hasAttribute('data-edit-dev')) { openDevEditModal(btn.dataset.editDev); return; }
  if (btn.hasAttribute('data-edit-tag')) { openTagEditModal(btn.dataset.editTag); return; }

  if (btn.hasAttribute('data-delete-tag')) {
    if (!window.confirm('Delete this custom tag from dictionary and all games?')) return;
    try {
      await rdApi(`/api/tags/${encodeURIComponent(btn.dataset.deleteTag)}`, { method: 'DELETE' });
      await loadRedesignArchive();
      renderRedesign();
      notice('Custom tag deleted');
    } catch (err) { notice(err.message, true); }
    return;
  }

  if (btn.hasAttribute('data-toggle-official-tag')) {
    const hidden = btn.dataset.nextHidden === '1';
    try {
      await rdApi(`/api/tags/${encodeURIComponent(btn.dataset.toggleOfficialTag)}`, { method: 'PUT', body: { hidden } });
      await loadRedesignArchive();
      renderRedesign();
      notice(hidden ? 'Hidden from DETAILS cards' : 'Restored to DETAILS cards');
    } catch (err) { notice(err.message, true); }
    return;
  }

  if (btn.hasAttribute('data-maint-scan')) {
    btn.disabled = true;
    try {
      const res = await rdApi('/api/scan', { method: 'POST', body: {} });
      await loadRedesignArchive();
      renderRedesign();
      notice(res.message || 'Scan completed');
    } catch (err) { btn.disabled = false; notice(err.message, true); }
    return;
  }

  if (btn.hasAttribute('data-issue-action')) {
    const act = btn.dataset.issueAction;
    const issueId = btn.dataset.issueId;
    try {
      const res = await rdApi(`/api/issues/${encodeURIComponent(issueId)}/${encodeURIComponent(act)}`, { method: 'POST', body: {} });
      await loadRedesignArchive();
      renderRedesign();
      if (res.undo_token) showUndo(res.undo_token, 'Issue updated');
    } catch (err) { notice(err.message, true); }
    return;
  }

  if (btn.hasAttribute('data-start-job')) {
    const kind = btn.dataset.startJob;
    btn.disabled = true;
    try {
      const url = kind === 'tags' ? '/api/maintenance/refresh-tags' : kind === 'backfill' ? '/api/maintenance/backfill' : '/api/maintenance/refresh-stats';
      const res = await rdApi(url, { method: 'POST', body: kind === 'due-stats' ? { scope: 'due' } : {} });
      if (res.job) pollMaintenanceJob(res.job);
    } catch (err) { btn.disabled = false; notice(err.message, true); }
    return;
  }

  if (btn.hasAttribute('data-create-backup')) {
    btn.disabled = true;
    try {
      const res = await rdApi('/api/maintenance/backup', { method: 'POST', body: {} });
      await loadBackupAndHistory();
      notice(`Created backup ${res.backup?.database || ''}`);
    } catch (err) { btn.disabled = false; notice(err.message, true); }
    return;
  }

  if (btn.hasAttribute('data-restore-backup')) {
    const dbName = btn.dataset.restoreBackup;
    if (!window.confirm(`Restore archive & reviews from ${dbName}? Current state will be auto-backed up first.`)) return;
    btn.disabled = true;
    try {
      await rdApi('/api/maintenance/restore', { method: 'POST', body: { database: dbName } });
      await loadRedesignArchive();
      await loadBackupAndHistory();
      renderRedesign();
      notice(`Restored ${dbName}`);
    } catch (err) { btn.disabled = false; notice(err.message, true); }
    return;
  }

  if (btn.hasAttribute('data-preview-rj')) {
    const form = btn.closest('[data-game-editor-form]');
    const rjInput = form?.querySelector('[data-rj-input]');
    const rj = String(rjInput?.value || '').trim().toUpperCase();
    if (!rj) { notice('Enter an RJ/VJ code first', true); return; }
    btn.disabled = true;
    try {
      const res = await rdApi('/api/dlsite/metadata', { method: 'POST', body: { rj_code: rj } });
      const m = res.metadata;
      rd.editPreview = m;
      rjInput.value = m.rj_code || rj;
      if (m.game_name && form.elements.GameName && !form.elements.GameName.value.trim()) form.elements.GameName.value = m.game_name;
      if (m.developer && form.elements.Developer && !form.elements.Developer.value.trim()) form.elements.Developer.value = m.developer;
      if (m.release_date && form.elements.ReleaseDate) form.elements.ReleaseDate.value = m.release_date;
      if (m.release_year && form.elements.ReleaseYear) form.elements.ReleaseYear.value = m.release_year;
      if (m.work_type_label && form.elements.work_type_label) form.elements.work_type_label.value = m.work_type_label;
      if (m.series_name && form.elements.series_name) form.elements.series_name.value = m.series_name;
      if (m.summary && form.elements.summary && !form.elements.summary.value.trim()) form.elements.summary.value = m.summary;
      const box = rd$('rjPreviewBox');
      if (box) {
        box.hidden = false;
        box.className = 'edit-preview-box';
        box.innerHTML = `<strong>DLsite Preview Loaded (${esc(m.rj_code)})</strong>
          <span>Title: ${esc(m.game_name)} · Circle: ${esc(m.developer || '—')} (${esc(m.maker_id || '—')}) · Date: ${esc(m.release_date || '—')}</span>
          <span>DLsite Rating: ${m.rating_value ?? '—'} (${rdFmt(m.rating_count)} ratings) · Genres: ${(m.genres || []).map(g => esc(g.name)).join(', ') || 'None'}</span>`;
      }
      notice('DLsite metadata fetched');
    } catch (err) { notice(err.message, true); }
    finally { btn.disabled = false; }
    return;
  }

  if (btn.hasAttribute('data-delete-game')) {
    const id = btn.dataset.deleteGame;
    if (!window.confirm('Delete this game record and its personal review from the database? (Local game files on disk will NOT be touched)')) return;
    try {
      await rdApi(`/api/games/${encodeURIComponent(id)}`, { method: 'DELETE' });
      await loadRedesignArchive();
      location.hash = 'home';
      notice('Game record deleted');
    } catch (err) { notice(err.message, true); }
  }
}



async function handleRedesignSubmit(event) {
  const form = event.target;

  if (form.hasAttribute('data-search-form') || form.hasAttribute('data-search-filter-form')) {
    event.preventDefault();
    location.hash = rdHref('search', Object.fromEntries(new FormData(form).entries())).slice(1);
    return;
  }

  if (form.hasAttribute('data-ranking-form')) {
    event.preventDefault();
    location.hash = rdHref('ranking', Object.fromEntries(new FormData(form).entries())).slice(1);
    return;
  }

  if (form.hasAttribute('data-tags-filter-form')) {
    event.preventDefault();
    location.hash = rdHref('tags', Object.fromEntries(new FormData(form).entries())).slice(1);
    return;
  }

  if (form.hasAttribute('data-single-tag-form')) {
    event.preventDefault();
    const id = form.dataset.singleTagForm;
    const q = new URLSearchParams();
    new FormData(form).forEach((v, k) => { if (v) q.set(k, v); });
    location.hash = `tag/${encodeURIComponent(id)}${q.size ? '?' + q.toString() : ''}`;
    return;
  }

  if (form.hasAttribute('data-dev-filter-form')) {
    event.preventDefault();
    const id = form.dataset.devFilterForm;
    const q = new URLSearchParams();
    new FormData(form).forEach((v, k) => { if (v) q.set(k, v); });
    location.hash = `developer/${encodeURIComponent(id)}${q.size ? '?' + q.toString() : ''}`;
    return;
  }

  if (form.hasAttribute('data-reviews-filter-form')) {
    event.preventDefault();
    location.hash = rdHref('reviews', Object.fromEntries(new FormData(form).entries())).slice(1);
    return;
  }

  if (form.hasAttribute('data-custom-tags-form')) {
    event.preventDefault();
    const id = form.dataset.customTagsForm;
    const tagIds = new FormData(form).getAll('tag_id').map(Number);
    try {
      const res = await rdApi(`/api/games/${encodeURIComponent(id)}`, { method: 'PUT', body: { custom_tag_ids: tagIds } });
      upsertGameInState(res.game);
      await loadRedesignArchive();
      renderRedesign();
      notice('Custom tags saved');
    } catch (err) { notice(err.message, true); }
    return;
  }

  await handleModalAndMaintSubmits(event, form);
}


async function handleModalAndMaintSubmits(event, form) {
  if (form.hasAttribute('data-review-modal-form')) {
    event.preventDefault();
    const id = form.dataset.reviewModalForm;
    const content = String(new FormData(form).get('content') || '');
    if (!content.trim()) return;
    try {
      const res = await rdApi(`/api/notes/${encodeURIComponent(id)}`, {
        method: 'PUT',
        body: { title: rd.gamesById.get(id)?.game_name || '', content },
      });
      rd.notes[id] = res.note;
      closeModal();
      renderRedesign();
      notice('Review saved');
    } catch (err) { notice(err.message, true); }
    return;
  }

  if (form.hasAttribute('data-dev-edit-form')) {
    event.preventDefault();
    const devId = form.dataset.devEditForm;
    const fd = new FormData(form);
    try {
      await rdApi(`/api/developers/${encodeURIComponent(devId)}`, {
        method: 'PUT',
        body: { name: fd.get('name'), notes: fd.get('notes') },
      });
      closeModal();
      await loadRedesignArchive();
      renderRedesign();
      notice('Developer updated');
    } catch (err) { notice(err.message, true); }
    return;
  }

  if (form.hasAttribute('data-create-tag-form')) {
    event.preventDefault();
    const fd = new FormData(form);
    try {
      await rdApi('/api/tags', { method: 'POST', body: { name: fd.get('name'), category: fd.get('category') } });
      await loadRedesignArchive();
      renderRedesign();
      notice('Custom tag added');
    } catch (err) { notice(err.message, true); }
    return;
  }

  if (form.hasAttribute('data-tag-edit-form')) {
    event.preventDefault();
    const tagId = form.dataset.tagEditForm;
    const fd = new FormData(form);
    try {
      await rdApi(`/api/tags/${encodeURIComponent(tagId)}`, { method: 'PUT', body: { name: fd.get('name'), category: fd.get('category') } });
      closeModal();
      await loadRedesignArchive();
      renderRedesign();
      notice('Custom tag updated');
    } catch (err) { notice(err.message, true); }
    return;
  }

  if (form.hasAttribute('data-merge-tag-form')) {
    event.preventDefault();
    const fd = new FormData(form);
    try {
      await rdApi('/api/tags/merge', { method: 'POST', body: { source_id: Number(fd.get('source_id')), target_id: Number(fd.get('target_id')) } });
      await loadRedesignArchive();
      renderRedesign();
      notice('Tags merged');
    } catch (err) { notice(err.message, true); }
    return;
  }

  if (form.hasAttribute('data-bind-folder-form')) {
    event.preventDefault();
    const issueId = form.dataset.bindFolderForm;
    const gameId = new FormData(form).get('game_id');
    if (!gameId) return;
    try {
      const res = await rdApi(`/api/issues/${encodeURIComponent(issueId)}/bind_folder`, { method: 'POST', body: { game_id: gameId } });
      await loadRedesignArchive();
      renderRedesign();
      if (res.undo_token) showUndo(res.undo_token, 'Folder bound');
    } catch (err) { notice(err.message, true); }
    return;
  }

  if (form.hasAttribute('data-game-editor-form')) {
    event.preventDefault();
    await submitGameEditorForm(form);
  }
}

async function submitGameEditorForm(form) {
  const id = form.dataset.gameId;
  const fd = new FormData(form);
  const rj = String(fd.get('RJCode') || '').trim().toUpperCase();
  const payload = {
    game: {
      RJCode: rj,
      GameName: String(fd.get('GameName') || '').trim(),
      Developer: String(fd.get('Developer') || '').trim(),
      ReleaseYear: String(fd.get('ReleaseYear') || '').trim(),
      ReleaseDate: String(fd.get('ReleaseDate') || '').trim(),
      RelativePath: String(fd.get('RelativePath') || '').trim(),
    },
    non_dl: Boolean(fd.get('non_dl')),
    score: String(fd.get('score') || '').trim(),
    summary: String(fd.get('summary') || '').trim(),
    custom_tag_ids: fd.getAll('custom_tag_id').map(Number),
  };
  if (form.elements.work_type_label) payload.work_type_label = String(fd.get('work_type_label') || '').trim();
  if (form.elements.series_name) payload.series_name = String(fd.get('series_name') || '').trim();
  if (!id && rd.editPreview && rd.editPreview.rj_code === rj) {
    payload.dlsite_metadata = rd.editPreview;
    if (rd.editPreview.rating_value != null && rd.editPreview.rating_count != null) {
      payload.dlsite_score = rd.editPreview.rating_value;
      payload.dlsite_rating_count = rd.editPreview.rating_count;
      payload.dl_count = rd.editPreview.dl_count;
      payload.wishlist_count = rd.editPreview.wishlist_count;
      payload.review_count = rd.editPreview.review_count;
      payload.on_sale = rd.editPreview.on_sale;
      payload.rate_detail = rd.editPreview.rate_detail;
    }
  }
  try {
    const res = await rdApi(id ? `/api/games/${encodeURIComponent(id)}` : '/api/games', {
      method: id ? 'PUT' : 'POST',
      body: payload,
    });
    const coverFile = form.elements.cover_file?.files?.[0];
    if (!id && coverFile && coverFile.size > 0) {
      await uploadGameCoverFile(res.game.id, coverFile);
    }
    rd.editPreview = null;
    await loadRedesignArchive();
    location.hash = rdGameHref(res.game.id).slice(1);
    notice(id ? 'Record saved' : 'Game added to archive');
  } catch (err) { notice(err.message, true); }
}

function handleRedesignChange(event) {
  const el = event.target;
  if (el.matches('select') && el.form && (
    el.form.hasAttribute('data-ranking-form') ||
    el.form.hasAttribute('data-single-tag-form') ||
    el.form.hasAttribute('data-dev-filter-form') ||
    el.form.hasAttribute('data-tags-filter-form') ||
    el.form.hasAttribute('data-reviews-filter-form') ||
    (el.form.hasAttribute('data-search-filter-form') && el.name === 'sort')
  )) {
    el.form.requestSubmit();
    return;
  }

  if (el.hasAttribute('data-cover-upload')) {
    const file = el.files?.[0];
    if (file) {
      uploadGameCoverFile(el.dataset.coverUpload, file).catch(err => notice(err.message, true));
      el.value = '';
    }
  }
}

function handleRedesignInput(event) {
  const el = event.target;
  if (el.hasAttribute('data-picker-search')) {
    const body = rd$('editorBody');
    const list = body?.querySelector('[data-picker-list]');
    if (list && typeof body._renderPicker === 'function') {
      list.innerHTML = body._renderPicker(el.value);
    }
  }
}

function handleRedesignPaste(event) {
  if (rd.readonly) return;
  if (/input|textarea/i.test(document.activeElement?.tagName || '')) return;
  const route = parseRoute();
  if (route.page !== 'game' || !route.subId) return;
  const items = event.clipboardData?.items;
  if (!items) return;
  for (const item of items) {
    if (item.type.startsWith('image/')) {
      const file = item.getAsFile();
      if (file) {
        event.preventDefault();
        uploadGameCoverFile(route.subId, file).catch(err => notice(err.message, true));
        break;
      }
    }
  }
}

function handleRedesignDragOver(event) {
  if (rd.readonly) return;
  const zone = event.target.closest?.('[data-game-dropzone]');
  if (!zone) return;
  if ([...(event.dataTransfer?.types || [])].includes('Files')) {
    event.preventDefault();
  }
}

function handleRedesignDragLeave() {}

function handleRedesignDrop(event) {
  if (rd.readonly) return;
  const zone = event.target.closest?.('[data-game-dropzone]');
  if (!zone) return;
  const file = event.dataTransfer?.files?.[0];
  if (file && file.type.startsWith('image/')) {
    event.preventDefault();
    uploadGameCoverFile(zone.dataset.gameDropzone, file).catch(err => notice(err.message, true));
  }
}
