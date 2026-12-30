const { test } = require('node:test');
const assert = require('node:assert/strict');
const { TaskControl } = require('./tasks.cjs');
const { planMinutes, writeMinutes } = require('./meeting-writer.cjs');
const { materialize, readDocument } = require('./meeting-document.cjs');
const { resolveAttribution } = require('./meeting-attribution.cjs');
const { readIssues } = require('./meeting-analysis.cjs');
const { readOutline, planQuestions, pack } = require('./meeting-outline.cjs');
const { readRecords } = require('./meeting-records.cjs');
const { windows, assignEvidence, sourceLines } = require('./analysis-windows.cjs');
const { estimatedTokens } = require('./summary-facts.cjs');
const { analysisPrompt } = require('./analysis-prompts.cjs');
const { collectRelations, explanationFrames } = require('./meeting-relations.cjs');

function build(texts, options = {}, store = {}, previous) {
  const segments = texts.map((text, i) => ({
    id: 'row' + (i + 1),
    speaker: 'p' + (i % 2),
    speaker_name: '成员' + (i % 2),
    start_ms: i * 2000,
    end_ms: i * 2000 + 1800,
    track: 'mic',
    text,
  }));
  const meeting = {
    id: 'sample',
    title: '系统评审',
    language: 'zh',
    meeting_date: '2026-12-28',
    segments,
    summary: { data: previous },
  };
  const payload = { provider: 'openai', model: 'deepseek-v4-pro', language: 'zh', ...options };
  const models = { catalog: new Map([['tiny', { context_size: 4096 }]]) };
  return planMinutes({ meeting, store, models, payload, template: 'general' });
}
const long = () =>
  Array.from(
    { length: 56 },
    (_, i) =>
      '系统调度与安全评审发言。' +
      Array.from({ length: 80 }, (_, n) =>
        String.fromCodePoint(0x4e00 + ((i * 80 + n) % 1600)),
      ).join(''),
  );
function deliver(plan, generate, control = new TaskControl()) {
  return writeMinutes(plan, {
    store: {},
    control,
    emit() {},
    generate: async (options, prompt, settings) => {
      assert.ok(estimatedTokens(prompt) + options.max_tokens <= options.context_size);
      const response = await generate(prompt, options, settings);
      return typeof response === 'string' ? response : JSON.stringify(response);
    },
  });
}
const termStore = { glossaryContext: () => [{ original: 'X五', name: 'X5', meaning: '入口' }] };
const query = '为什么暂停远端部署？';
const short = ['现在远端部署怎么安排？', '北区仓库断电。', '远端部署暂停，等供电恢复。'];
const explanation = [query, ['北区仓库断电，远端部署暂停。', 2, 3]];

test('短会跨人问答从首稿提取解释，重开保留快照且改动原话只使对应关系待核对', async () => {
  const plan = build(short);
  assert.equal(plan.execution.analyze, false);
  let count = 0;
  const result = await deliver(plan, (prompt) => {
    count++;
    assert.match(prompt, /"analysis"/);
    return {
      overview: [{ text: '远端部署暂停。', sources: [3] }],
      topics: [
        {
          title: '部署',
          points: [{ kind: 'discussion', text: '远端部署暂停，等供电恢复。', sources: [3] }],
        },
      ],
      analysis: [explanation],
    };
  });
  assert.equal(count, 1);
  const data = materialize(result, plan.meeting.segments, { language: 'zh', timed: true });
  assert.equal(data.document.attribution, 'issues');
  const [first] = data.document.causal_relations;
  assert.deepEqual(first.source_ids, ['row2', 'row3']);
  assert.ok(first.fact_id);
  resolveAttribution(data, plan.meeting.segments, 'zh');
  assert.deepEqual(data.document.causal_relations, [first]);
  const rows = structuredClone(plan.meeting.segments);
  rows[1].text = '北区仓库已经恢复供电。';
  resolveAttribution(data, rows, 'zh');
  assert.ok(data.claims.find((c) => c.relation_id === first.id).detached);
});

test('完整记录可分行、带转义和额外分隔，截断的行、混入的正文及缺尾的未知批次拒收', () => {
  const a = JSON.stringify(['标题有 " 和 ] 符号', ['引文中的 \\', 1]]);
  assert.equal(readRecords('[' + a + ']]\n' + a).length, 2);
  for (const malformed of ['[' + a, a.slice(0, -1), a + 'more', '[[', a + ',["未结束"'])
    assert.throws(() => readRecords(malformed), SyntaxError);
  assert.equal(readRecords('[' + a, 1).length, 1);
  assert.throws(() => readRecords('[' + a, 2), SyntaxError);
});

test('逐条核验合并标注的来源，不采纳本题之外、缺失、倒置和更换数额的解释', () => {
  const texts = [
    '因为仓库断电导致物流停运。',
    '北区还有三十万件积压。',
    '另一个项目的物流停运已经解除。',
    '系统审核结束。',
  ];
  const plan = build(texts);
  const [a, b, c, d] = sourceLines(plan);
  const group = pack([
    { question: '物流停运的原因？', main: [a, b], extra: [] },
    { question: '系统审核结束了吗？', main: [c, d], extra: [] },
  ]);
  const checked = readIssues(
    JSON.stringify([
      [
        '物流停运的原因？',
        ['仓库断电导致物流停运。', 1],
        ['三十万件积压。', 2],
        ['系统审核结束。', 4],
        ['物流停运导致仓库断电。', 1],
        ['还有四十万件积压。', 2],
        ['物流停运。', true],
        ['物流停运。', 9],
      ],
    ]),
    group,
    plan,
  );
  assert.deepEqual(
    checked[0].points.map((p) => p.ids),
    [[1], [2]],
  );
  for (const responses of [
    [['物流为何停运？', '仓库断电导致物流停运。', '三十万件积压。', [1, 2]]],
    [['物流为何停运？', ['仓库断电导致物流停运。', '三十万件积压。', 1, 2]]],
    [['物流为何停运？', ['仓库断电导致物流停运。', 1], '三十万件积压。', 2]],
    [
      [
        '物流为何停运？',
        [
          ['仓库断电导致物流停运。', 1],
          ['三十万件积压。', 2],
        ],
      ],
    ],
    [['物流为何停运？', '仓库断电导致物流停运。', 1, '三十万件积压。', [2]]],
    [['物流为何停运？', '仓库断电导致物流停运。', 1, ['三十万件积压。', 2], '未标来源的推测。']],
  ]) {
    const [row] = readIssues(JSON.stringify(responses), group, plan);
    assert.deepEqual(
      row.points.map((p) => p.ids),
      [[1], [2]],
    );
  }
  assert.throws(
    () =>
      readIssues(
        JSON.stringify([['物流为何停运？', ['系统审核结束。', 4]]]),
        { main: [a], extra: [d] },
        plan,
      ),
    SyntaxError,
  );
});

