const { meetingNumbers } = require('./summary-facts.cjs');
const { containsTerm } = require('./glossary-candidate.cjs');
const { replaceGlossaryMarkdown } = require('../../frontend/glossary-markdown.js');

// 已确认且只是同一标识符的不同读法，可在通过校验后统一显示。歧义别名依然由模型结合
// 原句判断；不做模糊匹配，不替换代码、链接或改变数字、单位、大小写和原始引文。
function confirmedSpelling(terms, segments) {
  const key = (word) => meetingNumbers(word).replace(/\s+/gu, '');
  const spellings = terms
    .filter(
      ([original, name]) =>
        original &&
        original !== name &&
        /^[a-z0-9]+$/iu.test(name) &&
        /[a-z]/iu.test(name) &&
        key(original) === name,
    )
    .map(([original, name]) => ({ original, name }));
  if (!spellings.length) return;
  return (text, ids) => {
    if (!text) return text;
    const matched = spellings.filter(
      ({ original }) =>
        text.includes(original) && ids.some((id) => containsTerm(segments[id - 1]?.text, original)),
    );
    return replaceGlossaryMarkdown(text, matched);
  };
}

// 找到问答之间的短复述。只指示模型回看原话，不能据此自动替换转写、数字或已确认术语。
function clarifications(segments) {
  const hints = [];
  for (let i = 1; i < segments.length; i++) {
    const normalize = (s) =>
      meetingNumbers(s)
        .replace(/(\d)\s+(?=[万亿])/gu, '$1')
        .trim();
    const text = normalize(segments[i].text);
    if (text.length > 48) continue;
    const before = normalize(segments[i - 1].text);
    if (!/[?？]/u.test(before)) continue;
    for (const word of text.match(/[\d\p{Script=Han}]{4,}|[a-zA-Z]{5,}/gu) || []) {
      if (before.includes(word) || new Set(word).size < 4) continue;
      const start = before.indexOf(word.slice(0, 3));
      if (start < 0) continue;
      const prior = before.slice(start, start + word.length);
      if (prior.length !== word.length || [...word].filter((c, k) => prior[k] !== c).length !== 1)
        continue;
      // 数量和日期不能靠发音相似消歧。只提示相邻短答中互异的文字。
      const changed = [...word].findIndex((c, k) => prior[k] !== c);
      if (/[\d〇零一二两三四五六七八九十百千万亿年月日%]/u.test(word[changed] + prior[changed]))
        continue;
      hints.push([i, i + 1, prior, word]);
      break;
    }
  }
  return hints;
}

// 术语可能只在紧邻回答里说出，且转写采用已确认的别名。只有本题确实提供、逐字命中且
// 唯一的邻接来源才可补充。原引用本身仍须为说明提供依据，不能从词条定义补出事实。
function termEvidence(text, ids, includedTerms, allowed, segments, clarifications) {
  const extra = new Set();
  for (const [a, b, , reply] of wordingEvidence(text, ids, clarifications)) {
    if (
      !ids.includes(b) &&
      allowed.has(a) &&
      allowed.has(b) &&
      literal(text).includes(literal(reply))
    )
      extra.add(b);
  }
  for (const [spoken, name] of includedTerms) {
    if (!name || name === spoken || !containsTerm(text, name)) continue;
    const has = (id) =>
      containsTerm(segments[id - 1].text, spoken) || containsTerm(segments[id - 1].text, name);
    if (ids.some(has)) continue;
    const nearby = new Set(
      ids.flatMap((n) => [n - 1, n + 1]).filter((n) => allowed.has(n) && has(n)),
    );
    if (nearby.size === 1) extra.add(nearby.values().next().value);
  }
  return extra.size ? [...ids, ...extra].sort((a, b) => a - b) : ids;
}

// 去除不影响指代的口头停顿和连接词，仅用于找到需要重新核对的片段，绝不改写原声。
const literal = (s) =>
  meetingNumbers(s)
    .toLowerCase()
    .replace(/[的呃嗯\s，,]/gu, '');
function wordingEvidence(text, ids, hints = [], variantOnly = false) {
  if (!hints.length) return [];
  const value = literal(text);
  return hints.filter(
    ([a, b, variant, reply]) =>
      (value.includes(literal(variant)) || (!variantOnly && value.includes(literal(reply)))) &&
      ids.some((id) => Math.min(Math.abs(id - a), Math.abs(id - b)) <= 3),
  );
}

