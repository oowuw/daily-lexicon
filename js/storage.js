/**
 * 本地学习进度、每日词单调度、个人笔记、打卡统计与备份导出管理
 */

const STORAGE_KEY = 'daily_lexicon_state_v1';

export function getTodayKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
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
  activeBookId: 'kaoyan',
  dailyGoal: 15,
  orderMode: 'core', // 'core' 顺序高频推进 | 'shuffle' 每日稳定乱序
  accent: 'us', // 'us' | 'uk'
  rate: 1.0, // 0.75 | 1.0
  fontScale: 'md', // 'md' | 'lg' | 'xl'
  autoSpeak: false,
  offlineSpeechOnly: window.location.protocol === 'file:',
  maskMeaning: false,
  hideExampleCn: false,
  showTypingPractice: false,
  // 词条学习状态表
  progress: {},
  // 个人手写记忆笔记：{ [wordLower]: string }
  notes: {},
  // 每日词单批号与追加数
  dailyPlans: {},
  // 每日打卡记录
  checkins: {},
};

export function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return structuredClone(DEFAULT_STATE);
    const parsed = JSON.parse(raw);
    return {
      ...structuredClone(DEFAULT_STATE),
      ...parsed,
      progress: parsed.progress || {},
      notes: parsed.notes || {},
      dailyPlans: parsed.dailyPlans || {},
      checkins: parsed.checkins || {},
    };
  } catch (_) {
    return structuredClone(DEFAULT_STATE);
  }
}

