const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { ModelManager, modelSupportsLanguage } = require('./models.cjs');
const { attachRecording } = require('./worker-session.cjs');

for (const platform of ['darwin', 'win32', 'linux']) {
  test(`${platform}: ASR catalog, downloads and legacy recording use the platform engine`, async (t) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'brevia-platform-models-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const models = new ModelManager(root, () => {}, { platform });
    if (platform === 'linux') {
      const cuda = new ModelManager(root, () => {}, { platform, linuxBackend: 'cuda' });
      assert.deepEqual(models.recognitionDevice(), { device: 'cpu' });
      assert.deepEqual(cuda.recognitionDevice(), { device: 'gpu' });
      assert.equal(cuda.device().asr_backend, 'mlx-cuda');
    }
    const asr = models.list().filter((model) => model.capabilities.transcription && !model.retired);
    assert.ok(asr.length);
    assert.ok(
      asr.every((model) =>
        platform !== 'win32'
          ? model.runtime === 'mlx-audio'
          : model.runtime.startsWith('sherpa-onnx'),
      ),
    );
    for (const [family, name] of [
      ['funasr-nano', 'Fun-ASR-Nano'],
      ['qwen3-asr-0.6b', 'Qwen3-ASR 0.6B'],
      ['parakeet-tdt-0.6b-v3', 'Parakeet TDT 0.6B v3'],
    ]) {
      const matches = asr.filter((model) => model.id.startsWith(family));
      assert.equal(matches.length, 1);
      assert.equal(matches[0].name, name);
    }
    const optional = [
      ['parakeet-tdt-110m-int8', 'win32', false],
      ['parakeet-redux-int8', 'win32', true],
      ['parakeet-ultra-int8', 'win32', true],
      ['nemotron-unified-0.6b-mlx', 'darwin', false],
    ];
    for (const [id, owner, autoLanguage] of optional) {
      assert.equal(models.isKnown(id), platform === owner);
      if (platform !== owner) continue;
      const model = models.get(id);
      assert.deepEqual(model.stages, ['refined']);
      assert.equal(modelSupportsLanguage(model, 'en'), true);
      assert.equal(modelSupportsLanguage(model, 'zh'), false);
      assert.equal(modelSupportsLanguage(model, 'auto'), autoLanguage);
      assert.notEqual(models.defaultModel('en'), id);
    }
    assert.ok(models.get('silero-vad').runtime.startsWith('sherpa-onnx'));
    const foreign = platform !== 'win32' ? 'funasr-nano-int8' : 'funasr-nano-mlx';
    assert.equal(models.isKnown(foreign), false);
    await assert.rejects(models.install(foreign), /Unknown model/);
    const worker = { models };
    attachRecording(worker);
    const value = worker.sentencePayload({ language: 'zh', refined_model_id: foreign });
    assert.equal(
      value.refined_model_id,
      platform !== 'win32' ? 'funasr-nano-mlx' : 'funasr-nano-int8',
    );
    assert.throws(
      () => worker.sentencePayload({ refined_model_id: 'unknown-model' }),
      /Unknown model/,
    );
    const source = platform !== 'win32' ? 'qwen3-asr-0.6b-int8' : 'qwen3-asr-0.6b-mlx';
    const target = platform !== 'win32' ? 'qwen3-asr-0.6b-mlx' : 'qwen3-asr-0.6b-int8';
    assert.equal(
      worker.sentencePayload({ language: 'zh', refined_model_id: source }).refined_model_id,
      target,
    );
    assert.equal(models.defaultModel('en', source), target);
    const retired = worker.sentencePayload({
      language: 'zh',
      refined_model_id: 'fireredasr2-aed-mlx',
    });
    assert.equal(models.get(retired.refined_model_id).retired, undefined);

    models.missing = () => [];
    worker.settings = { vad: { default: { max_speech_duration: 20 } }, live_asr: {} };
    worker.store = { asrTermOptions: () => ({}) };
    for (const [kind, language, expected] of [
      ['funasr-nano', 'zh', 'zh'],
      ...(platform === 'win32' ? [] : [['whisper', 'zh', 'zh']]),
      ['qwen3', 'zh', 'Chinese'],
      ['qwen3', 'ar', 'Arabic'],
      ['qwen3', 'auto', 'auto'],
    ]) {
      const model = asr.find((m) => m.kind === kind);
      const loads = [];
      worker.newEngine = (runtime) => ({
        async request(type, payload) {
          loads.push([runtime, type, payload.kind, payload.language]);
          if (platform === 'linux') assert.equal(payload.device, 'cpu');
          return {};
        },
      });
      await worker.loadRecognition(
        worker.sentencePayload({ language, refined_model_id: model.id }),
      );
      assert.deepEqual(loads, [[model.runtime, 'asr.load', kind, expected]]);
    }
  });
}

test('model archive installation reserves space for both download and unpacked weights', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'brevia-model-space-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const models = new ModelManager(root, () => {}, { platform: 'win32' });
  const id = 'parakeet-redux-int8';
  t.mock.method(fs, 'statfsSync', () => ({ bavail: 750000, bsize: 1000 }));
  const download = t.mock.method(models, 'downloadFile', async () => {
    throw new Error('unexpected download');
  });
  await assert.rejects(models.install(id), /Insufficient disk space/);
  assert.equal(download.mock.callCount(), 0);
});

test('standalone Gemma weights reserve one copy on disk before download', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'brevia-model-space-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const models = new ModelManager(root, () => {}, { platform: 'darwin' });
  const id = 'gemma-4-e4b-q4_0';
  t.mock.method(fs, 'statfsSync', () => ({ bavail: 6000000, bsize: 1000 }));
  const download = t.mock.method(models, 'downloadFile', async () => {
    throw new Error('stopped before transfer');
  });
  await assert.rejects(models.install(id), /stopped before transfer/);
  assert.equal(download.mock.callCount(), 1);
});
