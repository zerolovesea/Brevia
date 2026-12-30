import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { extname, join, resolve, sep } from 'node:path';
import { createServer } from 'node:http';
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';

// 只给官网现有的可定位动画接上导出时钟，不重新绘制应用界面。
const root = resolve(fileURLToPath(new URL('../', import.meta.url)));
const project = join(root, 'output/readme-gif-export');
const assets = join(root, 'docs/assets/showcase/desktop');
const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;
const scenes = {
  capsule: { query: 'scene=capsule', start: 0, duration: 26 },
  'ai-notes': { current: true, start: 10, duration: 4.8 },
  glossary: { current: true, start: 56, duration: 9 },
  phone: { current: true, start: 32, duration: 8 },
  live: { current: true, start: 0, duration: 10 },
  polish: { current: true, start: 0, duration: 10 },
  summary: { current: true, start: 20, duration: 12 },
  library: { query: 'scene=library', start: 0, duration: 12 },
  'phone-microphone': {
    query: 'scene=live&capture=microphone',
    start: 6.2,
    duration: 17,
  },
};
const [onlyScene, onlyLanguage] = process.argv.slice(2);
assert(
  !onlyScene || onlyScene === '--screenshots' || Object.hasOwn(scenes, onlyScene),
  'Unknown scene',
);
assert(!onlyLanguage || ['zh', 'en'].includes(onlyLanguage), 'Unknown language');
const current = Object.keys(scenes).filter(
  (name) => scenes[name].current && (!onlyScene || onlyScene === name),
);
if (onlyScene === '--screenshots' || current.length) {
  const server = createServer((request, response) => {
    const file = resolve(root, '.' + new URL(request.url, 'http://localhost').pathname);
    if (!file.startsWith(root + sep)) return response.writeHead(403).end();
    try {
      const types = {
        '.html': 'text/html',
        '.js': 'text/javascript',
        '.css': 'text/css',
        '.wasm': 'application/wasm',
        '.svg': 'image/svg+xml',
      };
      response
        .writeHead(200, { 'Content-Type': types[extname(file)] || 'application/octet-stream' })
        .end(readFileSync(file));
    } catch {
      response.writeHead(404).end();
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const browser = await chromium.launch();
  try {
    async function load(lang, name) {
      const focus = name === 'polish';
      const page = await browser.newPage({
        viewport: focus ? { width: 1024, height: 640 } : { width: 1280, height: 800 },
        deviceScaleFactor: focus ? 2.5 : 2,
      });
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('console', (message) => {
        if (message.type() === 'error') errors.push(message.text());
      });
      await page.goto(
        `http://127.0.0.1:${server.address().port}/website/app-motion.html?lang=${lang}&version=v${version}`,
      );
      // 胶囊就绪时官网会重绘当前场景，待重绘完成再开始录制。
      await page.waitForFunction(
        () =>
          !!window.appMotion &&
          !!document.querySelector('iframe:not(.pair-phone)')?.contentWindow.capsulePreview,
      );
      assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'light');
      await page.evaluate(() => {
        // 演示页没有音频播放器，展开原话时无需同步播放状态。
        window.syncQuotePlayback = () => {};
        return document.fonts.ready;
      });
      return { page, errors };
    }
    for (const lang of onlyLanguage ? [onlyLanguage] : ['zh', 'en']) {
      mkdirSync(join(assets, lang), { recursive: true });
      for (const name of current) {
        const { page, errors } = await load(lang, name);
        await capture(page, lang, name, errors);
        await page.close();
      }
      if (onlyScene !== '--screenshots') continue;
      const { page, errors } = await load(lang);
      for (const [name, time] of Object.entries({
        'ai-notes': 12500,
        summary: 28000,
        phone: 39000,
        agent: 54500,
        capsule: 17000,
      })) {
        await page.evaluate((time) => {
          window.appMotion.render(time);
          if (time === 28000)
            document.querySelector('.cause-tree-topic .evidence-claim').open = true;
          for (const animation of document.getAnimations())
            if (Number.isFinite(animation.effect?.getComputedTiming().endTime)) animation.finish();
        }, time);
        if (name === 'phone')
          await page.waitForFunction(
            () => !!document.querySelector('.pair-phone').contentWindow.showMeetingPreview,
          );
        if (name === 'phone') await page.evaluate((time) => window.appMotion.render(time), time);
        if (name === 'capsule')
          await page.locator('.app-shell').evaluate((shell) => (shell.style.opacity = '0'));
        await page.evaluate(() => document.fonts.ready);
        await page.waitForTimeout(500);
        const target =
          name === 'capsule'
            ? page.frameLocator('iframe:not(.pair-phone)').locator('.capsule-shell')
            : page.locator('body');
        assert.deepEqual(errors, [], `${lang}/${name}: page errors`);
        if (name === 'ai-notes') assert(await page.locator('[data-ai-suggestion]').isVisible());
        await target.screenshot({ path: join(assets, lang, `${name}.png`) });
      }
      await page.close();
    }
  } finally {
    await browser.close();
    server.close();
  }
  if (onlyScene) process.exit(0);
}
mkdirSync(project, { recursive: true });
for (const name of ['frontend', 'website'])
  cpSync(join(root, name), join(project, name), { recursive: true });
const gsap = join(project, 'gsap.min.js');
// 固定版本并缓存官方分发文件，逐帧渲染时不访问外网。
try {
  readFileSync(gsap);
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
  const response = await fetch('https://cdn.jsdelivr.net/npm/gsap@3.14.2/dist/gsap.min.js');
  if (!response.ok) throw Error(`GSAP download: ${response.status}`);
  writeFileSync(gsap, await response.text());
}
for (const lang of onlyLanguage ? [onlyLanguage] : ['zh', 'en']) {
  mkdirSync(join(assets, lang), { recursive: true });
  for (const [name, { query, start, duration, current }] of Object.entries(scenes)) {
    if (current || (onlyScene && name !== onlyScene)) continue;
    const source = `product-motion.html?${query}&lang=${lang}&manual=1&version=v${version}`;
    writeFileSync(
      join(project, 'index.html'),
      `<!doctype html>
<html lang="${lang}">
<head><meta charset="UTF-8"><title>Brevia</title>
<script src="./gsap.min.js"></script>
<style>
html,body{margin:0;width:100%;height:100%;overflow:hidden;background:white}
#root{position:relative;width:100%;height:100%;overflow:hidden}
iframe{display:block;width:1280px;height:800px;border:0;transform:scale(2);transform-origin:top left}
</style></head>
<body><div id="root" data-composition-id="main" data-start="0"
  data-width="2560" data-height="1600" data-duration="${duration}">
<iframe title="Brevia" src="./website/${source}"></iframe>
</div><script>
const frame=document.querySelector('iframe');
let registered=false;
function ready(){
  const player=frame.contentWindow.productMotion;
  const seek=player?.seek;
  if(!player||registered)return;
  registered=true;
  const clock={
    get position(){return 0},
    set position(seconds){
      seek((${start}+seconds)*1000);
      // 网页手动播放会暂停 CSS 入场动画；导出时显示控件完整终态。
      for(const animation of frame.contentDocument.getAnimations())
        if(Number.isFinite(animation.effect?.getComputedTiming().endTime))animation.finish();
    }
  };
  seek(${start}*1000);
  const tl=gsap.timeline({paused:true});
  tl.to(clock,{position:${duration},duration:${duration},ease:'none'});
  window.__timelines['main']=tl;
  window.__hfForceTimelineRebind?.();
}
frame.addEventListener('load',ready);
addEventListener('message',event=>{
  if(event.source===frame.contentWindow&&event.data?.type==='brevia-motion-ready')ready();
});
</script></body></html>`,
    );
    const output = join(assets, lang, `${name}.gif`);
    console.log(`Exporting ${lang}/${name} (${duration}s, 2560 × 1600)`);
    execFileSync(
      'npx',
      [
        '--yes',
        'hyperframes@0.8.167',
        'render',
        project,
        '--format',
        'gif',
        '--fps',
        '20',
        '--workers',
        '1',
        '--output',
        output,
      ],
      { stdio: 'inherit' },
    );
    verify(output, name, duration);
  }
}

function verify(output, name, duration) {
  const gif = readFileSync(output);
  assert.equal(gif.subarray(0, 6).toString(), 'GIF89a');
  assert.equal(gif.readUInt16LE(6), 2560);
  assert.equal(gif.readUInt16LE(8), 1600);
  assert(gif.length < 10 * 1024 * 1024, `${name}: GIF exceeds 10 MiB`);
  const { streams } = JSON.parse(
    execFileSync(
      'ffprobe',
      ['-v', 'error', '-show_entries', 'stream=nb_frames,duration', '-of', 'json', output],
      { encoding: 'utf8' },
    ),
  );
  assert.equal(Number(streams[0].nb_frames), duration * 20, `${name}: incomplete GIF`);
  assert.equal(Number(streams[0].duration), duration, `${name}: incorrect GIF duration`);
}

// 桌面端真实控件与动效，仅替换模型服务和示例会议，不发送在线请求。
function preparePolish() {
  appMotion.render(8900);
  document.querySelector('.app-shell').classList.add('is-library-hidden');
  const chinese = document.documentElement.lang.startsWith('zh');
  const model = 'Gemma 4 E4B';
  Object.assign(window, {
    breviaClient: { state: { meeting: currentMeetingDetail } },
    meetingActive: true,
    aiOnboardingCopy: BreviaLocaleData.appCopy.aiOnboardingCopy,
    getWorkspaceName: () => workspaces[0].name,
    modelPaths: new Set([model]),
    generationModelOptions: () => [{ service: { provider: 'built-in', model }, title: model }],
    positionFloating(panel, anchor) {
      const { right, bottom } = anchor.getBoundingClientRect();
      panel.style.left = right - panel.offsetWidth + 'px';
      panel.style.top = bottom + 4 + 'px';
    },
  });
  const root = document.querySelector('#transcript-scroll');
  const input = chinese
    ? '嗯，我们，我们周五前把新版原型发到飞叔群里。'
    : 'Let’s, um, let’s share the prototype in Fig ma by Friday.';
  const result = chinese
    ? '我们周五前把新版原型发到飞书群里。'
    : 'Let’s share the prototype in Figma by Friday.';
  const samples = chinese
    ? ['第一次使用时，先让用户开始录音。', '好，模型设置可以放到后面。', input]
    : [
        'Let people start recording right away.',
        'Agreed. We can move model settings to a later step.',
        input,
      ];
  const names = chinese ? ['林晓', '陈默'] : ['Alex', 'Sam'];
  const times = ['00:04', '00:08', '00:16'];
  root.innerHTML = samples
    .map((text, i) =>
      renderTranscriptSegment({
        live: true,
        speaker: { id: String(i % 2), name: names[i % 2] },
        text,
        time: times[i],
        segmentId: 'sample-' + i,
      }),
    )
    .join('');
  document.querySelector('#translation-toggle').dataset.enabled = 'false';
  const row = root.lastElementChild;
  row.hidden = true;
  const toggle = document.querySelector('[data-live-polish]');
  let motions = [];
  window.renderPolishFrame = (ms) => {
    const time = String(12 + Math.floor(ms / 1000));
    document.querySelector('#timer').textContent = '00:00:' + time;
    document.querySelector('.navigation-meeting .library-activity time').textContent = '00:' + time;
    if (ms === 750) toggle.click();
    if (ms === 3000) document.querySelector('.polish-form').requestSubmit();
    if (ms >= 3400 && ms < 5350) {
      row.hidden = false;
      row.querySelector('.segment-copy p').textContent = input.slice(
        0,
        Math.ceil((input.length * (ms - 3400)) / 1550),
      );
    }
    if (ms === 5350) {
      const before = capturePolishRows(root, new Map([['sample-2', result]]));
      updateLiveTranscriptText(row, result, input);
      animatePolishChanges(root, before);
      motions = root
        .getAnimations({ subtree: true })
        .filter((a) => Number.isFinite(a.effect.getComputedTiming().endTime));
      for (const motion of motions) motion.pause();
    }
    for (const motion of motions) motion.currentTime = ms - 5350;
    if (ms === 6350) {
      for (const motion of motions) motion.finish();
      motions = [];
    }
    if (ms === 6750)
      showPageTooltip(row.querySelector('mark.polish-change[data-change="replaced"]:last-of-type'));
    if (ms === 8150) showPageTooltip(row.querySelector('.polish-original'));
    if (ms === 9700) hidePageTooltip();
    if (
      ms === 9000 &&
      (!document.querySelector('.app-shell.is-library-hidden') ||
        toggle.getAttribute('aria-pressed') !== 'true' ||
        !document.querySelector('.polish-original-tooltip:not([hidden])'))
    )
      throw Error('Incomplete polish preview');
  };
}
async function capture(page, lang, name, errors) {
  const { start, duration } = scenes[name];
  console.log(`Exporting ${lang}/${name} (${duration}s, 2560 × 1600)`);
  mkdirSync(project, { recursive: true });
  const output = join(assets, lang, name + '.gif');
  if (name === 'phone') {
    await page.evaluate(() => appMotion.render(32000));
    await page.waitForFunction(
      () => !!document.querySelector('.pair-phone').contentWindow.showMeetingPreview,
    );
    await page.waitForTimeout(500);
  }
  if (name === 'polish') await page.evaluate(preparePolish);
  const frames = mkdtempSync(join(project, name + '-'));
  try {
    for (let i = 0; i < duration * 20; i++) {
      await page.evaluate(
        ({ name, time }) => {
          if (name === 'polish') window.renderPolishFrame(time);
          else window.appMotion.render(time);
          if (name === 'phone')
            document.querySelector('.pair-phone').contentWindow.playMobilePreview(false);
          if (name === 'summary' && time >= 28000) {
            const claim = document.querySelector('.cause-tree-topic .evidence-claim');
            claim.open = true;
          }
          for (const a of document.getAnimations()) {
            if (a.playState === 'paused') continue;
            if (Number.isFinite(a.effect?.getComputedTiming().endTime)) a.finish();
            else a.pause();
          }
        },
        { name, time: start * 1000 + i * 50 },
      );
      if (name === 'phone') await page.waitForTimeout(30);
      const file = join(frames, String(i).padStart(4, '0') + '.png');
      await page.screenshot({ path: file });
    }
    assert.deepEqual(errors, [], `${lang}/${name}: page errors`);
    const source = ['-v', 'error', '-y', '-framerate', '20', '-i', join(frames, '%04d.png')];
    const palette = join(frames, 'palette.png');
    execFileSync('ffmpeg', [...source, '-vf', 'palettegen', '-frames:v', '1', palette]);
    const gif = join(frames, 'result.gif');
    execFileSync('ffmpeg', [
      ...source,
      '-i',
      palette,
      '-lavfi',
      'paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle',
      '-loop',
      '0',
      gif,
    ]);
    verify(gif, name, duration);
    cpSync(gif, output);
  } finally {
    rmSync(frames, { recursive: true });
  }
}
