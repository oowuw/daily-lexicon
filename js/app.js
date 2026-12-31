/**
 * Daily Lexicon · 主应用控制器（极简单层界面 + 真艾宾浩斯多模态复习 + 个人中心 + 方案 A 云同步）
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
import { buildSingleReviewQuestion, generateQuizQuestions } from './quiz.js';
import { getTodayQuote } from './quotes.js';
import { speakText, stopSpeaking } from './speech.js';
import {
  buildTodayStudySession,
  generateDailyMarkdown,
  getDisplayDate,
  getGlobalStats,
  getNext7DaysForecast,
  getRecent14Days,
  getReviewPoolWords,
  getStreakDays,
  getTodayKey,
  hydrateStateWithMirror,
  loadState,
  mergeStates,
  pickReviewModeForWord,
  recordQuizResult,
  recordWordFeedback,
  restoreKilledWord,
  saveState,
  setWordNote,
  SRS_INTERVALS,
  toggleWordStar,
} from './storage.js';
import {
  getStorageHealth,
  loadSyncConfig,
  pullFromCloud,
  pushToCloud,
  requestPersistentStorage,
  saveSyncConfig,
} from './sync.js';

const REVIEW_BOOK_ID = '__review_pool__';

const app = {
  state: loadState(),
  syncCfg: loadSyncConfig(),
  builtinCatalog: [],
  customBooksMeta: [],
  bookWordsCache: new Map(),
  currentBookWords: [],
  // 当前学习队列：[{ entry, kind: 'due'|'new'|'requeue', quizType?, forceCard?, done? }]
  sessionItems: [],
  currentIndex: 0,
  currentView: 'study', // 'study' | 'list' | 'profile'
  cardRevealed: false,
  meaningExpanded: false,
  preferredExtTab: 'memory',
  activeExtTab: 'memory',
  focusMode: false,
  todayQuote: getTodayQuote(),
  // 复习交互态临时问题缓存
  activeReviewQ: null,
  activeReviewAnswered: false,
  completionCelebratedCount: -1,
  // 词单页状态
  listFilter: 'all',
  listSearch: '',
  listMask: false,
  // 词单页专项练习状态
  drillMode: '',
  drillQuestions: [],
  drillIndex: 0,
  drillCorrect: 0,
  drillWrongWords: [],
  drillAnswered: false,
  // 个人中心资产标签
  activeAssetTab: 'starred',
  // 磨耳朵随身听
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
  }, 2400);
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

function formatTimeAgo(ts) {
  if (!ts) return '从未';
  const diffMin = Math.max(0, Math.floor((Date.now() - ts) / 60000));
  if (diffMin < 1) return '刚刚';
  if (diffMin < 60) return `${diffMin} 分钟前`;
  const diffH = Math.floor(diffMin / 60);
  if (diffH < 24) return `${diffH} 小时前`;
  return `${Math.floor(diffH / 24)} 天前`;
}

/* ==========================================================================
   主题与字号管理（遵循 Modern Web Guidance）
   ========================================================================== */
const schemeMedia = window.matchMedia('(prefers-color-scheme: dark)');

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
  const meta = document.querySelector('meta[name="color-scheme"]');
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
  const currentVal = getStoredScheme() || 'system';
  for (const r of $$('input[name="colorScheme"]')) r.checked = r.value === currentVal;
  const sysLabel = $('#scheme-system-label');
  if (sysLabel) sysLabel.textContent = `跟随系统（${schemeMedia.matches ? '深' : '浅'}）`;
}
function applyFontScale(scale) {
  const valid = scale === 'lg' || scale === 'xl' ? scale : 'md';
  document.documentElement.dataset.fontScale = valid;
  for (const r of $$('input[name="fontScale"]')) r.checked = r.value === valid;
  syncChromeHeightVar();
}

function setFocusMode(enabled) {
  app.focusMode = Boolean(enabled);
  document.body.dataset.focus = app.focusMode ? 'true' : 'false';
  showToast(app.focusMode ? '已进入专注模式（按 F 或 Esc 退出）' : '已退出专注模式');
}

/* ==========================================================================
   Dialog 回退 + Popover 锚定 + 顶栏高度同步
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

function bindPopoverPositioning(triggerId, popoverId, alignRight = true) {
  const trigger = document.getElementById(triggerId);
  const pop = document.getElementById(popoverId);
  if (!trigger || !pop) return;

  pop.addEventListener('toggle', (e) => {
    if (e.newState !== 'open') return;
    const tr = trigger.getBoundingClientRect();
    const vw = window.innerWidth;
    const popW = pop.offsetWidth || 235;
    let left = alignRight ? tr.right - popW : tr.left;
    left = Math.max(10, Math.min(left, vw - popW - 10));
    const top = Math.min(tr.bottom + 6, window.innerHeight - 100);
    pop.style.left = `${Math.round(left)}px`;
    pop.style.top = `${Math.round(top)}px`;
  });
}

function syncChromeHeightVar() {
  const header = document.querySelector('.chrome-header');
  const walkman = $('#walkman-bar');
  const h = (header?.offsetHeight || 57) + (walkman && !walkman.hidden ? walkman.offsetHeight : 0);
  document.documentElement.style.setProperty('--chrome-h', `${h}px`);
}

/* ==========================================================================
   PWA 注册与离线词库缓存
   ========================================================================== */
function registerPWA() {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    app.deferredInstallPrompt = e;
    const btn = $('#btn-pwa-install');
    if (btn) btn.hidden = false;
  });

  if (window.location.protocol === 'file:') {
    const st = $('#pwa-cache-status');
    if (st) st.textContent = '当前为本地真离线双击版，全部 5 大词库就在本地文件夹中，断网可用。';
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
  btn.textContent = '正在下载缓存...';
  try {
    let done = 0;
    for (const book of app.builtinCatalog) {
      await fetch(book.file);
      done++;
      status.textContent = `已缓存 ${done} / ${app.builtinCatalog.length} 本词库（${book.name}）...`;
    }
    status.textContent = '全部 5 大词库（20,742 词）已离线缓存至本设备，飞行模式均可畅学。';
    showToast('全部词库离线缓存完成！');
  } catch (_) {
    status.textContent = '缓存中断，请检查网络后重试。';
  } finally {
    btn.disabled = false;
    btn.textContent = '离线缓存全部 5 大词库 (PWA)';
  }
}

/* ==========================================================================
   双协议词库加载与调度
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
      else reject(new Error(`词库脚本未注册数据：${bookId}`));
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
      name: '生词与错词强化',
      subtitle: '收藏星标与答错词汇集中复习',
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
  $('#view-profile').hidden = true;

  try {
    const allWords = await loadBookWords(meta.id);
    app.currentBookWords = allWords;
    if (meta.id === REVIEW_BOOK_ID) {
      app.sessionItems = allWords.map((entry) => {
        const st = app.state.progress[entry.w.toLowerCase()]?.stage || 1;
        return { entry, kind: 'due', quizType: pickReviewModeForWord(app.state, entry, st) };
      });
    } else {
      const built = buildTodayStudySession(app.state, meta.id, allWords, forceNewBatch);
      app.sessionItems = built.allSessionItems;
    }
    const firstUndone = app.sessionItems.findIndex((it) => !it.done);
    app.currentIndex = firstUndone >= 0 ? firstUndone : 0;
    app.completionCelebratedCount = -1;
    app.cardRevealed = false;
    app.meaningExpanded = false;
    app.activeReviewQ = null;
    app.activeReviewAnswered = false;
    await hydrateCachedEnrichments(app.sessionItems);
  } catch (err) {
    console.error(err);
    showToast(`词库加载失败：${err.message}`);
  } finally {
    loading.hidden = true;
  }

  renderTopBarAndRibbon();
  switchView(app.currentView);
}

async function hydrateCachedEnrichments(items) {
  for (let i = 0; i < items.length; i++) {
    try {
      const cached = await getEnrichedWord(items[i].entry.w);
      if (cached) items[i].entry = mergeEnriched(items[i].entry, cached);
    } catch (_) {}
  }
}

/* ==========================================================================
   单层顶栏与 3px 进度丝带更新
   ========================================================================== */
function renderTopBarAndRibbon() {
  const meta = getBookMetaById(app.state.activeBookId);
  const dt = getDisplayDate();
  $('#welcome-date-cn').textContent = dt.cn;
  $('#daily-quote-en').textContent = `${app.todayQuote.en} — ${app.todayQuote.author}`;
  $('#daily-quote-cn').textContent = app.todayQuote.cn;

  if (meta) {
    $('#active-book-name').textContent = meta.name;
    $('#active-book-dot').style.background = meta.accent || 'var(--terra)';
  }

  const total = app.sessionItems.length;
  const doneCount = app.sessionItems.filter((it) => it.done).length;
  const pct = total ? Math.round((doneCount / total) * 100) : 0;
  $('#top-progress-fill').style.width = `${pct}%`;
  $('#top-progress-ribbon').setAttribute('aria-valuenow', String(pct));

  // 同步 popover 菜单状态文字
  $('#menu-rate-state').textContent = `${app.state.rate}x`;
  $('#menu-walkman-state').textContent = app.walkmanActive ? '停止' : '开启';
  $('#chk-mask-meaning').checked = Boolean(app.state.maskMeaning);
  $('#chk-typing-practice').checked = Boolean(app.state.showTypingPractice);
}

