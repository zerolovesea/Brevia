const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { createAiNoteHandlers } = require('./worker-ai-note.cjs');
const { analyzeTerms } = require('./glossary-analysis.cjs');
const { reviewGlossary } = require('./glossary-review.cjs');
const { estimatedTokens } = require('./summary-facts.cjs');
const { Store } = require('./store.cjs');
const { TaskControl } = require('./tasks.cjs');

function checkBudget(options, prompt) {
  assert.ok(options.max_tokens > 0);
  assert.ok(estimatedTokens(prompt) + options.max_tokens + 128 <= options.context_size);
  assert.equal(options.require_complete, true);
}

async function notes(t, input, speech, suggestions, late) {
  const events = [],
    warnings = [],
    requests = [],
    termQueries = [];
  const worker = {
    store: {
      getMeeting: () => ({ id: 'note', workspace_id: 'project', meeting_date: '2026-12-29' }),
      meetingBackground: () => input.background || '',
      glossaryContext: (meeting, text) => {
        termQueries.push({ meeting, text });
        return text.includes('RY') ? [{ original: 'RY', name: 'ROI', meaning: '内部释义' }] : [];
      },
      recordAiClaim() {},
    },
    emit(name, payload) {
      if (name === 'ai-note.suggestion') events.push(payload);
      if (name === 'worker.warning') warnings.push(payload);
    },
    async llmComplete(options, prompt, settings) {
      requests.push({ options, prompt, settings });
      if (typeof suggestions === 'function') return suggestions(requests.length);
      return typeof suggestions === 'string' ? suggestions : JSON.stringify({ suggestions });
    },
  };
  const handlers = createAiNoteHandlers(worker);
  t.after(() => worker.shutdownAiNote());
  const common = {
    meeting_id: 'note',
    proactivity: 'quiet',
    language: 'zh',
    scenario: '按原话提炼重点',
  };
  handlers['ai-note.start']({ ...common, ...input });
  for (const [index, text] of speech.entries())
    worker.aiNoteOnSegment({
      ...common,
      segment_id: 'seg' + index,
      start_ms: 1000 + index * 500,
      speaker: 'speaker' + index,
      text,
    });
  handlers['ai-note.request'](common);
  if (late) worker.aiNoteOnSegment({ ...common, segment_id: 'late', start_ms: 4000, text: late });
  await new Promise((resolve) => setImmediate(resolve));
  for (const { options, prompt, settings } of requests) {
    checkBudget(options, prompt);
    assert.equal(settings.jsonMode, true);
  }
  return { events, warnings, requests, termQueries };
}

test('实时建议使用段号区分同秒发言，错金额、反向否定、提案及缺失依据不自动采纳', async (t) => {
  const speech = ['甲组确认预算 1.52 万元。', '建议将支付切到新版，是否批准？', '不批准原方案。'];
  const { events, requests, warnings } = await notes(t, {}, speech, [
    { type: 'number', text: '预算 1.52 万元', evidence: ['S1'] },
    { type: 'number', text: '预算 15.2 万元', evidence: ['S1'] },
    { type: 'decision', text: '将支付切到新版', evidence: ['S2'] },
    { type: 'decision', text: '批准原方案', evidence: ['S3'] },
    { type: 'conclusion', text: '不批准原方案。', evidence: ['00:02'] },
    { type: 'number', text: '甲组确认预算 1.52 万元', evidence: ['00:01'] },
    { type: 'number', text: '甲组确认预算 1.52 万元。', evidence: ['S1', 'S99'] },
  ]);
  assert.deepEqual(warnings, []);
  assert.match(requests[0].prompt, /"S2","00:01","P\d+"/);
  assert.deepEqual(
    events.map((e) => e.evidence_complete),
    [true, false, false, false, true, false, false],
  );
  assert.equal(events[0].sources[0].segment_id, 'seg0');
  assert.equal(events[2].sources[0].segment_id, 'seg1');
  assert.deepEqual(events[5].sources, []);
});

