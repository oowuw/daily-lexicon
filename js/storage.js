/**
 * 艾宾浩斯 SRS 记忆调度、个人档案、双队列任务（到期复习 + 新词）、笔记与备份管理
 */

import { loadStateSnapshot, saveStateSnapshot } from './db.js';

const STORAGE_KEY = 'daily_lexicon_state_v1';

// 5 阶段艾宾浩斯间隔（天）：Stage 1=1天, 2=3天, 3=7天, 4=15天, 5=30天
export const SRS_INTERVALS = [0, 1, 3, 7, 15, 30];

export function getTodayKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysKey(days, baseDate = new Date()) {
  const d = new Date(baseDate);
  d.setDate(d.getDate() + days);
  return getTodayKey(d);
}

export function getDisplayDate(date = new Date()) {
  const weekdays = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];
  const months = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  return {
    en: `${months[date.getMonth()]} ${String(date.getDate()).padStart(2, '0')}`,
    cn: `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日 · ${weekdays[date.getDay()]}`,
  };
}

const DEFAULT_STATE = {
  schemaVersion: 2,
  activeBookId: 'kaoyan',
  dailyGoal: 15, // 每日新词目标
  dailyReviewLimit: 30, // 每日到期复习上限
  reviewStyle: 'adaptive', // 'adaptive'(阶梯多模态) | 'listening'(优先听音选义) | 'meaning'(优先看词选义) | 'card'(仅词卡回忆)
  orderMode: 'core', // 'core' | 'shuffle'
  accent: 'us',
  rate: 1.0,
  fontScale: 'md', // 'md' | 'lg' | 'xl'
  autoSpeak: false,
  offlineSpeechOnly: window.location.protocol === 'file:',
  maskMeaning: false,
  hideExampleCn: false,
  showTypingPractice: false,
  // 个人中心档案
  profile: {
    nickname: '词海行者',
    goalTitle: '考研 / 四六级英语通关',
    examDate: '', // YYYY-MM-DD 可选考试倒计时
    lastBackupAt: 0,
  },
  // 词汇记忆状态表：
  // { [wordLower]: { stage:0..5, status:'new'|'hard'|'fuzzy'|'review'|'mastered'|'killed', nextReview, reps, lapses, starred, bookId, updatedAt, snapshot } }
  progress: {},
  // 个人记忆笔记：{ [wordLower]: string }
  notes: {},
  // 每日新词计划缓存：{ [`${date}_${bookId}`]: { batch, extra, wordKeys } }
  dailyPlans: {},
  // 每日打卡记录：{ [YYYY-MM-DD]: { reviewed, mastered, quizDone, quizScore, bookId } }
  checkins: {},
};

function migrateProgressRecords(progress = {}) {
  const today = getTodayKey();
  const next = {};
  for (const [key, rec] of Object.entries(progress)) {
    if (!rec || typeof rec !== 'object') continue;
    let stage = typeof rec.stage === 'number' ? rec.stage : null;
    if (stage === null) {
      if (rec.status === 'mastered') stage = Math.min(5, Math.max(1, rec.reps || 1));
      else if (rec.status === 'fuzzy') stage = 1;
      else stage = 0;
    }
    let nextReview = rec.nextReview;
    if (!nextReview) {
      if (rec.status === 'killed') nextReview = '9999-12-31';
      else if (stage > 0) nextReview = addDaysKey(SRS_INTERVALS[Math.min(5, stage)] || 1);
      else nextReview = today;
    }
    next[key] = {
      ...rec,
      stage,
      lapses: rec.lapses || 0,
      reps: rec.reps || 0,
      nextReview,
    };
  }
  return next;
}

export function normalizeState(raw) {
  const base = structuredClone(DEFAULT_STATE);
  if (!raw || typeof raw !== 'object') return base;
  return {
    ...base,
    ...raw,
    schemaVersion: 2,
    profile: { ...base.profile, ...(raw.profile || {}) },
    progress: migrateProgressRecords(raw.progress || {}),
    notes: raw.notes || {},
    dailyPlans: raw.dailyPlans || {},
    checkins: raw.checkins || {},
  };
}

