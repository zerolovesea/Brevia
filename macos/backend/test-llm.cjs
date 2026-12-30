const assert = require('node:assert/strict');
const { test } = require('node:test');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { once } = require('node:events');
const { complete } = require('./llm-client.cjs');
const { extractSummaryParts, splitByBudget, estimatedTokens } = require('./summary-facts.cjs');
const { createLLMHandlers } = require('./worker-llm.cjs');
const { createAiNoteHandlers, parseSuggestions } = require('./worker-ai-note.cjs');
const { summaryPrompt } = require('./prompts.cjs');
const { TaskRegistry } = require('./tasks.cjs');

function completeMinutes(detail) {
  return [
    'Meeting Summary',
    'Key Conclusions',
    'Topic Discussion',
    'Confirmed Decisions',
    'Action Items',
    'Open Questions',
    'Key Figures',
  ]
    .map((heading, index) => '## ' + heading + '\n' + (index ? 'Not discussed.' : detail))
    .join('\n\n');
}

async function server(t, handler) {
  const app = http.createServer(async (request, response) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    handler(request, response, JSON.parse(Buffer.concat(chunks).toString() || '{}'));
  });
  app.listen(0, '127.0.0.1');
  await once(app, 'listening');
  t.after(() => {
    app.closeAllConnections();
    app.close();
  });
  return `http://127.0.0.1:${app.address().port}`;
}

test('在线优化只发送当前提示词和优化指令，不读取会议或其他偏好', async (t) => {
  const requests = [];
  const endpoint = await server(t, (req, res, body) => {
    requests.push({ url: req.url, key: req.headers.authorization, body });
    res.end('{"choices":[{"message":{"content":"Keep product names unchanged."}}]}');
  });
  const optimize = createLLMHandlers({
    tasks: new TaskRegistry(),
    settings: { llm: {} },
  })['prompts.optimize'];
  const request = {
    provider: 'custom-openai',
    model: 'test',
    api_key: 'fixture-key',
    endpoint: endpoint + '/gateway/v1',
    kind: 'translation',
    text: 'Retain product names',
    consent: true,
  };
  await assert.rejects(optimize({ ...request, consent: false }));
  assert.deepEqual(await optimize(request), { text: 'Keep product names unchanged.' });
  assert.equal(requests.length, 1);
  const [{ url, key, body }] = requests;
  assert.equal(url, '/gateway/v1/chat/completions');
  assert.equal(key, 'Bearer fixture-key');
  assert.deepEqual(Object.keys(body).sort(), [
    'max_tokens',
    'messages',
    'model',
    'stream',
    'temperature',
  ]);
  assert.equal(body.temperature, 0.2);
  assert.equal(body.messages.length, 1);
  assert.match(body.messages[0].content, /translation into the selected target language/);
  assert.ok(body.messages[0].content.endsWith(JSON.stringify(request.text)));
  await optimize({ ...request, model: 'DeepSeek-V4.1-Pro' });
  assert.deepEqual(requests[1].body.thinking, { type: 'disabled' });
});

test('云端补全保留 API 路径、认证、正文并仅在模型不存在时重试小写', async (t) => {
  const requests = [];
  const endpoint = await server(t, (req, res, body) => {
    requests.push({ url: req.url, key: req.headers.authorization, body });
    res.setHeader('Content-Type', 'application/json');
    if (requests.length === 1) {
      res.statusCode = 404;
      res.end('{"error":"model_not_found"}');
    } else res.end('{"choices":[{"message":{"content":"结果"}}]}');
  });
  assert.equal(
    await complete(
      { endpoint: endpoint + '/v1?key=value', model: 'GPT-4o', api_key: 'private-key' },
      'private transcript',
    ),
    '结果',
  );
  assert.equal(requests.length, 2);
  assert.equal(requests[0].url, '/v1/chat/completions?key=value');
  assert.equal(requests[0].key, 'Bearer private-key');
  assert.equal(requests[1].body.model, 'gpt-4o');
  assert.deepEqual(requests[1].body.messages, [{ role: 'user', content: 'private transcript' }]);
  assert.equal('tool_choice' in requests[1].body, false);
});

test('OpenCode Go 复用会议会话标识，连接测试也发送会话标识', async (t) => {
  const sessions = [];
  const endpoint = await server(t, (req, res) => {
    sessions.push(req.headers['x-opencode-session']);
    res.end('{"choices":[{"message":{"content":"OK"}}]}');
  });
  const options = { endpoint: endpoint + '/v1', model: 'glm-5.3-flash' };
  const go = { ...options, provider: 'opencode-go' };
  assert.equal(await complete({ ...go, meeting_id: 'meeting-1' }, 'part 1'), 'OK');
  await complete({ ...go, meeting_id: 'meeting-1' }, 'part 2');
  await complete(go, 'Reply only OK.');
  await complete(options, 'other provider');
  assert.deepEqual(sessions.slice(0, 2), ['meeting-1', 'meeting-1']);
  assert.match(sessions[2], /^[\da-f-]{36}$/);
  assert.equal(sessions[3], undefined);
});

test('云端重定向不能把会议或密钥发送到另一来源', async (t) => {
  let leaked = false;
  const destination = await server(t, (_req, res) => {
    leaked = true;
    res.end('{}');
  });
  const endpoint = await server(t, (_req, res) => {
    res.writeHead(307, { Location: destination });
    res.end();
  });
  await assert.rejects(
    complete({ endpoint, model: 'test', api_key: 'secret' }, 'private transcript'),
    /Cross-origin/,
  );
  assert.equal(leaked, false);
});

test('云端 Anthropic 内容块与工具调用错误保持兼容', async (t) => {
  let count = 0;
  const endpoint = await server(t, (req, res, body) => {
    assert.equal(req.url, '/v1/messages');
    assert.equal(req.headers['x-api-key'], 'secret');
    assert.equal(body.max_tokens, 2048);
    res.end(
      JSON.stringify({
        content:
          ++count === 1
            ? [{ type: 'text', text: '回答' }]
            : [{ type: 'tool_use', name: 'external_tool' }],
      }),
    );
  });
  const options = { endpoint, format: 'anthropic', model: 'claude', api_key: 'secret' };
  assert.equal(await complete(options, 'question'), '回答');
  await assert.rejects(complete(options, 'question'), /LLM returned a tool call instead of text/);
});

test('本地请求同一引擎的加载/生成不交错，翻译使用模型聊天模板', async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'brevia-llm-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  fs.writeFileSync(path.join(directory, 'model.gguf'), 'fixture');
  const requests = [],
    events = [];
  let loaded;
  const worker = {
    active: null,
    settings: { llm: { timeout_seconds: 10 } },
    tasks: new TaskRegistry(),
    models: { isReady: () => true, path: () => directory, catalog: new Map() },
    engineFactory: () => ({
      request: async (type, payload) => {
        requests.push([type, payload]);
        await new Promise((resolve) => setImmediate(resolve));
        if (type === 'llama.load') loaded = payload.path;
        return { text: loaded ? 'Hello.' : 'missing' };
      },
    }),
    emit: (type, payload) => events.push([type, payload]),
    store: {
      translationContext: () => [
        { id: 'meeting' },
        { id: 'segment', text: '你好', version: 'refined', revision: 3 },
      ],
      saveTranslation: (_mid, _sid, text, expected) => {
        assert.equal(text, 'Hello.');
        assert.deepEqual(expected.expected_version, ['refined', 3]);
        return false;
      },
    },
  };
  const handlers = createLLMHandlers(worker);
  await Promise.all([
    worker.llmComplete({ provider: 'built-in', model: 'first' }, 'one'),
    worker.llmComplete({ provider: 'built-in', model: 'second' }, 'two'),
  ]);
  assert.deepEqual(
    requests.map(([type]) => type),
    ['llama.load', 'llama.generate', 'llama.load', 'llama.generate'],
  );
  assert.equal(requests[1][1].emit_partials, false);
  const result = await handlers['translation.generate']({
    meeting_id: 'meeting',
    segment_id: 'segment',
    target_language: 'en',
    consent: true,
  });
  assert.deepEqual(result, { cancelled: true });
  assert.equal(requests.at(-1)[1].chat, true);
  assert.equal(
    events.some(([type]) => type === 'translation.ready'),
    false,
  );
});

test('长段落分块保留来源且小预算不会死循环', () => {
  const source = 'S1 [00:00] ' + '内容'.repeat(100);
  const chunks = splitByBudget(source, 128);
  assert.ok(
    chunks.every((chunk) => estimatedTokens(chunk) <= 128 && chunk.startsWith('S1 [00:00] ')),
  );
  assert.equal(chunks.map((chunk) => chunk.slice(11)).join(''), '内容'.repeat(100));
  const fact = '原话'.repeat(100) + ' [[cause:S1,S3]]';
  const fragments = splitByBudget(fact, 128, true);
  assert.ok(
    fragments.length > 1 &&
      fragments.every(
        (piece) => estimatedTokens(piece) <= 128 && piece.endsWith(' [[cause:S1,S3]]'),
      ),
  );
  assert.equal(fragments.map((piece) => piece.split(' [[')[0]).join(''), fact.split(' [[')[0]);
  assert.throws(() => splitByBudget(source, 4));
  assert.throws(() => splitByBudget(source, 0));
});

test('截断后拆开同一段短发言的完整句子并保留原段号、时间和说话人', async () => {
  const prefix = 'S9 [01:23] 小王: ';
  const first = '今天确认交付甲方案。';
  const last = '客户要求星期五之前验收。';
  const original = prefix + first + last;
  const seen = [];
  const read = (part, preceding, originalRequest) => {
    seen.push([part, preceding, originalRequest]);
    if (part === original) throw new Error('output limit');
    return [part];
  };
  const options = { limit: (error) => error.message === 'output limit', wait() {} };
  assert.deepEqual(await extractSummaryParts(original, read, options), [
    prefix + first,
    prefix + last,
  ]);
  assert.deepEqual(seen, [
    [original, '', true],
    [prefix + first, '', false],
    [prefix + last, prefix + first, false],
  ]);
  let requests = 0;
  assert.deepEqual(
    await extractSummaryParts(
      original,
      (part) => {
        requests++;
        return [part];
      },
      options,
    ),
    [original],
  );
  assert.equal(requests, 1);
  requests = 0;
  await assert.rejects(
    extractSummaryParts(
      Array(256)
        .fill(prefix + first)
        .join('\n'),
      () => {
        requests++;
        throw new Error('output limit');
      },
      options,
    ),
    /output limit/,
  );
  assert.equal(requests, 8);
});

test(
  'queued local cancellation returns promptly without interrupting or overtaking the active request',
  { timeout: 2000 },
  async (t) => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'brevia-llm-cancel-'));
    t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
    fs.writeFileSync(path.join(directory, 'model.gguf'), 'fixture');
    let release, entered;
    const gate = new Promise((resolve) => {
      release = resolve;
    });
    const started = new Promise((resolve) => {
      entered = resolve;
    });
    t.after(() => release());
    const requests = [];
    const worker = {
      models: { isReady: () => true, path: () => directory },
      engineFactory: () => ({
        request: async (type, payload) => {
          if (type === 'llama.load') return {};
          requests.push(payload.prompt);
          if (payload.prompt === 'first') {
            entered();
            await gate;
          }
          return { text: payload.prompt };
        },
      }),
    };
    createLLMHandlers(worker);
    const options = { provider: 'built-in', model: 'local' };
    const first = worker.llmComplete(options, 'first');
    await started;
    const controller = new AbortController();
    const cancelled = worker.llmComplete(options, 'cancelled', { signal: controller.signal });
    controller.abort(new Error('cancelled while queued'));
    await assert.rejects(cancelled, /cancelled while queued/);
    const third = worker.llmComplete(options, 'third');
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(requests, ['first']);
    release();
    assert.deepEqual(await Promise.all([first, third]), ['first', 'third']);
    assert.deepEqual(requests, ['first', 'third']);
  },
);

