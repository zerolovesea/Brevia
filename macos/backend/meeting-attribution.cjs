const { createHash } = require('node:crypto');
const evidence = require('./meeting-evidence.cjs');
const {
  alignedExplanations,
  explanationIndex,
  conflictsWithBranch,
  grounded,
  sourceLabels,
} = require('./meeting-explanations.cjs');
const {
  collectRelations,
  factRelations,
  anchorRank,
  explanationFrames,
  sharesPhrase,
  supportedPremise,
  stepTitle,
} = require('./meeting-relations.cjs');

// 同一个已保存条目在只读打开、导出、编辑时必须拿到同一个关系标识。
function relationId(anchor, outcome, reason) {
  const bytes = createHash('sha256')
    .update(JSON.stringify([anchor, outcome, reason]))
    .digest()
    .subarray(0, 16);
  bytes[6] = (bytes[6] & 15) | 128;
  bytes[8] = (bytes[8] & 63) | 128;
  return bytes.toString('hex').replace(/^(.{8})(.{4})(.{4})(.{4})(.+)$/, '$1-$2-$3-$4-$5');
}

// 用双侧原句标识同一条证据。标题、解释和用户改写都不能改变它的身份。
const proofId = (segmentId, frame) => relationId(segmentId, frame.outcome, frame.reason);
function proofFor(link, index, segments) {
  if (link.frame) return proofId(segments[link.source - 1].id, link.frame);
  for (const id of link.ids) {
    for (const frame of index?.get(id) || []) {
      const task = frame.condition && !frame.step ? sourceLabels(frame)?.outcome : null;
      if (
        grounded(link.reason, frame.reason) &&
        (grounded(link.outcome, frame.outcome) ||
          (task && link.outcome.endsWith(task)) ||
          (frame.step && stepTitle(frame.step, link.outcome) === link.outcome))
      )
        return proofId(segments[id - 1].id, frame);
    }
  }
}

const prefixes = {
  tentative: {
    zh: '可能需要',
    en: 'May require',
    ja: '必要な可能性',
    ko: '필요할 수 있음',
    es: 'Puede requerir',
    de: 'Mögliche Voraussetzung',
    fr: 'Peut nécessiter',
    ru: 'Может потребоваться',
    ar: 'قد يتطلب',
  },
  possible: {
    zh: '可能',
    en: 'Possible',
    ja: '可能性',
    ko: '가능성',
    de: 'Möglich',
    es: 'Posible',
    fr: 'Possible',
    ru: 'Возможно',
    ar: 'محتمل',
  },
  condition: {
    zh: '前提',
    en: 'Prerequisite',
    ja: '前提',
    ko: '전제 조건',
    de: 'Voraussetzung',
    es: 'Requisito',
    fr: 'Prérequis',
    ru: 'Условие',
    ar: 'شرط مسبق',
  },
};

// 以议题为单位关联正文；分支各自保留覆盖本段解释的原话，不要求某一行正文引用所有原段。
function projectIssues(data, segments, issues, timed) {
  const { claims, document } = data;
  document.attribution = 'issues';
  const body = claims.slice();
  const seen = new Set();
  for (const { question, points } of issues) {
    const ids = new Set(points.flatMap((p) => p.ids).map((id) => segments[id - 1].id));
    let anchor,
      best = 0;
    for (const [i, claim] of body.entries()) {
      const fact = document.facts[i];
      if (fact.conflict || fact.kind === 'overview') continue;
      const shared = fact.source_ids.filter((id) => ids.has(id)).length;
      if (!shared || !sharesPhrase(question, claim.section + ' ' + claim.text, 3)) continue;
      const weight = shared / Math.sqrt(fact.source_ids.length);
      if (weight > best) {
        anchor = claim;
        best = weight;
      }
    }
    for (const point of points) {
      const sources = point.ids.map((id) => evidence.snapshot(segments[id - 1], timed));
      const source_ids = sources.map((source) => source.segment_id);
      const id = relationId(source_ids, question, point.text);
      if (seen.has(id)) continue;
      seen.add(id);
      const claim = evidence.claimRecord(point.text, 'cause', sources, question, id);
      claim.relation_id = id;
      claim.certainty = point.certainty;
      if (anchor) claim.anchor_id = anchor.id;
      claims.push(claim);
      document.causal_relations.push({
        id,
        outcome: question,
        reason: point.text,
        certainty: point.certainty,
        source_ids,
        ...(anchor ? { fact_id: anchor.id } : {}),
      });
    }
  }
}

