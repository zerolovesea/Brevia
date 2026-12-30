const { readRecords, references } = require('./meeting-records.cjs');
const { sourceLines, terms } = require('./analysis-windows.cjs');
const { estimatedTokens } = require('./summary-facts.cjs');
const { outlinePrompt, analysisPrompt } = require('./analysis-prompts.cjs');

const clean = (raw) => raw.trim().replace(/^```(?:json)?\s*|\s*```$/gi, '');
const overlap = (set, other) => [...set].reduce((sum, id) => sum + Number(other.has(id)), 0);
const subjectTerms = (q) =>
  terms(
    q.replace(
      /为什么|为何|能否|怎么|是否|怎样|需要|不一定|如何|可能|是什么|项目|业务|方案|哪些|问题|\b(?:why|can|the|how|what|does|would|should|about|when|which|could|have|will|our)\b/giu,
      ' ',
    ),
  );
function sameExchange(a, b) {
  // 接连两轮相同的主证据加上共同对象，可同时支撑“为什么做甲”和“为什么先不做乙”。
  // 只共享一个结论、一个短答或相同名词的独立问题仍分别解释。
  const shared = [...a.ids].filter((id) => b.ids.has(id));
  const size = Math.min(a.ids.size, b.ids.size);
  if (
    size < 4 ||
    shared.length < 2 ||
    shared.length < size / 4 ||
    !shared.some((id) => shared.includes(id + 1))
  )
    return false;
  const middle = (ids) => [...ids].sort((x, y) => x - y)[Math.floor(ids.size / 2)];
  if (Math.abs(middle(a.ids) - middle(b.ids)) > Math.min(12, 2 * size)) return false;
  // 只共享一个缩写或双字名词时，可能讨论同一方案的不同限制。
  return overlap(subjectTerms(a.question), subjectTerms(b.question)) >= 2;
}
const uniqueIds = (numbers, size) =>
  [
    ...new Set(
      numbers
        .flat()
        .flatMap((value) => references(value) ?? [])
        .filter((n) => n <= size),
    ),
  ].sort((a, b) => a - b);

// 只用提纲定位原话。提纲中的标题不是证据，找不到来源的题目不会进入解释阶段。
function readOutline(raw, lines) {
  const records = readRecords(clean(raw));
  if (records.length > 32) throw new SyntaxError('Oversized meeting outline');
  const agenda = [];
  for (const [question, ...sources] of records) {
    if (
      typeof question !== 'string' ||
      question.length < 3 ||
      question.length > 140 ||
      /[\r\n<>\[\]]/u.test(question)
    )
      continue;
    const ids = new Set(uniqueIds(sources, lines.length));
    if (!ids.size) continue;
    const words = terms(question);
    const duplicate = agenda.find((prior) => {
      const common = overlap(prior.ids, ids);
      if (!common) return false;
      // 相同依据换问法不应重复展开。两个无交集的项目即使同名也分别处理。
      return (
        question === prior.question ||
        sameExchange(prior, { question, ids }) ||
        (common >= 2 &&
          common >= 0.65 * Math.min(prior.ids.size, ids.size) &&
          (common >= 4 || overlap(words, prior.words) >= 2))
      );
    });
    if (duplicate) {
      for (const id of ids) duplicate.ids.add(id);
      if (duplicate.question !== question && duplicate.question.length + question.length < 100)
        duplicate.question += ' ' + question;
    } else agenda.push({ question, ids, words });
  }
  // 有时模型将已讨论问题的有条件后续单列成题。保留新增回应，与原问题一起解释。
  return agenda.filter((item, index) => {
    if (!index || item.ids.size < 3) return true;
    const matches = agenda
      .slice(0, index)
      .filter((a) => !a.folded && overlap(a.ids, item.ids) >= 2);
    const related = matches.find(
      (a) => overlap(a.ids, item.ids) >= item.ids.size - 1 && a.ids.size >= item.ids.size,
    );
    if (!related) return true;
    for (const n of item.ids) related.ids.add(n);
    item.folded = true;
    return false;
  });
}