test('AI 建议按数组逐项解析，保留短句、换行和长内容，跳过无效类型', () => {
  assert.deepEqual(
    parseSuggestions(
      'noise ```json\n{"suggestions":[{"type":"待办","text":"提交预算[含税]\\\"复核\\\""},{"type":"date","text":"2026-11-06"}]}\n```',
    ).map(({ type, text }) => ({ type, text })),
    [
      { type: 'action', text: '提交预算[含税]"复核"' },
      { type: 'date', text: '2026-11-06' },
    ],
  );
  assert.deepEqual(parseSuggestions('invalid [{oops} then {"type":"none"}'), []);
  assert.deepEqual(
    parseSuggestions(
      '{"suggestions":[{"type":"constructor","text":"bad"},{"type":"topic","text":123}]}',
    ),
    [],
  );
});

test('多条实时建议保留精度、长度和所有有效来源，精确重复仅更新依据', async (t) => {
  const items = [
    'A',
    '预算 1.52 万元',
    '预算 15.2 万元',
    '周五',
    '!',
    '第一行\n' + '详细说明'.repeat(40),
    '保留，第一个，第二个，第三个',
  ].map((text) => ({ type: 'action', text, evidence: ['00:01', '00:02', '00:03', '00:04'] }));
  items[1].evidence = ['00:01', '00:01'];
  items[2].evidence = [];
  items[3].evidence = ['00:02', '00:05'];
  const events = [];
  const worker = {
    store: { getMeeting: () => ({ id: 'test' }), recordAiClaim() {} },
    emit: (name, data) => {
      if (name === 'ai-note.suggestion') events.push(data);
    },
    llmComplete: async () => JSON.stringify({ suggestions: [...items, items[0]] }),
  };
  const handlers = createAiNoteHandlers(worker);
  t.after(() => worker.shutdownAiNote());
  const input = { meeting_id: 'test' };
  handlers['ai-note.start']({ ...input, proactivity: 'quiet', scenario: '列出所有事项和详细说明' });
  for (const n of [1, 2, 3])
    worker.aiNoteOnSegment({
      ...input,
      segment_id: 's' + n,
      start_ms: n * 1000,
      text: n === 1 ? '预算 1.52 万元' : '内容' + n,
    });
  for (const n of [5000, 5100])
    worker.aiNoteOnSegment({ ...input, segment_id: 's' + n, start_ms: n, text: '多人同时说话' });
  handlers['ai-note.request'](input);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(
    events.slice(0, 4).map((item) => item.evidence_complete),
    [false, true, false, false],
  );
  assert.deepEqual(
    events.map((item) => item.text),
    items.map((item) => item.text),
  );
  assert.deepEqual(
    events[0].sources.map((row) => row.segment_id),
    ['s1', 's2', 's3'],
  );
});

test('实时笔记对 DeepSeek V4 系列关闭思考，为多条建议预留输出', { timeout: 5000 }, async (t) => {
  const requests = [],
    claims = [],
    warnings = [];
  const endpoint = await server(t, (_req, res, body) => {
    requests.push(body);
    const content =
      body.model === 'deepseek-v4.1-flash' && !body.thinking
        ? ''
        : '{"suggestions":[{"type":"risk","text":"服务器容量可能超过计划预算","evidence":["00:01"]}]}';
    res.end(JSON.stringify({ choices: [{ message: { content } }] }));
  });
  let finish;
  const worker = {
    settings: { llm: {} },
    store: {
      getMeeting: () => ({ id: 'meeting', meeting_date: '2026-12-25' }),
      recordAiClaim: (_id, claim) => claims.push(claim),
    },
    emit(type, payload) {
      if (type === 'worker.warning') warnings.push(payload);
      if (type === 'ai-note.analyzing' && !payload.active) finish();
    },
  };
  createLLMHandlers(worker);
  const handlers = createAiNoteHandlers(worker);
  t.after(() => worker.shutdownAiNote());
  for (const model of [
    'deepseek-v4.1-flash',
    'DeepSeek-V4-Pro',
    'deepseek-v4.1-flash-other',
    'glm-5.3-flash',
  ]) {
    handlers['ai-note.start']({
      meeting_id: 'meeting',
      provider: 'opencode-go',
      endpoint,
      model,
      proactivity: 'auto',
    });
    const done = new Promise((resolve) => {
      finish = resolve;
    });
    worker.aiNoteOnSegment({
      meeting_id: 'meeting',
      segment_id: 'first',
      text: '服务器预计使用容量'.repeat(32),
      start_ms: 1000,
    });
    await done;
  }
  assert.deepEqual(
    requests.map((b) => b.thinking),
    [{ type: 'disabled' }, { type: 'disabled' }, undefined, undefined],
  );
  assert.ok(requests.every((b) => b.max_tokens === 2048));
  assert.deepEqual(warnings, []);
  assert.equal(claims.length, 4);
});

test('AI 笔记超时只记一条脱敏警告，用户取消保持安静，迟到内容不落盘', async (t) => {
  const deadline = new AbortController();
  const warnings = [],
    claims = [];
  t.mock.method(AbortSignal, 'timeout', (ms) => {
    assert.equal(ms, 40000);
    return deadline.signal;
  });
  const worker = {
    store: {
      getMeeting: () => ({ id: 'meeting' }),
      recordAiClaim: (_id, claim) => claims.push(claim),
    },
    emit(type, payload) {
      if (type === 'worker.warning') warnings.push(payload);
    },
    llmComplete: async () =>
      '{"suggestions":[{"type":"risk","text":"服务器容量可能超过计划预算"}]}',
  };
  const handlers = createAiNoteHandlers(worker);
  t.after(() => worker.shutdownAiNote());
  const args = { meeting_id: 'meeting', proactivity: 'quiet' };
  handlers['ai-note.start'](args);
  handlers['ai-note.request'](args);
  handlers['ai-note.typing']({ ...args, typing: true });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(warnings, []);
  handlers['ai-note.start'](args);
  handlers['ai-note.request'](args);
  deadline.abort(new DOMException('private data', 'TimeoutError'));
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(warnings, [
    {
      meeting_id: 'meeting',
      code: 'ai_note_timeout',
      message: 'AI note request timed out after 40s',
    },
  ]);
  assert.deepEqual(claims, []);
});

test('重启同一会议的 AI 会话后，旧请求收尾不能清除新分析状态', async (t) => {
  const events = [],
    pending = [];
  const worker = {
    emit: (type, payload) => events.push({ type, payload }),
    store: { getMeeting: () => ({ id: 'meeting', meeting_date: '2026-11-06' }) },
    llmComplete: () => new Promise((resolve) => pending.push(resolve)),
  };
  const handlers = createAiNoteHandlers(worker);
  t.after(() => worker.shutdownAiNote());
  const start = () => {
    handlers['ai-note.start']({ meeting_id: 'meeting', proactivity: 'quiet' });
    handlers['ai-note.request']({ meeting_id: 'meeting' });
  };
  start();
  start();
  assert.equal(pending.length, 2);
  assert.equal(events.at(-1).payload.active, true);
  const count = events.length;
  pending[0]('[]');
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(events.length, count);
  pending[1]('[]');
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(events.at(-1).payload.active, false);
});

test('新字幕不污染在飞建议的来源，停止后迟到响应不能落盘', async () => {
  const events = [],
    claims = [],
    pending = [];
  const worker = {
    store: {
      getMeeting: () => ({ id: 'meeting', meeting_date: '2026-11-06' }),
      recordAiClaim: (_id, claim) => claims.push(claim),
    },
    emit: (type, payload) => events.push([type, payload]),
    llmComplete: (_payload, _prompt, options) =>
      new Promise((resolve) => pending.push({ resolve, options })),
  };
  const handlers = createAiNoteHandlers(worker);
  try {
    handlers['ai-note.start']({
      meeting_id: 'meeting',
      provider: 'built-in',
      model: 'test',
      proactivity: 'quiet',
    });
    worker.aiNoteOnSegment({
      meeting_id: 'meeting',
      segment_id: 'first',
      text: '服务器预计使用容量',
      start_ms: 1000,
      end_ms: 2000,
    });
    handlers['ai-note.request']({ meeting_id: 'meeting' });
    assert.equal(pending.length, 1);
    worker.aiNoteOnSegment({
      meeting_id: 'meeting',
      segment_id: 'later',
      text: '新增的另一条内容',
      start_ms: 3000,
      end_ms: 4000,
    });
    pending[0].resolve(
      '{"suggestions":[{"type":"risk","text":"服务器容量可能超过计划预算","evidence":["00:01","00:03"]}]}',
    );
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(claims.length, 1);
    assert.deepEqual(
      claims[0].sources.map((source) => source.segment_id),
      ['first'],
    );
    assert.equal(claims[0].section, '');
    assert.equal(claims[0].id, events.find(([type]) => type === 'ai-note.suggestion')[1].id);
    handlers['ai-note.request']({ meeting_id: 'meeting' });
    handlers['ai-note.stop']({ meeting_id: 'meeting' });
    assert.equal(pending[1].options.signal.aborted, true);
    pending[1].resolve('{"suggestions":[{"type":"risk","text":"迟到结果不得修改会议内容"}]}');
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(claims.length, 1);
  } finally {
    worker.shutdownAiNote();
  }
});

test('缺失本地模型仍返回前端识别的结构化错误', async () => {
  const worker = { models: { isReady: () => false }, settings: { llm: {} } };
  createLLMHandlers(worker);
  await assert.rejects(
    worker.llmComplete({ provider: 'built-in', model: 'uninstalled' }, 'prompt'),
    (error) => error.code === 'model_not_installed' && error.models[0] === 'uninstalled',
  );
});

