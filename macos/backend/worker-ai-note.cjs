const { randomUUID } = require('node:crypto');
const { isDeepSeekV4, modelFailure } = require('./llm-client.cjs');
const { type_aliases: types } = require('./ai-note-rules.json');
const { notePrompt } = require('./prompts.cjs');
const { contextSize, fitTerms, generationBudget, sourceGuard } = require('./ai-context.cjs');
const { estimatedTokens } = require('./summary-facts.cjs');
const { supportedNote } = require('./statement-evidence.cjs');
const { supportingSources } = require('./meeting-document.cjs');
const { unqualified } = require('./meeting-assertions.cjs');
const { snapshot, claimRecord, annotateDates, clock } = require('./meeting-evidence.cjs');

const noteTimeoutSeconds = 40;
const normalize = (text = '') => text.normalize('NFC').trim().replace(/\s+/g, ' ');

function parseSuggestions(raw, strict = false) {
  const invalid = () => {
    if (strict) throw new SyntaxError('Invalid AI note response');
    return [];
  };
  const text = String(raw || '');
  let data;
  try {
    data = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
  } catch {
    return invalid();
  }
  if (!Array.isArray(data?.suggestions)) return invalid();
  const suggestions = data.suggestions.flatMap((item) => {
    const type = String(item?.type || '')
      .trim()
      .toLowerCase();
    const text = typeof item?.text === 'string' && item.text.trim().replace(/\r\n?/g, '\n');
    if (!text || !Object.hasOwn(types, type)) return [];
    return [
      {
        type: types[type],
        text,
        importance: item.importance === 'high' ? 'high' : 'medium',
        evidence: item.evidence,
      },
    ];
  });
  return data.suggestions.length && !suggestions.length ? invalid() : suggestions;
}

// 先给最近的完整发言和模型输出留空间，再考虑术语、背景及防重复上下文。
// 保留发言的原始快照供用户回听，超长单段只读末尾时禁止自动采纳。
function noteInput(session, worker, context) {
  const local = session.connection.provider?.toLowerCase() === 'built-in';
  const instructions = notePrompt(session.language, session.scenario);
  const rows = [];
  let background = '',
    terms = '';
  const previous = [];
  const render = () =>
    instructions +
    '\n\n<previous_suggestions>\n' +
    JSON.stringify(previous) +
    '\n</previous_suggestions>' +
    '\n\n<recent_transcript>\n' +
    rows.map((entry) => entry.line).join('\n') +
    '\n</recent_transcript>\n\n<user_note>\n' +
    JSON.stringify(session.paragraph) +
    '\n</user_note>' +
    background +
    terms +
    (local ? '\n/no_think' : '');
  const spare = generationBudget(context, render(), context);
  if (spare < 160) throw new Error('AI note instructions exceed model context');
  const output = Math.min(2048, Math.max(128, Math.floor(spare / 2)));
  let remaining = Math.min(2400, spare - output - 1);
  const speakers = new Map();
  for (const { id, row } of session.segments.toReversed()) {
    if (!speakers.has(row.speaker)) speakers.set(row.speaker, 'P' + (speakers.size + 1));
    const encode = (text) =>
      JSON.stringify([id, clock(row.start_ms), speakers.get(row.speaker), text]);
    let speech = row.text;
    let annotated = annotateDates(speech, session.meetingDate);
    let line = encode(annotated);
    const partial = estimatedTokens(line) + 1 > remaining;
    if (partial) {
      if (rows.length) break;
      const chars = Array.from(row.text);
      let low = 0,
        high = Math.min(chars.length, remaining * 2);
      while (low < high) {
        const mid = Math.ceil((low + high) / 2);
        const tail = annotateDates(chars.slice(-mid).join(''), session.meetingDate);
        if (estimatedTokens(encode('…' + tail)) + 1 <= remaining) low = mid;
        else high = mid - 1;
      }
      if (!low) throw new Error('AI note source exceeds model context');
      speech = chars.slice(-low).join('');
      annotated = annotateDates(speech, session.meetingDate);
      line = encode('…' + annotated);
    }
    rows.unshift({ id, row, line, speech, annotated, partial });
    remaining -= estimatedTokens(line) + 1;
    if (partial || remaining < 16) break;
  }
  const room = () => generationBudget(context, render(), context) - output;
  if (local && rows.length && worker.store.glossaryContext) {
    const speech = rows.map((entry) => entry.speech).join('\n');
    const known = worker.store.glossaryContext(session.meeting, speech);
    terms = fitTerms(known, Math.max(0, Math.min(640, room()))).text;
  }
  if (session.background && estimatedTokens(session.background) <= room())
    background = session.background;
  for (const claim of session.claims.slice(-6).reverse()) {
    previous.unshift(claim.text);
    if (estimatedTokens(JSON.stringify(previous)) > 640 || room() < 0) {
      previous.shift();
      break;
    }
  }
  const prompt = render();
  const maxTokens = generationBudget(context, prompt, 2048);
  if (maxTokens < 128) throw new Error('AI note source exceeds model context');
  return { prompt, rows, maxTokens };
}

