/**
 * Daily Lexicon · 主应用控制器（一屏闭环精学 + 离线双击 + PWA 全兼容版）
 */

import {
  deleteCustomBook,
  getCustomBookWords,
  getEnrichedWord,
  listCustomBooksMeta,
  saveCustomBook,
} from './db.js';
import { enrichWordOnline, mergeEnriched, parseVocabularyText } from './importer.js';
import { renderCheckinPoster } from './poster.js';
import { generateQuizQuestions } from './quiz.js';
import { getTodayQuote } from './quotes.js';
import { speakText, stopSpeaking } from './speech.js';
import {
  buildDailyWordList,
  generateDailyMarkdown,
  getDisplayDate,
  getGlobalStats,
  getRecent14Days,
  getReviewPoolWords,
  getStreakDays,
  getTodayKey,
  loadState,
  recordQuizResult,
  saveState,
  setWordNote,
  setWordStatus,
  toggleWordStar,
} from './storage.js';

const REVIEW_BOOK_ID = '__review_pool__';

const app = {
  state: loadState(),
  builtinCatalog: [],
  customBooksMeta: [],
  bookWordsCache: new Map(),
  currentBookWords: [],
  dailyWords: [],
  currentIndex: 0,
  currentView: 'study',
  cardRevealed: false,
  meaningExpanded: false,
  preferredExtTab: 'memory', // 记住用户偏好的拓展选项卡
  activeExtTab: 'memory',
  focusMode: false,
  listFilter: 'all',
  listSearch: '',
  listMask: false,
  todayQuote: getTodayQuote(),
  // 测验状态
  quizMode: 'mixed',
  quizQuestions: [],
  quizIndex: 0,
  quizCorrect: 0,
  quizWrongWords: [],
  quizAnswered: false,
  // 磨耳朵随身听状态
  walkmanActive: false,
  walkmanPaused: false,
  walkmanRunId: 0,
  deferredInstallPrompt: null,
  pendingImport: null,
  lastPosterUrl: '',
};

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];

let toastTimer = null;
function showToast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.hidden = true;
  }, 2300);
}

function escapeHtml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function highlightWordInSentence(sentence, word) {
  const safeSentence = escapeHtml(sentence);
  const w = String(word || '').trim();
  if (!w) return safeSentence;
  const esc = w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const stem = w.length > 4 ? w.slice(0, -1).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') : esc;
  const re = new RegExp(`\\b(${esc}(?:s|es|ed|ing|d)?|${stem}(?:ies|ied|ing|ed|s))\\b`, 'gi');
  return safeSentence.replace(re, '<mark class="word-hl">$1</mark>');
}

function speakWithUserPrefs(text, accentOverride = null) {
  return speakText(text, {
    accent: accentOverride || app.state.accent,
    rate: app.state.rate,
    offlineOnly: Boolean(app.state.offlineSpeechOnly),
  });
}

function hidePopoverSafe(id) {
  const el = document.getElementById(id);
  if (el && typeof el.hidePopover === 'function') {
    try {
      el.hidePopover();
    } catch (_) {}
  }
}

/* ==========================================================================
   颜色主题管理（遵循 Modern Web Guidance）
   ========================================================================== */
const schemeMedia = window.matchMedia('(prefers-color-scheme: dark)');

function getMetaSchemeEl() {
  return document.querySelector('meta[name="color-scheme"]');
}
function getStoredScheme() {
  try {
    const v = localStorage.getItem('color-scheme');
    return v === 'light' || v === 'dark' ? v : null;
  } catch (_) {
    return null;
  }
}
function getRenderedScheme() {
  return getStoredScheme() || (schemeMedia.matches ? 'dark' : 'light');
}
function applySchemeToDom(stored) {
  const meta = getMetaSchemeEl();
  if (meta) meta.content = stored || 'light dark';
  syncSchemeSettingsUI();
}
function toggleTwoStateTheme() {
  const rendered = getRenderedScheme();
  const target = rendered === 'dark' ? 'light' : 'dark';
  const systemPref = schemeMedia.matches ? 'dark' : 'light';
  try {
    if (target === systemPref) {
      localStorage.removeItem('color-scheme');
      applySchemeToDom(null);
      showToast('已恢复跟随系统外观');
    } else {
      localStorage.setItem('color-scheme', target);
      applySchemeToDom(target);
      showToast(target === 'dark' ? '已切换至静谧深色主题' : '已切换至暖纸浅色主题');
    }
  } catch (_) {
    applySchemeToDom(target);
  }
}
function setThreeStateTheme(value) {
  try {
    if (value === 'system') {
      localStorage.removeItem('color-scheme');
      applySchemeToDom(null);
    } else if (value === 'light' || value === 'dark') {
      localStorage.setItem('color-scheme', value);
      applySchemeToDom(value);
    }
  } catch (_) {
    applySchemeToDom(value === 'system' ? null : value);
  }
}
function syncSchemeSettingsUI() {
  const stored = getStoredScheme();
  const currentVal = stored || 'system';
  for (const radio of $$('input[name="colorScheme"]')) {
    radio.checked = radio.value === currentVal;
  }
  const sysLabel = $('#scheme-system-label');
  if (sysLabel) {
    sysLabel.textContent = `跟随系统（当前${schemeMedia.matches ? '深色' : '浅色'}）`;
  }
}

/* ==========================================================================
   Dialog Light-Dismiss 回退 + 原生 Popover 锚定 + 顶部高度实时同步
   ========================================================================== */
function installDialogLightDismissFallback() {
  if (!('closedBy' in HTMLDialogElement.prototype)) {
    const outside = (e, dialog) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    for (const dialog of $$('dialog[closedby="any"]')) {
      let pressedOutside = false;
      dialog.addEventListener('pointerdown', (e) => {
        pressedOutside = outside(e, dialog);
      });
      dialog.addEventListener('pointerup', (e) => {
        if (pressedOutside && outside(e, dialog)) dialog.close();
      });
    }
  }
  for (const dialog of $$('dialog')) {
    dialog.addEventListener('close', () => {
      dialog.returnValue = '';
    });
  }
}

function bindPopoverPositioning(triggerId, popoverId, alignRight = false) {
  const trigger = document.getElementById(triggerId);
  const pop = document.getElementById(popoverId);
  if (!trigger || !pop) return;

  const position = () => {
    const tr = trigger.getBoundingClientRect();
    const vw = window.innerWidth;
    const popW = pop.offsetWidth || 225;
    let left = alignRight ? tr.right - popW : tr.left;
    left = Math.max(10, Math.min(left, vw - popW - 10));
    const top = Math.min(tr.bottom + 6, window.innerHeight - 80);
    pop.style.left = `${Math.round(left)}px`;
    pop.style.top = `${Math.round(top)}px`;
  };

  pop.addEventListener('toggle', (e) => {
    if (e.newState === 'open') position();
  });
}

function syncChromeHeightVar() {
  const header = document.querySelector('.chrome-header');
  const walkman = $('#walkman-bar');
  const h = (header?.offsetHeight || 96) + (walkman && !walkman.hidden ? walkman.offsetHeight : 0);
  document.documentElement.style.setProperty('--chrome-h', `${h}px`);
}

/* ==========================================================================
   专注模式（仅切布局状态，退出时完整保留当前词、进度与笔记）
   ========================================================================== */
function applyFontScale(scale) {
  const valid = scale === 'lg' || scale === 'xl' ? scale : 'md';
  document.documentElement.dataset.fontScale = valid;
  for (const r of $$('input[name="fontScale"]')) {
    r.checked = r.value === valid;
  }
  syncChromeHeightVar();
}

function setFocusMode(enabled) {
  app.focusMode = Boolean(enabled);
  document.body.dataset.focus = app.focusMode ? 'true' : 'false';
  const btn = $('#btn-focus-mode');
  if (btn) {
    btn.classList.toggle('is-active', app.focusMode);
    btn.setAttribute('aria-pressed', String(app.focusMode));
    const lbl = btn.querySelector('.focus-toggle-label');
    if (lbl) lbl.textContent = app.focusMode ? '退出专注' : '专注';
  }
}

/* ==========================================================================
   离线状态徽章 & PWA
   ========================================================================== */
function updateRuntimeBadge() {
  const badge = $('#runtime-mode-badge');
  if (!badge) return;
  const isFile = window.location.protocol === 'file:';
  if (isFile) {
    badge.textContent = '本地离线';
    badge.classList.remove('is-offline');
  } else if (!navigator.onLine) {
    badge.textContent = '离线模式';
    badge.classList.add('is-offline');
  } else {
    badge.textContent = '离线可用';
    badge.classList.remove('is-offline');
  }
}

function registerPWA() {
  window.addEventListener('online', updateRuntimeBadge);
  window.addEventListener('offline', updateRuntimeBadge);
  updateRuntimeBadge();

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    app.deferredInstallPrompt = e;
    const btn = $('#btn-pwa-install');
    if (btn) btn.hidden = false;
  });

  if (window.location.protocol === 'file:') {
    const status = $('#pwa-cache-status');
    if (status) status.textContent = '当前已是本地真离线双击版，全部 5 大词库就在本地文件夹中，断网随时可用。';
    const btn = $('#btn-cache-all-offline');
    if (btn) btn.hidden = true;
    return;
  }

  if ('serviceWorker' in navigator && (window.location.protocol === 'https:' || window.location.hostname === '127.0.0.1' || window.location.hostname === 'localhost')) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}

async function cacheAllBooksOffline() {
  const btn = $('#btn-cache-all-offline');
  const status = $('#pwa-cache-status');
  btn.disabled = true;
  btn.textContent = '正在下载缓存全部词库...';
  try {
    let done = 0;
    for (const book of app.builtinCatalog) {
      await fetch(book.file);
      done++;
      status.textContent = `已缓存 ${done} / ${app.builtinCatalog.length} 本词库（${book.name}）...`;
    }
    status.textContent = '全部 5 大词库（20,742 词）已离线缓存至本设备，断网飞行模式均可畅学。';
    showToast('全部词库离线缓存完成！');
  } catch (_) {
    status.textContent = '离线缓存过程中网络中断，请稍后重试。';
    showToast('缓存失败，请检查网络连接');
  } finally {
    btn.disabled = false;
    btn.textContent = '一键离线缓存全部 5 大词库';
  }
}

/* ==========================================================================
   双协议词库动态加载器
   ========================================================================== */
function loadBookScript(fileUrl, bookId) {
  return new Promise((resolve, reject) => {
    const store = window.__DAILY_LEXICON_BOOKS__ || {};
    if (Array.isArray(store[bookId])) {
      resolve(store[bookId]);
      return;
    }
    const script = document.createElement('script');
    script.src = fileUrl;
    script.async = true;
    script.onload = () => {
      const loaded = window.__DAILY_LEXICON_BOOKS__?.[bookId];
      if (Array.isArray(loaded)) resolve(loaded);
      else reject(new Error(`词库脚本已加载但未找到数据：${bookId}`));
    };
    script.onerror = () => reject(new Error(`无法加载词库文件：${fileUrl}`));
    document.head.appendChild(script);
  });
}

