/**
 * 每日巩固测验引擎：
 * 支持 4 种模式：
 *  - mixed: 混合实战（优先使用真题原题/语境填空、看英选义、听音拼写）
 *  - cloze: 真题与语境填空
 *  - meaning: 看英选义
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
  const list = (entry.tr || []).slice(0, 2).map((t) => `${t.p ? `${t.p} ` : ''}${t.cn || t.en || ''}`.trim()).filter(Boolean);
  return list.join('；') || '暂无释义';
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function pickDistractors(target, pool, count = 3) {
  const key = target.w.toLowerCase();
  const candidates = pool.filter((x) => x.w.toLowerCase() !== key && primaryMeaning(x) !== primaryMeaning(target));
  return shuffle(candidates).slice(0, count);
}

function buildClozeQuestion(entry, pool) {
  // 1) 优先使用该词库自带的原版真题选择题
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

  // 2) 从例句中挖空目标词（允许常见词形后缀变化）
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

  // 兜底为看英选义
  return buildMeaningQuestion(entry, pool);
}

function buildMeaningQuestion(entry, pool) {
  const distractors = pickDistractors(entry, pool, 3);
  const choices = shuffle([
    { text: primaryMeaning(entry), isCorrect: true },
    ...distractors.map((d) => ({ text: primaryMeaning(d), isCorrect: false })),
  ]);
  return {
    type: 'meaning',
    badge: '看英选义',
    entry,
    prompt: entry.w,
    phonetic: entry.us || entry.uk || '',
    choices,
    explain: entry.ex?.[0] ? `${entry.ex[0][0]}（${entry.ex[0][1] || ''}）` : primaryMeaning(entry),
  };
}

function buildDictationQuestion(entry) {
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

export function generateQuizQuestions(dailyWords, fullBookWords, mode = 'mixed') {
  const pool = fullBookWords && fullBookWords.length >= 10 ? fullBookWords : dailyWords;
  const targets = shuffle(dailyWords);
  return targets.map((entry, idx) => {
    if (mode === 'cloze') return buildClozeQuestion(entry, pool);
    if (mode === 'meaning') return buildMeaningQuestion(entry, pool);
    if (mode === 'dictation') return buildDictationQuestion(entry);

    // mixed 混合实战：真题优先，否则轮换语境填空 / 看英选义 / 听音拼写
    if (entry.q) return buildClozeQuestion(entry, pool);
    const slot = idx % 3;
    if (slot === 0) return buildClozeQuestion(entry, pool);
    if (slot === 1) return buildMeaningQuestion(entry, pool);
    return buildDictationQuestion(entry);
  });
}
