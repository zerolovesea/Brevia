const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { test } = require('node:test');
const { Worker } = require('./worker.cjs');
const { wavInfo } = require('./audio-io.cjs');
const { Configuration } = require('./config.cjs');
const { EngineClient, EngineRequestError } = require('./engine.cjs');
const { createRecognitionPlan } = require('./speech-recognition.cjs');
const { TaskControl } = require('./tasks.cjs');
class FakeEngine {
  constructor(calls) {
    this.calls = calls;
    this.parts = [];
    this.closed = false;
  }
  async request(type, payload, options = {}) {
    this.calls.push([type, payload]);
    options.signal?.throwIfAborted();
    if (type === 'asr.load') return { max_speech_seconds: 20 };
    if (type === 'asr.decode')
      return {
        text: '今天确认发布计划。',
        words: [{ text: '今天确认发布计划', start_ms: 0, end_ms: 500 }],
      };
    if (type === 'vad.load' || type === 'vad.reset') {
      this.parts = [];
      return {};
    }
    if (type === 'vad.feed') {
      this.parts.push(Buffer.from(payload.pcm, 'base64'));
      return payload.with_state
        ? { segments: [], speech_detected: false, current_segment_start: -1 }
        : [];
    }
    if (type === 'vad.flush') {
      const pcm = Buffer.concat(this.parts);
      this.parts = [];
      const segments = pcm.length
        ? [{ start_ms: 0, end_ms: pcm.length / 32, pcm: pcm.toString('base64') }]
        : [];
      return payload.with_state
        ? { segments, speech_detected: false, current_segment_start: -1 }
        : segments;
    }
    if (type === 'speaker.embed') return { embedding: [1, 0] };
    if (type === 'speaker.diarize')
      return {
        segments: [
          { start_ms: 0, end_ms: Buffer.from(payload.pcm, 'base64').length / 32, speaker: 'spk-1' },
        ],
      };
    throw new Error('Unexpected inference command: ' + type);
  }
  close() {
    this.closed = true;
  }
}
async function setup(t, options = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'brevia-worker-test-')),
    events = [],
    calls = [],
    engines = [],
    w = new Worker(root, {
      output: (v) => events.push(v),
      engineFactory: () => {
        const engine = options.engineFactory?.(calls) || new FakeEngine(calls);
        engines.push(engine);
        return engine;
      },
    });
  await w.initialization;
  w.models.missing = () => [];
  w.models.isReady = () => true;
  w.models.path = () => '/models';
  t.after(async () => {
    await w.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  return { w, root, events, calls, engines };
}
const start = (w, id = 'session') =>
  w.handlers['meeting.start']({
    meeting_id: id,
    title: '会议',
    language: 'zh',
    refined_model_id: 'funasr-nano-int8',
    require_models: true,
    audio_tracks: ['mic'],
  });
function audio(w, id, pcm, startMs = 0) {
  return w.handlers['meeting.audio']({
    meeting_id: id,
    track: 'mic',
    pcm: pcm.toString('base64'),
    sample_rate: 16000,
    start_ms: startMs,
  });
}
test('Recording preserves original PCM and sends compatible settled transcript events', async (t) => {
  const { w, events, calls } = await setup(t);
  const pcm = Buffer.alloc(32000);
  for (let i = 0; i < 16000; i++) pcm.writeInt16LE(Math.round(Math.sin(i * 0.1) * 5000), i * 2);
  const meeting = await start(w);
  await audio(w, meeting.id, pcm);
  await w.handlers['meeting.pause']({ meeting_id: meeting.id, paused: true });
  await audio(w, meeting.id, pcm, 1000);
  const saved = await w.handlers['meeting.stop']({ meeting_id: meeting.id, duration_ms: 62000 });
  assert.equal(saved.status, 'ready');
  assert.equal(saved.duration_ms, 2000, 'saved PCM duration excludes time spent paused');
  assert.equal(w.active, null);
  const file = w.store.audioFiles(meeting.id).playback.mic,
    info = wavInfo(file);
  assert.deepEqual(fs.readFileSync(file).subarray(info.offset), Buffer.concat([pcm, pcm]));
  assert.ok(w.store.getMeeting(meeting.id, true).segments.length);
  assert.ok(events.some((e) => e.type === 'transcript.settled'));
  assert.ok(events.every((e) => e.schema_version === 1));
  assert.equal(events.filter((e) => e.type === 'worker.warning').length, 0);
  assert.equal(calls.filter(([type]) => type === 'vad.load').length, 2);
  assert.ok(calls.find(([type]) => type === 'asr.load')[1].files.length);
  const withoutAudio = await start(w, 'text-only');
  const compatible = await w.handlers['meeting.stop']({
    meeting_id: withoutAudio.id,
    duration_ms: 1250,
  });
  assert.equal(
    compatible.duration_ms,
    1250,
    'sessions without original audio retain supplied duration',
  );
});
test('Lost phone chunk responses replay safely, including partial overlap and stale manifest', async (t) => {
  const { w, root } = await setup(t);
  const mid = 'mobile';
  await w.handlers['mobile.apply']({
    action: 'start',
    meeting_id: mid,
    title: 'Phone',
    language: 'zh',
    refined_model_id: 'funasr-nano-int8',
  });
  const pcm = Buffer.alloc(32000, 4);
  const put = (startSample) =>
    w.handlers['mobile.apply']({
      action: 'chunk',
      meeting_id: mid,
      pcm: pcm.toString('base64'),
      start_sample: startSample,
    });
  assert.deepEqual(await put(0), { samples: 16000 });
  assert.deepEqual(await put(0), { samples: 16000 });
  assert.deepEqual(await put(8000), { samples: 24000 });
  w.store.closeAudioSessions();
  const manifest = w.store.readManifest(mid);
  manifest.tracks.mic.samples = 0;
  w.store.writeManifest(mid, manifest);
  assert.deepEqual(await put(8000), { samples: 24000 });
  await assert.rejects(put(40000), /Missing audio/);
  const end = await w.handlers['mobile.apply']({ action: 'end', meeting_id: mid, samples: 24000 });
  assert.equal(end.duration_ms, 1500);
  assert.equal(
    w.store.wavSamples(path.join(root, 'meetings', mid, 'audio', 'mic-00000.wav')),
    24000,
  );
});
test('Phone chunks resume a legacy meeting with a model supported on this platform', async (t) => {
  const { w, events } = await setup(t);
  const foreign = process.platform !== 'win32' ? 'qwen3-asr-0.6b-int8' : 'qwen3-asr-0.6b-mlx';
  const expected = process.platform !== 'win32' ? 'qwen3-asr-0.6b-mlx' : 'qwen3-asr-0.6b-int8';
  w.store.createMeeting({
    meeting_id: 'legacy-mobile',
    title: 'Phone',
    language: 'zh',
    refined_model_id: foreign,
  });
  assert.deepEqual(
    await w.handlers['mobile.apply']({
      action: 'chunk',
      meeting_id: 'legacy-mobile',
      start_sample: 0,
      pcm: Buffer.alloc(32000, 4).toString('base64'),
    }),
    { samples: 16000 },
  );
  assert.ok(w.session.recognition);
  assert.equal(w.store.getMeeting('legacy-mobile').refined_model_id, expected);
  const saved = await w.handlers['mobile.apply']({
    action: 'end',
    meeting_id: 'legacy-mobile',
    samples: 16000,
  });
  assert.equal(saved.duration_ms, 1000);
  assert.equal(events.filter((event) => event.payload?.code === 'asr_unavailable').length, 0);
});
test('中断后缺少识别模型仍能继续写入原音，保留中断前的录音', async (t) => {
  const { w, events } = await setup(t);
  const { id } = w.store.createMeeting({
    title: '恢复',
    language: 'zh',
    refined_model_id: 'funasr-nano-int8',
  });
  w.store.appendAudio(id, 'mic', Buffer.alloc(16000, 1));
  w.store.closeAudioSessions();
  w.loadRecognition = async () => {
    throw new Error('missing model');
  };
  await w.handlers['meeting.resume']({ meeting_id: id });
  await audio(w, id, Buffer.alloc(16000, 2), 500);
  const saved = await w.handlers['meeting.stop']({ meeting_id: id });
  assert.equal(saved.duration_ms, 1000);
  assert.ok(events.some((event) => event.payload?.code === 'asr_unavailable'));
  const data = fs.readFileSync(w.store.audioFiles(id).mic[0]).subarray(44);
  assert.deepEqual(data, Buffer.concat([Buffer.alloc(16000, 1), Buffer.alloc(16000, 2)]));
});

test('Desktop resume and refinement preserve the model family across platforms', async (t) => {
  const { w } = await setup(t);
  const foreign = process.platform !== 'win32' ? 'qwen3-asr-0.6b-int8' : 'qwen3-asr-0.6b-mlx';
  const expected = process.platform !== 'win32' ? 'qwen3-asr-0.6b-mlx' : 'qwen3-asr-0.6b-int8';
  w.store.createMeeting({
    meeting_id: 'legacy-qwen',
    title: 'Meeting',
    language: 'zh',
    refined_model_id: foreign,
  });
  const resumed = await w.handlers['meeting.resume']({ meeting_id: 'legacy-qwen' });
  assert.equal(resumed.refined_model_id, expected);
  await audio(w, resumed.id, Buffer.alloc(32000, 4));
  await w.handlers['meeting.stop']({ meeting_id: resumed.id, duration_ms: 1000 });
  await w.handlers['meeting.refine']({ meeting_id: resumed.id, refined_model_id: foreign });
  assert.equal(w.store.getMeeting(resumed.id).refined_model_id, expected);
});
test('Phone note proposals use optimistic updates and preserve pending conflicts', async (t) => {
  const { w } = await setup(t);
  await start(w);
  const put = (id, notes) =>
    w.handlers['mobile.proposal.put']({
      id,
      notes,
      meeting_id: 'session',
      device_id: 'phone',
      base_revision: 1,
    });
  assert.deepEqual(put('one', '手机笔记'), { id: 'one', state: 'pending' });
  assert.deepEqual(put('two', '新笔记'), { conflict: true });
  assert.deepEqual(
    w.handlers['mobile.proposal.resolve']({
      meeting_id: 'session',
      id: 'one',
      accept: true,
      expected_notes: 'old',
    }),
    { conflict: true },
  );
  const result = w.handlers['mobile.proposal.resolve']({
    meeting_id: 'session',
    id: 'one',
    accept: true,
    expected_notes: '',
  });
  assert.equal(result.state, 'accepted');
  assert.equal(w.store.getMeeting('session').notes, '手机笔记');
  assert.deepEqual(put('two', '新笔记'), { id: 'two', state: 'pending' });
});
test('Single sentence assignment and meeting-only merges retain identity across transcript versions', async (t) => {
  const { w } = await setup(t);
  const store = w.store;
  const mid = 'merge-test';
  store.createMeeting({
    meeting_id: mid,
    title: 'Meeting',
    language: 'en',
    refined_model_id: 'test',
  });
  const profile = store.ensureSpeakerProfile('Ada');
  store.renameSpeaker(mid, 'target', 'Ada', true, profile.id);
  for (const version of ['live', 'postprocess']) {
    ['spk-1', 'spk-1', 'spk-2', 'target'].forEach((speaker, index) =>
      store.saveSegment({
        meeting_id: mid,
        segment_id: 's' + index,
        start_ms: index * 1000,
        end_ms: (index + 1) * 1000,
        text: 'Line ' + index,
        version,
        speaker,
        word_timestamps: [
          { text: 'Word', speaker, overlap_speakers: ['spk-1', 'target'], overlap: true },
        ],
      }),
    );
    store.replaceSpeakerTurns(
      mid,
      ['spk-1', 'target'].map((speaker) => ({ start_ms: 0, end_ms: 1000, speaker })),
      version,
    );
  }
  const change = await w.handlers['segment.speaker']({
    meeting_id: mid,
    segment_id: 's0',
    name: 'spk-2',
    target_speaker_id: 'spk-2',
  });
  assert.deepEqual(
    change.segments.map((s) => s.speaker),
    ['spk-2', 'spk-1', 'spk-2', 'target'],
  );
  assert.ok(
    !change.speakers.some((person) => person.id === 'spk-2'),
    'reassigning one sentence must not lock the other segments of an unregistered identity',
  );
  const merge = (source, name = 'Ada') =>
    w.handlers['speaker.rename']({
      meeting_id: mid,
      speaker_id: source,
      name,
      merge_target_id: 'target',
      meeting_only: true,
    });
  await assert.rejects(merge('spk-1', 'Renamed elsewhere'), { code: 'error.transcript_conflict' });
  await merge('spk-1');
  const current = await merge('spk-2');
  assert.deepEqual(current, store.getMeeting(mid, true));
  const saved = store.getMeeting(mid);
  assert.ok(
    saved.segments.every(
      (s) =>
        s.speaker === 'target' &&
        s.word_timestamps[0].speaker === 'target' &&
        !s.word_timestamps[0].overlap,
    ),
  );
  assert.deepEqual(saved.speakers, [
    { id: 'target', name: 'Ada', profile_id: profile.id, locked: 1 },
  ]);
  assert.equal(saved.speaker_turns.length, 2);
  assert.ok(saved.speaker_turns.every((turn) => turn.speaker === 'target'));
  assert.equal(store.listSpeakerProfiles().length, 1);
});
test('Refinement persists real decode output and revisions, retains manual speaker locks', async (t) => {
  const { w, events, calls } = await setup(t);
  await start(w);
  await audio(w, 'session', Buffer.alloc(64000, 8));
  await w.handlers['meeting.stop']({ meeting_id: 'session', duration_ms: 2000 });
  const live = w.store.getMeeting('session', true).segments[0];
  await w.handlers['segment.speaker']({ meeting_id: 'session', segment_id: live.id, name: '张三' });
  await w.handlers['meeting.refine']({
    meeting_id: 'session',
    refined_model_id: 'funasr-nano-int8',
  });
  const first = w.store.getMeeting('session', true);
  assert.equal(first.status, 'refined');
  assert.equal(first.segments[0].version, 'postprocess');
  assert.equal(first.segments[0].speaker_name, '张三');
  assert.ok(first.segments[0].word_timestamps.length);
  await w.handlers['meeting.refine']({
    meeting_id: 'session',
    refined_model_id: 'funasr-nano-int8',
  });
  assert.equal(w.store.getMeeting('session', true).segments[0].version, 'postprocess-1');
  assert.equal(events.filter((e) => e.type === 'refinement.ready').length, 2);
  assert.ok(calls.some(([type]) => type === 'speaker.diarize'));
});
async function refineTwoTurns(t, replies) {
  class ImportEngine extends FakeEngine {
    async request(type, p, options) {
      if (type === 'audio.decode') return fs.copyFileSync(p.source, p.destination);
      if (type === 'speaker.diarize')
        return {
          segments: [1500, 6500].map((start_ms) => ({
            start_ms,
            end_ms: start_ms + 1300,
            speaker: 'spk-1',
          })),
        };
      if (type === 'asr.decode') {
        this.calls.push([type, p]);
        return replies.shift();
      }
      return super.request(type, p, options);
    }
  }
  const { w, events, calls } = await setup(t, {
    engineFactory: (calls) => new ImportEngine(calls),
  });
  w.settings.live_asr.quiet_speech_recovery = 0;
  const meeting = await w.handlers['meeting.import']({
    path: path.join(__dirname, '../../backend/fixtures/example-zh.wav'),
    title: '导入中文',
    language: 'zh',
    num_speakers: 1,
  });
  await w.handlers['meeting.refine']({ meeting_id: meeting.id });
  assert.equal(replies.length, 0);
  return { saved: w.store.getMeeting(meeting.id), events, calls };
}
test('非重叠原声中的同人重复确认应各自落盘并保留回听位置', async (t) => {
  const { saved } = await refineTwoTurns(
    t,
    Array.from({ length: 2 }, () => ({
      text: '确认 DPI 和 SDK。',
      words: [{ text: '确认 DPI 和 SDK', start_ms: 950, end_ms: 1800 }],
    })),
  );
  assert.deepEqual(
    saved.segments.map((segment) => [
      segment.text,
      segment.start_ms,
      segment.word_timestamps[0].start_ms,
    ]),
    [
      ['确认 DPI 和 SDK。', 1500, 1650],
      ['确认 DPI 和 SDK。', 6500, 6650],
    ],
  );
});
test('中文导入跨语种时隔离原声重识别，整段采用新文本及其原始时间轴', async (t) => {
  const { saved, events, calls } = await refineTwoTurns(t, [
    { text: 'おはようございます。', words: [{ text: '旧', start_ms: 800, end_ms: 1000 }] },
    { text: '早上好。', words: [{ text: '早上好', start_ms: 250, end_ms: 890 }] },
    { text: '회의를 시작합니다.' },
    { text: '开始讨论 API。' },
  ]);
  assert.equal(saved.language, 'zh');
  assert.deepEqual(
    saved.segments.map((s) => s.text),
    ['早上好。', '开始讨论 API。'],
  );
  const words = saved.segments[0].word_timestamps;
  assert.deepEqual(
    words.map((w) => [w.text, w.start_ms, w.end_ms]),
    [['早上好', 1550, 2190]],
  );
  const loads = calls.filter(([type]) => type === 'asr.load');
  assert.deepEqual(
    loads.map(([, p]) => [p.kind, p.language]),
    [['funasr-nano', 'zh']],
  );
  const recordings = calls
    .filter(([type]) => type === 'asr.decode')
    .map(([, p]) => Buffer.from(p.pcm, 'base64'));
  assert.equal(recordings.length, 4);
  assert.deepEqual(
    recordings[0].subarray(800 * 32, -800 * 32),
    recordings[1].subarray(200 * 32, -200 * 32),
  );
  assert.ok(!events.some((e) => e.type === 'worker.warning'));
});

test('识别计划按语种和模型窗口划分实时、精修与说话人边界', async (t) => {
  const { w } = await setup(t);
  w.settings.live_asr.quiet_speech_recovery = 0;
  const refined_model_id = w.models.defaultModel('auto');
  const fixed = createRecognitionPlan(w, { language: 'zh', refined_model_id });
  const auto = createRecognitionPlan(w, { language: 'auto', refined_model_id });
  assert.equal(fixed.live(8).mergeGapMs, 700);
  assert.equal(auto.live(8).mergeGapMs, 2000);
  assert.equal(auto.live(8).params.max_speech_duration, 8 - 0.4 - 0.032);
  assert.equal(fixed.vad.params.max_speech_duration, w.settings.vad.zh.max_speech_duration);
  const turn = (start_ms, end_ms, speaker = 'a') => ({ start_ms, end_ms, speaker });
  const speakers = [turn(0, 4000), turn(4500, 6000, 'b')];
  assert.deepEqual(fixed.speakers(speakers).turns, speakers);
  assert.deepEqual(auto.speakers(speakers).turns, [turn(0, 6000)]);
  const same = [turn(1000, 3500), turn(4500, 7000)];
  assert.equal(fixed.refinement(8).windows(same, 8000).length, 2);
  assert.equal(auto.refinement(8).windows(same, 8000).length, 1);
  const short = [turn(1000, 3499), same[1]];
  const windows = fixed.refinement(8).windows(short, 8000);
  assert.deepEqual(
    windows.map((win) => [win.startMs, win.endMs]),
    [[200, 7800]],
  );
  assert.equal(fixed.refinement(7).windows(short, 8000).length, 2);
  assert.throws(() => fixed.refinement(1.6), /window is too short/);
});

test('固定语言精修先沿短停顿分窗，保留原说话人区间和自动语种策略', async (t) => {
  const { w } = await setup(t);
  const turn = (start_ms, end_ms) => ({ start_ms, end_ms, speaker: 'a' });
  const source = [turn(0, 13700), turn(14100, 16100)];
  function ranges(language, modelSeconds, input = source) {
    const plan = createRecognitionPlan(w, {
      language,
      refined_model_id: w.models.defaultModel(language),
    });
    const { turns, metadata } = plan.speakers(input);
    assert.deepEqual(metadata, [turn(0, input.at(-1).end_ms)]);
    return plan
      .refinement(modelSeconds)
      .windows(turns, input.at(-1).end_ms)
      .map(({ speechStartMs, speechEndMs }) => [speechStartMs, speechEndMs]);
  }
  assert.deepEqual(ranges('zh', 20), [
    [0, 13700],
    [14100, 16100],
  ]);
  assert.deepEqual(ranges('auto', 20), [
    [0, 8050],
    [8050, 16100],
  ]);
  const chain = [turn(0, 4000), turn(4500, 8500), turn(8900, 10900)];
  assert.deepEqual(ranges('zh', 20, chain), [[0, 10900]]);
  assert.deepEqual(ranges('zh', 11, chain), [
    [0, 8500],
    [8900, 10900],
  ]);
  assert.deepEqual(ranges('zh', 20, [turn(0, 16100)]), [
    [0, 8050],
    [8050, 16100],
  ]);
  const overlapping = [source[0], { ...turn(13500, 14200), speaker: 'b' }, source[1]];
  assert.deepEqual(ranges('zh', 20, overlapping), [
    [0, 8050],
    [8050, 16100],
  ]);
});

for (const language of ['zh', 'auto'])
  test(`实时与精修共享 ${language} 解码策略，按原声时长验收并恢复词时标`, async (t) => {
    const pcm = Buffer.alloc(4500 * 32, 12);
    const speech = pcm.subarray(1200 * 32, 3400 * 32).fill(20);
    const turn = { start_ms: 1200, end_ms: 3400 };
    const foreign = '안녕하세요.';
    class SpeechEngine extends FakeEngine {
      async request(type, payload, options) {
        if (type === 'vad.flush' && payload.with_state)
          return { segments: [{ ...turn, pcm: speech.toString('base64') }] };
        if (type === 'speaker.diarize') return { segments: [{ ...turn, speaker: 'spk-1' }] };
        if (type === 'asr.decode') {
          this.calls.push([type, payload]);
          if (this.first) {
            // 重识别的静音垫不应产生词。目标语音 2.2 秒，算入任一路的上下文都会误拒短句。
            return {
              text: '你好。',
              words: [
                { text: '垫', start_ms: 0, end_ms: 150 },
                { text: '你好', start_ms: 250, end_ms: 900 },
              ],
            };
          }
          this.first = true;
          const offset = Buffer.byteLength(payload.pcm, 'base64') === 2600 * 32 ? 400 : 800;
          return {
            text: foreign,
            words: [{ text: foreign, start_ms: offset + 50, end_ms: offset + 700 }],
          };
        }
        return super.request(type, payload, options);
      }
    }
    const { w, calls, events } = await setup(t, {
      engineFactory: (calls) => new SpeechEngine(calls),
    });
    const model = w.models.list().find((m) => m.kind === 'qwen3');
    w.store.asrTermOptions = () => ({ hotwords: ['ASR'] });
    const { id } = await w.handlers['meeting.start']({
      language,
      refined_model_id: model.id,
      audio_tracks: ['mic'],
      title: '测试',
    });
    await audio(w, id, pcm);
    await w.handlers['meeting.stop']({ meeting_id: id });
    const live = w.store.getMeeting(id).segments[0];
    await w.handlers['meeting.refine']({ meeting_id: id });
    const refined = w.store.getMeeting(id).segments[0];
    for (const segment of [live, refined]) {
      assert.equal(segment.text, language === 'auto' ? foreign : '你好。');
      assert.deepEqual(
        segment.word_timestamps.map((word) => [word.start_ms, word.end_ms]),
        [[1250, 1900]],
      );
    }
    const loads = calls
      .filter(([type]) => type === 'asr.load')
      .map(([, p]) => [p.kind, p.language, p.hotwords]);
    assert.deepEqual(
      loads,
      Array(2).fill(['qwen3', language === 'auto' ? 'auto' : 'Chinese', ['ASR']]),
    );
    const inputs = calls
      .filter(([type]) => type === 'asr.decode')
      .map(([, p]) => Buffer.from(p.pcm, 'base64'));
    assert.deepEqual(
      inputs.map((bytes) => bytes.length / 32),
      language === 'auto' ? [2600, 3800] : [2600, 2600, 3800, 2600],
    );
    if (language === 'zh') {
      assert.deepEqual(inputs[1], inputs[3]);
      assert.deepEqual(inputs[1].subarray(200 * 32, -200 * 32), speech);
    }
    assert.ok(!events.some((e) => e.type === 'worker.warning'));
  });

test('语言复核只接受保留首稿全部显式热词的候选，沿用术语边界', async (t) => {
  const { w, events } = await setup(t);
  const hotwords = ['Brevia', '英伟达', 'Beta.Pro', 'カタカナ'];
  w.store.asrTermOptions = () => ({ hotwords });
  const plan = createRecognitionPlan(w, {
    language: 'zh',
    refined_model_id: w.models.defaultModel('zh'),
  });
  const replies = [];
  const { decode, cleanText } = await plan.load({
    async request(type, payload) {
      if (type === 'asr.load') {
        assert.deepEqual(payload.hotwords, hotwords);
        return { max_speech_seconds: 20 };
      }
      assert.equal(type, 'asr.decode');
      return { text: replies.shift() };
    },
  });
  const pcm = Buffer.alloc(1200 * 32, 7).toString('base64');
  const window = plan.live(20).window({ start_ms: 0 });
  const update = '请检查更新。';
  assert.equal(cleanText('WE USE BREVIA HERE.'), 'We use BREVIA here.');
  assert.equal(cleanText('WE USE MYBREVIA HERE.'), 'We use mybrevia here.');
  for (const [prefix, retry, accept] of [
    ['Brevia', update, false],
    ['英伟达', update, false],
    ['Ｂｒｅｖｉａ与英伟达', '请检查英伟达更新。', false],
    ['Brevia与英伟达', '请检查brevia更新。', false],
    ['Brevia', '请检查BreviaPro更新。', false],
    ['Beta.Pro', '请检查BetaXPro更新。', false],
    ['カタカナ', '请检查カタカナ更新。', true],
    ['カタカナ', '请检查更新。', false],
    ['Ｂｒｅｖｉａ与英伟达', '请检查英伟达和brevia的更新。', true],
    ['myBrevia', update, true],
    ['brevia_test', update, true],
    ['BetaXPro', update, true],
  ]) {
    const first = prefix + ' のアップデートを確認してください。';
    replies.push(first, retry);
    assert.equal((await decode(pcm, window)).text, accept ? retry : first);
    assert.equal(replies.length, 0);
  }
  assert.equal(events.filter((e) => e.payload?.code === 'error.asr.language_mismatch').length, 1);
});

test('固定语言只复核成段漂移，保留混说、热词、草稿和无法确认的原声结果', async (t) => {
  const { w, events, calls } = await setup(t);
  w.store.asrTermOptions = () => ({ hotwords: ['カタカナ'] });
  const load = async (language) => {
    const model = w.models.list().find((m) => m.kind === 'qwen3');
    const recognition = await w.loadRecognition({
      id: 'meeting',
      language,
      refined_model_id: model.id,
    });
    const recognizer = recognition.recognizer;
    const request = recognizer.request.bind(recognizer);
    const pending = [];
    recognizer.request = async (...args) => {
      await request(...args);
      const response = pending.shift();
      if (response instanceof Error) throw response;
      return { text: response };
    };
    return async (replies, { durationMs = 1000, preview = false } = {}) => {
      const pcm = Buffer.alloc(durationMs * 32, 7).toString('base64');
      const before = calls.length;
      pending.push(...replies);
      const result = preview
        ? await recognition.preview(pcm)
        : await recognition.decode(pcm, recognition.live.window({ start_ms: 0 }));
      assert.equal(calls.length - before, replies.length);
      return result.text;
    };
  };
  const zh = await load('zh');
  for (const text of [
    '今天讨论 GPU 和 API。',
    'ASR on Windows',
    'カタカナ',
    'ｶﾀｶﾅ',
    '型号是の号。',
  ])
    assert.equal(await zh([text]), text);
  const foreign = '안녕하세요.';
  assert.equal(await zh([foreign], { preview: true }), foreign);
  for (const [language, text] of [
    ['auto', foreign],
    ['ja', '確認しました。'],
    ['ko', foreign],
  ]) {
    const decode = await load(language);
    assert.equal(await decode([text]), text);
  }
  const loads = calls.filter(([type]) => type === 'asr.load');
  assert.deepEqual(
    loads.map(([, p]) => p.language),
    ['Chinese', 'auto', 'Japanese', 'Korean'],
  );
  assert.ok(loads.every(([, p]) => p.hotwords[0] === 'カタカナ'));
  assert.equal(await zh([foreign, '好的。'], { durationMs: 390 }), '好的。');
  const modelNumber = 'テストは F-35 で １２ 回です。';
  assert.equal(await zh([modelNumber, '测试 F-35 共 12 次。']), '测试 F-35 共 12 次。');
  assert.ok(!events.some((e) => e.type === 'worker.warning'));
  const sentence = '新しいプロジェクトについてお知らせします。';
  assert.equal(await zh([sentence, '好的。'], { durationMs: 5000 }), sentence);
  for (const retry of ['测试 35 共 12 次。', '测试 F-35 共 15 次。', '测试 F-35。'])
    assert.equal(await zh([modelNumber, retry]), modelNumber);
  const figures = '현재 값은 −１０％, 10%, 500万元 입니다.';
  assert.equal(
    await zh([figures, '目前分别为-10%、10% 和500万元。']),
    '目前分别为-10%、10% 和500万元。',
  );
  for (const retry of [
    '数值为10%、10%和500万元。',
    '数值为-10%、10%和500亿元。',
    '数值为-10%、10和500万元。',
  ])
    assert.equal(await zh([figures, retry]), figures);
  const repeated = '금액은 10%, 10% 입니다.';
  assert.equal(await zh([repeated, '目前为10%。']), repeated);
  for (const retry of [
    'こんにちは。',
    '',
    '2026',
    'API',
    '啊',
    new EngineRequestError('decode rejected'),
  ])
    assert.equal(await zh([foreign, retry]), foreign);
  await assert.rejects(zh([foreign, new Error('engine exited')]), /engine exited/);
  const legacy = await load('invalid_locale!');
  assert.equal(await legacy([foreign]), foreign);
  const warnings = events.filter((e) => e.type === 'worker.warning');
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0].payload.code, 'error.asr.language_mismatch');
  assert.ok(!JSON.stringify(warnings).includes(foreign));
});