// 兼容服务的实际窗口可能小于配置。仅超窗时缩小一次，共用原始发言范围和截止时间。
async function requestNote(worker, session, signal) {
  const input = { ...session, segments: session.segments.slice() };
  const guard = sourceGuard(
    worker.store,
    input.meeting,
    () => !input.background || input.background === worker.store.meetingBackground?.(input.id),
  );
  const run = async (context) => {
    const { prompt, rows, maxTokens } = noteInput(input, worker, context);
    const raw = await worker.llmComplete(
      {
        ...input.connection,
        context_size: context,
        max_tokens: maxTokens,
        require_complete: true,
        timeout: noteTimeoutSeconds,
        temperature: 0.2,
        disable_thinking: isDeepSeekV4(input.connection.model),
      },
      prompt,
      { signal, jsonMode: true, guard },
    );
    guard();
    return { raw, rows };
  };
  const context = contextSize(input.connection, worker.models);
  try {
    return await run(context);
  } catch (error) {
    signal.throwIfAborted();
    if (modelFailure(error) !== 'context' || context <= 1024) throw error;
    return run(Math.max(1024, Math.min(4096, Math.floor(context / 2))));
  }
}

// 老模型仍可能返回时间戳，仅唯一匹配时接受。公开事件与持久化继续使用时间及原段。
function noteEvidence(rows, session) {
  const lookup = new Map();
  for (const entry of rows) {
    lookup.set(entry.id, entry);
    const time = clock(entry.row.start_ms);
    lookup.set(time, lookup.has(time) ? null : entry);
  }
  function supported(item, selected) {
    if (selected.some((entry) => entry.partial)) return false;
    // 用户模板允许列表或标题，核对内容时与编辑器一样去掉行首标记。
    const text = item.text
      .replace(/^(?:#{1,6}|[-*+]|\d+[.)])[ \t]+/gm, '')
      .replace(/\*\*([^*\n]+)\*\*/g, '$1');
    const ids = selected.map((_, index) => index + 1);
    const segments = selected.map((entry) => ({ text: entry.annotated }));
    if (supportingSources(text, ids, segments, session.language).length !== selected.length)
      return false;
    const row = { kind: item.type === 'question' ? 'open' : item.type, text };
    const quotes = selected.map((entry) => entry.row.text);
    if (unqualified(row, quotes)) return false;
    // 概括可以改写。自动写入承诺则要求原话可核对，避免把另一人的姓名或职责移过来。
    if (!supportedNote(text, quotes, item.type === 'action' || item.type === 'decision'))
      return false;
    // 模型未引用的后续发言（包括推理期间到达的更正）只能否决，不能用来补足依据。
    const last = session.segments.findIndex((entry) => entry.id === selected.at(-1).id);
    if (last < 0) return false;
    const later = session.segments.slice(last + 1).map((entry) => entry.row.text);
    return !later.length || !unqualified(row, [...quotes, ...later]);
  }
  return (item) => {
    const keys = new Set(Array.isArray(item.evidence) ? item.evidence : [item.evidence]);
    const requested = new Set([...keys].map((id) => lookup.get(id)));
    const selected = rows.filter(
      (entry) => requested.has(entry) && entry.row.segment_id && entry.row.text?.trim(),
    );
    const sources = selected.map(({ row }) => snapshot(row));
    const complete = keys.size > 0 && selected.length === keys.size && supported(item, selected);
    return { sources, evidence: [...new Set(sources.map((row) => clock(row.start_ms)))], complete };
  };
}

function createAiNoteHandlers(worker) {
  const sessions = new Map();
  function cancel(session) {
    session.stopped = true;
    session.generation++;
    session.controller?.abort();
    clearInterval(session.timer);
    worker.emit('ai-note.analyzing', { meeting_id: session.id, active: false });
  }
  worker.aiNoteOnSegment = (event) => {
    const session = sessions.get(event.meeting_id);
    if (!session) return;
    const segment = snapshot({
      ...event,
      text: String(event.text || ''),
      start_ms: Number(event.start_ms || 0),
    });
    session.version++;
    session.segments.push({ id: 'S' + session.version, row: segment });
    session.segments = session.segments.slice(-200);
    session.pendingChars += segment.text.length;
    void analyze(session);
  };
  worker.shutdownAiNote = () => {
    for (const session of sessions.values()) cancel(session);
    sessions.clear();
  };

  async function analyze(session) {
    if (session.stopped || session.running || session.typing || session.version <= session.analyzed)
      return;
    if (
      !session.requested &&
      (session.proactivity === 'quiet' ||
        (Date.now() - session.lastRun < (session.interval ?? 60) * 1000 &&
          session.pendingChars < 240))
    )
      return;
    session.running = true;
    session.requested = false;
    session.controller = new AbortController();
    const signal = AbortSignal.any([
      session.controller.signal,
      AbortSignal.timeout(noteTimeoutSeconds * 1000),
    ]);
    const { generation, version, pendingChars } = session;
    worker.emit('ai-note.analyzing', { meeting_id: session.id, active: true });
    try {
      const { raw, rows } = await requestNote(worker, session, signal);
      signal.throwIfAborted();
      if (
        session.stopped ||
        session.generation !== generation ||
        sessions.get(session.id) !== session
      )
        return;
      const resolveEvidence = noteEvidence(rows, session);
      for (const item of parseSuggestions(raw, true)) {
        const { sources, evidence, complete } = resolveEvidence(item);
        item.evidence = evidence;
        item.sources = sources;
        const norm = normalize(item.text);
        const prior = session.claims.find(
          (claim) => claim.type === item.type && claim.norm === norm,
        );
        if (prior) {
          prior.evidence = [...new Set([...prior.evidence, ...item.evidence])];
          const known = new Set(prior.sources.map((source) => source.segment_id));
          prior.sources.push(...item.sources.filter((source) => !known.has(source.segment_id)));
          worker.store.recordAiClaim(
            session.id,
            claimRecord(prior.text, prior.type, prior.sources, '', prior.id),
          );
          worker.emit('ai-note.evidence', {
            meeting_id: session.id,
            id: prior.id,
            evidence: prior.evidence,
            sources: prior.sources,
          });
          continue;
        }
        if (session.dismissed.has(norm)) continue;
        item.id = randomUUID();
        item.norm = norm;
        session.claims.push(item);
        session.claims = session.claims.slice(-24);
        worker.store.recordAiClaim(
          session.id,
          claimRecord(item.text, item.type, item.sources, '', item.id),
        );
        worker.emit('ai-note.suggestion', {
          meeting_id: session.id,
          id: item.id,
          type: item.type,
          text: item.text,
          importance: item.importance,
          evidence: item.evidence,
          sources: item.sources,
          evidence_complete: complete,
          source_tracked: true,
        });
      }
    } catch (error) {
      // 辅助笔记失败不影响正在录制的原音和字幕。
      if ((signal.reason ?? error)?.name === 'TimeoutError')
        worker.emit('worker.warning', {
          meeting_id: session.id,
          code: 'ai_note_timeout',
          message: 'AI note request timed out after ' + noteTimeoutSeconds + 's',
        });
      else if (!signal.aborted && error.name !== 'TaskCancelled')
        worker.emit('worker.warning', {
          meeting_id: session.id,
          code:
            modelFailure(error) === 'context' ? 'error.ai_note.context' : 'error.ai_note.failed',
          message: error.message,
        });
    } finally {
      if (sessions.get(session.id) === session)
        worker.emit('ai-note.analyzing', { meeting_id: session.id, active: false });
      session.running = false;
      if (session.generation === generation && !session.stopped) {
        session.analyzed = Math.max(session.analyzed, version);
        session.pendingChars = Math.max(0, session.pendingChars - pendingChars);
      }
      session.lastRun = Date.now();
    }
  }

  return {
    'ai-note.start': (payload) => {
      const meeting = worker.store.getMeeting(payload.meeting_id, true);
      const previous = sessions.get(meeting.id);
      if (previous) cancel(previous);
      const session = {
        id: meeting.id,
        meeting: { id: meeting.id, workspace_id: meeting.workspace_id },
        meetingDate: meeting.meeting_date,
        background: worker.store.meetingBackground?.(meeting.id) || '',
        connection: payload,
        language: payload.language || 'zh',
        proactivity: payload.proactivity || 'assist',
        scenario: payload.scenario,
        segments: [],
        claims: [],
        dismissed: new Set(),
        typing: false,
        paragraph: '',
        stopped: false,
        running: false,
        generation: 0,
        version: 0,
        analyzed: 0,
        pendingChars: 0,
        lastRun: Date.now(),
      };
      sessions.set(meeting.id, session);
      session.timer = setInterval(() => void analyze(session), 1000);
      session.timer.unref();
      return { started: true };
    },
    'ai-note.stop': ({ meeting_id: id }) => {
      const session = sessions.get(id);
      if (!session) return { stopped: false };
      cancel(session);
      sessions.delete(id);
      return { stopped: true };
    },
    'ai-note.template': ({ meeting_id, scenario }) => {
      const session = sessions.get(meeting_id);
      if (!session) return { ok: false };
      if (session.scenario !== scenario) {
        session.generation++;
        session.controller?.abort();
        session.scenario = scenario;
        session.claims.length = 0;
        session.dismissed.clear();
      }
      return { ok: true };
    },
    'ai-note.typing': (payload) => {
      const session = sessions.get(payload.meeting_id);
      if (!session) return { ok: false };
      session.typing = Boolean(payload.typing);
      if (payload.notes != null) session.paragraph = String(payload.notes).slice(-80);
      if (session.typing) {
        session.generation++;
        session.controller?.abort();
      }
      return { ok: true };
    },
    'ai-note.request': (payload) => {
      const session = sessions.get(payload.meeting_id);
      if (!session) return { ok: false };
      if (payload.notes != null) session.paragraph = String(payload.notes).slice(-80);
      session.requested = true;
      session.version++;
      void analyze(session);
      return { ok: true };
    },
    'ai-note.dismiss': (payload) => {
      const session = sessions.get(payload.meeting_id);
      if (!session) return { ok: false };
      session.dismissed.add(normalize(payload.text));
      return { ok: true };
    },
    'ai-note.reconfigure': (payload) => {
      const session = sessions.get(payload.meeting_id);
      if (!session) return { ok: false };
      const interval =
        payload.min_interval_seconds == null
          ? null
          : Math.max(1, Number(payload.min_interval_seconds));
      if (interval != null && !Number.isFinite(interval))
        throw new Error('Invalid analysis interval');
      session.interval = interval;
      return { ok: true, min_interval_seconds: interval };
    },
  };
}

module.exports = { createAiNoteHandlers, parseSuggestions };
