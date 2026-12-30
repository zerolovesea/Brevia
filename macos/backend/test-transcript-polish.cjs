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
  assert.ok(Number.isFinite(Date.parse(store.transcriptHistory(mid).dates.polished)));
});

test('transcript history keeps each refinement and its own edits separate from the current text', (t) => {
  const { store, mid } = setup(t, ['原始']);
  for (const revision of [0, 1, 2]) {
    const [version, n] = store.nextRefinementVersion(mid);
    assert.equal(n, revision);
    store.replaceSegments(
      mid,
      [
        {
          segment_id: '0',
          start_ms: revision * 1000,
          end_ms: revision * 1000 + 999,
          text: '精修' + revision,
        },
      ],
      version,
      n,
    );
    store.saveSegmentTexts(mid, [{ segment_id: '0', text: '校对' + revision }]);
  }
  const history = store.transcriptHistory(mid);
  assert.deepEqual(history.revisions, [2, 1, 0]);
  for (const revision of history.revisions)
    assert.ok(Number.isFinite(Date.parse(history.dates[revision])));
  for (const revision of [0, 1, 2]) {
    const rows = store.transcriptHistory(mid, revision);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].start_ms, revision * 1000);
    assert.equal(rows[0].text, '校对' + revision);
  }
  assert.deepEqual(store.transcriptHistory(mid, 99), []);
  assert.throws(() => store.deleteTranscriptVersion(mid, 2));
  assert.throws(() => store.deleteTranscriptVersion(mid, 3));
  assert.throws(() => store.deleteTranscriptVersion(mid, undefined));
  assert.equal(store.deleteTranscriptVersion(mid, 1), true);
  assert.deepEqual(store.transcriptHistory(mid).revisions, [2, 0]);
  assert.deepEqual(store.transcriptHistory(mid).dates, {
    0: history.dates[0],
    2: history.dates[2],
  });
  assert.deepEqual(store.transcriptHistory(mid, 1), []);
  assert.equal(store.transcriptHistory(mid, 0)[0].text, '校对0');
  assert.throws(() => store.deleteTranscriptVersion(mid, 1));
  assert.deepEqual(store.nextRefinementVersion(mid), ['postprocess-3', 3]);
  assert.equal(store.getMeeting(mid, true).segments[0].text, '校对2');
  assert.equal(store.getMeeting(mid, true).original_segments[0].text, '原始');
  store.softDelete(mid);
  assert.throws(() => store.transcriptHistory(mid, 0), /Meeting not found/);
});

test('deleting an old revision keeps inherited corrections, translations and the live source', (t) => {
  const { store, mid } = setup(t, ['原始']);
  const base = [{ segment_id: '0', start_ms: 0, end_ms: 999, text: '精修' }];
  store.replaceSegments(mid, base);
  store.saveSegmentTexts(mid, [{ segment_id: '0', text: '校对' }]);
  store.run(
    "UPDATE segments SET translation='translation' WHERE meeting_id=? AND version='user'",
    mid,
  );
  store.replaceSegments(mid, base, ...store.nextRefinementVersion(mid));
  const current = store.currentSegments(mid);
  assert.equal(current[0].text, '校对');
  store.setStatus(mid, 'refining');
  assert.throws(() => store.deleteTranscriptVersion(mid, 0));
  store.setStatus(mid, 'refined');
  store.deleteTranscriptVersion(mid, 0);
  assert.deepEqual(store.currentSegments(mid), current);
  assert.deepEqual(store.transcriptHistory(mid).revisions, [1]);
  assert.equal(store.getMeeting(mid, true).original_segments[0].text, '原始');
  store.softDelete(mid);
  assert.throws(() => store.deleteTranscriptVersion(mid, 0), /Meeting not found/);
});

test('editing a correction inherited by another refinement preserves the earlier text', (t) => {
  const { store, mid } = setup(t, ['原始']);
  const base = [{ segment_id: '0', start_ms: 0, end_ms: 999, text: '精修' }];
  store.replaceSegments(mid, base);
  store.saveSegmentTexts(mid, [{ segment_id: '0', text: '首次校对' }]);
  store.replaceSegments(mid, base, ...store.nextRefinementVersion(mid));
  assert.equal(store.currentSegments(mid)[0].text, '首次校对');
  store.saveSegmentTexts(mid, [{ segment_id: '0', text: '再次校对' }]);
  assert.equal(store.transcriptHistory(mid, 0)[0].text, '首次校对');
  assert.equal(store.transcriptHistory(mid, 1)[0].text, '再次校对');
});

