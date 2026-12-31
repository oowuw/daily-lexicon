/* Daily Lexicon · 零依赖双协议打包版（支持 file:// 离线双击与 HTTP(S)/PWA） */
(function () {
  'use strict';

  /* ===== db.js ===== */
/**
 * IndexedDB 持久化存储层：用于存放用户导入的大规模自定义词库（可轻松容纳上万词）
 * 以及在线词典补全的词汇缓存。
 */
const DB_NAME = 'DailyLexiconDB';
const DB_VERSION = 1;
const STORE_BOOKS = 'custom_books';
const STORE_ENRICHED = 'enriched_words';

let dbPromise = null;

function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (event) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains(STORE_BOOKS)) {
        db.createObjectStore(STORE_BOOKS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_ENRICHED)) {
        db.createObjectStore(STORE_ENRICHED, { keyPath: 'word' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

async function saveCustomBook(bookRecord) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_BOOKS, 'readwrite');
    tx.objectStore(STORE_BOOKS).put(bookRecord);
    tx.oncomplete = () => resolve(bookRecord);
    tx.onerror = () => reject(tx.error);
  });
}

async function listCustomBooksMeta() {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_BOOKS, 'readonly');
    const req = tx.objectStore(STORE_BOOKS).getAll();
    req.onsuccess = () => {
      const metas = (req.result || []).map(({ words, ...meta }) => meta);
      metas.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
      resolve(metas);
    };
    req.onerror = () => reject(req.error);
  });
}

async function getCustomBookWords(bookId) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_BOOKS, 'readonly');
    const req = tx.objectStore(STORE_BOOKS).get(bookId);
    req.onsuccess = () => resolve(req.result ? req.result.words || [] : []);
    req.onerror = () => reject(req.error);
  });
}

async function deleteCustomBook(bookId) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_BOOKS, 'readwrite');
    tx.objectStore(STORE_BOOKS).delete(bookId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function getEnrichedWord(word) {
  const key = String(word || '').trim().toLowerCase();
  if (!key) return null;
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_ENRICHED, 'readonly');
    const req = tx.objectStore(STORE_ENRICHED).get(key);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}

async function saveEnrichedWord(word, patch) {
  const key = String(word || '').trim().toLowerCase();
  if (!key) return;
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_ENRICHED, 'readwrite');
    tx.objectStore(STORE_ENRICHED).put({ word: key, updatedAt: Date.now(), ...patch });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}


  /* ===== quotes.js ===== */
/**
 * 精选离线双语每日名言（按日期稳定轮换，全离线可用）
 */
const DAILY_QUOTES = [
  ['The limits of my language mean the limits of my world.', '我语言的界限，就是我世界的界限。', 'Ludwig Wittgenstein'],
  ['Small daily improvements over time lead to stunning results.', '日复一日的微小精进，终将带来惊人的蜕变。', 'Robin Sharma'],
  ['Words are, in my not-so-humble opinion, our most inexhaustible source of magic.', '文字是我们取之不尽、用之不竭的魔法源泉。', 'J.K. Rowling'],
  ['Success is the sum of small efforts, repeated day in and day out.', '成功就是日复一日微小努力的累加。', 'Robert Collier'],
  ['To have another language is to possess a second soul.', '掌握一门新语言，就是拥有第二个灵魂。', 'Charlemagne'],
  ['A room without books is like a body without a soul.', '没有书籍的房间，犹如没有灵魂的躯体。', 'Marcus Tullius Cicero'],
  ['We are what we repeatedly do. Excellence, then, is not an act, but a habit.', '重复的行为塑造了我们；因此卓越不是偶然之举，而是一种习惯。', 'Will Durant'],
  ['Reading is to the mind what exercise is to the body.', '阅读之于头脑，正如运动之于身体。', 'Joseph Addison'],
  ['Discipline is choosing between what you want now and what you want most.', '自律是在眼前之欲与长远之志间做出选择。', 'Abraham Lincoln'],
  ['Every word you learn opens a window into a new way of thinking.', '你学会的每一个词，都为你推开一扇崭新思维的窗。', 'Daily Lexicon'],
  ['Persistence can change failure into extraordinary achievement.', '坚持能够将挫折化作非凡的成就。', 'Matt Biondi'],
  ['Clarity of expression reflects clarity of thought.', '表达的清晰，源于思考的澄明。', 'Daily Lexicon'],
  ['The secret of getting ahead is getting started.', '领先他人的秘诀，就是立刻开始。', 'Mark Twain'],
  ['An investment in knowledge pays the best interest.', '对知识的投资，总能收获最丰厚的回报。', 'Benjamin Franklin'],
  ['It does not matter how slowly you go as long as you do not stop.', '只要不停步，走得慢也无妨。', 'Confucius'],
  ['Language is the road map of a culture.', '语言是一幅通往文化的路线图。', 'Rita Mae Brown'],
  ['Focus on being productive instead of busy.', '专注于有效积累，而非徒劳忙碌。', 'Tim Ferriss'],
  ['Little by little, a little becomes a lot.', '点滴积累，终成浩瀚。', 'Tanzanian Proverb'],
  ['Precision in language cultivates precision in perception.', '精准的措辞，能够滋养敏锐的洞察力。', 'Daily Lexicon'],
  ['Well begun is half done.', '良好的开端是成功的一半。', 'Aristotle'],
  ['One language sets you in a corridor for life. Two languages open every door along the way.', '一门语言带你走上人生长廊，两门语言为你打开沿途的每一扇门。', 'Frank Smith'],
  ['Do something today that your future self will thank you for.', '今天所做的点滴坚持，终将赢得未来自己的感激。', 'Sean Patrick Flanery'],
  ['Curiosity is the wick in the candle of learning.', '好奇心是求知之烛里不灭的灯芯。', 'William Arthur Ward'],
  ['A journey of a thousand miles begins with a single step.', '千里之行，始于足下。', 'Lao Tzu'],
  ['Knowledge speaks, but wisdom listens.', '学识善于言说，智慧懂得倾听。', 'Jimi Hendrix'],
  ['Patience and perseverance have a magical effect before which difficulties disappear.', '耐心与毅力拥有神奇魔力，能让重重困难烟消云散。', 'John Quincy Adams'],
  ['Write it on your heart that every day is the best day in the year.', '请铭记于心：每一天都是一年中最好的一天。', 'Ralph Waldo Emerson'],
  ['The more that you read, the more things you will know.', '读得越多，你所洞见的世界便越辽阔。', 'Dr. Seuss'],
  ['Learning never exhausts the mind.', '求知永远不会令心智枯竭。', 'Leonardo da Vinci'],
  ['Consistency beats intensity when building lasting mastery.', '在通往真正精通的路上，细水长流胜过一时冲动。', 'Daily Lexicon'],
];

