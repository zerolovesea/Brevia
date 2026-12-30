const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

const { materialize, readDocument, reviseDocument } = require('./meeting-document.cjs');
const { collectRelations } = require('./meeting-relations.cjs');
const { restoreAttribution } = require('./meeting-attribution.cjs');
const { Store } = require('./store.cjs');
const { TaskRegistry } = require('./tasks.cjs');
const { createLLMHandlers } = require('./worker-llm.cjs');
const { causeAppendix } = require('./worker-exports.cjs');

const texts = [
  '由于测试设备不足，首轮试点延期。',
  '接口限流导致同步失败。',
  '密钥过期导致同步失败。预算减少导致投放规模收缩。',
  '发布延期并不是因为人员不足。',
  '如果接口限流，同步可能失败。',
  '客户流失是因为价格过高吗？',
  '本周预算1000元。',
  '周一提交验收报告。',
];
const segments = texts.map((text, i) => ({
  id: 'row' + (i + 1),
  text,
  speaker: 'A',
  speaker_name: '甲',
  track: 'mix',
  start_ms: i * 3000,
  end_ms: i * 3000 + 2600,
}));
const facts = [
  { kind: 'overview', text: '首轮试点延期。', sources: ['S1'] },
  { kind: 'discussion', topic: '数据同步', text: '接口限流导致同步失败。', sources: [2] },
  { kind: 'figure', text: '本周预算1000元。', sources: [7] },
  { kind: 'action', text: '周一提交验收报告。', sources: [8] },
];
const relation = { reason: '接口限流', outcome: '同步失败', certainty: 'explicit', sources: [2] };
const additional = { ...relation, reason: '密钥过期', sources: [3] };
const payload = { facts, causal_relations: [relation, additional] };
const parse = (content) =>
  readDocument(JSON.stringify(content), { segments, language: 'zh', standard: true });