test('自动笔记保留合理概括和明确承诺，不自动改派负责人或写入已撤销决定', async (t) => {
  const speech = [
    '张三负责项目上线。',
    '最近资源比较少，投放规模受限。',
    '已经决定本周部署支付服务。',
  ];
  const proposals = [
    { type: 'action', text: '- **张三**负责项目上线', evidence: ['S1'] },
    { type: 'action', text: '李四负责项目上线', evidence: ['S1'] },
    { type: 'conclusion', text: '资源不足影响投放规模', evidence: ['S2'] },
    { type: 'decision', text: '- 决定本周部署支付服务', evidence: ['S3'] },
  ];
  const { events } = await notes(t, { proactivity: 'auto' }, speech, proposals);
  assert.deepEqual(
    events.map((event) => event.evidence_complete),
    [true, false, true, true],
  );
  const revised = await notes(
    t,
    { proactivity: 'auto' },
    speech,
    proposals,
    '更正，本周部署支付服务的决定取消。',
  );
  assert.deepEqual(
    revised.events.map((event) => event.evidence_complete),
    [true, false, true, false],
  );
  assert.deepEqual(
    revised.events.at(-1).sources.map((source) => source.segment_id),
    ['seg2'],
  );
});

test('自动采纳同样核对标题、结论和日期的主体、语气与数字，不能从否定句截出肯定', async (t) => {
  const samples = [
    ['我们暂不安排系统上线', 'decision', '安排系统上线'],
    ['我们没有计划明天上线', 'decision', '计划明天上线'],
    ['李四负责本周对账', 'conclusion', '张三负责本周对账'],
    ['周五汇报成本', 'date', '周一汇报成本'],
    ['我想讨论支付', 'conclusion', '支付已通过全部审计'],
    ['五个意见', 'number', '八个意见'],
  ];
  const result = await notes(
    t,
    { proactivity: 'auto' },
    samples.map(([s]) => s),
    samples.map(([, type, text], i) => ({ type, text, evidence: ['S' + (i + 1)] })),
  );
  assert.deepEqual(
    result.events.map((e) => e.evidence_complete),
    samples.map(() => false),
  );
});

test('实时笔记只将命中的原话术语送给内置模型，明确请求不受自动间隔限制', async (t) => {
  for (const provider of ['built-in', 'custom-openai']) {
    const { requests, termQueries, warnings } = await notes(
      t,
      { provider, context_size: 4096, proactivity: 'assist', background: '\n未发言的背景词' },
      ['明天看 RY。'],
      [],
    );
    assert.deepEqual(warnings, []);
    assert.equal(requests.length, 1);
    assert.match(requests[0].prompt, /12 月 30 日/);
    assert.match(requests[0].prompt, /未发言的背景词/);
    if (provider === 'built-in') {
      assert.deepEqual(termQueries, [
        { meeting: { id: 'note', workspace_id: 'project' }, text: '明天看 RY。' },
      ]);
      assert.match(requests[0].prompt, /"RY","ROI","内部释义"/);
    } else {
      assert.deepEqual(termQueries, []);
      assert.doesNotMatch(requests[0].prompt, /内部释义/);
    }
  }
});

test('小窗口保留末尾改口，截断证据和无依据的数字都只能手动采纳', async (t) => {
  const long = '原定周五上线。' + '计划定位'.repeat(750) + '最终取消上线。';
  const { events, requests, warnings } = await notes(
    t,
    { context_size: 2048, provider: 'built-in', background: '背景内容'.repeat(500) },
    [long],
    [{ type: 'decision', text: '最终取消上线。', evidence: ['S1'] }],
  );
  assert.deepEqual(warnings, []);
  assert.match(requests[0].prompt, /最终取消上线/);
  assert.doesNotMatch(requests[0].prompt, /原定周五上线|背景内容/);
  assert.equal(events[0].evidence_complete, false);
  assert.equal(events[0].sources[0].text, long);
  const tooLong = await notes(
    t,
    { context_size: 1024, scenario: '过长的场景'.repeat(650) },
    [long],
    [],
  );
  assert.equal(tooLong.requests.length, 0);
  assert.match(tooLong.warnings[0].message, /context/);
  assert.equal(tooLong.warnings[0].code, 'error.ai_note.context');
});