test('已确认的型号只从本题唯一相邻发言补回出处，不从释义凭空增加数字', () => {
  const plan = build(['访问页面需要授权。', '请验证X五页面。', '账目已经核对。'], {}, termStore);
  assert.match(plan.contextFor(new Set([1, 2])), /X5/);
  assert.doesNotMatch(plan.contextFor(new Set([1, 3])), /X5/);
  const [a, b, c] = sourceLines(plan);
  const raw = JSON.stringify([['为何检查页面？', ['X5页面需要授权。', 1]]]);
  const rows = readIssues(raw, { main: [a, b], extra: [] }, plan);
  assert.deepEqual(rows[0].points[0].ids, [1, 2]);
  for (const other of [
    { main: [a], extra: [c] },
    { main: [a], extra: [] },
  ])
    assert.throws(() => readIssues(raw, other, plan), SyntaxError);
  assert.throws(
    () => readIssues(raw, { main: [a, b], extra: [] }, { ...plan, includedTerms: [] }),
    SyntaxError,
  );
});

test('术语澄清只随原始问答进入上下文，跨写法的大数等值、不同数额不匹配', () => {
  const plan = build([
    '本次是五百万的书包吗？',
    '500万的书报。',
    '本次是批次编号三吗？',
    '批次编号五。',
  ]);
  assert.match(plan.contextFor(), /500万的书报/);
  assert.doesNotMatch(plan.contextFor(), /批次编号/);
  assert.doesNotMatch(plan.contextFor(new Set([2, 3])), /书报/);
  assert.equal(plan.meeting.segments[0].text, '本次是五百万的书包吗？');
});

test('跨时间提纲保留同名不同对象，抽取相邻答复和漏选的单句限制，所有请求遵守预算', async () => {
  const texts = long();
  texts[34] = '服务接口可能无法正常访问，因此需要先检查网关授权。';
  const plan = build(texts);
  assert.equal(plan.execution.outline, true);
  const rows = [
    ['为何先实施？', 1, 2, 44, 45],
    ['实施完成后怎么办？', 44, 45, 46],
    ['为何先实施？', 19, 20, 51, 52],
    ['不存在的编号', 99],
  ];
  assert.equal(readOutline(JSON.stringify(rows), sourceLines(plan)).length, 2);
  const groups = await planQuestions(plan, async (stage, prompt) => {
    assert.ok(estimatedTokens(prompt) <= stage.capacity);
    return JSON.stringify(rows);
  });
  const main = groups.flatMap((g) => g.main.map((r) => r.id));
  assert.ok(main.includes(35));
  assert.ok(main.includes(46));
  assert.ok(!main.includes(99));
  assert.ok(
    groups.every((g) => estimatedTokens(analysisPrompt(plan, g)) <= plan.stages.analysis.capacity),
  );
  const tiny = build(texts, { provider: 'built-in', model: 'tiny', strategy: 'segmented' });
  assert.equal(tiny.context, 4096);
  assert.equal(tiny.execution.outline, false);
  assert.equal(tiny.execution.concurrency, 1);
  const cap =
    tiny.stages.analysis.capacity -
    estimatedTokens(analysisPrompt(tiny, { main: [], extra: [] })) -
    128;
  const parts = assignEvidence(windows(tiny, cap));
  assert.ok(parts.length > 2);
  assert.ok(
    parts.every((g) => estimatedTokens(analysisPrompt(tiny, g)) <= tiny.stages.analysis.capacity),
  );
  assert.deepEqual(
    parts.flatMap((g) => g.main.map((r) => r.id)),
    texts.map((_, i) => i + 1),
  );
});

test('同名结果归属于不同正文时两组独立依据都保留', () => {
  const segments = [{ text: '仓库断电导致物流停运。' }, { text: '仓库断电导致物流停运。' }];
  const links = segments.map(({ text }, index) => ({
    ...explanationFrames(text)[0],
    frame: explanationFrames(text)[0],
    anchorId: 'fact' + index,
    ids: [index + 1],
    certainty: 'explicit',
  }));
  assert.deepEqual(
    collectRelations(segments, links).map((p) => p.ids),
    [[1], [2]],
  );
});

test('承诺必须来自同一个条目内确实匹配的发言，状态字段区分暂缓和建议', () => {
  const plan = build(['本周上线计划已经讨论。', '技术组提交订单。', '个人建议暂停采购。']);
  const doc = readDocument(
    JSON.stringify([
      ['overview', '本周上线计划已经讨论。', [1], ''],
      ['action', '技术组提交订单。', [2], 3],
      ['proposed', '个人建议暂停采购。', [3], '采购'],
    ]),
    { language: 'zh', standard: true, records: true, segments: plan.annotated },
  );
  assert.deepEqual(
    doc.rows.map((row) => row.kind),
    ['overview', 'discussion'],
  );
  const data = materialize(doc, plan.meeting.segments, { language: 'zh', timed: true });
  assert.equal(data.document.facts[1].state, 'proposed');
});

test('问题前提、主体、原因、结果分别举证，不能借同名项目或提议替代确认', () => {
  const plan = build([
    '苹果项目因技术故障而失败。',
    '香蕉项目成本过高，暂时停售。',
    '今天只讨论系统上线方案。',
    '暂不安排系统上线，等待审批。',
  ]);
  const [a, b, c, d] = sourceLines(plan);
  const titled = pack([
    { question: '苹果项目为何推迟？', main: [a], extra: [] },
    { question: '香蕉项目为何停售？', main: [b], extra: [] },
  ]);
  for (const row of [
    ['苹果项目为何推迟？', ['香蕉项目成本过高。', 2]],
    ['为何苹果项目停止销售？', ['香蕉项目成本过高。', 2]],
    ['香蕉项目为何停售？', ['苹果项目因技术故障而失败。', 1]],
  ])
    assert.throws(() => readIssues(JSON.stringify([row]), titled, plan), SyntaxError);
  for (const row of [
    ['系统上线为什么延期？', ['由于客户破产，因此系统上线延期。', 3]],
    ['为什么客户破产导致系统上线延期？', ['今天只讨论系统上线方案。', 3]],
    ['系统上线怎么安排？', ['已决定安排系统上线。', 4]],
  ])
    assert.throws(
      () => readIssues(JSON.stringify([row]), { main: [c, d], extra: [] }, plan),
      SyntaxError,
    );
});

