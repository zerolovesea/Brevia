// 固定源码与校验值；Windows 的原生引擎不借用构建机 Python 或可选运行包。
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { Readable } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { setTimeout: delay } = require('node:timers/promises');
const root = path.resolve(__dirname, '..');
const out = path.join(root, 'dist/native-win');
function run(command, args, options = {}) {
  const result = spawnSync(command, args, { cwd: root, stdio: 'inherit', ...options });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(command + ' failed (' + result.status + ')');
  return result;
}
async function digest(file) {
  const hash = createHash('sha256');
  for await (const part of fs.createReadStream(file)) hash.update(part);
  return hash.digest('hex');
}
// GitHub Raw 暂时不可用时，第二次尝试同一版本的镜像。所有来源共用固定的 SHA-256。
function sourceMirror(url) {
  const match =
    /^https:\/\/raw\.githubusercontent\.com\/([\w.-]+\/[\w.-]+)\/(v?\d+\.\d+\.\d+|[a-f0-9]{40})\/([\w./-]+)$/.exec(
      url,
    );
  if (match) return `https://cdn.jsdelivr.net/gh/${match[1]}@${match[2]}/${match[3]}`;
}
async function download(url, file, sha, alternate = sourceMirror(url)) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (fs.existsSync(file) && (await digest(file)) === sha) return;
  const temporary = file + '.part';
  try {
    for (let attempt = 1; attempt <= 3; attempt++) {
      const signal = AbortSignal.timeout(300000);
      const source = attempt === 2 && alternate ? alternate : url;
      try {
        const response = await fetch(source, {
          signal,
          headers: { Accept: 'application/octet-stream' },
        });
        if (new URL(response.url).protocol !== 'https:') {
          await response.body?.cancel().catch(() => {});
          throw new Error('Insecure download redirect: ' + url);
        }
        if (!response.ok || !response.body) {
          await response.body?.cancel().catch(() => {});
          const error = new Error(`Download failed (HTTP ${response.status}): ${source}`);
          error.status = response.status;
          throw error;
        }
        await pipeline(Readable.fromWeb(response.body), fs.createWriteStream(temporary), {
          signal,
        });
        break;
      } catch (error) {
        fs.rmSync(temporary, { force: true });
        const code = error.cause?.code || error.code;
        const retryable =
          [
            'ECONNRESET',
            'ETIMEDOUT',
            'EAI_AGAIN',
            'ENETUNREACH',
            'EHOSTUNREACH',
            'ECONNREFUSED',
            'UND_ERR_CONNECT_TIMEOUT',
            'UND_ERR_HEADERS_TIMEOUT',
            'UND_ERR_BODY_TIMEOUT',
            'UND_ERR_SOCKET',
          ].includes(code) ||
          error.name === 'TimeoutError' ||
          (error.name === 'AbortError' && signal.aborted) ||
          [408, 429, 500, 502, 503, 504].includes(error.status) ||
          (source === alternate && [403, 404].includes(error.status));
        if (!retryable) throw error;
        if (attempt === 3)
          throw new Error('Download failed after 3 attempts: ' + url, { cause: error });
        console.warn(
          `Retrying download (${attempt}/3): ${url} (${typeof code === 'string' ? code : error.message})`,
        );
        await delay(attempt * 1000);
      }
    }
    // 摘要错误不是网络瞬断；不重试，也不替换已有缓存。
    if ((await digest(temporary)) !== sha) throw new Error('Checksum mismatch: ' + url);
    fs.renameSync(temporary, file);
  } finally {
    fs.rmSync(temporary, { force: true });
  }
}
const pins = [
  [
    'https://raw.githubusercontent.com/mackron/miniaudio/0.11.23/miniaudio.h',
    'miniaudio.h',
    '7e4f3f13c8fe66df2080ac3dd12a89193e3c2463cb7f067c798abd7331cd8ee6',
  ],
  [
    'https://raw.githubusercontent.com/nothings/stb/f0569113c93ad095470c54bf34a17b36646bbbb5/stb_vorbis.c',
    'stb_vorbis.c',
    '4c7cb2ff1f7011e9d67950446b7eb9ca044f2e464d76bfbb0b84dd2e23e65636',
  ],
  [
    'https://raw.githubusercontent.com/mackron/miniaudio/0.11.23/extras/decoders/libopus/miniaudio_libopus.h',
    'extras/decoders/libopus/miniaudio_libopus.h',
    '2d15bc4acb91a9775babe25527654f75ecc970ecdb05cdf2382a43d8e3eaed97',
  ],
  [
    'https://raw.githubusercontent.com/mackron/miniaudio/0.11.23/extras/decoders/libopus/miniaudio_libopus.c',
    'extras/decoders/libopus/miniaudio_libopus.upstream.c',
    'd58586494c65a4604c7b3d2e0a78851a9ed4ec8a56b68b300aa423a96c9e16ac',
  ],
  [
    'https://downloads.xiph.org/releases/ogg/libogg-1.3.6.tar.xz',
    'libogg-1.3.6.tar.xz',
    '5c8253428e181840cd20d41f3ca16557a9cc04bad4a3d04cce84808677fa1061',
  ],
  [
    'https://downloads.xiph.org/releases/opus/opus-1.6.1.tar.gz',
    'opus-1.6.1.tar.gz',
    '6ffcb593207be92584df15b32466ed64bbec99109f007c82205f0194572411a1',
  ],
  [
    'https://downloads.xiph.org/releases/opus/opusfile-0.12.tar.gz',
    'opusfile-0.12.tar.gz',
    '118d8601c12dd6a44f52423e68ca9083cc9f2bfe72da7a8c1acb22a80ae3550b',
  ],
  [
    'https://codeload.github.com/ggml-org/llama.cpp/tar.gz/b1b770d90d94cad9e9ea5b993bdbc383a522fb28',
    'llama-native.tar.gz',
    'ae8556670b17c25931cd39eb7c95617650eaf6091bbcff206750583ddde1acb4',
  ],
];
async function prepareSources(sources, sherpa, sha, asset) {
  fs.mkdirSync(sources, { recursive: true });
  for (const [url, name, sha] of pins) await download(url, path.join(sources, name), sha);
  // CUDA 工件由上游单独发布，头文件必须与实际链接的工件版本一致。
  const version = sherpa.split('-')[2];
  const headerSha = {
    'v2.0.1': '5698f38ba09ad2bdf085c56a6cbbd7741acf15e25f4ce5c7097b9702cadf437f',
    'v2.0.3': '1f738de63a206328253ff471edda96b011fa1bd6f2a028f82967a7761abc2edd',
  }[version];
  if (!headerSha) throw new Error('Missing sherpa-onnx header digest: ' + version);
  const releaseUrl = 'https://github.com/k2-fsa/sherpa-onnx/releases/download/';
  await download(
    'https://raw.githubusercontent.com/k2-fsa/sherpa-onnx/' +
      version +
      '/sherpa-onnx/c-api/c-api.h',
    path.join(sources, 'sherpa-headers/sherpa-onnx/c-api/c-api.h'),
    headerSha,
  );
  await download(
    releaseUrl + version + '/' + sherpa + '.tar.bz2',
    path.join(sources, 'sherpa.tar.bz2'),
    sha,
    asset && `https://api.github.com/repos/k2-fsa/sherpa-onnx/releases/assets/${asset}`,
  );
  for (const [archive, directory] of [
    ['libogg-1.3.6.tar.xz', 'libogg-1.3.6'],
    ['opus-1.6.1.tar.gz', 'opus-1.6.1'],
    ['opusfile-0.12.tar.gz', 'opusfile-0.12'],
    ['llama-native.tar.gz', 'llama.cpp-b1b770d90d94cad9e9ea5b993bdbc383a522fb28'],
    ['sherpa.tar.bz2', sherpa],
  ])
    if (!fs.existsSync(path.join(sources, directory)))
      run('tar', ['-xf', archive], { cwd: sources });
  const decoder = path.join(sources, 'extras/decoders/libopus/miniaudio_libopus.c');
  fs.copyFileSync(
    path.join(sources, 'extras/decoders/libopus/miniaudio_libopus.upstream.c'),
    decoder,
  );
  // 与 macOS 使用同一份上游双声道修复。
  run('git', [
    'apply',
    '--unsafe-paths',
    '--directory=' + path.join(sources, 'extras/decoders/libopus'),
    path.join(root, 'macos/inference/opus-stereo.patch'),
  ]);
}
async function copyLicenses(sources, engines) {
  const licenses = path.join(engines, 'licenses');
  fs.mkdirSync(licenses, { recursive: true });
  for (const [file, name] of [
    ['llama.cpp-b1b770d90d94cad9e9ea5b993bdbc383a522fb28/LICENSE', 'llama.cpp-LICENSE'],
    ['llama.cpp-b1b770d90d94cad9e9ea5b993bdbc383a522fb28/common/base64.hpp', 'base64-LICENSE'],
    ['libogg-1.3.6/COPYING', 'libogg-LICENSE'],
    ['opus-1.6.1/COPYING', 'opus-LICENSE'],
    ['opusfile-0.12/COPYING', 'opusfile-LICENSE'],
  ])
    fs.copyFileSync(path.join(sources, file), path.join(licenses, name));
  for (const [url, name, sha] of [
    [
      'https://raw.githubusercontent.com/nlohmann/json/v3.12.0/LICENSE.MIT',
      'nlohmann-LICENSE',
      '46a65cffd1ea955132d95a8dd921640714a8d6b537d2e4e482d31145ae95b603',
    ],
    [
      'https://raw.githubusercontent.com/k2-fsa/sherpa-onnx/v2.0.3/LICENSE',
      'sherpa-LICENSE',
      'cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30',
    ],
  ])
    await download(url, path.join(licenses, name), sha);
  fs.copyFileSync(
    path.join(root, 'macos/inference/onnxruntime-LICENSE'),
    path.join(licenses, 'onnxruntime-LICENSE'),
  );
  for (const name of ['miniaudio.h', 'stb_vorbis.c']) {
    const text = fs.readFileSync(path.join(sources, name), 'utf8'),
      index = text.lastIndexOf('This software is available');
    if (index < 0) throw new Error('License missing: ' + name);
    fs.writeFileSync(path.join(licenses, name + '-LICENSE'), text.slice(index));
  }
}
function windowsSherpa(variant) {
  switch (variant) {
    case 'cpu':
      return [
        'sherpa-onnx-v2.0.3-win-x64-shared-MT-Release-no-tts-lib',
        '06bfa330d96cba1963fc7f43df1049db785e0662724a15ff8eb8467d3086db16',
        '781600449',
      ];
    case 'cuda':
      return [
        'sherpa-onnx-v2.0.1-cuda-12.x-cudnn-9.x-onnxruntime1.28.2-win-x64-cuda',
        'cd983fa95431a8a08555b15005e1effd0b771f161d30f7f3bd52d518da48f6b6',
        '678821853',
      ];
    case 'cuda13':
      return [
        'sherpa-onnx-v2.0.1-cuda-13.x-cudnn-9.x-onnxruntime1.28.2-win-x64-cuda',
        '206f56c80cca702ca564fb21e48462f4210a13f941de32c336a4c6debb1e9efb',
        '678810659',
      ];
    default:
      throw new Error('Invalid Windows backend');
  }
}
function nativeOutput(variant = 'cpu') {
  if (variant === 'cpu') return out;
  windowsSherpa(variant);
  return path.join(out, variant);
}
async function buildNative(variant = 'cpu') {
  const [sherpa, sha, asset] = windowsSherpa(variant);
  if (process.platform !== 'win32' || process.arch !== 'x64')
    throw new Error('Build on Windows x64 with Visual Studio C++');
  const cuda = variant !== 'cpu';
  const output = nativeOutput(variant);
  const sources = path.join(output, 'sources');
  await prepareSources(sources, sherpa, sha, asset);
  const build = path.join(output, 'build');
  run('cmake', [
    '-S',
    'windows',
    '-B',
    build,
    '-A',
    'x64',
    '-DSOURCES=' + sources.replaceAll('\\', '/'),
    '-DSHERPA=' + path.join(sources, sherpa).replaceAll('\\', '/'),
    '-DBREVIA_SHERPA_CUDA=' + (cuda ? 'ON' : 'OFF'),
  ]);
  run('cmake', ['--build', build, '--config', 'Release', '--parallel', '4']);
  run(path.join(build, 'Release/native-helpers-test.exe'), []);
  run(path.join(build, 'Release/audio-test.exe'), []);
  run(path.join(build, 'Release/decode-test.exe'), []);
  const engines = path.join(output, 'engines');
  fs.mkdirSync(engines, { recursive: true });
  fs.copyFileSync(
    path.join(root, 'windows/funasr-cpu.conf'),
    path.join(engines, 'funasr-cpu.conf'),
  );
  fs.copyFileSync(
    path.join(build, 'Release/brevia-inference.exe'),
    path.join(engines, 'brevia-inference.exe'),
  );
  const dlls = fs.readdirSync(path.join(sources, sherpa, 'lib')).filter((n) => n.endsWith('.dll'));
  if (cuda) {
    for (const name of ['onnxruntime_providers_cuda.dll', 'onnxruntime_providers_shared.dll'])
      if (!dlls.includes(name)) throw new Error('Missing CUDA runtime library: ' + name);
  }
  for (const name of dlls)
    fs.copyFileSync(path.join(sources, sherpa, 'lib', name), path.join(engines, name));
  run(path.join(engines, 'brevia-inference.exe'), [], { input: '', stdio: 'pipe', timeout: 30000 });
  await copyLicenses(sources, engines);
  return { out: output, engines, audio: path.join(build, 'Release/brevia-audio.exe') };
}
if (require.main === module)
  buildNative(process.argv[2]?.replace(/^--/, '')).catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
module.exports = {
  buildNative,
  nativeOutput,
  windowsSherpa,
  prepareSources,
  copyLicenses,
  run,
  download,
  digest,
};