export function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return structuredClone(DEFAULT_STATE);
    return normalizeState(JSON.parse(raw));
  } catch (_) {
    return structuredClone(DEFAULT_STATE);
  }
}

/** 若 localStorage 被清空但 IndexedDB 镜像仍在，启动时自动抢救恢复 */
export async function hydrateStateWithMirror(currentState) {
  const hasLocalData =
    Object.keys(currentState.progress || {}).length > 0 ||
    Object.keys(currentState.checkins || {}).length > 0 ||
    Object.keys(currentState.notes || {}).length > 0;
  if (hasLocalData) return { state: currentState, recoveredFromMirror: false };

  const snap = await loadStateSnapshot();
  if (snap && (Object.keys(snap.progress || {}).length > 0 || Object.keys(snap.checkins || {}).length > 0)) {
    const restored = normalizeState(snap);
    saveState(restored, { skipMirror: true });
    return { state: restored, recoveredFromMirror: true };
  }
  return { state: currentState, recoveredFromMirror: false };
}

let mirrorTimer = null;
export function saveState(state, { skipMirror = false } = {}) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (err) {
    console.warn('保存 localStorage 失败:', err);
  }
  if (!skipMirror) {
    clearTimeout(mirrorTimer);
    mirrorTimer = setTimeout(() => {
      saveStateSnapshot(state);
    }, 350);
  }
}

function seededHash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * 真正生效的艾宾浩斯双队列调度：
 *  1. 到期复习队列（due）：包含所有非斩词且 nextReview <= today 的词（包括之前点过“已掌握/记住了”但已到复习周期的词！）
 *  2. 今日新词队列（new）：从未学过的词（排除已斩词）中按顺序或稳定乱序抽取 dailyGoal 个
 * 返回统一学习任务项：{ entry, kind: 'due' | 'new' | 'requeue', quizType?: 'meaning'|'listening'|'cloze'|'dictation', sessionPassed?: boolean }
 */
