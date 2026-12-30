const { randomUUID } = require('node:crypto');
const { z } = require('zod');
const { readRecords, referenceList } = require('./meeting-records.cjs');

const evidence = require('./meeting-evidence.cjs');
const { projectAttribution } = require('./meeting-attribution.cjs');
const { unsupportedFact, contradictedFact, meetingNumbers } = require('./summary-facts.cjs');

// 章节由程序组织。模型只返回有来源的内容，不用标题或显示文案作协议键。
const headings = {
  zh: '会议摘要|核心结论|议题讨论|已确认决定|行动项|待确认事项|关键数据',
  en: 'Meeting Summary|Key Conclusions|Topic Discussion|Confirmed Decisions|Action Items|Open Questions|Key Figures',
  es: 'Resumen de la reunión|Conclusiones clave|Temas tratados|Decisiones confirmadas|Tareas|Cuestiones pendientes|Cifras clave',
  ja: '会議概要|主な結論|議題別の討議|決定事項|アクション項目|要確認事項|主要データ',
  ko: '회의 요약|핵심 결론|안건 논의|확정된 결정|실행 항목|미확인 사항|핵심 수치',
  fr: 'Résumé de la réunion|Conclusions principales|Sujets discutés|Décisions confirmées|Actions à mener|Questions en suspens|Chiffres clés',
  de: 'Besprechungsübersicht|Zentrale Schlussfolgerungen|Besprochene Themen|Bestätigte Entscheidungen|Aufgaben|Offene Fragen|Kennzahlen',
  ru: 'Краткое содержание|Основные выводы|Обсуждение тем|Принятые решения|Задачи|Открытые вопросы|Ключевые данные',
  ar: 'ملخص الاجتماع|الاستنتاجات الرئيسية|الموضوعات التي نوقشت|القرارات المؤكدة|بنود العمل|المسائل المعلقة|الأرقام الرئيسية',
};
const kinds = ['overview', 'finding', 'discussion', 'decision', 'action', 'open', 'figure'];
const line = z
  .string()
  .trim()
  .min(1)
  .max(1000)
  .refine((value) => !/[\r\n\u2028\u2029]|\[\[|\]\]|^#{1,6}\s/.test(value));
const sources = z.preprocess(
  (value) =>
    Array.isArray(value) || typeof value === 'string'
      ? referenceList(Array.isArray(value) ? value : [value])
      : undefined,
  z
    .array(z.number().int().positive())
    .min(1)
    .max(32)
    .transform((values) => [...new Set(values)].sort((a, b) => a - b)),
);
const placeholder =
  /^(?:summary|overview|agreement|deliverable|qualified point|corrected point|complete statement with scope|specific deliverable|agreed step|会议摘要|摘要|正文|待填写|\.{3}|…+)$/iu;
const factSchema = z.object({
  kind: z.enum(kinds),
  topic: line.refine((value) => value.length <= 120).optional(),
  text: line,
  sources,
  basis: z.union([line, z.array(line).min(1).max(32)]).optional(),
  commitment: z.number().int().positive().optional(),
  state: z.enum(['confirmed', 'proposed', 'conditional', 'deferred', 'unresolved']).optional(),
});
const pair = z.object({ outcome: line, reason: line });
const relationSchema = pair.extend({
  sources,
  certainty: z.enum(['explicit', 'possible', 'condition']),
  original: pair.optional(),
});
const envelope = z.object({
  overview: z.array(z.unknown()).max(32).optional(),
  topics: z.array(z.unknown()).max(128).optional(),
  facts: z.array(z.unknown()).max(512).optional(),
  markdown: z
    .string()
    .trim()
    .min(1)
    .max(1024 * 1024)
    .optional(),
  causal_relations: z.array(z.unknown()).max(256).default([]),
  analysis: z.unknown().optional(),
});

// 长会用位置固定的记录减少重复字段及转义。记录和原对象协议共用后续验证与投影。
function recordContract(language) {
  const content =
    language === 'zh'
      ? '你负责精炼正文。原因分析由另一路负责。按会末确认的次序写一句可执行摘要，含第一步、暂缓项和重启条件。决定仅限有明确答复的共识；行动只列对方承诺交付的新增信息。每项只写一次，个人建议、等条件成熟再考虑的方案和风险都归入讨论，写清它们的限定语气。分3至6个具体议题，各写一条取舍及其依据。只列仍影响执行的关键未知事项。以动作开头。省略人名、称呼、机构、转写噪音及按语境猜测的角色。只有引文明说了谁负责才写主语。保留数字对应的对象和原单位，不推断金额或日期。用相邻短答澄清的词。用书面语解释业务取舍，不照搬口头禅。不从发言人称呼推断职务或机构，核对提供方和接收方。严格区分各业务，无把握的身份直接省略。行动必须有人明确答应交付，不能把“您可以”“如果有的话”当成已认领。不要把提议或满足条件后才复议的工作列为决定。不把备选做法写成要求，不列举旁支场景和举例数字。保留关键的异议和不同方案的具体前提。每行精确引用1至5个直接依据，包括首行。全篇通常7至11行，约450至650个汉字。'
      : 'Write concise minutes, usually 7–11 rows. Check the final agreement first. Lead with what proceeds, deferrals and conditions. Record each decision or promised deliverable once. Group trade-offs under 3–6 topics, one point each. Keep only execution blockers open. Preserve scope and units. Never guess names, roles or dates. Write qualifications in the prose. Suggestions and conditional plans belong in discussion.';
  return (
    content +
    '\n' +
    'App handles layout. Return only a compact JSON array. Every row has exactly four fields [kind,text,source_numbers,detail]. Use only these kinds and in this order:\n' +
    'overview — one sentence, detail empty. decision — explicitly agreed first steps only. action — promised deliverables, include recipient if clear. Omit a subject if the cited speech does not establish their role. For decision and action detail must be the INTEGER source number of the actual acceptance or commitment, also present among the sources. Cite the answer, never just the suggestion. Separate first steps from conditional follow-ups. Omit personal suggestions from decision and action.\n' +
    'discussion, proposed, conditional or deferred — group by issue, detail is a short specific topic. open — unresolved execution blockers, detail empty. Cite 1–5 direct S numbers per row. Include important decisions and actions.\n' +
    'Shape: [["overview","summary",[1,3],""],["decision","agreement",[3,4],4],["action","deliverable",[6],6],["proposed","qualified point",[7],"topic"]]. No commentary or placeholders.'
  );
}

function documentContract(standard, language, translated, inline = false) {
  const relations =
    '"causal_relations":[{"outcome":"exact outcome phrase from the minutes","reason":"short reason","certainty":"explicit|possible|condition","sources":[3,4],"original":{"reason":"verbatim excerpt","outcome":"verbatim excerpt"}}]';
  if (!standard)
    return (
      'Return ONE JSON object: {"markdown":"follow instructions, cite each point [[decision:S1,S3]] (decision, action or conclusion)",' +
      relations +
      '}. Use supplied S numbers only. Include even a single supported explanation. Use [] only when none is stated. For translations include original:{reason,outcome}.'
    );
  const writing =
    language === 'zh'
      ? '写给需要执行的同事。先核对会末收口，再回看前文。摘要直说已定的第一步、暂停的工作、何时再评估。区分现有与新增、试点与全面实施。按具体议题合并前后发言，写清做法、依据、限制与取舍。明确更正只替代同一对象和范围的旧说法。保留数字的对象、单位和前提，不补原话没有的金额单位。用正文写清为什么选择、暂缓或改变方案。每个议题写清发言人给出的具体原因、制约因素和前提，逐项引用相关段号。不能把个人推测写成事实。举例、设问、预测不能当目标。只写仍影响执行的未知事项。决定只记双方明确同意的方案，行动只写已承诺的交付物和接收方。全篇只用职能称谓，不写机构简称、人名、地区或不确定的主语。只有明确承诺才写行动。暂缓事项放 discussion，不要在正文使用“决定”描述未达成一致的意见。basis 仅复制一小段连续原话，不能加引号和解释。个人建议、条件满足后才考虑的方案写入讨论，明确标出前提与暂缓。用书面语化解转写歧义，听不清的名词不猜。每个决定只出现一次，行动只列新增的执行细节。摘要写一条。通常保留三至六个议题、每个一至两点，关键决定和交付物不能遗漏，合并同义表达。来源只列与结论、理由直接相关的段号，不列连续范围。特意保留原话里有“因为、所以、需要、导致、等…再”且给出了关键依据的段号。摘要引用不超过六段，关键变化同时引用提议和最终答复。'
      : 'Write for colleagues taking action. Check the closing agreement against earlier proposals. Lead with the first step, deferrals and conditions to revisit them. Group topics across time under specific titles. Explain trade-offs, constraints, figures and units. Distinguish existing work, pilots and new scope. Only explicit corrections in the same scope replace earlier statements. Decisions require agreement. Actions require a commitment, deliverable and stated recipient. Use roles unless a person was explicitly assigned. Put suggestions, conditional alternatives and examples in discussion. Omit unclear names and resolved questions. Cite the most direct one to three turns per point, including changes and replies. Avoid repeating actions as decisions.';
  return [
    writing,
    'Return ONE compact JSON object in this order, no indentation. The app controls formatting, including legacy templates. Aim for one overview and 3–6 specific topics with 1–2 points each. Preserve distinct commitments. No empty sections or placeholders.',
    '{"overview":[{"text":"outcome and next step","sources":[1,8]}],"topics":[{"title":"specific topic","points":[{"kind":"discussion|decision|action|open|figure|finding","state":"confirmed|proposed|conditional|deferred|unresolved","text":"complete statement with scope","sources":[2,8]}]}]}',
    'For decision and action only, include "basis" inside the point, a short contiguous verbatim excerpt from one cited turn showing actual agreement or commitment. Otherwise use discussion. Never infer an owner from a name in another turn.',
    'Use only supplied S numbers as sources. State is optional for background. Write each point once. For each topic explain causes, prerequisites and limitations in the body with their own source numbers. ' +
      (translated
        ? 'Include top-level ' + relations + ' with verbatim original excerpts.'
        : inline
          ? 'When multiple turns jointly explain a choice, constraint or change, add a top-level "analysis" array. Each item contains a short concrete question and one or two explanatory paragraphs with the numbers of the directly supporting S turns. Keep suggestions conditional. Example shape: [["Why …?",["Reason and impact.",1,3],["Objection or next condition.",4]]]. Otherwise omit analysis.'
          : 'Return only overview and topics. Do not output a separate cause list.'),
  ].join('\n');
}

const key = (text) =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s。！!？?]+/gu, '');
const mark = (kind, ids) =>
  '[[' +
  (['decision', 'action'].includes(kind) ? kind : 'conclusion') +
  ':' +
  ids.map((id) => 'S' + id).join(',') +
  ']]';

