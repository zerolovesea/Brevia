// 常用汉字、西里尔字母按一个 token、韩文音节按两个估算，避免直接按 UTF-8 字节预留。
// 实际超窗由引擎报告，再按来源边界分块。
function tokenHalfUnits(ch) {
  if (ch.codePointAt(0) < 128) return 1;
  if (/[\u3400-\u9fff\u0400-\u052f]/u.test(ch)) return 2;
  return /[\uac00-\ud7a3]/u.test(ch) ? 4 : 2 * Buffer.byteLength(ch);
}

function estimatedTokens(text) {
  let halfTokens = 0;
  for (const ch of text) halfTokens += tokenHalfUnits(ch);
  return Math.ceil(halfTokens / 2);
}

function splitByBudget(text, budget, preserveSources = false) {
  if (budget < 128) throw new Error('Summary prompt exceeds the available model context');
  const chunks = [];
  let lines = [],
    used = 0;
  const flush = () => {
    if (lines.length) chunks.push(lines.join('\n'));
    lines = [];
    used = 0;
  };
  for (const line of text.split('\n')) {
    const size = estimatedTokens(line) + 1;
    if (used + size > budget) flush();
    if (size <= budget) {
      lines.push(line);
      used += size;
      continue;
    }
    const prefix = /^S\d+ \[[\d:]+\] /.exec(line)?.[0] || '';
    // 归并输入是一行一条事实。超长事实拆开后，每个片段仍须携带同一组来源。
    const marks = preserveSources
      ? [...line.matchAll(/\[\[(?:conclusion|decision|action|cause):[^\]\n]*\]\]/g)]
      : [];
    const suffix = marks.length ? ' ' + marks.map((m) => m[0]).join(' ') : '';
    const body = suffix
      ? line.replace(/\[\[(?:conclusion|decision|action|cause):[^\]\n]*\]\]/g, '').trimEnd()
      : line;
    const initial = estimatedTokens(prefix + suffix) * 2;
    if (initial + 8 > budget * 2)
      throw new Error('Fact references exceed the summary context budget');
    let part = prefix,
      cost = initial;
    for (const ch of body.slice(prefix.length)) {
      const n = tokenHalfUnits(ch);
      if (cost + n > budget * 2) {
        chunks.push(part + suffix);
        part = prefix;
        cost = initial;
      }
      part += ch;
      cost += n;
    }
    chunks.push(part + suffix);
  }
  flush();
  return chunks;
}

function splitSummaryRetry(part) {
  // 128 是初次分块的预算下限，短发言密集时仍可按完整发言缩小请求。
  const lines = part.split('\n');
  if (lines.length > 1) {
    const middle = Math.ceil(lines.length / 2);
    return [lines.slice(0, middle).join('\n'), lines.slice(middle).join('\n')];
  }

  // 一段仍有几句时按句子切开，保持原段号、时间和说话人。
  const prefix = /^S\d+ \[[\d:]+\] (?:[^:\n]{1,80}: )?/.exec(part)?.[0] || '';
  const body = part.slice(prefix.length);
  const lastContent = body.search(/[\p{L}\p{N}][^\p{L}\p{N}]*$/u);
  const breaks = [...body.matchAll(/[。！？!?；;]|\.(?=\s)/gu)]
    .map((match) => match.index + 1)
    .filter((index) => index <= lastContent);
  if (breaks.length) {
    const middle = breaks.reduce((best, index) =>
      Math.abs(index - body.length / 2) < Math.abs(best - body.length / 2) ? index : best,
    );
    return [prefix + body.slice(0, middle), prefix + body.slice(middle).trimStart()];
  }
  const size = estimatedTokens(part);
  return size > 128 ? splitByBudget(part, Math.max(128, Math.ceil(size / 2))) : [];
}

// 提取请求失败时只重做对应的来源范围。成功兄弟分块继续用于同一轮成稿。
function extractSummaryParts(part, read, { limit, wait, previousLine = '', retryMalformed }) {
  async function extract(source, preceding, depth) {
    await wait();
    try {
      return await read(source, preceding, depth === 0);
    } catch (error) {
      await wait();
      // 持续超限可能来自固定的请求参数，限制每个原始分块的重试深度。
      if (
        depth >= 7 ||
        (!limit(error) && !(retryMalformed && depth < 2 && error instanceof SyntaxError))
      )
        throw error;
      const smaller = splitSummaryRetry(source);
      if (smaller.length < 2) throw error;
      const results = [];
      for (const piece of smaller) {
        results.push(...(await extract(piece, preceding, depth + 1)));
        const lastLine = piece.split('\n').at(-1);
        preceding = estimatedTokens(lastLine) <= 120 ? lastLine : '';
      }
      return results;
    }
  }
  return extract(part, previousLine, 0);
}