export function buildTodayStudySession(state, bookId, allWords, forceNewBatch = false) {
  const today = getTodayKey();
  const planKey = `${today}_${bookId}`;
  const existing = state.dailyPlans[planKey] || { batch: 0, extra: 0, wordKeys: null };

  if (forceNewBatch) {
    existing.batch = (existing.batch || 0) + 1;
    existing.wordKeys = null;
  }

  const byKey = new Map();
  for (const item of allWords) {
    byKey.set(item.w.toLowerCase(), item);
  }

  // 1) 收集当前词库中全部到期需要复习的词（真正修复“已掌握不再复习”的漏洞！）
  const dueEntries = [];
  const untouched = [];

  for (const item of allWords) {
    const key = item.w.toLowerCase();
    const p = state.progress[key];
    if (!p || p.status === 'new') {
      untouched.push(item);
      continue;
    }
    if (p.status === 'killed') continue; // 斩词永久跳过

    // 只要不是斩词，且到期日期 <= 今天（包括已掌握到达 1/3/7/15/30 天节点，以及 hard/fuzzy），全部进入今日到期复习！
    if (!p.nextReview || p.nextReview <= today) {
      dueEntries.push({
        entry: item,
        priority: p.status === 'hard' ? 0 : p.status === 'fuzzy' ? 1 : 2,
        nextReview: p.nextReview || today,
        stage: p.stage || 0,
      });
    }
  }

  dueEntries.sort((a, b) => a.priority - b.priority || a.nextReview.localeCompare(b.nextReview));
  const reviewLimit = Math.max(5, Number(state.dailyReviewLimit) || 30);
  const dueQueue = dueEntries.slice(0, reviewLimit).map((d) => ({
    entry: d.entry,
    kind: 'due',
    quizType: pickReviewModeForWord(state, d.entry, d.stage),
  }));

  const dueKeySet = new Set(dueQueue.map((x) => x.entry.w.toLowerCase()));

  // 2) 构建今日新词队列
  const newTarget = Math.min(allWords.length, Math.max(1, (Number(state.dailyGoal) || 15) + (existing.extra || 0)));
  let newPicked = [];

  if (!forceNewBatch && Array.isArray(existing.wordKeys) && existing.wordKeys.length === newTarget) {
    const restored = existing.wordKeys
      .map((k) => byKey.get(k))
      .filter((item) => item && state.progress[item.w.toLowerCase()]?.status !== 'killed');
    if (restored.length === newTarget) {
      newPicked = restored;
    }
  }

  if (!newPicked.length) {
    const seedBase = `${today}_${bookId}_b${existing.batch}`;
    const sortPool = (pool) => {
      if (state.orderMode === 'shuffle' || existing.batch > 0) {
        return [...pool].sort((a, b) => seededHash(`${seedBase}_${a.w}`) - seededHash(`${seedBase}_${b.w}`));
      }
      return pool;
    };

    const pickedSet = new Set();
    const addFrom = (arr) => {
      for (const item of arr) {
        if (newPicked.length >= newTarget) break;
        const k = item.w.toLowerCase();
        if (!pickedSet.has(k) && !dueKeySet.has(k) && state.progress[k]?.status !== 'killed') {
          pickedSet.add(k);
          newPicked.push(item);
        }
      }
    };

    // 扩大目标时保留先前已选词
    if (!forceNewBatch && Array.isArray(existing.wordKeys) && existing.wordKeys.length < newTarget) {
      for (const k of existing.wordKeys) {
        const found = byKey.get(k);
        if (found && !pickedSet.has(k) && !dueKeySet.has(k) && state.progress[k]?.status !== 'killed') {
          pickedSet.add(k);
          newPicked.push(found);
        }
      }
    }

    addFrom(sortPool(untouched));
    // 若整本词库新词已全部背完，从其余未斩词补充练习
    if (newPicked.length < newTarget) {
      addFrom(sortPool(allWords));
    }

    existing.wordKeys = newPicked.map((x) => x.w.toLowerCase());
    state.dailyPlans[planKey] = existing;
    saveState(state);
  }

  const newQueue = newPicked
    .filter((item) => !dueKeySet.has(item.w.toLowerCase()))
    .map((entry) => {
      const p = state.progress[entry.w.toLowerCase()];
      const doneToday = Boolean(p && p.lastRememberDate === today && (p.status === 'review' || p.status === 'mastered'));
      return {
        entry,
        kind: 'new',
        done: doneToday,
      };
    });

  return {
    dueQueue,
    newQueue,
    allSessionItems: [...dueQueue, ...newQueue],
  };
}

/**
 * 按记忆阶段或用户偏好决定到期复习时的检验题型：
 * Stage 0/1: 看词选义 -> Stage 2: 听音选义 -> Stage 3: 语境填空 -> Stage 4/5: 听音拼写
 */
export function pickReviewModeForWord(state, entry, stage = 1) {
  const pref = state.reviewStyle || 'adaptive';
  if (pref === 'card') return 'card';
  if (pref === 'listening') return 'listening';
  if (pref === 'meaning') return 'meaning';

  // adaptive 阶梯多模态升级
  if (stage <= 1) return 'meaning';
  if (stage === 2) return 'listening';
  if (stage === 3) return entry.q || entry.ex?.length ? 'cloze' : 'listening';
  return 'dictation';
}

/**
 * 反馈记录：
 * - 'remember': 记住了（艾宾浩斯升级 Stage +1，安排 1/3/7/15/30 天后再次复习，绝不永久消失！）
 * - 'fuzzy': 有点模糊（Stage 回退，明日再见 + 当堂末尾回炉）
 * - 'hard': 不认识（重置 Stage=0，记入 lapses + 隔 2~3 词当堂立刻回炉）
 * - 'killed': 太简单斩词（永久跳过，可在个人中心撤销）
 */
