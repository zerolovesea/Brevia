const assert = require('node:assert/strict');
const { test } = require('node:test');

const { complete } = require('./llm-client.cjs');

const service = {
  endpoint: 'https://example.invalid/v1',
  model: 'fixture',
  require_complete: true,
};
const anthropic = { ...service, format: 'anthropic' };
const delta = (content, finishReason = null) =>
  'data: ' +
  JSON.stringify({ choices: [{ index: 0, delta: { content }, finish_reason: finishReason }] }) +
  '\n\n';
const event = (type, fields = {}) =>
  'event: ' + type + '\ndata: ' + JSON.stringify({ type, ...fields }) + '\n\n';
const done = 'data: [DONE]\n\n';
const claudeText = event('content_block_delta', { delta: { type: 'text_delta', text: '答复' } });
const preview = { onPartial() {} };

function byteStream(text) {
  const bytes = Buffer.from(text);
  return new Response(
    new ReadableStream({
      start(controller) {
        for (const byte of bytes) controller.enqueue(Uint8Array.of(byte));
        controller.close();
      },
    }),
    { headers: { 'Content-Type': 'text/event-stream; charset=utf-8' } },
  );
}

test('OpenAI 逐字节读取跨行事件，累计可见正文并隐藏思考和其他候选', async (t) => {
  const chunks = [
    '\ufeff: keepalive\r\n\r\n',
    'data: {"choices":\r\ndata: [{"delta":{"role":"assistant","reasoning_content":"private"}}]}\r\n\r\n',
    delta('<thi'),
    delta('nk>private</th'),
    delta('ink>纪要'),
    'data: {"choices":[{"index":1,"delta":{"content":"private"}}]}\r\r',
    delta([
      { type: 'thinking', text: 'private' },
      { type: 'text', text: ' 👋' },
    ]),
    delta('。', 'stop'),
    'data: {"choices":[],"usage":{"total_tokens":50}}\n\n',
    done,
  ];
  const partials = [];
  t.mock.method(globalThis, 'fetch', async (_url, { body }) => {
    const request = JSON.parse(body);
    assert.equal(request.stream, true);
    assert.deepEqual(request.response_format, { type: 'json_object' });
    return byteStream(chunks.join(''));
  });
  const text = await complete(service, 'fixture', {
    jsonMode: true,
    onPartial: (value) => partials.push(value),
  });
  assert.deepEqual(partials, ['纪要', '纪要 👋', '纪要 👋。']);
  assert.equal(text, partials.at(-1));
});

test('Anthropic 仅展示文本块，忽略思考、签名和心跳，收到 message_stop 完成', async (t) => {
  const chunks = [
    event('message_start'),
    event('content_block_start', { content_block: { type: 'thinking', thinking: 'private' } }),
    event('content_block_delta', { delta: { type: 'thinking_delta', thinking: 'private' } }),
    event('content_block_delta', { delta: { type: 'signature_delta', signature: 'private' } }),
    event('content_block_stop'),
    event('ping'),
    event('content_block_start', { content_block: { type: 'text', text: '第一条' } }),
    claudeText,
    event('content_block_stop'),
    event('message_delta', { delta: { stop_reason: 'end_turn' } }),
    event('message_stop'),
  ];
  const partials = [];
  t.mock.method(globalThis, 'fetch', async (url, { body }) => {
    assert.equal(url.pathname, '/v1/messages');
    const request = JSON.parse(body);
    assert.equal(request.stream, true);
    assert.equal(request.response_format, undefined);
    return byteStream(chunks.join(''));
  });
  const text = await complete(anthropic, 'fixture', {
    jsonMode: true,
    onPartial: (value) => partials.push(value),
  });
  assert.deepEqual(partials, ['第一条', '第一条答复']);
  assert.equal(text, partials.at(-1));
});

test('兼容仅有 stop 帧或 [DONE] 的服务，流式请求也接受整包 JSON', async (t) => {
  const replies = [
    delta('短答', 'stop'),
    delta('短答') + done,
    ' \n{"choices":[{"message":{"content":"<think>private</think>短答"}}]}',
    '{"content":[{"type":"thinking","text":"private"},{"type":"text","text":"短答"}]}',
  ];
  t.mock.method(globalThis, 'fetch', async () => new Response(replies.shift()));
  for (const payload of [service, service, service, anthropic]) {
    const partials = [];
    const text = await complete(payload, 'fixture', { onPartial: (value) => partials.push(value) });
    assert.equal(text, '短答');
    assert.deepEqual(partials, [text]);
  }
});

test('仅在明确拒绝流式参数时降级，可叠加 JSON 兼容重试，无回调保持原请求', async (t) => {
  const sent = [];
  const replies = [
    new Response('unsupported parameter: stream', { status: 400 }),
    Response.json({ error: { message: 'response_format is unsupported' } }, { status: 422 }),
    Response.json({ choices: [{ message: { content: 'OK' } }] }),
    Response.json({ error: { message: 'Streaming is not supported' } }, { status: 422 }),
    Response.json({ content: [{ type: 'text', text: 'OK' }] }),
    Response.json({ content: 'OK' }),
    Response.json({ content: 'OK' }),
    new Response('upstream model does not support this input', { status: 400 }),
    Response.json({ error: { message: 'stream read failed' } }, { status: 400 }),
  ];
  t.mock.method(globalThis, 'fetch', async (_url, { body }) => {
    const request = JSON.parse(body);
    sent.push([request.stream, request.response_format?.type]);
    return replies.shift();
  });
  const partials = [];
  for (const payload of [service, anthropic]) {
    assert.equal(
      await complete(payload, 'fixture', {
        jsonMode: true,
        onPartial: (value) => partials.push(value),
      }),
      'OK',
    );
  }
  assert.deepEqual(partials, ['OK', 'OK']);
  assert.equal(await complete(service, 'fixture'), 'OK');
  assert.equal(await complete(anthropic, 'fixture'), 'OK');
  await assert.rejects(complete(service, 'fixture', preview), /failed \(400\)/);
  await assert.rejects(complete(service, 'fixture', preview), /failed \(400\)/);
  assert.deepEqual(sent, [
    [true, 'json_object'],
    [undefined, 'json_object'],
    [undefined, undefined],
    [true, undefined],
    [undefined, undefined],
    [false, undefined],
    [undefined, undefined],
    [true, undefined],
    [true, undefined],
  ]);
});