test('行动须有明确分工或答复，历史讨论、收件人和与承诺无关的人名不能产生行动项', async () => {
  const plan = build([
    '系统测试已经结束。',
    '技术组讨论过提交订单。',
    '张三接受测试报告。',
    '调度组负责提交盘点报告。',
  ]);
  let repairs = 0;
  const data = await deliver(plan, (prompt) => {
    if (prompt.includes('Check the numbered draft items')) {
      repairs++;
      assert.doesNotMatch(prompt, /调度组负责/);
      return {
        edits: [
          { n: 1, kind: 'action', text: '技术组提交订单。', sources: [2], commitment: 2 },
          { n: 2, kind: 'action', text: '李四负责提交测试报告。', sources: [3], commitment: 3 },
        ],
      };
    }
    return {
      facts: [
        { kind: 'overview', text: '系统测试已经结束。', sources: [1] },
        { kind: 'action', text: '技术组提交订单。', sources: [2], commitment: 2 },
        { kind: 'action', text: '李四负责提交测试报告。', sources: [3], commitment: 3 },
        { kind: 'action', text: '调度组负责提交盘点报告。', sources: [4], commitment: 4 },
      ],
    };
  });
  assert.equal(repairs, 1);
  assert.match(data.markdown, /调度组负责/);
  assert.doesNotMatch(data.markdown, /提交订单|李四/);
});

test('跨语言数量共用单位、币种和期限核对，支持明确的中文等值读数', () => {
  const { contradictedFact, unsupportedFact } = require('./summary-facts.cjs');
  for (const [original, changed] of [
    ['试验费用为200万元。', '试验费用为200万美元。'],
    ['测试期为三天。', '测试期为七天。'],
    ['相关样本有五十份。', '相关样本有六十份。'],
    ['设备数量为六十台。', '设备数量为六十件。'],
    ['覆盖十五万。', '覆盖十五万单。'],
    ['覆盖十五万条。', '每天覆盖十五万条。'],
  ])
    assert.equal(contradictedFact(changed, [original]), true, changed);
  for (const [original, equivalent] of [
    ['为期三天。', '为期3天。'],
    ['收回三百份。', '收回300份。'],
    ['增长百分之三十。', '增长30%。'],
    ['每一天约十五万条。', '每天约15万条。'],
    ['一天可能只有十五万条。', '每天可能只有十五万条。'],
  ]) {
    assert.equal(contradictedFact(equivalent, [original]), false, equivalent);
    assert.equal(unsupportedFact(equivalent, [original]), false, equivalent);
  }
});

test('结果依据更新后依赖该问题的解释需重新核对，独立证据保留且能重新定位', () => {
  const plan = build(['北区仓库断电。', '远端部署暂停。', '远端部署暂停，等待切换备用电源。']);
  const draft = readDocument(
    JSON.stringify({
      facts: [{ kind: 'discussion', text: '北区仓库断电，远端部署暂停。', sources: [1, 2] }],
    }),
    { segments: plan.annotated, standard: true, language: 'zh' },
  );
  draft.analysis = [
    {
      question: query,
      points: plan.annotated.map(({ text }, i) => ({ text, ids: [i + 1], certainty: 'explicit' })),
    },
  ];
  const data = materialize(draft, plan.meeting.segments, { language: 'zh', timed: true });
  const changed = structuredClone(plan.meeting.segments);
  changed[1].text = '远端部署照常进行。';
  resolveAttribution(data, changed, 'zh');
  assert.deepEqual(
    data.claims.filter((c) => c.relation_id).map((c) => c.detached),
    [true, true, false],
  );
  resolveAttribution(data, plan.meeting.segments, 'zh');
  assert.ok(!data.claims.some((c) => c.detached));
});

test('模型只写出一个议题时，保留正文已双侧验证的其他因果，不重复本题', () => {
  const texts = ['北区仓库断电导致物流停运。', '云端机房失火导致网站停运。'];
  const plan = build(texts);
  const draft = readDocument(
    JSON.stringify({
      facts: texts.map((text, i) => ({ kind: 'discussion', text, sources: [i + 1] })),
    }),
    { segments: plan.annotated, standard: true, language: 'zh' },
  );
  draft.analysis = [
    { question: '为什么物流停运？', points: [{ text: texts[0], ids: [1], certainty: 'explicit' }] },
  ];
  const data = materialize(draft, plan.meeting.segments, { language: 'zh', timed: true });
  assert.equal(data.document.causal_relations.length, 2);
  assert.deepEqual(
    data.document.causal_relations.map((r) => r.source_ids),
    [['row1'], ['row2']],
  );
  resolveAttribution(data, plan.meeting.segments, 'zh');
  assert.equal(data.document.causal_relations.length, 2);
});

function parallelExample(previous) {
  const texts = long();
  const examples = [
    '北区仓库断电导致物流停运。',
    '海外仓库搬迁造成交付延期。',
    '网关技术故障导致外网断开。',
    '机房空调故障导致服务器停机。',
  ];
  const ids = [1, 14, 29, 49];
  ids.forEach((n, i) => (texts[n - 1] = examples[i]));
  const plan = build(texts, {}, {}, previous);
  const agenda = ids.map((n, i) => ['为何' + examples[i].slice(-5, -1) + '？', n]);
  const draft = [
    ['overview', examples[0], [1], ''],
    ...examples.map((s, i) => ['discussion', s, [ids[i]], s.slice(0, 4)]),
  ];
  const answers = (prompt) =>
    agenda.flatMap(([q, n], i) =>
      prompt.includes(JSON.stringify(q)) ? [[q, [examples[i], n]]] : [],
    );
  return { plan, agenda, draft, answers };
}

test('长会正文和提纲并行，整场最多三路，鉴权或用户取消会终止尚未发出的分析', async () => {
  const { plan, agenda, draft, answers } = parallelExample();
  const { setTimeout: delay } = require('node:timers/promises');
  let peak = 0,
    active = 0;
  const stages = [];
  const report = await deliver(plan, async (prompt, opts) => {
    const stage = Object.keys(plan.stages).find((k) => plan.stages[k].settings === opts);
    stages.push(stage);
    peak = Math.max(peak, ++active);
    await delay(stage === 'records' ? 20 : 4);
    active--;
    return stage === 'outline' ? agenda : stage === 'records' ? draft : answers(prompt);
  });
  assert.deepEqual(stages.slice(0, 2).sort(), ['outline', 'records']);
  assert.equal(peak, 3);
  assert.equal(report.analysis.length, 4);
  for (const kind of ['authentication', 'cancel']) {
    const control = new TaskControl();
    let reads = 0;
    await assert.rejects(
      deliver(
        plan,
        async (prompt, opts) => {
          if (opts === plan.stages.outline.settings) {
            await delay(5);
            return agenda;
          }
          if (opts === plan.stages.records.settings) {
            if (kind === 'cancel') control.cancel();
            else throw Object.assign(new Error('authentication failed'), { status: 401 });
            return draft;
          }
          reads++;
          return answers(prompt);
        },
        control,
      ),
      kind === 'cancel' ? { name: 'TaskCancelled' } : { status: 401 },
    );
    assert.equal(reads, 0);
    assert.equal(control.cancelled, kind === 'cancel');
  }
});