test('实际窗口偏小时仅重试一次，保持发言快照与超时信号，认证错误不重试', async (t) => {
  const failed = (reason) => Object.assign(new Error('request rejected'), { modelFailure: reason });
  const retry = await notes(
    t,
    { context_size: 8192 },
    ['最初待确认。'],
    (n) => {
      if (n === 1) throw failed('context');
      return JSON.stringify({ suggestions: [] });
    },
    '新到的另一段',
  );
  assert.deepEqual(retry.warnings, []);
  assert.deepEqual(
    retry.requests.map((r) => r.options.context_size),
    [8192, 4096],
  );
  assert.equal(retry.requests[0].settings.signal, retry.requests[1].settings.signal);
  assert.doesNotMatch(retry.requests[1].prompt, /新到的另一段/);
  for (const reason of ['context', 'authentication']) {
    const result = await notes(t, { context_size: 4096 }, ['今日说明。'], () => {
      throw failed(reason);
    });
    assert.equal(result.requests.length, reason === 'context' ? 2 : 1);
    assert.equal(result.warnings.length, 1);
  }
});

test('实时笔记结构错误给出脱敏警告，空建议保持安静', async (t) => {
  const malformed = await notes(t, {}, ['讨论安排'], '{"secret":"原话内容"}');
  assert.equal(malformed.warnings.length, 1);
  assert.equal(malformed.warnings[0].code, 'error.ai_note.failed');
  assert.doesNotMatch(malformed.warnings[0].message, /原话内容/);
  const empty = await notes(t, {}, ['讨论安排'], []);
  assert.deepEqual(empty.warnings, []);
});