// 提纲没有选择的短反驳、约束或改口也可能决定下一步。只召回附近的原话，由撰写者判断是否成题。
function missingDiscussions(agenda, lines) {
  const mentioned = new Set(agenda.flatMap((item) => [...item.ids]));
  const causal =
    /因为|所以|因此|由于|导致|取决于|要看|影响|前提|只有|除非|\b(?:because|therefore|depends on|unless|provided)\b/iu;
  const constraint =
    /受限|限制|无法|不一定|没法|不能|未必|做不到|很难|暂缓|风险|不[出起下过]来?|没有.{0,8}(?:恢复|把握|条件)|\b(?:cannot|unable|risk|blocked|not enough|insufficient|unclear)\b/iu;
  const cue =
    /如果|需要|但是|不过|建议|可能|是否|不同意|\b(?:if|however|instead|require[ds]?|may|might|disagree)\b/iu;
  const contrast =
    /差别|不同|不一样|差异|相比|反对|争议|优先|缺少|依赖|\b(?:different|difference|instead|compared|unlike|disagree|priority)\b/iu;
  const gaps = [];
  let current = [];
  function flush() {
    const causes = current.filter((row) => causal.test(row.text)).length;
    const limits = current.filter((row) => constraint.test(row.text)).length;
    // 一句中已经同时给出障碍与后果时，它的重要性不取决于讨论持续了多久。
    if (
      (causes && limits) ||
      ((limits || current.some((r) => contrast.test(r.text))) &&
        current.length >= 2 &&
        current.reduce((n, r) => n + r.cost, 0) > 144)
    )
      gaps.push({
        question: '',
        ids: new Set(current.map((r) => r.id)),
        weight: Math.min(3, current.length) + causes + limits * 3 + (causes && limits ? 6 : 0),
      });
    current = [];
  }
  for (const row of lines) {
    if (mentioned.has(row.id) || (current.length && row.id - current.at(-1).id > 3)) flush();
    if (!mentioned.has(row.id)) {
      if (cue.test(row.text) || causal.test(row.text) || constraint.test(row.text))
        current.push(row);
      continue;
    }
    // 一句同时交代操作限制和后果，却仅被当作另一问题的背景时，单独检查这项限制。
    if (!causal.test(row.text) || !constraint.test(row.text)) continue;
    const words = terms(row.text);
    const related = agenda.filter((item) => item.ids.has(row.id));
    if (
      related.every(
        (item) =>
          item.ids.size >= 5 &&
          !overlap(words, item.words) &&
          !(item.ids.has(row.id - 1) && item.ids.has(row.id + 1)),
      )
    ) {
      current.push(row);
      flush();
    }
  }
  flush();
  return gaps.sort((a, b) => b.weight - a.weight).slice(0, agenda.length < 7 ? 2 : 1);
}