export function recordWordFeedback(state, entry, action, bookId) {
  const key = entry.w.toLowerCase();
  const today = getTodayKey();
  const prev = state.progress[key] || {
    stage: 0,
    status: 'new',
    reps: 0,
    lapses: 0,
    starred: false,
    lastRememberDate: '',
    lastTouchDate: '',
  };

  // 幂等防重：同一词同一天内已经标记「记住了」且仍处于 review/mastered，不再重复升阶或重复累加记录
  if (
    (action === 'remember' || action === 'mastered') &&
    prev.lastRememberDate === today &&
    (prev.status === 'review' || prev.status === 'mastered')
  ) {
    return { ...prev, duplicateIgnored: true };
  }

  let stage = prev.stage || 0;
  let status = prev.status || 'new';
  let reps = prev.reps || 0;
  let lapses = prev.lapses || 0;
  let nextReview = today;
  let lastRememberDate = prev.lastRememberDate || '';

  if (action === 'killed') {
    status = 'killed';
    stage = 5;
    nextReview = '9999-12-31';
  } else if (action === 'remember' || action === 'mastered') {
    stage = Math.min(5, stage + 1);
    reps += 1;
    status = stage >= 4 ? 'mastered' : 'review';
    nextReview = addDaysKey(SRS_INTERVALS[stage] || 1);
    lastRememberDate = today;
  } else if (action === 'fuzzy') {
    stage = Math.max(1, stage - 1);
    status = 'fuzzy';
    nextReview = addDaysKey(1);
    lastRememberDate = '';
  } else if (action === 'hard') {
    stage = 0;
    lapses += 1;
    status = 'hard';
    nextReview = today;
    lastRememberDate = '';
  }

  const isFirstTouchToday = prev.lastTouchDate !== today;

  state.progress[key] = {
    ...prev,
    stage,
    status,
    reps,
    lapses,
    nextReview,
    lastRememberDate,
    lastTouchDate: today,
    bookId: bookId || prev.bookId || state.activeBookId,
    updatedAt: Date.now(),
    snapshot: entry,
  };

  const c = state.checkins[today] || { reviewed: 0, mastered: 0, quizDone: false, quizScore: 0, bookId };
  c.bookId = bookId || state.activeBookId;
  // 同一词同一天最多计入 1 次今日学习词数，彻底防止多次点击刷高计数
  if (isFirstTouchToday) {
    c.reviewed = (c.reviewed || 0) + 1;
  }
  if ((action === 'remember' || action === 'mastered') && prev.status !== 'mastered' && prev.status !== 'review') {
    c.mastered = (c.mastered || 0) + 1;
  }
  state.checkins[today] = c;
  saveState(state);
  return { ...state.progress[key], duplicateIgnored: false };
}

export function restoreKilledWord(state, wordKey) {
  const k = String(wordKey || '').toLowerCase();
  if (!state.progress[k]) return;
  state.progress[k].status = 'new';
  state.progress[k].stage = 0;
  state.progress[k].nextReview = getTodayKey();
  state.progress[k].updatedAt = Date.now();
  saveState(state);
}

export function toggleWordStar(state, entry, bookId) {
  const key = entry.w.toLowerCase();
  const prev = state.progress[key] || { stage: 0, status: 'new', reps: 0, lapses: 0, starred: false };
  const nextStar = !prev.starred;
  state.progress[key] = {
    ...prev,
    starred: nextStar,
    bookId: bookId || prev.bookId || state.activeBookId,
    updatedAt: Date.now(),
    snapshot: entry,
  };
  saveState(state);
  return nextStar;
}

export function setWordNote(state, word, noteText) {
  const key = String(word || '').trim().toLowerCase();
  if (!key) return;
  const clean = String(noteText || '').trim();
  if (clean) state.notes[key] = clean;
  else delete state.notes[key];
  saveState(state);
}

export function recordQuizResult(state, scorePercent, bookId) {
  const today = getTodayKey();
  const c = state.checkins[today] || { reviewed: 0, mastered: 0, quizDone: false, quizScore: 0, bookId };
  c.quizDone = true;
  c.quizScore = Math.max(c.quizScore || 0, scorePercent);
  c.bookId = bookId || state.activeBookId;
  state.checkins[today] = c;
  saveState(state);
}

export function getStreakDays(state) {
  let streak = 0;
  const cursor = new Date();
  const todayKey = getTodayKey(cursor);
  const isActiveDay = (key) => {
    const rec = state.checkins[key];
    return rec && ((rec.reviewed || 0) > 0 || rec.quizDone);
  };
  if (!isActiveDay(todayKey)) cursor.setDate(cursor.getDate() - 1);
  while (true) {
    const key = getTodayKey(cursor);
    if (isActiveDay(key)) {
      streak++;
      cursor.setDate(cursor.getDate() - 1);
    } else {
      break;
    }
  }
  return streak;
}

