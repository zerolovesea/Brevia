const { modelFailure } = require('./llm-client.cjs');
const { readRecords, referenceList, references } = require('./meeting-records.cjs');
const { estimatedTokens, contradictedFact } = require('./summary-facts.cjs');
const { supportingSources } = require('./meeting-document.cjs');
const {
  assertionRisk,
  overstatedBoundary,
  questionWithAlternatives,
} = require('./meeting-assertions.cjs');
const { groundedDirection, supportedPremise } = require('./meeting-relations.cjs');
const { uncertain } = require('../../frontend/summary-rules.js');
const { windows, assignEvidence, divide, terms } = require('./analysis-windows.cjs');
const { needsGrounding, borrowsEvidence, withinReviewScope } = require('./statement-evidence.cjs');
const { analysisPrompt, evidencePrompt } = require('./analysis-prompts.cjs');
const { planQuestions, pack } = require('./meeting-outline.cjs');

// 逐题、逐条引用。一个段号损坏只影响它支持的解释，同名 JSON 属性不会覆盖其他问题。
const validText = (text, max) =>
  typeof text === 'string' &&
  text.trim().length >= 3 &&
  text.length <= max &&
  !/[\[\]<>\r\n\u2028\u2029]|(?:^|\s)S\d+\b|https?:\/\/|^```/iu.test(text);

const { wordingEvidence, termEvidence, rolesForSources } = require('./meeting-wording.cjs');

const isSource = (value) => Boolean(references(value));

// 同一题可能同时有嵌套记录、平铺记录和共享引文。一串文字只与紧跟其后的编号成组，
// 遇到新的完整记录就结束当前组，绝不向前后段落借编号。
function paragraphs(answers) {
  const rows = [];
  function read(values, outer) {
    let texts = [],
      ids = [];
    const finish = () => {
      const cited = referenceList(ids);
      if (cited) for (const text of texts) rows.push([text, ...cited]);
      texts = [];
      ids = [];
    };
    const isText = (item) => typeof item === 'string' && !isSource(item);
    for (const item of values) {
      if (
        outer &&
        Array.isArray(item) &&
        item.length &&
        item.every((v) => Array.isArray(v) && isText(v[0]))
      ) {
        finish();
        for (const inner of item) read(inner, false);
      } else if (outer && Array.isArray(item) && isText(item[0])) {
        finish();
        read(item, false);
      } else if (isText(item)) {
        if (ids.length) finish();
        texts.push(item);
      } else if (Array.isArray(item)) ids.push(...item);
      else ids.push(item);
    }
    finish();
  }
  read(answers, true);
  return rows;
}

// 同批的其他问题不是这道题的证据。模型可能改写标题或调换顺序，先用原话找到相应问题。
function questionScope(items, answers, question) {
  const cited = new Set(answers.filter(Array.isArray).flatMap((a) => a.slice(1).flat()));
  let best,
    weight = 0;
  const words = terms(question);
  const exact = items.filter((item) => item.question === question);
  for (const item of exact.length ? exact : items) {
    const shared = item.main.reduce((n, r) => n + Number(cited.has(r.id)), 0);
    if (!shared) continue;
    const agreement = [...terms(item.question)].filter((word) => words.has(word)).length;
    if (
      !exact.length &&
      item.question &&
      agreement < 2 &&
      !supportedPremise(
        question,
        item.main.map((row) => row.text),
      )
    )
      continue;
    const score = shared / Math.sqrt(item.main.length) + Math.min(0.5, agreement / 10);
    if (score > weight) {
      best = item;
      weight = score;
    }
  }
  return best;
}
function checkPoint(
  [text, ...sources],
  scope,
  permitted,
  { includedTerms = [], annotated, language, clarifications },
) {
  const ids = [...new Set(sources)].sort((a, b) => a - b);
  if (!validText(text, 640) || !ids.length || !ids.every((id) => permitted.has(id))) return;
  const kept = supportingSources(
    text,
    termEvidence(text, ids, includedTerms, permitted, annotated, clarifications),
    annotated,
    language,
  );
  // 邻句有助于解释指代，但不能搬来另一题的独立答案。每一段均须有本题选定的证据。
  if (
    kept.length > 12 ||
    !kept.some(
      (id) =>
        ids.includes(id) && (scope.main.some((row) => row.id === id) || scope.supporting?.has(id)),
    )
  )
    return;
  const certainty = uncertain.test(text)
    ? 'possible'
    : /如果|前提|只有|取决于|\b(?:if|provided|unless|depends on)\b/iu.test(text)
      ? 'condition'
      : 'explicit';
  return { text, ids: kept, certainty };
}

function validIssue({ question, points }, scope, plan) {
  const support = new Set(points.flatMap((p) => p.ids));
  if (!scope.main.some((r) => support.has(r.id))) return false;
  const quotes = [...support].map((id) => plan.annotated[id - 1].text);
  return (
    !contradictedFact(question, quotes) &&
    supportedPremise(question, quotes) &&
    groundedDirection(question, quotes)
  );
}

// 同一题的定向校订可能重复前一段。只有来源完全被覆盖且内容也重复时才收起后一句。
// 补充的新数字、异议和限制保留，即便它们来自同一段发言。
function distinctPoints(issue) {
  if (issue.points.length < 2) return;
  const retained = [];
  issue.points = issue.points.filter((point) => {
    const words = terms(point.text);
    const qualifiers = (text) =>
      text.match(
        /\d+(?:[.,]\d+)?|但是|反对|不同意|未必|除非|取决于|不一定|暂缓|未确认|尚未|不能|并非|没有|不同于|不允许|\b(?:not|never|unless|however|disagree|pending|depends)\b/giu,
      ) || [];
    for (const prior of retained) {
      if (prior.point.text === point.text) return false;
      if (words.size < 4 || !point.ids.every((id) => prior.point.ids.includes(id))) continue;
      if (qualifiers(point.text).some((s) => !prior.point.text.includes(s))) continue;
      const common = [...words].filter((w) => prior.words.has(w)).length;
      if (
        common >= words.size * 0.78 ||
        (common >= 16 && common >= Math.max(words.size, prior.words.size) * 0.42)
      )
        return false;
    }
    retained.push({ point, words });
    return true;
  });
}

// 数字和主证据不满足的候选直接拒绝。语气、归属和引文不足的解释只允许定向复核一次。
function auditPoint(point, plan, reviewed = false) {
  const quotes = point.ids.map((n) => plan.annotated[n - 1].text);
  const roles = rolesForSources(plan.roles || [], point.ids, plan.annotated);
  const risk = assertionRisk({ kind: 'discussion', text: point.text }, quotes, roles);
  // 改写可能压缩了因果一端，也可能把关系写反。让模型重读原句，不把存疑的关系带入复核。
  if (risk && !reviewed && !groundedDirection(point.text, quotes))
    return {
      reason: risk.reason + '. Use the original key phrases for both the condition and its effect',
      redraft: true,
      direction: true,
    };
  if (risk) return risk;
  if (needsGrounding(point.text, quotes, reviewed))
    return { reason: 'check each statement against speech' };
}

function reviewTarget(issue, point, scope, ids, variants = [], risk = {}) {
  // 复核只重读目标段自己的引文、澄清和紧邻的回答，防止同题的其他段落被整段重写。
  const included = (row) => {
    if (ids.includes(row.id)) return true;
    if (!point) return false;
    if (variants.some(([a, b]) => a === row.id || b === row.id)) return true;
    if (!ids.includes(row.id - 1)) return false;
    return (
      row.text.length <= 64 ||
      /^(?:好的?|没问题|都?可以|行[，。]|同意|确认|yes|agreed|okay)/iu.test(row.text.trim())
    );
  };
  const review = {
    main: scope.main.filter(
      (row) => included(row) || (risk.direction && ids.some((id) => Math.abs(id - row.id) <= 2)),
    ),
    extra: scope.extra.filter(included),
  };
  const permitted = new Set([...review.main, ...review.extra].map((row) => row.id));
  return {
    issue,
    point,
    scope,
    review,
    permitted,
    ...risk,
    variants: variants.filter(([a, b]) => permitted.has(a) && permitted.has(b)),
  };
}

// 有提纲时用批次内的题号标识归属。每个段落都有独立的题号和来源，不依赖到达顺序、
// 标题相似度或多层 JSON 的嵌套。短会与旧式响应仍按原话和标题识别议题。
function issueRecords(records, group) {
  const keyed = /^Q[1-9]\d*$/u;
  if (!group.items || !records.some(([key]) => keyed.test(key))) {
    return records.map(([question, ...values]) => ({ question, values }));
  }
  const groups = group.items.map((scope) => ({ scope, values: [] }));
  for (const [key, title, paragraph, ...refs] of records) {
    if (!keyed.test(key) || typeof title !== 'string' || typeof paragraph !== 'string') continue;
    const item = groups[Number(key.slice(1)) - 1];
    // 空占位不引用任何原话。真实的非空编号必须全部合法。
    const ids = referenceList(refs.flat().filter((id) => id !== ''));
    if (!item || !ids) continue;
    if (title.trim() && !item.question) item.question = title.trim();
    item.values.push([paragraph, ...ids]);
  }
  return groups.flatMap(({ scope, question = scope.question, values }) => {
    if (!values.length) return [];
    if (scope.question || values.length === 1) return [{ scope, question, values }];
    // 提纲留空的补读窗口可能跨多个独立问答。没有共同引文的回答分别核对标题，
    // 不能因为共用一个临时题号，就把一个问答的标题分给其余问答。
    const parts = [];
    for (const value of values) {
      const matches = parts.filter((part) => value.slice(1).some((id) => part.ids.has(id)));
      if (!matches.length) parts.push({ ids: new Set(value.slice(1)), values: [value] });
      else {
        const [first, ...others] = matches;
        for (const id of value.slice(1)) first.ids.add(id);
        for (const other of others) {
          for (const id of other.ids) first.ids.add(id);
          first.values.push(...other.values);
          parts.splice(parts.indexOf(other), 1);
        }
        first.values.push(value);
      }
    }
    return parts.map((part) => ({ scope, question, values: part.values }));
  });
}

function readIssues(raw, group, plan, verification) {
  const issues = [];
  const provided = group.items && new Set([...group.main, ...group.extra].map((row) => row.id));
  const records = readRecords(
    raw.trim().replace(/^```(?:json)?\s*|\s*```$/gi, ''),
    group.items?.length,
  );
  if (records.length > 64) throw new SyntaxError('Invalid analysis');
  for (const { question, values, scope: assigned } of issueRecords(records, group)) {
    if (!validText(question, 140)) continue;
    const answers = paragraphs(values);
    const scope = assigned ?? (group.items ? questionScope(group.items, answers, question) : group);
    if (!scope) continue;
    const permitted = new Set([...scope.main, ...scope.extra].map((r) => r.id));
    const issue = { question, points: [] };
    const checks = [];
    for (const [text, ...ids] of answers) {
      const mixed = ids.some((n) => !permitted.has(n));
      // 跨题混引的段落不得直接采用。只有本批确实提供且有本题主证据时，
      // 才让复核仅依据本题重写。虚构编号和只引用邻题的候选直接拒绝。
      if (mixed && (!provided || !ids.every((n) => provided.has(n)))) continue;
      const excluded = ids.filter((n) => !permitted.has(n)).map((n) => plan.annotated[n - 1].text);
      const point = checkPoint(
        [text, ...ids.filter((n) => permitted.has(n))],
        scope,
        permitted,
        plan,
      );
      if (!point || issue.points.some((p) => p.text === point.text)) continue;
      const variants = wordingEvidence(point.text, point.ids, plan.clarifications, true);
      const risk = mixed
        ? { reason: 'remove claims from other topics and verify against allowed speech only' }
        : auditPoint(point, plan);
      if (variants.length || risk) {
        if (!verification) continue;
        checks.push({
          ...reviewTarget(issue, point, scope, point.ids, variants, risk),
          excluded,
        });
      }
      issue.points.push(point);
    }
    if (!issue.points.length) continue;
    // 合并相邻问题时，写作者偶尔复述整串候选问法。优先保留一个有直接依据的完整问题。
    const titles = question.split(/(?<=[?？])\s*/u).filter(Boolean);
    if (titles.length > 1)
      issue.question =
        titles.find(
          (q) => validText(q, 140) && validIssue({ ...issue, question: q }, scope, plan),
        ) || question;
    if (!validIssue(issue, scope, plan)) {
      if (!verification) continue;
      const ids = [...new Set(issue.points.flatMap((p) => p.ids))];
      if (!scope.main.some((r) => ids.includes(r.id))) continue;
      checks.push(reviewTarget(issue, null, scope, ids));
    }
    if (!checks.length) {
      distinctPoints(issue);
      issue.question = questionWithAlternatives(issue.question, issue.points, plan.annotated);
    }
    issues.push(issue);
    verification?.push(...checks);
  }
  if (records.length && !issues.length) throw new SyntaxError('Unusable analysis evidence');
  return issues;
}

// 仅对依据很薄的段落补一次原话核验。以问题编号分权，不能用另一题的材料改写该题。
// 修正结果重新走相同的数字、方向、语气与引用检查，不让复核直接写入文档。
async function verifyEvidence(plan, batch, query) {
  if (!batch.length) return true;
  const scope = pack([...new Set(batch.map((row) => row.review))]);
  const prompts = batch.map(({ issue, point, permitted, variants, reason, redraft }, i) => ({
    key: String(i + 1),
    question: issue.question,
    allowed: [...permitted],
    ...(point
      ? {
          ...(redraft ? { redraft: true } : { text: point.text }),
          sources: point.ids,
          check: reason,
        }
      : { titleOnly: true, answers: issue.points.map((p) => p.text) }),
    ...(variants.length ? { clarifications: variants } : {}),
  }));
  const input = evidencePrompt(plan, scope, prompts);
  if (estimatedTokens(input) > plan.stages.evidence.capacity && batch.length > 1) {
    const middle = Math.floor(batch.length / 2);
    const left = await verifyEvidence(plan, batch.slice(0, middle), query);
    const right = await verifyEvidence(plan, batch.slice(middle), query);
    return left && right;
  }
  let records;
  if (estimatedTokens(input) <= plan.stages.evidence.capacity) {
    const raw = await query(plan.stages.evidence, input);
    if (raw) {
      try {
        records = readRecords(raw.trim().replace(/^```(?:json)?\s*|\s*```$/gi, ''), batch.length);
      } catch (error) {
        if (!(error instanceof SyntaxError)) throw error;
      }
    }
  }
  const verified = new Map();
  for (const [key, ...values] of records || []) {
    if (!/^[1-9]\d*$/u.test(key)) continue;
    const target = batch[Number(key) - 1];
    if (!target || verified.has(target)) continue;
    if (!values.length) {
      verified.set(target, null);
      continue;
    }
    if (!target.point) {
      const [title] = values;
      if (
        values.length === 1 &&
        validText(title, 100) &&
        /[?？؟]$/u.test(title) &&
        validIssue({ ...target.issue, question: title }, target.scope, plan)
      )
        verified.set(target, title);
      continue;
    }
    // 复核响应与初稿共用段落协议。只接受一组明示的引文，每句话独立核对；
    // 从原话重写时，互补的两个段落可以共用这组引文。
    const split = values.findIndex((item) => Array.isArray(item) || isSource(item));
    if (split < 1 || split > 2 || !values.slice(0, split).every((v) => typeof v === 'string'))
      continue;
    const refs = values.slice(split);
    if (
      !(refs.length === 1 && Array.isArray(refs[0]) && refs[0].every(isSource)) &&
      !refs.every(isSource)
    )
      continue;
    const replacements = paragraphs(values).map((answer) =>
      checkPoint(answer, target.scope, target.permitted, plan),
    );
    if (!replacements.length || replacements.some((p) => !p)) continue;
    const original = target.point.ids.map((id) => plan.annotated[id - 1].text);
    const qualified = replacements.filter((replacement) => {
      const quotes = replacement.ids.map((id) => plan.annotated[id - 1].text);
      return (
        replacement.ids.some((id) => target.point.ids.includes(id)) &&
        withinReviewScope(target.point.text, replacement.text, quotes) &&
        !borrowsEvidence(replacement.text, quotes, target.excluded) &&
        !overstatedBoundary(replacement.text, original) &&
        !auditPoint(replacement, plan, true) &&
        !wordingEvidence(replacement.text, target.point.ids, target.variants, true).length
      );
    });
    verified.set(target, qualified);
  }
  for (const item of batch) {
    const next = verified.get(item);
    if (!item.point) {
      item.issue.question = next || '';
      continue;
    }
    item.issue.points = item.issue.points.flatMap((p) => (p !== item.point ? [p] : next || []));
  }
  return verified.size === batch.length;
}

// 可选分析失败不能覆盖成稿的错误语义。取消、鉴权、配置和程序错误仍由任务层处理。
async function optional(request, wait) {
  try {
    return await request();
  } catch (error) {
    await wait();
    if (modelFailure(error) === 'transport') return '';
    throw error;
  }
}

async function analyzeMeeting(plan, { request, wait, limit, mapChunks }) {
  const { analysis } = plan.stages;
  const overhead = estimatedTokens(analysisPrompt(plan, { main: [], extra: [] })) + 128;
  let groups = [];
  if (plan.execution.outline) {
    try {
      groups = await planQuestions(plan, (stage, prompt) =>
        optional(() => request(stage, prompt), wait),
      );
    } catch (error) {
      if (!(error instanceof SyntaxError) && !limit(error)) throw error;
    }
  }
  let skipped = false;
  if (!groups.length) {
    groups = assignEvidence(windows(plan, analysis.capacity - overhead));
    skipped = groups.reduce((n, group) => n + group.main.length, 0) < plan.annotated.length;
  }
  if (!groups.length) return { incomplete: true };
  // 合并结果时保留最底层失败信息。无实质议题与请求中断分别处理。
  const failed = { issues: [], incomplete: true };
  const combine = (parts) => ({
    issues: parts.flatMap((p) => p.issues),
    incomplete: parts.some((p) => p.incomplete),
  });
  async function read(group, verification, depth = 0) {
    const prompt = analysisPrompt(plan, group);
    try {
      const raw = await optional(() => request(analysis, prompt), wait);
      if (!raw) return failed;
      const issues = readIssues(raw, group, plan, verification);
      return {
        issues,
        incomplete: !issues.length && Boolean(group.items?.some((item) => item.question)),
      };
    } catch (error) {
      const malformed = error instanceof SyntaxError;
      if (!malformed && !limit(error)) throw error;
      if (group.main.length < 2 || depth >= 3) return failed;
      if (group.items?.length > 1) {
        const at = Math.ceil(group.items.length / 2);
        const left = await read(pack(group.items.slice(0, at)), verification, depth + 1);
        const right = await read(pack(group.items.slice(at)), verification, depth + 1);
        return combine([left, right]);
      }
      if (malformed) return depth === 0 ? read(group, verification, depth + 1) : failed;
      const size = group.main.reduce((n, row) => n + row.cost, 0);
      const parts = [];
      for (const main of divide(group.main, size / 2)) {
        parts.push(await read({ main, extra: [] }, verification, depth + 1));
      }
      return combine(parts);
    }
  }
  // 一个批次读完即复核，免得所有分支都等最慢的一组。请求仍占用同一个任务配额。
  const batches = await mapChunks(groups, async (group) => {
    const verification = [];
    const result = await read(group, verification);
    if (!verification.length) return result;
    const affected = new Map(verification.map((row) => [row.issue, row.scope]));
    const query = async (stage, prompt) => {
      try {
        return await optional(() => request(stage, prompt), wait);
      } catch (error) {
        if (limit(error) || error instanceof SyntaxError) return '';
        throw error;
      }
    };
    // 按证据边界安排重写。即使同一议题下，两段各自的事实依据也可能不同。
    // 重写不带有误的段落，且独立读取原话，普通编辑仍可以共用一次请求。
    const jobs = verification.filter((item) => item.redraft).map((item) => [item]);
    const shared = verification.filter((item) => !item.redraft);
    if (shared.length) jobs.push(shared);
    const checked = await mapChunks(jobs, async (job) => {
      let complete = true;
      for (let i = 0; i < job.length; i += 6) {
        if (!(await verifyEvidence(plan, job.slice(i, i + 6), query))) complete = false;
      }
      return complete;
    });
    if (checked.includes(false)) result.incomplete = true;
    // 一段被剔除后，旧题目可能预设了只由该段支持的前提。仅用留下的引文另拟标题，
    // 不恢复被拒段落，不对已经核对过的标题重试。
    const titles = [];
    for (const [issue, scope] of affected) {
      distinctPoints(issue);
      if (!issue.points.length || !issue.question || validIssue(issue, scope, plan)) continue;
      if (verification.some((item) => item.issue === issue && !item.point)) continue;
      const ids = [...new Set(issue.points.flatMap((point) => point.ids))];
      if (!scope.main.some((row) => ids.includes(row.id))) continue;
      if (
        scope.question &&
        validText(scope.question, 100) &&
        validIssue({ ...issue, question: scope.question }, scope, plan)
      )
        issue.question = scope.question;
      else titles.push(reviewTarget(issue, null, scope, ids));
    }
    if (titles.length && !(await verifyEvidence(plan, titles, query))) result.incomplete = true;
    for (const issue of affected.keys())
      issue.question = questionWithAlternatives(issue.question, issue.points, plan.annotated);
    result.issues = result.issues.filter(
      (issue) =>
        !affected.has(issue) || (issue.question && validIssue(issue, affected.get(issue), plan)),
    );
    return result;
  });
  const { issues, incomplete } = combine(batches);
  return { analysis: issues.length ? issues : undefined, incomplete: skipped || incomplete };
}

module.exports = { analyzeMeeting, readIssues };