function consolidate(rows) {
  const seen = new Map(),
    metrics = new Map();
  // 按模型排定的议题优先级展示。处理跨时点更正时单独比较段号。
  const topics = new Map();
  for (const row of rows) {
    if (row.topic) {
      const title = key(row.topic);
      if (!topics.has(title)) topics.set(title, row.topic);
      row.topic = topics.get(title);
    }
    const name = key(row.text);
    const fingerprint = JSON.stringify([key(row.topic || ''), name]);
    if (row.topic && seen.get(JSON.stringify(['', name]))?.kind === 'overview') continue;
    const copy = seen.get(fingerprint);
    if (copy) {
      copy.ids = [...new Set([...copy.ids, ...row.ids])].sort((a, b) => a - b);
      if (copy.kind !== 'overview' && ['action', 'decision'].includes(row.kind))
        copy.kind = row.kind;
      continue;
    }
    seen.set(fingerprint, row);
    // 只将指标、单位、条件完全相同且唯一数值不同的记录视作冲突。
    const value = meetingNumbers(name).replace(
      /^(?:更正为?|修正为?|纠正|correction)[：:,，]?/iu,
      '',
    );
    if ((value.match(/\d+(?:\.\d+)?/g) || []).length !== 1) continue;
    if (
      /(?:任务|编号|版本|工单|订单|批次|型号|第|#|task|issue|order|version|item|ticket|v)\d+/iu.test(
        value,
      )
    )
      continue;
    const metric = key(row.topic || '') + '|' + value.replace(/\d+(?:\.\d+)?/, '#');
    const prior = metrics.get(metric);
    if (prior && prior.value !== value) {
      if (/^(?:更正|修正|纠正|correction)/iu.test(name) && row.ids[0] > prior.row.ids.at(-1))
        seen.delete(prior.fingerprint);
      else if (
        /^(?:更正|修正|纠正|correction)/iu.test(key(prior.row.text)) &&
        prior.row.ids[0] > row.ids.at(-1)
      ) {
        seen.delete(fingerprint);
        continue;
      } else {
        prior.row.kind = row.kind = 'open';
        prior.row.conflict = row.conflict = true;
      }
    }
    metrics.set(metric, { row, value, fingerprint });
  }
  // 讨论保留各自的议题。同一决定或行动在正文中没有议题小标题，合并跨章节的相同表述。
  const commitments = new Map();
  return [...seen.values()].filter((row) => {
    if (!['action', 'decision'].includes(row.kind)) return true;
    const text = key(row.text);
    const prior = commitments.get(text);
    if (!prior) {
      commitments.set(text, row);
      return true;
    }
    prior.ids = [...new Set([...prior.ids, ...row.ids])].sort((a, b) => a - b);
    if (row.kind === 'action') prior.kind = row.kind;
    return false;
  });
}