function getBookMetaById(bookId) {
  if (bookId === REVIEW_BOOK_ID) {
    const pool = getReviewPoolWords(app.state);
    return {
      id: REVIEW_BOOK_ID,
      name: '我的生词本与复习池',
      subtitle: '收藏星标 · 模糊词 · 不认识词集中强化',
      level: '个人精选',
      tag: '生词强化',
      accent: '#C85A32',
      count: pool.length,
      isVirtual: true,
    };
  }
  return (
    app.builtinCatalog.find((b) => b.id === bookId) ||
    app.customBooksMeta.find((b) => b.id === bookId) ||
    app.builtinCatalog[0]
  );
}

async function loadCatalog() {
  if (Array.isArray(window.__DAILY_LEXICON_CATALOG__) && window.__DAILY_LEXICON_CATALOG__.length) {
    app.builtinCatalog = window.__DAILY_LEXICON_CATALOG__;
  } else {
    const resp = await fetch('data/catalog.json');
    if (!resp.ok) throw new Error('无法读取词库目录');
    app.builtinCatalog = await resp.json();
  }
  try {
    app.customBooksMeta = await listCustomBooksMeta();
  } catch (_) {
    app.customBooksMeta = [];
  }
}

async function loadBookWords(bookId) {
  if (bookId === REVIEW_BOOK_ID) return getReviewPoolWords(app.state);
  if (app.bookWordsCache.has(bookId)) return app.bookWordsCache.get(bookId);

  const builtin = app.builtinCatalog.find((b) => b.id === bookId);
  if (builtin) {
    const words = await loadBookScript(builtin.file, builtin.id);
    app.bookWordsCache.set(bookId, words);
    return words;
  }
  const customWords = await getCustomBookWords(bookId);
  app.bookWordsCache.set(bookId, customWords);
  return customWords;
}

async function selectBook(bookId, { forceNewBatch = false } = {}) {
  stopWalkman();
  const loading = $('#loading-panel');
  const loadingText = $('#loading-text');
  const meta = getBookMetaById(bookId) || app.builtinCatalog[0];
  if (!meta) return;

  app.state.activeBookId = meta.id;
  saveState(app.state);

  loadingText.textContent = `正在加载「${meta.name}」词库...`;
  loading.hidden = false;
  $('#view-study').hidden = true;
  $('#view-list').hidden = true;
  $('#view-quiz').hidden = true;

  try {
    const allWords = await loadBookWords(meta.id);
    app.currentBookWords = allWords;
    if (meta.id === REVIEW_BOOK_ID) {
      app.dailyWords = allWords.slice(0, Math.max(app.state.dailyGoal, allWords.length));
    } else {
      app.dailyWords = buildDailyWordList(app.state, meta.id, allWords, forceNewBatch);
    }
    app.currentIndex = 0;
    app.cardRevealed = false;
    app.meaningExpanded = false;
    await hydrateCachedEnrichments(app.dailyWords);
  } catch (err) {
    console.error(err);
    showToast(`词库加载失败：${err.message}`);
  } finally {
    loading.hidden = true;
  }

  renderHeaderAndStats();
  switchView(app.currentView, { resetQuiz: true });
}

async function hydrateCachedEnrichments(words) {
  for (let i = 0; i < words.length; i++) {
    try {
      const cached = await getEnrichedWord(words[i].w);
      if (cached) words[i] = mergeEnriched(words[i], cached);
    } catch (_) {}
  }
}

/* ==========================================================================
   顶部极简状态条 & 右栏统计面板渲染
   ========================================================================== */
function renderHeaderAndStats() {
  const meta = getBookMetaById(app.state.activeBookId);
  const dt = getDisplayDate();
  $('#today-date-en').textContent = dt.en;
  $('#today-date-short').textContent = dt.en;
  $('#welcome-date-cn').textContent = dt.cn;
  $('#daily-quote-en').textContent = `${app.todayQuote.en} — ${app.todayQuote.author}`;
  $('#daily-quote-cn').textContent = app.todayQuote.cn;

  if (meta) {
    $('#active-book-name').textContent = meta.name;
    $('#active-book-count').textContent = `${(meta.count ?? app.currentBookWords.length).toLocaleString()} 词`;
    $('#active-book-dot').style.background = meta.accent || 'var(--terra)';
  }

  for (const btn of $$('#goal-pills .pill-btn[data-goal]')) {
    btn.classList.toggle('is-active', Number(btn.dataset.goal) === app.state.dailyGoal);
  }

  const total = app.dailyWords.length;
  let reviewed = 0;
  let mastered = 0;
  let needReview = 0;
  for (const item of app.dailyWords) {
    const st = app.state.progress[item.w.toLowerCase()]?.status;
    if (st && st !== 'new') reviewed++;
    if (st === 'mastered') mastered++;
    if (st === 'hard' || st === 'fuzzy') needReview++;
  }
  const starCount = Object.values(app.state.progress).filter((p) => p?.starred).length;

  $('#today-progress-label').innerHTML = `今日 <strong>${reviewed} / ${total}</strong> 词`;
  const bar = $('#today-progress-bar');
  bar.max = Math.max(1, total);
  bar.value = reviewed;
  bar.textContent = `${total ? Math.round((reviewed / total) * 100) : 0}%`;

  const streak = getStreakDays(app.state);
  $('#streak-count').textContent = `${streak} 天`;

  // 右侧 25% 统计栏
  $('#stat-today-mastered').textContent = mastered;
  $('#stat-today-review').textContent = needReview;
  $('#stat-star-count').textContent = starCount;

  const stats = getGlobalStats(app.state, app.currentBookWords);
  $('#book-total-progress').textContent = `${stats.bookMastered} / ${stats.bookTotal}`;
  const mPct = stats.bookTotal ? (stats.bookMastered / stats.bookTotal) * 100 : 0;
  const lPct = stats.bookTotal ? (stats.bookLearning / stats.bookTotal) * 100 : 0;
  $('#mb-mastered').style.width = `${mPct.toFixed(2)}%`;
  $('#mb-learning').style.width = `${lPct.toFixed(2)}%`;
  $('#mastery-legend').innerHTML = `
    <span><i class="dot-ok"></i>已掌握 ${stats.bookMastered}</span>
    <span><i class="dot-warn"></i>巩固中 ${stats.bookLearning}</span>
    <span><i class="dot-new"></i>未学 ${stats.bookNew}</span>`;

  renderHeatmap();
}

function renderHeatmap() {
  const days = getRecent14Days(app.state);
  $('#heatmap-grid').innerHTML = days
    .map(
      (d) =>
        `<div class="heat-cell lv-${d.level}${d.isToday ? ' is-today' : ''}" title="${d.key}：学习 ${d.count} 词${d.quizDone ? ' · 已完成测验' : ''}">${d.label.split('/')[1]}</div>`
    )
    .join('');
}

/* ==========================================================================
   磨耳朵随身听
   ========================================================================== */
