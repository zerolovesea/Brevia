function normalizeDigits(text) {
  return text
    .replace(/[٠-٩۰-۹]/g, (digit) => String(digit.codePointAt(0) & 15))
    .replace(/٫/g, '.')
    .replace(/٬/g, ',')
    .replace(/٪/g, '%');
}

// 只在纪要证据中归一有明确量级的中文读数。保留“万／亿”并拒绝“一百二”等省略写法。
// 不改动原转写、引用快照或逐字稿润色所比较的原始数字写法。
function meetingNumbers(text) {
  return (
    normalizeDigits(text.normalize('NFKC'))
      // 型号、协议名中的独立单个数字可能被转写为汉字。不要拆解紧随其后的数量或量级。
      .replace(
        /(?<=[A-Za-z])([零一二三四五六七八九])(?![〇零一二三四五六七八九十百千万亿\d])/gu,
        (digit) => String('零一二三四五六七八九'.indexOf(digit)),
      )
      .replace(/(\d)\s+(?=[万亿%])/gu, '$1')
      .replace(
        /百分之([零〇一二两三四五六七八九十百千]+(?:点[零一二三四五六七八九]+)?)/gu,
        (raw, n) => {
          const value = cnDisplay(n);
          return value === null ? raw : value + '%';
        },
      )
      .replace(
        /(?<![〇零一二两三四五六七八九十百千万亿])([一二两三四五六七八九十][零一二两三四五六七八九十百千]{0,7})(?=万|亿|天|小时|分钟|秒|周|星期|个月|元|美元|欧元|日元|公斤|公里|套|份|件|台|条|单|笔|次|批|个人)/gu,
        (value, _digits, index, original) => {
          if (value === '一' && /^[份条次笔批]/u.test(original.slice(index + 1))) return value;
          return explicitInteger(value) ?? value;
        },
      )
  );
}

const numberDigits = Object.fromEntries(
  Array.from('零〇一二两三四五六七八九').map((x, i) => [
    x,
    [0, 0, 1, 2, 2, 3, 4, 5, 6, 7, 8, 9][i],
  ]),
);
numberDigits['幺'] = 1;
const spokenDigits = (text) => Array.from(text, (c) => numberDigits[c]).join('');
// “一百二”可能指一百二十，只有明确读出位数时才转换，纪要与逐字稿共用。
function explicitInteger(text) {
  const parts = text
    .replace(/两/g, '二')
    .match(
      /^(?:([一二三四五六七八九])千)?(?:零?([一二三四五六七八九])百)?(?:零?([一二三四五六七八九]?)十)?(零?[一二三四五六七八九])?$/u,
    );
  if (!text || !parts) return null;
  const [, thousands, hundreds, tens, ones] = parts;
  if ((thousands || hundreds) && tens === undefined && ones && !ones.startsWith('零')) return null;
  const n = (digit) => (digit ? numberDigits[digit.at(-1)] : 0);
  return String(
    n(thousands) * 1000 + n(hundreds) * 100 + (tens === '' ? 1 : n(tens)) * 10 + n(ones),
  );
}
function cnInteger(text) {
  if (!text) return null;
  if (Array.from(text).every((c) => c in numberDigits)) return spokenDigits(text);
  if (text === '百') return '100';
  if (!/[万亿]/.test(text)) return explicitInteger(text);
  const parts = text.match(/^(?:([^万亿]+)亿)?(?:([^万亿]+)万)?([^万亿]+)?$/u);
  if (!parts) return null;
  let total = 0;
  for (const part of parts.slice(1)) {
    const value = part ? explicitInteger(part.replace(/^零/, '')) : '0';
    if (value === null) return null;
    total = total * 10000 + Number(value);
  }
  return String(total);
}
function cnDisplay(text) {
  const unit = /[万亿]$/.test(text) ? text.at(-1) : '',
    body = unit ? text.slice(0, -1) : text;
  if (unit && /[万亿]/.test(body)) return null;
  let number;
  if (body.includes('点')) {
    const [whole, fraction, extra] = body.split('点');
    if (!fraction || extra !== undefined) return null;
    number = whole ? cnInteger(whole) : 0;
    if (number === null || !Array.from(fraction).every((c) => c in numberDigits)) return null;
    number = decimal(number + '.' + spokenDigits(fraction), 0);
  } else number = cnInteger(body);
  return number === null ? null : String(number) + unit;
}
function normalizeNumbers(text) {
  return (
    text
      // 型号按逐字读数转换，保留前导零；只去掉紧邻的中阿混写同值复述。
      .replace(
        /(?<![A-Za-z0-9零〇一二两三四五六七八九幺])((?:[零〇][零〇一二两三四五六七八九幺]{2,}|0\d{2,})[A-Za-z]?)[，,、 \t]+((?:[零〇][零〇一二两三四五六七八九幺]{2,}|0\d{2,})[A-Za-z]?)(?![A-Za-z0-9%％]|\.\d)/g,
        (all, left, right) => {
          if (/[零〇]/.test(left) === /[零〇]/.test(right)) return all;
          const [a, b] = [left, right].map((value) =>
            value.replace(/[零〇一二两三四五六七八九幺]+/g, spokenDigits),
          );
          return a.toLowerCase() === b.toLowerCase() ? b : all;
        },
      )
      .replace(
        /(?<![零〇一二两三四五六七八九幺])[零〇][零〇一二两三四五六七八九幺]{2,}/g,
        spokenDigits,
      )
      .replace(/[零〇一二两三四五六七八九幺]{2,}(?=[A-Za-z]|型)/g, spokenDigits)
      .replace(/([零〇一二两三四五六七八九十百千万亿点]+)([岁年月日号元块角毛节])/g, (all, n, u) =>
        cnDisplay(n) === null ? all : cnDisplay(n) + u,
      )
      .replace(
        /([零〇一二两三四五六七八九十百千]+)([多余来])([万亿])([岁年月日号元块角毛])?/g,
        (_, n, a, b, c) => (cnDisplay(n) || n) + a + b + (c || ''),
      )
      .replace(
        /百分之([零〇一二两三四五六七八九十百千万亿点]+)/g,
        (raw, n) => {
          const value = cnDisplay(n);
          return value === null ? raw : value + '%';
        },
      )
      .replace(
        /([零〇一二两三四五六七八九十百千万亿]+点[零〇一二三四五六七八九]+)(?![零〇一二两三四五六七八九十百千点刻分秒])/g,
        (_, n) => cnDisplay(n) || n,
      )
  );
}