/* ==========================================================================
   视图 1：「学习」主工作区（智能切换：精学词卡 <-> 多模态艾宾浩斯复习卡）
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
    return `<div class="phrase-grid">${entry.ph
      .map(
        ([en, cn]) =>
          `<button type="button" class="phrase-chip" data-speak="${escapeHtml(en)}"><span class="phrase-en">${escapeHtml(en)}</span>${cn ? `<span class="phrase-cn">${escapeHtml(cn)}</span>` : ''}</button>`
      )
      .join('')}</div>`;
  }
  if (tabKey === 'examples' && entry.ex?.length > 1) {
    return `<div class="example-list">${entry.ex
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
      .join('')}</div>`;
  }
  if (tabKey === 'relations' && (entry.rel?.length || entry.syn?.length)) {
    return `<div class="card-two-col">
      ${
        entry.rel?.length
          ? `<div class="sub-card">
              <div class="section-label"><span>同根词</span><span>点击查词</span></div>
              <ul class="rel-list">${entry.rel
                .map(
                  ([pos, rw, rcn]) =>
                    `<li class="rel-item"><span class="rel-pos">${escapeHtml(pos)}</span><button type="button" class="rel-word-btn" data-lookup-word="${escapeHtml(rw)}">${escapeHtml(rw)}</button><span class="rel-cn">${escapeHtml(rcn)}</span></li>`
                )
                .join('')}</ul>
            </div>`
          : ''
      }
      ${
        entry.syn?.length
          ? `<div class="sub-card">
              <div class="section-label"><span>近义词</span><span>点击查词</span></div>
              ${entry.syn
                .map(
                  ([pos, cn, ws]) =>
                    `<div class="syn-group"><div class="syn-meaning">${pos ? `<em>${escapeHtml(pos)}</em> ` : ''}${escapeHtml(cn)}</div><div class="syn-pills">${ws
                      .map((sw) => `<button type="button" class="syn-pill" data-lookup-word="${escapeHtml(sw)}">${escapeHtml(sw)}</button>`)
                      .join('')}</div></div>`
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
            (choice, i) =>
              `<button type="button" class="mini-choice-btn" data-mini-choice="${i}"><strong>${String.fromCharCode(65 + i)}.</strong> ${escapeHtml(choice)}</button>`
          )
          .join('')}
      </div>
      <div class="mini-exam-explain" id="mini-exam-explain" hidden>${escapeHtml(entry.q.e || '')}</div>
    </div>`;
  }
  const userNote = app.state.notes?.[wordKey] || '';
  return `<div>
    <div class="section-label"><span>我的笔记</span><span id="note-save-state">${userNote ? '已自动保存' : '自动保存至本地'}</span></div>
    <textarea id="word-personal-note" class="note-textarea" placeholder="写下专属记忆联想、易混辨析或阅读摘录...">${escapeHtml(userNote)}</textarea>
  </div>`;
}

function bindExtPanelEvents(panelEl, entry) {
  panelEl.querySelectorAll('[data-speak]').forEach((btn) =>
    btn.addEventListener('click', () => speakWithUserPrefs(btn.dataset.speak))
  );
  panelEl.querySelectorAll('[data-lookup-word]').forEach((btn) =>
    btn.addEventListener('click', () => {
      speakWithUserPrefs(btn.dataset.lookupWord);
      openLookupDialog(btn.dataset.lookupWord);
    })
  );
  panelEl.querySelectorAll('[data-toggle-blur]').forEach((el) =>
    el.addEventListener('click', () => el.classList.toggle('is-blurred'))
  );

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
    let timer = null;
    noteArea.addEventListener('input', () => {
      const st = panelEl.querySelector('#note-save-state');
      if (st) st.textContent = '保存中...';
      clearTimeout(timer);
      timer = setTimeout(() => {
        setWordNote(app.state, entry.w, noteArea.value);
        if (st) st.textContent = noteArea.value.trim() ? '已自动保存至本地' : '笔记已清空';
      }, 280);
    });
  }
}

function renderStudyView({ resetScroll = false } = {}) {
  const total = app.sessionItems.length;
  const cardBody = $('#word-card-body');
  const scrollBox = $('#word-card-scroll');
  const decisionBar = $('#decision-bar');

  renderTopBarAndRibbon();

  if (!total) {
    $('#card-queue-pill').textContent = '暂无任务';
    $('#card-stage-meta').textContent = '';
    decisionBar.hidden = true;
    cardBody.innerHTML = `
      <div class="empty-state">
        <p>${app.state.activeBookId === REVIEW_BOOK_ID ? '生词与错词池目前为空！你在学习中点星标或标错的词会自动收纳于此。' : '当前词库暂无可学词条，请切换词库或导入新词表。'}</p>
        <button type="button" class="primary-btn" id="btn-empty-books">打开词库中心</button>
      </div>`;
    $('#btn-empty-books')?.addEventListener('click', () => openBooksDialog('catalog'));
    $('#daily-rail').innerHTML = '';
    return;
  }

  if (app.currentIndex >= total) app.currentIndex = total - 1;
  if (app.currentIndex < 0) app.currentIndex = 0;

  const item = app.sessionItems[app.currentIndex];
  const entry = item.entry;
  const wordKey = entry.w.toLowerCase();
  const prog = app.state.progress[wordKey] || { stage: 0, status: 'new', starred: false };

  // 卡片顶栏状态标
  const pill = $('#card-queue-pill');
  pill.className = 'queue-pill';
  const idxLabel = `${String(app.currentIndex + 1).padStart(2, '0')} / ${String(total).padStart(2, '0')}`;
  if (item.kind === 'requeue') {
    pill.textContent = `当堂回炉 · ${idxLabel}`;
    pill.classList.add('is-requeue');
  } else if (item.kind === 'due') {
    pill.textContent = `到期复习 · ${idxLabel}`;
    pill.classList.add('is-due');
  } else {
    pill.textContent = `今日新词 · ${idxLabel}`;
  }

  const nextStage = Math.min(5, (prog.stage || 0) + 1);
  const nextInterval = SRS_INTERVALS[nextStage] || 1;
  const modeNames = { meaning: '看词选义', listening: '听音选义', cloze: '语境填空', dictation: '听音拼写', card: '词卡回忆' };

  const shouldShowQuizCard =
    (item.kind === 'due' || item.kind === 'requeue') &&
    !item.forceCard &&
    item.quizType &&
    item.quizType !== 'card';

  $('#card-stage-meta').textContent = shouldShowQuizCard
    ? `Stage ${prog.stage || 0} · ${modeNames[item.quizType] || '检验'}`
    : prog.stage > 0
    ? `Stage ${prog.stage} · 下次 ${prog.nextReview || '明日'}`
    : '初次见面';

  const starBtn = $('#btn-star-word');
  starBtn.classList.toggle('is-starred', Boolean(prog.starred));
  starBtn.setAttribute('aria-pressed', String(Boolean(prog.starred)));

  if (shouldShowQuizCard) {
    decisionBar.hidden = true;
    renderInlineReviewQuiz(item, prog, nextStage, nextInterval);
    if (resetScroll && scrollBox) scrollBox.scrollTop = 0;
    renderDailyRail();
    return;
  }

  // ===== 形态 A：精学词卡 =====
  app.activeReviewQ = null;
  decisionBar.hidden = false;
  const rememberBtn = $('#mastery-actions .mastery-btn[data-action="remember"]');
  const rememberTitle = rememberBtn?.querySelector('span');
  if (item.done) {
    if (rememberTitle) rememberTitle.textContent = '✓ 已记住';
    $('#remember-interval-hint').textContent = `本轮已完成 · ${prog.nextReview || '下次'}复习`;
  } else {
    if (rememberTitle) rememberTitle.textContent = '记住了';
    $('#remember-interval-hint').textContent = `${nextInterval}天后复习`;
  }

  for (const btn of $$('#mastery-actions .mastery-btn')) {
    const act = btn.dataset.action;
    const isSel =
      (act === 'hard' && prog.status === 'hard') ||
      (act === 'fuzzy' && prog.status === 'fuzzy') ||
      (act === 'remember' && (prog.status === 'review' || prog.status === 'mastered'));
    btn.classList.toggle('is-selected', isSel);
  }

  const masked = Boolean(app.state.maskMeaning) && !app.cardRevealed;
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

  const typingHtml = app.state.showTypingPractice
    ? `<section class="typing-practice-box">
        <div class="section-label" style="margin:0;"><span>随手拼写</span><span class="typing-status" id="typing-status">敲击练习</span></div>
        <div class="typing-char-track" id="typing-char-track">${[...entry.w]
          .map((ch) => `<span class="tp-char">${escapeHtml(ch === ' ' ? '␣' : ch)}</span>`)
          .join('')}</div>
        <input type="text" class="typing-input" id="typing-practice-input" autocomplete="off" spellcheck="false" placeholder="输入 ${escapeHtml(entry.w)}...">
      </section>`
    : '';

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
          <button type="button" class="phonetic-btn" data-speak-accent="us" title="美式发音 (R)">
            <span class="phonetic-tag">US</span>
            <span class="phonetic-ipa">${entry.us ? `/${escapeHtml(entry.us)}/` : '发音'}</span>
            <svg class="icon-xs" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M2.5 6v4h2.8l3.5 3V3L5.3 6H2.5zM11.4 5.2a3.8 3.8 0 010 5.6" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>
          </button>
          <button type="button" class="phonetic-btn" data-speak-accent="uk" title="英式发音">
            <span class="phonetic-tag">UK</span>
            <span class="phonetic-ipa">${entry.uk ? `/${escapeHtml(entry.uk)}/` : '发音'}</span>
            <svg class="icon-xs" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M2.5 6v4h2.8l3.5 3V3L5.3 6H2.5zM11.4 5.2a3.8 3.8 0 010 5.6" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>
          </button>
        </div>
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

  if (resetScroll && scrollBox) scrollBox.scrollTop = 0;

  $('#btn-mob-prev')?.addEventListener('click', () => stepWord(-1));
  $('#btn-mob-next')?.addEventListener('click', () => stepWord(1));
  $('#btn-toggle-meaning')?.addEventListener('click', (e) => {
    e.stopPropagation();
    app.meaningExpanded = !app.meaningExpanded;
    renderStudyView({ resetScroll: false });
  });
  cardBody.querySelectorAll('[data-speak-accent]').forEach((btn) => {
    btn.addEventListener('click', () => {
      app.state.accent = btn.dataset.speakAccent;
      saveState(app.state);
      speakWithUserPrefs(entry.w, btn.dataset.speakAccent);
    });
  });
  cardBody.querySelectorAll('.lead-example-card [data-speak]').forEach((btn) =>
    btn.addEventListener('click', () => speakWithUserPrefs(btn.dataset.speak))
  );
  cardBody.querySelectorAll('.lead-example-card [data-toggle-blur]').forEach((el) =>
    el.addEventListener('click', () => el.classList.toggle('is-blurred'))
  );
  if (masked) {
    $('#meaning-panel')?.addEventListener('click', () => {
      app.cardRevealed = true;
      renderStudyView({ resetScroll: false });
    });
  }

  const typeInput = $('#typing-practice-input');
  if (typeInput) {
    const target = entry.w;
    const chars = [...cardBody.querySelectorAll('#typing-char-track .tp-char')];
    const stEl = $('#typing-status');
    typeInput.addEventListener('input', () => {
      const val = typeInput.value;
      let ok = true;
      chars.forEach((span, i) => {
        span.classList.remove('is-ok', 'is-err');
        if (i < val.length) {
          if (val[i].toLowerCase() === target[i].toLowerCase()) span.classList.add('is-ok');
          else {
            span.classList.add('is-err');
            ok = false;
          }
        }
      });
      if (val.length === target.length && ok) {
        stEl.textContent = '✓ 拼写正确';
        stEl.classList.add('is-done');
        speakWithUserPrefs(target);
      } else {
        stEl.textContent = `${val.length} / ${target.length}`;
        stEl.classList.remove('is-done');
      }
    });
  }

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

/* ==========================================================================
   形态 B：融入「学习」主流程的多模态艾宾浩斯复习检验卡
   ========================================================================== */