function getTodayQuote(date = new Date()) {
  const dayOfYear = Math.floor((date - new Date(date.getFullYear(), 0, 0)) / 86400000);
  const item = DAILY_QUOTES[Math.abs(dayOfYear) % DAILY_QUOTES.length];
  return { en: item[0], cn: item[1], author: item[2] };
}


  /* ===== speech.js ===== */
/**
 * 英/美双口音语音朗读引擎：
 * - 支持「纯离线语音优先」模式（断网或 file:// 双击零等待、零外网请求）
 * - 联网增强模式下优先播放在线清晰词典语音，失败自动无感降级到浏览器 Web Speech API
 */

let currentAudio = null;
let voicesCache = [];
let speakToken = 0;

function loadVoices() {
  if (!('speechSynthesis' in window)) return [];
  voicesCache = window.speechSynthesis.getVoices() || [];
  return voicesCache;
}

if ('speechSynthesis' in window) {
  loadVoices();
  window.speechSynthesis.onvoiceschanged = loadVoices;
}

function stopSpeaking() {
  speakToken++;
  if (currentAudio) {
    try {
      currentAudio.pause();
      currentAudio.src = '';
    } catch (_) {}
    currentAudio = null;
  }
  if ('speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch (_) {}
  }
}

function speakWithWebSpeech(text, { accent = 'us', rate = 1.0 } = {}) {
  return new Promise((resolve) => {
    if (!('speechSynthesis' in window)) {
      resolve(false);
      return;
    }
    const voices = voicesCache.length ? voicesCache : loadVoices();
    const targetLang = accent === 'uk' ? 'en-GB' : 'en-US';
    const preferred =
      voices.find((v) => v.lang === targetLang && /natural|neural|google|samantha|daniel|aria|libby/i.test(v.name)) ||
      voices.find((v) => v.lang === targetLang) ||
      voices.find((v) => v.lang && v.lang.startsWith('en'));

    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = targetLang;
    utter.rate = rate;
    if (preferred) utter.voice = preferred;
    utter.onend = () => resolve(true);
    utter.onerror = () => resolve(false);
    window.speechSynthesis.speak(utter);
  });
}

function speakWithOnlineAudio(text, { accent = 'us', rate = 1.0 } = {}) {
  return new Promise((resolve, reject) => {
    const type = accent === 'uk' ? 1 : 2;
    const url = `https://dict.youdao.com/dictvoice?audio=${encodeURIComponent(text)}&type=${type}`;
    const audio = new Audio();
    currentAudio = audio;
    audio.preload = 'auto';
    audio.playbackRate = rate;

    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        reject(new Error('audio timeout'));
      }
    }, 2400);

    audio.onplaying = () => clearTimeout(timer);
    audio.onended = () => {
      clearTimeout(timer);
      if (!settled) {
        settled = true;
        resolve(true);
      }
    };
    audio.onerror = () => {
      clearTimeout(timer);
      if (!settled) {
        settled = true;
        reject(new Error('audio failed'));
      }
    };

    audio.src = url;
    audio.play().catch((err) => {
      clearTimeout(timer);
      if (!settled) {
        settled = true;
        reject(err);
      }
    });
  });
}

async function speakText(text, options = {}) {
  const clean = String(text || '').trim();
  if (!clean) return false;
  stopSpeaking();
  const myToken = speakToken;

  const opts = {
    accent: options.accent === 'uk' ? 'uk' : 'us',
    rate: Number(options.rate) || 1.0,
    offlineOnly: Boolean(options.offlineOnly),
  };

  const canUseOnline = !opts.offlineOnly && navigator.onLine && clean.length <= 180;
  if (canUseOnline) {
    try {
      const ok = await speakWithOnlineAudio(clean, opts);
      return myToken === speakToken ? ok : false;
    } catch (_) {
      if (myToken !== speakToken) return false;
      return await speakWithWebSpeech(clean, opts);
    }
  }
  return await speakWithWebSpeech(clean, opts);
}


  /* ===== importer.js ===== */