// 事实保留原类型，数字和依据留在所属议题。承诺和未决事项只展示一次。
function project(rows, language, render) {
  const titles = (headings[language] || headings.en).split('|');
  const ordered = [],
    sections = [];
  const sectionOf = (kind) => (['finding', 'figure'].includes(kind) ? 'discussion' : kind);
  for (const kind of ['overview', 'decision', 'action', 'discussion', 'open']) {
    const title = titles[kinds.indexOf(kind)];
    const groups = new Map();
    for (const row of rows) {
      if (sectionOf(row.kind) !== kind) continue;
      const group = kind === 'discussion' ? row.topic || '' : '';
      if (!groups.has(group)) groups.set(group, []);
      groups.get(group).push(row);
    }
    if (!groups.size) continue;
    const lines = ['## ' + title];
    for (const [group, items] of groups) {
      if (group) lines.push('### ' + group);
      for (const row of items) {
        lines.push(
          render ? render(row, group || title) : '- ' + row.text + ' ' + mark(row.kind, row.ids),
        );
        ordered.push(row);
      }
    }
    sections.push(lines.join('\n'));
  }
  return { markdown: sections.join('\n\n'), rows: ordered };
}

// 对结构化记录直接按段号核验。跨语言不要求逐字重合，数字和疑问语气仍须核对。
function supportingSources(text, ids, segments, language) {
  const normalize = (s) => meetingNumbers(s).toLowerCase().replace(/\s+/gu, '');
  const phrase = normalize(text).replace(/[。.!?！？]+$/, '');
  // 单独一个因果连接词只能说明句式相似，不能证明两段话在谈同一件事。
  const han = [...phrase.matchAll(/(?=(\p{Script=Han}{2}))/gu)]
    .map((m) => m[1])
    .filter((pair) => !/^(?:因为|所以|因此|由于|导致|造成|因而|从而|使得|引起)$/u.test(pair));
  const words =
    language === 'en'
      ? (text.toLowerCase().match(/[a-z]{4,}/g) || []).filter(
          (word) =>
            !/^(this|that|with|were|have|will|from|they|been|should|would|only|more|their)$/.test(
              word,
            ),
        )
      : [];
  // 跨段摘要可由一段说明做法、另一段复述数量。数字来源不能单独替整条陈述作证。
  const scales = new Set(phrase.match(/\d+(?:\.\d+)?[万亿]/gu) || []);
  const figures = [];
  const kept = [];
  for (const id of ids) {
    const quote = normalize(segments[id - 1].text);
    // 简短确认只在模型同时引用相邻、已匹配的提议时保留。
    if (
      quote.includes(phrase) ||
      (kept.at(-1) === id - 1 &&
        /^(?:同意|确认|就按这个|就这么定|同意这个方案|都?可以的?|好的?|没问题|agreed|confirmed|yes|ok(?:ay)?)[，,。.!！]*$/iu.test(
          quote,
        ))
    ) {
      kept.push(id);
      continue;
    }
    if (han.length && /\p{Script=Han}/u.test(quote) && !han.some((pair) => quote.includes(pair))) {
      if (scales.size && (quote.match(/\d+(?:\.\d+)?[万亿]/gu) || []).some((n) => scales.has(n)))
        figures.push(id);
      continue;
    }
    if (
      words.length &&
      /^[\x00-\x7f]+$/.test(quote) &&
      !words.some((word) => quote.includes(word.slice(0, Math.min(word.length, 5))))
    )
      continue;
    kept.push(id);
  }
  if (!kept.length) return [];
  if (figures.length) kept.push(...figures);
  kept.sort((a, b) => a - b);
  const quotes = kept.map((id) => segments[id - 1].text);
  return unsupportedFact(text, quotes) || contradictedFact(text, quotes) ? [] : kept;
}

