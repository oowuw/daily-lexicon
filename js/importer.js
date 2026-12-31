/**
 * 全能词库解析与导入器 + 免 Key 在线词典智能补全
 * 支持格式：
 *  1. .json / .jsonl（本应用原生、kajweb/dict 有道原版、KyleBing/english-vocabulary、Qwerty Learner、通用数组）
 *  2. .csv / .tsv（表格词单，自动识别表头）
 *  3. .txt（每行纯单词 / word\t释义 / 编号词单，兼容欧路/扇贝/墨墨导出）
 */

import { getEnrichedWord, saveEnrichedWord } from './db.js';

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

export function syllabify(word) {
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

export function guessAffixHint(word) {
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
export function parseVocabularyText(content, filename = '') {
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
export async function enrichWordOnline(entry) {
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

export function mergeEnriched(entry, patch) {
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