test('纪要生成保留并发文稿保护，拒绝分享时不启动推理', async (t) => {
  let calls = 0,
    saved = false;
  const endpoint = await server(t, (_req, res) => {
    calls++;
    res.end(
      JSON.stringify({
        choices: [
          {
            message: {
              content:
                calls === 1 ? '1. [[cause:S1]]' : completeMinutes('- Confirmed action [[S1]]'),
            },
          },
        ],
      }),
    );
  });
  const events = [];
  const meeting = {
    id: 'meeting',
    title: 'Meeting',
    meeting_date: '2026-11-06',
    summary: { data: { markdown: 'user notes' } },
    correction: { revision: 7 },
    segments: [
      {
        id: 'one',
        text: 'We will submit the budget tomorrow.',
        start_ms: 1000,
        end_ms: 2000,
        speaker_name: 'Alice',
      },
    ],
  };
  const worker = {
    active: null,
    tasks: new TaskRegistry(),
    settings: { llm: { timeout_seconds: 2 } },
    models: { catalog: new Map() },
    emit: (type, payload) => events.push([type, payload]),
    store: {
      getMeeting: () => meeting,
      meetingExists: () => true,
      glossaryContext: (_meeting, text) => {
        assert.equal(
          text,
          meeting.segments[0].text,
          '术语只在原始正文匹配，不引入段号、说话人或日期标注',
        );
        return [{ original: 'budget', name: 'budget', meaning: 'annual spending' }];
      },
      saveSummary: (_id, data, _raw, expected) => {
        saved = true;
        assert.deepEqual(expected, {
          glossaryTerms: [['budget', 'budget', 'annual spending']],
          expected_revision: 7,
          expected_document: ['2026-11-06', 'user notes'],
          document_revision: undefined,
          archive: true,
        });
        assert.equal(data.claims[0].sources[0].segment_id, 'one');
        return false;
      },
    },
  };
  const handlers = createLLMHandlers(worker),
    payload = {
      meeting_id: 'meeting',
      endpoint,
      provider: 'openai',
      model: 'test',
      consent: false,
    };
  await assert.rejects(
    handlers['summary.generate'](payload),
    (error) => error.code === 'error.sharing_not_confirmed',
  );
  assert.equal(calls, 0);
  assert.deepEqual(await handlers['summary.generate']({ ...payload, consent: true }), {
    cancelled: true,
  });
  assert.equal(calls, 2);
  assert.equal(saved, true);
  assert.equal(
    events.some(([type]) => type === 'summary.ready'),
    false,
  );
});

test('Gemma can save Arabic minutes with supported figures and source references', async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'brevia-gemma-minutes-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  fs.writeFileSync(path.join(directory, 'model.gguf'), 'fixture');
  const model = 'gemma-4-e4b-q4_0';
  const cause = 'تأخر إطلاق المشروع بسبب غياب الموافقة.';
  const meeting = {
    id: 'arabic-meeting',
    title: 'مراجعة الإطلاق',
    language: 'ar',
    segments: [
      { id: 'one', start_ms: 0, speaker_name: 'ليلى', text: 'اعتمد الفريق ميزانية قدرها 350.' },
      { id: 'two', start_ms: 1000, speaker_name: 'ليلى', text: 'هل نطلق المشروع يوم الخميس؟' },
      { id: 'three', start_ms: 2000, speaker_name: 'ليلى', text: cause },
    ],
  };
  const facts = [
    '- اعتمد الفريق ميزانية قدرها ٣٥٠. [[decision:S1]]',
    '- الميزانية ٤٥٠. [[conclusion:S1]]',
    '- تقرر الإطلاق يوم الخميس. [[decision:S2]]',
  ].join('\n');
  const sections = [facts, '—', '### لماذا تأخر إطلاق المشروع؟\n- ' + cause + ' [[cause:S3]]'];
  const worker = {
    tasks: new TaskRegistry(),
    models: {
      catalog: new Map([[model, { context_size: 32768 }]]),
      isReady: (id) => id === model,
      path: () => directory,
    },
    emit() {},
    engineFactory: () => ({
      async request(type, payload) {
        if (type === 'llama.load') return {};
        assert.match(payload.prompt, /Write in Arabic/);
        assert.match(payload.prompt, /لخّص أبرز/);
        assert.match(payload.prompt, /"topics"/);
        assert.equal(payload.chat, true);
        assert.equal(payload.enable_thinking, false);
        return {
          text: ['ملخص الاجتماع', 'قرارات', 'أسباب']
            .map((heading, index) => `## ${heading}\n${sections[index] || '—'}`)
            .join('\n\n'),
        };
      },
    }),
    store: {
      getMeeting: () => meeting,
      meetingExists: () => true,
      saveSummary(_id, data) {
        meeting.summary = { data };
        return true;
      },
    },
  };
  const summary = await createLLMHandlers(worker)['summary.generate']({
    meeting_id: meeting.id,
    provider: 'built-in',
    model,
    language: 'ar',
    consent: true,
  });
  assert.equal(summary.language, 'ar');
  assert.match(summary.markdown, /ميزانية قدرها ٣٥٠/);
  assert.doesNotMatch(summary.markdown, /٤٥٠|تقرر الإطلاق/);
  assert.deepEqual(
    summary.claims.map((claim) => claim.sources[0].segment_id),
    ['one', 'three'],
  );
  assert.equal(summary.claims[1].kind, 'conclusion');
  assert.deepEqual(summary.document.causal_relations, []);
});

test('complete file translation reserves output and reports token exhaustion instead of exporting a fragment', async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'brevia-complete-translation-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  fs.writeFileSync(path.join(directory, 'model.gguf'), 'fixture');
  const worker = {
    models: { isReady: () => true, path: () => directory },
    engineFactory: () => ({
      request: async (type, p) => {
        if (type === 'llama.load') return {};
        assert.equal(p.require_complete, true);
        if (p.max_tokens === 512 && !p.prompt.endsWith('长译文')) {
          return { text: p.prompt.endsWith('空') ? '<think>...</think>' : 'UI translation' };
        }
        if (p.max_tokens === 2048 && p.prompt.endsWith('长译文'))
          return { text: 'translation and explanation' };
        throw new Error('Translation exceeded output token limit; no complete result was produced');
      },
    }),
  };
  createLLMHandlers(worker);
  assert.equal(await worker.translateText('你好', 'en'), 'UI translation');
  assert.equal(
    await worker.translateText('长译文', 'en', undefined, { scenario: 'Add an explanation' }),
    'translation and explanation',
  );
  await assert.rejects(worker.translateText('空', 'en'), { code: 'translation_empty' });
  await assert.rejects(worker.translateText('你好', 'en', undefined, { complete: true }), {
    code: 'translation_truncated',
  });
});

test('带前缀 Base URL 保留路径和查询参数', async (t) => {
  const urls = [];
  const endpoint = await server(t, (req, res) => {
    urls.push(req.url);
    res.end('{"choices":[{"message":{"content":"OK"}}]}');
  });
  for (const suffix of ['/gateway/v1', '/gateway/v1/chat', '/gateway/v1/chat/completions'])
    await complete({ endpoint: endpoint + suffix + '?test=1', model: 'test' }, 'OK');
  assert.deepEqual(urls, Array(3).fill('/gateway/v1/chat/completions?test=1'));
});

