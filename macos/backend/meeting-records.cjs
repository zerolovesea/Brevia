// 纪要与分析的传输单位都是以字符串开头的完整 JSON 记录。外层可以是数组或记录流。
// 只在记录外接受空白、逗号和数组分隔符，不修补内容、补齐缺失的引文或接受截断的记录。
function readRecords(value, expected) {
  const rows = [];
  let start = -1,
    depth = 0,
    wrappers = 0,
    quoted = false,
    escape = false;
  for (let i = 0; i < value.length; i++) {
    const ch = value[i];
    if (start === -1) {
      if (ch === '[') {
        let j = i + 1;
        while (j < value.length && /\s/u.test(value[j])) j++;
        if (value[j] === '"') {
          start = i;
          depth = 1;
        } else if (['[', ']'].includes(value[j])) wrappers++;
        else throw new SyntaxError('Invalid record header');
      } else if (ch === ']') wrappers = Math.max(0, wrappers - 1);
      else if (!/[\s,]/u.test(ch)) throw new SyntaxError('Invalid record separator');
      continue;
    }
    if (quoted) {
      if (escape) escape = false;
      else if (ch === '\\') escape = true;
      else if (ch === '"') quoted = false;
    } else if (ch === '"') quoted = true;
    else if (ch === '[') depth++;
    else if (ch === ']' && --depth === 0) {
      rows.push(JSON.parse(value.slice(start, i + 1)));
      start = -1;
    }
  }
  // 仅当上游已确认正常结束、整批每一题都有完整记录，才允许把缺外层结束符的响应作为记录流。
  const completeBatch =
    wrappers === 1 && expected > 0 && rows.length === expected && value.endsWith(']');
  if (start !== -1 || (wrappers && !completeBatch) || (!rows.length && !/^\[\s*\]$/u.test(value)))
    throw new SyntaxError('Incomplete record');
  return rows;
}
// 只接受明确列举的原始段号。兼容服务可能把一组数字写在同一字符串；
// 范围、空缺、非法编号和不安全整数一律拒绝，不猜测或补齐。
function references(value) {
  if (typeof value === 'number')
    return Number.isSafeInteger(value) && value > 0 ? [value] : undefined;
  if (typeof value !== 'string' || !/^S?[1-9]\d*(?:\s*[,，]\s*S?[1-9]\d*)*$/u.test(value.trim()))
    return;
  const ids = value
    .trim()
    .split(/\s*[,，]\s*/u)
    .map((id) => Number(id.replace(/^S/u, '')));
  if (ids.every(Number.isSafeInteger)) return ids;
}
function referenceList(values) {
  const ids = [];
  for (const value of values) {
    const source = references(value);
    if (!source) return;
    for (const id of source) ids.push(id);
  }
  return ids.length ? ids : undefined;
}
module.exports = { readRecords, references, referenceList };
