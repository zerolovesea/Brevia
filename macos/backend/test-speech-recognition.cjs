const assert = require('node:assert/strict');
const { test } = require('node:test');

const { createRecognitionPlan } = require('./speech-recognition.cjs');
const { preservesEntities } = require('./speech-quantities.cjs');

async function review(first, retry) {
  const warnings = [];
  const plan = createRecognitionPlan(
    {
      models: { get: () => ({ kind: 'qwen3', files: ['model'] }), path: () => '/models' },
      settings: { vad: { default: {} }, live_asr: {} },
      store: { asrTermOptions: () => ({}) },
      emit: (type, payload) => warnings.push([type, payload.code]),
    },
    { id: 'test', language: 'zh', refined_model_id: 'model' },
  );
  const replies = [first, retry];
  const { decode } = await plan.load({
    async request(type) {
      if (type === 'asr.load') return { max_speech_seconds: 20 };
      assert.equal(type, 'asr.decode');
      return { text: replies.shift() };
    },
  });
  const pcm = Buffer.alloc(2000 * 32, 7).toString('base64');
  const result = await decode(pcm, { startMs: 0, speechStartMs: 400, speechEndMs: 1600 });
  assert.equal(replies.length, 0);
  return { text: result.text, warnings };
}

test('中文重试新增金额、移除数量或只替换币种时保留首稿并提醒回听', async () => {
  for (const [first, retry] of [
    ['감사합니다.', '好的，明天付款500万元。'],
    ['감사합니다.', '好的，明天付款五百万元。'],
    ['감사합니다.', '好的，明天付款五十美元。'],
    ['현재 매출은 10万美元 입니다.', '当前收入10万欧元。'],
    ['현재 매출은 10万美元 입니다.', '当前收入十万元。'],
    ['현재 매출은 10万美元 입니다.', '目前收入已经确认。'],
    ['현재 매출은 10万美元 입니다.', '当前收入10万美元，明天再付20万元。'],
  ]) {
    assert.deepEqual(await review(first, retry), {
      text: first,
      warnings: [['worker.warning', 'error.asr.language_mismatch']],
    });
  }
});

test('语言复核允许全角、数字分组和明确币种的等值写法', async () => {
  for (const [first, retry] of [
    ['현재 매출은 １０ 萬 美元 입니다.', '当前收入 USD 100,000.00。'],
    ['현재 매출은 10万美元 입니다.', '当前收入十万美元。'],
    ['현재 매출은 ５만원 입니다.', '当前收入五万韩元。'],
    ['현재 매출은 10,000.5 EUR 입니다.', '当前收入为 €10000.50。'],
    ['テストは F-35 で １２ 回です。', '测试 F-35 共 12 次。'],
  ])
    assert.deepEqual(await review(first, retry), { text: retry, warnings: [] });
});

test('数量按出现顺序双向比对，保留符号、计量维度和精确数值', () => {
  for (const [source, candidate] of [
    ['10万美元、20万欧元', '20万欧元、10万美元'],
    ['10万美元、20万欧元', '10万欧元、20万美元'],
    ['10万新加坡元', '10万瑞士法郎'],
    ['人民币 10万', '10万美元'],
    ['12万元/人', '12万元/台'],
    ['−10%', '10%'],
    ['+10%', '−10%'],
    ['10个百分点', '10%'],
    ['10,000元', '10,000美元'],
    ['10,000元', '10万元'],
    ['20件', '20次'],
    ['5千克', '5000'],
    ['10%、10%', '10%'],
    ['5.01亿美元', '5.1亿美元'],
    ['9007199254740992元', '9007199254740993元'],
    ['F-35', '35'],
    ['API 10 GB', '10 GB'],
    ['010', '10'],
    ['¥100', '100美元'],
  ]) {
    assert.equal(preservesEntities(source, candidate), false, source + ' / ' + candidate);
    if (!source.startsWith('API'))
      assert.equal(preservesEntities(candidate, source), false, candidate + ' / ' + source);
  }
  for (const [source, candidate] of [
    ['10万元', '人民币100,000元'],
    ['−１０％', '- 10 %'],
    ['100000 USD', '0.1 million dollars'],
    ['10万日元', 'JPY 100000'],
    ['0.01万元', '100 CNY'],
    ['١٠٠٫٥٠ EUR', '€100.50'],
    ['５公斤', '5 kg'],
    ['5千米', '5公里'],
    ['10万千克', '100000公斤'],
    ['12万元/人', '120000元每人'],
    ['API F-35', 'api F-35'],
  ])
    assert.equal(preservesEntities(source, candidate), true, source + ' / ' + candidate);
});
