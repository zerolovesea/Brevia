const { containsTerm, termIdentity } = require('./glossary-candidate.cjs');
const { estimatedTokens } = require('./summary-facts.cjs');

// 同一读音 / 拼写对应多个不同术语时不猜。人工确认的精确别名另行优先匹配。
function add(index, key, term) {
  if (!index.has(key)) index.set(key, term);
  else if (index.get(key)?.name !== term.name) index.set(key, null);
}

const latin = /[\p{Script=Latin}\p{Script=Cyrillic}\p{Nd}]+/gu;
function spellings(text, visit) {
  for (const row of text.split('\n')) {
    const words = [...row.matchAll(latin)];
    for (let i = 0; i < words.length; i++) {
      const start = words[i].index;
      if (row[start - 1] === '_') continue;
      let end = start;
      for (let j = i; j < Math.min(words.length, i + 5); j++) {
        const word = words[j];
        if (j > i) {
          const separator = row.slice(end, word.index);
          if (!/^[ .·-]{1,3}$/u.test(separator) || /\.\s/.test(separator)) break;
        }
        end = word.index + word[0].length;
        if (row[end] === '_' || end - start > 64) continue;
        visit(row.slice(start, end), i === j);
      }
    }
  }
}

// 长英文词仅允许一次增删、替换或相邻字符互换。短词不做模糊匹配。
function nearWord(a, b) {
  if (Math.abs(a.length - b.length) > 1 || a[0] !== b[0]) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  if (a.length !== b.length)
    return a.slice(i + Number(a.length > b.length)) === b.slice(i + Number(b.length > a.length));
  return (
    a.slice(i + 1) === b.slice(i + 1) ||
    (a[i] === b[i + 1] && b[i] === a[i + 1] && a.slice(i + 2) === b.slice(i + 2))
  );
}

function syllables(text) {
  return require('pinyin-pro').pinyin(text, { toneType: 'none', type: 'array' });
}
const pronunciation = (parts) =>
  parts
    .join(' ')
    .replace(/\b([zcs])h/g, '$1')
    .replace(/ng\b/g, 'n');
// 英文品牌音译中，尾辅音常被识别成带元音的独立汉字，如 /p/ → pu、/k/ → ke。
// 只比较完整的长音节组合，不把短词的辅音骨架当作匹配证据。
function transliteration(parts) {
  return parts
    .map((s) =>
      s
        .replace(/^([bpft])u$/, '$1')
        .replace(/^([gkdt])e$/, '$1')
        .replace(/^xi/, 'si'),
    )
    .join('');
}

// 实时请求会读到刚确认/忽略的词条。只在当前录音会话中复用内容未变的检索索引。
function createTermMatcher({ terms, ignored }, language, session) {
  const cached = session?.polishVocabulary;
  if (
    cached &&
    cached.language === language &&
    cached.terms.length === terms.length &&
    cached.ignored.size === ignored.size &&
    [...ignored].every((word) => cached.ignored.has(word)) &&
    terms.every(({ original, name, meaning }, i) => {
      const old = cached.terms[i];
      return original === old.original && name === old.name && meaning === old.meaning;
    })
  )
    return cached.match;
  const match = indexTerms(terms, ignored, language);
  if (session) session.polishVocabulary = { language, terms, ignored, match };
  return match;
}