function renderInlineReviewQuiz(item, prog, nextStage, nextInterval) {
  const cardBody = $('#word-card-body');
  const pool = app.currentBookWords.length >= 6 ? app.currentBookWords : app.sessionItems.map((x) => x.entry);
  const q = buildSingleReviewQuestion(item.entry, pool, item.quizType);
  app.activeReviewQ = q;
  app.activeReviewAnswered = false;

  const finishReview = (isCorrect, detailText) => {
    app.activeReviewAnswered = true;
    const slot = $('#inline-review-feedback');
    if (isCorrect) {
      const updated = recordWordFeedback(app.state, item.entry, 'remember', app.state.activeBookId);
      item.done = true;
      renderTopBarAndRibbon();
      renderDailyRail();
      const nextDays = SRS_INTERVALS[updated.stage] || 1;
      slot.innerHTML = `
        <div class="review-result-banner is-ok">
          <strong>✓ 记忆牢固！已升至 Stage ${updated.stage}（${nextDays} 天后自动再次复习）</strong>
          <div style="font-size:0.86rem;">${escapeHtml(detailText)}</div>
          <div class="review-result-actions">
            <button type="button" class="primary-btn btn-sm-pad" id="btn-rv-next">继续下一词 →</button>
            <button type="button" class="ghost-btn btn-sm" id="btn-rv-detail">查看完整词卡</button>
          </div>
        </div>`;
      $('#btn-rv-next')?.addEventListener('click', advanceAfterFeedback);
      $('#btn-rv-detail')?.addEventListener('click', () => {
        item.forceCard = true;
        renderStudyView({ resetScroll: true });
      });
    } else {
      recordWordFeedback(app.state, item.entry, 'hard', app.state.activeBookId);
      insertRequeueItem(item.entry, 'hard', item.quizType === 'meaning' ? 'listening' : 'meaning');
      renderTopBarAndRibbon();
      renderDailyRail();
      slot.innerHTML = `
        <div class="review-result-banner is-err">
          <strong>✕ 没关系，已安排 3 词后当堂回炉</strong>
          <div style="font-size:0.86rem;">${escapeHtml(detailText)}</div>
          <div class="review-result-actions">
            <button type="button" class="primary-btn btn-sm-pad" id="btn-rv-study">展开词卡精读</button>
            <button type="button" class="ghost-btn btn-sm" id="btn-rv-next">跳过，下一词 →</button>
          </div>
        </div>`;
      $('#btn-rv-study')?.addEventListener('click', () => {
        item.forceCard = true;
        renderStudyView({ resetScroll: true });
      });
      $('#btn-rv-next')?.addEventListener('click', advanceAfterFeedback);
    }
  };

  if (q.type === 'dictation') {
    cardBody.innerHTML = `
      <div class="review-quiz-box">
        <div class="listening-hero">
          <button type="button" class="listening-play-btn" id="btn-rv-speak">▶ 播放发音听写</button>
          <p class="quiz-subprompt" style="margin:0;">中文释义：<strong>${escapeHtml(q.prompt)}</strong></p>
          <span class="word-syllables" id="rv-dict-hint" hidden>${escapeHtml(q.hint)}</span>
        </div>
        <form class="dictation-form" id="rv-dict-form">
          <input type="text" class="dictation-input" id="rv-dict-input" autocomplete="off" spellcheck="false" placeholder="请输入听到的英文单词..." autofocus>
          <button type="submit" class="primary-btn">校验拼写</button>
        </form>
        <div class="review-aux-row">
          <button type="button" class="text-link-btn" id="btn-rv-show-hint">显示首尾字母提示</button>
          <button type="button" class="text-link-btn" id="btn-rv-forgot">记不清，直接看词卡</button>
        </div>
        <div id="inline-review-feedback"></div>
      </div>`;

    speakWithUserPrefs(item.entry.w);
    $('#btn-rv-speak')?.addEventListener('click', () => speakWithUserPrefs(item.entry.w));
    $('#btn-rv-show-hint')?.addEventListener('click', () => {
      $('#rv-dict-hint').hidden = false;
      $('#btn-rv-show-hint').hidden = true;
    });
    $('#btn-rv-forgot')?.addEventListener('click', () => {
      recordWordFeedback(app.state, item.entry, 'hard', app.state.activeBookId);
      insertRequeueItem(item.entry, 'hard', 'meaning');
      item.forceCard = true;
      renderStudyView({ resetScroll: true });
      showToast('已加入 3 词后当堂回炉，先精读词卡');
    });
    $('#rv-dict-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      if (app.activeReviewAnswered) {
        advanceAfterFeedback();
        return;
      }
      const input = $('#rv-dict-input');
      const ok = input.value.trim().toLowerCase() === q.answer.trim().toLowerCase();
      input.readOnly = true;
      finishReview(ok, ok ? q.explain : `正确拼写：${q.answer}（${q.explain}）`);
    });
    return;
  }

  // 听音选义 / 看词选义 / 语境填空
  const headerHtml =
    q.type === 'listening'
      ? `<div class="listening-hero">
          <button type="button" class="listening-play-btn" id="btn-rv-speak">▶ 播放单词读音（听音选义）</button>
          <div class="listening-accent-links">
            <button type="button" class="text-link-btn" data-rv-acc="us">美式发音</button>
            <button type="button" class="text-link-btn" data-rv-acc="uk">英式发音</button>
          </div>
        </div>`
      : `<div style="display:flex; align-items:baseline; justify-content:space-between; gap:0.75rem; flex-wrap:wrap;">
          <h1 class="quiz-prompt">${escapeHtml(q.prompt)}</h1>
          ${
            q.type === 'meaning'
              ? `<button type="button" class="phonetic-btn" id="btn-rv-speak"><span>${q.phonetic ? `/${escapeHtml(q.phonetic)}/` : '朗读'}</span></button>`
              : ''
          }
        </div>
        ${q.subPrompt ? `<p class="quiz-subprompt">${escapeHtml(q.subPrompt)}</p>` : ''}`;

  cardBody.innerHTML = `
    <div class="review-quiz-box">
      ${headerHtml}
      <div class="quiz-options">
        ${q.choices
          .map(
            (c, i) => `
          <button type="button" class="quiz-option-btn" data-rv-opt="${i}">
            <span class="quiz-option-key">${String.fromCharCode(65 + i)}</span>
            <span>${escapeHtml(c.text)}</span>
          </button>`
          )
          .join('')}
      </div>
      <div class="review-aux-row">
        <span class="hint-small">通过后升级至 Stage ${nextStage}（${nextInterval}天后复习）</span>
        <button type="button" class="text-link-btn" id="btn-rv-forgot">不记得，直接看词卡</button>
      </div>
      <div id="inline-review-feedback"></div>
    </div>`;

  if (q.type === 'listening') speakWithUserPrefs(item.entry.w);
  $('#btn-rv-speak')?.addEventListener('click', () => speakWithUserPrefs(item.entry.w));
  cardBody.querySelectorAll('[data-rv-acc]').forEach((b) =>
    b.addEventListener('click', () => speakWithUserPrefs(item.entry.w, b.dataset.rvAcc))
  );
  $('#btn-rv-forgot')?.addEventListener('click', () => {
    recordWordFeedback(app.state, item.entry, 'hard', app.state.activeBookId);
    insertRequeueItem(item.entry, 'hard', q.type === 'meaning' ? 'listening' : 'meaning');
    item.forceCard = true;
    renderStudyView({ resetScroll: true });
    showToast('已加入 3 词后当堂回炉，先精读词卡');
  });

  const optBtns = cardBody.querySelectorAll('[data-rv-opt]');
  optBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      if (app.activeReviewAnswered) return;
      const idx = Number(btn.dataset.rvOpt);
      const chosen = q.choices[idx];
      optBtns.forEach((b, i) => {
        b.disabled = true;
        if (q.choices[i].isCorrect) b.classList.add('is-correct');
        else if (i === idx) b.classList.add('is-wrong');
      });
      finishReview(chosen.isCorrect, q.explain);
    });
  });
}

function insertRequeueItem(entry, reason, quizType = 'meaning') {
  // 防止同一词在剩余队列中重复堆叠过多回炉项
  const key = entry.w.toLowerCase();
  const upcomingHas = app.sessionItems.slice(app.currentIndex + 1).some((it) => it.entry.w.toLowerCase() === key && it.kind === 'requeue');
  if (upcomingHas) return;

  const rq = { entry, kind: 'requeue', quizType, done: false };
  if (reason === 'hard') {
    const pos = Math.min(app.sessionItems.length, app.currentIndex + 3);
    app.sessionItems.splice(pos, 0, rq);
  } else {
    app.sessionItems.push(rq);
  }
}