/**
 * 全能词库解析与导入器 + 免 Key 在线词典智能补全
 * 支持格式：
 *  1. .json / .jsonl（本应用原生、kajweb/dict 有道原版、KyleBing/english-vocabulary、Qwerty Learner、通用数组）
 *  2. .csv / .tsv（表格词单，自动识别表头）
 *  3. .txt（每行纯单词 / word\t释义 / 编号词单，兼容欧路/扇贝/墨墨导出）
 */

const PREFIXES = [
  ['anti', '反对、抗'], ['auto', '自动、自身'], ['bi', '双、两'], ['co', '共同'],
  ['com', '共同、加强'], ['con', '共同、加强'], ['contra', '相反'], ['de', '向下、去除'],
  ['dis', '否定、分离'], ['en', '使…、进入'], ['ex', '向外、前任'], ['extra', '超出'],
  ['fore', '预先'], ['im', '不、向内'], ['in', '不、向内'], ['inter', '相互、在…之间'],
  ['macro', '宏观'], ['micro', '微观'], ['mis', '错误'], ['multi', '多'],
  ['non', '非、不'], ['over', '过度'], ['post', '在…之后'], ['pre', '预先、之前'],
  ['pro', '向前、支持'], ['re', '再次、回'], ['semi', '半'], ['sub', '次级、在…之下'],
  ['super', '超级'], ['tele', '远程'], ['trans', '跨越、转换'], ['un', '不、反向'],
  ['under', '不足、在…之下'], ['uni', '单一'],
];

const SUFFIXES = [
  ['tion', '名词后缀：行为/状态'], ['sion', '名词后缀：行为/状态'], ['ment', '名词后缀：结果'],
  ['ness', '名词后缀：性质'], ['ity', '名词后缀：性质'], ['ance', '名词后缀：状态'],
  ['ence', '名词后缀：状态'], ['ology', '名词后缀：…学'], ['ist', '名词后缀：…者'],
  ['ism', '名词后缀：…主义'], ['able', '形容词后缀：可…的'], ['ible', '形容词后缀：可…的'],
  ['ful', '形容词后缀：充满…的'], ['less', '形容词后缀：无…的'], ['ous', '形容词后缀：具有…性质'],
  ['ive', '形容词后缀：有…倾向'], ['al', '形容词后缀：…的'], ['ic', '形容词后缀：…的'],
  ['ize', '动词后缀：使…化'], ['ise', '动词后缀：使…化'], ['ify', '动词后缀：使成为'],
  ['ly', '副词后缀：…地'],
];

function syllabify(word) {
  const w = String(word || '').trim();
  if (w.length <= 4 || /[\s-]/.test(w)) return w;
  const vowels = 'aeiouyAEIOUY';
  const parts = [];
  let cur = '';
  for (let i = 0; i < w.length; i++) {
    cur += w[i];
    if (vowels.includes(w[i])) {
      while (i + 1 < w.length && vowels.includes(w[i + 1])) {
        i++;
        cur += w[i];
      }
      const rest = w.slice(i + 1);
      const hasMoreVowels = [...rest].some((ch) => vowels.includes(ch));
      if (hasMoreVowels && !(rest.length <= 2 && rest.endsWith('e'))) {
        let j = i + 1;
        while (j < w.length && !vowels.includes(w[j])) j++;
        const consLen = j - (i + 1);
        if (consLen >= 2) {
          const pair = w.slice(i + 1, i + 3).toLowerCase();
          const blends = new Set(['ch', 'sh', 'th', 'ph', 'tr', 'dr', 'br', 'cr', 'gr', 'pr', 'pl', 'bl', 'cl', 'fl', 'gl', 'st', 'sp', 'sk']);
          if (blends.has(pair)) {
            parts.push(cur);
            cur = '';
          } else {
            cur += w[i + 1];
            i++;
            parts.push(cur);
            cur = '';
          }
        } else if (consLen === 1) {
          parts.push(cur);
          cur = '';
        }
      }
    }
  }
  if (cur) {
    if (parts.length && cur.length === 1 && !vowels.includes(cur)) {
      parts[parts.length - 1] += cur;
    } else {
      parts.push(cur);
    }
  }
  return parts.length <= 1 ? w : parts.join('·');
}

function guessAffixHint(word) {
  const lw = String(word || '').toLowerCase().trim();
  if (lw.includes(' ') || lw.length < 6) return '';
  const found = [];
  for (const [p, desc] of PREFIXES) {
    if (lw.startsWith(p) && lw.length - p.length >= 3) {
      found.push(`前缀 ${p}-（${desc}）`);
      break;
    }
  }
  for (const [s, desc] of SUFFIXES) {
    if (lw.endsWith(s) && lw.length - s.length >= 3) {
      found.push(`后缀 -${s}（${desc}）`);
      break;
    }
  }
  return found.length ? `构词线索：${found.join(' + ')}` : '';
}