test('截断、过滤、错误事件、格式损坏和缺少结束标记均不能返回半份纪要，也不回显原文', async (t) => {
  let body;
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response(body));
  for (const [payload, value, error] of [
    [service, delta('private', 'length') + done, /output limit/],
    [service, delta('private', 'content_filter') + done, /Incomplete/],
    [service, delta('private'), /Incomplete/],
    [service, delta('private') + 'data: [DONE]', /Incomplete/],
    [service, delta('private') + 'data: {"private":\n\n' + done, /valid JSON/],
    [service, delta('private') + 'private\n\n' + done, /Invalid/],
    [service, delta('private') + 'data: {"choices":[{"delta":null}]}\n\n' + done, /Invalid/],
    [
      service,
      delta('private') + 'data: {"choices":[{"delta":{"tool_calls":[{}]}}]}\n\n' + done,
      /tool call/,
    ],
    [service, delta('private') + 'data: {"error":"private"}\n\n' + done, /error/],
    [service, delta('<think>private') + done, /Incomplete/],
    [service, done, /does not contain text/],
    [service, Buffer.concat([Buffer.from(delta('private')), Buffer.from([0xff])]), /utf-8/],
    [service, 'x'.repeat(8 * 1024 * 1024 + 1), /size limit/],
    [
      service,
      '{"choices":[{"message":{"content":"private"},"finish_reason":"length"}]}',
      /output limit/,
    ],
    [
      anthropic,
      claudeText +
        event('message_delta', { delta: { stop_reason: 'max_tokens' } }) +
        event('message_stop'),
      /output limit/,
    ],
    [
      anthropic,
      claudeText + event('message_delta', { delta: { stop_reason: 'end_turn' } }),
      /Incomplete/,
    ],
    [anthropic, claudeText + event('error', { error: { message: 'private' } }), /error/],
    [anthropic, claudeText + event('content_block_delta') + event('message_stop'), /Invalid/],
  ]) {
    body = value;
    const count = fetch.mock.callCount();
    await assert.rejects(complete(payload, 'fixture', preview), (failure) => {
      assert.doesNotMatch(failure.message, /private/);
      assert.match(failure.message, error);
      return true;
    });
    assert.equal(fetch.mock.callCount(), count + 1);
  }
});

test('已预览正文后收到拒答，即使正常结束也不能提交半份纪要', async (t) => {
  const refusal = 'data: {"choices":[{"delta":{"refusal":"private"}}]}\n\n';
  t.mock.method(
    globalThis,
    'fetch',
    async () => new Response(delta('partial') + refusal + delta(null, 'stop') + done),
  );
  await assert.rejects(complete(service, 'fixture', preview), { modelFailure: 'filtered' });
});

test('网络与读取异常仅报告失败类别', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => {
    throw new Error('private');
  });
  await assert.rejects(complete(service, 'fixture', preview), { message: 'LLM request failed' });
  fetch.mock.mockImplementation(
    async () =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.error(new Error('private'));
          },
        }),
      ),
  );
  await assert.rejects(complete(service, 'fixture', preview), {
    message: 'LLM response interrupted',
  });
});

test('流未关闭时即提供预览，取消或超时会停止读取并释放响应', async (t) => {
  let cancelled = 0;
  t.mock.method(
    globalThis,
    'fetch',
    async () =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(Buffer.from(delta('第一条')));
          },
          cancel() {
            cancelled++;
          },
        }),
      ),
  );
  const controller = new AbortController();
  const first = Promise.withResolvers();
  const result = complete(service, 'fixture', {
    signal: controller.signal,
    onPartial: first.resolve,
  });
  assert.equal(await first.promise, '第一条');
  controller.abort();
  await assert.rejects(result, { name: 'AbortError' });
  // AbortSignal.timeout 使用不维持事件循环的计时器，挂起的模拟响应需要一个有界的等待。
  const timer = setTimeout(() => {}, 1000);
  t.after(() => clearTimeout(timer));
  await assert.rejects(complete(service, 'fixture', { ...preview, timeout: 0.02 }), {
    name: 'TimeoutError',
  });
  assert.equal(cancelled, 2);
});

test('整包响应也必须完整，错误、过滤、截断或工具调用不泄漏残稿', async (t) => {
  let response;
  t.mock.method(globalThis, 'fetch', async () => Response.json(response));
  for (const finish_reason of [
    'content_filter',
    'model_context_window_exceeded',
    'length',
    'tool_calls',
  ]) {
    response = { choices: [{ finish_reason, message: { content: 'filtered draft' } }] };
    await assert.rejects(complete(service, 'prompt'), /Incomplete|context length|output limit/);
  }
  response = { error: { message: 'private' }, output_text: 'partial' };
  await assert.rejects(complete(service, 'prompt'), /LLM returned an error/);
  response = { content: [{ type: 'tool_use' }, { type: 'text', text: 'partial' }] };
  await assert.rejects(complete(anthropic, 'prompt'), /tool call/);
});