function projectAttribution(
  data,
  segments,
  relations,
  { timed, language, translated = false, explanations = [], analysis },
) {
  const { document, claims } = data;
  const rich = Boolean(analysis?.length);
  if (rich) projectIssues(data, segments, analysis, timed);
  const explained = (link) =>
    analysis.some(({ question, points }) =>
      points.some(
        (point) =>
          point.ids.some((id) => link.ids.includes(id)) &&
          (sharesPhrase(link.outcome, question, 3) ||
            (sharesPhrase(link.reason, point.text, 3) &&
              sharesPhrase(link.outcome, point.text, 3))),
      ),
    );
  const { facts, causal_relations } = document;
  const sourceIds = (claim) => claim.sources.map((source) => source.segment_id);
  const locations = new Map(segments.map((s, i) => [s.id, i + 1]));
  const rows = new Map(facts.map((f) => [f.id, f]));
  const bySource = new Map();
  const validated = new Map();
  const index = document.format === 'structured' && !translated ? explanationIndex(segments) : null;
  const candidates = relations.filter((link) => !link.anchorText);
  const scoped = Map.groupBy(
    relations.filter((link) => link.anchorText),
    (link) => link.anchorText,
  );
  for (const claim of claims) {
    const row = rows.get(claim.id);
    if (!row || row.conflict || claim.edited || claim.detached || claim.text !== row.text) continue;
    const ids = sourceIds(claim).map((id) => locations.get(id));
    if (
      !ids.length ||
      !ids.every((n, i) => {
        const source = claim.sources[i],
          segment = segments[n - 1];
        return (
          segment &&
          source.text === segment.text &&
          source.start_ms === segment.start_ms &&
          source.end_ms === (segment.end_ms ?? segment.start_ms) &&
          source.track === (segment.track || 'mic')
        );
      })
    )
      continue;
    validated.set(row.id, claim);
    for (const id of sourceIds(claim)) {
      if (!bySource.has(id)) bySource.set(id, []);
      bySource.get(id).push({ claim, overview: row.kind === 'overview' });
    }
    // 绑定验证后的原条目。改写或删除该条目时，不能移交给同名结果。
    for (const link of scoped.get(row.text) || [])
      if (link.ids.every((id) => ids.includes(id))) candidates.push({ ...link, anchorId: row.id });
    if (!index) continue;
    const point = { ...row, topic: claim.section };
    candidates.push(...factRelations(point, ids, segments));
    for (const link of alignedExplanations(point, ids, segments, index))
      candidates.push({ ...link, anchorId: row.id });
  }
  const links = collectRelations(segments, candidates, { translated });
  // 正文有时只写出了原话中的一个影响；同一原话的完整解释仍可复用，不以标题文字关联。
  const details = new Map(
    explanations.map(({ ids, frame, detail }) => [proofId(segments[ids[0] - 1].id, frame), detail]),
  );
  // 一个段号可能同时支持多项事实。优先定位提到结果的议题正文，不把整组关系挂到无关摘要上。
  const anchors = new Map(),
    byOutcome = new Map();
  for (const link of links) {
    if (link.anchorId && validated.has(link.anchorId))
      anchors.set(link, { rank: 6, claim: validated.get(link.anchorId) });
    else
      for (const id of link.outcomeId ? [link.outcomeId] : link.ids) {
        for (const { claim, overview } of bySource.get(segments[id - 1].id) || []) {
          if (link.anchorId && link.anchorId !== claim.id) continue;
          const rank = anchorRank(link, claim, overview, segments[id - 1]);
          if (rank > (anchors.get(link)?.rank || 0)) anchors.set(link, { rank, claim });
        }
      }
    const matched = anchors.get(link)?.claim;
    if (!matched) continue;
    if (!byOutcome.has(link.outcome)) byOutcome.set(link.outcome, new Map());
    byOutcome.get(link.outcome).set(matched.id, matched);
  }
  // 新稿和已保存的稿件都按关系补齐。保留已存在和已编辑的分支，不让重读造成重复。
  const branchKey = (outcome, reason, sourceIds) =>
    JSON.stringify([outcome, reason.replace(/的(?=[\p{Script=Han}])/gu, ''), sourceIds]);
  const branches = new Set(
    causal_relations.map((r) => branchKey(r.outcome, r.reason, r.source_ids)),
  );
  const existing = new Set([...claims.map((c) => c.id), ...causal_relations.map((r) => r.id)]);
  for (const link of links) {
    // 同名结果可以属于多个议题。只有唯一锚点时才允许其他分支共用它。
    const group = byOutcome.get(link.outcome);
    const anchor =
      anchors.get(link)?.claim ||
      (!link.standalone && !link.anchorId && group?.size === 1 && group.values().next().value);
    if (!anchor && !link.standalone) continue;
    // 分题复盘只替代已解释的证据。正文中另有独立、明确的因果且两端均已核实时，
    // 保留完整的书面表述，不能补入原声口语碎片或待确认的推测。
    if (
      rich &&
      (!anchor ||
        explained(link) ||
        link.certainty !== 'explicit' ||
        !sharesPhrase(link.reason, anchor.text, 3) ||
        !sharesPhrase(link.outcome, anchor.text, 3))
    )
      continue;
    const proof = proofFor(link, index, segments);
    if (proof && existing.has(proof)) continue;
    const detail = details.get(proof);
    const ids = new Set(rich ? sourceIds(anchor).map((id) => locations.get(id)) : link.ids);
    if (detail?.contextId) ids.add(detail.contextId);
    const sources = [...ids].map((id) => evidence.snapshot(segments[id - 1], timed));
    const prefix = prefixes[link.tentative ? 'tentative' : link.certainty];
    const label = prefix ? (prefix[language] || prefix.en) + ' · ' : '';
    const reason = label + link.reason;
    const id = detail
      ? proof
      : relationId(
          anchor?.id ?? JSON.stringify(sources.map((s) => s.segment_id)),
          link.outcome,
          reason,
        );
    const branch = branchKey(
      link.outcome,
      reason,
      sources.map((s) => s.segment_id),
    );
    if (existing.has(id) || branches.has(branch)) continue;
    branches.add(branch);
    existing.add(id);
    const outcome =
      rich && language === 'zh' ? '为什么' + link.outcome + '？' : detail?.title || link.outcome;
    const display = rich ? anchor.text : label + (detail?.text || link.reason);
    const claim = evidence.claimRecord(display, 'cause', sources, outcome, id);
    claim.relation_id = claim.id;
    claim.certainty = link.certainty;
    if (anchor) claim.anchor_id = anchor.id;
    claims.push(claim);
    causal_relations.push({
      id: claim.id,
      outcome,
      reason: display,
      certainty: link.certainty,
      source_ids: sourceIds(claim),
      ...(anchor ? { fact_id: anchor.id } : {}),
    });
  }
}