function context(item, lines, agenda) {
  const main = [],
    extra = [];
  const neighbours = new Set();
  for (const id of item.ids) {
    main.push(lines[id - 1]);
    for (const n of [id - 1, id + 1]) if (!item.ids.has(n) && lines[n - 1]) neighbours.add(n);
  }
  // 短的确认、纠正和限制经常被提纲略过。向外看两轮，召回答复及跟它成对的请求。
  const adjacent =
    /因为|由于|所以|导致|依赖|取决于|要看|如果|(?:到时候|一会儿?|会后|确认|我们?|我方).{0,10}(?:发给|交给|提供|提交|负责|整理)|就这么定|没问题|\b(?:because|therefore|depends on|agreed|will (?:send|provide))\b/iu;
  const selected = [];
  const paired = /发给|交给|提供|提交|负责|整理|will (?:send|provide)/iu;
  const salient = subjectTerms(main.map((r) => r.text).join('\n'));
  for (const id of [...neighbours]) {
    const row = lines[id - 1];
    if (
      adjacent.test(row.text) &&
      (overlap(subjectTerms(row.text), salient) >= 3 || paired.test(row.text))
    )
      selected.push(row);
    for (const n of [id - 1, id + 1]) {
      if (!lines[n - 1] || item.ids.has(n) || neighbours.has(n)) continue;
      if (
        row.text.length > 54 ||
        !adjacent.test(lines[n - 1].text) ||
        (!paired.test(lines[n - 1].text) && overlap(subjectTerms(lines[n - 1].text), salient) < 4)
      )
        continue;
      selected.push(lines[n - 1]);
      neighbours.add(n);
    }
  }
  // 原话属于另一议题时，只有提纲明确共引，或两题共享主证据且有词组对应，才能跨题使用。
  // 相邻只是位置关系，不能把下一项业务的安排带回上一题。
  const foreign = (id) =>
    agenda.some((other) => other !== item && other.question && other.ids.has(id));
  for (const id of neighbours) if (foreign(id)) neighbours.delete(id);
  const supporting = new Set(
    selected
      .filter((row) => !foreign(row.id))
      .slice(0, 4)
      .map((row) => row.id),
  );
  const sharedWith = [];
  const crossReferences = new Set();
  for (const other of agenda) {
    if (other === item || !other.question) continue;
    const shared = [...other.ids].filter((id) => item.ids.has(id));
    if (shared.length) sharedWith.push([other.question, ...shared]);
    // 某段仅被远处的议题拿来类比，而紧邻的整组问答都属于另一题。
    // 保留作比较的上下文，但它不能在远处议题下独立写成一项安排。
    for (const id of shared) {
      const close = (ids) => [...ids].some((n) => !shared.includes(n) && Math.abs(id - n) <= 4);
      if (!close(item.ids) && close(other.ids)) crossReferences.add(id);
    }
  }
  for (const id of neighbours) extra.push(lines[id - 1]);
  // 有交集的问题常把某项前提只列在其中一题。仅在两题共享原话且前提也有具体词语
  // 对应时，允许另一个问题引用它。其他问题的材料仍不能任意交叉使用。
  const text = main
    .map((row) => row.text)
    .join('\n')
    .toLowerCase();
  const phrases = (row) =>
    [...row.text.toLowerCase().matchAll(/(?=(\p{Script=Han}{4}))|[a-z]{4,}/gu)]
      .map((m) => m[1] || m[0])
      .filter(
        (s) =>
          !/(?:我们|你们|他们|这个|那个|然后|就是|因为|所以|的话|可以|一些|现在|觉得|there|that|would|with|this|have|they)/u.test(
            s,
          ),
      );
  const related = new Map();
  for (const other of agenda) {
    if (!item.question || !other.question || item === other || !overlap(item.ids, other.ids))
      continue;
    for (const id of other.ids) {
      if (item.ids.has(id) || neighbours.has(id) || related.has(id)) continue;
      const row = lines[id - 1];
      const hits = phrases(row).filter((s) => text.includes(s));
      if (hits.length) related.set(id, hits.length);
    }
  }
  for (const [id] of [...related].sort((a, b) => b[1] - a[1]).slice(0, 4))
    extra.push(lines[id - 1]);
  const core = main.filter((row) => !crossReferences.has(row.id));
  if (core.length && core.length < main.length) {
    extra.push(...main.filter((row) => crossReferences.has(row.id)));
    return { question: item.question, main: core, extra, supporting, sharedWith };
  }
  return { question: item.question, main, extra, supporting, sharedWith };
}
function pack(items) {
  const core = new Map(),
    nearby = new Map();
  for (const { main, extra } of items) {
    for (const row of main) core.set(row.id, row);
    for (const row of extra) nearby.set(row.id, row);
  }
  for (const id of core.keys()) nearby.delete(id);
  const sorted = (rows) => [...rows.values()].sort((a, b) => a.id - b.id);
  return { main: sorted(core), extra: sorted(nearby), items };
}

// 保持提纲顺序。每批只加载所分配问题的原话和相邻回答，压缩时优先去掉旁证。
function readingGroups(agenda, lines, plan) {
  const limit = plan.stages.analysis.capacity - 128;
  const width = Math.min(4, Math.max(1, Math.ceil(agenda.length / plan.execution.concurrency)));
  const batches = [];
  const append = (items) => {
    const group = pack(items);
    if (estimatedTokens(analysisPrompt(plan, group)) <= limit) {
      batches.push(group);
      return true;
    }
    if (items.length === 1) {
      if (!group.extra.length) return false;
      return append([{ ...items[0], extra: [] }]);
    }
    const at = Math.ceil(items.length / 2);
    return append(items.slice(0, at)) && append(items.slice(at));
  };
  for (let i = 0; i < agenda.length; i += width)
    if (!append(agenda.slice(i, i + width).map((item) => context(item, lines, agenda)))) return [];
  return batches;
}

async function planQuestions(plan, request) {
  const lines = sourceLines(plan);
  const prompt = outlinePrompt(plan);
  if (estimatedTokens(prompt) > plan.stages.outline.capacity - 128) return [];
  const raw = await request(plan.stages.outline, prompt);
  if (!raw) return [];
  const agenda = readOutline(raw, lines);
  if (!agenda.length) return [];
  agenda.push(...missingDiscussions(agenda, lines));
  return readingGroups(agenda, lines, plan);
}

module.exports = { planQuestions, readOutline, readingGroups, pack };