function waitMs(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function runWalkmanLoop(runId) {
  while (app.walkmanActive && app.walkmanRunId === runId && app.dailyWords.length) {
    if (app.walkmanPaused) {
      await waitMs(250);
      continue;
    }
    const entry = app.dailyWords[app.currentIndex];
    if (!entry) break;
    $('#walkman-current-word').textContent = `${String(app.currentIndex + 1).padStart(2, '0')}. ${entry.w}`;
    $('#walkman-status-text').textContent = entry.tr?.[0]?.cn || '正在朗读单词...';
    if (app.currentView === 'study') renderStudyView({ resetScroll: true });

    await speakWithUserPrefs(entry.w);
    if (!app.walkmanActive || app.walkmanRunId !== runId) break;
    await waitMs(650);
    if (!app.walkmanActive || app.walkmanRunId !== runId) break;
    while (app.walkmanPaused && app.walkmanActive && app.walkmanRunId === runId) await waitMs(220);

    await speakWithUserPrefs(entry.w);
    if (!app.walkmanActive || app.walkmanRunId !== runId) break;

    if ($('#chk-walkman-example')?.checked && entry.ex?.[0]?.[0]) {
      await waitMs(500);
      if (!app.walkmanActive || app.walkmanRunId !== runId) break;
      while (app.walkmanPaused && app.walkmanActive && app.walkmanRunId === runId) await waitMs(220);
      $('#walkman-status-text').textContent = `例句：${entry.ex[0][0]}`;
      await speakWithUserPrefs(entry.ex[0][0]);
    }

    if (!app.walkmanActive || app.walkmanRunId !== runId) break;
    await waitMs(1050);
    if (!app.walkmanActive || app.walkmanRunId !== runId) break;
    while (app.walkmanPaused && app.walkmanActive && app.walkmanRunId === runId) await waitMs(220);

    if (app.currentIndex + 1 < app.dailyWords.length) {
      app.currentIndex++;
      app.cardRevealed = false;
      app.meaningExpanded = false;
    } else if ($('#chk-walkman-loop')?.checked) {
      app.currentIndex = 0;
      app.cardRevealed = false;
      app.meaningExpanded = false;
    } else {
      stopWalkman();
      showToast('本轮磨耳朵连播已完成');
      break;
    }
  }
}

function startWalkman() {
  if (!app.dailyWords.length) {
    showToast('当前词单为空');
    return;
  }
  app.walkmanActive = true;
  app.walkmanPaused = false;
  app.walkmanRunId++;
  const bar = $('#walkman-bar');
  bar.hidden = false;
  bar.classList.remove('is-paused');
  $('#btn-walkman-pause').textContent = '暂停';
  $('#btn-walkman-toggle').classList.add('is-active-toggle');
  syncChromeHeightVar();
  runWalkmanLoop(app.walkmanRunId);
}

function stopWalkman() {
  if (!app.walkmanActive) return;
  app.walkmanActive = false;
  app.walkmanPaused = false;
  app.walkmanRunId++;
  stopSpeaking();
  $('#walkman-bar').hidden = true;
  $('#btn-walkman-toggle').classList.remove('is-active-toggle');
  syncChromeHeightVar();
}

/* ==========================================================================
   视图 1：一屏闭环精学词卡 + 拓展选项卡（只更新详情区，固定反馈栏零跳动）
   ========================================================================== */
function getAvailableExtTabs(entry) {
  const wordKey = entry.w.toLowerCase();
  const hasNote = Boolean(app.state.notes?.[wordKey]?.trim());
  const tabs = [];
  if (entry.rem) tabs.push({ key: 'memory', label: '助记' });
  if (entry.ph?.length) tabs.push({ key: 'phrases', label: `搭配 (${entry.ph.length})` });
  if (entry.ex && entry.ex.length > 1) tabs.push({ key: 'examples', label: `更多例句 (${entry.ex.length - 1})` });
  if (entry.rel?.length || entry.syn?.length) tabs.push({ key: 'relations', label: '词族与近义' });
  if (entry.q) tabs.push({ key: 'exam', label: '真题', dot: 'terra' });
  tabs.push({ key: 'note', label: '笔记', dot: hasNote ? 'ok' : '' });
  return tabs;
}

function buildExtPanelHtml(entry, tabKey) {
  const wordKey = entry.w.toLowerCase();
  if (tabKey === 'memory' && entry.rem) {
    return `<div class="memory-callout">${escapeHtml(entry.rem)}</div>`;
  }

  if (tabKey === 'phrases' && entry.ph?.length) {
    return `<div class="phrase-grid">
      ${entry.ph
        .map(
          ([en, cn]) => `
        <button type="button" class="phrase-chip" data-speak="${escapeHtml(en)}">
          <span class="phrase-en">${escapeHtml(en)}</span>
          ${cn ? `<span class="phrase-cn">${escapeHtml(cn)}</span>` : ''}
        </button>`
        )
        .join('')}
    </div>`;
  }

  if (tabKey === 'examples' && entry.ex?.length > 1) {
    return `<div class="example-list">
      ${entry.ex
        .slice(1)
        .map(
          ([en, cn]) => `
        <div class="example-item">
          <div class="example-body">
            <div class="example-en">${highlightWordInSentence(en, entry.w)}</div>
            ${cn ? `<div class="example-cn${app.state.hideExampleCn ? ' is-blurred' : ''}" data-toggle-blur>${escapeHtml(cn)}</div>` : ''}
          </div>
          <button type="button" class="speak-mini-btn" data-speak="${escapeHtml(en)}" title="朗读例句" aria-label="朗读例句">
            <svg class="icon-xs" viewBox="0 0 16 16" fill="none"><path d="M2.5 6v4h2.8l3.5 3V3L5.3 6H2.5zM11.4 5.2a3.8 3.8 0 010 5.6" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>
          </button>
        </div>`
        )
        .join('')}
    </div>`;
  }

  if (tabKey === 'relations' && (entry.rel?.length || entry.syn?.length)) {
    return `<div class="card-two-col">
      ${
        entry.rel?.length
          ? `<div class="sub-card">
              <div class="section-label"><span>同根词</span><span>点击查词</span></div>
              <ul class="rel-list">
                ${entry.rel
                  .map(
                    ([pos, rw, rcn]) => `
                  <li class="rel-item">
                    <span class="rel-pos">${escapeHtml(pos)}</span>
                    <button type="button" class="rel-word-btn" data-lookup-word="${escapeHtml(rw)}">${escapeHtml(rw)}</button>
                    <span class="rel-cn">${escapeHtml(rcn)}</span>
                  </li>`
                  )
                  .join('')}
              </ul>
            </div>`
          : ''
      }
      ${
        entry.syn?.length
          ? `<div class="sub-card">
              <div class="section-label"><span>近义词</span><span>点击查词</span></div>
              ${entry.syn
                .map(
                  ([pos, cn, ws]) => `
                <div class="syn-group">
                  <div class="syn-meaning">${pos ? `<em>${escapeHtml(pos)}</em> ` : ''}${escapeHtml(cn)}</div>
                  <div class="syn-pills">
                    ${ws.map((sw) => `<button type="button" class="syn-pill" data-lookup-word="${escapeHtml(sw)}">${escapeHtml(sw)}</button>`).join('')}
                  </div>
                </div>`
                )
                .join('')}
            </div>`
          : ''
      }
    </div>`;
  }

  if (tabKey === 'exam' && entry.q) {
    return `<div class="mini-exam-box">
      <p class="mini-exam-q">${escapeHtml(entry.q.s)}</p>
      <div class="mini-exam-choices">
        ${entry.q.c
          .map(
            (choice, i) => `
          <button type="button" class="mini-choice-btn" data-mini-choice="${i}">
            <strong>${String.fromCharCode(65 + i)}.</strong> ${escapeHtml(choice)}
          </button>`
          )
          .join('')}
      </div>
      <div class="mini-exam-explain" id="mini-exam-explain" hidden>${escapeHtml(entry.q.e || '')}</div>
    </div>`;
  }

  // 默认笔记面板
  const userNote = app.state.notes?.[wordKey] || '';
  return `<div class="note-panel-wrap">
    <div class="section-label"><span>我的记忆笔记</span><span id="note-save-state">${userNote ? '已自动保存' : '自动保存至本地'}</span></div>
    <textarea id="word-personal-note" class="note-textarea" placeholder="写下你的谐音联想、易混提醒或阅读摘录...">${escapeHtml(userNote)}</textarea>
  </div>`;
}

function bindExtPanelEvents(panelEl, entry) {
  panelEl.querySelectorAll('[data-speak]').forEach((btn) => {
    btn.addEventListener('click', () => speakWithUserPrefs(btn.dataset.speak));
  });
  panelEl.querySelectorAll('[data-lookup-word]').forEach((btn) => {
    btn.addEventListener('click', () => {
      speakWithUserPrefs(btn.dataset.lookupWord);
      openLookupDialog(btn.dataset.lookupWord);
    });
  });
  panelEl.querySelectorAll('[data-toggle-blur]').forEach((el) => {
    el.addEventListener('click', () => el.classList.toggle('is-blurred'));
  });

  if (entry.q) {
    const btns = panelEl.querySelectorAll('[data-mini-choice]');
    btns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const picked = Number(btn.dataset.miniChoice);
        btns.forEach((b, i) => {
          b.disabled = true;
          if (i === entry.q.a) b.classList.add('is-correct');
          else if (i === picked) b.classList.add('is-wrong');
        });
        const exp = panelEl.querySelector('#mini-exam-explain');
        if (exp) exp.hidden = false;
      });
    });
  }

  const noteArea = panelEl.querySelector('#word-personal-note');
  if (noteArea) {
    let saveTimer = null;
    noteArea.addEventListener('input', () => {
      const st = panelEl.querySelector('#note-save-state');
      if (st) st.textContent = '保存中...';
      clearTimeout(saveTimer);
      saveTimer = setTimeout(() => {
        setWordNote(app.state, entry.w, noteArea.value);
        if (st) st.textContent = noteArea.value.trim() ? '已自动保存至本地' : '笔记已清空';
      }, 280);
    });
  }
}

