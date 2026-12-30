const { estimatedTokens, splitByBudget } = require('./summary-facts.cjs');
const { reviseDocument } = require('./meeting-document.cjs');

function summaryReferences(text) {
  return new Set(
    [...text.matchAll(/\[\[(?:conclusion|decision|action|cause):([^\]]*)\]\]/g)].flatMap((m) =>
      m[1]
        .split(',')
        .map((id) => id.trim())
        .filter((id) => /^S[1-9]\d*$/.test(id)),
    ),
  );
}

function partitions(text, budget) {
  const cited = summaryReferences(text).size > 0;
  return splitByBudget(text, budget, true).filter(
    (part) => part.trim() && (!cited || summaryReferences(part).size),
  );
}

// 已知请求被截断时首先按完整的事实行切分。128 是首次组批的下限，短句也可能生成长正文。
function bisect(text, error) {
  const lines = text.split('\n');
  const cited = summaryReferences(text).size > 0;
  const indices = lines.flatMap((line, index) =>
    (cited ? summaryReferences(line).size : line.trim()) ? [index] : [],
  );
  if (indices.length > 1) {
    const middle = indices[Math.ceil(indices.length / 2)];
    return [lines.slice(0, middle).join('\n'), lines.slice(middle).join('\n')];
  }
  const cost = estimatedTokens(text);
  const pieces = partitions(text, Math.max(128, Math.ceil(cost / 2)));
  if (pieces.length < 2 || pieces.some((piece) => estimatedTokens(piece) >= cost)) throw error;
  return pieces;
}

// 服务端可能比本地估计更早截断。只拆失败的范围，顺序处理子块以免扩大外层的并发数。
async function writeSections(part, compose, limit) {
  try {
    return [await compose(part, 'section')];
  } catch (error) {
    if (!limit(error)) throw error;
    const pieces = bisect(part, error);
    const result = [];
    for (const piece of pieces) result.push(...(await writeSections(piece, compose, limit)));
    return result;
  }
}

// 只有经过与整场相同的正文、数字和来源校验的章节可参与本地归并。跨章节的去重、
// 数值冲突和后续改口检查仍对整场生效，不要求模型再生成一次可能超长的整篇正文。
function combine(sections, language) {
  if (!sections.length || sections.some((section) => !section.rows?.length)) return;
  const document = {
    relations: sections.flatMap((section) => section.relations),
    rejected: sections.flatMap((section) => section.rejected || []),
    retryIds: new Set(sections.flatMap((section) => [...section.retryIds])),
  };
  return reviseDocument(
    document,
    sections.flatMap((section) => section.rows),
    language,
  );
}

// 归并遵循两种预算。输入塞不下时按原始段号分组，成稿输出被截断时缩小每次撰写的范围。
// 结构化模板能在本地合成。自由格式必须让模型交付完整正文，不猜测如何拼接表格或定制章节。
async function assembleMinutes(
  input,
  {
    budget,
    truncated,
    language,
    preferSections,
    standard,
    mapChunks,
    compose,
    compress,
    limit,
    wait,
  },
) {
  if (!input) throw new Error('No supported meeting evidence');
  let material = input;
  let cost = estimatedTokens(material);
  let finalAttempt = false;
  for (;;) {
    await wait();
    if (cost <= budget && !truncated) {
      try {
        return { document: await compose(material), material };
      } catch (error) {
        if (finalAttempt || !limit(error)) throw error;
        truncated = error;
      }
    }

    const parts = truncated ? bisect(material, truncated) : partitions(material, budget);
    if (!parts.length) throw new Error('No supported meeting evidence');
    const sectionsOnly = standard && (preferSections || cost <= budget);
    const groups = await mapChunks(parts, async (part) => {
      if (!sectionsOnly) {
        const sources = summaryReferences(part);
        try {
          const text = await compress(part, sources);
          const retained = summaryReferences(text);
          if (
            sources.size &&
            [...sources].every((id) => retained.has(id)) &&
            estimatedTokens(text) * 4 <= estimatedTokens(part) * 3
          )
            return { text };
        } catch (error) {
          if (!limit(error)) throw error;
        }
      }
      const sections = await writeSections(part, compose, limit);
      return { sections, text: sections.map((section) => section.markdown).join('\n\n') };
    });

    const next = groups.map((group) => group.text).join('\n\n');
    const nextCost = estimatedTokens(next);
    const progress = nextCost * 4 <= cost * 3;
    if (standard && (sectionsOnly || !progress || nextCost > budget)) {
      const documents = await mapChunks(
        groups,
        async (group) => group.sections || writeSections(group.text, compose, limit),
      );
      const document = combine(documents.flat(), language);
      if (document) return { document, material: null };
    }
    // 自由模板和只支持带标记文本的模型仍须整篇交付。每轮至少减少四分之一才有下一轮。
    if (!progress && (nextCost > budget || nextCost >= cost))
      throw new Error('Partial summaries exceed the available model context');
    finalAttempt = !progress;
    truncated = undefined;
    material = next;
    cost = nextCost;
  }
}

module.exports = { assembleMinutes, summaryReferences };