function cleanStr(v) {
  return String(v ?? '').replace(/\s+/g, ' ').trim();
}

function normalizePos(pos) {
  const p = cleanStr(pos);
  if (!p) return '';
  return p.endsWith('.') ? p : `${p}.`;
}

/**
 * 将各种常见开源/自定义词条对象统一转为应用标准 schema
 */
function normalizeObjectEntry(raw) {
  if (!raw || typeof raw !== 'object') return null;

  // 1) 本应用原生格式
  if (typeof raw.w === 'string' && Array.isArray(raw.tr)) {
    const w = cleanStr(raw.w);
    if (!w) return null;
    return {
      w,
      syl: raw.syl || syllabify(w),
      uk: cleanStr(raw.uk || raw.us || ''),
      us: cleanStr(raw.us || raw.uk || ''),
      tr: raw.tr.length ? raw.tr : [{ p: '', cn: '暂无释义（可点击联网补全）' }],
      ...(raw.rem ? { rem: raw.rem } : guessAffixHint(w) ? { rem: guessAffixHint(w) } : {}),
      ...(raw.ph?.length ? { ph: raw.ph } : {}),
      ...(raw.ex?.length ? { ex: raw.ex } : {}),
      ...(raw.rel?.length ? { rel: raw.rel } : {}),
      ...(raw.syn?.length ? { syn: raw.syn } : {}),
      ...(raw.q ? { q: raw.q } : {}),
    };
  }

  // 2) kajweb/dict 嵌套格式（含 headWord & content.word.content）
  if (raw.headWord && raw.content?.word?.content) {
    const w = cleanStr(raw.headWord);
    const c = raw.content.word.content;
    const uk = cleanStr(c.ukphone || c.usphone || '');
    const us = cleanStr(c.usphone || c.ukphone || '');
    const tr = (c.trans || [])
      .map((t) => ({
        p: normalizePos(t.pos),
        cn: cleanStr(t.tranCn),
        ...(t.tranOther ? { en: cleanStr(t.tranOther) } : {}),
      }))
      .filter((t) => t.cn || t.en);
    const rem = cleanStr(c.remMethod?.val) || guessAffixHint(w);
    const ph = (c.phrase?.phrases || [])
      .slice(0, 4)
      .map((p) => [cleanStr(p.pContent), cleanStr(p.pCn)])
      .filter(([a]) => a);
    const ex = (c.sentence?.sentences || [])
      .slice(0, 3)
      .map((s) => [cleanStr(s.sContent), cleanStr(s.sCn)])
      .filter(([a]) => a);
    const rel = [];
    for (const rg of c.relWord?.rels || []) {
      const pos = normalizePos(rg.pos);
      for (const wo of rg.words || []) {
        if (rel.length < 6 && wo.hwd) rel.push([pos, cleanStr(wo.hwd), cleanStr(wo.tran)]);
      }
    }
    const syn = (c.syno?.synos || [])
      .slice(0, 3)
      .map((sg) => [normalizePos(sg.pos), cleanStr(sg.tran), (sg.hwds || []).slice(0, 4).map((h) => cleanStr(h.w)).filter(Boolean)])
      .filter((s) => s[2].length);

    let q = null;
    const ex0 = Array.isArray(c.exam) ? c.exam[0] : null;
    if (ex0?.question && ex0?.choices?.length === 4 && ex0?.answer?.rightIndex >= 1) {
      q = {
        s: cleanStr(ex0.question),
        c: ex0.choices.map((ch) => cleanStr(ch.choice)),
        a: ex0.answer.rightIndex - 1,
        e: cleanStr(ex0.answer.explain),
      };
    }

    return {
      w,
      syl: syllabify(w),
      uk,
      us,
      tr: tr.length ? tr : [{ p: '', cn: '暂无释义（可点击联网补全）' }],
      ...(rem ? { rem } : {}),
      ...(ph.length ? { ph } : {}),
      ...(ex.length ? { ex } : {}),
      ...(rel.length ? { rel } : {}),
      ...(syn.length ? { syn } : {}),
      ...(q ? { q } : {}),
    };
  }

  // 3) KyleBing/english-vocabulary、Qwerty Learner 或通用对象格式
  const w = cleanStr(raw.word || raw.name || raw.headWord || raw.term || raw.english);
  if (!w) return null;

  const uk = cleanStr(raw.ukphone || raw.uk || raw.phonetic || raw.ipa || '');
  const us = cleanStr(raw.usphone || raw.us || uk);

  let tr = [];
  if (Array.isArray(raw.translations)) {
    tr = raw.translations
      .map((t) =>
        typeof t === 'string'
          ? { p: '', cn: cleanStr(t) }
          : { p: normalizePos(t.type || t.pos), cn: cleanStr(t.translation || t.cn || t.meaning), ...(t.en ? { en: cleanStr(t.en) } : {}) }
      )
      .filter((t) => t.cn || t.en);
  } else if (Array.isArray(raw.trans)) {
    tr = raw.trans.map((t) => (typeof t === 'string' ? { p: '', cn: cleanStr(t) } : { p: normalizePos(t.pos), cn: cleanStr(t.tranCn || t.cn || t.meaning) })).filter((t) => t.cn);
  } else if (typeof raw.meaning === 'string' || typeof raw.definition === 'string' || typeof raw.cn === 'string' || typeof raw.translation === 'string') {
    const rawMeaning = cleanStr(raw.meaning || raw.definition || raw.cn || raw.translation);
    tr = parseInlineMeaning(rawMeaning);
  }

  const ph = Array.isArray(raw.phrases)
    ? raw.phrases.slice(0, 4).map((p) => (Array.isArray(p) ? [cleanStr(p[0]), cleanStr(p[1])] : [cleanStr(p.phrase || p.pContent || p.en), cleanStr(p.translation || p.pCn || p.cn)])).filter(([a]) => a)
    : [];

  const ex = Array.isArray(raw.sentences || raw.examples)
    ? (raw.sentences || raw.examples)
        .slice(0, 3)
        .map((s) => (Array.isArray(s) ? [cleanStr(s[0]), cleanStr(s[1])] : [cleanStr(s.sentence || s.sContent || s.en), cleanStr(s.translation || s.sCn || s.cn)]))
        .filter(([a]) => a)
    : raw.example
    ? [[cleanStr(raw.example), cleanStr(raw.exampleCn || raw.example_cn || '')]]
    : [];

  const rem = cleanStr(raw.rem || raw.memory || raw.note || raw.etymology) || guessAffixHint(w);

  return {
    w,
    syl: syllabify(w),
    uk,
    us,
    tr: tr.length ? tr : [{ p: '', cn: '暂无中文释义（点击卡片右上角「联网补全」获取）' }],
    ...(rem ? { rem } : {}),
    ...(ph.length ? { ph } : {}),
    ...(ex.length ? { ex } : {}),
  };
}