function renderStudyView({ resetScroll = false } = {}) {
  const total = app.dailyWords.length;
  const cardBody = $('#word-card-body');
  const scrollBox = $('#word-card-scroll');

  for (const btn of $$('[data-accent]')) {
    btn.classList.toggle('is-active', btn.dataset.accent === app.state.accent);
  }
  for (const btn of $$('[data-rate]')) {
    btn.classList.toggle('is-active', Number(btn.dataset.rate) === Number(app.state.rate));
  }
  $('#chk-mask-meaning').checked = Boolean(app.state.maskMeaning);
  $('#chk-typing-practice').checked = Boolean(app.state.showTypingPractice);

  if (!total) {
    $('#card-index-label').textContent = '00 / 00';
    cardBody.innerHTML = `
      <div class="empty-state">
        <p>${app.state.activeBookId === REVIEW_BOOK_ID ? '生词本和复习池目前空空如也！学习时标记「不认识」「模糊」或点星标收藏的词会自动出现在这里。' : '当前词库暂无词条，请切换词库或导入新词表。'}</p>
        <button type="button" class="primary-btn" id="btn-empty-open-books">打开词库中心</button>
      </div>`;
    $('#btn-empty-open-books')?.addEventListener('click', () => openBooksDialog('catalog'));
    $('#daily-rail').innerHTML = '';
    return;
  }

  if (app.currentIndex >= total) app.currentIndex = total - 1;
  if (app.currentIndex < 0) app.currentIndex = 0;

  const entry = app.dailyWords[app.currentIndex];
  const wordKey = entry.w.toLowerCase();
  const prog = app.state.progress[wordKey] || { status: 'new', starred: false };

  $('#card-index-label').textContent = `${String(app.currentIndex + 1).padStart(2, '0')} / ${String(total).padStart(2, '0')}`;

  for (const btn of $$('.mastery-btn')) {
    btn.classList.toggle('is-selected', btn.dataset.status === prog.status);
  }

  const statusLabel =
    prog.status === 'mastered'
      ? { cls: 'is-mastered', text: '已掌握' }
      : prog.status === 'fuzzy'
      ? { cls: 'is-fuzzy', text: '有点模糊' }
      : prog.status === 'hard'
      ? { cls: 'is-hard', text: '待复习' }
      : { cls: '', text: '新词' };

  const masked = Boolean(app.state.maskMeaning) && !app.cardRevealed;

  // 核心中文释义：默认精简展示前 2 条中文义，如有英英释义或超过 2 条义项则提供一键展开
  const allTr = entry.tr || [];
  const hasExpandableMeaning = allTr.length > 2 || allTr.some((t) => Boolean(t.en));
  const visibleTr = app.meaningExpanded ? allTr : allTr.slice(0, 2);

  const meaningsHtml = visibleTr
    .map(
      (t) => `
      <li class="meaning-item">
        ${t.p ? `<span class="pos-badge">${escapeHtml(t.p)}</span>` : ''}
        <div class="meaning-text-wrap">
          ${t.cn ? `<span class="meaning-cn">${escapeHtml(t.cn)}</span>` : ''}
          ${app.meaningExpanded && t.en ? `<span class="meaning-en">${escapeHtml(t.en)}</span>` : !t.cn && t.en ? `<span class="meaning-en">${escapeHtml(t.en)}</span>` : ''}
        </div>
      </li>`
    )
    .join('');

  // 首条典型双语例句常驻首屏
  const firstEx = entry.ex?.[0];
  const leadExampleHtml = firstEx
    ? `<section>
        <div class="section-label"><span>典型例句</span><span>${app.state.hideExampleCn ? '点击译文展开' : ''}</span></div>
        <div class="lead-example-card">
          <div class="example-body">
            <div class="example-en">${highlightWordInSentence(firstEx[0], entry.w)}</div>
            ${firstEx[1] ? `<div class="example-cn${app.state.hideExampleCn ? ' is-blurred' : ''}" data-toggle-blur>${escapeHtml(firstEx[1])}</div>` : ''}
          </div>
          <button type="button" class="speak-mini-btn" data-speak="${escapeHtml(firstEx[0])}" title="朗读此例句" aria-label="朗读例句">
            <svg class="icon-xs" viewBox="0 0 16 16" fill="none"><path d="M2.5 6v4h2.8l3.5 3V3L5.3 6H2.5zM11.4 5.2a3.8 3.8 0 010 5.6" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>
          </button>
        </div>
      </section>`
    : '';

  // 随手拼写练手区
  const typingHtml = app.state.showTypingPractice
    ? `<section class="typing-practice-box">
        <div class="section-label" style="margin:0;"><span>拼写练手</span><span class="typing-status" id="typing-status">敲击键盘练习拼写</span></div>
        <div class="typing-char-track" id="typing-char-track">${[...entry.w]
          .map((ch) => `<span class="tp-char">${escapeHtml(ch === ' ' ? '␣' : ch)}</span>`)
          .join('')}</div>
        <input type="text" class="typing-input" id="typing-practice-input" autocomplete="off" spellcheck="false" placeholder="输入 ${escapeHtml(entry.w)} 强化肌肉记忆...">
      </section>`
    : '';

  // 拓展内容选项卡（匹配偏好 tab 或自动落到第一个可用 tab）
  const extTabs = getAvailableExtTabs(entry);
  const matchedTab = extTabs.find((t) => t.key === app.preferredExtTab) || extTabs[0];
  app.activeExtTab = matchedTab ? matchedTab.key : 'note';

  const extTabsHtml = `
    <section class="ext-tabs-section" aria-label="拓展学习资料">
      <div class="ext-tab-bar" role="tablist">
        ${extTabs
          .map(
            (t) => `
          <button type="button" class="ext-tab-btn${t.key === app.activeExtTab ? ' is-active' : ''}" data-ext-tab="${t.key}" role="tab" aria-selected="${t.key === app.activeExtTab}">
            <span>${escapeHtml(t.label)}</span>
            ${t.dot ? `<span class="tab-badge-dot${t.dot === 'ok' ? ' is-ok' : ''}" aria-hidden="true"></span>` : ''}
          </button>`
          )
          .join('')}
      </div>
      <div class="ext-tab-panel" id="ext-tab-panel" role="tabpanel">
        ${buildExtPanelHtml(entry, app.activeExtTab)}
      </div>
    </section>`;

  cardBody.innerHTML = `
    <header class="word-head-section">
      <button type="button" class="mobile-head-arrow" id="btn-mob-prev" aria-label="上一个单词">‹</button>
      <div class="word-head-main">
        <div class="word-headword-row">
          <h1 class="word-headword">${escapeHtml(entry.w)}</h1>
          ${entry.syl && entry.syl !== entry.w ? `<span class="word-syllables" title="音节拆分">${escapeHtml(entry.syl)}</span>` : ''}
        </div>
        <div class="phonetic-row">
          <button type="button" class="phonetic-btn" data-speak-accent="us" title="美式朗读 (R)">
            <span class="phonetic-tag">US</span>
            <span class="phonetic-ipa">${entry.us ? `/${escapeHtml(entry.us)}/` : '发音'}</span>
            <svg class="icon-xs" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M2.5 6v4h2.8l3.5 3V3L5.3 6H2.5zM11.4 5.2a3.8 3.8 0 010 5.6" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>
          </button>
          <button type="button" class="phonetic-btn" data-speak-accent="uk" title="英式朗读">
            <span class="phonetic-tag">UK</span>
            <span class="phonetic-ipa">${entry.uk ? `/${escapeHtml(entry.uk)}/` : '发音'}</span>
            <svg class="icon-xs" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M2.5 6v4h2.8l3.5 3V3L5.3 6H2.5zM11.4 5.2a3.8 3.8 0 010 5.6" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>
          </button>
        </div>
      </div>
      <div class="word-head-right">
        <span class="status-stamp ${statusLabel.cls}">${statusLabel.text}</span>
        <button type="button" class="star-btn${prog.starred ? ' is-starred' : ''}" id="btn-star-word" aria-pressed="${Boolean(prog.starred)}" title="收藏到生词本 (S)">
          <svg class="icon-xs" viewBox="0 0 20 20" fill="none" aria-hidden="true">
            <path d="M10 2.7l2.25 4.56 5.03.73-3.64 3.55.86 5.01L10 14.18l-4.5 2.37.86-5.01L2.72 7.99l5.03-.73L10 2.7z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>
          </svg>
          <span>${prog.starred ? '已收藏' : '收藏'}</span>
        </button>
      </div>
      <button type="button" class="mobile-head-arrow" id="btn-mob-next" aria-label="下一个单词">›</button>
    </header>

    ${typingHtml}

    <section class="meaning-block${masked ? ' is-masked-panel' : ''}" id="meaning-panel">
      <div class="section-label">
        <span>核心释义</span>
        ${
          hasExpandableMeaning
            ? `<button type="button" class="text-link-btn" id="btn-toggle-meaning">${app.meaningExpanded ? '收起完整释义 ▴' : '展开英英 / 完整释义 ▾'}</button>`
            : ''
        }
      </div>
      <div class="maskable-content">
        <ul class="meaning-list">${meaningsHtml}</ul>
      </div>
      ${masked ? `<div class="mask-overlay-hint">点击此处或按 Space 揭晓释义</div>` : ''}
    </section>

    ${leadExampleHtml}
    ${extTabsHtml}
  `;

  if (resetScroll && scrollBox) {
    scrollBox.scrollTop = 0;
  }

  // 卡片核心区事件
  $('#btn-mob-prev')?.addEventListener('click', () => stepWord(-1));
  $('#btn-mob-next')?.addEventListener('click', () => stepWord(1));

  $('#btn-star-word')?.addEventListener('click', () => {
    const starred = toggleWordStar(app.state, entry, app.state.activeBookId);
    renderHeaderAndStats();
    const sbtn = $('#btn-star-word');
    if (sbtn) {
      sbtn.classList.toggle('is-starred', starred);
      sbtn.setAttribute('aria-pressed', String(starred));
      const sp = sbtn.querySelector('span');
      if (sp) sp.textContent = starred ? '已收藏' : '收藏';
    }
    showToast(starred ? `已将「${entry.w}」加入生词本` : `已将「${entry.w}」移出生词本`);
  });

  $('#btn-toggle-meaning')?.addEventListener('click', (e) => {
    e.stopPropagation();
    app.meaningExpanded = !app.meaningExpanded;
    renderStudyView({ resetScroll: false });
  });

  cardBody.querySelectorAll('[data-speak-accent]').forEach((btn) => {
    btn.addEventListener('click', () => speakWithUserPrefs(entry.w, btn.dataset.speakAccent));
  });
  cardBody.querySelectorAll('.lead-example-card [data-speak]').forEach((btn) => {
    btn.addEventListener('click', () => speakWithUserPrefs(btn.dataset.speak));
  });
  cardBody.querySelectorAll('.lead-example-card [data-toggle-blur]').forEach((el) => {
    el.addEventListener('click', () => el.classList.toggle('is-blurred'));
  });

  if (masked) {
    $('#meaning-panel')?.addEventListener('click', () => {
      app.cardRevealed = true;
      renderStudyView({ resetScroll: false });
    });
  }

  // 随手拼写逐字母校验
  const typeInput = $('#typing-practice-input');
  if (typeInput) {
    const target = entry.w;
    const chars = [...cardBody.querySelectorAll('#typing-char-track .tp-char')];
    const stEl = $('#typing-status');
    typeInput.addEventListener('input', () => {
      const val = typeInput.value;
      let allMatch = true;
      chars.forEach((span, i) => {
        span.classList.remove('is-ok', 'is-err');
        if (i < val.length) {
          if (val[i].toLowerCase() === target[i].toLowerCase()) span.classList.add('is-ok');
          else {
            span.classList.add('is-err');
            allMatch = false;
          }
        }
      });
      if (val.length === target.length && allMatch) {
        stEl.textContent = '✓ 拼写完全正确！';
        stEl.classList.add('is-done');
        speakWithUserPrefs(target);
      } else {
        stEl.textContent = `已输入 ${val.length} / ${target.length}`;
        stEl.classList.remove('is-done');
      }
    });
  }

  // 拓展选项卡事件（切换时仅更新详情区，整卡不跳动）
  const extPanel = $('#ext-tab-panel');
  if (extPanel) {
    bindExtPanelEvents(extPanel, entry);
    cardBody.querySelectorAll('[data-ext-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.extTab;
        if (key === app.activeExtTab) return;
        app.activeExtTab = key;
        app.preferredExtTab = key;
        cardBody.querySelectorAll('[data-ext-tab]').forEach((b) => {
          const active = b.dataset.extTab === key;
          b.classList.toggle('is-active', active);
          b.setAttribute('aria-selected', String(active));
        });
        extPanel.innerHTML = buildExtPanelHtml(entry, key);
        bindExtPanelEvents(extPanel, entry);
      });
    });
  }

  renderDailyRail();

  if (app.state.autoSpeak && !app.walkmanActive && resetScroll) {
    speakWithUserPrefs(entry.w);
  }
}

function renderDailyRail() {
  const rail = $('#daily-rail');
  rail.innerHTML = app.dailyWords
    .map((item, idx) => {
      const st = app.state.progress[item.w.toLowerCase()]?.status || 'new';
      const dotCls = st === 'mastered' ? 'is-mastered' : st === 'fuzzy' ? 'is-fuzzy' : st === 'hard' ? 'is-hard' : '';
      return `
        <li>
          <button type="button" class="rail-item-btn${idx === app.currentIndex ? ' is-current' : ''}" data-jump="${idx}">
            <span class="rail-word">${String(idx + 1).padStart(2, '0')}. ${escapeHtml(item.w)}</span>
            <span class="rail-dot ${dotCls}" aria-hidden="true"></span>
          </button>
        </li>`;
    })
    .join('');

  rail.querySelectorAll('[data-jump]').forEach((btn) => {
    btn.addEventListener('click', () => {
      app.currentIndex = Number(btn.dataset.jump);
      app.cardRevealed = false;
      app.meaningExpanded = false;
      renderStudyView({ resetScroll: true });
    });
  });

  rail.querySelector('.is-current')?.scrollIntoView({ block: 'nearest' });
}

/* ==========================================================================
   视图 2：今日词单总览 & 视图 3：巩固测验
   ========================================================================== */
function renderListView() {
  const grid = $('#word-list-grid');
  const q = app.listSearch.trim().toLowerCase();

  const filtered = app.dailyWords
    .map((entry, idx) => ({ entry, idx, prog: app.state.progress[entry.w.toLowerCase()] || { status: 'new', starred: false } }))
    .filter(({ entry, prog }) => {
      if (app.listFilter === 'new' && prog.status !== 'new') return false;
      if (app.listFilter === 'review' && prog.status !== 'hard' && prog.status !== 'fuzzy') return false;
      if (app.listFilter === 'mastered' && prog.status !== 'mastered') return false;
      if (app.listFilter === 'starred' && !prog.starred) return false;
      if (q) {
        const meanStr = (entry.tr || []).map((t) => `${t.cn} ${t.en || ''}`).join(' ').toLowerCase();
        return entry.w.toLowerCase().includes(q) || meanStr.includes(q);
      }
      return true;
    });

  if (!filtered.length) {
    grid.innerHTML = `<div class="empty-state" style="grid-column: 1 / -1;">没有符合当前筛选条件的词汇。</div>`;
    return;
  }

  grid.innerHTML = filtered
    .map(({ entry, idx, prog }) => {
      const meanText = (entry.tr || []).map((t) => `${t.p ? `${t.p} ` : ''}${t.cn || t.en || ''}`).join('；');
      const badge = prog.status === 'mastered' ? '已掌握' : prog.status === 'fuzzy' ? '有点模糊' : prog.status === 'hard' ? '不认识' : '待学';
      return `
        <article class="list-word-card" data-open-word="${idx}" tabindex="0">
          <div class="list-card-top">
            <div>
              <span class="list-card-word">${escapeHtml(entry.w)}</span>
              ${entry.us ? `<span class="list-card-phon"> /${escapeHtml(entry.us)}/</span>` : ''}
            </div>
            <button type="button" class="speak-mini-btn" data-list-speak="${escapeHtml(entry.w)}" title="朗读" aria-label="朗读 ${escapeHtml(entry.w)}">
              <svg class="icon-xs" viewBox="0 0 16 16" fill="none"><path d="M2.5 6v4h2.8l3.5 3V3L5.3 6H2.5zM11.4 5.2a3.8 3.8 0 010 5.6" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>
            </button>
          </div>
          <div class="list-card-mean${app.listMask ? ' is-masked' : ''}">${escapeHtml(meanText)}</div>
          <div class="list-card-foot">
            <span>#${idx + 1} · ${badge}</span>
            <span>${prog.starred ? '★ 已收藏' : '进入精学 →'}</span>
          </div>
        </article>`;
    })
    .join('');

  grid.querySelectorAll('[data-list-speak]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      speakWithUserPrefs(btn.dataset.listSpeak);
    });
  });
  grid.querySelectorAll('[data-open-word]').forEach((card) => {
    const open = () => {
      app.currentIndex = Number(card.dataset.openWord);
      app.cardRevealed = false;
      app.meaningExpanded = false;
      switchView('study');
    };
    card.addEventListener('click', open);
    card.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        open();
      }
    });
  });
}

