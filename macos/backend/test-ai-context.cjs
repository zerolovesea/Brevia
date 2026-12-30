const { test } = require('node:test');
const assert = require('node:assert/strict');
const { contextSize, fitTerms, generationBudget } = require('./ai-context.cjs');
const { translator, translationParts } = require('./translation.cjs');
const { estimatedTokens } = require('./summary-facts.cjs');
const { translationPrompt } = require('./prompts.cjs');
const { supportedNote, groundedRevision } = require('./statement-evidence.cjs');
const { checkedText } = require('./polish-check.cjs');
const { complete } = require('./llm-client.cjs');

test('同一连接的显式窗口优先，内置服务受模型目录限制，不从相似名称推断大窗口', () => {
  const models = { catalog: new Map([['local', { context_size: 4096 }]]) };
  assert.equal(contextSize({ model: 'deepseek-v4.1-flash' }), 65536);
  assert.equal(contextSize({ model: 'private-deepseek-v4.1-flash' }), 8192);
  assert.equal(contextSize({ model: 'DeepSeek-V4-Pro-0813', context_size: 4096 }), 4096);
  assert.equal(contextSize({ model: 'Qwen3-Next-80B-A3B-Instruct' }), 32768);
  assert.equal(
    contextSize({ provider: 'built-in', model_id: 'local', context_size: 8192 }, models),
    4096,
  );
  assert.equal(
    contextSize({ provider: 'built-in', model: 'local', context_size: 2048 }, models),
    2048,
  );
  assert.equal(generationBudget(1024, 'x'.repeat(2000), 256), 0);
});

test('术语按完整 JSON 留量，别名优先，长释义放不下也保留后面的短词', () => {
  const terms = [
    { original: '屏幕', name: '屏幕', meaning: 'a'.repeat(3000) },
    { original: '手机', name: '手机', meaning: '移动电话' },
    { original: 'R Y', name: 'ROI', meaning: '引号"换行\n和表情🌱' },
  ];
  const full = fitTerms(terms, 220);
  assert.deepEqual(
    full.entries.map((e) => e[0]),
    ['R Y', '手机'],
  );
  for (let i = 0; i < 350; i++) assert.ok(estimatedTokens(fitTerms(terms, i).text) <= i);
  assert.deepEqual(fitTerms(terms, 0), { text: '', entries: [] });
});

test('长句翻译保留数字、单词、换行和字素，整段响应超限只拆当前块', async () => {
  const seen = [];
  const worker = {
    store: {
      glossaryContext: (m, s) => {
        assert.equal(m.id, 'm');
        return s.includes('供应线')
          ? [{ original: '供应线', name: '供应链', meaning: '已核实' }]
          : [];
      },
    },
  };
  let fail = false;
  const translate = translator(worker, async (options, prompt) => {
    assert.ok(estimatedTokens(prompt) + options.max_tokens + 128 <= options.context_size);
    assert.equal(options.require_complete, true);
    const source = prompt.slice(
      prompt.indexOf('\n\n', prompt.indexOf('Translate the following text')) + 2,
    );
    assert.equal(prompt.includes('已核实'), source.includes('供应线'));
    if (!fail) {
      fail = true;
      throw Object.assign(new Error('output limit'), { modelFailure: 'output' });
    }
    seen.push(source);
    return source;
  });
  for (const source of [
    '会议记录'.repeat(299) + '价格32.7元' + '后文'.repeat(123),
    'A'.repeat(1199) + '32.7' + 'B'.repeat(1240),
    '供应线\\\n'.repeat(490),
    '🧑‍🔧'.repeat(300) + '结束',
  ]) {
    seen.length = 0;
    const result = await translate(source, 'en', undefined, { meeting: { id: 'm' } });
    assert.equal(result, source.trim());
    assert.equal(seen.join(''), source);
    assert.ok(seen.length > 1);
    if (source.includes('32.7')) assert.ok(seen.some((s) => s.includes('32.7')));
    assert.ok(seen.every((s) => !s.startsWith('\u200d') && !s.endsWith('\u200d')));
  }
  const raw = 'abc 3.5\n'.repeat(40);
  assert.equal(translationParts(raw, 64).join(''), raw);
  const standalone = translator(worker, async (_, prompt) => {
    assert.equal(prompt, translationPrompt('供应线', 'en'));
    return 'supply';
  });
  assert.equal(await standalone('供应线', 'en'), 'supply');
});