test('分析中断只影响补充，拆批后部分超时和合法空响应都不能覆盖已有归因', async () => {
  const previous = { document: { attribution: 'issues', causal_relations: [{ id: 'old' }] } };
  for (const error of ['LLM request failed', 'LLM response interrupted', 'empty', 'split']) {
    for (const prior of [undefined, previous]) {
      const { plan, agenda, draft, answers } = parallelExample(prior);
      let split = false;
      const promise = deliver(plan, (prompt, opts) => {
        if (opts === plan.stages.outline.settings) return agenda;
        if (opts === plan.stages.records.settings) return draft;
        if (error === 'empty') return [];
        if (error !== 'split') throw new Error(error);
        const rows = answers(prompt);
        if (rows.length > 1) {
          split = true;
          return '[[';
        }
        if (rows[0][0] === agenda[1][0]) throw new DOMException('timeout', 'TimeoutError');
        return rows;
      });
      if (prior) await assert.rejects(promise, /Incomplete meeting analysis/);
      else {
        const doc = await promise;
        assert.match(doc.markdown, /北区仓库断电/);
        if (error === 'split') assert.equal(doc.analysis.length, 3);
        else assert.equal(doc.analysis, undefined);
      }
      if (error === 'split') assert.ok(split);
    }
  }
});

test('正文软分块上限小于单段时，只要真实分析窗口足够就必须保留原段', () => {
  const input = long();
  input[9] = '区域网关隔离，不能访问。'.repeat(82);
  const plan = build(input, { provider: 'built-in', model: 'tiny', strategy: 'segmented' });
  const cap =
    plan.stages.analysis.capacity -
    estimatedTokens(analysisPrompt(plan, { main: [], extra: [] })) -
    128;
  const groups = assignEvidence(windows(plan, cap));
  assert.ok(groups.some((g) => g.main.length === 1 && g.main[0].id === 10));
  assert.ok(
    groups.every((g) => estimatedTokens(analysisPrompt(plan, g)) <= plan.stages.analysis.capacity),
  );
});