function wordingHints(segments, terms) {
  return clarifications(segments)
    .filter(
      ([, , a, b]) =>
        !terms.some(([original, name]) =>
          [original, name].some((word) => containsTerm(a, word) || containsTerm(b, word)),
        ),
    )
    .slice(0, 16);
}

// 只认可自述的职能。称呼、行业名、被讨论的第三人和说话人序号均不是身份依据。
// 同一音轨同一人有多个说法时不选边。身份只供本地校验，避免全局提示把同一职能强加给其他说话人。
function speakerRoles(segments) {
  const roles = new Map();
  const self =
    /(?:我们?|我方)(?:这边)?(?:因为|其实|就|本身|目前|主要|这边|现在|作为)*是(?:负责)?([\p{Script=Han}]{1,5}?(?:侧|方|团队|部门|负责人))(?=嘛|啊|呀|的|来|在|负责|[，。；,\s]|$)/gu;
  for (const [index, s] of segments.entries()) {
    if (!s.speaker || s.speaker_name === 'Unknown speaker') continue;
    for (const [, name] of s.text.matchAll(self)) {
      if (/^(?:对方|双方|一方|另一方|地方|其他方|那方|这方)$/u.test(name)) continue;
      const key = JSON.stringify([s.track, s.speaker]);
      const previous = roles.get(key);
      if (!roles.has(key)) roles.set(key, [index + 1, s.speaker_name || s.speaker, name]);
      else if (previous?.[2] !== name) roles.set(key, null);
    }
  }
  return [...roles.values()].filter(Boolean).slice(0, 12);
}

function rolesForSources(roles, ids, segments) {
  return roles.filter(([id]) =>
    ids.some(
      (n) =>
        segments[id - 1].speaker === segments[n - 1].speaker &&
        segments[id - 1].track === segments[n - 1].track,
    ),
  );
}
const roleKey = (s) => s.replace(/[侧方]$/u, '');
function ungroundedAssignment(text, quotes, roles = []) {
  // 被提及、提出要求和实际收件是不同的关系。不能凭另一段的称呼给交付物指定收件方。
  const recipients =
    /(?:给|交至|送至|发至|供|向)([\p{Script=Han}]{2,5}?[侧方])(?=参考|查阅|使用|提供|发放|交付|发送|提交|评估|确认|分析|[，。；,\s]|$)/gu;
  for (const [, actor] of text.matchAll(recipients)) {
    if (!quotes.some((q) => q.includes(actor))) return true;
  }
  if (
    /(?:[\p{Script=Han}]{1,4}老师|[\p{Script=Han}]{1,3}(?:先生|女士))(?=认为|答应|同意|表示|确认|提出|承诺|负责|建议|需要|提供)/u.test(
      text,
    ) &&
    !quotes.some((q) => q.includes(text))
  )
    return true;
  // 只有交付、分工等会改变责任的表述才要求明确职能，不限制一般行业描述。
  const assignment =
    /(?:^|[，。；：,\n]|由|随后|再由|改由)(?:由)?([\p{Script=Han}]{2,5}?[侧方])(?:将|先|来|会后|会|再|同意|负责|答应|明确|可以|也|承诺|确认)*(?:负责|提供|发送|提交|发给|交付|返回|承诺|同意|配合|评估|判断|安排|整理|承担|测试)/gu;
  for (const [, phrase] of text.matchAll(assignment)) {
    // “若由甲方返回”“需要乙方提供”中，条件和请求动词不属于角色名称。
    const actor = phrase.replace(
      /^(?:(?:若|如|如果|仍|改|应|将)?由|需要?|希望|要求|请)(?=.{2})/u,
      '',
    );
    if (
      /^(?:再由|双方|对方|我方|另一方|一方|各方|共同|多方|所有方|接收方|收件方|(?:供|给|由|向)对方)$/u.test(
        actor,
      )
    )
      continue;
    if (roles.some(([, , name]) => roleKey(name) === roleKey(actor))) continue;
    if (!quotes.some((q) => q.includes(actor))) return true;
  }
  return false;
}

module.exports = {
  wordingHints,
  wordingEvidence,
  termEvidence,
  speakerRoles,
  rolesForSources,
  ungroundedAssignment,
  confirmedSpelling,
};