function normalizeDigits(text) {
  return text
    .replace(/[٠-٩۰-۹]/g, (digit) => String(digit.codePointAt(0) & 15))
    .replace(/٫/g, '.')
    .replace(/٬/g, ',')
    .replace(/٪/g, '%');
}

function unsupportedFact(fact, quotes) {
  const numbers = normalizeDigits(fact).match(/\d+(?:[.,]\d+)?/g) || [];
  const values = quotes.flatMap((q) => normalizeDigits(q).match(/\d+(?:[.,]\d+)?/g) || []);
  const invented = numbers.some((n) => {
    // 一两位数字可能是模板的序号或语言转换。避免把原话里的 15 当成 5。
    return !values.includes(n) && (n.length >= 3 || values.some((v) => v.includes(n)));
  });
  const asked =
    quotes.every((q) => /[?？؟]\s*$/.test(q) && !/[。.!！]/.test(q)) &&
    !/[?？؟]|待确认|是否|尚未|不确定|unconfirmed|غير مؤكد|لم يُحسم/i.test(fact);
  return invented || asked;
}

// 限于模型已经引用的字幕，不以内容相似为由跨段移动时间戳。
function verifyFactSources(markdown, segments) {
  const plain = (text) =>
    text
      .toLowerCase()
      .normalize('NFKC')
      .replace(/[^\p{L}\p{N}%+.-]+/gu, '')
      .replace(/[.]+$/, '');
  const causal =
    /因为|由于|导致|致使|造成|归因|原因|缘于|所以|从而|不足|缺少|缺乏|过高|过低|太短|只有|why|because|due to|result|caus|lack|insufficient|reason|therefore|deshalb|wegen|carence|raison|manque|motivo|debido|falta|ため|ので|要因|不足|때문|원인|부족|причин|из-за|بسبب|لأن|أدى إلى|نتيجة/iu;
  return markdown
    .split('\n')
    .map((line) => {
      const fact = line
        .replace(/\[\[(?:cause|action|decision|conclusion):[^\]]*\]\]/g, '')
        .replace(/^\s*(?:[-*+]\s+|\d+[.)]\s+)/, '')
        .trim();
      // 数字被改写、或唯一依据是问句时，略去没有依据的总结，避免用整段逐字稿替代总结。
      const marks = [...line.matchAll(/\[\[(?:cause|action|decision|conclusion):([^\]]+)\]\]/g)];
      const ids = [...new Set(marks.flatMap((mark) => mark[1].split(',').map((id) => id.trim())))];
      const quotes = ids.map(
        (id) => /^S[1-9]\d*$/.test(id) && segments[Number(id.slice(1)) - 1]?.text,
      );
      if (quotes.length && quotes.every(Boolean)) {
        if (unsupportedFact(fact, quotes)) return '';
      }
      return line.replace(
        /\[\[(cause|conclusion|decision|action):([^\]]*)\]\]/g,
        (_, kind, references) => {
          let ids = references
            .split(',')
            .map((v) => v.trim())
            .filter((id) => /^S[1-9]\d*$/.test(id) && segments[Number(id.slice(1)) - 1]);
          const quote = (id) => segments[Number(id.slice(1)) - 1].text;
          const han = plain(fact).match(/[\u3400-\u9fff]{2,}/g) || [];
          if (han.length) {
            // 仅有「嗯、先说吧」等无关字幕时去掉误引，保留正文供读者核对。
            const pairs = han.flatMap((word) =>
              Array.from(word.matchAll(/(?=(..))/gu), (m) => m[1]),
            );
            ids = ids.filter((id) => {
              const source = plain(quote(id));
              return pairs.some((word) => source.includes(word)) || !/[\u3400-\u9fff]/.test(source);
            });
          }
          const exact = ids.filter(
            (id) => plain(fact).length >= 4 && plain(quote(id)).includes(plain(fact)),
          );
          if (exact.length && !causal.test(fact)) ids = exact;
          if (
            kind === 'cause' &&
            /\d/.test(normalizeDigits(fact)) &&
            !causal.test(fact) &&
            ids.length &&
            ids.every((id) => !causal.test(quote(id)))
          )
            kind = 'conclusion';
          return '[[' + kind + ':' + ids.join(',') + ']]';
        },
      );
    })
    .join('\n');
}
module.exports = {
  estimatedTokens,
  splitByBudget,
  extractSummaryParts,
  verifyFactSources,
  unsupportedFact,
};