export function getRecent14Days(state) {
  const days = [];
  const base = new Date();
  for (let i = 13; i >= 0; i--) {
    const d = new Date(base);
    d.setDate(base.getDate() - i);
    const key = getTodayKey(d);
    const rec = state.checkins[key];
    const count = (rec?.reviewed || 0) + (rec?.quizDone ? 5 : 0);
    let level = 0;
    if (count >= 15) level = 3;
    else if (count >= 6) level = 2;
    else if (count > 0) level = 1;
    days.push({
      key,
      label: `${d.getMonth() + 1}/${d.getDate()}`,
      count: rec?.reviewed || 0,
      quizDone: Boolean(rec?.quizDone),
      level,
      isToday: i === 0,
    });
  }
  return days;
}

/** 未来 7 天到期复习预报（像墨墨背单词的复习负荷柱状图） */
export function getNext7DaysForecast(state) {
  const today = getTodayKey();
  const forecast = [];
  const base = new Date();
  const labels = ['今天', '明天', '后天'];

  for (let i = 0; i < 7; i++) {
    const d = new Date(base);
    d.setDate(base.getDate() + i);
    const key = getTodayKey(d);
    forecast.push({
      key,
      label: labels[i] || `${d.getMonth() + 1}/${d.getDate()}`,
      count: 0,
    });
  }

  for (const rec of Object.values(state.progress)) {
    if (!rec || rec.status === 'new' || rec.status === 'killed') continue;
    const nr = rec.nextReview || today;
    if (nr <= today) {
      forecast[0].count++;
    } else {
      const slot = forecast.find((f) => f.key === nr);
      if (slot) slot.count++;
    }
  }
  return forecast;
}

export function getReviewPoolWords(state) {
  const list = [];
  for (const rec of Object.values(state.progress)) {
    if (!rec?.snapshot || rec.status === 'killed') continue;
    if (rec.starred || rec.status === 'hard' || rec.status === 'fuzzy' || (rec.lapses || 0) > 0) {
      list.push(rec.snapshot);
    }
  }
  list.sort((a, b) => {
    const pa = state.progress[a.w.toLowerCase()];
    const pb = state.progress[b.w.toLowerCase()];
    return (pb?.updatedAt || 0) - (pa?.updatedAt || 0);
  });
  return list;
}

export function getGlobalStats(state, currentBookWords = []) {
  const today = getTodayKey();
  let stageShort = 0; // stage 1 (1d)
  let stageMid = 0; // stage 2-3 (3-7d)
  let stageLong = 0; // stage 4-5 (15-30d)
  let totalHard = 0;
  let totalKilled = 0;
  let dueToday = 0;
  let starred = 0;
  let totalLearned = 0;

  for (const rec of Object.values(state.progress)) {
    if (!rec) continue;
    if (rec.starred) starred++;
    if (rec.status === 'killed') {
      totalKilled++;
      totalLearned++;
      continue;
    }
    if (rec.status !== 'new') {
      totalLearned++;
      if (!rec.nextReview || rec.nextReview <= today) dueToday++;
    }
    if (rec.status === 'hard') totalHard++;
    else if (rec.stage === 1) stageShort++;
    else if (rec.stage === 2 || rec.stage === 3) stageMid++;
    else if (rec.stage >= 4) stageLong++;
  }

  let bookMastered = 0;
  let bookLearning = 0;
  for (const w of currentBookWords) {
    const p = state.progress[w.w.toLowerCase()];
    if (!p || p.status === 'new') continue;
    if (p.status === 'mastered' || p.status === 'killed') bookMastered++;
    else bookLearning++;
  }
  const bookTotal = currentBookWords.length;
  const bookNew = Math.max(0, bookTotal - bookMastered - bookLearning);

  const activeDays = Object.values(state.checkins).filter((c) => (c?.reviewed || 0) > 0 || c?.quizDone).length;
  const bestQuiz = Object.values(state.checkins).reduce((max, c) => Math.max(max, c?.quizScore || 0), 0);

  return {
    totalLearned,
    totalMastered: stageLong + totalKilled,
    stageShort,
    stageMid,
    stageLong,
    totalHard,
    totalKilled,
    dueToday,
    starred,
    activeDays,
    bestQuiz,
    notesCount: Object.keys(state.notes || {}).length,
    bookTotal,
    bookMastered,
    bookLearning,
    bookNew,
  };
}

