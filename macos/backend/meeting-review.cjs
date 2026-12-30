const { wordingEvidence } = require('./meeting-wording.cjs');
const { quotedEvidence, collectRelations } = require('./meeting-relations.cjs');
const { readDocument, validateDocument, reviseDocument } = require('./meeting-document.cjs');
const { estimatedTokens } = require('./summary-facts.cjs');
const { overstatedBoundary, reviewScope, evidencePriority } = require('./meeting-assertions.cjs');

// 分段归并时优先携带改口、原提议与明确答复的原句。只取本轮分段已经核证的段号，
// 预算不够时仍保留完整的中间记录，不能为了补上下文截断其他议题。
function mergeEvidence(transcript, allowed, budget) {
  if (budget < 128) return '';
  const lines = transcript.split('\n');
  const passages = [];
  for (const label of allowed) {
    const id = Number(label.slice(1));
    const line = lines[id - 1];
    if (!line) continue;
    const header = line.match(/^S\d+ \[[\d:]+\] (?:[^:\n]{1,80}: )?/u)?.[0] || '';
    const speech = line.slice(header.length);
    const order = evidencePriority(speech);
    if (order === 3) continue;
    if (estimatedTokens(line) <= 240) passages.push({ id, line, order });
    else {
      // 长段只选包含表态的完整原句，给同一议题的其他发言留出空间。
      const sentences = speech.split(/(?<=[。！？!?])|(?<=\.)\s+/u);
      for (const sentence of sentences) {
        const rank = evidencePriority(sentence);
        if (rank !== 3) passages.push({ id, line: header + sentence, order: rank });
      }
    }
  }
  if (!passages.some((p) => p.order === 0)) return '';
  let space = Math.min(1536, budget) - 64;
  const selected = [];
  for (const passage of passages.sort((a, b) => a.order - b.order)) {
    const cost = estimatedTokens(passage.line) + 1;
    if (cost > space) continue;
    selected.push(passage);
    space -= cost;
  }
  if (!selected.length) return '';
  return (
    '\n<original_turns>\n' +
    selected
      .sort((a, b) => a.id - b.id)
      .map((p) => p.line)
      .join('\n') +
    '\n</original_turns>'
  );
}

// 内置模板的旧式带标记回答也要核对承诺与改口。保留原始排版，不将自定义模板重排为议题。
function verifiedMarkdownRows(markdown, segments) {
  const rows = [];
  let section = 0;
  for (const line of markdown.split('\n')) {
    if (/^##\s/u.test(line)) section++;
    const marks = [...line.matchAll(/\[\[(action|decision|conclusion|cause):([^\]]*)\]\]/g)];
    if (!marks.length) continue;
    const ids = [
      ...new Set(
        marks.flatMap((m) => m[2].split(',').map((id) => Number(id.trim().replace(/^S/, '')))),
      ),
    ]
      .filter((id) => segments[id - 1])
      .sort((a, b) => a - b);
    if (!ids.length) continue;
    const kind =
      marks.find((m) => m[1] === 'decision' || m[1] === 'action')?.[1] ||
      (section <= 1 ? 'overview' : 'discussion');
    const text = line
      .replace(/\[\[[^\]]+\]\]/g, '')
      .replace(/^\s*(?:[-*+]\s+|\d+[.)]\s+)/u, '')
      .trim();
    if (text) rows.push({ kind, text, ids });
  }
  return reviewScope({ rows }, segments).contested.size ? [] : rows;
}

// 按原始条目绑定复核权限。同批其他条目的来源不能用来给当前条目分派负责人或改写数字。
function reviewInput(batch, lines, links) {
  const ids = [...new Set([...batch, ...links].flatMap(({ ids }) => ids))].sort((a, b) => a - b);
  const items = batch.map(({ row, ids, required, reason }, i) => ({
    n: i + 1,
    kind: row.kind,
    text: row.text,
    allowed: ids,
    ...(required ? { recheck: true } : {}),
    ...(reason ? { check: reason } : {}),
  }));
  return (
    JSON.stringify(items) +
    (links.length
      ? '\n<links>' +
        JSON.stringify(
          links.map(({ outcome, reason, certainty, ids }, index) => ({
            n: index + 1,
            outcome,
            reason,
            certainty,
            sources: ids,
          })),
        ) +
        '</links>'
      : '') +
    '\n<transcript>\n' +
    ids.map((id) => lines[id - 1]).join('\n') +
    '\n</transcript>'
  );
}

