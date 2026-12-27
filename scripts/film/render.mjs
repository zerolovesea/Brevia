import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { chromium, errors } from 'playwright';

import { duration, fps, panel, previews, shotAt, storyAt } from './scene.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const output = join(root, 'dist/film');
const args = process.argv.slice(2);
assert.ok(
  args.length === 0 || (args.length === 1 && args[0] === '--previews'),
  '用法：npm run film -- [--previews]',
);
const previewOnly = args[0] === '--previews';
const width = previewOnly ? 1440 : 2880;
const height = (width * panel.height) / panel.width;
const frames = join(output, previewOnly ? 'previews' : 'frames');
const twins = join(output, previewOnly ? 'preview-twin' : 'twin');
const origin = 'http://brevia-film.local';
const chunkSize = 4 * 1024 * 1024;
const frameCount = fps * duration;
const nameOfFrame = (index) => String(index).padStart(4, '0');
const types = {
  '.html': 'text/html',
  '.css': 'text/css',
  '.mjs': 'text/javascript',
  '.js': 'text/javascript',
  '.png': 'image/png',
};
const files = new Map(
  [
    'twin.html',
    'twin.css',
    'composite.html',
    'composite.mjs',
    'scene.mjs',
    'frontend/desktop-shell.css',
    'frontend/ui-components.js',
  ].map((name) => ['/' + name, join(name.includes('/') ? root : here, name)]),
);

function checkPng(data, width, height) {
  assert.equal(data.subarray(1, 4).toString(), 'PNG');
  assert.equal(data.readUInt32BE(16), width);
  assert.equal(data.readUInt32BE(20), height);
}

function run(command, args, capture = false) {
  const result = spawnSync(command, args, {
    encoding: 'utf8',
    stdio: capture ? ['ignore', 'pipe', 'inherit'] : 'inherit',
  });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, `${command} 退出状态 ${result.status ?? result.signal}`);
  return result.stdout;
}

function checkVideo(path, codec, width, height, format) {
  const report = JSON.parse(
    run(
      'ffprobe',
      ['-v', 'error', '-select_streams', 'v:0', '-show_streams', '-of', 'json', path],
      true,
    ),
  );
  const [stream] = report.streams;
  assert.equal(stream.codec_name, codec);
  assert.equal(stream.width, width);
  assert.equal(stream.height, height);
  assert.equal(stream.pix_fmt, format);
  assert.equal(stream.color_space, 'bt709');
  assert.equal(stream.color_primaries, 'bt709');
  assert.equal(stream.color_transfer, 'iec61966-2-1');
  assert.equal(stream.avg_frame_rate, `${fps}/1`);
  assert.equal(Number(stream.nb_frames), frameCount);
  assert.equal(Number(stream.duration), duration);
  if (codec === 'av1') assert.equal(stream.level, 12);
}

async function capture(shots, frameWritten) {
  const browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
    args: process.platform === 'darwin' ? ['--use-angle=metal'] : [],
  });
  try {
    const context = await browser.newContext({
      viewport: panel,
      deviceScaleFactor: 3,
      colorScheme: 'dark',
    });
    let texture;
    await context.route(origin + '/**', async (route) => {
      const path = new URL(route.request().url()).pathname;
      const contentType = types[extname(path)];
      if (path === '/frame.png') return route.fulfill({ contentType, body: texture });
      const file = files.get(path);
      if (!file) return route.fulfill({ status: 404 });
      return route.fulfill({ contentType, body: await readFile(file) });
    });
    const [twin, composite] = await Promise.all([context.newPage(), context.newPage()]);
    const errors = [];
    for (const page of [twin, composite]) page.on('pageerror', (error) => errors.push(error));
    await Promise.all([
      twin.goto(origin + '/twin.html'),
      composite.goto(origin + '/composite.html?width=' + width),
    ]);
    if (errors.length) throw errors[0];
    const renderer = await composite.evaluate(() => window.filmRenderer);
    assert.ok(renderer, '合成器未启动');
    console.log(renderer);

    for (const { time, name } of shots) {
      await twin.evaluate(async (time) => {
        window.renderAt(time);
        await document.fonts.ready;
      }, time);
      texture = await twin.screenshot({ scale: 'device', timeout: 15_000 });
      checkPng(texture, panel.width * 3, panel.height * 3);
      await writeFile(join(twins, name + '.png'), texture);

      const length = await composite.evaluate(
        ([time, name]) => window.renderFrame(time, name),
        [time, name],
      );
      const chunks = [];
      for (let start = 0; start < length; start += chunkSize) {
        const chunk = await composite.evaluate(
          ([start, end]) => window.frameData.slice(start, end),
          [start, start + chunkSize],
        );
        chunks.push(Buffer.from(chunk, 'base64'));
      }
      const png = Buffer.concat(chunks);
      checkPng(png, width, height);
      await writeFile(join(frames, name + '.png'), png);
      frameWritten();
      const index = Math.round(time * fps);
      if (previewOnly || index % fps === 0 || index === frameCount - 1)
        console.log(`${time.toFixed(2)}s · ${name}.png`);
    }
    if (errors.length) throw errors[0];
  } finally {
    await browser.close();
  }
}