for (const stage of ['初次解码', '语言复核'])
  test(`取消精修时会中断${stage}，保留已有逐字稿`, async (t) => {
    const reached = Promise.withResolvers();
    let refining = false;
    class Blocking extends FakeEngine {
      async request(type, payload, options) {
        if (refining && type === 'asr.decode') {
          if (stage === '语言复核' && !this.first) {
            this.first = true;
            return { text: '안녕하세요.' };
          }
          reached.resolve();
          return new Promise((resolve, reject) =>
            options.signal.addEventListener('abort', () => reject(options.signal.reason), {
              once: true,
            }),
          );
        }
        return super.request(type, payload, options);
      }
    }
    const { w, events } = await setup(t, { engineFactory: (calls) => new Blocking(calls) });
    await start(w);
    await audio(w, 'session', Buffer.alloc(32000, 3));
    await w.handlers['meeting.stop']({ meeting_id: 'session', duration_ms: 1000 });
    const previous = w.store.getMeeting('session', true).segments;
    refining = true;
    const pending = w.handlers['meeting.refine']({
      meeting_id: 'session',
      refined_model_id: 'funasr-nano-int8',
    });
    await reached.promise;
    w.handlers['task.cancel']({ task: 'meeting.refine', meeting_id: 'session' });
    await pending;
    assert.equal(w.store.getMeeting('session').status, 'ready');
    assert.deepEqual(w.store.getMeeting('session', true).segments, previous);
    assert.ok(events.some((e) => e.type === 'refinement.cancelled'));
    assert.ok(!events.some((e) => e.type === 'worker.warning'));
    assert.equal(w.tasks.hasAny(), false);
  });

