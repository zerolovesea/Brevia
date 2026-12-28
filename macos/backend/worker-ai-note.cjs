const { randomUUID } = require('node:crypto');
const { isDeepSeekV4 } = require('./llm-client.cjs');
const { type_aliases: types } = require('./ai-note-rules.json');
const { notePrompt } = require('./prompts.cjs');
const { snapshot, claimRecord, annotateDates, clock } = require('./meeting-evidence.cjs');

const noteTimeoutSeconds = 40;
const normalize = (text = '') => text.normalize('NFC').trim().replace(/\s+/g, ' ');

function parseSuggestions(raw) {
  const text = String(raw || '');
  let data;
  try {
    data = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
  } catch {
    return [];
  }
  if (!Array.isArray(data?.suggestions)) return [];
  return data.suggestions.flatMap((item) => {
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
    session.segments.push(segment);
    session.segments = session.segments.slice(-200);
    session.pendingChars += segment.text.length;
    session.version++;
    void analyze(session);
  };
  worker.shutdownAiNote = () => {
    for (const session of sessions.values()) cancel(session);
    sessions.clear();
  };

  async function analyze(session) {
    if (session.stopped || session.running || session.typing || session.version <= session.analyzed)
      return;
    if (session.proactivity === 'quiet') {
      if (!session.requested) return;
    } else if (
      Date.now() - session.lastRun < (session.interval ?? 60) * 1000 &&
      session.pendingChars < 240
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
    let remaining = 1400;
    const window = [];
    for (const row of session.segments.toReversed()) {
      const label = `[${clock(row.start_ms)}] `;
      if (remaining <= label.length) break;
      const line = label + annotateDates(row.text, session.meetingDate);
      if (window.length && line.length > remaining) break;
      window.push([row, line.slice(0, remaining)]);
      remaining -= Math.min(line.length, remaining) + 1;
    }
    window.reverse();
    const prompt = `${notePrompt(session.language, session.scenario)}\n\n<previous_suggestions>\n${
      session.claims
        .slice(-6)
        .map((claim) => '- ' + claim.text)
        .join('\n')
        .slice(-1200) || '(empty)'
    }\n</previous_suggestions>\n\n<recent_transcript>\n${window.map(([, line]) => line).join('\n') || '(empty)'}\n</recent_transcript>\n\n<user_note>\n${session.paragraph.slice(0, 80) || '(empty)'}\n</user_note>`;
    worker.emit('ai-note.analyzing', { meeting_id: session.id, active: true });
    try {
      const raw = await worker.llmComplete(
        {
          ...session.connection,
          max_tokens: 2048,
          require_complete: true,
          timeout: noteTimeoutSeconds,
          temperature: 0.2,
          ...(isDeepSeekV4(session.connection.model) ? { disable_thinking: true } : {}),
        },
        prompt +
          session.background +
          (['built-in', 'builtin'].includes(session.connection.provider?.toLowerCase())
            ? '\n/no_think'
            : ''),
        { signal },
      );
      signal.throwIfAborted();
      if (
        session.stopped ||
        session.generation !== generation ||
        sessions.get(session.id) !== session
      )
        return;
      const byTime = new Map();
      for (const [row] of window) {
        const stamp = clock(row.start_ms);
        // 多人同时说话可能共用秒级时间戳，不能猜测来源。
        byTime.set(stamp, byTime.has(stamp) ? null : row);
      }
      for (const item of parseSuggestions(raw)) {
        const requested = new Set(Array.isArray(item.evidence) ? item.evidence : [item.evidence]);
        item.evidence = [...byTime.keys()].filter(
          (stamp) => requested.has(stamp) && byTime.get(stamp),
        );
        item.sources = item.evidence
          .map((stamp) => byTime.get(stamp))
          .filter((row) => row.segment_id && row.text?.trim())
          .map((row) => snapshot(row));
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
          // 保留能核对的原话，但只要有一条时间戳缺失或不唯一，就需要手动确认。
          evidence_complete: requested.size > 0 && item.sources.length === requested.size,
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
      else if (!signal.aborted)
        worker.emit('worker.warning', { meeting_id: session.id, message: error.message });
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
      const meeting = worker.store.getMeeting(payload.meeting_id, { compact: true });
      const previous = sessions.get(meeting.id);
      if (previous) cancel(previous);
      const session = {
        id: meeting.id,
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