test('长纪要覆盖第六段之后并拒绝空分段', async (t) => {
  let empty = false;
  let verbose = false;
  const seen = [];
  const endpoint = await server(t, (_req, res, body) => {
    const prompt = body.messages[0].content;
    seen.push(prompt);
    const labels = [...prompt.matchAll(/^S(\d+) \[/gm)].map((m) => 'S' + m[1]);
    res.end(
      JSON.stringify({
        choices: [
          {
            message: {
              content: empty
                ? '<think>only</think>'
                : prompt.includes('<partial summaries>')
                  ? completeMinutes(
                      '- Tail [[conclusion:' +
                        [...prompt.matchAll(/\[\[conclusion:(S\d+)\]\]/g)].at(-1)[1] +
                        ']]',
                    )
                  : '# Summary\n- Tail [[conclusion:' +
                    (labels.join(',') || 'S8') +
                    ']]' +
                    (verbose && labels.length ? '\n' + 'Detail '.repeat(500) : ''),
            },
          },
        ],
      }),
    );
  });
  let saves = 0;
  const meeting = {
    id: 'long',
    title: 'Long',
    segments: Array.from({ length: 8 }, (_, i) => ({
      id: String(i),
      text: 'x'.repeat(10600),
      start_ms: i * 1000,
      end_ms: (i + 1) * 1000,
      speaker_name: 'A',
    })),
  };
  const worker = {
    tasks: new TaskRegistry(),
    settings: { llm: { timeout_seconds: 2 } },
    models: { catalog: new Map() },
    emit() {},
    store: {
      getMeeting: () => meeting,
      meetingExists: () => true,
      saveSummary() {
        saves++;
        return false;
      },
    },
  };
  const handler = createLLMHandlers(worker)['summary.generate'];
  const payload = {
    meeting_id: 'long',
    context_size: 12000,
    endpoint,
    provider: 'openai',
    model: 'test',
    consent: true,
  };
  await handler(payload);
  assert.equal(seen.filter((p) => p.includes('<transcript>')).length, 8);
  assert.match(seen.at(-1), /S8/);
  assert.equal(saves, 1);
  verbose = true;
  seen.length = 0;
  await handler(payload);
  assert.ok(seen.some((p) => p.includes('Compress these partial summaries')));
  assert.match(seen.at(-1), /S8/);
  assert.equal(saves, 2);
  empty = true;
  await assert.rejects(handler(payload), (e) => e.code === 'error.summary.empty_response');
  assert.equal(saves, 2);
});

test('归并膨胀、拒绝压缩或成稿截断时保留每组来源并只保存一份定制纪要', async (t) => {
  const segments = Array.from({ length: 5 }, (_, index) => ({
    id: 'seg' + (index + 1),
    start_ms: index * 1000,
    end_ms: (index + 1) * 1000,
    speaker_name: 'A',
    text: 'Item ' + (index + 1) + '. ' + '内容'.repeat(1500),
  }));
  let mode, reductions, writes;
  const endpoint = await server(t, (_req, res, body) => {
    const prompt = body.messages[0].content;
    const map = [...prompt.matchAll(/^S(\d+) \[/gm)].map((m) => m[1]);
    let result,
      truncated = false;
    if (map.length) {
      result = map
        .map((id) => '- Item ' + id + '. [[conclusion:S' + id + ']]' + '\n' + '细节。'.repeat(260))
        .join('\n');
    } else if (prompt.includes('Compress these partial summaries')) {
      reductions++;
      result = mode === 'expand' ? '冗长。'.repeat(2000) : '- Item 1. [[conclusion:S1]]';
      truncated = mode === 'limit';
    } else {
      const ids = [...prompt.matchAll(/Item (\d+)\./g)].map((m) => m[1]);
      assert.match(prompt, /One paragraph per item/);
      result =
        [...new Set(ids)].map((id) => 'Item ' + id + '. [[conclusion:S' + id + ']]').join('\n') +
        '\nUnsupported [[conclusion:S99]]';
      writes++;
      if (mode === 'final limit' && writes === 1) truncated = true;
    }
    res.end(
      JSON.stringify({
        choices: [{ finish_reason: truncated ? 'length' : 'stop', message: { content: result } }],
      }),
    );
  });
  const meeting = { id: 'bounded', title: 'Meeting', segments };
  let saved;
  const worker = {
    tasks: new TaskRegistry(),
    settings: { llm: { timeout_seconds: 3 } },
    models: { catalog: new Map() },
    emit() {},
    store: {
      getMeeting: () => meeting,
      meetingExists: () => true,
      saveSummary(id, data) {
        saved = data;
        return false;
      },
    },
  };
  for (mode of ['expand', 'limit', 'final limit']) {
    saved = null;
    reductions = writes = 0;
    await createLLMHandlers(worker)['summary.generate']({
      meeting_id: meeting.id,
      context_size: 8192,
      endpoint,
      model: 'test',
      provider: 'openai',
      consent: true,
      summary_snapshot: { name: 'Custom', text: 'One paragraph per item' },
    });
    assert.ok(reductions > 0 && writes >= 1);
    assert.doesNotMatch(saved.markdown, /##/);
    for (let i = 1; i <= segments.length; i++)
      assert.ok(
        saved.claims.some(
          (c) => c.text === 'Item ' + i + '.' && c.sources.some((s) => s.segment_id === 'seg' + i),
        ),
        'lost ' + i,
      );
    assert.doesNotMatch(saved.markdown, /Unsupported/);
  }
});

test('长会反复触及输出上限时继续按来源拆分，保留末段并拒绝半截回复', async (t) => {
  const quote = '本周已完成现场验收';
  const segments = Array.from({ length: 48 }, (_, i) => ({
    id: `seg${i + 1}`,
    text: `第${i + 1}项${quote}，交付记录已归档，请在下周会议确认其后续使用与维护情况。`,
    start_ms: i * 1000,
    speaker_name: '甲',
  }));
  const meeting = { id: 'long-output', language: 'zh', title: '交付会议', segments };
  let firstRequest;
  let alwaysTruncate = false;
  const endpoint = await server(t, (_req, res, body) => {
    firstRequest ??= body;
    const prompt = body.messages[0].content;
    const ids = [...prompt.matchAll(/^S(\d+) \[/gm)].map((m) => Number(m[1]));
    const fact = (id) => `第${id}项${quote}。`;
    let content;
    if (!alwaysTruncate && prompt.includes('<partial summaries>')) {
      content = prompt.split('<partial summaries>')[1].split('</partial summaries>')[0].trim();
    } else if (!alwaysTruncate && prompt.includes('"edits"')) {
      const input = JSON.parse(prompt.slice(prompt.lastIndexOf('\n') + 1)).items;
      // 校对批次先拆至单条，再要求紧凑回复，沿用该条的原话。
      if (input.length === 1 && prompt.includes('Omit unchanged optional fields')) {
        content = JSON.stringify({
          edits: input.map((r) => ({ n: r.n, text: r.text, sources: [+r.text.match(/\d+/)[0]] })),
        });
      }
    } else if (!alwaysTruncate && ids.length === 1 && !prompt.includes('## ')) {
      content = prompt.includes('"notes"')
        ? JSON.stringify({
            notes: ids.map((id) => ({ kind: 'finding', text: fact(id), refs: [{ id, quote }] })),
          })
        : ids.map((id) => `- ${fact(id)} [[conclusion:S${id}]]`).join('\n');
    }
    res.end(
      JSON.stringify({
        choices: [
          {
            finish_reason: content ? 'stop' : 'length',
            message: { content: content || '半截回复 [[conclusion:S1]]' },
          },
        ],
      }),
    );
  });
  const worker = {
    tasks: new TaskRegistry(),
    settings: { llm: { timeout_seconds: 3 } },
    models: { catalog: new Map() },
    emit() {},
    store: {
      getMeeting: () => meeting,
      meetingExists: () => true,
      saveSummary(_id, data) {
        meeting.summary = { data };
        return true;
      },
    },
  };
  const handler = createLLMHandlers(worker)['summary.generate'];
  for (const model of ['test', 'deepseek-v4-flash', 'deepseek-v4.1-flash']) {
    await t.test(model, async () => {
      firstRequest = null;
      alwaysTruncate = false;
      const run = () =>
        handler({
          meeting_id: meeting.id,
          endpoint,
          provider: 'openai',
          model,
          language: 'zh',
          consent: true,
        });
      const result = await run();
      if (model !== 'test') {
        assert.deepEqual(firstRequest.thinking, { type: 'disabled' });
        assert.equal(firstRequest.max_tokens, 8192);
      }
      assert.doesNotMatch(result.markdown, /##/);
      assert.doesNotMatch(result.markdown, /半截回复/);
      assert.deepEqual(
        new Set(result.claims.flatMap((c) => c.sources.map((s) => s.segment_id))),
        new Set(segments.map((s) => s.id)),
      );
      alwaysTruncate = true;
      const previous = meeting.summary;
      await assert.rejects(run(), /Model response reached the output limit/);
      assert.equal(meeting.summary, previous);
    });
  }
});

test('纪要在线最多三路并行，本地串行，乱序完成仍按原文合并', { timeout: 5000 }, async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'brevia-summary-concurrency-'));
  fs.writeFileSync(path.join(directory, 'test.gguf'), '');
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  for (const provider of ['openai', 'built-in']) {
    let active = 0,
      peak = 0;
    const completed = [],
      progress = [];
    async function answer(prompt) {
      const label = /^S(\d+) \[/m.exec(prompt)?.[1];
      if (!label) {
        const labels = [...prompt.matchAll(/part-(\d+)/g)].map((m) => Number(m[1]));
        assert.deepEqual(labels, [1, 2, 3, 4, 5, 6]);
        return completeMinutes('Complete [[conclusion:S1]]');
      }
      peak = Math.max(peak, ++active);
      await new Promise((resolve) => setTimeout(resolve, Number(label) % 3 === 1 ? 45 : 10));
      active--;
      completed.push(Number(label));
      return '# part-' + label + ' [[conclusion:S' + label + ']]';
    }
    const endpoint = await server(t, async (_req, res, body) => {
      res.end(
        JSON.stringify({
          choices: [{ message: { content: await answer(body.messages[0].content) } }],
        }),
      );
    });
    const meeting = {
      id: 'parallel',
      title: 'Test',
      segments: Array.from({ length: 6 }, (_, i) => ({
        id: String(i),
        text: 'x'.repeat(10600),
        speaker_name: 'A',
        start_ms: i * 1000,
        end_ms: (i + 1) * 1000,
      })),
    };
    const worker = {
      tasks: new TaskRegistry(),
      settings: { llm: { timeout_seconds: 2 } },
      models: { catalog: new Map(), isReady: () => true, path: () => directory },
      engineFactory: () => ({
        request: async (command, payload) =>
          command === 'llama.load' ? {} : { text: await answer(payload.prompt) },
      }),
      emit: (type, payload) => {
        if (type === 'summary.progress') progress.push(payload.completed);
      },
      store: { getMeeting: () => meeting, meetingExists: () => true, saveSummary: () => false },
    };
    await createLLMHandlers(worker)['summary.generate']({
      meeting_id: meeting.id,
      context_size: 12000,
      provider,
      model: 'test',
      endpoint,
      consent: true,
    });
    assert.equal(peak, provider === 'openai' ? 3 : 1);
    assert.equal(active, 0);
    if (provider === 'openai') assert.notDeepEqual(completed, [1, 2, 3, 4, 5, 6]);
    assert.deepEqual(
      progress,
      [...progress].sort((a, b) => a - b),
    );
  }
});

test('并行纪要失败或取消后不启动下一批、不保存部分结果', { timeout: 5000 }, async (t) => {
  for (const cancel of [false, true]) {
    let calls = 0,
      saved = false;
    const tasks = new TaskRegistry();
    const endpoint = await server(t, async (_req, res) => {
      const index = ++calls;
      if (cancel && calls === 3) tasks.cancel('summary.generate', 'failure');
      await new Promise((resolve) => setTimeout(resolve, index === 1 ? 5 : 30));
      res.statusCode = !cancel && index === 1 ? 500 : 200;
      res.end(JSON.stringify({ choices: [{ message: { content: '# Partial' } }] }));
    });
    const meeting = {
      id: 'failure',
      title: 'Test',
      segments: Array.from({ length: 7 }, (_, i) => ({
        id: String(i),
        text: 'x'.repeat(10600),
        start_ms: 0,
        end_ms: 1000,
        speaker_name: 'A',
      })),
    };
    const worker = {
      tasks,
      settings: { llm: { timeout_seconds: 2 } },
      models: { catalog: new Map() },
      emit() {},
      store: {
        getMeeting: () => meeting,
        meetingExists: () => true,
        saveSummary: () => {
          saved = true;
        },
      },
    };
    const pending = createLLMHandlers(worker)['summary.generate']({
      meeting_id: 'failure',
      provider: 'openai',
      model: 'test',
      endpoint,
      consent: true,
    });
    if (cancel) assert.deepEqual(await pending, { cancelled: true });
    else await assert.rejects(pending, /500.*part 1\/7/);
    assert.equal(calls, 3);
    assert.equal(saved, false);
  }
});

test('分块缓存跨重启和模板复用，单段变更与截断重试独立，覆盖同段多项事实', async (t) => {
  const { Store } = require('./store.cjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'brevia-chunk-cache-'));
  let store = new Store(dir);
  t.after(() => {
    store.db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const meeting = store.createMeeting({
    title: 'Review',
    language: 'en',
    refined_model_id: 'test',
  });
  for (let i = 1; i <= 4; i++)
    store.saveSegment({
      meeting_id: meeting.id,
      segment_id: 'seg' + i,
      start_ms: i * 1000,
      end_ms: i * 1000 + 800,
      text: 'Review budget. Send report. 15 people. ' + 'x'.repeat(10600),
    });
  let calls = [],
    fail = true,
    truncate = false;
  const library = require('../../frontend/prompt-library.js');
  const sent = [];
  const endpoint = await server(t, (_req, res, body) => {
    const prompt = body.messages[0].content;
    const id = /^S(\d+) \[/m.exec(prompt)?.[1];
    sent.push(prompt);
    calls.push(id || 'final');
    if (id === '4' && fail) {
      res.statusCode = 503;
      return res.end('{}');
    }
    const limited = truncate && id === '4';
    if (limited) truncate = false;
    res.end(
      JSON.stringify({
        choices: [
          {
            finish_reason: limited ? 'length' : 'stop',
            message: {
              content: id
                ? '- Review budget. [[action:S' +
                  id +
                  ']]\n- Send report. [[action:S' +
                  id +
                  ']]\n- 5 people. [[conclusion:S' +
                  id +
                  ']]'
                : prompt.includes('Only the report')
                  ? 'Send report. [[action:S2]]'
                  : prompt.split('<partial summaries>')[1].split('</partial summaries>')[0].trim(),
            },
          },
        ],
      }),
    );
  });
  const run = (template = 'general', text) =>
    createLLMHandlers({
      tasks: new TaskRegistry(),
      store,
      models: { catalog: new Map() },
      settings: { llm: {} },
      emit() {},
    })['summary.generate']({
      meeting_id: meeting.id,
      provider: 'openai',
      model: 'test',
      endpoint,
      consent: true,
      context_size: 12000,
      template,
      ...(text ? { summary_snapshot: { name: 'Copy', text } } : {}),
    });
  await assert.rejects(run(), /503/);
  store.db.close();
  store = new Store(dir);
  calls = [];
  fail = false;
  truncate = true;
  const result = await run();
  assert.equal(calls.at(-1), 'final');
  assert.ok(calls.length >= 4 && calls.slice(0, -1).every((id) => id === '4'));
  assert.match(result.markdown, /Review budget/);
  assert.match(result.markdown, /Send report/);
  assert.doesNotMatch(result.markdown, /5 people/);
  calls = [];
  await run('review');
  assert.equal(calls.length, 5);
  calls = [];
  await run('general', library.text('summary', 'review', 'en'));
  assert.deepEqual(calls, ['final']);
  await run();
  store.saveSegment({
    meeting_id: meeting.id,
    segment_id: 'seg2',
    start_ms: 2000,
    end_ms: 2800,
    text: 'Review budget. Send report. ' + 'z'.repeat(10600),
  });
  calls = [];
  await run();
  assert.deepEqual(calls, ['2', 'final']);
  const selective = await run('general', 'Only the report');
  assert.match(selective.markdown, /Send report/);
  assert.doesNotMatch(selective.markdown, /Review budget|people|##/);
  // 改变提示词应让每块重提事实，避免小窗口直接返回未应用偏好的旧缓存。
  for (const summary of ['Focus on owners', 'Focus on deadlines']) {
    sent.length = 0;
    await run('general', summary);
    assert.equal(sent.length, 5);
    assert.ok(sent.every((request) => request.split(summary).length === 2));
    sent.length = 0;
    await run('general', summary);
    assert.equal(sent.length, 1);
  }
});

test('纯数字事实不变为原因，有原话解释的数字原因保留', () => {
  const { verifyFactSources } = require('./summary-facts.cjs');
  const rows = [
    { text: '试点中有20家客户，失败率是8%。' },
    { text: '失败率升高，因为客户端超时只有三秒。' },
  ];
  assert.equal(
    verifyFactSources('- 试点中有20家客户 [[cause:S1,S2]]', rows),
    '- 试点中有20家客户 [[conclusion:S1]]',
  );
  assert.equal(
    verifyFactSources('- 客户端超时只有3秒 [[cause:S2]]', rows),
    '- 客户端超时只有3秒 [[cause:S2]]',
  );
});

test('只在兼容端点明确要求时换用 max_completion_tokens，截断结果不作为纪要', async (t) => {
  const requests = [];
  const endpoint = await server(t, (_req, res, body) => {
    requests.push(body);
    if (body.max_tokens) {
      res.statusCode = 400;
      return res.end('max_tokens unsupported; use max_completion_tokens');
    }
    res.end(
      JSON.stringify({
        choices: [{ finish_reason: 'length', message: { content: 'partial answer' } }],
      }),
    );
  });
  await assert.rejects(
    complete({ endpoint, model: 'test', max_tokens: 512, require_complete: true }, 'test'),
    /output limit/,
  );
  assert.equal(requests.length, 2);
  assert.equal(requests[1].max_completion_tokens, 512);
  assert.equal(requests[1].max_tokens, undefined);
});

test('oversized chunked provider error bodies are bounded before logging or parsing', async (t) => {
  const endpoint = await server(t, (_req, res) => {
    res.writeHead(500, { 'Content-Type': 'text/plain' });
    res.write('x'.repeat(12000));
    res.end('y'.repeat(12000));
  });
  await assert.rejects(
    complete({ endpoint, model: 'test' }, 'fixed sample'),
    /size limit \(HTTP 500\)/,
  );
});

test('provider errors keep the status and limit category without exposing the response text', async (t) => {
  const payload = { endpoint: 'https://example.com', model: 'test' };
  const fetch = t.mock.method(
    globalThis,
    'fetch',
    async () => new Response('context_length_exceeded: private meeting text', { status: 400 }),
  );
  await assert.rejects(complete(payload, 'test'), {
    message: 'LLM request failed (400): maximum context length exceeded',
  });
  fetch.mock.mockImplementation(
    async () => new Response('output token limit: private meeting text', { status: 400 }),
  );
  await assert.rejects(complete(payload, 'test'), {
    message: 'LLM request failed (400): output token limit exceeded',
  });
  fetch.mock.mockImplementation(async () => new Response('private meeting text'));
  await assert.rejects(complete(payload, 'test'), {
    name: 'SyntaxError',
    message: 'LLM response is not valid JSON',
  });
});

test('兼容服务的上下文错误先分块再提供跳过背景选项，其他错误保持脱敏', async (t) => {
  const meeting = { id: 'demo', title: 'Test', segments: [{ text: 'Test', start_ms: 0 }] };
  const handlers = createLLMHandlers({
    settings: { llm: { timeout_seconds: 5 } },
    models: { catalog: new Map() },
    tasks: new TaskRegistry(),
    store: {
      getMeeting: () => meeting,
      meetingExists: () => true,
      meetingBackground: () => 'fixture',
    },
    emit() {},
  });
  const payload = {
    model: 'test',
    endpoint: 'https://example.invalid/v1',
    meeting_id: meeting.id,
    consent: true,
    report_budget: true,
  };
  let body;
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response(body, { status: 400 }));
  for (const response of [
    'context window exceeded',
    {
      error: {
        message: 'Maximum context length is 8192 tokens, requested 8593. Reduce by 401 tokens.',
      },
    },
    'context length exceeded',
    { error: { type: 'invalid_request_error', message: 'prompt is too long: private meeting' } },
    { error: { code: 'context_window_exceeded', message: 'private meeting' } },
    { type: 'prompt_too_long', message: 'private meeting' },
    { error: { code: 'bad_request', innererror: { code: 'context_length_exceeded' } } },
    { error: { message: 'Bad request', detail: { code: 'context_length_exceeded' } } },
    { errors: [{ details: [{ code: 'context_length_exceeded' }] }] },
  ]) {
    body = typeof response === 'string' ? response : JSON.stringify(response);
    const before = fetch.mock.callCount();
    assert.deepEqual(await handlers['summary.generate'](payload), {
      context_exceeded: true,
      can_skip_background: true,
    });
    assert.equal(fetch.mock.callCount(), before + 2);
  }
  const request = { prompt: 'context window exceeded' };
  for (const response of [
    { error: { message: 'private meeting' }, request },
    { request },
    { error: { detail: { request } } },
    { error: { detail: [[[[[{ code: 'context_length_exceeded' }]]]]] } },
  ]) {
    body = JSON.stringify(response);
    const before = fetch.mock.callCount();
    await assert.rejects(handlers['summary.generate'](payload), {
      message: 'Summary generation failed: LLM request failed (400)',
    });
    assert.equal(fetch.mock.callCount(), before + 1);
  }
});

test('compatible gateway can require multiple corrections on the same summary', async (t) => {
  const requests = [];
  const endpoint = await server(t, (_req, res, body) => {
    requests.push(body);
    if (body.max_tokens)
      return res.writeHead(400).end('use max_completion_tokens instead of max_tokens');
    if (body.model !== body.model.toLowerCase()) return res.writeHead(404).end('model_not_found');
    if (body.thinking) return res.writeHead(422).end('unsupported field thinking');
    res.end('{"choices":[{"message":{"content":"OK"}}]}');
  });
  assert.equal(
    await complete(
      { endpoint, model: 'DeepSeek-V4-Pro', disable_thinking: true, max_tokens: 32 },
      'test',
    ),
    'OK',
  );
  assert.equal(requests.length, 4);
  assert.equal(requests[3].max_completion_tokens, 32);
  assert.equal(requests[3].model, 'deepseek-v4-pro');
  assert.equal(requests[3].thinking, undefined);
});

test('numeric claims preserve the source when transcription is ambiguous or only asks a question', () => {
  const { verifyFactSources } = require('./summary-facts.cjs');
  const rows = [{ text: '点击从幺五零六掉到1.2。' }, { text: '每天五十单，是吗？' }];
  const result = verifyFactSources(
    '- 从1506降至1.2 [[conclusion:S1]]\n- 每天五十单 [[decision:S2]]',
    rows,
  );
  assert.equal(result.trim(), '');
  assert.doesNotMatch(result, /1506|decision/);
});

test('混有无效段号时仍核对数字，问句下的理由同时保留结果和原因的原话', () => {
  const { verifyFactSources } = require('./summary-facts.cjs');
  const { parseClaims } = require('./meeting-evidence.cjs');
  const rows = ['试点延期。', '因为设备还没到货。', '预算1000元。'].map((text, i) => ({
    text,
    start_ms: i * 1000,
    end_ms: i * 1000 + 800,
    speaker: 'a',
    track: 'mic',
    id: 'row' + i,
  }));
  assert.equal(verifyFactSources('- 预算2000元。 [[conclusion:S3,S999]]', rows), '');
  assert.equal(
    verifyFactSources('- 预算1000元。 [[conclusion:S3,S999]]', rows),
    '- 预算1000元。 [[conclusion:S3]]',
  );
  const raw = '### 试点为何延期？\n- 设备还没到货。 [[cause:S1,S2,S3]]';
  const parse = (speech) =>
    parseClaims(verifyFactSources(raw, speech), speech, true, { verifyRelations: true })[1][0];
  const claim = parse(rows);
  assert.equal(claim.kind, 'cause');
  assert.deepEqual(
    claim.sources.map((s) => s.segment_id),
    ['row0', 'row1'],
  );
  assert.equal(parse([{ ...rows[0], speaker: 'b' }, ...rows.slice(1)]).kind, 'conclusion');
  assert.equal(
    parse([{ ...rows[0], text: '设备已经到货。' }, ...rows.slice(1)]).kind,
    'conclusion',
  );
});

test('跨轮解释同时验证各条原话；错误编号只在当前块唯一匹配时修复', () => {
  const { readTopics } = require('./topic-minutes.cjs');
  const segments = ['此前只发通知', '没有录客户音', '没有录客户音'].map((text) => ({ text }));
  const part = segments.map((s, i) => 'S' + (i + 1) + ' [00:00] speaker: ' + s.text).join('\n');
  const note = {
    kind: 'cause',
    topic: '为什么没有本地语料？',
    text: '此前只发通知，没有录客户音，无法取得训练语料。',
    refs: [
      { id: 9, quote: '此前只发通知' },
      { id: 2, quote: '没有录客户音' },
    ],
  };
  const read = (n) => readTopics(JSON.stringify({ notes: [n] }), part, segments);
  assert.deepEqual(read(note)[0].ids, [1, 2]);
  assert.throws(
    () => read({ ...note, refs: [...note.refs, { id: 8, quote: '没有录客户音' }] }),
    /No notes with verifiable quotations/,
  );
  assert.throws(() => read({ ...note, refs: [] }), /No notes with verifiable quotations/);
  assert.throws(
    () =>
      readTopics(JSON.stringify({ notes: [note] }), part.replace('此前只发通知', '此前'), segments),
    /No notes with verifiable quotations/,
  );
});

test('分段提取只报告进度，完成核对才返回有来源的材料', async () => {
  const { topicMinutes } = require('./topic-minutes.cjs');
  const evidence = require('./meeting-evidence.cjs');
  const segments = [{ id: 'seg', text: '排期已满，试点只能下周启动。', start_ms: 0 }];
  const note = {
    topic: '为什么试点下周才启动？',
    kind: 'cause',
    text: '本周排期已满，因此试点要等到下周。',
    refs: [{ id: 1, quote: '排期已满' }],
  };
  let completed = 0,
    calls = 0;
  const result = await topicMinutes({
    transcript: 'S1 [00:00] 甲: ' + segments[0].text,
    segments,
    language: 'zh',
    instructions: summaryPrompt('weekly', null, 'zh').instructions,
    budget: 2000,
    store: {},
    mapChunks: (xs, fn) => Promise.all(xs.map(fn)),
    wait: async () => {},
    limit: () => false,
    generate: async () => {
      if (++calls === 1) return JSON.stringify({ notes: [note] });
      assert.equal(completed, 0);
      return JSON.stringify({
        edits: [{ n: 1, text: note.text, topic: note.topic, sources: [1] }],
      });
    },
    onBlock: (done, total) => {
      completed = done;
      assert.equal(total, 1);
    },
  });
  assert.equal(completed, 1);
  assert.equal(
    evidence.parseClaims(result, segments, true)[1][0].sources[0].text,
    segments[0].text,
  );
});

test('校对缺项或重复项会拆批重试，未支持的数字和纯问句不能成为结论', async () => {
  const { topicMinutes } = require('./topic-minutes.cjs');
  const segments = [
    { text: '甲项目计划下周启动。' },
    { text: '乙项目计划下周测试。' },
    { text: '预计增加到1000台。' },
    { text: '每天五十单，是吗？' },
  ];
  const notes = segments.map((s, i) => ({
    kind: 'finding',
    text: s.text,
    refs: [{ id: i + 1, quote: s.text }],
  }));
  for (const duplicate of [false, true]) {
    let reviews = 0;
    const result = await topicMinutes({
      transcript: segments.map((s, i) => `S${i + 1} [00:00] 甲: ${s.text}`).join('\n'),
      segments,
      language: 'zh',
      instructions: summaryPrompt('general', null, 'zh').instructions,
      budget: 2000,
      store: {},
      local: true,
      mapChunks: (xs, fn) => Promise.all(xs.map(fn)),
      wait: async () => {},
      limit: () => false,
      generate: async (prompt) => {
        if (!prompt.includes('"edits"')) return JSON.stringify({ notes });
        const input = JSON.parse(prompt.slice(prompt.lastIndexOf('\n') + 1)).items;
        const edits = input.map((r) => ({
          n: r.n,
          text: r.text === segments[2].text ? '增加到2000台。' : r.text?.replace('，是吗？', ''),
          sources: [segments.findIndex((s) => s.text === r.text) + 1],
        }));
        reviews++;
        if (prompt.includes('Recheck the figures')) {
          assert.deepEqual(
            input.map(({ sources, context }) => [sources, context]),
            [[[3], []]],
          );
          return JSON.stringify({
            edits: [
              { n: 1, text: duplicate ? '预计数量会上升。' : '预计增加到2000台。', sources: [3] },
            ],
          });
        }
        if (input.length === 2) {
          assert.deepEqual(
            input.map((r) => r.sources),
            [[3], [4]],
          );
          if (duplicate) edits.push(edits[0]);
          else edits.pop();
          return JSON.stringify({ edits });
        }
        return JSON.stringify(duplicate ? [{ edits }] : edits);
      },
    });
    assert.equal(reviews, 4);
    assert.equal(result.includes('预计数量会上升'), duplicate);
    assert.match(result, /甲项目计划下周启动/);
    assert.match(result, /乙项目计划下周测试/);
    assert.doesNotMatch(result, /2000|每天五十单/);
  }
});

test('本地小数被冠以另一指标时单独核对，仍失配只引用原发言', async () => {
  const { topicMinutes } = require('./topic-minutes.cjs');
  const source = '这次得到0.79，指标名称听不清。意向点击率是2.58。';
  const wrong = '过审率为0.79。';
  let reviews = 0;
  const result = await topicMinutes({
    transcript: 'S1 [00:00] 甲: ' + source,
    segments: [{ text: source }],
    language: 'zh',
    instructions: summaryPrompt('general', null, 'zh').instructions,
    local: true,
    budget: 2000,
    store: {},
    wait: async () => {},
    limit: () => false,
    mapChunks: (xs, fn) => Promise.all(xs.map(fn)),
    generate: async (prompt) => {
      if (!prompt.includes('"edits"'))
        return JSON.stringify({
          notes: [wrong, '意向点击率是2.58。'].map((text) => ({
            kind: 'finding',
            text,
            refs: [{ id: 1, quote: '意向点击率' }],
          })),
        });
      const { items } = JSON.parse(prompt.slice(prompt.lastIndexOf('\n') + 1));
      if (++reviews === 2) {
        assert.equal(items.length, 1);
        assert.ok(!Object.hasOwn(items[0], 'text'));
        assert.deepEqual(items[0].sources, [1]);
      }
      return JSON.stringify({
        edits: items.map(({ n, text }) => ({ n, text: text || wrong, sources: [1] })),
      });
    },
  });
  assert.equal(reviews, 2);
  assert.ok(result.includes('原话：“' + source + '” [[conclusion:S1]]'));
  assert.ok(result.includes('意向点击率是2.58。 [[conclusion:S1]]'));
  assert.ok(!result.includes(wrong));
});

test('核对数字遇到无效响应后保留已核实的条目并在下次重新处理该块', async () => {
  const { topicMinutes } = require('./topic-minutes.cjs');
  const segments = [{ text: '库存将在周五盘点。' }, { text: '预计增加到1000台。' }];
  let cached;
  let repairAvailable = false;
  const run = () =>
    topicMinutes({
      transcript: segments.map(({ text }, i) => `S${i + 1} [00:00] 甲: ${text}`).join('\n'),
      segments,
      language: 'zh',
      instructions: summaryPrompt('general', null, 'zh').instructions,
      local: true,
      budget: 2000,
      store: {
        one: () => cached && { facts: cached },
        run: (_sql, _position, _key, facts) => {
          cached = facts;
        },
      },
      mapChunks: (chunks, fn) => Promise.all(chunks.map(fn)),
      wait: async () => {},
      limit: () => false,
      generate: async (prompt) => {
        if (!prompt.includes('"edits"'))
          return JSON.stringify({
            notes: segments.map(({ text }, i) => ({
              kind: 'finding',
              text,
              refs: [{ id: i + 1, quote: text }],
            })),
          });
        if (prompt.includes('Recheck the figures')) {
          if (!repairAvailable) return 'invalid response';
          return JSON.stringify({ edits: [{ n: 1, text: segments[1].text, sources: [2] }] });
        }
        return JSON.stringify({
          edits: [{ n: 1, text: '预计增加到2000台。', sources: [2] }],
        });
      },
    });
  const first = await run();
  assert.match(first, /库存将在周五盘点/);
  assert.doesNotMatch(first, /[12]000/);
  assert.equal(cached, undefined);
  repairAvailable = true;
  assert.match(await run(), /预计增加到1000台/);
  assert.ok(cached);
});

test('主题纪要逐块核证并落盘，重开后只重试未完成或原话已变的块', async (t) => {
  const { Store } = require('./store.cjs');
  const { topicMinutes } = require('./topic-minutes.cjs');
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'brevia-topic-resume-'));
  let store = new Store(directory);
  t.after(() => {
    store.db.close();
    fs.rmSync(directory, { recursive: true, force: true });
  });
  const meetingId = store.createMeeting({
    title: 'Review',
    language: 'zh',
    refined_model_id: 'test',
  }).id;
  const segments = [1, 2, 3, 4].map((id) => ({
    text: '议题' + id + '已验收。' + '等待门店确认。'.repeat(23),
  }));
  const calls = [];
  let fail = true;
  const run = () =>
    topicMinutes({
      transcript: segments.map((s, i) => `S${i + 1} [00:00] 甲: ${s.text}`).join('\n'),
      segments,
      store,
      meetingId,
      language: 'zh',
      instructions: summaryPrompt('general', null, 'zh').instructions,
      local: true,
      budget: 250,
      wait: async () => {},
      limit: () => false,
      mapChunks: async (chunks, fn) => {
        const output = [];
        for (const [i, chunk] of chunks.entries()) output.push(await fn(chunk, i));
        return output;
      },
      generate: async (prompt) => {
        if (prompt.includes('"edits"')) {
          const { items } = JSON.parse(prompt.slice(prompt.lastIndexOf('\n') + 1));
          return JSON.stringify({
            edits: items.map(({ n, text, sources }) => ({ n, text, sources })),
          });
        }
        const id = +prompt.match(/^S(\d+) /m)[1];
        calls.push(id);
        if (id === 3 && fail) throw new Error('service unavailable');
        if (id === 2) return '{"notes":[]}';
        const text = segments[id - 1].text.split('。')[0];
        return JSON.stringify({ notes: [{ kind: 'finding', text, refs: [{ id, quote: text }] }] });
      },
    });
  await assert.rejects(run(), /service unavailable/);
  assert.deepEqual(calls, [1, 2, 3]);
  store.db.close();
  store = new Store(directory);
  calls.length = 0;
  fail = false;
  assert.match(await run(), /议题4已验收/);
  assert.deepEqual(calls, [3, 4]);
  for (const facts of ['{broken', '[{"kind":"finding","text":"x","topic":"","ids":[99]}]']) {
    calls.length = 0;
    store.run(
      'UPDATE summary_chunks SET facts=? WHERE meeting_id=? AND position=2',
      facts,
      meetingId,
    );
    assert.match(await run(), /议题3已验收/);
    assert.deepEqual(calls, [3]);
  }
  calls.length = 0;
  segments[0].text = segments[0].text.replace('已验收', '待验收');
  assert.match(await run(), /议题1待验收/);
  assert.ok(calls.includes(1));
  assert.ok(!calls.includes(4));
  segments.length = 1;
  await run();
  assert.deepEqual(
    store.query('SELECT position FROM summary_chunks WHERE meeting_id=?', meetingId),
    [{ position: 0 }],
  );
});

test('共用原话仍逐项限制引文，保留修正后的类型，提取阶段不插入章节', async () => {
  const { topicMinutes } = require('./topic-minutes.cjs');
  const segments = [
    '范围仅限北桥。机柜由门店保管。',
    '提出周五上线。',
    '清点设备库存。',
    '确定周一上线。',
    '交付计划待审。',
    '是否需要备机？',
  ].map((text) => ({ text }));
  const notes = segments.map(({ text }, i) => ({
    kind: ['overview', 'decision', 'overview', 'decision', 'finding', 'decision'][i],
    text: i === 4 ? '交付计划待审核。' : text,
    refs: [{ id: i + 1, quote: text }],
  }));
  const result = await topicMinutes({
    transcript: segments.map((s, i) => `S${i + 1} [00:00] 甲: ${s.text}`).join('\n'),
    segments,
    language: 'zh',
    instructions: summaryPrompt('general', null, 'zh').instructions,
    budget: 4000,
    store: {},
    wait: async () => {},
    limit: () => false,
    mapChunks: (xs, fn) => Promise.all(xs.map(fn)),
    generate: async (prompt) => {
      if (prompt.includes('"edits"')) {
        const { speech, items } = JSON.parse(prompt.slice(prompt.lastIndexOf('\n') + 1));
        assert.deepEqual(
          Object.values(speech),
          segments.map((s) => s.text),
        );
        assert.equal(items[4].context.includes(1), false);
        return JSON.stringify({
          edits: items.map(({ n, text, sources }) => ({
            n: String(n),
            text,
            kind: n === 2 ? 'open' : undefined,
            sources: n === 5 ? ['S1'] : sources.map((id) => (n % 2 ? String(id) : 'S' + id)),
          })),
        });
      }
      return JSON.stringify({ notes });
    },
  });
  assert.match(result, /确定周一上线。 \[\[decision:S4/);
  assert.match(result, /提出周五上线。 \[\[conclusion:S2/);
  assert.match(result, /机柜由门店保管/);
  assert.doesNotMatch(result, /交付计划待审|##/);
});

test('窄主题的长会允许部分分块无匹配，提取和校订使用同一份正文', async () => {
  const { topicMinutes } = require('./topic-minutes.cjs');
  const segments = [{ text: '欢迎'.repeat(500) }, { text: '预算为五万元。' }];
  const text = '只汇总财务数字。';
  const calls = [];
  const result = await topicMinutes({
    transcript: segments.map((s, i) => `S${i + 1} [00:00] 甲: ${s.text}`).join('\n'),
    segments,
    language: 'zh',
    instructions: summaryPrompt('general', { text }, 'zh').instructions,
    budget: 1010,
    store: {},
    wait: async () => {},
    limit: () => false,
    mapChunks: (xs, fn) => Promise.all(xs.map(fn)),
    generate: async (prompt) => {
      calls.push(prompt);
      assert.equal(prompt.split(text).length, 2);
      if (prompt.includes('"edits"'))
        return JSON.stringify({ edits: [{ n: 1, text: segments[1].text, sources: [2] }] });
      return JSON.stringify({
        notes: prompt.includes('S1 [')
          ? []
          : [{ kind: 'figure', text: segments[1].text, refs: [{ id: 2, quote: '预算为五万元' }] }],
      });
    },
  });
  assert.equal(calls.length, 3);
  assert.match(result, /预算为五万元/);
  assert.doesNotMatch(result, /欢迎/);
});

test('通用长会优先读完整逐字稿，缺少摘要时仅重读一次，不用残稿覆盖已有纪要', async (t) => {
  const segments = Array.from({ length: 60 }, (_, i) => ({
    id: 'seg' + (i + 1),
    start_ms: i * 29000,
    text: '讨论本轮测试的范围、各端的配合条件、试点的安排和交付前的检查事项。',
    speaker_name: '甲',
  }));
  segments[0].text = '移动端需要覆盖弱网。';
  segments[29].text = '试点延期，因为设备还没到货。';
  segments[59].text = '周一先交付测试版。';
  const meeting = { id: 'coverage', title: '交付计划', language: 'zh', segments };
  const snapshot = {
    name: '通用',
    text: require('../../frontend/prompt-library.js').text('summary', 'general', 'zh'),
  };
  const incomplete =
    '## 会议摘要\n— 本场会议未提供足够可引用的整体摘要事实。\n## 核心结论\n- 试点延期。 [[conclusion:S30]]';
  const complete = [
    '## 会议摘要',
    '移动端需要覆盖弱网，周一先交付测试版。 [[conclusion:S1,S60]]',
    '## 议题讨论',
    '### 试点为何延期？',
    '- 设备还没到货。 [[conclusion:S30]]',
    '## 行动项',
    '- 周一先交付测试版。 [[action:S60]]',
  ].join('\n');
  const prompts = [];
  const replies = [
    incomplete,
    complete,
    complete,
    incomplete,
    incomplete,
    incomplete,
    '讨论本轮测试的范围。 [[conclusion:S2,S55]]',
    '试点延期。 [[conclusion:S30]]',
    complete,
  ];
  const endpoint = await server(t, (_req, res, body) => {
    prompts.push(body.messages[0].content);
    res.end(JSON.stringify({ choices: [{ message: { content: replies.shift() } }] }));
  });
  const worker = {
    tasks: new TaskRegistry(),
    models: { catalog: new Map() },
    settings: { llm: {} },
    emit() {},
    store: {
      getMeeting: () => meeting,
      summarySnapshot: () => snapshot,
      meetingExists: () => true,
      saveSummary(_id, data) {
        meeting.summary = { data };
        return true;
      },
    },
  };
  const handler = createLLMHandlers(worker)['summary.generate'];
  const run = () =>
    handler({
      meeting_id: meeting.id,
      provider: 'openai',
      endpoint,
      model: 'DeepSeek-V4-Pro',
      language: 'zh',
      consent: true,
    });
  const result = await run();
  assert.equal(prompts.length, 2);
  assert.match(prompts[1], /Recheck the entire input/);
  assert.doesNotMatch(result.markdown, /未提供|缺少/);
  assert.match(result.markdown, /移动端需要覆盖弱网/);
  assert.match(result.markdown, /周一先交付测试版/);
  assert.equal(result.claims.find((c) => c.text.includes('没到货')).sources[0].segment_id, 'seg30');
  assert.equal(result.document.causal_relations.length, 0);
  const saved = await run();
  assert.equal(prompts.length, 3);
  await assert.rejects(run(), { code: 'error.summary.empty_response' });
  assert.equal(meeting.summary.data, saved);
  assert.equal(prompts.length, 5);
  await assert.rejects(run(), { code: 'error.summary.empty_response' });
  assert.equal(meeting.summary.data, saved);
  assert.equal(prompts.length, 7);
  assert.match((await run()).markdown, /周一先交付测试版/);
  assert.equal(prompts.length, 9);
  for (const prompt of prompts) {
    assert.equal(prompt.split(snapshot.text).length, 2);
    assert.doesNotMatch(prompt, /<partial summaries>|未提供足够/);
    assert.match(prompt, /S1 \[00:00\][\s\S]*S30 \[[\d:]+\][\s\S]*S60 \[[\d:]+\]/);
  }
});

test('长会自定义模板适用于提取、校订和最终合并，数字核对不补写其他事项', async (t) => {
  const text = '仅输出一段有关预算的文字，保留数字。';
  const segments = [1, 2, 3, 4, 5, 6].map((n) => ({
    id: 'seg' + n,
    start_ms: n * 1000,
    text: '本期预算1000元。' + '项目按计划推进。'.repeat(60),
  }));
  const meeting = { title: '预算', language: 'zh', id: 'custom', segments };
  let merged = false,
    invalid = false;
  const endpoint = await server(t, (_req, res, body) => {
    const prompt = body.messages[0].content;
    assert.equal(prompt.split(text).length, 2);
    assert.doesNotMatch(prompt, /会议摘要|Topic Discussion|question as topic/);
    let content;
    if (prompt.includes('<partial summaries>')) {
      merged = true;
      assert.match(prompt, /预算1000元/);
      content = invalid
        ? '## 预算\n- 预算2000元。 [[conclusion:S1]]'
        : '预算1000元。 [[conclusion:S1]]\n预算2000元。 [[conclusion:S1]]';
    } else if (prompt.includes('"edits"')) {
      const { items } = JSON.parse(prompt.split('\n').at(-1));
      content = JSON.stringify({
        edits: items.map(({ n, text, sources }) => ({ n, text, sources })),
      });
    } else {
      const id = Number(prompt.match(/^S(\d+) /m)[1]);
      content = JSON.stringify({
        notes: [{ kind: 'figure', text: '预算1000元。', refs: [{ id, quote: '本期预算1000元' }] }],
      });
    }
    res.end(JSON.stringify({ choices: [{ message: { content } }] }));
  });
  const worker = {
    tasks: new TaskRegistry(),
    models: { catalog: new Map() },
    settings: { llm: {} },
    emit() {},
    store: {
      getMeeting: () => meeting,
      meetingExists: () => true,
      saveSummary(_id, data) {
        meeting.summary = { data };
        return true;
      },
    },
  };
  const run = () =>
    createLLMHandlers(worker)['summary.generate']({
      meeting_id: 'custom',
      context_size: 4608,
      endpoint,
      model: 'deepseek-v4-flash',
      provider: 'openai',
      language: 'zh',
      consent: true,
      summary_snapshot: { name: 'custom', text },
    });
  const result = await run();
  assert.equal(merged, true);
  assert.match(result.markdown, /1000/);
  assert.doesNotMatch(result.markdown, /2000|##/);
  assert.equal(result.claims[0].sources[0].segment_id, 'seg1');
  invalid = true;
  await assert.rejects(run(), { code: 'error.summary.empty_response' });
  assert.equal(meeting.summary.data, result);
});

test('内置长会议的逐项核证遵循实际16K窗口而不是整场32K预算', async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'brevia-topic-context-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  fs.writeFileSync(path.join(directory, 'model.gguf'), 'fixture');
  const meeting = {
    id: 'long-local',
    title: 'Long meeting',
    language: 'zh',
    segments: [1, 2, 3].map((id) => ({
      id: String(id),
      text: '项目按计划推进。'.repeat(1200),
      start_ms: id * 1000,
      speaker_name: '甲',
    })),
  };
  let reviews = 0,
    saves = 0;
  const custom = '只保留项目进度。' + '详'.repeat(3960);
  const worker = {
    tasks: new TaskRegistry(),
    settings: { llm: {} },
    models: {
      catalog: new Map([['local', { context_size: 32768 }]]),
      isReady: () => true,
      path: () => directory,
    },
    emit() {},
    engineFactory: () => ({
      async request(type, payload) {
        if (type === 'llama.load') return {};
        assert.equal(payload.prompt.split(custom).length, 2);
        if (estimatedTokens(payload.prompt) + payload.max_tokens > payload.context_size)
          throw new Error('maximum context length exceeded');
        if (payload.prompt.includes('"edits"')) {
          reviews++;
          const input = JSON.parse(
            payload.prompt.slice(payload.prompt.lastIndexOf('\n') + 1),
          ).items;
          return {
            text: JSON.stringify({
              edits: input.map((r) => ({ n: r.n, text: r.text, sources: [r.sources[0]] })),
            }),
          };
        }
        if (payload.prompt.includes('<partial summaries>'))
          return { text: '项目按计划推进。 [[conclusion:S1]]' };
        const id = Number(payload.prompt.match(/^S(\d+) /m)[1]);
        return {
          text: JSON.stringify({
            notes: [
              {
                kind: 'finding',
                text: '项目目前按计划推进。',
                refs: [{ id, quote: '项目按计划推进' }],
              },
            ],
          }),
        };
      },
    }),
    store: {
      getMeeting: () => meeting,
      meetingExists: () => true,
      saveSummary() {
        saves++;
        return false;
      },
    },
  };
  await createLLMHandlers(worker)['summary.generate']({
    meeting_id: meeting.id,
    provider: 'built-in',
    model: 'local',
    language: 'zh',
    summary_snapshot: { name: '项目', text: custom },
    consent: true,
  });
  assert.ok(reviews > 0);
  assert.equal(saves, 1);
});

test('在线术语请求让位纪要，排队取消不占用请求槽', async (t) => {
  const held = [];
  const endpoint = await server(t, (_req, res, body) =>
    held.push({ res, text: body.messages.at(-1).content }),
  );
  const worker = { settings: { llm: { timeout_seconds: 30 } } };
  createLLMHandlers(worker);
  const options = { provider: 'openai', model: 'test', endpoint, format: 'openai' };
  const waitFor = async (count) => {
    for (let i = 0; i < 100 && held.length < count; i++)
      await new Promise((r) => setTimeout(r, 10));
    assert.equal(held.length, count);
  };
  const first = [0, 1, 2].map((i) => worker.llmComplete(options, 'main' + i));
  await waitFor(3);
  const abort = new AbortController();
  const cancelled = worker.llmComplete(options, 'cancelled', {
    background: true,
    signal: abort.signal,
  });
  abort.abort(new Error('cancelled'));
  await assert.rejects(cancelled, /cancelled/);
  const background = worker.llmComplete(options, 'terms', { background: true });
  const foreground = worker.llmComplete(options, 'main3');
  const reply = (index) =>
    held[index].res.end(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }));
  reply(0);
  await waitFor(4);
  assert.equal(held[3].text, 'main3');
  reply(1);
  reply(2);
  await waitFor(5);
  assert.equal(held[4].text, 'terms');
  reply(3);
  reply(4);
  assert.deepEqual(await Promise.all([...first, foreground, background]), [
    'ok',
    'ok',
    'ok',
    'ok',
    'ok',
  ]);
});

test('重新生成等待旧术语扫描取消后启动本轮扫描，不误报失败', async (t) => {
  let scans = 0;
  const endpoint = await server(t, (_req, res, body) => {
    const terms = body.messages
      .at(-1)
      .content.includes('Identify terminology that needs human clarification');
    if (terms) scans++;
    res.end(
      JSON.stringify({
        choices: [
          {
            message: {
              content: terms
                ? '{"terms":[]}'
                : completeMinutes('- Submit the budget tomorrow [[conclusion:S1]]'),
            },
          },
        ],
      }),
    );
  });
  const tasks = new TaskRegistry(),
    events = [];
  const other = tasks.begin('glossary.review', 'other');
  const old = tasks.running(
    'glossary.analyze',
    'meeting',
    async (control) =>
      new Promise((resolve) => {
        control.signal.addEventListener('abort', () => setTimeout(resolve, 40), { once: true });
      }),
  );
  const meeting = {
    id: 'meeting',
    title: 'Meeting',
    meeting_date: '2026-11-06',
    summary: { data: { markdown: '' } },
    segments: [
      {
        id: 's1',
        text: 'We will submit the budget tomorrow.',
        start_ms: 0,
        end_ms: 1000,
        speaker_name: 'Alice',
      },
    ],
  };
  const worker = {
    tasks,
    settings: { llm: { timeout_seconds: 2 } },
    models: { catalog: new Map() },
    emit: (type) => events.push(type),
    store: {
      getMeeting: () => meeting,
      query: () => [],
      one: () => undefined,
      run: () => ({ changes: 0 }),
      meetingExists: () => true,
      saveSummary: () => false,
    },
  };
  await createLLMHandlers(worker)['summary.generate']({
    meeting_id: 'meeting',
    endpoint,
    provider: 'openai',
    model: 'test',
    consent: true,
    analyze_terms: true,
  });
  assert.equal(other.cancelled, false);
  tasks.finish('glossary.review', 'other', other);
  await old;
  for (let i = 0; i < 100 && (scans === 0 || tasks.hasAny()); i++)
    await new Promise((r) => setTimeout(r, 10));
  assert.equal(scans, 1);
  assert.ok(!events.includes('glossary.failed'));
  assert.equal(tasks.hasAny(), false);
});

test('模型请求只对回环地址允许 HTTP，查询、推理和重定向共用校验', async (t) => {
  const { listModels } = require('./llm-client.cjs');
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (url) => {
    requests.push(url.origin);
    if (url.pathname.startsWith('/redirect'))
      return new Response(null, { status: 307, headers: { location: 'http://remote.test/next' } });
    return Response.json({ data: [{ id: 'ok' }], choices: [{ message: { content: 'ok' } }] });
  });
  for (const format of ['openai', 'claude']) {
    for (const endpoint of [
      'http://remote.test/v1',
      'http://127.0.0.1.example.test',
      'http://192.168.0.2',
      'http://[2001:db8::1]',
    ]) {
      const options = { endpoint, format, model: 'demo', api_key: 'fixture' };
      await assert.rejects(listModels(options), { code: 'error.llm_https' });
      await assert.rejects(complete(options, 'fixture'), { code: 'error.llm_https' });
    }
  }
  assert.deepEqual(requests, []);
  await assert.rejects(
    complete({ endpoint: 'https://remote.test/redirect', model: 'demo' }, 'fixture'),
    { code: 'error.llm_https' },
  );
  assert.deepEqual(requests, ['https://remote.test']);
  for (const endpoint of [
    'http://127.0.0.1:9100',
    'http://localhost',
    'http://[::1]',
    'https://remote.test',
  ]) {
    assert.deepEqual(await listModels({ endpoint }), ['ok']);
    assert.equal(await complete({ endpoint, model: 'demo' }, 'fixture'), 'ok');
  }
});

test('端点和密钥格式错误不会回显凭据', async () => {
  for (const [endpoint, api_key, expected] of [
    ['https://user:private@example.org', '', 'Invalid LLM endpoint'],
    ['https://[private', '', 'Invalid LLM endpoint'],
    ['https://example.org', 'private\r\nheader', 'Invalid LLM API key'],
  ])
    await assert.rejects(complete({ model: 'test', endpoint, api_key }, 'text'), {
      message: expected,
    });
});

test('Online model discovery follows the service API path and never redirects keys', async (t) => {
  const { listModels } = require('./llm-client.cjs');
  const requests = [];
  const server = http.createServer((req, res) => {
    requests.push([req.url, req.headers.authorization, req.headers['x-api-key']]);
    if (req.url.startsWith('/redirect')) res.writeHead(302, { location: '/unexpected' });
    res.end(JSON.stringify({ data: [{ id: 'beta' }, { id: 'alpha' }, { id: 'beta' }, {}] }));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const origin = 'http://127.0.0.1:' + server.address().port;
  const fetchIds = (path, format = 'openai') =>
    listModels({ endpoint: origin + path, format, api_key: 'test' });
  assert.deepEqual(await fetchIds('/custom/v1/chat/completions'), ['alpha', 'beta']);
  await fetchIds('/v1/messages', 'claude');
  await assert.rejects(fetchIds('/redirect/v1'));
  assert.deepEqual(requests, [
    ['/custom/v1/models', 'Bearer test', undefined],
    ['/v1/models', undefined, 'test'],
    ['/redirect/v1/models', 'Bearer test', undefined],
  ]);
});

test('Claude 代理根、版本路径和完整端点共用模型与推理地址', async (t) => {
  const { listModels } = require('./llm-client.cjs');
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (url, { headers }) => {
    requests.push(url.pathname + url.search);
    assert.equal(headers['x-api-key'], 'fixture');
    return Response.json({ data: [{ id: 'demo' }], content: [{ type: 'text', text: 'ok' }] });
  });
  for (const prefix of ['', '/gateway']) {
    for (const suffix of ['', '/v1', '/v1/', '/v1/messages', '/v1/models/']) {
      const payload = {
        endpoint: 'https://example.invalid' + prefix + suffix + '?region=test',
        format: prefix ? 'claude' : 'anthropic',
        model: 'demo',
        api_key: 'fixture',
      };
      assert.deepEqual(await listModels(payload), ['demo']);
      assert.equal(await complete(payload, 'Test'), 'ok');
      assert.deepEqual(requests.splice(0), [
        prefix + '/v1/models?region=test',
        prefix + '/v1/messages?region=test',
      ]);
    }
  }
});

test('输出长度中的数字不能误判为身份错误', async (t) => {
  const { complete, modelFailure } = require('./llm-client.cjs');
  let status = 400;
  t.mock.method(
    globalThis,
    'fetch',
    async () => new Response('Output token limit exceeded by 403 tokens', { status }),
  );
  const request = () => complete({ model: 'test', endpoint: 'https://example.invalid/v1' }, 'test');
  await assert.rejects(request(), (error) => modelFailure(error) === 'output');
  status = 401;
  await assert.rejects(request(), (error) => modelFailure(error) === 'authentication');
});

test('仅协议不兼容的块切换为带引文文本，带时间戳的内容与已核证块均可复用', async () => {
  const { topicMinutes } = require('./topic-minutes.cjs');
  const cache = new Map(),
    calls = [];
  const segments = Array.from({ length: 3 }, (_, i) => ({
    text: ['项目排期已确定', '设备清单已核对', '现场检查已完成'][i] + '。' + '说明'.repeat(55),
  }));
  const run = () =>
    topicMinutes({
      transcript: segments.map(({ text }, i) => 'S' + (i + 1) + ' [00:00] 甲: ' + text).join('\n'),
      segments,
      language: 'zh',
      instructions: '检查项目',
      budget: 160,
      requireCoverage: true,
      store: {
        one: (_, mid, i, key) => (cache.get(i)?.key === key ? cache.get(i) : undefined),
        run: (_, i, key, facts) => cache.set(i, { key, facts }),
      },
      mapChunks: (parts, fn) => Promise.all(parts.map(fn)),
      wait: async () => {},
      limit: () => false,
      generate: async (prompt) => {
        const id = Number(prompt.match(/^S(\d+) /m)[1]);
        calls.push(id);
        if (id === 2) return 'unsupported';
        const text = segments[id - 1].text.slice(0, 7);
        return JSON.stringify({ notes: [{ kind: 'finding', text, refs: [{ id, quote: text }] }] });
      },
      cited: {
        instructions: '保留原话',
        generate: async (prompt) => {
          assert.match(prompt, /^S2 /m);
          calls.push('S2');
          return '[00:00] 设备清单已核对。 [[conclusion:S2]]';
        },
      },
    });
  const first = await run();
  assert.match(first, /排期.*S1.*设备.*S2.*检查.*S3/s);
  assert.deepEqual(calls, [1, 2, 3, 'S2']);
  calls.length = 0;
  assert.equal(await run(), first);
  assert.deepEqual(calls, []);
  cache.get(1).facts = JSON.stringify({ format: 'cited', text: '越界 [[conclusion:S3]]' });
  assert.equal(await run(), first);
  assert.deepEqual(calls, [2, 'S2']);
});

test('服务拒绝按错误字段分类，不对内容过滤或认证失败协商参数', async (t) => {
  const payload = {
    endpoint: 'https://example.invalid',
    model: 'fixture',
    require_complete: true,
    disable_thinking: true,
  };
  let reply;
  const fetch = t.mock.method(globalThis, 'fetch', async () => reply);
  for (const [body, status, category] of [
    [
      { error: { code: 'content_filter', message: 'private thinking response_format' } },
      400,
      'filtered',
    ],
    [{ error: { code: 'data_inspection_failed' } }, 403, 'filtered'],
    [{ error: { msg: '输入内容审核不通过' } }, 400, 'filtered'],
    [{ error: { message: 'Bad request, thinking disabled. Mode json_object.' } }, 400, undefined],
    [{ error: { message: 'content filter service unavailable' } }, 503, 'transport'],
    [{ error: { code: 'content_filter' } }, 429, 'transport'],
    [{ error: { message: 'invalid API key，请勿共享敏感信息' } }, 401, 'authentication'],
    [{ choices: [{ finish_reason: 'stop', message: { content: '' } }] }, 200, 'response'],
    [
      { choices: [{ finish_reason: 'content_filter', message: { content: 'private' } }] },
      200,
      'filtered',
    ],
    [{ choices: [{ finish_reason: 'stop', message: { refusal: 'private' } }] }, 200, 'filtered'],
    [{ error: { type: 'content_policy_violation' } }, 200, 'filtered'],
    [{ error: { message: 'invalid_api_key response_format' } }, 400, 'authentication'],
    [{ error: { message: '输入长度超过上限' } }, 400, 'context'],
    [{ error: { message: 'max_tokens must be between 1 and 2048' } }, 400, 'output'],
    [{ error: { code: 'bad_request' }, request: { messages: ['content_filter'] } }, 400, undefined],
  ]) {
    reply = Response.json(body, { status });
    const before = fetch.mock.callCount();
    await assert.rejects(complete(payload, 'fixture', { jsonMode: true }), (error) => {
      assert.equal(error.modelFailure, category);
      assert.doesNotMatch(error.message, /private/);
      return true;
    });
    assert.equal(fetch.mock.callCount(), before + 1);
  }
});