function aliases(groups) {
  const index = new Map();
  for (const [canonical, names] of Object.entries(groups))
    for (const name of [canonical, ...names]) index.set(name.toLowerCase(), canonical);
  return index;
}
const currencies = aliases({
  usd: ['美元', '美金', 'US$', 'dollar', 'dollars', 'ドル', '달러'],
  eur: ['欧元', '歐元', '€', 'euro', 'euros'],
  cny: ['人民币', '人民幣', '人民币元', '人民幣元', '元', 'rmb', 'CN¥'],
  jpy: ['日元', '日圆', '日圓', 'JP¥', '円', 'yen'],
  gbp: ['英镑', '英鎊', '£', 'pound', 'pounds'],
  hkd: ['港币', '港幣', '港元', 'HK$'],
  krw: ['韩元', '韓元', '₩', '원'],
  twd: ['台币', '台幣', '新台币', '新臺幣', 'NT$'],
  cad: ['加元', '加拿大元', 'CA$'],
  aud: ['澳元', '澳币', '澳幣', 'A$'],
  rub: ['卢布', '盧布', '₽'],
});
const units = aliases({
  '%': ['percent', 'パーセント', '퍼센트'],
  '‰': [],
  '个百分点': ['個百分點'],
  '次': ['回', '회'],
  '人': ['名', '명'],
  '件': [],
  '个': ['個'],
  '台': [],
  '单': ['單'],
  '份': [],
  '批': [],
  '笔': ['筆'],
  '年': ['년'],
  '月': ['월'],
  '日': ['일'],
  '天': [],
  '周': ['週', '星期', 'week', 'weeks'],
  '条': ['條'],
  '套': [],
  '家': [],
  '小时': ['小時', 'hour', 'hours'],
  '分钟': ['分鐘', 'minute', 'minutes'],
  '秒': ['second', 'seconds'],
  '毫秒': ['ms'],
  '公斤': ['千克', 'kg'],
  '公里': ['千米', 'km'],
  '米': [],
  'mb': [],
  'gb': [],
  'tb': [],
});
const scales = new Map([
  ['万亿', 12],
  ['萬億', 12],
  ['亿', 8],
  ['億', 8],
  ['万', 4],
  ['萬', 4],
  ['千', 3],
  ['천', 3],
  ['만', 4],
  ['억', 8],
  ['thousand', 3],
  ['million', 6],
  ['billion', 9],
]);
const pattern = (index) =>
  [...index.keys()]
    .sort((a, b) => b.length - a.length)
    .map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('|');
