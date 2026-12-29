const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { Store } = require('./store.cjs');
const { TaskRegistry } = require('./tasks.cjs');
const { createLLMHandlers } = require('./worker-llm.cjs');

function setup(t, texts) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'brevia-polish-'));
  const store = new Store(dir);
  t.after(() => {
    store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const mid = store.createMeeting({
    title: 'Meeting',
    language: 'zh',
    refined_model_id: 'test',
  }).id;
  store.setStatus(mid, 'ready');
  texts.forEach((text, i) =>
    store.saveSegment({
      meeting_id: mid,
      segment_id: String(i),
      start_ms: i * 1000,
      end_ms: i * 1000 + 999,
      text,
    }),
  );
  const events = [];
  const worker = {
    store,
    tasks: new TaskRegistry(),
    emit: (type, value) => events.push([type, value]),
  };
  const handler = createLLMHandlers(worker)['transcript.polish'];
  const run = (p = {}) =>
    handler({
      meeting_id: mid,
      workspace_id: '',
      provider: 'built-in',
      model: 'fixture',
      instructions: '保留英文',
      consent: true,
      glossary: 'both',
      ...p,
    });
  return { worker, run, store, mid, events, dir };
}
const input = (prompt) => JSON.parse(prompt.split('\n').at(-1));
const echo = async (options, prompt) => JSON.stringify(input(prompt));

test('润色只发送选定范围内命中的词条，按段保存，不覆盖原文、时间和人工修改', async (t) => {
  const { store, mid, worker, run } = setup(t, ['采用爱思啊', '第二句']);
  store.run(
    "INSERT OR REPLACE INTO glossary_entries VALUES('','ASR','语音识别'),('public','ASR','本组定义'),('public','RAG','检索'),('other','ASR','其他工作区')",
  );
  store.run("INSERT INTO glossary_aliases VALUES('public','爱思啊','ASR'),('','爱思啊','ASR')");
  const original = store.getMeeting(mid, true).segments;
  for (const [glossary, meaning] of [
    ['global', '语音识别'],
    ['workspace', '本组定义'],
    ['both', '本组定义'],
    ['none', ''],
  ]) {
    worker.llmComplete = async (options, prompt) => {
      assert.match(prompt, /保留英文/);
      assert.doesNotMatch(prompt, /其他工作区|检索/);
      assert.equal(prompt.includes('本组定义'), meaning === '本组定义');
      assert.equal(prompt.includes('语音识别'), meaning === '语音识别');
      return '{"S1":"第二句。","S0":"采用 ASR。"}';
    };
    assert.deepEqual(await run({ glossary }), { count: 2 });
    const result = store.getMeeting(mid, true);
    assert.deepEqual(result.segments, original);
    assert.deepEqual(result.polish, [
      { id: '0', text: '采用 ASR。' },
      { id: '1', text: '第二句。' },
    ]);
  }
  store.saveSegmentTexts(mid, [{ segment_id: '1', text: '手动校对' }]);
  assert.equal(store.getMeeting(mid, true).polish.length, 1);
  worker.llmComplete = echo;
  await run();
  assert.equal(store.getMeeting(mid, true).polish[1].text, '手动校对');
});

test('长段和长会议分批，超限缩小重试，进度按原段计数', async (t) => {
  const texts = ['段落内容。 '.repeat(800).trim(), ...Array(65).fill('会议第二部分')];
  const { store, mid, run, worker, events } = setup(t, texts);
  let requests = 0;
  worker.llmComplete = async (options, prompt) => {
    if (++requests === 1) throw new Error('maximum context length exceeded');
    assert.ok(prompt.length < 4000);
    return echo(options, prompt);
  };
  await run();
  assert.ok(requests > 5);
  assert.deepEqual(
    store.getMeeting(mid, true).polish.map((row) => row.text),
    texts,
  );
  assert.deepEqual(events.at(-1), [
    'polish.progress',
    { meeting_id: mid, total: texts.length, completed: texts.length },
  ]);
});

test('未同意或范围变化时不调用模型，取消、漏段或校对冲突不会写入半份整理稿', async (t) => {
  const { store, mid, run, worker } = setup(t, ['第一句', '第二句']);
  let calls = 0;
  worker.llmComplete = async (...args) => {
    calls++;
    return echo(...args);
  };
  await assert.rejects(run({ consent: false }));
  await assert.rejects(run({ workspace_id: 'another' }));
  assert.equal(calls, 0);
  await run();
  const previous = store.getMeeting(mid, true).polish;
  worker.llmComplete = async () => '{"unknown":"错误"}';
  await assert.rejects(run());
  assert.deepEqual(store.getMeeting(mid, true).polish, previous);
  worker.llmComplete = async () => {
    worker.tasks.cancel('transcript.polish', mid);
    return '{"S0":"错","S1":"错"}';
  };
  await assert.rejects(run(), /cancelled/);
  assert.deepEqual(store.getMeeting(mid, true).polish, previous);
  worker.llmComplete = async () => {
    store.saveSegmentTexts(mid, [{ segment_id: '0', text: '改动' }]);
    return '{"S0":"错","S1":"错"}';
  };
  await assert.rejects(run(), /conflict/);
  assert.deepEqual(store.getMeeting(mid, true).polish, [previous[1]]);
});

test('实时只处理本场的已提交字幕，跳过人工稿，迟到的结果不能覆盖会后稿', async (t) => {
  const { store, mid, run, worker } = setup(t, ['第一句', '第二句']);
  store.saveSegmentTexts(mid, [{ segment_id: '1', text: '改动' }]);
  const live = { live_ids: ['0', '1', 'missing'] };
  await assert.rejects(run(live));
  worker.active = mid;
  await assert.rejects(run());
  worker.llmComplete = async (options, prompt) => {
    assert.deepEqual(input(prompt), { S0: '第一句' });
    return '{"S0":"第一句。"}';
  };
  assert.deepEqual(await run(live), { rows: [{ id: '0', source: '第一句', text: '第一句。' }] });
  worker.llmComplete = async () => {
    worker.active = null;
    return '{"S0":"过期"}';
  };
  await assert.rejects(run(live));
  assert.deepEqual(store.getMeeting(mid, true).polish, [{ id: '0', text: '第一句。' }]);
});

test('实时批次中有人修改一段时仍提交其他段，重新精修后不会把旧结果贴到新段', async (t) => {
  const { worker, mid, run, store } = setup(t, ['保留', '已修改']);
  worker.active = mid;
  worker.llmComplete = async (options, prompt) => {
    store.saveSegmentTexts(mid, [{ segment_id: '1', text: '人工稿' }]);
    return echo(options, prompt);
  };
  await run({ live_ids: ['0', '1'] });
  assert.deepEqual(store.getMeeting(mid, true).polish, [{ id: '0', text: '保留' }]);
  worker.active = null;
  store.replaceSegments(mid, [{ segment_id: '0', start_ms: 0, end_ms: 999, text: '保留' }]);
  assert.equal(store.getMeeting(mid, true).polish, undefined);
  worker.llmComplete = echo;
  await run();
  assert.deepEqual(store.getMeeting(mid, true).polish, [{ id: '0', text: '保留' }]);
});

test('解析错误不会把逐字稿片段写入异常', async (t) => {
  const { worker, run } = setup(t, ['会议内容']);
  worker.llmComplete = async () => 'private-meeting-information';
  await assert.rejects(
    run(),
    (error) => error instanceof SyntaxError && !error.message.includes('private'),
  );
});

test('内置模型走本地推理队列，清除思考内容并解析代码块', async (t) => {
  const { worker, run, store, mid, dir } = setup(t, ['今天开会']);
  fs.writeFileSync(path.join(dir, 'model.gguf'), 'fixture');
  worker.models = { isReady: (id) => id === 'fixture', path: () => dir };
  const commands = [];
  worker.engineFactory = (kind, channel) => ({
    async request(command, payload) {
      assert.equal(kind, 'llama');
      assert.equal(channel, 'assistant');
      commands.push(command);
      if (command === 'llama.load') return {};
      assert.equal(payload.enable_thinking, false);
      assert.equal(payload.require_complete, true);
      assert.equal(payload.context_size, 8192);
      assert.match(payload.prompt, /今天开会/);
      return { text: '<think>...</think>\n```json\n{"S0":"今天开会。"}\n```' };
    },
  });
  await run();
  assert.deepEqual(commands, ['llama.load', 'llama.generate']);
  assert.equal(store.getMeeting(mid, true).polish[0].text, '今天开会。');
});