// 旧的结构化成稿可能只保存了正文及其引文。只投影到本次读取的对象上，不迁移数据库。
function restoreAttribution(data, segments, language) {
  const doc = data?.document;
  if (
    doc?.version !== 1 ||
    doc.attribution === 'issues' ||
    doc.format !== 'structured' ||
    !Array.isArray(doc.causal_relations) ||
    !Array.isArray(doc.facts) ||
    !Array.isArray(data.claims)
  )
    return;
  const sourceLanguage = evidence.transcriptLanguage({ segments, language });
  if (sourceLanguage && data.language && sourceLanguage !== data.language) return;
  projectAttribution(data, segments, [], {
    language: data.language,
    timed: data.claims.some((c) => c.sources.some((s) => s.seekable)),
  });
}

// 统一完成重开时的证据定位。独立原因没有正文锚点，原段过期或改稿出现反证时单独标为待核对。
function resolveAttribution(data, segments, language) {
  restoreAttribution(data, segments, language);
  const claims = evidence.resolveClaims(data.claims || [], segments, data.markdown);
  const stale = (claim) => claim.status === 'changed' || claim.status === 'missing';
  const staleIds = new Set(claims.filter(stale).map((claim) => claim.id));
  const groupKey = (claim) => JSON.stringify([claim.anchor_id, claim.section]);
  const staleGroups = new Set(claims.filter((c) => c.relation_id && stale(c)).map(groupKey));
  const changed =
    data.document?.format === 'edited' ||
    claims.some((c) => !c.relation_id && (c.edited || c.detached));
  const lines = changed ? data.markdown.split(/\r?\n/u).filter((s) => !s.startsWith('#')) : [];
  for (const claim of claims) {
    if (!claim.relation_id) continue;
    if (stale(claim)) {
      claim.detached = true;
      continue;
    }
    if (
      data.document?.attribution === 'issues' &&
      (staleIds.has(claim.anchor_id) || staleGroups.has(groupKey(claim))) &&
      !supportedPremise(
        claim.section,
        claim.sources.map((s) => s.text),
      )
    ) {
      claim.detached = true;
      continue;
    }
    if (claim.anchor_id || !lines.length) continue;
    const link = claim.sources.flatMap((s) =>
      explanationFrames(s.text).filter((frame) => proofId(s.segment_id, frame) === claim.id),
    )[0] ?? { outcome: claim.section, reason: claim.original_text || claim.text };
    claim.detached =
      claim.status === 'changed' || lines.some((line) => conflictsWithBranch(line, link));
  }
}
module.exports = { projectAttribution, restoreAttribution, resolveAttribution };