test('同题的薄弱解释只核验一次，纠正段必须通过原题证据及因果方向校验', async () => {
  for (const correction of [
    ['1', '北区仓库断电导致物流停运。', 1],
    ['1', '网关技术故障导致外网断开。', 29],
    ['1', '物流停运导致北区仓库断电。', 1],
    ['1'],
  ]) {
    const { plan, agenda, draft, answers } = parallelExample();
    let reviews = 0;
    const doc = await deliver(plan, (prompt, opts) => {
      if (opts === plan.stages.outline.settings) return agenda;
      if (opts === plan.stages.records.settings) return draft;
      if (opts === plan.stages.evidence.settings) {
        reviews++;
        assert.match(prompt, /合同条款/);
        assert.doesNotMatch(prompt, /S29 \[/);
        return [correction];
      }
      const rows = answers(prompt);
      for (const row of rows)
        if (row[0] === agenda[0][0])
          row[1] = [
            '物流停运期间也许可以通过重新洽谈新的合同条款免除仓储费用，供应商也会额外采购备用机器。',
            1,
          ];
      return rows;
    });
    assert.equal(reviews, 1);
    assert.doesNotMatch(JSON.stringify(doc.analysis), /合同条款|停运导致北区/);
    assert.equal(doc.analysis.length, correction[1]?.startsWith('北区') ? 4 : 3);
  }
});

test('疑似因果倒置时只按本题原话重写，复核仍须通过方向检查', async () => {
  const reversed = '物流停运导致北区仓库断电。';
  const correct = '北区仓库断电导致物流停运。';
  for (const sentence of [reversed, correct]) {
    const { plan, agenda, draft, answers } = parallelExample();
    let reviews = 0;
    const doc = await deliver(plan, (prompt, opts) => {
      if (opts === plan.stages.outline.settings) return agenda;
      if (opts === plan.stages.records.settings) return draft;
      if (opts === plan.stages.evidence.settings) {
        reviews++;
        assert.match(prompt, /"redraft":true/);
        assert.ok(prompt.includes(correct));
        assert.ok(!prompt.includes(reversed));
        assert.doesNotMatch(prompt, /S14 \[|S29 \[/);
        return [['1', sentence, 1]];
      }
      return answers(prompt).map(([q, point]) => [q, q === agenda[0][0] ? [reversed, 1] : point]);
    });
    assert.equal(reviews, 1);
    assert.equal(doc.analysis.length, sentence === correct ? 4 : 3);
    assert.ok(!JSON.stringify(doc.analysis).includes(reversed));
  }
});

test('复核扩写按每句话的原话覆盖判断，不能用一段真实内容掩盖新编的另一句', () => {
  const { withinReviewScope } = require('./statement-evidence.cjs');
  const proposal =
    '研发希望在下一批上线前，让现有客户先参加小范围试用，尽早汇总大家反映的兼容性问题。';
  const objection =
    '客服担心只找现有客户无法发现新用户第一次使用时的问题，希望另外邀请刚刚注册的用户参加测试，在同样的设备上各走一次完整的开通流程。';
  const quotes = [proposal, objection];
  const draft = '安排客户试用。';
  assert.equal(withinReviewScope(draft, proposal + objection, quotes), true);
  assert.equal(
    withinReviewScope(draft, proposal + objection + '预算已经批复。', [
      ...quotes,
      '上次会议的主要讨论内容。',
    ]),
    false,
  );
});

test('按动作区分可选材料和准备要求，不把讨论困难推断为暂停', () => {
  const { overstatedBoundary } = require('./meeting-assertions.cjs');
  const sources = [
    '建议按季度提供历史账单。只交本季度账单也行。',
    '准备账单时，我们要先做核对工作。',
  ];
  assert.ok(overstatedBoundary('账单必须按季度提供。', sources));
  assert.equal(overstatedBoundary('账单需核对准备。', sources), undefined);
  assert.ok(overstatedBoundary('因此先不采用新平台。', ['明年才有预算，现有平台效果一般。']));
  assert.ok(overstatedBoundary('迁移暂缓。', ['不用暂缓迁移。']));
  assert.equal(overstatedBoundary('迁移暂缓。', ['等预算批下来后再迁移。']), undefined);
});

test('提纲和分窗提示只标注本题原话中的备选项，疑问和邻题不作为已确认的例外', () => {
  const plan = build([
    '验收时必须提交全部原件。',
    '异地验收只交扫描件也可以。',
    '另一条线路只交复印件也可以吗？',
    '线上验收无需提供纸质件。',
  ]);
  const [first, alternative, question, nearby] = sourceLines(plan);
  const scope = { question: '异地怎样验收？', main: [first, alternative], extra: [nearby] };
  const second = { question: '另一条线路呢？', main: [question], extra: [] };
  const guided = analysisPrompt(plan, pack([scope, second]));
  assert.match(guided, /例外[^\n]*\[\["Q1",2\]\]/);
  assert.match(analysisPrompt(plan, scope), /例外[^\n]*\[\[2\]\]/);
  assert.doesNotMatch(analysisPrompt(plan, second), /改变执行门槛/);
});

test('角色前的条件与请求不是名称，重新拟题也不能把可选做法当作必要条件', () => {
  const { ungroundedAssignment } = require('./meeting-wording.cjs');
  const { questionWithAlternatives, overstatedBoundary } = require('./meeting-assertions.cjs');
  const text = '需要对方提供验收材料，异地验收只交扫描件也可以。';
  const sources = ['你们提供验收材料，异地验收只交扫描件也可以。'];
  assert.equal(ungroundedAssignment(text, sources), false);
  assert.equal(
    ungroundedAssignment('若由我方返回报告，对方可以测试。', ['如果我们返回，你们可以测试。']),
    false,
  );
  assert.equal(ungroundedAssignment('需要渠道方提供验收材料。', sources), true);
  const title = '为何异地验收必须交原件？';
  assert.equal(
    questionWithAlternatives(
      title,
      [{ text, ids: [1] }],
      sources.map((text) => ({ text })),
    ),
    '异地验收是否必须交原件？',
  );
  assert.equal(questionWithAlternatives(title, [], []), title);
  assert.ok(overstatedBoundary('测试集是现成的分类模型。', ['这个测试集给现有系统分类。']));
  assert.ok(overstatedBoundary('双方刚恢复交付。', ['我们刚恢复交付，双方多沟通。']));
  assert.equal(overstatedBoundary('双方均恢复交付。', ['双方恢复交付。']), undefined);
});

test('先核实所有原话编号再限制有效引文，补读窗口中没有共同原话的答案各自拟题', () => {
  const first = '北区仓库断电导致物流停运。';
  const last = '南区原材料不足导致订单延期。';
  const plan = build([first, ...Array(11).fill('例行巡检正在进行。'), last]);
  const group = pack([{ question: '', main: sourceLines(plan), extra: [] }]);
  const ids = Array.from({ length: 13 }, (_, i) => i + 1);
  const checks = [];
  const rows = readIssues(
    JSON.stringify([
      ['Q1', '为何物流停运？', first, 1],
      ['Q1', '', last, 13],
    ]),
    group,
    plan,
    checks,
  );
  assert.equal(rows.length, 2);
  assert.equal(checks.length, 1);
  assert.deepEqual([...checks[0].permitted], [13]);
  const wide = readIssues(JSON.stringify([['Q1', '为何物流停运？', first, ...ids]]), group, plan);
  assert.deepEqual(wide[0].points[0].ids, [1]);
  assert.throws(
    () => readIssues(JSON.stringify([['Q1', '为何物流停运？', first, ...ids, 14]]), group, plan),
    SyntaxError,
  );
});

test('同一事项的不同问法可合并，同一技术在另一业务出现不能合并', () => {
  const plan = build(long());
  const rows = [
    ['为什么推迟平台升级？', 10, 11, 12, 13, 14, 40, 41],
    ['东区仓储为何先评估老设备？', 36, 37, 40, 41],
    ['为何东区仓储也暂缓平台升级？', 38, 39, 40, 41, 42],
    ['为何等待采购许可？', 19, 22, 23, 24],
  ];
  const outline = readOutline(JSON.stringify(rows), sourceLines(plan));
  assert.equal(outline.length, 3);
  assert.ok(!outline[0].ids.has(38));
  assert.deepEqual(
    [...outline[1].ids].sort((a, b) => a - b),
    [36, 37, 38, 39, 40, 41, 42],
  );
});

test('否定不能被截成肯定承诺或原因，保留原话明确撤回否定的例外', async () => {
  const { lostNegation, contradictedFact } = require('./summary-facts.cjs');
  const examples = [
    ['请不要安排系统上线。', '安排系统上线。'],
    ['今天决定不安排系统上线。', '已决定安排系统上线。'],
    ['我们不会提交测试报告。', '提交测试报告。'],
    ['We will not submit the report.', 'Submit the report.'],
  ];
  for (const [original, bad] of examples) {
    const plan = build(['系统测试已结束。', original]);
    assert.equal(lostNegation(bad, [original]), true);
    assert.equal(contradictedFact(bad, [original]), true);
    const data = await deliver(plan, () => ({
      facts: [
        { kind: 'overview', text: '系统测试已结束。', sources: [1] },
        { kind: 'action', text: bad, sources: [2], commitment: 2 },
      ],
    }));
    assert.ok(!data.rows.some((r) => r.kind === 'action'));
    assert.throws(
      () =>
        readIssues(
          JSON.stringify([['系统测试怎么安排？', [bad, 2]]]),
          { main: sourceLines(plan), extra: [] },
          plan,
        ),
      SyntaxError,
    );
  }
  for (const [speech, output] of [
    [['今天决定不安排系统上线。'], '不安排系统上线。'],
    [['不安排系统上线，提交测试报告。'], '提交测试报告。'],
    [['原来不安排系统上线。', '现在决定安排系统上线。'], '决定安排系统上线。'],
  ])
    assert.equal(lostNegation(output, speech), false, output);
});

test('相同币种下只引用一项也必须对应原主体与周期，允许交换两项的叙述顺序', () => {
  const { contradictedFact } = require('./summary-facts.cjs');
  const quotes = ['甲部门预算500万元，乙部门预算800万元。', '预计日投放500万条，每月投放800万条。'];
  for (const wrong of [
    '甲部门预算800万元。',
    '乙部门预算500万元。',
    '预计月投放500万条。',
    '每天投放800万条。',
  ])
    assert.equal(contradictedFact(wrong, quotes), true, wrong);
  for (const valid of ['乙部门预算800万元，甲部门预算500万元。', '每日投放500万条。'])
    assert.equal(contradictedFact(valid, quotes), false, valid);
});

test('同一字幕里两条独立因果仅有一条已解释，另一条仍保留并可重开', () => {
  const texts = ['北区仓库断电导致物流停运。', '云端机房失火导致网站停运。'];
  const plan = build([texts.join('')]);
  const draft = readDocument(
    JSON.stringify({ facts: texts.map((text) => ({ kind: 'discussion', text, sources: [1] })) }),
    { segments: plan.annotated, standard: true, language: 'zh' },
  );
  draft.analysis = [
    { question: '为什么物流停运？', points: [{ text: texts[0], ids: [1], certainty: 'explicit' }] },
  ];
  const data = materialize(draft, plan.meeting.segments, { language: 'zh', timed: true });
  resolveAttribution(data, plan.meeting.segments, 'zh');
  assert.equal(data.document.causal_relations.length, 2);
  assert.deepEqual(
    data.document.causal_relations.map((r) => r.source_ids),
    [['row1'], ['row1']],
  );
});

test('另一题的独立证据不能单靠邻接写入本题，核验返回越权段号时保留旧版本', async () => {
  const plan = build(['北区仓库断电导致物流停运。', '云端机房失火导致网站停运。']);
  const [a, b] = sourceLines(plan);
  const group = pack([
    { question: '为什么物流停运？', main: [a], extra: [b] },
    { question: '为什么网站停运？', main: [b], extra: [a] },
  ]);
  const result = readIssues(
    JSON.stringify([['为什么物流停运？', [a.text, 1], [b.text, 2]]]),
    group,
    plan,
  );
  assert.deepEqual(
    result[0].points.map((p) => p.ids),
    [[1]],
  );
  const previous = { document: { attribution: 'issues', causal_relations: [{ id: 'old' }] } };
  const example = parallelExample(previous);
  await assert.rejects(
    deliver(example.plan, (prompt, opts) => {
      if (opts === example.plan.stages.outline.settings) return example.agenda;
      if (opts === example.plan.stages.records.settings) return example.draft;
      if (opts === example.plan.stages.evidence.settings)
        return [['1', '网关技术故障导致外网断开。', 29]];
      const rows = example.answers(prompt);
      for (const row of rows)
        if (row[0] === example.agenda[0][0])
          row[1] = [
            '物流停运期间也许可以通过重新洽谈新的合同条款免除仓储费用，供应商也会额外采购备用机器。',
            1,
          ];
      return rows;
    }),
    /Incomplete meeting analysis/,
  );
});

test('有依据的解释可以单独复核标题。重写范围仅有已引用的原话，不能替换说明或扩大结论', async () => {
  for (const title of ['为什么物流停运？', '为什么市场份额下降？', '为什么物流停运？123万元']) {
    const { plan, agenda, draft, answers } = parallelExample();
    agenda[0][0] = '如何评估整体运营能力？';
    let checked = 0;
    const data = await deliver(plan, (prompt, opts) => {
      if (opts === plan.stages.outline.settings) return agenda;
      if (opts === plan.stages.records.settings) return draft;
      if (opts === plan.stages.evidence.settings) {
        checked++;
        assert.match(prompt, /"titleOnly":true/);
        assert.match(prompt, /"allowed":\[1\]/);
        assert.doesNotMatch(prompt, /S2 \[|S14 \[/);
        return [['1', title]];
      }
      return answers(prompt);
    });
    assert.equal(checked, 1);
    const valid = title === '为什么物流停运？';
    assert.equal(data.analysis.length, valid ? 4 : 3);
    if (valid) {
      assert.equal(data.analysis[0].question, title);
      assert.equal(data.analysis[0].points[0].text, '北区仓库断电导致物流停运。');
      assert.deepEqual(data.analysis[0].points[0].ids, [1]);
    }
  }
});

test('收件人不能变成交付人，不能把个人建议改成双方已同意', () => {
  const { unqualified } = require('./meeting-assertions.cjs');
  const rates = ['成本可能只能占预算的15%。'];
  assert.equal(
    unqualified({ kind: 'discussion', text: '成本占预算15%，可能影响工期。' }, rates),
    true,
  );
  assert.equal(
    unqualified({ kind: 'discussion', text: '成本可能占预算15%，目前还不能确定。' }, rates),
    false,
  );
  const texts = ['会后把材料发给商务组。', '我个人建议先小范围试一试。'];
  const plan = build(texts);
  const group = { main: sourceLines(plan), extra: [] };
  for (const item of [
    ['商务组材料如何交付？', ['材料由商务组提供。', 1]],
    ['为何小范围试验？', ['对方表示同意先小范围试一试。', 2]],
  ])
    assert.throws(() => readIssues(JSON.stringify([item]), group, plan), SyntaxError);
  const correct = readIssues(
    JSON.stringify([['会后材料交给谁？', ['会后把材料发给商务组。', 1]]]),
    group,
    plan,
  );
  assert.equal(correct.length, 1);
});

test('发言人职能只取本人自述，冲突身份和另一方的猜测不进入提示', () => {
  const { speakerRoles, ungroundedAssignment } = require('./meeting-wording.cjs');
  const plan = build([
    '我们这边其实是采购方，负责接收材料。',
    '请问你们是供应方吗？',
    '我们负责审核材料。',
  ]);
  assert.deepEqual(plan.roles, [[1, '成员0', '采购方']]);
  assert.match(plan.transcript.split('\n')[0], /成员0.*采购方/);
  assert.doesNotMatch(plan.contextFor(new Set([2])), /采购方/);
  assert.deepEqual(
    speakerRoles([...plan.annotated, { ...plan.annotated[0], text: '我们是供应方。' }]),
    [],
  );
  assert.equal(ungroundedAssignment('供应侧负责审核。', ['我们负责审核材料。'], plan.roles), true);
  assert.equal(ungroundedAssignment('采购侧负责审核。', ['我们负责审核材料。'], plan.roles), false);
});

test('复述同一证据的重复段落去重，另一条新限制仍可单独保留', () => {
  const first = '运输车辆需要先完成检查，才能进入北区仓库装卸货物。';
  const second = '运输车辆需要先完成检查，才能进入北区仓库装卸货物，但未确认周日是否开放。';
  const plan = build([first + second]);
  const answer = [
    '进入北区仓库有什么限制？',
    [first, 1],
    [first.replace('需要', '需'), 1],
    [second, 1],
  ];
  const issues = readIssues(JSON.stringify([answer]), { main: sourceLines(plan), extra: [] }, plan);
  assert.deepEqual(
    issues[0].points.map((p) => p.text),
    [first, second],
  );
});

test('确认的同值型号从原句规范到正文和原因，快照保留发音写法，歧义或改变数值的别名不会强改', async () => {
  const source = 'X五页面无法访问导致注册延期。';
  const plan = build([source, '周五讨论了延期。'], {}, termStore);
  const final = await deliver(plan, () => ({
    facts: [{ kind: 'overview', text: source, sources: [1] }],
    analysis: [['X五页面为何无法访问？', [source, 1]]],
  }));
  const saved = materialize(final, plan.meeting.segments, { language: 'zh', timed: true });
  assert.match(saved.markdown, /X5页面/);
  const [relation] = saved.document.causal_relations;
  assert.match(relation.reason, /X5页面/);
  assert.match(relation.outcome, /X5页面/);
  for (const claim of saved.claims) assert.equal(claim.sources[0].text, source);
  const { confirmedSpelling } = require('./meeting-wording.cjs');
  const spell = confirmedSpelling(
    [
      ['X五', 'X5'],
      ['X三', 'X4'],
      ['测试', 'Test'],
    ],
    plan.annotated,
  );
  assert.equal(
    spell('X五 X三 测试 `X五` https://example.org/X五', [1]),
    'X5 X三 测试 `X五` https://example.org/X五',
  );
  assert.equal(spell('X五', [2]), 'X五');
});

test('先前独立句中的否定不外溢；可选路径不能改写成硬性前置条件', () => {
  const { inverted } = require('./meeting-relations.cjs');
  const reason = '设备缺货导致发货延迟。';
  assert.equal(inverted(reason, ['不是因为人员短缺。' + reason]), false);
  assert.equal(inverted(reason, ['设备缺货并没有导致发货延迟。']), true);
  const plan = build(['建议先分开两批样本。', '只提供第二批样本也是可以的。']);
  const checks = [];
  const records = [['如何准备样本？', ['需要先分开两批样本。', 1, 2]]];
  readIssues(JSON.stringify(records), { main: sourceLines(plan), extra: [] }, plan, checks);
  assert.equal(checks.length, 1);
  assert.match(checks[0].reason, /optional/);
});

test('正文与解释统一核对选项、示例数量和说话人职能，不能用另一条音轨的自述代替', () => {
  const { unqualified } = require('./meeting-assertions.cjs');
  const { speakerRoles, rolesForSources, ungroundedAssignment } = require('./meeting-wording.cjs');
  const check = (text, ...quotes) => unqualified({ kind: 'discussion', text }, quotes);
  const example = '系统会先筛选。比如说如果客户有五个亿，可能只会给一两千万。';
  assert.equal(check('客户只给一两千万，也许会继续缩小。', example), true);
  assert.equal(check('客户只给一两千万。', example, '确认客户只给一两千万。'), false);
  assert.equal(check('样本需要拆成两层。', '样本建议拆成两层。', '只交一层样本也行。'), true);
  assert.equal(
    check('样本可以拆成两层，只交一层样本也行。', '样本可以拆成两层。', '只交一层样本也行。'),
    false,
  );
  assert.equal(check('签约需要审核。', '签约需要审核。', '只交一层样本也行。'), false);
  const source = [
    { track: 'mic', speaker: 'P1', text: '我是销售方。' },
    { track: 'system', speaker: 'P1', text: '我们会提交资料。' },
    { track: 'mic', speaker: 'P1', text: '我们会提交资料。' },
  ];
  const roles = speakerRoles(source);
  const unsafe = (id) =>
    ungroundedAssignment(
      '销售方提交资料。',
      [source[id - 1].text],
      rolesForSources(roles, [id], source),
    );
  assert.equal(unsafe(2), true);
  assert.equal(unsafe(3), false);
});

test('混入同批其他题的编号仅能在本题范围内重写，拒绝照搬、跨题和虚构来源', async () => {
  for (const ref of [14, 88]) {
    for (const rewrite of [1, 14]) {
      const { plan, agenda, draft, answers } = parallelExample();
      let checks = 0;
      const doc = await deliver(plan, (prompt, opts) => {
        if (opts === plan.stages.outline.settings) return agenda;
        if (opts === plan.stages.records.settings) return draft;
        if (opts === plan.stages.evidence.settings) {
          checks++;
          assert.match(prompt, /other topics/);
          assert.doesNotMatch(prompt, /S14 \[|S88 \[/);
          return [['1', '北区仓库断电导致物流停运。', rewrite]];
        }
        const rows = answers(prompt);
        if (rows[0][0] === agenda[0][0]) rows[0][1].push(ref);
        return rows;
      });
      assert.equal(checks, ref === 14 ? 1 : 0);
      assert.equal(doc.analysis.length, ref === 14 && rewrite === 1 ? 4 : 3);
      if (doc.analysis.length === 4) assert.deepEqual(doc.analysis[0].points[0].ids, [1]);
    }
  }
});

test('同意第一步不能省略后续动作的门槛，提及一个机构也不等于由它收件', () => {
  const { unqualified } = require('./meeting-assertions.cjs');
  const { ungroundedAssignment } = require('./meeting-wording.cjs');
  const quotes = ['先登记，收齐材料评估。如果试点通过审批，我们再扩大部署范围。', '好的。'];
  const needsCheck = (text) =>
    unqualified({ kind: 'decision', text, ids: [1, 2], basisIds: [2] }, quotes);
  assert.equal(needsCheck('登记评估后再扩大部署范围。'), true);
  assert.equal(needsCheck('先登记，若通过审批，再扩大部署范围。'), false);
  assert.equal(needsCheck('先登记。'), false);
  assert.equal(ungroundedAssignment('提供试点资料给渠道侧参考。', ['会后发给前端。']), true);
  assert.equal(ungroundedAssignment('提供试点资料给渠道侧参考。', ['会后发给渠道侧。']), false);
});

test('混题复核只换引用而照抄另一题的事实时，拒绝整段，保留独立的题目', async () => {
  const { plan, agenda, draft, answers } = parallelExample();
  const tainted = '北区仓库断电导致物流停运。海外仓库已搬迁，交付延期。';
  let checks = 0;
  const doc = await deliver(plan, (prompt, opts) => {
    if (opts === plan.stages.outline.settings) return agenda;
    if (opts === plan.stages.records.settings) return draft;
    if (opts === plan.stages.evidence.settings) {
      checks++;
      return [['1', tainted, 1]];
    }
    const rows = answers(prompt);
    if (rows[0][0] === agenda[0][0]) rows[0][1] = [tainted, 1, 14];
    return rows;
  });
  assert.equal(checks, 1);
  const data = materialize(doc, plan.meeting.segments, { language: 'zh', timed: true });
  assert.equal(doc.analysis.length, 3);
  assert.doesNotMatch(JSON.stringify(data.document.causal_relations), /海外仓库已搬迁/);
});

test('逐句比较数量、备选方案、条件及交付方向，后文不能替另一项背书', async () => {
  const { unqualified } = require('./meeting-assertions.cjs');
  const tests = [
    ['本次确定先测试500万条，如果效果好再考虑定制。', '本次确定先测试500万条。', false],
    ['本周已确认测试样本500万条，后续可能增加到800万条。', '本周已确认测试样本500万条。', false],
    ['本周已确认测试样本500万条，后续可能增加到800万条。', '后续增加到800万条。', true],
    [
      '样本建议拆成两层。只交一层样本也行。还需要按渠道复核。',
      '样本必须拆成两层。渠道复核可选。',
      true,
    ],
    ['如果试点通过审批，我们再扩大部署范围。', '如果预算到位，再扩大部署范围。', true],
    ['会后数据方负责向业务方提供测试报告。', '业务方负责向数据方提供测试报告。', true],
    ['由数据方提供报告给业务方。', '业务方负责向数据方提供报告。', true],
    ['我们是采购方，会后负责把测试报告发给供应方。', '供应方负责把测试报告发给采购方。', true],
  ];
  for (const [source, text, unsafe] of tests) {
    assert.equal(unqualified({ kind: 'discussion', text: source }, [source]), false, source);
    assert.equal(unqualified({ kind: 'discussion', text }, [source]), unsafe, text);
  }
  const [source, claim] = tests.at(-2);
  const plan = build(['测试项目已完成。', source]);
  const result = await deliver(plan, (prompt, opts) => {
    if (opts === plan.stages.review.settings) return { verified_links: [], edits: [] };
    return {
      facts: [
        { kind: 'overview', text: '测试项目已完成。', sources: [1] },
        { kind: 'action', text: claim, sources: [2], commitment: 2 },
      ],
      analysis: [['测试报告如何交付？', [claim, 2]]],
    };
  });
  const data = materialize(result, plan.meeting.segments, { language: 'zh', timed: true });
  assert.doesNotMatch(data.markdown, /业务方负责/);
  assert.ok(!data.claims.some((c) => c.text.includes('业务方负责')));
});

test('复核移除无根据的摘要后只读已核对正文，越界回答和再次误判不得提交', async () => {
  for (const candidate of [
    ['北区仓库断电导致物流停运。', 1],
    ['未知机构负责提交测试报告。', 1],
    ['无关项目完成。', 20],
  ]) {
    const { plan, agenda, draft, answers } = parallelExample();
    draft[0] = ['overview', '海外仓库搬迁造成交付延期，采购方负责提交测试报告。', [14], ''];
    let restored = 0;
    const result = deliver(plan, (prompt, opts) => {
      if (opts === plan.stages.outline.settings) return agenda;
      if (opts === plan.stages.records.settings) return draft;
      if (opts === plan.stages.review.settings) return { verified_links: [], edits: [] };
      if (opts === plan.stages.overview.settings) {
        restored++;
        assert.doesNotMatch(prompt, /S20 \[|采购方负责/);
        return [['overview', candidate[0], [candidate[1]], '']];
      }
      return answers(prompt);
    });
    if (candidate[0].startsWith('北区')) assert.match((await result).markdown, /北区仓库/);
    else await assert.rejects(result, /Incomplete summary evidence/);
    assert.equal(restored, 1);
  }
});

test('同一技术的不同瓶颈各自展开，远处的共引可以对照而不能独立说明本题', async () => {
  const plan = build(long());
  const main = [
    ['为什么API要先确认授权？', 1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
    ['为什么API受并发限制？', 7, 8, 9, 10, 11, 12, 13, 14],
    ['北区为何先试运行？', 20, 21, 22, 23, 48, 49],
    ['南区何时能完成交接？', 46, 47, 48, 49, 50, 51],
  ];
  const groups = await planQuestions(plan, async () => JSON.stringify(main));
  const issues = groups.flatMap((g) => g.items);
  assert.deepEqual(
    issues.map((i) => i.question),
    main.map((q) => q[0]),
  );
  assert.equal(
    issues[2].main.some((r) => r.id === 48),
    false,
  );
  assert.equal(
    issues[2].extra.some((r) => r.id === 48),
    true,
  );
  assert.equal(
    issues[3].main.some((r) => r.id === 48),
    true,
  );
});

test('需要重新说明例外时只给问题与原话，分别校验共引段落，不能删除原话例外再把选项写成义务', async () => {
  for (const unsafe of [true, false]) {
    const { plan, agenda, draft, answers } = parallelExample();
    const speech = [
      '建议分两批提供测量样本，分开计算。',
      '只提供第二批测量样本也是可以的。',
      '整理测量样本需要回溯历史数据。',
    ];
    const input = plan.meeting.segments.map((s) => s.text);
    input.splice(0, 3, ...speech);
    const current = build(input);
    const question = '如何准备测量样本？';
    agenda[0] = [question, 1, 2, 3];
    draft[0] = ['overview', draft[2][1], [14], ''];
    draft[1] = ['discussion', speech[2], [3], '样本准备'];
    const wrong = '测量样本必须分两批提供。';
    let seen = 0;
    const result = await deliver(current, (prompt, opts) => {
      if (opts === current.stages.outline.settings) return agenda;
      if (opts === current.stages.records.settings) return draft;
      if (opts === current.stages.evidence.settings) {
        seen++;
        assert.match(prompt, /"redraft":true/);
        assert.ok(!prompt.includes(wrong));
        assert.ok(prompt.includes(speech[1]));
        return unsafe ? [['1', wrong, 1]] : [['1', speech[1], speech[2], 1, 2, 3]];
      }
      const records = answers(prompt);
      if (records[0][0] === question) records[0][1] = [wrong, 1, 2, 3];
      return records;
    });
    assert.equal(seen, 1);
    const points = result.analysis.find((q) => q.question === question)?.points ?? [];
    assert.deepEqual(
      points.map((p) => p.text),
      unsafe ? [] : speech.slice(1),
    );
  }
});

test('按题号和段号组合乱序返回的独立记录，缺标题沿用已核实的题目，越权不迁移', () => {
  const plan = build([
    '北区仓库断电导致物流停运。',
    '恢复供电后才能重新安排运输。',
    '海外仓库搬迁造成交付延期。',
  ]);
  const [a, b, c] = sourceLines(plan);
  const one = '北区物流为何停运？',
    two = '海外仓库为何交付延期？';
  const group = pack([
    { question: one, main: [a, b], extra: [] },
    { question: two, main: [c], extra: [] },
  ]);
  const rows = [
    ['Q2', '', c.text, 3],
    ['Q1', one, a.text, 1],
    ['Q4', '无依据的问题？', a.text, 1],
    ['Q2', '', b.text, 2],
    ['Q1', '', b.text, '', '', 2],
    ['Q1', '', '缺失原话。'],
  ];
  const issues = readIssues(JSON.stringify(rows), group, plan);
  assert.deepEqual(
    issues.map((i) => [i.question, i.points.map((p) => p.ids)]),
    [
      [one, [[1], [2]]],
      [two, [[3]]],
    ],
  );
  assert.throws(
    () => readIssues(JSON.stringify([['Q1', two, c.text, 3]]), group, plan),
    SyntaxError,
  );
});

test('正文、题号、提纲与校订共享段号解析，拒绝范围、无效数字及占位文案', () => {
  const { references } = require('./meeting-records.cjs');
  const plan = build(short);
  const lines = sourceLines(plan);
  const group = pack([{ question: query, main: lines, extra: [] }]);
  const text = explanation[1][0];
  for (const invalid of [
    '1-2',
    '1..2',
    '2,',
    '2,3,foo',
    '2,,3',
    'S-1',
    true,
    0,
    2.2,
    '1e5',
    '1, 9007199254740992',
  ]) {
    assert.equal(references(invalid), undefined);
    assert.throws(
      () => readIssues(JSON.stringify([['Q1', query, text, invalid]]), group, plan),
      SyntaxError,
    );
  }
  for (const refs of ['2,3', 'S2, S3', [2, 3], ['S2', '3'], ' 2，3 ']) {
    const outline = readOutline(JSON.stringify([[query, refs]]), lines);
    assert.deepEqual([...outline[0].ids], [2, 3]);
    const [issue] = readIssues(JSON.stringify([['Q1', query, text, refs]]), group, plan);
    assert.deepEqual(issue.points[0].ids, [2, 3]);
    const doc = readDocument(JSON.stringify([['overview', text, refs, '']]), {
      language: 'zh',
      standard: true,
      records: true,
      segments: plan.annotated,
    });
    assert.deepEqual(doc.rows[0].ids, [2, 3]);
  }
  assert.throws(
    () =>
      readDocument(JSON.stringify([['overview', 'summary', [1, 2], '']]), {
        language: 'zh',
        standard: true,
        records: true,
        segments: plan.annotated,
      }),
    SyntaxError,
  );
});