test('跨轮继承的校对保留在中间稿，换人和删除旧版不串改其他版本', (t) => {
  const { store, mid } = setup(t, ['原始']);
  const refine = (speaker) =>
    store.replaceSegments(
      mid,
      [{ segment_id: '0', start_ms: 0, end_ms: 999, text: '精修', speaker }],
      ...store.nextRefinementVersion(mid),
    );
  refine('A');
  store.saveSegmentTexts(mid, [{ segment_id: '0', text: '首次校对' }]);
  refine('A');
  refine('A');
  store.setSegmentSpeaker(mid, '0', 'B');
  assert.equal(store.currentSegments(mid)[0].text, '首次校对');
  assert.equal(store.currentSegments(mid)[0].speaker, 'B');
  assert.equal(store.transcriptHistory(mid, 0)[0].speaker, 'A');
  store.deleteTranscriptVersion(mid, 0);
  assert.equal(store.transcriptHistory(mid, 1)[0].text, '首次校对');
  assert.equal(store.transcriptHistory(mid, 1)[0].speaker, 'A');
  refine('C');
  store.setSegmentSpeaker(mid, '0', 'B');
  assert.equal(store.currentSegments(mid)[0].text, '精修');
  assert.equal(store.transcriptHistory(mid, 2)[0].text, '首次校对');
  store.setStatus(mid, 'refining');
  assert.throws(() => store.setSegmentSpeaker(mid, '0', 'A'), {
    code: 'error.transcript_conflict',
  });
});

const reference = (prompt) => JSON.parse(prompt.split('\n').at(-2));

test('实时沿用同一场已润色前文，严格区分说话人、过期段、手动改动和当前输入', async (t) => {
  const { store, worker, mid, run } = setup(t, [
    '启用前内容',
    '开源模型',
    '价格待定',
    '下周再聊',
    '尚未发言',
  ]);
  store.run("UPDATE segments SET speaker='speaker-secret' WHERE meeting_id=? AND id='3'", mid);
  store.run("UPDATE meetings SET notes='私人笔记' WHERE id=?", mid);
  store.run('INSERT INTO meeting_contexts VALUES (?,?)', mid, '会前项目代号');
  assert.equal(store.getMeeting(mid, true).has_meeting_context, true);
  worker.active = mid;
  worker.llmComplete = async (options, prompt) => {
    assert.doesNotMatch(prompt, /私人笔记|启用前内容|会前项目代号|尚未发言/);
    return JSON.stringify({ S0: '开源模型。', S1: '价格待定。' });
  };
  await run({ live_ids: ['2', '1'] });
  store.saveSegmentTexts(mid, [{ segment_id: '2', text: '人工校对' }]);
  const live = {
    live_ids: ['3'],
    live_context_ids: ['0', '1', '2', '3', '4'],
    use_meeting_context: true,
  };
  worker.llmComplete = async (options, prompt) => {
    assert.deepEqual(input(prompt), { S0: '下周再聊' });
    const { context } = reference(prompt);
    assert.deepEqual(context.previous, [['P1', '开源模型。']]);
    assert.equal(context.speakers.S0, 'P0');
    assert.equal(context.background, '会前项目代号');
    assert.doesNotMatch(prompt, /启用前内容|价格待定|人工校对|私人笔记|尚未发言|speaker-secret/);
    return echo(options, prompt);
  };
  await run(live);
  store.run(
    'UPDATE segments SET start_ms=180000,end_ms=181000 WHERE id=? AND meeting_id=?',
    '3',
    mid,
  );
  worker.llmComplete = async (options, prompt) => {
    assert.deepEqual(reference(prompt).context.previous, []);
    assert.doesNotMatch(prompt, /会前项目代号/);
    return echo(options, prompt);
  };
  await run({ ...live, use_meeting_context: false });
});

test('会后跨批保留术语和双向语境，模型只能提交当前批次的段落', async (t) => {
  const texts = ['使用 PostgreSQL', ...Array.from({ length: 26 }, (_, i) => '第' + i + '段内容')];
  const { worker, run, store } = setup(t, texts);
  store.run("INSERT INTO glossary_entries VALUES ('','PostgreSQL','关系数据库')");
  let calls = 0;
  worker.llmComplete = async (options, prompt) => {
    const { context } = reference(prompt);
    if (calls++ === 0) {
      assert.deepEqual(
        context.following.map((x) => x[1]),
        texts.slice(24, 26),
      );
      assert.equal(Object.keys(input(prompt)).length, 24);
    } else {
      assert.deepEqual(
        context.previous.map((x) => x[1]),
        texts.slice(8, 24),
      );
      assert.deepEqual(context.recent_terms, ['PostgreSQL']);
      assert.equal(input(prompt).S0, texts[24]);
    }
    return echo(options, prompt);
  };
  await run();
  assert.equal(calls, 2);
});

