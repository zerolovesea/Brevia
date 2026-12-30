const { translationPrompt } = require('./prompts.cjs');
const { contextSize, generationBudget, fitTerms, sourceGuard } = require('./ai-context.cjs');
const { estimatedTokens } = require('./summary-facts.cjs');
const { modelFailure } = require('./llm-client.cjs');

const model = 'hy-mt2-1.8b-q4km';
const sentences = new Intl.Segmenter('und', { granularity: 'sentence' });
const words = new Intl.Segmenter('und', { granularity: 'word' });
const clusters = new Intl.Segmenter('und', { granularity: 'grapheme' });
function failure(code, message) {
  return Object.assign(new Error(message), { code });
}

// 先按整句装箱。超长的无断句文本再按字素切分，保留原分隔，不能把代理对和组合字符切断。
function translationParts(text, budget) {
  if (budget < 64)
    throw failure('translation_truncated', 'Translation instructions exceed model context');
  if (estimatedTokens(text) <= budget) return [text];
  const parts = [];
  let part = '',
    used = 0;
  function add(value, cost) {
    if (used + cost > budget && part) {
      parts.push(part);
      part = '';
      used = 0;
    }
    if (cost > budget)
      throw failure('translation_truncated', 'Translation unit exceeds model context');
    part += value;
    used += cost;
  }
  for (const { segment } of sentences.segment(text)) {
    const cost = estimatedTokens(segment);
    if (cost <= budget) {
      add(segment, cost);
      continue;
    }
    // 长句先按单词切，极长的连续标识符也保留其中的日期、小数和金额。
    for (const { segment: word } of words.segment(segment)) {
      if (estimatedTokens(word) <= budget) {
        add(word, estimatedTokens(word));
        continue;
      }
      for (const piece of word.split(/([+-]?\p{Nd}+(?:[.,:/-]\p{Nd}+)*[%‰]?)/u)) {
        if (!piece) continue;
        if (estimatedTokens(piece) <= budget) {
          add(piece, estimatedTokens(piece));
          continue;
        }
        for (const { segment: unit } of clusters.segment(piece)) add(unit, estimatedTokens(unit));
      }
    }
  }
  if (part) parts.push(part);
  return parts;
}
function combine(chunks, language) {
  let text = '';
  for (const { source, output } of chunks) {
    const before = source.match(/^\s+/u)?.[0] || '';
    if (!source.trim()) {
      text += source;
      continue;
    }
    const gap = source.match(/\s+$/u)?.[0];
    const boundary = /[。！？!?…]["'”’)]?$/u.test(source);
    const space = boundary && !/^(?:zh|ja)(?:-|$)/i.test(language) ? ' ' : '';
    text += before + output.trim() + (gap ?? space);
  }
  return text.trim();
}

function translator(worker, generate) {
  const service = { provider: 'built-in', model };
  return async (text, target, signal, { complete = false, scenario, meeting, wait } = {}) => {
    const context = contextSize(service, worker.models, 4096);
    const fixed = translationPrompt('', target, scenario);
    const room = generationBudget(context, fixed, context);
    const budget = Math.min(1200, Math.floor(room / 3));
    const translated = [];
    const guard = meeting ? sourceGuard(worker.store, meeting) : undefined;
    // 只有会议入口可读取当前会议命中的词条。独立文件、提示词优化都没有会议上下文。
    async function run(source, depth = 0) {
      await wait?.();
      signal?.throwIfAborted();
      if (!source.trim()) {
        translated.push({ source, output: '' });
        return;
      }
      const terms = meeting ? worker.store.glossaryContext?.(meeting, source) || [] : [];
      const { text: glossary } = fitTerms(terms, Math.min(512, Math.floor(room / 6)));
      const prompt = translationPrompt(source, target, scenario, glossary);
      const max = generationBudget(context, prompt, 2048);
      if (max < 64)
        throw failure('translation_truncated', 'Translation instructions exceed model context');
      const request = (max_tokens) =>
        generate(
          {
            ...service,
            max_tokens,
            require_complete: true,
            context_size: context,
            temperature: 0.3,
            stop_tokens: ['<|im_end|>', '<|endoftext|>'],
          },
          prompt,
          { signal, channel: 'translation', chat: true, guard },
        );
      const first = complete || estimatedTokens(source) > 240 ? max : Math.min(512, max);
      try {
        const output = await request(first).catch((error) => {
          if (error.code !== 'translation_truncated' || max <= first) throw error;
          return request(max);
        });
        if (!output.trim())
          throw failure('translation_empty', 'Translation model returned no text');
        translated.push({ source, output });
      } catch (error) {
        signal?.throwIfAborted();
        const size = estimatedTokens(source);
        if (
          depth >= 4 ||
          size < 128 ||
          (error.code !== 'translation_truncated' &&
            !['context', 'output'].includes(modelFailure(error)))
        )
          throw error;
        const retry = translationParts(source, Math.ceil(size / 2));
        if (retry.length < 2) throw error;
        for (const part of retry) await run(part, depth + 1);
      }
    }
    for (const source of translationParts(text, budget)) await run(source);
    guard?.();
    const result = combine(translated, target);
    if (!result) throw failure('translation_empty', 'Translation model returned no text');
    return result;
  };
}
module.exports = { translator, translationParts };