test('Advanced settings migrate legacy fields and prune retired keys', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'brevia-settings-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.writeFileSync(
    path.join(root, 'advanced-settings.json'),
    JSON.stringify({
      audio: { sample_rate: 48000 },
      diarization: {
        boundary_tail_seconds: 3,
        speaker_change_detection: 'segmentation',
        num_speakers: 7,
        cluster_threshold: 0.4,
      },
      live_asr: {
        quiet_speech_recovery: 2,
        quiet_speech_min_seconds: -1,
        quiet_speech_max_seconds: 0,
        quiet_speech_level_ratio: 2,
      },
      asr: { refined_window_seconds: 12 },
    }),
  );
  const config = new Configuration(root);
  assert.equal(config.value.audio.sample_rate, 16000);
  assert.equal(config.value.diarization.cluster_threshold, 0.4);
  for (const key of ['boundary_tail_seconds', 'speaker_change_detection', 'num_speakers'])
    assert.ok(!(key in config.value.diarization));
  assert.equal(config.value.asr.refined_window_seconds, 12);
  assert.equal(config.value.live_asr.quiet_speech_recovery, 1);
  assert.equal(config.value.live_asr.quiet_speech_level_ratio, 1);
  assert.deepEqual(config.save({ ...config.value, retired_setting: 1 }), config.value);
  assert.deepEqual(config.save(JSON.parse(JSON.stringify(config.value))), config.value);
});
test('JSONL rejects malformed and non-object commands without losing subsequent requests', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'brevia-jsonl-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const child = spawn(process.execPath, [path.join(__dirname, 'worker.cjs')], {
    env: { ...process.env, BREVIA_DATA_DIR: root },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  let output = '',
    error = '';
  child.stdout.on('data', (chunk) => (output += chunk));
  child.stderr.on('data', (chunk) => (error += chunk));
  child.stdin.write('null\n{private-body\n{"id":"inherited","type":"constructor"}\n');
  child.stdin.write(Buffer.alloc(32 * 1024 * 1024, 32));
  child.stdin.write('x\n{"id":"ok",');
  child.stdin.end('"type":"models.can-relocate"}');
  const code = await new Promise((resolve) => child.once('exit', resolve));
  assert.equal(code, 0, error);
  const rows = output.trim().split('\n').map(JSON.parse);
  assert.equal(rows.filter((r) => !r.ok).length, 4);
  assert.doesNotMatch(output + error, /private-body/);
  assert.equal(rows.find((r) => r.id === 'inherited').error, 'Unknown command: constructor');
  assert.equal(rows.filter((r) => r.error === 'Command is too large').length, 1);
  assert.deepEqual(
    rows.find((r) => r.id === 'ok'),
    { id: 'ok', ok: true, result: true },
  );
});
test('Native streaming events find their pending request via payload.id', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'brevia-engine-')),
    file = path.join(root, 'engine');
  fs.writeFileSync(
    file,
    '#!' +
      process.execPath +
      '\n' +
      `require('node:readline').createInterface({input:process.stdin}).on('line',line=>{const r=JSON.parse(line);console.log(JSON.stringify({type:'asr.partial',payload:{id:r.id,text:'partial'}}));console.log(JSON.stringify({id:r.id,ok:true,result:{text:'final'}}));});`,
  );
  fs.chmodSync(file, 0o700);
  const engine = new EngineClient(process.execPath, [file]);
  t.after(() => {
    engine.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  const events = [],
    result = await engine.request('asr.decode', {}, { onEvent: (e) => events.push(e) });
  assert.equal(result.text, 'final');
  assert.equal(events[0].payload.text, 'partial');
});