function database(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'brevia-note-glossary-'));
  const store = new Store(root);
  t.after(() => {
    store.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  const { id } = store.createMeeting({
    title: 'synthetic',
    language: 'zh',
    refined_model_id: 'test',
  });
  const add = (segment_id, text, start_ms = 0) =>
    store.saveSegment({ meeting_id: id, segment_id, text, start_ms, end_ms: start_ms + 1000 });
  return { store, id, add, read: () => store.getMeeting(id, true) };
}

test('术语扫描按实际提示和输出预算分块，仅注入本段术语，超窗重试仍核对来源', async (t) => {
  const { store, id, add, read } = database(t);
  const text = '核对 RY，收入成本。' + '甲'.repeat(6100) + '\n重查 SDK 是否接入。';
  add('s1', text);
  for (const [name, meaning] of [
    ['RY', '第一段注释'],
    ['SDK', '最后一段注释'],
  ])
    store.updateGlossary({ action: 'save', workspace_id: '', name, meaning });
  for (const context_size of [1024, 2048, 4096, 8192, 16384]) {
    store.run('DELETE FROM glossary_scans WHERE meeting_id=?', id);
    const calls = [];
    let retry = context_size === 4096;
    await analyzeTerms(
      { store, emit() {} },
      read(),
      text,
      { context_size, model: 'deepseek-v4-flash' },
      async (options, prompt) => {
        checkBudget(options, prompt);
        assert.equal(options.disable_thinking, true);
        const part = prompt.split('\nTranscript:\n').at(-1);
        if (retry) {
          retry = false;
          throw Object.assign(new Error('capacity'), { modelFailure: 'context' });
        }
        if (!part.includes('RY')) assert.doesNotMatch(prompt, /第一段注释/);
        if (!part.includes('SDK')) assert.doesNotMatch(prompt, /最后一段注释/);
        calls.push(prompt);
        return '{"terms":[]}';
      },
      new TaskControl(),
    );
    assert.ok(calls.length);
    if (context_size >= 4096) assert.ok(calls.some((prompt) => prompt.includes('最后一段注释')));
  }
});

test('术语候选不能借用当前分块外的另一条原话', async (t) => {
  const { store, add, read } = database(t);
  const text = 'RY 指什么？' + '甲'.repeat(3000) + '\n另一处的 RY 仍待核实。';
  add('s1', text);
  await analyzeTerms(
    { store, emit() {} },
    read(),
    text,
    { context_size: 2048 },
    async (_, prompt) =>
      JSON.stringify({
        terms: prompt.includes('RY 指什么')
          ? [{ original: 'RY', quote: '另一处的 RY 仍待核实。' }]
          : [],
      }),
    new TaskControl(),
  );
  assert.deepEqual(store.glossary().mentions, []);
});

test('术语回审按完整声明和原话分批，覆盖长引用；保留未复核原因和重新生成提示', async (t) => {
  const { store, id, add, read } = database(t);
  const texts = ['RY 指标仍待核实。', 'RY 指标仍待复查。'].map((s) => '材料'.repeat(900) + s);
  texts.push('附注'.repeat(3000) + 'RY 指标仍待讨论。');
  const claims = texts.map((text, index) => {
    const segment_id = 'source' + index,
      start_ms = index * 1000;
    add(segment_id, text, start_ms);
    const old = ['RY 指标待核实', 'RY 指标待复查', 'RY 指标待讨论'][index];
    return {
      id: 'item' + index,
      kind: 'conclusion',
      text: old,
      line: '- ' + old,
      sources: [{ text, segment_id, start_ms }],
    };
  });
  const cause = { id: 'cause', kind: 'cause', text: 'RY 指标存在疑问', sources: claims[0].sources };
  store.saveSummary(
    id,
    {
      language: 'zh',
      markdown: claims.map((c) => c.line).join('\n'),
      claims: [...claims, cause],
      glossary_revision: 0,
    },
    '',
  );
  store.run('INSERT INTO glossary_mentions(meeting_id,original) VALUES(?,?)', id, 'RY');
  store.updateGlossary({
    action: 'resolve',
    meeting_id: id,
    original: 'RY',
    name: 'ROI',
    workspace_id: 'public',
    meaning: '投资回报率',
  });
  const warnings = [],
    checked = [];
  const result = await reviewGlossary(
    { store, emit: (event, payload) => warnings.push([event, payload.code]) },
    { meeting_id: id, original: 'RY', context_size: 4096 },
    async (options, prompt) => {
      checkBudget(options, prompt);
      assert.match(prompt, /投资回报率/);
      if (prompt.startsWith('Verify')) {
        const { sources, proposed } = JSON.parse(prompt.split('\n').at(-1));
        assert.ok(sources[0].endsWith(proposed));
        return JSON.stringify({ supported: true, quote: proposed });
      }
      const statements = prompt
        .split('\nStatements:\n')
        .at(-1)
        .split('\n')
        .map((row) => JSON.parse(row));
      assert.equal(statements.length, 1);
      const [{ id, sources }] = statements;
      checked.push(id);
      assert.equal(sources[0], texts[Number(id.slice(-1))]);
      return JSON.stringify({
        updates: [
          { id, text: sources[0].slice(1800) },
          { id: 'item2', text: '跨批改写' },
        ],
      });
    },
    new TaskControl(),
  );
  assert.deepEqual(checked, ['item0', 'item1']);
  assert.deepEqual(warnings, [['worker.warning', 'error.glossary.review_context']]);
  assert.deepEqual(
    result.summary.claims.map((c) => c.text),
    ['RY 指标仍待核实。', 'RY 指标仍待复查。', 'RY 指标待讨论', cause.text],
  );
  assert.equal(read().summary.data.glossary_revision, 0);
  assert.deepEqual(
    store.glossary().regeneration.map((m) => m.id),
    [id],
  );
});

test('术语回审拒绝删改原有数值，核实引文必须出自该术语所在原话', async (t) => {
  const { store, id, add, read } = database(t);
  const text = 'RY为1.2，其他业务为3.9，之后再确认。';
  add('source', text);
  const old = 'RY为1.2。';
  const claim = {
    id: 'c',
    kind: 'conclusion',
    text: old,
    line: '- ' + old,
    sources: [{ text, segment_id: 'source', start_ms: 0 }],
  };
  store.saveSummary(id, { language: 'zh', markdown: claim.line, claims: [claim] }, '');
  store.run('INSERT INTO glossary_mentions(meeting_id,original) VALUES(?,?)', id, 'RY');
  store.updateGlossary({
    action: 'resolve',
    meeting_id: id,
    original: 'RY',
    name: 'ROI',
    workspace_id: 'public',
    meaning: '投资回报率',
  });
  for (const proposed of ['RY为3.9。', 'RY之后再确认。', 'RY为1.2，之后再确认。']) {
    const result = await reviewGlossary(
      { store },
      { meeting_id: id, original: 'RY' },
      async (_, prompt) => {
        if (prompt.startsWith('Verify'))
          return JSON.stringify({ supported: true, quote: '其他业务为3.9，之后再确认。' });
        return JSON.stringify({ updates: [{ id: 'c', text: proposed }] });
      },
      new TaskControl(),
    );
    assert.deepEqual(result, {});
    assert.equal(read().summary.data.markdown, claim.line);
  }
});

test('术语扫描期间关闭识别，丢弃在途结果，停止普通 JSON 或超窗重试', async (t) => {
  const { store, add, read } = database(t);
  const text = 'RY 指什么？' + '语境'.repeat(450);
  add('s', text);
  for (const mode of ['valid', 'invalid', 'oversized']) {
    store.updateGlossary({ action: 'settings', enabled: true, sensitivity: 'balanced' });
    let calls = 0;
    await analyzeTerms(
      { store, emit() {} },
      read(),
      text,
      { context_size: 2048 },
      async () => {
        calls++;
        store.updateGlossary({ action: 'settings', enabled: false, sensitivity: 'balanced' });
        if (mode === 'oversized')
          throw Object.assign(new Error('capacity'), { modelFailure: 'context' });
        return mode === 'invalid'
          ? '{}'
          : JSON.stringify({ terms: [{ original: 'RY', quote: 'RY 指什么？' }] });
      },
      new TaskControl(),
    );
    assert.equal(calls, 1);
    assert.equal(store.one('SELECT COUNT(*) n FROM glossary_scans').n, 0);
    assert.deepEqual(store.glossary().mentions, []);
  }
});

test('术语回审仅查询本场已确认记录，使用工作区优先的释义并跳过被覆盖的旧别名', async (t) => {
  const { store, id, add } = database(t);
  const text = 'RY 仍需复盘。';
  add('source', text);
  const claim = {
    id: 'c',
    kind: 'conclusion',
    text,
    line: '- ' + text,
    sources: [{ text, segment_id: 'source', start_ms: 0 }],
  };
  store.saveSummary(id, { language: 'zh', markdown: claim.line, claims: [claim] }, '');
  store.run('INSERT INTO glossary_mentions(meeting_id,original) VALUES(?,?)', id, 'RY');
  store.updateGlossary({
    action: 'resolve',
    meeting_id: id,
    original: 'RY',
    name: 'ROI',
    workspace_id: '',
    meaning: '全局释义',
  });
  store.updateGlossary({
    action: 'save',
    name: 'ROI',
    workspace_id: 'public',
    meaning: '工作区释义',
  });
  const requests = [];
  const run = () =>
    reviewGlossary(
      { store },
      { meeting_id: id, original: 'RY' },
      async (_, prompt) => {
        requests.push(prompt);
        return '{"updates":[]}';
      },
      new TaskControl(),
    );
  await run();
  assert.equal(requests.length, 1);
  assert.match(requests[0], /工作区释义/);
  assert.doesNotMatch(requests[0], /全局释义/);
  store.updateGlossary({
    action: 'save',
    name: 'R Yield',
    workspace_id: 'public',
    meaning: '新指向',
  });
  store.run('INSERT INTO glossary_aliases VALUES(?,?,?)', 'public', 'RY', 'R Yield');
  await run();
  assert.equal(requests.length, 1);
});

test('本场忽略项按术语身份过滤正式词和别名，其他会议仍可按原始含义使用', (t) => {
  const { store, id, read } = database(t);
  store.run("INSERT INTO glossary_entries VALUES('','ROI','投入产出比')");
  store.run("INSERT INTO glossary_aliases VALUES('','ABC','ROI')");
  for (const name of ['r.o.i', 'A B C'])
    store.run(
      'INSERT INTO glossary_mentions(meeting_id,original,dismissed) VALUES(?,?,1)',
      id,
      name,
    );
  assert.deepEqual(store.glossaryContext(read(), 'ABC，ROI。'), []);
  assert.deepEqual(
    store.glossaryContext({ id: 'other' }, 'ABC，ROI。').map((e) => e.original),
    ['ROI', 'ABC'],
  );
});

test('术语扫描排队期间忽略词条，停止发送旧释义且不写入扫描缓存', async (t) => {
  const { store, id, add, read } = database(t);
  const text = '讨论 RY 的反馈。';
  add('a', text);
  store.run("INSERT INTO glossary_entries VALUES('','RY','内部名称')");
  let sent = false;
  await assert.rejects(
    analyzeTerms(
      { store, emit() {} },
      read(),
      text,
      { context_size: 4096 },
      async (_, prompt, { guard }) => {
        assert.match(prompt, /内部名称/);
        store.run(
          'INSERT INTO glossary_mentions(meeting_id,original,dismissed) VALUES(?,?,1)',
          id,
          'r.y',
        );
        guard();
        sent = true;
        return '{"terms":[]}';
      },
      new TaskControl(),
    ),
    { name: 'TaskCancelled' },
  );
  assert.equal(sent, false);
  assert.equal(store.one('SELECT COUNT(*) n FROM glossary_scans').n, 0);
});

test('术语分块后台最多两路，在线乱序响应按原文提交，内置模型串行，成功片段可复用', async (t) => {
  const { setTimeout: delay } = require('node:timers/promises');
  for (const provider of ['openai', 'built-in']) {
    const { store, id, add, read } = database(t);
    const speech = [
      '首次提及 RY 待澄清。' + '甲'.repeat(3600),
      '另一次 R Y 待澄清。' + '乙'.repeat(3600),
    ];
    speech.forEach((text, i) => add('s' + i, text, i * 1000));
    let active = 0,
      peak = 0,
      calls = 0;
    const scan = () =>
      analyzeTerms(
        { store, emit() {} },
        read(),
        speech.join('\n'),
        { context_size: 16384, provider },
        async (_, prompt) => {
          calls++;
          peak = Math.max(peak, ++active);
          const first = prompt.includes('首次提及');
          await delay(first ? 12 : 1);
          active--;
          return JSON.stringify({
            terms: [
              { original: first ? 'RY' : 'R Y', quote: speech[first ? 0 : 1].split('。')[0] },
            ],
          });
        },
        new TaskControl(),
      );
    await scan();
    assert.equal(peak, provider === 'openai' ? 2 : 1);
    assert.equal(calls, 2);
    assert.deepEqual(
      store.glossary().mentions.map((m) => m.original),
      ['RY'],
    );
    await scan();
    assert.equal(calls, 2);
    assert.equal(store.one('SELECT COUNT(*) n FROM glossary_scans WHERE meeting_id=?', id).n, 2);
  }
});