function startQuiz() {
  if (!app.dailyWords.length) {
    $('#quiz-stage').innerHTML = `<div class="quiz-card"><div class="empty-state">今日词单为空，请先选择词库。</div></div>`;
    return;
  }
  app.quizQuestions = generateQuizQuestions(app.dailyWords, app.currentBookWords, app.quizMode);
  app.quizIndex = 0;
  app.quizCorrect = 0;
  app.quizWrongWords = [];
  app.quizAnswered = false;
  renderQuizQuestion();
}

function renderQuizQuestion() {
  const stage = $('#quiz-stage');
  const total = app.quizQuestions.length;

  if (app.quizIndex >= total) {
    const score = total ? Math.round((app.quizCorrect / total) * 100) : 0;
    recordQuizResult(app.state, score, app.state.activeBookId);
    renderHeaderAndStats();

    const wrongHtml = app.quizWrongWords.length
      ? `<div class="sub-card" style="width:100%; text-align:left;">
          <div class="section-label">本轮错词（已自动加入待复习池）</div>
          <div class="phrase-grid">
            ${app.quizWrongWords
              .map(
                (w) =>
                  `<button type="button" class="phrase-chip" data-speak="${escapeHtml(w.w)}"><span class="phrase-en">${escapeHtml(w.w)}</span><span class="phrase-cn">${escapeHtml(w.tr?.[0]?.cn || '')}</span></button>`
              )
              .join('')}
          </div>
        </div>`
      : `<p style="color:var(--ok); font-weight:600; margin:0;">全部答对！今日词汇已扎实收入囊中。</p>`;

    stage.innerHTML = `
      <div class="quiz-card">
        <div class="quiz-summary">
          <div class="checkin-stamp">✦ 今日学习打卡完成 · ${getTodayKey()}</div>
          <div class="quiz-score-circle">${score}%</div>
          <h2 style="margin:0; font-family:var(--font-serif);">答对 ${app.quizCorrect} / ${total} 题</h2>
          <p class="hint-paragraph" style="margin:0;">“${escapeHtml(app.todayQuote.en)}” — ${escapeHtml(app.todayQuote.cn)}</p>
          ${wrongHtml}
          <div class="dropzone-actions">
            <button type="button" class="primary-btn" id="btn-quiz-poster">生成今日打卡海报</button>
            <button type="button" class="ghost-btn" id="btn-quiz-again">再测一轮</button>
            <button type="button" class="ghost-btn" id="btn-quiz-export">导出 Markdown 笔记</button>
          </div>
        </div>
      </div>`;

    stage.querySelectorAll('[data-speak]').forEach((b) =>
      b.addEventListener('click', () => speakWithUserPrefs(b.dataset.speak))
    );
    $('#btn-quiz-poster')?.addEventListener('click', openPosterDialog);
    $('#btn-quiz-again')?.addEventListener('click', startQuiz);
    $('#btn-quiz-export')?.addEventListener('click', exportTodayMarkdown);
    return;
  }

  const q = app.quizQuestions[app.quizIndex];
  app.quizAnswered = false;

  if (q.type === 'dictation') {
    stage.innerHTML = `
      <div class="quiz-card">
        <div class="quiz-meta-row">
          <span class="quiz-type-badge">${escapeHtml(q.badge)}</span>
          <span>第 ${app.quizIndex + 1} / ${total} 题 · 当前答对 ${app.quizCorrect}</span>
        </div>
        <div style="display:flex; align-items:center; gap:0.7rem; flex-wrap:wrap;">
          <button type="button" class="primary-btn" id="btn-dict-speak">▶ 播放单词发音</button>
          <span class="word-syllables" id="dict-hint" hidden>${escapeHtml(q.hint)}</span>
          <button type="button" class="ghost-btn btn-sm" id="btn-dict-hint">拼写提示</button>
        </div>
        <p class="quiz-subprompt">中文释义：<strong>${escapeHtml(q.prompt)}</strong></p>
        <form class="dictation-form" id="dictation-form">
          <input type="text" class="dictation-input" id="dictation-input" autocomplete="off" spellcheck="false" placeholder="输入听到的英文单词..." autofocus>
          <button type="submit" class="primary-btn" id="btn-dict-submit">提交答案</button>
        </form>
        <div id="quiz-feedback-slot"></div>
      </div>`;

    speakWithUserPrefs(q.entry.w);
    $('#btn-dict-speak')?.addEventListener('click', () => speakWithUserPrefs(q.entry.w));
    $('#btn-dict-hint')?.addEventListener('click', () => {
      $('#dict-hint').hidden = false;
      $('#btn-dict-hint').hidden = true;
    });
    $('#dictation-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      if (app.quizAnswered) {
        app.quizIndex++;
        renderQuizQuestion();
        return;
      }
      const input = $('#dictation-input');
      const val = input.value.trim().toLowerCase();
      const expected = q.answer.trim().toLowerCase();
      const isRight = val === expected;
      handleQuizAnswer(q, isRight, isRight ? `拼写正确！${q.explain}` : `正确拼写应为：${q.answer}（${q.explain}）`);
      input.readOnly = true;
      $('#btn-dict-submit').textContent = app.quizIndex + 1 >= total ? '查看成绩单' : '下一题 (Enter)';
    });
    return;
  }

  stage.innerHTML = `
    <div class="quiz-card">
      <div class="quiz-meta-row">
        <span class="quiz-type-badge">${escapeHtml(q.badge)}</span>
        <span>第 ${app.quizIndex + 1} / ${total} 题 · 当前答对 ${app.quizCorrect}</span>
      </div>
      <div style="display:flex; align-items:center; justify-content:space-between; gap:0.75rem; flex-wrap:wrap;">
        <h2 class="quiz-prompt">${escapeHtml(q.prompt)}</h2>
        ${
          q.type === 'meaning'
            ? `<button type="button" class="phonetic-btn" id="btn-quiz-speak"><span>${q.phonetic ? `/${escapeHtml(q.phonetic)}/` : '朗读'}</span></button>`
            : ''
        }
      </div>
      ${q.subPrompt ? `<p class="quiz-subprompt">${escapeHtml(q.subPrompt)}</p>` : ''}
      <div class="quiz-options">
        ${q.choices
          .map(
            (c, i) => `
          <button type="button" class="quiz-option-btn" data-opt="${i}">
            <span class="quiz-option-key">${String.fromCharCode(65 + i)}</span>
            <span>${escapeHtml(c.text)}</span>
          </button>`
          )
          .join('')}
      </div>
      <div id="quiz-feedback-slot"></div>
    </div>`;

  $('#btn-quiz-speak')?.addEventListener('click', () => speakWithUserPrefs(q.entry.w));
  const optBtns = stage.querySelectorAll('[data-opt]');
  optBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      if (app.quizAnswered) return;
      const idx = Number(btn.dataset.opt);
      const chosen = q.choices[idx];
      optBtns.forEach((b, i) => {
        b.disabled = true;
        if (q.choices[i].isCorrect) b.classList.add('is-correct');
        else if (i === idx) b.classList.add('is-wrong');
      });
      handleQuizAnswer(q, chosen.isCorrect, q.explain);
    });
  });
}

function handleQuizAnswer(q, isCorrect, explainText) {
  app.quizAnswered = true;
  if (isCorrect) {
    app.quizCorrect++;
  } else {
    app.quizWrongWords.push(q.entry);
    setWordStatus(app.state, q.entry, 'hard', app.state.activeBookId);
    renderHeaderAndStats();
  }
  const slot = $('#quiz-feedback-slot');
  const isLast = app.quizIndex + 1 >= app.quizQuestions.length;
  slot.innerHTML = `
    <div class="quiz-feedback ${isCorrect ? 'is-ok' : 'is-err'}">
      <strong>${isCorrect ? '✓ 回答正确' : '✕ 回答有误（已自动加入待复习池）'}</strong>
      <div style="font-size:0.86rem;">${escapeHtml(explainText)}</div>
      <div style="margin-top:0.3rem;">
        <button type="button" class="primary-btn" id="btn-quiz-next">${isLast ? '查看成绩单与打卡印章' : '继续下一题 →'}</button>
      </div>
    </div>`;
  $('#btn-quiz-next')?.addEventListener('click', () => {
    app.quizIndex++;
    renderQuizQuestion();
  });
}

/* ==========================================================================
   全库离线词典秒查弹窗
   ========================================================================== */
function searchLoadedDictionaries(query) {
  const q = String(query || '').trim().toLowerCase();
  const pools = [];
  for (const [bookId, words] of app.bookWordsCache.entries()) {
    const meta = getBookMetaById(bookId);
    pools.push({ bookName: meta?.name || bookId, bookId, words });
  }
  if (!pools.length && app.currentBookWords.length) {
    pools.push({ bookName: getBookMetaById(app.state.activeBookId)?.name || '当前词库', bookId: app.state.activeBookId, words: app.currentBookWords });
  }

  const exact = [];
  const prefix = [];
  const fuzzy = [];
  const seen = new Set();

  for (const pool of pools) {
    for (const item of pool.words) {
      const lw = item.w.toLowerCase();
      if (seen.has(lw)) continue;
      if (!q) {
        seen.add(lw);
        prefix.push({ item, bookName: pool.bookName, bookId: pool.bookId });
        if (prefix.length >= 24) break;
        continue;
      }
      if (lw === q) {
        seen.add(lw);
        exact.push({ item, bookName: pool.bookName, bookId: pool.bookId });
      } else if (lw.startsWith(q)) {
        seen.add(lw);
        prefix.push({ item, bookName: pool.bookName, bookId: pool.bookId });
      } else {
        const cnStr = (item.tr || []).map((t) => t.cn).join(' ').toLowerCase();
        if (lw.includes(q) || cnStr.includes(q)) {
          seen.add(lw);
          fuzzy.push({ item, bookName: pool.bookName, bookId: pool.bookId });
        }
      }
      if (exact.length + prefix.length + fuzzy.length >= 60) break;
    }
  }
  return [...exact, ...prefix, ...fuzzy].slice(0, 35);
}