let token;
function compileToken() {
  // 首次复核才加载 ICU 的货币名称。单个 $ 和 ¥ 等符号对应多种法币，不推断地区。
  const names = ['zh-Hans', 'zh-Hant'].map(
    (locale) =>
      new Intl.DisplayNames(locale, {
        type: 'currency',
        fallback: 'none',
      }),
  );
  for (const code of Intl.supportedValuesOf('currency')) {
    const canonical = code.toLowerCase();
    currencies.set(canonical, canonical);
    for (const display of names) {
      const alias = display.of(code);
      if (alias) currencies.set(alias.toLowerCase(), canonical);
    }
  }
  const currency = pattern(currencies) + '|\\p{Sc}';
  const measure = pattern(units);
  return new RegExp(
    [
      '(?:(?<sign>[+-]) ?)?',
      '(?:(?<prefix>' + currency + ') ?(?:(?<inner>[+-]) ?)?)?',
      '(?<number>(?:\\p{Nd}{1,3}(?:,\\p{Nd}{3})+|\\p{Nd}+)(?:\\.\\p{Nd}+)?|[零〇一二两三四五六七八九十百千]+)',
      // 优先匹配“千克”“千米”等完整计量单位，不能把开头的“千”当成额外量级。
      '(?: ?(?!' + measure + ')(?<scale>' + pattern(scales) + '))?',
      '(?: ?(?<unit>' + currency + '|' + measure + '))?',
      '(?: ?(?:/|每) ?(?<per>' + measure + '))?',
      '(?![A-Za-z_\\p{Nd}]|[._:/+-][A-Za-z\\p{Nd}])',
      // 型号、版本和日期作为整体比较，保留前导零和连字符。
      '|(?<identifier>[A-Za-z\\p{Nd}]+(?:[._+:/-][A-Za-z\\p{Nd}]+)*)',
    ].join(''),
    'giu',
  );
}

// 仅移动十进制小数点，避免大额整数或小数经浮点运算后误判为同一数量。
function decimal(number, scale) {
  const [whole, fraction = ''] = number.replaceAll(',', '').split('.');
  if (!scale && /^0\d/.test(whole)) return number;
  const digits = whole + fraction.padEnd(scale, '0');
  const split = whole.length + scale;
  const integer = digits.slice(0, split).replace(/^0+(?=\d)/, '');
  const remainder = digits.slice(split).replace(/0+$/, '');
  return remainder ? integer + '.' + remainder : integer;
}
// 数量和它所在分句的限定语一起比较。跨分句收集单位或统计周期会把两项指标互相挪用。
function quantityContext(input, index) {
  const phrase = input
    .slice(Math.max(0, index - 42), index)
    .split(/[，,。；;！!？?、\n]/u)
    .at(-1)
    .toLowerCase();
  const frequency = Array.from(
    phrase.matchAll(
      /(?:每[一1]?个?|按)(天|日|周|月|季|年)|([日周月季年])(?=均|投放|预算|产量|收入|支出|成本|费用|总量|销量|开销)|[一1](天|周|月|年)(?=(?:可能|只有|有|能|约|大概|不到|接近|累计|达到|$))|\b(daily|weekly|monthly|quarterly|yearly|annually)\b/gu,
    ),
  ).at(-1);
  const period = frequency?.slice(1).find(Boolean) || '';
  const label = phrase
    .replace(/[^\p{L}\p{N}]/gu, '')
    .replace(/(?:约为?|为|是|达到|大约|合计|总共|有|共|的|is|was)$/u, '')
    .slice(-20);
  return {
    period:
      {
        天: '日',
        daily: '日',
        weekly: '周',
        monthly: '月',
        quarterly: '季',
        yearly: '年',
        annually: '年',
      }[period] || period,
    label,
  };
}

