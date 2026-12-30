const { normalizeDigits, meetingNumbers, unsupportedMeasures } = require('./speech-quantities.cjs');
const { reasonQuestion } = require('../../frontend/summary-rules.js');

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
    const prefix = /^S\d+ \[[\d:]+\] (?:[^:\n]{1,80}: )?/.exec(line)?.[0] || '';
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
        (!limit(error) && !(depth < 2 && error instanceof SyntaxError && retryMalformed?.(error)))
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

function unsupportedFact(fact, quotes) {
  const numbers = meetingNumbers(fact).match(/\d+(?:[.,]\d+)?/g) || [];
  const values = quotes.flatMap((q) => meetingNumbers(q).match(/\d+(?:[.,]\d+)?/g) || []);
  const invented = numbers.some((n) => {
    // 一两位数字可能是模板的序号或语言转换。避免把原话里的 15 当成 5。
    return !values.includes(n) && (n.length >= 3 || values.some((v) => v.includes(n)));
  });
  const asked =
    quotes.every((q) => /[?？؟]\s*$/.test(q) && !/[。.!！]/.test(q)) &&
    !/[?？؟]|待确认|是否|尚未|不确定|unconfirmed|غير مؤكد|لم يُحسم/i.test(fact);
  return invented || asked;
}

// 原话中「不会提交测试报告」包含了「提交测试报告」的全部字面内容。
// 先定位否定所支配的动作，再看该动作在引用中最后一次出现时的语气，不能借用另一分句的“不”。
function lostNegation(text, quotes) {
  const negator =
    /(?:不(?:会再?|要再?|应当?|得再?|能再?|可以|必|用|再|打算|准备|同意|允许|需要|计划|太可能)?|(?:尚|并)?未(?:能|曾)?|没有|没(?:有|能)?|禁止|拒绝|请勿|请别|无需|无法|\b(?:not|never|cannot|won['’]t|don['’]t|shouldn['’]t|can['’]t|mustn['’]t)\b)\s*/giu;
  if (!quotes.some((s) => s.search(negator) >= 0)) return false;
  const split = (s) =>
    s
      .normalize('NFKC')
      .toLowerCase()
      .split(/[，,。；;!?！？\n]|[.](?!\d)|但是|而且|改为|而是|\b(?:but|instead)\b/u);
  const source = quotes.flatMap(split);
  const result = split(text);
  const targets = new Set();
  for (const part of source)
    for (const match of part.matchAll(negator)) {
      const tail = part.slice(match.index + match[0].length).trim();
      const action = tail.match(/^[\p{Script=Han}A-Za-z0-9]{4,8}/u)?.[0];
      const phrase = /^[a-z]/u.test(tail) ? tail.match(/^[a-z]+(?:\s+[a-z]+){1,3}/u)?.[0] : action;
      if (phrase) targets.add(phrase);
    }
  const negated = (part, at) =>
    [...part.slice(0, at).matchAll(negator)].some((m) =>
      /^(?:再|马上|先|直接|立即|继续|正式|去|现在|已经|actually\s+|yet\s+|immediately\s+)*$/u.test(
        part.slice(m.index + m[0].length, at),
      ),
    );
  for (const target of targets) {
    if (
      !result.some((s) => {
        const at = s.indexOf(target);
        return (
          at >= 0 &&
          !negated(s, at) &&
          !/(?:尚待|暂缓|推迟|取消|推后|暂停|不确定是否|能否|是否|按需|待确认|尚无|缺少)$/u.test(
            s.slice(0, at),
          )
        );
      })
    )
      continue;
    const latest = source.findLast((s) => s.includes(target));
    if (negated(latest, latest.lastIndexOf(target))) return true;
  }
  return false;
}

// 结构化内容没有列表序号。短数字也必须见于证据，不能用其他金额或百分比代替。
function contradictedFact(text, quotes) {
  const digits = (value) =>
    meetingNumbers(value)
      .replace(/(\d),(?=\d{3}(?:\D|$))/g, '$1')
      .match(/\d+(?:[.,]\d+)?(?:%|万|亿)?/g) || [];
  const values = new Set(quotes.flatMap(digits));
  if (digits(text).some((number) => !values.has(number))) return true;
  // 数值的金额属性也必须有依据。“预算”“金额”等即便没写币种仍会改变数字的含义。
  const amounts = (s) =>
    [
      ...meetingNumbers(s)
        .replace(/\s+/gu, '')
        .matchAll(
          /(?:预算|金额|费用|成本|单价|报价|收入)(?:为|是|约为?|达|共)?(\d+(?:\.\d+)?[万亿]?)|(\d+(?:\.\d+)?[万亿]?)(?:元|美元|人民币|预算|金额|费用|成本|单价|报价|收入)/gu,
        ),
    ].map((m) => m[1] || m[2]);
  if (amounts(text).some((amount) => !quotes.some((quote) => amounts(quote).includes(amount))))
    return true;
  // 数字相同也可能移用了单位，或把同一句里的百分比安到了另一项指标上。
  const compact = (value) => meetingNumbers(value).replace(/\s+/gu, '');
  if (unsupportedMeasures(text, quotes) || lostNegation(text, quotes)) return true;
  const rates = (value) => [
    ...compact(value).matchAll(
      /(\p{Script=Han}{2}率)(?:是|为|有|约|达到|为约|约为|[:：])?(\d+(?:\.\d+)?%)/gu,
    ),
  ];
  const sourceRates = quotes.flatMap(rates);
  for (const [, metric, value] of rates(text)) {
    const matches = sourceRates.filter((item) => item[2] === value);
    if (matches.length && !matches.some((item) => item[1] === metric)) return true;
  }
  // 专门拦截原句仅删去否定/推测词的反向改写，避免将同段无关的否定扩展到整段。
  const flat = (s) =>
    s
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]/gu, '');
  const qualifier =
    /尚未|并未|没有|并不|不是|并非|不再|无法|未能|可能|或许|也许|不|未|\b(?:not|never|maybe|possibly)\b/giu;
  const claim = flat(text);
  if (!claim || quotes.some((quote) => flat(quote).includes(claim))) return false;
  return (
    quotes.some((quote) => flat(quote.replace(qualifier, '')).includes(claim)) ||
    (qualifier.test(text) &&
      quotes.some((quote) => flat(quote).includes(flat(text.replace(qualifier, '')))))
  );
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
  const pairs = (text) =>
    (plain(text).match(/[\u3400-\u9fff]{2,}/g) || []).flatMap((word) =>
      Array.from(word.matchAll(/(?=(..))/gu), (m) => m[1]),
    );
  const quote = (id) => segments[Number(id.slice(1)) - 1]?.text;
  let heading = '';
  return markdown
    .split('\n')
    .map((line) => {
      const fact = line
        .replace(/\[\[(?:cause|action|decision|conclusion):[^\]]*\]\]/g, '')
        .replace(/^\s*(?:[-*+]\s+|\d+[.)]\s+)/, '')
        .trim();
      const title = /^#{1,6}\s+(.+)/.exec(fact);
      if (title) heading = title[1].replace(/^[* ]+|[* ]+$/g, '');
      const retained = new Set();
      const result = line.replace(
        /\[\[(cause|conclusion|decision|action):([^\]]*)\]\]/g,
        (_, kind, references) => {
          let ids = references
            .split(',')
            .map((v) => v.trim())
            .filter((id) => /^S[1-9]\d*$/.test(id) && quote(id));
          const words = pairs(fact);
          const outcome =
            !title && (kind === 'cause' || reasonQuestion.test(heading))
              ? pairs(heading.replace(reasonQuestion, ''))
              : [];
          if (words.length) {
            const supported = ids.filter((id) => {
              const source = plain(quote(id));
              return words.some((word) => source.includes(word)) || !/[\u3400-\u9fff]/.test(source);
            });
            // 原因可以单独成句。只在理由本身有依据时保留同时引用的结果，后续仍需核对因果方向。
            ids =
              supported.length && outcome.length
                ? ids.filter(
                    (id) =>
                      supported.includes(id) ||
                      outcome.some((word) => plain(quote(id)).includes(word)),
                  )
                : supported;
          }
          if (!outcome.length && !causal.test(fact) && plain(fact).length >= 4) {
            const exact = ids.filter((id) => plain(quote(id)).includes(plain(fact)));
            if (exact.length) ids = exact;
          }
          for (const id of ids) retained.add(id);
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
      // 用最终有效的段号核对数字和问句。混入无效编号不能跳过检查。
      if (!retained.size && /\[\[(?:cause|action|decision|conclusion):[^\]]*\]\]/.test(line))
        return '';
      return retained.size && unsupportedFact(fact, [...retained].map(quote)) ? '' : result;
    })
    .join('\n');
}
module.exports = {
  normalizeDigits,
  meetingNumbers,
  estimatedTokens,
  splitByBudget,
  extractSummaryParts,
  verifyFactSources,
  unsupportedFact,
  lostNegation,
  contradictedFact,
};