function renderLookupDetail(hit) {
  const detail = $('#lookup-detail');
  if (!hit) {
    detail.innerHTML = `<div class="empty-state">未在已加载词库中找到精确匹配词条，切换更多词库后可自动扩充检索池。</div>`;
    return;
  }
  const { item, bookName, bookId } = hit;
  const starred = Boolean(app.state.progress[item.w.toLowerCase()]?.starred);

  detail.innerHTML = `
    <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:0.75rem; flex-wrap:wrap;">
      <div>
        <h2 style="margin:0; font-family:var(--font-serif); font-size:1.65rem;">${escapeHtml(item.w)}</h2>
        <div class="phonetic-row" style="margin-top:0.3rem;">
          <button type="button" class="phonetic-btn" data-lk-speak="us"><span class="phonetic-tag">US</span><span class="phonetic-ipa">${item.us ? `/${escapeHtml(item.us)}/` : '发音'}</span></button>
          <button type="button" class="phonetic-btn" data-lk-speak="uk"><span class="phonetic-tag">UK</span><span class="phonetic-ipa">${item.uk ? `/${escapeHtml(item.uk)}/` : '发音'}</span></button>
          <span class="status-stamp">${escapeHtml(bookName)}</span>
        </div>
      </div>
      <button type="button" class="star-btn${starred ? ' is-starred' : ''}" id="btn-lk-star">${starred ? '★ 已收藏' : '☆ 收藏'}</button>
    </div>

    <ul class="meaning-list">
      ${(item.tr || [])
        .map(
          (t) =>
            `<li class="meaning-item">${t.p ? `<span class="pos-badge">${escapeHtml(t.p)}</span>` : ''}<div class="meaning-text-wrap"><span class="meaning-cn">${escapeHtml(t.cn)}</span>${t.en ? `<span class="meaning-en">${escapeHtml(t.en)}</span>` : ''}</div></li>`
        )
        .join('')}
    </ul>

    ${item.rem ? `<div class="memory-callout">${escapeHtml(item.rem)}</div>` : ''}

    ${
      item.ph?.length
        ? `<div><div class="section-label">搭配</div><div class="phrase-grid">${item.ph
            .map(([a, b]) => `<button type="button" class="phrase-chip" data-lk-phrase="${escapeHtml(a)}"><span class="phrase-en">${escapeHtml(a)}</span><span class="phrase-cn">${escapeHtml(b)}</span></button>`)
            .join('')}</div></div>`
        : ''
    }

    ${
      item.ex?.length
        ? `<div><div class="section-label">例句</div><div class="example-list">${item.ex
            .slice(0, 2)
            .map(
              ([en, cn]) =>
                `<div class="example-item"><div class="example-body"><div class="example-en">${highlightWordInSentence(en, item.w)}</div><div class="example-cn">${escapeHtml(cn)}</div></div></div>`
            )
            .join('')}</div></div>`
        : ''
    }
  `;

  detail.querySelectorAll('[data-lk-speak]').forEach((b) =>
    b.addEventListener('click', () => speakWithUserPrefs(item.w, b.dataset.lkSpeak))
  );
  detail.querySelectorAll('[data-lk-phrase]').forEach((b) =>
    b.addEventListener('click', () => speakWithUserPrefs(b.dataset.lkPhrase))
  );
  $('#btn-lk-star')?.addEventListener('click', () => {
    const next = toggleWordStar(app.state, item, bookId);
    renderHeaderAndStats();
    renderLookupDetail(hit);
    showToast(next ? `已将「${item.w}」加入生词本` : `已将「${item.w}」移出生词本`);
  });
}

function updateLookupResults(query) {
  const hits = searchLoadedDictionaries(query);
  const listEl = $('#lookup-results');
  if (!hits.length) {
    listEl.innerHTML = `<div class="empty-state" style="padding:1.5rem 0.75rem;">未找到 “${escapeHtml(query)}”</div>`;
    renderLookupDetail(null);
    return;
  }
  listEl.innerHTML = hits
    .map(
      (h, i) => `
      <button type="button" class="lookup-row-btn${i === 0 ? ' is-active' : ''}" data-lk-idx="${i}">
        <span class="lookup-row-head"><span class="lookup-row-word">${escapeHtml(h.item.w)}</span><span class="lookup-row-book">${escapeHtml(h.bookName)}</span></span>
        <span class="lookup-row-cn">${escapeHtml(h.item.tr?.[0]?.cn || h.item.tr?.[0]?.en || '')}</span>
      </button>`
    )
    .join('');

  renderLookupDetail(hits[0]);
  listEl.querySelectorAll('[data-lk-idx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      listEl.querySelectorAll('.lookup-row-btn').forEach((b) => b.classList.remove('is-active'));
      btn.classList.add('is-active');
      renderLookupDetail(hits[Number(btn.dataset.lkIdx)]);
    });
  });
}

function openLookupDialog(initialQuery = '') {
  const loadedCount = [...app.bookWordsCache.values()].reduce((s, arr) => s + arr.length, 0);
  $('#lookup-scope-desc').textContent = `当前离线检索池已载入 ${loadedCount.toLocaleString()} 个词条（切换更多词库后检索池自动扩大）。`;
  const input = $('#lookup-input');
  input.value = initialQuery;
  updateLookupResults(initialQuery);
  $('#dialog-lookup').showModal();
  setTimeout(() => input.focus(), 40);
}

/* ==========================================================================
   欢迎 / 学习完成页弹窗 + 学习数据仪表盘与打卡海报
   ========================================================================== */
function openWelcomeDialog(completionMessage = '') {
  const noteEl = $('#welcome-completion-note');
  if (completionMessage) {
    noteEl.textContent = completionMessage;
    noteEl.hidden = false;
    $('#dialog-welcome-title').textContent = '今日词单已完成 ✦';
  } else {
    noteEl.hidden = true;
    $('#dialog-welcome-title').textContent = '今日词笺 · 每日一句';
  }
  $('#dialog-welcome').showModal();
}

function openPosterDialog() {
  const meta = getBookMetaById(app.state.activeBookId);
  const stats = getGlobalStats(app.state, app.currentBookWords);
  const streak = getStreakDays(app.state);
  const dt = getDisplayDate();

  let todayReviewed = 0;
  let todayMastered = 0;
  for (const w of app.dailyWords) {
    const st = app.state.progress[w.w.toLowerCase()]?.status;
    if (st && st !== 'new') todayReviewed++;
    if (st === 'mastered') todayMastered++;
  }

  $('#stat-kpi-grid').innerHTML = `
    <div class="kpi-card"><div class="kpi-label">连续打卡天数</div><div class="kpi-val is-terra">${streak} 天</div></div>
    <div class="kpi-card"><div class="kpi-label">累计掌握词汇</div><div class="kpi-val">${stats.totalMastered}</div></div>
    <div class="kpi-card"><div class="kpi-label">今日待复习到期</div><div class="kpi-val">${stats.dueToday}</div></div>
    <div class="kpi-card"><div class="kpi-label">生词本 / 个人笔记</div><div class="kpi-val">${stats.starred} / ${stats.notesCount}</div></div>
    <div class="kpi-card"><div class="kpi-label">累计学习天数</div><div class="kpi-val">${stats.activeDays} 天</div></div>
    <div class="kpi-card"><div class="kpi-label">历史最高测验分</div><div class="kpi-val">${stats.bestQuiz}%</div></div>
  `;

  app.lastPosterUrl = renderCheckinPoster({
    dateEn: dt.en,
    dateCn: dt.cn,
    bookName: meta?.name || '每日英语',
    reviewed: todayReviewed,
    mastered: todayMastered,
    total: app.dailyWords.length,
    streak,
    quote: app.todayQuote,
    sampleWords: app.dailyWords.slice(0, 4),
  });
  $('#poster-preview-img').src = app.lastPosterUrl;
  $('#dialog-poster').showModal();
}

/* ==========================================================================
   视图切换
   ========================================================================== */
function switchView(view, { resetQuiz = false } = {}) {
  if (view !== 'study') stopWalkman();
  else stopSpeaking();

  app.currentView = view;
  for (const tab of $$('.view-tab')) {
    const active = tab.dataset.view === view;
    tab.classList.toggle('is-active', active);
    tab.setAttribute('aria-pressed', String(active));
  }
  for (const mbtn of $$('[data-mob-view]')) {
    mbtn.classList.toggle('is-active', mbtn.dataset.mobView === view);
  }

  $('#view-study').hidden = view !== 'study';
  $('#view-list').hidden = view !== 'list';
  $('#view-quiz').hidden = view !== 'quiz';

  if (view === 'study') renderStudyView({ resetScroll: true });
  if (view === 'list') renderListView();
  if (view === 'quiz') {
    if (resetQuiz || !app.quizQuestions.length) startQuiz();
    else renderQuizQuestion();
  }
}

/* ==========================================================================
   词库选择与导入中心弹窗
   ========================================================================== */
function openBooksDialog(defaultTab = 'catalog') {
  renderBooksCatalog();
  switchDialogTab(defaultTab);
  $('#dialog-books').showModal();
}

function switchDialogTab(tabName) {
  for (const btn of $$('[data-dialog-tab]')) {
    const active = btn.dataset.dialogTab === tabName;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-selected', String(active));
  }
  $('#tab-catalog').hidden = tabName !== 'catalog';
  $('#tab-import').hidden = tabName !== 'import';
}

function renderBooksCatalog() {
  const grid = $('#book-catalog-grid');
  const reviewMeta = getBookMetaById(REVIEW_BOOK_ID);
  const allBooks = [...app.builtinCatalog, ...app.customBooksMeta, reviewMeta];

  grid.innerHTML = allBooks
    .map((b) => {
      const active = b.id === app.state.activeBookId;
      const isCustom = Boolean(b.isCustom);
      const coverHtml = b.cover
        ? `<img src="${escapeHtml(b.cover)}" alt="${escapeHtml(b.name)} 词库封面" loading="lazy">`
        : b.id === REVIEW_BOOK_ID
        ? `<div class="book-card-cover-placeholder"><span>★</span><small>REVIEW POOL</small></div>`
        : `<div class="book-card-cover-placeholder"><span>${escapeHtml((b.name || '词').slice(0, 2))}</span><small>CUSTOM DECK</small></div>`;
      const extraInfo = b.stats
        ? `例句 ${b.stats.examples.toLocaleString()}${b.stats.examQuestions ? ` · 真题 ${b.stats.examQuestions}` : ''}`
        : isCustom
        ? `自定义导入 · ${escapeHtml(b.detectedFormat || '本地词表')}`
        : '随时集中消灭错词生词';

      return `
        <div class="book-card${active ? ' is-active' : ''}" data-pick-book="${escapeHtml(b.id)}" role="button" tabindex="0">
          <div class="book-card-cover">
            ${coverHtml}
            <span class="book-card-tag">${escapeHtml(b.tag || b.level || '词库')}</span>
          </div>
          <div class="book-card-body">
            <div class="book-card-head">
              <h2 class="book-card-title">${escapeHtml(b.name)}</h2>
              ${active ? `<span class="date-badge">学习中</span>` : ''}
            </div>
            <p class="book-card-sub">${escapeHtml(b.subtitle || extraInfo)}</p>
            <div class="book-card-stats">
              <span><strong>${(b.count || 0).toLocaleString()}</strong> 词 · ${escapeHtml(b.level || '')}</span>
              ${isCustom ? `<button type="button" class="book-delete-btn" data-del-book="${escapeHtml(b.id)}">删除</button>` : ''}
            </div>
          </div>
        </div>`;
    })
    .join('');

  grid.querySelectorAll('[data-pick-book]').forEach((card) => {
    const choose = async () => {
      const id = card.dataset.pickBook;
      $('#dialog-books').close();
      await selectBook(id);
      showToast(`已切换至「${getBookMetaById(id)?.name || id}」`);
    };
    card.addEventListener('click', (e) => {
      if (e.target.closest('[data-del-book]')) return;
      choose();
    });
    card.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        choose();
      }
    });
  });

  grid.querySelectorAll('[data-del-book]').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const id = btn.dataset.delBook;
      await deleteCustomBook(id);
      app.bookWordsCache.delete(id);
      app.customBooksMeta = await listCustomBooksMeta();
      if (app.state.activeBookId === id) {
        await selectBook(app.builtinCatalog[0]?.id || 'kaoyan');
      }
      renderBooksCatalog();
      showToast('已删除自定义词库');
    });
  });
}

