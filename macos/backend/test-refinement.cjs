const assert = require('node:assert/strict');
const { test } = require('node:test');
const text = require('./refinement-text.cjs'),
  speakers = require('./refinement-speakers.cjs');
const { cleanText } = require('./subtitles.cjs');
const { clusterAsync } = require('./worker-refinement.cjs');
const fixture = require('./test-refinement-golden.json');
const argumentsFor = {
  joinPair: ['continuation'],
  stabilize: ['minimum_ms', 'merge_gap_ms', 'absorb_gap_ms'],
  deoverlap: ['maximum_overlap_ms'],
  refinementTurns: ['merge_gap_ms'],
  decodeRange: ['context_ms'],
  autoCluster: ['num_speakers'],
};
const startFor = {
  joinPair: 2,
  stabilize: 1,
  deoverlap: 1,
  refinementTurns: 3,
  decodeRange: 4,
  autoCluster: 2,
};
// 金样沿用旧版位置参数和默认值，在测试边界转换为具名的毫秒参数。
const functions = {
  ...text,
  ...speakers,
  cleanText,
  stabilize: (turns, minimumMs = 1000, mergeGapMs = 600, absorbGapMs = 200) =>
    speakers.stabilize(turns, { minimumMs, mergeGapMs, absorbGapMs }),
  refinementTurns: (turns, durationMs, maximumMs, mergeGapMs = 0) =>
    speakers.refinementTurns(turns, durationMs, { maximumMs, mergeGapMs }),
  decodeRange: (turn, before, after, durationMs, contextMs = 800) =>
    speakers.decodeRange(turn, before, after, durationMs, contextMs),
};
test('固定语种短句只与同人、同一窗口可容纳的相邻语音共同解码', () => {
  const turn = (start_ms, end_ms, speaker = 'a', _quiet = false) => ({
    start_ms,
    end_ms,
    speaker,
    _quiet,
  });
  const source = [
    turn(0, 900),
    turn(2000, 5200),
    turn(6000, 9700),
    turn(10500, 11600, 'b'),
    turn(11900, 12900, 'b', true),
    turn(13000, 13900, 'b'),
    turn(15100, 22000, 'b'),
  ];
  assert.deepEqual(
    speakers.refinementTurns(source, 22000, {
      maximumMs: 7000,
      mergeGapMs: 2000,
      shortSpeechMs: 2500,
    }),
    [turn(0, 5200), ...source.slice(2)],
  );
  assert.equal(source[0].end_ms, 900, '原始说话人时间不能随解码窗变化');
});

test('明确要求多人分离时，长导入、麦克风单轨也要加载声纹模型', () => {
  const source = {
    imported: true,
    tracks: ['mic'],
    numSpeakers: -1,
    cores: 8,
    durationMs: 1800000,
  };
  const mode = (changes) => speakers.diarizationMode({ ...source, ...changes });
  assert.equal(mode({}), 'skip');
  assert.equal(mode({ numSpeakers: 6 }), 'required');
  assert.equal(mode({ force: true }), 'required');
  assert.equal(mode({ tracks: ['mic', 'system'] }), 'required');
  assert.equal(mode({ imported: false }), 'available');
  assert.equal(mode({ imported: false, numSpeakers: 2 }), 'required');
  assert.equal(mode({ durationMs: 30000 }), 'required');
});