test('本机检索术语时区分规范拼写、确认别名和近音候选，歧义、忽略和短词不猜', async (t) => {
  const { worker, run, store, mid } = setup(t, [
    '迪普西克做声问识别，A S R 和 deep seek，postgreql。',
    '时事录音，单词 cat、cake、API_KEY、CAPITAL。',
  ]);
  for (const name of [
    '声纹识别',
    'DeepSeek',
    'ASR',
    'PostgreSQL',
    '实时录音',
    '实事录音',
    'CAR',
    'CAKEZ',
    'API',
    '不相关',
  ])
    store.run("INSERT OR REPLACE INTO glossary_entries VALUES ('',?,?)", name, '说明');
  store.run("INSERT INTO glossary_entries VALUES ('other','postgreql','其他工作区')");
  let entries;
  worker.llmComplete = async (options, prompt) => {
    entries = reference(prompt).glossary;
    return echo(options, prompt);
  };
  await run();
  assert.deepEqual(
    entries.map((e) => [e[0], e[1], e[3]]).sort(),
    [
      ['声问识别', '声纹识别', '?'],
      ['迪普西克', 'DeepSeek', '?'],
      ['A S R', 'ASR', undefined],
      ['deep seek', 'DeepSeek', undefined],
      ['postgreql', 'PostgreSQL', '?'],
    ].sort(),
  );
  store.run(
    "INSERT INTO glossary_mentions(meeting_id,original,dismissed) VALUES(?, '迪普西克',1)",
    mid,
  );
  store.run("INSERT INTO glossary_aliases VALUES ('public','声问识别','ASR')");
  await run();
  assert.deepEqual(entries[0], ['声问识别', 'ASR', '说明']);
  assert.ok(!entries.some((e) => e[0] === '迪普西克'));
  for (const glossary of ['none', 'workspace']) {
    await run({ glossary });
    assert.deepEqual(entries, []);
  }
});

test('危险改写按段回退，正确的标点和专名修正可以同时保存', async (t) => {
  const examples = [
    ['下周一不发布', '下周一发布。'],
    ['2026年3月1日', '2026年3月2日。'],
    ['预算为 8 万元', '预算为 8 元。'],
    ['增长 1.5%', '增长 15%。'],
    ['可能延后', '确定延后。'],
    ['时间从 10:30 改到 11:30', '时间从 11:30 改到 10:30。'],
    ['No change to $120.', 'Change to $120.'],
    ['We might launch Friday', 'We launch Friday.'],
    ['المبلغ ٣٥٠', 'المبلغ ٤٥٠'],
    ['予算は決まっていない', '予算は決まっている。'],
    ['아직 확정하지 않았습니다', '확정했습니다.'],
    ['Wir liefern nicht', 'Wir liefern.'],
    ['Nous ne signons pas', 'Nous signons.'],
    ['Нет решения', 'Есть решение.'],
    ['No se aprobó', 'Se aprobó.'],
    ['讨论下个版本', 'Discuss the next release.'],
  ];
  const { worker, run, store, mid } = setup(t, [...examples.map((e) => e[0]), '今天见']);
  worker.llmComplete = async (options, prompt) =>
    JSON.stringify(
      Object.fromEntries(
        Object.keys(input(prompt)).map((id, i) => [id, examples[i]?.[1] || '今天见。']),
      ),
    );
  await run();
  assert.deepEqual(
    store.getMeeting(mid, true).polish.map((s) => s.text),
    [...examples.map((e) => e[0]), '今天见。'],
  );
});