test('Import cancellation uses the actual meeting id and removes unfinished converted audio', async (t) => {
  const { w } = await setup(t);
  const pending = w.handlers['meeting.import']({
    title: 'Cancel import',
    path: path.join(__dirname, '../../backend/fixtures/example-zh.wav'),
    language: 'zh',
    refined_model_id: 'funasr-nano-int8',
  });
  const task = [...w.tasks.controls.values()].find((v) => v.task === 'meeting.import');
  assert.ok(task);
  assert.equal(w.store.getMeeting(task.meetingId).title, 'Cancel import');
  w.handlers['task.cancel']({ task: 'meeting.import', meeting_id: task.meetingId });
  await assert.rejects(pending);
  assert.equal(w.store.one('SELECT id FROM meetings WHERE id=?', task.meetingId), null);
  assert.equal(w.tasks.hasAny(), false);
});
test('删除工作区按事务内归属保护编辑，返回实际移入回收站的会议', async (t) => {
  const { w } = await setup(t);
  const workspace = w.store.createWorkspace({ name: '目标工作区' });
  const create = (title, workspace_id) =>
    w.store.createMeeting({ title, workspace_id, language: 'zh', refined_model_id: 'test' }).id;
  const first = create('原成员', workspace.id);
  const draft = create('正在编辑', null);
  const movedOut = create('移出工作区', workspace.id);
  const deleted = create('已在回收站', workspace.id);
  w.store.softDelete(deleted);
  const remove = () =>
    w.handlers['workspace.delete']({ workspace_id: workspace.id, protected_meeting_id: draft });
  // 模拟等待后台任务退出时收到另一端的归属变更。
  w.cancelMeetingTasks = async () => w.store.assignMeetingToWorkspace(draft, workspace.id);
  await assert.rejects(remove(), { code: 'error.meeting.editing' });
  assert.ok(w.store.getWorkspace(workspace.id));
  assert.ok(w.store.meetingExists(first) && w.store.meetingExists(draft));
  w.cancelMeetingTasks = () => assert.fail('已知存在编辑冲突时不能取消任务');
  await assert.rejects(remove(), { code: 'error.meeting.editing' });
  w.store.assignMeetingToWorkspace(draft, null);
  w.cancelMeetingTasks = async () => w.store.assignMeetingToWorkspace(movedOut, null);
  assert.deepEqual(await remove(), { meeting_ids: [first] });
  assert.equal(w.store.meetingExists(first), false);
  assert.ok(w.store.meetingExists(movedOut) && w.store.meetingExists(draft));
});
test('Phone retransmission never resurrects a deleted meeting', async (t) => {
  const { w } = await setup(t);
  await start(w, 'deleted-mobile');
  await w.handlers['meeting.stop']({ meeting_id: 'deleted-mobile', duration_ms: 0 });
  w.store.softDelete('deleted-mobile');
  assert.throws(
    () =>
      w.handlers['mobile.prepare']({
        id: 'deleted-mobile',
        language: 'zh',
        refined_model_id: 'funasr-nano-int8',
      }),
    /编号已存在/,
  );
  await assert.rejects(
    w.handlers['mobile.apply']({
      action: 'start',
      meeting_id: 'deleted-mobile',
      title: 'retry',
      language: 'zh',
      refined_model_id: 'funasr-nano-int8',
    }),
    /已删除/,
  );
  assert.ok(w.store.getMeeting('deleted-mobile').deleted_at);
});

