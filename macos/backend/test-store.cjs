const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { test } = require('node:test');
const { Store } = require('./store.cjs');
const { wavInfo } = require('./audio-io.cjs');
const { TaskRegistry, TaskControl } = require('./tasks.cjs');
const { createExportHandlers } = require('./worker-exports.cjs');
const evidence = require('./meeting-evidence.cjs');
const { glossaryFiles, schemas } = require('../../desktop/agent-contract.cjs');
function setup(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'brevia-store-test-')),
    store = new Store(root);
  t.after(() => {
    store.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  return { root, store };
}
test('实时未知占位不与已识别的1号说话人撞名，精修和人工身份保留', (t) => {
  const { store } = setup(t);
  const mid = store.createMeeting({
    title: 'Unknown identity',
    language: 'zh',
    refined_model_id: 'test',
  }).id;
  const save = (id, speaker, track = 'mix') =>
    store.saveSegment({
      meeting_id: mid,
      segment_id: id,
      version: 'live',
      speaker,
      track,
      start_ms: 0,
      end_ms: 2000,
      text: id,
    });
  save('unknown', 'spk-1');
  save('known', 'live-person');
  store.renameSpeaker(mid, 'live-person', 'spk-1');
  store.setStatus(mid, 'ready');
  assert.equal(store.currentSegments(mid, 'unknown')[0].speaker_name, 'Unknown speaker');
  for (const compact of [false, true]) {
    const meeting = store.getMeeting(mid, compact);
    assert.equal(meeting.speaker_count, 1);
    assert.equal(meeting.segments.find((s) => s.id === 'unknown').speaker_name, 'Unknown speaker');
    assert.equal(meeting.segments.find((s) => s.id === 'known').speaker_name, 'spk-1');
    meeting.summary = {
      data: {
        claims: [
          {
            id: 'cause',
            kind: 'cause',
            text: '引用',
            sources: [{ segment_id: 'unknown', text: 'unknown', speaker: 'spk-1', start_ms: 0 }],
          },
        ],
      },
    };
    const shared = require('../../desktop/cloud-share.cjs').shareSnapshot(meeting, 'zh');
    assert.equal(shared.claims[0].sources[0].speaker, 'Unknown speaker');
    assert.equal(shared.transcript.find((s) => s.text === 'unknown').speaker, 'Unknown speaker');
    assert.equal(shared.transcript.find((s) => s.text === 'known').speaker, 'spk-1');
  }
  store.renameSpeaker(mid, 'spk-1', 'Unknown speaker', true);
  assert.equal(store.getMeeting(mid, true).speaker_count, 2);
  assert.equal(
    require('../../desktop/cloud-share.cjs')
      .shareSnapshot(store.getMeeting(mid, true), 'zh')
      .transcript.find((s) => s.text === 'unknown').speaker_id,
    'spk-1',
  );
  store.renameSpeaker(mid, 'spk-1', '人工名字', true);
  assert.equal(store.currentSegments(mid, 'unknown')[0].speaker_name, '人工名字');
  store.run('DELETE FROM speakers WHERE meeting_id=? AND id=?', mid, 'spk-1');
  store.replaceSegments(mid, [
    {
      segment_id: 'refined',
      speaker: 'spk-1',
      track: 'mix',
      start_ms: 0,
      end_ms: 2000,
      text: '已聚类',
    },
  ]);
  assert.equal(store.currentSegments(mid)[0].speaker_name, 'spk-1');
});

test('capsule edits preserve later meeting notes and reject a stale base', (t) => {
  const { store } = setup(t);
  const id = 'capsule-notes';
  store.createMeeting({
    meeting_id: id,
    title: 'Meeting',
    language: 'zh',
    refined_model_id: 'test',
  });
  store.updateMeeting(id, { notes: 'original' });
  store.updateMeeting(id, { notes: 'phone' }, 'original');
  assert.throws(() => store.updateMeeting(id, { notes: 'capsule' }, 'original'), /重新核对/);
  assert.equal(store.getMeeting(id).notes, 'phone');
});
function readArchive(file) {
  if (process.platform === 'win32') {
    const script = `
      $ErrorActionPreference = 'Stop'
      Add-Type -AssemblyName System.IO.Compression.FileSystem
      [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
      $zip = [IO.Compression.ZipFile]::OpenRead($env:BREVIA_TEST_ARCHIVE)
      try {
        $files = [ordered]@{}
        foreach ($entry in $zip.Entries) {
          $reader = [IO.StreamReader]::new($entry.Open(), [Text.Encoding]::UTF8)
          try { $files[$entry.FullName] = $reader.ReadToEnd() } finally { $reader.Dispose() }
        }
        [Console]::WriteLine((@{ names = @($files.Keys); files = $files } | ConvertTo-Json -Depth 4 -Compress))
      } finally { $zip.Dispose() }
    `;
    return JSON.parse(
      execFileSync(
        path.join(
          process.env.SystemRoot || 'C:\\Windows',
          'System32/WindowsPowerShell/v1.0/powershell.exe',
        ),
        [
          '-NoProfile',
          '-NonInteractive',
          '-EncodedCommand',
          Buffer.from(script, 'utf16le').toString('base64'),
        ],
        { encoding: 'utf8', env: { ...process.env, BREVIA_TEST_ARCHIVE: file } },
      ),
    );
  }
  const names = execFileSync('/usr/bin/tar', ['-tf', file], { encoding: 'utf8' })
    .trim()
    .split(/\r?\n/);
  return {
    names,
    files: Object.fromEntries(
      names.map((name) => [
        name,
        execFileSync('/usr/bin/tar', ['-xOf', file, name.replace(/[\\?*\[\]]/g, '\\$&')], {
          encoding: 'utf8',
        }),
      ]),
    ),
  };
}
function clean(value) {
  if (Array.isArray(value)) return value.map(clean);
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [
        key,
        ['created_at', 'started_at', 'ended_at', 'updated_at'].includes(key)
          ? item
            ? 'DATE'
            : null
          : clean(item),
      ]),
    );
  return value;
}
// 固定快照由迁移前 Python Store 生成，覆盖持久化字段、纠错撤销及当前版本选择。
test('Store matches original data-layer snapshots through correction and refinement', (t) => {
  const { store: s } = setup(t),
    snapshots = [];
  function capture(name) {
    snapshots.push([name, s.getMeeting('golden'), s.metrics()]);
  }
  s.createMeeting({
    meeting_id: 'golden',
    title: '黄金验证',
    language: 'zh',
    refined_model_id: 'test',
    tags: ['重要'],
  });
  for (const [id, text] of [
    ['one', '北威亚和北威亚'],
    ['two', '我们使用北威亚'],
  ])
    s.saveSegment({
      meeting_id: 'golden',
      segment_id: id,
      text,
      start_ms: id === 'one' ? 0 : 1000,
      end_ms: id === 'one' ? 1000 : 2000,
      translation: 'old translation',
    });
  s.saveSummary('golden', { markdown: '北威亚的旧纪要' }, 'raw');
  capture('initial');
  const base = s.getMeeting('golden', true).segments[0];
  s.transcriptCorrection('golden', {
    action: 'replace',
    find: '北威亚',
    replacement: 'Brevia',
    future: true,
    matches: [
      {
        segment_id: 'one',
        text: base.text,
        version: base.version,
        revision: base.revision,
        occurrences: [0, 1],
      },
    ],
  });
  capture('replacement');
  const other = s.currentSegments('golden', 'two')[0];
  assert.throws(
    () =>
      s.transcriptCorrection('golden', {
        action: 'replace',
        find: '北威亚',
        replacement: '新版',
        future: true,
        confirm_rule: true,
        expected_rule_replacement: '先前的规则',
        matches: [
          {
            segment_id: 'two',
            text: other.text,
            version: other.version,
            revision: other.revision,
            occurrences: [0],
          },
        ],
      }),
    { code: 'error.transcript_rule_conflict' },
  );
  assert.equal(s.currentSegments('golden', 'two')[0].text, other.text);
  s.saveSegment({
    meeting_id: 'golden',
    segment_id: 'future',
    text: '新的北威亚',
    start_ms: 2000,
    end_ms: 3000,
  });
  capture('future');
  s.transcriptCorrection('golden', {
    scope: 'summary',
    action: 'replace',
    find: '北威亚',
    replacement: 'Brevia',
    document: { text: '北威亚的旧纪要', occurrences: [0] },
  });
  capture('document');
  s.transcriptCorrection('golden', { scope: 'summary', action: 'undo' });
  s.transcriptCorrection('golden', { action: 'undo' });
  capture('undo');
  s.replaceSegments(
    'golden',
    [
      {
        segment_id: 'ref',
        text: '精修😀北威亚',
        start_ms: 0,
        end_ms: 1000,
        translation: 'ref translated',
      },
    ],
    'postprocess',
    0,
    { model_id: 'test2', language: 'zh' },
  );
  s.saveSegmentTexts('golden', [{ segment_id: 'ref', text: '人工😀北威亚' }]);
  capture('refinement');
  s.saveTranslation('golden', 'ref', 'new translation', {
    expected_text: '人工😀北威亚',
    expected_version: ['user', 0],
    target_language: 'en',
  });
  capture('translation');
  assert.deepEqual(clean(snapshots), require('./test-store-golden.json'));
});