function previewImportContent(text, filename = '') {
  const { words, detectedFormat } = parseVocabularyText(text, filename);
  const preview = $('#import-preview-box');
  const confirmBtn = $('#btn-confirm-import');
  const hint = $('#import-status-hint');

  if (!words.length) {
    app.pendingImport = null;
    preview.hidden = true;
    confirmBtn.disabled = true;
    hint.textContent = '未识别到有效英文词条，请检查文件或文本格式。';
    return;
  }

  app.pendingImport = { words, detectedFormat };
  confirmBtn.disabled = false;

  const nameInput = $('#import-book-name');
  if (!nameInput.value.trim() && filename) {
    nameInput.value = filename.replace(/\.[^.]+$/, '');
  }

  const sampleList = words
    .slice(0, 5)
    .map((w) => `<li><strong>${escapeHtml(w.w)}</strong> ${w.us ? `/${escapeHtml(w.us)}/` : ''} — ${escapeHtml(w.tr?.[0]?.cn || w.tr?.[0]?.en || '')}</li>`)
    .join('');

  preview.innerHTML = `
    <div>已识别 <strong>${words.length.toLocaleString()}</strong> 个不重复词条（格式：${escapeHtml(detectedFormat)}），前 ${Math.min(5, words.length)} 条预览：</div>
    <ul class="import-preview-list">${sampleList}</ul>`;
  preview.hidden = false;
  hint.textContent = '预览无误后点击右侧按钮存入本地 IndexedDB 并立即开启学习。';
}

/* ==========================================================================
   文件下载与导出
   ========================================================================== */
