/**
 * 多模态记忆检验与测验出题引擎：
 * 支持单题按需出题（融入每日艾宾浩斯复习流）与整套专项测验：
 *  - meaning:   看词选义
 *  - listening: 听音选义（先播音隐藏拼写，答后揭晓）
 *  - cloze:     真题原题 / 语境填空
 *  - dictation: 听音拼写
 */

function shuffle(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function primaryMeaning(entry) {
  const list = (entry.tr || [])
    .slice(0, 2)
    .map((t) => `${t.p ? `${t.p} ` : ''}${t.cn || t.en || ''}`.trim())
    .filter(Boolean);
  return list.join('；') || '暂无释义';
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function pickDistractors(target, pool, count = 3) {
  const key = target.w.toLowerCase();
  const targetMean = primaryMeaning(target);
  const candidates = pool.filter((x) => x.w.toLowerCase() !== key && primaryMeaning(x) !== targetMean);
  return shuffle(candidates).slice(0, count);
}

export function buildClozeQuestion(entry, pool) {
  if (entry.q && entry.q.s && Array.isArray(entry.q.c) && entry.q.c.length === 4) {
    return {
      type: 'exam',
      badge: '真题原题',
      entry,
      prompt: entry.q.s,
      subPrompt: '请选择最契合语境的选项',
      choices: entry.q.c.map((text, idx) => ({ text, isCorrect: idx === entry.q.a })),
      explain: entry.q.e || primaryMeaning(entry),
    };
  }

  const exList = entry.ex || [];
  const wordEsc = escapeRegExp(entry.w.trim());
  const stem = entry.w.length > 4 ? escapeRegExp(entry.w.slice(0, -1)) : wordEsc;
  const regex = new RegExp(`\\b(${wordEsc}(?:s|es|ed|ing|d)?|${stem}(?:ies|ied|ing|ed|s))\\b`, 'i');

  for (const [en, cn] of exList) {
    if (regex.test(en)) {
      const blanked = en.replace(regex, '________');
      const distractors = pickDistractors(entry, pool, 3).map((d) => d.w);
      if (distractors.length < 3) break;
      const choices = shuffle([
        { text: entry.w, isCorrect: true },
        ...distractors.map((w) => ({ text: w, isCorrect: false })),
      ]);
      return {
        type: 'cloze',
        badge: '语境填空',
        entry,
        prompt: blanked,
        subPrompt: cn || '',
        choices,
        explain: `${entry.w}：${primaryMeaning(entry)}`,
      };
    }
  }
  return buildMeaningQuestion(entry, pool);
}

export function buildMeaningQuestion(entry, pool) {
  const distractors = pickDistractors(entry, pool, 3);
  const choices = shuffle([
    { text: primaryMeaning(entry), isCorrect: true },
    ...distractors.map((d) => ({ text: primaryMeaning(d), isCorrect: false })),
  ]);
  return {
    type: 'meaning',
    badge: '看词选义',
    entry,
    prompt: entry.w,
    phonetic: entry.us || entry.uk || '',
    choices,
    explain: entry.ex?.[0] ? `${entry.ex[0][0]}（${entry.ex[0][1] || ''}）` : primaryMeaning(entry),
  };
}

export function buildListeningQuestion(entry, pool) {
  const distractors = pickDistractors(entry, pool, 3);
  const choices = shuffle([
    { text: primaryMeaning(entry), isCorrect: true },
    ...distractors.map((d) => ({ text: primaryMeaning(d), isCorrect: false })),
  ]);
  return {
    type: 'listening',
    badge: '听音选义',
    entry,
    prompt: '点击播放发音，选出听到的词义',
    phonetic: entry.us || entry.uk || '',
    choices,
    explain: `${entry.w} ${entry.us ? `/${entry.us}/` : ''} — ${primaryMeaning(entry)}`,
  };
}

export function buildDictationQuestion(entry) {
  const w = entry.w.trim();
  const maskedHint = w
    .split(/\s+/)
    .map((part) => (part.length <= 2 ? `${part[0]}_` : `${part[0]}${'_'.repeat(part.length - 2)}${part[part.length - 1]}`))
    .join(' ');
  return {
    type: 'dictation',
    badge: '听音拼写',
    entry,
    prompt: primaryMeaning(entry),
    hint: `${maskedHint}（共 ${w.replace(/\s+/g, '').length} 字母）`,
    answer: w,
    explain: `${w} ${entry.us ? `/${entry.us}/` : ''} — ${primaryMeaning(entry)}`,
  };
}

/** 为单个到期/回炉词生成指定模态的互动题 */
export function buildSingleReviewQuestion(entry, pool, mode = 'meaning') {
  const safePool = pool && pool.length >= 6 ? pool : [entry];
  if (mode === 'listening') return buildListeningQuestion(entry, safePool);
  if (mode === 'cloze') return buildClozeQuestion(entry, safePool);
  if (mode === 'dictation') return buildDictationQuestion(entry);
  return buildMeaningQuestion(entry, safePool);
}

/** 生成整轮专项巩固测验 */
export function generateQuizQuestions(dailyWords, fullBookWords, mode = 'mixed') {
  const pool = fullBookWords && fullBookWords.length >= 10 ? fullBookWords : dailyWords;
  const targets = shuffle(dailyWords);
  return targets.map((entry, idx) => {
    if (mode === 'listening') return buildListeningQuestion(entry, pool);
    if (mode === 'cloze') return buildClozeQuestion(entry, pool);
    if (mode === 'meaning') return buildMeaningQuestion(entry, pool);
    if (mode === 'dictation') return buildDictationQuestion(entry);

    if (entry.q) return buildClozeQuestion(entry, pool);
    const slot = idx % 4;
    if (slot === 0) return buildMeaningQuestion(entry, pool);
    if (slot === 1) return buildListeningQuestion(entry, pool);
    if (slot === 2) return buildClozeQuestion(entry, pool);
    return buildDictationQuestion(entry);
  });
}