async function render() {
  await Promise.all([mkdir(frames, { recursive: true }), mkdir(twins, { recursive: true })]);
  const shots = previewOnly
    ? previews
    : Array.from({ length: frameCount }, (_, index) => ({
        time: index / fps,
        name: nameOfFrame(index),
      }));
  let next = 0;
  let retries = 0;
  while (next < shots.length) {
    try {
      await capture(shots.slice(next), () => {
        next += 1;
      });
    } catch (error) {
      // 长时间截图可能让 Chrome 的合成会话卡住，保留已写完的帧并重新启动浏览器。
      if (!(error instanceof errors.TimeoutError) || retries === 2) throw error;
      retries += 1;
      console.warn(`Chrome 截图超时，从 ${shots[next].name} 重新开始（${retries}/2）`);
    }
  }
}

assert.deepEqual(shotAt(0), shotAt(duration));
assert.deepEqual(storyAt(0), storyAt(duration));
assert.equal(shotAt(0).exposure, 0.15);
assert.equal(shotAt(0).defocus, 6);
assert.equal(shotAt(1).exposure, 1);
assert.deepEqual(
  previews.map(({ time }) => {
    const { stage, speakers } = storyAt(time);
    return [stage, speakers.map(({ name }) => name)];
  }),
  [
    ['live', ['林晓']],
    ['live', ['林晓', '陈默']],
    ['writing', ['林晓', '陈默', '林晓']],
    ['summary', ['林晓', '陈默', '林晓']],
  ],
);
assert.equal(storyAt(3.25).speakers[1].name, '说话人 2');

if (!previewOnly) {
  const encoders = run('ffmpeg', ['-hide_banner', '-encoders'], true);
  assert.match(encoders, /\blibsvtav1\b/, 'FFmpeg 缺少 libsvtav1 编码器');
  assert.match(encoders, /\blibx264\b/, 'FFmpeg 缺少 libx264 编码器');
  run('ffprobe', ['-version'], true);
  run('cwebp', ['-version'], true);
}

await render();

if (!previewOnly) {
  const encode = [
    '-hide_banner',
    '-loglevel',
    'warning',
    '-y',
    '-framerate',
    String(fps),
    '-i',
    join(frames, '%04d.png'),
    '-frames:v',
    String(frameCount),
    '-an',
    '-movflags',
    '+faststart',
  ];
  const color =
    'out_color_matrix=bt709,setparams=color_primaries=bt709:color_trc=iec61966-2-1:colorspace=bt709';
  const av1 = join(output, 'brevia-film.av1.mp4');
  const h264 = join(output, 'brevia-film.h264.mp4');
  run('ffmpeg', [
    ...encode,
    '-vf',
    'scale=' + color,
    '-c:v',
    'libsvtav1',
    '-pix_fmt',
    'yuv420p10le',
    '-preset',
    '6',
    '-crf',
    '40',
    '-g',
    '144',
    '-svtav1-params',
    'tune=0:film-grain=8:film-grain-denoise=1',
    av1,
  ]);
  run('ffmpeg', [
    ...encode,
    '-vf',
    'scale=1920:1200:flags=lanczos:' + color,
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    '-preset',
    'slow',
    '-crf',
    '22',
    h264,
  ]);
  checkVideo(av1, 'av1', width, height, 'yuv420p10le');
  checkVideo(h264, 'h264', 1920, 1200, 'yuv420p');
  const poster = join(frames, nameOfFrame(Math.round(previews.at(-1).time * fps)) + '.png');
  run('cwebp', [
    '-quiet',
    '-q',
    '90',
    '-resize',
    '1440',
    '900',
    poster,
    '-o',
    join(output, 'brevia-film.webp'),
  ]);
  await copyFile(join(here, 'player.html'), join(output, 'index.html'));
}
console.log(output);
