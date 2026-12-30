const { test } = require('node:test');
const assert = require('node:assert/strict');
const { planMinutes, writeMinutes } = require('./meeting-writer.cjs');
const { readDocument, materialize } = require('./meeting-document.cjs');
const { previewReader } = require('./meeting-review.cjs');
const { estimatedTokens } = require('./summary-facts.cjs');
const { createLLMHandlers } = require('./worker-llm.cjs');
const { TaskRegistry } = require('./tasks.cjs');

const transcript = [
  '提议启动新版调度系统的全网部署。',
  '比如把准点率目标设为98%，这个数只是举例。',
  '机房容量不足导致试点延期。',
  '夜间运维窗口缩短导致试点延期。',
  '现有调度系统支持分站测试。',
  '新版调度系统暂缓部署。如果分站测试不达标，再考虑升级。',
  '双方决定先用现有调度系统开展分站测试。',
  '运维组负责向站点提交分站测试报告。',
  '新一轮分站测试的门槛尚未确定。',
];
const point = (kind, text, sources, state) => ({ kind, text, sources, state });
const lead = { text: '先用现有调度系统开展分站测试，新版调度系统暂缓部署。', sources: [6, 7] };
const structured = {
  overview: [lead],
  topics: [
    {
      title: '分站测试',
      points: [
        point('discussion', '现有调度系统支持分站测试。', [5]),
        point('action', transcript[7], [8], 'confirmed'),
      ],
    },
    {
      title: '新版调度系统',
      points: [
        point(
          'discussion',
          '新版调度系统暂缓部署，分站测试不达标时再考虑升级。',
          [1, 6],
          'deferred',
        ),
      ],
    },
    {
      title: '试点延期',
      points: [point('finding', '机房容量不足、夜间运维窗口缩短导致试点延期。', [3, 4])],
    },
    {
      title: '分站测试',
      points: [
        point('discussion', '现有调度系统支持分站测试。', [5]),
        point('open', '新一轮分站测试的门槛尚未确定。', [9], 'unresolved'),
      ],
    },
  ],
  causal_relations: ['机房容量不足', '夜间运维窗口缩短'].map((reason, index) => ({
    outcome: '试点延期',
    reason,
    certainty: 'explicit',
    sources: [index + 3],
  })),
};
function meetingFrom(texts) {
  return {
    id: 'meeting',
    title: '调度评审',
    language: 'zh',
    notes: '不得上传的手写笔记',
    accepted_claims: [{ text: '不得上传的已采纳笔记', sources: [{ segment_id: 'r2' }] }],
    segments: texts.map((text, i) => ({
      id: 'r' + (i + 1),
      start_ms: i * 3000,
      speaker_name: '代表',
      text,
    })),
  };
}
const config = { model: 'deepseek-v4-pro', provider: 'openai', language: 'zh' };
function plan(meeting, options = {}, store = {}) {
  return planMinutes({
    meeting,
    store,
    models: { catalog: new Map([['local', { context_size: 32768 }]]) },
    payload: { ...config, ...options },
    template: 'general',
  });
}
async function write(input, reply, store = {}) {
  const calls = [],
    drafts = [],
    progress = [];
  const result = await writeMinutes(input, {
    store,
    control: new TaskRegistry().begin('summary.generate', 'meeting'),
    generate: async (options, prompt, { onPartial }) => {
      calls.push(prompt);
      assert.ok(estimatedTokens(prompt) + options.max_tokens <= options.context_size);
      const output = reply(prompt, calls.length);
      const raw = typeof output === 'string' ? output : JSON.stringify(output);
      if (onPartial) for (let i = 1; i <= raw.length + 5; i += 6) onPartial(raw.slice(0, i));
      return raw;
    },
    emit: (_, event) => {
      progress.push(event.completed);
      if (event.draft_summary) drafts.push(event.draft_summary);
    },
  });
  assert.deepEqual(
    progress,
    [...progress].sort((a, b) => a - b),
  );
  return {
    ...materialize(result, input.meeting.segments, { language: 'zh', timed: true }),
    calls,
    drafts,
  };
}
test('按议题组织首稿，在本地和在线都只读一次，保留条件和可回听的独立分支', async () => {
  for (const options of [
    {},
    { provider: 'built-in', model: 'local' },
    { model: 'other', context_size: 32768 },
  ]) {
    const meeting = meetingFrom(transcript);
    const data = await write(plan(meeting, options), () => structured);
    assert.equal(data.calls.length, 1);
    assert.doesNotMatch(data.calls[0], /不得上传|<partial summaries>/);
    assert.equal(data.calls[0].includes('Selected passages'), options.provider === 'built-in');
    assert.equal(data.document.format, 'structured');
    assert.equal(data.document.topics.length, 3);
    assert.equal(data.markdown.match(/^### 分站测试$/gm).length, 1);
    assert.equal(data.markdown.match(/现有调度系统支持分站测试/g).length, 1);
    assert.match(
      data.markdown,
      /^## 会议摘要[\s\S]+## 行动项[\s\S]+## 议题讨论[\s\S]+## 待确认事项/,
    );
    assert.doesNotMatch(data.markdown, /98%|## 已确认决定|\[\[|^—/m);
    assert.deepEqual(
      data.document.causal_relations.map((a) => a.source_ids),
      [['r3'], ['r4']],
    );
    assert.ok(
      data.document.causal_relations.every((a) =>
        data.document.facts.some((f) => f.id === a.fact_id && f.text.includes(a.outcome)),
      ),
    );
    assert.ok(data.drafts.length >= 3);
    for (const draft of data.drafts) {
      assert.equal(draft.language, 'zh');
      assert.deepEqual(draft.claims, []);
      assert.match(draft.markdown, /暂缓部署。/);
      assert.doesNotMatch(draft.markdown, /\[\[|\{|sources|〔/);
    }
    assert.doesNotMatch(data.drafts[0].markdown, /## 行动项/);
  }
});
test('提案、举例和后续暂缓合并为一次局部复核，错误承诺、跨范围补写与旧决定不能留下', async () => {
  const input = plan(meetingFrom(transcript));
  const data = await write(input, (_prompt, n) =>
    n === 1
      ? {
          overview: [{ text: '现有调度系统支持分站测试。', sources: [5] }],
          topics: [
            {
              title: '新版调度系统',
              points: [
                point('decision', '启动新版调度系统的全网部署。', [1], 'confirmed'),
                point('figure', '准点率目标是98%。', [2]),
                point('action', '启动新版调度系统的全网部署。', [1], 'proposed'),
                point('action', transcript[7], [8], 'confirmed'),
              ],
            },
          ],
        }
      : {
          overview: [],
          topics: [
            {
              title: '新版调度系统',
              points: [
                point('decision', '启动新版调度系统的全网部署。', [1], 'confirmed'),
                point(
                  'discussion',
                  '新版调度系统暂缓部署，分站测试不达标时再考虑升级。',
                  [1, 6],
                  'deferred',
                ),
                point('figure', '准点率目标是98%。', [2]),
                point('discussion', transcript[3], [4]),
              ],
            },
          ],
        },
  );
  assert.equal(data.calls.length, 2);
  assert.deepEqual(
    [...data.calls[1].matchAll(/^S(\d+) /gm)].map((m) => Number(m[1])),
    [1, 2, 6],
  );
  assert.doesNotMatch(data.markdown, /全网部署|98%|夜间运维|## 已确认决定/);
  assert.match(data.markdown, /暂缓部署/);
  assert.match(data.markdown, /运维组负责/);
  assert.ok(data.drafts.every((draft) => !draft.markdown.includes('全网部署')));
});
test('后来的个人意见不能推翻已确认的计划，已确认与条件备选分开', async () => {
  const meeting = meetingFrom([
    '双方决定下周开展分站测试。',
    '我建议取消分站测试。',
    '如果分站测试失败，再考虑升级。',
  ]);
  const data = await write(plan(meeting), () => ({
    overview: [{ text: '下周开展分站测试。', sources: [1] }],
    topics: [
      {
        title: '分站测试',
        points: [
          point('discussion', meeting.segments[1].text, [2], 'proposed'),
          point('discussion', meeting.segments[2].text, [3], 'conditional'),
        ],
      },
    ],
  }));
  assert.equal(data.calls.length, 1);
  assert.match(data.markdown, /下周开展分站测试/);
  assert.equal(
    data.document.facts.some((f) => f.kind === 'action'),
    false,
  );
});
test('预览识别被拆开的转义符和括号，只发布完整议题，拒绝越界引用及未完整的主题', () => {
  const text = '确认“a}b”与"c\\d"。';
  const drafts = [];
  const read = previewReader({ segments: [{ text }], language: 'zh', standard: true }, (value) =>
    drafts.push(value),
  );
  const raw = JSON.stringify({
    overview: [{ text, sources: [1] }],
    topics: [{ title: '名称', points: [point('discussion', '另一个名称。', [10])] }],
  });
  for (let i = 1; i < raw.length; i++) read(raw.slice(0, i));
  assert.equal(drafts.length, 1);
  assert.equal(drafts[0].markdown, '## 会议摘要\n- ' + text);
});
test('声明多种原因仍须逐一核实，保留单条有效原因，拒绝重复、否定、提问和口语填充', () => {
  const sources = meetingFrom([
    '机房容量不足导致试点延期。',
    '其实我们这边的一些导致试点延期。',
    '试点延期不是因为运维紧张。',
    '网络拥塞导致试点延期吗？',
  ]).segments;
  const data = readDocument(
    JSON.stringify({
      overview: [{ text: '机房容量不足导致试点延期。', sources: [1] }],
      causal_relations: [
        '机房容量不足',
        '其实我们这边的一些',
        '运维紧张',
        '网络拥塞',
        '容量不足',
      ].map((reason, i) => ({
        reason,
        outcome: '试点延期',
        certainty: 'explicit',
        sources: [(i % 4) + 1],
      })),
    }),
    { standard: true, language: 'zh', segments: sources },
  );
  const result = materialize(data, sources, { language: 'zh' });
  assert.deepEqual(
    result.document.causal_relations.map((link) => link.reason),
    ['机房容量不足'],
  );
  assert.match(result.markdown, /机房容量不足/);
});
test('真实事件流只在首稿展示已完成的段落，重生成失败时旧稿和保存次数保持不变', async (t) => {
  const meeting = meetingFrom(transcript);
  const events = [];
  let saves = 0,
    round = 0;
  const worker = {
    store: {
      getMeeting: () => meeting,
      meetingExists: () => true,
      saveSummary: (_id, data) => {
        meeting.summary = { data };
        saves++;
        return true;
      },
    },
    models: { catalog: new Map() },
    settings: { llm: {} },
    tasks: new TaskRegistry(),
    emit: (name, data) => events.push([name, data]),
  };
  const run = () =>
    createLLMHandlers(worker)['summary.generate']({
      ...config,
      endpoint: 'https://example.invalid/v1',
      meeting_id: meeting.id,
      consent: true,
    });
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (_url, { body }) => {
    requests.push(JSON.parse(body));
    const raw = JSON.stringify(structured);
    if (round++) return Response.json({ choices: [{ message: { content: raw.slice(0, -10) } }] });
    const delta = (content) =>
      'data: ' + JSON.stringify({ choices: [{ index: 0, delta: { content } }] }) + '\n\n';
    const cut = raw.indexOf('"topics"');
    return new Response(delta(raw.slice(0, cut)) + delta(raw.slice(cut)) + 'data: [DONE]\n\n', {
      headers: { 'content-type': 'text/event-stream' },
    });
  });
  const first = await run();
  assert.equal(saves, 1);
  assert.ok(requests[0].stream);
  assert.ok(events.some(([name, data]) => name === 'summary.progress' && data.draft_summary));
  events.length = 0;
  await assert.rejects(run(), { code: 'error.summary.empty_response' });
  assert.ok(requests.slice(1).every((r) => !r.stream));
  assert.ok(events.every(([, data]) => !data.draft_summary));
  assert.equal(saves, 1);
  assert.equal(meeting.summary.data, first);
});

test('校验最终取消、更正后的值和举例范围，不将局部例子移用到另一项决定', async () => {
  for (const [quotes, amount, valid] of [
    [['预算方案决定为20万。', '预算方案取消。'], 20, false],
    [['预算方案原定为20万。', '预算方案改为30万。'], 30, true],
    [['预算方案原定为20万。', '预算方案改为30万。'], 20, false],
    [['例如，预算方案可以设为20万，今天的决定是下周继续讨论。'], 20, false],
  ]) {
    const answer = {
      overview: [{ text: '现场验收结束。', sources: [1] }],
      topics: [
        {
          title: '预算方案',
          points: [
            point(
              'decision',
              '预算方案为' + amount + '万。',
              quotes.map((_, i) => i + 2),
              'confirmed',
            ),
          ],
        },
      ],
    };
    const result = await write(plan(meetingFrom(['现场验收结束。', ...quotes])), () => answer);
    assert.equal(result.markdown.includes('预算方案为'), valid, quotes.join(''));
    assert.equal(result.calls.length, valid ? 1 : 2);
  }
});
test('同段同类的不同数字分别保留，百分比和单位禁止换对象', async () => {
  const data = await write(
    plan(
      meetingFrom([
        '现场验收结束。',
        '预算方案20万，报价30万。',
        '在线率为80%，达标率为65%。',
        '仓库库存为30台。',
      ]),
    ),
    (_prompt, n) => ({
      overview: n === 1 ? [{ text: '现场验收结束。', sources: [1] }] : [],
      topics: [
        {
          title: '预算',
          points: [
            point('figure', '预算方案20万。', [2]),
            point('figure', n === 1 ? '报价31万。' : '报价30万。', [2]),
            point('figure', '在线率为65%。', [3]),
            point('figure', '仓库库存为30件。', [4]),
          ],
        },
      ],
    }),
  );
  assert.equal(data.calls.length, 2);
  assert.match(data.markdown, /预算方案20万。[\s\S]+报价30万/);
  assert.doesNotMatch(data.markdown, /31万|65%|30件/);
});
test('同一原因的重叠摘录不能拆成两条分支，译文也检查原始依据', () => {
  const segments = meetingFrom(['服务器硬盘空间不足导致程序启动失败。']).segments;
  for (const translated of [true, false]) {
    const parse = readDocument(
      JSON.stringify({
        overview: [{ text: '程序启动失败。', sources: [1] }],
        causal_relations: ['硬盘空间', '空间不足'].map((reason, i) => ({
          reason: translated ? ['Disk space', 'Insufficient space'][i] : reason,
          outcome: translated ? 'Startup failure' : '程序启动失败',
          original: { outcome: '程序启动失败', reason },
          certainty: 'explicit',
          sources: [1],
        })),
      }),
      { standard: true, segments, language: 'zh' },
    );
    assert.deepEqual(
      materialize(parse, segments, { translated, language: 'zh' }).document.causal_relations,
      [],
    );
  }
});

test('后续明确撤销的摘要不能展示或提交，旧版 Markdown 同样核对例子和已取消事项', async () => {
  const meeting = meetingFrom([
    '双方决定下周开展分站测试。',
    '分站测试取消。',
    '比如把准点率设为98%，这个数只是举例。',
  ]);
  const draft = {
    overview: [{ text: '下周开展分站测试。', sources: [1] }],
    topics: [
      { title: '分站测试', points: [point('decision', '下周开展分站测试。', [1], 'confirmed')] },
    ],
  };
  const previews = [];
  previewReader({ segments: meeting.segments, standard: true, language: 'zh' }, (value) =>
    previews.push(value),
  )(JSON.stringify(draft).split('"topics"')[0]);
  assert.deepEqual(previews, []);
  const corrected = await write(plan(meeting), (_p, n) =>
    n === 1 ? draft : { overview: [{ text: '分站测试取消。', sources: [1, 2] }], topics: [] },
  );
  assert.match(corrected.markdown, /分站测试取消/);
  assert.doesNotMatch(corrected.markdown, /下周开展/);
  for (const statement of [
    '下周开展分站测试。 [[decision:S1]]',
    '准点率设为98%。 [[decision:S3]]',
  ]) {
    await assert.rejects(
      write(plan(meeting), () => '## 会议摘要\n- ' + statement),
      { code: 'error.summary.empty_response' },
    );
  }
});

test('同一段同时提到两个主题时，原因图定位到该结果对应的正文', () => {
  const segments = meetingFrom([
    '本月预算符合预期。机房容量不足导致试点延期。',
    '网络连接中断导致试点延期。',
  ]).segments;
  const content = {
    overview: [{ text: '本月预算符合预期。', sources: [1] }],
    topics: [
      { title: '试点进展', points: [point('discussion', '机房容量不足导致试点延期。', [1])] },
    ],
    causal_relations: ['机房容量不足', '网络连接中断'].map((reason, i) => ({
      reason,
      outcome: '试点延期',
      certainty: 'explicit',
      sources: [i + 1],
    })),
  };
  const render = () =>
    materialize(
      readDocument(JSON.stringify(content), { segments, language: 'zh', standard: true }),
      segments,
      { language: 'zh' },
    );
  const data = render();
  assert.deepEqual(
    data.document.causal_relations.map((c) => c.fact_id),
    [data.document.facts[1].id, data.document.facts[1].id],
  );
  content.topics = [];
  assert.deepEqual(render().document.causal_relations, []);
});
test('实际窗口预算包含背景与完整模板，切换 32K 后整场仍能一次生成', async () => {
  const meeting = meetingFrom(['排班方案已确认。' + '现场已核对。'.repeat(1190)]);
  const input = plan(
    meeting,
    { provider: 'built-in', model: 'local' },
    { meetingBackground: () => '背景'.repeat(950) },
  );
  assert.equal(input.options.context_size, 32768);
  const data = await write(input, () => ({
    overview: [{ text: '排班方案已确认。', sources: [1] }],
    topics: [],
  }));
  assert.equal(data.calls.length, 1);
  assert.match(data.calls[0], /背景/);
});

test('超窗会议把前后表态和条件一并归并，中间块无依据时不发布半成品，重试只补该块', async () => {
  const speeches = [
    '提议在北区上线新版配送平台。',
    '北区仓库只能夜间交接。',
    '新版配送平台暂缓上线。',
    '双方决定先测试现有平台。',
  ];
  const meeting = meetingFrom(speeches.map((text) => text + '仓库明细已经核验。'.repeat(55)));
  const cache = new Map();
  const store = {
    one: (sql, _mid, position, key) =>
      sql.includes('summary_chunks') ? cache.get(position + key) : null,
    run: (sql, position, key, facts) => {
      if (sql.includes('INSERT')) cache.set(position + key, { facts });
    },
  };
  const input = plan(meeting, { context_size: 5120, max_tokens: 1500 }, store);
  assert.ok(input.transcriptCost > input.available - input.options.max_tokens);
  const readIds = [];
  let missing = true;
  const reply = (prompt) => {
    if (prompt.includes('Intermediate step: extract distinct evidence')) {
      const id = Number(prompt.match(/^S(\d+) /m)[1]);
      readIds.push(id);
      if (id === 2 && missing) return { notes: [] };
      return {
        notes: [
          {
            kind: 'finding',
            topic: '上线范围',
            text: speeches[id - 1],
            refs: [{ id, quote: speeches[id - 1] }],
          },
        ],
      };
    }
    if (prompt.includes('Intermediate source check.')) {
      const { items } = JSON.parse(prompt.split('\n').at(-1));
      return { edits: items.map(({ n, text, sources }) => ({ n, text, sources })) };
    }
    assert.match(prompt, /<partial summaries>[\s\S]+北区仓库只能夜间交接/);
    assert.match(prompt, /<original_turns>[\s\S]+S1 \[[\s\S]+S3 \[[\s\S]+S4 \[/);
    return {
      overview: [{ text: '新版配送平台暂缓上线，先测试现有平台。', sources: [1, 3, 4] }],
      topics: [{ title: '交接条件', points: [point('discussion', '北区仓库只能夜间交接。', [2])] }],
    };
  };
  await assert.rejects(write(input, reply, store), /Missing block evidence/);
  assert.ok(cache.size > 0);
  const completed = [...cache.values()].flatMap((c) =>
    JSON.parse(c.facts).flatMap((row) => row.ids),
  );
  readIds.length = 0;
  missing = false;
  const data = await write(input, reply, store);
  assert.ok(readIds.includes(2));
  assert.ok(readIds.every((id) => !completed.includes(id)));
  assert.match(data.markdown, /暂缓上线/);
  assert.doesNotMatch(data.markdown, /提议在北区上线/);
  assert.ok(data.drafts.every((draft) => !draft.markdown.includes('提议在北区')));
});

test('中文口述大数支持等值数字，拒绝改变量级，回听仍展示原句', () => {
  const segments = meetingFrom([
    '本期处理五百万条记录。',
    '预计费用二十五万元。',
    '订货一百二万套。',
    '先跑五百万底包。',
  ]).segments;
  const result = readDocument(
    JSON.stringify({
      overview: [{ text: '本期处理 500 万条记录。', sources: [1] }],
      topics: [
        {
          title: '数量核对',
          points: [
            point('figure', '预计费用25万元。', [2]),
            point('figure', '本期处理500亿条记录。', [1]),
            point('figure', '本期处理500条记录。', [1]),
            point('figure', '订货102万套。', [3]),
            point('figure', '先跑五百万元包。', [4]),
          ],
        },
      ],
    }),
    { standard: true, segments, language: 'zh' },
  );
  const saved = materialize(result, segments, { language: 'zh' });
  assert.match(saved.markdown, /500 万条记录/);
  assert.match(saved.markdown, /25万元/);
  assert.doesNotMatch(saved.markdown, /500亿|500条|102万|五百万元包/);
  assert.equal(saved.claims[0].sources[0].text, '本期处理五百万条记录。');
});

test('同一句的暂缓和继续分开核对，保留另一个交付物', async () => {
  const meeting = meetingFrom([
    '机房巡检完成。',
    '运营组负责提交巡检记录。',
    '新版系统先不部署，巡检记录照常提交。',
  ]);
  const data = await write(plan(meeting), () => ({
    overview: [{ text: '机房巡检完成。', sources: [1] }],
    topics: [
      {
        title: '交付安排',
        points: [point('action', '运营组负责提交巡检记录。', [2], 'confirmed')],
      },
    ],
  }));
  assert.equal(data.calls.length, 1);
  assert.match(data.markdown, /运营组负责提交巡检记录/);
});

test('会末重申同一暂缓安排不撤销已确认的决定，也不触发额外重读', async () => {
  const meeting = meetingFrom([
    '本周完成机房盘点。',
    '双方决定暂缓远程系统升级。',
    '远程系统升级这周先不做。',
  ]);
  const data = await write(plan(meeting), () => ({
    overview: [{ text: '本周完成机房盘点。', sources: [1] }],
    topics: [
      { title: '远程系统', points: [point('decision', '暂缓远程系统升级。', [2], 'confirmed')] },
    ],
  }));
  assert.equal(data.calls.length, 1);
  assert.match(data.markdown, /暂缓远程系统升级/);
});

test('改口前有停顿且同一说话人跨段补充条件时一起复核，个人建议不覆盖决定', async () => {
  const meeting = meetingFrom([
    '开始远程系统升级。',
    '机房巡检已结束。',
    '远程系统升级，我们还是，等一等吧。',
    '等一等，等到设备恢复。',
    '我的个人建议是，如果说嗯。先不做远程系统升级。',
  ]);
  meeting.segments.forEach((s) =>
    Object.assign(s, { speaker: 'a', track: 'mix', end_ms: s.start_ms + 1100 }),
  );
  const data = await write(plan(meeting), (_p, n) => ({
    overview: n === 1 ? [{ text: '机房巡检已结束。', sources: [2] }] : [],
    topics: [
      {
        title: '远程系统',
        points: [
          n === 1
            ? point('decision', '开始远程系统升级。', [1], 'confirmed')
            : point('discussion', '远程系统升级等到设备恢复后再安排。', [3, 4], 'deferred'),
        ],
      },
    ],
  }));
  assert.equal(data.calls.length, 2);
  assert.deepEqual(
    [...data.calls[1].matchAll(/^S(\d+) /gm)].map((m) => Number(m[1])),
    [1, 3, 4],
  );
  assert.doesNotMatch(data.markdown, /开始远程系统升级/);
  assert.match(data.markdown, /等到设备恢复/);
});

test('小窗口归并多次截断时按来源整理完整章节，不再要求小模型重写全篇', async () => {
  const detail = '车间安全巡检材料已提交。'.repeat(16);
  const texts = Array.from(
    { length: 40 },
    (_, i) => '第' + (i + 1) + '组完成验收。' + detail + '临时记录。'.repeat(30),
  );
  const meeting = meetingFrom(texts);
  for (const strategy of ['whole', 'segmented']) {
    const input = plan(meeting, {
      provider: 'built-in',
      model: 'local',
      strategy,
      context_size: 4096,
    });
    let truncated = 0;
    const data = await write(input, (prompt) => {
      if (prompt.includes('Intermediate step: extract distinct evidence')) {
        return {
          notes: [...prompt.matchAll(/^S(\d+) /gm)].map((m) => ({
            text: detail,
            kind: 'finding',
            refs: [{ id: Number(m[1]), quote: '安全巡检材料已提交' }],
          })),
        };
      }
      if (prompt.includes('Compress these partial summaries')) return prompt.split('\n').at(-1);
      assert.match(prompt, /<partial summaries>/);
      const ids = [...prompt.matchAll(/\[\[conclusion:S(\d+)\]\]/g)].map((m) => Number(m[1]));
      assert.ok(ids.length);
      if (ids.length > 2) {
        truncated++;
        throw new Error('Model response reached the output limit');
      }
      const records = ids.map((id) => ({ text: '第' + id + '组完成验收。', sources: [id] }));
      return { overview: records, topics: [] };
    });
    assert.ok(truncated > 1);
    assert.equal(data.markdown.match(/^## 会议摘要$/gm).length, 1);
    assert.deepEqual(
      data.document.facts.map((fact) => fact.source_ids),
      texts.map((_, i) => ['r' + (i + 1)]),
    );
    assert.ok(data.calls.length < 120);
    assert.equal(data.drafts.length, 0);
  }
});

test('同一场会议可整场撰写或分段核实，跨分块的双原因仍能在正文定位', async () => {
  const meeting = meetingFrom(transcript.map((s) => s + '背景资料已归档。'.repeat(91)));
  for (const provider of ['built-in', 'openai']) {
    const options = provider === 'built-in' ? { provider, model: 'local' } : { provider };
    const whole = await write(plan(meeting, options), () => structured);
    assert.equal(whole.calls.length, 1);
    const input = plan(meeting, { ...options, strategy: 'segmented' });
    const seen = [];
    const data = await write(input, (prompt) => {
      if (prompt.includes('Intermediate step: extract distinct evidence')) {
        const ids = [...prompt.matchAll(/^S(\d+) /gm)].map((m) => Number(m[1]));
        seen.push(...ids);
        assert.ok(ids.length < transcript.length);
        return {
          notes: ids.map((id) => ({
            kind: 'finding',
            text: transcript[id - 1],
            refs: [{ id, quote: transcript[id - 1] }],
          })),
        };
      }
      if (prompt.includes('Intermediate source check.')) {
        const { items } = JSON.parse(
          prompt.split('\n').find((line) => line.startsWith('{"speech":')),
        );
        return { edits: items.map(({ n, text, sources }) => ({ n, text, sources })) };
      }
      assert.match(prompt, /<partial summaries>/);
      return structured;
    });
    assert.deepEqual(
      seen,
      transcript.map((_, i) => i + 1),
    );
    assert.equal(data.markdown, whole.markdown);
    assert.equal(data.document.causal_relations.length, 2);
  }
  const long = meetingFrom(['季度工作。'.repeat(4100)]);
  assert.equal(plan(long, { provider: 'built-in', model: 'local' }).context, 32768);
  assert.equal(
    plan(long, { provider: 'built-in', model: 'local', strategy: 'segmented' }).context,
    16384,
  );
});

test('同一话轮里已确认的第一步和有条件的后续工作可以并存，未获采纳的建议不能写成决定', async () => {
  const speech = [
    '本周完成了机房盘点。',
    '那我们先匹配这两百万条记录，返回测试结果。如果效果一般，到时再升级，行吗？',
    '我个人建议另外开通新通道，如果预算够的话。',
    '技术组把接口文档发给采购。',
  ];
  const result = await write(plan(meetingFrom(speech)), (prompt, n) => {
    if (n === 1)
      return {
        overview: [{ text: speech[0], sources: [1] }],
        topics: [
          {
            title: '测试安排',
            points: [
              {
                ...point(
                  'decision',
                  '先匹配两百万条记录，测试效果一般时再升级。',
                  [2],
                  'confirmed',
                ),
                basis: '先匹配这两百万条记录',
              },
              {
                ...point('decision', '如果预算够就开通新通道。', [3], 'confirmed'),
                basis: '我个人建议另外开通新通道',
              },
              {
                ...point('action', '采购组负责提交接口文档。', [4], 'confirmed'),
                basis: '采购组负责提交',
              },
            ],
          },
        ],
      };
    assert.match(prompt, /Check the numbered draft items/);
    assert.doesNotMatch(prompt, /^S2 /m);
    return {
      edits: [
        { n: 1, kind: 'discussion', text: '新通道仍是建议，取决于预算。', sources: [3] },
        {
          n: 2,
          kind: 'action',
          text: '技术组把接口文档发给采购。',
          basis: '技术组把接口文档发给采购',
          sources: [4],
        },
        { n: 2, kind: 'action', text: '另给采购组提交文件。', sources: [4] },
        { n: 3, kind: 'decision', text: '开通新通道。', sources: [3] },
      ],
    };
  });
  assert.equal(result.calls.length, 2);
  assert.match(result.markdown, /## 已确认决定\n- 先匹配两百万条记录/);
  assert.match(result.markdown, /## 行动项\n- 技术组把接口文档发给采购/);
  assert.match(result.markdown, /### 测试安排\n- 新通道仍是建议/);
  assert.doesNotMatch(result.markdown, /采购组|开通新通道/);
});

test('复核不能把同批其他问题的证据或补写的决定放回正文', async () => {
  const meeting = meetingFrom(['预算审核已结束。', '预算上限40万。', '采购报价60万。']);
  const data = await write(plan(meeting), (_p, n) =>
    n === 1
      ? {
          overview: [{ text: meeting.segments[0].text, sources: [1] }],
          topics: [
            {
              title: '预算',
              points: [
                point('figure', '预算上限60万。', [2]),
                point('figure', '采购报价40万。', [3]),
              ],
            },
          ],
        }
      : {
          edits: [
            { n: 1, kind: 'figure', text: '采购报价60万。', sources: [3] },
            { n: 2, kind: 'decision', text: '采购报价60万。', basis: '采购报价60万', sources: [3] },
          ],
        },
  );
  assert.equal(data.calls.length, 2);
  assert.doesNotMatch(data.markdown, /报价|上限|决定/);
});

test('承诺依据不能从否定词后开始，跨议题同一行动只展示一次并保留全部来源', async () => {
  const action = '运维组负责交付夜间调度测试报告。';
  const meeting = meetingFrom(['机房巡检结束。', '我们不同意启动新版系统部署。', action, action]);
  const data = await write(plan(meeting), (_prompt, n) =>
    n === 1
      ? {
          overview: [{ text: '机房巡检结束。', sources: [1] }],
          topics: [
            {
              title: '系统计划',
              points: [
                {
                  ...point('decision', '启动新版系统部署。', [2], 'confirmed'),
                  basis: '同意启动新版系统部署',
                },
              ],
            },
            { title: '调度测试', points: [point('action', action, [3], 'confirmed')] },
            { title: '测试结果', points: [point('action', action, [4], 'confirmed')] },
          ],
        }
      : {
          edits: [
            {
              n: 1,
              kind: 'decision',
              text: '启动新版系统部署。',
              sources: [2],
              basis: '同意启动新版系统部署',
            },
          ],
        },
  );
  assert.doesNotMatch(data.markdown, /已确认决定|启动新版/);
  assert.equal(data.markdown.match(/运维组负责/g).length, 1);
  assert.deepEqual(data.document.facts.find((row) => row.kind === 'action').source_ids, [
    'r3',
    'r4',
  ]);
});

test('相对日期注释仅用于对齐时间，承诺必须能追溯到实际说过的文字', () => {
  const meeting = meetingFrom(['会上确认交付安排。', '我明天提交测试报告。']);
  meeting.meeting_date = '2026-12-29';
  const { annotated } = plan(meeting);
  for (const basis of ['我明天提交测试报告', '我明天（12 月 30 日）提交测试报告', '12 月 30 日']) {
    const document = readDocument(
      JSON.stringify({
        facts: [
          { kind: 'overview', text: '会上确认交付安排。', sources: [1] },
          { kind: 'action', text: '12月30日提交测试报告。', sources: [2], basis },
        ],
      }),
      { segments: annotated, language: 'zh', standard: true },
    );
    assert.equal(document.rows.length, basis === '12 月 30 日' ? 1 : 2);
  }
});

test('复核也会遇到实际输出限制，只拆受影响的请求，拒绝被后文否决的摘要', async () => {
  const meeting = meetingFrom([
    '双方同意启动新版系统部署。',
    '我们不同意启动新版系统部署。',
    '建议周一提交测试报告。',
  ]);
  const data = await write(plan(meeting), (prompt, n) => {
    if (n === 1)
      return {
        overview: [{ text: '启动新版系统部署。', sources: [1] }],
        topics: [
          { title: '报告', points: [point('action', '周一提交测试报告。', [3], 'confirmed')] },
        ],
      };
    const ids = [...prompt.matchAll(/^S(\d+) /gm)].map((m) => Number(m[1]));
    if (ids.length > 2) throw new Error('Model response reached the output limit');
    if (ids.includes(1)) {
      assert.deepEqual(ids, [1, 2]);
      return {
        edits: [{ n: 1, kind: 'overview', text: '新版系统部署尚未达成一致。', sources: [1, 2] }],
      };
    }
    assert.deepEqual(ids, [3]);
    return { edits: [{ n: 1, kind: 'discussion', text: '建议周一提交测试报告。', sources: [3] }] };
  });
  assert.equal(data.calls.length, 4);
  assert.match(data.markdown, /尚未达成一致/);
  assert.doesNotMatch(data.markdown, /行动项|启动新版系统/);
});

test('补读输出被截断保留有依据的摘要，不能因此覆盖依据更全的旧稿', async () => {
  const meeting = meetingFrom(
    Array.from({ length: 36 }, (_, i) => '第' + (i + 1) + '组完成验收。'),
  );
  const reply = (_p, n) => {
    if (n === 2) throw new Error('Model response reached the output limit');
    return { overview: [{ text: meeting.segments[0].text, sources: [1] }], topics: [] };
  };
  const data = await write(plan(meeting), reply);
  assert.equal(data.calls.length, 2);
  assert.match(data.markdown, /第1组/);
  meeting.summary = {
    data: {
      markdown: '旧稿',
      claims: [{ sources: [{ segment_id: 'r1' }, { segment_id: 'r30' }] }],
    },
  };
  await assert.rejects(write(plan(meeting), reply), { code: 'error.summary.empty_response' });
});

test('不足128个输入 token 的短事实同样可以沿引用拆分，单条持续失败不重试原样输入', async () => {
  const meeting = meetingFrom([
    '销售清单已核对。',
    '支出清单已核对。',
    '设备清单已核对。',
    '采购清单已核对。',
  ]);
  const input = plan(meeting, { strategy: 'segmented', model: 'other' });
  let limit = 2,
    markdown = false;
  const reply = (prompt) => {
    if (prompt.includes('Intermediate step:'))
      return meeting.segments
        .map(({ text }, i) => text + ' [[conclusion:S' + (i + 1) + ']]')
        .join('\n');
    const ids = [...prompt.matchAll(/\[\[conclusion:S(\d+)\]\]/g)].map((m) => Number(m[1]));
    if (ids.length > limit) throw new Error('Model response reached the output limit');
    if (markdown)
      return ids
        .map((id) => '- ' + meeting.segments[id - 1].text + ' [[conclusion:S' + id + ']]')
        .join('\n');
    return {
      overview: ids.map((id) => ({ text: meeting.segments[id - 1].text, sources: [id] })),
      topics: [],
    };
  };
  const data = await write(input, reply);
  assert.equal(data.calls.length, 4);
  assert.deepEqual(
    data.document.facts.map((f) => f.source_ids),
    [['r1'], ['r2'], ['r3'], ['r4']],
  );
  markdown = true;
  assert.equal((await write(input, reply)).markdown, data.markdown);
  limit = 0;
  await assert.rejects(write(input, reply), /output limit/);
});

test('改写后的跨段理由须有双侧原话并通过复核，不能借同批其他条目的引用或伪造复核字段', async () => {
  const meeting = meetingFrom([
    '本周检测设备不足，补货可能要到下个月。',
    '新厂试运行先等一等，等检测设备补足再启动。',
    '其他生产线已完成验收。',
  ]);
  for (const seg of meeting.segments) seg.speaker = 'A';
  const link = {
    outcome: '等检测设备补足后再启动新厂试运行',
    reason: '本周检测设备不足',
    certainty: 'explicit',
    original: { outcome: '新厂试运行先等一等', reason: '本周检测设备不足' },
    sources: [1, 2],
  };
  const answer = {
    overview: [{ text: '新厂试运行暂缓。', sources: [2] }],
    topics: [{ title: '设备准备', points: [point('discussion', '本周检测设备不足。', [1])] }],
    causal_relations: [
      { ...link, reviewed: true },
      { ...link, reason: '其他生产线已完成验收', sources: [2, 3] },
    ],
  };
  for (const confirmed of [false, true]) {
    const data = await write(plan(meeting), (prompt) => {
      if (!prompt.includes('Check the numbered draft items')) return answer;
      const checked = JSON.parse(prompt.match(/<links>(.+)<\/links>/u)[1]);
      assert.equal(checked.length, 1);
      assert.doesNotMatch(prompt, /其他生产线/u);
      return { edits: [], verified_links: confirmed ? [1, 2] : [] };
    });
    assert.equal(data.calls.length, 2);
    const links = data.document.causal_relations;
    assert.equal(links.length, Number(confirmed));
    if (confirmed) {
      assert.equal(links[0].fact_id, data.document.facts[0].id);
      assert.deepEqual(links[0].source_ids, ['r1', 'r2']);
      assert.equal(links[0].reason, '可能 · 本周检测设备不足');
    }
  }
});

test('生成计划固定模型、提取窗口及分段方式，同一块切换格式不会重载内置模型', () => {
  const meeting = meetingFrom(Array.from({ length: 16 }, () => '核对采购计划。'.repeat(300)));
  const payload = { ...config, provider: 'built-in', model: 'local', strategy: 'unknown' };
  const input = plan(meeting, payload);
  payload.strategy = 'segmented';
  assert.equal(input.options.strategy, 'whole');
  assert.equal(input.execution.direct, false);
  assert.equal(input.execution.quoted, true);
  assert.equal(input.stages.quoted.settings.context_size, 16384);
  assert.equal(input.stages.cited.settings.context_size, 16384);
  assert.equal(input.stages.write.settings.context_size, 32768);
  assert.equal(input.stages.compress.settings.context_size, 32768);
  assert.ok(
    [
      input,
      input.execution,
      input.options,
      input.stages,
      ...Object.values(input.stages).flatMap((stage) => [stage, stage.settings]),
    ].every(Object.isFrozen),
  );
});

test('首稿协议损坏且未发布内容时，下一次有效响应仍按完整条目预览', async () => {
  const result = await write(plan(meetingFrom(transcript)), (_prompt, n) =>
    n === 1 ? { overview: [{ wrong: 'invalid' }] } : structured,
  );
  assert.equal(result.calls.length, 2);
  assert.ok(result.drafts.length > 0);
  assert.doesNotMatch(result.drafts[0].markdown, /invalid/);
});

test('长会只给疑点分配复核编号，复核不能重写已确认的摘要和决定', async () => {
  const meeting = meetingFrom([
    '双方决定先做现有方案的试点。',
    '本次预算25万元。',
    ...Array(25).fill('其他讨论内容。'),
  ]);
  const result = await write(plan(meeting), (prompt, n) => {
    if (n === 1)
      return {
        overview: [{ text: '双方决定先做现有方案的试点。', sources: [1] }],
        topics: [
          {
            title: '试点',
            points: [
              point('decision', '双方同意先做现有方案的试点。', [1], 'confirmed'),
              point('figure', '本次预算50万元。', [2]),
              point('discussion', '其他讨论内容。', [12, 25]),
            ],
          },
        ],
      };
    assert.doesNotMatch(prompt, /双方决定先做|双方同意先做|其他讨论内容/u);
    assert.match(prompt, /^S2 /m);
    return {
      edits: [
        { n: 1, kind: 'overview', text: '未形成可执行结论。', sources: [1, 2] },
        { n: 2, remove: true },
      ],
    };
  });
  assert.equal(result.calls.length, 2);
  assert.match(result.markdown, /双方决定/);
  assert.match(result.markdown, /双方同意/);
  assert.doesNotMatch(result.markdown, /未形成|50万元/);
});

test('每个议题独立核实原话的两端，保留推测和前提，生成和回听使用同一条目', async () => {
  const meeting = meetingFrom([
    '供应商原料短缺导致生产线停工。',
    '仓库突然断电，所以首批货物可能延迟入库。',
    '核对合同需要获取原始清单。',
  ]);
  const draft = {
    overview: [{ text: '生产线停工，首批货物入库受影响。', sources: [1, 2] }],
    topics: [
      { title: '工厂', points: [point('discussion', '生产线暂时停工。', [1])] },
      { title: '仓储', points: [point('discussion', '首批货物入库时间未定。', [2])] },
      { title: '合同', points: [point('discussion', '核对合同还缺原始清单。', [3])] },
    ],
  };
  const links = [
    { n: 1, reason: '供应商原料短缺', outcome: '生产线停工' },
    { n: 2, reason: '仓库突然断电', outcome: '首批货物延迟入库' },
    { n: 3, reason: '获取原始清单', outcome: '核对合同' },
  ];
  const response = (prompt) =>
    prompt.includes('Extract supported explanations') ? { links } : draft;
  const data = await write(plan(meeting), response);
  assert.deepEqual(
    data.document.causal_relations.map((r) => [r.outcome, r.reason, r.source_ids]),
    [
      ['生产线停工', '供应商原料短缺', ['r1']],
      ['首批货物延迟入库', '可能 · 仓库突然断电', ['r2']],
      ['核对合同', '前提 · 获取原始清单', ['r3']],
    ],
  );
  assert.deepEqual(
    data.document.causal_relations.map((r) => r.fact_id),
    data.document.facts.slice(1).map((r) => r.id),
  );
  const failed = await write(plan(meeting), (prompt) => {
    if (prompt.includes('Extract supported explanations'))
      throw Object.assign(new Error('unavailable'), { status: 503 });
    return draft;
  });
  assert.equal(failed.markdown, data.markdown);
  assert.deepEqual(failed.document.causal_relations, []);
  await assert.rejects(
    write(plan(meeting), (prompt) => {
      if (prompt.includes('Extract supported explanations'))
        throw Object.assign(new Error('unauthorized'), { status: 401 });
      return draft;
    }),
    /unauthorized/u,
  );
});

test('补充归因不能换主体、翻转动作、串用另一因果句或为疑问定性', async () => {
  const speech = '旧仓库突然断电导致首批货物出库延期，工厂失火导致生产线停工。';
  const meeting = meetingFrom([speech]);
  const run = (text, links) =>
    write(plan(meeting), (prompt) =>
      prompt.includes('Extract supported explanations')
        ? { links }
        : {
            overview: [{ text: '生产线停工。', sources: [1] }],
            topics: [{ title: '风险', points: [point('discussion', text, [1])] }],
          },
    );
  const good = { n: 1, outcome: '首批货物出库延期', reason: '旧仓库突然断电' };
  const body = '旧仓库突然断电，首批货物出库延期，生产线停工。';
  assert.deepEqual(
    (
      await run(body, [
        { ...good, reason: '新仓库突然断电' },
        { ...good, outcome: '首批货物入库延期' },
        { ...good, outcome: '生产线停工' },
        { ...good, n: 2 },
        { ...good, n: 999 },
      ])
    ).document.causal_relations,
    [],
  );
  assert.equal((await run(body, [good])).document.causal_relations.length, 1);
  assert.deepEqual((await run('首批货物出库延期了吗？', [good])).document.causal_relations, []);
});

test('同段已核实第一项不屏蔽第二项，失去引用或复核被删除时不能挂在其他条目', async () => {
  const meeting = meetingFrom(['停电检修导致仓库关闭。运输受阻导致原料短缺。']);
  const data = await write(plan(meeting), (prompt) => {
    if (prompt.includes('Extract supported explanations')) {
      const input = JSON.parse(prompt.split('\n').at(-1));
      assert.equal(input.length, 1);
      assert.equal(input[0].reason, '运输受阻');
      return { links: [{ n: 1, reason: '运输受阻', outcome: '原料短缺' }] };
    }
    return {
      overview: [{ text: '仓库关闭，原料短缺。', sources: [1] }],
      topics: [
        { title: '库存', points: [point('discussion', '停电检修导致仓库关闭。原料短缺。', [1])] },
      ],
    };
  });
  assert.deepEqual(
    data.document.causal_relations.map((r) => r.reason).sort(),
    ['停电检修', '运输受阻'].sort(),
  );
  const { bindExplanations } = require('./meeting-explanations.cjs');
  const link = { outcome: '原料短缺', reason: '运输受阻', ids: [1] };
  assert.deepEqual(
    bindExplanations(
      [
        { text: '原料短缺', ids: [2] },
        { text: '仓库关闭', ids: [1] },
      ],
      [link],
    ),
    [],
  );
});
test('数值正确仍须核对金额属性，不能把数据规模改成预算', () => {
  const { contradictedFact } = require('./summary-facts.cjs');
  assert.equal(contradictedFact('安排120万预算。', ['对一百二十万条数据抽样。']), true);
  assert.equal(contradictedFact('安排120万预算。', ['预算为一百二十万元。']), false);
});

test('型号读数保持同值，误放在类型栏的提议只还原为讨论', () => {
  const meeting = meetingFrom(['B七型号需月底验收。']);
  const parse = (name) =>
    readDocument(
      JSON.stringify({
        overview: [{ text: '月底验收。', sources: [1] }],
        topics: [{ title: '设备', points: [point('proposed', name + '型号建议月底验收。', [1])] }],
      }),
      { segments: meeting.segments, language: 'zh', standard: true },
    );
  assert.equal(parse('B7').rows[1].kind, 'discussion');
  assert.equal(parse('B8').rows.length, 1);
});

test('快照型号与基础型号共享预算，长会在首稿返回前可独立核对整场候选', async () => {
  const lines = Array.from({ length: 28 }, () => '各部门的物流安排已经确认。'.repeat(15));
  lines[3] = '仓库突然断电，所以首批货物可能延迟入库。';
  lines[19] = '设备故障导致生产延期。';
  const meeting = meetingFrom(lines);
  const input = plan(meeting, { model: 'DeepSeek-V4-Pro-0813' });
  assert.equal(input.options.context_size, 65536);
  assert.equal(input.options.disable_thinking, true);
  assert.equal(input.execution.parallelExplanations, true);
  assert.equal(
    plan(meeting, { model: 'deepseek-v4.1-flash-20261229' }).options.context_size,
    65536,
  );
  assert.equal(plan(meeting, { model: 'deepseek-v4-pro-other' }).options.context_size, 8192);
  assert.equal(
    plan(meeting, { model: 'DeepSeek-V4-Pro-0813', context_size: 8192 }).options.context_size,
    8192,
  );
  const draft = {
    overview: [{ text: '物流安排已经确认。', sources: [1, 14, 28] }],
    topics: [{ title: '入库进度', points: [point('discussion', '首批货物入库时间未定。', [4])] }],
  };
  let started = false;
  const result = await writeMinutes(input, {
    store: {},
    control: new TaskRegistry().begin('summary.generate', 'meeting'),
    emit() {},
    generate: async (_options, prompt) => {
      assert.doesNotMatch(prompt, /不得上传的/);
      if (prompt.includes('Extract supported explanations')) {
        started = true;
        assert.match(prompt, /设备故障/);
        return JSON.stringify({
          links: [
            { n: 1, reason: '仓库突然断电', outcome: '首批货物延迟入库' },
            { n: 2, reason: '设备故障', outcome: '生产延期' },
          ],
        });
      }
      await new Promise((resolve) => setImmediate(resolve));
      assert.equal(started, true);
      return JSON.stringify(draft);
    },
  });
  const data = materialize(result, meeting.segments, { language: 'zh', timed: true });
  assert.deepEqual(
    data.document.causal_relations.map((l) => l.reason).sort(),
    ['可能 · 仓库突然断电', '设备故障'].sort(),
  );
  const extra = data.document.causal_relations.find((l) => l.reason === '设备故障');
  assert.deepEqual(extra.source_ids, ['r20']);
  assert.equal(extra.fact_id, undefined);
  assert.equal(data.claims.find((c) => c.id === extra.id).anchor_id, undefined);
  assert.doesNotMatch(data.markdown, /设备故障/);
  const { resolveAttribution } = require('./meeting-attribution.cjs');
  data.document.format = 'edited';
  data.markdown = '没有证据表明设备故障导致生产延期。';
  resolveAttribution(data, meeting.segments, 'zh');
  assert.equal(data.claims.find((c) => c.id === extra.id).detached, true);
});

test('模型挑出的真实原句仍不能绑定否定、不同主体或方向相反的正文', () => {
  const { bindExplanations } = require('./meeting-explanations.cjs');
  const link = { ids: [1], reason: '旧仓库断电', outcome: '物流停运' };
  for (const text of [
    '没有证据表明旧仓库断电导致物流停运。',
    '物流停摆导致旧仓库断电。',
    '新仓库断电导致物流暂停。',
    '旧仓库断电后物流并未停运。',
    '物流停运和旧仓库断电没有关联。',
    '旧仓库断电和物流停运均未发生。',
  ]) {
    assert.deepEqual(bindExplanations([{ text, ids: [1], kind: 'discussion' }], [link]), []);
  }
});

test('独立分析不能复活已被复核撤下的原因，也不能给相反正文加上独立分支', () => {
  const { bindExplanations, explanationIndex } = require('./meeting-explanations.cjs');
  const link = {
    ids: [1],
    reason: '仓库断电',
    outcome: '物流停运',
    frame: explanationIndex([{ text: '仓库断电导致物流停运。' }]).get(1)[0],
  };
  const rows = [{ kind: 'discussion', ids: [2], text: '生产情况正常。' }];
  const removed = { kind: 'discussion', ids: [1], text: '仓库断电导致物流停运。' };
  assert.deepEqual(bindExplanations(rows, [link], { rows: [removed, ...rows] }), []);
  assert.deepEqual(
    bindExplanations(rows, [link], { rows: [{ ...removed, ids: [3] }, ...rows] }),
    [],
  );
  assert.deepEqual(bindExplanations(rows, [link], { rows, rejected: [removed] }), []);
  assert.deepEqual(
    bindExplanations([{ ...rows[0], text: '没有证据表明仓库断电导致物流停运。' }], [link], {
      rows,
    }),
    [],
  );
});

test('原因分析分开保存可读解释与双侧证据，编辑后重开只保留一条', async () => {
  const meeting = meetingFrom(['旧仓库断电导致物流停运。']);
  const item = {
    n: 1,
    reason: '仓库断电',
    outcome: '物流停运',
    title: '旧仓库物流停运',
    basis: '旧仓库发生断电。',
    effect: '仓库物流停运。',
  };
  const draft = {
    overview: [{ text: '物流停运。', sources: [1] }],
    topics: [{ title: '仓库', points: [point('discussion', '旧仓库断电，物流停运。', [1])] }],
  };
  const data = await write(plan(meeting), (prompt) =>
    prompt.includes('Extract supported explanations') ? { links: [item] } : draft,
  );
  assert.equal(data.document.causal_relations.length, 1);
  const cause = data.claims.find((c) => c.kind === 'cause');
  assert.equal(cause.section, item.title);
  assert.equal(cause.text, item.basis + item.effect);
  assert.equal(cause.sources[0].text, meeting.segments[0].text);
  const { syncDocumentEdits } = require('./meeting-evidence.cjs');
  const { resolveAttribution } = require('./meeting-attribution.cjs');
  cause.text = '人工核对过的说明。';
  cause.edited = true;
  syncDocumentEdits(data);
  resolveAttribution(data, meeting.segments, 'zh');
  assert.deepEqual(
    data.document.causal_relations.map((r) => r.reason),
    [cause.text],
  );
});

test('扩写不能颠倒原话或增加损失、数字和假设结论，校验失败保留原有证据', async () => {
  const { explainDocument, explanationIndex } = require('./meeting-explanations.cjs');
  const segments = meetingFrom(['仓库断电导致物流停运。如果库存不足，再取消订单。']).segments;
  for (const [title, basis, effect] of [
    ['物流停运引起仓库断电', '物流停运导致仓库断电。', '物流停运是仓库断电的原因。'],
    ['仓库火灾引发物流停运', '仓库发生火灾，供电中断。', '物流停运，客户已取消全部订单。'],
    ['仓库物流停运', '仓库断电。', '物流停运持续了20天。'],
    ['仓库物流停运', '仓库断电。', '物流停运，取消订单。'],
  ]) {
    const links = await explainDocument(null, {
      segments,
      index: explanationIndex(segments),
      language: 'zh',
      budget: 4096,
      wait: async () => {},
      request: async () =>
        JSON.stringify({
          links: [{ n: 1, reason: '仓库断电', outcome: '物流停运', title, basis, effect }],
        }),
    });
    assert.equal(links.length, 1);
    assert.equal(links[0].detail, undefined);
  }
});

test('长会如果只返回一条摘要，即使引文覆盖全程，也应重读缺失的讨论', async () => {
  const meeting = meetingFrom(Array.from({ length: 30 }, () => '车间试产已完成。'));
  const overview = [{ text: '车间试产已完成。', sources: [1, 12, 30] }];
  const data = await write(plan(meeting), (prompt) =>
    prompt.includes('Recheck the entire')
      ? {
          overview,
          topics: [{ title: '产线', points: [point('discussion', '车间试产完成。', [12])] }],
        }
      : { overview, topics: [] },
  );
  assert.equal(data.calls.length, 2);
  assert.match(data.markdown, /### 产线/);
});

test('正文只概括一个影响时仍可展示同一原句的完整分析，引用的前文必须来自同一人', async () => {
  const { explanationIndex, explainDocument } = require('./meeting-explanations.cjs');
  const { resolveAttribution } = require('./meeting-attribution.cjs');
  const meeting = meetingFrom(['冷链仓库现有两台设备。', '设备故障导致发货中断或交货延迟。']);
  meeting.segments.forEach((s) => {
    s.speaker = 'A';
    s.track = 'mix';
    s.end_ms = s.start_ms + 2900;
  });
  const { segments } = meeting;
  const row = {
    title: '交货延迟风险',
    basis: '冷链仓库设备故障。',
    effect: '发货中断或交货延迟。',
    contextQuote: '冷链仓库',
    n: 1,
    reason: '设备故障',
    outcome: '发货中断或交货延迟',
  };
  const explain = () =>
    explainDocument(null, {
      segments,
      index: explanationIndex(segments),
      language: 'zh',
      budget: 4096,
      wait: async () => {},
      request: async () => JSON.stringify({ links: [row] }),
    });
  const draft = readDocument(
    JSON.stringify({
      facts: [{ kind: 'discussion', text: '设备故障导致交货延迟。', sources: [2] }],
    }),
    { language: 'zh', standard: true, segments },
  );
  const data = materialize({ ...draft, explanations: await explain() }, segments, {
    language: 'zh',
    timed: true,
  });
  assert.equal(data.document.causal_relations[0].reason, row.basis + row.effect);
  assert.deepEqual(data.document.causal_relations[0].source_ids, ['r2', 'r1']);
  resolveAttribution(data, segments, 'zh');
  assert.equal(data.document.causal_relations.length, 1);
  segments[0].speaker = 'B';
  assert.equal((await explain())[0].detail, undefined);
});
