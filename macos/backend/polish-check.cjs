const { meetingNumbers } = require('./summary-facts.cjs');
const { preservesEntities } = require('./speech-quantities.cjs');
const { sameFacts, changedScope } = require('./statement-evidence.cjs');
const scripts = [
  /\p{Script=Han}/gu,
  /[ぁ-ヿ]/gu,
  /\p{Script=Hangul}/gu,
  /\p{Script=Latin}/gu,
  /\p{Script=Cyrillic}/gu,
  /\p{Script=Arabic}/gu,
];
function copiedContext(source, proposed, references) {
  const compact = (value) => value.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  const after = compact(proposed);
  const before = compact(source);
  if (after.length > before.length * 2 + 8) return true;
  const width = /\p{Script=Han}/u.test(after) ? 10 : 20;
  if (after.length < width) return false;
  const other = references.map(compact).join('\n');
  for (let i = 0; i <= after.length - width; i += 3) {
    const fragment = after.slice(i, i + width);
    if (!before.includes(fragment) && other.includes(fragment)) return true;
  }
  return false;
}

function checkedText(source, proposed, terms = [], references = []) {
  if (source === proposed) return source;
  if (copiedContext(source, proposed, references)) return source;
  // 只有当前句命中的别名可跨文字系统。型号中的汉字数字可规范化，术语不能授权更改数值。
  let rest = source;
  for (const [original, name] of terms) {
    if (
      !original ||
      !name ||
      original === name ||
      !source.includes(original) ||
      !proposed.includes(name)
    )
      continue;
    if (sameFacts(meetingNumbers(original), meetingNumbers(name)))
      rest = rest.replaceAll(original, () => name);
  }
  if (
    !sameFacts(rest, proposed) ||
    !preservesEntities(rest, proposed) ||
    changedScope(rest, proposed)
  )
    return source;
  for (const script of scripts) {
    const from = rest.match(script)?.length || 0,
      to = proposed.match(script)?.length || 0;
    const acronym = script === scripts[3] && to <= 5 && !/[a-z]/u.test(proposed);
    if ((from >= 3 && !to) || (!from && to >= 3 && !acronym)) return source;
  }
  return proposed;
}
module.exports = { checkedText, sameFacts };