export function saveState(state) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (err) {
    console.warn('保存本地状态失败:', err);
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

export function buildDailyWordList(state, bookId, allWords, forceNewBatch = false) {
  const today = getTodayKey();
  const planKey = `${today}_${bookId}`;
  const existing = state.dailyPlans[planKey] || { batch: 0, extra: 0, wordKeys: null };

  if (forceNewBatch) {
    existing.batch = (existing.batch || 0) + 1;
    existing.wordKeys = null;
  }

  const targetCount = Math.min(allWords.length, Math.max(1, (state.dailyGoal || 15) + (existing.extra || 0)));
  const byKey = new Map();
  for (const item of allWords) {
    byKey.set(item.w.toLowerCase(), item);
  }

  if (!forceNewBatch && Array.isArray(existing.wordKeys) && existing.wordKeys.length === targetCount) {
    const restored = existing.wordKeys.map((k) => byKey.get(k)).filter(Boolean);
    if (restored.length === targetCount) return restored;
  }

  const reviewCap = Math.floor(targetCount * 0.4);
  const dueReview = [];
  const unmastered = [];
  const masteredPool = [];

  for (const item of allWords) {
    const key = item.w.toLowerCase();
    const p = state.progress[key];
    if (!p || p.status === 'new') {
      unmastered.push(item);
    } else if (p.status === 'hard' || p.status === 'fuzzy') {
      if (!p.nextReview || p.nextReview <= today) dueReview.push(item);
      else unmastered.push(item);
    } else {
      masteredPool.push(item);
    }
  }

  const seedBase = `${today}_${bookId}_b${existing.batch}`;
  const sortPool = (pool) => {
    if (state.orderMode === 'shuffle' || existing.batch > 0) {
      return [...pool].sort((a, b) => seededHash(`${seedBase}_${a.w}`) - seededHash(`${seedBase}_${b.w}`));
    }
    return pool;
  };

  const picked = [];
  const pickedSet = new Set();
  const addFrom = (arr, limit) => {
    for (const item of arr) {
      if (picked.length >= limit) break;
      const k = item.w.toLowerCase();
      if (!pickedSet.has(k)) {
        pickedSet.add(k);
        picked.push(item);
      }
    }
  };

  if (!forceNewBatch && Array.isArray(existing.wordKeys) && existing.wordKeys.length > 0 && existing.wordKeys.length < targetCount) {
    for (const k of existing.wordKeys) {
      const found = byKey.get(k);
      if (found && !pickedSet.has(k)) {
        pickedSet.add(k);
        picked.push(found);
      }
    }
  }

  if (picked.length < targetCount) addFrom(sortPool(dueReview), Math.min(targetCount, picked.length + reviewCap));
  if (picked.length < targetCount) addFrom(sortPool(unmastered), targetCount);
  if (picked.length < targetCount) addFrom(sortPool(dueReview), targetCount);
  if (picked.length < targetCount) addFrom(sortPool(masteredPool), targetCount);

  existing.wordKeys = picked.map((x) => x.w.toLowerCase());
  state.dailyPlans[planKey] = existing;
  saveState(state);
  return picked;
}

export function setWordStatus(state, entry, status, bookId) {
  const key = entry.w.toLowerCase();
  const today = getTodayKey();
  const prev = state.progress[key] || { reps: 0, starred: false };

  const nextDate = new Date();
  let reps = prev.reps || 0;
  if (status === 'mastered') {
    reps += 1;
    const days = reps === 1 ? 3 : reps === 2 ? 7 : 15;
    nextDate.setDate(nextDate.getDate() + days);
  } else if (status === 'fuzzy') {
    nextDate.setDate(nextDate.getDate() + 1);
  } else if (status === 'hard') {
    reps = 0;
  }

  state.progress[key] = {
    ...prev,
    status,
    reps,
    bookId: bookId || prev.bookId || state.activeBookId,
    nextReview: getTodayKey(nextDate),
    updatedAt: Date.now(),
    snapshot: entry,
  };

  const c = state.checkins[today] || { reviewed: 0, mastered: 0, quizDone: false, quizScore: 0, bookId };
  c.bookId = bookId;
  if (prev.status !== status) {
    c.reviewed = (c.reviewed || 0) + 1;
    if (status === 'mastered' && prev.status !== 'mastered') {
      c.mastered = (c.mastered || 0) + 1;
    }
  }
  state.checkins[today] = c;
  saveState(state);
}

export function toggleWordStar(state, entry, bookId) {
  const key = entry.w.toLowerCase();
  const prev = state.progress[key] || { status: 'new', reps: 0, starred: false };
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
  if (clean) {
    state.notes[key] = clean;
  } else {
    delete state.notes[key];
  }
  saveState(state);
}

export function recordQuizResult(state, scorePercent, bookId) {
  const today = getTodayKey();
  const c = state.checkins[today] || { reviewed: 0, mastered: 0, quizDone: false, quizScore: 0, bookId };
  c.quizDone = true;
  c.quizScore = Math.max(c.quizScore || 0, scorePercent);
  c.bookId = bookId;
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

  if (!isActiveDay(todayKey)) {
    cursor.setDate(cursor.getDate() - 1);
  }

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

export function getReviewPoolWords(state) {
  const list = [];
  for (const rec of Object.values(state.progress)) {
    if (!rec?.snapshot) continue;
    if (rec.starred || rec.status === 'hard' || rec.status === 'fuzzy') {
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
  let totalMastered = 0;
  let totalFuzzy = 0;
  let totalHard = 0;
  let dueToday = 0;
  let starred = 0;

  for (const rec of Object.values(state.progress)) {
    if (!rec) continue;
    if (rec.starred) starred++;
    if (rec.status === 'mastered') totalMastered++;
    else if (rec.status === 'fuzzy') totalFuzzy++;
    else if (rec.status === 'hard') totalHard++;
    if ((rec.status === 'hard' || rec.status === 'fuzzy') && (!rec.nextReview || rec.nextReview <= today)) {
      dueToday++;
    }
  }

  let bookMastered = 0;
  let bookLearning = 0;
  for (const w of currentBookWords) {
    const st = state.progress[w.w.toLowerCase()]?.status;
    if (st === 'mastered') bookMastered++;
    else if (st === 'fuzzy' || st === 'hard') bookLearning++;
  }
  const bookTotal = currentBookWords.length;
  const bookNew = Math.max(0, bookTotal - bookMastered - bookLearning);

  const activeDays = Object.values(state.checkins).filter((c) => (c?.reviewed || 0) > 0 || c?.quizDone).length;
  const bestQuiz = Object.values(state.checkins).reduce((max, c) => Math.max(max, c?.quizScore || 0), 0);

  return {
    totalMastered,
    totalFuzzy,
    totalHard,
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

export function generateDailyMarkdown(bookName, dailyWords, state) {
  const today = getTodayKey();
  const lines = [
    `# Daily Lexicon 每日词汇笔记 (${today})`,
    ``,
    `- **词库**：${bookName}`,
    `- **今日词数**：${dailyWords.length} 词`,
    ``,
    `---`,
    ``,
  ];
  dailyWords.forEach((item, idx) => {
    const key = item.w.toLowerCase();
    const p = state.progress[key];
    const note = state.notes?.[key];
    const tag = p?.status === 'mastered' ? '✅ 已掌握' : p?.status === 'fuzzy' ? '🟡 模糊' : p?.status === 'hard' ? '🔴 待复习' : '⚪ 未标记';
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