test('Closed temporary engines unregister while reusable channels remain managed', async (t) => {
  class CountedEngine extends FakeEngine {
    close() {
      this.closeCount = (this.closeCount || 0) + 1;
      super.close();
    }
  }
  const { w } = await setup(t, { engineFactory: (calls) => new CountedEngine(calls) });
  const temporary = [];
  for (let i = 0; i < 100; i++) {
    const engine = w.newEngine('sherpa-onnx');
    temporary.push(engine);
    engine.close();
  }
  assert.equal(w.engines.size, 0, 'closed temporary clients must not accumulate');
  const restarted = w.newEngine('sherpa-onnx');
  restarted.close();
  await restarted.request('asr.load', {});
  assert.ok(w.engines.has(restarted), 'restarted clients must rejoin shutdown tracking');
  restarted.close();
  assert.ok(!w.engines.has(restarted));
  const channel = w.engineFactory('llama', 'assistant');
  channel.close();
  assert.equal(w.engineFactory('llama', 'assistant'), channel);
  assert.ok(w.engines.has(channel), 'reusable channels must remain managed after cancellation');
  await channel.request('asr.load', {});
  const active = w.newEngine('sherpa-onnx');
  assert.equal(w.engines.size, 2);
  t.after(() => {
    assert.ok(
      temporary.every((engine) => engine.closeCount === 1),
      'shutdown must not close retired clients again',
    );
    assert.equal(active.closeCount, 1, 'shutdown must still close live temporary engines');
    assert.equal(channel.closeCount, 2, 'shutdown must still close reusable channels');
  });
});

