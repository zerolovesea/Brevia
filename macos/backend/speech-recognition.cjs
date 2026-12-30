const path = require('node:path');

const { glossaryTermPattern } = require('../../frontend/glossary-markdown.js');
const { EngineRequestError } = require('./engine.cjs');
const { sampleRate, samplesPerMs, bytesPerMs, isolatedSpeech } = require('./speech-audio.cjs');
const { speakerTurns, refinementWindows } = require('./refinement-speakers.cjs');
const { cleanText } = require('./subtitles.cjs');
const { preservesEntities } = require('./speech-quantities.cjs');

const shortSpeechMs = 2500;
const neighborGapMs = 2000;
const contextMs = 800;
const lookbackMs = 400;
const vadFrameMs = 32;

function vadModelId(meeting) {
  return meeting.vad_model_id || 'silero-vad';
}

// 引擎使用原始热词。识别、复核和字幕清理共用一份按术语边界编译的匹配规则。
function termPattern(hotwords) {
  const terms = hotwords
    .map((word) => word.normalize('NFKC'))
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);
  return terms.length ? new RegExp(terms.map(glossaryTermPattern).join('|'), 'giu') : null;
}

// 语言提示并不限制解码词表。只在整段主要使用另一套文字时复核。
// 汉字为中日韩共用，拉丁字母可用于型号、英文术语或整段代码。
function fixedLanguage(kind, language, terms) {
  let prompt = language;
  let expected;
  try {
    // Qwen3 的语言前缀使用英文全名，三端引擎各自内置的代码别名只覆盖部分语种。
    if (kind === 'qwen3')
      prompt =
        new Intl.DisplayNames('en', { type: 'language', languageDisplay: 'standard' }).of(
          language,
        ) || language;
    const script = new Intl.Locale(language).maximize().script;
    expected =
      {
        Hans: /\p{Script=Han}/u,
        Hant: /\p{Script=Han}/u,
        Jpan: /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u,
        Kore: /[\p{Script=Han}\p{Script=Hangul}]/u,
      }[script] || new RegExp('\\p{Script=' + script + '}', 'u');
  } catch {
    // ICU 不认识该语言或运行时缺少对应的 Unicode 属性时，仍沿用原先的引擎提示。
    return { prompt };
  }
  const foreign = (letter) =>
    /\p{L}/u.test(letter) &&
    !/[\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}]/u.test(letter) &&
    !expected.test(letter);
  function evidence(text) {
    // 外文人名只能解释它自己，不能让同段其余的错语种内容绕过复核。
    const content = terms
      ? (text || '')
          .normalize('NFKC')
          .replace(terms, (word) => ([...word].some(foreign) ? '' : word))
      : text || '';
    let matching = 0;
    let other = 0;
    for (const letter of content) {
      if (expected.test(letter)) matching++;
      else if (foreign(letter)) other++;
    }
    if (matching >= 2 && !other) return 'match';
    if (other >= 3 && other >= matching) return 'mismatch';
    return 'uncertain';
  }
  return {
    prompt,
    review: (text) => evidence(text) === 'mismatch',
    accept: (first, retry, durationMs) =>
      evidence(retry) === 'match' && preservesSpeech(first, retry, durationMs, terms),
  };
}

// 不能仅凭文字系统相符就接受严重缩短的候选。时长只算目标原声，不算两侧上下文。
function preservesSpeech(first, retry, durationMs, terms) {
  if (durationMs >= shortSpeechMs) {
    const length = (text) => text.match(/[\p{L}\p{N}]/gu)?.length || 0;
    const remaining = length(retry);
    if (remaining * 1000 < durationMs || remaining * 3 < length(first)) return false;
  }
  // 热词、数字、型号与缩写只用于选择整段结果，不能从旧稿拼回重识别的句子。
  const source = first.normalize('NFKC');
  const candidate = retry.normalize('NFKC');
  if (terms) {
    const mentions = (text) => (text.match(terms) || []).map((word) => word.toLowerCase());
    const recognized = new Set(mentions(candidate));
    if (mentions(source).some((word) => !recognized.has(word))) return false;
  }
  return preservesEntities(source, candidate);
}

