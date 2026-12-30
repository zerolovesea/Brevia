const { createHash } = require('node:crypto');
const { supportedRelation, restrictSources } = require('./meeting-evidence.cjs');
const { summaryReferences } = require('./meeting-assembly.cjs');
const {
  extractSummaryParts,
  splitByBudget,
  estimatedTokens,
  unsupportedFact,
  contradictedFact,
} = require('./summary-facts.cjs');

const kinds = ['overview', 'finding', 'cause', 'decision', 'action', 'open', 'figure'];
const normalize = (s) =>
  s
    .normalize('NFKC')
    .replace(/[\s\p{P}]/gu, '')
    .toLowerCase();
const plain = (s) => typeof s === 'string' && s.trim().replace(/[\r\n#\[\]]+/g, ' ');
// 校订时模型可能照抄原文中的 S 前缀。只接受完整段号，之后仍按每条的来源范围核对。
function sourceNumber(value) {
  if (typeof value === 'string' && /^S?[1-9]\d*$/i.test(value.trim()))
    value = Number(value.trim().replace(/^S/i, ''));
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

// 仅提取协议不兼容时可以改用带段号的格式。错误证据或不完整的校订不能降级绕过核验。
class UnsupportedNotesFormat extends SyntaxError {}
function readJson(raw) {
  try {
    return JSON.parse(raw.trim().replace(/^```(?:json)?\s*|\s*```$/gi, ''));
  } catch {
    // JSON.parse 的报错可能包含模型复述的会议原文。
    throw new UnsupportedNotesFormat('Invalid structured meeting notes');
  }
}

function cachedBlock(cached, { available, excerpts, cited, generate, requireCoverage }) {
  if (!cached) return null;
  // 损坏或旧格式的缓存不能阻止重试，也不能让其他分块的引用进入成稿。
  try {
    const rows = JSON.parse(cached.facts);
    if (rows?.format === 'cited' && cited && typeof rows.text === 'string') {
      const visible = new Set([...excerpts.keys()].map((id) => 'S' + id));
      return summaryReferences(rows.text).size && restrictSources(rows.text, visible) === rows.text
        ? rows.text
        : null;
    }
    if (
      generate &&
      Array.isArray(rows) &&
      (rows.length || !requireCoverage) &&
      rows.every(
        (row) =>
          kinds.includes(row?.kind) &&
          typeof row.text === 'string' &&
          row.text.trim() &&
          // 旧版未提取到可选主题时会保存 false。
          (typeof row.topic === 'string' || (row.topic === false && row.kind !== 'cause')) &&
          Array.isArray(row.ids) &&
          row.ids.length &&
          row.ids.every((id) => available.has(id)),
      )
    )
      return formatFacts(rows);
  } catch {}
  return null;
}

function readTopics(raw, part, segments) {
  const notes = readJson(raw)?.notes;
  if (!Array.isArray(notes)) throw new UnsupportedNotesFormat('Missing meeting notes');
  const visible = [...part.matchAll(/^S(\d+) \[[^\]]*\] (.*)$/gm)].map((m) => {
    const id = Number(m[1]);
    return { id, excerpt: normalize(m[2]), original: normalize(segments[id - 1].text) };
  });
  const rows = [];
  for (const note of notes) {
    const text = plain(note?.text);
    const topic = plain(note?.topic) || '';
    if (!text || !kinds.includes(note.kind)) continue;
    if (!Array.isArray(note.refs) || !note.refs.length) continue;
    const ids = [];
    for (const ref of note.refs) {
      const anchor = typeof ref?.quote === 'string' && normalize(ref.quote);
      if (!anchor || anchor.length < 4) break;
      const matches = visible
        .filter(({ excerpt, original }) => excerpt.includes(anchor) && original.includes(anchor))
        .map(({ id }) => id);
      const given = sourceNumber(ref.id);
      const id = matches.includes(given) ? given : matches.length === 1 && matches[0];
      if (!id) break;
      ids.push(id);
    }
    if (ids.length === note.refs.length)
      rows.push({ kind: note.kind, text, topic, ids: [...new Set(ids)] });
  }
  if (notes.length && !rows.length) throw new SyntaxError('No notes with verifiable quotations');
  return rows;
}

async function topicMinutes({
  transcript,
  segments,
  language,
  instructions,
  budget,
  local,
  cited,
  reviewBudget = budget,
  mapChunks,
  generate,
  limit,
  wait,
  store,
  meetingId,
  modelKey,
  requireCoverage = false,
  onBlock,
}) {
  const contract = [
    'Intermediate step: extract distinct evidence relevant to the instructions throughout this block. Defer final formatting. Preserve the specific topic, proposal, reply, objections, deferrals, corrections, final scope and conditions in the text. Only commitments are actions. Only explicit agreement is a decision. Label examples. Cite with short, contiguous verbatim quotes (at least four letters or digits).',
    requireCoverage
      ? 'Do not skip substantive discussion. For greetings or silence only, return {"notes":[],"no_content":true}.'
      : 'If nothing matches, return an empty notes array.',
  ].join(' ');
  const format =
    'JSON: {"notes":[{"kind":"overview|finding|cause|decision|action|open|figure","topic":"optional context","text":"evidence","refs":[{"id":1,"quote":"verbatim excerpt"}]}]}';
  const blocks = splitByBudget(transcript, budget);
  const citeInstructions =
    cited &&
    cited.instructions +
      '\nEnd each fact with [[kind:source]], replacing kind with action, decision, conclusion or cause, and source with the actual segment ID from this block. The preceding line is context for pronouns, not a new fact.';
  async function extractCited(part, previousLine) {
    const rows = await extractSummaryParts(
      part,
      async (source, preceding) => {
        const visible = new Set([...source.matchAll(/^(S[1-9]\d*) \[/gm)].map((m) => m[1]));
        const raw = await cited.generate(
          `${citeInstructions}\n<preceding_context>${preceding}</preceding_context>\n<transcript>\n${source}\n</transcript>`,
        );
        const text = restrictSources(raw, visible);
        if (!summaryReferences(text).size && requireCoverage)
          throw new Error('No supported evidence for meeting block');
        return [text];
      },
      { limit, wait, previousLine },
    );
    return rows.join('\n');
  }
  const wholeMeeting = blocks.length === 1 ? 'This block is the whole meeting.' : '';
  function draft(part, previousLine) {
    return extractSummaryParts(
      part,
      async (source, preceding, original) => {
        const raw = await generate(
          [
            instructions,
            contract,
            original && wholeMeeting,
            format,
            preceding && 'Preceding context only (do not cite): ' + preceding,
            source,
          ]
            .filter(Boolean)
            .join('\n'),
        );
        const rows = readTopics(raw, source, segments);
        if (requireCoverage && !rows.length && readJson(raw)?.no_content !== true)
          throw new SyntaxError('Missing block evidence');
        return rows;
      },
      {
        limit,
        wait,
        retryMalformed: (error) => !(cited && error instanceof UnsupportedNotesFormat),
        previousLine,
      },
    );
  }
  const review =
    'Intermediate source check. Verify each item and its qualifications against speech keyed by segment number. Only cite sources or context from that item that directly support it. Check numbers against their metrics and both sides of any causal link. Return exactly one edit per item number n. Use empty text and sources for unsupported items. JSON: {"edits":[{"n":1,"text":"verified text","topic":"optional context","sources":[1]}]}';
  const numberCorrection =
    ' Recheck the figures and metrics against the cited speech. Only retain supported values.';
  let completed = 0;
  function publish(rows) {
    onBlock?.(++completed, blocks.length);
    return rows;
  }
  const groups = await mapChunks(blocks, async (part, index) => {
    await wait();
    const excerpts = new Map(
      [...part.matchAll(/^S(\d+) \[[^\]]*\] (.*)$/gm)].map((m) => [+m[1], m[2]]),
    );
    const available = new Map();
    if (generate)
      for (const id of new Set([...excerpts.keys()].flatMap((id) => [id - 1, id, id + 1]))) {
        const text = segments[id - 1]?.text;
        if (!text) continue;
        const excerpt = estimatedTokens(text) < budget / 4 ? text : excerpts.get(id);
        if (excerpt) available.set(id, excerpt);
      }
    const prior = blocks[index - 1]?.split('\n').at(-1);
    const preceding = prior && estimatedTokens(prior) <= 120 ? prior : '';
    const key = createHash('sha256')
      .update(
        JSON.stringify([
          6,
          Boolean(generate),
          citeInstructions,
          preceding,
          instructions,
          generate && contract,
          wholeMeeting,
          format,
          review,
          numberCorrection,
          language,
          modelKey,
          part,
          [...available],
        ]),
      )
      .digest('hex');
    const cached = store.one?.(
      'SELECT facts FROM summary_chunks WHERE meeting_id=? AND position=? AND fingerprint=?',
      meetingId,
      index,
      key,
    );
    const save = async (content) => {
      await wait();
      store.run?.(
        'INSERT OR REPLACE INTO summary_chunks SELECT id,?,?,? FROM meetings WHERE id=? AND deleted_at IS NULL',
        index,
        key,
        content,
        meetingId,
      );
    };
    const verified = cachedBlock(cached, { available, excerpts, cited, generate, requireCoverage });
    if (verified !== null) return publish(verified);
    let draftRows;
    if (generate) {
      try {
        draftRows = await draft(part, preceding);
      } catch (error) {
        if (!cited || !(error instanceof UnsupportedNotesFormat)) throw error;
      }
    }
    if (!draftRows) {
      const text = await extractCited(part, preceding);
      if (summaryReferences(text).size) await save(JSON.stringify({ format: 'cited', text }));
      return publish(text);
    }
    await wait();
    let reviewComplete = true;
    async function edit(batch, repairNumbers = false, compact = false) {
      await wait();
      const speech = {};
      const items = batch.map((r, i) => {
        const sources = [];
        const context = [];
        for (const id of new Set(
          repairNumbers ? r.ids : r.ids.flatMap((id) => [id - 1, id, id + 1]),
        )) {
          if (!available.has(id)) continue;
          speech[id] = available.get(id);
          if (r.ids.includes(id)) sources.push(id);
          else context.push(id);
        }
        return {
          n: i + 1,
          kind: r.kind,
          topic: r.topic,
          text: repairNumbers ? undefined : r.text,
          sources,
          context,
        };
      });
      const prompt =
        instructions +
        '\n' +
        review +
        (repairNumbers ? numberCorrection : '') +
        (compact ? ' Omit unchanged optional fields.' : '') +
        '\n' +
        JSON.stringify({ speech, items });
      if (batch.length === 1 || estimatedTokens(prompt) <= reviewBudget) {
        try {
          const raw = await generate(prompt);
          const reply = readJson(raw);
          // 部分本地模型会直接输出校订数组，或给完整对象多包一层数组。
          let edits = reply?.edits;
          if (Array.isArray(reply)) {
            edits = reply.length === 1 && Array.isArray(reply[0]?.edits) ? reply[0].edits : reply;
          }
          if (!Array.isArray(edits) || edits.length !== batch.length)
            throw new SyntaxError('Incomplete reviewed notes');
          const byNumber = new Map(edits.map((entry) => [sourceNumber(entry?.n), entry]));
          if (!batch.every((_, i) => byNumber.has(i + 1)))
            throw new SyntaxError('Incomplete reviewed notes');
          const retry = [];
          const accepted = batch.flatMap((r, i) => {
            const entry = byNumber.get(i + 1);
            const text = plain(entry?.text),
              topic = plain(entry?.topic) || r.topic;
            const kind = kinds.includes(entry?.kind) ? entry.kind : r.kind;
            const ids = Array.isArray(entry?.sources) && [
              ...new Set(entry.sources.map(sourceNumber)),
            ];
            if (!text) return [];
            if (
              !ids?.length ||
              !ids.every((id) => items[i].sources.includes(id) || items[i].context.includes(id))
            ) {
              reviewComplete = false;
              return [];
            }
            const row = { kind, ids, text, topic };
            const quotes = ids.map((id) => speech[id]);
            // 小模型会把原话中的小数冠以另一项指标。保留小数时核对所在分句。
            const ungroundedDecimal =
              local &&
              /\d+\.\d+/.test(text) &&
              text
                .split(/[，。；！？;!?]|(?<!\d)[.,]|[.,](?!\d)/u)
                .some(
                  (clause) =>
                    /\d+\.\d+/.test(clause) &&
                    !quotes.some((quote) =>
                      quote.replace(/\s+/g, '').includes(clause.replace(/\s+/g, '')),
                    ),
                );
            if (
              unsupportedFact(text, quotes) ||
              contradictedFact(text, quotes) ||
              ungroundedDecimal
            ) {
              if (!repairNumbers && /\d/.test(text)) retry.push(row);
              if (!local || !repairNumbers) return [];
              // 两次核对仍误解数值时，仅展示能完整照录的短原话，不替它解释指标。
              return ids.flatMap((id) => {
                const quote = segments[id - 1].text.trim();
                if (!speech[id].includes(quote) || estimatedTokens(quote) > 180) return [];
                const cause =
                  kind === 'cause' &&
                  supportedRelation(quote, topic, [{ text: quote }], Boolean(topic));
                if (!cause && !/\d/.test(quote)) return [];
                return [
                  {
                    kind: cause ? 'cause' : 'finding',
                    topic: cause ? topic : '',
                    text:
                      language === 'zh'
                        ? '原话：“' + plain(quote) + '”'
                        : 'Source: “' + plain(quote) + '”',
                    ids: [id],
                  },
                ];
              });
            }
            return [row];
          });
          if (retry.length) {
            try {
              accepted.push(...(await edit(retry, true)));
            } catch (error) {
              if (!limit(error) && !(error instanceof SyntaxError)) throw error;
              reviewComplete = false;
            }
          }
          return accepted;
        } catch (error) {
          const limited = limit(error);
          if (!limited && !(error instanceof SyntaxError)) throw error;
          if (batch.length === 1) {
            // 单条无法继续拆批时减少输出，仍按同一组原话核对。
            if (limited && !compact) return edit(batch, repairNumbers, true);
            throw error;
          }
        }
      }
      const half = Math.ceil(batch.length / 2);
      return [
        ...(await edit(batch.slice(0, half), repairNumbers)),
        ...(await edit(batch.slice(half), repairNumbers)),
      ];
    }
    // 逐字且不含高风险断言的背景材料已核对引用，无须再走模型校订。
    const literal = draftRows.filter(
      (row) =>
        row.kind === 'finding' &&
        row.ids.length === 1 &&
        !/[\d?？]|决定|承诺|如果|暂缓|取消|更正|\b(?:if|decided|agreed|correction)\b/iu.test(
          row.text,
        ) &&
        excerpts.get(row.ids[0])?.includes(row.text),
    );
    const toReview = draftRows.filter((row) => !literal.includes(row));
    const rows = [...literal, ...(toReview.length ? await edit(toReview) : [])].sort(
      (a, b) => a.ids[0] - b.ids[0],
    );
    if (requireCoverage && draftRows.length && !rows.length)
      throw new SyntaxError('No supported evidence for meeting block');
    await wait();
    // 保留本轮有依据的条目，下次重新核对曾遇到截断或无效响应的分块。
    if (reviewComplete && (rows.length || (!requireCoverage && !draftRows.length)))
      await save(JSON.stringify(rows));
    return publish(formatFacts(rows));
  });
  if (!groups.some(Boolean)) {
    // 整场没有可用结果时允许重新提取，避免每次重试都命中同一批空结果。
    store.run?.("DELETE FROM summary_chunks WHERE meeting_id=? AND facts='[]'", meetingId);
    throw new Error('No supported meeting notes after review');
  }
  store.trimSummaryChunks?.(meetingId, blocks.length);
  return groups.filter(Boolean).join(generate ? '\n' : '\n\n---\n\n');
}

// 中间事实只携带原文定位信息，最终结构由所选模板决定。
function formatFacts(rows) {
  return rows
    .map(({ kind, ids, text, topic }) => {
      const marker = ['decision', 'action', 'cause'].includes(kind) ? kind : 'conclusion';
      const refs = ids.map((id) => 'S' + id).join(',');
      return '- ' + (topic ? topic + ' — ' : '') + text + ' [[' + marker + ':' + refs + ']]';
    })
    .join('\n');
}

module.exports = { readTopics, topicMinutes };
