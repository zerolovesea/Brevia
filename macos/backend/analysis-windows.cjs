const { estimatedTokens } = require('./summary-facts.cjs');

// 分工以原话为单位，保留全局段号。把边界落在话题不再延续的位置，避免相邻问答分属两批。
function terms(text) {
  const normalized = text.normalize('NFKC').toLowerCase();
  return new Set([
    ...[
      ...normalized.matchAll(
        /(?=([\p{Script=Han}\p{Script=Katakana}\p{Script=Hiragana}\p{Script=Hangul}]{2}))/gu,
      ),
    ].map((m) => m[1]),
    ...(normalized.match(/[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Arabic}\d]{3,}/gu) || []),
  ]);
}
function continuity(left, right) {
  const a = terms(left.map((line) => line.text).join('\n'));
  const b = terms(right.map((line) => line.text).join('\n'));
  const common = [...a].filter((word) => b.has(word)).length;
  return common / Math.sqrt((a.size || 1) * (b.size || 1));
}

function divide(lines, target) {
  let size = 0,
    cut = 1,
    best = Infinity;
  for (let i = 1; i < lines.length; i++) {
    size += lines[i - 1].cost;
    const distance = Math.abs(size - target) / target;
    if (distance > 0.2 && distance > best) continue;
    const adjacent = continuity(lines.slice(Math.max(0, i - 3), i), lines.slice(i, i + 3));
    const score = distance + adjacent + (/[?？]\s*$/u.test(lines[i - 1].text) ? 0.3 : 0);
    if (score < best) {
      best = score;
      cut = i;
    }
  }
  return [lines.slice(0, cut), lines.slice(cut)];
}
const total = (lines) => lines.reduce((n, line) => n + line.cost, 0);

// 过长的单段不能偷截后半段再标成整段证据。正文仍由带来源的分块路径处理。
function sourceLines(plan) {
  const transcript = plan.transcript.split('\n');
  return plan.annotated.map(({ text }, i) => ({
    id: i + 1,
    text,
    line: transcript[i],
    cost: estimatedTokens(transcript[i]) + 1,
  }));
}
function windows(plan, capacity) {
  const lines = sourceLines(plan);
  const budget = Math.min(capacity, plan.execution.direct ? capacity : plan.execution.budget);
  if (budget < 128) return [];
  const groups = [];
  const visit = (part) => {
    const size = total(part);
    if (!part.length) return;
    // 正文建议分块大小不是分析窗口上限。长发言单独成批，能放下原话就保留整段。
    if (part.length === 1 && size > budget) {
      if (size <= capacity) groups.push({ main: part, extra: [], remaining: 0 });
      return;
    }
    if (size <= budget && (size <= 7200 || part.length === 1)) {
      groups.push({ main: part, extra: [], remaining: budget - size });
      return;
    }
    for (const half of divide(part, size / 2)) visit(half);
  };
  visit(lines);
  return groups;
}

// 以罕见共现词召回跨时点原话。只补充原句及紧邻的回答，不把相似度当作因果证据。
// 在全会一次建立倒排表，限制常见词的列表，长会也无需逐段两两比较。
function assignEvidence(groups) {
  const locations = new Map(),
    postings = new Map();
  for (const group of groups) {
    for (const row of group.main) {
      locations.set(row.id, row);
      for (const term of terms(row.text)) {
        if (!postings.has(term)) postings.set(term, []);
        const list = postings.get(term);
        if (list.length <= 8) list.push({ row, group });
      }
    }
  }
  const votes = new Map(groups.map((group) => [group, new Map()]));
  for (const matches of postings.values()) {
    if (matches.length < 2 || matches.length > 8) continue;
    for (const owner of new Set(matches.map((m) => m.group))) {
      const scores = votes.get(owner);
      for (const { row, group } of matches) {
        if (owner === group) continue;
        scores.set(row.id, (scores.get(row.id) || 0) + 1 / (matches.length - 1));
      }
    }
  }
  for (const group of groups) {
    const seen = new Set(group.main.map((r) => r.id));
    let room = Math.min(group.remaining, 960, Math.round(total(group.main) / 5));
    function add(id) {
      const row = locations.get(id);
      if (!row || seen.has(id) || row.cost > room) return;
      group.extra.push(row);
      seen.add(id);
      room -= row.cost;
    }
    add(group.main[0].id - 1);
    add(group.main.at(-1).id + 1);
    const ranked = [...votes.get(group)].sort((a, b) => b[1] - a[1]);
    for (const [id, weight] of ranked) {
      if (weight < 1.5 || room <= 0) break;
      add(id);
      if (seen.has(id)) add(id + 1);
    }
    group.extra.sort((a, b) => a.id - b.id);
  }
  return groups;
}
// 重复字幕、口头确认和朗读清单不会因字符数或段号很多就值得全场重读。
function hasDiscussion(segments) {
  const vocabulary = new Set();
  for (const { text } of segments) {
    for (const word of terms(text)) {
      vocabulary.add(word);
      if (vocabulary.size >= 240) return true;
    }
  }
  return false;
}
module.exports = { windows, assignEvidence, divide, hasDiscussion, sourceLines, terms };