// 先确定语言与 VAD 参数。精修会在说话人分析完成后才加载 ASR，届时再按模型上限划窗。
function createRecognitionPlan(worker, meeting) {
  const { models, settings } = worker;
  const { language, refined_model_id: id } = meeting;
  const model = models.get(id);
  const vadId = vadModelId(meeting);
  const vad = models.get(vadId);
  const params = {
    path: path.join(models.path(vadId), vad.files[0]),
    ...(settings.vad[language] || settings.vad.default),
  };
  const mode =
    language === 'auto'
      ? {
          speaker: { minimumMs: shortSpeechMs, absorbGapMs: 1000 },
          liveGapMs: neighborGapMs,
          shortSpeechMs: 0,
          policy: () => ({ prompt: language }),
        }
      : {
          speaker: { minimumMs: 1000, absorbGapMs: 200 },
          liveGapMs: 0,
          shortSpeechMs,
          policy: (terms) => fixedLanguage(model.kind, language, terms),
        };
  const timing = {
    ...mode.speaker,
    mergeGapMs: 600,
    maximumOverlapMs: 1000,
    preservePauses: Boolean(mode.shortSpeechMs),
  };
  const config = settings.live_asr;
  const recovery = config.quiet_speech_recovery
    ? {
        minimumMs: config.quiet_speech_min_seconds * 1000,
        maximumMs: config.quiet_speech_max_seconds * 1000,
        levelRatio: config.quiet_speech_level_ratio,
      }
    : null;

  function live(modelSeconds) {
    const maximumSeconds = Math.min(
      modelSeconds,
      config.max_speech_seconds || 22,
      params.max_speech_duration,
    );
    // 实时段在回看上文前留出一个 VAD 检测帧，避免硬切时超过模型限制。
    const capSeconds = Math.max(0.1, maximumSeconds - lookbackMs / 1000 - vadFrameMs / 1000);
    return {
      params: { ...params, min_silence_duration: 0.1, max_speech_duration: capSeconds },
      maximumMs: maximumSeconds * 1000,
      mergeGapMs: Math.max(Math.round(params.min_silence_duration * 1000), mode.liveGapMs),
      tailHoldMs: Math.max(6, maximumSeconds + 2) * 1000,
      lookbackSamples: lookbackMs * samplesPerMs,
      historySamples: Math.round((capSeconds + 2.5) * sampleRate) + lookbackMs * samplesPerMs,
      frameBytes: vadFrameMs * bytesPerMs,
      longSpeechMs: 8000,
      previewMinMs: 2000,
      previewMaxMs: 3000,
      recovery,
      window: (segment) => ({
        startMs: segment.start_ms,
        speechStartMs: Math.max(
          segment.start_ms,
          segment.voiceSpans?.[0]?.start ?? segment.start_ms,
        ),
      }),
    };
  }

  function refinement(modelSeconds) {
    const preferredMs = settings.asr.refined_window_seconds * 1000;
    const maximumMs = Math.min(preferredMs, modelSeconds * 1000 - 2 * contextMs);
    if (maximumMs <= 0) throw new Error('Recognition model window is too short');
    const window = {
      maximumMs,
      contextMs,
      mergeGapMs: neighborGapMs,
      shortSpeechMs: mode.shortSpeechMs,
    };
    return {
      windows: (turns, durationMs) => refinementWindows(turns, durationMs, window),
      paragraphMs: preferredMs * 2,
    };
  }

  async function load(recognizer, { threads = 2, control } = {}) {
    const hotwords = worker.store.asrTermOptions(meeting).hotwords || [];
    const terms = termPattern(hotwords);
    const policy = mode.policy(terms);
    const info = await recognizer.request(
      'asr.load',
      {
        path: models.path(id),
        kind: model.kind,
        ...(model.runtime === 'mlx-audio' && models.recognitionDevice()),
        files: model.files,
        language: policy.prompt,
        hotwords,
        threads,
      },
      { signal: control?.signal },
    );
    const maximumSeconds = info.max_speech_seconds || 20;
    const decoder = speechDecoder(recognizer, policy, maximumSeconds * 1000, control, () =>
      worker.emit('worker.warning', {
        meeting_id: meeting.id,
        code: 'error.asr.language_mismatch',
        message: '部分片段可能与会议语言不符，已保留识别原文，请回听核对。',
      }),
    );
    return { maximumSeconds, ...decoder, cleanText: (text) => cleanText(text, terms) };
  }

  return {
    runtime: model.runtime,
    vad: { runtime: vad.runtime, params },
    speakers: (turns, read) =>
      speakerTurns(turns, timing, read, vad.runtime === 'mlx-audio' ? null : recovery),
    live,
    refinement,
    load,
  };
}

// 预览只运行一次。正式解码只允许在同一引擎中复核一次，并将选定的整段词时标还原到会议时间轴。
function speechDecoder(recognizer, policy, maximumMs, control, warn) {
  const signal = control?.signal;
  const request = (pcm, onDraft) =>
    recognizer.request(
      'asr.decode',
      { pcm, sample_rate: sampleRate },
      {
        signal,
        onEvent: onDraft && ((message) => onDraft(message.text || message.payload?.text)),
      },
    );

  async function review(pcm, window, first) {
    await control?.wait();
    const isolated = isolatedSpeech(pcm, window, maximumMs);
    if (!isolated) return null;
    let retry;
    try {
      retry = await request(isolated.pcm);
    } catch (error) {
      // 仅本次复核被拒绝时保留可用首稿，不能掩盖用户取消或引擎故障。
      signal?.throwIfAborted();
      if (error instanceof EngineRequestError) return null;
      throw error;
    }
    if (!retry || !policy.accept(first.text, retry.text, isolated.durationMs)) return null;
    return { result: retry, timestamp: isolated.timestamp };
  }

  let warned = false;
  async function decode(pcm, window, onDraft) {
    const first = await request(pcm, onDraft);
    let candidate;
    if (policy.review?.(first.text)) {
      candidate = await review(pcm, window, first);
      // 可能是真实的外语引用。保留完整首稿，避免吞掉发言或擅自翻译。
      if (!candidate && !warned) {
        warned = true;
        warn();
      }
    }
    const result = candidate?.result || first;
    const timestamp = candidate?.timestamp || ((ms) => window.startMs + ms);
    const words = (result.words || []).map((word) => ({
      ...word,
      start_ms: timestamp(word.start_ms),
      end_ms: timestamp(word.end_ms),
    }));
    // 仅剔除复核静音垫内的词，首稿不裁边。
    return {
      ...result,
      // 复核通过后，两侧原来的上下文已经不在这次解码中，不能据此删除邻段文字。
      audioWindow: candidate
        ? { ...window, startMs: window.speechStartMs, endMs: window.speechEndMs }
        : window,
      words: candidate ? words.filter((word) => word.end_ms > word.start_ms) : words,
    };
  }
  return { preview: request, decode };
}

module.exports = { createRecognitionPlan, vadModelId };