/** 智能合并云端与本地学习档案（以最新 updatedAt 为准，打卡取较大值，绝不丢失双方数据） */
export function mergeStates(localRaw, remoteRaw) {
  const local = normalizeState(localRaw);
  const remote = normalizeState(remoteRaw);

  const mergedProgress = { ...local.progress };
  for (const [k, rRec] of Object.entries(remote.progress)) {
    const lRec = mergedProgress[k];
    if (!lRec || (rRec.updatedAt || 0) > (lRec.updatedAt || 0)) {
      mergedProgress[k] = { ...rRec, starred: Boolean(lRec?.starred || rRec.starred) };
    } else if (rRec.starred && !lRec.starred) {
      mergedProgress[k] = { ...lRec, starred: true };
    }
  }

  const mergedNotes = { ...remote.notes, ...local.notes };
  const mergedCheckins = { ...local.checkins };
  for (const [day, rDay] of Object.entries(remote.checkins)) {
    const lDay = mergedCheckins[day];
    if (!lDay) {
      mergedCheckins[day] = rDay;
    } else {
      mergedCheckins[day] = {
        reviewed: Math.max(lDay.reviewed || 0, rDay.reviewed || 0),
        mastered: Math.max(lDay.mastered || 0, rDay.mastered || 0),
        quizDone: Boolean(lDay.quizDone || rDay.quizDone),
        quizScore: Math.max(lDay.quizScore || 0, rDay.quizScore || 0),
        bookId: lDay.bookId || rDay.bookId,
      };
    }
  }

  return normalizeState({
    ...local,
    profile: { ...remote.profile, ...local.profile },
    progress: mergedProgress,
    notes: mergedNotes,
    checkins: mergedCheckins,
  });
}

export function generateDailyMarkdown(bookName, dailyWords, state) {
  const today = getTodayKey();
  const lines = [
    `# Daily Lexicon 每日词汇笔记 (${today})`,
    ``,
    `- **词库**：${bookName}`,
    `- **词汇数**：${dailyWords.length} 词`,
    ``,
    `---`,
    ``,
  ];
  dailyWords.forEach((item, idx) => {
    const key = item.w.toLowerCase();
    const p = state.progress[key];
    const note = state.notes?.[key];
    const tag =
      p?.status === 'killed'
        ? '⚡ 已斩词'
        : p?.status === 'mastered'
        ? `✅ 长期牢记 (下次 ${p.nextReview})`
        : p?.status === 'review'
        ? `🟢 巩固中 Stage ${p.stage} (下次 ${p.nextReview})`
        : p?.status === 'fuzzy'
        ? '🟡 模糊'
        : p?.status === 'hard'
        ? '🔴 待强化'
        : '⚪ 未学';
    lines.push(`## ${idx + 1}. ${item.w}  ${item.uk ? `/${item.uk}/` : ''}  ${tag}`);
    for (const t of item.tr || []) {
      lines.push(`- **${t.p || ''}** ${t.cn}${t.en ? ` — *${t.en}*` : ''}`);
    }
    if (item.rem) lines.push(`- **助记**：${item.rem}`);
    if (note) lines.push(`- **我的笔记**：${note}`);
    if (item.ph?.length) {
      lines.push(`- **搭配**：${item.ph.map(([a, b]) => `\`${a}\`（${b}）`).join('；')}`);
    }
    if (item.ex?.length) {
      lines.push(`- **例句**：${item.ex[0][0]}`);
      if (item.ex[0][1]) lines.push(`  > ${item.ex[0][1]}`);
    }
    lines.push('');
  });
  return lines.join('\n');
}
