const { normalizeDigits, meetingNumbers, lostNegation } = require('./summary-facts.cjs');
const { unsupportedMeasures } = require('./speech-quantities.cjs');
const { inverted } = require('./meeting-relations.cjs');

// 将数字、日期和语气按原文位置比较，防止金额对调或否定从一个数字移到另一个数字。
const figures = /[+-]?\p{Nd}+(?:[.,:/-]\p{Nd}+)*|\p{Sc}|[%‰]/gu;
const chineseFigures =
  /(?:百分之|负)?[〇零一二两兩三四五六七八九十百千万萬亿億兆]+(?:点[零一二三四五六七八九]+)?(?=[年月日号號点时分秒周天个元块万亿%]|[^\p{L}\p{N}]|$)/gu;
const dates =
  /(?:星期|周|週|礼拜)[一二三四五六日天]|(?:今|明|昨|后|前)天|(?:上|下|本)(?:[周週][一二三四五六日天]?|月|季度)|(?<!\p{L})(?:january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec|monday|tuesday|wednesday|thursday|friday|saturday|sunday|today|tomorrow|yesterday)(?!\p{L})/gu;
const units =
  /(?<=[\p{Nd}零一二两三四五六七八九十百千万亿])(?:万元|亿元|美元|人民币|欧元|日元|港元|元|万|萬|亿|億|年|月|日|号|时|点|小时|分钟|秒|公斤|千克|公里|米|毫秒|个百分点|パーセント|円|원|년|월|일|(?:k|m|b|bn)(?![a-z]))|(?<![a-z])(?:usd|eur|gbp|jpy|rmb|cny|dollars?|euros?|pounds?|thousand|million|billion|percent|kg|km|mb|gb|ms|hours?|minutes?|seconds?)(?![a-z])/gu;