const render = (content) => materialize(parse(content), segments, { timed: true, language: 'zh' });
test('类型决定章节与来源，原因图独立于正文并合并多条显式关系，拒绝反向、假设及否定', () => {
  const data = render({
    ...payload,
    causal_relations: [
      relation,
      additional,
      relation,
      { ...relation, reason: '同步失败', outcome: '接口限流' },
      { ...relation, reason: '人员不足', outcome: '发布延期', sources: [4] },
    ],
  });
  assert.equal(data.document.version, 1);
  assert.equal(data.markdown.match(/^## /gm).length, 3);
  assert.doesNotMatch(data.markdown, /\n—/);
  assert.match(data.markdown, /### 数据同步\n- 接口限流导致同步失败。 〔00:03〕/);
  assert.deepEqual(
    data.document.causal_relations.map((row) => row.outcome),
    ['同步失败', '同步失败'],
  );
  assert.deepEqual(data.document.causal_relations[0].source_ids, ['row2']);
  assert.deepEqual(data.document.causal_relations[1].source_ids, ['row3']);
  assert.equal(data.document.facts.length, 4);
  assert.equal(
    data.document.topics[0].fact_ids[0],
    data.document.facts.find((row) => row.kind === 'discussion').id,
  );
  assert.equal(data.claims.filter((c) => c.kind === 'cause').length, 2);
  assert.doesNotMatch(data.markdown, /\[\[|causal_relations/);
  const custom = readDocument(
    JSON.stringify({
      markdown: '按业务条线汇报。 [[conclusion:S1]]',
      causal_relations: [relation],
    }),
    { segments, language: 'zh', standard: false },
  );
  const alternate = materialize(custom, segments, { timed: true, language: 'zh' });
  assert.doesNotMatch(alternate.markdown, /^## /m);
  assert.deepEqual(alternate.document.causal_relations, []);
});
test('结构、来源范围与数字逐项校验，坏行不能使整场丢失或冒充正文', () => {
  assert.throws(() => parse({ facts: '错误' }), SyntaxError);
  assert.throws(() => readDocument('{"facts":[', { segments, standard: true }), SyntaxError);
  const result = parse({
    facts: [
      ...facts,
      { kind: 'figure', text: '预算2000元。', sources: [7] },
      { kind: 'action', text: '不能引用', sources: [900] },
      { kind: 'decision', text: '## 改标题', sources: [1] },
    ],
    causal_relations: [],
  });
  assert.equal(result.rows.length, 4);
  assert.ok(result.retryIds.has(7));
  assert.doesNotMatch(result.markdown, /2000|不能引用|改标题/);
  assert.throws(
    () =>
      readDocument(JSON.stringify(payload), {
        segments,
        standard: true,
        language: 'zh',
        allowed: new Set(['S3']),
      }),
    SyntaxError,
  );
  const repaired = reviseDocument(
    result,
    [...result.rows, { kind: 'finding', text: '预算减少导致投放规模收缩。', ids: [3] }],
    'zh',
  );
  assert.match(repaired.markdown, /投放规模收缩/);
  assert.equal(
    collectRelations(
      segments,
      [{ ...relation, ids: [2], outcome: '接口限流', reason: '同步失败' }],
      {},
    ).length,
    0,
  );
});
test('同条件数值冲突进入待确认，后续明确更正时只保留新值', () => {
  const run = (correction) => {
    const texts = ['本周预算1000元。', correction + '本周预算2000元。'];
    return readDocument(
      JSON.stringify({
        facts: texts.map((text, i) => ({ kind: 'figure', text, sources: [i + 1] })),
        causal_relations: [],
      }),
      {
        segments: texts.map((text) => ({ text })),
        language: 'zh',
        standard: true,
      },
    );
  };
  assert.deepEqual(
    run('').rows.map((r) => r.kind),
    ['open', 'open'],
  );
  assert.deepEqual(
    run('更正：').rows.map((r) => r.text),
    ['更正：本周预算2000元。'],
  );
});
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'brevia-document-'));
  const store = new Store(root);
  t.after(() => {
    store.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  const mid = store.createMeeting({ title: '评审', language: 'zh', refined_model_id: 'test' }).id;
  for (const segment of segments)
    store.saveSegment({ ...segment, version: 'live', meeting_id: mid, segment_id: segment.id });
  store.setStatus(mid, 'ready');
  return { store, mid };
}
test('结构化生成、独立关系编辑、导出、归档与恢复共用原话，重试失败不写版本', async (t) => {
  const { store, mid } = fixture(t);
  const prompts = [];
  const replies = [
    '{"facts":[',
    JSON.stringify(payload),
    JSON.stringify({ ...payload, facts: [facts[0], facts[1], facts[3]] }),
    '{}',
    '{}',
  ];
  t.mock.method(global, 'fetch', async (_url, { body }) => {
    const request = JSON.parse(body);
    assert.equal(request.response_format.type, 'json_object');
    prompts.push(request.messages[0].content);
    return Response.json({ choices: [{ message: { content: replies.shift() } }] });
  });
  const handlers = createLLMHandlers({
    store,
    tasks: new TaskRegistry(),
    settings: { llm: {} },
    models: { catalog: new Map() },
    emit() {},
  });
  const run = () =>
    handlers['summary.generate']({
      meeting_id: mid,
      language: 'zh',
      provider: 'openai',
      model: 'test',
      endpoint: 'https://example.invalid/v1',
      consent: true,
    });
  const first = await run();
  assert.equal(prompts.length, 2);
  assert.equal(first.document.causal_relations.length, 2);
  const cause = first.claims.find((c) => c.relation_id);
  assert.equal(cause.detached, false);
  assert.equal(cause.sources[0].current_segment_id, 'row2');
  const edited = store.editSummary(mid, {
    claim_id: cause.id,
    expected_text: cause.text,
    text: '接口触发限流',
  });
  assert.equal(edited.document.causal_relations[0].reason, '接口触发限流');
  assert.equal(edited.markdown, first.markdown);
  const second = await run();
  const [version] = store.summaryHistory(mid);
  assert.equal(store.summaryHistory(mid, version.version).markdown, first.markdown);
  await assert.rejects(run(), { code: 'error.summary.empty_response' });
  assert.equal(store.summaryHistory(mid).length, 1);
  assert.throws(() => store.restoreSummary(mid, version.version, '已过期正文'), {
    code: 'error.transcript_conflict',
  });
  const restored = handlers['summary.restore']({
    meeting_id: mid,
    version: version.version,
    expected_markdown: second.markdown,
  });
  assert.equal(restored.summary.data.markdown, first.markdown);
  assert.match(causeAppendix(restored, '', false), /接口触发限流/);
  assert.equal(
    store.summaryHistory(mid, store.summaryHistory(mid)[0].version).markdown,
    second.markdown,
  );
  store.run('DELETE FROM meetings WHERE id=?', mid);
  assert.equal(store.one('SELECT COUNT(*) n FROM summary_versions').n, 0);
});

test('拒绝借原文对调因果、相反含义与无关段号，保留同一说话人完整的下一句', () => {
  const sources = [
    '技术预算已经批复。',
    '因为设备不足，所以项目延期。',
    '人手不足导致项目延期。',
    '项目验收延期。',
    '因为系统宕机。',
    '投放规模受限，因为保险预算收缩。',
  ].map((text, i) => ({ ...segments[i], text }));
  const original = { reason: '人手不足', outcome: '项目延期' };
  const actual = collectRelations(
    sources,
    [
      { reason: '设备不足', outcome: '项目延期', ids: [2], certainty: 'explicit' },
      { ...original, ids: [1, 3], certainty: 'explicit' },
      { reason: '系统宕机', outcome: '项目验收延期', ids: [4, 5], certainty: 'explicit' },
      { reason: '保险预算收缩', outcome: '投放规模受限', ids: [6], certainty: 'explicit' },
      { reason: '项目延期', outcome: '人手不足', original, ids: [3], certainty: 'explicit' },
      { reason: '人手充足', outcome: '项目提前', ids: [3], certainty: 'explicit' },
    ],
    { language: 'zh' },
  );
  assert.deepEqual(
    actual.map(({ reason, outcome, ids }) => [reason, outcome, ids]),
    [
      ['设备不足', '项目延期', [2]],
      ['人手不足', '项目延期', [3]],
      ['系统宕机', '项目验收延期', [4, 5]],
      ['保险预算收缩', '投放规模受限', [6]],
    ],
  );
  const english = collectRelations(
    [
      { text: 'We shipped yesterday. Equipment failure caused delays. Lunch is provided.' },
      { text: 'Budget cuts never caused low sales.' },
      { text: 'A lack of time might have caused delays.' },
    ],
    [
      { reason: 'Equipment failure', outcome: 'delays', ids: [1], certainty: 'explicit' },
      { reason: 'A lack of time', outcome: 'delays', ids: [3], certainty: 'explicit' },
    ],
    { language: 'en' },
  );
  assert.deepEqual(
    english.map((row) => row.reason),
    ['Equipment failure'],
  );
  const translated = collectRelations(
    sources,
    [
      {
        reason: 'Equipment shortage',
        outcome: 'Project delays',
        ids: [2],
        original: { reason: '设备不足', outcome: '项目延期' },
        certainty: 'explicit',
      },
      {
        reason: 'Staff shortage',
        outcome: 'Project delays',
        ids: [3],
        original,
        certainty: 'explicit',
      },
    ],
    { translated: true, language: 'en' },
  );
  assert.equal(translated.length, 2);
});
test('区分同名内容的不同议题，短数值和否定不得改写成肯定结论', () => {
  const phrases = ['预算没有获批。', '预算是8元。', '安卓下周发布。', '苹果下周发布。'];
  const { rows, retryIds } = readDocument(
    JSON.stringify({
      facts: [
        { kind: 'decision', text: '预算获批。', sources: [1] },
        { kind: 'figure', text: '预算是9元。', sources: [2] },
        { kind: 'discussion', text: '下周发布。', topic: '安卓', sources: [3] },
        { kind: 'discussion', text: '下周发布。', topic: '苹果', sources: [4] },
      ],
      causal_relations: [],
    }),
    { standard: true, language: 'zh', segments: phrases.map((text) => ({ text })) },
  );
  assert.deepEqual([...retryIds], [1, 2]);
  assert.deepEqual(
    rows.map((f) => [f.topic, f.ids]),
    [
      ['安卓', [3]],
      ['苹果', [4]],
    ],
  );
});
function mockMeeting(t, answer) {
  const { store, mid } = fixture(t);
  const prompts = [],
    events = [];
  t.mock.method(global, 'fetch', async (_url, { body }) => {
    const prompt = JSON.parse(body).messages[0].content;
    prompts.push(prompt);
    const value = answer(prompt, prompts.length);
    return Response.json({
      choices: [
        { message: { content: typeof value === 'string' ? value : JSON.stringify(value) } },
      ],
    });
  });
  const handlers = createLLMHandlers({
    store,
    tasks: new TaskRegistry(),
    settings: { llm: {} },
    models: { catalog: new Map() },
    emit: (type, data) => events.push([type, data]),
  });
  const run = (model = 'test') =>
    handlers['summary.generate']({
      meeting_id: mid,
      language: 'zh',
      provider: 'openai',
      model,
      endpoint: 'https://example.invalid/v1',
      consent: true,
    });
  return { store, mid, prompts, events, run };
}
test('只修复不合格来源，短会无依据回复重试失败后仍保留旧稿，独立编辑也能阻止过期写入', async (t) => {
  const { run, store, mid, prompts } = mockMeeting(t, (_prompt, i) => {
    if (i === 1)
      return {
        facts: [facts[0], facts[1], { kind: 'figure', text: '预算2000元。', sources: [7] }],
        causal_relations: [relation, additional],
      };
    if (i === 2) return { facts: [facts[2], facts[3]], causal_relations: [] };
    return '抱歉无法生成';
  });
  const first = await run();
  assert.deepEqual(
    [...prompts[1].matchAll(/^S(\d+) /gm)].map((m) => m[1]),
    ['7'],
  );
  assert.match(first.markdown, /预算1000元/);
  assert.doesNotMatch(first.markdown, /提交验收报告/);
  await assert.rejects(run(), { code: 'error.summary.empty_response' });
  assert.equal(prompts.length, 4);
  assert.equal(store.getMeeting(mid, true).summary.data.markdown, first.markdown);
  const cause = first.claims.find((c) => c.relation_id);
  store.editSummary(mid, { claim_id: cause.id, expected_text: cause.text, text: '已核对设备不足' });
  assert.throws(
    () =>
      store.saveSummary(mid, first, first.markdown, {
        expected_document: [store.getMeeting(mid, true).meeting_date, first.markdown],
        document_revision: first.document.revision,
        archive: true,
      }),
    { code: 'error.transcript_conflict' },
  );
  assert.deepEqual(store.summaryHistory(mid), []);
});
test('窗口内的长会每次只读一遍全文，保留中段和会末，不拼接分段记录', async (t) => {
  const { run, store, mid, events, prompts } = mockMeeting(t, (prompt) => {
    assert.match(prompt, /^S1 /m);
    assert.match(prompt, /^S48 /m);
    assert.doesNotMatch(prompt, /Intermediate source check|Intermediate step|<partial summaries>/);
    return {
      ...payload,
      facts: [
        ...facts,
        ...[24, 48].map((id) => ({
          kind: 'discussion',
          topic: '验收进展',
          text: '分组测试任务' + id + '已经完成。',
          sources: [id],
        })),
      ],
    };
  });
  for (let id = 9; id <= 48; id++)
    store.saveSegment({
      ...segments[0],
      start_ms: id * 3000,
      end_ms: id * 3000 + 2600,
      text:
        '分组测试任务' +
        id +
        '已经完成。' +
        '需要继续核对验收报告中的设备数量和同步状态。'.repeat(10),
      version: 'live',
      meeting_id: mid,
      segment_id: 'row' + id,
    });
  const first = await run('deepseek-v4-flash');
  assert.equal(prompts.length, 1);
  assert.ok(events.every(([, data]) => !data.parts_total));
  assert.match(first.markdown, /分组测试任务24已经完成/);
  assert.match(first.markdown, /分组测试任务48已经完成/);
  assert.match(first.markdown, /分组测试任务/);
  assert.equal(first.document.causal_relations.length, 2);
  const count = prompts.length;
  const next = await run('deepseek-v4-flash');
  assert.equal(next.markdown, first.markdown);
  assert.equal(prompts.length, count + 1);
});

test('自动识别中英混合会议，不从原文自动增补模型没有给出的原因或插话', async (t) => {
  const { run, store, mid } = mockMeeting(t, () => payload);
  store.run("UPDATE meetings SET language='auto' WHERE id=?", mid);
  const extra = [
    '呃，这个，因为上周接口限流，所以数据同步失败，周二再跟进。',
    '投放规模受限主要是因为市场线路紧张。',
    '试点延期。因为设备不足。',
    '由于市场线路紧张和预算收缩，投放规模受到限制，双方决定下月再测试。',
    'Because of the outage, sync failed.',
    '要是接口限流，可能导致交易失败。',
  ];
  for (const [i, text] of extra.entries()) {
    store.saveSegment({
      ...segments[0],
      start_ms: 30000 + i * 4000,
      end_ms: 33000 + i * 4000,
      version: 'live',
      meeting_id: mid,
      segment_id: 'more' + i,
      text,
    });
  }
  const data = await run();
  assert.deepEqual(
    data.document.causal_relations.map((c) => [c.outcome, c.reason]),
    [
      ['同步失败', '接口限流'],
      ['同步失败', '密钥过期'],
    ],
  );
});

test('核对应用标注的相对日期，引用快照保留原句，禁止套用错误日期', async (t) => {
  const { run, store, mid, prompts } = mockMeeting(t, (_prompt, i) => ({
    facts: [
      facts[0],
      {
        kind: 'action',
        text: i === 1 ? '12 月 31 日交付测试包。' : '12 月 30 日交付测试包。',
        sources: [9],
      },
    ],
    causal_relations: [],
  }));
  store.run("UPDATE meetings SET meeting_date='2026-12-29' WHERE id=?", mid);
  store.saveSegment({
    ...segments[0],
    start_ms: 30000,
    end_ms: 32000,
    version: 'live',
    meeting_id: mid,
    segment_id: 'date',
    text: '明天交付测试包。',
  });
  const data = await run();
  assert.equal(prompts.length, 2);
  assert.match(data.markdown, /12 月 30 日交付测试包/);
  assert.doesNotMatch(data.markdown, /31 日/);
  assert.equal(data.claims.find((c) => c.kind === 'action').sources[0].text, '明天交付测试包。');
});

test('旧服务只在明确拒绝 JSON 参数时移除它，响应仍通过同一份结构校验', async (t) => {
  const { store, mid } = fixture(t);
  const attempts = [];
  t.mock.method(global, 'fetch', async (_url, { body }) => {
    const req = JSON.parse(body);
    attempts.push(req.response_format);
    if (attempts.length === 1)
      return Response.json(
        { error: { message: 'response_format is unsupported' } },
        { status: 422 },
      );
    return Response.json({ choices: [{ message: { content: JSON.stringify(payload) } }] });
  });
  const handlers = createLLMHandlers({
    store,
    tasks: new TaskRegistry(),
    settings: { llm: {} },
    models: { catalog: new Map() },
    emit() {},
  });
  const data = await handlers['summary.generate']({
    meeting_id: mid,
    language: 'zh',
    provider: 'openai',
    model: 'test',
    endpoint: 'https://example.invalid/v1',
    consent: true,
  });
  assert.deepEqual(attempts, [{ type: 'json_object' }, undefined]);
  assert.equal(data.document.format, 'structured');
});

test('生成中途修订逐字稿，过期成稿不能替换原稿、改选模板或提前归档', async (t) => {
  const { run, store, mid } = mockMeeting(t, (_prompt, n) => {
    if (n === 2) store.saveSegmentTexts(mid, [{ segment_id: 'row2', text: '同步已恢复。' }]);
    return payload;
  });
  const first = await run();
  await assert.rejects(run(), { code: 'error.transcript_conflict' });
  const current = store.getMeeting(mid, true);
  assert.equal(current.summary.data.markdown, first.markdown);
  assert.equal(current.summary.data.document.revision, first.document.revision);
  assert.equal(current.correction.summary_stale, true);
  assert.deepEqual(store.summaryHistory(mid), []);
});

test('旧成稿只从原有正文及其引用恢复独立原因，读取不写库，导出和编辑沿用稳定标识', (t) => {
  const { store, mid } = fixture(t);
  const data = render({ facts: [facts[1]] });
  assert.deepEqual(
    data.document.causal_relations.map((r) => r.reason),
    ['接口限流'],
  );
  data.document.causal_relations = [];
  data.claims = data.claims.filter((c) => c.kind !== 'cause');
  data.language = 'zh';
  store.saveSummary(mid, data, data.markdown);
  const read = () => store.one('SELECT data FROM summaries WHERE meeting_id=?', mid).data;
  const before = read();
  const restored = store.getMeeting(mid, true).summary.data;
  const cause = restored.claims.find((c) => c.kind === 'cause');
  assert.equal(cause.text, '接口限流');
  assert.equal(cause.sources[0].current_segment_id, 'row2');
  assert.match(causeAppendix(store.getMeeting(mid), '', false), /接口限流/);
  assert.equal(store.getMeeting(mid).summary.data.document.causal_relations[0].id, cause.id);
  assert.equal(read(), before);
  const edited = store.editSummary(mid, {
    claim_id: cause.id,
    expected_text: cause.text,
    text: '接口达到速率上限',
  });
  assert.equal(edited.markdown, restored.markdown);
  assert.equal(edited.document.causal_relations[0].reason, '接口达到速率上限');
  assert.equal(edited.document.causal_relations.length, 1);
  const anchor = edited.claims.find((item) => item.id === cause.anchor_id);
  const after = store.editSummary(mid, {
    claim_id: anchor.id,
    expected_text: anchor.text,
    text: '接口限流未造成同步失败。',
  });
  assert.ok(after.claims.find((c) => c.id === cause.id).detached);
  assert.match(causeAppendix(store.getMeeting(mid), '', false), /待核对/);
});

test('重启前提要求正文和同一发言者的原声共同指向该安排，每条前提独立举证', () => {
  const original = ['新厂调试先等一等。', '等一等，设备呃，补齐。'];
  const run = (
    speech = original,
    patch = {},
    text = '暂缓新厂调试，待设备补齐并完成现场检查后再评估。',
  ) => {
    const source = speech.map((value, i) => ({ ...segments[i], text: value, ...(i ? patch : {}) }));
    const doc = readDocument(JSON.stringify({ overview: [{ text, sources: [1, 2] }] }), {
      segments: source,
      standard: true,
      language: 'zh',
    });
    return materialize(doc, source, { language: 'zh', timed: true }).document.causal_relations;
  };
  assert.deepEqual(
    run().map(({ outcome, reason, source_ids }) => [outcome, reason, source_ids]),
    [['暂缓新厂调试', '前提 · 设备补齐', ['row1', 'row2']]],
  );
  assert.deepEqual(run(original, { speaker: 'B' }), []);
  assert.deepEqual(run(original, { speaker_name: 'Unknown speaker' }), []);
  assert.deepEqual(run([original[0], '老厂生产线等设备补齐后再启动。']), []);
  assert.deepEqual(run([original[0], '设备补齐之后再发工资。']), []);
  assert.deepEqual(run(['新厂调试先等一等，老厂生产线等设备补齐后再启动。', '其他事项。']), []);
  assert.deepEqual(run(['新厂调试先等一等，设备补齐了。', '其他事项。']), []);
  assert.deepEqual(run(original, { track: 'other' }), []);
  assert.deepEqual(run(original, { start_ms: 20000 }), []);
  assert.deepEqual(run([original[0], '不用等设备补齐。']), []);
  assert.deepEqual(run([original[0], '等设备补齐吗？']), []);
  assert.deepEqual(run(['新厂调试不用等了。', original[1]]), []);
  assert.deepEqual(run(original, {}, '是否暂缓新厂调试，待设备补齐后再评估？'), []);
});

test('复核不能推翻同句或跨句方向、删除否定，或把无关发言变成重启条件', () => {
  for (const [source, reason, outcome, originalReason = reason, certainty = 'explicit'] of [
    [['供应商缺货。', '所以生产线停工。'], '生产线停工', '供应商缺货'],
    [['营销项目排期紧张导致营销项目推广延迟。'], '营销项目推广延迟', '营销项目排期紧张'],
    [['仓库库存并未清空，暂停项目采购。'], '仓库库存清空', '暂停项目采购', '仓库库存并未清空'],
    [
      ['甲方同意试点上线。', '采购部门库存清理完成。'],
      '采购部门库存清理完成',
      '甲方同意试点上线',
      '采购部门库存清理完成',
      'condition',
    ],
  ]) {
    const input = source.map((text, i) => ({ ...segments[i], text }));
    assert.deepEqual(
      collectRelations(input, [
        {
          reason,
          outcome,
          certainty,
          original: { reason: originalReason, outcome },
          ids: input.map((_, i) => i + 1),
          reviewed: true,
        },
      ]),
      [],
      source.join(''),
    );
  }
});

test('新稿和旧稿同时拦截带修饰的否定、假设和问句，翻译稿重开不能从正文重造证据', () => {
  for (const line of [
    '设备故障没有直接导致生产延误。',
    '设备故障不可能导致生产延误。',
    '设备故障未能导致生产延误。',
    '假如设备故障导致生产延误。',
    '设备故障导致生产延误吗？',
    '设备故障导致生产延误。',
  ]) {
    const source = [{ ...segments[0], text: line }];
    const translated = line === '设备故障导致生产延误。';
    const draft = readDocument(JSON.stringify({ overview: [{ text: line, sources: [1] }] }), {
      segments: source,
      standard: true,
      language: 'zh',
    });
    const data = materialize(draft, source, { language: 'zh', timed: true, translated });
    data.language = 'zh';
    assert.deepEqual(data.document.causal_relations, [], line);
    restoreAttribution(data, source, translated ? 'en' : 'zh');
    assert.deepEqual(data.document.causal_relations, [], line);
  }
});

test('跨段复核按完整关系分批，输出超限不会让同组所有解释消失', async () => {
  const { reviewDocument } = require('./meeting-review.cjs');
  const source = Array.from('甲乙丙丁戊己庚辛').map((name, i) => ({
    ...segments[i],
    text: name + '厂原料断供导致' + name + '厂生产线停工。',
  }));
  const links = source.map((s, i) => {
    const [reason, outcome] = s.text.slice(0, -1).split('导致');
    return {
      outcome: outcome + '问题',
      reason: reason + '情况',
      certainty: 'explicit',
      original: { outcome, reason },
      sources: [i + 1],
    };
  });
  const draft = readDocument(
    JSON.stringify({
      facts: links.map((link) => ({
        text: link.outcome,
        sources: link.sources,
        kind: 'discussion',
      })),
      causal_relations: links,
    }),
    { segments: source, language: 'zh', standard: true },
  );
  let calls = 0;
  const reviewed = await reviewDocument(draft, {
    segments: source,
    language: 'zh',
    transcript: source.map((s, i) => 'S' + (i + 1) + ' ' + s.text).join('\n'),
    budget: 560,
    wait: async () => {},
    limit: (error) => error.message === 'output limit',
    request: async (input) => {
      const batch = JSON.parse(input.match(/<links>(.+)<\/links>/u)[1]);
      calls++;
      for (const link of batch) assert.ok(input.includes(source[link.sources[0] - 1].text));
      if (batch.length > 2) throw new Error('output limit');
      return JSON.stringify({ edits: [], verified_links: batch.map((link) => link.n) });
    },
  });
  assert.ok(calls >= 4);
  assert.equal(
    materialize(reviewed, source, { language: 'zh' }).document.causal_relations.length,
    links.length,
  );
});

test('不同议题结果同名时按各自来源而非结果文字挂接原因', () => {
  const source = ['库存接口超时导致同步失败。', '薪酬凭证失效导致同步失败。'].map((text, i) => ({
    ...segments[i],
    text,
  }));
  const rows = source.map((s, i) => ({
    kind: 'discussion',
    text: s.text,
    topic: ['库存服务', '薪酬服务'][i],
    sources: [i + 1],
  }));
  const draft = readDocument(JSON.stringify({ facts: rows }), {
    segments: source,
    standard: true,
    language: 'zh',
  });
  const { document } = materialize(draft, source, { language: 'zh' });
  assert.deepEqual(
    document.causal_relations.map((r) => r.fact_id),
    document.facts.map((f) => f.id),
  );
});

test('必要条件须在同一原句中有事项和依赖的方向依据，保留语气，不把所有需要都视为原因', () => {
  const renderNeed = (original, text = '设备正式投产需要完成现场验收。') => {
    const source = [
      { ...segments[0], text: original },
      { ...segments[1], text: '今天讨论了投产安排。' },
    ];
    const draft = readDocument(
      JSON.stringify({
        overview: [
          { text: source[1].text, sources: [2] },
          { text, sources: [1] },
        ],
      }),
      {
        segments: source,
        standard: true,
        language: 'zh',
      },
    );
    return materialize(draft, source, { language: 'zh' }).document.causal_relations.map(
      (r) => r.reason,
    );
  };
  assert.deepEqual(renderNeed('设备正式投产需要完成现场验收。'), ['前提 · 完成现场验收']);
  assert.deepEqual(renderNeed('设备正式投产可能需要先完成现场验收。'), ['可能需要 · 完成现场验收']);
  for (const original of [
    '设备正式投产不需要完成现场验收。',
    '设备正式投产需要完成现场验收吗？',
    '完成现场验收需要设备正式投产。',
    '设备正式投产了。其他产品需要完成现场验收。',
    '设备正式投产了，其他产品需要完成现场验收。',
    '设备正式投产了；其他产品需要完成现场验收。',
  ])
    assert.deepEqual(renderNeed(original), [], original);
});

test('分段确认的多句依据须逐句匹配，不跨漏引的段或拼入未说过的表态', () => {
  const source = ['试点安排已经讨论。', '先做一轮北区试点。', '同意先做北区试点。'].map(
    (text, i) => ({ ...segments[i], text }),
  );
  function hasDecision(basis, refs = [2, 3]) {
    const candidate = {
      overview: [{ text: source[0].text, sources: [1] }],
      topics: [
        {
          title: '试点',
          points: [{ kind: 'decision', text: '同意先做一轮北区试点。', basis, sources: refs }],
        },
      ],
    };
    const parsed = readDocument(JSON.stringify(candidate), {
      segments: source,
      standard: true,
      language: 'zh',
    });
    return parsed.rows.some((row) => row.kind === 'decision');
  }
  const exact = '“先做一轮北区试点。”“同意先做北区试点。”';
  assert.equal(hasDecision(exact), true);
  assert.equal(hasDecision(source.slice(1).map((s) => s.text)), true);
  assert.equal(hasDecision(exact, [2]), false);
  assert.equal(hasDecision(exact.replace('同意', '一致同意')), false);
  assert.equal(hasDecision(exact.replace('”“', '”未经确认“')), false);
});

test('等待条件与后续动作按同一原句的顺序核实，不能把相同的业务名当作前提', () => {
  const source = [
    '新仓库投用需要确认验收。',
    '新仓库投用，等安全检查通过之后，然后我们再安排首批货物入库。',
  ];
  const render = (line) => {
    const segments = source.map((text, i) => ({
      text: i ? line : text,
      id: 't' + i,
      start_ms: i * 1000,
    }));
    const draft = readDocument(
      JSON.stringify({
        overview: [{ text: '新仓库投用待安全检查通过后，再安排首批货物入库。', sources: [1, 2] }],
      }),
      { segments, language: 'zh', standard: true },
    );
    return materialize(draft, segments, { language: 'zh' }).document.causal_relations;
  };
  assert.deepEqual(
    render(source[1]).map((r) => [r.outcome, r.reason, r.source_ids]),
    [['新仓库投用', '前提 · 安全检查通过', ['t1']]],
  );
  assert.equal(render('新仓库投用待安全检查通过后，再安排首批货物入库。').length, 1);
  assert.deepEqual(render(source[1].replace('新仓库', '旧仓库')), []);
  assert.deepEqual(render(source[1].replace('入库', '出库')), []);
  assert.deepEqual(render(source[1].replace('入库', '不入库')), []);
  assert.deepEqual(render(source[1].replace('通过', '未通过')), []);
  assert.deepEqual(render(source[1].replace('通过', '失败')), []);
  assert.deepEqual(render('新仓库投用，等安排首批货物入库后，再确认安全检查通过。'), []);
  assert.deepEqual(render('新仓库投用，等安全检查通过后，再安排其他工作。'), []);
});

test('口语中前置的类别和末尾动作必须共同说明同一事项', () => {
  const render = (text) => {
    const segments = [{ id: 's1', text, start_ms: 0 }];
    const raw = {
      overview: [{ text: '软件验收待新版本发布后，再由团队组织一轮验收。', sources: [1] }],
    };
    const draft = readDocument(JSON.stringify(raw), { segments, language: 'zh', standard: true });
    return materialize(draft, segments, { language: 'zh' }).document.causal_relations;
  };
  const line = '然后软件类的，等新版本发布后，然后我们再组织一轮验收。';
  assert.equal(render(line).length, 1);
  assert.deepEqual(render(line.replace('软件', '硬件')), []);
  // 明确否定已在事实层拒绝，本条是唯一候选，不能只清除原因后保留反向的正文。
  assert.throws(() => render(line.replace('组织', '不组织')), /No verified facts/);
  assert.deepEqual(render(line.replace('验收', '研讨')), []);
});

test('确认条件的标题、行动和前提都需原句证明，错误的行动不能借用同名议题', () => {
  const render = (source) => {
    const segments = [{ id: 's1', text: source, start_ms: 0 }];
    const doc = readDocument(
      JSON.stringify({
        topics: [
          {
            title: '新仓库投用',
            points: [
              {
                text: '确认安全检查通过后，再安排首批货物入库。',
                kind: 'discussion',
                sources: [1],
              },
            ],
          },
        ],
      }),
      { segments, language: 'zh', standard: true },
    );
    return materialize(doc, segments, { language: 'zh' }).document.causal_relations;
  };
  const quote = '新仓库投用，等安全检查通过后，再安排首批货物入库。';
  assert.equal(render(quote)[0].reason, '前提 · 安全检查通过');
  for (const bad of [
    quote.replace('新仓', '旧仓'),
    quote.replace('入库', '出库'),
    quote.replace('通过', '未通过'),
  ])
    assert.deepEqual(render(bad), []);
});

test('跨段摘要保留独立的数量来源，不凭数量推断错误的统计周期', () => {
  const source = ['投放测试会先用现有方案。', '好，那之前的三十万先跑一遍。'].map((text, i) => ({
    ...segments[i],
    text,
  }));
  const draft = readDocument(
    JSON.stringify({
      overview: [{ text: '先用现有方案开展三十万规模的投放测试。', sources: [1, 2] }],
    }),
    { segments: source, language: 'zh', standard: true },
  );
  assert.deepEqual(draft.rows[0].ids, [1, 2]);
  const { contradictedFact } = require('./summary-facts.cjs');
  assert.equal(contradictedFact('每天约三千单。', ['稳定时约三千单。']), true);
  assert.equal(contradictedFact('每天约三千单。', ['日均约三千单。']), false);
});

test('一条已编辑归因不能遮住同一段的其他结果和原因，重复读取不再增加分支', () => {
  const text = '设备故障导致生产延误。设备故障导致成本增加。运输受阻导致生产延误。';
  const source = [{ ...segments[0], text }];
  const data = materialize(
    readDocument(
      JSON.stringify({ facts: [{ kind: 'discussion', topic: '交付', text, sources: [1] }] }),
      { segments: source, language: 'zh', standard: true },
    ),
    source,
    { language: 'zh', timed: true },
  );
  const [first, ...others] = data.document.causal_relations;
  assert.equal(others.length, 2);
  data.document.causal_relations = [first];
  data.claims = data.claims.filter((c) => c.kind !== 'cause' || c.id === first.id);
  const cause = data.claims.find((c) => c.id === first.id);
  cause.edited = true;
  cause.text = first.reason = '设备出现故障';
  data.language = 'zh';
  restoreAttribution(data, source, 'zh');
  const saved = structuredClone(data);
  restoreAttribution(data, source, 'zh');
  assert.deepEqual(data, saved);
  assert.deepEqual(data.document.causal_relations, [first, ...others]);
  assert.equal(data.claims.filter((c) => c.kind === 'cause').length, 3);
});

test('中间漏引的完整因果只在连续的同一发言内补查，归因回听指向实际原句', () => {
  const text = '物流可能因道路积水出现货物延迟到达。';
  const source = [
    '物流情况会影响货物。',
    '道路积水，所以货物可能延迟到达。',
    '明天再确认到达时间。',
  ].map((line, i) => ({ ...segments[i], text: line }));
  const draft = readDocument(
    JSON.stringify({ facts: [{ kind: 'discussion', topic: '物流', text, sources: [1, 3] }] }),
    { segments: source, language: 'zh', standard: true },
  );
  const renderWith = (changes) =>
    materialize(draft, [source[0], { ...source[1], ...changes }, source[2]], {
      timed: true,
      language: 'zh',
    });
  const data = renderWith({});
  assert.deepEqual(
    data.document.causal_relations.map((l) => [l.reason, l.outcome, l.source_ids]),
    [['可能 · 道路积水', '货物延迟到达', ['row2']]],
  );
  assert.deepEqual(data.document.facts[0].source_ids, ['row1', 'row3']);
  for (const changes of [
    { speaker: 'B' },
    { track: 'mic' },
    { speaker_name: 'Unknown speaker' },
    { end_ms: 3100 },
    { text: '假设道路积水导致货物延迟到达。' },
  ])
    assert.deepEqual(renderWith(changes).document.causal_relations, []);
});

test('有直接原话时也不能给假设、反向、不同主体及未证实的正文补入原因', () => {
  const source = [{ ...segments[0], text: '旧仓库断电导致物流停运。' }];
  for (const text of [
    '假设旧仓库断电导致物流停运。',
    '没有证据表明旧仓库断电导致物流停运。',
    '物流停运导致旧仓库断电。',
    '新仓库断电导致物流停运。',
    '新仓库断电导致物流暂停。',
    '物流停摆导致旧仓库断电。',
  ]) {
    const draft = readDocument(
      JSON.stringify({ facts: [{ kind: 'discussion', topic: '物流停运', text, sources: [1] }] }),
      { segments: source, language: 'zh', standard: true },
    );
    const data = materialize(draft, source, { timed: true, language: 'zh' });
    assert.deepEqual(data.document.causal_relations, [], text);
  }
});

test('跨发言的取舍依据不能包含否认或跨过长停顿', () => {
  const reason = '仓库搬迁成本太高',
    outcome = '仓库搬迁暂缓';
  const link = {
    ids: [1, 2],
    reason,
    outcome,
    original: { reason, outcome },
    certainty: 'explicit',
    reviewed: true,
  };
  for (const [prefix, start] of [
    ['没有证据表明', 3000],
    ['', 3600000],
  ]) {
    assert.deepEqual(
      collectRelations(
        [
          { ...segments[0], text: prefix + reason + '。' },
          { ...segments[1], text: outcome + '。', start_ms: start, end_ms: start + 2000 },
        ],
        [link],
      ),
      [],
    );
  }
});

test('首次生成在途移动工作区或撤回词条时，不再发出下一次请求、不保存到另一工作区', async (t) => {
  for (const mode of ['move', 'remove']) {
    await t.test(mode, async (t) => {
      const { store, mid, run, prompts } = mockMeeting(t, (prompt, n) => {
        assert.equal(n, 1);
        assert.match(prompt, /专用解释/);
        if (mode === 'move') store.assignMeetingToWorkspace(mid, b.id);
        else store.run('DELETE FROM glossary_entries WHERE scope=?', a.id);
        return { facts: [facts[0], { kind: 'figure', text: '本周预算5000元。', sources: [7] }] };
      });
      const a = store.createWorkspace({ name: '甲' }),
        b = store.createWorkspace({ name: '乙' });
      store.assignMeetingToWorkspace(mid, a.id);
      store.run("INSERT INTO glossary_entries VALUES(?,'测试设备','专用解释')", a.id);
      const result = await run();
      assert.deepEqual(result, { cancelled: true });
      assert.equal(prompts.length, 1);
      assert.equal(store.getMeeting(mid, true).summary?.data?.markdown, undefined);
    });
  }
});
