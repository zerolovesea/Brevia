import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { EventEmitter, once } from 'node:events';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import {
  lstat,
  mkdir,
  mkdtemp,
  open,
  readFile,
  readdir,
  realpath,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { constants } from 'node:fs';
import { copyFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Writable } from 'node:stream';
import { pathToFileURL } from 'node:url';

await import('./test-markdown-workflow.mjs');

const require = createRequire(import.meta.url);
const {
  applyPendingMove,
  currentDirectory,
  readLocation,
  recordingsDirectory,
  setFirstRunDirectories,
} = require('./model-location');
const modelLocationRoot = await mkdtemp(path.join(tmpdir(), 'brevia-model-location-'));
try {
  const data = path.join(modelLocationRoot, 'data');
  const oldModels = path.join(data, 'models');
  const newModels = path.join(modelLocationRoot, 'external-models');
  await mkdir(oldModels, { recursive: true });
  await mkdir(path.join(data, 'meetings'));
  await mkdir(newModels);
  await writeFile(path.join(oldModels, 'model.gguf'), 'model data');
  const oldRealPath = await realpath(oldModels);
  const newRealPath = await realpath(newModels);
  const dottedChild = path.join(oldModels, '..archive');
  await mkdir(dottedChild);
  await assert.rejects(setFirstRunDirectories(data, { models: dottedChild }), /outside/);
  await rm(dottedChild, { recursive: true });
  await assert.rejects(setFirstRunDirectories(data, { models: data }), /folders must be separate/);
  await assert.rejects(
    setFirstRunDirectories(data, { recordings: oldModels }),
    /folders must be separate/,
  );
  await setFirstRunDirectories(data, { models: newModels });
  assert.equal(currentDirectory(data), oldRealPath, 'model directory changes only after migration');
  await writeFile(path.join(newModels, 'foreign-file'), 'keep');
  await assert.rejects(applyPendingMove(data), /no longer empty/);
  assert.equal(await readFile(path.join(oldModels, 'model.gguf'), 'utf8'), 'model data');
  await rm(path.join(newModels, 'foreign-file'));
  assert.equal(
    readLocation(data).pending,
    undefined,
    'failed moves cannot later commit a stale copy',
  );
  await setFirstRunDirectories(data, { models: newModels });
  await mkdir(`${newModels}.brevia-migration`);
  await writeFile(path.join(`${newModels}.brevia-migration`, 'keep'), 'not ours');
  await assert.rejects(applyPendingMove(data), /staging folder already exists/);
  assert.equal(
    await readFile(path.join(`${newModels}.brevia-migration`, 'keep'), 'utf8'),
    'not ours',
  );
  await rm(`${newModels}.brevia-migration`, { recursive: true });
  await setFirstRunDirectories(data, { models: newModels });
  await applyPendingMove(data);
  assert.equal(currentDirectory(data), newRealPath);
  assert.equal(await readFile(path.join(newModels, 'model.gguf'), 'utf8'), 'model data');
  assert.deepEqual(readLocation(data), { current: newRealPath });
  await assert.rejects(readFile(path.join(oldModels, 'model.gguf')), { code: 'ENOENT' });

  const freshData = path.join(modelLocationRoot, 'fresh-data');
  const chosenModels = path.join(modelLocationRoot, 'chosen-models');
  const chosenRecordings = path.join(modelLocationRoot, 'chosen-recordings');
  await mkdir(path.join(freshData, 'models'), { recursive: true });
  await mkdir(path.join(freshData, 'meetings'));
  await mkdir(chosenModels);
  await mkdir(chosenRecordings);
  await writeFile(path.join(freshData, 'meetings', 'existing-recording'), 'keep');
  assert.equal(
    await setFirstRunDirectories(freshData, { models: chosenModels, recordings: chosenRecordings }),
    true,
  );
  assert.equal(
    recordingsDirectory(freshData),
    await realpath(path.join(freshData, 'meetings')),
    'recordings remain at the source until copied',
  );
  await applyPendingMove(freshData);
  assert.equal(currentDirectory(freshData), await realpath(chosenModels));
  assert.equal(recordingsDirectory(freshData), await realpath(chosenRecordings));
  assert.equal(await readFile(path.join(chosenRecordings, 'existing-recording'), 'utf8'), 'keep');
  await assert.rejects(readFile(path.join(freshData, 'meetings', 'existing-recording')), {
    code: 'ENOENT',
  });

  // The other partition may be managed by an environment variable.
  const externalModels = path.join(modelLocationRoot, 'env-models');
  const nextRecordings = path.join(modelLocationRoot, 'next-recordings');
  await mkdir(externalModels);
  await mkdir(nextRecordings);
  await writeFile(path.join(externalModels, 'model'), 'external');
  await setFirstRunDirectories(
    freshData,
    { models: externalModels, recordings: nextRecordings },
    { models: externalModels },
  );
  await applyPendingMove(freshData);
  assert.equal(currentDirectory(freshData), await realpath(chosenModels));
  assert.equal(await readFile(path.join(nextRecordings, 'existing-recording'), 'utf8'), 'keep');

  // A completed but unpublished staging copy must be rebuilt from the latest source.
  const retryModels = path.join(modelLocationRoot, 'retry-models');
  await mkdir(retryModels);
  await setFirstRunDirectories(data, { models: retryModels });
  await mkdir(`${retryModels}.brevia-migration`);
  await writeFile(
    path.join(`${retryModels}.brevia-migration`, '.brevia-models-migration'),
    newRealPath,
  );
  await writeFile(path.join(newModels, 'new-after-failure'), 'latest');
  await rm(retryModels, { recursive: true });
  await applyPendingMove(data);
  assert.equal(await readFile(path.join(retryModels, 'new-after-failure'), 'utf8'), 'latest');

  // A disconnected destination must never trigger deletion of the surviving source.
  const cleanupSource = path.join(modelLocationRoot, 'cleanup-source');
  await mkdir(cleanupSource);
  await writeFile(path.join(cleanupSource, 'keep'), 'only copy');
  await writeFile(
    path.join(data, 'models-location.json'),
    JSON.stringify({ current: path.join(modelLocationRoot, 'offline'), cleanup: cleanupSource }),
  );
  await assert.rejects(applyPendingMove(data), { code: 'ENOENT' });
  assert.equal(await readFile(path.join(cleanupSource, 'keep'), 'utf8'), 'only copy');
  const restored = path.join(modelLocationRoot, 'offline');
  await mkdir(restored);
  await writeFile(path.join(restored, '.brevia-models-migration'), cleanupSource);
  await writeFile(path.join(restored, 'keep'), 'different');
  await applyPendingMove(data);
  assert.equal(readLocation(data).cleanup, undefined);
  assert.equal(await readFile(path.join(cleanupSource, 'keep'), 'utf8'), 'only copy');
  await writeFile(path.join(restored, 'keep'), 'only copy');
  await writeFile(
    path.join(data, 'models-location.json'),
    JSON.stringify({ current: cleanupSource, pending: restored }),
  );
  await writeFile(path.join(restored, '.brevia-models-migration'), cleanupSource);
  await writeFile(path.join(cleanupSource, 'added'), 'keep this too');
  await assert.rejects(applyPendingMove(data), { code: 'ENOENT' });
  assert.equal(await readFile(path.join(cleanupSource, 'added'), 'utf8'), 'keep this too');
  assert.equal(await readFile(path.join(cleanupSource, 'keep'), 'utf8'), 'only copy');

  const racingData = path.join(modelLocationRoot, 'racing-data');
  const racingTarget = path.join(modelLocationRoot, 'racing-target');
  await mkdir(path.join(racingData, 'models'), { recursive: true });
  await mkdir(racingTarget);
  await writeFile(path.join(racingData, 'models', 'model'), 'keep source');
  await setFirstRunDirectories(racingData, { models: racingTarget });
  const fsPromises = require('node:fs/promises');
  const racingModule = { exports: {} };
  runInNewContext(await readFile(new URL('./model-location.js', import.meta.url), 'utf8'), {
    module: racingModule,
    require: (name) =>
      name === 'node:fs/promises'
        ? {
            ...fsPromises,
            rmdir: async (directory) => {
              await writeFile(path.join(directory, 'user-file'), 'keep target');
              return fsPromises.rmdir(directory);
            },
          }
        : require(name),
  });
  await assert.rejects(racingModule.exports.applyPendingMove(racingData), { code: 'ENOTEMPTY' });
  assert.equal(await readFile(path.join(racingTarget, 'user-file'), 'utf8'), 'keep target');
  assert.equal(await readFile(path.join(racingData, 'models', 'model'), 'utf8'), 'keep source');

  await rm(path.join(racingTarget, 'user-file'));
  await setFirstRunDirectories(racingData, { models: racingTarget });
  const disappearingCopy = { exports: {} };
  runInNewContext(await readFile(new URL('./model-location.js', import.meta.url), 'utf8'), {
    module: disappearingCopy,
    require: (name) =>
      name === './main-logic'
        ? {
            writeAtomicFile: async (file, contents) => {
              await require(name).writeAtomicFile(file, contents);
              if (JSON.parse(contents).cleanup)
                await rm(path.join(racingTarget, 'model'), { force: true });
            },
          }
        : require(name),
  });
  await assert.rejects(disappearingCopy.exports.applyPendingMove(racingData), { code: 'ENOENT' });
  assert.equal(readLocation(racingData).current, await realpath(path.join(racingData, 'models')));
  assert.equal(readLocation(racingData).cleanup, undefined);
  assert.equal(await readFile(path.join(racingData, 'models', 'model'), 'utf8'), 'keep source');
} finally {
  await rm(modelLocationRoot, { recursive: true, force: true });
}
const {
  audioFileURL,
  createLogWriter,
  isNewerVersion,
  logText,
  requiredModelsFrom,
  workerError,
  workerLogLevel,
  writeAtomicFile,
  migrateLegacyData,
} = require('./main-logic');
assert.equal(workerLogLevel('{"type":"log","message":"Model loaded: model.gguf"}'), 'INFO');
assert.equal(workerLogLevel('Overflow! Original data is copied. No data loss!'), 'WARNING');
assert.equal(workerLogLevel('{"type":"worker.warning","message":"No speakers found"}'), 'WARNING');

const logRoot = await mkdtemp(path.join(tmpdir(), 'brevia-log-'));
try {
  const file = path.join(logRoot, 'brevia.log');
  const log = createLogWriter(() => file);
  const circular = {};
  circular.self = circular;
  assert.equal(logText(circular), '[unserializable]');
  assert.equal(logText(undefined), 'undefined');
  const error = new Error('fallback');
  error.stack = {};
  assert.equal(logText(error), 'fallback');
  error.message = null;
  assert.equal(logText(error), '[unserializable]');
  await writeFile(file, 'x'.repeat(10 * 1024 * 1024));
  await Promise.all([log('INFO', 'first'), log('WARNING', 'second')]);
  assert.equal((await lstat(file + '.1')).size, 10 * 1024 * 1024);
  if (process.platform !== 'win32') assert.equal((await lstat(file)).mode & 0o077, 0);
  assert.match(await readFile(file, 'utf8'), /\[INFO\] first\n.*\[WARNING\] second\n$/);
  const noisy = '界'.repeat(70000);
  await Promise.all(Array.from({ length: 100 }, () => log('ERROR', noisy)));
  const result = await readFile(file, 'utf8');
  assert.ok(Buffer.byteLength(result) < 256 * 1024);
  assert.match(result, /\[truncated\]/);
  assert.match(result, /Skipped \d+ log messages/);
  await log('INFO', 'recovered');
  assert.match(await readFile(file, 'utf8'), /\[INFO\] recovered\n$/);
} finally {
  await rm(logRoot, { recursive: true, force: true });
}

const audioRoot = await mkdtemp(path.join(tmpdir(), 'brevia-audio-'));
try {
  const recordings = path.join(audioRoot, 'external-recordings');
  const profiles = path.join(audioRoot, 'data', 'speaker-profiles');
  await mkdir(recordings);
  await mkdir(profiles, { recursive: true });
  const outside = path.join(audioRoot, 'private.txt');
  await writeFile(outside, 'private');
  for (const directory of [recordings, profiles]) {
    const audio = path.join(directory, 'recording.wav');
    await writeFile(audio, 'audio');
    assert.equal(
      await audioFileURL(audio, [recordings, profiles]),
      pathToFileURL(await realpath(audio)).href,
    );
  }
  await assert.rejects(audioFileURL(outside, [recordings, profiles]), /Invalid audio path/);
  await assert.rejects(audioFileURL(recordings, [recordings, profiles]), /Invalid audio path/);
  await symlink(
    audioRoot,
    path.join(recordings, 'escape'),
    process.platform === 'win32' ? 'junction' : 'dir',
  );
  await assert.rejects(
    audioFileURL(path.join(recordings, 'escape', 'private.txt'), [recordings, profiles]),
    /Invalid audio path/,
  );
} finally {
  await rm(audioRoot, { recursive: true, force: true });
}

const windowsLogic = { exports: {} };
runInNewContext(await readFile(new URL('./main-logic.js', import.meta.url), 'utf8'), {
  module: windowsLogic,
  require: (name) =>
    name === 'node:path'
      ? path.win32
      : name === 'node:fs/promises'
        ? { realpath: async (value) => value }
        : require(name),
});
await windowsLogic.exports.audioFileURL('c:\\users\\ALICE\\brevia\\meetings\\a.wav', [
  'C:\\Users\\Alice\\brevia\\meetings',
]);
await assert.rejects(
  windowsLogic.exports.audioFileURL('D:\\Recordings-other\\a.wav', ['D:\\Recordings']),
  /Invalid audio path/,
);

assert.equal(isNewerVersion('v1.0.6', '1.0.5'), true);
assert.equal(isNewerVersion('1.0.5', '1.0.5'), false);
assert.equal(isNewerVersion('1.0.4', '1.0.5'), false);

// 纪要配置只认 version 2：旧的 {models, active, sequence} 结构不再迁移，一律当作未配置。
const { z } = require('zod');
const mainSource = (await readFile(new URL('./main.js', import.meta.url), 'utf8')).replace(
  /\r\n/g,
  '\n',
);
// 权限申请和设置跳转是两个独立的用户操作；不启动录音或弹出真实系统授权。
{
  const source = mainSource.slice(
    mainSource.indexOf("  handleIpc('permissions.status'"),
    mainSource.indexOf("  handleIpc('app.initialize'"),
  );
  const handlers = new Map();
  const requests = [];
  const opened = [];
  let finishRequest;
  let requestError;
  const nativeAudio = {
    query(command) {
      requests.push(command);
      if (requestError) return Promise.reject(requestError);
      if (command === 'permissions') return { screen: 'denied' };
      return new Promise((resolve) => {
        finishRequest = resolve;
      });
    },
  };
  const context = {
    handleIpc: (name, handler) => handlers.set(name, handler),
    nativeAudio,
    process: { platform: 'darwin' },
    supportsSystemAudio: () => true,
    shell: {
      openExternal: async (url) => {
        opened.push(url);
      },
    },
  };
  runInNewContext(source, context);
  assert.deepEqual(requests, [], 'registering handlers must not ask for permission');
  assert.deepEqual(await handlers.get('permissions.status')(), { screen: 'denied' });
  requests.length = 0;
  assert.equal(await handlers.get('permissions.open-screen-settings')(), true);
  assert.equal(await handlers.get('permissions.open-microphone-settings')(), true);
  assert.deepEqual(requests, [], 'opening Settings must not also request permission');
  assert.deepEqual(opened, [
    'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture',
    'x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone',
  ]);
  const first = handlers.get('permissions.request-screen')();
  assert.equal(handlers.get('permissions.request-screen')(), first);
  assert.deepEqual(requests, ['request-screen'], 'concurrent clicks share one native prompt');
  finishRequest(false);
  assert.equal(await first, false, 'denial remains denial instead of claiming success');
  const second = handlers.get('permissions.request-screen')();
  finishRequest(true);
  assert.equal(await second, true);
  assert.equal(requests.length, 2, 'a later explicit request can retry');
  requestError = new Error('native helper unavailable');
  await assert.rejects(handlers.get('permissions.request-screen')(), requestError);
  requestError = undefined;
  const retry = handlers.get('permissions.request-screen')();
  finishRequest(true);
  assert.equal(await retry, true, 'failed requests release the pending guard');
  context.shell.openExternal = async () => {
    throw new Error('settings unavailable');
  };
  await assert.rejects(handlers.get('permissions.open-screen-settings')(), /settings unavailable/);
  await assert.rejects(
    handlers.get('permissions.open-microphone-settings')(),
    /settings unavailable/,
  );
}
// 旧的跨网配置不能影响局域网服务启停。
{
  const { MobileServer } = require('./mobile-server');
  const start = mainSource.indexOf(
    '\n  try {\n',
    mainSource.indexOf('mobileServer = new MobileServer'),
  );
  const startup = mainSource.slice(
    start + '\n  try {\n'.length,
    mainSource.indexOf('\n  } catch', start),
  );
  const directory = await mkdtemp(path.join(tmpdir(), 'brevia-mobile-startup-'));
  try {
    await writeFile(path.join(directory, 'remote.json'), '{');
    for (const enabled of [true, false]) {
      await writeFile(path.join(directory, 'config.json'), JSON.stringify({ enabled }));
      const server = new MobileServer({ directory, advertise: false, port: 0 });
      try {
        await runInNewContext(`(async()=>{${startup}})()`, { mobileServer: server });
        assert.equal(server.status().enabled, enabled);
      } finally {
        await server.disable();
      }
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
// 文件预选不会导入会议；重试和取消仍走原有后端调用边界。
const importHandlers = new Map();
const importRequests = [];
let importDialogCount = 0;
let importDialogResult = { canceled: false, filePaths: ['/tmp/picked.wav'] };
let importSize = 64;
let importIsFile = true;
let importFails = false;
runInNewContext(
  mainSource.slice(
    mainSource.indexOf('const selectedImportAudio = new Map();'),
    mainSource.indexOf("handleIpc('meeting.audio'"),
  ),
  {
    z,
    path,
    meetingStart: z.object({ title: z.string() }),
    stat: async () => ({ size: importSize, isFile: () => importIsFile }),
    dialog: {
      showOpenDialog: async () => {
        importDialogCount++;
        return importDialogResult;
      },
    },
    worker: {
      request: async (method, value) => {
        if (importFails) throw new Error('worker unavailable');
        importRequests.push({ method, value });
        return { id: 'imported' };
      },
    },
    resetFloatingCaptionState: () => {},
    handleIpc: (channel, handler) => importHandlers.set(channel, handler),
  },
);
const selectImportAudio = (payload = {}) =>
  importHandlers.get('meeting.select-audio')(null, payload);
const importAudio = (payload) => importHandlers.get('meeting.import')(null, payload);
const selectedAudio = await selectImportAudio();
assert.equal(selectedAudio.path, '/tmp/picked.wav');
assert.equal(selectedAudio.size, 64);
assert.equal(importRequests.length, 0, '选择文件不能创建会议');
for (const file of ['relative.wav', '/tmp/not-audio.pdf']) {
  await assert.rejects(selectImportAudio({ path: file }), /Unsupported audio file/);
}
importSize = 0;
await assert.rejects(selectImportAudio({ path: '/tmp/empty.wav' }), /Invalid audio file/);
importSize = 64;
importIsFile = false;
await assert.rejects(selectImportAudio({ path: '/tmp/folder.wav' }), /Invalid audio file/);
importIsFile = true;
await selectImportAudio({ path: '/tmp/dropped.MP3' });
importFails = true;
await assert.rejects(
  importAudio({ title: 'Meeting', path: '/tmp/dropped.MP3' }),
  /worker unavailable/,
);
importFails = false;
await importAudio({ title: 'Meeting', path: '/tmp/dropped.MP3' });
assert.equal(importDialogCount, 1, '预选后重试不重复打开文件选择器');
assert.equal(importRequests[0].method, 'meeting.import');
assert.equal(importRequests[0].value.path, '/tmp/dropped.MP3');
importDialogResult = { canceled: true, filePaths: [] };
assert.equal(await selectImportAudio(), null);
assert.equal(await importAudio({ title: 'Meeting', path: '/tmp/arbitrary.wav' }), null);
assert.equal(importRequests.length, 1, '未预选路径和取消操作不能直接导入');
for (const draftKey of ['a', 'b', 'c']) {
  await selectImportAudio({ draftKey, path: '/tmp/' + draftKey + '.wav' });
}
await importHandlers.get('meeting.release-audio')(null, { draftKey: 'c' });
for (const draftKey of ['a', 'b', 'c']) {
  await importAudio({ draftKey, title: draftKey, path: '/tmp/' + draftKey + '.wav' });
}
assert.deepEqual(
  importRequests.slice(1).map((r) => r.value.path),
  ['/tmp/a.wav', '/tmp/b.wav'],
  '每份草稿只消费自己的音频授权，关闭草稿释放授权',
);
assert.ok(importRequests.every((r) => !('draftKey' in r.value)));
// 批量导出逐项失败仍继续，成功文件与旧返回字段保持一致。
const exportIds = [
  '7b7d84f6-6f54-49d8-8c44-99f59cd98a01',
  '7b7d84f6-6f54-49d8-8c44-99f59cd98a02',
  '7b7d84f6-6f54-49d8-8c44-99f59cd98a03',
];
const exportDirectory = path.join(tmpdir(), 'brevia-exports');
const copyExportFunction = (copyFile) =>
  runInNewContext(
    '(' +
      mainSource.slice(
        mainSource.indexOf('async function copyExportIntoDirectory('),
        mainSource.indexOf('async function prepareExport('),
      ) +
      ')',
    { path, constants, copyFile },
  );
let batchExportHandler;
let exportCanceled = false;
const exportCopies = [];
const exportPrepared = [];
runInNewContext(
  mainSource.slice(
    mainSource.indexOf("handleIpc('meeting.export-many'"),
    mainSource.indexOf("handleIpc('meeting.share'"),
  ),
  {
    z,
    path,
    handleIpc: (_, handler) => {
      batchExportHandler = handler;
    },
    dialog: {
      showOpenDialog: async () => ({ canceled: exportCanceled, filePaths: [exportDirectory] }),
    },
    prepareExport: async (payload) => {
      exportPrepared.push(payload);
      if (payload.meeting_id === exportIds[1]) throw new Error('recording unavailable');
      return { path: '/source/transcript.md' };
    },
    copyExportIntoDirectory: copyExportFunction(async (source, destination, flags) => {
      assert.equal(flags, constants.COPYFILE_EXCL);
      if (
        destination === path.join(exportDirectory, 'transcript.md') ||
        exportCopies.some((f) => f.destination === destination)
      )
        throw Object.assign(new Error('exists'), { code: 'EEXIST' });
      exportCopies.push({ source, destination });
    }),
  },
);
const exportResult = JSON.parse(
  JSON.stringify(await batchExportHandler(null, { meeting_ids: exportIds })),
);
assert.equal(exportPrepared.length, 3, '单项失败不阻止后续导出');
assert.equal(exportResult.format, 'md');
assert.deepEqual(
  exportResult.paths,
  ['transcript-2.md', 'transcript-3.md'].map((name) => path.join(exportDirectory, name)),
);
assert.deepEqual(
  exportResult.results.map(({ meeting_id, error }) => ({ meeting_id, error })),
  exportIds.map((meeting_id, i) => ({
    meeting_id,
    error: i === 1 ? 'recording unavailable' : undefined,
  })),
);
assert.equal(exportCopies.length, 2);
exportCanceled = true;
assert.equal(await batchExportHandler(null, { meeting_ids: exportIds }), null);
assert.equal(exportPrepared.length, 3, '取消目录选择不进行导出');
await assert.rejects(batchExportHandler(null, { meeting_ids: ['invalid'] }));
await assert.rejects(batchExportHandler(null, { meeting_ids: Array(201).fill(exportIds[0]) }));

exportCanceled = false;
for (const content of ['mynotes', 'notes', 'analysis']) {
  await batchExportHandler(null, { meeting_ids: [exportIds[0]], content, format: 'md' });
  assert.equal(exportPrepared.at(-1).content, content);
  await assert.rejects(
    batchExportHandler(null, { meeting_ids: exportIds, content, format: 'json' }),
  );
}

// 成对导出写入两个文件，重名保留，第二个文件失败时撤回本次写入。
{
  const dir = await mkdtemp(path.join(tmpdir(), 'brevia-minutes-pair-'));
  try {
    const dest = path.join(dir, 'out');
    await mkdir(dest);
    for (const name of ['notes', 'analysis']) await writeFile(path.join(dir, name + '.md'), name);
    await writeFile(path.join(dest, 'notes.md'), 'original');
    let save;
    runInNewContext(
      mainSource.slice(
        mainSource.indexOf("handleIpc('meeting.export-bundle'"),
        mainSource.indexOf("handleIpc('share.copy-text'"),
      ),
      {
        z,
        path,
        copyExportIntoDirectory: copyExportFunction(copyFile),
        rm,
        handleIpc: (_, handler) => (save = handler),
        dialog: { showOpenDialog: async () => ({ filePaths: [dest] }) },
        prepareExport: async ({ content, format }) => ({
          path: path.join(dir, content + '.' + format),
          format,
        }),
      },
    );
    const payload = {
      meeting_id: exportIds[0],
      items: ['notes', 'analysis'].map((content) => ({ content, format: 'md' })),
    };
    assert.equal((await save(null, payload)).paths.length, 2);
    assert.equal(await readFile(path.join(dest, 'notes.md'), 'utf8'), 'original');
    assert.equal(await readFile(path.join(dest, 'notes-2.md'), 'utf8'), 'notes');
    assert.equal(await readFile(path.join(dest, 'analysis.md'), 'utf8'), 'analysis');
    await rm(path.join(dir, 'analysis.md'));
    await assert.rejects(save(null, payload), { code: 'ENOENT' });
    assert.deepEqual((await readdir(dest)).sort(), ['analysis.md', 'notes-2.md', 'notes.md']);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

const workerEventBlock = mainSource.slice(
  mainSource.indexOf('const workerEvent ='),
  mainSource.indexOf('const workerMessage ='),
);
for (const source of (await readdir(new URL('../macos/backend/', import.meta.url))).filter(
  (name) => name.endsWith('.cjs') && !name.startsWith('test-'),
)) {
  const workerSource = await readFile(
    new URL('../macos/backend/' + source, import.meta.url),
    'utf8',
  );
  for (const [, type] of workerSource.matchAll(/this\.emit\(\s*['"]([^'"]+)/g))
    assert.match(
      workerEventBlock,
      new RegExp(`['"]${type}['"]`),
      `${type} emitted by ${source} must be accepted by desktop`,
    );
}

assert.match(
  mainSource,
  /screen\.getDisplayMatching\(mainWindow\.getBounds\(\)\)/,
  'floating captions open on the main window display',
);
assert.match(
  mainSource,
  /const\s+captionWindow\s+=\s+\(?floatingCaptionWindow\s+=\s+new\s+NativeWindow/,
  'caption callbacks keep ownership of their own window',
);
assert.match(
  mainSource,
  /if \(floatingCaptionWindow !== captionWindow\) return;/,
  'stale caption callbacks cannot clear a newer window',
);
assert.match(
  mainSource,
  /const startupAnimationMs = 1700;/,
  'startup animation keeps a visible minimum duration',
);
assert.match(
  mainSource,
  /Promise\s*\.race\(\s*\[\s*initializeWorker\(\s*,?\s*\),\s+new\s+Promise\(\s*\(\s*resolve,?\s*\)\s+=>\s+setTimeout\(\s*resolve,\s+startupDataWaitMs,?\s*\),?\s*\),?\s*\],?\s*\)/,
  'startup does not wait indefinitely for the worker',
);
assert.match(
  mainSource,
  /powerMonitor\.on\('suspend',\s+\(\)\s+=>\s+\{\s+void\s+stopActiveMeetingForSleep\(\);\s+\}\);/,
  'system sleep stops an active meeting',
);
assert.match(
  mainSource,
  /async function stopActiveMeetingForSleep\(\)/,
  'system sleep shares the normal meeting stop path',
);
assert.match(
  mainSource,
  /const refinementWorker = new WorkerClient\(\{ refinement: true \}\);/,
  'refinement runs in an isolated worker process',
);
assert.match(
  mainSource,
  /BREVIA_RECOVER_INTERRUPTED: recoverInterrupted \? '1' : '0'/,
  'only the first main worker recovers interrupted meetings',
);
assert.match(
  mainSource,
  /refinementWorker\s*\.request\(\s*'meeting\s*\.refine',\s+value,?\s*\)/,
  'refinement IPC uses the isolated worker',
);
assert.match(
  mainSource,
  /Another meeting is already being refined/,
  'the isolated worker rejects concurrent meetings',
);
assert.doesNotMatch(mainSource, /'tts'/, 'removed TTS data is not migrated');
assert.match(
  mainSource,
  /value\.task === 'meeting\.refine' \? refinementWorker : worker/,
  'refinement task controls target the isolated worker',
);
assert.match(
  mainSource,
  /worker\s*\.request\(\s*'meeting\s*\.refinement-recover',\s+\{\s+meeting_id:\s+meetingId\s+\},?\s*\)/,
  'a crashed refinement returns the meeting to a retryable state',
);
assert.match(mainSource, /\['meeting\.audio', 15000\]/, 'audio IPC cannot retain requests forever');
assert.match(
  mainSource,
  /stoppingForSleep\s+\|\|\s+worker\.active\?\.meeting_id\s+!==\s+value\.meeting_id\)\s+return\s+\{\s+dropped:\s+true\s+\}/,
  'late audio frames are dropped while a sleep stop is in progress',
);
assert.match(
  mainSource,
  /abandonActive\(reason\)/,
  'a worker that cannot resume clears its stale active meeting',
);
assert.match(
  mainSource,
  /'meeting\.interrupted'/,
  'the renderer receives an interrupted-meeting event',
);
assert.match(
  mainSource,
  /worker\.active = null;\n    worker\.recycle\(\);/,
  'a stopped meeting recycles native model memory',
);
assert.match(
  mainSource,
  /refinementWorker\.active\s+!==\s+active[\s\S]*refinementWorker\.active\s+=\s+null;\s+refinementWorker\.recycle\(\);/,
  'a completed refinement releases only its own isolated worker state',
);
assert.match(
  mainSource,
  /speaker-profile\.enroll[\s\S]*?\.finally\(\(\) => worker\.recycle\(\)\)/,
  'voice enrollment releases native speaker models while idle',
);
assert.match(
  mainSource,
  /segment\.speaker-profile-sample[\s\S]*?\.finally\(\(\) => worker\.recycle\(\)\)/,
  'segment voice samples release native speaker models while idle',
);
const sourceStatement = (decl) => {
  const start = mainSource.indexOf(decl);
  return mainSource.slice(start, mainSource.indexOf(';', start) + 1);
};
const schemaBlock = (decl) => {
  const start = mainSource.indexOf(decl);
  return mainSource.slice(start, mainSource.indexOf('\n});', start) + 5);
};
const sourceFn = (name, prefix = '') => {
  const start = mainSource.indexOf(`${prefix}function ${name}(`);
  return mainSource.slice(start, mainSource.indexOf('\n}\n', start) + 2);
};
const asyncFn = (name) => sourceFn(name, 'async ');

{
  let downloads = 0,
    discards = 0,
    installs = 0,
    idle = true,
    enabled = true,
    destroyed = false;
  let afterDownload = () => {},
    installError;
  const stopped = [];
  const app = {
    async nativeUpdate(operation) {
      if (operation === 'discard') discards++;
      if (operation === 'download') {
        downloads++;
        afterDownload();
      }
      if (operation === 'install') {
        installs++;
        if (installError) throw installError;
      }
    },
    relaunch() {},
    quit() {},
  };
  const window = {
    webContents: { isCrashed: () => false },
    isDestroyed: () => destroyed,
    isEnabled: () => enabled,
    setEnabled: (value) => {
      enabled = value;
    },
  };
  const worker = (name) => ({
    active: null,
    pending: new Map(),
    request: async () => idle,
    stopForMigration: async () => stopped.push(name),
  });
  const context = {
    process: { platform: 'win32' },
    app,
    desktop: { state: {}, mainWindow: window, action: async () => {} },
    worker: worker('live'),
    refinementWorker: worker('refinement'),
    mobileServer: { sessions: new Map() },
    storageMigrationInProgress: false,
    destructiveOperationInProgress: false,
    installingUpdate: false,
    quittingAfterMeetingStop: false,
    quitRequested: false,
    createWindow: () => {
      destroyed = false;
      enabled = true;
      context.desktop.mainWindow = window;
      return { webContents: new EventEmitter() };
    },
    reportMainError() {},
  };
  runInNewContext(asyncFn('installUpdate'), context);
  for (const target of [context.worker, context.refinementWorker]) {
    target.active = { meeting_id: 'running' };
    await assert.rejects(context.installUpdate(), (error) => error.code === 'error.tasks.running');
    target.active = null;
  }
  context.worker.pending.set('save', {});
  await assert.rejects(context.installUpdate(), (error) => error.code === 'error.tasks.running');
  context.worker.pending.clear();
  context.mobileServer.sessions.set('upload', { finished: false });
  await assert.rejects(context.installUpdate(), (error) => error.code === 'error.tasks.running');
  context.mobileServer.sessions.clear();
  idle = false;
  await assert.rejects(context.installUpdate(), (error) => error.code === 'error.tasks.running');
  idle = true;
  assert.equal(downloads, 0);
  afterDownload = () => {
    context.worker.active = {};
  };
  await assert.rejects(context.installUpdate(), (error) => error.code === 'error.tasks.running');
  assert.deepEqual(stopped, []);
  assert.equal(installs, 0);
  assert.equal(discards, 1);
  context.worker.active = null;
  afterDownload = () => {};
  installError = Error('signature rejected');
  await assert.rejects(context.installUpdate(), /signature rejected/);
  assert.equal(enabled, true);
  assert.equal(app.preparingUpdate, false);
  assert.equal(context.installingUpdate, false);
  assert.deepEqual(
    stopped,
    ['live', 'refinement'],
    'Windows releases database owners before install',
  );
  installError = null;
  stopped.length = 0;
  assert.equal(await context.installUpdate(), true);
  assert.deepEqual(stopped, ['live', 'refinement']);
  context.process.platform = 'linux';
  enabled = true;
  stopped.length = 0;
  assert.equal(await context.installUpdate(), true);
  assert.deepEqual(stopped, []);
  context.process.platform = 'darwin';
  app.preparingUpdate = false;
  context.installingUpdate = false;
  enabled = true;
  stopped.length = 0;
  app.nativeUpdate = async (operation) => {
    if (operation === 'install') {
      destroyed = true;
      context.desktop.mainWindow = null;
      throw Error('native relaunch failed');
    }
  };
  await assert.rejects(context.installUpdate(), /native relaunch failed/);
  assert.equal(
    context.desktop.mainWindow,
    window,
    'failed native relaunch restores a closed window',
  );
  assert.equal(enabled, true);
  assert.deepEqual(stopped, []);
}

const timers = new Map();
let nextTimer = 0;
const workerClientContext = {
  setImmediate,
  stopProcess: (child) => child.emit('exit'),
  nativeBackend: undefined,
  mobileServer: undefined,
  Buffer,
  maximumCommandBytes: 32 * 1024 * 1024,
  command: z.object({ type: z.string(), payload: z.record(z.string(), z.unknown()) }),
  storageMigrationInProgress: false,
  destructiveOperationInProgress: false,
  app: { isQuitting: false },
  workerError,
  writeLog: () => {},
  setTimeout: (callback, ms) => {
    const timer = ++nextTimer;
    timers.set(timer, { callback, ms });
    return timer;
  },
  clearTimeout: (timer) => timers.delete(timer),
};
const timeoutStart = mainSource.indexOf('const workerRequestTimeouts = ');
runInNewContext(
  [
    sourceStatement('const dataTaskCommands = '),
    mainSource.slice(timeoutStart, mainSource.indexOf(']);', timeoutStart) + 3),
    mainSource.slice(
      mainSource.indexOf('class WorkerClient {'),
      mainSource.indexOf('\nconst worker = new WorkerClient();'),
    ),
    'this.WorkerClient = WorkerClient;',
  ].join('\n'),
  workerClientContext,
);
// 词库、导出可交错返回。各分页只属于自己的请求，末帧前不可交付部分数据。
{
  const { Worker } = require('../macos/backend/worker.cjs');
  const schema = runInNewContext(
    mainSource.slice(
      mainSource.indexOf('const workerResponse ='),
      mainSource.indexOf('const summaryTemplate ='),
    ) + 'workerMessage;',
    { z },
  );
  const client = new workerClientContext.WorkerClient();
  workerClientContext.workerMessage = schema;
  for (const line of ['private-input', '{"id":"x","private-field":"private-input"}'])
    assert.throws(() => client.receiveLine(line), { message: 'Invalid worker response' });
  client.process = { stdin: {}, exitCode: null };
  client.writeNext = () => {};
  const worker = Object.create(Worker.prototype);
  const messages = [];
  worker.output = (message) => messages.push(schema.parse(JSON.parse(JSON.stringify(message))));
  const entries = Array.from({ length: 1200 }, (_, i) => ({ name: String(i), meaning: '说明' }));
  const list = client.request('glossary.list');
  const exporting = client.request('glossary.export', { workspace_id: 'public' });
  const [listCommand, exportCommand] = client.outbox.map(({ line }) => JSON.parse(line));
  await worker.reply(listCommand, { entries, mentions: entries, settings: { enabled: true } });
  assert.ok(messages.length > 2);
  const first = messages.shift();
  client.receiveLine(JSON.stringify(first));
  assert.throws(() => client.receive(first), /Unexpected glossary page/);
  const remaining = messages.splice(0);
  await worker.reply(exportCommand, { entries: entries.slice(0, 600) });
  for (const frame of messages) client.receive(frame);
  assert.deepEqual(structuredClone((await exporting).entries), entries.slice(0, 600));
  assert.equal(client.pending.size, 1);
  assert.throws(() => client.receive(remaining.at(-1)), /Incomplete glossary response/);
  for (const frame of remaining) client.receive(frame);
  const result = structuredClone(await list);
  assert.deepEqual(result.entries, entries);
  assert.deepEqual(result.mentions, entries);
  assert.ok(result.settings.enabled);
  assert.equal(client.pending.size, 0);
  assert.equal(timers.size, 0);
}
{
  const client = new workerClientContext.WorkerClient();
  const session = { processingWarning: 'ASR unavailable' };
  const logs = [],
    events = [];
  const { writeLog } = workerClientContext;
  workerClientContext.writeLog = (...args) => logs.push(args);
  workerClientContext.mobileServer = { sessions: new Map([['meeting', session]]) };
  client.sendEvent = (...args) => events.push(args);
  const payload = { meeting_id: 'meeting', code: 'ai_note_timeout', message: 'Timed out' };
  client.receive({ type: 'worker.warning', payload });
  assert.deepEqual(logs, [['WARNING', payload]]);
  assert.equal(session.processingWarning, 'ASR unavailable');
  assert.deepEqual(events, []);
  workerClientContext.writeLog = writeLog;
  workerClientContext.mobileServer = undefined;
}
{
  const client = new workerClientContext.WorkerClient();
  const child = (client.process = new EventEmitter());
  client.sendEvent = () => {};
  const started = new Promise((resolve) =>
    client.pending.set('start', { resolve, type: 'meeting.start' }),
  ).then((result) => (client.active = result));
  client.recycle();
  client.receive({ id: 'start', ok: true, result: { meeting_id: 'recording' } });
  await started;
  await new Promise(setImmediate);
  assert.equal(client.process, child);
  const status = (status) =>
    client.receive({ type: 'model.status', payload: { model_id: 'asr', status } });
  status('downloading');
  client.active = null;
  client.recycle();
  status('paused');
  await new Promise(setImmediate);
  assert.equal(client.process, child);
  status('ready');
  await new Promise(setImmediate);
  assert.equal(client.process, null);
}
const requests = new workerClientContext.WorkerClient();
requests.sendEvent = () => {};
requests.active = { meeting_id: 'recording' };
const writes = [],
  completeWrites = [];
requests.process = {
  exitCode: null,
  stdin: new Writable({
    highWaterMark: 1,
    write(chunk, _, done) {
      writes.push(JSON.parse(chunk.toString()));
      completeWrites.push(done);
    },
  }),
};
workerClientContext.app.preparingUpdate = true;
for (const action of ['meeting.start', 'meeting.import', 'mobile.prepare', 'models.download']) {
  await assert.rejects(requests.request(action), (error) => error.code === 'error.tasks.running');
}
assert.deepEqual(writes, [], 'staging prevents all recording sources from entering the worker');
workerClientContext.app.preparingUpdate = false;
const firstRequest = requests.request('meeting.list');
const secondRequest = requests.request('meeting.get', { meeting_id: 'meeting' });
assert.equal(writes.length, 1, 'backpressure keeps the second request outside the pipe');
assert.equal(requests.outbox.length, 1);
assert.equal(
  timers.get(requests.pending.get('cmd-1').timer).ms,
  60000,
  'unlisted channels have a finite default timeout',
);
const expired = assert.rejects(secondRequest, /timed out/);
const expiry = requests.pending.get('cmd-2').timer;
const expire = timers.get(expiry).callback;
timers.delete(expiry);
expire();
await expired;
assert.equal(
  requests.recycleRequested,
  true,
  'a timed-out worker is recycled once the recording ends',
);
completeWrites.shift()();
await new Promise(setImmediate);
assert.equal(writes.length, 1, 'a queued request that expired is never sent');
requests.receive({ id: 'cmd-1', ok: true, result: [] });
await firstRequest;
assert.equal(timers.size, 0);
workerClientContext.destructiveOperationInProgress = true;
await assert.rejects(
  requests.request('meeting.import', {}),
  (error) => error.code === 'error.tasks.running',
);
workerClientContext.destructiveOperationInProgress = false;

const safetyContext = {
  mobileServer: undefined,
  worker: requests,
  refinementWorker: { active: null },
};
runInNewContext(
  [
    sourceStatement('const dataTaskCommands = '),
    'let destructiveOperationInProgress = false;',
    sourceStatement('const destructiveCommands = '),
    asyncFn('requestWithTaskSafety'),
    'this.requestWithTaskSafety = requestWithTaskSafety;',
  ].join('\n'),
  safetyContext,
);
requests.pending.set('import', { type: 'meeting.import' });
for (const type of ['storage.clear', 'storage.cleanup', 'models.delete']) {
  await assert.rejects(
    safetyContext.requestWithTaskSafety(type, {}),
    (error) => error.code === 'error.tasks.running',
  );
}
requests.pending.clear();

const longRequest = requests.request('meeting.refine', { meeting_id: 'meeting' });
const beforeProgress = requests.pending.get('cmd-3').timer;
requests.receive({ type: 'refinement.progress', payload: { meeting_id: 'other' } });
assert.equal(
  requests.pending.get('cmd-3').timer,
  beforeProgress,
  'other meetings cannot prolong a stalled task',
);
requests.receive({ type: 'refinement.progress', payload: { meeting_id: 'meeting' } });
assert.ok(!timers.has(beforeProgress), 'task progress renews its inactivity deadline');
const following = requests.request('meeting.list');
assert.equal(writes.length, 2);
completeWrites.shift()();
await new Promise(setImmediate);
assert.equal(writes.length, 3, 'the next request waits for the previous write callback');
const failedLong = assert.rejects(longRequest, /test pipe failure/);
const failedFollowing = assert.rejects(following, /test pipe failure/);
completeWrites.shift()(new Error('test pipe failure'));
requests.process.stdin.on('error', () => {});
await Promise.all([failedLong, failedFollowing]);
assert.equal(requests.pending.size, 0);
assert.equal(requests.outbox.length, 0);
assert.equal(timers.size, 0);

const abandonedSummaryEvents = [];
const failedClient = new workerClientContext.WorkerClient();
failedClient.sendEvent = (type, payload) => abandonedSummaryEvents.push([type, payload.meeting_id]);
failedClient.pending.set('summary', {
  type: 'summary.generate',
  meetingId: 'interrupted',
  reject() {},
});
failedClient.pending.set('translate', {
  type: 'translation.generate',
  meetingId: 'other',
  reject() {},
});
failedClient.fail(new Error('Worker exited'));
assert.deepEqual(abandonedSummaryEvents, [['summary.finished', 'interrupted']]);

const activeMeeting = { meeting_id: 'meeting-1', started_at: Date.now() };
const stopContext = {
  nativeAudio: undefined,
  worker: {
    active: activeMeeting,
    request: async () => {
      throw new Error('offline');
    },
  },
};
runInNewContext(
  `${asyncFn('stopActiveMeeting')}\nthis.stopActiveMeeting = stopActiveMeeting;`,
  stopContext,
);
await assert.rejects(stopContext.stopActiveMeeting(), /offline/);
assert.equal(stopContext.worker.active, activeMeeting, 'a failed stop remains retryable');
stopContext.worker.request = async () => ({});
const recorderErrors = [];
stopContext.nativeAudio = {
  command: async () => {
    throw new Error('capture disconnected');
  },
};
stopContext.writeLog = () => {};
stopContext.logText = String;
stopContext.worker.sendEvent = (type, event) => recorderErrors.push([type, event.message]);
await stopContext.stopActiveMeeting();
assert.deepEqual(recorderErrors, [['native-audio.error', 'capture disconnected']]);
assert.equal(stopContext.worker.active, null, 'a confirmed stop clears the active meeting');

const configDir = await mkdtemp(path.join(tmpdir(), 'brevia-summary-config-'));
const configFile = path.join(configDir, 'summary-models.json');
const polishFile = path.join(configDir, 'polish-models.json');
const aiConfigFile = path.join(configDir, 'ai-assist.json');
const providerSecurity = [
  sourceFn('providerEntries'),
  sourceFn('matchesProviderKey'),
  sourceFn('savedConnections'),
  asyncFn('providerSecret'),
].join('\n');
const configContext = {
  ...require('../frontend/summary-providers.js'),
  endpointUrl: require('../macos/backend/llm-client.cjs').endpointUrl,
  z,
  readFile,
  writeAtomicFile,
  summaryConfigPath: () => configFile,
  polishConfigPath: () => polishFile,
  aiAssistConfigPath: () => aiConfigFile,
  desktop: { state: { locale: 'ja' } },
  app: { getLocale: () => 'fr-FR' },
};
runInNewContext(
  [
    sourceStatement('const summaryStrategy = '),
    schemaBlock('const summaryProviderEntry = '),
    sourceStatement('const serviceProfiles = '),
    sourceStatement('const summaryLanguage = '),
    sourceFn('mobileSummaryLanguage'),
    schemaBlock('const summaryConfig = '),
    asyncFn('readSummaryConfig'),
    asyncFn('writeSummaryConfig'),
    'this.readSummaryConfig = readSummaryConfig;',
    'this.writeSummaryConfig = writeSummaryConfig;',
    'this.mobileSummaryLanguage = mobileSummaryLanguage;',
  ].join('\n'),
  configContext,
);
assert.equal(configContext.mobileSummaryLanguage({ language: 'ar' }), 'ar');
assert.equal(configContext.mobileSummaryLanguage({}, undefined), 'ja');
configContext.desktop.state.locale = undefined;
assert.equal(configContext.mobileSummaryLanguage({}, undefined), 'fr');
assert.equal(configContext.mobileSummaryLanguage({}, 'xx'), 'en');
const readConfig = configContext.readSummaryConfig;
const writeConfig = (value) =>
  writeFile(configFile, typeof value === 'string' ? value : JSON.stringify(value));

assert.equal(await readConfig(), null, 'a missing file reads as unconfigured');
const storedConfig = {
  version: 2,
  provider: 'custom-claude',
  providers: {
    'custom-claude': {
      model: 'x',
      endpoint: 'https://example.com/v1',
      keyReference: 'summary-1',
      keyLength: 8,
    },
  },
};
await writeConfig(storedConfig);
assert.deepEqual(
  await readConfig(),
  { ...storedConfig, enabled: true },
  'existing summary configs default to enabled',
);
// 桌面 IPC 和手机代生成共用已保存的选择，手机参数不能覆盖电脑配置。
{
  const handlers = new Map();
  const keys = [];
  Object.assign(configContext, {
    builtins: { summary: { weekly: {} } },
    handleIpc: (name, handler) => handlers.set(name, handler),
    getSecret: async (key) => {
      keys.push(key);
      return key === 'summary-1' ? 'test-key' : '';
    },
    worker: {
      request: async (type, value) => {
        if (type === 'models.list')
          return [{ id: 'local', status: 'ready', path: '/test', kind: 'llama-chat' }];
        assert.equal(type, 'summary.generate');
        return value;
      },
    },
  });
  runInNewContext(
    [
      sourceStatement('const id = z.object('),
      sourceStatement('const isBuiltInProvider = '),
      sourceStatement('const requiresEndpoint = '),
      sourceStatement('const llmRequest = '),
      sourceStatement('const summaryTemplate = '),
      sourceStatement('const scenarioText = '),
      sourceStatement('const summarySnapshot = '),
      sourceStatement('const summaryGeneration = '),
      providerSecurity,
      asyncFn('requestSummaryGeneration'),
      asyncFn('generateMobileSummary'),
      mainSource.slice(
        mainSource.indexOf("  handleIpc('summary.generate'"),
        mainSource.indexOf("  handleIpc('summary.history'"),
      ),
    ].join('\n'),
    configContext,
  );
  const generate = handlers.get('summary.generate');
  const generateMobile = configContext.generateMobileSummary;
  const payload = { meeting_id: '00000000-0000-4000-8000-000000000001', consent: true };
  const local = { ...payload, provider: 'built-in', model: 'local' };
  const first = await generate(null, { ...local, key_reference: 'summary-1' });
  assert.equal(first.strategy, 'whole');
  assert.equal(first.api_key, '');
  assert.equal(first.key_reference, undefined);
  assert.deepEqual(keys, [], '本地请求不能读取在线凭据');
  assert.equal((await generate(null, { ...local, strategy: 'segmented' })).strategy, 'segmented');
  await assert.rejects(generate(null, { ...local, strategy: 'unsupported' }));
  await assert.rejects(generate(null, { ...local, consent: false }));
  assert.equal((await generateMobile(payload)).strategy, 'whole');
  const provider = storedConfig.provider;
  const entry = { ...storedConfig.providers[provider], strategy: 'segmented' };
  const config = {
    ...storedConfig,
    providers: { [provider]: entry, 'built-in': { model: 'local', strategy: 'whole' } },
    profiles: [{ name: 'Online', provider, entry }],
  };
  await configContext.writeSummaryConfig(config);
  assert.deepEqual(await readConfig(), { ...config, enabled: true });
  const online = await generateMobile({
    ...payload,
    strategy: 'whole',
    provider: 'built-in',
    endpoint: 'https://different.test',
    key_reference: 'other',
    api_key: 'ignored',
    template: 'weekly',
    analyze_terms: true,
    report_budget: true,
  });
  assert.equal(online.strategy, 'segmented');
  assert.equal(online.api_key, 'test-key');
  assert.equal(online.endpoint, entry.endpoint);
  assert.equal(online.provider, provider);
  assert.equal(online.key_reference, undefined);
  assert.equal(online.template, undefined);
  assert.equal(online.analyze_terms, undefined);
  assert.equal(online.report_budget, undefined);
  const service = configContext.configuredSummaryProvider(config);
  const request = configContext.summaryGenerationRequest(service, {
    ...payload,
    language: online.language,
  });
  const desktop = await generate(null, request);
  assert.deepEqual({ ...desktop }, { ...online, analyze_terms: true, report_budget: true });
  const snapshot = { name: '每周', text: '按项目整理' };
  const selected = configContext.summaryGenerationRequest(
    { ...service, apiKey: 'draft' },
    {
      ...payload,
      language: 'de',
      selection: {
        summary_template: 'weekly',
        summary_snapshot: snapshot,
        skip_background: true,
        strategy: 'whole',
      },
    },
  );
  assert.equal(selected.apiKey, undefined);
  assert.equal(selected.api_key, undefined);
  assert.equal(selected.key_reference, 'summary-1');
  assert.deepEqual(
    { ...(await generate(null, selected)) },
    {
      ...desktop,
      language: 'de',
      template: 'weekly',
      summary_snapshot: snapshot,
      skip_background: true,
    },
  );
  keys.length = 0;
  await assert.rejects(generateMobile({ ...payload, consent: false }), { status: 409 });
  await assert.rejects(generate(null, { ...request, consent: false }));
  await assert.rejects(generate(null, { ...request, endpoint: undefined }));
  for (const change of [
    { endpoint: 'https://changed.test/v1' },
    { provider: 'custom-openai' },
    { format: 'openai' },
  ])
    assert.equal((await generate(null, { ...request, ...change })).configuration_required, true);
  assert.deepEqual(keys, [], '未授权或连接不匹配时不能读取凭据');
  await configContext.writeSummaryConfig({ ...config, providers: {} });
  assert.equal((await generate(null, { ...request, model: 'another' })).api_key, 'test-key');

  assert.equal(
    (await generate(null, { ...request, key_reference: 'unknown' })).configuration_required,
    true,
  );
  await configContext.writeSummaryConfig({
    ...config,
    providers: { [provider]: { ...entry, keyReference: 'unknown' } },
  });
  await assert.rejects(generateMobile(payload), { status: 409 });
  await configContext.writeSummaryConfig({ ...config, provider: 'built-in' });
  const builtin = await generateMobile({ meeting_id: payload.meeting_id, strategy: 'segmented' });
  assert.equal(builtin.strategy, 'whole');
  assert.equal(builtin.model, 'local');
  assert.equal(builtin.api_key, '');
}
await configContext.writeSummaryConfig({ ...storedConfig, language: 'ar' });
assert.deepEqual(await readConfig(), { ...storedConfig, enabled: true, language: 'ar' });
await writeConfig({ ...storedConfig, enabled: false });
assert.deepEqual(
  await readConfig(),
  { ...storedConfig, enabled: false },
  'the summary switch survives a round trip',
);
await writeConfig({
  models: [
    {
      name: '配置-1',
      provider: 'OpenAI',
      endpoint: 'https://api.openai.com/v1/chat/completions',
      format: 'openai',
      model: 'gpt-4.1-mini',
      keyReference: 'summary-1',
    },
  ],
  active: 0,
  sequence: 1,
});
assert.equal(await readConfig(), null, 'the pre-1.0.8 multi-config structure is not migrated');
await writeConfig({ version: 1, provider: 'openai', providers: {} });
assert.equal(await readConfig(), null, 'version 1 is rejected');
await writeConfig('{ not json');
assert.equal(await readConfig(), null, 'a corrupt file reads as unconfigured instead of throwing');
await writeConfig({ version: 2, provider: 'ollama', providers: {} });
assert.equal(await readConfig(), null, 'a removed provider id is rejected');
await writeConfig({ version: 2, provider: 'built-in', providers: {} });
assert.deepEqual(
  await readConfig(),
  { version: 2, enabled: true, provider: 'built-in', providers: {} },
  'built-in needs no provider entry',
);
runInNewContext(
  [
    schemaBlock('const aiAssistConfig = '),
    schemaBlock('const aiAssistConfigV1 = '),
    asyncFn('readAiAssistConfig'),
    asyncFn('writeAiAssistConfig'),
    'this.readAiAssistConfig = readAiAssistConfig;',
    'this.writeAiAssistConfig = writeAiAssistConfig;',
  ].join('\n'),
  configContext,
);
await writeFile(aiConfigFile, JSON.stringify({ version: 1, enabled: true, proactivity: 'assist' }));
assert.deepEqual(
  JSON.parse(JSON.stringify(await configContext.readAiAssistConfig())),
  { version: 2, enabled: true, proactivity: 'assist', provider: 'built-in', providers: {} },
  'AI assist v1 keeps its switch and proactivity after migration',
);
// v1 复用纪要配置；迁移时若纪要用的是在线供应商，AI 笔记应继承它而非被切到内置模型。
await writeConfig({
  version: 2,
  provider: 'custom-claude',
  providers: {
    'custom-claude': {
      model: 'x',
      strategy: 'segmented',
      endpoint: 'https://example.com/v1',
      keyReference: 'summary-1',
      keyLength: 8,
    },
  },
});
await writeFile(aiConfigFile, JSON.stringify({ version: 1, enabled: true, proactivity: 'auto' }));
assert.deepEqual(
  JSON.parse(JSON.stringify(await configContext.readAiAssistConfig())),
  {
    version: 2,
    enabled: true,
    proactivity: 'auto',
    provider: 'custom-claude',
    providers: {
      'custom-claude': {
        model: 'x',
        endpoint: 'https://example.com/v1',
        keyReference: 'summary-1',
        keyLength: 8,
      },
    },
  },
  'AI assist v1 migration carries over the online summary provider',
);
for (const [save, load, file, value] of [
  [configContext.writeSummaryConfig, readConfig, configFile, { ...storedConfig, enabled: false }],
  [
    configContext.writeAiAssistConfig,
    configContext.readAiAssistConfig,
    aiConfigFile,
    { ...storedConfig, enabled: false, proactivity: 'quiet' },
  ],
]) {
  await save(value);
  assert.deepEqual(
    JSON.parse(await readFile(file, 'utf8')),
    value,
    'saving writes the validated config to disk',
  );
  assert.deepEqual(
    JSON.parse(JSON.stringify(await load())),
    value,
    'the saved config survives a fresh disk read',
  );
  await assert.rejects(save({ ...value, provider: 'removed-provider' }));
  assert.deepEqual(
    JSON.parse(await readFile(file, 'utf8')),
    value,
    'invalid saves preserve the previous config',
  );
  await Promise.all(
    Array.from({ length: 8 }, (_, i) => save({ ...value, enabled: Boolean(i % 2) })),
  );
  assert.equal((await load()).enabled, true, 'concurrent saves preserve the last requested config');
}
// 轮换密钥时必须先获得独立引用，配置落盘失败后仍可重试。
Object.assign(configContext, { dataDir: () => configDir, path, mkdir, open, rm });
runInNewContext(
  `${asyncFn('saveProviderConfig')}
${sourceFn('providerConfigWriter')}
this.aiWriter = (read, save) => providerConfigWriter(aiAssistConfig, read, save);
this.saveCredentials = (payload, save) => saveProviderConfig(payload, summaryConfig, readSummaryConfig, save);`,
  configContext,
);
const secretFile = path.join(configDir, 'secrets', 'summary-1.key');
const changedService = structuredClone(storedConfig);
changedService.providers[changedService.provider].endpoint = 'https://changed.test/v1';
await writeConfig(storedConfig);
await assert.rejects(
  configContext.saveCredentials(changedService, configContext.writeSummaryConfig),
  /authentication/,
);
await assert.rejects(
  configContext.saveCredentials(
    {
      ...storedConfig,
      apiKey: 'draft',
      profiles: [
        {
          name: 'Other',
          provider: changedService.provider,
          entry: changedService.providers[changedService.provider],
        },
      ],
    },
    configContext.writeSummaryConfig,
  ),
  /authentication/,
);
const unsafeService = structuredClone(storedConfig);
unsafeService.providers[unsafeService.provider].endpoint = 'http://remote.test/v1';
const disabledService = { ...unsafeService, enabled: false };
{
  const gate = Promise.withResolvers();
  const attempts = [];
  const write = configContext.aiWriter(
    () => gate.promise,
    (value) => attempts.push(value.enabled),
  );
  const disable = write(null, { ...disabledService, proactivity: 'assist' });
  const invalid = write(null, { ...unsafeService, enabled: true, proactivity: 'assist' });
  const enable = write(null, { ...storedConfig, enabled: true, proactivity: 'assist' });
  const rejected = assert.rejects(invalid, { code: 'error.llm_https' });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(attempts, [], '读取旧配置期间不可越过前一次保存');
  gate.resolve({
    ...unsafeService,
    profiles: [
      {
        name: 'Trusted',
        provider: storedConfig.provider,
        entry: storedConfig.providers[storedConfig.provider],
      },
    ],
  });
  await Promise.all([disable, rejected, enable]);
  assert.deepEqual(attempts, [false, true], '保存失败后按原提交顺序继续写入');
}
for (const value of [
  unsafeService,
  disabledService,
  {
    ...storedConfig,
    profiles: [
      {
        name: 'draft',
        provider: unsafeService.provider,
        entry: unsafeService.providers[unsafeService.provider],
      },
    ],
  },
])
  await assert.rejects(configContext.saveCredentials(value, configContext.writeSummaryConfig), {
    code: 'error.llm_https',
  });
// 从旧配置迁移时允许停用，重新启用前必须换地址。
await writeConfig(unsafeService);
await configContext.saveCredentials(disabledService, configContext.writeSummaryConfig);
assert.equal((await readConfig()).enabled, false);
await assert.rejects(
  configContext.saveCredentials(unsafeService, configContext.writeSummaryConfig),
  { code: 'error.llm_https' },
);
await assert.rejects(
  configContext.saveCredentials(
    { ...unsafeService, apiKey: 'fixture' },
    configContext.writeSummaryConfig,
  ),
  { code: 'error.llm_https' },
);
await assert.rejects(readFile(secretFile), { code: 'ENOENT' });
const withSecret = { ...storedConfig, apiKey: 'test-key' };
await assert.rejects(
  configContext.saveCredentials(withSecret, async () => {
    throw new Error('disk full');
  }),
  /disk full/,
);
await assert.rejects(readFile(secretFile), { code: 'ENOENT' });
const savedOptions = await configContext.saveCredentials(
  withSecret,
  configContext.writeSummaryConfig,
);
assert.equal(savedOptions.apiKey, undefined);
assert.equal(JSON.parse(await readFile(configFile, 'utf8')).apiKey, undefined);
await assert.rejects(
  configContext.saveCredentials(
    { ...withSecret, apiKey: 'replacement' },
    configContext.writeSummaryConfig,
  ),
  { code: 'EEXIST' },
);
assert.equal(await readFile(secretFile, 'utf8'), 'test-key');

// 上一次进程的任务均已结束，仍被另一功能或常用配置引用的密钥必须保留。
Object.assign(configContext, { lstat, readdir });
runInNewContext(asyncFn('pruneProviderSecrets'), configContext);
const retained = 'summary-00000000-0000-4000-8000-000000000001';
const favorite = 'ai-assist-00000000-0000-4000-8000-000000000002';
const orphan = 'summary-00000000-0000-4000-8000-000000000003';
const polishOnly = 'polish-00000000-0000-4000-8000-000000000004';
const credential = (key) => path.join(configDir, 'secrets', key + '.key');
for (const name of [retained, favorite, orphan, polishOnly])
  await writeFile(credential(name), 'fixture');
await configContext.writeSummaryConfig(
  {
    version: 2,
    provider: 'openai',
    providers: { openai: { model: 'polish', keyReference: polishOnly } },
  },
  polishFile,
);
assert.equal((await readConfig(polishFile)).providers.openai.model, 'polish');
assert.notEqual((await readConfig()).providers.openai?.model, 'polish');
await writeFile(aiConfigFile, '{');
await configContext.pruneProviderSecrets();
assert.equal(await readFile(credential(orphan), 'utf8'), 'fixture');
const knownAssistConfig = {
  version: 2,
  enabled: true,
  proactivity: 'assist',
  provider: 'openai',
  providers: { openai: { model: 'one', keyReference: retained } },
  profiles: [
    { name: 'second', provider: 'openai', entry: { model: 'two', keyReference: favorite } },
  ],
};
for (const target of ['provider', 'profile', 'entry']) {
  const future = structuredClone(knownAssistConfig);
  const entity = {
    provider: future.providers.openai,
    profile: future.profiles[0],
    entry: future.profiles[0].entry,
  }[target];
  entity.fallback = { keyReference: orphan };
  await writeFile(aiConfigFile, JSON.stringify(future));
  await configContext.pruneProviderSecrets();
  assert.equal(await readFile(credential(orphan), 'utf8'), 'fixture');
}
await configContext.writeAiAssistConfig(knownAssistConfig);
await configContext.pruneProviderSecrets();
await assert.rejects(readFile(credential(orphan)), { code: 'ENOENT' });
for (const name of [retained, favorite, polishOnly])
  assert.equal(await readFile(credential(name), 'utf8'), 'fixture');
assert.equal(await readFile(secretFile, 'utf8'), 'test-key');

{
  const {
    schemas: agentSchemas,
    glossaryFiles,
    glossaryFileBytes,
  } = require('./agent-contract.cjs');
  const entries = Array.from({ length: 2001 }, (_, index) => ({
    name: String(index),
    meaning: 'term',
  }));
  const handlers = {};
  let canceled = true;
  const destination = path.join(configDir, 'terms.json');
  const start = mainSource.indexOf("  handleIpc('glossary.pick',");
  const end = mainSource.indexOf("  handle('glossary.list',", start);
  runInNewContext(mainSource.slice(start, end), {
    handleIpc: (name, handler) => {
      handlers[name] = handler;
    },
    worker: { request: async () => ({ entries }) },
    NativeWindow: { fromWebContents() {} },
    dialog: {
      showSaveDialog: async () => ({ canceled, filePath: destination }),
      showOpenDialog: async () => ({ filePaths: [destination] }),
    },
    lstat,
    readFile,
    glossaryFileBytes,
    glossaryFilters: [],
    agentSchemas,
    glossaryFiles,
    path,
    process,
    realpath,
    writeAtomicFile,
  });
  assert.equal(await handlers['glossary.template']({}), false);
  await assert.rejects(readFile(destination), { code: 'ENOENT' });
  canceled = false;
  assert.equal(await handlers['glossary.template']({}), true);
  const examples = await handlers['glossary.pick']({});
  assert.equal(examples.length, 2);
  assert.ok(examples.every(({ name, meaning }) => name.trim() && meaning.trim()));
  const result = await handlers['glossary.export']({}, { workspace_id: 'public' });
  assert.deepEqual({ ...result }, { saved: 2000, total: 2001, duplicate: true });
  assert.deepEqual(JSON.parse(await readFile(destination, 'utf8')).entries, entries.slice(0, 2000));
}
await rm(configDir, { recursive: true, force: true });

// share.open-external 只放行社交网页(https)与邮件(mailto),其余 scheme 一律拒绝,
// 避免通过 IPC 触发任意协议处理器。直接复用 main.js 中的守卫正则,防止实现漂移。
const shareGuardSource = sourceStatement(
  '    if (!/^(https:\\/\\/|mailto:)/i.test(value.url)) throw new Error',
);
assert.ok(
  shareGuardSource.includes('Unsupported share URL'),
  'share.open-external keeps its scheme guard',
);
const shareGuard = new Function(
  'url',
  `${shareGuardSource.trim().replace('value.url', 'url')} return true;`,
);
assert.equal(
  shareGuard('https://twitter.com/intent/tweet?text=hi'),
  true,
  'https web share is allowed',
);
assert.equal(shareGuard('mailto:?subject=x&body=y'), true, 'mailto is allowed');
for (const blocked of [
  'file:///etc/passwd',
  'http://insecure.example',
  'javascript:alert(1)',
  'ms-settings:privacy',
]) {
  assert.throws(() => shareGuard(blocked), /Unsupported share URL/, `${blocked} is rejected`);
}

// ── worker 错误 → 结构化判定 ────────────────────────────────────────────────────
// 「模型没装」由 error_code/error_models 决定，不再正则解析文本。这条同时证明：
// 无论报文里的 error 文案怎么写，判定都不受影响（改文案不会破坏下载链路）。
const structured = workerError({
  error: 'Model qwen3-asr-0.6b-int8 is not installed',
  error_code: 'model_not_installed',
  error_models: ['qwen3-asr-0.6b-int8'],
});
assert.equal(structured.message, 'Model qwen3-asr-0.6b-int8 is not installed');
assert.equal(structured.code, 'model_not_installed');
assert.deepEqual(requiredModelsFrom(structured), ['qwen3-asr-0.6b-int8']);

// 同一组模型、完全不同的文案：判定结果必须一致。
const reworded = workerError({
  error: '该模型尚未下载，请先下载后重试。',
  error_code: 'model_not_installed',
  error_models: ['qwen3-asr-0.6b-int8'],
});
assert.deepEqual(requiredModelsFrom(reworded), ['qwen3-asr-0.6b-int8'], '判定不得依赖文案');

// 多模型缺失。
assert.deepEqual(
  requiredModelsFrom(
    workerError({ error: 'x', error_code: 'model_not_installed', error_models: ['a', 'b'] }),
  ),
  ['a', 'b'],
);

// 普通错误不能误触发下载流程——即使文案里恰好出现了 "not installed"。
assert.equal(
  requiredModelsFrom(new Error('sherpa-onnx is not installed')),
  null,
  '普通错误不得被当成模型缺失',
);
assert.equal(requiredModelsFrom(workerError({ error: 'boom' })), null);
assert.equal(
  requiredModelsFrom(workerError({ error: 'boom', error_code: 'model_not_installed' })),
  null,
  '没有模型列表时不触发下载',
);
assert.equal(
  requiredModelsFrom(
    workerError({ error: 'boom', error_code: 'model_not_installed', error_models: [] }),
  ),
  null,
);
assert.equal(requiredModelsFrom(undefined), null);
// 非字符串 / 非数组的脏字段被过滤掉，避免把非法 id 传给下载接口。
const dirty = workerError({
  error: 'x',
  error_code: 'model_not_installed',
  error_models: ['ok', 7, null],
});
assert.deepEqual(requiredModelsFrom(dirty), ['ok']);
assert.equal(workerError({ error: 'x' }).code, undefined);

// Migration failure preserves the database until all recording/config files have moved.
const migrationRoot = await mkdtemp(path.join(tmpdir(), 'brevia-migration-regression-'));
try {
  const source = path.join(migrationRoot, 'legacy'),
    target = path.join(migrationRoot, 'data');
  await mkdir(path.join(source, 'meetings'), { recursive: true });
  await writeFile(path.join(source, 'meetings', 'audio.wav'), 'audio');
  await writeFile(path.join(source, 'brevia.db'), 'database');
  await writeFile(path.join(source, 'advanced-settings.json'), '{}');
  await mkdir(path.join(source, 'models'));
  await writeFile(
    path.join(source, 'models-location.json'),
    JSON.stringify({
      current: path.join(source, 'models'),
      recordings: path.join(source, 'meetings'),
    }),
  );
  await writeFile(path.join(source, 'ai-assist.json'), '{"enabled":true}');
  const fsPromises = require('node:fs/promises');
  const migrationModule = { exports: {} };
  let block = true,
    crossVolume = false;
  runInNewContext(await readFile(new URL('./main-logic.js', import.meta.url), 'utf8'), {
    module: migrationModule,
    require: (name) =>
      name === 'node:fs/promises'
        ? {
            ...fsPromises,
            rename: async (from, to) => {
              if (from === path.join(source, 'meetings') && block)
                throw Object.assign(new Error('locked'), { code: 'EACCES' });
              if (crossVolume && path.dirname(from) === source)
                throw Object.assign(new Error('cross volume'), { code: 'EXDEV' });
              return fsPromises.rename(from, to);
            },
          }
        : require(name),
  });
  await assert.rejects(migrationModule.exports.migrateLegacyData(source, target), /locked/);
  assert.equal(await readFile(path.join(source, 'brevia.db'), 'utf8'), 'database');
  assert.equal(await readFile(path.join(source, 'meetings', 'audio.wav'), 'utf8'), 'audio');
  block = false;
  crossVolume = true;
  await migrationModule.exports.migrateLegacyData(source, target);
  assert.equal(await readFile(path.join(target, 'brevia.db'), 'utf8'), 'database');
  assert.equal(await readFile(path.join(target, 'meetings', 'audio.wav'), 'utf8'), 'audio');
  assert.equal(await readFile(path.join(target, 'ai-assist.json'), 'utf8'), '{"enabled":true}');
  assert.equal(currentDirectory(target), path.join(target, 'models'));
  assert.equal(recordingsDirectory(target), path.join(target, 'meetings'));
  await assert.rejects(readFile(path.join(target, '.brevia-data-migration.json')), {
    code: 'ENOENT',
  });
  await migrateLegacyData(source, target);
  const config = path.join(target, 'config.json');
  await Promise.all(
    Array.from({ length: 12 }, (_, number) => writeAtomicFile(config, JSON.stringify({ number }))),
  );
  assert.equal(JSON.parse(await readFile(config, 'utf8')).number, 11);
  // Emulate Windows rejecting concurrent replacements; a failed save must not poison the queue.
  const atomicModule = { exports: {} };
  let replacing = false,
    failNext = true;
  runInNewContext(await readFile(new URL('./main-logic.js', import.meta.url), 'utf8'), {
    module: atomicModule,
    require: (name) =>
      name === 'node:fs/promises'
        ? {
            ...fsPromises,
            rename: async (from, to) => {
              assert.equal(replacing, false, 'replacements of one target cannot overlap');
              replacing = true;
              try {
                await new Promise((resolve) => setTimeout(resolve, 5));
                if (failNext) {
                  failNext = false;
                  throw new Error('locked');
                }
                return await fsPromises.rename(from, to);
              } finally {
                replacing = false;
              }
            },
          }
        : require(name),
  });
  const saves = Array.from({ length: 8 }, (_, number) =>
    atomicModule.exports.writeAtomicFile(config, JSON.stringify({ number })),
  );
  const outcomes = await Promise.allSettled(saves);
  assert.equal(outcomes[0].status, 'rejected');
  assert.match(outcomes[0].reason.message, /locked/);
  assert.ok(outcomes.slice(1).every((result) => result.status === 'fulfilled'));
  assert.equal(JSON.parse(await readFile(config, 'utf8')).number, 7);
  assert.equal(
    (await fsPromises.readdir(target)).some((name) => name.endsWith('.tmp')),
    false,
  );
  for (const value of ['null', '{broken', '{"current":"../escape"}', '{"cleanup":42}']) {
    const location = path.join(target, 'models-location.json');
    await writeFile(location, value);
    assert.throws(() => currentDirectory(target), /Cannot read/);
    assert.equal(
      await readFile(location, 'utf8'),
      value,
      'invalid metadata remains available for recovery',
    );
  }
} finally {
  await rm(migrationRoot, { recursive: true, force: true });
}

// Parent exit must not cancel process-group escalation while descendants survive.
const processSignals = [],
  processTimers = new Map();
const processContext = {
  process: { platform: 'darwin', kill: (pid, signal) => processSignals.push([pid, signal]) },
  setTimeout(callback) {
    processTimers.set(1, callback);
    return { unref() {} };
  },
  clearTimeout() {
    processTimers.clear();
  },
};
runInNewContext(
  mainSource.slice(
    mainSource.indexOf('const stoppingProcessGroups = '),
    mainSource.indexOf('let storageMigrationInProgress'),
  ),
  processContext,
);
const processChild = {
  pid: 456,
  exitCode: null,
  signalCode: null,
  once(event, callback) {
    this.exited = callback;
  },
};
processContext.child = processChild;
runInNewContext('stopProcess(child, 1)', processContext);
processChild.exitCode = 0;
processChild.exited?.();
assert.equal(processTimers.size, 1);
processTimers.get(1)();
assert.deepEqual(processSignals, [
  [-456, 'SIGTERM'],
  [-456, 'SIGKILL'],
]);

// 用真实 ChildProcess 的退出状态验证：重复收尾不能向已经回收的 Windows pid 发 taskkill。
for (const exitCode of [0, 7]) {
  const child = spawn(
    process.execPath,
    [
      '-e',
      `process.stdin.resume(); process.stdin.on('end', () => process.exitCode = ${exitCode});`,
    ],
    { stdio: ['pipe', 'ignore', 'ignore'], windowsHide: true },
  );
  const exited = once(child, 'exit');
  const killed = [];
  const windowsContext = {
    child,
    process: { platform: 'win32' },
    execFile: (file, args) => killed.push([file, [...args]]),
  };
  try {
    await once(child, 'spawn');
    runInNewContext(
      mainSource.slice(
        mainSource.indexOf('const stoppingProcessGroups = '),
        mainSource.indexOf('let storageMigrationInProgress'),
      ) + '\nstopProcess(child)',
      windowsContext,
    );
    assert.deepEqual(killed, [['taskkill', ['/pid', String(child.pid), '/t', '/f']]]);
    child.stdin.end();
    await exited;
    assert.equal(child.exitCode, exitCode);
    runInNewContext('stopProcess(child)', windowsContext);
    assert.equal(killed.length, 1, 'A completed child must not be targeted again');
  } finally {
    if (child.exitCode === null && !child.signalCode) child.kill();
    await exited;
  }
}

// Only a local top-level application frame may call privileged IPC.
const ipcHandlers = new Map(),
  ipcRoot = '/brevia-test';
const ipcContext = {
  path,
  pathToFileURL,
  packagedRoot: ipcRoot,
  ipcMain: { handle: (channel, callback) => ipcHandlers.set(channel, callback) },
  writeLog() {},
  logText: String,
};
runInNewContext(
  mainSource.slice(
    mainSource.indexOf('function handleIpc('),
    mainSource.indexOf('const packagedRoot ='),
  ),
  ipcContext,
);
ipcContext.handleIpc('summary.config.save', () => 'allowed');
ipcContext.handleIpc('floating-caption.close', () => 'closed');
const frame = { url: pathToFileURL(path.join(ipcRoot, 'frontend', 'index.html')).href + '?test=1' };
const event = { senderFrame: frame, sender: { mainFrame: frame } };
assert.equal(await ipcHandlers.get('summary.config.save')(event), 'allowed');
frame.url = 'https://example.com';
assert.ok((await ipcHandlers.get('summary.config.save')(event)).__brevia_error);
frame.url = pathToFileURL(path.join(ipcRoot, 'frontend', 'floating-caption.html')).href;
assert.ok((await ipcHandlers.get('summary.config.save')(event)).__brevia_error);
assert.equal(await ipcHandlers.get('floating-caption.close')(event), 'closed');
event.sender.mainFrame = {};
assert.ok((await ipcHandlers.get('floating-caption.close')(event)).__brevia_error);

{
  const calls = [],
    handlers = new Map();
  const context = {
    handleIpc: (name, fn) => handlers.set(name, fn),
    agentService: { jobs: new Map([['agent-meeting', { status: 'running' }]]) },
    worker: { request: async (type, payload) => calls.push(['main', type, payload]) },
    refinementWorker: {
      request: async (type, payload) => calls.push(['refinement', type, payload]),
    },
  };
  runInNewContext(
    mainSource.slice(
      mainSource.indexOf('function handleTaskControl('),
      mainSource.indexOf('async function saveProviderConfig('),
    ),
    context,
  );
  context.handleTaskControl('task.cancel', { parse: (value) => value });
  await handlers.get('task.cancel')(null, { task: 'meeting.refine', meeting_id: 'agent-meeting' });
  assert.equal(calls[0][0], 'main');
  assert.equal(calls[0][1], 'agent.cancel');
  await handlers.get('task.cancel')(null, { task: 'meeting.refine', meeting_id: 'normal-meeting' });
  assert.equal(calls[1][0], 'refinement');
  assert.equal(calls[1][1], 'task.cancel');
  for (const channel of ['task.cancel', 'task.pause', 'task.resume']) {
    context.handleTaskControl(channel, { parse: (value) => value });
    const payload = { task: 'summary.generate', meeting_id: 'agent-meeting' };
    await handlers.get(channel)(null, payload);
    assert.deepEqual(calls.at(-1), ['main', channel, payload]);
  }
}

console.log('Desktop behavior tests passed');

{
  const { createLineBuffer } = require('./main-logic');
  const lines = [];
  const buffer = createLineBuffer((line) => lines.push(line), 16);
  buffer.push('first');
  buffer.push(' line\n' + 'x'.repeat(100000));
  buffer.push('tail');
  buffer.end();
  buffer.end();
  assert.ok(lines.every((line) => line.length <= 16));
  assert.equal(lines[0], 'first line');
  assert.equal(lines.slice(1).join(''), 'x'.repeat(100000) + 'tail');
}

{
  const source = await readFile(new URL('../scripts/release-offline.cjs', import.meta.url), 'utf8');
  for (const [platform, expected] of [
    ['darwin', ['dist:mac']],
    ['win32', ['dist:win']],
    ['linux', ['dist:linux', 'dist:linux']],
  ]) {
    const calls = [];
    runInNewContext(source, {
      process: { platform, env: { APPLE_ID: 'test', PATH: '/tools' } },
      require: () => ({
        spawnSync: (command, args, options) => {
          calls.push({ command, args: Array.from(args), options });
          return { status: 0 };
        },
      }),
    });
    assert.deepEqual(
      calls.map((call) => call.args[1]),
      expected,
    );
    if (platform === 'linux')
      assert.deepEqual(
        calls.map((call) => call.args.at(-1)),
        ['cpu', 'cuda'],
      );
    assert.equal(calls[0].options.env.APPLE_ID, undefined);
  }
  assert.throws(
    () => runInNewContext(source, { process: { platform: 'freebsd' }, require: () => ({}) }),
    /requires macOS, Windows or Linux/,
  );
}

// 容量读取失败不能影响目录设置；已用空间与用户可用空间来自各自的系统计数。
const diskHandlers = new Map();
const diskContext = {
  handleIpc: (channel, handler) => diskHandlers.set(channel, handler),
  app: {
    getPath: (name) => {
      assert.equal(name, 'home');
      return '/home';
    },
  },
  statfs: async () => ({ blocks: 1000, bsize: 4096, bfree: 300, bavail: 270 }),
  modelsDir: () => '/models',
  recordingsDir: () => '/recordings',
  process: { env: {} },
};
runInNewContext(
  mainSource.slice(
    mainSource.indexOf("handleIpc('storage.locations'"),
    mainSource.indexOf("handleIpc('storage.choose-folder'"),
  ),
  diskContext,
);
const diskLocations = await diskHandlers.get('storage.locations')();
assert.deepEqual(JSON.parse(JSON.stringify(diskLocations.disk)), {
  total: 4096000,
  used: 2867200,
  free: 1105920,
});
diskContext.statfs = async () => {
  throw new Error('unavailable');
};
const unavailableLocations = await diskHandlers.get('storage.locations')();
assert.equal(unavailableLocations.disk, null);
assert.equal(unavailableLocations.models, '/models');
assert.equal(unavailableLocations.recordingsManaged, true);

{
  const handlers = new Map();
  const requests = [];
  const sender = {};
  const z = require('zod').z;
  runInNewContext(
    providerSecurity +
      '\n' +
      mainSource.slice(
        mainSource.indexOf('  async function onlineServiceConnection('),
        mainSource.indexOf("  handleIpc('summary.generate'"),
      ),
    {
      z,
      Date,
      llmRequest: z.object({
        provider: z.string(),
        endpoint: z.string().url(),
        model: z.string(),
        format: z.string(),
        key_reference: z.string().optional(),
      }),
      desktop: { mainWindow: { webContents: sender } },
      endpointUrl: require('../macos/backend/llm-client.cjs').endpointUrl,
      summaryProviderIds: configContext.summaryProviderIds,
      configuredProviderConnection: configContext.configuredProviderConnection,
      readSummaryConfig: async () => null,
      readPolishConfig: async () => ({
        provider: 'custom-openai',
        providers: {
          'custom-openai': {
            endpoint: 'https://polish.test/v1',
            model: 'polish',
            keyReference: 'saved',
          },
        },
      }),
      readAiAssistConfig: async () => ({
        provider: 'custom-openai',
        providers: {
          'custom-openai': {
            endpoint: 'https://example.test/v1',
            model: 'test',
            keyReference: 'saved',
          },
        },
      }),
      isBuiltInProvider: (provider) => provider === 'built-in',
      getSecret: async (reference) => (reference === 'saved' ? 'saved-secret' : ''),
      handleIpc: (name, fn) => handlers.set(name, fn),
      require: () => ({
        listModels: async (config) => {
          if (config.api_key === 'rejected') throw new Error('HTTP 401');
          assert.equal(config.api_key, 'saved-secret');
          return ['alpha', 'beta'];
        },
        complete: async (config, prompt) => {
          requests.push({ config, prompt });
        },
      }),
    },
  );
  const config = {
    provider: 'custom-openai',
    format: 'openai',
    endpoint: 'https://example.test/v1',
    model: 'test',
    key_reference: 'saved',
  };
  const reveal = handlers.get('summary.reveal-key');
  const lookup = {
    section: 'ai-assist',
    provider: config.provider,
    endpoint: config.endpoint,
    key_reference: 'saved',
  };
  assert.equal(await reveal({ sender }, lookup), 'saved-secret');
  assert.equal(
    await reveal({ sender }, { ...lookup, section: 'polish', endpoint: 'https://polish.test/v1' }),
    'saved-secret',
  );
  await assert.rejects(reveal({ sender: {} }, lookup), /Untrusted IPC/);
  for (const changed of [
    { endpoint: 'https://other.test/v1' },
    { section: 'summary' },
    { section: 'polish' },
    { key_reference: 'other' },
  ])
    await assert.rejects(reveal({ sender }, { ...lookup, ...changed }), /authentication/);
  const handler = handlers.get('summary.test');
  const list = handlers.get('summary.models');
  assert.deepEqual(await list(null, config), ['alpha', 'beta']);
  await assert.rejects(
    list(null, { ...config, apiKey: 'rejected' }),
    /error.summary.authentication/,
  );
  for (const check of [handler, list]) {
    await assert.rejects(
      check(null, { ...config, endpoint: 'http://remote.test/v1', apiKey: 'test' }),
      { code: 'error.llm_https' },
    );
    await assert.rejects(check(null, { ...config, endpoint: 'https://other.test/v1' }), /API Key/);
    await assert.rejects(check(null, { ...config, format: 'claude' }), /API Key/);
  }
  await handler(null, config);
  await handler(null, { ...config, apiKey: 'draft-secret' });
  assert.equal(requests[0].config.api_key, 'saved-secret');
  assert.equal(requests[1].config.api_key, 'draft-secret');
  assert.equal(requests[0].prompt, 'Reply only OK.');
  assert.equal(config.apiKey, undefined);
  await assert.rejects(handler(null, { ...config, key_reference: undefined }), /API Key/);
}