function reviewedEdits(raw, batch, segments, language, retained, links) {
  const parsed = JSON.parse(raw.trim().replace(/^```(?:json)?\s*|\s*```$/gi, ''));
  const output = new Map();
  const apply = (target, row) => {
    if (!target || output.has(target) || !row.ids.every((id) => target.ids.includes(id))) return;
    if ((row.kind === 'overview') !== (target.row.kind === 'overview')) return;
    if (['decision', 'action'].includes(row.kind) && target.row.kind !== row.kind) return;
    if (
      overstatedBoundary(
        row.text,
        target.ids.map((id) => segments[id - 1].text),
      )
    )
      return;
    if (reviewScope({ rows: [row] }, segments).contested.size) return;
    output.set(target, row);
  };
  if (!Array.isArray(parsed?.edits)) {
    // 兼容仍返回完整文档的服务。只允许原有疑点对应的一条更正，不能借机增写别的议题。
    const corrected = readDocument(raw, {
      segments,
      language,
      standard: true,
      allowed: new Set(batch.flatMap(({ ids }) => ids.map((id) => 'S' + id))),
    });
    for (const row of corrected.rows || []) {
      // 旧服务可能连同同一发言中已核对的另一项一起返回，不占用待更正条目。
      if (retained.some((item) => item.text === row.text && item.topic === row.topic)) continue;
      const target = batch.find(
        (item) =>
          item.required &&
          !output.has(item) &&
          (item.row.kind === 'overview') === (row.kind === 'overview') &&
          row.ids.every((id) => item.ids.includes(id)),
      );
      apply(target, row);
    }
    return output;
  }
  if (Array.isArray(parsed.verified_links)) {
    for (const entry of parsed.verified_links) {
      const n = entry?.n ?? entry;
      const proposal = Number.isInteger(n) && links[n - 1];
      if (!proposal) continue;
      // 复核只能校准摘录，不允许改变原因、方向、语气或使用同批其他条目的段号。
      const original = entry?.original ?? proposal.original;
      if (
        typeof original?.reason !== 'string' ||
        typeof original?.outcome !== 'string' ||
        !quotedEvidence({ ...proposal, original }, segments)
      )
        continue;
      proposal.original = original;
      proposal.reviewed = true;
    }
  }
  for (const edit of parsed.edits) {
    if (!Number.isInteger(edit?.n)) continue;
    const target = batch[edit.n - 1];
    if (!target || output.has(target)) continue;
    if (edit.remove === true) {
      if (target.row.kind !== 'overview') output.set(target, null);
      continue;
    }
    const kind = edit.kind ?? target.row.kind;
    if (['decision', 'action'].includes(kind) && !edit.basis && !edit.commitment) continue;
    try {
      const fact = { ...edit, kind, topic: target.row.topic };
      const correction = validateDocument(
        { facts: [fact] },
        {
          segments,
          language,
          standard: true,
          allowed: new Set(target.ids.map((id) => 'S' + id)),
        },
      );
      apply(target, correction.rows[0]);
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
    }
  }
  return output;
}