function downloadTextFile(filename, content, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function exportTodayMarkdown() {
  const meta = getBookMetaById(app.state.activeBookId);
  const md = generateDailyMarkdown(meta?.name || '每日英语', app.dailyWords, app.state);
  downloadTextFile(`daily-lexicon-${getTodayKey()}.md`, md, 'text/markdown;charset=utf-8');
  showToast('已导出今日精读笔记（Markdown）');
}

function exportBackupJson() {
  downloadTextFile(`daily-lexicon-backup-${getTodayKey()}.json`, JSON.stringify(app.state, null, 2), 'application/json;charset=utf-8');
  showToast('已导出学习进度备份文件');
}

/* ==========================================================================
   事件绑定
   ========================================================================== */
function bindEvents() {
  for (const tab of $$('.view-tab')) {
    tab.addEventListener('click', () => switchView(tab.dataset.view));
  }
  for (const mbtn of $$('[data-mob-view]')) {
    mbtn.addEventListener('click', () => switchView(mbtn.dataset.mobView));
  }

  bindPopoverPositioning('btn-goal-menu', 'popover-goal', false);
  bindPopoverPositioning('btn-more-menu', 'popover-more', true);

  $('#btn-open-books').addEventListener('click', () => openBooksDialog('catalog'));
  $('#btn-mob-books').addEventListener('click', () => openBooksDialog('catalog'));
  $('#btn-open-lookup').addEventListener('click', () => openLookupDialog(''));
  $('#btn-mob-lookup').addEventListener('click', () => openLookupDialog(''));
  $('#btn-open-poster').addEventListener('click', openPosterDialog);
  $('#btn-side-poster').addEventListener('click', openPosterDialog);
  $('#btn-open-review-pool').addEventListener('click', () => selectBook(REVIEW_BOOK_ID));

  // 专注模式切换（完全保留当前词与笔记）
  $('#btn-focus-mode').addEventListener('click', () => setFocusMode(!app.focusMode));

  // 更多操作菜单
  $('#btn-open-welcome').addEventListener('click', () => {
    hidePopoverSafe('popover-more');
    openWelcomeDialog('');
  });
  $('#btn-next-batch').addEventListener('click', async () => {
    hidePopoverSafe('popover-more');
    if (app.state.activeBookId === REVIEW_BOOK_ID) {
      showToast('生词本已展示全部待强化词汇');
      return;
    }
    await selectBook(app.state.activeBookId, { forceNewBatch: true });
    showToast('已为你抽取新一批今日词汇');
  });
  $('#btn-export-md').addEventListener('click', () => {
    hidePopoverSafe('popover-more');
    exportTodayMarkdown();
  });
  $('#btn-more-poster').addEventListener('click', () => {
    hidePopoverSafe('popover-more');
    openPosterDialog();
  });
  $('#btn-open-shortcuts').addEventListener('click', () => {
    hidePopoverSafe('popover-more');
    $('#dialog-shortcuts').showModal();
  });

  // 欢迎页内按钮
  $('#btn-speak-quote').addEventListener('click', () => speakWithUserPrefs(app.todayQuote.en));
  $('#btn-welcome-quiz').addEventListener('click', () => {
    $('#dialog-welcome').close();
    switchView('quiz', { resetQuiz: true });
  });
  $('#btn-welcome-poster').addEventListener('click', () => {
    $('#dialog-welcome').close();
    openPosterDialog();
  });

  // 每日目标快捷 Popover
  for (const btn of $$('#goal-pills .pill-btn[data-goal]')) {
    btn.addEventListener('click', async () => {
      hidePopoverSafe('popover-goal');
      const nextGoal = Number(btn.dataset.goal);
      if (nextGoal === app.state.dailyGoal) return;
      app.state.dailyGoal = nextGoal;
      saveState(app.state);
      await selectBook(app.state.activeBookId);
      showToast(`每日词汇目标已调整为 ${nextGoal} 词`);
    });
  }

  const openSettings = () => {
    $('#setting-goal-range').value = app.state.dailyGoal;
    $('#setting-goal-display').textContent = `${app.state.dailyGoal} 词 / 天`;
    for (const r of $$('input[name="orderMode"]')) r.checked = r.value === app.state.orderMode;
    for (const r of $$('input[name="fontScale"]')) r.checked = r.value === (app.state.fontScale || 'md');
    $('#setting-offline-speech').checked = Boolean(app.state.offlineSpeechOnly);
    $('#setting-auto-speak').checked = Boolean(app.state.autoSpeak);
    $('#setting-hide-ex-cn').checked = Boolean(app.state.hideExampleCn);
    syncSchemeSettingsUI();
    $('#dialog-settings').showModal();
  };
  $('#btn-open-settings').addEventListener('click', openSettings);
  $('#btn-goal-custom').addEventListener('click', () => {
    hidePopoverSafe('popover-goal');
    openSettings();
  });

  // 磨耳朵随身听
  $('#btn-walkman-toggle').addEventListener('click', () => {
    if (app.walkmanActive) stopWalkman();
    else startWalkman();
  });
  $('#btn-walkman-pause').addEventListener('click', () => {
    app.walkmanPaused = !app.walkmanPaused;
    $('#walkman-bar').classList.toggle('is-paused', app.walkmanPaused);
    $('#btn-walkman-pause').textContent = app.walkmanPaused ? '继续' : '暂停';
    if (app.walkmanPaused) stopSpeaking();
  });
  $('#btn-walkman-stop').addEventListener('click', stopWalkman);

  // 全库查词实时搜索
  $('#lookup-input').addEventListener('input', (e) => updateLookupResults(e.target.value));

  // 海报下载
  $('#btn-download-poster').addEventListener('click', () => {
    if (!app.lastPosterUrl) return;
    const a = document.createElement('a');
    a.href = app.lastPosterUrl;
    a.download = `daily-lexicon-checkin-${getTodayKey()}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    showToast('打卡纪念海报已保存');
  });
  $('#btn-poster-export-backup').addEventListener('click', exportBackupJson);

  // 主题切换与跨标签同步
  $('#btn-theme-toggle').addEventListener('click', toggleTwoStateTheme);
  for (const radio of $$('input[name="colorScheme"]')) {
    radio.addEventListener('change', (e) => setThreeStateTheme(e.target.value));
  }
  for (const radio of $$('input[name="fontScale"]')) {
    radio.addEventListener('change', (e) => {
      app.state.fontScale = e.target.value;
      saveState(app.state);
      applyFontScale(e.target.value);
    });
  }
  schemeMedia.addEventListener('change', syncSchemeSettingsUI);
  window.addEventListener('storage', (e) => {
    if (e.key === 'color-scheme') applySchemeToDom(getStoredScheme());
  });

  $('#btn-add-more-words').addEventListener('click', () => {
    if (app.state.activeBookId === REVIEW_BOOK_ID) return;
    const planKey = `${getTodayKey()}_${app.state.activeBookId}`;
    const plan = app.state.dailyPlans[planKey] || { batch: 0, extra: 0, wordKeys: null };
    plan.extra = (plan.extra || 0) + 5;
    app.state.dailyPlans[planKey] = plan;
    saveState(app.state);
    app.dailyWords = buildDailyWordList(app.state, app.state.activeBookId, app.currentBookWords, false);
    renderHeaderAndStats();
    renderStudyView({ resetScroll: false });
    showToast('今日词单已追加 5 个新词');
  });

  $('#btn-go-quiz-from-side').addEventListener('click', () => switchView('quiz', { resetQuiz: true }));

  // 卡片工具栏
  for (const btn of $$('[data-accent]')) {
    btn.addEventListener('click', () => {
      app.state.accent = btn.dataset.accent;
      saveState(app.state);
      renderStudyView({ resetScroll: false });
      const cur = app.dailyWords[app.currentIndex];
      if (cur) speakWithUserPrefs(cur.w);
    });
  }
  for (const btn of $$('[data-rate]')) {
    btn.addEventListener('click', () => {
      app.state.rate = Number(btn.dataset.rate);
      saveState(app.state);
      renderStudyView({ resetScroll: false });
    });
  }
  $('#chk-mask-meaning').addEventListener('change', (e) => {
    app.state.maskMeaning = e.target.checked;
    app.cardRevealed = false;
    saveState(app.state);
    renderStudyView({ resetScroll: false });
  });
  $('#chk-typing-practice').addEventListener('change', (e) => {
    app.state.showTypingPractice = e.target.checked;
    saveState(app.state);
    renderStudyView({ resetScroll: false });
  });

  $('#btn-enrich-word').addEventListener('click', async () => {
    const cur = app.dailyWords[app.currentIndex];
    if (!cur) return;
    if (!navigator.onLine) {
      showToast('当前处于离线状态，联网后可使用在线词典补全');
      return;
    }
    const btn = $('#btn-enrich-word');
    btn.disabled = true;
    btn.textContent = '补全中';
    try {
      const updated = await enrichWordOnline(cur);
      app.dailyWords[app.currentIndex] = updated;
      renderStudyView({ resetScroll: false });
      showToast(`已从在线词典补全「${cur.w}」的配套信息`);
    } catch (err) {
      showToast(err.message || '联网补全失败，请检查网络');
    } finally {
      btn.disabled = false;
      btn.textContent = '补全';
    }
  });

  $('#btn-prev-word').addEventListener('click', () => stepWord(-1));
  $('#btn-next-word').addEventListener('click', () => stepWord(1));
  for (const btn of $$('.mastery-btn')) {
    btn.addEventListener('click', () => markCurrentWord(btn.dataset.status));
  }

  // 手机端卡片左右滑动切词
  const cardEl = $('#word-card');
  let touchStartX = 0;
  let touchStartY = 0;
  cardEl.addEventListener('touchstart', (e) => {
    touchStartX = e.changedTouches[0].clientX;
    touchStartY = e.changedTouches[0].clientY;
  }, { passive: true });
  cardEl.addEventListener('touchend', (e) => {
    const dx = e.changedTouches[0].clientX - touchStartX;
    const dy = e.changedTouches[0].clientY - touchStartY;
    if (Math.abs(dx) > 65 && Math.abs(dx) > Math.abs(dy) * 1.5) {
      stepWord(dx < 0 ? 1 : -1);
    }
  }, { passive: true });

  // 词单总览 & 测验筛选
  $('#list-search-input').addEventListener('input', (e) => {
    app.listSearch = e.target.value;
    renderListView();
  });
  for (const chip of $$('[data-filter]')) {
    chip.addEventListener('click', () => {
      app.listFilter = chip.dataset.filter;
      for (const c of $$('[data-filter]')) c.classList.toggle('is-active', c === chip);
      renderListView();
    });
  }
  $('#chk-list-mask').addEventListener('change', (e) => {
    app.listMask = e.target.checked;
    renderListView();
  });
  for (const chip of $$('[data-quiz-mode]')) {
    chip.addEventListener('click', () => {
      app.quizMode = chip.dataset.quizMode;
      for (const c of $$('[data-quiz-mode]')) c.classList.toggle('is-active', c === chip);
      startQuiz();
    });
  }
  $('#btn-restart-quiz').addEventListener('click', startQuiz);

  // 导入面板
  for (const btn of $$('[data-dialog-tab]')) {
    btn.addEventListener('click', () => switchDialogTab(btn.dataset.dialogTab));
  }
  const dropzone = $('#import-dropzone');
  const fileInput = $('#import-file-input');
  $('#btn-pick-file').addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    $('#import-textarea').value = text.length > 30000 ? `${text.slice(0, 30000)}\n...（文件较大，已后台完整读取）` : text;
    previewImportContent(text, file.name);
    fileInput.value = '';
  });
  dropzone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropzone.classList.add('is-dragover');
  });
  dropzone.addEventListener('dragleave', () => dropzone.classList.remove('is-dragover'));
  dropzone.addEventListener('drop', async (e) => {
    e.preventDefault();
    dropzone.classList.remove('is-dragover');
    const file = e.dataTransfer?.files?.[0];
    if (!file) return;
    const text = await file.text();
    $('#import-textarea').value = text.length > 30000 ? `${text.slice(0, 30000)}\n...（文件较大，已后台完整读取）` : text;
    previewImportContent(text, file.name);
  });
  $('#import-textarea').addEventListener('input', (e) => previewImportContent(e.target.value, ''));
  $('#btn-fill-sample').addEventListener('click', () => {
    const sample = [
      'resilient\tadj. 有弹性的；能迅速恢复的；适应力强的',
      'pragmatic\tadj. 务实的，实用主义的',
      'ubiquitous\tadj. 无处不在的，普遍存在的',
      'alleviate\tvt. 减轻，缓和（痛苦或困难）',
      'meticulous\tadj. 一丝不苟的，极谨慎的',
      'consensus\tn. 共识，一致意见',
    ].join('\n');
    $('#import-textarea').value = sample;
    $('#import-book-name').value = '高频进阶示例词单';
    $('#import-book-level').value = '考研/进阶';
    previewImportContent(sample, 'sample.tsv');
  });
  $('#btn-confirm-import').addEventListener('click', async () => {
    if (!app.pendingImport?.words?.length) return;
    const name = $('#import-book-name').value.trim() || `导入词库 ${getTodayKey()}`;
    const level = $('#import-book-level').value.trim() || '自定义';
    const id = `custom_${Date.now()}`;
    const record = {
      id,
      name,
      subtitle: `自定义导入 · ${app.pendingImport.detectedFormat}`,
      level,
      tag: '我的词库',
      accent: '#2E5A6B',
      isCustom: true,
      detectedFormat: app.pendingImport.detectedFormat,
      count: app.pendingImport.words.length,
      createdAt: Date.now(),
      words: app.pendingImport.words,
    };
    await saveCustomBook(record);
    app.customBooksMeta = await listCustomBooksMeta();
    app.bookWordsCache.set(id, record.words);

    app.pendingImport = null;
    $('#import-textarea').value = '';
    $('#import-book-name').value = '';
    $('#import-preview-box').hidden = true;
    $('#btn-confirm-import').disabled = true;

    $('#dialog-books').close();
    await selectBook(id);
    showToast(`成功导入「${name}」（共 ${record.count.toLocaleString()} 词）`);
  });

  // 设置弹窗联动
  $('#setting-goal-range').addEventListener('input', (e) => {
    $('#setting-goal-display').textContent = `${e.target.value} 词 / 天`;
  });
  $('#setting-goal-range').addEventListener('change', async (e) => {
    app.state.dailyGoal = Number(e.target.value);
    saveState(app.state);
    await selectBook(app.state.activeBookId);
    showToast(`每日词汇目标已设为 ${app.state.dailyGoal} 词`);
  });
  for (const r of $$('input[name="orderMode"]')) {
    r.addEventListener('change', async (e) => {
      app.state.orderMode = e.target.value;
      saveState(app.state);
      await selectBook(app.state.activeBookId, { forceNewBatch: true });
      showToast(app.state.orderMode === 'shuffle' ? '已切换为每日稳定乱序模式' : '已切换为高频顺序推进模式');
    });
  }
  $('#setting-offline-speech').addEventListener('change', (e) => {
    app.state.offlineSpeechOnly = e.target.checked;
    saveState(app.state);
    showToast(e.target.checked ? '已开启纯离线系统语音优先' : '已开启联网清晰词典语音增强');
  });
  $('#setting-auto-speak').addEventListener('change', (e) => {
    app.state.autoSpeak = e.target.checked;
    saveState(app.state);
  });
  $('#setting-hide-ex-cn').addEventListener('change', (e) => {
    app.state.hideExampleCn = e.target.checked;
    saveState(app.state);
    if (app.currentView === 'study') renderStudyView({ resetScroll: false });
  });

  $('#btn-cache-all-offline').addEventListener('click', cacheAllBooksOffline);
  $('#btn-pwa-install').addEventListener('click', async () => {
    if (!app.deferredInstallPrompt) return;
    app.deferredInstallPrompt.prompt();
    await app.deferredInstallPrompt.userChoice;
    app.deferredInstallPrompt = null;
    $('#btn-pwa-install').hidden = true;
  });

  $('#btn-export-backup').addEventListener('click', exportBackupJson);
  $('#btn-import-backup').addEventListener('click', () => $('#backup-file-input').click());
  $('#backup-file-input').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      if (typeof parsed !== 'object' || !parsed.progress) throw new Error('无效的备份文件格式');
      app.state = { ...app.state, ...parsed, notes: parsed.notes || {} };
      saveState(app.state);
      await selectBook(app.state.activeBookId);
      showToast('已成功恢复学习记录');
    } catch (err) {
      showToast(`恢复失败：${err.message}`);
    } finally {
      e.target.value = '';
    }
  });

  // 监听顶部高度变化以精确维持单屏高度
  const headerEl = document.querySelector('.chrome-header');
  if (headerEl && typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(syncChromeHeightVar).observe(headerEl);
  }
  window.addEventListener('resize', syncChromeHeightVar);

  // 全局快捷键
  document.addEventListener('keydown', (e) => {
    if (document.querySelector('dialog[open]')) return;
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || document.activeElement?.isContentEditable) return;

    if (e.key === '/') {
      e.preventDefault();
      openLookupDialog('');
      return;
    }
    if (e.key === '?' || (e.shiftKey && e.key === '/')) {
      e.preventDefault();
      $('#dialog-shortcuts').showModal();
      return;
    }
    if (e.key === 'f' || e.key === 'F') {
      e.preventDefault();
      setFocusMode(!app.focusMode);
      return;
    }
    if (e.key === 'Escape' && app.focusMode) {
      setFocusMode(false);
      return;
    }
    if (app.currentView !== 'study' || !app.dailyWords.length) return;

    if (e.key === 'ArrowRight') {
      e.preventDefault();
      stepWord(1);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      stepWord(-1);
    } else if (e.key === 'r' || e.key === 'R') {
      e.preventDefault();
      const cur = app.dailyWords[app.currentIndex];
      if (cur) speakWithUserPrefs(cur.w);
    } else if (e.key === ' ') {
      if (app.state.maskMeaning) {
        e.preventDefault();
        app.cardRevealed = !app.cardRevealed;
        renderStudyView({ resetScroll: false });
      }
    } else if (e.key === '1') {
      e.preventDefault();
      markCurrentWord('hard');
    } else if (e.key === '2') {
      e.preventDefault();
      markCurrentWord('fuzzy');
    } else if (e.key === '3') {
      e.preventDefault();
      markCurrentWord('mastered');
    } else if (e.key === 's' || e.key === 'S') {
      e.preventDefault();
      $('#btn-star-word')?.click();
    }
  });
}

function stepWord(delta) {
  if (!app.dailyWords.length) return;
  stopSpeaking();
  app.currentIndex = (app.currentIndex + delta + app.dailyWords.length) % app.dailyWords.length;
  app.cardRevealed = false;
  app.meaningExpanded = false;
  renderStudyView({ resetScroll: true });
}

function markCurrentWord(status) {
  const cur = app.dailyWords[app.currentIndex];
  if (!cur) return;
  setWordStatus(app.state, cur, status, app.state.activeBookId);
  renderHeaderAndStats();

  if (app.currentIndex + 1 < app.dailyWords.length) {
    app.currentIndex++;
    app.cardRevealed = false;
    app.meaningExpanded = false;
    renderStudyView({ resetScroll: true });
  } else {
    renderStudyView({ resetScroll: false });
    const meta = getBookMetaById(app.state.activeBookId);
    openWelcomeDialog(`太棒了！你已刷完「${meta?.name || '今日'}」全部 ${app.dailyWords.length} 个词，建议进入巩固测验完成打卡！`);
  }
}

/* ==========================================================================
   启动入口
   ========================================================================== */
async function init() {
  installDialogLightDismissFallback();
  syncSchemeSettingsUI();
  applyFontScale(app.state.fontScale || 'md');
  registerPWA();
  bindEvents();
  syncChromeHeightVar();
  try {
    await loadCatalog();
    await selectBook(app.state.activeBookId);
  } catch (err) {
    console.error(err);
    $('#loading-panel').hidden = false;
    $('#loading-text').textContent = `初始化失败：${err.message}`;
  }
}

init();