test('多语言润色保持原语种，纪要可独立指定九种输出语言', async (t) => {
  const { summaryPrompt } = require('./prompts.cjs');
  const { worker, run, store, mid } = setup(t, ['初始']);
  for (const [code, language, text, end] of [
    ['zh', 'Chinese', '今天讨论 ASR', '。'],
    ['en', 'English', 'Test our ASR', '.'],
    ['es', 'Spanish', 'Nos vemos mañana', '.'],
    ['ja', 'Japanese', '明日会いましょう', '。'],
    ['ko', 'Korean', '내일 봐요', '.'],
    ['fr', 'French', 'À demain', '.'],
    ['de', 'German', 'Bis morgen', '.'],
    ['ru', 'Russian', 'До завтра', '.'],
    ['ar', 'Arabic', 'نلتقي غدًا', '.'],
  ]) {
    store.run('UPDATE meetings SET language=? WHERE id=?', code, mid);
    store.run('UPDATE segments SET text=? WHERE meeting_id=?', text, mid);
    worker.llmComplete = async (options, prompt) => {
      assert.equal(reference(prompt).context.language, code);
      assert.equal(input(prompt).S0, text);
      assert.match(prompt, /不翻译|Never translate/);
      return JSON.stringify({ S0: text + end });
    };
    await run();
    assert.equal(store.getMeeting(mid, true).polish[0].text, text + end);
    assert.ok(
      summaryPrompt('general', null, code).instructions.includes('Write in ' + language + '.'),
    );
  }
});

test('保留金额、日期和否定位置，拒绝回显背景，允许正常添加标点', () => {
  const { checkedText } = require('./polish-check.cjs');
  for (const [source, unsafe] of [
    ['15% 未通过，85% 通过', '15% 通过，85% 未通过'],
    ['不允许上线，允许回滚', '允许上线，不允许回滚'],
    ['不发布测试版，发布正式版', '发布测试版不发布正式版'],
    ['约300万台', '约300万份'],
    ['下周五提交', '下周六提交'],
    ['如果预算足够就上线', '预算足够就上线'],
    ['张三负责上线，李四负责审核', '李四负责上线，张三负责审核'],
    ['Jill owns notes, Sam owns design', 'Sam owns notes, Jill owns design'],
    ['项目上线', '项目上线합니다'],
    ['Meet on June 4', 'Meet on July 4'],
    ['Next quarter: $35m', 'Next quarter: $35k'],
    ['预算人民币一百万', '预算人民币一千万。'],
    ['成本是１２万元', '成本是１２亿元'],
    ['明天再确认', '今天再确认。'],
    ['Les coûts sont de 3,5 €', 'Les coûts sont de 3,5 $.'],
    ['明天我们有个产品评审会议', '明天我们有个产品评审会议。项目代号是晨星，具体价格另行确认。'],
  ])
    assert.equal(checkedText(source, unsafe, [], ['项目代号是晨星，具体价格另行确认。']), source);
  for (const text of ['预算人民币一百万', '发给张三', '我们做声纹识别', '预算约 12 万元']) {
    assert.equal(checkedText(text, text + '。'), text + '。');
  }
  assert.equal(
    checkedText('好，看看迪普西克', '好，看看 DeepSeek。', [['迪普西克', 'DeepSeek']]),
    '好，看看 DeepSeek。',
  );
  assert.equal(checkedText('提交H五页面', '提交H5页面。', [['H五', 'H5']]), '提交H5页面。');
  assert.equal(checkedText('报价5万', '报价7万', [['5万', '7万']]), '报价5万');
  assert.equal(checkedText('项目上线', '项目上线합니다', [['无关', '합니다']]), '项目上线');
});

test('长段重组后再验证小数，拒绝由拆分产生的数量级变化', async (t) => {
  const text = 'x'.repeat(1200) + '100.55' + 'y'.repeat(1202);
  const { worker, run, store, mid } = setup(t, [text]);
  let requests = 0;
  worker.llmComplete = async (options, prompt) => {
    requests++;
    return JSON.stringify({ S0: input(prompt).S0.replace(/\.$/, '') });
  };
  await run();
  assert.ok(requests > 1);
  assert.equal(store.getMeeting(mid, true).polish[0].text, text);
});

test('同一录音内复用索引，新增忽略项和更新术语立即生效，不跨句猜缩写', () => {
  const { createTermMatcher } = require('./polish-terms.cjs');
  const session = {};
  const terms = ['AI', 'RAG', '声纹识别'].map((name) => ({
    original: name,
    name,
    meaning: '初始',
  }));
  const vocabulary = { terms, ignored: new Set() };
  const match = createTermMatcher(vocabulary, 'zh', session);
  assert.equal(createTermMatcher(structuredClone(vocabulary), 'zh', session), match);
  const sample = [
    { text: 'A. I cleaned with a rag.' },
    { text: '声問識別です。' },
    { text: '声问识别' },
  ];
  assert.deepEqual(
    match(sample)
      .map((t) => [t[0], t[3]])
      .sort(),
    [
      ['rag', '?'],
      ['声问识别', '?'],
    ].sort(),
  );
  const updated = structuredClone(vocabulary);
  updated.terms[2].meaning = '新定义';
  assert.equal(createTermMatcher(updated, 'zh', session)([{ text: '声问识别' }])[0][2], '新定义');
  const ignored = { terms: updated.terms, ignored: new Set(['声问识别']) };
  assert.deepEqual(createTermMatcher(ignored, 'zh', session)([{ text: '声问识别' }]), []);
  assert.deepEqual(createTermMatcher(vocabulary, 'ja', session)([{ text: '声问识别' }]), []);
});