// 证据必须来自原话。模型连同相对日期的辅助标注一起引用时，只移除本次实际添加的部分。
function quotedBasis(value, segment) {
  const original = key(segment.original ?? segment.text);
  let quote = key(value);
  if (!quote) return false;
  if (original.includes(quote)) return true;
  if (!segment.expansions || !key(segment.text).includes(quote)) return false;
  for (const [expanded, term] of segment.expansions)
    quote = quote.replaceAll(key(expanded), key(term));
  return original.includes(quote);
}

// 多人分段确认时，每句引文分别核对。只允许整个字段由独立引用构成，不能忽略夹在引号间的改写。
function basisSources(basis, ids, segments) {
  let quotes = Array.isArray(basis) ? basis : [basis];
  if (typeof basis === 'string') {
    const excerpts = [...basis.matchAll(/“([^“”]+)”|「([^「」]+)」|"([^"]+)"/gu)];
    if (
      excerpts.length &&
      excerpts.map((m) => m[0]).join('') === basis.replace(/(?<=[”」"])\s+(?=[“「"])/gu, '')
    )
      quotes = excerpts.map((m) => m[1] || m[2] || m[3]);
  }
  const matched = quotes.map((quote) => ids.find((id) => quotedBasis(quote, segments[id - 1])));
  return matched.every(Boolean) ? [...new Set(matched)] : [];
}