test('语气、归属、因果方向的约束在笔记、润色和术语复核之间一致', () => {
  for (const [source, bad] of [
    ['RY停服导致订单延期', '订单延期导致RY停服'],
    ['RY让系统延期', '系统延期导致RY'],
    ['RY异常让订单延期', '订单延期导致RY异常'],
    ['RY异常导致订单延期', '订单延期使RY异常'],
    ['本周RY因为支付失败导致流失', '本周RY因为流失导致支付失败'],
    ['RY变更由张三提交', 'RY变更由李四提交'],
    ['订单还没上线，用户已通知', '订单已上线，用户还没通知'],
    ['李四负责对账', '张三负责对账'],
    ['资料由运营组发给商务部', '资料由商务部发给运营组'],
    ['底层资料到时候发给前端的商务', '底层资料将由前端商务提供'],
    ['下周五提交', '下周六提交'],
    ['约300万台', '约300万份'],
    ['甲部门预算500万元，乙部门预算800万元', '甲部门预算800万元，乙部门预算500万元'],
    ['甲部门预算500万元，乙部门预算800万元', '乙部门预算500万元，甲部门预算800万元'],
    ['两批货的合同已签', '三批货的合同已签'],
    ['每月300元', '每年300元'],
    ['日预算每人300', '月预算每人300'],
    ['预计日投放500万条', '预计月投放500万条'],
  ]) {
    assert.equal(supportedNote(bad, [source], false), false, source);
    assert.equal(checkedText(source, bad), source);
    assert.equal(groundedRevision(source, bad, [source]), false);
  }
  assert.equal(
    groundedRevision('RY费用按月结算', 'RY费用按月结算，已经签约', ['RY费用按月结算']),
    false,
  );
  assert.equal(
    groundedRevision('收到RY后再启动部署', '立即启动部署，收到RY', ['收到RY后再启动部署']),
    false,
  );
  assert.equal(
    groundedRevision('RY为1.2。', 'RY为1.2，尚未确定扩大投放。', [
      'RY为1.2，还没确定是否扩大投放。',
    ]),
    true,
  );
});

test('服务明确拒绝采样参数才移除它重试，出现鉴权错误立即停止', async (t) => {
  const calls = [];
  const config = {
    provider: 'openai',
    model: 'test',
    endpoint: 'https://example.invalid',
    temperature: 0,
  };
  t.mock.method(globalThis, 'fetch', async (_url, opts) => {
    calls.push(JSON.parse(opts.body));
    if (calls.length === 1)
      return new Response('Unsupported parameter: temperature', { status: 400 });
    if (calls.length === 2) return Response.json({ choices: [{ message: { content: 'ok' } }] });
    return new Response('temperature unsupported: context too long', { status: 401 });
  });
  assert.equal(await complete(config, 'example'), 'ok');
  assert.equal(calls[0].temperature, 0);
  assert.equal(Object.hasOwn(calls[1], 'temperature'), false);
  await assert.rejects(complete(config, 'example'), (e) => e.modelFailure === 'authentication');
  assert.equal(calls.length, 3);
});

test('请求初次发送、同域跳转和兼容性重试前均核对输入权限', async (t) => {
  for (const redirect of [false, true])
    await t.test(redirect ? 'redirect' : 'retry', async (t) => {
      let allowed = true,
        count = 0;
      t.mock.method(globalThis, 'fetch', async () => {
        count++;
        allowed = false;
        return redirect
          ? new Response(null, { status: 307, headers: { location: '/elsewhere' } })
          : new Response('Unsupported parameter: temperature', { status: 400 });
      });
      const guard = () => {
        if (!allowed) throw new Error('inputs changed');
      };
      await assert.rejects(
        complete(
          {
            provider: 'openai',
            model: 'model',
            endpoint: 'https://example.invalid',
            temperature: 0.1,
          },
          'sample',
          { guard },
        ),
        /inputs changed/,
      );
      assert.equal(count, 1);
    });
});
