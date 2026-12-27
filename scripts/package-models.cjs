const fs = require('node:fs');
const path = require('node:path');
const { ModelManager } = require('../macos/backend/models.cjs');
const { TaskControl } = require('../macos/backend/tasks.cjs');
const { download, run } = require('../windows/build.cjs');

// 三端只随包提供语音检测和说话人分段。声纹模型由首次使用引导下载。
async function packageModels(cache, backend) {
  const manager = new ModelManager(cache, () => {}, { bundledRoot: null });
  const bundled = path.join(backend, 'bundled-models');
  const vad = await manager.install('silero-vad', new TaskControl());
  fs.cpSync(vad, path.join(bundled, path.basename(vad)), { recursive: true });

  const model = manager.get('pyannote-segmentation-3.0');
  const archive = path.join(cache, model.directory + '.tar.bz2');
  await download(model.url, archive, model.archive_sha256);
  // 只提取运行时使用的权重和许可证，跳过上游示例脚本与其他精度版本。
  const target = path.join(bundled, path.basename(manager.localPath(model.id)));
  fs.mkdirSync(target, { recursive: true });
  run('tar', [
    '-xf',
    archive,
    '-C',
    target,
    '--strip-components=1',
    ...[...model.files, 'LICENSE'].map((name) => model.directory + '/' + name),
  ]);
}

module.exports = { packageModels };