function indexTerms(terms, ignored, language) {
  const excluded = new Set([...ignored].map(termIdentity));
  const spelling = new Map(),
    byPrefix = new Map(),
    brands = new Map();
  const chinese = [];
  for (const term of terms) {
    const value = term.original.normalize('NFKC');
    if (/^[\p{Script=Han}]{2,10}$/u.test(value)) chinese.push(term);
    if (!/^[\p{Script=Latin}\p{Script=Cyrillic}\p{Nd} .·_-]+$/u.test(value)) continue;
    const key = termIdentity(value);
    if (key.length < 2 || !/\p{L}/u.test(key)) continue;
    add(spelling, key, term);
    if (/^[a-z]{6,32}$/.test(key)) {
      if (!byPrefix.has(key[0])) byPrefix.set(key[0], []);
      byPrefix.get(key[0]).push([key, term]);
      if (/^[A-Za-z]+$/.test(value))
        add(brands, key.replace(/ee|ea/g, 'i').replace(/ck/g, 'k').replace(/ph/g, 'f'), term);
    }
  }
  const sounds = new Map(),
    lengths = new Set();
  let indexed = false;
  return (rows) => {
    if (!terms.length) return [];
    const text = rows.map((r) => r.text).join('\n');
    const found = new Map();
    function offer(original, term, rank) {
      if (!term || excluded.has(termIdentity(original))) return;
      const prev = found.get(original);
      if (!prev || prev.rank > rank) found.set(original, { ...term, original, rank });
      else if (prev.rank === rank && prev.name !== term.name) prev.ambiguous = true;
    }
    for (const term of terms)
      if (containsTerm(text, term.original))
        offer(term.original, term, term.original === term.name ? 1 : 0);
    if (spelling.size)
      spellings(text, (original, single) => {
        const key = termIdentity(original);
        if (spelling.has(key)) {
          const match = spelling.get(key);
          if (key.length >= 4 || /[A-Z]/.test(original) || !single) offer(original, match, 2);
          else if (key.length === 3) offer(original, match, 4);
        } else if (single && /^[a-z]{6,32}$/.test(key)) {
          for (const [word, term] of byPrefix.get(key[0]) || [])
            if (nearWord(key, word)) offer(original, term, 4);
        }
      });
    const chineseText = rows
      .filter((r) => !/[ぁ-ヿ]/u.test(r.text))
      .map((r) => r.text)
      .join('\n');
    if (
      (chinese.length || brands.size) &&
      !/^ja\b/i.test(language) &&
      /\p{Script=Han}{2}/u.test(chineseText)
    ) {
      if (!indexed) {
        for (const term of chinese) {
          const parts = syllables(term.original);
          lengths.add(parts.length);
          add(sounds, pronunciation(parts), term);
        }
        if (brands.size) for (let k = 4; k <= 8; k++) lengths.add(k);
        indexed = true;
      }
      for (const [phrase] of chineseText.matchAll(/\p{Script=Han}{2,}/gu)) {
        const chars = [...phrase],
          soundsInText = syllables(phrase);
        for (let i = 0; i < chars.length; i++)
          for (const length of lengths) {
            if (i + length > chars.length) continue;
            const parts = soundsInText.slice(i, i + length);
            const term = sounds.get(pronunciation(parts));
            if (term) {
              const original = chars.slice(i, i + length);
              const same = original.filter((ch, n) => ch === term.original[n]).length;
              if (
                same >= 1 ||
                (length >= 3 && parts.join(' ') === syllables(term.original).join(' '))
              )
                offer(original.join(''), term, 3);
            }
            if (brands.size && length >= 4) {
              const brand = brands.get(transliteration(parts));
              if (brand) offer(chars.slice(i, i + length).join(''), brand, 4);
            }
          }
      }
    }
    // 别名优先于规范名，精确命中优先于候选。只把实际命中且预算允许的词发给模型。
    let budget = 640,
      tentative = 0;
    const entries = [];
    for (const item of [...found.values()].sort((a, b) => a.rank - b.rank)) {
      if (item.ambiguous || (item.rank >= 3 && tentative >= 6)) continue;
      const entry = [item.original, item.name, [...item.meaning].slice(0, 64).join('')];
      if (item.rank >= 3) entry.push('?');
      const cost = estimatedTokens(JSON.stringify(entry)) + 1;
      if (cost > budget) continue;
      budget -= cost;
      if (item.rank >= 3) tentative++;
      entries.push(entry);
    }
    return entries;
  };
}
module.exports = { createTermMatcher };
