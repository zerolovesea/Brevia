const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { test } = require('node:test');
const { Worker } = require('./worker.cjs');
const { wavInfo } = require('./audio-io.cjs');
const { Configuration } = require('./config.cjs');
const { EngineClient } = require('./engine.cjs');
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
test('Cancelling refinement kills the pending decode and preserves the previous transcript', async (t) => {
  let reached,
    waitReached = new Promise((resolve) => (reached = resolve)),
    blocked = false;
  class Blocking extends FakeEngine {
    async request(type, payload, options) {
      if (blocked && type === 'asr.decode') {
        reached();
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
  blocked = true;
  const pending = w.handlers['meeting.refine']({
    meeting_id: 'session',
    refined_model_id: 'funasr-nano-int8',
  });
  await waitReached;
  w.handlers['task.cancel']({ task: 'meeting.refine', meeting_id: 'session' });
  await pending;
  assert.equal(w.store.getMeeting('session').status, 'ready');
  assert.deepEqual(w.store.getMeeting('session', true).segments, previous);
  assert.ok(events.some((e) => e.type === 'refinement.cancelled'));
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