function parseInlineMeaning(text) {
  const s = cleanStr(text);
  if (!s) return [];
  // 匹配 "n. 能力 v. 能够" 这类多词性内联释义
  const regex = /\b(n|v|vt|vi|adj|adv|prep|conj|pron|num|int|art)\.\s*/gi;
  const matches = [...s.matchAll(regex)];
  if (!matches.length) return [{ p: '', cn: s }];
  const out = [];
  for (let i = 0; i < matches.length; i++) {
    const start = matches[i].index + matches[i][0].length;
    const end = i + 1 < matches.length ? matches[i + 1].index : s.length;
    const cn = cleanStr(s.slice(start, end));
    if (cn) out.push({ p: normalizePos(matches[i][1].toLowerCase()), cn });
  }
  return out.length ? out : [{ p: '', cn: s }];
}

function parseCSVLine(line, delimiter = ',') {
  const cells = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      cells.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  cells.push(cur.trim());
  return cells;
}

/**
 * 自动识别并解析用户上传或粘贴的词表文本
 * @returns {{ words: Array, detectedFormat: string }}
 */
function parseVocabularyText(content, filename = '') {
  const text = String(content || '').replace(/^\uFEFF/, '').trim();
  if (!text) return { words: [], detectedFormat: 'empty' };

  const ext = filename.toLowerCase().split('.').pop();
  const seen = new Set();
  const pushUnique = (list, item) => {
    if (!item || !item.w) return;
    const key = item.w.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      list.push(item);
    }
  };

  // 1) 尝试 JSON 数组 / 对象
  if (ext === 'json' || text.startsWith('[') || (text.startsWith('{') && !text.includes('\n{'))) {
    try {
      const parsed = JSON.parse(text);
      const arr = Array.isArray(parsed) ? parsed : Array.isArray(parsed.words) ? parsed.words : [parsed];
      const words = [];
      for (const raw of arr) pushUnique(words, normalizeObjectEntry(raw));
      if (words.length) return { words, detectedFormat: 'JSON 标准词库' };
    } catch (_) {
      // 可能是 JSONL，继续向下解析
    }
  }

  // 2) 尝试 JSONL（每行一个 JSON，完美兼容 kajweb/dict 解压文件与 KyleBing jsonl）
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length && lines[0].startsWith('{')) {
    const words = [];
    let jsonHits = 0;
    for (const line of lines) {
      if (!line.startsWith('{')) continue;
      try {
        const obj = JSON.parse(line);
        jsonHits++;
        pushUnique(words, normalizeObjectEntry(obj));
      } catch (_) {}
    }
    if (jsonHits > 0 && words.length > 0) {
      return { words, detectedFormat: 'JSONL / 开源词库（kajweb / KyleBing 格式）' };
    }
  }

  // 3) 尝试 CSV / TSV
  const firstLine = lines[0] || '';
  const isTsv = ext === 'tsv' || (firstLine.includes('\t') && lines.slice(0, 5).filter((l) => l.includes('\t')).length >= Math.min(2, lines.length));
  const isCsv = ext === 'csv' || (!isTsv && firstLine.includes(',') && /^(word|english|term|单词)/i.test(firstLine));

  if (isTsv || isCsv) {
    const delim = isTsv ? '\t' : ',';
    const headerCells = parseCSVLine(firstLine, delim).map((h) => h.toLowerCase());
    const hasHeader = headerCells.some((h) => /^(word|english|term|headword|单词|词汇)$/.test(h));
    const idxWord = hasHeader ? headerCells.findIndex((h) => /^(word|english|term|headword|单词|词汇)$/.test(h)) : 0;
    const idxPhon = hasHeader ? headerCells.findIndex((h) => /(phon|ipa|uk|us|音标)/.test(h)) : -1;
    const idxMean = hasHeader ? headerCells.findIndex((h) => /(mean|trans|def|cn|中文|释义|解释)/.test(h)) : 1;
    const idxEx = hasHeader ? headerCells.findIndex((h) => /(example|sentence|例句)/.test(h)) : -1;
    const idxRem = hasHeader ? headerCells.findIndex((h) => /(rem|memo|note|助记|词根)/.test(h)) : -1;

    const words = [];
    for (let i = hasHeader ? 1 : 0; i < lines.length; i++) {
      const cols = parseCSVLine(lines[i], delim);
      const w = cleanStr(cols[idxWord >= 0 ? idxWord : 0]);
      if (!w || !/[a-zA-Z]/.test(w)) continue;
      const mean = idxMean >= 0 && cols[idxMean] ? cols[idxMean] : '';
      const phon = idxPhon >= 0 && cols[idxPhon] ? cols[idxPhon] : '';
      const ex = idxEx >= 0 && cols[idxEx] ? cols[idxEx] : '';
      const rem = idxRem >= 0 && cols[idxRem] ? cols[idxRem] : '';
      pushUnique(
        words,
        normalizeObjectEntry({
          word: w,
          phonetic: phon,
          meaning: mean,
          example: ex,
          rem,
        })
      );
    }
    if (words.length) return { words, detectedFormat: isTsv ? 'TSV 制表符词表' : 'CSV 表格词表' };
  }

  // 4) TXT 通用纯文本（支持纯单词每行一个、编号列表、单词+空格+中文释义）
  const words = [];
  for (const rawLine of lines) {
    // 去掉开头的序号如 "1. " "12) "
    const line = rawLine.replace(/^\s*\d+[\.\)、\s]+/, '').trim();
    if (!line || line.startsWith('#') || line.startsWith('//')) continue;

    // 匹配 "english word /phonetic/ 中文释义" 或 "english word   中文释义"
    const m = line.match(/^([a-zA-Z][a-zA-Z\-'\s]{0,36}?)(?:\s+\/([^/]+)\/\s*|\s{2,}|\t|\s+(?=(?:[a-z]+\.\s|[\u4e00-\u9fa5])))([\s\S]*)$/);
    if (m) {
      const w = cleanStr(m[1]);
      const phon = cleanStr(m[2] || '');
      const mean = cleanStr(m[3] || '');
      pushUnique(words, normalizeObjectEntry({ word: w, phonetic: phon, meaning: mean }));
    } else if (/^[a-zA-Z][a-zA-Z\-'\s]{0,36}$/.test(line)) {
      pushUnique(words, normalizeObjectEntry({ word: line }));
    }
  }
  return { words, detectedFormat: 'TXT 文本词表' };
}

/**
 * 调用免 Key 的 Free Dictionary API 联网补全缺失的音标、英英释义、例句与同义词，并缓存至 IndexedDB
 */
async function enrichWordOnline(entry) {
  if (!entry?.w) return entry;
  const cached = await getEnrichedWord(entry.w);
  if (cached) {
    return mergeEnriched(entry, cached);
  }

  const resp = await fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(entry.w.trim())}`);
  if (!resp.ok) {
    throw new Error('在线词典暂未收录该词');
  }
  const data = await resp.json();
  const first = Array.isArray(data) ? data[0] : null;
  if (!first) throw new Error('未返回词典数据');

  const phonetics = first.phonetics || [];
  let uk = '';
  let us = '';
  for (const ph of phonetics) {
    const t = cleanStr(ph.text).replace(/^\/|\/$/g, '');
    if (!t) continue;
    if (/uk/i.test(ph.audio || '')) uk = uk || t;
    else if (/us/i.test(ph.audio || '')) us = us || t;
    else {
      uk = uk || t;
      us = us || t;
    }
  }
  const fallbackPhon = cleanStr(first.phonetic).replace(/^\/|\/$/g, '');
  uk = uk || us || fallbackPhon;
  us = us || uk || fallbackPhon;

  const enDefs = [];
  const examples = [];
  const synSet = new Set();

  for (const m of first.meanings || []) {
    const pos = normalizePos(m.partOfSpeech?.slice(0, 4) === 'noun' ? 'n' : m.partOfSpeech?.slice(0, 4) === 'verb' ? 'v' : m.partOfSpeech?.slice(0, 3) === 'adj' ? 'adj' : m.partOfSpeech?.slice(0, 3) === 'adv' ? 'adv' : m.partOfSpeech || '');
    for (const s of m.synonyms || []) synSet.add(cleanStr(s));
    for (const d of (m.definitions || []).slice(0, 2)) {
      if (d.definition && enDefs.length < 3) {
        enDefs.push({ p: pos, en: cleanStr(d.definition) });
      }
      if (d.example && examples.length < 3) {
        examples.push([cleanStr(d.example), '']);
      }
      for (const s of d.synonyms || []) synSet.add(cleanStr(s));
    }
  }

  const patch = {
    uk,
    us,
    enDefs,
    ex: examples,
    syn: synSet.size ? [['', '同义表达', [...synSet].slice(0, 6)]] : [],
  };

  await saveEnrichedWord(entry.w, patch);
  return mergeEnriched(entry, patch);
}

function mergeEnriched(entry, patch) {
  if (!patch) return entry;
  const next = { ...entry };
  if (!next.uk && patch.uk) next.uk = patch.uk;
  if (!next.us && patch.us) next.us = patch.us;
  if (patch.enDefs?.length) {
    const hasEn = (next.tr || []).some((t) => t.en);
    if (!hasEn) {
      next.tr = (next.tr || []).map((t, idx) => ({
        ...t,
        ...(patch.enDefs[idx]?.en ? { en: patch.enDefs[idx].en } : {}),
      }));
      if (next.tr.length === 1 && /暂无.*释义/.test(next.tr[0].cn)) {
        next.tr = patch.enDefs.map((d) => ({ p: d.p, cn: '', en: d.en }));
      }
    }
  }
  if ((!next.ex || !next.ex.length) && patch.ex?.length) {
    next.ex = patch.ex;
  }
  if ((!next.syn || !next.syn.length) && patch.syn?.length) {
    next.syn = patch.syn;
  }
  next._enriched = true;
  return next;
}


  /* ===== storage.js ===== */
/**
 * 本地学习进度、每日词单调度、个人笔记、打卡统计与备份导出管理
 */

const STORAGE_KEY = 'daily_lexicon_state_v1';

function getTodayKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getDisplayDate(date = new Date()) {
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

function loadState() {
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

function saveState(state) {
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

function buildDailyWordList(state, bookId, allWords, forceNewBatch = false) {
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

function setWordStatus(state, entry, status, bookId) {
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

function toggleWordStar(state, entry, bookId) {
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

function setWordNote(state, word, noteText) {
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

function recordQuizResult(state, scorePercent, bookId) {
  const today = getTodayKey();
  const c = state.checkins[today] || { reviewed: 0, mastered: 0, quizDone: false, quizScore: 0, bookId };
  c.quizDone = true;
  c.quizScore = Math.max(c.quizScore || 0, scorePercent);
  c.bookId = bookId;
  state.checkins[today] = c;
  saveState(state);
}

function getStreakDays(state) {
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

function getRecent14Days(state) {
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

function getReviewPoolWords(state) {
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

function getGlobalStats(state, currentBookWords = []) {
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

function generateDailyMarkdown(bookName, dailyWords, state) {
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


  /* ===== quiz.js ===== */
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

function generateQuizQuestions(dailyWords, fullBookWords, mode = 'mixed') {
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


  /* ===== poster.js ===== */
/**
 * 纯离线本地 Canvas 打卡纪念海报生成器（暖纸编辑书卷风，无需任何外网请求）
 */

function wrapText(ctx, text, maxWidth) {
  const lines = [];
  const hasSpaces = /\s/.test(text);
  const tokens = hasSpaces ? text.split(/\s+/) : [...text];
  let cur = '';
  for (const tk of tokens) {
    const test = cur ? (hasSpaces ? `${cur} ${tk}` : `${cur}${tk}`) : tk;
    if (ctx.measureText(test).width > maxWidth && cur) {
      lines.push(cur);
      cur = tk;
    } else {
      cur = test;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

function renderCheckinPoster({
  dateEn,
  dateCn,
  bookName,
  reviewed,
  mastered,
  total,
  streak,
  quote,
  sampleWords = [],
}) {
  const W = 900;
  const H = 1200;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  // 1) 暖纸底色与轻微光晕
  ctx.fillStyle = '#F6F2EA';
  ctx.fillRect(0, 0, W, H);

  const grad = ctx.createRadialGradient(180, 120, 20, 180, 120, 560);
  grad.addColorStop(0, 'rgba(31, 78, 70, 0.10)');
  grad.addColorStop(1, 'rgba(31, 78, 70, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  const grad2 = ctx.createRadialGradient(760, 1020, 20, 760, 1020, 480);
  grad2.addColorStop(0, 'rgba(200, 90, 50, 0.10)');
  grad2.addColorStop(1, 'rgba(200, 90, 50, 0)');
  ctx.fillStyle = grad2;
  ctx.fillRect(0, 0, W, H);

  // 2) 外框细线（书页版心）
  ctx.strokeStyle = '#DDD4C3';
  ctx.lineWidth = 2;
  ctx.strokeRect(46, 46, W - 92, H - 92);

  // 3) 顶部报头
  ctx.fillStyle = '#1F4E46';
  ctx.beginPath();
  ctx.roundRect(84, 88, 52, 52, 12);
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 24px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('DL', 110, 115);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#1E2320';
  ctx.font = 'bold 26px Georgia, serif';
  ctx.fillText('Daily Lexicon', 152, 106);
  ctx.fillStyle = '#58605B';
  ctx.font = '500 17px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText('每日英语词笺 · 学习打卡纪念', 152, 134);

  // 日期胶囊
  ctx.fillStyle = '#1F4E46';
  ctx.beginPath();
  ctx.roundRect(W - 210, 94, 126, 38, 8);
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 18px Consolas, monospace';
  ctx.textAlign = 'center';
  ctx.fillText(dateEn || 'TODAY', W - 147, 114);

  // 分割线
  ctx.strokeStyle = '#E2DACB';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(84, 174);
  ctx.lineTo(W - 84, 174);
  ctx.stroke();

  // 4) 主标题与连续打卡印章
  ctx.textAlign = 'left';
  ctx.fillStyle = '#58605B';
  ctx.font = '500 20px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText(dateCn || '', 84, 224);

  ctx.fillStyle = '#1E2320';
  ctx.font = 'bold 46px Georgia, "Microsoft YaHei", serif';
  ctx.fillText(bookName || '每日英语', 84, 286);

  // 红色复古打卡印章
  ctx.save();
  ctx.translate(W - 166, 260);
  ctx.rotate(-0.12);
  ctx.strokeStyle = '#C85A32';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(0, 0, 62, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, 52, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#C85A32';
  ctx.textAlign = 'center';
  ctx.font = 'bold 18px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText('今日已打卡', 0, -10);
  ctx.font = 'bold 26px Georgia, serif';
  ctx.fillText(`${streak} DAYS`, 0, 22);
  ctx.restore();

  // 5) 三格数据卡
  const cards = [
    { label: '今日学习', value: `${reviewed}/${total}`, unit: '词' },
    { label: '扎实掌握', value: `${mastered}`, unit: '词' },
    { label: '连续坚持', value: `${streak}`, unit: '天' },
  ];
  const cardW = (W - 168 - 36) / 3;
  cards.forEach((c, idx) => {
    const x = 84 + idx * (cardW + 18);
    const y = 350;
    ctx.fillStyle = '#FFFDF9';
    ctx.strokeStyle = '#E2DACB';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(x, y, cardW, 132, 16);
    ctx.fill();
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.fillStyle = '#818983';
    ctx.font = '600 18px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillText(c.label, x + 24, y + 36);

    ctx.fillStyle = idx === 2 ? '#C85A32' : '#1F4E46';
    ctx.font = 'bold 42px Georgia, serif';
    ctx.fillText(c.value, x + 24, y + 90);
    const vw = ctx.measureText(c.value).width;
    ctx.fillStyle = '#58605B';
    ctx.font = '500 18px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillText(c.unit, x + 32 + vw, y + 96);
  });

  // 6) 今日重点词摘录
  ctx.fillStyle = '#FFFDF9';
  ctx.strokeStyle = '#E2DACB';
  ctx.beginPath();
  ctx.roundRect(84, 514, W - 168, 250, 18);
  ctx.fill();
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.fillStyle = '#818983';
  ctx.font = 'bold 16px Consolas, monospace';
  ctx.fillText('TODAY\'S LEXICON HIGHLIGHTS', 114, 554);

  const list = sampleWords.slice(0, 4);
  list.forEach((item, i) => {
    const ry = 598 + i * 40;
    ctx.fillStyle = '#1F4E46';
    ctx.font = 'bold 23px Georgia, serif';
    ctx.fillText(item.w, 114, ry);
    const wWidth = ctx.measureText(item.w).width;

    ctx.fillStyle = '#58605B';
    ctx.font = '400 19px "PingFang SC", "Microsoft YaHei", sans-serif';
    const cn = (item.tr?.[0]?.cn || item.tr?.[0]?.en || '').slice(0, 26);
    ctx.fillText(cn, 134 + Math.max(140, wWidth), ry);
  });

  // 7) 每日金句卡片
  ctx.fillStyle = 'rgba(31, 78, 70, 0.08)';
  ctx.beginPath();
  ctx.roundRect(84, 796, W - 168, 248, 18);
  ctx.fill();

  ctx.fillStyle = '#1F4E46';
  ctx.fillRect(84, 796, 8, 248);

  ctx.fillStyle = '#1E2320';
  ctx.font = 'italic 26px Georgia, serif';
  const enLines = wrapText(ctx, `“${quote?.en || 'Small daily improvements lead to stunning results.'}”`, W - 236);
  enLines.slice(0, 3).forEach((line, i) => {
    ctx.fillText(line, 118, 848 + i * 38);
  });

  ctx.fillStyle = '#58605B';
  ctx.font = '400 20px "PingFang SC", "Microsoft YaHei", sans-serif';
  const cnLines = wrapText(ctx, quote?.cn || '日复一日的微小精进，终将带来惊人的蜕变。', W - 236);
  cnLines.slice(0, 2).forEach((line, i) => {
    ctx.fillText(line, 118, 964 + i * 30);
  });

  ctx.fillStyle = '#818983';
  ctx.font = '500 16px Georgia, serif';
  ctx.textAlign = 'right';
  ctx.fillText(`— ${quote?.author || 'Daily Lexicon'}`, W - 114, 1020);

  // 8) 底部落款
  ctx.textAlign = 'left';
  ctx.fillStyle = '#818983';
  ctx.font = '500 17px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText('词海拾贝 · 积微成著', 84, H - 84);
  ctx.textAlign = 'right';
  ctx.font = '500 16px Consolas, monospace';
  ctx.fillText('DAILY LEXICON · OFFLINE & PWA EDITION', W - 84, H - 84);

  return canvas.toDataURL('image/png');
}


  /* ===== app.js ===== */
/**
 * Daily Lexicon · 主应用控制器（一屏闭环精学 + 离线双击 + PWA 全兼容版）
 */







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

})();