function readDocument(raw, options) {
  const value = raw.trim().replace(/^```(?:json)?\s*|\s*```$/gi, '');
  // 未实现 JSON 的模型仍可返回旧版带标记正文。损坏的 JSON 不能进入正文。
  if (options.records && /^\[\s*[\["]/.test(value)) {
    const rows = readRecords(value);
    if (rows.some((row) => !Array.isArray(row) || row.length < 3 || row.length > 4))
      throw new SyntaxError('Invalid meeting record');
    const facts = rows.map(([kind, text, sources, detail]) => ({
      kind,
      text,
      sources,
      ...(['decision', 'action'].includes(kind)
        ? {
            ...(Number.isInteger(detail) ? { commitment: detail } : { basis: detail || '' }),
            state: 'confirmed',
          }
        : detail && kind !== 'overview'
          ? { topic: detail }
          : {}),
    }));
    return validateDocument({ facts }, options);
  }
  if (!/^(?:\{|\[\s*[{\]])/.test(value)) {
    if (/"(?:overview|topics|facts|causal_relations|markdown)"\s*:/.test(value))
      throw new SyntaxError('Invalid JSON wrapper');
    return { markdown: raw, relations: [] };
  }
  let candidate;
  try {
    candidate = JSON.parse(value);
  } catch {
    throw new SyntaxError('Invalid meeting document');
  }
  return validateDocument(candidate, options);
}

function validateDocument(candidate, { segments, language, standard, allowed }) {
  const parsed = envelope.safeParse(candidate);
  if (!parsed?.success) throw new SyntaxError('Invalid meeting document');
  const { overview, topics, facts, causal_relations: links, markdown } = parsed.data;
  const valid = (ids) => ids.every((id) => segments[id - 1] && (!allowed || allowed.has('S' + id)));
  const relations = [];
  const retryIds = new Set();
  const rejected = [];
  const reject = (item) => {
    const ids = sources.safeParse(item?.sources);
    if (!ids.success) return;
    const visible = ids.data.filter((id) => valid([id]));
    for (const id of visible) retryIds.add(id);
    const point = factSchema.safeParse(item);
    if (point.success && visible.length) {
      const { kind, text, topic } = point.data;
      rejected.push({ kind, text, topic, ids: visible });
    }
  };
  for (const item of links) {
    const row = relationSchema.safeParse(item);
    if (!row.success || !valid(row.data.sources)) continue;
    const { sources: ids, ...rest } = row.data;
    relations.push({ ...rest, ids });
  }
  if (!standard) {
    if (!markdown) throw new SyntaxError('Missing template document');
    return { markdown: evidence.normalizeSummaryMarkdown(markdown), relations, retryIds };
  }
  // 兼容先前返回扁平 facts 的服务，不能把两套正文拼在一起。
  const items =
    overview || topics
      ? (overview || []).map((point) => ({ ...point, kind: 'overview', topic: undefined }))
      : facts;
  for (const topic of topics || []) {
    if (!Array.isArray(topic?.points) || !line.safeParse(topic.title).success)
      throw new SyntaxError('Invalid meeting topic');
    for (const point of topic.points) {
      if (point?.kind === 'overview') {
        reject(point);
        continue;
      }
      items.push({ ...point, topic: topic.title });
    }
  }
  if (!items?.length || items.length > 512) throw new SyntaxError('Invalid meeting points');
  const rows = [];
  for (const item of items) {
    // 服务可能把状态放进类型栏。此类条目只允许进入讨论或待确认，不能升级为决定或行动。
    const stateAsKind = ['proposed', 'conditional', 'deferred', 'unresolved'].includes(item?.kind);
    const row = factSchema.safeParse(
      stateAsKind
        ? { ...item, kind: item.kind === 'unresolved' ? 'open' : 'discussion', state: item.kind }
        : item,
    );
    if (!row.success || !valid(row.data.sources)) {
      reject(item);
      continue;
    }
    const { text, kind, topic, state, sources: ids } = row.data;
    if (placeholder.test(text)) {
      reject(item);
      continue;
    }
    const kept = supportingSources(text, ids, segments, language);
    if (!kept.length) {
      reject(item);
      continue;
    }
    if (['action', 'decision'].includes(kind) && state && state !== 'confirmed') {
      reject(item);
      continue;
    }
    // 新记录直接选择作出承诺的原话，避免模型再次抄写时改变答复。旧版引文也定位到同一组段号。
    let basisIds;
    if (['action', 'decision'].includes(kind) && (row.data.basis || row.data.commitment)) {
      basisIds = row.data.commitment
        ? kept.filter((id) => id === row.data.commitment)
        : basisSources(row.data.basis, kept, segments);
      if (!basisIds.length) {
        reject(item);
        continue;
      }
    }
    const topicNumbers = topic && meetingNumbers(topic).match(/\d+(?:\.\d+)?(?:%|万|亿)?/g);
    const title =
      topicNumbers &&
      contradictedFact(
        topicNumbers.join(' '),
        kept.map((id) => segments[id - 1].text),
      )
        ? undefined
        : topic;
    rows.push({
      text,
      kind,
      topic: title,
      ids: kept,
      ...(basisIds ? { basisIds } : {}),
      ...(state ? { state } : {}),
    });
  }
  if (!rows.length) throw new SyntaxError('No verified facts');
  return {
    ...project(consolidate(rows), language),
    relations,
    retryIds,
    rejected,
    ...(Array.isArray(parsed.data.analysis) ? { analysisRecords: parsed.data.analysis } : {}),
  };
}

// 仅合并本轮定向复核的结果。分段提取的中间材料永远不直写正文。
function reviseDocument(result, rows, language) {
  return { ...result, ...project(consolidate(rows), language) };
}

// 建立可持久化的事实与关系索引。兼容层继续给旧端提供 markdown、claims 和时间戳。
function materialize(result, segments, { timed, language, translated = false }) {
  const claims = [];
  let markdown;
  if (result.rows) {
    markdown = project(result.rows, language, (row, section) => {
      const snapshots = row.ids.map((id) => evidence.snapshot(segments[id - 1], timed));
      const stamps = [
        ...new Set(
          snapshots.filter((src) => src.seekable).map((src) => evidence.clock(src.start_ms)),
        ),
      ];
      const suffix = stamps.length ? ' 〔' + stamps.join(' · ') + '〕' : '';
      const kind = ['decision', 'action'].includes(row.kind) ? row.kind : 'conclusion';
      const line = '- ' + row.text + suffix;
      claims.push({
        ...evidence.claimRecord(row.text, kind, snapshots, section),
        prefix: '- ',
        suffix,
        line,
      });
      return line;
    }).markdown;
  } else {
    const [body, legacy] = evidence.parseClaims(result.markdown, segments, timed, {
      verifyRelations: true,
    });
    markdown = body;
    // 旧服务返回的带标记正文只用于回听。独立原因图统一经过候选分组和方向检查。
    for (const claim of legacy) {
      if (claim.kind === 'cause') claim.kind = 'conclusion';
      claims.push(claim);
    }
  }
  const topics = new Map(),
    facts = [],
    causal_relations = [];
  const sourceIds = (claim) => claim.sources.map((source) => source.segment_id);
  for (const [i, claim] of claims.entries()) {
    const row = result.rows?.[i];
    const title = row ? row.topic : claim.section;
    if (title && !topics.has(title)) topics.set(title, { id: randomUUID(), title, fact_ids: [] });
    const topic = topics.get(title);
    topic?.fact_ids.push(claim.id);
    facts.push({
      id: claim.id,
      kind: row?.kind || claim.kind,
      text: claim.text,
      ...(row?.state ? { state: row.state } : {}),
      topic_id: topic?.id,
      source_ids: sourceIds(claim),
      ...(row?.conflict ? { conflict: true } : {}),
    });
  }
  if (result.rows && claims.length !== result.rows.length)
    throw new Error('Missing projected meeting facts');
  const document = {
    version: 1,
    format: result.rows ? 'structured' : 'markdown',
    topics: [...topics.values()],
    facts,
    causal_relations,
  };
  const data = { document, markdown, claims };
  projectAttribution(data, segments, result.relations, {
    timed,
    language,
    translated,
    explanations: result.explanations,
    analysis: result.analysis,
  });
  return data;
}

module.exports = {
  recordContract,
  supportingSources,
  documentContract,
  readDocument,
  validateDocument,
  materialize,
  reviseDocument,
};
