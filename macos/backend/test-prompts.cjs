const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { randomUUID } = require('node:crypto');
const library = require('../../frontend/prompt-library.js');
const { Worker } = require('./worker.cjs');
const { estimatedTokens } = require('./summary-facts.cjs');
test('纪要、笔记和翻译只采用所选正文，内置与复制后的请求一致', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'brevia-prompts-')),
    requests = [];
  fs.writeFileSync(path.join(root, 'model.gguf'), 'fixture');
  const unused = path.join(root, 'prompts.json');
  const sentinel = JSON.stringify({
    summary: 'OLD SUMMARY',
    ai_note: 'OLD LIVE',
    translation: 'OLD TRANSLATION',
  });
  fs.writeFileSync(unused, sentinel);
  const worker = new Worker(root, {
    output: () => {},
    engineFactory: () => ({
      request: async (type, payload) => {
        if (type === 'llama.generate') {
          requests.push(payload);
          return {
            text: payload.prompt.includes('<recent_transcript>')
              ? '{"type":"none"}'
              : payload.prompt.includes('<transcript>')
                ? '- Launch confirmed [[decision:S1]]'
                : '# Notes\n- Launch confirmed',
          };
        }
        return {};
      },
      close() {},
    }),
  });
  t.after(async () => {
    await worker.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  await worker.initialization;
  worker.models.isReady = () => true;
  worker.models.path = () => root;
  const lastPrompt = () => requests.at(-1).prompt;
  const assertBody = (text) => {
    const prompt = lastPrompt();
    assert.equal(prompt.split(text).length, 2);
    assert.deepEqual(
      [...prompt.matchAll(/<instructions>\n([\s\S]*?)\n<\/instructions>/g)].map((m) => m[1]),
      [text],
    );
  };
  assert.equal(worker.handlers['prompts.save'], undefined);
  assert.equal(worker.handlers['prompts.get'], undefined);
  await worker.handlers['agent.run']({
    meeting_id: randomUUID(),
    operation: 'translate',
    text: 'hello',
    target_language: 'zh',
    output_path: path.join(root, 'result.txt'),
  });
  assertBody(library.text('translation', 'general', 'zh'));
  assert.match(lastPrompt(), /Translate the following text into Chinese/);
  assert.equal(requests.at(-1).context_size, 4096);
  const meeting = worker.store.createMeeting({
    title: 'Test',
    meeting_context: 'PROJECT SUNRISE',
    language: 'en',
    refined_model_id: 'funasr-nano-int8',
  });
  worker.store.saveSegment({
    meeting_id: meeting.id,
    segment_id: 'one',
    text: 'Launch confirmed',
    start_ms: 0,
    end_ms: 1000,
  });
  const note = { meeting_id: meeting.id };
  const connection = { ...note, provider: 'built-in', model: 'hy-mt2-1.8b-q4km', language: 'en' };
  for (const [template, row] of Object.entries(library.templates.summary)) {
    await worker.handlers['summary.generate']({ ...connection, consent: true, template });
    assertBody(row.en);
    const original = lastPrompt();
    assert.match(original, /PROJECT SUNRISE/);
    assert.match(original, /S1 \[/);
    await worker.handlers['summary.generate']({
      ...connection,
      consent: true,
      template: 'general',
      summary_snapshot: { name: 'Copy', text: row.en },
    });
    assert.equal(lastPrompt(), original);
  }
  const requestNote = async (text) => {
    const count = requests.length;
    worker.handlers['ai-note.request'](note);
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(requests.length, count + 1);
    assertBody(text);
    assert.match(lastPrompt(), /PROJECT SUNRISE/);
    assert.doesNotMatch(lastPrompt().replace(text, ''), /at most one|single line|64 characters/i);
    assert.match(lastPrompt(), /Output JSON only/);
  };
  worker.handlers['ai-note.start']({
    ...connection,
    proactivity: 'quiet',
    scenario: library.templates.ai_note.general.en,
  });
  for (const row of Object.values(library.templates.ai_note)) {
    assert.ok(worker.handlers['ai-note.template']({ ...note, scenario: row.en }).ok);
    await requestNote(row.en);
  }
  assert.ok(worker.handlers['ai-note.template']({ ...note, scenario: 'SCENARIO NOTES' }).ok);
  await requestNote('SCENARIO NOTES');
  const complete = worker.llmComplete;
  try {
    let pending;
    worker.llmComplete = (_config, _prompt, { signal }) =>
      new Promise((resolve) => {
        pending = { signal, resolve };
      });
    worker.handlers['ai-note.request'](note);
    assert.ok(pending && !pending.signal.aborted);
    worker.handlers['ai-note.template']({ ...note, scenario: 'SCENARIO NOTES' });
    assert.equal(pending.signal.aborted, false);
    worker.handlers['ai-note.template']({
      ...note,
      scenario: library.templates.ai_note.general.en,
    });
    assert.equal(pending.signal.aborted, true);
    pending.resolve('[]');
    await new Promise((resolve) => setImmediate(resolve));
  } finally {
    worker.llmComplete = complete;
  }
  await worker.shutdownAiNote();
  for (const scenario of [
    ...Object.values(library.templates.translation).map((row) => row.en),
    'SCENARIO TRANSLATION',
  ]) {
    await worker.handlers['translation.generate']({
      ...note,
      segment_id: 'one',
      target_language: 'zh',
      scenario,
      consent: true,
    });
    assertBody(scenario);
    assert.doesNotMatch(
      lastPrompt().replace(scenario, ''),
      /only the translation|without explanations|no explanations/i,
    );
    assert.doesNotMatch(lastPrompt(), /PROJECT SUNRISE/);
  }
  assert.doesNotMatch(JSON.stringify(worker.store.getMeeting(meeting.id)), /PROJECT SUNRISE/);
  const snapshot = { name: 'Team review', text: 'SCENARIO SUMMARY' };
  const other = worker.store.createMeeting({
    title: 'Review',
    language: 'en',
    refined_model_id: 'funasr-nano-int8',
    summary_template: 'review',
    summary_snapshot: snapshot,
  });
  assert.equal(other.summary_template_name, snapshot.name);
  assert.equal(other.summary_template, 'review');
  const getSnapshot = () => worker.handlers['prompts.summary-snapshot']({ meeting_id: other.id });
  assert.deepEqual({ ...getSnapshot() }, snapshot);
  assert.doesNotMatch(JSON.stringify([other, worker.store.listMeetings()]), /SCENARIO SUMMARY/);
  const generate = (extras = {}) =>
    worker.handlers['summary.generate']({
      meeting_id: other.id,
      provider: 'built-in',
      model: 'hy-mt2-1.8b-q4km',
      consent: true,
      ...extras,
    });
  await assert.rejects(generate({ template: 'weekly' }), { code: 'error.summary.no_transcript' });
  assert.equal(worker.store.summarySnapshot(other.id).text, snapshot.text);
  worker.store.saveSegment({
    meeting_id: other.id,
    segment_id: 'two',
    text: 'Launch confirmed',
    start_ms: 0,
    end_ms: 1000,
  });
  const summary = await generate();
  assertBody(snapshot.text);
  assert.doesNotMatch(lastPrompt(), /Meeting Summary|Topic Discussion|heading|bullet/);
  assert.doesNotMatch(summary.markdown, /##/);
  assert.match(summary.markdown, /Launch confirmed/);
  assert.doesNotMatch(
    requests.at(-1).prompt,
    /SCENARIO NOTES|SCENARIO TRANSLATION|PROJECT SUNRISE/,
  );
  await generate({ summary_snapshot: { name: 'Replacement', text: 'NEW SUMMARY' } });
  assert.equal(worker.store.getMeeting(other.id).summary_template_name, 'Replacement');
  await generate();
  assertBody('NEW SUMMARY');
  assert.doesNotMatch(requests.at(-1).prompt, /SCENARIO SUMMARY/);
  await generate({ template: 'weekly' });
  assert.equal(worker.store.getMeeting(other.id).summary_template, 'weekly');
  assert.ok(!worker.store.summarySnapshot(other.id));
  await generate();
  assert.doesNotMatch(requests.at(-1).prompt, /NEW SUMMARY|SCENARIO SUMMARY/);
  assert.equal(getSnapshot(), null);
  assertBody(library.templates.summary.weekly.en);
  assert.ok(
    requests.every(
      ({ prompt }) => !/OLD SUMMARY|OLD LIVE|OLD TRANSLATION|user_preferences/.test(prompt),
    ),
  );
  assert.equal(fs.readFileSync(unused, 'utf8'), sentinel);
});

test('短会议按可用上下文调整输出，超窗时仅按本次选择跳过背景', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'brevia-budget-'));
  const worker = new Worker(root, { output() {} });
  t.after(async () => {
    await worker.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  await worker.initialization;
  const requests = [];
  let serviceLimit = Infinity;
  let serviceError = 'context_length_exceeded';
  t.mock.method(global, 'fetch', async (_url, { body }) => {
    const request = JSON.parse(body);
    const prompt = request.messages[0].content;
    requests.push({ prompt, max_tokens: request.max_tokens });
    if (estimatedTokens(prompt) + request.max_tokens > serviceLimit)
      return new Response(serviceError, { status: 400 });
    const content = '- Test [[decision:S1]]';
    return Response.json({ choices: [{ message: { content } }] });
  });
  for (const [language, background, template] of [
    ['ko', '한'.repeat(1400)],
    ['ru', 'д'.repeat(1600)],
    ['zh', '会'.repeat(2000), '例'.repeat(3000)],
    ['zh', '会'.repeat(2000), '例'.repeat(4000)],
  ]) {
    const meeting = worker.store.createMeeting({
      title: 'Test',
      language,
      refined_model_id: 'test',
      meeting_context: background,
      summary_snapshot: template && { name: 'Test', text: template },
    });
    const meeting_id = meeting.id;
    worker.store.saveSegment({
      meeting_id,
      segment_id: 'one',
      text: 'Test',
      start_ms: 0,
      end_ms: 500,
    });
    const generate = (extras) =>
      worker.handlers['summary.generate']({
        provider: 'openai',
        model: 'test',
        endpoint: 'https://example.invalid/v1',
        api_key: 'fixture',
        consent: true,
        language,
        meeting_id,
        ...extras,
      });
    const before = requests.length;
    const summary = await generate();
    assert.ok(summary.markdown);
    assert.equal(requests.length, before + 1);
    const request = requests.at(-1);
    assert.ok(request.prompt.includes(background));
    if (template) assert.ok(request.prompt.includes(template));
    assert.ok(estimatedTokens(request.prompt) + request.max_tokens <= 8192);
    if (language === 'ko') {
      // 兼容服务的真实窗口小于预估，尝试分块仍容不下背景。
      serviceLimit = 4096;
      const blocked = await generate({ report_budget: true });
      assert.deepEqual(blocked, { context_exceeded: true, can_skip_background: true });
      assert.equal(requests.length, before + 3);
      assert.deepEqual(worker.store.getMeeting(meeting_id).summary.data, summary);
      await assert.rejects(generate(), { code: 'error.summary.failed' });
      const retry = await generate({ report_budget: true, skip_background: true });
      assert.ok(retry.markdown);
      assert.equal(requests.at(-1).prompt.includes(background), false);
      assert.ok(worker.store.meetingBackground(meeting_id).includes(background));
      serviceError = 'output token limit exceeded';
      await assert.rejects(generate({ report_budget: true }), { code: 'error.summary.failed' });
      serviceLimit = Infinity;
    }
    if (template?.length !== 4000) continue;
    const small = { context_size: 6500, report_budget: true };
    const blocked = await generate(small);
    assert.equal(blocked.context_exceeded, true);
    assert.equal(blocked.context_size, small.context_size);
    assert.ok(blocked.required_tokens > blocked.context_size);
    assert.equal(blocked.can_skip_background, true);
    await assert.rejects(generate({ context_size: small.context_size }), {
      code: 'error.summary.failed',
    });
    assert.equal(requests.length, before + 1);
    const retry = await generate({ ...small, skip_background: true });
    assert.ok(retry.markdown);
    assert.equal(requests.at(-1).prompt.includes(background), false);
    assert.ok(requests.at(-1).prompt.includes(template));
    assert.ok(worker.store.meetingBackground(meeting_id).includes(background));
    assert.equal((await generate({ ...small, context_size: 3000 })).can_skip_background, false);
  }
});

test('prompt optimization is opt-in, isolated from saved prompts and returns only a bounded draft', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'brevia-optimize-'));
  const requests = [];
  let result = 'Name a responsible person only if stated.';
  fs.writeFileSync(path.join(root, 'model.gguf'), 'fixture');
  const worker = new Worker(root, {
    output: () => {},
    engineFactory: () => ({
      async request(type, payload) {
        if (type === 'llama.generate') requests.push(payload);
        return { text: result };
      },
      close() {},
    }),
  });
  t.after(async () => {
    await worker.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  await worker.initialization;
  worker.models.isReady = () => true;
  worker.models.path = () => root;
  const saved = path.join(root, 'prompt-templates.json');
  const untouched = JSON.stringify([
    { kind: 'ai_note', name: 'Private', text: 'Private preference' },
  ]);
  fs.writeFileSync(saved, untouched);
  const optimize = worker.handlers['prompts.optimize'];
  const payload = {
    provider: 'built-in',
    model: 'qwen3.5-2b-q4km',
    kind: 'summary',
    text: 'Show owners',
    consent: true,
  };
  await assert.rejects(optimize({ ...payload, consent: false }), {
    code: 'error.sharing_not_confirmed',
  });
  await assert.rejects(optimize({ ...payload, text: ' ' }));
  assert.equal(requests.length, 0);
  assert.deepEqual(await optimize({ ...payload, model: 'silero-vad' }), {
    configuration_required: true,
  });
  const first = optimize(payload);
  await assert.rejects(optimize(payload), { code: 'error.tasks.running' });
  assert.deepEqual(await first, { text: result });
  assert.match(requests[0].prompt, /Show owners/);
  assert.doesNotMatch(requests[0].prompt, /Private preference|<transcript>/);
  assert.equal(requests[0].require_complete, true);
  for (result of ['', 'a'.repeat(4001)]) await assert.rejects(optimize(payload));
  assert.equal(fs.readFileSync(saved, 'utf8'), untouched);
});