function renderDailyRail() {
  const rail = $('#daily-rail');
  const dueCount = app.sessionItems.filter((x) => x.kind === 'due').length;
  const rqCount = app.sessionItems.filter((x) => x.kind === 'requeue').length;
  const newCount = app.sessionItems.filter((x) => x.kind === 'new').length;
  $('#rail-summary-text').textContent = rqCount
    ? `复习 ${dueCount} · 新词 ${newCount} · 回炉 ${rqCount}`
    : `复习 ${dueCount} · 新词 ${newCount}`;

  rail.innerHTML = app.sessionItems
    .map((item, idx) => {
      const dotCls = item.done
        ? 'is-done'
        : item.kind === 'requeue'
        ? 'is-requeue'
        : item.kind === 'due'
        ? 'is-due'
        : '';
      const prefix = item.kind === 'requeue' ? '↻ ' : item.kind === 'due' ? '◉ ' : '';
      return `
        <li>
          <button type="button" class="rail-item-btn${idx === app.currentIndex ? ' is-current' : ''}" data-jump="${idx}">
            <span class="rail-word">${prefix}${escapeHtml(item.entry.w)}</span>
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
   视图 2：今日词单 + 自由专项强化练习
   ========================================================================== */
function renderListView() {
  const grid = $('#word-list-grid');
  const q = app.listSearch.trim().toLowerCase();

  // 去重展示今日涉及的所有词
  const seen = new Set();
  const uniqueItems = [];
  app.sessionItems.forEach((it, idx) => {
    const k = it.entry.w.toLowerCase();
    if (!seen.has(k)) {
      seen.add(k);
      uniqueItems.push({ item: it, idx });
    }
  });

  const filtered = uniqueItems.filter(({ item }) => {
    const prog = app.state.progress[item.entry.w.toLowerCase()] || {};
    if (app.listFilter === 'due' && item.kind !== 'due' && item.kind !== 'requeue') return false;
    if (app.listFilter === 'new' && item.kind !== 'new') return false;
    if (app.listFilter === 'starred' && !prog.starred) return false;
    if (q) {
      const m = (item.entry.tr || []).map((t) => `${t.cn} ${t.en || ''}`).join(' ').toLowerCase();
      return item.entry.w.toLowerCase().includes(q) || m.includes(q);
    }
    return true;
  });

  if (!filtered.length) {
    grid.innerHTML = `<div class="empty-state" style="grid-column:1/-1;">没有符合条件的词汇。</div>`;
    return;
  }

  grid.innerHTML = filtered
    .map(({ item, idx }) => {
      const entry = item.entry;
      const prog = app.state.progress[entry.w.toLowerCase()] || { stage: 0, starred: false };
      const meanText = (entry.tr || []).map((t) => `${t.p ? `${t.p} ` : ''}${t.cn || t.en || ''}`).join('；');
      const stageTag = prog.stage > 0 ? `Stage ${prog.stage} · 下次 ${prog.nextReview}` : '今日新词';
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
            <span>${escapeHtml(stageTag)}</span>
            <span>${prog.starred ? '★ 已收藏' : '精学 →'}</span>
          </div>
        </article>`;
    })
    .join('');

  grid.querySelectorAll('[data-list-speak]').forEach((btn) =>
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      speakWithUserPrefs(btn.dataset.listSpeak);
    })
  );
  grid.querySelectorAll('[data-open-word]').forEach((card) => {
    const open = () => {
      app.currentIndex = Number(card.dataset.openWord);
      app.sessionItems[app.currentIndex].forceCard = true;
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

function startDrill(mode) {
  const uniqueWords = [...new Map(app.sessionItems.map((it) => [it.entry.w.toLowerCase(), it.entry])).values()];
  if (!uniqueWords.length) {
    showToast('当前任务为空，请先选择词库');
    return;
  }
  app.drillMode = mode;
  app.drillQuestions = generateQuizQuestions(uniqueWords, app.currentBookWords, mode);
  app.drillIndex = 0;
  app.drillCorrect = 0;
  app.drillWrongWords = [];
  app.drillAnswered = false;
  $('#drill-stage').hidden = false;
  renderDrillQuestion();
}

function renderDrillQuestion() {
  const stage = $('#drill-stage');
  const total = app.drillQuestions.length;

  if (app.drillIndex >= total) {
    const score = total ? Math.round((app.drillCorrect / total) * 100) : 0;
    recordQuizResult(app.state, score, app.state.activeBookId);
    maybeAutoCloudSync();
    stage.innerHTML = `
      <div class="review-quiz-box" style="align-items:center; text-align:center;">
        <strong style="font-size:1.15rem; color:var(--accent);">专项抽测完成 · 正确率 ${score}%（${app.drillCorrect}/${total}）</strong>
        ${
          app.drillWrongWords.length
            ? `<div class="phrase-grid" style="justify-content:center;">${app.drillWrongWords
                .map(
                  (w) =>
                    `<button type="button" class="phrase-chip" data-speak="${escapeHtml(w.w)}"><span class="phrase-en">${escapeHtml(w.w)}</span><span class="phrase-cn">${escapeHtml(w.tr?.[0]?.cn || '')}</span></button>`
                )
                .join('')}</div>`
            : '<p class="hint-small">全部答对，记忆扎实！</p>'
        }
        <div class="dropzone-actions">
          <button type="button" class="primary-btn btn-sm-pad" id="btn-drill-again">再刷一轮</button>
          <button type="button" class="ghost-btn btn-sm" id="btn-drill-close">收起练习</button>
        </div>
      </div>`;
    stage.querySelectorAll('[data-speak]').forEach((b) => b.addEventListener('click', () => speakWithUserPrefs(b.dataset.speak)));
    $('#btn-drill-again')?.addEventListener('click', () => startDrill(app.drillMode));
    $('#btn-drill-close')?.addEventListener('click', () => {
      stage.hidden = true;
    });
    return;
  }

  const q = app.drillQuestions[app.drillIndex];
  app.drillAnswered = false;

  const topRow = `
    <div class="review-aux-row">
      <span class="queue-pill is-due">${escapeHtml(q.badge)} · ${app.drillIndex + 1} / ${total}</span>
      <button type="button" class="text-link-btn" id="btn-drill-exit">收起练习</button>
    </div>`;

  if (q.type === 'dictation') {
    stage.innerHTML = `
      <div class="review-quiz-box">
        ${topRow}
        <div class="listening-hero">
          <button type="button" class="listening-play-btn" id="btn-dr-speak">▶ 播放听写读音</button>
          <p class="quiz-subprompt" style="margin:0;">中文释义：<strong>${escapeHtml(q.prompt)}</strong></p>
          <span class="word-syllables" id="dr-hint" hidden>${escapeHtml(q.hint)}</span>
        </div>
        <form class="dictation-form" id="dr-dict-form">
          <input type="text" class="dictation-input" id="dr-dict-input" autocomplete="off" spellcheck="false" placeholder="输入英文拼写..." autofocus>
          <button type="submit" class="primary-btn btn-sm-pad">提交</button>
        </form>
        <div id="dr-feedback"></div>
      </div>`;
    speakWithUserPrefs(q.entry.w);
    $('#btn-drill-exit')?.addEventListener('click', () => (stage.hidden = true));
    $('#btn-dr-speak')?.addEventListener('click', () => speakWithUserPrefs(q.entry.w));
    $('#dr-dict-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      if (app.drillAnswered) {
        app.drillIndex++;
        renderDrillQuestion();
        return;
      }
      const inp = $('#dr-dict-input');
      const ok = inp.value.trim().toLowerCase() === q.answer.trim().toLowerCase();
      inp.readOnly = true;
      finishDrillItem(q, ok, ok ? q.explain : `正确拼写：${q.answer}（${q.explain}）`);
    });
    return;
  }

  const promptHtml =
    q.type === 'listening'
      ? `<div class="listening-hero">
          <button type="button" class="listening-play-btn" id="btn-dr-speak">▶ 播放读音，选出正确释义</button>
        </div>`
      : `<div style="display:flex; align-items:baseline; justify-content:space-between; gap:0.6rem; flex-wrap:wrap;">
          <h3 class="quiz-prompt">${escapeHtml(q.prompt)}</h3>
          ${q.type === 'meaning' ? `<button type="button" class="phonetic-btn" id="btn-dr-speak"><span>${q.phonetic ? `/${escapeHtml(q.phonetic)}/` : '朗读'}</span></button>` : ''}
        </div>
        ${q.subPrompt ? `<p class="quiz-subprompt">${escapeHtml(q.subPrompt)}</p>` : ''}`;

  stage.innerHTML = `
    <div class="review-quiz-box">
      ${topRow}
      ${promptHtml}
      <div class="quiz-options">
        ${q.choices
          .map(
            (c, i) =>
              `<button type="button" class="quiz-option-btn" data-dr-opt="${i}"><span class="quiz-option-key">${String.fromCharCode(65 + i)}</span><span>${escapeHtml(c.text)}</span></button>`
          )
          .join('')}
      </div>
      <div id="dr-feedback"></div>
    </div>`;

  if (q.type === 'listening') speakWithUserPrefs(q.entry.w);
  $('#btn-drill-exit')?.addEventListener('click', () => (stage.hidden = true));
  $('#btn-dr-speak')?.addEventListener('click', () => speakWithUserPrefs(q.entry.w));
  const opts = stage.querySelectorAll('[data-dr-opt]');
  opts.forEach((b) =>
    b.addEventListener('click', () => {
      if (app.drillAnswered) return;
      const idx = Number(b.dataset.drOpt);
      opts.forEach((o, i) => {
        o.disabled = true;
        if (q.choices[i].isCorrect) o.classList.add('is-correct');
        else if (i === idx) o.classList.add('is-wrong');
      });
      finishDrillItem(q, q.choices[idx].isCorrect, q.explain);
    })
  );
}

function finishDrillItem(q, isCorrect, explain) {
  app.drillAnswered = true;
  if (isCorrect) {
    app.drillCorrect++;
  } else {
    app.drillWrongWords.push(q.entry);
    recordWordFeedback(app.state, q.entry, 'hard', app.state.activeBookId);
  }
  const fb = $('#dr-feedback');
  fb.innerHTML = `
    <div class="review-result-banner ${isCorrect ? 'is-ok' : 'is-err'}">
      <strong>${isCorrect ? '✓ 回答正确' : '✕ 答错了（已记入错词待复习）'}</strong>
      <div style="font-size:0.85rem;">${escapeHtml(explain)}</div>
      <div class="review-result-actions">
        <button type="button" class="primary-btn btn-sm-pad" id="btn-dr-next">${app.drillIndex + 1 >= app.drillQuestions.length ? '查看成绩' : '下一题 →'}</button>
      </div>
    </div>`;
  $('#btn-dr-next')?.addEventListener('click', () => {
    app.drillIndex++;
    renderDrillQuestion();
  });
}

/* ==========================================================================
   视图 3：统一个人中心（「我的」页面）
   ========================================================================== */
async function renderProfileView() {
  const prof = app.state.profile || {};
  const nick = prof.nickname || '词海行者';
  $('#profile-avatar').textContent = nick.slice(0, 1).toUpperCase();
  $('#profile-nickname-display').textContent = nick;
  $('#profile-goal-display').textContent = prof.goalTitle || '每日英语积累';

  // 考试倒计时
  const cdPill = $('#profile-countdown-pill');
  if (prof.examDate) {
    const diffDays = Math.ceil((new Date(`${prof.examDate}T00:00:00`) - new Date(new Date().toDateString())) / 86400000);
    cdPill.textContent = diffDays > 0 ? `距目标还有 ${diffDays} 天` : diffDays === 0 ? '今天就是目标日！' : `已过 ${Math.abs(diffDays)} 天`;
    cdPill.hidden = false;
  } else {
    cdPill.hidden = true;
  }

  const stats = getGlobalStats(app.state, app.currentBookWords);
  const streak = getStreakDays(app.state);

  $('#profile-kpi-strip').innerHTML = `
    <div class="kpi-card"><div class="kpi-label">连续打卡</div><div class="kpi-val is-terra">${streak} 天</div></div>
    <div class="kpi-card"><div class="kpi-label">今日到期复习</div><div class="kpi-val">${stats.dueToday} 词</div></div>
    <div class="kpi-card"><div class="kpi-label">累计学过词汇</div><div class="kpi-val">${stats.totalLearned}</div></div>
    <div class="kpi-card"><div class="kpi-label">长期牢记 / 斩词</div><div class="kpi-val">${stats.totalMastered}</div></div>
  `;

  // 5 阶段艾宾浩斯分布条
  $('#profile-book-ratio').textContent = `本库 ${stats.bookMastered + stats.bookLearning} / ${stats.bookTotal}`;
  const denom = Math.max(1, stats.totalLearned);
  const rows = [
    { label: '待重学', count: stats.totalHard, cls: 'lv-hard' },
    { label: '短期 (1天)', count: stats.stageShort, cls: 'lv-short' },
    { label: '巩固 (3-7天)', count: stats.stageMid, cls: 'lv-mid' },
    { label: '牢记 (15-30天)', count: stats.stageLong, cls: 'lv-long' },
    { label: '已斩词', count: stats.totalKilled, cls: 'lv-kill' },
  ];
  $('#profile-srs-bars').innerHTML = rows
    .map(
      (r) => `
      <div class="srs-row">
        <span>${r.label}</span>
        <div class="srs-track"><div class="srs-fill ${r.cls}" style="width:${Math.round((r.count / denom) * 100)}%"></div></div>
        <span class="srs-num">${r.count}</span>
      </div>`
    )
    .join('');

  // 近 14 天打卡热力格
  $('#profile-active-days').textContent = `累计 ${stats.activeDays} 天 · 最高测验 ${stats.bestQuiz}%`;
  const days = getRecent14Days(app.state);
  $('#heatmap-grid').innerHTML = days
    .map(
      (d) =>
        `<div class="heat-cell lv-${d.level}${d.isToday ? ' is-today' : ''}" title="${d.key}：学习 ${d.count} 词">${d.label.split('/')[1]}</div>`
    )
    .join('');

  // 未来 7 天到期复习预报
  const fc = getNext7DaysForecast(app.state);
  const maxFc = Math.max(5, ...fc.map((x) => x.count));
  $('#forecast-chart').innerHTML = fc
    .map((d, i) => {
      const hPct = Math.max(6, Math.round((d.count / maxFc) * 100));
      return `
        <div class="fc-col${i === 0 ? ' is-today' : ''}" title="${d.key} 预计到期 ${d.count} 词">
          <span class="fc-count">${d.count}</span>
          <div class="fc-bar" style="height:${hPct}%"></div>
          <span class="fc-label">${d.label}</span>
        </div>`;
    })
    .join('');

  // 词汇资产计数与列表
  renderProfileAssets();

  // 偏好设置同步
  $('#setting-goal-range').value = app.state.dailyGoal;
  $('#setting-goal-display').textContent = `${app.state.dailyGoal} 词 / 天`;
  $('#setting-review-limit').value = app.state.dailyReviewLimit || 30;
  $('#setting-review-limit-display').textContent = `${app.state.dailyReviewLimit || 30} 词 / 天`;
  for (const r of $$('input[name="reviewStyle"]')) r.checked = r.value === (app.state.reviewStyle || 'adaptive');
  for (const r of $$('input[name="orderMode"]')) r.checked = r.value === app.state.orderMode;
  for (const r of $$('input[name="fontScale"]')) r.checked = r.value === (app.state.fontScale || 'md');
  syncSchemeSettingsUI();
  $('#setting-offline-speech').checked = Boolean(app.state.offlineSpeechOnly);
  $('#setting-auto-speak').checked = Boolean(app.state.autoSpeak);
  $('#setting-hide-ex-cn').checked = Boolean(app.state.hideExampleCn);

  // 存储安全与云同步状态
  const health = await getStorageHealth();
  const lastBk = app.state.profile?.lastBackupAt ? formatTimeAgo(app.state.profile.lastBackupAt) : '尚未导出';
  $('#storage-health-badge').textContent = health.persisted ? '持久存储已授权' : '双写镜像保护';
  $('#storage-health-detail').textContent = `本地已存 ${stats.totalLearned} 词与 ${stats.notesCount} 条笔记（localStorage + IndexedDB 双写，已用约 ${health.usageKB} KB；上次手动导出：${lastBk}）。如清理浏览器「网站数据」仍会清空本地存储，建议开启下方个人云同步或定期导出 JSON。`;
  const persistBtn = $('#btn-request-persist');
  if (persistBtn) persistBtn.hidden = !health.supported || health.persisted;

  syncCloudUI();
}

function renderProfileAssets() {
  const allRecs = Object.entries(app.state.progress || {});
  const starred = allRecs.filter(([, r]) => r?.starred && r.snapshot);
  const lapses = allRecs
    .filter(([, r]) => r?.snapshot && r.status !== 'killed' && (r.status === 'hard' || (r.lapses || 0) > 0))
    .sort((a, b) => (b[1].lapses || 0) - (a[1].lapses || 0));
  const notes = Object.entries(app.state.notes || {});
  const killed = allRecs.filter(([, r]) => r?.status === 'killed');

  $('#cnt-asset-starred').textContent = starred.length;
  $('#cnt-asset-lapses').textContent = lapses.length;
  $('#cnt-asset-notes').textContent = notes.length;
  $('#cnt-asset-killed').textContent = killed.length;

  for (const t of $$('[data-asset-tab]')) {
    t.classList.toggle('is-active', t.dataset.assetTab === app.activeAssetTab);
  }

  const body = $('#asset-list-body');
  if (app.activeAssetTab === 'notes') {
    if (!notes.length) {
      body.innerHTML = `<div class="empty-state" style="grid-column:1/-1; padding:1.4rem;">还没有写过个人记忆笔记，在词卡下方「笔记」栏即可随手记录。</div>`;
      return;
    }
    body.innerHTML = notes
      .map(([w, text]) => {
        const snap = app.state.progress[w]?.snapshot;
        return `
          <div class="asset-item-card">
            <div class="asset-item-head">
              <span class="asset-item-word">${escapeHtml(snap?.w || w)}</span>
              <button type="button" class="text-link-btn" data-asset-lookup="${escapeHtml(snap?.w || w)}">查详情</button>
            </div>
            <div class="asset-item-note">${escapeHtml(text)}</div>
          </div>`;
      })
      .join('');
  } else if (app.activeAssetTab === 'killed') {
    if (!killed.length) {
      body.innerHTML = `<div class="empty-state" style="grid-column:1/-1; padding:1.4rem;">暂无已斩词。在词卡右上角「⋯ → 斩词」或按 X 键可永久跳过滚瓜烂熟的简单词。</div>`;
      return;
    }
    body.innerHTML = killed
      .map(([k, r]) => `
        <div class="asset-item-card">
          <div class="asset-item-head">
            <span class="asset-item-word">${escapeHtml(r.snapshot?.w || k)}</span>
            <button type="button" class="text-link-btn" data-restore-killed="${escapeHtml(k)}">撤销恢复</button>
          </div>
          <div class="asset-item-sub">${escapeHtml(r.snapshot?.tr?.[0]?.cn || '')}</div>
        </div>`)
      .join('');
  } else {
    const list = app.activeAssetTab === 'lapses' ? lapses : starred;
    if (!list.length) {
      body.innerHTML = `<div class="empty-state" style="grid-column:1/-1; padding:1.4rem;">${app.activeAssetTab === 'lapses' ? '目前没有错词记录，保持得很好！' : '生词本暂无收藏，在精学页点右上角星标即可收藏。'}</div>`;
      return;
    }
    body.innerHTML = list
      .slice(0, 60)
      .map(([, r]) => `
        <div class="asset-item-card">
          <div class="asset-item-head">
            <span class="asset-item-word">${escapeHtml(r.snapshot.w)}</span>
            <span class="hint-small">${r.lapses ? `遗忘 ${r.lapses} 次` : `Stage ${r.stage || 0}`}</span>
          </div>
          <div class="asset-item-sub">${escapeHtml(r.snapshot.tr?.[0]?.cn || '')}</div>
          <div><button type="button" class="text-link-btn" data-asset-lookup="${escapeHtml(r.snapshot.w)}">查看 / 朗读</button></div>
        </div>`)
      .join('');
  }

  body.querySelectorAll('[data-asset-lookup]').forEach((b) =>
    b.addEventListener('click', () => {
      speakWithUserPrefs(b.dataset.assetLookup);
      openLookupDialog(b.dataset.assetLookup);
    })
  );
  body.querySelectorAll('[data-restore-killed]').forEach((b) =>
    b.addEventListener('click', () => {
      restoreKilledWord(app.state, b.dataset.restoreKilled);
      renderProfileView();
      showToast(`已将「${b.dataset.restoreKilled}」恢复进学习计划`);
    })
  );
}

function syncCloudUI() {
  const cfg = app.syncCfg;
  for (const b of $$('[data-sync-provider]')) {
    b.classList.toggle('is-active', b.dataset.syncProvider === cfg.provider);
  }
  $('#sync-fields-gist').hidden = cfg.provider !== 'gist';
  $('#sync-fields-webdav').hidden = cfg.provider !== 'webdav';
  $('#sync-gist-token').value = cfg.gistToken || '';
  $('#sync-gist-id').value = cfg.gistId || '';
  $('#sync-webdav-url').value = cfg.webdavUrl || '';
  $('#sync-webdav-user').value = cfg.webdavUser || '';
  $('#sync-webdav-pass').value = cfg.webdavPass || '';
  $('#sync-auto-checkin').checked = Boolean(cfg.autoSyncOnCheckin);
  $('#sync-status-text').textContent = cfg.lastSyncAt
    ? `上次云端同步：${formatTimeAgo(cfg.lastSyncAt)}（通道：${cfg.provider === 'gist' ? 'GitHub 私有 Gist' : 'WebDAV'}）`
    : '凭证仅保存于你本机浏览器；合并按每词最新更新时间自动融合，不会覆盖丢记录。';
}

function readSyncCfgFromInputs() {
  app.syncCfg = {
    ...app.syncCfg,
    gistToken: $('#sync-gist-token').value.trim(),
    gistId: $('#sync-gist-id').value.trim(),
    webdavUrl: $('#sync-webdav-url').value.trim(),
    webdavUser: $('#sync-webdav-user').value.trim(),
    webdavPass: $('#sync-webdav-pass').value,
    autoSyncOnCheckin: $('#sync-auto-checkin').checked,
  };
  saveSyncConfig(app.syncCfg);
  return app.syncCfg;
}

async function maybeAutoCloudSync() {
  if (!app.syncCfg.autoSyncOnCheckin || !navigator.onLine) return;
  if (app.syncCfg.provider === 'gist' && !app.syncCfg.gistToken) return;
  if (app.syncCfg.provider === 'webdav' && !app.syncCfg.webdavUrl) return;
  try {
    const res = await pushToCloud(app.state, app.syncCfg);
    app.syncCfg = res.cfg;
  } catch (_) {}
}

/* ==========================================================================
   磨耳朵随身听
   ========================================================================== */
function waitMs(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function runWalkmanLoop(runId) {
  while (app.walkmanActive && app.walkmanRunId === runId && app.sessionItems.length) {
    if (app.walkmanPaused) {
      await waitMs(250);
      continue;
    }
    const item = app.sessionItems[app.currentIndex];
    if (!item) break;
    const entry = item.entry;
    $('#walkman-current-word').textContent = `${String(app.currentIndex + 1).padStart(2, '0')}. ${entry.w}`;
    $('#walkman-status-text').textContent = entry.tr?.[0]?.cn || '正在朗读...';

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
    await waitMs(1000);
    if (!app.walkmanActive || app.walkmanRunId !== runId) break;
    while (app.walkmanPaused && app.walkmanActive && app.walkmanRunId === runId) await waitMs(220);

    if (app.currentIndex + 1 < app.sessionItems.length) {
      app.currentIndex++;
    } else if ($('#chk-walkman-loop')?.checked) {
      app.currentIndex = 0;
    } else {
      stopWalkman();
      showToast('本轮磨耳朵连播已完成');
      break;
    }
    if (app.currentView === 'study') renderStudyView({ resetScroll: true });
  }
}

function startWalkman() {
  if (!app.sessionItems.length) return;
  app.walkmanActive = true;
  app.walkmanPaused = false;
  app.walkmanRunId++;
  const bar = $('#walkman-bar');
  bar.hidden = false;
  bar.classList.remove('is-paused');
  $('#btn-walkman-pause').textContent = '暂停';
  renderTopBarAndRibbon();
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
  renderTopBarAndRibbon();
  syncChromeHeightVar();
}

/* ==========================================================================
   视图切换 + 词库/查词/海报/欢迎弹窗
   ========================================================================== */
function switchView(view) {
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
  $('#view-profile').hidden = view !== 'profile';

  if (view === 'study') renderStudyView({ resetScroll: true });
  if (view === 'list') renderListView();
  if (view === 'profile') renderProfileView();
}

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
        ? `<img src="${escapeHtml(b.cover)}" alt="${escapeHtml(b.name)} 封面" loading="lazy">`
        : b.id === REVIEW_BOOK_ID
        ? `<div class="book-card-cover-placeholder"><span>★</span><small>REVIEW POOL</small></div>`
        : `<div class="book-card-cover-placeholder"><span>${escapeHtml((b.name || '词').slice(0, 2))}</span><small>CUSTOM DECK</small></div>`;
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
            <p class="book-card-sub">${escapeHtml(b.subtitle || '')}</p>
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

  grid.querySelectorAll('[data-del-book]').forEach((btn) =>
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const id = btn.dataset.delBook;
      await deleteCustomBook(id);
      app.bookWordsCache.delete(id);
      app.customBooksMeta = await listCustomBooksMeta();
      if (app.state.activeBookId === id) await selectBook(app.builtinCatalog[0]?.id || 'kaoyan');
      renderBooksCatalog();
      showToast('已删除自定义词库');
    })
  );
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
    hint.textContent = '未识别到有效英文词条，请检查格式。';
    return;
  }

  app.pendingImport = { words, detectedFormat };
  confirmBtn.disabled = false;
  const nameInput = $('#import-book-name');
  if (!nameInput.value.trim() && filename) nameInput.value = filename.replace(/\.[^.]+$/, '');

  const sampleList = words
    .slice(0, 5)
    .map((w) => `<li><strong>${escapeHtml(w.w)}</strong> ${w.us ? `/${escapeHtml(w.us)}/` : ''} — ${escapeHtml(w.tr?.[0]?.cn || w.tr?.[0]?.en || '')}</li>`)
    .join('');

  preview.innerHTML = `<div>已识别 <strong>${words.length.toLocaleString()}</strong> 个不重复词条（${escapeHtml(detectedFormat)}）：</div><ul class="import-preview-list">${sampleList}</ul>`;
  preview.hidden = false;
  hint.textContent = '确认后将存入浏览器 IndexedDB 离线使用。';
}