test('前文只取最近八段，长背景和多字节文本计入输入预算', async (t) => {
  const { estimatedTokens } = require('./summary-facts.cjs');
  const { worker, run, store, mid } = setup(t, [
    ...Array.from({ length: 12 }, (_, i) => '第' + i + '次发言'),
    '开始测试',
  ]);
  store.run('INSERT INTO meeting_contexts VALUES (?,?)', mid, '会前情况'.repeat(480));
  worker.active = mid;
  worker.llmComplete = echo;
  await run({ live_ids: ['0', '1', '2', '3', '4', '5', '6', '7'] });
  await run({ live_ids: ['8', '9', '10', '11'] });
  worker.llmComplete = async (options, prompt) => {
    assert.ok(estimatedTokens(prompt) <= 5760);
    const { context } = reference(prompt);
    assert.deepEqual(
      context.previous.map((row) => row[1]),
      Array.from({ length: 8 }, (_, i) => '第' + (i + 4) + '次发言'),
    );
    assert.ok(context.background.length <= 512);
    return echo(options, prompt);
  };
  await run({
    instructions: 'あ'.repeat(1000),
    use_meeting_context: true,
    live_context_ids: ['4', '5', '6', '7', '8', '9', '10', '11'],
    live_ids: ['12'],
  });
});

test('旧原话排队时被修订，调用服务前停止发送，实时与会后使用同一检查', async (t) => {
  for (const live of [false, true]) {
    const { store, mid, worker, run } = setup(t, ['原有文字']);
    if (live) worker.active = mid;
    let sent = false;
    worker.llmComplete = async (_options, _prompt, { guard }) => {
      store.saveSegmentTexts(mid, [{ segment_id: '0', text: '用户修订' }]);
      guard();
      sent = true;
      return '{"S0":"旧正文。"}';
    };
    await assert.rejects(run(live ? { live_ids: ['0'] } : {}), /conflict/);
    assert.equal(sent, false);
    assert.equal(
      store.one('SELECT COUNT(*) n FROM transcript_polish WHERE meeting_id=?', mid).n,
      0,
    );
  }
});

test('普通 400 不猜测原因、不自动重试。再次生成从失败批恢复，保留相同前文且不写半稿', async (t) => {
  const { worker, run, store, mid, events } = setup(
    t,
    Array.from({ length: 49 }, (_, i) => '发言' + i),
  );
  const service = {
    provider: 'custom-openai',
    endpoint: 'https://example.invalid',
    model: 'DeepSeek-V4-Pro-0813',
  };
  worker.settings = { llm: { timeout_seconds: 5 } };
  const prompts = [];
  t.mock.method(globalThis, 'fetch', async (_, options) => {
    const prompt = JSON.parse(options.body).messages[0].content;
    prompts.push(prompt);
    if (prompts.length === 2) return new Response('private meeting contents', { status: 400 });
    const text = JSON.stringify(input(prompt));
    return Response.json({ choices: [{ message: { content: text }, finish_reason: 'stop' }] });
  });
  await assert.rejects(run(service), {
    code: 'error.polish.rejected',
    message: 'error.polish.rejected HTTP 400 model=DeepSeek-V4-Pro-0813 segments=25-48/49',
  });
  assert.equal(prompts.length, 2);
  assert.equal(store.getMeeting(mid, true).polish, undefined);
  events.length = 0;
  assert.deepEqual(await run(service), { count: 49 });
  assert.equal(events[0][1].completed, 24);
  assert.equal(prompts.length, 4);
  assert.equal(prompts[1], prompts[2]);
  assert.equal(store.getMeeting(mid, true).polish.length, 49);
  await run(service);
  assert.equal(prompts.length, 7);
});