test('精修只裁剪实际共享的原声，保留同一说话人之后的再次确认', () => {
  const make = (start_ms, end_ms, value, words = [], speaker = 'a') => ({
    text: value,
    words,
    audioWindow: {
      turn: { speaker },
      startMs: Math.max(0, start_ms - 800),
      endMs: end_ms + 800,
      speechStartMs: start_ms,
      speechEndMs: end_ms,
    },
  });
  const prior = make(0, 6000, '请核对发布计划。');
  for (const next of [
    make(60000, 64000, prior.text),
    make(7100, 11000, prior.text),
    make(6000, 10000, prior.text, [], 'b'),
  ]) {
    assert.deepEqual(text.alignWindow(prior, next), {
      text: prior.text,
      shared: false,
      continued: false,
      words: [],
    });
  }
  const next = make(6000, 10000, '发布计划和负责人。');
  assert.equal(text.alignWindow(prior, next).text, '和负责人。');
  const earlier = { text: '发布计划', start_ms: 1700, end_ms: 2500 };
  const repeated = { text: '发布计划', start_ms: 7000, end_ms: 7800 };
  assert.equal(
    text.alignWindow(
      make(0, 6000, earlier.text, [earlier]),
      make(6000, 10000, repeated.text, [repeated]),
    ).text,
    repeated.text,
  );
  const duplicate = { text: '发布计划', start_ms: 5500, end_ms: 6000 };
  const addition = { text: '和负责人', start_ms: 6250, end_ms: 7100 };
  const merged = text.alignWindow(prior, make(6000, 10000, next.text, [duplicate, addition]));
  assert.deepEqual(merged, {
    text: '和负责人。',
    words: [addition],
    continued: true,
    shared: true,
  });
  const later = { ...duplicate, start_ms: 6100, end_ms: 6500 };
  assert.equal(
    text.alignWindow(
      make(0, 6000, duplicate.text, [duplicate]),
      make(6000, 10000, later.text, [later]),
    ).text,
    later.text,
    '词时标没有相交，即使两次解码都覆盖了这段原声也不能裁剪',
  );
});

test('精修拼接不能因为字面高度相似删除改口的数字、负号和否定词', () => {
  for (const [previous, update] of [
    ['我们确认这次全体人员将在2026年召开年会。', '我们确认这次全体人员将在2027年召开年会。'],
    ['这次比较结果是10%。', '这次比较结果是−10%。'],
    ['本周确定可以按时上线。', '本周确定不可以按时上线。'],
    ['会上补充预计增长10%。', '预计增长−10%，要增加复核。'],
  ])
    assert.deepEqual(text.trimOverlap(previous, update), [update, false]);
  assert.deepEqual(text.trimOverlap('会上补充预计增长10%。', '预计增长10%，后续复核。'), [
    '后续复核。',
    true,
  ]);
});
test('无时标的 1.6 秒重叠不能吞掉整窗、相近人名或方向相反的结论', () => {
  const windows = speakers.refinementWindows(
    [{ speaker: 'a', start_ms: 0, end_ms: 20000 }],
    20000,
    { maximumMs: 10000, contextMs: 800, mergeGapMs: 2000, shortSpeechMs: 2500 },
  );
  assert.equal(windows[0].endMs - windows[1].startMs, 1600);
  for (const [before, after] of [
    ['我们确认项目可以按计划上线。', '我们确认项目可以按计划下线。'],
    ['这次项目由李红负责。', '这次项目由王红负责。'],
    ['我们确认项目可以按计划上线。', '我们确认项目可以按计划上线。'],
  ]) {
    const aligned = text.alignWindow(
      { audioWindow: windows[0], text: before, words: [] },
      { audioWindow: windows[1], text: after, words: [] },
    );
    assert.equal(aligned.text, after);
    const [merged] = text.assembleUtterances(
      windows.map((window, i) => ({
        ...window.turn,
        text: i ? aligned.text : before,
        shared_audio: aligned.shared,
        track: 'mic',
      })),
      30000,
    );
    assert.equal(merged.text, before + ' ' + after);
  }
});

test('同一解码窗口内的否定、数量变化和正常英文必须保留', () => {
  for (const value of [
    '需要人工审批。不需要人工审批。',
    '同意提交申请。不同意提交申请，下周再议。',
    'We will ship 20. We will ship 30.',
    'We will ship 20. We will ship 300 tomorrow.',
  ])
    assert.equal(text.trimRepeats(value), value);
  for (const value of [
    'A large language model can help.',
    'Language matters.',
    'Our language is English.',
  ])
    assert.equal(cleanText(value), value);
  assert.equal(cleanText('language=English Hello.'), 'Hello.');
});

test('保留时刻和有歧义的口述金额，不把分钟当小数或给省略读数补零', () => {
  for (const value of ['我们十点三十分发车。', '明天十点一刻开会。', '预算一百二万元。'])
    assert.equal(cleanText(value), value);
  assert.equal(cleanText('一百零二万元和三点五元'), '102万元和3.5元');
  assert.equal(
    require('./speech-quantities.cjs').preservesEntities('一百二万元', '102万元'),
    false,
  );
});