function searchLoadedDictionaries(query) {
  const q = String(query || '').trim().toLowerCase();
  const pools = [];
  for (const [bookId, words] of app.bookWordsCache.entries()) {
    pools.push({ bookName: getBookMetaById(bookId)?.name || bookId, bookId, words });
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
    detail.innerHTML = `<div class="empty-state">未在已加载词库中找到该词条。</div>`;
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
          <span class="queue-pill">${escapeHtml(bookName)}</span>
        </div>
      </div>
      <button type="button" class="ghost-btn btn-sm" id="btn-lk-star">${starred ? '★ 已收藏' : '☆ 加入生词本'}</button>
    </div>
    <ul class="meaning-list">${(item.tr || [])
      .map(
        (t) =>
          `<li class="meaning-item">${t.p ? `<span class="pos-badge">${escapeHtml(t.p)}</span>` : ''}<div class="meaning-text-wrap"><span class="meaning-cn">${escapeHtml(t.cn)}</span>${t.en ? `<span class="meaning-en">${escapeHtml(t.en)}</span>` : ''}</div></li>`
      )
      .join('')}</ul>
    ${item.rem ? `<div class="memory-callout">${escapeHtml(item.rem)}</div>` : ''}
    ${
      item.ex?.length
        ? `<div class="example-list">${item.ex
            .slice(0, 2)
            .map(([en, cn]) => `<div class="example-item"><div class="example-body"><div class="example-en">${highlightWordInSentence(en, item.w)}</div><div class="example-cn">${escapeHtml(cn)}</div></div></div>`)
            .join('')}</div>`
        : ''
    }`;

  detail.querySelectorAll('[data-lk-speak]').forEach((b) =>
    b.addEventListener('click', () => speakWithUserPrefs(item.w, b.dataset.lkSpeak))
  );
  $('#btn-lk-star')?.addEventListener('click', () => {
    const next = toggleWordStar(app.state, item, bookId);
    renderLookupDetail(hit);
    showToast(next ? `已将「${item.w}」加入生词本` : `已将「${item.w}」移出生词本`);
  });
}

function updateLookupResults(query) {
  const hits = searchLoadedDictionaries(query);
  const listEl = $('#lookup-results');
  if (!hits.length) {
    listEl.innerHTML = `<div class="empty-state" style="padding:1.4rem;">未找到 “${escapeHtml(query)}”</div>`;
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
  listEl.querySelectorAll('[data-lk-idx]').forEach((btn) =>
    btn.addEventListener('click', () => {
      listEl.querySelectorAll('.lookup-row-btn').forEach((b) => b.classList.remove('is-active'));
      btn.classList.add('is-active');
      renderLookupDetail(hits[Number(btn.dataset.lkIdx)]);
    })
  );
}

function openLookupDialog(initialQuery = '') {
  const loadedCount = [...app.bookWordsCache.values()].reduce((s, arr) => s + arr.length, 0);
  $('#lookup-scope-desc').textContent = `当前离线检索池已载入 ${loadedCount.toLocaleString()} 个词条。`;
  const input = $('#lookup-input');
  input.value = initialQuery;
  updateLookupResults(initialQuery);
  $('#dialog-lookup').showModal();
  setTimeout(() => input.focus(), 40);
}

function openWelcomeDialog(completionMessage = '') {
  const noteEl = $('#welcome-completion-note');
  if (completionMessage) {
    noteEl.textContent = completionMessage;
    noteEl.hidden = false;
    $('#dialog-welcome-title').textContent = '今日任务已完成 ✦';
  } else {
    noteEl.hidden = true;
    $('#dialog-welcome-title').textContent = '今日词笺 · 每日一句';
  }
  $('#dialog-welcome').showModal();
}

function openPosterDialog() {
  const meta = getBookMetaById(app.state.activeBookId);
  const dt = getDisplayDate();
  const doneCount = app.sessionItems.filter((x) => x.done).length;
  const uniqueWords = [...new Map(app.sessionItems.map((it) => [it.entry.w.toLowerCase(), it.entry])).values()];

  app.lastPosterUrl = renderCheckinPoster({
    dateEn: dt.en,
    dateCn: dt.cn,
    bookName: meta?.name || '每日英语',
    reviewed: doneCount,
    mastered: doneCount,
    total: app.sessionItems.length,
    streak: getStreakDays(app.state),
    quote: app.todayQuote,
    sampleWords: uniqueWords.slice(0, 4),
  });
  $('#poster-preview-img').src = app.lastPosterUrl;
  $('#dialog-poster').showModal();
}

/* ==========================================================================
   文件导出辅助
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
  const uniqueWords = [...new Map(app.sessionItems.map((it) => [it.entry.w.toLowerCase(), it.entry])).values()];
  const md = generateDailyMarkdown(meta?.name || '每日英语', uniqueWords, app.state);
  downloadTextFile(`daily-lexicon-${getTodayKey()}.md`, md, 'text/markdown;charset=utf-8');
  showToast('已导出今日精读笔记 (Markdown)');
}

function exportAllNotesMarkdown() {
  const entries = Object.entries(app.state.notes || {});
  if (!entries.length) {
    showToast('目前还没有个人笔记可导出');
    return;
  }
  const lines = [`# Daily Lexicon 我的全部词汇笔记 (${getTodayKey()})`, ''];
  entries.forEach(([w, note], i) => {
    const snap = app.state.progress[w]?.snapshot;
    lines.push(`## ${i + 1}. ${snap?.w || w}`);
    if (snap?.tr?.[0]?.cn) lines.push(`- 释义：${snap.tr[0].cn}`);
    lines.push(`- 笔记：${note}`, '');
  });
  downloadTextFile(`daily-lexicon-notes-${getTodayKey()}.md`, lines.join('\n'), 'text/markdown;charset=utf-8');
  showToast(`已导出 ${entries.length} 条个人笔记`);
}

function exportBackupJson() {
  app.state.profile = { ...(app.state.profile || {}), lastBackupAt: Date.now() };
  saveState(app.state);
  downloadTextFile(`daily-lexicon-backup-${getTodayKey()}.json`, JSON.stringify(app.state, null, 2), 'application/json;charset=utf-8');
  if (app.currentView === 'profile') renderProfileView();
  showToast('已导出学习进度备份文件');
}

/* ==========================================================================
   学习进度推进与当堂回炉逻辑
   ========================================================================== */
function stepWord(delta) {
  if (!app.sessionItems.length) return;
  stopSpeaking();
  app.currentIndex = (app.currentIndex + delta + app.sessionItems.length) % app.sessionItems.length;
  app.cardRevealed = false;
  app.meaningExpanded = false;
  renderStudyView({ resetScroll: true });
}

function findNextUndoneIndex(fromIdx) {
  const n = app.sessionItems.length;
  if (!n) return -1;
  // 1) 优先向后寻找尚未完成的词
  for (let i = fromIdx + 1; i < n; i++) {
    if (!app.sessionItems[i].done) return i;
  }
  // 2) 若后面都已完成，折回到开头检查是否有跳过/未学的词
  for (let i = 0; i < fromIdx; i++) {
    if (!app.sessionItems[i].done) return i;
  }
  // 3) 若只有当前词自己未完成
  if (!app.sessionItems[fromIdx]?.done) return fromIdx;
  return -1;
}

function advanceAfterFeedback() {
  const nextIdx = findNextUndoneIndex(app.currentIndex);
  if (nextIdx >= 0 && nextIdx !== app.currentIndex) {
    const wrapped = nextIdx < app.currentIndex;
    const remain = app.sessionItems.filter((it) => !it.done).length;
    app.currentIndex = nextIdx;
    app.cardRevealed = false;
    app.meaningExpanded = false;
    renderStudyView({ resetScroll: true });
    if (wrapped) {
      showToast(`前面还有 ${remain} 个词未完成，已自动跳回继续学习`);
    }
    return;
  }

  const allDone = app.sessionItems.length > 0 && app.sessionItems.every((it) => it.done);
  renderStudyView({ resetScroll: false });

  if (allDone) {
    if (app.completionCelebratedCount !== app.sessionItems.length) {
      app.completionCelebratedCount = app.sessionItems.length;
      maybeAutoCloudSync();
      const meta = getBookMetaById(app.state.activeBookId);
      openWelcomeDialog(`太棒了！你已完成「${meta?.name || '今日'}」全部 ${app.sessionItems.length} 项学习与回炉任务！`);
    } else {
      showToast('今日任务已全部完成！可点击「+5词」追加新词，或前往「词单与专项」抽测');
    }
  }
}

function handleCardAction(action) {
  const item = app.sessionItems[app.currentIndex];
  if (!item) return;
  const entry = item.entry;

  if (action === 'killed') {
    recordWordFeedback(app.state, entry, 'killed', app.state.activeBookId);
    app.sessionItems.splice(app.currentIndex, 1);
    showToast(`已斩词「${entry.w}」（永久跳过，可在「我的 → 已斩词」撤销）`);
    if (app.currentIndex >= app.sessionItems.length) app.currentIndex = Math.max(0, app.sessionItems.length - 1);
    app.cardRevealed = false;
    app.meaningExpanded = false;
    renderStudyView({ resetScroll: true });
    return;
  }

  // 防重复点击：当前项本轮已完成且再次点「记住了」，不重复写入记录，直接跳至下一个未完成词
  if (action === 'remember' && item.done) {
    const nextIdx = findNextUndoneIndex(app.currentIndex);
    if (nextIdx >= 0 && nextIdx !== app.currentIndex) {
      app.currentIndex = nextIdx;
      app.cardRevealed = false;
      app.meaningExpanded = false;
      renderStudyView({ resetScroll: true });
      showToast('该词本轮已记录过，已跳至下一个未学词');
    } else {
      showToast('今日全部词汇均已完成，无需重复记录');
    }
    return;
  }

  const updated = recordWordFeedback(app.state, entry, action, app.state.activeBookId);

  if (action === 'hard') {
    item.done = false;
    insertRequeueItem(entry, 'hard', 'meaning');
    showToast('已标记不认识 · 3 词后当堂回炉检验');
  } else if (action === 'fuzzy') {
    item.done = false;
    insertRequeueItem(entry, 'fuzzy', 'listening');
    showToast('已标记模糊 · 本轮末尾听音再测');
  } else {
    item.done = true;
    const days = SRS_INTERVALS[updated.stage] || 1;
    showToast(
      updated.duplicateIgnored
        ? `「${entry.w}」今日已记录过（Stage ${updated.stage}）`
        : `已记住 · Stage ${updated.stage}（${days} 天后自动复习）`
    );
  }

  renderTopBarAndRibbon();
  advanceAfterFeedback();
}

/* ==========================================================================
   事件绑定
   ========================================================================== */
function bindEvents() {
  for (const tab of $$('.view-tab')) tab.addEventListener('click', () => switchView(tab.dataset.view));
  for (const mb of $$('[data-mob-view]')) mb.addEventListener('click', () => switchView(mb.dataset.mobView));

  bindPopoverPositioning('btn-card-tools', 'popover-card-tools', true);

  $('#btn-open-books').addEventListener('click', () => openBooksDialog('catalog'));
  $('#btn-profile-books').addEventListener('click', () => openBooksDialog('catalog'));
  $('#btn-open-lookup').addEventListener('click', () => openLookupDialog(''));
  $('#btn-mob-lookup').addEventListener('click', () => openLookupDialog(''));
  $('#btn-theme-toggle').addEventListener('click', toggleTwoStateTheme);

  // 词卡星标
  $('#btn-star-word').addEventListener('click', () => {
    const item = app.sessionItems[app.currentIndex];
    if (!item) return;
    const starred = toggleWordStar(app.state, item.entry, app.state.activeBookId);
    const btn = $('#btn-star-word');
    btn.classList.toggle('is-starred', starred);
    btn.setAttribute('aria-pressed', String(starred));
    showToast(starred ? `已收藏「${item.entry.w}」至生词本` : `已将「${item.entry.w}」移出生词本`);
  });

  // 词卡右上角「⋯」更多菜单事件
  $('#btn-menu-walkman').addEventListener('click', () => {
    hidePopoverSafe('popover-card-tools');
    if (app.walkmanActive) stopWalkman();
    else startWalkman();
  });
  $('#btn-menu-rate').addEventListener('click', () => {
    app.state.rate = Number(app.state.rate) === 1 ? 0.75 : 1;
    saveState(app.state);
    renderTopBarAndRibbon();
    showToast(`朗读语速已切换为 ${app.state.rate}x`);
  });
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
  $('#btn-menu-focus').addEventListener('click', () => {
    hidePopoverSafe('popover-card-tools');
    setFocusMode(!app.focusMode);
  });
  $('#btn-menu-kill-word').addEventListener('click', () => {
    hidePopoverSafe('popover-card-tools');
    handleCardAction('killed');
  });
  $('#btn-menu-enrich').addEventListener('click', async () => {
    hidePopoverSafe('popover-card-tools');
    const item = app.sessionItems[app.currentIndex];
    if (!item) return;
    if (!navigator.onLine) {
      showToast('当前离线，联网后可使用在线词典补全');
      return;
    }
    showToast(`正在联网补全「${item.entry.w}」...`);
    try {
      item.entry = await enrichWordOnline(item.entry);
      renderStudyView({ resetScroll: false });
      showToast(`已补全「${item.entry.w}」`);
    } catch (err) {
      showToast(err.message || '补全失败');
    }
  });
  $('#btn-menu-next-batch').addEventListener('click', async () => {
    hidePopoverSafe('popover-card-tools');
    if (app.state.activeBookId === REVIEW_BOOK_ID) return;
    await selectBook(app.state.activeBookId, { forceNewBatch: true });
    showToast('已抽取新一批今日新词');
  });
  $('#btn-menu-export-md').addEventListener('click', () => {
    hidePopoverSafe('popover-card-tools');
    exportTodayMarkdown();
  });
  $('#btn-menu-shortcuts').addEventListener('click', () => {
    hidePopoverSafe('popover-card-tools');
    $('#dialog-shortcuts').showModal();
  });

  // 底部反馈与切词
  $('#btn-prev-word').addEventListener('click', () => stepWord(-1));
  $('#btn-next-word').addEventListener('click', () => stepWord(1));
  for (const btn of $$('#mastery-actions .mastery-btn')) {
    btn.addEventListener('click', () => handleCardAction(btn.dataset.action));
  }

  // 追加 5 词
  $('#btn-add-more-words').addEventListener('click', () => {
    if (app.state.activeBookId === REVIEW_BOOK_ID) return;
    const planKey = `${getTodayKey()}_${app.state.activeBookId}`;
    const plan = app.state.dailyPlans[planKey] || { batch: 0, extra: 0, wordKeys: null };
    plan.extra = (plan.extra || 0) + 5;
    app.state.dailyPlans[planKey] = plan;
    saveState(app.state);
    const built = buildTodayStudySession(app.state, app.state.activeBookId, app.currentBookWords, false);
    const existingSet = new Set(app.sessionItems.map((it) => it.entry.w.toLowerCase()));
    let added = 0;
    for (const ni of built.newQueue) {
      if (!existingSet.has(ni.entry.w.toLowerCase())) {
        app.sessionItems.push(ni);
        added++;
      }
    }
    renderDailyRail();
    renderTopBarAndRibbon();
    showToast(added ? `已追加 ${added} 个新词` : '本词库新词已全部在队列中');
  });

  // 手机左右滑动切词
  const cardEl = $('#word-card');
  let tx = 0;
  let ty = 0;
  cardEl.addEventListener('touchstart', (e) => {
    tx = e.changedTouches[0].clientX;
    ty = e.changedTouches[0].clientY;
  }, { passive: true });
  cardEl.addEventListener('touchend', (e) => {
    const dx = e.changedTouches[0].clientX - tx;
    const dy = e.changedTouches[0].clientY - ty;
    if (Math.abs(dx) > 65 && Math.abs(dx) > Math.abs(dy) * 1.5) stepWord(dx < 0 ? 1 : -1);
  }, { passive: true });

  // 磨耳朵按钮
  $('#btn-walkman-pause').addEventListener('click', () => {
    app.walkmanPaused = !app.walkmanPaused;
    $('#walkman-bar').classList.toggle('is-paused', app.walkmanPaused);
    $('#btn-walkman-pause').textContent = app.walkmanPaused ? '继续' : '暂停';
    if (app.walkmanPaused) stopSpeaking();
  });
  $('#btn-walkman-stop').addEventListener('click', stopWalkman);

  // 词单与专项强化
  for (const btn of $$('[data-start-drill]')) {
    btn.addEventListener('click', () => startDrill(btn.dataset.startDrill));
  }
  $('#list-search-input').addEventListener('input', (e) => {
    app.listSearch = e.target.value;
    renderListView();
  });
  for (const chip of $$('#view-list [data-filter]')) {
    chip.addEventListener('click', () => {
      app.listFilter = chip.dataset.filter;
      for (const c of $$('#view-list [data-filter]')) c.classList.toggle('is-active', c === chip);
      renderListView();
    });
  }
  $('#chk-list-mask').addEventListener('change', (e) => {
    app.listMask = e.target.checked;
    renderListView();
  });

  // 个人中心：档案编辑 / 海报 / 欢迎 / 资产标签 / 偏好 / 云同步
  $('#btn-edit-profile').addEventListener('click', () => {
    const form = $('#profile-edit-form');
    const open = form.hidden;
    form.hidden = !open;
    if (open) {
      $('#input-profile-nickname').value = app.state.profile?.nickname || '';
      $('#input-profile-goal').value = app.state.profile?.goalTitle || '';
      $('#input-profile-exam-date').value = app.state.profile?.examDate || '';
      $('#input-profile-nickname').focus();
    }
  });
  $('#btn-save-profile').addEventListener('click', () => {
    app.state.profile = {
      ...(app.state.profile || {}),
      nickname: $('#input-profile-nickname').value.trim() || '词海行者',
      goalTitle: $('#input-profile-goal').value.trim() || '每日英语积累',
      examDate: $('#input-profile-exam-date').value || '',
    };
    saveState(app.state);
    $('#profile-edit-form').hidden = true;
    renderProfileView();
    showToast('个人学习档案已更新');
  });

  $('#btn-open-poster').addEventListener('click', openPosterDialog);
  $('#btn-open-welcome').addEventListener('click', () => openWelcomeDialog(''));
  $('#btn-speak-quote').addEventListener('click', () => speakWithUserPrefs(app.todayQuote.en));
  $('#btn-welcome-drill').addEventListener('click', () => {
    $('#dialog-welcome').close();
    switchView('list');
    startDrill('listening');
  });
  $('#btn-welcome-poster').addEventListener('click', () => {
    $('#dialog-welcome').close();
    openPosterDialog();
  });
  $('#btn-download-poster').addEventListener('click', () => {
    if (!app.lastPosterUrl) return;
    const a = document.createElement('a');
    a.href = app.lastPosterUrl;
    a.download = `daily-lexicon-checkin-${getTodayKey()}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    showToast('高清打卡海报已保存');
  });

  for (const t of $$('[data-asset-tab]')) {
    t.addEventListener('click', () => {
      app.activeAssetTab = t.dataset.assetTab;
      renderProfileAssets();
    });
  }
  $('#btn-study-review-pool').addEventListener('click', async () => {
    await selectBook(REVIEW_BOOK_ID);
    switchView('study');
  });
  $('#btn-export-all-notes').addEventListener('click', exportAllNotesMarkdown);

  // 偏好滑块与单选
  $('#setting-goal-range').addEventListener('input', (e) => {
    $('#setting-goal-display').textContent = `${e.target.value} 词 / 天`;
  });
  $('#setting-goal-range').addEventListener('change', async (e) => {
    app.state.dailyGoal = Number(e.target.value);
    saveState(app.state);
    await selectBook(app.state.activeBookId);
    showToast(`每日新词目标已设为 ${app.state.dailyGoal} 词`);
  });
  $('#setting-review-limit').addEventListener('input', (e) => {
    $('#setting-review-limit-display').textContent = `${e.target.value} 词 / 天`;
  });
  $('#setting-review-limit').addEventListener('change', async (e) => {
    app.state.dailyReviewLimit = Number(e.target.value);
    saveState(app.state);
    await selectBook(app.state.activeBookId);
    showToast(`每日复习上限已设为 ${app.state.dailyReviewLimit} 词`);
  });
  for (const r of $$('input[name="reviewStyle"]')) {
    r.addEventListener('change', async (e) => {
      app.state.reviewStyle = e.target.value;
      saveState(app.state);
      await selectBook(app.state.activeBookId);
      showToast('已更新到期复习检验模式');
    });
  }
  for (const r of $$('input[name="orderMode"]')) {
    r.addEventListener('change', async (e) => {
      app.state.orderMode = e.target.value;
      saveState(app.state);
      await selectBook(app.state.activeBookId, { forceNewBatch: true });
      showToast(e.target.value === 'shuffle' ? '已切换为每日稳定乱序' : '已切换为高频顺序推进');
    });
  }
  for (const r of $$('input[name="colorScheme"]')) r.addEventListener('change', (e) => setThreeStateTheme(e.target.value));
  for (const r of $$('input[name="fontScale"]')) {
    r.addEventListener('change', (e) => {
      app.state.fontScale = e.target.value;
      saveState(app.state);
      applyFontScale(e.target.value);
    });
  }
  schemeMedia.addEventListener('change', syncSchemeSettingsUI);
  window.addEventListener('storage', (e) => {
    if (e.key === 'color-scheme') applySchemeToDom(getStoredScheme());
  });
  $('#setting-offline-speech').addEventListener('change', (e) => {
    app.state.offlineSpeechOnly = e.target.checked;
    saveState(app.state);
  });
  $('#setting-auto-speak').addEventListener('change', (e) => {
    app.state.autoSpeak = e.target.checked;
    saveState(app.state);
  });
  $('#setting-hide-ex-cn').addEventListener('change', (e) => {
    app.state.hideExampleCn = e.target.checked;
    saveState(app.state);
  });

  // 持久存储 & 本地导出/恢复 & PWA
  $('#btn-request-persist').addEventListener('click', async () => {
    const granted = await requestPersistentStorage();
    renderProfileView();
    showToast(granted ? '已获浏览器持久存储授权，不易被系统自动回收' : '当前浏览器未授予持久权限，建议配合云同步或定时导出备份');
  });
  $('#btn-export-backup').addEventListener('click', exportBackupJson);
  $('#btn-import-backup').addEventListener('click', () => $('#backup-file-input').click());
  $('#backup-file-input').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      app.state = mergeStates(app.state, parsed.state || parsed);
      saveState(app.state);
      await selectBook(app.state.activeBookId);
      renderProfileView();
      showToast('已智能合并恢复学习记录');
    } catch (err) {
      showToast(`恢复失败：${err.message}`);
    } finally {
      e.target.value = '';
    }
  });
  $('#btn-cache-all-offline').addEventListener('click', cacheAllBooksOffline);
  $('#btn-pwa-install').addEventListener('click', async () => {
    if (!app.deferredInstallPrompt) return;
    app.deferredInstallPrompt.prompt();
    await app.deferredInstallPrompt.userChoice;
    app.deferredInstallPrompt = null;
    $('#btn-pwa-install').hidden = true;
  });

  // 方案 A：GitHub Gist / WebDAV 云同步
  for (const b of $$('[data-sync-provider]')) {
    b.addEventListener('click', () => {
      app.syncCfg.provider = b.dataset.syncProvider;
      saveSyncConfig(app.syncCfg);
      syncCloudUI();
    });
  }
  for (const id of ['sync-gist-token', 'sync-gist-id', 'sync-webdav-url', 'sync-webdav-user', 'sync-webdav-pass', 'sync-auto-checkin']) {
    $(`#${id}`).addEventListener('change', readSyncCfgFromInputs);
  }
  $('#btn-cloud-push').addEventListener('click', async () => {
    const cfg = readSyncCfgFromInputs();
    const btn = $('#btn-cloud-push');
    btn.disabled = true;
    btn.textContent = '上传中...';
    try {
      const res = await pushToCloud(app.state, cfg);
      app.syncCfg = res.cfg;
      syncCloudUI();
      showToast(cfg.provider === 'gist' ? `已上传私有 Gist（ID：${res.cfg.gistId.slice(0, 8)}…）` : '已成功上传至 WebDAV');
    } catch (err) {
      $('#sync-status-text').textContent = err.message;
      showToast(err.message);
    } finally {
      btn.disabled = false;
      btn.textContent = '立即上传云端';
    }
  });
  $('#btn-cloud-pull').addEventListener('click', async () => {
    const cfg = readSyncCfgFromInputs();
    const btn = $('#btn-cloud-pull');
    btn.disabled = true;
    btn.textContent = '拉取中...';
    try {
      const res = await pullFromCloud(cfg);
      app.syncCfg = res.cfg;
      app.state = mergeStates(app.state, res.remoteState);
      saveState(app.state);
      await selectBook(app.state.activeBookId);
      renderProfileView();
      showToast('已从云端拉取并智能合并进度！');
    } catch (err) {
      $('#sync-status-text').textContent = err.message;
      showToast(err.message);
    } finally {
      btn.disabled = false;
      btn.textContent = '从云端拉取合并';
    }
  });

  // 词库导入弹窗
  for (const btn of $$('[data-dialog-tab]')) btn.addEventListener('click', () => switchDialogTab(btn.dataset.dialogTab));
  const dropzone = $('#import-dropzone');
  const fileInput = $('#import-file-input');
  $('#btn-pick-file').addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    $('#import-textarea').value = text.length > 30000 ? `${text.slice(0, 30000)}\n...（已后台完整读取）` : text;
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
    $('#import-textarea').value = text.length > 30000 ? `${text.slice(0, 30000)}\n...（已后台完整读取）` : text;
    previewImportContent(text, file.name);
  });
  $('#import-textarea').addEventListener('input', (e) => previewImportContent(e.target.value, ''));
  $('#btn-fill-sample').addEventListener('click', () => {
    const sample = [
      'resilient\tadj. 有弹性的；能迅速恢复的',
      'pragmatic\tadj. 务实的，实用主义的',
      'ubiquitous\tadj. 无处不在的，普遍存在的',
      'alleviate\tvt. 减轻，缓和',
      'meticulous\tadj. 一丝不苟的',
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

  $('#lookup-input').addEventListener('input', (e) => updateLookupResults(e.target.value));

  const headerEl = document.querySelector('.chrome-header');
  if (headerEl && typeof ResizeObserver !== 'undefined') new ResizeObserver(syncChromeHeightVar).observe(headerEl);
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
    if (app.currentView !== 'study' || !app.sessionItems.length) return;

    // 复习答题态支持 1-4 / A-D 速选与 Enter 进下一词
    if (app.activeReviewQ) {
      if (e.key === 'Enter' && app.activeReviewAnswered) {
        e.preventDefault();
        advanceAfterFeedback();
        return;
      }
      if (!app.activeReviewAnswered && app.activeReviewQ.type !== 'dictation') {
        const keyMap = { '1': 0, '2': 1, '3': 2, '4': 3, a: 0, b: 1, c: 2, d: 3, A: 0, B: 1, C: 2, D: 3 };
        if (e.key in keyMap) {
          const btn = document.querySelector(`[data-rv-opt="${keyMap[e.key]}"]`);
          if (btn && !btn.disabled) {
            e.preventDefault();
            btn.click();
          }
          return;
        }
      }
      if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        speakWithUserPrefs(app.sessionItems[app.currentIndex].entry.w);
      }
      return;
    }

    if (e.key === 'ArrowRight') {
      e.preventDefault();
      stepWord(1);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      stepWord(-1);
    } else if (e.key === 'r' || e.key === 'R') {
      e.preventDefault();
      speakWithUserPrefs(app.sessionItems[app.currentIndex].entry.w);
    } else if (e.key === ' ') {
      if (app.state.maskMeaning) {
        e.preventDefault();
        app.cardRevealed = !app.cardRevealed;
        renderStudyView({ resetScroll: false });
      }
    } else if (e.key === '1') {
      e.preventDefault();
      handleCardAction('hard');
    } else if (e.key === '2') {
      e.preventDefault();
      handleCardAction('fuzzy');
    } else if (e.key === '3') {
      e.preventDefault();
      handleCardAction('remember');
    } else if (e.key === 's' || e.key === 'S') {
      e.preventDefault();
      $('#btn-star-word')?.click();
    } else if (e.key === 'x' || e.key === 'X') {
      e.preventDefault();
      handleCardAction('killed');
    }
  });
}

/* ==========================================================================
   启动入口（含 IndexedDB 镜像防丢自恢复）
   ========================================================================== */
async function init() {
  installDialogLightDismissFallback();
  syncSchemeSettingsUI();
  registerPWA();
  bindEvents();
  syncChromeHeightVar();

  try {
    const hydrated = await hydrateStateWithMirror(app.state);
    app.state = hydrated.state;
    applyFontScale(app.state.fontScale || 'md');
    if (hydrated.recoveredFromMirror) {
      showToast('检测到本地缓存被清理，已自动从 IndexedDB 镜像恢复学习进度！');
    }
    await loadCatalog();
    await selectBook(app.state.activeBookId);
  } catch (err) {
    console.error(err);
    $('#loading-panel').hidden = false;
    $('#loading-text').textContent = `初始化失败：${err.message}`;
  }
}

init();