const negative =
  /不|没|沒|未|无|無|否|禁止|(?<![识識区分个类级])别(?=再|去|做|发|用|把|忘|说)|勿|ない|なかった|ません|なくて|않|없|못|n['’]t\b|(?<!\p{L})(?:no|not|never|none|cannot|without|neither|nor|sin|nunca|tampoco|pas|jamais|sans|aucun|nicht|nie|kein(?:e[smnr]?)?|ohne|не|нет|никогда|без|لا|لم|لن|ليس|غير|بدون)(?!\p{L})/gu;
const uncertain =
  /可能|或许|也许|大概|预计|估计|计划|暂定|待定|待确认|是否|似乎|かもしれ|でしょう|예정|아마|수도|(?<!\p{L})(?:maybe|might|may|could|perhaps|probably|possibly|likely|tentative|uncertain|whether|expected|planned|quizás?|tal vez|probablemente|peut-être|possible|vielleicht|eventuell|wahrscheinlich|может|возможно|вероятно|ربما|قد|محتمل)(?!\p{L})/gu;

const condition =
  /如果|只有|除非|否则|只要|假如|假设|尚待|能否|建议|假使|若(?=是|有|要)|前提|取决于|\b(?:if|unless|assuming|provided|suggest|propose|depending)\b/giu;

function signature(text) {
  const s = normalizeDigits(text.normalize('NFKC'))
    .toLowerCase()
    .replace(/−/g, '-')
    .replace(/(\d)\s+(?=[年月日号元万亿]|(?:bn|[kmb])\b)/g, '$1');
  const fields = [];
  for (const pattern of [figures, chineseFigures, dates, units, negative, uncertain, condition]) {
    for (const match of s.matchAll(pattern)) {
      const value = pattern === negative ? '!' : pattern === uncertain ? '?' : match[0];
      fields.push({ index: match.index, value });
    }
  }
  return fields
    .sort((a, b) => a.index - b.index)
    .map((f) => f.value)
    .join('|');
}

function sameFacts(source, proposed) {
  return source === proposed || signature(source) === signature(proposed);
}

const clauses = (text) => text.split(/[，、；。！？;!?]|[.,](?!\d)/u).filter((part) => part.trim());
const owners = (text) =>
  [
    ...text
      .toLowerCase()
      .matchAll(
        /由([\p{L}\p{N}]{1,12}?)(?:提交|跟进|交付|组织|执行|负责|确认|处理|维护|审核)|(\p{Script=Han}{1,6})(?:负责|牵头|主导)|([\p{Script=Latin}'’-]+)\s+(?:owns|will handle|is responsible for)\b/gu,
      ),
  ].map((m) => m[1] || m[3] || m[2].slice(-3));
const compact = (text) =>
  meetingNumbers(text)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');

// 不能只比较整段数字和否定词的顺序。检查相同分句中的归属，另查明确写出的负责人。
function changedScope(source, proposed) {
  if (inverted(proposed, [source]) || lostNegation(proposed, [source])) return true;
  const before = clauses(source),
    after = clauses(proposed);
  if (
    before.length === after.length &&
    before.length > 1 &&
    before.some((part, i) => !sameFacts(part, after[i]))
  )
    return true;
  if (before.length !== after.length) {
    // 标点改变也能把“不”移到别的动作上。相同的词只看限定词后面的具体对象。
    const targets = (text) =>
      [negative, uncertain, condition].flatMap((pattern) =>
        [...text.toLowerCase().matchAll(pattern)].map((m) =>
          compact(text.slice(m.index + m[0].length)).slice(0, 4),
        ),
      );
    if (targets(source).join('|') !== targets(proposed).join('|')) return true;
  }
  const a = owners(source),
    b = owners(proposed);
  return (
    a.length !== b.length || a.some((value, i) => !(value.endsWith(b[i]) || b[i].endsWith(value)))
  );
}

// 实时建议自动写入时，逐项检查具体对象、日期、数量和语气。没有足够依据仍可手动选用。
function supportedNote(text, quotes, exact) {
  const statement = compact(text);
  if (!statement || inverted(text, quotes) || lostNegation(text, quotes)) return false;
  const source = quotes.join('\n');
  if (unsupportedMeasures(text, quotes, true)) return false;
  const calendar = new Set(source.toLowerCase().match(dates) || []);
  if ((text.toLowerCase().match(dates) || []).some((value) => !calendar.has(value))) return false;
  const speakers = owners(source);
  if (owners(text).some((actor) => !speakers.some((s) => s === actor || s.endsWith(actor))))
    return false;
  const guarded = (value) => {
    // “不足”是程度描述，可与“偏少”“短缺”等互换，不能据此省略真正的否定。
    const words = value.toLowerCase().replace(/不足(?!以)/gu, '短缺');
    return [negative, uncertain, condition].map((re) => words.match(re)?.length || 0);
  };
  const qualified = guarded(text);
  const matches = (value) => guarded(value).every((n, i) => n === qualified[i]);
  // 引用整句而不是任意子串，防止“暂不执行”中的“执行”绕过否定核验。
  const statements = quotes.flatMap((q) => q.split(/[。！？!?；;\n]|\.(?!\d)/u).filter(Boolean));
  if (statements.some((s) => compact(s).includes(statement) && matches(s))) return true;
  if (exact || !matches(source) || owners(text).length) return false;
  if (qualified.some(Boolean) && changedScope(source, text)) return false;
  return coverage(text, source);
}

// 计算原句直接覆盖的文字位置。连续短语中的重叠二元组只算一次。
function overlapScore(text, source) {
  const pieces = text
    .toLowerCase()
    .matchAll(
      /(?=([\p{Script=Han}\p{Script=Hangul}\p{Script=Katakana}\p{Script=Hiragana}]{2}))|([\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Arabic}]{3,})/gu,
    );
  const speech = compact(source);
  const found = new Set(),
    matched = new Set();
  for (const m of pieces) {
    const word = m[1] || m[2];
    if (!speech.includes(word)) continue;
    found.add(word);
    for (let i = 0; i < word.length; i++) matched.add(m.index + i);
  }
  return { count: found.size, ratio: matched.size / Math.max(compact(text).length, 1) };
}
function coverage(text, source) {
  const { count, ratio } = overlapScore(text, source);
  return count >= 2 && ratio >= 0.5;
}

// 短初稿可能只说了结论。补全对方意见后，不按相对字数裁掉整段，长扩写逐句核对本段引文。
function withinReviewScope(original, revision, quotes) {
  if (revision.length <= Math.max(96, original.length * 1.45 + 18)) return true;
  const source = quotes.join('\n');
  if (revision.length > 220 || compact(revision).length > compact(source).length) return false;
  return revision
    .split(/[。！？!?；;]|\.\s/u)
    .filter((s) => compact(s))
    .every((sentence) => compact(source).includes(compact(sentence)) || coverage(sentence, source));
}

// 已知有相邻题材料时逐句对照。整段有部分重合，不能证明另一句也属于同一议题。
// 只拒绝在另一组原话有较强字面依据、在本题依据明显不足的分句。
function borrowsEvidence(text, quotes, excluded) {
  if (!excluded.length) return false;
  const here = quotes.join('\n'),
    elsewhere = excluded.join('\n');
  return clauses(text).some((sentence) => {
    if (compact(sentence).length < 4) return false;
    const own = overlapScore(sentence, here).ratio;
    if (own >= 0.6) return false;
    const other = overlapScore(sentence, elsewhere);
    return other.count >= 2 && other.ratio >= 0.65 && other.ratio - own >= 0.35;
  });
}

// 同义转述可以低重合，故只选出疑点交给原话复核，不据分数添加引用或建立因果。
function needsGrounding(text, quotes, reviewed = false) {
  const source = quotes.join('\n');
  if (compact(text).length < 20 || !/\p{Script=Han}/u.test(text + source)) return false;
  if (overlapScore(text, source).ratio < 0.25) return true;
  return (
    !reviewed &&
    text
      .split(/[。；！？!?;]/u)
      .some((part) => compact(part).length >= 18 && overlapScore(part, source).ratio < 0.08)
  );
}

// 术语复核不做第二次全文写作。新分句须独立落到原话，且不能改动原有责任人、时间和前提。
function groundedRevision(original, proposed, quotes) {
  if (inverted(proposed, [original, ...quotes]) || lostNegation(proposed, quotes)) return false;
  if (clauses(original).length === clauses(proposed).length && changedScope(original, proposed))
    return false;
  if (owners(original).join('|') !== owners(proposed).join('|')) return false;
  const source = quotes.join('\n');
  if (unsupportedMeasures(proposed, quotes, true)) return false;
  const calendar = (sentence) => sentence.toLowerCase().match(dates) || [];
  if (calendar(original).join('|') !== calendar(proposed).join('|')) return false;
  const order =
    /(?:等到?|收到|满足|完成|通过|确认).{0,30}(?:后才|后再|再|之后|然后)|\b(?:after|before|once|until|when)\b/iu;
  if (order.test(original) && !order.test(proposed)) return false;
  if ((original.match(condition) || []).join('|') !== (proposed.match(condition) || []).join('|'))
    return false;
  const prior = clauses(original).map(compact);
  const speech = clauses(source);
  return clauses(proposed).every(
    (part) =>
      prior.includes(compact(part)) ||
      speech.some(
        (s) =>
          (compact(s).includes(compact(part)) || coverage(part, s)) &&
          [negative, uncertain].every(
            (re) => !(s.match(re) && !part.match(re) && !part.match(negative)),
          ),
      ),
  );
}
module.exports = {
  sameFacts,
  changedScope,
  supportedNote,
  groundedRevision,
  needsGrounding,
  withinReviewScope,
  overlapScore,
  borrowsEvidence,
};
