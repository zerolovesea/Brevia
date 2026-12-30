const assert = require('node:assert/strict');
const { test } = require('node:test');
const { LiveSubtitles, sentenceSubtitles, joinPending, timeAt } = require('./subtitles.cjs');
const fixture = require('./test-subtitles-golden.json');
const clean = ({ touched_at, ...value }) => value;
// 固定预期由原 Worker 的相同识别事件序列生成，保障接缝去重不会吞掉真实重复字。
test('Live subtitles preserve tail-only holding, exact seam repair and paragraph behavior', () => {
  fixture.groups.forEach((group, index) => {
    const emitted = [],
      subtitles = new LiveSubtitles((value) => emitted.push(clean(value))),
      steps = [];
    for (const [event, text] of group) {
      subtitles.push(event, text, [{ start: event.start_ms, end: event.end_ms }]);
      steps.push({ emitted: [...emitted], draft: subtitles.draft(event.track) });
    }
    const expected = structuredClone(fixture.results[index]);
    // 旧快照把“只会。则会停止”修成“只会停止”，新版不能跳过“则”来凑出重叠。
    if (index === 2) {
      const text = '这就是放电现象只会。则会停止。接下来讨论其他问题。';
      expected.steps[1].draft.text = text;
      expected.final[0].text = text;
    }
    assert.deepEqual(steps, expected.steps);
    subtitles.flush();
    assert.deepEqual(emitted, expected.final);
  });
});
test('Seam alignment preserves pauses and repairs only matching re-decoding', () => {
  for (const [input, expected] of fixture.seams)
    assert.equal(joinPending(...input), input[1] === '则会停止。' ? null : expected);
});
test('连续字幕不能跨人合并，也不能为了匹配尾字跳过否定词或金额符号', () => {
  for (const [left, right] of [
    ['本周确认上线', '不上线。'],
    ['预计+10%', '−10%。'],
  ]) {
    assert.equal(joinPending(left, right, null, 5), null);
    for (const withWords of [true, false]) {
      for (const speaker of ['a', 'b']) {
        const emitted = [];
        const subs = new LiveSubtitles((event) => emitted.push(event));
        const send = (who, start_ms, end_ms, boundary, text) =>
          subs.push(
            {
              track: 'mic',
              speaker: who,
              start_ms,
              end_ms,
              boundary,
              word_timestamps: withWords ? [{ text, start_ms, end_ms }] : undefined,
            },
            text,
          );
        send('a', 0, 2000, 'cut', left);
        send(speaker, 1600, 2400, 'endpoint', right);
        subs.flush();
        assert.equal(emitted.map((item) => item.text).join(''), left + right);
        if (withWords)
          assert.equal(
            emitted.flatMap((item) => item.word_timestamps.map((w) => w.text)).join(''),
            left + right,
          );
        if (speaker === 'b')
          assert.deepEqual(
            emitted.map((item) => item.speaker),
            ['a', 'b'],
          );
      }
    }
  }
});
test('相同发声在回看解码时重分词，正文和词时标按同一个接缝裁剪', () => {
  const single = [{ text: '确认', start_ms: 700, end_ms: 1000 }];
  const split = [
    { text: '确', start_ms: 720, end_ms: 820 },
    { text: '认', start_ms: 820, end_ms: 1000 },
  ];
  const tail = { text: '发布', start_ms: 1100, end_ms: 1500 };
  for (const [first, second] of [
    [single, split],
    [split, single],
  ]) {
    const emitted = [];
    const subs = new LiveSubtitles((event) => emitted.push(event));
    subs.push(
      { track: 'mic', start_ms: 0, end_ms: 1000, boundary: 'cut', word_timestamps: first },
      '确认',
    );
    subs.push(
      {
        track: 'mic',
        start_ms: 600,
        end_ms: 2000,
        boundary: 'endpoint',
        word_timestamps: [...second, tail],
      },
      '确认发布。',
    );
    subs.flush();
    assert.equal(emitted.length, 1);
    assert.equal(emitted[0].text, '确认发布。');
    assert.deepEqual(emitted[0].word_timestamps, [...first, tail]);
  }
});
test('Semantic paragraphs retain only complete voice evidence from their own track', () => {
  const emitted = [];
  const subtitles = new LiveSubtitles((event, spans) =>
    emitted.push([event.track, event.text, spans]),
  );
  const event = { track: 'mic', start_ms: 0, end_ms: 3000, boundary: 'endpoint' };
  const first = { start: 100, end: 2900 },
    second = { start: 3200, end: 5900 };
  subtitles.push(event, '确认计划。', [first]);
  subtitles.push({ ...event, track: 'system', boundary: 'cut' }, '开场。发言。', [first]);
  subtitles.push({ ...event, start_ms: 3000, end_ms: 6000 }, '之后开始测试。', [second]);
  subtitles.flush();
  assert.deepEqual(emitted, [
    ['system', '开场。', []],
    ['mic', '确认计划。之后开始测试。', [first, second]],
    ['system', '发言。', []],
  ]);
  assert.equal(subtitles.voiceSpans.size, 0);
  subtitles.push(event, '确认计划。', []);
  subtitles.push({ ...event, start_ms: 3000, end_ms: 6000 }, '之后开始测试。', [second]);
  subtitles.flush();
  assert.deepEqual(emitted.at(-1)[2], []);
});
test('Sentence splitting and word anchors match previous Unicode timing and refinement rules', () => {
  for (const [event, text, merge, expected] of fixture.sentences) {
    // 旧快照把整窗所有词重复放在每个分句里。保留断句和时间金样，按金样边界核对词归属。
    const parts = sentenceSubtitles(event, text, merge);
    assert.deepEqual(
      parts,
      expected.map((part) => {
        if (!part.word_timestamps) return part;
        const word_timestamps = part.word_timestamps.filter(
          (word) => part.start_ms <= word.start_ms && word.start_ms < part.end_ms,
        );
        return { ...part, word_timestamps };
      }),
    );
    if (event.word_timestamps)
      assert.deepEqual(
        parts.flatMap((part) => part.word_timestamps),
        event.word_timestamps.filter(
          (word) => word.start_ms >= event.start_ms && word.start_ms < event.end_ms,
        ),
      );
  }
  for (const [event, text, offsets, expected] of fixture.times)
    assert.deepEqual(
      offsets.map((offset) => timeAt(event, text, offset)),
      expected,
    );
});