// 复核只编辑本次生成的编号条目，绝不发送已保存的旧纪要。不合格项没有得到修正就剔除。
// 每个疑点连同可能推翻它的发言一起放入窗口，不能容纳时也不把前后两种说法分开判断。
async function reviewDocument(
  result,
  { segments, language, transcript, budget, request, wait, limit, clarifications = [] },
) {
  if (!result.rows) return result;
  const { contested, scopes, reasons } = reviewScope(result, segments, clarifications);
  const retainedRows = result.rows.filter((row) => !contested.has(row));
  const items = [
    ...result.rows.map((row) => ({
      row,
      ids: scopes.get(row) || row.ids,
      required: contested.has(row),
      reason: reasons.get(row),
    })),
    ...(result.rejected || []).map((row) => ({ row, ids: row.ids, required: true })),
  ];
  const disputed = items.filter((item) => item.required);
  // 对同一术语的争议需要带回之前的完整澄清问答。只给相关条目扩充证据范围，
  // 不能让只看局部的复核将已澄清的对象改回最初的识别结果。
  for (const item of disputed) {
    const relevant = wordingEvidence(item.row.text, item.ids, clarifications);
    if (relevant.length)
      item.ids = [...new Set([...item.ids, ...relevant.flatMap(([a, b]) => [a, b])])].sort(
        (a, b) => a - b,
      );
  }
  // 逐字关系在本地核验。改写候选只核对原有段号，允许复核时把不准确的摘录换成原话。
  const discussed = new Set(items.flatMap((item) => item.ids));
  const proposals = (result.relations || []).filter(
    (link) =>
      link.original &&
      link.ids.every((id) => discussed.has(id)) &&
      link.certainty !== 'condition' &&
      !collectRelations(segments, [link]).length,
  );
  if (!disputed.length && !proposals.length) return result;
  const lines = transcript.split('\n');
  const edits = new Map();
  // 复核的最小单位是一个疑点或一条关系。只有疑点有编辑编号，关联的两端始终同批。
  const visit = async (batch, links) => {
    if (!batch.length && !links.length) return;
    await wait();
    const input = reviewInput(batch, lines, links);
    if (estimatedTokens(input) <= budget) {
      try {
        const raw = await request(input, new Set(batch.flatMap((item) => item.ids)));
        await wait();
        for (const [target, row] of reviewedEdits(
          raw,
          batch,
          segments,
          language,
          retainedRows,
          links,
        ))
          edits.set(target, row);
        return;
      } catch (error) {
        if (error instanceof SyntaxError) return;
        if (!limit(error)) throw error;
      }
    }
    const count = batch.length + links.length;
    if (count === 1) return;
    const half = Math.ceil(count / 2);
    const split = Math.max(0, half - batch.length);
    await visit(batch.slice(0, half), links.slice(0, split));
    await visit(batch.slice(half), links.slice(split));
  };
  // 复核不重写已通过的正文。无论会议多长，都不能借其他条目的疑点推翻已确认的结论。
  await visit(disputed, proposals);
  const retained = items.flatMap((item) => {
    const row = edits.has(item) ? edits.get(item) : item.required ? null : item.row;
    if (!row) return [];
    if (
      edits.has(item) &&
      result.rows.some((r) => r.conflict && r.ids.some((id) => row.ids.includes(id)))
    )
      return [];
    return [row];
  });
  return reviseDocument(result, retained, language);
}

// 增量识别顶层数组中的完整对象。字符串转义、括号及分包均不能提前关闭对象。
// 预览和最终文档使用相同的来源检查，正文永远不来自未闭合的 JSON 片段。
function previewReader(options, publish) {
  let offset = 0,
    depth = 0,
    string = false,
    escape = false,
    last = '';
  return (text) => {
    const value = text.trimStart().replace(/^```(?:json)?\s*/i, '');
    const records = options.records && value.startsWith('[');
    if ((!records && !value.startsWith('{')) || value.length > 1024 * 1024) return;
    let boundary = 0;
    for (; offset < value.length; offset++) {
      const ch = value[offset];
      if (string) {
        if (escape) escape = false;
        else if (ch === '\\') escape = true;
        else if (ch === '"') string = false;
      } else if (ch === '"') string = true;
      else if (ch === '{' || ch === '[') depth++;
      else if (ch === '}' || ch === ']') {
        depth--;
        if (records ? depth === 1 && ch === ']' : depth === 2 && ch === '}') boundary = offset + 1;
      }
    }
    if (!boundary || !depth) return;
    try {
      const parsed = readDocument(value.slice(0, boundary) + (records ? ']' : ']}'), options);
      if (
        !parsed.rows ||
        parsed.retryIds.size ||
        reviewScope(parsed, options.segments, options.clarifications).contested.size
      )
        return;
      const draft = parsed.markdown.replace(/ \[\[(?:conclusion|decision|action):[^\]]+\]\]/g, '');
      if (draft && draft !== last) {
        last = draft;
        publish({ markdown: draft, claims: [], language: options.language });
      }
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
    }
  };
}
module.exports = { reviewDocument, previewReader, verifiedMarkdownRows, mergeEvidence };