test('重试前修改原稿、术语范围或服务设置会使缓存失效', async (t) => {
  const { worker, run, store, mid } = setup(
    t,
    Array.from({ length: 25 }, (_, i) => '发言' + i),
  );
  let calls = 0;
  worker.llmComplete = async (options, prompt) => {
    calls++;
    if (Object.keys(input(prompt)).length === 1)
      throw Object.assign(new Error('private'), { status: 503 });
    return echo(options, prompt);
  };
  for (const params of [
    {},
    { glossary: 'none' },
    { glossary: 'none', model: 'another' },
    { glossary: 'none', model: 'another', instructions: '保留口语' },
  ]) {
    const before = calls;
    await assert.rejects(run(params), { code: 'error.polish.transport' });
    assert.equal(calls, before + 2);
  }
  store.saveSegmentTexts(mid, [{ segment_id: '0', text: '第一句改动' }]);
  const seen = [];
  worker.llmComplete = async (options, prompt) => {
    seen.push(input(prompt).S0);
    return echo(options, prompt);
  };
  await run({ glossary: 'none', model: 'another', instructions: '保留口语' });
  assert.deepEqual(seen, ['第一句改动', '发言24']);
});

test('明确内容拒绝只保留被拒批的旧稿，无旧稿时显示原文，不将该批带入前文', async (t) => {
  const texts = Array.from({ length: 49 }, (_, i) => '发言' + i);
  const { worker, run, store, mid } = setup(t, texts);
  worker.settings = { llm: { timeout_seconds: 5 } };
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async (_, options) => {
    calls++;
    const prompt = JSON.parse(options.body).messages[0].content;
    const rows = input(prompt);
    if (rows.S0 === '发言24')
      return Response.json(
        { error: { code: 'content_filter', message: 'private response_format thinking' } },
        { status: 400 },
      );
    if (rows.S0 === '发言48') assert.deepEqual(reference(prompt).context.previous, []);
    const content = JSON.stringify(
      Object.fromEntries(Object.entries(rows).map(([k, v]) => [k, v + '。'])),
    );
    return Response.json({ choices: [{ message: { content }, finish_reason: 'stop' }] });
  });
  const service = {
    provider: 'custom-openai',
    endpoint: 'https://example.invalid',
    model: 'DeepSeek-V4-Pro',
  };
  for (const hasPrevious of [false, true]) {
    if (hasPrevious) {
      const complete = worker.llmComplete;
      worker.llmComplete = echo;
      await run();
      worker.llmComplete = complete;
    }
    calls = 0;
    assert.deepEqual(await run(service), { count: 25, skipped: 24 });
    assert.equal(calls, 3);
    const rows = store.getMeeting(mid, true).polish;
    assert.equal(rows.length, hasPrevious ? 49 : 25);
    assert.equal(rows.find((row) => row.id === '24')?.text, hasPrevious ? '发言24' : undefined);
    assert.equal(rows.at(-1).text, '发言48。');
    assert.deepEqual(
      store.currentSegments(mid).map((row) => row.text),
      texts,
    );
  }
});

test('内容拒绝覆盖所有段或一条长发言的部分片段时，不把空白或半句写回', async (t) => {
  const { worker, run, store, mid } = setup(t, ['今天开会。'.repeat(650)]);
  worker.llmComplete = echo;
  await run();
  const before = store.getMeeting(mid, true).polish;
  let calls = 0;
  worker.llmComplete = async (options, prompt) => {
    if (++calls === 1) return echo(options, prompt);
    throw Object.assign(new Error('private'), { modelFailure: 'filtered' });
  };
  await assert.rejects(run(), { code: 'error.polish.filtered' });
  assert.equal(calls, 2);
  assert.deepEqual(store.getMeeting(mid, true).polish, before);
});

test('实时整批被过滤时只跳过本批，保留先前已提交字幕', async (t) => {
  const { worker, run, mid, store } = setup(t, ['前文', '本批', '后文']);
  worker.active = mid;
  worker.llmComplete = echo;
  await run({ live_ids: ['0'] });
  worker.llmComplete = async () => {
    throw Object.assign(new Error('private'), { modelFailure: 'filtered' });
  };
  assert.deepEqual(await run({ live_ids: ['1'], live_context_ids: ['0'] }), {
    rows: [],
    skipped: 1,
  });
  worker.llmComplete = echo;
  await run({ live_ids: ['2'] });
  assert.deepEqual(store.getMeeting(mid, true).polish, [
    { id: '0', text: '前文' },
    { id: '2', text: '后文' },
  ]);
});