test('Offline phone import resumes from durable PCM without starting recognition or replacing existing results', async (t) => {
  const { w, root, calls } = await setup(t);
  const id = '993c9e98-02e5-4fa9-89f6-3b06798298ea';
  const payload = {
    meeting_id: id,
    id,
    title: 'Offline',
    language: 'zh',
    refined_model_id: 'funasr-nano-int8',
    transfer_mode: 'import',
    count: 2,
    samples: 4,
  };
  w.models.missing = () => ['funasr-nano-int8'];
  assert.equal(w.handlers['mobile.prepare'](payload).ready, true);
  assert.throws(
    () => w.handlers['mobile.prepare']({ ...payload, transfer_mode: undefined }),
    /安装/,
  );
  const directory = path.join(root, 'mobile', id);
  fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(
    path.join(directory, 'session.json'),
    JSON.stringify({ id, transfer_mode: 'import', ended: true, next: 2, samples: 4 }),
  );
  fs.writeFileSync(
    path.join(directory, '0.json'),
    JSON.stringify({ seq: 0, start_sample: 0, pcm: 'AQACAA==' }),
  );
  await assert.rejects(w.handlers['mobile.import'](payload), /ENOENT/);
  assert.equal(fs.existsSync(path.join(directory, '0.json')), true);
  fs.writeFileSync(
    path.join(directory, '1.json'),
    JSON.stringify({ seq: 1, start_sample: 2, pcm: 'AwAEAA==' }),
  );
  const write = w.store.writeManifest.bind(w.store);
  const fault = t.mock.method(w.store, 'writeManifest', (mid, value) => {
    write(mid, value);
    if (value.closed) throw new Error('commit interrupted');
  });
  await assert.rejects(w.handlers['mobile.import'](payload), /commit interrupted/);
  fault.mock.restore();
  assert.equal(w.store.getMeeting(id).ended_at, null);
  const result = await w.handlers['mobile.import'](payload);
  assert.ok(result.ended_at);
  assert.equal(result.status, 'ready');
  assert.equal(w.active, null);
  assert.equal(calls.length, 0);
  const file = result.audio.playback.mic,
    info = wavInfo(file);
  assert.deepEqual(
    fs.readFileSync(file).subarray(info.offset),
    Buffer.from([1, 0, 2, 0, 3, 0, 4, 0]),
  );
  w.store.setStatus(id, 'refined');
  assert.equal((await w.handlers['mobile.import'](payload)).status, 'refined');
  w.store.softDelete(id);
  await assert.rejects(w.handlers['mobile.import'](payload), /已删除/);
  assert.ok(w.store.getMeeting(id).deleted_at);
});