function fields(text) {
  token ||= compileToken();
  const input = meetingNumbers(normalizeNumbers(text.normalize('NFKC')))
    .replace(/−|[负負](?=\s*\p{Nd})/gu, '-')
    .replace(/[^\S\n]+/g, ' ');
  const quantities = [];
  const bindings = [];
  const identifiers = new Set();
  for (const { groups, index } of input.matchAll(token)) {
    const {
      sign = '',
      prefix = '',
      inner = '',
      number,
      scale = '',
      unit = '',
      per = '',
      identifier,
    } = groups;
    if (identifier) {
      if (/\p{Nd}/u.test(identifier)) quantities.push(identifier.toLowerCase());
      else identifiers.add(identifier);
      continue;
    }
    const spoken = !/\p{Nd}/u.test(number);
    if (spoken && !prefix && !unit && !scale) continue;
    const canonical = (value) =>
      currencies.get(value.toLowerCase()) || units.get(value.toLowerCase()) || value;
    const names = new Set([canonical(prefix), canonical(unit)].filter(Boolean));
    const digits = spoken ? cnDisplay(number) : number;
    const value =
      digits === null ? number + scale : decimal(digits, scales.get(scale.toLowerCase()) || 0);
    const quantity = [sign + inner + value, ...names, canonical(per)].join('|');
    quantities.push(quantity);
    // “一个问题”“一次尝试”等不定表述不能作为固定指标。日期、币种与比例仍逐项核对。
    if (spoken && number === '一' && !scale && !prefix && /^[个個次家份条條笔筆批]$/u.test(unit))
      continue;
    const reportable =
      !!(scale || names.has('%') || [...names].some((name) => currencies.has(name))) &&
      (!spoken || /[零〇一二两三四五六七八九]/u.test(number));
    bindings.push({
      quantity,
      reportable,
      dimension: quantity.slice(quantity.indexOf('|')),
      measured: !!(names.size || per),
      ...quantityContext(input, index),
    });
  }
  return { quantities, identifiers, bindings };
}

// 对调主体时数值列表可能完全不变。只在另一个同维度的数值有更具体、唯一的文字依据时否决；
// “有两份预算”之类缺少主体的描述不能替模型补出部门。
function mismatchedBindings(proposed, original, strict = false) {
  if (!proposed.length) return false;
  const byQuantity = Map.groupBy(original, (item) => item.quantity);
  const byDimension = Map.groupBy(original, (item) => item.dimension);
  for (const { quantity, dimension, label, period, measured } of proposed) {
    const same = byQuantity.get(quantity) || [];
    if (!same.length) {
      if (measured || period || strict) return true;
      continue;
    }
    const candidates = same.filter((s) => s.period === period || (!strict && !period));
    if (!candidates.length) return true;
    if (label.length < 2 || candidates.some((s) => s.label.endsWith(label))) continue;
    const others = byDimension.get(dimension);
    if (others.length === same.length) continue;
    for (let n = label.length; n >= 2; n--) {
      const subject = label.slice(-n);
      if (candidates.some((s) => s.label.endsWith(subject))) break;
      if (others.some((s) => s.quantity !== quantity && s.label.endsWith(subject))) return true;
    }
  }
  return false;
}
function preservesEntities(first, retry) {
  const source = fields(first);
  const candidate = fields(retry);
  if (
    source.quantities.length !== candidate.quantities.length ||
    source.quantities.some((value, i) => value !== candidate.quantities[i]) ||
    mismatchedBindings(candidate.bindings, source.bindings, true)
  )
    return false;
  const recognized = new Set([...candidate.identifiers].map((value) => value.toLowerCase()));
  return [...source.identifiers].every(
    (value) => !/^[A-Z]{2,}$/.test(value) || recognized.has(value.toLowerCase()),
  );
}

// 摘要允许省略次要数字，但不能为裸数字增加单位或更换币种、期限、计量单位。
function unsupportedMeasures(text, quotes, all = false) {
  const proposed = fields(text);
  if (!proposed.quantities.length) return false;
  const original = quotes.map(fields);
  if (all) {
    const spoken = new Set(original.flatMap((s) => s.quantities));
    if (proposed.quantities.some((q) => !spoken.has(q))) return true;
  }
  return mismatchedBindings(
    proposed.bindings,
    original.flatMap((s) => s.bindings),
  );
}

module.exports = {
  normalizeDigits,
  meetingNumbers,
  unsupportedMeasures,
  cnDisplay,
  normalizeNumbers,
  preservesEntities,
  fields,
};
