const { contextSize, fitTerms, renderTerms, concurrencyFor } = require('./ai-context.cjs');
const { hasDiscussion } = require('./analysis-windows.cjs');
const { summaryPrompt } = require('./prompts.cjs');
const { isDeepSeekV4 } = require('./llm-client.cjs');
const { wordingHints, speakerRoles } = require('./meeting-wording.cjs');
const { estimatedTokens } = require('./summary-facts.cjs');
const { resolveSummaryStrategy } = require('../../frontend/summary-providers.js');
const evidence = require('./meeting-evidence.cjs');

const longMeeting = (count) => count >= 24;
const clock = (ms) =>
  `${String(Math.floor(ms / 60000)).padStart(2, '0')}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;
function failure(code, message) {
  return Object.assign(new Error(message), { code });
}

// 冻结本次输入与预算。后面的撰写、压缩和定向复核共用这份原文和用户选择。
function planMinutes({ meeting, store, models, payload, template, snapshot }) {
  const local = payload.provider?.toLowerCase() === 'built-in';
  const sourceLanguage = evidence.transcriptLanguage(meeting);
  const strategy = resolveSummaryStrategy(payload.strategy);
  const language = payload.language || 'en';
  const {
    standard,
    instructions,
    citations,
    chunk: extract,
    merge,
  } = summaryPrompt(
    template,
    snapshot,
    language,
    Boolean(sourceLanguage && sourceLanguage !== language),
  );
  const segments = meeting.segments;
  // 用同一份带日期标注的原文校验数字，引用快照仍取未经改写的发言。
  const annotated = segments.map(({ text, speaker, speaker_name, track, start_ms, end_ms }) => {
    const original = text.replace(/[\r\n]+/g, ' ');
    const expansions = new Map();
    const annotated = evidence.annotateDates(original, meeting.meeting_date, expansions);
    return {
      speaker,
      speaker_name,
      track,
      start_ms,
      end_ms,
      text: annotated,
      ...(expansions.size ? { original, expansions } : {}),
    };
  });
  const transcript = segments
    .map(
      (segment, index) =>
        `S${index + 1} [${clock(segment.start_ms)}] ${String(segment.speaker_name || '').replace(/[\r\n]+/g, ' ')}: ` +
        annotated[index].text,
    )
    .join('\n');
  if (!transcript)
    throw failure(
      'error.summary.no_transcript',
      '当前会议暂无逐字稿内容，请先完成转写后再生成会议纪要。',
    );
  const deepseek = isDeepSeekV4(payload.model);
  const transcriptCost = estimatedTokens(transcript);
  const background = payload.skip_background ? '' : store.meetingBackground?.(meeting.id) || '';
  const fixed =
    estimatedTokens(instructions) +
    estimatedTokens(citations) +
    estimatedTokens(meeting.title) +
    Math.max(estimatedTokens(merge), estimatedTokens(extract)) +
    384;
  // 先计算本场真实的固定开销，长模板和背景也可能需要更大的本地窗口。
  const localReserve =
    fixed +
    estimatedTokens(background) +
    Math.min(payload.max_tokens ?? 3072, Math.floor(16384 / 3)) +
    2048;
  // 主动分段时只为本轮要读的原文分配缓存，避免长会反复切换推理窗口。
  const segmented = strategy === 'segmented';
  const windowInput = segmented ? Math.min(transcriptCost, 2400) : transcriptCost;
  const localWindow = windowInput + localReserve > 16384 ? 32768 : 16384;
  const citedTopics =
    (local || deepseek) && sourceLanguage === language && /^(zh|en)(?:-|$)/i.test(language);
  const context = contextSize(payload, models, localWindow);
  // 常规兼容服务未必有完整的 8K 窗口。短会给原文和结构化输出留足空间即可。
  const ordinaryOutput = Math.min(3072, Math.max(1536, transcriptCost * 2));
  const maxOutput = Math.min(
    payload.max_tokens ??
      (deepseek ? 8192 : local ? (context >= 32768 ? 4608 : 3072) : ordinaryOutput),
    Math.floor(context / 3),
  );
  // 先保留规则、用户原文和最小可用分块，再分配可选术语和输出预算。
  const minimumOutput = Math.min(512, maxOutput);
  const minimum = fixed + 128 + minimumOutput;
  const required = minimum + estimatedTokens(background);
  if (required > context) {
    if (payload.report_budget)
      return {
        context_exceeded: true,
        context_size: context,
        required_tokens: required,
        can_skip_background: Boolean(background) && minimum <= context,
      };
    throw failure('error.summary.failed', 'Summary prompt exceeds the available model context');
  }
  // 术语只匹配发言正文，排除段号、说话人和日期标注。
  const speech = segments.map((segment) => segment.text).join('\n');
  const knownTerms = store.glossaryContext?.(meeting, speech) || [];
  const glossaryRevision =
    store.one?.('SELECT revision FROM glossary_revisions WHERE meeting_id=?', meeting.id)
      ?.revision || 0;
  const { text: glossary, entries: includedTerms } = fitTerms(
    knownTerms,
    Math.min(2048, Math.floor(context / 8), context - required),
  );
  let localHint = '';
  const restated = wordingHints(segments, includedTerms);
  const attention = (items) =>
    items.length
      ? (language === 'zh'
          ? '\n相邻问答中的用词澄清 [问句编号,答复编号,疑似误听,答复用词]。同一对象统一按答复书写，引用澄清段，不提误听或纠错过程。已确认术语优先。'
          : '\nCheck neighbouring turns [question S, reply S, possible ASR variant, reply wording]. Prefer the wording of the answer for the same object and cite the clarification. Confirmed terms take precedence: ') +
        JSON.stringify(items)
      : '';
  const hints =
    estimatedTokens(attention(restated)) <=
    Math.min(512, context - required - estimatedTokens(glossary) - 768)
      ? restated
      : [];
  // 已采纳笔记只在本地用作关注位置，正文与用户选择均不扩大在线分享范围。
  if (local && meeting.accepted_claims?.length) {
    const ids = new Set(
      meeting.accepted_claims
        .filter((claim) => !claim.detached && claim.status !== 'changed')
        .flatMap((claim) =>
          (claim.sources || []).map((source) => source.current_segment_id || source.segment_id),
        ),
    );
    const priority = segments
      .flatMap((segment, index) => (ids.has(segment.id) ? ['S' + (index + 1)] : []))
      .slice(0, 32);
    const hint =
      '\nSelected passages to consider in context (not evidence of agreement): ' +
      priority.join(', ');
    if (
      priority.length &&
      fixed +
        estimatedTokens(background + glossary + attention(hints) + hint) +
        Math.max(128, transcriptCost) +
        maxOutput <=
        context
    )
      localHint = hint;
  }
  const roles = language === 'zh' ? speakerRoles(segments) : [];
  const terminology = background + glossary + localHint;
  // 词表预算按整场一次封顶，按题或按条复核时只发送本次材料中确实出现的词。
  // 复用同一份已确认词条快照，不能把其他议题里的释义当成当前题的事实。
  const contextFor = (ids) => {
    if (!ids) return terminology + attention(hints);
    const selected = includedTerms.length
      ? renderTerms(includedTerms, [...ids].map((id) => segments[id - 1]?.text || '').join('\n'))
      : '';
    return (
      background +
      selected +
      localHint +
      attention(hints.filter(([a, b]) => ids.has(a) && ids.has(b)))
    );
  };
  const available = context - fixed - estimatedTokens(contextFor());
  const inputReserve = Math.max(128, Math.min(transcriptCost, 1024));
  const options = Object.freeze({
    ...payload,
    strategy,
    context_size: context,
    require_complete: true,
    disable_thinking: deepseek,
    max_tokens: Math.min(maxOutput, Math.max(minimumOutput, available - inputReserve)),
  });
  const contextPrompt = instructions + terminology;
  // 所有请求的窗口和输出留量由同一处确定，执行阶段只选择用途。
  const stage = (params, jsonMode, suffix = '') => {
    const settings = Object.freeze({ ...options, ...params });
    const capacity = settings.context_size - settings.max_tokens - estimatedTokens(suffix);
    return Object.freeze({ settings, jsonMode, suffix, capacity });
  };
  const quoteStage = stage(
    {
      context_size: local ? Math.min(16384, context) : context,
      max_tokens: local ? Math.min(3072, options.max_tokens) : options.max_tokens,
      temperature: 0,
    },
    true,
    terminology,
  );
  const quoteBudget = quoteStage.capacity - estimatedTokens(instructions) - 768;
  const quoted = citedTopics && quoteBudget >= 128;
  // 原生引擎把窗口作为加载键。同一个提取阶段即使切换输出格式，也不能逐块重新加载模型。
  const textOptions = { max_tokens: Math.min(1536, options.max_tokens) };
  const analyze =
    standard &&
    (!sourceLanguage || sourceLanguage === language) &&
    segments.length > 1 &&
    hasDiscussion(segments);
  const records = analyze && !local;
  const stages = Object.freeze({
    write: stage({ temperature: options.temperature ?? 0 }, true),
    review: stage({ temperature: 0 }, true),
    overview: stage({ temperature: 0.1, max_tokens: Math.min(options.max_tokens, 512) }, false),
    records: stage(
      { temperature: options.temperature ?? 0.15, max_tokens: Math.min(options.max_tokens, 4096) },
      false,
    ),
    outline: stage({ temperature: 0.1, max_tokens: Math.min(1536, options.max_tokens) }, false),
    analysis: stage({ temperature: 0.2, max_tokens: Math.min(2560, options.max_tokens) }, false),
    evidence: stage({ temperature: 0, max_tokens: Math.min(1536, options.max_tokens) }, false),
    quoted: quoteStage,
    cited: stage(
      { ...textOptions, context_size: quoted ? quoteStage.settings.context_size : context },
      false,
    ),
    compress: stage(textOptions, false),
  });
  const inputBudget = available - options.max_tokens;
  const budget = segmented ? Math.min(inputBudget, Math.max(128, options.max_tokens)) : inputBudget;
  const direct = !segmented && transcriptCost <= budget;
  const factBudget = stages.cited.capacity - estimatedTokens(extract + contextPrompt) - 384;
  // 结构化提取同时输出转述和引文，给两者都预留容量。两种格式用相同的块边界和缓存。
  const chunkBudget = Math.min(
    factBudget,
    direct ? Math.max(128, Math.ceil(transcriptCost / 2)) : Infinity,
    segmented || quoted ? budget : Infinity,
    quoted ? quoteBudget : Infinity,
    quoted
      ? local
        ? 2400
        : Math.min(4200, Math.max(128, Math.floor(stages.quoted.settings.max_tokens / 2)))
      : segmented
        ? local
          ? 2400
          : 4096
        : Infinity,
  );
  const execution = Object.freeze({
    local,
    direct,
    quoted,
    budget,
    chunkBudget,
    quoteReviewBudget: stages.quoted.capacity - 128,
    concurrency: concurrencyFor(payload),
    analyze,
    outline: analyze && direct && !local && transcriptCost > 3800 && longMeeting(segments.length),
    records,
    parallelExplanations: direct && !local && standard && (analyze || longMeeting(segments.length)),
    preferSections: segmented || local,
    general: standard && template === 'general',
  });
  return Object.freeze({
    stages,
    execution,
    meeting,
    template,
    language,
    sourceLanguage,
    annotated,
    transcript,
    transcriptCost,
    context,
    options,
    available,
    standard,
    instructions,
    citations,
    extract,
    merge,
    contextPrompt,
    contextFor,
    clarifications: hints,
    roles,
    terminology,
    background,
    includedTerms,
    glossaryRevision,
    speech,
  });
}
module.exports = { longMeeting, planMinutes };