test('引擎返回异常数据、回调失败和序列化失败不会遗留挂起请求，随后可重启', async (t) => {
  const engine = new EngineClient(process.execPath, [
    '-e',
    `
    require('node:readline').createInterface({input:process.stdin}).on('line',line=>{
      const {id,type}=JSON.parse(line);
      if (type==='invalid') console.log('null');
      else if (type==='rejected') console.log(JSON.stringify({id,ok:false,error:'model rejected input'}));
      else if (type==='event') console.log(JSON.stringify({type:'progress',payload:{id}}));
      else console.log(JSON.stringify({id,ok:true,result:42}));
    });
  `,
  ]);
  t.after(() => engine.close());
  await assert.rejects(engine.request('invalid', {}), /Invalid inference response/);
  assert.equal(engine.pending.size, 0);
  await assert.rejects(
    engine.request(
      'event',
      {},
      {
        onEvent: () => {
          throw new Error('listener failed');
        },
      },
    ),
    /listener failed/,
  );
  await assert.rejects(engine.request('circular', { value: 1n }), TypeError);
  assert.equal(engine.pending.size, 0);
  await assert.rejects(engine.request('rejected', {}), EngineRequestError);
  assert.equal(await engine.request('ok', {}), 42);
});

test('重新精修失败不会提前写入匹配声纹或覆盖成功状态，其他 Worker 不能重复开始', async (t) => {
  const { w, root } = await setup(t);
  await start(w);
  await audio(w, 'session', Buffer.alloc(64000, 3));
  await w.handlers['meeting.stop']({ meeting_id: 'session', duration_ms: 2000 });
  const refine = () => w.handlers['meeting.refine']({ meeting_id: 'session' });
  await refine();
  const before = w.store.getMeeting('session');
  const profile = w.store.saveSpeakerProfileSample('Alex', [1, 0], 'test');
  const { Store } = require('./store.cjs');
  const other = new Store(root);
  // Windows 删除临时库前必须先关闭此测试额外打开的连接。
  try {
    const acquire = w.store.beginRefinement.bind(w.store);
    const race = t.mock.method(w.store, 'beginRefinement', (...args) => {
      other.setStatus('session', 'refining');
      return acquire(...args);
    });
    await assert.rejects(
      w.handlers['meeting.refine']({ meeting_id: 'session', target_language: 'fr' }),
      { code: 'error.tasks.running' },
    );
    race.mock.restore();
    assert.equal(other.getMeeting('session').target_language, before.target_language);
    assert.equal(other.getMeeting('session').status, 'refining');
    other.setStatus('session', 'refined');
    const stub = t.mock.method(w.store, 'replaceSpeakerTurns', () => {
      assert.equal(
        w.store.one('SELECT name FROM speakers WHERE profile_id=?', profile.id)?.name,
        'Alex',
      );
      assert.deepEqual(other.getMeeting('session').speakers, before.speakers);
      throw new Error('commit failed');
    });
    await assert.rejects(refine(), /commit failed/);
    assert.equal(stub.mock.callCount(), 1);
    assert.deepEqual(other.getMeeting('session'), before);
    stub.mock.restore();
    await refine();
    assert.ok(other.getMeeting('session').speakers.some((s) => s.profile_id === profile.id));
    const prior = other.getMeeting('session');
    const pending = refine();
    w.handlers['task.cancel']({ meeting_id: 'session', task: 'meeting.refine' });
    assert.equal((await pending).cancelled, true);
    assert.deepEqual(other.getMeeting('session'), prior);
    const original = w.store.speakerProfileMatcher.bind(w.store);
    t.mock.method(w.store, 'speakerProfileMatcher', () => {
      const match = original();
      other.deleteSpeakerProfile(profile.id);
      return match;
    });
    await assert.rejects(refine(), { code: 'error.transcript_conflict' });
    assert.deepEqual(other.getMeeting('session'), prior);
  } finally {
    other.close();
  }
});