test('Evidence references, fenced code, headings and dates preserve original behavior', () => {
  const fixture = require('./test-evidence-golden.json');
  fixture.inputs.forEach((value, index) => {
    const [text, claims] = evidence.parseClaims(value, fixture.segments);
    for (const claim of claims) claim.id = 'CLAIM';
    assert.deepEqual(
      [text, evidence.resolveClaims(claims, fixture.segments, text)],
      fixture.results[index],
    );
  });
  const [cleaned, [cause]] = evidence.parseClaims(
    '- Cause：缺少资源 [[cause:S1]]',
    fixture.segments,
  );
  assert.equal(cleaned, '- Cause：缺少资源 〔00:01〕');
  assert.equal(cause.line, cleaned);
  assert.equal(cause.text, 'Cause：缺少资源');
  for (const [text, expected] of fixture.repair)
    assert.equal(evidence.normalizeSummaryMarkdown(text), expected);
  for (const [text, date, expected] of fixture.dates)
    assert.equal(evidence.annotateDates(text, date), expected);
  const [text, claims] = evidence.parseClaims('- 内容 [[decision:S1]]', fixture.segments);
  evidence.resolveClaims(
    claims,
    [fixture.segments[0], { ...fixture.segments[0], id: 'duplicate' }],
    text,
  );
  assert.equal(claims[0].status, 'changed');
});
test('Structured causes require both sides of a stated relation in the cited speech', () => {
  const parse = (speech, row) =>
    evidence.parseClaims(
      '## 复盘\n### 延期\n- ' + row,
      [{ id: 'sample', text: speech, start_ms: 0 }],
      true,
      { verifyRelations: true },
    )[1][0];
  assert.equal(
    parse('资源不足导致项目延期。', '资源不足导致项目延期 [[conclusion:S1]]').section,
    '项目延期',
  );
  for (const [speech, row] of [
    ['接口故障导致项目延期。', '资源不足导致项目延期 [[cause:S1]]'],
    ['资源不足导致项目延期。', '项目延期导致资源不足 [[conclusion:S1]]'],
    ['可能是资源不足导致项目延期。', '资源不足导致项目延期 [[cause:S1]]'],
    ['资源不足没有导致项目延期。', '资源不足导致项目延期 [[cause:S1]]'],
    ['资源不足导致项目延期吗？', '资源不足导致项目延期 [[cause:S1]]'],
    ['资源不足导致项目延期。', '资源不足导致项目延期 [[cause:S2]]'],
  ])
    assert.equal(parse(speech, row).kind, 'conclusion');
});
test('Result headings accept a reason after a speech pause and reject reversed or speculative edges', () => {
  const kind = (speech, outcome, reason) =>
    evidence
      .parseClaims(
        '## 复盘\n### ' + outcome + '\n- ' + reason + ' [[cause:S1]]',
        [{ id: 'x', start_ms: 0, text: speech }],
        true,
        { verifyRelations: true },
      )[1]
      .at(-1).kind;
  assert.equal(kind('整体还是收缩了。因为预算有限。', '整体收缩', '预算有限'), 'cause');
  assert.equal(kind('整体还是收缩了。因为预算有限。', '预算有限', '整体收缩'), 'conclusion');
  assert.equal(kind('整体还是收缩了。可能因为预算有限。', '整体收缩', '预算有限'), 'conclusion');
  assert.equal(kind('整体还是收缩了？因为预算有限？', '整体收缩', '预算有限'), 'conclusion');
});
test('Headings can carry evidence and a reason can refer to a custom heading', () => {
  const src = { id: 's', text: '计划延期。因为资源紧张。', start_ms: 1000 };
  const [markdown, claims] = evidence.parseClaims(
    '# 计划延期 [[conclusion:S1]]\n- 因为资源紧张。 [[cause:S1]]',
    [src],
    true,
    { verifyRelations: true },
  );
  assert.doesNotMatch(markdown, /\[\[/);
  assert.equal(claims[0].text, '计划延期');
  assert.equal(claims[0].sources[0].segment_id, 's');
  assert.equal(claims[1].kind, 'cause');
});
test('核心结论与原因问题重复引用时，只在对应的小节内定位唯一原文', () => {
  const source = { id: 's', text: '先用现成模型打分，回来做测试。', start_ms: 1000 };
  const row = '- 先用现成模型打分。 [[conclusion:S1]]';
  const [markdown, claims] = evidence.parseClaims(
    ['## 核心结论', row, '## 议题讨论', '### 底包为何先用现成模型打分', row].join('\n'),
    [source],
    true,
    { verifyRelations: true },
  );
  evidence.resolveClaims(claims, [source], markdown);
  assert.deepEqual(
    claims.map((claim) => claim.detached),
    [false, false],
  );
  assert.equal(claims[1].kind, 'conclusion');
  evidence.resolveClaims(claims, [source], markdown + '\n' + claims[1].line);
  assert.deepEqual(
    claims.map((claim) => claim.detached),
    [false, true],
  );
});
test('Markdown table headers hide protocol markers without moving the row reference', () => {
  const raw = '| 预算 | 经费 | [[conclusion:S1]]\n|---|---|\n| 项目 | 1000 | [[conclusion:S1]]';
  const [text, claims] = evidence.parseClaims(raw, [{ id: 's', text: '预算1000', start_ms: 1000 }]);
  assert.equal(text.split('\n')[0], '| 预算 | 经费 |');
  assert.equal(claims.length, 1);
  assert.equal(claims[0].sources[0].segment_id, 's');
});
test('Custom headings never trigger extra prose or inferred citations', () => {
  const source = { id: 's', text: '资源可能不足，导致交付延期。', start_ms: 0 };
  const raw =
    '## 重要进度\n- 交付状态 [[conclusion:S1]]\n## 议题讨论\n### 交付进度\n- 可用资源不足，交付延期。';
  const [markdown, claims] = evidence.parseClaims(raw, [source], true, { verifyRelations: true });
  assert.equal(markdown, raw.replace(' [[conclusion:S1]]', ' 〔00:00〕'));
  assert.equal(claims.length, 2);
  assert.deepEqual(claims[1].sources, []);
});
test('Accepted multiline suggestions retain their source only for a unique matching note', () => {
  const [claim] = evidence.resolveClaims(
    [{ text: '项目进度\n周五复核', sources: [] }],
    [],
    '- 项目进度\n  周五复核',
    true,
  );
  assert.equal(claim.detached, false);
  for (const md of ['- 项目进度\n周三复核', '- 项目进度\n周五复核\n- 项目进度\n周五复核']) {
    assert.equal(evidence.resolveClaims([claim], [], md, true)[0].detached, true);
  }
});
test('Audio checkpoints survive reopening, silence gaps and rolled chunks preserve PCM', async (t) => {
  const { root, store } = setup(t);
  store.settings = { ...store.settings, audio: { ...store.settings.audio, chunk_seconds: 1 } };
  store.createMeeting({
    meeting_id: 'audio',
    title: 'Audio',
    language: 'zh',
    refined_model_id: 'test',
  });
  const samples = Buffer.alloc(32000);
  for (let i = 0; i < 16000; i++)
    samples.writeInt16LE(Math.round(Math.sin(i * 0.08) * 12000), i * 2);
  store.appendAudio('audio', 'mic', samples, 16000, 0);
  assert.equal(
    JSON.parse(fs.readFileSync(path.join(root, 'meetings/audio/manifest.json'))).tracks.mic.samples,
    16000,
  );
  store.closeAudioSessions();
  store.appendAudio('audio', 'mic', samples, 16000, 2000);
  await store.finishMeeting('audio', 3000);
  const audio = store.audioFiles('audio').playback.mic,
    info = wavInfo(audio),
    bytes = fs.readFileSync(audio).subarray(info.offset);
  assert.equal(info.samples, 48000);
  assert.deepEqual(bytes.subarray(0, 32000), samples);
  assert.deepEqual(bytes.subarray(32000, 64000), Buffer.alloc(32000));
  assert.deepEqual(bytes.subarray(64000), samples);
  assert.equal(store.readManifest('audio').closed, true);
  assert.equal(store.recordedDurationMs('audio'), 3000);
  assert.equal(store.audioFiles('audio').mic.length, 3);
});
test('占位发言在搜索和文本导出中使用中性称呼，JSON 和人工同名保持不变', async (t) => {
  const { store } = setup(t);
  const meeting_id = store.createMeeting({
    title: '发言',
    language: 'zh',
    refined_model_id: 'test',
  }).id;
  store.saveSegment({
    meeting_id,
    segment_id: 'quote',
    version: 'live',
    speaker: 'spk-1',
    track: 'mix',
    start_ms: 0,
    end_ms: 1000,
    text: '讨论时间',
  });
  store.setStatus(meeting_id, 'ready');
  const handlers = createExportHandlers({ store, tasks: new TaskRegistry() });
  const read = async (format, locale) =>
    fs.readFileSync(
      (await handlers['meeting.export']({ meeting_id, format, locale })).path,
      'utf8',
    );
  const snippet = () => store.searchMeetings('讨论时间')[0].snippets[0].speaker_name;
  assert.equal(snippet(), '');
  assert.match(await read('txt'), /说话人: 讨论时间/);
  assert.match(await read('srt', 'en'), /Speaker: 讨论时间/);
  assert.match(await read('md', 'ja'), /話者: 讨论时间/);
  assert.equal(JSON.parse(await read('json')).segments[0].speaker_name, 'Unknown speaker');
  const meeting = store.getMeeting(meeting_id);
  meeting.summary = {
    data: {
      language: 'zh',
      claims: [{ kind: 'cause', text: '结果', sources: [evidence.snapshot(meeting.segments[0])] }],
    },
  };
  assert.match(
    require('./worker-exports.cjs').causeAppendix(meeting, '', false),
    /说话人 · 讨论时间/,
  );
  store.renameSpeaker(meeting_id, 'spk-1', 'Unknown speaker', true);
  assert.equal(snippet(), 'Unknown speaker');
  assert.match(await read('txt'), /Unknown speaker: 讨论时间/);
});
test('Exports create interoperable DOCX and ZIP64, and reject foreign paths', async (t) => {
  const { root, store } = setup(t),
    tasks = new TaskRegistry(),
    handlers = createExportHandlers({ store, tasks });
  store.createMeeting({
    meeting_id: 'export',
    title: '测试<标题>',
    language: 'zh',
    refined_model_id: 'test',
  });
  store.saveSegment({
    meeting_id: 'export',
    segment_id: 'one',
    start_ms: 0,
    end_ms: 1000,
    text: '测试 <script>alert(1)</script> 😀',
  });
  for (const content of ['notes', 'mynotes', 'analysis'])
    await assert.rejects(
      handlers['meeting.export']({ meeting_id: 'export', content, format: 'json' }),
      /Unsupported document export format/,
    );
  const docx = await handlers['meeting.export']({ meeting_id: 'export', format: 'docx' });
  assert.match(readArchive(docx.path).files['word/document.xml'], /&lt;script&gt;/);
  const read = t.mock.method(store, 'getMeeting');
  const bundle = await handlers['meeting.bundle']({ meeting_id: 'export' });
  assert.equal(read.mock.callCount(), 1);
  assert.equal(bundle.recording_included, false);
  assert.match(Object.values(readArchive(bundle.path).files).join('\n'), /测试/);
  const html = await handlers['meeting.export']({ meeting_id: 'export', format: 'pdf' });
  assert.equal(html.print_pdf, true);
  assert.doesNotMatch(fs.readFileSync(html.path, 'utf8'), /<script>/);
  const outside = path.join(root, 'outside.txt');
  fs.writeFileSync(outside, 'secret');
  const link = path.join(root, 'meetings/export/exports/escape.txt');
  fs.symlinkSync(outside, link);
  await assert.rejects(
    handlers['meeting.bundle-files']({
      meeting_id: 'export',
      files: [{ path: link, name: 'escape.txt' }],
    }),
    /Invalid archive source/,
  );
  const meeting = store.getMeeting('export');
  const [markdown, claims] = evidence.parseClaims(
    '## 议题讨论\n### 上线推迟\n- 缺少测试资源 [[cause:S1]]',
    meeting.segments,
  );
  store.saveSummary('export', { markdown, claims, language: 'zh' }, markdown);
  for (const format of ['md', 'txt', 'pdf', 'docx']) {
    const output = async (content) => {
      const file = (await handlers['meeting.export']({ meeting_id: 'export', format, content }))
        .path;
      return format === 'docx'
        ? readArchive(file).files['word/document.xml']
        : fs.readFileSync(file, 'utf8');
    };
    const minutes = await output('notes');
    const analysis = await output('analysis');
    assert.match(minutes, /议题讨论/);
    assert.doesNotMatch(minutes, /原因分析|alert/);
    assert.match(analysis, /原因分析/);
    assert.match(analysis, /alert/);
    assert.doesNotMatch(analysis, /议题讨论/);
  }
  const collision = await handlers['meeting.export']({ meeting_id: 'export', format: 'docx' });
  assert.notEqual(collision.path, docx.path);
  store.saveSummary(
    'export',
    { markdown: '## ملخص الاجتماع', claims, language: 'ar' },
    '## ملخص الاجتماع',
  );
  const pdf = await handlers['meeting.export']({
    meeting_id: 'export',
    content: 'notes',
    format: 'pdf',
  });
  assert.match(fs.readFileSync(pdf.path, 'utf8'), /<html lang="ar" dir="rtl">/);
  const arabicAnalysis = await handlers['meeting.export']({
    meeting_id: 'export',
    content: 'analysis',
    format: 'docx',
  });
  assert.match(
    readArchive(arabicAnalysis.path).files['word/document.xml'],
    /<w:bidi\/>.*تحليل الأسباب/,
  );
});
test('Exports accept imported long filenames and produce portable archive names', async (t) => {
  const { store } = setup(t),
    handlers = createExportHandlers({ store, tasks: new TaskRegistry() }),
    title = 'a'.repeat(251) + '.wav';
  store.createMeeting({
    meeting_id: 'portable-export',
    title,
    language: 'en',
    refined_model_id: 'test',
  });
  store.saveSegment({
    meeting_id: 'portable-export',
    segment_id: 'one',
    start_ms: 0,
    end_ms: 1000,
    text: 'Kept transcript',
  });
  const first = await handlers['meeting.export']({ meeting_id: 'portable-export', format: 'md' }),
    second = await handlers['meeting.export']({ meeting_id: 'portable-export', format: 'md' });
  assert.notEqual(first.path, second.path);
  assert.ok(Buffer.byteLength(path.basename(first.path)) <= 255);
  assert.equal(fs.readFileSync(first.path, 'utf8').split('\n')[0], '# ' + title);
  for (const name of ['CON', 'LPT¹.notes', 'nul\u0000:name. ', '汉😀'.repeat(60)]) {
    store.updateMeeting('portable-export', { title: name });
    const archive = await handlers['meeting.bundle']({ meeting_id: 'portable-export' }),
      contents = readArchive(archive.path);
    assert.equal(contents.names.length, 2);
    for (const body of Object.values(contents.files)) assert.match(body, /Kept transcript/);
    if (name.startsWith('汉'))
      assert.ok(contents.names.every((filename) => filename.startsWith('汉😀')));
    for (const filename of [path.basename(archive.path), ...contents.names]) {
      assert.ok(Buffer.byteLength(filename) <= 255);
      assert.equal(filename, filename.toWellFormed());
      assert.doesNotMatch(filename, /[<>:"/\\|?*\x00-\x1f]/);
      assert.doesNotMatch(filename, /^(CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³])(?:\.|$)/i);
    }
  }
});
test('A stale correction rolls back edits and remembered terms together', (t) => {
  const { store } = setup(t);
  store.createMeeting({
    meeting_id: 'atomic',
    title: 'Atomic',
    language: 'zh',
    refined_model_id: 'test',
  });
  store.saveSegment({
    meeting_id: 'atomic',
    segment_id: 's',
    start_ms: 0,
    end_ms: 1000,
    text: '错词',
  });
  assert.throws(
    () =>
      store.transcriptCorrection('atomic', {
        action: 'replace',
        find: '错词',
        replacement: '正确',
        remember: { workspace_id: '', post_replace: true },
        matches: [
          { segment_id: 's', text: '陈旧内容', version: 'live', revision: 0, occurrences: [0] },
        ],
      }),
    (error) => error.code === 'error.transcript_conflict',
  );
  assert.deepEqual(store.workspaceTerms(''), []);
  assert.equal(store.getMeeting('atomic', true).segments[0].text, '错词');
  assert.throws(
    () =>
      store.createMeeting({
        meeting_id: '../escape',
        title: 'x',
        language: 'zh',
        refined_model_id: 'test',
      }),
    /Invalid meeting id/,
  );
});
test('Speaker profiles retain ownership and shared sample files until the final reference', (t) => {
  const { root, store } = setup(t),
    profile = store.ensureSpeakerProfile('张三'),
    directory = path.join(root, 'speaker-profiles', profile.id);
  fs.mkdirSync(directory);
  const audio = path.join(directory, 'sample.wav');
  fs.writeFileSync(audio, 'fixture');
  store.saveSpeakerProfileSample('张三', [1, 2, 3], 'source-1', profile.id, audio, 1000);
  store.saveSpeakerProfileSample('张三', [1, 2, 3], 'source-2', profile.id, audio, 1000);
  assert.throws(
    () => store.saveSpeakerProfileSample('李四', [1, 2, 3], 'source-1'),
    (error) => error.code === 'error.voice_sample_owned',
  );
  const samples = store.listSpeakerProfileSamples(profile.id);
  store.deleteSpeakerProfileSample(profile.id, samples[0].id);
  assert.equal(fs.existsSync(audio), true);
  store.deleteSpeakerProfileSample(profile.id, samples[1].id);
  assert.equal(fs.existsSync(audio), false);
  assert.equal(store.speakerProfile(profile.id).sample_count, 0);
});
test('Audio mixing stays responsive and cancellation removes partial output without altering saved tracks', async (t) => {
  const { store } = setup(t),
    { wavHeader } = require('./store-audio.cjs');
  store.createMeeting({
    meeting_id: 'mix',
    title: 'Mix',
    language: 'zh',
    refined_model_id: 'test',
  });
  const original = Buffer.alloc(16000 * 2 * 60);
  for (let i = 0; i < original.length / 2; i++)
    original.writeInt16LE(Math.round(Math.sin(i * 0.08) * 12000), i * 2);
  for (const track of ['mic', 'system'])
    fs.writeFileSync(
      store.checkedAudioPath('mix', 'playback-' + track + '.wav'),
      Buffer.concat([wavHeader(original.length), original]),
    );
  const target = store.checkedAudioPath('mix', 'playback-mix.wav'),
    previous = Buffer.from('previous output is preserved');
  fs.writeFileSync(target, previous);
  const control = new TaskControl();
  let turns = 0;
  const heartbeat = setInterval(() => turns++, 1);
  try {
    await assert.rejects(
      store.buildMix('mix', () => control.cancel(), { signal: control.signal, control }),
      /cancelled/,
    );
  } finally {
    clearInterval(heartbeat);
  }
  assert.ok(turns > 0);
  assert.deepEqual(fs.readFileSync(target), previous);
  assert.equal(fs.existsSync(target + '.tmp'), false);
  for (const track of ['mic', 'system']) {
    const file = store.checkedAudioPath('mix', 'playback-' + track + '.wav');
    assert.deepEqual(fs.readFileSync(file).subarray(44), original);
    fs.writeFileSync(file, Buffer.concat([wavHeader(32000), original.subarray(0, 32000)]));
  }
  await store.buildMix('mix');
  assert.equal(wavInfo(target).samples, 16000);
});
test('Legacy column order, segment keys and inline correction undo migrate without data loss', (t) => {
  const { DatabaseSync } = require('node:sqlite'),
    { schema } = require('./schema.cjs');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'brevia-schema-test-')),
    db = new DatabaseSync(path.join(root, 'brevia.db'));
  db.exec(schema);
  db.exec('ALTER TABLE speakers DROP COLUMN profile_id');
  db.exec('DROP TABLE segments');
  const oldSegments = schema
    .match(/CREATE TABLE IF NOT EXISTS segments \([\s\S]*?\n\);/)[0]
    .replace(/PRIMARY KEY\s*\(meeting_id,\s*id,\s*version\)/, 'PRIMARY KEY(id,version)');
  db.exec(oldSegments);
  db.prepare(
    "INSERT INTO meetings(id,title,language,refined_model_id,status,created_at) VALUES('old','Old','zh','test','ready','2020-01-01')",
  ).run();
  db.prepare(
    "INSERT INTO segments(id,meeting_id,version,track,start_ms,end_ms,speaker,text) VALUES('one','old','live','mic',0,1000,'spk-1','修改后')",
  ).run();
  const before = { id: 'one', version: 'live', revision: 0, text: '修改前' },
    after = { ...before, text: '修改后' };
  db.prepare('INSERT INTO transcript_corrections VALUES(?,?)').run(
    'old',
    JSON.stringify({
      rules: [],
      undo: { entries: [{ before, after }], count: 1 },
      summary_stale: false,
      stale_translations: [],
      revision: 1,
      document_undo: { notes: { before: 'before', after: 'after', count: 1 } },
    }),
  );
  db.close();
  const store = new Store(root);
  t.after(() => {
    store.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  assert.deepEqual(store.undoEntries('old', 'transcript'), [{ before, after }]);
  assert.equal(store.correctionState('old').undo.entries, undefined);
  assert.equal(store.undoEntries('old', 'notes')[0].before, 'before');
  store.setSegmentSpeaker('old', 'one', 'manual', null, '人工');
  assert.deepEqual(store.getMeeting('old', true).speakers, [
    { id: 'manual', name: '人工', profile_id: null, locked: 1 },
  ]);
  store.createMeeting({
    meeting_id: 'new',
    title: 'New',
    language: 'zh',
    refined_model_id: 'test',
  });
  store.saveSegment({
    meeting_id: 'new',
    segment_id: 'one',
    text: '另一场同编号',
    start_ms: 0,
    end_ms: 1000,
  });
  assert.equal(store.currentSegments('old')[0].text, '修改后');
  assert.equal(store.currentSegments('new')[0].text, '另一场同编号');
});
test('Workspace terminology searches historical spelling and survives workspace restoration', (t) => {
  const { store } = setup(t),
    workspace = store.createWorkspace({ name: 'Audio' });
  store.createMeeting({
    meeting_id: 'terms',
    title: 'Terms',
    language: 'zh',
    refined_model_id: 'test',
    workspace_id: workspace.id,
  });
  store.saveSegment({
    meeting_id: 'terms',
    segment_id: 'one',
    text: '我们使用北威亚',
    start_ms: 0,
    end_ms: 1000,
  });
  const term = {
    workspace_id: workspace.id,
    wrong: '北威亚',
    correct: 'Brevia',
    post_replace: false,
    hotword: false,
  };
  store.writeWorkspaceTerm(term);
  assert.equal(
    store.searchMeetings('我们使用Brevia')[0].snippets[0].matched_term,
    '我们使用北威亚',
  );
  store.writeWorkspaceTerm({ ...term, post_replace: true, hotword: true });
  const event = {
    meeting_id: 'terms',
    segment_id: 'two',
    text: '测试北威亚',
    start_ms: 1000,
    end_ms: 2000,
  };
  store.saveSegment(event);
  assert.equal(event.text, '测试Brevia');
  assert.equal(event.asr_text, '测试北威亚');
  store.deleteWorkspace(workspace.id);
  assert.equal(store.meetingExists('terms'), false);
  store.softDelete('terms', true);
  assert.equal(store.getMeeting('terms').workspace_id, workspace.id);
  assert.equal(store.getWorkspace(workspace.id).meeting_count, 1);
});
test('WAV parsing accepts system extensible PCM16 and rejects malformed or float subtypes', (t) => {
  const { root } = setup(t),
    { wavHeader } = require('./store-audio.cjs'),
    file = path.join(root, 'extensible.wav');
  // 取自 macOS afconvert 实际 Opus 转换输出的 40 字节 fmt 头。
  const systemFormat = Buffer.from(
    'feff0100803e0000007d00000200100016001000040000000100000000001000800000aa00389b71',
    'hex',
  );
  const chunk = (name, data, declared = data.length) => {
    const header = Buffer.alloc(8);
    header.write(name);
    header.writeUInt32LE(declared, 4);
    return Buffer.concat([header, data, Buffer.alloc(data.length % 2)]);
  };
  const write = (format, declared) => {
    const body = Buffer.concat([
        Buffer.from('WAVE'),
        chunk('fmt ', format, declared),
        chunk('JUNK', Buffer.from([1, 2, 3])),
        chunk('data', Buffer.alloc(32)),
      ]),
      header = Buffer.alloc(8);
    header.write('RIFF');
    header.writeUInt32LE(body.length, 4);
    fs.writeFileSync(file, Buffer.concat([header, body]));
  };
  write(systemFormat);
  const info = wavInfo(file);
  assert.equal(info.channels, 1);
  assert.equal(info.sampleRate, 16000);
  assert.equal(info.samples, 16);
  assert.equal(info.bytes, 32);
  for (const mutate of [
    (format) => format.writeUInt32LE(3, 24),
    (format) => format.writeUInt16LE(24, 18),
    (format) => format.writeUInt16LE(21, 16),
    (format) => format.writeUInt16LE(24, 16),
    (format) => format.writeUInt16LE(32, 14),
    (format) => format.writeUInt16LE(1, 12),
    (format) => format.writeUInt32LE(0, 4),
    (format) => format.writeUInt8(0, 39),
  ]) {
    const invalid = Buffer.from(systemFormat);
    mutate(invalid);
    write(invalid);
    assert.throws(() => wavInfo(file), /PCM16|format chunk/);
  }
  write(systemFormat.subarray(0, 38));
  assert.throws(() => wavInfo(file), /extensible PCM16/);
  write(systemFormat, 1000);
  assert.throws(() => wavInfo(file), /Invalid WAV format chunk/);
  fs.writeFileSync(file, Buffer.concat([wavHeader(32), Buffer.alloc(32)]));
  assert.equal(wavInfo(file).samples, 16);
  const floating = fs.readFileSync(file);
  floating.writeUInt16LE(3, 20);
  fs.writeFileSync(file, floating);
  assert.throws(() => wavInfo(file), /Expected PCM WAV/);
});

test('默认术语只补齐一次，保留自定义释义', (t) => {
  const { store } = setup(t);
  assert.deepEqual(
    store.glossary().entries.map((entry) => entry.name),
    ['ASR', 'LLM', 'RAG'],
  );
  store.updateGlossary({ action: 'save', workspace_id: '', name: 'LLM', meaning: '自定义释义' });
  store.run("DELETE FROM app_meta WHERE key='glossary_examples_v1'");
  store.transaction(() => store.migrate());
  assert.equal(
    store.glossary().entries.find((entry) => entry.name === 'LLM').meaning,
    '自定义释义',
  );
  assert.equal(store.glossary().entries.length, 3);
});

test('术语编辑和删除保持作用域、别名及原文，重名修改回滚', (t) => {
  const { store } = setup(t);
  const ws = store.createWorkspace({ name: '词库编辑' });
  const m = store.createMeeting({
    title: '原文保留',
    language: 'zh',
    refined_model_id: 'test',
    workspace_id: ws.id,
  });
  store.run('INSERT INTO glossary_mentions(meeting_id,original) VALUES(?,?)', m.id, 'RY');
  store.updateGlossary({
    action: 'resolve',
    workspace_id: ws.id,
    meeting_id: m.id,
    original: 'RY',
    name: 'ROI',
    meaning: '旧定义',
  });
  store.updateGlossary({ action: 'save', workspace_id: '', name: 'ROI', meaning: '全局定义' });
  store.updateGlossary({
    action: 'edit',
    workspace_id: ws.id,
    original_name: 'ROI',
    name: 'ROAS',
    meaning: '新定义',
  });
  assert.equal(store.glossary().mentions[0].name, 'ROAS');
  assert.equal(store.glossary().mentions[0].original, 'RY');
  assert.equal(store.glossaryContext(m, 'RY')[0].name, 'ROAS');
  assert.equal(store.glossaryContext(m, 'RY')[0].meaning, '新定义');
  store.updateGlossary({
    action: 'save',
    workspace_id: ws.id,
    name: '保留项',
    meaning: '不能覆盖',
  });
  assert.throws(() =>
    store.updateGlossary({
      action: 'edit',
      workspace_id: ws.id,
      original_name: 'ROAS',
      name: '保留项',
      meaning: '覆盖',
    }),
  );
  assert.equal(store.glossaryContext(m, 'RY')[0].name, 'ROAS');
  assert.equal(store.glossary().entries.find((e) => e.name === '保留项').meaning, '不能覆盖');
  store.updateGlossary({ action: 'delete', workspace_id: ws.id, name: 'ROAS' });
  assert.equal(store.glossary().mentions.length, 0);
  assert.equal(store.glossaryContext(m, 'RY').length, 0);
  assert.equal(
    store.one('SELECT original FROM glossary_mentions WHERE meeting_id=?', m.id).original,
    'RY',
  );
  assert.equal(store.glossary().entries.find((e) => e.name === 'ROI').meaning, '全局定义');
  store.updateGlossary({ action: 'delete', workspace_id: '', name: 'ASR' });
  assert.ok(!store.glossary().entries.some((e) => e.name === 'ASR'));
});

test('术语匹配仅使用本工作区和全局定义，挂起词可确认、恢复及清空', async (t) => {
  const { store } = setup(t);
  const ws = store.createWorkspace({ name: '术语验证' });
  const m = store.createMeeting({
    title: 'test',
    workspace_id: ws.id,
    language: 'zh',
    refined_model_id: 'test',
  });
  store.updateGlossary({ action: 'save', workspace_id: '', name: 'ACD', meaning: '平均通话时长' });
  const source = 'A C D 和小蓝盒';
  store.saveSegment({
    meeting_id: m.id,
    segment_id: 'glossary-source',
    start_ms: 3100,
    end_ms: 5100,
    text: source,
  });
  assert.deepEqual(store.glossarySource({ meeting_id: m.id, original: '小蓝盒' }), {
    text: source,
    start_ms: 3100,
    end_ms: 5100,
    audio_path: null,
  });
  assert.equal(store.glossarySource({ meeting_id: m.id, original: '不存在' }), null);
  const run = () =>
    require('./glossary-analysis.cjs').analyzeTerms(
      { store, emit() {} },
      { ...m, segments: [{ text: source }] },
      source,
      { context_size: 8192 },
      async () =>
        JSON.stringify({
          terms: [
            { original: 'A C D', match: 'ACD', quote: source },
            { original: '小蓝盒', match: null, quote: source },
            { original: '不存在', match: null },
          ],
        }),
      new TaskControl(),
    );
  await run();
  let mentions = store.glossary().mentions;
  assert.equal(mentions.length, 2);
  assert.equal(mentions.find((x) => x.original === 'A C D').name, null);
  assert.equal(mentions.find((x) => x.original === 'A C D').suggestion, 'ACD');
  store.updateGlossary({
    action: 'resolve',
    meeting_id: m.id,
    original: 'A C D',
    name: 'ACD',
    meaning: '平均通话时长',
    workspace_id: '',
  });
  assert.equal(
    store.glossaryDocument({ ...m, summary: { data: { markdown: 'A C D；XA C DY' } } }).summary.data
      .markdown,
    'ACD；XA C DY',
  );
  const markdown =
    'A C D [A C D](https://example.com/A C D) `A C D` ``A C D`` https://example.com/A%20C%20D\n[id]: https://example.com/A C D\n```\nA C D\n```';
  assert.equal(
    store.glossaryDocument({ ...m, summary: { data: { markdown } } }).summary.data.markdown,
    markdown.replace(/^A C D/, 'ACD'),
  );
  const { replaceGlossaryMarkdown } = require('../../frontend/glossary-markdown.js');
  assert.equal(
    replaceGlossaryMarkdown('ACD https://example.com/ACD', [{ original: 'ACD', name: '新名' }]),
    '新名 https://example.com/ACD',
  );
  assert.equal(
    replaceGlossaryMarkdown('旧词', [{ original: '旧词', name: 'A*[B](C)<D>&E' }]),
    'A\\*\\[B\\]\\(C\\)\\<D\\>&amp;E',
  );
  for (const [name, escaped] of [
    ['---', '\\-\\-\\-'],
    ['1. item', '1\\. item'],
    ['+ item', '\\+ item'],
    ['===', '\\=\\=\\='],
  ])
    assert.equal(replaceGlossaryMarkdown('旧词', [{ original: '旧词', name }]), escaped);
  store.updateGlossary({
    action: 'resolve',
    meeting_id: m.id,
    original: '小蓝盒',
    name: '蓝盒',
    meaning: '项目代号',
    workspace_id: ws.id,
  });
  store.updateGlossary({ action: 'dismiss', meeting_id: m.id, original: 'A C D' });
  await run();
  assert.deepEqual(
    store.glossary().mentions.map((x) => x.name),
    ['蓝盒'],
  );
  store.run('INSERT INTO glossary_mentions(meeting_id,original) VALUES(?,?)', m.id, '待确认');
  store.updateGlossary({ action: 'clear' });
  assert.deepEqual(
    store.glossary().mentions.map((x) => x.original),
    ['小蓝盒'],
  );
});

test('RY 首次建议 ROI 须确认，确认别名仅在语义匹配时复用', async (t) => {
  const { store } = setup(t);
  const meeting = store.createMeeting({
    title: '投放复盘',
    language: 'zh',
    refined_model_id: 'test',
  });
  const text = '投放成本100，收入120，RY为1.2。';
  store.saveSegment({
    meeting_id: meeting.id,
    segment_id: 'ry-source',
    start_ms: 0,
    end_ms: 1000,
    text,
  });
  let result = {
    original: 'RY',
    suggestion: 'ROI',
    meaning: '投资回报率',
    reason: '讨论投放成本与收入',
    quote: text,
  };
  const scan = () =>
    require('./glossary-analysis.cjs').analyzeTerms(
      { store, emit() {} },
      { ...meeting, segments: [{ text }] },
      text,
      { context_size: 8192 },
      async () => JSON.stringify({ terms: [result, { original: '不存在', suggestion: 'ABC' }] }),
      new TaskControl(),
    );
  await scan();
  assert.equal(store.glossary().mentions.length, 1);
  let term = store.glossary().mentions[0];
  assert.equal(term.name, null);
  assert.equal(term.suggestion, 'ROI');
  assert.equal(term.suggestion_meaning, '投资回报率');
  store.updateGlossary({
    action: 'resolve',
    meeting_id: meeting.id,
    original: 'RY',
    workspace_id: 'public',
    name: 'ROI',
    meaning: '投资回报率',
  });
  const second = store.createMeeting({
    title: '另一会议',
    language: 'zh',
    refined_model_id: 'test',
  });
  store.saveSegment({
    meeting_id: second.id,
    segment_id: 'another',
    start_ms: 0,
    end_ms: 1000,
    text,
  });
  result = { original: 'RY', match: 'ROI' };
  await require('./glossary-analysis.cjs').analyzeTerms(
    { store, emit() {} },
    { ...second, segments: [{ text }] },
    text,
    { context_size: 8192 },
    async () => JSON.stringify({ terms: [result] }),
    new TaskControl(),
  );
  assert.equal(store.glossary().mentions.find((m) => m.meeting_id === second.id).name, 'ROI');
  assert.ok(
    store.glossaryContext(second, text).some((t) => t.original === 'RY' && t.name === 'ROI'),
  );

  store.updateGlossary({ action: 'dismiss', meeting_id: second.id, original: 'RY' });
  await scan();
  assert.equal(store.glossary().mentions.filter((m) => m.meeting_id === second.id).length, 0);
});

test('术语含义局部核对保留原话、无关条目及并发人工改稿', async (t) => {
  const { store } = setup(t);
  const meeting = store.createMeeting({
    title: '核对ROI',
    language: 'zh',
    refined_model_id: 'test',
  });
  const text = 'CAPITAL 成本100，收入120，RY为1.2，还没确定是否扩大投放。';
  store.saveSegment({
    meeting_id: meeting.id,
    segment_id: 'source',
    start_ms: 0,
    end_ms: 1000,
    text,
  });
  store.run('INSERT INTO glossary_mentions(meeting_id,original) VALUES(?,?)', meeting.id, 'RY');
  store.updateGlossary({
    action: 'resolve',
    meeting_id: meeting.id,
    original: 'RY',
    workspace_id: 'public',
    name: 'ROI',
    meaning: '投资回报率',
  });
  const claim = {
    id: 'c1',
    kind: 'conclusion',
    text: 'RY为1.2。',
    line: '- RY为1.2。',
    sources: [{ text, start_ms: 0, segment_id: 'source' }],
  };
  const before = {
    markdown: `## 摘要

- RY为1.2。
- 下周复盘。`,
    claims: [claim],
  };
  store.saveSummary(meeting.id, before, '');
  // 校对后正文只剩 CAPITAL，之前确认过的 API 释义不能随 RY 一起送去复核。
  store.run('INSERT INTO glossary_mentions(meeting_id,original) VALUES(?,?)', meeting.id, 'API');
  store.updateGlossary({
    action: 'resolve',
    meeting_id: meeting.id,
    original: 'API',
    workspace_id: 'public',
    name: 'API',
    meaning: '旧术语释义',
  });
  const { reviewGlossary } = require('./glossary-review.cjs');
  const generate = async (_options, prompt = '') =>
    JSON.stringify(
      prompt.startsWith('Verify')
        ? { supported: true, quote: text }
        : { updates: [{ id: 'c1', text: 'ROI为1.2，尚未确定扩大投放。' }] },
    );
  const result = await reviewGlossary(
    { store },
    { meeting_id: meeting.id, original: 'RY' },
    async (options, prompt) => {
      assert.doesNotMatch(prompt, /旧术语释义/);
      return generate(options, prompt);
    },
    new TaskControl(),
  );
  assert.ok(result.summary.markdown.includes('尚未确定扩大投放'));
  assert.ok(result.summary.markdown.includes('- 下周复盘。'));
  assert.equal(result.summary.claims[0].sources[0].text, text);
  assert.ok(result.summary.claims[0].text.includes('RY'));
  store.saveSummary(meeting.id, before, '');
  const ignored = await reviewGlossary(
    { store },
    { meeting_id: meeting.id, original: 'RY' },
    async () => {
      store.saveSummary(meeting.id, { ...before, markdown: '人工改稿' }, '');
      return generate();
    },
    new TaskControl(),
  );
  assert.deepEqual(ignored, {});
  assert.equal(store.getMeeting(meeting.id, true).summary.data.markdown, '人工改稿');
  store.saveSummary(meeting.id, before, '');
  const destination = store.createWorkspace({ name: '另一个语义环境' });
  let reviewCalls = 0;
  const moved = await reviewGlossary(
    { store },
    { meeting_id: meeting.id, original: 'RY' },
    async (...args) => {
      reviewCalls++;
      store.run('UPDATE meetings SET workspace_id=? WHERE id=?', destination.id, meeting.id);
      return generate(...args);
    },
    new TaskControl(),
  );
  assert.deepEqual(moved, {});
  assert.equal(reviewCalls, 1);
  assert.equal(store.getMeeting(meeting.id, true).summary.data.markdown, before.markdown);
});

test('工作区别名覆盖全局，局部核对拒绝否定翻转', async (t) => {
  const { store } = setup(t);
  const meeting = store.createMeeting({ title: 'RY', language: 'zh', refined_model_id: 'test' });
  const text = '这批投放的RY没有跑正，下周再看。';
  store.saveSegment({ meeting_id: meeting.id, segment_id: 's1', start_ms: 0, end_ms: 1000, text });
  store.run('INSERT INTO glossary_mentions(meeting_id,original) VALUES(?,?)', meeting.id, 'RY');
  store.updateGlossary({
    action: 'resolve',
    meeting_id: meeting.id,
    original: 'RY',
    workspace_id: '',
    name: 'ROI',
    meaning: '投资回报率',
  });
  const before = {
    markdown: '- RY没有跑正。',
    claims: [
      {
        id: 'c1',
        kind: 'conclusion',
        text: 'RY没有跑正。',
        line: '- RY没有跑正。',
        sources: [{ text, start_ms: 0 }],
      },
    ],
  };
  store.saveSummary(meeting.id, before, '');
  const result = await require('./glossary-review.cjs').reviewGlossary(
    { store },
    { meeting_id: meeting.id, original: 'RY' },
    async () =>
      JSON.stringify({
        updates: [{ id: 'c1', text: 'ROI已经跑正。' }],
        supported: true,
        quote: text,
      }),
    new TaskControl(),
  );
  assert.deepEqual(result, {});
  assert.equal(store.getMeeting(meeting.id, true).summary.data.markdown, before.markdown);
  store.updateGlossary({
    action: 'save',
    workspace_id: 'public',
    name: 'Retail Yield',
    meaning: '内部项目名称',
  });
  store.run(
    'INSERT INTO glossary_aliases(scope,original,name) VALUES(?,?,?)',
    'public',
    'RY',
    'Retail Yield',
  );
  assert.equal(
    store.glossaryContext(meeting, text).find((t) => t.original === 'RY').name,
    'Retail Yield',
  );
  const next = store.createMeeting({ title: 'next', language: 'zh', refined_model_id: 'test' });
  store.saveSegment({ meeting_id: next.id, segment_id: 's2', start_ms: 0, end_ms: 1000, text });
  await require('./glossary-analysis.cjs').analyzeTerms(
    { store, emit() {} },
    { ...next, segments: [{ text }] },
    text,
    { context_size: 8192 },
    async () => JSON.stringify({ terms: [{ original: 'RY', match: 'ROI', quote: text }] }),
    new TaskControl(),
  );
  assert.equal(store.glossary().mentions.find((m) => m.meeting_id === next.id).name, null);
});

test('术语服务返回空对象时重试普通JSON，空候选数组与结构错误区分', async (t) => {
  const { store } = setup(t);
  const m = store.createMeeting({ title: '兼容JSON', language: 'zh', refined_model_id: 'test' });
  const text = '投放成本100，收入120，RY为1.2。';
  store.saveSegment({ meeting_id: m.id, segment_id: 's1', start_ms: 0, end_ms: 1000, text });
  const modes = [];
  const scan = (generate) => {
    store.run('DELETE FROM glossary_scans WHERE meeting_id=?', m.id);
    return require('./glossary-analysis.cjs').analyzeTerms(
      { store, emit() {} },
      { ...m, segments: [{ text }] },
      text,
      { context_size: 8192 },
      generate,
      new TaskControl(),
    );
  };
  await scan(async (_options, _prompt, request) => {
    modes.push(request.jsonMode);
    return request.jsonMode
      ? '{"terms":[{}]}'
      : JSON.stringify({
          terms: [
            {
              original: 'RY',
              suggestion: 'ROI',
              meaning: '投资回报率',
              reason: '投放回报语境',
              quote: text,
            },
          ],
        });
  });
  assert.deepEqual(modes, [true, false]);
  assert.equal(store.glossary().mentions.find((m) => m.original === 'RY').suggestion, 'ROI');
  let calls = 0;
  await scan(async () => {
    calls++;
    return '{"terms":[]}';
  });
  assert.equal(calls, 1);
  await assert.rejects(
    scan(async () => '{"terms":[{}]}'),
    /candidate spelling is missing/,
  );
  await assert.rejects(
    scan(async () => 'null'),
    /candidate spelling is missing/,
  );
});

test('术语输出截断时按原文边界拆分重试，保留取消支持', async (t) => {
  const { store } = setup(t);
  const m = store.createMeeting({ title: '长段术语', language: 'zh', refined_model_id: 'test' });
  const text = '讨论内部指标及投放成本。'.repeat(180);
  store.saveSegment({ meeting_id: m.id, segment_id: 's1', start_ms: 0, end_ms: 1000, text });
  let truncated = 0,
    completed = 0;
  await require('./glossary-analysis.cjs').analyzeTerms(
    { store, emit() {} },
    { ...m, segments: [{ text }] },
    text,
    { context_size: 8192 },
    async (_options, prompt) => {
      const part = prompt.split('\nTranscript:\n')[1];
      if (part.length > 600) {
        truncated++;
        throw new Error('Model response reached the output limit');
      }
      completed++;
      return '{"terms":[]}';
    },
    new TaskControl(),
  );
  assert.ok(truncated > 0);
  assert.ok(completed > 0, '相同拆分片段只扫描一次');
});

test('术语候选拒绝普通单字与错位原话，允许完整名词及已确认单字', async (t) => {
  const { store } = setup(t);
  const m = store.createMeeting({ title: '误报回归', language: 'zh', refined_model_id: 'test' });
  const first = '其实整体还是收缩了，因为预算有限。';
  const second = '其他确期也是各家单独定制的。';
  for (const [index, text] of [first, second].entries())
    store.saveSegment({
      meeting_id: m.id,
      segment_id: 's' + index,
      start_ms: index * 1000,
      end_ms: index * 1000 + 900,
      text,
    });
  const scan = (terms) =>
    require('./glossary-analysis.cjs').analyzeTerms(
      { store, emit() {} },
      {
        ...m,
        segments: [
          { text: first, start_ms: 0 },
          { text: second, start_ms: 1000 },
        ],
      },
      first + '\n' + second,
      { context_size: 8192 },
      async () => JSON.stringify({ terms }),
      new TaskControl(),
    );
  await scan([
    { original: '其', reason: '其本身无独立问题', quote: second },
    { original: '确期', suggestion: '续期', meaning: '保险续期业务', quote: second },
    { original: '预算', quote: '另一个不存在的预算片段' },
  ]);
  assert.deepEqual(
    store.glossary().mentions.map((m) => m.original),
    ['确期'],
  );
  assert.deepEqual(store.glossarySource({ meeting_id: m.id, original: '确期' }), {
    text: second,
    start_ms: 1000,
    end_ms: 1900,
    audio_path: null,
  });
  store.run(
    'INSERT INTO glossary_mentions(meeting_id,original,source_quote) VALUES(?,?,?)',
    m.id,
    '其',
    second,
  );
  assert.ok(!store.glossary().mentions.some((m) => m.original === '其'));
  assert.equal(store.glossarySource({ meeting_id: m.id, original: '其' }), null);
  store.run(
    'UPDATE glossary_mentions SET source_quote=? WHERE meeting_id=? AND original=?',
    '已被改掉的确期原话',
    m.id,
    '确期',
  );
  assert.equal(store.glossarySource({ meeting_id: m.id, original: '确期' }), null);
  store.updateGlossary({
    action: 'save',
    workspace_id: 'public',
    name: '熵',
    meaning: '不确定性度量',
  });
  const third = '熵是本次模型的度量指标。';
  store.saveSegment({
    meeting_id: m.id,
    segment_id: 's2',
    start_ms: 2000,
    end_ms: 2900,
    text: third,
  });
  await require('./glossary-analysis.cjs').analyzeTerms(
    { store, emit() {} },
    { ...m, segments: [first, second, third].map((text, i) => ({ text, start_ms: i * 1000 })) },
    third,
    { context_size: 8192 },
    async () => JSON.stringify({ terms: [{ original: '熵', match: '熵', quote: third }] }),
    new TaskControl(),
  );
  assert.equal(store.glossary().mentions.find((m) => m.original === '熵').name, '熵');
});

test('术语扫描拒绝句子、去重缩写，重复生成复用已扫描片段，确认后提示重新生成', async (t) => {
  const { store } = setup(t);
  const m = store.createMeeting({ title: '队列验收', language: 'zh', refined_model_id: 'test' });
  const text =
    '这个url指的是一个组。URL、u r l用于链接，前端的R Y是指标，RY需要核对。成本比较高。他一条1毛，咱们一条一分。我幺八幺九二幺幺八六幺八六八二。';
  store.saveSegment({ meeting_id: m.id, segment_id: 's1', start_ms: 2000, end_ms: 7000, text });
  const audio = require('node:path').join(store.meetingDir(m.id), 'audio/playback-mic.wav');
  require('node:fs').writeFileSync(audio, Buffer.alloc(44));
  const worker = { store, emit() {} };
  const meeting = () => ({
    ...store.getMeeting(m.id, true),
    segments: store.currentSegments(m.id),
  });
  let calls = 0;
  const generate = async () => {
    calls++;
    return JSON.stringify({
      terms: [
        '这个url指的是一个组',
        '成本比较高。他一条1毛，咱们一条一分',
        '我幺八幺九二幺幺八六幺八六八二',
        '前端的R Y',
        'URL',
        'u r l',
        'RY',
        'R Y',
      ].map((original) => ({ original, quote: text, reason: '含义需要核对' })),
    });
  };
  const scan = () =>
    require('./glossary-analysis.cjs').analyzeTerms(
      worker,
      meeting(),
      text,
      { model: 'test', context_size: 8192 },
      generate,
      new TaskControl(),
    );
  await scan();
  assert.equal(calls, 1);
  assert.deepEqual(
    store.glossary().mentions.map((m) => m.original),
    ['RY', 'URL'],
  );
  assert.equal(worker.glossaryScans.size, 0, '扫描结束清理运行状态');
  await scan();
  assert.equal(calls, 1, '重复生成不再花token扫描相同原文和词库');
  const source = store.glossarySource({ meeting_id: m.id, original: 'URL' });
  assert.deepEqual(source, { text, start_ms: 2000, end_ms: 7000, audio_path: audio });
  store.run(
    'INSERT INTO glossary_mentions(meeting_id,original,source_quote) VALUES(?,?,?)',
    m.id,
    'u r l',
    text,
  );
  store.run(
    'INSERT INTO glossary_mentions(meeting_id,original,source_quote) VALUES(?,?,?)',
    m.id,
    '这个url指的是一个组',
    text,
  );
  assert.equal(store.glossary().mentions.length, 2, '历史噪声和变体也不计入待处理');
  store.updateGlossary({ action: 'dismiss', meeting_id: m.id, original: 'URL' });
  assert.deepEqual(
    store.glossary().mentions.map((m) => m.original),
    ['RY'],
    '排除术语同时排除其变体',
  );
  store.saveSummary(m.id, { markdown: '## 会议摘要\n\nRY需要核对。' }, '');
  store.updateGlossary({
    action: 'resolve',
    meeting_id: m.id,
    original: 'RY',
    name: 'ROI',
    meaning: '投资回报率',
    workspace_id: 'public',
  });
  assert.equal(store.glossary().regeneration[0].id, m.id);
  const revision = store.one(
    'SELECT revision FROM glossary_revisions WHERE meeting_id=?',
    m.id,
  ).revision;
  store.saveSummary(
    m.id,
    { markdown: '## 会议摘要\n\nROI需要核对。', glossary_revision: revision },
    '',
  );
  assert.equal(store.glossary().regeneration.length, 0);
  store.updateGlossary({
    action: 'resolve',
    meeting_id: m.id,
    original: 'RY',
    name: 'ROI',
    meaning: '本场指投放收入除以支出',
    workspace_id: 'public',
  });
  store.saveSummary(m.id, { markdown: '旧快照成稿', glossary_revision: revision }, '');
  assert.equal(
    store.glossary().regeneration.length,
    1,
    '生成期间确认新术语，旧快照成稿仍提示重新生成',
  );
});

test('术语扫描缓存隔离工作区，移区后重新确认匹配作用域', async (t) => {
  const { store } = setup(t);
  const a = store.createWorkspace({ name: 'A' }),
    b = store.createWorkspace({ name: 'B' });
  const m = store.createMeeting({
    title: '移区验证',
    language: 'zh',
    refined_model_id: 'test',
    workspace_id: a.id,
  });
  const text = '投放成本100，收入120，RY为1.2。';
  store.saveSegment({ meeting_id: m.id, segment_id: 's1', start_ms: 0, end_ms: 1000, text });
  for (const scope of [a.id, b.id]) {
    store.updateGlossary({
      action: 'save',
      workspace_id: scope,
      name: 'ROI',
      meaning: '投资回报率',
    });
    store.run('INSERT INTO glossary_aliases VALUES(?,?,?)', scope, 'RY', 'ROI');
  }
  let calls = 0;
  const scan = () =>
    require('./glossary-analysis.cjs').analyzeTerms(
      { store, emit() {} },
      { ...store.getMeeting(m.id, true), segments: store.currentSegments(m.id) },
      text,
      { context_size: 8192 },
      async () => {
        calls++;
        return JSON.stringify({ terms: [{ original: 'RY', match: 'ROI', quote: text }] });
      },
      new TaskControl(),
    );
  await scan();
  assert.equal(store.glossary().mentions[0].scope, a.id);
  store.run('UPDATE meetings SET workspace_id=? WHERE id=?', b.id, m.id);
  await scan();
  assert.equal(calls, 2);
  assert.equal(store.glossary().mentions[0].scope, b.id);
});

test('术语取消或原文并发变化不缓存未完成扫描，运行状态始终收尾', async (t) => {
  const { store } = setup(t);
  const m = store.createMeeting({ title: '取消核验', language: 'zh', refined_model_id: 'test' });
  const text = 'RY需要确认。';
  const segment = { meeting_id: m.id, segment_id: 's1', start_ms: 0, end_ms: 1000, text };
  store.saveSegment(segment);
  const worker = { store, emit() {} };
  const snapshot = { ...m, segments: store.currentSegments(m.id) };
  const scan = (generate, control = new TaskControl()) =>
    require('./glossary-analysis.cjs').analyzeTerms(
      worker,
      snapshot,
      text,
      { context_size: 8192 },
      generate,
      control,
    );
  const control = new TaskControl();
  await assert.rejects(
    scan(async () => {
      control.cancel();
      return '{"terms":[]}';
    }, control),
    { name: 'TaskCancelled' },
  );
  assert.equal(store.one('SELECT COUNT(*) n FROM glossary_scans').n, 0);
  assert.equal(worker.glossaryScans.size, 0);
  await scan(async () => {
    store.saveSegment({ ...segment, text: '改为确认ROI。' });
    return JSON.stringify({ terms: [{ original: 'RY', quote: text }] });
  });
  assert.equal(store.one('SELECT COUNT(*) n FROM glossary_scans').n, 0);
  assert.equal(store.glossary().mentions.length, 0);
  assert.equal(worker.glossaryScans.size, 0);
});

test('术语回听只读取长录音中的原句，确认建议允许空释义并保留已有定义', (t) => {
  const { store } = setup(t),
    fs = require('node:fs'),
    path = require('node:path');
  const { wavHeader } = require('./store-audio.cjs');
  const m = store.createMeeting({ title: '长录音回听', language: 'zh', refined_model_id: 'test' });
  const text = 'H5指网页技术。';
  store.saveSegment({ meeting_id: m.id, segment_id: 'h5', text, start_ms: 728000, end_ms: 730000 });
  store.run(
    'INSERT INTO glossary_mentions(meeting_id,original,source_quote) VALUES(?,?,?)',
    m.id,
    'H5',
    text,
  );
  const audio = path.join(store.meetingDir(m.id), 'audio/playback-mic.wav');
  const fd = fs.openSync(audio, 'w'),
    bytes = 110 * 60 * 32000;
  fs.writeSync(fd, wavHeader(bytes));
  fs.ftruncateSync(fd, 44 + bytes);
  const expected = Buffer.alloc(64000, 23);
  fs.writeSync(fd, expected, 0, expected.length, 44 + 728 * 32000);
  fs.closeSync(fd);
  for (let i = 0; i < 3; i++) {
    const clip = Buffer.from(
      store.glossaryAudio({ meeting_id: m.id, original: 'H5' }).split(',')[1],
      'base64',
    );
    assert.equal(clip.length, 64044);
    assert.deepEqual(clip.subarray(44), expected);
  }
  store.updateGlossary({
    action: 'resolve',
    meeting_id: m.id,
    original: 'H5',
    workspace_id: 'public',
    name: 'H5',
    meaning: '',
  });
  assert.equal(store.glossary().mentions[0].name, 'H5');
  store.updateGlossary({ action: 'save', workspace_id: 'public', name: 'H5', meaning: '网页技术' });
  store.updateGlossary({
    action: 'resolve',
    meeting_id: m.id,
    original: 'H5',
    workspace_id: 'public',
    name: 'H5',
    meaning: '',
  });
  assert.equal(store.glossary().entries.find((e) => e.name === 'H5').meaning, '网页技术');
});

test('术语默认适中并保留自选等级，关闭后不请求模型且词条保留', async (t) => {
  const { store } = setup(t);
  assert.deepEqual(store.glossarySettings(), { enabled: true, sensitivity: 'balanced' });
  store.updateGlossary({ action: 'settings', enabled: true, sensitivity: 'low' });
  assert.equal(store.glossarySettings().sensitivity, 'low');
  const m = store.createMeeting({ title: '灵敏度', language: 'zh', refined_model_id: 'test' }),
    text = 'RY和小蓝盒需要确认。';
  store.saveSegment({ meeting_id: m.id, segment_id: 't', start_ms: 0, end_ms: 1000, text });
  let calls = 0;
  const scan = () =>
    require('./glossary-analysis.cjs').analyzeTerms(
      { store, emit() {} },
      { ...m, segments: store.currentSegments(m.id) },
      text,
      { context_size: 8192, terminology_sensitivity: store.glossarySettings().sensitivity },
      async () => {
        calls++;
        return JSON.stringify({
          terms: [
            { original: 'RY', suggestion: 'ROI', priority: 'high', quote: text },
            { original: '小蓝盒', priority: 'normal', quote: text },
          ],
        });
      },
      new TaskControl(),
    );
  await scan();
  assert.deepEqual(
    store.glossary().mentions.map((x) => x.original),
    ['RY'],
  );
  store.updateGlossary({ action: 'settings', enabled: true, sensitivity: 'balanced' });
  await scan();
  assert.equal(store.glossary().mentions.length, 2);
  store.updateGlossary({ action: 'settings', enabled: false, sensitivity: 'low' });
  await scan();
  assert.equal(calls, 2);
  assert.equal(store.glossary().mentions.length, 2);
  assert.equal(store.glossary().settings.enabled, false);
});

test('术语扫描期间移动工作区不写回旧词库建议或缓存', async (t) => {
  const { store } = setup(t);
  const a = store.createWorkspace({ name: '投放' });
  const b = store.createWorkspace({ name: '零售' });
  const meeting = store.createMeeting({
    title: 'RY',
    language: 'zh',
    refined_model_id: 'test',
    workspace_id: a.id,
  });
  const text = 'RY需要核对。';
  store.saveSegment({ meeting_id: meeting.id, segment_id: 's1', start_ms: 0, end_ms: 1000, text });
  store.updateGlossary({ action: 'save', workspace_id: a.id, name: 'ROI', meaning: '投资回报率' });
  store.run('INSERT INTO glossary_aliases VALUES(?,?,?)', a.id, 'RY', 'ROI');
  await require('./glossary-analysis.cjs').analyzeTerms(
    { store, emit() {} },
    store.getMeeting(meeting.id, true),
    text,
    { context_size: 8192 },
    async () => {
      store.run('UPDATE meetings SET workspace_id=? WHERE id=?', b.id, meeting.id);
      return JSON.stringify({ terms: [{ original: 'RY', match: 'ROI', quote: text }] });
    },
    new TaskControl(),
  );
  assert.equal(store.query('SELECT * FROM glossary_mentions').length, 0);
  assert.equal(store.query('SELECT * FROM glossary_scans').length, 0);
});

test('术语扫描不把推理期间已编辑或删除的词条重新确认', async (t) => {
  const { store } = setup(t);
  const meeting = store.createMeeting({
    title: '词库竞争',
    language: 'zh',
    refined_model_id: 'test',
  });
  const text = 'RY是本次投放指标';
  store.saveSegment({
    meeting_id: meeting.id,
    segment_id: 'source',
    start_ms: 0,
    end_ms: 1000,
    text,
  });
  for (const action of ['edit', 'delete']) {
    store.updateGlossary({
      action: 'save',
      workspace_id: 'public',
      name: 'ROI',
      meaning: '投资回报率',
    });
    store.run("INSERT OR REPLACE INTO glossary_aliases VALUES('public','RY','ROI')");
    await require('./glossary-analysis.cjs').analyzeTerms(
      { store, emit() {} },
      { ...meeting, segments: [{ text }] },
      text,
      { context_size: 8192 },
      async () => {
        store.updateGlossary({
          action,
          workspace_id: 'public',
          original_name: 'ROI',
          name: action === 'edit' ? 'ROAS' : 'ROI',
          meaning: '新定义',
        });
        return JSON.stringify({ terms: [{ original: 'RY', suggestion: 'ROI' }] });
      },
      new TaskControl(),
    );
    assert.equal(store.glossary().mentions.length, 0);
    assert.equal(
      store.query('SELECT * FROM glossary_scans WHERE meeting_id=?', meeting.id).length,
      0,
    );
  }
});

test('清空导出与会议仅处理已登记或清单匹配的会议目录', (t) => {
  const { store } = setup(t);
  const meeting = store.createMeeting({
    title: 'Keep other files',
    language: 'en',
    refined_model_id: 'test',
  });
  const root = store.meetingsDir;
  fs.writeFileSync(path.join(root, 'notes.txt'), 'keep');
  for (const id of ['personal', 'old']) {
    fs.mkdirSync(path.join(root, id, 'exports'), { recursive: true });
    fs.writeFileSync(path.join(root, id, 'manifest.json'), JSON.stringify({ meeting_id: 'old' }));
  }
  store.clearStoragePartition('exports');
  assert.ok(fs.existsSync(path.join(root, 'personal/exports')));
  assert.ok(!fs.existsSync(path.join(root, meeting.id, 'exports')));
  store.clearStoragePartition('meetings');
  assert.deepEqual(fs.readdirSync(root).sort(), ['notes.txt', 'personal']);
  assert.ok(fs.existsSync(path.join(root, 'personal/exports')));
  assert.equal(store.query('SELECT id FROM meetings').length, 0);
});

test('精修替换或移除段落后，迟到的翻译请求不能重建原始稿或覆盖原译文', async (t) => {
  const { store } = setup(t);
  const mid = store.createMeeting({
    title: 'Translation',
    language: 'zh',
    refined_model_id: 'test',
  }).id;
  const segment = { segment_id: 'one', text: '初稿', start_ms: 0, end_ms: 1000 };
  store.saveSegment({ ...segment, meeting_id: mid, translation: 'original' });
  store.replaceSegments(mid, [{ ...segment, text: '精修' }]);
  const [snapshot] = store.currentSegments(mid);
  const original = store.getMeeting(mid, true).original_segments;
  const worker = { store, tasks: new TaskRegistry() };
  const run = require('./worker-llm.cjs').createLLMHandlers(worker)['translation.generate'];
  const payload = {
    meeting_id: mid,
    segment_id: 'one',
    segment: snapshot,
    target_language: 'en',
    consent: true,
  };
  for (const id of ['one', 'two']) {
    store.replaceSegments(
      mid,
      [{ ...segment, segment_id: id }],
      ...store.nextRefinementVersion(mid),
    );
    assert.deepEqual(await run(payload), { cancelled: true });
    assert.deepEqual(store.getMeeting(mid, true).original_segments, original);
  }
});

test('翻译期间切换或关闭目标不恢复旧语言，不清除旧译文，会后同批请求仍能并发', async (t) => {
  const { store } = setup(t);
  const mid = store.createMeeting({
    title: 'Translation',
    language: 'zh',
    target_language: 'en',
    refined_model_id: 'test',
  }).id;
  const payload = { meeting_id: mid, segment_id: 'one', target_language: 'en', consent: true };
  store.saveSegment({
    ...payload,
    text: '原文',
    start_ms: 0,
    end_ms: 1000,
    speaker: 's',
    track: 'mix',
    translation: 'saved',
  });
  const events = [];
  const worker = {
    active: mid,
    store,
    tasks: new TaskRegistry(),
    emit: (type) => events.push(type),
  };
  const run = require('./worker-llm.cjs').createLLMHandlers(worker)['translation.generate'];
  for (const target of ['fr', null]) {
    store.updateMeeting(mid, { target_language: 'en' });
    worker.translateText = async () => {
      store.updateMeeting(mid, { target_language: target });
      return 'late';
    };
    assert.deepEqual(await run(payload), { cancelled: true });
    assert.deepEqual(await run(payload), { cancelled: true });
    const [meeting, segment] = store.translationContext(mid, 'one');
    assert.equal(meeting.target_language, target);
    assert.equal(segment.translation, 'saved');
  }
  assert.ok(!events.includes('translation.ready'));
  worker.active = null;
  store.setStatus(mid, 'ready');
  worker.translateText = async () => 'translated';
  for (const result of await Promise.all([run(payload), run(payload)]))
    assert.equal(result.translation, 'translated');
  worker.handlers = { 'translation.generate': async () => ({ cancelled: true }) };
  const mobile = require('./worker-mobile.cjs').createMobileHandlers(worker);
  assert.deepEqual(await mobile['mobile.translate'](payload), { cancelled: true });
});

test('检索和统计只读当前稿，列表省略笔记且详情保留原文', (t) => {
  const { store } = setup(t);
  const id = store.createMeeting({ title: 'Review', language: 'zh', refined_model_id: 'test' }).id;
  const add = (key, version, revision, text) =>
    store.run(
      "INSERT INTO segments(id,meeting_id,version,revision,text,track,start_ms,end_ms,speaker) VALUES(?,?,?,?,?,'mic',0,1000,'1')",
      key,
      id,
      version,
      revision,
      text,
    );
  add('a', 'live', 0, '旧稿');
  add('a', 'postprocess', 0, '旧稿');
  add('a', 'postprocess-1', 1, '被替换');
  add('a', 'user', 1, '当前稿');
  add('b', 'postprocess-1', 1, '保留');
  add('removed', 'user', 0, '孤立修改');
  const notes = '大笔记'.repeat(10000);
  const saved = store.updateMeeting(id, { notes }, '', true);
  assert.equal(saved.notes, notes);
  assert.equal(store.getMeeting(id).notes, notes);
  assert.equal(saved.segments.length, 2);
  assert.equal(saved.original_segments.length, 1);
  assert.equal(store.metrics().subtitle_count, 2);
  for (const query of ['旧稿', '孤立修改', '被替换']) {
    assert.equal(store.searchMeetings(query).length, 0);
    assert.equal(store.listMeetings({ query }).length, 0);
  }
  const [match] = store.searchMeetings('当前稿');
  assert.equal(match.snippets[0].text, '当前稿');
  assert.ok(!('notes' in match));
  assert.ok(!('notes' in store.listMeetings()[0]));
  store.run("DELETE FROM segments WHERE meeting_id=? AND version<>'user'", id);
  assert.deepEqual(store.getMeeting(id, true).segments, store.getMeeting(id).current_segments);
  assert.equal(store.searchMeetings('孤立修改').length, 1);
  store.softDelete(id);
  assert.equal(store.metrics().subtitle_count, 0);
  assert.equal(store.searchMeetings('孤立修改').length, 0);
  assert.equal(store.listMeetings({ include_deleted: true, query: '孤立修改' }).length, 1);
});
test('切换翻译语言时保留旧译文并标注过期，失败的更新不会改变标记', (t) => {
  const { store } = setup(t);
  const mid = store.createMeeting({
    title: 'Translation',
    language: 'zh',
    target_language: 'en',
    refined_model_id: 'test',
  }).id;
  for (const id of ['a', 'b']) {
    store.saveSegment({
      meeting_id: mid,
      segment_id: id,
      version: 'live',
      speaker: '1',
      track: 'mic',
      start_ms: 0,
      end_ms: 2000,
      text: id,
    });
    store.saveTranslation(mid, id, 'English');
  }
  store.saveTranslation(mid, 'a', 'Deutsch', { target_language: 'de', expected_target: 'en' });
  const stale = () => store.getMeeting(mid, true).correction.stale_translations;
  assert.deepEqual(stale(), ['b']);
  assert.equal(store.currentSegments(mid, 'b')[0].translation, 'English');
  assert.throws(() =>
    store.updateMeeting(mid, {
      target_language: 'fr',
      notes: '',
      accepted_suggestion_ids: ['missing'],
    }),
  );
  assert.deepEqual(stale(), ['b']);
  store.updateMeeting(mid, { target_language: 'fr' });
  assert.deepEqual(stale(), ['a', 'b']);
});

test('Glossary preview, conflict handling, scope isolation and export preserve term identity', (t) => {
  const { store } = setup(t);
  const workspace_id = 'public';
  const rows = [
    { name: 'A.B', meaning: 'One' },
    { name: 'AB', meaning: 'Two' },
  ];
  const plan = { workspace_id, entries: [...rows, rows[0], null, {}, { name: ' ', meaning: '' }] };
  const preview = store.transferGlossary(plan);
  assert.equal(preview.success, 2);
  assert.equal(preview.skipped, 1);
  assert.equal(preview.failed, 3);
  assert.equal(store.transferGlossary({ workspace_id }).entries.length, 0);
  store.transferGlossary({ ...plan, preview: false });
  const exported = store.transferGlossary({ workspace_id });
  assert.deepEqual(
    exported.entries.map((row) => ({ ...row })),
    rows,
  );
  assert.ok(
    !store.transferGlossary({ workspace_id: '' }).entries.some((row) => row.name === 'A.B'),
  );
  const meeting = store.createMeeting({ title: 'Terms', language: 'zh', refined_model_id: 'test' });
  store.run(
    'INSERT INTO glossary_mentions(meeting_id,original,name,scope) VALUES(?,?,?,?)',
    meeting.id,
    'AB',
    'AB',
    workspace_id,
  );
  const replace = { workspace_id, entries: [{ name: 'AB', meaning: 'Changed' }], preview: false };
  assert.equal(store.transferGlossary(replace).skipped, 1);
  assert.equal(store.transferGlossary({ ...replace, preview: true }).rows[0].previous, 'Two');
  assert.equal(store.transferGlossary({ ...replace, overwrite: true }).success, 1);
  assert.equal(store.transferGlossary({ workspace_id }).entries[1].meaning, 'Changed');
  assert.equal(
    store.one('SELECT revision FROM glossary_revisions WHERE meeting_id=?', meeting.id).revision,
    1,
  );
  assert.throws(() => store.transferGlossary({ workspace_id: 'unknown' }), /unavailable/);
});

test('已删除工作区不可创建会议，失败不留下录音目录', (t) => {
  const { store } = setup(t);
  const workspace = store.createWorkspace({ name: 'Draft' });
  const payload = {
    meeting_id: 'draft',
    title: 'Draft',
    workspace_id: workspace.id,
    language: 'en',
    refined_model_id: 'test',
  };
  store.deleteWorkspace(workspace.id);
  assert.throws(() => store.createMeeting(payload), /Workspace not found/);
  assert.equal(fs.existsSync(store.meetingDir(payload.meeting_id)), false);
  assert.equal(store.meetingExists(payload.meeting_id), false);
  assert.equal(store.createMeeting({ ...payload, workspace_id: null }).workspace_id, null);
});

function glossarySummary(store) {
  return (title, text, workspace_id = null, mode = 'tracked') => {
    const meeting = store.createMeeting({
      title,
      language: 'en',
      refined_model_id: 'test',
      workspace_id,
    });
    const meeting_id = meeting.id;
    store.saveSegment({ meeting_id, segment_id: 'a', text, start_ms: 0, end_ms: 100 });
    const glossaryTerms =
      mode === 'legacy'
        ? undefined
        : mode === 'skipped'
          ? []
          : store
              .glossaryContext(meeting, text)
              .map(({ original, name, meaning }) => [original, name, meaning]);
    store.saveSummary(meeting_id, { markdown: title }, '', { glossaryTerms });
    return meeting_id;
  };
}

test('术语变化只影响实际使用该释义的纪要，兼容直接命中、别名、旧稿及工作区覆盖', (t) => {
  const { store } = setup(t);
  const local = store.createWorkspace({ name: 'Local' }).id;
  const put = (workspace_id, meaning) =>
    store.updateGlossary({ workspace_id, action: 'save', name: 'Arc', meaning });
  put('', 'global');
  put(local, 'local');
  store.run('INSERT INTO glossary_aliases VALUES(?,?,?)', '', 'Alias', 'Arc');
  const make = glossarySummary(store);
  make('direct', 'Arc');
  make('alias', 'Alias');
  make('old', 'Arc', null, 'legacy');
  make('overridden', 'Arc', local);
  make('unrelated', 'Other');
  make('excluded by budget', 'Arc', null, 'skipped');
  const changed = () =>
    store
      .glossary()
      .regeneration.map((m) => m.title)
      .sort();
  store.transferGlossary({
    workspace_id: '',
    entries: [{ name: 'Arc', meaning: 'global v2' }],
    overwrite: true,
    preview: false,
  });
  assert.deepEqual(changed(), ['alias', 'direct', 'old']);
  put(local, 'local v2');
  assert.deepEqual(changed(), ['alias', 'direct', 'old', 'overridden']);
  const pending = make('changed during generation', 'Other');
  store.saveSummary(pending, { markdown: 'pending' }, '', {
    glossaryTerms: [['Arc', 'Arc', 'global']],
  });
  assert.ok(changed().includes('changed during generation'));
  make('new override', 'Arc');
  put('public', 'public');
  assert.ok(changed().includes('new override'));
});

test('共享别名改绑只提示曾使用旧映射的纪要，直接命中和本地覆盖不受影响', (t) => {
  const { store } = setup(t);
  const make = glossarySummary(store);
  const other = store.createWorkspace({ name: 'Other' }).id;
  const resolve = (meeting_id, name, workspace_id = '') =>
    store.updateGlossary({
      action: 'resolve',
      meeting_id,
      workspace_id,
      original: 'OTC',
      name,
      meaning: 'same',
    });
  const pending = (title) => {
    const m = store.createMeeting({ title, language: 'en', refined_model_id: 'test' });
    store.saveSegment({ meeting_id: m.id, segment_id: 'a', text: 'OTC', start_ms: 0, end_ms: 100 });
    store.run('INSERT INTO glossary_mentions(meeting_id,original) VALUES(?,?)', m.id, 'OTC');
    return m;
  };
  const a = pending('confirmed');
  const b = pending('new');
  resolve(a.id, 'Alpha');
  store.saveSummary(a.id, { markdown: 'Alpha', glossary_revision: 1 }, '', {
    glossaryTerms: [['OTC', 'Alpha', 'same']],
  });
  store.run('INSERT INTO glossary_aliases VALUES(?,?,?)', other, 'OTC', 'Alpha');
  make('shadowed', 'OTC', other);
  make('direct', 'Alpha');
  make('legacy', 'OTC', null, 'legacy');
  make('skipped', 'OTC', null, 'skipped');
  const ignored = make('ignored', 'OTC', null, 'legacy');
  store.run('INSERT INTO glossary_mentions(meeting_id,original) VALUES(?,?)', ignored, 'OTC');
  store.updateGlossary({ action: 'dismiss', meeting_id: ignored, original: 'OTC' });
  const changed = () =>
    store
      .glossary()
      .regeneration.map((m) => m.title)
      .sort();
  assert.deepEqual(changed(), []);
  resolve(b.id, 'Beta');
  assert.equal(store.glossaryContext(a, 'OTC')[0].name, 'Beta');
  assert.equal(store.glossary().mentions.find((m) => m.meeting_id === a.id).name, 'Alpha');
  assert.deepEqual(changed(), ['confirmed', 'legacy']);
  make('inherited', 'OTC');
  resolve(b.id, 'Beta', 'public');
  assert.deepEqual(changed(), ['confirmed', 'legacy']);
  resolve(b.id, 'Alpha', 'public');
  assert.deepEqual(changed(), ['confirmed', 'inherited', 'legacy']);
});

test('原名别名改绑影响双命中、移动和在途纪要，保留直接命中与局部覆盖', (t) => {
  const { store } = setup(t);
  const make = glossarySummary(store);
  const local = store.createWorkspace({ name: 'Other' }).id;
  const resolve = (name) => {
    const { id } = store.createMeeting({ title: name, language: 'en', refined_model_id: 'test' });
    store.run('INSERT INTO glossary_mentions(meeting_id,original) VALUES(?,?)', id, 'OTC');
    store.updateGlossary({
      action: 'resolve',
      meeting_id: id,
      workspace_id: '',
      original: 'OTC',
      name,
      meaning: 'same',
    });
  };
  store.updateGlossary({ action: 'save', workspace_id: '', name: 'OTC', meaning: 'same' });
  make('direct', 'OTC');
  resolve('OTC');
  make('tracked', 'OTC');
  const old = make('old', 'OTC');
  store.run('UPDATE summary_glossary_terms SET names=? WHERE meeting_id=?', '["OTC","OTC"]', old);
  store.run('INSERT INTO glossary_aliases VALUES(?,?,?)', local, 'OTC', 'OTC');
  make('local', 'OTC', local);
  const moved = make('moved', 'OTC', local);
  const pending = store.createMeeting({
    title: 'pending',
    language: 'en',
    refined_model_id: 'test',
  });
  const glossaryTerms = store
    .glossaryContext(pending, 'OTC')
    .map(({ original, name, meaning }) => [original, name, meaning]);
  assert.equal(glossaryTerms.length, 2);
  resolve('Beta');
  store.assignMeetingToWorkspace(moved, null);
  store.saveSummary(pending.id, { markdown: 'pending' }, '', { glossaryTerms });
  assert.deepEqual(
    store
      .glossary()
      .regeneration.map((m) => m.title)
      .sort(),
    ['moved', 'old', 'pending', 'tracked'],
  );
});

test('移动会议时核对实际采用的释义与别名，兼容无快照的旧纪要', (t) => {
  const { store } = setup(t);
  const make = glossarySummary(store);
  const source = store.createWorkspace({ name: 'W1' }).id;
  const target = store.createWorkspace({ name: 'W2' }).id;
  for (const [workspace_id, name, meaning] of [
    [source, 'Arc', 'first'],
    [target, 'Arc', 'second'],
    ['', 'Alpha', 'same'],
    [target, 'Alpha', 'same'],
    [target, 'Beta', 'same'],
  ])
    store.updateGlossary({ action: 'save', workspace_id, name, meaning });
  store.run('INSERT INTO glossary_aliases VALUES(?,?,?)', '', 'OTC', 'Alpha');
  store.run('INSERT INTO glossary_aliases VALUES(?,?,?)', target, 'OTC', 'Beta');
  store.run('INSERT INTO glossary_aliases VALUES(?,?,?)', '', 'Project', 'Arc');
  for (const [title, text, mode] of [
    ['direct', 'Arc'],
    ['alias', 'OTC'],
    ['alias meaning', 'Project'],
    ['unchanged', 'Alpha'],
    ['unrelated', 'Other'],
    ['skipped', 'Arc OTC', 'skipped'],
    ['old direct', 'Arc', 'legacy'],
    ['old alias', 'OTC', 'legacy'],
    ['old inherited', 'Project', 'legacy'],
    ['old same', 'Alpha', 'legacy'],
  ]) {
    const id = make(title, text, source, mode);
    store.assignMeetingToWorkspace(id, target);
    store.assignMeetingToWorkspace(id, target);
  }
  const moved = make('public', 'Arc', source);
  store.assignMeetingToWorkspace(moved, null);
  const ignored = make('ignored', 'OTC', source, 'legacy');
  store.run(
    'INSERT INTO glossary_mentions(meeting_id,original,dismissed) VALUES(?,?,1)',
    ignored,
    'OTC',
  );
  store.assignMeetingToWorkspace(ignored, target);
  assert.deepEqual(
    store
      .glossary()
      .regeneration.map((m) => m.title)
      .sort(),
    ['alias', 'alias meaning', 'direct', 'old alias', 'old direct', 'old inherited', 'public'],
  );
  assert.equal(store.one('SELECT MAX(revision) revision FROM glossary_revisions').revision, 1);
});

test('工作区改名覆盖全局词时同时检查原名和新名，其他工作区不受影响', (t) => {
  const { store } = setup(t);
  const make = glossarySummary(store);
  const other = store.createWorkspace({ name: 'Other' }).id;
  store.updateGlossary({ action: 'save', workspace_id: '', name: 'Arc', meaning: 'global' });
  store.updateGlossary({ action: 'save', workspace_id: 'public', name: 'Alpha', meaning: 'local' });
  store.run('INSERT INTO glossary_aliases VALUES(?,?,?)', '', 'Synonym', 'Arc');
  make('direct', 'Arc');
  make('both', 'Alpha Arc');
  make('alias', 'Synonym', null, 'legacy');
  make('other', 'Arc', other);
  const result = store.updateGlossary({
    action: 'edit',
    workspace_id: 'public',
    original_name: 'Alpha',
    name: 'Arc',
    meaning: 'local',
  });
  assert.deepEqual(result.regeneration.map((m) => m.title).sort(), ['alias', 'both', 'direct']);
  assert.equal(store.one('SELECT MAX(revision) revision FROM glossary_revisions').revision, 1);
});

for (const action of ['delete', 'edit'])
  test('同名工作区词仍会受全局别名变化影响：' + action, (t) => {
    const { store } = setup(t);
    const make = glossarySummary(store);
    const other = store.createWorkspace({ name: 'Other' }).id;
    for (const workspace_id of ['', 'public', other])
      store.updateGlossary({
        action: 'save',
        workspace_id,
        name: 'Arc',
        meaning: workspace_id || 'global',
      });
    store.run('INSERT INTO glossary_aliases VALUES(?,?,?)', '', 'Synonym', 'Arc');
    store.run('INSERT INTO glossary_aliases VALUES(?,?,?)', other, 'Synonym', 'Arc');
    make('direct', 'Arc');
    make('alias', 'Synonym');
    make('legacy', 'Synonym', null, 'legacy');
    make('local alias', 'Synonym', other, 'legacy');
    const ignored = make('ignored', 'Synonym', null, 'legacy');
    store.run(
      'INSERT INTO glossary_mentions(meeting_id,original,dismissed) VALUES(?,?,1)',
      ignored,
      'Synonym',
    );
    const excluded = make('excluded', 'Synonym Arc');
    store.saveSummary(excluded, { markdown: 'excluded' }, '', {
      glossaryTerms: [['Arc', 'Arc', 'public']],
    });
    const pending = store.createMeeting({
      title: 'pending',
      language: 'en',
      refined_model_id: 'test',
    });
    const result = store.updateGlossary({
      action,
      workspace_id: '',
      original_name: 'Arc',
      name: action === 'delete' ? 'Arc' : 'New',
      meaning: 'global',
    });
    assert.deepEqual(result.regeneration.map((m) => m.title).sort(), ['alias', 'legacy']);
    store.saveSummary(pending.id, { markdown: 'pending' }, '', {
      glossaryTerms: [['Synonym', 'Arc', 'public']],
    });
    assert.ok(store.glossary().regeneration.some((m) => m.id === pending.id));
  });

test('修订单个术语时，旧纪要共享一次工作区查询，不为每场加载整个术语库', (t) => {
  const { store } = setup(t);
  const make = glossarySummary(store);
  const entries = Array.from({ length: 2000 }, (_, i) => ({ name: 'Term' + i, meaning: 'old' }));
  store.transferGlossary({ workspace_id: '', entries, preview: false });
  for (let i = 0; i < 12; i++) make('old' + i, 'x'.repeat(19500), null, 'legacy');
  make('matched', 'Term1999', null, 'legacy');
  const query = store.query.bind(store);
  let loaded = 0;
  t.mock.method(store, 'query', (sql, ...params) => {
    const rows = query(sql, ...params);
    if (/FROM glossary_(entries|aliases)/.test(sql)) loaded += rows.length;
    return rows;
  });
  const result = store.updateGlossary({
    action: 'save',
    workspace_id: '',
    name: 'Term1999',
    meaning: 'new',
  });
  assert.deepEqual(
    result.regeneration.map((m) => m.title),
    ['matched'],
  );
  assert.equal(loaded, result.entries.length, '仅返回给界面的术语列表需要完整读取');
});

test('术语确认按预览时的目标和旧释义校验，冲突时整批未写入', (t) => {
  const { store } = setup(t);
  const workspace_id = 'public';
  const term = (meaning) => ({ name: 'Arc', meaning });
  const save = (meaning) =>
    store.updateGlossary({ workspace_id, action: 'save', ...term(meaning) });
  const plan = {
    workspace_id,
    entries: [{ name: 'First', meaning: 'new' }, term('import')],
    overwrite: true,
  };
  const preview = () => store.transferGlossary(plan).preview_token;
  const commit = (preview_token, extra = {}) =>
    store.transferGlossary({ ...plan, preview_token, preview: false, ...extra });
  const exported = () => store.transferGlossary({ workspace_id }).entries;
  const missing = preview();
  save('old');
  assert.equal(commit(missing).stale, true);
  const first = preview();
  save('newer');
  assert.equal(commit(first).stale, true);
  assert.deepEqual(exported(), [term('newer')]);
  const second = preview();
  store.updateGlossary({ action: 'delete', workspace_id, name: 'Arc' });
  assert.equal(commit(second).stale, true);
  assert.deepEqual(exported(), []);
  save('latest');
  const current = preview();
  assert.equal(commit(current, { workspace_id: '' }).stale, true);
  assert.equal(commit(current, { overwrite: false }).stale, true);
  store.updateGlossary({ action: 'save', workspace_id, name: 'Other', meaning: 'ok' });
  assert.equal(commit(current).success, 2);
  assert.equal(exported()[0].meaning, 'import');
  assert.equal(commit(current).stale, true);
});

test('导出文件按导入条数和 UTF-8 大小分片，能完整导回', (t) => {
  const { store } = setup(t);
  const rows = Array.from({ length: 2000 }, (_, i) => ({ name: 'T' + i, meaning: 'm' }));
  const save = (entries) =>
    store.transferGlossary({ workspace_id: 'public', entries, preview: false });
  save(rows);
  const all = () => store.transferGlossary({ workspace_id: 'public' }).entries;
  assert.equal(glossaryFiles(all()).length, 1);
  save([{ name: 'Extra', meaning: 'ok' }]);
  assert.equal(all().length, 2001);
  const workspace_id = store.createWorkspace({ name: 'Restore' }).id;
  const large = rows.map((row) => ({ ...row, meaning: '\u0001'.repeat(1000) }));
  for (const entries of [all(), large]) {
    const files = glossaryFiles(entries);
    assert.equal(files.length, 2);
    const restored = [];
    for (const file of files) {
      assert.ok(Buffer.byteLength(file.text) <= 8 * 1024 * 1024);
      const input = schemas['glossary.import'].parse({
        ...JSON.parse(file.text),
        workspace_id,
        overwrite: true,
        preview: false,
      });
      restored.push(...input.entries);
      assert.equal(store.transferGlossary(input).success, file.count);
    }
    assert.deepEqual(restored, entries);
    if (entries !== large)
      assert.deepEqual(store.transferGlossary({ workspace_id }).entries, entries);
  }
});

test('嵌套写入失败只撤销内层变动，磁盘清单写入失败不提交会议状态', (t) => {
  const { store } = setup(t);
  const id = store.createMeeting({ title: 'Before', language: 'zh', refined_model_id: 'test' }).id;
  store.transaction(() => {
    store.run('UPDATE meetings SET title=? WHERE id=?', 'After', id);
    assert.throws(
      () =>
        store.transaction(() => {
          store.run("UPDATE meetings SET notes='partial' WHERE id=?", id);
          throw new Error('cancel');
        }),
      /cancel/,
    );
  });
  const before = store.getMeeting(id);
  assert.equal(before.title, 'After');
  assert.equal(before.notes, '');
  t.mock.method(store, 'writeManifest', () => {
    throw new Error('Disk full');
  });
  assert.throws(() => store.finishImportedMeeting(id, 2345), /Disk full/);
  assert.deepEqual(store.getMeeting(id), before);
  assert.equal(store.readManifest(id).closed, false);
  assert.doesNotThrow(() => store.transaction(() => store.setStatus(id, 'ready')));
});

test('同库不同连接的读取能看到最新提交，预览不占用写锁，已删除会议拒绝更新模板', (t) => {
  const { root, store } = setup(t);
  const id = store.createMeeting({ title: 'Before', language: 'zh', refined_model_id: 'test' }).id;
  const other = new Store(root);
  // Windows 删除临时库前必须先关闭此测试额外打开的连接。
  try {
    other.db.exec('PRAGMA busy_timeout=0');
    assert.equal(other.getMeeting(id).title, 'Before');
    store.transaction(() => {
      store.run("UPDATE meetings SET title='After' WHERE id=?", id);
      assert.equal(other.getMeeting(id).title, 'Before');
      assert.equal(
        other.transferGlossary({ workspace_id: 'public', entries: [{ name: 'R', meaning: 'r' }] })
          .success,
        1,
      );
    });
    assert.equal(other.getMeeting(id).title, 'After');
    store.softDelete(id);
    assert.equal(
      other.saveSummary(id, { markdown: 'late' }, '', {
        selection: { template: 'general', snapshot: { name: 'late', text: 'late' } },
      }),
      false,
    );
    assert.equal(store.summarySnapshot(id), null);
    assert.equal(store.getMeeting(id).summary, null);
    assert.deepEqual(store.query('PRAGMA foreign_key_check'), []);
  } finally {
    other.close();
  }
});

test('新分片建头失败可重试，跨片不重开或覆盖已存在的录音', (t) => {
  const { store } = setup(t);
  const id = store.createMeeting({ title: 'Retry', language: 'zh', refined_model_id: 'test' }).id;
  store.settings = { ...store.settings, audio: { ...store.settings.audio, chunk_seconds: 1 } };
  const pcm = Buffer.alloc(32000, 7);
  store.appendAudio(id, 'mic', pcm);
  const file = store.checkedAudioPath(id, 'mic-00001.wav');
  const append = () => store.appendAudio(id, 'mic', Buffer.from([1, 2, 3, 4]), 16000, 1000, true);
  fs.writeFileSync(file, 'existing');
  assert.throws(append, { code: 'EEXIST' });
  assert.equal(fs.readFileSync(file, 'utf8'), 'existing');
  fs.unlinkSync(file);
  const write = fs.writeSync;
  const header = t.mock.method(fs, 'writeSync', (...args) => {
    if (args[1].toString('ascii', 0, 4) === 'RIFF') throw new Error('header failure');
    return write(...args);
  });
  assert.throws(append, /header failure/);
  header.mock.restore();
  assert.equal(fs.existsSync(file), false);
  assert.equal(store.audioSessions.get(id).writers.size, 0);
  const open = fs.openSync;
  const reopen = t.mock.method(fs, 'openSync', (name, flags, ...args) => {
    if (name === file && flags === 'r+') throw new Error('unexpected second open');
    return open(name, flags, ...args);
  });
  assert.equal(append(), 16002);
  reopen.mock.restore();
  store.closeAudioSessions();
  assert.deepEqual(fs.readFileSync(store.audioFiles(id).mic[0]).subarray(44), pcm);
  assert.deepEqual(fs.readFileSync(file).subarray(44), Buffer.from([1, 2, 3, 4]));
  assert.equal(wavInfo(file).frames, 2);
});

test('旧库校对仍指向初稿时，用原句核对当前稿并采用最新逐词时间', (t) => {
  const { store } = setup(t);
  const id = store.createMeeting({ title: 'Upgrade', language: 'en', refined_model_id: 'test' }).id;
  store.setStatus(id, 'ready');
  const source = { segment_id: 'mic-0', start_ms: 0, end_ms: 1600, text: 'Budget is 20' };
  const refine = (item) => store.replaceSegments(id, [item], ...store.nextRefinementVersion(id));
  refine(source);
  const correct = (text) => store.saveSegmentTexts(id, [{ segment_id: 'mic-0', text }]);
  correct('Budget is 50');
  const words = [{ text: 'Budget', start_ms: 0, end_ms: 400 }];
  refine({ ...source, word_timestamps: words });
  // 旧库不会随精修移动人工稿的来源版本。
  store.run(
    "UPDATE segments SET revision=0,word_timestamps=NULL WHERE meeting_id=? AND version='user'",
    id,
  );
  const [current] = store.currentSegments(id);
  assert.deepEqual(store.translationContext(id, 'mic-0')[1], current);
  assert.equal(current.text, 'Budget is 50');
  assert.equal(current.revision, 1);
  assert.deepEqual(JSON.parse(current.word_timestamps), words);
  assert.equal(store.searchMeetings('Budget is 50').length, 1);
  correct('Budget is 60');
  refine(source);
  assert.equal(store.currentSegments(id)[0].text, 'Budget is 60');
  refine({ ...source, text: 'Budget is 70' });
  assert.equal(store.currentSegments(id)[0].text, 'Budget is 70');
  assert.equal(store.searchMeetings('Budget is 60').length, 0);
});

test('重新精修按来源继承校对，合段、改词或换人后保留历史并统一当前稿', (t) => {
  const { store } = setup(t);
  const id = store.createMeeting({ title: 'Review', language: 'en', refined_model_id: 'test' }).id;
  store.setStatus(id, 'ready');
  const segment = (start_ms, end_ms, text, speaker = 'A') => ({
    segment_id: 'mic-' + start_ms,
    track: 'mic',
    start_ms,
    end_ms,
    text,
    speaker,
  });
  const refine = (rows) => store.replaceSegments(id, rows, ...store.nextRefinementVersion(id));
  const initial = [
    segment(0, 1800, 'Ready'),
    segment(1800, 4200, 'Budget'),
    segment(4200, 5000, 'Done'),
    segment(5000, 6400, 'Alpha'),
    segment(6400, 7000, 'Hello'),
  ];
  refine(initial);
  store.saveSegmentTexts(
    id,
    initial.map((row) => ({ segment_id: row.segment_id, text: 'Edited ' + row.text })),
  );
  refine([
    segment(0, 4200, 'Ready. Budget is 50.'),
    initial[2],
    segment(5000, 6400, 'Beta'),
    segment(6400, 7000, 'Hello', 'B'),
  ]);
  const full = store.getMeeting(id);
  const current = store.getMeeting(id, true).segments;
  assert.deepEqual(current, full.current_segments);
  assert.deepEqual(
    current.map((r) => r.text),
    ['Ready. Budget is 50.', 'Edited Done', 'Beta', 'Hello'],
  );
  assert.equal(current[0].end_ms, 4200);
  assert.equal(current[3].speaker, 'B');
  assert.equal(store.searchMeetings('Budget is 50').length, 1);
  assert.equal(store.searchMeetings('Edited Ready').length, 0);
  assert.equal(store.searchMeetings('Edited Done').length, 1);
  assert.equal(store.listMeetings({ query: 'Beta' }).length, 1);
  assert.equal(store.translationContext(id, 'mic-0')[1].text, current[0].text);
  assert.equal(store.metrics().subtitle_count, 4);
  assert.ok(full.segments.some((r) => r.text === 'Edited Ready'));
  store.saveSegmentTexts(id, [
    { segment_id: 'mic-0', text: 'Final budget is 50.', expected: current[0] },
  ]);
  const [edit] = store.currentSegments(id, 'mic-0');
  assert.equal(edit.revision, 1);
  assert.equal(edit.end_ms, 4200);
  assert.equal(edit.text, 'Final budget is 50.');
  assert.equal(store.searchMeetings('Final budget').length, 1);
  assert.ok(store.getMeeting(id).segments.some((r) => r.text === 'Edited Ready'));
});

test('录音短写后继续写足，失败回滚整段并允许从同一样本重试', (t) => {
  const { store } = setup(t);
  const id = store.createMeeting({ title: 'PCM', language: 'zh', refined_model_id: 'test' }).id;
  const append = (b) => store.appendAudio(id, 'mic', b);
  const first = Buffer.alloc(32, 1);
  const second = Buffer.alloc(64, 2);
  append(first);
  const file = store.audioFiles(id).mic[0];
  const fd = store.audioSessions.get(id).writers.values().next().value;
  const write = fs.writeSync;
  let fail = true;
  t.mock.method(fs, 'writeSync', (target, bytes, offset, length, position) => {
    if (target !== fd) return write(target, bytes, offset, length, position);
    if (fail && offset > 0) {
      fail = false;
      return 0;
    }
    return write(target, bytes, offset, Math.min(length, 7), position);
  });
  assert.throws(() => append(second), /Incomplete file write/);
  assert.equal(wavInfo(file).frames, first.length / 2);
  assert.equal(store.readManifest(id).tracks.mic.samples, first.length / 2);
  assert.equal(append(second), 48);
  store.closeAudioSessions();
  assert.deepEqual(fs.readFileSync(file).subarray(44), Buffer.concat([first, second]));
  assert.equal(wavInfo(file).frames, 48);
});

test('声纹窗口按实际跨片位置读取，录音中和重启后改变分片时长均不串音', (t) => {
  const { store } = setup(t);
  const { audioWindow } = require('./live-speakers.cjs');
  const { id } = store.createMeeting({ title: 'Voice', language: 'zh', refined_model_id: 'test' });
  store.settings = { ...store.settings, audio: { ...store.settings.audio, chunk_seconds: 2 } };
  const pcm = Buffer.concat([1, 2, 3, 4, 5].map((n) => Buffer.alloc(32000, n)));
  store.appendAudio(id, 'mic', pcm.subarray(0, 128000));
  store.settings.audio.chunk_seconds = 1;
  const read = () => audioWindow(store, id, 'mic', 1500, 4500);
  assert.deepEqual(read().subarray(0, 80000), pcm.subarray(48000, 128000));
  store.closeAudioSessions();
  store.appendAudio(id, 'mic', pcm.subarray(128000), 16000, 4000);
  assert.deepEqual(read(), pcm.subarray(48000, 144000));
  store.closeAudioSessions();
  assert.deepEqual(read(), pcm.subarray(48000, 144000));
});

test('录音跨分片同步，清单落后一个分片时重启续录不重复补静音', (t) => {
  const { store } = setup(t);
  const id = store.createMeeting({ title: 'Resume', language: 'zh', refined_model_id: 'test' }).id;
  store.settings = { ...store.settings, audio: { ...store.settings.audio, chunk_seconds: 1 } };
  const sync = t.mock.method(fs, 'fsyncSync');
  const pcm = Buffer.alloc(32004, 3);
  store.appendAudio(id, 'mic', pcm);
  assert.ok(sync.mock.callCount() >= 2);
  store.closeAudioSessions();
  const manifest = store.readManifest(id);
  manifest.tracks.mic.chunks.pop();
  manifest.tracks.mic.samples = 16000;
  store.writeManifest(id, manifest);
  store.settings.audio.chunk_seconds = 2;
  store.appendAudio(id, 'mic', Buffer.from([4, 5]), 16000, 16002 / 16);
  store.closeAudioSessions();
  const last = store.audioFiles(id).mic[1];
  assert.deepEqual(fs.readFileSync(last).subarray(44), Buffer.from([3, 3, 3, 3, 4, 5]));
  assert.equal(store.readManifest(id).tracks.mic.samples, 16003);
});

test('暂停期间所有等待者在继续或取消时唤醒，快速再次暂停仍然有效', async () => {
  const control = new TaskControl();
  control.paused = true;
  let done = 0;
  const waiting = Array.from({ length: 3 }, () => control.wait().then(() => done++));
  control.paused = false;
  control.paused = true;
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(done, 0);
  control.paused = false;
  await Promise.all(waiting);
  assert.equal(done, 3);
  control.paused = true;
  const next = control.wait();
  control.cancel();
  await assert.rejects(next, { name: 'TaskCancelled' });
  assert.equal(control.paused, false);
});

test('手机重传从 WAV 已确认帧续写，缺失已登记分片时停止写入', (t) => {
  const { store } = setup(t);
  const id = store.createMeeting({ title: 'Replay', language: 'zh', refined_model_id: 'test' }).id;
  const append = () => store.appendAudio(id, 'mic', Buffer.from([1, 2, 3, 4]), 16000, 0, true);
  append();
  store.closeAudioSessions();
  const file = store.audioFiles(id).mic[0];
  fs.appendFileSync(file, Buffer.from([6, 6, 7]));
  assert.equal(append(), 4);
  store.closeAudioSessions();
  assert.equal(wavInfo(file).frames, 4);
  assert.deepEqual(fs.readFileSync(file).subarray(44), Buffer.from([1, 2, 3, 4, 1, 2, 3, 4]));
  fs.unlinkSync(file);
  assert.throws(append, /Missing recorded audio/);
  assert.equal(fs.existsSync(file), false);
});

test('导入清单已关闭但数据库尚未提交时按回放音频恢复时长', async (t) => {
  const { store } = setup(t);
  const id = store.createMeeting({ title: 'Restart', language: 'zh', refined_model_id: 'test' }).id;
  const file = store.checkedAudioPath(id, 'playback-mic.wav');
  fs.writeFileSync(file, Buffer.concat([store.wavHeader(32000), Buffer.alloc(32000)]));
  store.writeManifest(id, { meeting_id: id, source: 'audio_import', closed: true, tracks: {} });
  await store.recoverInterruptedMeetings();
  const meeting = store.getMeeting(id);
  assert.equal(meeting.duration_ms, 1000);
  assert.equal(meeting.status, 'ready');
  assert.ok(meeting.ended_at);
});

test('最终退出即使录音同步失败也释放文件和数据库', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'brevia-close-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const store = new Store(root);
  const id = store.createMeeting({ title: 'Close', language: 'zh', refined_model_id: 'test' }).id;
  store.appendAudio(id, 'mic', Buffer.alloc(32));
  const fd = store.audioSessions.get(id).writers.values().next().value;
  const sync = fs.fsyncSync;
  t.mock.method(fs, 'fsyncSync', (target) => {
    if (target === fd) throw new Error('sync failed');
    return sync(target);
  });
  assert.throws(() => store.close(), /sync failed/);
  assert.throws(() => fs.fstatSync(fd), { code: 'EBADF' });
  assert.throws(() => store.one('SELECT 1'), /closed|not open/i);
  assert.equal(store.audioSessions.size, 0);
});

test('术语编辑、删除及确认以打开时的释义为准，不能覆盖后来导入的内容', (t) => {
  const { store } = setup(t);
  const row = { workspace_id: 'public', name: 'API' };
  const edit = { ...row, action: 'edit', original_name: row.name, meaning: '草稿' };
  store.updateGlossary({ ...row, action: 'save', meaning: '原释义', expected_meaning: null });
  const batch = {
    workspace_id: row.workspace_id,
    entries: [{ name: row.name, meaning: '新释义' }],
    overwrite: true,
  };
  const { preview_token } = store.transferGlossary(batch);
  store.transferGlossary({ ...batch, preview: false, preview_token });
  const conflict = { code: 'error.glossary_conflict' };
  const stale = [
    edit,
    { ...edit, name: '改名' },
    { ...row, action: 'delete' },
    { ...row, action: 'resolve', original: 'A P I', meaning: '旧建议' },
  ];
  for (const change of stale)
    assert.throws(() => store.updateGlossary({ ...change, expected_meaning: '原释义' }), conflict);
  assert.throws(
    () => store.updateGlossary({ ...row, action: 'save', meaning: '新增', expected_meaning: null }),
    conflict,
  );
  assert.equal(store.glossaryContext({ id: 'test' }, 'API')[0].meaning, '新释义');
  store.updateGlossary({ ...row, action: 'delete', expected_meaning: '新释义' });
  assert.throws(() => store.updateGlossary({ ...edit, expected_meaning: '新释义' }), conflict);
  store.updateGlossary({ ...row, action: 'save', meaning: '重新创建', expected_meaning: null });
  assert.throws(() => store.updateGlossary({ ...edit, expected_meaning: '新释义' }), conflict);
  store.updateGlossary({ ...edit, expected_meaning: '重新创建' });
  assert.equal(store.glossaryContext({ id: 'test' }, 'API')[0].meaning, '草稿');
});

test('完整原词才进入上下文、术语扫描与旧纪要更新判断，别名和中文使用同一匹配规则', async (t) => {
  const { store } = setup(t);
  const save = (meaning) =>
    store.updateGlossary({ action: 'save', workspace_id: '', name: 'API', meaning });
  save('接口释义');
  store.run('INSERT INTO glossary_aliases VALUES(?,?,?)', '', 'A.P.I', 'API');
  const make = glossarySummary(store);
  const text = 'CAPITAL 和 X.A.P.I2、API_KEY';
  const id = make('旧稿', text, null, 'legacy');
  const meeting = store.getMeeting(id, true);
  const { replaceGlossaryMarkdown } = require('../../frontend/glossary-markdown.js');
  const mentions = ['API', 'A.P.I'].map((original) => ({ original, name: '接口' }));
  assert.equal(replaceGlossaryMarkdown(text, mentions), text);
  assert.equal(replaceGlossaryMarkdown('调用API和A.P.I。', mentions), '调用接口和接口。');
  assert.deepEqual(store.glossaryContext(meeting, text), []);
  assert.deepEqual(
    store.glossaryContext(meeting, '调用API和A.P.I。').map((m) => m.original),
    ['API', 'A.P.I'],
  );
  const previous = make('完整别名', '使用A.P.I', null, 'legacy');
  await require('./glossary-analysis.cjs').analyzeTerms(
    { store, emit() {} },
    meeting,
    text,
    { context_size: 8192 },
    async (_, prompt) => {
      assert.doesNotMatch(prompt, /接口释义/);
      return JSON.stringify({
        terms: [
          { original: 'API', match: 'API' },
          { original: 'CAPITAL', quote: text },
        ],
      });
    },
    new TaskControl(),
  );
  assert.deepEqual(
    store.glossary().mentions.map((m) => m.original),
    ['CAPITAL'],
  );
  save('已修改');
  assert.deepEqual(
    store.glossary().regeneration.map((m) => m.id),
    [previous],
  );
});

test('Why headings recover a cited explanation only from adjacent statements by the same speaker', () => {
  const speech = [
    {
      id: 'one',
      speaker: 'a',
      speaker_name: '同名',
      track: 'mix',
      text: '项目延期。',
      start_ms: 0,
      end_ms: 1200,
    },
    {
      id: 'two',
      speaker: 'a',
      speaker_name: '同名',
      track: 'mix',
      text: '因为预算有限。',
      start_ms: 1300,
      end_ms: 2400,
    },
  ];
  const parse = (rows, references = 'S1,S2') =>
    evidence.parseClaims(
      '### 为什么延期？\n预算有限 [[conclusion:' + references + ']]',
      rows,
      true,
      { verifyRelations: true },
    )[1][0];
  const claim = parse(speech);
  assert.equal(claim.kind, 'cause');
  assert.equal(claim.sources.length, 2);
  assert.equal(parse([speech[0], { ...speech[1], text: '由于预算有限。' }]).kind, 'cause');
  for (const invalid of [
    { speaker: 'b' },
    { track: 'mic' },
    { start_ms: 5200 },
    { speaker_name: 'Unknown speaker' },
    { text: '因为不是预算有限。' },
    { text: '因为预算有限吗？' },
  ])
    assert.equal(
      parse([speech[0], { ...speech[1], ...invalid }]).kind,
      'conclusion',
      JSON.stringify(invalid),
    );
  assert.equal(
    parse([speech[0], { ...speech[0], text: '样本太少。' }, speech[1]], 'S1,S3').kind,
    'conclusion',
  );
});