test('混合语种句子中的大写术语不执行英文句首大小写修复', () => {
  for (const sentence of [
    '我们看一下DPI和SDK的规则。',
    '请检查 SSL 与 TLS。',
    '客户名称 ACME',
    'DPI SDK API 连接。',
  ])
    assert.equal(cleanText(sentence), sentence);
});

// 快照由旧实现27个真实回归测试捕获，覆盖词窗去重、数字补全、聚类和说话人边界。
for (const [index, entry] of fixture.cases.entries())
  test('Refinement ' + entry.method + ' case ' + index, () => {
    const args = structuredClone(entry.args),
      names = argumentsFor[entry.method] || [];
    for (const [key, value] of Object.entries(entry.kwargs)) {
      const at = names.indexOf(key);
      assert.notEqual(at, -1);
      args[startFor[entry.method] + at] = value;
    }
    if (entry.method === 'assembleUtterances')
      args[1] = fixture.settings.asr.refined_window_seconds * 2000;
    if (entry.method === 'autoCluster') {
      args[2] ??= -1;
      args[3] = fixture.settings.refinement;
    }
    // 旧金样的模糊裁剪会跳过“是”“一”甚至“美元”，这些内容没有出现在上一窗末尾。
    if (entry.method === 'trimOverlap' && entry.result[1]) {
      const removed = args[1].slice(0, args[1].length - entry.result[0].length);
      if (!text.normalizedText(args[0]).endsWith(text.normalizedText(removed))) {
        assert.deepEqual(text.trimOverlap(...args), [args[1], false]);
        return;
      }
    }
    assert.deepEqual(functions[entry.method](...args), entry.result);
  });
test('Speaker clustering runs off the event loop and terminates on cancellation', async () => {
  const result = await clusterAsync(
    [
      [1, 0],
      [1, 0],
      [0, 1],
      [0, 1],
    ],
    [4000, 4000, 4000, 4000],
    2,
    fixture.settings.refinement,
  );
  assert.equal(result[0], result[1]);
  assert.equal(result[2], result[3]);
  assert.notEqual(result[0], result[2]);
  const controller = new AbortController();
  const task = clusterAsync(
    Array.from({ length: 2000 }, (_, i) => [Math.sin(i), Math.cos(i)]),
    Array(2000).fill(4000),
    -1,
    fixture.settings.refinement,
    controller.signal,
  );
  controller.abort(new Error('Cancelled by test'));
  await assert.rejects(task, /Cancelled by test/);
});

test('Spoken identifiers retain leading zeroes and collapse only mixed-script equivalents', () => {
  assert.equal(cleanText('NASA B52 F-35 A320 GPU'), 'NASA B52 F-35 A320 GPU');
  for (const [source, expected] of [
    ['零五四B用了全电力推进', '054B用了全电力推进'],
    [
      '零五四B这样的护卫舰，也能和零五五，055编程一组去执行任务。',
      '054B这样的护卫舰，也能和055编程一组去执行任务。',
    ],
    [
      '九零幺型最高航速大约二十五节，九零三型还不到二十节。',
      '901型最高航速大约25节，903型还不到20节。',
    ],
    ['〇五四B、零零一号、百分之零点五', '054B、001号、0.5%'],
    ['055，055；零五五和零五五；零五五，052；零五五，55', '055，055；055和055；055，052；055，55'],
    ['零五四B，054C；零五四B，054B', '054B，054C；054B'],
    ['055，零五五；055B，零五五B', '055；055B'],
    ['零五五，055.5；零五五，055%', '055，055.5；055，055%'],
    ['一零五四B、九零零一型、九零零一', '1054B、9001型、九零零一'],
    ['1055，零五五；九零五五，055', '1055，055；九零五五，055'],
    ['一五计划，一心一意，三五成群', '一五计划，一心一意，三五成群'],
  ]) {
    assert.equal(text.normalizeNumbers(source), expected);
    assert.equal(cleanText(source), expected);
    assert.equal(text.normalizeNumbers(expected), expected);
  }
});