test('实时合段保留两侧词时标，断句后的尾句只带自己的词', () => {
  const emitted = [];
  const subtitles = new LiveSubtitles((event) => emitted.push(event));
  const word = (text, start_ms, end_ms) => ({ text, start_ms, end_ms });
  const first = word('你好', 100, 700);
  const second = word('明天开会', 1100, 1600);
  const tail = word('请确认', 2200, 2600);
  const event = { track: 'mic', start_ms: 0, end_ms: 1000, boundary: 'endpoint' };
  subtitles.push({ ...event, word_timestamps: [first] }, '你好。');
  subtitles.push(
    {
      ...event,
      start_ms: 1100,
      end_ms: 2800,
      boundary: 'cut',
      word_timestamps: [second, tail],
    },
    '明天开会。请确认',
  );
  subtitles.flush();
  assert.deepEqual(
    emitted.map((part) => [part.text, part.start_ms, part.end_ms, part.word_timestamps]),
    [
      ['你好。明天开会。', 0, 2200, [first, second]],
      ['请确认', 2200, 2800, [tail]],
    ],
  );
});

test('回看前缀与上一段尾句共享的词只记一次，后面真实的重复仍有时间戳', () => {
  const emitted = [];
  const subtitles = new LiveSubtitles((event) => emitted.push(event));
  const first = { text: '确认', start_ms: 700, end_ms: 1000 };
  const repeated = { text: '确认', start_ms: 1300, end_ms: 1600 };
  subtitles.push(
    {
      track: 'mic',
      start_ms: 0,
      end_ms: 1000,
      boundary: 'cut',
      word_timestamps: [first],
    },
    '确认',
  );
  subtitles.push(
    {
      track: 'mic',
      start_ms: 600,
      end_ms: 2000,
      boundary: 'endpoint',
      word_timestamps: [{ ...first, start_ms: 720 }, repeated],
    },
    '确认确认。',
  );
  subtitles.flush();
  assert.equal(emitted.length, 1);
  assert.equal(emitted[0].text, '确认确认。');
  assert.deepEqual(emitted[0].word_timestamps, [first, repeated]);
});

test('真实发声没有重叠的相同短语不会因回看前缀被删掉', () => {
  assert.equal(joinPending('确认。', '确认发布。', null, 0), null);
  const emitted = [];
  const subtitles = new LiveSubtitles((event) => emitted.push(event));
  subtitles.push(
    {
      track: 'mic',
      start_ms: 0,
      end_ms: 1000,
      boundary: 'cut',
      word_timestamps: [{ text: '确认', start_ms: 200, end_ms: 800 }],
    },
    '确认。',
  );
  subtitles.push(
    {
      track: 'mic',
      start_ms: 600,
      end_ms: 2000,
      boundary: 'endpoint',
      word_timestamps: [{ text: '确认发布', start_ms: 1200, end_ms: 1800 }],
    },
    '确认发布。',
  );
  subtitles.flush();
  assert.equal(emitted[0].text, '确认。确认发布。');
  assert.deepEqual(
    emitted[0].word_timestamps.map((word) => word.start_ms),
    [200, 1200],
  );
});

test('重叠窗口里的百分号即使被单独切词也只保留一次', () => {
  const emitted = [];
  const subs = new LiveSubtitles((event) => emitted.push(event));
  const amount = { text: '10%', start_ms: 700, end_ms: 1000 };
  const tail = { text: '继续发布', start_ms: 1010, end_ms: 1300 };
  subs.push(
    {
      track: 'mic',
      start_ms: 0,
      end_ms: 1000,
      boundary: 'cut',
      word_timestamps: [amount],
    },
    '10%',
  );
  subs.push(
    {
      track: 'mic',
      start_ms: 600,
      end_ms: 1300,
      boundary: 'endpoint',
      word_timestamps: [
        { text: '10', start_ms: 700, end_ms: 900 },
        { text: '%', start_ms: 900, end_ms: 1000 },
        tail,
      ],
    },
    '10%继续发布。',
  );
  subs.flush();
  assert.equal(emitted[0].text, '10%继续发布。');
  assert.deepEqual(emitted[0].word_timestamps, [amount, tail]);
});
