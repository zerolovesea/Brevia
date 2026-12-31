import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import './test-permissions.mjs';

const [
  html,
  css,
  app,
  meetings,
  meetingDetail,
  uiData,
  components,
  i18n,
  i18nData,
  asrCopy,
  tailwind,
  onboarding,
  workspaces,
  floatingCaption,
  floatingCaptionHtml,
] = await Promise.all(
  [
    'index.html',
    'styles.css',
    'app.js',
    'app-meetings.js',
    'app-meeting-detail.js',
    'ui-data.js',
    'ui-components.js',
    'i18n.js',
    'i18n-data.js',
    'asr-copy.js',
    'tailwind.css',
    'onboarding.js',
    'workspaces.js',
    'floating-caption.js',
    'floating-caption.html',
  ].map((file) => readFile(file)),
);
const providerSource = await readFile('summary-providers.js', 'utf8');
const js = Buffer.concat([Buffer.from(providerSource), app, meetings, meetingDetail, workspaces]);
const composeCss = await readFile('desktop-compose.css', 'utf8');
const desktopControls = await readFile('desktop-controls.js', 'utf8');
const startWorkspace = html
  .toString()
  .match(/<div class="start-workspace">([\s\S]*?)<\/section>/)?.[1];
assert.ok(startWorkspace, 'the home workspace exposes a dedicated start surface');
for (const mode of ['record', 'import'])
  assert.match(
    startWorkspace,
    new RegExp('data-view="prepare"\\s+data-prepare-mode="' + mode + '"'),
  );
assert.match(
  startWorkspace,
  /data-quick-recording/,
  'quick recording remains a distinct direct action',
);

const [backendClient, logo] = await Promise.all([
  readFile('backend-client.js'),
  readFile('assets/brevia-logo.svg'),
]);
const [desktopMain, preload, packageManifest, modelManifest] = await Promise.all([
  readFile('../desktop/main.js'),
  readFile('../desktop/preload.js'),
  readFile('../package.json', 'utf8').then(JSON.parse),
  readFile('../backend/models.json', 'utf8').then(JSON.parse),
]);

// ─── 这个文件测什么、不测什么 ─────────────────────────────────────────────────
//
// 前端多个 classic script 共享一个全局作用域，没有 bundler、也没有 DOM 测试环境，
// 所以断言分三层，各有明确边界：
//   1. **行为断言** — 纯逻辑/纯函数在 vm 或宿主 realm 里真跑一遍（model-selection、
//      app-utils、escapeHtml、summaryDocumentSections）。凡是「输入→输出」
//      能说清的东西，都必须在这里验证，而不是断言源码里出现过某个函数名。
//   2. **契约门禁** — 加载顺序、全局符号重复声明、动作接缝、令牌成对、暗色覆盖、对比度。
//      这些是"机制级不变量"：它们约束的是源码结构本身，因此只能读源码。
//   3. **结构断言** — 某个 CSS 类 / i18n 文案 / HTML 属性是否存在。这类断言读源码是
//      恰当的：它们描述的正是**源码形态**，而且比启动一次真实应用快几个数量级。
// 真实启动后的 DOM 行为由 `desktop/test-e2e.mjs`（CDP）覆盖，那才是端到端层。
// 因此"把结构断言也改成行为断言"不是目标——目标是让**逻辑**不靠源码文本证明。

// 新选择器只移动焦点；方向键跳过禁用项，实际提交仍由原有 click 控制器处理。
{
  let keydown;
  let opened = 0;
  let submitted = 0;
  const document = {
    activeElement: null,
    addEventListener: (type, callback) => {
      if (type === 'keydown') keydown = callback;
    },
  };
  const options = Array.from({ length: 4 }, (_, index) => ({
    disabled: index === 1,
    hasAttribute: (name) => name === 'aria-current' && index === 2,
    focus() {
      document.activeElement = this;
    },
    scrollIntoView() {},
    click() {
      submitted += 1;
    },
  }));
  const list = {
    hidden: true,
    querySelectorAll: () => options.filter((option) => !option.disabled),
  };
  const trigger = {
    disabled: false,
    click() {
      opened += 1;
      list.hidden = false;
    },
  };
  const select = {
    querySelector: (selector) => (selector === '[data-flow-select-toggle]' ? trigger : list),
  };
  const press = (key, target = { closest: () => select }) => {
    let prevented = false;
    keydown({
      key,
      target,
      preventDefault() {
        prevented = true;
      },
      stopPropagation() {},
    });
    return prevented;
  };
  runInNewContext(desktopControls, { document });
  assert.equal(press('ArrowDown'), true);
  assert.equal(opened, 1);
  assert.equal(document.activeElement, options[2], 'opening focuses the selected available option');
  press('ArrowDown');
  assert.equal(document.activeElement, options[3]);
  press('ArrowDown');
  assert.equal(document.activeElement, options[0], 'arrow navigation wraps');
  press('ArrowUp');
  assert.equal(document.activeElement, options[3]);
  press('Home');
  assert.equal(document.activeElement, options[0]);
  press('ArrowDown');
  assert.equal(document.activeElement, options[2], 'disabled options are skipped');
  press('End');
  assert.equal(document.activeElement, options[3]);
  assert.equal(submitted, 0, 'navigation must not commit an unconfirmed value');
  assert.equal(press('Enter'), false, 'native activation remains owned by the click controller');
  trigger.disabled = true;
  assert.equal(press('Home'), false);
  assert.equal(document.activeElement, options[3], 'disabled selects do not move focus');
  assert.equal(press('ArrowDown', { closest: () => null }), false);
}

// 模型选择的纯逻辑：与 index.html 同一种加载方式，测试直接拿合成清单跑真实边界。
// 在**宿主 realm** 里加载：模块只往 window 上挂东西，因此没必要用 vm。用 vm 会让模块
// 返回的数组带着另一个 realm 的原型，空数组的 deepStrictEqual 会以"结构相同但引用不等"
// 失败——那是测试脚手架的噪音，不是被测逻辑的问题。
const modelSelectionSource = (await readFile('model-selection.js')).toString();
const ms = modelSelectionSource.replace(/\r\n/g, '\n');
const previousWindow = globalThis.window;
globalThis.window = {};
try {
  await import(
    `data:text/javascript;base64,${Buffer.from(modelSelectionSource).toString('base64')}`
  );
  var MS = globalThis.window.BreviaModelSelection;
} finally {
  globalThis.window = previousWindow;
}
// 同一份源码会用于多条断言。每个文件只解码和归一化一次。
const sources = new WeakMap();
function text(value) {
  if (typeof value === 'string') return value.replace(/\r\n/g, '\n');
  if (!sources.has(value)) sources.set(value, value.toString('utf8').replace(/\r\n/g, '\n'));
  return sources.get(value);
}
assert.match(text(app), /const DEFAULT_REFINED_MODEL_ID = 'funasr-nano-int8';/);
assert.match(text(app), /hint\.textContent = userFacingError\(error\.message\)/);
assert.match(
  text(css),
  /\.capture-settings\{[^}]*grid-template-columns:repeat\(1,minmax\(0,1fr\)\)/,
);
assert.match(
  text(tailwind),
  /\.live-caption-controls\s+\{\s+@apply\s+flex\s+flex-wrap\s+items-center\s+gap-2;\s+\}/,
  'live controls fit the floating bar',
);
assert.match(
  text(html),
  /class="floating-control-bar live-control-bar"[^]*id="floating-caption-toggle"[^]*id="translation-toggle"[^]*id="live-model-toggle"[^]*id="pause"[^]*id="mark-important"[^]*id="end-meeting"/,
  'live tools precede pause, mark and end in the bottom toolbar',
);
assert.match(
  text(html),
  /class="player floating-control-bar"[^]*id="player-time"[^]*id="player-duration"[^]*id="play"[^]*id="progress"/,
  'playback time and duration precede the controls and timeline',
);
assert.match(
  text(tailwind),
  /\.secondary\s+\{\s+@apply\s+inline-flex\s+min-h-10/,
  'secondary actions do not fall back to a native light button in dark mode',
);
assert.match(
  await readFile('design-layout.css', 'utf8'),
  /html\[data-theme="dark"\] \.modal-danger\s*\{[^}]*color:\s*var\(--color-danger\);[^}]*border-color:\s*var\(--color-danger\)/,
  'dark destructive actions use the danger colour for text and border',
);
assert.match(text(app), /window\.brevia\.on\('meeting\.interrupted'/);
assert.match(text(app), /window\.brevia\.on\('transcript\.settled'/);
assert.match(
  text(app),
  /window\.brevia\.on\('transcript\.draft'/,
  'the in-progress paragraph gets its own line',
);
assert.match(text(app), /clearDraftSegments\(\);/, 'leaving a meeting drops the in-progress line');
assert.match(
  text(app),
  /transcript\.appendChild\(element\)/,
  'the in-progress line is pinned to the bottom, below confirmed subtitles',
);
assert.match(
  text(css),
  /\.segment\.is-draft/,
  'the in-progress line is styled apart from confirmed subtitles',
);
assert.match(
  text(app),
  /function setDetailLayoutMode\(mode\)/,
  'meeting details can swap their primary panel',
);
assert.match(
  text(html),
  /data-toggle-detail-mode="summary"/,
  'meeting details expose the swap control',
);
assert.match(
  text(html),
  /data-toggle-detail-mode="transcript"/,
  'meeting details expose the return control',
);
assert.match(
  text(tailwind),
  /\.detail-layout\.is-summary-mode > \.notes/,
  'summary mode expands the meeting summary panel',
);
assert.match(
  text(tailwind),
  /left: calc\(100% - 353px\)/,
  'swap control is centered on the panel divider',
);
assert.match(
  text(tailwind),
  /\.tab\s+\{\s+@apply\s+border-b\s+border-transparent\s+pb-4\s+text-\[13px\]\s+text-\[#666666\];\s+white-space:\s+nowrap;/,
  'narrow transcript tabs do not wrap per character',
);
assert.match(
  text(components),
  /data-edit-notes type="button" aria-label=/,
  'edit action uses an accessible icon button',
);
// 「字幕」tab 的铅笔必须编辑字幕本身：tabbar 随激活 tab 重建，保存走 segment.text 命令。
assert.match(
  text(components),
  /data-edit-transcript type="button" aria-label=/,
  'the subtitle tab exposes its own edit action',
);
assert.match(
  text(components),
  /data-transcript-cancel[^]*data-transcript-save type="button"[^>]*aria-label=/,
  'subtitle edits can be cancelled or saved',
);
assert.match(
  text(components),
  /detailActiveTab\s+===\s+'transcript'\s+&&\s+d\.transcriptEditable\s+&&\s+d\.refinedMode\s+!==\s+'fulltext'\s+&&\s+d\.refineState\s+!==\s+'refining'/,
  'subtitle editing waits for a settled per-segment transcript',
);
assert.match(
  text(app),
  /holder\.innerHTML = renderDetailTabbar\(\);/,
  'switching tabs refreshes the tabbar action',
);
assert.match(
  text(app),
  /if \(tabbar\) \{\n\s+const holder = document\.createElement\('div'\);/,
  'tab switching tolerates a missing tabbar',
);
assert.match(
  text(app),
  /window\.brevia\.segment\.saveText\(\{\s*meeting_id:\s*meeting\.id,\s*segments:\s*edits,?\s*\}\)/,
  'subtitle edits are saved in one batch request',
);
assert.match(
  text(app),
  /d\.transcriptDraft\[field\.dataset\.segmentText\] = field\.value/,
  'typed text is kept as a draft until save',
);
assert.match(
  text(meetingDetail),
  /segmentId: segment\.id/,
  'transcript entries carry the segment id used by inline editing',
);
assert.match(
  text(meetingDetail),
  /uiData\.detail\.transcriptEditable = meeting\.id !== liveMeetingId/,
  'a recording meeting cannot be edited while it is still being written',
);
assert.match(
  text(tailwind),
  /\.segment-text-input\s+\{\s+@apply\s+w-full/,
  'the inline editor is styled',
);
assert.match(text(preload), /saveText: invoke\('segment\.text'\)/);
assert.match(
  text(desktopMain),
  /handle\(\s*'segment\.text'/,
  'the desktop bridge validates subtitle edits',
);
assert.match(
  text(desktopMain),
  /'segment\.text',\s*\n?\s*id\.extend/,
  'the bridge forwards segment.text to the worker',
);
assert.match(
  text(desktopMain),
  /edit\.text\.length, 0\) <= 60000/,
  'one save stays inside the single-command transport limit',
);
assert.match(
  text(tailwind),
  /html\[data-theme=["\x27]?dark["\x27]?\]\s+#detail-view\s+\.final-transcript\s+\.segment-text-input/,
  'the inline editor is readable in dark mode',
);
assert.match(
  text(tailwind),
  /\.detail-notes-panel:has\(\.detail-notes-edit\)\s+\{\s+display:\s+flex;\s+overflow:\s+hidden;/,
  'detail editor toolbar stays outside the scrolling surface',
);
assert.match(
  text(components),
  /data-inline-summary-editor/,
  'summary editor renders in the detail panel',
);
assert.match(
  text(app),
  /data-save-inline-summary/,
  'inline summary edits save through the existing summary API',
);
const onboardingContext = {
  window: {},
  localStorage: { getItem: () => null, setItem() {} },
  navigator: { language: 'zh-CN' },
};
runInNewContext(text(onboarding), onboardingContext);
assert.deepEqual(
  Array.from(onboardingContext.window.BreviaOnboarding.defaultMeetingLanguages('zh')),
  ['zh'],
);
assert.deepEqual(
  Array.from(onboardingContext.window.BreviaOnboarding.defaultMeetingLanguages('ja')),
  ['ja'],
);
assert.deepEqual(
  Array.from(onboardingContext.window.BreviaOnboarding.defaultMeetingLanguages('ko')),
  ['ko'],
);
assert.deepEqual(
  Array.from(onboardingContext.window.BreviaOnboarding.defaultMeetingLanguages('en')),
  ['auto'],
);
// 「auto」的声明默认模型（Parakeet）不覆盖 zh/ja/ko：这三个界面必须给出显式会议语言，
// 否则默认会议会被路由到不支持该语言的模型。app.js 与 onboarding.js 口径必须一致。
assert.match(
  text(app),
  /\{\s*zh:\s*'zh',\s*ja:\s*'ja',\s*ko:\s*'ko'\s*\}\)?\[locale\]\s*\|\|\s*'auto'/,
  'app.js 会议语言默认值必须覆盖 zh/ja/ko',
);
assert.match(
  text(onboarding),
  /\{\s*zh:\s*'zh',\s*ja:\s*'ja',\s*ko:\s*'ko'\s*\}\)?\[locale\]\s*\|\|\s*'auto'/,
  'onboarding.js 会议语言默认值必须与 app.js 一致',
);
assert.match(text(app), /name="onboarding-model" value="\$\{escapeHtml\(model\.id\)\}"/);
// 识别模型文案表：每个分组必须覆盖全部八个界面语言，且每个模型 id / asr_role 都有文案。
// 缺一个语言就会在切换界面语言后掉进 undefined（或静默回落英文而没人发现）。
const asrCopyContext = { window: {} };
runInNewContext(text(i18nData), asrCopyContext);
runInNewContext(text(asrCopy), asrCopyContext);
const asrCopyData = asrCopyContext.window.BreviaAsrCopy;
const asrCopyLocales = asrCopyData.LOCALES;
assert.deepEqual(
  [...asrCopyLocales].sort(),
  ['zh', 'en', 'es', 'ja', 'ko', 'fr', 'de', 'ru'].sort(),
  'asr-copy.js must cover exactly the eight interface languages',
);
// 所有仍未退役的整句识别模型都必须有文案。
const asrModelCatalogIds = modelManifest
  .filter(({ stages, retired }) => (stages || []).includes('refined') && !retired)
  .map(({ id }) => id);
assert.equal(
  asrModelCatalogIds.length,
  new Set(asrModelCatalogIds).size,
  'refined model ids must be unique',
);
assert.ok(asrModelCatalogIds.length >= 2, 'expected several selectable recognition models');

for (const group of ['asrRole', 'tiers', 'model', 'recommended', 'setup', 'prepare']) {
  assert.ok(asrCopyData[group], `asr-copy.js must export ${group}`);
  for (const code of asrCopyLocales) {
    assert.ok(asrCopyData[group][code], `${group} missing locale ${code}`);
  }
}
for (const code of asrCopyLocales) {
  assert.equal(
    asrCopyData.setup[code].intro,
    undefined,
    `${code} recognition setup must omit the removed intro`,
  );
  for (const id of asrModelCatalogIds) {
    assert.ok(asrCopyData.model[code][id], `model.${code} missing ${id}`);
    assert.ok(asrCopyData.model[code][id].tagline, `model.${code}.${id} needs a tagline`);
  }
  for (const role of new Set(modelManifest.map(({ asr_role: role }) => role).filter(Boolean))) {
    assert.ok(asrCopyData.asrRole[code][role], `asrRole.${code} missing ${role}`);
  }
  // 速度/准确度是三档刻度，文案表必须为每档提供词。
  for (const axis of ['speed', 'quality']) {
    assert.equal(
      asrCopyData.tiers[code][axis].length,
      3,
      `tiers.${code}.${axis} must have 3 levels`,
    );
  }
}
assert.equal(
  asrCopyData.model.zh['funasr-nano-int8'].tagline,
  '通义实验室推出的轻量语音识别模型，约 8 亿参数，面向中文语音场景。支持普通话、粤语和英语，可识别多种中文方言与地方口音，适合中文会议、访谈和日常讨论。采用量化版本在本机离线运行，兼顾识别效果与资源占用。',
);
assert.equal(
  asrCopyData.model.zh['qwen3-asr-0.6b-int8'].tagline,
  '阿里云 Qwen 团队推出的多语种语音识别模型，约 6 亿参数。支持中、英、日、韩等 30 种语言及 22 种中文方言，覆盖多种地区口音，适合国际会议、跨语言沟通与多语种内容记录。',
);
assert.equal(
  asrCopyData.model.zh['parakeet-tdt-0.6b-v3-int8'].tagline,
  'NVIDIA 推出的高效语音识别模型，约 6 亿参数，支持英语、西班牙语、法语、德语、俄语等 25 种欧洲语言。可自动识别语种，生成标点与英文大小写，适合英语及欧洲语言会议、访谈和长录音转写。',
);
// 内层键集跨语种必须一致。某门语言少写一个字段时，渲染拿到的是 undefined 而不是
// 回落英文——中文界面正常、该语种界面缺一块，这类缺漏只有逐语种比对结构才发现得了。
// `recommended` 是扁平字符串表，不适用。
for (const group of ['asrRole', 'tiers', 'model', 'setup', 'prepare']) {
  const union = new Set();
  for (const code of asrCopyLocales)
    Object.keys(asrCopyData[group][code]).forEach((key) => union.add(key));
  for (const code of asrCopyLocales) {
    const missing = [...union].filter((key) => !(key in asrCopyData[group][code]));
    assert.deepEqual(missing, [], `${group}.${code} 缺少键：${missing.join(', ')}`);
  }
}
// 角色枚举必须与清单一致：清单加了新的 asr_role 而文案表没跟，会在卡片上漏掉角标。
assert.deepEqual(
  [...new Set(modelManifest.map(({ asr_role: role }) => role).filter(Boolean))].sort(),
  Object.keys(asrCopyData.asrRole.en).sort(),
  'asrRole keys must match the asr_role values declared in models.json',
);
// 第 3 条要求：不得用「比 X 慢」这类模型间比较来表达速度。
assert.doesNotMatch(
  text(asrCopy),
  /比 (FunASR|Qwen3|Whisper)/,
  'must not compare models against each other',
);
// 文案只讲「适合什么场景」：不得再单列一行「不适合什么」把缺点摊给用户。
// 这条会拦住 `caveat` 字段和「不支持中文 / 遇到西语会识别失败」这类写法回归。
for (const code of asrCopyLocales) {
  for (const id of asrModelCatalogIds) {
    const { caveat, tagline } = asrCopyData.model[code][id];
    assert.equal(
      caveat,
      undefined,
      `model.${code}.${id} must not carry a downside-only caveat line`,
    );
    assert.doesNotMatch(
      tagline,
      /不支持|识别失败|会失败|fails? on|not supported|no Chinese support|无法/i,
      `model.${code}.${id} must describe what the model suits, not what it cannot do`,
    );
  }
}
assert.doesNotMatch(
  text(asrCopy),
  /caveat:/,
  'asr-copy.js must not expose per-model downside lines',
);
// 首启页不再解释「必需组件无需选择」，tour 页也不再挂那句本机运行的小字。
assert.doesNotMatch(
  text(asrCopy),
  /bundledNote/,
  'bundled components are self-evident; no "no choice needed" note',
);
assert.doesNotMatch(
  text(js),
  /onboarding-tour-hint/,
  'the tour page must not render the removed hint line',
);
// ─── 加载顺序契约 ──────────────────────────────────────────────────────────────
//
// classic script 按页面顺序共享全局作用域。先确认依赖存在，避免 -1 被误判为更早加载。
const scripts = [...text(html).matchAll(/<script\b[^>]*\ssrc=["']\.\/([^"']+\.js)["']/g)].map(
  (match) => match[1],
);
assert.equal(new Set(scripts).size, scripts.length, '禁止重复加载同一脚本');
for (const [dependency, consumer] of [
  ['i18n-data.js', 'i18n.js'],
  ['i18n-data.js', 'asr-copy.js'],
  ['asr-copy.js', 'app.js'],
  ['i18n-runtime.js', 'ui-components.js'],
  ['ui-data.js', 'ui-components.js'],
  ['ui-components.js', 'app.js'],
  ['workspaces.js', 'app-meetings.js'],
  ['workspaces.js', 'app.js'],
  ['transcript-corrections.js', 'app.js'],
  ['changelog.js', 'app.js'],
  ['model-selection.js', 'app.js'],
  ['prompt-library.js', 'prompt-settings.js'],
  ['assets/vendor/gsap.min.js', 'assets/vendor/CustomEase.min.js'],
]) {
  const index = scripts.indexOf(dependency);
  assert.ok(
    index >= 0 && index < scripts.indexOf(consumer),
    `${dependency} 必须在 ${consumer} 之前加载`,
  );
}

// 第三方打包文件只参与加载顺序检查。应用脚本同时检查全局重名和顶层提前引用。
const scriptOrder = scripts.filter((file) => !file.startsWith('assets/vendor/'));
const scriptSources = new Map(
  await Promise.all(scriptOrder.map(async (file) => [file, await readFile(file, 'utf8')])),
);
const declaredBy = new Map();
const declaredTwice = [];
scriptOrder.forEach((file, index) => {
  const declarations = /^(?:(?:async\s+)?function|const|let|var|class)\s+([A-Za-z_$][\w$]*)/gm;
  for (const [, name] of scriptSources.get(file).matchAll(declarations)) {
    const previous = declaredBy.get(name);
    if (previous) declaredTwice.push(`${name}: ${previous.file} 与 ${file}`);
    else declaredBy.set(name, { file, index });
  }
});
assert.deepEqual(declaredTwice, [], `全局符号不得重复声明：\n${declaredTwice.join('\n')}`);

const orderViolations = [];
scriptOrder.forEach((file, index) => {
  const body = scriptSources.get(file);
  let depth = 0;
  body.split('\n').forEach((line, lineIndex) => {
    const trimmed = line.trim();
    const isTopLevelCode =
      !/^\s/.test(line) &&
      trimmed &&
      !/^(\/\/|\/\*|\*)/.test(trimmed) &&
      !/^(function|const|let|var|class|async function|\}|\)|;)/.test(trimmed);
    if (depth === 0 && isTopLevelCode) {
      for (const match of trimmed.matchAll(/(?<![\w$.])([A-Za-z_$][\w$]*)(?![\w$])/g)) {
        const info = declaredBy.get(match[1]);
        if (info && info.index > index) {
          orderViolations.push(
            `${file}:${lineIndex + 1} 顶层引用了后加载的 ${match[1]}（定义于 ${info.file}）`,
          );
        }
      }
    }
    for (const char of line) {
      if (char === '{') depth += 1;
      else if (char === '}') depth -= 1;
    }
  });
});
assert.deepEqual(
  orderViolations,
  [],
  `顶层代码不得引用后加载的符号，否则启动即报错：\n${orderViolations.join('\n')}`,
);
const componentContext = {
  document: { addEventListener() {} },
  Node: { TEXT_NODE: 3, ELEMENT_NODE: 1 },
  t: (key) => key,
};
runInNewContext(text(components), componentContext);
// 动效只处理真实键盘点击，不改变点击行为；快速重复按键取消上一段反馈。
let keyboardPress;
let reduceButtonMotion = false;
let cancelPressCount = 0;
const buttonAnimations = [];
runInNewContext(text(components), {
  document: {
    addEventListener(type, handler, capture) {
      if (type === 'click' && capture === true) {
        keyboardPress = handler;
        assert.equal(capture, true);
      }
    },
  },
  getComputedStyle: () => ({ getPropertyValue: () => '1' }),
  matchMedia: () => ({ matches: reduceButtonMotion }),
});
const motionButton = {
  disabled: false,
  closest() {
    return this;
  },
  matches() {
    return this.disabled;
  },
  animate(frames, options) {
    buttonAnimations.push({ frames, options });
    return { cancel: () => cancelPressCount++ };
  },
};
const pressEvent = { target: motionButton, isTrusted: true, detail: 0 };
keyboardPress(pressEvent);
assert.equal(buttonAnimations.length, 1);
assert.equal(buttonAnimations[0].options.duration, 260);
assert.equal(buttonAnimations[0].frames[1].scale, '.98');
keyboardPress(pressEvent);
assert.equal(cancelPressCount, 1);
reduceButtonMotion = true;
keyboardPress(pressEvent);
reduceButtonMotion = false;
motionButton.disabled = true;
keyboardPress(pressEvent);
motionButton.disabled = false;
keyboardPress({ ...pressEvent, isTrusted: false });
keyboardPress({ ...pressEvent, detail: 1 });
assert.equal(buttonAnimations.length, 2, '减少动态、禁用和非键盘点击不启动补充动画');
assert.match(componentContext.renderTaskProgressLabel('<long title>', 0), /&lt;long title&gt;/);
assert.match(componentContext.renderTaskProgressLabel('Meeting', 0), /task-progress-value.*0%/);
assert.doesNotMatch(componentContext.renderTaskProgressLabel('Waiting'), /task-progress-value/);
for (let level = 1; level <= 6; level++) {
  const heading = `${'#'.repeat(level)} Heading ${level}`;
  assert.equal(componentContext.renderMarkdown(heading), `<h${level}>Heading ${level}</h${level}>`);
  assert.equal(
    componentContext.renderMarkdown(`Paragraph\n${heading}`),
    `<p>Paragraph</p><h${level}>Heading ${level}</h${level}>`,
    'All heading levels must end the preceding paragraph without a blank line',
  );
}
assert.equal(componentContext.renderMarkdown('####### Literal'), '<p>####### Literal</p>');
assert.equal(
  componentContext.renderMarkdown('```\n#### Literal\n```'),
  '<pre><code>#### Literal</code></pre>',
);
assert.equal(
  componentContext.renderMarkdown('#### **Heading** <img src=x onerror=alert(1)>'),
  '<h4><strong>Heading</strong> &lt;img src=x onerror=alert(1)&gt;</h4>',
  'Higher headings retain inline formatting and escape raw HTML',
);
const markdownHeadingNodes = Array.from({ length: 6 }, (_, index) => ({
  nodeType: 1,
  tagName: `H${index + 1}`,
  childNodes: [{ nodeType: 3, textContent: `Heading ${index + 1}` }],
}));
assert.equal(
  componentContext.htmlToMarkdown({ childNodes: markdownHeadingNodes }),
  markdownHeadingNodes
    .map((_, index) => `${'#'.repeat(index + 1)} Heading ${index + 1}`)
    .join('\n\n'),
  'Editing and saving must preserve every heading level',
);
const readOnlyTasks = componentContext.renderMarkdown('- [ ] Pending\n- [x] Done');
assert.match(readOnlyTasks, /class="markdown-task-mark" role="checkbox" aria-checked="false"/);
assert.match(readOnlyTasks, /aria-checked="true"/);
assert.doesNotMatch(readOnlyTasks, /☐|☑/);
assert.match(
  componentContext.renderMarkdown('- parent\n  - child'),
  /<ul><li>parent<ul><li>child<\/li><\/ul><\/li><\/ul>/,
);
assert.match(
  componentContext.renderMarkdown('1. parent\n  1. child'),
  /<ol><li>parent<ol><li>child<\/li><\/ol><\/li><\/ol>/,
);
assert.match(
  componentContext.renderMarkdown('- parent\n  - child\n    - grandchild'),
  /<ul><li>parent<ul><li>child<ul><li>grandchild<\/li><\/ul><\/li><\/ul><\/li><\/ul>/,
);
for (const source of [
  '***bold***',
  '---heading',
  '___abc',
  'text\n***bold***',
  '# Heading\n---\nend',
]) {
  componentContext.markdownRegression = source;
  assert.ok(
    runInNewContext('renderMarkdown(markdownRegression)', componentContext, {
      timeout: 1000,
    }).includes('<'),
    'Markdown parser must make progress',
  );
}
// 手机作为音频源时只调用采集接口，不打开电脑上的媒体设备。
const phoneCalls = [];
const phoneContext = {
  window: {
    brevia: {
      mobile: {
        startCapture: async (payload) => {
          phoneCalls.push(payload);
          return { id: 'desktop-phone', tags: ['手机录音', '手机麦克风'] };
        },
        pauseCapture: async (payload) => {
          phoneCalls.push(payload);
          return { requested: true };
        },
      },
    },
  },
};
runInNewContext(text(backendClient), phoneContext);
{
  const context = {
    window: {
      brevia: { nativeAudio: { devices: async () => [{ deviceId: 'windows-mic', label: '' }] } },
    },
  };
  runInNewContext(text(backendClient), context);
  const devices = await context.window.breviaClient.listMicrophones();
  assert.equal(devices.length, 1);
  assert.equal(devices[0].deviceId, 'windows-mic');
  assert.equal(devices[0].label, '', '未授权时保留平台提供的空标签');
}
// WebKit 输入经过宿主，预览或缺少模型时都须释放硬件并撤销电平监听。
{
  const calls = [];
  const handlers = new Map();
  let meeting = { model_required: ['asr'] };
  let pauseFailure = false;
  const native = {
    devices: async () => [{ deviceId: 'device1', label: 'Mic' }],
    prepare: async (config) => {
      calls.push(['prepare', config]);
      return { micFellBack: false };
    },
    start: async ({ meeting_id }) => calls.push(['start', meeting_id]),
    pause: async ({ paused }) => calls.push(['pause', paused]),
    stop: async () => calls.push(['stop']),
  };
  const fake = {
    nativeAudio: native,
    on(type, fn) {
      handlers.set(type, fn);
      return () => handlers.delete(type);
    },
    permissions: { status: () => ({ systemAudioSupported: true }) },
    meeting: {
      start: async () => meeting,
      pause: async () => {
        if (pauseFailure) throw new Error('worker pause failed');
      },
      stop: async () => meeting,
    },
  };
  const context = { window: { brevia: fake }, console };
  runInNewContext(text(backendClient), context);
  const client = context.window.breviaClient;
  assert.equal((await client.listMicrophones())[0].deviceId, 'device1');
  client.setMicDevice('device1');
  await client.previewMic();
  await client.previewMic();
  assert.equal(calls.length, 1);
  assert.equal(calls[0][1].deviceId, 'device1');
  assert.equal(calls[0][1].preview, true);
  assert.equal(await client.start({}, { mic: true }), meeting);
  assert.equal(handlers.size, 0);
  assert.equal(calls.filter(([name]) => name === 'stop').length, 2);
  const stop = native.stop;
  let release;
  native.stop = () =>
    new Promise((resolve) => {
      release = resolve;
    });
  await client.previewMic();
  const closing = client.stopPreview();
  const pendingPreview = client.previewMic();
  const starting = client.start({}, { mic: true });
  await new Promise(setImmediate);
  assert.equal(calls.filter(([name]) => name === 'prepare').length, 3);
  native.stop = stop;
  release();
  await closing;
  assert.equal(await pendingPreview, false);
  assert.equal(await starting, meeting);
  assert.equal(client.preview, null);
  assert.equal(handlers.size, 0);
  client.adoptNativeRecording({ id: 'interrupted' }, { mic: true });
  native.stop = async () => {
    throw new Error('capture already gone');
  };
  const errors = [];
  context.console = { error: (...args) => errors.push(args) };
  assert.equal(await client.interrupt('interrupted'), true);
  assert.equal(errors.length, 1);
  assert.equal(client.state.meeting, null);
  assert.equal(client.capture, null);
  assert.equal(handlers.size, 0);
  native.stop = stop;
  context.console = console;
  meeting = { id: 'native' };
  await client.start({}, { mic: true, system: true });
  for (const previous of [false, true]) {
    await client.pause(previous);
    pauseFailure = true;
    await assert.rejects(client.pause(!previous), /worker pause failed/);
    assert.deepEqual(
      calls.slice(-2),
      [
        ['pause', !previous],
        ['pause', previous],
      ],
      'worker failure must restore the capture state, not only the pause button',
    );
    pauseFailure = false;
  }
  calls.length = 0;
  await client.pause(true);
  await client.pause(false);
  await client.stop(5000);
  assert.deepEqual(calls.slice(-3), [['pause', true], ['pause', false], ['stop']]);
  assert.equal(handlers.size, 0);
  calls.length = 0;
  client.adoptNativeRecording({ id: 'agent-recording' }, { mic: true });
  const adopted = client.capture;
  client.adoptNativeRecording({ id: 'agent-recording' }, { mic: true });
  assert.equal(client.capture, adopted, '重复确认不能替换采集或重复订阅');
  assert.equal(calls.length, 0, 'Agent 已打开设备，界面接管不能再 prepare/start');
  assert.equal(handlers.size, 2);
  await client.pause(true);
  await client.stop(5000);
  assert.deepEqual(calls, [['pause', true], ['stop']]);
  assert.equal(handlers.size, 0, 'Agent 录音结束同样释放事件订阅');
}
const phoneClient = phoneContext.window.breviaClient;
await phoneClient.start(
  { title: 'Desktop' },
  { mic: false, system: false, phone: 'paired-device' },
);
assert.equal(phoneClient.capture, null);
assert.equal(phoneClient.state.meeting.id, 'desktop-phone');
assert.equal(phoneCalls[0].device_id, 'paired-device');
await phoneClient.pause(true);
assert.equal(phoneCalls[1].meeting_id, 'desktop-phone');
assert.equal(phoneCalls[1].paused, true);
const localeContext = { window: {} };
runInNewContext(text(i18nData), localeContext);
// 设置搜索过滤已翻译的真实导航按钮，同时保持分组与空状态一致。
{
  let onSettingsInput;
  let settingsLocale = 'zh';
  const settingsNavigationContext = {
    t: (key) => localeContext.window.BreviaLocaleData.catalog[settingsLocale].labels[key] || key,
    document: {
      addEventListener(type, handler) {
        if (type === 'input') onSettingsInput = handler;
      },
    },
  };
  runInNewContext(text(components), settingsNavigationContext);
  for (const current of ['summary-model', 'ai-assist']) {
    const rendered = settingsNavigationContext.renderSettingsNavigation(current);
    assert.match(rendered, /data-settings-page="ai-features" aria-current="page"/);
    assert.equal((rendered.match(/aria-current="page"/g) || []).length, 1);
    assert.equal((rendered.match(/class="settings-nav-group"/g) || []).length, 3);
  }
  for (const code of ['zh', 'en', 'es', 'ja', 'ko', 'fr', 'de', 'ru']) {
    settingsLocale = code;
    const markup = settingsNavigationContext.renderSettingsNavigation('models');
    assert.match(markup, /data-settings-page="models" aria-current="page"/);
    const groups = [
      ...markup.matchAll(/<section class="settings-nav-group">([\s\S]*?)<\/section>/g),
    ].map((match) => {
      const buttons = [
        ...match[1].matchAll(
          /<button\b[^>]*data-settings-page="([^"]+)"[^>]*>([\s\S]*?)<\/button>/g,
        ),
      ].map((button) => ({
        key: button[1],
        textContent: button[2]
          .replace(/<[^>]*>/g, '')
          .replaceAll('&amp;', '&')
          .replaceAll('&#39;', "'"),
        hidden: false,
      }));
      return { buttons, hidden: false, querySelectorAll: () => buttons };
    });
    assert.equal(groups.flatMap((group) => group.buttons).length, 11);
    assert.ok(groups[1].buttons.some((b) => b.key === 'glossary'));
    assert.match(markup, /data-settings-page="prompts"/);
    const empty = { hidden: true };
    const navigation = { querySelectorAll: () => groups, querySelector: () => empty };
    const input = {
      value: `  ${settingsNavigationContext.t('模型库').toLocaleUpperCase()}  `,
      closest: () => navigation,
      matches: (selector) => selector === '[data-settings-search]',
    };
    onSettingsInput({ target: input });
    assert.deepEqual(
      groups.flatMap((group) =>
        group.buttons.filter((button) => !button.hidden).map((button) => button.key),
      ),
      ['models'],
      `${code}: 按本地化标签搜索`,
    );
    assert.deepEqual(
      groups.map((group) => group.hidden),
      [true, false, true],
    );
    assert.equal(empty.hidden, true);
    input.value = '__missing_setting__';
    onSettingsInput({ target: input });
    assert.ok(groups.every((group) => group.hidden));
    assert.equal(empty.hidden, false);
    input.value = '  ';
    onSettingsInput({ target: input });
    assert.ok(
      groups.every((group) => !group.hidden && group.buttons.every((button) => !button.hidden)),
    );
    assert.equal(empty.hidden, true, `${code}: 清空恢复全部导航`);
  }
  assert.doesNotThrow(() => onSettingsInput({ target: {} }), '无关输入不进入设置过滤');
}
// 设置工作面重建时保留有事件/实时状态的节点对象，桌面能力缺失时移除对应入口。
{
  const kept = ['speaker-profiles-entry', 'mobile-connection', 'app-update-entry'].map((id) => ({
    id,
  }));
  let appended = [];
  const scroll = { scrollTop: 87 };
  const mount = {
    innerHTML: '',
    replaceChildren() {
      this.innerHTML = '';
    },
  };
  const status = { hidden: false, textContent: 'old' };
  const destinations = {
    append(node) {
      appended.push(node);
    },
  };
  const settingsView = {
    innerHTML: '',
    querySelector: (selector) => (selector === '.preferences-scroll' ? scroll : destinations),
  };
  const context = {
    locale: 'zh',
    theme: 'system',
    t: (key) => key,
    uiData: {
      settings: {
        cards: [{ title: '存储与隐私', description: '数据', action: '查看', modal: 'storage' }],
      },
    },
    desktopPreferences: {
      closeBehavior: 'hide',
      trayVisibility: 'always',
      autoCapsule: true,
      recordingShortcut: 'Control+Alt+R',
      pauseShortcut: '',
    },
    window: {
      brevia: { platform: 'darwin', desktop: {} },
      BreviaLocaleData: localeContext.window.BreviaLocaleData,
    },
    document: {
      addEventListener() {},
      getElementById: (id) =>
        id === 'settings-view' ? settingsView : kept.find((node) => node.id === id),
      querySelector: (selector) => (selector === '[data-desktop-settings-mount]' ? mount : status),
    },
  };
  runInNewContext(text(components), context);
  context.renderSettingsView();
  assert.deepEqual(appended, kept, 'existing live nodes are moved, never cloned or replaced');
  assert.equal(scroll.scrollTop, 87, 'rerender keeps the settings reading position');
  assert.doesNotMatch(settingsView.innerHTML, /preferences-section-links/);
  assert.match(settingsView.innerHTML, /id="preferences-basics"/);
  for (const target of ['window', 'shortcuts'])
    assert.ok(mount.innerHTML.includes(`id="preferences-${target}"`));
  assert.doesNotMatch(settingsView.innerHTML, /settings-grid|settings-card/);
  assert.match(settingsView.innerHTML, /name="interface-language"/);
  assert.match(settingsView.innerHTML, /name="interface-theme"/);
  for (const hook of [
    'name="desktop-closeBehavior"',
    'name="desktop-trayVisibility"',
    'data-desktop-toggle="autoCapsule"',
    'data-shortcut-control="recordingShortcut"',
    'data-shortcut-control="pauseShortcut"',
  ])
    assert.ok(mount.innerHTML.includes(hook), hook);
  const shortcuts = mount.innerHTML.slice(mount.innerHTML.indexOf('id="preferences-shortcuts"'));
  assert.doesNotMatch(shortcuts, /data-flow-select-toggle|flow-select-options/);
  const shortcutButtons = shortcuts.match(/<button\b[^>]*>/g) || [];
  for (const action of ['control', 'clear', 'reset']) {
    const pause = shortcutButtons.find((button) =>
      button.includes(`data-shortcut-${action}="pauseShortcut"`),
    );
    assert.ok(pause, `missing pause shortcut ${action}`);
    assert.equal(/\bdisabled\b/.test(pause), action !== 'control');
  }
  context.desktopPreferences = null;
  appended = [];
  context.renderSettingsView();
  assert.deepEqual(appended, kept);
  assert.equal(mount.innerHTML, '');
  assert.doesNotMatch(settingsView.innerHTML, /data-desktop-section-link/);
}

// 静态文案不能依赖中文词条的重复登记；用户内容不应进入翻译队列。
{
  const nodes = [
    '新建会议',
    '导入音频',
    '打开手机端\n Brevia，进入「连接电脑」，用应用扫描此二维码，或选择这台电脑并输入配对码。',
    '海外',
  ].map((nodeValue) => ({
    nodeValue,
    parentElement: { closest: () => null },
  }));
  let index = 0;
  const translatedNodes = [];
  const context = {
    window: localeContext.window,
    catalog: localeContext.window.BreviaLocaleData.catalog,
    translatedNodes,
    WeakRef,
    NodeFilter: { SHOW_TEXT: 4 },
    document: {
      body: {},
      createTreeWalker: () => ({ nextNode: () => nodes[index++] }),
      querySelectorAll: () => [],
    },
  };
  runInNewContext(
    text(app).slice(
      text(app).indexOf('function collectTranslations()'),
      text(app).indexOf('function applyLanguage('),
    ),
    context,
  );
  context.collectTranslations();
  assert.deepEqual(
    translatedNodes.map(({ key }) => key),
    [
      '新建会议',
      '导入音频',
      '打开手机端 Brevia，进入「连接电脑」，用应用扫描此二维码，或选择这台电脑并输入配对码。',
    ],
  );
  for (const code of ['en', 'es', 'ja', 'ko', 'fr', 'de', 'ru']) {
    for (const { key } of translatedNodes)
      assert.notEqual(localeContext.window.BreviaLocaleData.translate(key, code), key);
  }
  assert.equal(localeContext.window.BreviaLocaleData.translate('新建会议', 'es'), 'Nueva reunión');
}

const i18nRuntimeSource = await readFile('i18n-runtime.js', 'utf8');
assert.doesNotThrow(() => runInNewContext(i18nRuntimeSource, { window: localeContext.window }));
for (const stored of ['zh', 'en', 'de', 'fr-CA', '__proto__', '']) {
  const context = { window: localeContext.window, locale: stored };
  runInNewContext(i18nRuntimeSource, context);
  runInNewContext(text(app).slice(0, text(app).indexOf('const views')), context);
  assert.equal(context.locale, ['zh', 'en', 'de'].includes(stored) ? stored : 'zh');
  assert.ok(runInNewContext("t('转写中')", context));
}
for (const code of asrCopyLocales) {
  const storage = localeContext.window.BreviaLocaleData.onboardingStorageCopy;
  assert.deepEqual(
    Object.keys(storage[code]).sort(),
    Object.keys(storage.en).sort(),
    `${code} storage labels must be complete`,
  );
  for (const key of [
    '请选择空文件夹。',
    '请先结束会议、精修和模型下载，再更改文件夹。',
    '模型和录音文件夹必须相互独立，且不能包含原数据文件夹。',
    '此文件夹由环境变量指定，无法在应用内更改。',
    '文件夹更改失败，请检查路径、磁盘连接和写入权限。',
  ]) {
    assert.ok(
      localeContext.window.BreviaLocaleData.catalog[code].labels[key],
      `${code} missing storage error: ${key}`,
    );
  }
}
for (const code of ['zh', 'en', 'es', 'ja', 'ko', 'fr', 'de', 'ru']) {
  assert.ok(
    localeContext.window.BreviaLocaleData.catalog[code].labels['言录需要以下系统权限以提供服务'],
    `${code} missing onboarding permission copy`,
  );
}
// 新引导动效的状态和样例正文都由同一份八语种词条供给。
const motionCopy = localeContext.window.BreviaLocaleData.onboardingMotionCopy;
for (const code of ['zh', 'en', 'es', 'ja', 'ko', 'fr', 'de', 'ru']) {
  assert.deepEqual(Object.keys(motionCopy[code]).sort(), Object.keys(motionCopy.en).sort());
  for (const [key, value] of Object.entries(motionCopy[code])) {
    assert.equal(typeof value, 'string', `${code} motion ${key}`);
    assert.ok(value.trim(), `${code} motion ${key} cannot be empty`);
    if (code !== 'zh' && code !== 'ja')
      assert.doesNotMatch(value, /[\u4e00-\u9fff]/, `${code} motion ${key}`);
  }
}
// 独立预览已退役，直接校验应用实际加载的组件及八语种正文。
const motionEscapeHtml = runInNewContext('escapeHtml', componentContext);
const motionContext = {
  window: localeContext.window,
  escapeHtml: motionEscapeHtml,
};
runInNewContext(await readFile('onboarding-motion.js', 'utf8'), motionContext);
for (const code of Object.keys(motionCopy)) {
  for (const stage of ['language', 'permissions', 'setup', 'ai', 'phone']) {
    const rendered = motionContext.window.BreviaOnboardingMotion.render(stage, code);
    for (const key of ['recordHeading', 'transcriptHeading', 'summaryHeading'])
      assert.ok(
        rendered.includes(motionEscapeHtml(motionCopy[code][key])),
        `${stage} ${code} must render the application copy: ${key}`,
      );
  }
}
assert.match(text(html), /src="\.\/onboarding-motion\.js"/);
assert.match(text(html), /href="\.\/onboarding-motion\.css"/);
assert.ok((await readFile('onboarding-motion.css', 'utf8')).includes('.bom'));
assert.ok((await readFile('assets/brevia-mark.svg', 'utf8')).includes('<svg'));
// 模板静态文案、可访问标签和提示必须在七种非中文界面中都有词条。
{
  const data = localeContext.window.BreviaLocaleData;
  const keys = [
    ...[...text(html).matchAll(/>([^<>]*[\u3400-\u9fff][^<>]*)</g)].map((m) =>
      m[1].trim().replace(/\s+/g, ' '),
    ),
    ...[
      ...text(html).matchAll(/(?:title|aria-label|placeholder|alt)="([^"]*[\u3400-\u9fff][^"]*)"/g),
    ].map((m) => m[1]),
  ];
  for (const code of ['en', 'es', 'ja', 'ko', 'fr', 'de', 'ru']) {
    for (const key of new Set([...keys, ...Object.keys(data.catalog.en.labels)])) {
      assert.ok(
        data.catalog[code].labels[key] || data.appCopy.stageLabels[key]?.[code],
        `${code}: missing static copy ${key}`,
      );
    }
  }
}

const i18nStaticKeys = new Set(
  [
    text(app),
    text(meetings),
    text(meetingDetail),
    text(workspaces),
    text(components),
    await readFile('prompt-settings.js', 'utf8'),
    await readFile('glossary.js', 'utf8'),
    await readFile('mobile-connection.js', 'utf8'),
    await readFile('meeting-evidence.js', 'utf8'),
    await readFile('transcript-corrections.js', 'utf8'),
    await readFile('transcript-polish.js', 'utf8'),
  ].flatMap((source) => [...source.matchAll(/\bt\(\s*'([^']+)'\s*\)/g)].map((match) => match[1])),
);
for (const key of i18nStaticKeys)
  for (const code of ['zh', 'en', 'es', 'ja', 'ko', 'fr', 'de', 'ru']) {
    assert.ok(
      localeContext.window.BreviaLocaleData.appCopy.stageLabels[key]?.[code] ||
        localeContext.window.BreviaLocaleData.catalog[code].labels[key],
      `missing ${code} translation for ${key}`,
    );
  }
const meetingCacheStorage = new Map([
  [
    'brevia-meetings-v1',
    JSON.stringify({ savedAt: Date.now(), meetings: [{ id: 'cached', deleted: false }] }),
  ],
]);
const meetingCacheContext = {
  uiData: { meetings: [] },
  getWorkspaceName: (id) => `Workspace ${id}`,
  window: { brevia: {} },
  activeLibraryNav: 'all-meetings',
  meetingSearch: { value: '' },
  localStorage: {
    getItem: (key) => meetingCacheStorage.get(key) || null,
    setItem: (key, value) => meetingCacheStorage.set(key, value),
    removeItem: (key) => meetingCacheStorage.delete(key),
  },
};
runInNewContext(text(meetings), meetingCacheContext);
assert.equal(meetingCacheContext.uiData.meetings[0].id, 'cached');
meetingCacheContext.uiData.meetings.push({ id: 'deleted', deleted: true });
meetingCacheContext.cacheMeetingList();
assert.deepEqual(
  JSON.parse(meetingCacheStorage.get('brevia-meetings-v1')).meetings.map(({ id }) => id),
  ['cached'],
);
{
  const context = meetingCacheContext;
  const draws = [];
  context.currentMeetingDetail = { id: 'cached', workspace_id: 'old' };
  context.desktopSavedMeeting = null;
  context.appActions = {
    renderHomeMeetings() {},
    renderMeetingList() {
      context.cacheMeetingList();
      draws.push(context.uiData.meetings.map((meeting) => meeting.id).join(','));
    },
  };
  const replies = [];
  context.window.brevia.meeting = {
    list: () => new Promise((resolve) => replies.push(resolve)),
  };
  const older = context.refreshBackendMeetings();
  const current = context.refreshBackendMeetings();
  context.markMeetingSummaryReady('cached');
  context.markMeetingSummaryReady('new');
  replies[0]([{ id: 'old' }]);
  await older;
  replies[1]([
    { id: 'cached', workspace_id: 'new-workspace', has_summary: 0 },
    { id: 'new', has_summary: 0 },
  ]);
  await current;
  assert.deepEqual(draws, ['cached,new']);
  assert.equal(context.currentMeetingDetail.workspace_id, 'new-workspace');
  assert.equal(context.uiData.meetings[0].workspace.name, 'Workspace new-workspace');
  assert.ok(context.uiData.meetings.every((entry) => entry.hasSummary));
  assert.ok(
    JSON.parse(meetingCacheStorage.get('brevia-meetings-v1')).meetings.every(
      (entry) => entry.hasSummary,
    ),
    '旧查询不能覆盖查询期间已生成的纪要',
  );
  const next = context.refreshBackendMeetings();
  replies[2]([{ id: 'cached', has_summary: 0 }]);
  await next;
  assert.equal(context.uiData.meetings[0].hasSummary, false, '后续新请求仍以后端为准');
  const same = context.refreshBackendMeetings(false, { skipUnchanged: true });
  replies[3]([{ id: 'cached', has_summary: 0 }]);
  await same;
  assert.equal(draws.length, 2, '导航刷新数据相同时保留会议树和滚动位置');
  const changed = context.refreshBackendMeetings(false, { skipUnchanged: true });
  replies[4]([{ id: 'cached', has_summary: 1 }]);
  await changed;
  assert.equal(draws.length, 3, '同一会议生成纪要后需重新计算筛选结果');
  const inFlight = context.refreshBackendMeetings(false, { skipUnchanged: true });
  context.syncBackendMeeting({ id: 'mobile', status: 'recording' });
  replies[5]([{ id: 'cached', has_summary: 1 }]);
  await new Promise(setImmediate);
  assert.equal(context.uiData.meetings[0].id, 'mobile', '旧列表不能覆盖刚收到的手机录音');
  replies[6]([
    { id: 'mobile', status: 'recording' },
    { id: 'cached', has_summary: 1 },
  ]);
  await inFlight;
  assert.equal(draws.length, 4, '录音事件后补查的结果相同时不重建侧栏');
}
const advancedDescription = '调整识别、端点检测、说话人分离和本地模型运行参数。';
for (const code of ['en', 'es', 'ja', 'ko', 'fr', 'de', 'ru'])
  assert.notEqual(
    localeContext.window.BreviaLocaleData.catalog[code].labels[advancedDescription],
    advancedDescription,
  );
const runtimeI18nKeys = [
  '离线功能',
  '请选择声音',
  '请先配置翻译模型',
  '纪要服务拒绝了请求',
  '纪要模型需要配置',
  '请先选择译文目标并配置纪要模型',
  '将确认字幕发送到 {provider} 生成译文。是否继续？',
  '选择格式：md / txt / json / srt / docx / pdf / flac / wav / m4a',
  '刚刚',
  '已导出「{title}」',
  '示例会议及录音已删除',
  '会议已移至最近删除',
  '暂停录音',
  '播放录音',
  '这场会议没有可播放的录音',
  '纪要配置加载失败',
  '配置或后端启动失败',
  '翻译失败',
  '压缩包已导出',
  '未找到录音，已导出逐字稿压缩包',
  '内置纪要模型清单暂不可用。',
  '请先选择或填写纪要模型。',
  '请填写请求地址。',
  '请填写 API Key。',
  '纪要模型已保存',
  '结束中',
];
for (const code of ['en', 'es', 'ja', 'ko', 'fr', 'de', 'ru'])
  for (const key of runtimeI18nKeys)
    assert.notEqual(localeContext.window.BreviaLocaleData.catalog[code].labels[key], key);
for (const code of ['en', 'es', 'ja', 'ko', 'fr', 'de', 'ru']) {
  for (const key of ['删除此设备上的会议录音、转写文本与笔记。', '清空已下载的模型文件。']) {
    const value = localeContext.window.BreviaLocaleData.catalog[code].labels[key];
    assert.ok(value && value !== key, `${code}: ${key}`);
  }
}
for (const code of ['en', 'es', 'ja', 'ko', 'fr', 'de', 'ru']) {
  // ja 的「行数 / 列数」与中文同形，因此只校验键存在，另有英文差异校验兜底。
  for (const key of ['已暂停', '行数', '列数', '插入', '选择行列数', '列 {n}']) {
    assert.ok(
      localeContext.window.BreviaLocaleData.catalog[code].labels[key],
      `missing ${code} translation for ${key}`,
    );
  }
  assert.match(
    localeContext.window.BreviaLocaleData.catalog[code].labels['列 {n}'],
    /\{n\}/,
    `${code} column label keeps the number placeholder`,
  );
}
for (const key of ['已暂停', '行数', '列数', '插入', '选择行列数']) {
  assert.notEqual(
    localeContext.window.BreviaLocaleData.catalog.en.labels[key],
    localeContext.window.BreviaLocaleData.catalog.zh.labels[key],
    `en must localize ${key}`,
  );
}
for (const code of ['en', 'es', 'ja', 'ko', 'fr', 'de', 'ru'])
  assert.notEqual(
    localeContext.window.BreviaLocaleData.catalog[code].labels['添加录音到声纹库'],
    '添加录音到声纹库',
  );
for (const code of ['en', 'es', 'ja', 'ko', 'fr', 'de', 'ru'])
  assert.notEqual(
    localeContext.window.BreviaLocaleData.catalog[code].labels['清空数据'],
    '清空数据',
  );
for (const code of ['en', 'es', 'ja', 'ko', 'fr', 'de', 'ru']) {
  assert.notEqual(
    localeContext.window.BreviaLocaleData.catalog[code].labels['VAD 模型'],
    'VAD 模型',
  );
  assert.notEqual(localeContext.window.BreviaLocaleData.catalog[code].labels['确认'], '确认');
}
// index.html 里写死的 aria-label/title/placeholder 只有登记进 catalog.zh.labels，
// collectTranslations 才会在切换语言时替换；漏登记会让无障碍属性永远保持中文。
{
  const zhLabels = localeContext.window.BreviaLocaleData.catalog.zh.labels;
  for (const [, value] of text(html).matchAll(/(?:aria-label|title|placeholder)="([^"]+)"/g)) {
    if (value.includes('${') || value === 'GitHub') continue;
    assert.ok(value in zhLabels, `index.html 的静态属性必须可翻译：${value}`);
    for (const code of ['en', 'es', 'ja', 'ko', 'fr', 'de', 'ru']) {
      // 只断言「登记了译文」，不断言与中文不同：日语的「最小化」本就与中文同形。
      assert.ok(
        value in localeContext.window.BreviaLocaleData.catalog[code].labels,
        `${code} 缺少翻译：${value}`,
      );
    }
  }
}
// i18n 里那份与清单平行的显示数组（modalCopy[*].models.items）已整体删除：它靠数组
// 下标与 modelIds 对齐，改清单顺序就会静默错位，而且模型库里每个字段清单本来就有。
// 现在只保留 title，其余展示数据一律来自 models.json。
for (const code of asrCopyLocales) {
  const models = localeContext.window.BreviaLocaleData.appCopy.modalCopy[code].models;
  assert.deepEqual(
    Object.keys(models),
    ['title'],
    `${code}: modal copy must only carry the library title`,
  );
  assert.equal(models.items, undefined, `${code}: the index-aligned model array must stay deleted`);
}
assert.doesNotMatch(
  text(js),
  /models\.items/,
  'app.js must not read the index-aligned model array',
);
assert.doesNotMatch(
  text(i18nData),
  /removedSpeechModels|additionalStreamingModels|Streaming Zipformer/,
  'the retired-model copy blocks must stay deleted',
);
for (const id of [
  'vits-mimic3-ko-kss-low',
  'vits-piper-fr-siwis-medium-int8',
  'vits-piper-de-thorsten-medium-int8',
  'vits-piper-es-sharvard-medium-int8',
  'vits-piper-ru-irina-medium-int8',
  'zipformer-zh-streaming-int8',
  'zipformer-ctc-zh-streaming-int8',
  'paraformer-zh-en-int8',
  'whisper-turbo',
  'fire-red-asr2-ctc-zh-en-int8',
  'nemo-titanet-small-en',
  'campplus-zh-en',
]) {
  assert.equal(
    modelManifest.find((entry) => entry.id === id),
    undefined,
    `pruned model ${id} still in manifest`,
  );
  assert.doesNotMatch(
    text(js),
    new RegExp(`'${id}'`),
    `pruned model ${id} still referenced in app js`,
  );
}
assert.equal(
  componentContext.rectanglesIntersect(
    { left: 0, right: 10, top: 0, bottom: 10 },
    { left: 8, right: 12, top: 8, bottom: 12 },
  ),
  true,
);
assert.equal(
  componentContext.rectanglesIntersect(
    { left: 0, right: 2, top: 0, bottom: 2 },
    { left: 3, right: 5, top: 3, bottom: 5 },
  ),
  false,
);
componentContext.t = (value) => value;
componentContext.editingMeetingIndex = null;
componentContext.categories = [];
assert.doesNotMatch(
  componentContext.renderMeetingMenu(
    {
      id: 'active',
      tone: 'violet',
      title: 'Active',
      meta: '',
      tags: [],
      status: { tone: 'processing' },
    },
    0,
  ),
  /data-meeting-action="delete"/,
);
assert.match(
  componentContext.renderNavigationMeeting(
    { id: 'drag-me', tone: 'violet', title: 'Meeting', meta: '', tags: [], status: {} },
    0,
  ),
  /draggable="true"/,
);
// 桌面导航不再显示旧行副信息，但可访问名称必须保留本地化的录音状态。
componentContext.t = (value) =>
  ({ 正在录制: 'Recording', 本地保存: 'Saved locally' })[value] || value;
assert.match(
  componentContext.renderNavigationMeeting(
    {
      id: 'rec',
      tone: 'violet',
      title: 'M',
      meta: '',
      tags: [],
      status: { tone: 'processing', label: '正在录制', detail: '本地保存' },
    },
    0,
  ),
  /aria-label="M · Recording"/,
  'meeting navigation exposes its translated recording status',
);
componentContext.t = (value) => value;
{
  const polish = await readFile('transcript-polish.js', 'utf8');
  runInNewContext(polish.slice(0, polish.indexOf('const transcriptPolish =')), componentContext);
  for (const { labels } of Object.values(localeContext.window.BreviaLocaleData.catalog)) {
    componentContext.t = (key) => labels[key] ?? key;
    for (const name of [
      'rejected',
      'model',
      'rate',
      'limit',
      'filtered',
      'transport',
      'response',
    ]) {
      const code = 'error.polish.' + name;
      const message = componentContext.polishErrorMessage({ code, detail: 'private' });
      assert.ok(labels[code] && message === labels[code] && !message.includes('private'));
    }
    assert.ok(labels['polish.skipped'].includes('{count}'));
    assert.ok(labels['polish.liveFiltered']);
    assert.equal(
      componentContext.polishErrorMessage({
        code: 'error.polish.rejected',
        detail: 'error.polish.rejected HTTP 400 private',
      }),
      labels['error.polish.rejected'] + ' (HTTP 400)',
    );
    assert.equal(
      componentContext.polishErrorMessage({ code: 'error.polish.unknown', detail: 'private' }),
      labels['润色失败，已保留原稿'],
    );
  }
  componentContext.t = (value) => value;
  const { polishChanges, renderPolishedTranscript } = componentContext;
  const body = Array.from({ length: 800 }, (_, i) => '会议' + i + '。').join('');
  for (const [source, text] of [
    ['今天会议', '今天会议。'],
    ['设计稿已近完成。', '设计稿已经完成。'],
    ['我们，呃，明天见', '我们，明天见'],
    ['Hello, 👩‍💻 café!', 'Hello, 👩‍💻 Café!'],
    ['A ' + body + ' B', 'C ' + body + ' D'],
  ]) {
    const changes = polishChanges(source, text);
    assert.equal(changes.map((c) => c.before).join(''), source);
    assert.equal(changes.map((c) => c.after).join(''), text);
    assert.ok(changes.some((c) => c.before === c.after && c.before.length >= 1));
    if (text.includes(body))
      assert.ok(changes.some((c) => c.before === c.after && c.before.includes(body)));
  }
  assert.equal(renderPolishedTranscript('不变', '不变').html, '不变');
  const addition = renderPolishedTranscript('今天见', '今天见。');
  assert.equal(addition.original, '');
  assert.match(addition.html, /data-change="added"[^>]+今天见/);
  const cuts = renderPolishedTranscript('嗯，今天，呃，我们见。', '今天我们见。');
  assert.equal(cuts.html, '今天我们见。');
  assert.equal(cuts.original.match(/polish-original/g)?.length, 1);
  assert.match(cuts.original, /data-tooltip="嗯，今天，呃，我们见。"/);
  assert.doesNotMatch(renderPolishedTranscript('<b>今天', '今天').original, /<b>/);
  assert.match(
    renderPolishedTranscript('设计稿已近完成', '设计稿已经完成').html,
    /data-change="replaced" data-before="已近"/,
  );
  assert.doesNotMatch(
    renderPolishedTranscript('<b title="original">', '<img src=x onerror=alert(1)>').html,
    /<b |<img|title="original"/,
  );
  // 新增两个字后，共同文本分别在旧行尾和新行尾切开，不能整段横跨两行。
  const wrapped = (text) => ({
    text,
    layout: {
      points: Array.from({ length: text.length }, (_, i) => ({ x: i % 4, y: Math.floor(i / 4) })),
    },
  });
  const pieces = componentContext.polishFragments(
    wrapped('今天确认范围'),
    wrapped('今天一起确认范围'),
  );
  assert.deepEqual(
    Array.from(pieces, (piece) => piece.value),
    ['今天', '一起', '确认', '范围'],
  );
  assert.equal(pieces[1].from, undefined);
  assert.equal(pieces[2].from.y, 0);
  assert.equal(pieces[2].to.y, 1);
  assert.equal(pieces[3].to.x, 2);
}
assert.doesNotMatch(
  componentContext.renderTranscriptSegment({
    time: '00:00',
    speaker: { name: 'A' },
    text: '<img src=x onerror=alert(1)>',
  }),
  /<img/,
);
assert.match(
  componentContext.renderTranscriptSegment({
    time: '00:00',
    speaker: { name: 'A', overlapNames: ['A', 'B'] },
    text: 'test',
  }),
  /重叠说话：A、B/,
);
assert.doesNotMatch(
  componentContext.renderTranscriptSegment({
    time: '00:00',
    speaker: { name: 'Speaker 1' },
    text: 'test',
    showSpeaker: false,
  }),
  /Speaker 1/,
);
// 逐句编辑只替换正文：读态是 <p>，编辑态是可输入的文本域，两者都按 id 定位段落。
assert.match(
  componentContext.renderTranscriptSegment({
    live: true,
    speaker: { name: '陈' },
    text: '你好',
    time: '00:02',
  }),
  /class="segment-speaker">陈<\/span>/,
);
const readonlySegment = componentContext.renderTranscriptSegment({
  time: '00:00',
  speaker: { name: 'A' },
  text: '第一句',
  segmentId: 'seg-1',
});
assert.doesNotMatch(readonlySegment, /<textarea/, 'a read-only subtitle stays plain text');
const editingSegment = componentContext.renderTranscriptSegment({
  time: '00:00',
  startSeconds: 12,
  endSeconds: 18,
  speaker: { name: 'A' },
  text: '第一句',
  segmentId: 'seg-1',
  textEditable: true,
});
assert.match(
  editingSegment,
  /<textarea[^>]*data-segment-text="seg-1"[^>]*>第一句<\/textarea>/,
  'the edit action turns the subtitle into an editable field',
);
assert.match(editingSegment, /data-start=|data-end=/, 'editing keeps playback alignment');
// 回看片段工具可独立播放、翻译；实时条目和旧稿不冒充当前稿翻译。
const playableSegment = componentContext.renderTranscriptSegment({
  time: '00:12',
  startSeconds: 12,
  endSeconds: 18,
  speaker: { name: 'A' },
  text: '第一句',
  segmentId: 'seg-1',
});
assert.match(
  playableSegment,
  /data-segment-tool="play"[^>]*title="[^"]+"[^>]*aria-pressed="false"/,
);
assert.match(playableSegment, /data-segment-tool="translate"[^>]*title="[^"]+"/);
assert.match(
  playableSegment,
  new RegExp(
    `--segment-tool-count:${(playableSegment.match(/data-segment-tool=|data-segment-actions/g) || []).length}`,
  ),
  '工具条预留宽度随可用操作数量变化',
);
assert.doesNotMatch(editingSegment, /data-segment-tool="(?:play|translate)"/);
const liveSegment = componentContext.renderTranscriptSegment({
  time: '00:12',
  startSeconds: 12,
  endSeconds: 18,
  speaker: { name: 'A' },
  text: '第一句',
  segmentId: 'live-1',
  live: true,
});
assert.doesNotMatch(liveSegment, /data-segment-tool="(?:play|translate)"/);
assert.match(liveSegment, /data-segment-id="live-1"/);
assert.match(playableSegment, /data-segment-id="seg-1"/);
const unassignedSegment = componentContext.renderTranscriptSegment({
  time: '00:42',
  speaker: { id: 'spk-1', name: 'Unknown speaker', unidentified: true },
  text: '确认发布时间。',
  segmentId: 'unassigned',
});
assert.match(unassignedSegment, /class="segment-speaker" data-segment-tool="speaker"/);
assert.match(unassignedSegment, /<span>说话人<\/span>/);
assert.doesNotMatch(unassignedSegment, /data-speaker-menu|未识别说话人|Unknown speaker/);
const untimedSegment = componentContext.renderTranscriptSegment({
  time: '',
  startSeconds: 0,
  endSeconds: 18,
  speaker: { id: 'person-1', name: 'A' },
  text: '第一句',
  segmentId: 'seg-1',
});
assert.match(untimedSegment, /class="segment-speaker" data-speaker-menu="person-1"/);
assert.match(untimedSegment, /class="segment-copy"><p>第一句<\/p>/);
assert.doesNotMatch(
  untimedSegment,
  /<time|data-start=|data-end=|data-segment-tool="(?:play|highlight|profile)"/,
);
assert.doesNotMatch(
  componentContext.renderTranscriptSegment({
    time: '00:12',
    startSeconds: 12,
    endSeconds: 18,
    speaker: { name: 'A' },
    text: '第一句',
    segmentId: 'old-1',
    translationAvailable: false,
  }),
  /data-segment-tool="translate"/,
);
assert.match(
  componentContext.renderTranscriptSegment({
    time: '00:12',
    startSeconds: 12,
    endSeconds: 18,
    speaker: { name: 'A' },
    text: '第一句',
    segmentId: 'seg-1',
    translationPending: true,
  }),
  /data-segment-tool="translate"[^>]*disabled aria-busy="true"/,
);
const translatedEdit = componentContext.renderTranscriptSegment({
  time: '00:00',
  speaker: { name: 'A' },
  text: '新字幕',
  translation: 'Original translation',
  segmentId: 'seg-1',
  textEditable: true,
  textModified: true,
});
assert.match(translatedEdit, /译文（未更新）/);
assert.match(translatedEdit, /class="translation"[^>]*>.*Original translation<\/p>/);
assert.equal(
  (translatedEdit.match(/<textarea/g) || []).length,
  1,
  'translation remains read-only while its source is modified',
);
assert.doesNotMatch(
  componentContext.renderTranscriptSegment({
    time: '00:00',
    speaker: { name: 'A' },
    text: 'test',
    textEditable: true,
  }),
  /<textarea/,
  'live captions without a stored segment cannot be edited',
);
assert.doesNotMatch(
  componentContext.renderTranscriptSegment({
    time: '00:00',
    speaker: { name: 'A' },
    text: '2026 的问题？',
    segmentId: 'seg-1',
    textEditable: true,
  }),
  /caption-signals/,
  'stale signal badges are hidden while the text is being rewritten',
);
// tabbar 的铅笔跟随激活 tab：笔记页编辑笔记，字幕页编辑字幕，录制中 / 精修中不提供入口。
const detailTabbarContext = {
  document: { addEventListener() {} },
  uiData: { detail: { hasRefined: false, refineState: 'idle', transcriptEditable: true } },
  detailActiveTab: 'notes',
  locale: 'zh',
  t: (value) => value,
  BreviaI18n: {
    languageOptions: () => [['auto', '多语言混说']],
    languageName: (_locale, code) => code,
  },
};
runInNewContext(text(components), detailTabbarContext);
const documentNavigation = detailTabbarContext.renderDetailTabbar();
assert.match(documentNavigation, /role="tablist" aria-orientation="horizontal"/);
assert.equal((documentNavigation.match(/role="tab"/g) || []).length, 3);
assert.match(documentNavigation, /role="toolbar" aria-label="笔记"/);
const tabNavigation = documentNavigation.match(/<nav\b[^>]*>([\s\S]*?)<\/nav>/)?.[1];
assert.match(tabNavigation, /detail-content-status/);
assert.equal((tabNavigation.split('detail-content-toolbar')[0].match(/<svg/g) || []).length, 3);
assert.match(
  detailTabbarContext.renderDetailTabbar(),
  /data-edit-notes type=/,
  'the notes tab offers the notes editor',
);
assert.doesNotMatch(
  detailTabbarContext.renderDetailTabbar(),
  /refine-wrap|detail-translation-action|已精修/,
  'notes keep refinement controls out of the tabbar',
);
detailTabbarContext.detailActiveTab = 'transcript';
assert.match(
  detailTabbarContext.renderDetailTabbar(),
  /data-edit-transcript type=/,
  'the subtitle tab offers the subtitle editor',
);
assert.match(
  detailTabbarContext.renderDetailTabbar(),
  /refine-wrap/,
  'the subtitle tab keeps the refinement entry point',
);
assert.doesNotMatch(
  detailTabbarContext.renderDetailTabbar(),
  /data-edit-notes/,
  'the notes action gives way to the subtitle action',
);
detailTabbarContext.uiData.detail.transcriptEditable = false;
assert.doesNotMatch(
  detailTabbarContext.renderDetailTabbar(),
  /data-edit-transcript/,
  'a recording meeting cannot be edited',
);
detailTabbarContext.uiData.detail.transcriptEditable = true;
detailTabbarContext.uiData.detail.refineState = 'refining';
assert.doesNotMatch(
  detailTabbarContext.renderDetailTabbar(),
  /data-edit-transcript/,
  'a running refinement blocks subtitle edits',
);
detailTabbarContext.uiData.detail.refineState = 'idle';
detailTabbarContext.uiData.detail.transcriptEditing = true;
assert.match(
  detailTabbarContext.renderDetailTabbar(),
  /data-transcript-save type="button"[^>]*aria-label="保存"/,
  'editing subtitles swaps in the save action',
);
assert.doesNotMatch(
  detailTabbarContext.renderDetailTabbar(),
  /refine-wrap/,
  'editing subtitles retires the refinement entry point so unsaved drafts cannot be replaced',
);
assert.match(
  text(app),
  /detailActiveTab = 'transcript';\n    renderMeetingDetail\(\);/,
  'leaving subtitle editing returns to the subtitle panel',
);
detailTabbarContext.uiData.detail.transcriptEditing = false;
detailTabbarContext.uiData.detail.refinedMode = 'fulltext';
detailTabbarContext.uiData.detail.hasRefined = true;
assert.doesNotMatch(
  detailTabbarContext.renderDetailTabbar(),
  /data-edit-transcript/,
  'a full-text refinement has no per-sentence subtitles to edit',
);
assert.doesNotMatch(
  componentContext.renderMeetingSummary({
    title: '<script>alert(1)</script>',
    sections: [{ title: 'Note', text: '<img src=x>' }],
    participants: [{ name: '<script>alert(1)</script>' }],
  }),
  /<script>|<img/,
);

for (const id of [
  'home-view',
  'prepare-view',
  'live-view',
  'detail-view',
  'settings-view',
  'meeting-form',
  'end-meeting',
]) {
  assert.match(text(html), new RegExp(`id="${id}"`));
}
assert.match(text(html), /Content-Security-Policy/);
assert.match(text(html), /frame-src 'none'/);
assert.doesNotMatch(text(preload), /secret\.get/);
assert.match(text(css), /prefers-reduced-motion:\s*reduce/);
assert.match(text(css), /\.window-bar\{[^}]*-webkit-app-region:drag/);
assert.match(text(css), /\.window-bar\{[^}]*position:sticky/);
assert.match(
  text(css),
  /\.refine-menu-speakers input:not\(\[type=checkbox\]\):not\(\[type=range\]\):not\(\[type=radio\]\),\.refine-menu-speakers \.flow-select-toggle\{[^}]*width:144px/,
);
assert.match(text(css), /\.refine-menu-speakers input:focus\{[^}]*border-color:#000/);
assert.doesNotMatch(
  text(i18nData),
  /refinedModelOptionTags/,
  'the unconsumed per-model tag table must stay deleted',
);
assert.equal(localeContext.window.BreviaLocaleData.refinedModelOptionTags, undefined);
assert.match(text(app), /refineState = 'refining'/);
assert.match(text(app), /function openSegmentProfilePanel/);
assert.doesNotMatch(text(app), /fitSegmentSubmenu/);
assert.match(text(app), /data-segment-profile-search/);
// 旧片段的 play() 失败不能污染重新打开的面板。
let rejectOldPreview;
let profileClick;
const previewContext = {
  segmentProfilePanel: {
    addEventListener: (_type, listener) => {
      profileClick = listener;
    },
  },
  segmentProfileDraft: { segment: { start_ms: 0, end_ms: 1000 } },
  segmentProfileAudio: {
    paused: true,
    currentTime: 0,
    play: () =>
      new Promise((_resolve, reject) => {
        rejectOldPreview = reject;
      }),
  },
  playerAudio: { pause() {} },
  userFacingError: (message) => message,
  renderSegmentProfilePanel() {},
};
runInNewContext(
  text(app).slice(
    text(app).indexOf("segmentProfilePanel.addEventListener('click',"),
    text(app).indexOf("segmentProfilePanel.addEventListener('input',"),
  ),
  previewContext,
);
profileClick({
  target: { closest: (selector) => (selector === '[data-preview-segment-profile]' ? {} : null) },
});
previewContext.segmentProfileDraft = { segment: { start_ms: 2000, end_ms: 3000 } };
rejectOldPreview(new Error('old playback aborted'));
await Promise.resolve();
assert.equal(
  previewContext.segmentProfileDraft.error,
  undefined,
  'stale playback must not mark the next clip as broken',
);

// 保存后即使面板已关闭，同一会议仍同步结果；不能覆盖用户后来打开的另一会议。
for (const activeId of ['saved-meeting', 'another-meeting']) {
  let completeProfileSave;
  let appliedMeeting;
  const profileContext = {
    segmentProfileDraft: {
      meetingId: 'saved-meeting',
      segmentId: 'clip',
      profileId: 'person',
      url: 'audio',
    },
    speakerProfiles: [{ id: 'person', name: 'Alex' }],
    speakerProfileName: (profile) => profile.name,
    segmentProfileAudio: { pause() {} },
    renderSegmentProfilePanel() {},
    currentMeetingDetail: { id: activeId },
    applyBackendDetail: (meeting) => {
      appliedMeeting = meeting;
    },
    updateLiveSpeaker() {},
    window: {
      brevia: {
        segment: {
          addProfileSample: () =>
            new Promise((resolve) => {
              completeProfileSave = resolve;
            }),
        },
        speakerProfile: { list: async () => [{ id: 'person', name: 'Alex', sample_count: 1 }] },
      },
    },
  };
  runInNewContext(
    text(app).slice(
      text(app).indexOf('async function saveSegmentProfile()'),
      text(app).indexOf("segmentProfilePanel.addEventListener('click',"),
    ),
    profileContext,
  );
  const saving = profileContext.saveSegmentProfile();
  profileContext.segmentProfileDraft = undefined;
  completeProfileSave({ id: 'saved-meeting' });
  await saving;
  assert.equal(appliedMeeting?.id, activeId === 'saved-meeting' ? activeId : undefined);
}

assert.match(text(components), /data-tooltip-key="\$\{key\}"/);
assert.match(text(app), /document\.querySelectorAll\('\[data-tooltip-key\]'\)/);
assert.match(text(components), /document\.body\.append\(pageTooltip\)/);
assert.match(text(tailwind), /\.page-tooltip\s+\{\s+position:\s+fixed;\s+z-index:\s+100/);
assert.match(
  text(tailwind),
  /\.page-tooltip\s+\{[^}]*width:\s+max-content;\s+max-width:\s+min\(360px,\s+calc\(100vw\s+-\s+16px\)\)/,
);
assert.match(text(js), /function positionFloating/);
assert.match(
  text(js),
  /placements\s*\.map\(\s*\(\s*placement,?\s*\)\s+=>\s+positions\[\s*placement,?\s*\],?\s*\)\s*\.find/,
);
assert.match(
  text(js),
  /Math\.max\(8, Math\.min\(position\.left, window\.innerWidth - width - 8\)\)/,
);
const shellCss = await readFile('desktop-shell.css', 'utf8');
assert.match(
  shellCss,
  /grid-template-columns: var\(--tool-width\) var\(--desktop-sidebar\) minmax\(0, 1fr\)/,
);
assert.match(text(workspaces), /class="new-workspace"/);
assert.match(text(app), /stackableTaskCardSelector\s+=\s+'[^']*\.mini-meeting\):not/);
assert.match(
  text(app),
  /\[\.\.\.taskCards\.children\]\.filter\(\(card\) => card\.matches\(stackableTaskCardSelector\)\)/,
);
assert.match(text(tailwind), /\.task-cards > \.is-task-card-back \{[^}]*box-shadow:/);
assert.match(text(app), /function activateTaskCard\(card\)/);
assert.match(text(app), /\['Enter', ' '\]\.includes\(event\.key\)/);
assert.match(
  text(desktopMain),
  /handleIpc\('app\.maintain'[\s\S]{0,300}if \(app\.isQuitting\) return \{\}/,
);
assert.match(
  text(css),
  /\.required-models-card ul\{(?=[^}]*max-height:min\(28vh,14rem\))(?=[^}]*overflow:hidden auto)(?=[^}]*overscroll-behavior:contain)/,
);
assert.match(text(css), /#prepare-view\.active\{[^}]*overflow:hidden/);
assert.match(text(css), /\.prepare-layout\{[^}]*grid-template-columns:minmax\(0,1fr\)/);
assert.doesNotMatch(text(css), /\.prepare-layout\{[^}]*transform:scale/);
assert.match(
  text(html),
  /id="import-recording"\s+data-view="prepare"\s+data-prepare-mode="import"/,
);
assert.match(text(css), /\.import-recording\{[^}]*border/);
// 录制与导入由同一张网格定位，音源通过浮层而非旧的四列单选卡展示。
assert.match(
  composeCss,
  /\.compose-workspace,[^{}]+\.compose-footer\s*\)\s*\{\s*display: contents/,
);
assert.match(composeCss, /#meeting-form\.compose-form\s*\{[^}]*max-width:\s*790px/);
assert.match(
  composeCss,
  /\[data-mode="import"\]\s*\{\s*& #meeting-form\.compose-form\s*\{[^}]*max-width:\s*740px/,
);
assert.match(
  composeCss,
  /\.compose-source-switch \.flow-select-options\s*\{[^}]*position: fixed;[^}]*grid-template-columns: 1fr;/,
);
assert.match(composeCss, /#meeting-form \.compose-essential-fields\s*\{\s*display: contents;/);
assert.match(text(html), /class="compose-footer"[\s\S]*class="primary-action compose-submit"/);
assert.doesNotMatch(text(js), /function fitPrepareLayout/);
assert.match(text(js), /function renderModelDownloadQueue/);
assert.match(text(js), /id = 'model-download-queue'/);
assert.match(text(js), /function renderModelLibrary\(\)/);
// 退役模型一律不显示：模型库的分组列表、已安装计数与合计占用都走 visibleModels()。
// 留一条「已退役」只读行只是噪音，还会让用户把淘汰的模型重新下回来。
// 规则本体在 model-selection.js（上面已用合成清单真跑过）。app.js 里只允许留绑定全局的
// 薄包装：把规则再实现一遍会让「同一套判断两处各写一份」重新出现，这正是漂移的来源。
assert.match(
  text(js),
  /function visibleModels\(\) \{\s*return modelSelection\.visibleModels/,
  'visibleModels 必须是薄包装',
);
// 分组的**映射数据**（哪个 stage 归哪组）是 app 层的展示配置，留在 app.js；
// 但**查找算法**在模块里，app.js 不得自己遍历映射。
assert.match(text(js), /MODEL_LIBRARY_STAGE_GROUPS = \{/, '分组映射数据仍在 app 层');
assert.doesNotMatch(text(js), /MODEL_LIBRARY_STAGE_GROUPS\[/, '不得在 app.js 里重新实现分组查找');
assert.match(text(js), /modelSelection\.modelLibraryGroup/);
// 清单里可选的整句识别模型（退役模型不在其中）：下面几处不变量都基于它。
const selectableRefined = modelManifest.filter(
  ({ stages, retired }) => (stages || []).includes('refined') && !retired,
);
const retiredModelIds = modelManifest.filter(({ retired }) => retired).map(({ id }) => id);
assert.ok(retiredModelIds.length, '清单里至少要有一个 retired 模型，否则隐藏逻辑形同虚设');
for (const id of retiredModelIds) {
  assert.ok(
    !selectableRefined.some((model) => model.id === id),
    `${id} 已退役，不得进入可选用模型列表`,
  );
}
assert.doesNotMatch(text(js), /model\.retired \? `<span>\$\{t\('已退役'\)\}<\/span>`/);
assert.doesNotMatch(text(js), /model\.retired && !isInstalled/);
// 模型库完全由清单生成，按钮一律携带 model_id，不再用数组下标（§1.4 / §9.5）。
assert.doesNotMatch(text(js), /modelIds\[sourceIndex\]/);
const modelLibraryRenderer = text(app)
  .split('function renderModelLibrary()')[1]
  .split('function renderWhatsNewModal')[0];
for (const action of [
  'download-model',
  'delete-model',
  'open-model-folder',
  'pause-required',
  'cancel-required',
])
  assert.ok(
    modelLibraryRenderer.includes("'data-" + action + "'"),
    'the library exposes ' + action,
  );
assert.match(modelLibraryRenderer, /data-modal-detail="model-\$\{id\}"/);
assert.match(modelLibraryRenderer, /languages\.of\(code\)/);
assert.match(modelLibraryRenderer, /const id = escapeHtml\(model\.id\)/);
assert.match(modelLibraryRenderer, /\$\{attribute\}="\$\{id\}" aria-label=/);
// 识别模型按引擎显示稳定符号，清单新增引擎时保留默认语音图形。
{
  const symbols = { interfaceIcon: (name) => name };
  runInNewContext(
    text(app).slice(
      text(app).indexOf('function renderModelSymbol('),
      text(app).indexOf('function prepareModelControl('),
    ),
    symbols,
  );
  const symbol = (kind, group = 'refined') => symbols.renderModelSymbol({ kind }, group);
  assert.match(symbol('unknown'), /voice-curve/);
  assert.notEqual(symbol('whisper'), symbol('qwen3'));
  assert.notEqual(symbol('vad', 'vad'), symbol('speaker-embedding', 'speaker-embedding'));
  assert.match(modelLibraryRenderer, /renderModelSymbol\(model, key\)/);
  assert.match(text(app), /renderModelSymbol\(model, 'refined'\)/);
}
// 模型库大小摘要仅显示下载大小。
assert.match(
  text(js),
  /function modelSizeSummary\(model\) \{\s*return modelSelection\.modelSizeSummary/,
  '体积摘要必须是薄包装',
);
assert.doesNotMatch(text(js), /model-library-total/);
// 下载失败要按原因分类，而不是压成一句话（§6.3）。
assert.match(text(js), /MODEL_DOWNLOAD_FAILURES/);
// 在线纪要/AI 笔记的网络失败不能被改写成「模型下载失败」的文案。
assert.match(text(app), /if \(\/LLM request failed\/i\.test\(text\)\) return content;/);
assert.match(text(js), /Insufficient disk space/);
assert.match(text(js), /checksum mismatch/);
assert.match(text(desktopMain), /BREVIA_MODELS_DIR: modelsDir\(\)/);
assert.match(text(desktopMain), /const dataDir = \(\) => process\.env\.BREVIA_DATA_DIR \|\|/);
assert.match(
  text(desktopMain),
  /const resetOnboarding = process\.argv\.includes\('--reset-onboarding'\)/,
);
assert.match(text(desktopMain), /query: \{ resetOnboarding: '1' \}/);
assert.match(
  text(js),
  /resetOnboarding'\)\)\s+localStorage\.removeItem\('brevia-onboarding-complete'\)/,
);
assert.doesNotMatch(text(tailwind), /\.onboarding-ai-demo \{ position: fixed/);
assert.match(
  text(app),
  /deviceIsWeak\(\)\s+&&\s+config\.provider\s+===\s+'built-in'\s+&&\s+\/4b\/i\.test/,
);
assert.match(
  text(app),
  /const aiOnboardingDemoCopy = window\.BreviaLocaleData\.appCopy\.aiOnboardingDemoCopy/,
);
for (const code of ['zh', 'en', 'es', 'ja', 'ko', 'fr', 'de', 'ru'])
  assert.ok(localeContext.window.BreviaLocaleData.appCopy.aiOnboardingDemoCopy[code].recording);
assert.match(text(js), /window\.brevia\.task\[paused \? 'resume' : 'pause'\]/);
assert.match(text(js), /miniPlaybackSeek\.addEventListener\('pointerdown'/);
assert.match(text(js), /let contextMeetingId;/);
assert.match(text(js), /openSegmentContextMenu\(meetingId, segmentId, x, y, segmentInfo\)/);
assert.match(text(js), /followPlaybackTranscript = false/);
assert.doesNotMatch(text(js), /name="num-speakers"[^>]*max="20"/);
assert.doesNotMatch(composeCss, /transform:\s*scale/);
assert.match(composeCss, /#prepare-view\.compose-page\.active\s*\{[^}]*overflow:\s*hidden auto/);
assert.doesNotMatch(text(css), /max-width:1100px|max-height:760px/);
assert.match(
  text(css),
  /\.library-toolbar \.search input,.library-toolbar \.flow-select-toggle\{[^}]*height:/,
);
assert.match(shellCss, /\.window-actions\s*\{[^}]*-webkit-app-region:\s*no-drag/);
assert.doesNotMatch(text(tailwind), /\.window-actions\b/);
assert.match(text(js), /showView\('live'\)/);
assert.match(text(js), /function setLiveTranslationEnabled/);
assert.match(text(js), /setLiveTranslationEnabled\(Boolean\(payload\.target_language\)\)/);
assert.match(text(html), /translation-menu flow-select[\s\S]*id="translation-options"/);
assert.match(text(js), /data-live-translation/);
assert.match(text(js), /reconfigureLive\(\{ target_language: targetLanguage \}\)/);
assert.match(text(js), /showView\('detail'\)/);
assert.doesNotMatch(text(html), /id="language-toggle"/);
assert.match(text(html), /href="https:\/\/github\.com\/zerolovesea\/Brevia"/);
assert.match(text(html), /id="all-meetings"/);
assert.doesNotMatch(text(html), /id="category-filter"/);
assert.doesNotMatch(
  text(js),
  /renderCategoryFilter|data-assign-category|data-new-meeting-category/,
);
assert.match(text(js), /refreshLocalizedTaskCards\(\);/);
for (const code of ['en', 'es', 'ja', 'ko', 'fr', 'de', 'ru'])
  assert.notEqual(
    localeContext.window.BreviaLocaleData.catalog[code].labels['导入录音'],
    '导入录音',
  );
assert.doesNotMatch(text(js), /data-pause-required-all|data-download-required-all/);
assert.match(text(js), /interfaceIcon\(progress.paused \? 'play' : 'pause'\)/);
assert.match(text(html), /id="home-slogan"/);
assert.match(text(html), /id="home-eyebrow"[^>]*disabled/);
assert.match(text(js), /function activeWorkspaceDescription\(\)/);
assert.ok(!text(js).includes('sloganIndex'), 'the latest library subtitle stays fixed');
assert.match(
  text(js),
  /desktopSelect\('meeting-language', language, BreviaI18n\.languageOptions\(locale, t, true\)\)/,
);
assert.match(
  text(js),
  /\{\s*zh:\s*'zh',\s*ja:\s*'ja',\s*ko:\s*'ko'\s*\}\)?\[locale\]\s*\|\|\s*'auto'/,
);
assert.match(text(html), /id="mini-meeting"/);
assert.match(text(html), /id="mini-playback-seek"\s+role="slider"/);
assert.doesNotMatch(text(html), /id="mini-playback-seek" type="range"/);
assert.match(text(html), /id="refinement-progress"/);
assert.match(text(html), /data-pause-task/);
assert.doesNotMatch(text(html), /原版逐字稿仍可查看|data-refine-meeting/);
assert.match(text(html), /id="capture-mode-mount"/);
assert.match(text(html), /id="mic-device-setting"/);
assert.match(text(html), /id="playback-rate"/);
assert.match(text(i18nData), /catalog\s*=\s*{/);
assert.match(text(js), /window\.BreviaLocaleData/);
assert.doesNotMatch(text(js), /defaultSummaryPrompts|prompt-form/);
assert.match(text(js), /model\.kind === 'llama-chat' && modelPaths\.has\(model\.id\)/);
// 只有两个自定义供应商暴露请求地址，固定供应商的地址由 summaryProviderPresets 派生。
assert.match(text(js), /const\s+endpointField\s+=\s+preset\.needsEndpoint\s+\?/);
assert.match(
  text(js),
  /'custom-openai':\s+\{\s+format:\s+'openai',\s+endpoint:\s+'',\s+needsKey:\s+true,\s+needsEndpoint:\s+true/,
);
// 安装与删除只在模型库；功能设置只负责「这个功能用哪个」。
assert.doesNotMatch(
  text(js),
  /data-download-summary-model/,
  'feature settings must not install models',
);
assert.doesNotMatch(
  text(js),
  /data-builtin-model-id/,
  'feature settings must not re-render the model list',
);
assert.match(text(js), /function builtinModelPicker\(/);
assert.match(text(js), /function builtinModelEmptyState\(/);
assert.match(
  text(js),
  /data-open-models-from-config/,
  'the empty state must link to the model library',
);
assert.match(
  text(js),
  /const\s+installed\s+=\s+modelCatalog\s*\.filter\(\s*\(\s*model,?\s*\)\s+=>\s+model\s*\.kind\s+===\s+'llama-chat'\s+&&\s+modelPaths\s*\.has\(\s*model\s*\.id,?\s*\),?\s*\)/,
);
assert.doesNotMatch(text(css), /\.builtin-model-list\{/);
assert.doesNotMatch(text(js), /ollama/i);
assert.doesNotMatch(text(i18nData), /ollama/i);
assert.doesNotMatch(
  text(js),
  /data-new-summary-model|data-delete-summary-model|active-summary-config/,
);
assert.match(text(js), /type="password"[^>]*placeholder="\$\{entry\.keyReference/);
assert.doesNotMatch(text(js), /secret\.get|summaryKeyValues/);
assert.match(text(js), /speakerProfileName\(profile\)/);
assert.match(text(js), /window\.brevia\?\.appInfo\?\.version\?\.\(\)/);
assert.match(text(desktopMain), /handleIpc\('app\.version', \(\) => app\.getVersion\(\)\)/);

assert.match(text(js), /fetch\('\.\.\/package\.json'\)/);
assert.match(
  text(js),
  /renderSettingsView\(\);[\s\S]{0,220}before\(speakerProfileCard\);[\s\S]{0,120}append\(updateCard\)/,
);
assert.doesNotMatch(text(desktopMain), /handleIpc\('secret\.get'/);
assert.match(text(js), /renderSlogan/);
assert.match(text(app), /refinement\.progress'.*stage.*showRefinementProgress/s);
assert.equal(localeContext.window.BreviaLocaleData.catalog.en.labels['检查音频'], 'Checking audio');
assert.doesNotMatch(
  text(i18nData),
  /Object\.assign|catalog(?:\.[a-z]+|\[[^\]]+\])\.labels\[[^\]]+\]\s*=/,
  'locale tables have no runtime overrides',
);
{
  const { catalog, appCopy, translate } = localeContext.window.BreviaLocaleData;
  const placeholders = (value) => (value.match(/\{\w+\}/g) || []).sort();
  for (const [code, { labels }] of Object.entries(catalog)) {
    for (const key of Object.keys(appCopy.stageLabels))
      assert.ok(!Object.hasOwn(labels, key), `${code}: duplicate stage label ${key}`);
    if (code === 'zh') continue;
    for (const [key, value] of Object.entries(catalog.en.labels))
      assert.deepEqual(
        placeholders(labels[key]),
        placeholders(value),
        `${code}: placeholders ${key}`,
      );
    for (const key of [
      '没有已删除的会议',
      '删除的会议会显示在这里。',
      '用于实时转写与会后精修。',
      '语音活动检测',
      '声纹识别',
      '已启用',
      '已停用',
    ])
      assert.notEqual(translate(key, code), key, `${code}: untranslated ${key}`);
  }
}
for (const locale of ['zh', 'en', 'es', 'ja', 'ko', 'fr', 'de', 'ru']) {
  assert.ok(localeContext.window.BreviaLocaleData.catalog[locale].labels['转写中']);
}
assert.match(
  text(js),
  /activeLibraryNav\s+===\s+'recently-deleted'\s+\?\s+BreviaI18n\.trashCopy\(locale\)\.slogan/,
);
assert.match(text(js), /if \(activeView === 'home'\) selectLibraryNav\(activeLibraryNav\)/);
assert.match(text(js), /async function showLibraryNav/);
assert.match(text(js), /async function transitionPage/);
assert.match(text(js), /transitionPage\(current, home/);
assert.match(text(js), /minimizeMeeting/);
assert.match(text(css), /page-in/);
assert.match(text(css), /language-out/);
assert.match(text(uiData), /title: 'AI 功能'[\s\S]*modal: 'ai-features'/);
assert.doesNotMatch(text(uiData), /modal: '(?:ai-assist|summary-model)'/);
assert.match(text(js), /summaryProviderIds/);
assert.match(text(js), /persistSummaryConfig/);
assert.match(text(components), /aria-haspopup="menu" aria-expanded="false"/);
assert.match(text(js), /renderMeetingDetail\(\);/);
assert.match(text(js), /function openSpeakerMenu/);
assert.match(text(components), /function renderSettingsCard/);
assert.match(text(js), /renderStaticViews\(\);/);
assert.match(text(js), /function renderPrepareSelects/);
assert.match(text(js), /function selectCurrentWorkspaceForMeeting/);
assert.match(
  text(js),
  /if \(target\.dataset\.view === 'prepare'\)\s+return void meetingTabs\.prepare\(\s*target\.dataset\.prepareMode \|\| 'record',\s*target\.dataset\.newInWorkspace,?\s*\)/,
);
assert.match(text(js), /__new_workspace__/);
assert.match(text(js), /showNewWorkspaceDialog\(\s*null,\s*\(workspace\)/);
assert.match(text(app), /showWorkspaceAssignMenu\(index, rect\)/);
assert.match(text(js), /function renderWorkspaceNav/);
assert.match(text(js), /async function switchWorkspace/);
assert.match(text(js), /meeting\.list\(\{ include_deleted: includeDeleted \}\)/);
assert.doesNotMatch(text(js), /action === 'purge' && window\.brevia/);
assert.match(text(js), /addEventListener\('pointerdown'/);
assert.match(text(js), /addEventListener\('dragstart'/);
assert.match(text(js), /meetingSelectionSurface\.setPointerCapture/);
assert.match(text(js), /meetingSelectionSurface = document\.querySelector\('\.library-panel'\)/);
assert.match(text(js), /event\.clientY < libraryToolbar\.getBoundingClientRect\(\)\.top/);
assert.doesNotMatch(text(js), /pointerdown[\s\S]{0,300}event\.preventDefault\(\)/);
assert.match(text(js), /pointermove[\s\S]{0,500}meetingSelectionSurface\.setPointerCapture/);
assert.doesNotMatch(text(js), /closest\('button, input, \.meeting-actions/);
assert.match(
  text(js),
  /meetingSelectionSurface\.addEventListener\(\s*'click',[\s\S]{0,300}stopImmediatePropagation\(\)[\s\S]{0,40}true,?\s*\)/,
);
assert.match(text(js), /data-batch-export/);
assert.match(text(js), /data-batch-restore/);
assert.match(text(js), /runBatchMutation\(permanently \? 'purge' : 'delete', meetings\)/);
assert.match(text(js), /async function mutateMeetings/);
assert.match(text(js), /async function openMeetingRow/);
assert.match(text(components), /data-meeting-action="purge"/);
assert.match(text(desktopMain), /meeting\.purge/);
assert.match(
  text(desktopMain),
  /handleModelRequirement\('meeting\.reconfigure', meetingReconfigure, 'meeting\.reconfigure'\)/,
);
assert.match(text(desktopMain), /const meetingReconfigure = id\.extend/);
assert.doesNotMatch(text(desktopMain), /power_saving/);
assert.match(text(desktopMain), /'meeting\.reconfigured'/);
assert.match(text(desktopMain), /endpoint: z\.string\(\)\.url\(\)\.optional\(\)/);
// 纪要配置收敛为「单套激活 + 按供应商记住凭据」，只认 version 2，不再迁移旧结构。
assert.match(
  text(desktopMain),
  /providers: z\.partialRecord\(z\.enum\(summaryProviderIds\), summaryProviderEntry\)/,
);
assert.match(
  text(desktopMain),
  /if \(!api_key && !isBuiltInProvider\(value\.provider\)\) return \{ configuration_required: true \}/,
);
assert.match(text(desktopMain), /return current\.success \? current\.data : null;/);
assert.doesNotMatch(text(desktopMain), /legacySummaryConfig|migrateSummaryConfig/);
assert.doesNotMatch(text(js), /migrateSummaryConfig|inferSummaryProvider/);
assert.doesNotMatch(text(desktopMain), /ollama/i);
assert.match(
  text(desktopMain),
  /handleIpc\('translation\.generate',[\s\S]{0,700}target_language: z\.string\(\)\.min\(2\)\.max\(16\),[\s\S]{0,100}consent: z\.literal\(true\)/,
);
assert.doesNotMatch(
  text(desktopMain),
  /handleIpc\('translation\.generate',[\s\S]{0,700}provider: z\.string\(\)/,
);
assert.match(text(desktopMain), /const startupAnimationMs = 1700;/);
assert.match(text(desktopMain), /const startupDataWaitMs = 2200;/);
assert.match(
  text(desktopMain),
  /powerMonitor\.on\('suspend',\s+\(\)\s+=>\s+\{\s+void\s+stopActiveMeetingForSleep\(\);\s+\}\);/,
);
assert.doesNotMatch(text(desktopMain), /const splash = new BrowserWindow/);
assert.match(
  text(desktopMain),
  /window\s*\.loadFile\(\s*path\s*\.join\(\s*packagedRoot,\s+'frontend',\s+'index\s*\.html',?\s*\)/,
);
const mainWindowLifecycle = text(desktopMain).slice(
  text(desktopMain).indexOf('function createWindow()'),
  text(desktopMain).indexOf('let floatingCaptionWindow'),
);
assert.match(mainWindowLifecycle, /window\.webContents\.on\('did-finish-load'/);
assert.doesNotMatch(mainWindowLifecycle, /window\.webContents\.once\('did-finish-load'/);
assert.match(text(desktopMain), /reloadRevealTimer = setTimeout/);
assert.match(
  text(desktopMain),
  /!pageReady\s+\|\|\s+!animationComplete\s+\|\|\s+!initializationReady/,
);
assert.match(text(desktopMain), /type: 'startup\.ready'/);
assert.match(text(html), /id="startup-splash"/);
assert.doesNotMatch(text(html), /class="(?:startup-credit|app-credit)"/);
assert.match(text(html), /class="status-version" data-status-version/);
assert.match(
  text(html),
  /window-actions"\s*><a\s+class="icon-button"\s+href="https:\/\/github\.com\/zerolovesea\/Brevia"/,
);
assert.match(text(html), /class="startup-logo"/);
assert.match(text(js), /brevia\.on\('startup\.ready'/);
assert.match(text(js), /const dismissStartupSplash/);
for (const duration of ['0s', '0.36s']) {
  let removed = false,
    fallback;
  const splash = {
    classList: { add() {} },
    addEventListener() {},
    remove() {
      removed = true;
    },
  };
  const start = js.indexOf('const dismissStartupSplash =');
  const end = js.indexOf('const revealAfterSplash =', start);
  runInNewContext(js.slice(start, end) + '\ndismissStartupSplash();', {
    document: { querySelector: () => splash },
    getComputedStyle: () => ({ transitionDuration: duration }),
    setTimeout(callback, ms) {
      fallback = callback;
      assert.equal(ms, 392);
    },
  });
  if (duration === '0s')
    assert.equal(removed, true, 'reduced-motion startup never waits for a missing transitionend');
  else {
    assert.equal(removed, false);
    fallback();
    assert.equal(removed, true, 'startup removes its overlay even when transitionend is lost');
  }
}
// 后端先就绪时仍等待矢量时间线，动画被取消也释放遮罩。
for (const canceled of [false, true]) {
  let reveal;
  let removed = false;
  let finish;
  const finished = new Promise((resolve, reject) => {
    finish = canceled ? () => reject(new Error('canceled')) : resolve;
  });
  const start = js.indexOf('const revealAfterSplash =');
  const end = js.indexOf('if (window.BreviaOnboarding.isFirstLaunch())', start);
  runInNewContext(js.slice(start, end), {
    window: {
      brevia: {
        on: (_, callback) => {
          reveal = callback;
        },
      },
    },
    document: { querySelector: () => ({ getAnimations: () => [{ finished }] }) },
    dismissStartupSplash: () => {
      removed = true;
    },
    startAutomaticUpdateChecks() {},
    Promise,
  });
  reveal();
  await Promise.resolve();
  assert.equal(removed, false);
  finish();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(removed, true);
}
assert.match(text(meetings), /brevia-meetings-v1/);
assert.match(text(js), /cacheMeetingList\(\)/);
assert.match(text(css), /\.startup-splash\{[^}]*z-index:100[^}]*transition:opacity \.36s/);
assert.doesNotMatch(
  text(css),
  /\.onboarding-credit\{/,
  'the onboarding credit class is unreferenced and must stay deleted',
);
assert.doesNotMatch(text(js), /Powered by zerolovesea/);

assert.match(text(js), /exportMany/);
assert.doesNotMatch(text(js), /(?:flowSelect|desktopSelect)\('library-category'/);
assert.doesNotMatch(text(js), /(?:flowSelect|desktopSelect)\('library-date'/);
assert.doesNotMatch(text(js), /const dateMatch = activeDateRange === 'all'/);
assert.match(text(js), /window\.brevia\.meeting\.search\(\{ query \}\)/);
assert.match(text(js), /function highlightSearchMatch/);
assert.match(text(js), /updateSearchPopup/);
assert.match(
  text(js),
  /activeView !== 'detail' && playbackStarted && Boolean\(playerAudio\.src\) && !playerAudio\.ended/,
);
assert.match(text(js), /closeMeetingMenus/);
assert.doesNotMatch(text(js), /closeCategoryMenu/);
assert.match(text(js), /const positionMeetingMenu =/);
assert.match(text(workspaces), /popover\.setAttribute\('popover', 'auto'\)/);
assert.match(text(css), /\.meeting-menu[^{}]*\{(?=[^}]*position:fixed)(?=[^}]*z-index:50)/);
assert.match(text(css), /\.detail-head\{(?=[^}]*z-index:50)/);
assert.doesNotMatch(text(components), /data-meeting-action="category"/);
assert.match(text(components), /data-rename-meeting/);
assert.match(text(components), /class="meeting-title-rename"/);
assert.doesNotMatch(text(components), /meeting-rename-menu/);
assert.doesNotMatch(text(js), /renameForm\.requestSubmit\(\)/);
assert.doesNotMatch(text(components), /data-delete-meeting-category/);
assert.match(text(components), /data-selection-key/);
assert.doesNotMatch(text(js), /data-new-meeting-category/);
assert.match(
  text(js),
  /event\.target\.closest\('input, textarea, \[data-rename-meeting\]'\)\) return/,
);
assert.doesNotMatch(text(js), /meeting-category/);
const initialUiData = runInNewContext(`${text(uiData)}; uiData`);
assert.equal(initialUiData.detail.transcript.length, 0);
assert.equal(initialUiData.detail.refinedTranscript.length, 0);
assert.deepEqual(Object.keys(initialUiData.detail.summary), []);
assert.doesNotMatch(
  text(uiData),
  /models: \[/,
  'the reader-less demo model array must stay deleted',
);
assert.doesNotMatch(
  text(uiData),
  /Streaming|流式/,
  'demo data must not mention the retired streaming pipeline',
);
assert.doesNotMatch(text(i18nData), /Qwen3-ASR 1\.7B int8/);
assert.doesNotMatch(text(uiData), /VAD \+ Speaker/);
assert.doesNotMatch(text(uiData), /SenseVoice Small|Whisper Small/);
assert.match(
  text(js),
  /下载和管理本地语音识别模型，为字幕、精修和说话人识别提供能力。/,
  'the library intro is set from a single localized string',
);
assert.match(text(i18nData), /Réunions et enregistrements/);
assert.match(text(i18nData), /Modèle de sous-titres en direct/);
assert.match(text(i18nData), /Gérer les modèles et les termes/);
// app.js 里不应再有任何针对已退役模型的 id：库卡片、描述表与评级都从清单生成。
for (const { id } of modelManifest.filter((m) => m.retired)) {
  assert.doesNotMatch(
    text(js),
    new RegExp(`'${id}'`),
    `${id} is retired and must not be hardcoded in app.js`,
  );
}
assert.match(text(i18nData), /实时字幕/);
assert.match(text(i18nData), /会后精修/);
assert.match(text(js), /const languageModelDefaults/);
assert.match(text(js), /const DEFAULT_REFINED_MODEL_ID = 'funasr-nano-int8';/);
assert.match(text(desktopMain), /path\.join\(app\.getPath\('home'\), 'brevia'\)/);
assert.match(
  text(desktopMain),
  /createLogWriter\(\(\) => path\.join\(dataDir\(\), 'logs', 'brevia\.log'\)\)/,
);
assert.match(
  text(await readFile('../desktop/main-logic.js')),
  /appendFile\(file, batch, \{ encoding: 'utf8', mode: 0o600 \}\)/,
);
assert.match(text(desktopMain), /await migrateDataDir\(\)/);
// 「语言 → 默认模型」现在只由 models.json 的 default_for_languages 决定，
// 前端与后端读同一字段（设计文档 §2.6）。这里守住前端不再自己写一份 refined 表。
assert.match(text(js), /modelSelection\.declaredDefaultModelId/, '默认模型推导必须在模块里');
assert.doesNotMatch(text(js), /refined: DEFAULT_REFINED_MODEL_ID/);
// 推导实现必须在模块里，且模块确实读的是清单的 default_for_languages。
assert.match(ms, /default_for_languages \|\| \[\]\)\.includes\(language\)/);
assert.doesNotMatch(text(js), /default_for_languages/, 'app.js 不得自己读该字段');
assert.match(text(js), /BreviaI18n\.languageOptions\(locale, t/);
assert.match(text(js), /Object\.values\(modalCopy\)\.forEach/);
assert.match(text(i18n), /new Intl\.DisplayNames/);
const meetingLanguages = { window: {}, Intl };
runInNewContext(text(i18nData), meetingLanguages);
runInNewContext(text(i18n), meetingLanguages);

// ─── 词条完备门禁：集中数据中的四张表 ──────────────────────────────────────────
//
// `i18n-data.js` 的 catalog 有逐键完备检查，但 i18n.js 的四张表此前**完全没有**：
// 访问器都带 `|| .en` 兜底，漏一门语言只会静默回落英文，不报错、也看不出来。
// 这里直接检查原始表（`localeTables`），而不是从访问器返回值反推——
// `defaultMeetingNames.de` 与 `en` 合法地相同（都是 "Meeting"），返回值区分不出
// 「德语已定义」和「德语缺失、回落英文」。这正是需要原始表的理由。
const interfaceI18n = meetingLanguages.window.BreviaI18n;
const interfaceLocales = Array.from(interfaceI18n.languageCodes);
assert.deepEqual(
  [...interfaceLocales].sort(),
  ['zh', 'en', 'es', 'ja', 'ko', 'fr', 'de', 'ru'].sort(),
  'i18n.js 必须覆盖恰好八个界面语言',
);
// 三个词条库的语种集合必须一致：i18n.js / i18n-data.js 的 catalog / asr-copy.js。
// 任何一处漂移都意味着某个界面语言在某个模块里缺失。
assert.deepEqual(
  [
    ...new Set([...asrCopyLocales, ...Object.keys(localeContext.window.BreviaLocaleData.catalog)]),
  ].sort(),
  [...interfaceLocales].sort(),
  'i18n.js / i18n-data.js / asr-copy.js 的语种集合必须完全一致',
);
const {
  slogans: sloganTable,
  trashCopy: trashTable,
  defaultMeetingNames: meetingNameTable,
  selectionOverview: overviewTable,
} = interfaceI18n.localeTables;
assert.ok(
  sloganTable && trashTable && meetingNameTable && overviewTable,
  'i18n.js 必须导出 localeTables 供完备性检查',
);
for (const [name, table] of [
  ['slogans', sloganTable],
  ['trashCopy', trashTable],
  ['defaultMeetingNames', meetingNameTable],
  ['selectionOverview', overviewTable],
]) {
  // Array.from 走宿主 realm：vm 里 filter 出来的空数组原型不同，deepStrictEqual 会判为不等。
  const missing = Array.from(interfaceLocales).filter((code) => !(code in table));
  assert.deepEqual(missing, [], `${name} 缺少语种：${missing.join(', ')}`);
}
// slogans 是首页轮播：各语种条数必须一致，否则切语言时轮播长度会变。
const sloganLengths = new Set(interfaceLocales.map((code) => sloganTable[code].length));
assert.equal(sloganLengths.size, 1, `slogans 各语种条数不一致：${[...sloganLengths].join(', ')}`);
assert.ok([...sloganLengths][0] >= 3, 'slogans 每语种至少 3 条');
for (const code of interfaceLocales) {
  assert.ok(
    sloganTable[code].every((line) => typeof line === 'string' && line.trim()),
    `slogans.${code} 有空条目`,
  );
}
// 「最近删除」页面三个位置各用一个字段，缺一个就是空白按钮或空白标题。
const trashKeys = Object.keys(trashTable.en).sort();
assert.deepEqual(trashKeys, ['back', 'purge', 'slogan'], 'trashCopy 的字段集合变了，使用方要同步');
for (const code of interfaceLocales) {
  assert.deepEqual(
    Object.keys(trashTable[code]).sort(),
    trashKeys,
    `trashCopy.${code} 字段与 en 不一致`,
  );
  for (const key of trashKeys) {
    assert.ok(trashTable[code][key].trim(), `trashCopy.${code}.${key} 为空`);
  }
}
for (const code of interfaceLocales) {
  assert.ok(
    typeof meetingNameTable[code] === 'string' && meetingNameTable[code].trim(),
    `defaultMeetingNames.${code} 缺失或为空`,
  );
  assert.equal(typeof overviewTable[code], 'function', `selectionOverview.${code} 必须是函数`);
  // 单复数分支都要能出话，且必须带上数量——否则批量选择提示会丢数字。
  for (const count of [1, 2]) {
    const line = overviewTable[code](count);
    assert.ok(
      typeof line === 'string' && line.includes(String(count)),
      `selectionOverview.${code}(${count}) 应返回含数字的字符串`,
    );
  }
}
assert.deepEqual(
  Array.from(meetingLanguages.window.BreviaI18n.languageOptions('en', (key) => key, true)[0]),
  ['auto', '多语言混说'],
);
assert.equal(
  meetingLanguages.window.BreviaI18n.languageOptions('en', (key) => key, false)[0][0],
  '',
);
assert.match(text(app), /values\['meeting-language'\] \|\| defaultMeetingLanguage\(\)/);
assert.match(text(i18n), /defaultMeetingTitle/);
assert.match(text(i18n), /selectionOverview/);
assert.match(text(js), /renderDefaultMeetingTitle\(\)/);
assert.match(text(js), /\(themeLabels\[locale\] \|\| themeLabels\.en\)/);
for (const code of ['ja', 'ko', 'fr', 'de', 'ru'])
  assert.ok(
    localeContext.window.BreviaLocaleData.catalog[code],
    `settings locale ${code} remains available`,
  );
assert.doesNotMatch(text(js), /音频分析/);
assert.match(text(js), /data-download-model/);
// A cancelled download is terminal: the library button must not stay disabled on "下载中", and dismissing the
// queue must drop cancelled/failed entries so re-downloading works. Guards the stuck-"下载中" regression.
// 已取消的下载是终结状态，按钮不能停在禁用的「下载中」——否则重新下载永远点不动。
assert.match(text(js), /const inFlight = progress && !progress\.error && !progress\.cancelled/);
// 退役模型整行不再渲染，所以下载按钮的禁用只看「是否正在下载」。
assert.match(text(js), /\$\{inFlight \? ' disabled' : ''\}/);
assert.match(
  text(js),
  /if\s+\(card\?\.id\s+===\s+'model-download-queue'\)\s+\{[\s\S]*?if\s+\(progress\.cancelled\s+\|\|\s+progress\.error\)\s+\{\s+modelDownloads\.delete\(modelId\);\s+requiredModelIds\.delete\(modelId\);\s+\}/,
);
assert.match(
  text(js),
  /function renderPrepareSelects\(\s*refinedModelOverride,\s*values = Object\.fromEntries\(new FormData\(prepareForm\)\),?\s*\) \{[\s\S]*?prepareView\.dataset\.mode === 'import'/,
);
assert.match(text(js), /if \(prepareView\.dataset\.mode === 'import'\) \{[\s\S]*?meeting\.import/);
assert.doesNotMatch(text(components), /查看完整内容/);
assert.match(text(js), /function renderPauseButton/);
assert.match(
  text(js),
  /const translation = payload\.translation \|\| previous\?\.querySelector\('\.translation'\)\?\.textContent;/,
);
assert.doesNotMatch(text(js), /ten-vad|TEN-VAD/);
// 模型大小与定位共用辅助行，真实随包状态保持只读。
assert.match(text(js), /model\.size_bytes/);
assert.match(text(js), /model-library-details/);
assert.doesNotMatch(text(js), /function renderModelLibraryMeta/);
assert.doesNotMatch(text(js), /model-library-meta/);
assert.match(text(js), /model-library-readonly/);
// 档位来自清单的 speed / quality（上面已逐个校验），不再有第二份手写评级表。
assert.doesNotMatch(
  text(js),
  /const modelRatings = \{/,
  'the duplicate rating table must stay deleted',
);
assert.match(text(js), /function renderModelLibraryRatings/);
assert.match(text(js), /const quality = level\(model\.quality\)/);
assert.match(text(js), /model-library-ratings/);
assert.match(text(js), /rating-scale/);
assert.match(text(js), /model-library-headline/);
assert.match(text(js), /modelLibraryBackground/);
// renderModelLibraryTags 无调用方（徽标已内联进 renderModelLibrary），已删除。
assert.doesNotMatch(
  text(js),
  /function renderModelLibraryTags/,
  'the uncalled tag renderer must stay deleted',
);
assert.match(text(js), /<b class="model-library-headline">\$\{escapeHtml\(model\.name\)\}<\/b>/);
// 每个清单模型都必须带 1..3 档的 speed / quality，否则卡片画不出刻度（上面已逐个校验清单）。
for (const { id, speed, quality } of modelManifest) {
  assert.ok(
    Number.isInteger(speed) && Number.isInteger(quality),
    `${id} needs speed/quality for its ratings row`,
  );
}
assert.deepEqual(
  Array.from(localeContext.window.BreviaLocaleData.appCopy.modelLibraryMetaCopy.zh.qualityTiers),
  ['标准', '高', '极高'],
);
assert.deepEqual(
  Array.from(localeContext.window.BreviaLocaleData.appCopy.modelLibraryMetaCopy.zh.speedTiers),
  ['较慢', '均衡', '快'],
);
assert.doesNotMatch(text(html), /id="active-model-name"/);
assert.doesNotMatch(text(js), /createElement\('select'\)/);
assert.match(text(logo), /<svg/);
assert.match(text(backendClient), /this\.stopPromise/);
assert.doesNotMatch(text(backendClient), /setTrackEnabled\(/);
assert.doesNotMatch(text(backendClient), /_gateSystem|alwaysRecordSystem|audioSource/);
assert.match(text(js), /const CAPTURE_MODES = new Set\(\['mic', 'system', 'both', 'phone'\]\)/);
assert.match(text(js), /function captureModeInputs\(mode = currentCaptureMode\)/);
assert.doesNotMatch(text(js), /LAST_CAPTURE_MODE_KEY|CAPTURE_MODE_KEY|function lastCaptureMode/);
const captureSourceContext = {
  t: (key) => key,
  escapeHtml: runInNewContext('escapeHtml', componentContext),
  interfaceIcon: componentContext.interfaceIcon,
  locale: 'zh',
  BreviaI18n: { localeTag: () => 'zh-CN' },
};
const captureSourceCode = text(js).slice(
  text(js).indexOf('const CAPTURE_MODES ='),
  text(js).indexOf('function selectCurrentWorkspaceForMeeting('),
);
runInNewContext(captureSourceCode, captureSourceContext);
const defaultSource = captureSourceContext.captureModeSelect('both');
assert.equal((defaultSource.match(/role="radio" /g) || []).length, 4);
assert.match(
  defaultSource,
  /aria-checked="true" data-flow-select-choice="capture-mode" data-value="both"/,
);
assert.doesNotMatch(defaultSource, /data-value="auto"|data-capture-phone/);
assert.equal((defaultSource.match(/class="compose-source-scene"/g) || []).length, 4);
for (const scene of ['线下会议 · 口述', '网课 · 播客', '线上会议', '线下会议 · 访谈'])
  assert.ok(defaultSource.includes(`<small class="compose-source-scene">${scene}</small>`));
for (const hint of [
  '适合面对面交流、个人口述',
  '适合网课、视频和电脑播放的音频',
  '适合线上会议，同时收录双方声音',
  '适合线下会议，用手机近距离收音',
])
  assert.ok(defaultSource.includes(hint));
runInNewContext(
  "capturePhones = [{id:'one',name:'Phone one'},{id:'two',name:'Phone two'}]; selectedPhoneDeviceId = 'two';",
  captureSourceContext,
);
const connectedSources = captureSourceContext.captureModeSelect('phone');
assert.equal(
  (connectedSources.match(/role="radio" /g) || []).length,
  4,
  'device count does not add source rows',
);
assert.match(
  connectedSources,
  /aria-checked="true" data-flow-select-choice="capture-mode" data-value="phone"/,
);
assert.doesNotMatch(
  connectedSources,
  /capture-phone-count|<small>/,
  'source segments keep scenario help outside the choice',
);
assert.equal(captureSourceContext.captureModeInputs('phone').phone, 'two');
assert.equal(captureSourceContext.captureModeInputs('phone').mic, false);
assert.equal(captureSourceContext.captureModeInputs('phone').system, false);
// 系统设备变动时只替换菜单选项，菜单节点、展开状态和真实提交值保持一致。
{
  const preferences = new Map([['brevia-mic-device', 'usb']]);
  const captureRoutes = [];
  let currentFlow;
  const optionNodes = (markup) =>
    [...markup.matchAll(/<button\b[^>]*role="option"[^>]*>[\s\S]*?<\/button>/g)].map(([html]) => ({
      html,
      getAttribute(name) {
        return html.match(new RegExp('(?:^|\\s)' + name + '="([^"]*)"'))?.[1] ?? null;
      },
    }));
  const readFlow = (markup) => {
    const input = {
      value: markup.match(/<input type="hidden" name="mic-device" value="([^"]*)"/)[1],
    };
    const trigger = { firstChild: { nodeValue: markup.match(/<button[^>]*>([^<]*)/)[1] } };
    const list = {
      hidden: true,
      style: { top: '120px' },
      childNodes: optionNodes(markup),
      replaceChildren(...nodes) {
        this.childNodes = nodes;
      },
    };
    return {
      input,
      trigger,
      list,
      querySelector: (selector) =>
        selector === 'input' ? input : selector === '.flow-select-toggle' ? trigger : list,
    };
  };
  const mount = {
    querySelector: () => currentFlow,
    set innerHTML(markup) {
      currentFlow = readFlow(markup);
    },
  };
  const context = {
    t: (key) => key,
    desktopSelect: componentContext.desktopSelect,
    localStorage: {
      getItem: (key) => preferences.get(key),
      setItem: (key, value) => preferences.set(key, value),
    },
    prepareForm: {
      querySelector: (selector) => (selector === '#mic-device-mount' ? mount : currentFlow?.input),
    },
    updateRouteLabels() {},
    breviaClient: { setMicDevice: (id) => captureRoutes.push(id) },
    document: {
      createElement(tag) {
        assert.equal(tag, 'template');
        let markup = '';
        return {
          set innerHTML(value) {
            markup = value;
          },
          content: { querySelector: () => ({ childNodes: optionNodes(markup) }) },
        };
      },
    },
  };
  const micSource = text(app).slice(
    text(app).indexOf('const MIC_DEVICE_KEY ='),
    text(app).indexOf('async function onMicDeviceChange('),
  );
  runInNewContext(micSource, context);
  context.renderMicDeviceOptions();
  assert.equal(
    preferences.get('brevia-mic-device'),
    'usb',
    'startup preserves the selected microphone until enumeration',
  );
  runInNewContext(
    "cachedMicDevices=[{deviceId:'usb',label:'USB mic'}];renderMicDeviceOptions();",
    context,
  );
  assert.equal(context.selectedMicDeviceId(), 'usb');
  const pendingDevices = [];
  context.breviaClient.listMicrophones = () =>
    new Promise((resolve) => pendingDevices.push(resolve));
  const older = context.refreshMicDevices();
  const newer = context.refreshMicDevices();
  pendingDevices[1]([{ deviceId: 'usb', label: 'USB mic' }]);
  await newer;
  pendingDevices[0]([]);
  await older;
  assert.equal(
    preferences.get('brevia-mic-device'),
    'usb',
    'stale enumeration cannot reset the microphone',
  );
  const originalFlow = currentFlow;
  const originalList = currentFlow.list;
  originalList.hidden = false;
  runInNewContext(
    "cachedMicDevices=[{deviceId:'usb',label:'Renamed USB'},{deviceId:'desk',label:'Desk <microphone>'}];renderMicDeviceOptions();",
    context,
  );
  assert.equal(currentFlow, originalFlow);
  assert.equal(currentFlow.list, originalList);
  assert.equal(originalList.hidden, false, 'refresh keeps the expanded menu open');
  assert.equal(originalList.style.top, '120px', 'refresh keeps its viewport placement');
  assert.equal(currentFlow.input.value, 'usb');
  assert.equal(currentFlow.trigger.firstChild.nodeValue, 'Renamed USB');
  assert.equal(originalList.childNodes.length, 3);
  for (const option of originalList.childNodes) {
    assert.equal(option.getAttribute('class'), 'ui-select-option');
    assert.equal(option.getAttribute('role'), 'option');
    assert.equal(option.getAttribute('data-flow-select-choice'), 'mic-device');
  }
  assert.doesNotMatch(
    originalList.childNodes[2].html,
    /<microphone>/,
    'device labels remain escaped',
  );
  assert.equal(
    originalList.childNodes
      .filter((option) => option.getAttribute('aria-selected') === 'true')[0]
      .getAttribute('data-value'),
    'usb',
  );
  runInNewContext(
    "cachedMicDevices=[{deviceId:'desk',label:'Desk mic'}];renderMicDeviceOptions();",
    context,
  );
  assert.equal(preferences.get('brevia-mic-device'), '');
  assert.equal(
    context.selectedMicDeviceId(),
    '',
    'disconnected device cannot remain in the submitted field',
  );
  assert.equal(currentFlow.trigger.firstChild.nodeValue, '系统默认');
  assert.equal(
    originalList.childNodes
      .filter((option) => option.getAttribute('aria-selected') === 'true')[0]
      .getAttribute('data-value'),
    '',
  );
  assert.equal(
    captureRoutes.at(-1),
    '',
    'capture uses the same default route as the displayed selection',
  );
  assert.equal(originalList.hidden, false);
  originalList.hidden = true;
  context.renderMicDeviceOptions();
  assert.equal(originalList.hidden, true, 'closed menus stay closed');
}

const previewRequests = [];
let finishPreview;
let previewRenders = 0;
Object.assign(captureSourceContext, {
  activeView: 'prepare',
  prepareView: { dataset: { mode: 'record' } },
  prepareForm: { querySelector: () => ({ classList: { contains: () => false } }) },
  window: {
    brevia: {
      mobile: {
        previewCapture: ({ device_id }) => {
          previewRequests.push(device_id);
          return device_id
            ? new Promise((resolve) => {
                finishPreview = resolve;
              })
            : Promise.resolve({ level: null });
        },
      },
    },
  },
  clearInterval() {},
  setInterval: () => 1,
  renderPrepareAudioSources: () => {
    previewRenders++;
  },
});
runInNewContext(
  "currentCaptureMode='phone';capturePhones.forEach(device=>device.captureReady=true);syncPhonePreview();",
  captureSourceContext,
);
finishPreview({ level: 0.5 });
await new Promise((resolve) => setImmediate(resolve));
assert.equal(runInNewContext('phonePreviewLevel', captureSourceContext), 0.5);
assert.equal(previewRenders, 1);
runInNewContext(
  "selectedPhoneDeviceId='one';syncPhonePreview();currentCaptureMode='both';syncPhonePreview();",
  captureSourceContext,
);
finishPreview({ level: 0.9 });
await new Promise((resolve) => setImmediate(resolve));
assert.deepEqual(previewRequests, ['two', 'one', null]);
assert.equal(
  runInNewContext('phonePreviewLevel', captureSourceContext),
  null,
  'a stale phone preview cannot update the new source',
);
assert.equal(previewRenders, 1);
for (const code of ['zh', 'en', 'es', 'ja', 'ko', 'fr', 'de', 'ru']) {
  for (const key of [
    '连接设备',
    '手机设备',
    '适合面对面交流、个人口述',
    '适合网课、视频和电脑播放的音频',
    '适合线上会议，同时收录双方声音',
    '适合线下会议，用手机近距离收音',
    '{count} 台手机已连接',
  ])
    assert.ok(
      localeContext.window.BreviaLocaleData.catalog[code].labels[key],
      `${code}: missing capture source translation ${key}`,
    );
  assert.ok(
    localeContext.window.BreviaLocaleData.catalog[code].labels['{count} 台手机已连接'].includes(
      '{count}',
    ),
  );
}

assert.match(text(desktopMain), /process\.on\('unhandledRejection'/);
assert.match(text(desktopMain), /process\.on\('uncaughtException'/);
assert.match(text(desktopMain), /workerMessage\.parse\(JSON\.parse\(line\)\)/);
assert.match(text(desktopMain), /schema_version: z\.literal\(1\)/);
assert.match(text(app), /addEventListener\('unhandledrejection'/);
assert.match(text(app), /addEventListener\('error'/);

assert.match(text(meetings), /function syncBackendMeeting/);
assert.match(text(css), /\.confirmation-actions \.secondary\{margin-top:0/);
assert.match(text(i18nData), /管理语言识别模型的下载、删除与版本信息/);
assert.match(text(i18nData), /Bibliothèque de modèles/);
assert.doesNotMatch(text(html), /class="model-card"/);
assert.doesNotMatch(
  text(html),
  /active-(device|meeting-language|meeting-mode|streaming-model|diarization-model|refined-model)/,
);
assert.doesNotMatch(text(js), /prepareModelCard|prepareModelChoices|modelPicker/);
assert.match(text(js), /model\.progress/);
assert.match(modelLibraryRenderer, /class="model-transfer"/);
assert.match(modelLibraryRenderer, /<progress max="100">/);
assert.match(text(app), /bar.setAttribute\('aria-label', label\)/);
// 纯工具已下沉到 app-utils.js（与 index.html 的加载顺序一致），并且这里真跑它：
// 「源码里存在这个函数」不说明任何行为，格式化边界才是会出错的地方。
const utilsContext = { window: {} };
runInNewContext(text(await readFile('app-utils.js')), utilsContext);
for (const ranges of [
  [],
  [
    [0, 2],
    [2, 3],
    [4, 5],
  ],
  [
    [3, 4],
    [1, 4],
    [2, 5],
  ],
  [
    [0, 0],
    [0, 1],
    [1, 1],
  ],
]) {
  const lookup = utilsContext.createPlaybackLookup(ranges.map(([start, end]) => ({ start, end })));
  for (const seconds of [-1, 0, 0.5, 1, 2, 2.3, 3, 3.5, 4, 4.9, 5, 6]) {
    assert.equal(
      lookup(seconds),
      ranges.findIndex(([a, b]) => a <= seconds && seconds < b),
    );
  }
}
assert.equal(utilsContext.formatBytes(0), '0 KiB');
assert.equal(utilsContext.formatBytes(512), '1 KiB');
assert.equal(utilsContext.formatBytes(1024 ** 2 * 1.5), '1.50 MiB');
assert.equal(utilsContext.formatBytes(1024 ** 3 * 2), '2.00 GiB');
assert.equal(utilsContext.formatMeetingTime(0), '00:00');
assert.equal(utilsContext.formatMeetingTime(61_000), '01:01');
assert.equal(utilsContext.formatMeetingTime(3_600_000), '60:00', '超过一小时按分钟累计');
assert.equal(utilsContext.formatMeetingTime(-5), '00:00', '负值夹到 0');
assert.equal(utilsContext.refinedModelSupportsTimestamps('funasr-nano-int8'), true);
assert.equal(utilsContext.refinedModelSupportsTimestamps('unknown-model'), false);

// 重点锚点保留原文并拒绝非法时间，正文只作为文本渲染。
const highlightContext = {
  document: { addEventListener() {} },
  formatMeetingTime: utilsContext.formatMeetingTime,
  t: (value) => value,
};
runInNewContext(text(components), highlightContext);
assert.equal(
  highlightContext.noteHighlightMarkdown(0, '第一句\n第二句'),
  '> [00:00](#brevia-highlight-0) 第一句 第二句',
);
for (const value of [-1, NaN, Infinity, 1.5, Number.MAX_SAFE_INTEGER + 1, '1000'])
  assert.equal(highlightContext.noteHighlightMarkdown(value, 'text'), '');
assert.equal(highlightContext.noteHighlightMarkdown(1000, '  '), '');
const highlightMarkup = highlightContext.renderMarkdown(
  highlightContext.noteHighlightMarkdown(147000, '<img src=x onerror=alert(1)> **raw**'),
);
assert.match(highlightMarkup, /data-note-highlight="147000"/);
assert.match(highlightMarkup, /02:27/);
assert.match(highlightMarkup, /&lt;img/);
assert.doesNotMatch(highlightMarkup, /<img|<strong>/);
assert.equal(
  highlightContext.renderMarkdown('> ordinary quote'),
  '<blockquote>ordinary quote</blockquote>',
);
assert.doesNotMatch(
  highlightContext.renderMarkdown('> [x](#brevia-highlight-9007199254740992) text'),
  /data-note-highlight/,
);

const markedSubtitles = [],
  detailHighlights = [],
  highlightToasts = [];
const subtitleHighlightContext = {
  noteHighlightMarkdown: highlightContext.noteHighlightMarkdown,
  meetingActive: true,
  breviaClient: { state: { meeting: { id: 'live-highlight' } } },
  liveNotesEditor: { addHighlight: (...args) => markedSubtitles.push(args) },
  detailNotesEditor: null,
  uiData: { detail: { notes: '' } },
  appendTextToActiveNotes: (...args) => detailHighlights.push(args),
  showToast: (message) => highlightToasts.push(message),
  t: (value) => value,
};
const highlightHandlerStart = text(app).indexOf('function addSubtitleHighlight(');
runInNewContext(
  text(app).slice(
    highlightHandlerStart,
    text(app).indexOf("document.addEventListener('click'", highlightHandlerStart),
  ),
  subtitleHighlightContext,
);
subtitleHighlightContext.addSubtitleHighlight(
  { start_ms: 147000, text: '原字幕' },
  'live-highlight',
);
assert.deepEqual(markedSubtitles, [[147000, '原字幕']], '使用字幕开始时间而非点击时间');
subtitleHighlightContext.addSubtitleHighlight({ start_ms: -1, text: '非法' }, 'live-highlight');
assert.equal(markedSubtitles.length, 1);
subtitleHighlightContext.meetingActive = false;
subtitleHighlightContext.uiData.detail.notes = highlightContext.noteHighlightMarkdown(
  147000,
  '已标记',
);
subtitleHighlightContext.addSubtitleHighlight(
  { start_ms: 147000, text: '已标记' },
  'detail-highlight',
);
assert.equal(detailHighlights.length, 0);
subtitleHighlightContext.addSubtitleHighlight(
  { start_ms: 147000, text: '另一句话' },
  'detail-highlight',
);
assert.deepEqual(detailHighlights, [
  [highlightContext.noteHighlightMarkdown(147000, '另一句话'), 'detail-highlight'],
]);

const recordingMarks = [];
let recordMark;
const recordingMarkContext = {
  liveNotesRoot: { inert: false },
  transcriptPolish: { liveText: (segment) => segment.text },
  document: {
    querySelector: () => ({ addEventListener: (_, callback) => (recordMark = callback) }),
  },
  meetingActive: false,
  seconds: 57,
  liveSegmentData: new Map(),
  latestLiveSegmentId: null,
  liveNotesEditor: { addHighlight: (...args) => recordingMarks.push(args) },
  showToast() {},
  t: (value) => value,
};
const recordMarkStart = text(app).indexOf(
  "document.querySelector('#mark-important').addEventListener(",
);
runInNewContext(
  text(app).slice(
    recordMarkStart,
    text(app).indexOf('async function stopCurrentRecording', recordMarkStart),
  ),
  recordingMarkContext,
);
recordMark();
assert.equal(recordingMarks.length, 0, '未录音时不创建标记');
recordingMarkContext.meetingActive = true;
recordMark();
assert.deepEqual(recordingMarks, [[57000, '重点']], '首句字幕出现前也能标记当前录音时间');
recordingMarkContext.latestLiveSegmentId = 'last';
recordingMarkContext.liveSegmentData.set('last', { start_ms: 42000, text: '上一句字幕' });
recordingMarkContext.seconds = 58;
recordMark();
recordingMarkContext.seconds = 59;
recordMark();
assert.deepEqual(
  recordingMarks.slice(1),
  [
    [58000, '上一句字幕'],
    [59000, '上一句字幕'],
  ],
  '同一字幕后的不同录音时刻分别保存',
);

assert.match(text(js), /showRefinementComplete/);
assert.doesNotMatch(text(js), /function missingModelIds/);
assert.doesNotMatch(text(js), /function openModelLibraryAt/);
assert.match(text(js), /window\.brevia\.on\('model\.required'/);
assert.match(text(js), /const requiredModelIds = new Set/);
assert.doesNotMatch(text(js), /downloadRequiredModels\(\[\.\.\.requiredModelIds\]\)/);
assert.match(text(js), /pending\.task === 'meeting\.start'/);
assert.match(text(js), /queueModelTask\('meeting\.start', \{ \.\.\.payload, inputs \}/);
assert.match(text(html), /id="task-cards"/);
assert.match(text(html), /data-dismiss-task-card/);
assert.match(text(js), /data-dismiss-task-card/);
assert.match(text(js), /function hideRefinementProgress/);
assert.match(text(app), /let refinementCardDismissed = false/);
assert.match(text(app), /if \(refinementCardDismissed\) return/);
assert.match(text(app), /hideRefinementProgress\(true\)/);
assert.match(
  text(app),
  /window\s*\.brevia\s*\.task\s*\.cancel\(\s*\{\s+task,\s+meeting_id:\s+meetingId\s+\},?\s*\)/,
);
assert.match(text(desktopMain), /'refinement\.cancelled'/);
assert.match(text(app), /window\.brevia\.on\('refinement\.cancelled'/);
assert.match(text(js), /transcript\.scrollTop = transcript\.scrollHeight/);
assert.match(
  text(js),
  /const\s+isAtLiveBottom\s+=\s+\(\)\s+=>\s+transcript\.scrollHeight\s+-\s+transcript\.clientHeight\s+-\s+transcript\.scrollTop\s+<=\s+32/,
);
assert.doesNotMatch(text(html), /current-caption|id="live-caption/);
assert.doesNotMatch(text(js), /#live-caption|caption-increment/);
assert.match(
  text(html),
  /live-caption-controls[^]*floating-caption-toggle[^]*translation-toggle[^]*live-model-menu/,
  'live controls are captions, translation, then model',
);
assert.match(
  text(app),
  /enabled \? '翻译：开' : '翻译：关'/,
  'live translation toggle uses the current Chinese label',
);
assert.doesNotMatch(text(html), /data-meeting-power-saving/);
assert.match(text(html), /live-status[\s\S]*recording[\s\S]*id="timer"/);
assert.ok(localeContext.window.BreviaLocaleData.catalog.en.labels['字幕：开']);
assert.ok(localeContext.window.BreviaLocaleData.catalog.en.labels['新建工作区']);
assert.ok(localeContext.window.BreviaLocaleData.catalog.en.labels['翻译']);
assert.match(text(js), /function renderFloatingCaptionToggle\(\)/);
assert.doesNotMatch(text(js), /floatingCaptionEnabled/);
const captionModeSource = text(app).match(
  /function nextFloatingCaptionMode\(mode\) \{[\s\S]*?\n\}/,
)?.[0];
assert.ok(captionModeSource);
const captionModeContext = { floatingCaptionMode: null };
runInNewContext(
  `${captionModeSource}\nthis.nextFloatingCaptionMode = nextFloatingCaptionMode;`,
  captionModeContext,
);
assert.equal(captionModeContext.nextFloatingCaptionMode('live'), 'live');
captionModeContext.floatingCaptionMode = 'live';
assert.equal(captionModeContext.nextFloatingCaptionMode('live'), null);
captionModeContext.floatingCaptionMode = 'playback';
assert.equal(captionModeContext.nextFloatingCaptionMode('live'), 'live');
assert.match(
  text(js),
  /'#floating-caption-toggle', '#translation-toggle', '#playback-floating-caption-toggle'/,
);
assert.match(
  text(css),
  /\.live-caption-controls :is\(\.floating-caption-toggle,\.translation-toggle,\.live-model-toggle\)\[data-enabled=true\]\{color:var\(--color-black\)\}/,
);
assert.doesNotMatch(text(html), /id="latest"/);
assert.doesNotMatch(text(css), /html\{zoom:/);
assert.match(text(css), /#live-view\.active/);
assert.match(text(css), /\.workspace:has\(#live-view\.active\)/);
assert.match(text(css), /\.transcript\{[^}]*min-width:0/);
assert.match(
  text(tailwind),
  /\.transcript\s+\{\s+@apply\s+col-span-9\s+flex\s+min-h-0\s+min-w-0;\s+\}/,
);
assert.match(text(tailwind), /\.live-layout\s+\{\s+@apply\s+relative\s+grid\s+min-h-0/);
assert.match(
  text(css),
  /\.transcript-scroll \.segment\{[^}]*padding:10px 0 12px[^}]*display:block/,
);
assert.match(text(css), /\.transcript-scroll \.segment-meta\{[^}]*align-items:baseline/);
assert.doesNotMatch(text(css), /\.transcript-scroll \.segment p\{[^}]*-webkit-line-clamp/);
assert.match(text(tailwind), /\.live-notes,\s+\.live-captions\s+\{\s+position:\s+absolute/);
assert.doesNotMatch(text(html), /data-toggle-live-mode/);
assert.doesNotMatch(text(js), /setLiveLayoutMode/);
assert.doesNotMatch(text(tailwind), /is-caption-mode|live-mode-toggle/);
assert.doesNotMatch(text(js), /live-translation-target|live-toggle|liveInputs/);
assert.match(text(js), /id: payload\.speaker,\s+name: payload\.speaker_name \|\| payload\.speaker/);
for (const [id, name, label] of [
  ['spk-2', 'spk-2', '说话人 2'],
  ['spk-2', 'spk-9', 'spk-9'],
]) {
  const row = componentContext.renderTranscriptSegment({
    live: true,
    showSpeaker: true,
    speaker: { id, name },
    text: '原话',
    segmentId: 'live-label',
  });
  assert.ok(row.includes('>' + label + '</button>'));
}
assert.doesNotMatch(text(js), /data-track="vocals"/);
assert.doesNotMatch(text(js), /data-track="accompaniment"/);
assert.doesNotMatch(text(js), /data-export-detail[\s\S]{0,300}prompt\(/);
assert.doesNotMatch(text(components), /data-detail-tab="tracks"/);
assert.match(detailTabbarContext.renderDetailTabbar(), /data-detail-tab="notes"/);
assert.match(text(components), /data-detail-panel="notes"/);
assert.match(text(components), /class="detail-notes-empty"/);
assert.match(
  text(meetingDetail),
  /uiData\.detail\.refinedTranscript\s+=\s+revision\s+===\s+null\s+\?\s+\[\]/,
);
assert.match(text(app), /finalTranscript\.addEventListener\('click',/);
assert.match(text(app), /\[data-refine-more\]/);
assert.match(text(app), /\[data-detail-tab\]/);
// 点击字幕段的时间戳/说话人区域即可定位播放。
assert.match(text(app), /closest\('\.segment-meta'\)[\s\S]{0,400}playerAudio\.currentTime = start/);
assert.doesNotMatch(
  text(app),
  /finalTranscript\.addEventListener\('dblclick',[\s\S]{0,500}\[data-detail-tab\]/,
);
assert.doesNotMatch(text(components), /双轨录音/);
assert.doesNotMatch(text(components), /data-view-full-summary|查看完整内容/);
assert.match(text(js), /function showSummaryConfigCard/);
assert.match(text(js), /isSummaryAuthenticationError/);
assert.match(text(js), /summary\?\.configuration_required/);
assert.match(text(js), /function showSummaryProgress/);
assert.match(text(js), /summary\.started/);
assert.match(text(js), /pendingModelTasks/);
assert.doesNotMatch(text(js), /将逐字稿发送到所选模型供应商以生成纪要/);
assert.match(text(js), /openModal\('summary-model',/);
assert.match(text(js), /exportHubHtml\(\)/);
assert.match(text(js), /data-export-format=/);
assert.match(text(js), /data-flow-select-choice="export-format-/);
assert.doesNotMatch(text(app), /id: 'wechat'/);
for (const code of ['zh', 'en', 'es', 'ja', 'ko', 'fr', 'de', 'ru']) {
  const copy = localeContext.window.BreviaLocaleData.exportHubCopy[code];
  assert.equal(copy.platform.wechat, undefined, `${code} has no standalone WeChat share action`);
  assert.doesNotMatch(copy.summaryMany, /\{n\}/, `${code} bundle copy is not count-specific`);
}
assert.match(
  text(tailwind),
  /\.share-platform\s+svg\s+\{\s+@apply\s+row-span-2\s+h-5\s+w-5\s+shrink-0/,
);
assert.match(text(components), /data-regenerate-summary/);
assert.match(text(components), /data-copy-summary[^]*interfaceIcon\('copy'\)/);
assert.match(text(app), /data-copy-summary[\s\S]{0,300}share\s*\.copyText/);
assert.match(text(app), /trashCopy\(locale\)\.slogan/);
assert.match(text(components), /data-open-summary-edit[^]*interfaceIcon\('edit'\)/);
assert.match(text(js), /data-regenerate-summary/);
assert.match(
  text(app),
  /data-open-summary-edit[^]*uiData\.detail\.summaryEditing\s+=\s+true;[\s\S]*?renderMeetingDetail\(\)/,
);
assert.doesNotMatch(text(app), /summary-modal-document\) return;/);
assert.match(text(app), /data-export-save/);
assert.doesNotMatch(text(app), /data-export-reveal/);
assert.match(
  text(js),
  /closest\('\[data-generate-summary\], \[data-regenerate-summary\]'\)\)\s*\{\s*event\.preventDefault\(\);\s*promptSettings\.chooseSummary\(currentMeetingDetail\)/,
);
assert.match(
  text(tailwind),
  /\.markdown-content\s+ul\s+ul\s+\{\s+list-style-type:\s+circle;\s+\}[^]*\.markdown-content\s+ul\s+ul\s+ul\s+\{\s+list-style-type:\s+square;\s+\}/,
);
const stoppedListeners = text(app).match(/window\.brevia\.on\('meeting\.stopped'/g) || [];
assert.equal(stoppedListeners.length, 1);
assert.doesNotMatch(text(app), /\bgenerateMeetingSummary\(\)/);
assert.match(
  text(js),
  /if\s+\(summary\?\.cancelled\)\s+\{\s+hideSummaryProgress\(\);\s+return;\s+\}/,
);
// 结束事件共用一条自动纪要路径，桌面/手机结束与列表刷新失败都应覆盖。
const stoppedHandlerSource = text(app).match(
  /window\.brevia\.on\('meeting\.stopped', \(\{ meeting \}\) => \{[\s\S]*?\n  \}\);/,
)?.[0];
assert.ok(stoppedHandlerSource);
const detailGuardSource = ['detailIsEditing', 'canLeaveDetail']
  .map((name) => text(app).match(new RegExp(`function ${name}\\([^]*?\\n\\}`))[0])
  .join('\n');
const finishRecordingSource = [
  detailGuardSource,
  text(app).match(/async function showCompletedMeeting\(meeting\) \{[\s\S]*?\n\}/)[0],
  text(app).match(/function finishCurrentRecording\(meeting\) \{[\s\S]*?\n\}/)[0],
].join('\n');
const completedMeetingContext = {
  currentMeetingDetail: null,
  correctionPanelState: null,
  uiData: { detail: {} },
  activeView: 'live',
  meetingTabs: { isRemoving: () => false, remember() {}, releaseIfClosed() {} },
};
const summaryConfigFunctions = [
  providerSource,
  ...[
    'providerEntry',
    'builtinFallbackModel',
    'requestConfig',
    'summaryRequestConfig',
    'aiNoteConnection',
  ].map((name) => text(app).match(new RegExp(`function ${name}\\([^]*?\\n\\}`))[0]),
].join('\n');
for (const scenario of [
  { provider: 'built-in', model: 'local', installed: true, expected: 1 },
  {
    provider: 'built-in',
    model: 'local',
    installed: true,
    phone: true,
    strategy: 'segmented',
    expected: 1,
  },
  { provider: 'built-in', installed: true, expected: 1 },
  { provider: 'built-in', model: 'local', expected: 0 },
  { provider: 'built-in', model: 'local', installed: true, enabled: false, expected: 0 },
  {
    provider: 'openai',
    model: 'online',
    keyReference: 'saved-key',
    strategy: 'segmented',
    expected: 1,
  },
  { provider: 'openai', model: 'online', expected: 0 },
  { provider: 'built-in', model: 'local', installed: true, cleanupFails: true, expected: 1 },
]) {
  const calls = [];
  const failures = [];
  const meeting = { id: 'ended', tags: scenario.phone ? ['手机录音'] : [] };
  const context = {
    ...completedMeetingContext,
    summaryConfig: {
      enabled: scenario.enabled !== false,
      provider: scenario.provider,
      providers: {
        [scenario.provider]: {
          model: scenario.model,
          keyReference: scenario.keyReference,
          strategy: scenario.strategy,
        },
      },
    },
    modelCatalog: [{ id: 'local', kind: 'llama-chat' }],
    modelPaths: new Set(scenario.installed ? ['local'] : []),
    meetingActive: true,
    floatingCaptionMode: null,
    timer: 0,
    clearInterval() {},
    stopAiNoteForMeeting() {},
    transcriptPolish: { stopLive() {} },
    dismissLiveCaptionUnavailable() {},
    resetAiNoteSuggestions() {},
    breviaClient: {
      state: { meeting },
      capture: {
        stop: async () => {
          if (scenario.cleanupFails) throw new Error('capture cleanup');
        },
      },
    },
    miniMeeting: { hidden: false },
    flushLiveNotes: async () => {},
    applyBackendDetail() {},
    showView() {},
    refreshBackendMeetings: async () => {
      throw new Error('list refresh');
    },
    showToast: (message) => failures.push(message),
    generateMeetingSummary: (id, config) => calls.push({ id, strategy: config.strategy }),
    resumeReadyModelTasks() {},
    console: { error() {} },
    window: {
      brevia: {
        on: (_, handler) => {
          context.stopped = handler;
        },
      },
    },
  };
  runInNewContext(
    `let recordingFinishPending = Promise.resolve();\n${summaryConfigFunctions}\n${finishRecordingSource}\n${stoppedHandlerSource}`,
    context,
  );
  await context.stopped({ meeting });
  await context.stopped({ meeting });
  assert.equal(calls.length, scenario.expected, JSON.stringify(scenario));
  assert.ok(
    calls.every(
      ({ id, strategy }) => id === meeting.id && strategy === (scenario.strategy || 'whole'),
    ),
  );
  assert.equal(context.meetingActive, false);
  assert.equal(context.breviaClient.state.meeting, null);
  assert.deepEqual(failures, ['list refresh']);
}
// 手动生成只消费当前纪要的有效连接，不能改写会后的自动生成偏好。
{
  const calls = [];
  const config = {
    enabled: false,
    provider: 'openai',
    providers: { openai: { model: 'saved-model', keyReference: 'saved-key' } },
  };
  const context = {
    summaryConfig: config,
    aiAssistConfig: config,
    meetingActive: false,
    summaryGeneratingMeetingId: null,
    summaryGeneration: 0,
    pendingModelTasks: new Map(),
    locale: 'zh',
    showSummaryProgress() {},
    hideSummaryProgress() {},
    resumeReadyModelTasks() {},
    window: {
      brevia: {
        summary: {
          generate: async (payload) => {
            calls.push(payload);
            return { cancelled: true };
          },
        },
      },
    },
  };
  const generate = text(app).match(/async function generateMeetingSummary\([^]*?\n\}/)[0];
  runInNewContext(summaryConfigFunctions + '\n' + generate, context);
  await context.generateMeetingSummary('confirmed');
  assert.equal(calls[0].meeting_id, 'confirmed');
  assert.equal(calls[0].model, 'saved-model');
  assert.equal(calls[0].key_reference, 'saved-key');
  assert.equal(calls[0].strategy, 'whole');
  assert.equal(context.summaryRequestConfig({ automatic: true }), null);
  Object.assign(context, {
    activeView: 'detail',
    currentMeetingDetail: { id: 'confirmed' },
    syncSummaryFeedback() {},
    t: (value) => value,
  });
  context.window.brevia.summary.generate = async (payload) => {
    calls.push(payload);
    return payload.skip_background
      ? { cancelled: true }
      : {
          context_exceeded: true,
          context_size: 8192,
          required_tokens: 9200,
          can_skip_background: true,
        };
  };
  const selection = { summary_template: 'weekly' };
  config.providers.openai.strategy = 'segmented';
  assert.equal(context.requestConfig(config).strategy, undefined);
  assert.equal(context.aiNoteConnection().strategy, undefined);
  assert.equal(context.aiNoteConnection().key_reference, 'saved-key');
  await context.generateMeetingSummary('confirmed', undefined, 'de', selection);
  assert.equal(calls.at(-1).strategy, 'segmented');
  assert.match(context.summaryFeedback.detail, /9200.*8192/);
  await context.summaryFeedback.retry();
  assert.equal(calls.at(-1).template, 'weekly');
  assert.equal(calls.at(-1).language, 'de');
  assert.equal(calls.at(-1).strategy, 'segmented');
  assert.equal(calls.at(-1).skip_background, true);
  assert.equal(selection.skip_background, undefined);
  await context.generateMeetingSummary('confirmed');
  context.window.brevia.summary.generate = async (payload) => {
    calls.push(payload);
    return { context_exceeded: true, can_skip_background: true };
  };
  await context.generateMeetingSummary('confirmed');
  assert.equal(context.summaryFeedback.detail, '', '服务未返回容量时不显示虚构的预算');
  const staleRetry = context.summaryFeedback.retry;
  const pending = context.generateMeetingSummary('confirmed');
  const previousCount = calls.length;
  context.summaryConfig = { ...config, provider: 'built-in' };
  await pending;
  assert.equal(context.summaryFeedback, null, '更换服务后忽略旧请求的预算提示');
  await staleRetry();
  assert.equal(calls.length, previousCount, '旧重试不能向已停用的服务发送会议');
  const cancelled = Promise.withResolvers();
  context.window.brevia.summary.generate = () => cancelled.promise;
  context.hideSummaryProgress = () => assert.fail('迟到的取消回执不能关闭下一轮生成');
  const late = context.generateMeetingSummary('confirmed', { provider: 'openai', model: 'test' });
  context.summaryGeneration++;
  cancelled.resolve({ cancelled: true });
  await late;
}
// 切换配置完成之前不能让另一控件把旧模型写回去。
{
  const toggle = { checked: true, disabled: false };
  const writes = [];
  const context = {
    summaryConfig: {
      enabled: true,
      provider: 'openai',
      providers: { openai: { model: 'X' } },
      profiles: [
        { name: 'other', provider: 'openai', entry: { model: 'Y' } },
        { name: 'favorite', provider: 'openai', entry: { model: 'Y', strategy: 'segmented' } },
      ],
    },
    activeModal: 'summary-model',
    pendingModelSaves: new Set(),
    summaryConfigDraft: { provider: 'openai', providers: { openai: { model: 'X' } } },
    summaryConfigRevision: 0,
    structuredClone,
    settingsModal: { querySelector: () => toggle },
    summaryFeedback: { retry() {} },
    syncSummaryFeedback() {},
    renderModal() {},
    showToast() {},
    persistSummaryConfig: async (_, value = context.summaryConfig) => {
      writes.push([value.providers.openai.model, value.enabled]);
    },
  };
  runInNewContext(
    text(app).slice(
      text(app).indexOf('function setModelSaving('),
      text(app).indexOf('let concealServiceKey;'),
    ),
    context,
  );
  const switching = context.switchServiceProfile(1);
  assert.equal(toggle.disabled, true);
  toggle.checked = false;
  await context.setSummaryEnabled(toggle);
  await switching;
  assert.equal(context.summaryFeedback, null);
  assert.equal(toggle.disabled, false);
  assert.equal(toggle.checked, true);
  toggle.checked = false;
  await context.setSummaryEnabled(toggle);
  assert.deepEqual(writes, [
    ['Y', true],
    ['Y', false],
  ]);
  assert.equal(context.summaryConfig.providers.openai.model, 'Y');
  assert.equal(context.summaryConfig.profiles[0].name, 'favorite');
  assert.equal(context.summaryConfig.providers.openai.strategy, 'segmented');
  assert.equal(context.summaryConfigDraft.providers.openai.strategy, 'segmented');
  assert.equal(context.summaryConfig.enabled, false);
  await context.switchServiceProfile(1);
  assert.equal(context.summaryConfig.providers.openai.strategy, undefined);
  assert.equal(context.summaryConfig.profiles[1].entry.strategy, 'segmented');
  for (const notes of [false, true]) {
    const kind = notes ? 'ai-assist' : 'summary-model';
    const key = notes ? 'aiAssistConfig' : 'summaryConfig';
    const first = { model: 'X', keyReference: 'secret-x' };
    const second = { model: 'Y', keyReference: 'secret-y' };
    context[key] = {
      provider: 'openai',
      providers: { openai: first },
      profiles: [
        { name: 'X', provider: 'openai', entry: first },
        { name: 'Y', provider: 'openai', entry: second },
      ],
    };
    context[key + 'Draft'] = structuredClone(context[key]);
    context.activeModal = kind;
    context.aiAssistConfigRevision = 0;
    context.persistAiAssistConfig = async () => {};
    context.syncActiveAiService = () => {};
    const switchTab = context.switchServiceProfile(1);
    context.activeModal = notes ? 'summary-model' : 'ai-assist';
    await switchTab;
    assert.deepEqual(context[key + 'Draft'].providers.openai, second);
    assert.notEqual(context[key + 'Draft'].providers.openai, second);
  }
}
assert.doesNotMatch(text(app), /live-more-toggle|live-more-panel/);

for (const code of ['zh', 'en', 'es', 'ja', 'ko', 'fr', 'de', 'ru']) {
  for (const key of ['开启悬浮字幕', '关闭悬浮字幕', '翻译：开', '翻译：关', '识别模型'])
    assert.ok(localeContext.window.BreviaLocaleData.catalog[code].labels[key], `${code}: ${key}`);
}
// 只有移动菜单锚点的祖先滚动才关闭菜单，字幕更新和菜单自身滚动保持打开。
const floatingScrollSource = text(app)
  .slice(text(app).indexOf('function fitFlowSelectOptions'))
  .match(/document\.addEventListener\(\n  'scroll',[\s\S]*?\n\);/)?.[0];
assert.ok(floatingScrollSource);
let onFloatingScroll;
let expanded = 'true';
const select = {
  querySelector: () => ({
    setAttribute: (_, value) => {
      expanded = value;
    },
  }),
};
const popup = { hidden: false, closest: () => select };
const scrollContext = {
  document: {
    addEventListener: (_, handler) => {
      onFloatingScroll = handler;
    },
    querySelectorAll: () => [popup],
  },
};
runInNewContext(floatingScrollSource, scrollContext);
for (const containsAnchor of [false, false, true]) {
  onFloatingScroll({ target: { contains: (owner) => containsAnchor && owner === select } });
  assert.equal(popup.hidden, containsAnchor);
  assert.equal(expanded, containsAnchor ? 'false' : 'true');
}
const fitSource = text(app).match(/function fitFlowSelectOptions\([^]*?\n\}/)?.[0];
const fitted = {
  hidden: false,
  style: {},
  classList: { add() {} },
  querySelectorAll: () => [],
  offsetWidth: 320,
  offsetHeight: 360,
};
const fitContext = {
  innerWidth: 880,
  innerHeight: 800,
  BreviaMotion: {
    enter(element, kind) {
      assert.equal(element, fitted);
      assert.equal(kind, 'menu');
    },
  },
};
runInNewContext(`${fitSource}\nthis.fit = fitFlowSelectOptions`, fitContext);
fitContext.fit(
  fitted,
  {
    closest: (selector) => (selector === '.flow-select' ? { querySelector: () => null } : null),
    getBoundingClientRect: () => ({ left: 500, top: 700, bottom: 744, width: 44 }),
  },
  320,
  360,
);
assert.equal(fitted.style.width, '320px');
assert.equal(fitted.style.maxHeight, '360px');
assert.equal(fitted.style.top, '336px');

assert.match(
  text(js),
  /function\s+availableUpdateActionLabel\(\)\s+\{\s+return\s+updateVersion\s+\?\s+updateCopy\(\)\.update\.replace\('0\.2\.0',\s+updateVersion\)\s+:\s+updateCopy\(\)\.update;\s+\}/,
);
assert.match(text(js), /content: 'notes'/);
// 统一「导出与分享」面板:内容勾选 + 每项格式 + 导出文件 + 分享到。
assert.match(text(js), /function exportHubHtml/);
assert.match(text(js), /audio: 'wav'/, 'recording exports use the saved WAV format');
assert.match(
  text(js),
  /content\s+===\s+'audio'\s+\?\s+'<span\s+class="export-format-fixed">WAV<\/span>'/,
  'recordings do not show a format picker',
);
assert.doesNotMatch(text(js), /audio: \['m4a', 'wav', 'flac'\]/);
assert.match(text(js), /function updateExportBuilderState/);
assert.match(text(js), /function runExportBundle/);
assert.match(text(js), /data-export-item/);
assert.match(text(js), /data-share-target/);
assert.match(text(js), /share\.copyText/);
assert.match(text(js), /share\.openExternal/);
assert.match(text(js), /meeting\.exportBundle/);
assert.match(text(js), /filename_prefix: `\[\$\{exportContentLabel\[content\]\(\)\}\]`/);
assert.match(text(js), /t\('会议录音'\)/);
// 社交分享和邮件只携带摘要，超长内容经文件或剪贴板分享。
assert.match(text(js), /function makeExcerpt/);
assert.match(text(js), /function markdownToPlainText/);
{
  const helpers = app.slice(
    app.indexOf('function buildMailto('),
    app.indexOf('// 把当前勾选的内容项'),
  );
  const excerpt = runInNewContext(`${helpers}; makeExcerpt('aaaaaaaa😀xyz', 10)`);
  assert.equal(excerpt, 'aaaaaaaa…', 'sharing never splits an emoji');
  const mailto = runInNewContext(`${helpers}; buildMailto('标题', '会😀'.repeat(1800))`);
  const encodedBody = mailto.split('&body=')[1];
  assert.ok(encodedBody.length <= 1600, 'mailto body stays within the URL encoding budget');
  assert.match(decodeURIComponent(encodedBody), /^(会😀)+(会)?…$/);
}
assert.match(text(js), /share\.openExternal\(\{ url: buildMailto\(subject, text\) \}\)/);
// 文本渠道可跨平台;系统分享面板仅在 darwin 上出现,文件经 meeting.export-bundle(mode: system) 走原生面板。
assert.match(text(js), /window\.brevia\?\.platform === 'darwin'/);
assert.match(text(js), /runExportBundle\('system'/);
assert.match(text(preload), /exportBundle: invoke\('meeting\.export-bundle'\)/);
assert.match(text(preload), /platform: process\.platform/);
assert.match(text(desktopMain), /new ShareMenu\(sharingItem\)\.popup/);
assert.match(text(desktopMain), /System share is only available on macOS/);
assert.match(text(desktopMain), /handleIpc\('meeting\.export-bundle'/);
assert.match(text(desktopMain), /filename_prefix: z\.string\(\)\.max\(60\)\.optional\(\)/);
// 详情页「转发」改为打开分享面板,不再直接打包。
assert.doesNotMatch(text(js), /data-share-detail'\)\.addEventListener\('click', async/);
// preload 暴露 share API;主进程只放行 https 与 mailto。
assert.match(text(preload), /copyText: invoke\('share\.copy-text'\)/);
assert.match(text(preload), /openExternal: invoke\('share\.open-external'\)/);
assert.match(text(preload), /file: invoke\('share\.file'\)/);
assert.match(text(desktopMain), /\^\(https:\\\/\\\/\|mailto:\)/);
assert.match(text(js), /speakerProfile\.samples/);
assert.match(text(js), /speakerProfile\.deleteSample/);
// 缺失模型一律抛结构化异常：主进程据此触发下载，而不是正则解析文案。
assert.match(text(desktopMain), /meeting\.bundle/);
assert.match(text(desktopMain), /error\.code === 'ENOENT'/);
assert.match(text(desktopMain), /configuration_required: true/);
assert.match(text(desktopMain), /summary\.config\.save/);
assert.ok(localeContext.window.BreviaLocaleData.catalog.zh.labels['error.summary.no_transcript']);
assert.ok(localeContext.window.BreviaLocaleData.catalog.en.labels['error.summary.no_transcript']);
assert.doesNotMatch(text(js), /const modelSizes/);
assert.match(text(js), /const modelSize = \(modelId\) => modelCatalog\.find/);

// ─── 模型选择：真跑逻辑，而不是断言源码里有这个函数 ──────────────────────────────
//
// 下面这组断言替代了原先"源码里存在 function xxx"的写法。那种写法有两个确定的坏处：
// 改个函数名就变红（而行为没变），以及真正会出错的边界一条也测不到。所有边界都用**合成
// 清单**构造——这正是不把逻辑从 app.js 抽出来的代价：拿不到 modelCatalog 就无法构造。
const syntheticCatalog = [
  {
    id: 'shadow-retired',
    name: 'Retired',
    kind: 'qwen3',
    stages: ['refined'],
    refined_priority: 0,
    languages: ['zh'],
    default_for_languages: ['zh'],
    retired: true,
  },
  {
    id: 'zh-fast',
    name: 'ZhFast',
    kind: 'funasr-nano',
    stages: ['refined'],
    refined_priority: 1,
    languages: ['zh', 'en', 'yue'],
    default_for_languages: ['zh'],
    size_bytes: 1024,
  },
  {
    id: 'multi',
    name: 'Multi',
    kind: 'qwen3',
    stages: ['refined'],
    refined_priority: 2,
    languages: ['ja', 'ko', 'zh', 'en'],
    default_for_languages: ['ja'],
    size_bytes: 2048,
  },
  {
    id: 'western',
    name: 'Western',
    kind: 'nemo-transducer',
    stages: ['refined'],
    refined_priority: 3,
    languages: ['en', 'de', 'fr'],
    default_for_languages: ['en', 'auto'],
    size_bytes: 4096,
  },
  { id: 'vad', name: 'Vad', kind: 'vad', stages: ['vad'], languages: ['all'] },
];

// kind 决定 auto：只有按整段音频判语种的类型能承担混说。
assert.equal(MS.modelSupportsLanguage({ kind: 'qwen3', languages: ['ja'] }, 'auto'), true);
assert.equal(
  MS.modelSupportsLanguage({ kind: 'nemo-transducer', languages: ['en'] }, 'auto'),
  true,
);
const englishOnlyParakeet = { kind: 'nemo-transducer', languages: ['en'], auto_language: false };
assert.equal(MS.modelSupportsLanguage(englishOnlyParakeet, 'en'), true);
assert.equal(MS.modelSupportsLanguage(englishOnlyParakeet, 'auto'), false);
assert.equal(
  MS.modelSupportsLanguage({ kind: 'funasr-nano', languages: ['zh'] }, 'auto'),
  false,
  '逐语言微调的模型不得承担混说',
);
// 「multilingual」不是通配符：不含中文的模型不得被判成支持中文。
assert.equal(
  MS.modelSupportsLanguage({ kind: 'nemo-transducer', languages: ['multilingual'] }, 'zh'),
  false,
);
assert.equal(MS.modelSupportsLanguage({ kind: 'x', languages: ['zh'] }, 'zh'), true);
assert.equal(MS.modelSupportsLanguage({ kind: 'x', languages: ['all'] }, 'de'), true);
assert.equal(MS.modelSupportsLanguage({ kind: 'x', languages: [] }, 'de'), false);
assert.equal(MS.modelSupportsLanguage(undefined, 'zh'), false, '未知模型不得判成支持');

// 候选模型：排除退役、排除非整句识别、按 refined_priority 排序。
assert.deepEqual(
  MS.selectableRefinedModels(syntheticCatalog).map((model) => model.id),
  ['zh-fast', 'multi', 'western'],
);
assert.deepEqual(MS.selectableRefinedModels(undefined), []);
assert.deepEqual(
  MS.selectableRefinedModels(syntheticCatalog).map((model) => model.id),
  MS.selectableRefinedModels(syntheticCatalog).map((model) => model.id),
  '排序必须是稳定的',
);

// 语言支持的落地效果：混说时逐语言模型被排除。
assert.deepEqual(
  MS.refinedModelsForLanguage(syntheticCatalog, 'auto').map((model) => model.id),
  ['multi', 'western'],
);
assert.deepEqual(
  MS.refinedModelsForLanguage(syntheticCatalog, 'zh').map((model) => model.id),
  ['zh-fast', 'multi'],
);
assert.deepEqual(
  MS.refinedModelsForLanguage(syntheticCatalog, 'de').map((model) => model.id),
  ['western'],
);
assert.deepEqual(MS.refinedModelsForLanguage(syntheticCatalog, 'ar'), [], '无人支持的语言返回空');

// 声明的默认优先于顺序；没有声明时回落到第一个支持的模型。
assert.equal(MS.declaredDefaultModelId(syntheticCatalog, 'zh'), 'zh-fast');
assert.equal(MS.declaredDefaultModelId(syntheticCatalog, 'en'), 'western');
assert.equal(MS.declaredDefaultModelId(syntheticCatalog, 'auto'), 'western');
assert.equal(
  MS.declaredDefaultModelId(syntheticCatalog, 'ko'),
  'multi',
  '未声明的语言回落到首个支持者',
);

// 最终选择：① 用户偏好 ② 声明默认 ③ 已安装回退。
assert.equal(
  MS.defaultRefinedModelId({
    catalog: syntheticCatalog,
    language: 'zh',
    installed: new Set(['zh-fast']),
  }),
  'zh-fast',
);
assert.equal(
  MS.defaultRefinedModelId({
    catalog: syntheticCatalog,
    language: 'en',
    installed: new Set(['zh-fast']),
  }),
  'zh-fast',
  '声明的默认没装时必须回落到已安装的同语言模型，而不是要求再下一个',
);
assert.equal(
  MS.defaultRefinedModelId({ catalog: syntheticCatalog, language: 'en', installed: new Set() }),
  'western',
  '一个都没装时仍返回声明的默认',
);
assert.equal(
  MS.defaultRefinedModelId({
    catalog: syntheticCatalog,
    language: 'zh',
    installed: new Set(['multi']),
    preferredId: 'multi',
  }),
  'multi',
  '用户显式偏好优先',
);
assert.equal(
  MS.defaultRefinedModelId({
    catalog: syntheticCatalog,
    language: 'zh',
    installed: new Set(['multi']),
    preferredId: 'western',
  }),
  'multi',
  '偏好若不支持该语言则被忽略（western 不含 zh）',
);
assert.equal(
  MS.defaultRefinedModelId({
    catalog: [],
    language: 'zh',
    installed: new Set(),
    fallbackId: 'last-resort',
  }),
  'last-resort',
  '清单为空时由调用方的兜底常量接手',
);
assert.equal(
  MS.defaultRefinedModelId({
    catalog: syntheticCatalog,
    language: 'zh',
    installed: new Set(['multi']),
    preferredId: 'zh-fast',
  }),
  'zh-fast',
  '偏好模型尚未安装时也必须压过已安装回退，否则等于静默丢弃用户的选择',
);
assert.equal(
  MS.defaultRefinedModelId({
    catalog: syntheticCatalog,
    language: 'zh',
    installed: new Set(['multi']),
    preferredId: 'shadow-retired',
  }),
  'multi',
  '已退役模型不接受的偏好必须回落到清单默认/已安装模型',
);

const platformPreferenceCatalog = [
  {
    id: 'funasr-nano-mlx',
    stages: ['refined'],
    kind: 'funasr-nano',
    languages: ['zh'],
    default_for_languages: ['zh'],
  },
  { id: 'qwen3-asr-0.6b-mlx', stages: ['refined'], kind: 'qwen3', languages: ['zh'] },
];
assert.equal(
  MS.defaultRefinedModelId({
    catalog: platformPreferenceCatalog,
    language: 'zh',
    installed: new Set(['funasr-nano-mlx']),
    preferredId: 'qwen3-asr-0.6b-int8',
  }),
  'qwen3-asr-0.6b-mlx',
  '偏好从另一平台迁移后仍保留家族，即便需要下载',
);
assert.equal(
  MS.compatibleRefinedModelId(platformPreferenceCatalog, 'qwen3-asr-1.7b-int8', 'zh'),
  null,
  '不同容量不能当作同一模型迁移',
);
assert.equal(
  MS.compatibleRefinedModelId(platformPreferenceCatalog, 'funasr-nano-int8', 'auto'),
  null,
  '不支持混说的家族不能用于auto会议',
);

// 下拉选项：未安装的带体积，推荐角标只给声明的默认。
const options = MS.refinedModelOptions({
  catalog: syntheticCatalog,
  language: 'zh',
  installed: new Set(['zh-fast', 'multi']),
  downloadWord: 'Download',
  recommendedWord: 'Recommended',
  formatSize: (bytes) => `${bytes}B`,
});
assert.deepEqual(options, [
  ['zh-fast', 'ZhFast', 'Recommended'],
  ['multi', 'Multi', ''],
]);
assert.deepEqual(
  MS.refinedModelOptions({
    catalog: syntheticCatalog,
    language: 'en',
    installed: new Set(),
    downloadWord: 'Download',
    recommendedWord: 'Rec',
    formatSize: (bytes) => `${bytes}B`,
  }),
  [
    ['zh-fast', 'ZhFast · Download 1024B', ''],
    ['multi', 'Multi · Download 2048B', ''],
    ['western', 'Western · Download 4096B', 'Rec'],
  ],
);

// 模型库可见性：退役模型不出现在列表里（清单保留它只为解析历史 id）。
assert.deepEqual(
  MS.visibleModels(syntheticCatalog).map((model) => model.id),
  ['zh-fast', 'multi', 'western', 'vad'],
);
assert.deepEqual(MS.visibleModels(undefined), []);
// 默认模型随界面语言置顶，其他识别模型按优先级排列，且不改写原清单。
const reversedCatalog = [...syntheticCatalog].reverse();
for (const [language, expected] of [
  ['zh', ['zh-fast', 'multi', 'western', 'vad']],
  ['ja', ['multi', 'zh-fast', 'western', 'vad']],
  ['en', ['western', 'zh-fast', 'multi', 'vad']],
]) {
  assert.deepEqual(
    MS.visibleModels(reversedCatalog, language).map((model) => model.id),
    expected,
  );
}
assert.equal(reversedCatalog[0].id, 'vad', '显示排序不得改写原清单');
const macModels = modelManifest.filter(
  (model) => !model.platforms || model.platforms.includes('darwin'),
);
const onboardingModelContext = {};
runInNewContext(
  text(app).match(/function onboardingAsrModels\(\) \{[\s\S]*?\n\}/)[0],
  onboardingModelContext,
);
for (const platform of ['darwin', 'windows', 'linux']) {
  const models = modelManifest.filter(
    (model) => !model.platforms || model.platforms.includes(platform),
  );
  const active = MS.selectableRefinedModels(models);
  onboardingModelContext.refinedModels = () => [...active, { id: 'bundled-asr', bundled: true }];
  const choices = Array.from(onboardingModelContext.onboardingAsrModels(), (model) => model.id);
  assert.deepEqual(
    choices,
    active.map((model) => model.id),
    platform,
  );
  for (const language of asrCopyData.LOCALES)
    for (const id of choices)
      assert.ok(asrCopyData.model[language][id]?.tagline, `${language}: ${id}`);
}
assert.deepEqual(
  MS.visibleModels(macModels, 'zh')
    .filter((model) => model.stages.includes('refined'))
    .map((model) => model.id),
  [
    'funasr-nano-mlx',
    'qwen3-asr-0.6b-mlx',
    'parakeet-tdt-0.6b-v3-mlx',
    'qwen3-asr-1.7b-mlx',
    'whisper-large-v3-turbo-mlx',
    'nemotron-unified-0.6b-mlx',
  ],
);

// 分组映射必须显式：按前缀匹配会把 speaker-segmentation 同时归进声纹组。
const STAGE_GROUPS = {
  refined: 'refined',
  vad: 'vad',
  diarization: 'diarization',
  'speaker-segmentation': 'diarization',
  'speaker-embedding': 'voiceprint',
};
assert.equal(
  MS.modelLibraryGroup({ stages: ['speaker-segmentation'] }, STAGE_GROUPS),
  'diarization',
);
assert.equal(MS.modelLibraryGroup({ stages: ['speaker-embedding'] }, STAGE_GROUPS), 'voiceprint');
assert.equal(MS.modelLibraryGroup({ stages: ['refined'] }, STAGE_GROUPS), 'refined');
assert.equal(MS.modelLibraryGroup({ stages: ['unknown-stage'] }, STAGE_GROUPS), undefined);
assert.equal(MS.modelLibraryGroup({}, STAGE_GROUPS), undefined);

// 即使清单包含占用和内存字段，摘要也只显示下载大小。
assert.equal(
  MS.modelSizeSummary(
    { size_bytes: 100, disk_size_bytes: 200, memory_floor_bytes: 300 },
    { download: 'D', disk: 'K', memory: 'M' },
    (bytes) => `${bytes}B`,
  ),
  'D 100B',
);
assert.equal(
  MS.modelSizeSummary(
    { size_bytes: 100 },
    { download: 'D', disk: 'K', memory: 'M' },
    (bytes) => `${bytes}B`,
  ),
  'D 100B',
);

// 前端与后端必须用同一套语言判断与同一份清单字段：这两个常量不能各自漂移。
assert.deepEqual([...MS.MULTILINGUAL_MODEL_KINDS].sort(), ['nemo-transducer', 'qwen3', 'whisper']);
assert.equal(MS.LOCALES.length, 8);

// ─── 模型清单的唯一事实来源（机制级不变量） ─────────────────────────────────────
//
// 这一条守的是本项目反复踩的那个坑：`models.json` 是唯一事实来源，但历史上同时存在
// 五份平行副本（modelIds / refinedModelIds / modelRatings / modalCopy[*].models.items /
// timestampAlignedRefinedModels）。漏同步一份不会报错，只会在用户那边表现为
// 「招牌功能在部分语言下悄悄失效」或「退役模型被重新下载」。
//
// 判据是机械的：任何**生产源码**里出现「同一处同时提到 ≥2 个清单模型 id」，
// 就是一份平行清单的候选（白名单见下）。清单本身、以及显式的时间戳对齐集合是有意为之，
// 因此单独列出；bench/diagnose 脚本是分析工具，不属于产品代码。
const MODEL_ID_SOURCES = [
  'app.js',
  'app-meeting-detail.js',
  'ui-components.js',
  'ui-data.js',
  'i18n-data.js',
  'asr-copy.js',
  'backend-client.js',
  'workspaces.js',
  'onboarding.js',
  'floating-caption.js',
];
const manifestIds = new Set(modelManifest.map(({ id }) => id));
const parallelListOffenders = [];
for (const name of MODEL_ID_SOURCES) {
  const source = await readFile(name, 'utf8');
  for (const line of source.split('\n')) {
    const hits = [...manifestIds].filter(
      (id) => line.includes(`'${id}'`) || line.includes(`"${id}"`),
    );
    // 同一个翻译表内的别名赋值不是第二份模型清单。
    const translationAlias =
      name === 'i18n-data.js' &&
      /^\s*model\[locale\]\[['"][^'"]+['"]\]\s*=\s*model\[locale\]\[['"][^'"]+['"]\];\s*$/.test(
        line,
      );
    if (hits.length >= 2 && !translationAlias)
      parallelListOffenders.push(`${name}: ${line.trim().slice(0, 120)}`);
  }
}
assert.deepEqual(
  parallelListOffenders,
  [],
  `生产源码里不应再出现并排的多个模型 id（那是平行清单的候选）：\n${parallelListOffenders.join('\n')}`,
);
// 前端不再持有任何硬编码的模型 id 列表：模型库、识别模型下拉、首启选型都从清单生成，
// 排序读 refined_priority。留着副本就一定会漂移（这就是本项目反复踩过的那个坑）。
assert.doesNotMatch(
  text(js),
  /const modelIds = \[/,
  'the hardcoded model-id array must stay deleted',
);
assert.doesNotMatch(
  text(js),
  /const refinedModelIds = \[/,
  'the hardcoded refined-model array must stay deleted',
);
assert.match(text(ms), /refined_priority/, '候选顺序必须来自清单字段');
assert.doesNotMatch(text(js), /\.refined_priority/, 'app.js 不得自己读排序字段（交给模块）');
// 模型库完全由 models.json 生成，因此不变量直接钉在清单上：每个模型有 name / speed /
// quality，且它们的 speed/quality 落在 1..3 的刻度内。以前这里核对的是 i18n 里那份
// 按下标对齐的显示表；那张表已删除，靠「第 i 个 id 对应第 i 个名字」的一致性不再需要，
// 因为显示名直接取自清单的 name。
for (const model of modelManifest) {
  assert.ok(model.name, `${model.id} needs a display name in the manifest`);
  for (const axis of ['speed', 'quality']) {
    assert.ok(
      Number.isInteger(model[axis]) && model[axis] >= 1 && model[axis] <= 3,
      `${model.id} needs ${axis} on a 1..3 scale, got ${model[axis]}`,
    );
  }
}
// 前端展示顺序与后端回退顺序共用清单里的 refined_priority：缺字段或重号会让两端对同一个
// 语言选出不同的回退模型，而「语言 → 默认模型」本该只有一处定义。
for (const platform of ['darwin', 'windows', 'linux']) {
  const available = selectableRefined.filter(
    (model) => !model.platforms || model.platforms.includes(platform),
  );
  const priorities = available.map(({ refined_priority: priority }) => priority);
  assert.ok(
    priorities.every(Number.isInteger),
    'every selectable refined model needs refined_priority',
  );
  assert.equal(
    new Set(priorities).size,
    priorities.length,
    `${platform}: priorities must be unique`,
  );
  const languages = available.flatMap((model) => model.default_for_languages || []);
  assert.equal(
    new Set(languages).size,
    languages.length,
    `${platform}: language defaults must be unique`,
  );
  assert.equal(
    MS.declaredDefaultModelId(available, 'zh'),
    platform !== 'windows' ? 'funasr-nano-mlx' : 'funasr-nano-int8',
  );
  assert.equal(
    MS.declaredDefaultModelId(available, 'en'),
    platform !== 'windows' ? 'parakeet-tdt-0.6b-v3-mlx' : 'parakeet-tdt-0.6b-v3-int8',
  );
}
assert.match(
  text(app),
  /refined_priority/,
  'app.js must derive the candidate order from the manifest',
);
// 时间戳对齐集合必须与清单保持同步：漏登记新模型会让精修稿被当成「无时间戳全文」渲染，
// 顺带关掉逐句编辑（见 ui-components.js 的 refinedMode 分支）。
// 用**行为**断言，而不是解析集合源码：清单里每个可选用的整句识别模型都必须被判为
// 支持时间戳，退役的必须被判为不支持。这样既守住了不变量，也不依赖集合的写法。
for (const { id } of selectableRefined) {
  assert.equal(
    utilsContext.refinedModelSupportsTimestamps(id),
    true,
    `${id} 是可选整句识别模型，必须被判为支持时间戳对齐`,
  );
}
for (const { id } of modelManifest.filter((m) => m.retired)) {
  assert.equal(
    utilsContext.refinedModelSupportsTimestamps(id),
    false,
    `已退役的 ${id} 不应再被判为支持时间戳对齐`,
  );
}
assert.doesNotMatch(text(js), /reference_text|embeddingModel|embedding_model_id/);
assert.match(text(js), /data-delete-model/);
const motionCss = await readFile('motion.css', 'utf8');
const motionJs = await readFile('motion.js', 'utf8');
assert.match(motionCss, /::-webkit-scrollbar\s*\{[^}]*width: 8px/);
assert.match(motionCss, /@property --scroll-thumb\s*\{[^}]*inherits: false/);
assert.match(motionCss, /\[data-scrolling\]\s*\{\s*--scroll-thumb:/);
assert.match(motionCss, /::-webkit-scrollbar-thumb\s*\{[^}]*--scroll-thumb: inherit/);
assert.match(motionCss, /@supports not selector\(::-webkit-scrollbar\)/);
assert.match(motionCss, /scrollbar-color: var\(--scroll-thumb, transparent\) transparent/);
assert.doesNotMatch(text(css), /scrollbar-color:#666 transparent/);
assert.match(
  text(css),
  /html\[data-theme=dark\] \.brand img,html\[data-theme=dark\] \.about-brand-mark img,html\[data-theme=dark\] \.onboarding-brand\{filter:invert\(\)/,
);
assert.match(
  text(tailwind),
  /html\[\s*data-theme="dark",?\s*\]\s+label,\s+html\[\s*data-theme="dark",?\s*\]\s+legend\s+\{\s+color:\s+#b0b0b0/,
);
// ─── 语义令牌的对比度 ────────────────────────────────────────────────────────
//
// T2.2 的暗色门禁只检查"这个类有没有暗色规则"，**不检查结果颜色对不对**——这正是
// 链接蓝 #0066ff 在暗色面板上只有约 2.4:1 却一直没被发现的原因（它在暗色区出现过，
// 只是出现的方式是"从不被覆盖"）。语义令牌把取值集中到一处后，就可以直接算对比度：
// 这是「颜色可读」这件事唯一可自动化的判据。
//
// 阈值：四个角色色在两种主题的页面和导航/面板底色上
// 都必须 ≥ 4.5:1（WCAG AA 正文）。项目原有的次要灰 #767676 是 3.50/4.15，属于既有选择
// （用于 11px 以下的小标签），这里按 ≥ 3.0 守住"不再变差"，并在注释里注明它未达 AA。
const relativeLuminance = (value) => {
  const hex = value.replace('#', '');
  const full = hex.length === 3 ? [...hex].map((char) => char + char).join('') : hex;
  const channels = [0, 2, 4]
    .map((index) => parseInt(full.slice(index, index + 2), 16) / 255)
    .map((channel) => (channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4));
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
};
const contrastRatio = (first, second) => {
  const [lighter, darker] = [relativeLuminance(first), relativeLuminance(second)].sort(
    (a, b) => b - a,
  );
  return (lighter + 0.05) / (darker + 0.05);
};
// 对比度和令牌配对共用同一份浅色、暗色块，避免两套定位规则漂移。
const themeBlock = text(tailwind).slice(
  text(tailwind).indexOf('@theme'),
  text(tailwind).indexOf('@layer base'),
);
const tokenDarkBody = [
  ...text(tailwind).matchAll(/html\[data-theme="dark"\]\s*\{([^{}]*)\}/g),
].find((match) => match[1].includes('--color-link'))?.[1];
assert.ok(tokenDarkBody, '未找到暗色令牌块（应含 --color-link）');
const [lightTokens, darkTokens] = [themeBlock, tokenDarkBody].map((block) =>
  Object.fromEntries(
    [...block.matchAll(/--(color-[\w-]+):\s*(#[0-9a-fA-F]{3,6})/g)].map((match) => [
      match[1],
      match[2],
    ]),
  ),
);
for (const role of [
  'color-link',
  'color-danger',
  'color-warning',
  'color-success',
  'color-success-border',
]) {
  assert.ok(lightTokens[role], `@theme 里缺少令牌 --${role}`);
  assert.ok(darkTokens[role], `暗色令牌块里缺少 --${role}`);
  assert.notEqual(
    lightTokens[role],
    darkTokens[role],
    `--${role} 在两种主题下必须有不同取值，否则就是漏了暗色`,
  );
}
const CONTRAST_BACKGROUNDS = {
  light: [lightTokens['color-surface'], lightTokens['color-navigation']],
  dark: [darkTokens['color-surface'], darkTokens['color-overlay']],
};
for (const [theme, backgrounds] of Object.entries(CONTRAST_BACKGROUNDS)) {
  const tokens = theme === 'light' ? lightTokens : darkTokens;
  for (const background of backgrounds) {
    for (const role of ['color-link', 'color-danger', 'color-warning', 'color-success']) {
      const ratio = contrastRatio(tokens[role], background);
      assert.ok(
        ratio >= 4.5,
        `${theme}/${background}: --${role} (${tokens[role]}) 对比度 ${ratio.toFixed(2)} < 4.5（WCAG AA 正文）`,
      );
    }
    // 文字色也来自源码，避免只比较测试内写死的颜色。
    assert.ok(
      contrastRatio(tokens['color-text-subtle'], background) >= 3.0,
      `${theme}: 次要文字对比度不得低于 3.0`,
    );
    assert.ok(
      contrastRatio(tokens['color-text'], background) >= 7,
      `${theme}: 正文对比度应达到 AAA`,
    );
  }
}
// 录制红与次要灰属于**既有**取值，未达 AA 正文标准（录制红浅色 3.87、次要灰浅 3.50/暗 4.15），
// 但它们是小号状态标签而不是正文；这里按 ≥3.0 守住"不得比现状更差"，并把事实写下来，
// 而不是把阈值调低到刚好通过。
for (const role of ['color-recording', 'color-recording-border']) {
  for (const [tokens, background] of [
    [lightTokens, lightTokens['color-surface']],
    [darkTokens, darkTokens['color-surface']],
  ]) {
    if (!tokens[role]) continue;
    assert.ok(
      contrastRatio(tokens[role], background) >= 3.0,
      `--${role} (${tokens[role]}) 在 ${background} 上低于 3.0`,
    );
  }
}
// ─── 令牌成对门禁 ──────────────────────────────────────────────────────────────
//
// 语义令牌的浅色取值写在 `@theme` 里，暗色取值写在末尾的 `html[data-theme="dark"]` 令牌块里。
// 只加深色令牌是目前最省事的漏暗色方式（写 `var(--color-x)` 却不给暗色取值，暗色下就沿用
// 浅色值）。这条门禁要求两边成对：除 `--color-black/--color-white` 这两个 Tailwind 基础色阶
// 外，所有 `--color-*` 令牌都必须在暗色块里有对应取值。
const tokenLightNames = [...themeBlock.matchAll(/(--color-[\w-]+)\s*:/g)].map((match) => match[1]);
const tokenDarkNames = new Set(
  [...tokenDarkBody.matchAll(/(--color-[\w-]+)\s*:/g)].map((match) => match[1]),
);
const tokenBaseNames = new Set(['--color-black', '--color-white']);
assert.ok(tokenLightNames.length >= 15, `令牌数量异常：${tokenLightNames.length}`);
const tokenUnpaired = tokenLightNames.filter(
  (name) => !tokenDarkNames.has(name) && !tokenBaseNames.has(name),
);
assert.deepEqual(
  tokenUnpaired,
  [],
  `这些令牌只有浅色取值，没有暗色取值：\n${tokenUnpaired.join('\n')}`,
);
// 反向：暗色块里不得出现主题块未定义的令牌（拼错名字会静默失效）。
const tokenOrphanDark = [...tokenDarkNames].filter((name) => !tokenLightNames.includes(name));
assert.deepEqual(
  tokenOrphanDark,
  [],
  `暗色块里的令牌未在 @theme 定义：\n${tokenOrphanDark.join('\n')}`,
);

// ─── 暗色覆盖门禁 ────────────────────────────────────────────────────────────
//
// 项目的手写组件类全部靠 `html[data-theme="dark"] …` 覆盖，而注册这条规则的唯一途径是
// 人记得写。上一次发版因此漏了 13 个新类（模型名、定位短句、刻度值在暗色下 1.0:1，
// 整块看不见），并且删掉了一条旧的暗色规则却没有替代。
//
// 判据：`@layer components` 里**带颜色工具类**的组件类，必须在暗色区出现过；否则要列进
// DARK_AGNOSTIC 并写明理由。白名单不是"豁免名单"——每一条都是"这个类不需要暗色规则"
// 的具体判断，新增条目必须能说清为什么。
const DARK_AGNOSTIC = {
  // 只用了 #767676：这个灰度就是现有暗色规则为次要文字选定的取值，浅色规则直接给出它，
  // 两个主题下对比度都够，再写一条同值规则没有意义。
  'export-builder-section': '仅 text-[#767676]，该灰度本身就是暗色下的次要文字取值',
  'export-empty': '仅 text-[#767676]，同上',
  'search-snippet-title': '仅 text-[#767676]，同上',
  'segment-meta': '仅 text-[#767676]，同上',
  'summary-model-hint': '仅 text-[#767676]，同上',
  // 刻意反相：浅色下白底黑字，暗色下依然是"亮底暗字"，对比正确（与 .modal-action 的暗色规则同构）。
  // 纯遮罩，没有前景内容，暗色下不需要调整。
  'modal-backdrop': '纯遮罩层，无前景内容',
  // 与 .onboarding-page 同时挂载，由 `html[data-theme=dark] .onboarding-page{background:#191919}`
  // 覆盖（属性选择器 0-2-0 高于本类的 0-1-0），本类的 bg-white 在暗色下不会生效。
  'onboarding-active': '由 .onboarding-page 的暗色规则覆盖（属性选择器特异性更高）',
};
const COMPONENT_COLOR =
  /(?:text|bg|border|from|to|via)-\[#[0-9a-fA-F]+\]|text-(?:black|white|red|green)|bg-(?:black|white|red|green)|border-(?:black|white|red|green)/;
const componentLayerStart = text(tailwind).indexOf('@layer components');
const componentLayerBody = (() => {
  const source = text(tailwind);
  let depth = 0;
  for (let index = componentLayerStart; index < source.length; index += 1) {
    if (source[index] === '{') depth += 1;
    else if (source[index] === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(source.indexOf('{', componentLayerStart) + 1, index);
    }
  }
  return '';
})();
const darkSelectors = [...text(tailwind).matchAll(/data-theme="?dark"?\][^{]*/g)]
  .map((match) => match[0])
  .join(',');
const darkClasses = new Set(
  [...darkSelectors.matchAll(/\.([a-zA-Z][\w-]*)/g)].map((match) => match[1]),
);
const colourClasses = new Map();
for (const [, selector, body] of componentLayerBody.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
  if (!COMPONENT_COLOR.test(body)) continue;
  for (const [, name] of selector.matchAll(/\.([a-zA-Z][\w-]*)/g)) {
    if (!colourClasses.has(name)) colourClasses.set(name, body.trim().slice(0, 90));
  }
}
// 判据有两条通路：
//  1. 该类的颜色写死在浅色规则里 → 必须有一条暗色规则（或列进白名单）；
//  2. 该类的颜色全部走语义令牌（`(--color-…)`）→ **按构造**两个主题都成立，不需要暗色规则。
// 第 2 条是令牌化的收益：漏暗色在语言层面不可能，所以门禁要奖励它而不是继续要求写规则。
// 判据用"有没有写死的颜色"来表达：出现十六进制字面量，或 black/white/red/green 这类
// 不随主题变化的具名色，就算写死。
const HARDCODED_COLOUR =
  /#[0-9a-fA-F]{3,6}|(?:text|bg|border|decoration|outline)-(?:black|white|red|green)\b/;
const missingDark = [...colourClasses.entries()]
  .filter(
    ([name, declaration]) =>
      !darkClasses.has(name) && HARDCODED_COLOUR.test(declaration) && !(name in DARK_AGNOSTIC),
  )
  .map(([name]) => name)
  .sort();
assert.deepEqual(
  missingDark,
  [],
  `这些组件类带颜色但没有暗色规则，也没在白名单里：\n${missingDark.map((name) => `  .${name}  ${colourClasses.get(name)}`).join('\n')}`,
);
// 定点回归：上面按类名判断有两个盲区——原生 `color:` 声明（不在 COMPONENT_COLOR 里）和
// 「父类有暗色规则、子元素自身仍有浅色声明」。这三处曾因此在暗色下保持 2.63:1。
assert.match(
  text(tailwind),
  /html\[data-theme="dark"\]\s+\.notes-table-size\s+\{\s+color:\s+#767676;\s+\}/,
  '.notes-table-size 需要暗色规则',
);
assert.match(
  text(tailwind),
  /html\[data-theme="dark"\]\s+\.onboarding-bundled\s+small\s+\{\s+color:\s+#767676;\s+\}/,
  '.onboarding-bundled small 需要暗色规则',
);
assert.match(
  text(tailwind),
  /html\[data-theme="dark"\] \.onboarding-model-selection > h2,/,
  '.onboarding-model-selection > h2 需要暗色规则',
);
// 白名单不能腐化：条目必须仍然是一个带颜色的组件类，否则就是过期的豁免。
for (const name of Object.keys(DARK_AGNOSTIC)) {
  assert.ok(
    colourClasses.has(name),
    `DARK_AGNOSTIC 里的 .${name} 已不再是带颜色的组件类，应删除这条豁免`,
  );
  assert.ok(!darkClasses.has(name), `DARK_AGNOSTIC 里的 .${name} 已经有暗色规则，应删除这条豁免`);
}
assert.match(text(css), /html\[data-theme=dark\] \.secondary\{color:#eee;border-color:#eee/);
assert.doesNotMatch(
  text(css),
  /\.meeting-color|\.model-icon|\.model-download-progress|\.summary-head\b|\.onboarding-setup-content/,
  'the unreferenced demo classes must stay deleted',
);
assert.match(text(css), /html\[data-theme=dark\] \.processing-bar i\{background-color:#fff/);
assert.match(motionJs, /document\.addEventListener\(\s*'scroll',[\s\S]{0,300}data-scrolling/);
assert.match(motionJs, /setTimeout\(\(\) => scroller\.removeAttribute\('data-scrolling'\), 550\)/);
assert.match(text(js), /meeting\.exampleLocale === locale/);
assert.match(text(js), /function selectLibraryNav/);
assert.match(text(js), /await refreshBackendMeetings\(\)/);
assert.match(text(js), /let updateAvailable = false/);
// 检查与安装分开；离线重试退避，长时间运行也会继续查找新版本。
{
  const source = text(app);
  const timers = [];
  const notices = [];
  let checkCount = 0;
  let installs = 0;
  let fail = true;
  const update = {
    async check() {
      checkCount++;
      if (fail) throw Error('offline');
      return { status: 'available', version: '1.5.0', releaseDate: '2026-01-01T00:00:00Z' };
    },
    async install() {
      installs++;
    },
  };
  const context = {
    window: { brevia: { update }, addEventListener() {} },
    updatePolicy: { delayDays: 3 },
    updateBusy: '',
    updateAvailable: false,
    updateRetryDelay: 3600000,
    UPDATE_DAY: 86400000,
    updateCheckTimer: 0,
    nextUpdateCheckAt: 0,
    updateDownloadProgress: null,
    updateStatus: '',
    updateVersion: '',
    renderUpdateButton() {},
    renderUpdateNotice() {},
    persistUpdatePolicy() {},
    clearTimeout() {},
    setTimeout(fn, delay) {
      timers.push(delay);
      return timers.length;
    },
    showToast(message) {
      notices.push(message);
    },
    userFacingError: String,
  };
  runInNewContext(
    source.slice(
      source.indexOf('function scheduleUpdateCheck('),
      source.indexOf("updateButton.addEventListener('click'"),
    ),
    context,
  );
  await context.runUpdateAction();
  assert.equal(installs, 0);
  await context.checkForUpdates({ silent: true });
  await context.checkForUpdates({ silent: true });
  assert.deepEqual(timers, [3600000, 7200000]);
  assert.equal(notices.length, 0);
  fail = false;
  await Promise.all([context.checkForUpdates(), context.checkForUpdates()]);
  assert.equal(checkCount, 3);
  assert.equal(context.updatePolicy.releasedAt, Date.parse('2026-01-01T00:00:00Z'));
  assert.equal(context.updatePolicy.offeredVersion, '1.5.0');
  assert.equal(timers.at(-1), 86400000);
  assert.equal(installs, 0);
  await context.runUpdateAction();
  assert.equal(installs, 1);
}
assert.doesNotMatch(
  text(tailwind),
  /\.summary-model-modal\s+\.modal-body\s+\{\s+overflow:\s+visible/,
);
assert.match(text(js), /function syncSummaryFeedback/);
assert.doesNotMatch(text(components), /summary-side-actions/);
assert.match(text(i18nData), /前往 AI 会议总结/);
assert.match(text(backendClient), /async prepare\(\{ mic, system \}, preview = false\)/);
assert.match(text(backendClient), /async previewMic\(\)/);
assert.match(text(backendClient), /async stopPreview\(\)/);
assert.match(text(js), /async function previewMicrophone/);
assert.doesNotMatch(text(js), /transcript\.discarded/, 'no producer left for this event');
assert.match(text(app), /refineAction\.dataset\.refineAction === 'start'/);
assert.match(text(components), /refine-wrap/);
assert.match(text(app), /closest\('\.refine-wrap, \.refine-menu/);
assert.match(
  text(backendClient),
  /await capture\.prepare\(inputs\)[\s\S]*audio_tracks:[\s\S]*window\.brevia\.meeting\.start\(startPayload\)/,
);

assert.match(text(backendClient), /this\.state\.meeting\?\.id \|\| this\.capture\?\.meetingId/);
assert.match(text(backendClient), /await capture\.stop\(\)/);
assert.match(text(desktopMain), /handleIpc\('permissions\.status'/);

const nativeInfoPlist = await readFile(
  new URL('../macos/host/Info.plist', import.meta.url),
  'utf8',
);
assert.ok(nativeInfoPlist.includes('<key>NSAudioCaptureUsageDescription</key>'));
assert.ok(nativeInfoPlist.includes('<key>NSMicrophoneUsageDescription</key>'));

assert.match(text(js), /window\.brevia\.permissions\.requestMicrophone\(\)/);
assert.match(text(js), /window\.brevia\.update\.check/);
assert.match(text(js), /window\.brevia\.update\.install/);
assert.match(text(desktopMain), /handleIpc\('metrics\.record'/);
assert.match(text(desktopMain), /error\.code === 'EPIPE'/);
assert.match(text(desktopMain), /workerRequestTimeouts = new Map/);
assert.match(text(desktopMain), /Worker request timed out/);
assert.match(text(app), /function userFacingError\(content\)/);
assert.match(text(app), /worker request \|operation \)timed out/);
assert.match(text(app), /t\('操作超时，请稍后重试'\)/);
assert.match(text(i18nData), /操作超时，请稍后重试/);
assert.match(text(desktopMain), /clearTimeout\(pending\.timer\)/);
assert.match(
  text(desktopMain),
  /'meeting\.stop', 'meeting\.pause'/,
  'stop and pause have a long, finite deadline',
);
assert.doesNotMatch(
  text(desktopMain).match(/const timer = timeout && setTimeout\([\s\S]*?\}, timeout\);/)?.[0] || '',
  /stopProcess/,
);

assert.doesNotMatch(text(desktopMain), /app\.getSystemVersion/);

assert.match(
  text(js),
  /window\.brevia\.on\('startup\.ready', \(\) => \{\s+const reveal = \(\) => \{/,
);
assert.match(text(js), /Promise\.allSettled\(animations\.map/);
assert.match(text(js), /const preferredModelsForLanguage = \(language\) =>/);
assert.match(text(js), /onboardingModelIds = selectedOnboardingDownloads\(\);/);
assert.match(text(js), /const installed = modelPaths\.has\(model\.id\);/);
assert.match(text(js), /function downloadRequiredModels/);
assert.match(text(js), /void Promise\.all\(models\.map\(downloadRequiredModel\)\)/);
assert.match(
  text(js),
  /if \(meeting\?\.model_required\) \{[\s\S]{0,260}downloadRequiredModels\(meeting\.model_required\);[\s\S]{0,180}showToast\(t\('正在下载会议所需模型，完成后会自动开始录制'\), undefined, 'pending'\)/,
);
assert.match(text(i18nData), /正在下载会议所需模型，完成后会自动开始录制/);
assert.match(text(js), /function scheduleRequiredModelsCardRender/);
assert.match(
  text(js),
  /requestAnimationFrame\(\(\) => \{\s*requiredModelsRenderFrame = undefined;\s*renderRequiredModelsCard\(\);/,
);
assert.match(text(js), /const scrollTop = card\.querySelector\('ul'\)\?\.scrollTop \|\| 0;/);
assert.match(text(js), /card\.querySelector\('ul'\)\.scrollTop = scrollTop;/);
assert.equal([...text(js).matchAll(/id = 'model-download-queue'/g)].length, 1);
assert.doesNotMatch(
  text(js),
  /id = 'required-models'|data-minimize-required-models|requiredModelsCardDismissed/,
);
assert.match(
  text(js),
  /function renderRequiredModelsCard\(\) \{[\s\S]{0,240}renderModelDownloadQueue\(\);/,
);
assert.match(text(html), /<footer id="desktop-statusbar"[^]*?id="mini-playback"/);
assert.match(text(html), /id="mini-playback-close"[^>]*aria-label="关闭播放"/);
assert.match(text(js), /function renderMiniPlayback/);
assert.match(
  text(js),
  /miniPlaybackClose\.addEventListener\('click',[\s\S]{0,180}playbackStarted = false;[\s\S]{0,100}playerAudio\.pause\(\);[\s\S]{0,100}playerAudio\.currentTime = 0;/,
);
assert.match(text(js), /miniPlaybackTitle\.addEventListener\('click'/);
assert.match(text(css), /\.required-models-card li small\{[^}]*overflow-wrap:anywhere/);
assert.match(text(css), /\.task-card-close\{[^}]*width:calc\(var\(--spacing\) \* 7\)/);
assert.match(await readFile('desktop-shell.css', 'utf8'), /#desktop-statusbar \.mini-playback \{/);
assert.match(text(js), /function openOnboardingLanguage/);
assert.match(text(js), /type="radio" name="locale"/);
assert.match(text(js), /data-language-wheel-value/);
assert.match(text(js), /onboarding-actions"><button class="modal-action" type="submit"/);
assert.match(text(js), /onboarding-language-page/);
assert.doesNotMatch(text(js), /data-onboarding-exit/);
assert.match(text(js), /onboarding-page/);
assert.match(
  text(js),
  /if \(window\.BreviaOnboarding\.isFirstLaunch\(\)\) openOnboardingLanguage\(\);/,
);
assert.match(text(js), /data-select-storage/);
assert.match(
  text(js),
  /\+\s+storageRows\s*\+\s+`<section\s+class="onboarding-section\s+onboarding-model-selection"/,
);
assert.match(text(js), /data-change-folder/);
assert.match(text(js), /storage\.setupLocations/);
assert.match(
  text(js),
  /settingsModal\.style\.zIndex = '60'/,
  'settings dialogs must stay above the onboarding overlay',
);
assert.match(
  text(js),
  /if\s+\(initializationPromise\)\s+await\s+initializationPromise;[\s\S]{0,160}openOnboardingPermissions\(\);\s+return;/,
);
assert.match(text(js), /window\.brevia\.on\(\s*'app\.maintenance'/);
assert.match(text(js), /void window\.brevia\.maintain\(\)/);
assert.match(text(js), /data-cleanup-storage/);
assert.match(text(js), /const summaryLoaded = loadSummaryConfig\(\);/);
assert.match(text(js), /void summaryLoaded\.catch/);
assert.match(text(js), /polishConfigReady = Promise\.all\(\[polishLoaded, summaryLoaded\]\)/);
assert.match(text(js), /updateOnboardingLanguageCopy/);
assert.match(text(js), /function openOnboardingSetup/);
assert.doesNotMatch(text(js), /name="onboarding-performance-mode"/);
assert.doesNotMatch(text(js), /'zipformer-ctc-zh-streaming-int8'/);
assert.match(
  text(js),
  /className = 'onboarding-page onboarding-active onboarding-language-overlay'/,
);
assert.match(text(js), /onboarding-page onboarding-active onboarding-\$\{kind\}-overlay/);
assert.doesNotMatch(text(js), /onboarding-page onboarding-active onboarding-\$\{kind\}-page/);
assert.doesNotMatch(text(js), /document\.body\.classList\.(?:add|remove)\('onboarding-active'\)/);
assert.match(
  text(css),
  /\.onboarding-page\.onboarding-active\{[^}]*position:fixed[^}]*overflow-y:auto/,
);
assert.match(text(css), /\.onboarding-page:before\{[^}]*-webkit-app-region:drag/);
assert.match(text(css), /body:has\(\.onboarding-page\) \.app-shell\{display:none/);
assert.doesNotMatch(text(css), /\*\{scrollbar-gutter:stable/);
// 首启选型去掉评分，保留角标与真实选择守卫。
assert.doesNotMatch(text(js), /function asrMeter\(/);
assert.doesNotMatch(text(js), /openOnboardingTour|updateOnboardingTour|function tourView/);
assert.match(text(js), /asr-badge/);
assert.match(text(js), /data-onboarding-guard/);
assert.match(text(js), /function onboardingRecommendedModelId\(/);
assert.doesNotMatch(text(css), /\.asr-scale/);
assert.match(text(css), /\.asr-badge\.is-recommended/);
assert.match(text(css), /\.onboarding-bundled\{/);
// 准备页始终直接显示模型；展开选项按最长模型名保持单行。
assert.match(text(js), /function prepareModelControl\(/);
assert.match(text(js), /class="prepare-model-select"/);
assert.doesNotMatch(text(js), /data-expand-prepare-model/);
assert.match(text(css), /\.prepare-model-select \.flow-select-options\{/);
assert.match(
  text(css),
  /#prepare-view \.flow-select-toggle,#prepare-view \.flow-select-options button\{[^}]*white-space:nowrap/,
);
assert.match(text(css), /#prepare-view \.flow-select-toggle\{[^}]*text-overflow:ellipsis/);
// 偏好只在用户主动改选时写入；系统回退不写。
assert.match(text(js), /function rememberPreferredModel\(/);
assert.match(text(js), /function preferredModelForLanguage\(/);
assert.match(text(js), /data-onboarding-estimate/);
assert.doesNotMatch(text(js), /onboardingModelSelectionCopy/);
assert.match(text(js), /onboarding-model-grid/);
assert.match(text(js), /onboarding-folder-section\" open/);
assert.match(text(js), /src="\.\/assets\/brevia-logo\.svg"/);
assert.match(
  text(i18nData),
  /title: '选择语音识别模型'/,
  'the setup page copy lives in i18n-data.js',
);
assert.doesNotMatch(text(js), /name="onboarding-language"/);
assert.match(text(js), /modelSize\(modelId\)/);
assert.match(text(js), /class="onboarding-model-card\$\{isRecommended/);
assert.match(text(css), /\.onboarding-model-card\{/);
assert.match(
  text(css),
  /\.onboarding-setup-page header\{[^}]*justify-items:start[^}]*text-align:left/,
);
assert.match(text(js), /manifestDefaultRefinedModelId\(language\)/);
assert.doesNotMatch(text(js), /name="onboarding-model-preference"/);
assert.doesNotMatch(text(css), /\.onboarding-preference-option\{/);
assert.ok(localeContext.window.BreviaLocaleData.catalog.en.labels['准备精修']);
assert.match(text(js), /data-onboarding-back-language/);
assert.match(text(js), /function openOnboardingPermissions/);
assert.match(text(js), /data-request-onboarding-permission/);
assert.match(text(js), /onboarding-permission-action/);
assert.match(text(js), /onboarding-permission\$\{granted \? ' is-granted'/);
assert.match(text(js), /data-onboarding-mic-level/);
assert.match(text(js), /breviaClient\?\.previewMic\(\)/);
assert.match(text(js), /const granted = permissionGranted\(permission\);/);
assert.match(text(js), /data-permission-settings/);
assert.match(text(css), /\.onboarding-permission-title\{[^}]*align-items:center/);
assert.match(text(css), /\.onboarding-mic-meter\{[^}]*width:calc\(var\(--spacing\) \* 32\)/);
assert.match(text(js), /const permissionPoll = window\.setInterval/);
assert.match(text(js), /window\.clearInterval\(permissionPoll\)/);
assert.match(text(js), /const\s+placeholders\s+=\s+steps\s*\.map[\s\S]*?aria-busy="true"/);
assert.match(text(js), /function openOnboardingLanguage[\s\S]*?openOnboardingPermissions\(\);/);
assert.match(text(js), /data-storage-path/);
assert.match(
  text(js),
  /dismissOnboardingPage\(\(\) => \{\s*onboardingPreviewLocale = undefined;\s*applyLanguage\(nextLocale, true\);\s*openOnboardingPermissions\(\);/,
);
assert.match(text(js), /data-skip-onboarding-permissions/);
assert.match(text(js), /dismissOnboardingPage\(openOnboardingSetup\)/);
assert.doesNotMatch(text(js), /function openOnboardingWelcome/);
assert.match(text(js), /const page = onboardingPage/);
assert.match(text(js), /page\.querySelector\('\[name="locale"\]:checked'\)\.value/);
assert.match(text(js), /finally \{\s*nodes\.forEach/);
for (const selector of [
  '.preferences-workspace',
  '.meeting-list',
  '#meeting-form .form-grid',
  '.final-transcript',
  '.notes',
  '#model-download-queue',
]) {
  assert.match(text(js), new RegExp(selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
}
assert.match(text(js), /rerendered\.push\(\s*batchToolbar,\s+updateNotice/);
assert.doesNotMatch(text(html), /原始录音与每版逐字稿均保存在本机/);
assert.doesNotMatch(text(i18nData), /原始录音与每版逐字稿均保存在本机/);
assert.doesNotMatch(text(js), /function openOnboardingMeetingLanguages/);
assert.doesNotMatch(text(js), /function openOnboardingModels/);
assert.match(text(js), /data-download-onboarding-models/);
// 模型库里的勾选行（data-onboarding-model-selection / data-download-onboarding-selected）
// 与它们读写的 onboardingModelSelection 已随「自定义下载」入口一起删除，不得回归。
assert.doesNotMatch(
  text(js),
  /data-onboarding-model-selection/,
  'the removed library checkbox must not come back',
);
// 首启固定勾选声纹，推荐转写模型仍可改选。实际勾选、体积与字幕守卫由桌面 E2E 验证。
assert.match(text(js), /const onboardingVoiceprintId = 'eres2net-base-3dspeaker-zh'/);
assert.match(text(js), /const required = model.id === onboardingVoiceprintId;/);
assert.match(text(js), /required \? ' checked disabled' : isRecommended \? ' checked' : ''/);
assert.doesNotMatch(text(js), /modelPaths\.has\(modelIds\[sourceIndex\]\) \? '✓'/);
assert.match(text(js), /if \(download && !onboardingModelReady\) return;/);
assert.doesNotMatch(
  text(js),
  /data-download-onboarding-selected/,
  'the removed library download button must not come back',
);
assert.match(text(js), /onboardingModelIds\.filter\(\(id\) => id !== onboardingVoiceprintId\)/);
assert.match(text(js), /showOfflineTranscriptionReady/);
// 会议开始时可按语言挑选识别模型，并能在实时页热切换。
assert.match(text(js), /modelSelection\.refinedModelsForLanguage/, '语言过滤必须在模块里');
assert.match(text(js), /modelSelection\.defaultRefinedModelId/, '默认模型选择必须在模块里');
// 逐句字幕保存必须用与展示同一份段落集合，否则「精修模型退役」的会议里
// 展示的是实时段落、保存查的是精修段落，草稿会整体对不上并被静默丢弃。
assert.match(
  text(js),
  /latestTranscriptSegments\(meeting\)/,
  '展示和保存必须使用同一份后端选定的逐字稿',
);
assert.match(text(js), /desktopSelect\('refined-model', refinedModel, modelOptions\)/);
assert.match(
  text(js),
  /const modelLabel = prepareModelControl\(language, refinedModel, modelOptions\);/,
);
// 识别模型的「推荐」角标直接标在下拉选项上，不再在「会议语言」下面写一段解释文字。
assert.match(text(js), /recommendedWord: \(asrCopy\.recommended/, '角标文案仍来自 8 语言文案表');
assert.match(ms, /model\.id === recommendedId \? recommendedWord : ''/, '角标口径在模块里');
const badgedSelect = componentContext.desktopSelect('model', 'one', [
  ['one', 'Model one', '推荐'],
  ['two', 'Model two'],
]);
assert.match(badgedSelect, /class="flow-select ui-select"/);
assert.match(badgedSelect, /role="listbox" hidden/);
assert.match(badgedSelect, /role="option"[^>]*data-value="one"[^>]*aria-selected="true"/);
assert.match(badgedSelect, /data-label="Model one"/);
assert.match(badgedSelect, /<span>Model one<\/span><em class="flow-select-badge">推荐<\/em>/);
assert.doesNotMatch(
  badgedSelect.split('<input')[0],
  /flow-select-badge/,
  'selection trigger keeps only the selected model name',
);
assert.doesNotMatch(
  text(js),
  /prepare-language-hint/,
  'the prepare page must not explain the auto-match in prose',
);
assert.doesNotMatch(
  text(asrCopy),
  /languageHint/,
  'prepare.languageHint is replaced by the option badge',
);
assert.doesNotMatch(text(css), /\.prepare-language-hint\{/);
assert.match(text(css), /\.flow-select-badge\{/);
assert.match(
  text(js),
  /function applyInitializationResult\(result\)[\s\S]*?renderMeetingList\(\);\s*renderPrepareSelects\(\);/,
);
assert.doesNotMatch(
  text(js),
  /function modelSupportsLanguage/,
  '语言支持判断不得在 app.js 里重复实现',
);
assert.match(text(js), /modelSelection\.modelSupportsLanguage/);
assert.match(text(js), /function renderLiveModelControl\(\)/);
assert.match(text(js), /data-live-model="\$\{escapeHtml\(id\)\}"/);
assert.match(text(html), /id="live-model-menu" hidden/);
// 只约束可见入口和录音配置，不绑定已删除的内部函数名。
assert.doesNotMatch(text(js), /name="performance-mode"|liveConfig\s*=\s*\{[^}]*power_saving/);
assert.match(text(js), /正在下载模型，完成后会自动切换/);
assert.doesNotThrow(() => new Function(text(js)));
assert.equal(
  [...text(desktopMain).matchAll(/showMessageBox/g)].length,
  1,
  '仅录音退出使用原生确认',
);
assert.match(
  text(desktopMain),
  /if \(worker\.active\) \{[\s\S]*?dialog\.showMessageBox[\s\S]*?继续录音[\s\S]*?结束并退出/,
);
assert.match(text(desktopMain), /permissions\.open-screen-settings/);
assert.match(text(desktopMain), /permissions\.open-microphone-settings/);
assert.match(text(desktopMain), /Privacy_ScreenCapture/);
assert.match(text(desktopMain), /Privacy_Microphone/);
assert.match(text(desktopMain), /shell\.openExternal\(\s*'x-apple\.systempreferences/);
assert.doesNotMatch(text(desktopMain), /useSystemPicker/);

assert.match(text(desktopMain), /async function stopActiveMeeting\(\)/);
assert.match(text(desktopMain), /worker\.request\('meeting\.stop'/);
assert.match(text(desktopMain), /event\.preventDefault\(\)/);
assert.match(text(desktopMain), /meeting\.export-many/);
assert.match(text(js), /const button = event\.currentTarget/);
assert.doesNotMatch(
  text(js),
  /await breviaClient\.pause\(!paused\)[\s\S]{0,200}event\.currentTarget/,
);
assert.doesNotMatch(
  text(app),
  /document\.querySelector\('#end-meeting'\)[\s\S]{0,800}meeting\.refine/,
);
assert.match(
  text(app),
  /const buttonLabel = button\.innerHTML;[\s\S]{0,300}button\.textContent = t\('结束中'\)/,
);
assert.match(text(app), /data-refine-num-speakers/);
assert.match(text(app), /const startRefinement[\s\S]*?requestRefinement/);
assert.match(text(app), /num_speakers: numSpeakers/);
assert.match(text(components), /refine-menu-speakers[\s\S]{0,200}data-refine-num-speakers/);
assert.match(text(app), /function refineNumSpeakers/);
assert.match(
  text(app),
  /async function translateLatestTranscript\(targetLanguage, meeting = currentMeetingDetail\)/,
);
assert.match(text(components), /data-detail-translation/);
assert.match(
  text(components),
  /data-detail-translation-toggle[^]*interfaceIcon\('translate'\)/,
  'translation uses the shared accessible icon and action',
);
assert.doesNotMatch(
  text(components),
  /data-refine-translation/,
  'refinement options never select a translation target',
);
assert.doesNotMatch(
  text(components),
  /detail-translation-menu flow-select-options/,
  'translation menu stays out of the generic select handler',
);
assert.match(
  text(app),
  /querySelectorAll\('\.detail-translation-menu'\)[\s\S]{0,160}aria-expanded/,
  'opening refinement closes translation',
);
assert.match(
  text(app),
  /function showTranslationProgress\(completed, total, targetLanguage, meetingId\)/,
  'subtitle translation exposes task-card progress',
);
assert.match(
  text(app),
  /if \(!meeting\) return;\s*promptSettings\.applyPrepared\(meeting\.id, choices\);[\s\S]{0,300}showCompletedMeeting\(meeting\);\s*startRefinement\(undefined, undefined, meeting\);/,
);
assert.doesNotMatch(
  text(app),
  /refine\(\{[\s\S]{0,200}?refined_model_id/,
  'the refinement model is chosen once, on the backend',
);
assert.match(text(js), /let followLiveTranscript = true/);
assert.match(
  text(js),
  /meetingActive = true;\s*seconds = 0;\s*const pauseButton = document\.querySelector\('#pause'\);\s*pauseButton\.dataset\.paused = 'false';\s*renderPauseButton\(\);/,
);
assert.doesNotMatch(
  text(js),
  /segment\.offsetTop - \(transcript\.clientHeight - segment\.offsetHeight\) \/ 2/,
);
assert.match(text(js), /liveSegments\.set\(payload\.segment_id, element\)/);
assert.match(text(js), /const maxLiveSegments = 500/);
assert.match(text(js), /while \(liveSegments\.size > maxLiveSegments\)/);
assert.match(
  text(js),
  /liveConfig\s+=\s+\{\s+language:\s+language\s+\|\|\s+'auto',\s+target_language:\s+payload\.target_language\s+\|\|\s+null,\s+refined_model_id:\s+meeting\?\.refined_model_id\s+\|\|\s+payload\.refined_model_id\s+\|\|\s+null,?\s*\}/,
);
assert.match(
  text(js),
  /await window\.brevia\.meeting\.reconfigure\(\{ meeting_id: meetingId, \.\.\.changes \}\)/,
);
assert.match(text(js), /const MAX_NOTES_CHARS = 5 \* 1024 \* 1024/);
assert.ok(localeContext.window.BreviaLocaleData.catalog.zh.labels['error.summary.empty_response']);
assert.doesNotMatch(text(js), /paraformer-zh-en-int8/);
assert.doesNotMatch(text(uiData), /Streaming Paraformer/);
for (const code of ['zh', 'en', 'es', 'ja', 'ko', 'fr', 'de', 'ru']) {
  const labels = localeContext.window.BreviaLocaleData.catalog[code].labels;
  assert.ok(labels['纪要生成失败：模型未返回有效内容，请稍后重试。']);
  if (code !== 'zh') {
    assert.notEqual(
      labels['纪要生成失败：模型未返回有效内容，请稍后重试。'],
      '纪要生成失败：模型未返回有效内容，请稍后重试。',
    );
  }
}
// 当前录音的字幕警告保留到关闭或录音结束，普通消息只临时替换它。
assert.match(text(js), /code === 'asr_unavailable'/);
assert.match(text(js), /function showLiveCaptionUnavailable\(/);
assert.match(text(js), /toast\.replaceChildren\(liveCaptionNotice\)/);
assert.match(text(js), /function dismissLiveCaptionUnavailable\(/);
assert.match(
  text(js),
  /dismissLiveCaptionUnavailable\(meeting\?\.id \|\| payload\?\.id/,
  'a new live meeting must clear the previous card',
);
// 卡片归属必须按会议 id 判定：警告在 meeting.start 返回**之前**发出，而 activateMeeting 在其之后，
// 无条件撤下会把刚建好的提示立刻抹掉。
assert.match(text(js), /card\.dataset\.meetingId = meetingId \|\| active \|\| ''/);
assert.match(text(js), /meetingId && card\.dataset\.meetingId === meetingId/);
assert.doesNotMatch(
  text(js),
  /worker\.warning', \(\{ message: warning \}\) => showToast\(warning\)\)/,
  'the blanket toast must be replaced by the code-based branch',
);
// 卡片面向用户的文案不得包含内部模型 id：原始错误只作为悬停诊断（card.title）。
assert.match(text(js), /card\.title = detail \|\| ''/);
for (const code of ['zh', 'en', 'es', 'ja', 'ko', 'fr', 'de', 'ru']) {
  const labels = localeContext.window.BreviaLocaleData.catalog[code].labels;
  assert.ok(
    labels['实时字幕不可用，录音仍在保存'],
    `${code} needs the live-transcription-unavailable title`,
  );
  assert.ok(labels['会议结束后，可在会议详情页生成完整逐字稿。'], `${code} needs the body copy`);
}
assert.doesNotMatch(text(js), /setTrackEnabled\(/);
assert.doesNotMatch(text(js), /uiData\.live\.status/);
assert.match(text(js), /segment\.classList\.remove\('is-active'\)/);
assert.match(text(js), /示例会议及录音已删除/);
assert.match(text(js), /function syncPlaybackTranscript/);
assert.match(text(js), /function syncPlaybackFloatingCaption/);
assert.match(text(js), /translation: segment\?\.translation\?\.slice\(0, 4000\) \|\| null/);
assert.match(text(js), /function renderPlaybackFloatingCaptionToggle\(\)/);
assert.match(
  text(html),
  /class="detail-actions"[\s\S]*data-export-detail[\s\S]*class="detail-head"/,
);
assert.match(text(html), /data-share-detail[\s\S]*aria-haspopup="dialog"/);
assert.match(text(app), /function renderCloudShareModal\(/);
assert.doesNotMatch(
  text(app).split('function renderCloudShareModal()')[1].split('function clearCloudShareResult')[0],
  /<select/,
);
assert.match(
  text(js),
  /if \(floatingCaptionMode === 'playback'\) \{[\s\S]{0,300}floatingCaption\?\.close/,
);
assert.match(text(floatingCaption), /function renderCaptionText\(text, streaming\)/);
assert.match(text(floatingCaption), /text\.startsWith\(renderedCaptionText\)/);
assert.match(text(floatingCaption), /captionText\.append\(document\.createTextNode/);
assert.match(text(floatingCaption), /if \(!showingTranslationLoading\)/);
assert.doesNotMatch(text(floatingCaption), /caption-increment|caption-swap/);
assert.match(
  text(floatingCaption),
  /captionTranslation\.previousElementSibling !== captionFinalized/,
);
assert.match(text(floatingCaption), /function renderFinalizedText\(text\)/);
assert.match(text(floatingCaption), /if \(autoScrolling\) return/);
assert.match(
  text(floatingCaption),
  /if \(!state\.lastFinalized\.text && !state\.current\.text\) followLiveCaption = true;/,
);
assert.match(text(floatingCaption), /captionContainer\.scrollTop = captionContainer\.scrollHeight/);
assert.match(text(floatingCaptionHtml), /\.caption-shell \{[^}]*display: flex;[^}]*height: 100vh;/);
assert.match(text(floatingCaptionHtml), /\.caption-container \{[^}]*overflow-y: auto/);
assert.match(text(floatingCaptionHtml), /class="caption-controls"[\s\S]*class="caption-container"/);
assert.match(text(floatingCaptionHtml), /prefers-reduced-motion: reduce/);
assert.match(text(desktopMain), /translationPending: z\.boolean\(\)\.optional\(\)/);
assert.match(text(desktopMain), /worker\.restarts = 0;\s*resetFloatingCaptionState\(\);/);
assert.match(text(desktopMain), /pendingTranslation\.segmentId === value\.segmentId/);
assert.match(text(desktopMain), /translationPending: floatingCaptionState\.translationPending/);
assert.match(text(js), /function refinementTitle\(meetingId\)/);
assert.match(text(js), /refinementTitle\(meeting_id\), meeting_id, stage/);
assert.match(text(js), /target\.textContent = refinementMeetingTitle/);

assert.equal(localeContext.window.BreviaLocaleData.catalog.en.labels['转写中'], 'Transcribing');

assert.match(
  text(meetingDetail),
  /playback\?\.mix\s+\|\|\s*\(?meeting\?\.audio\?\.playback\?\.mic/,
);
assert.match(text(js), /segment\.is-active/);
assert.match(text(js), /body\.scrollTo/);
assert.match(text(i18nData), /Aún no se ha generado el resumen/);
assert.match(text(i18nData), /Speaker diarization/);
// 更新日志的版本簿记是手动维护的（DEVELOPMENT.md 正式发布第 1 节）：只允许一条 current，且它必须是
// 列表第一条（版本从新到旧），否则应用内「更新日志」会把上一版标成当前版本。
runInNewContext(text(await readFile('changelog.js')), localeContext);
assert.equal(localeContext.window.BreviaLocaleData.whatsNewLog, undefined);
const releaseEntries = localeContext.window.BreviaChangelog;
assert.equal(releaseEntries.filter((entry) => entry.current).length, 1);
assert.equal(releaseEntries[0].current, true);
assert.match(releaseEntries[0].version, /^\d+\.\d+\.\d+$/);
assert.match(releaseEntries[0].date, /^\d{4}-\d{2}-\d{2}$/);

for (const copy of [
  'ローカル会議',
  '로컬 회의',
  'Réunion locale',
  'Lokale Besprechung',
  'Локальная встреча',
])
  assert.match(text(i18nData), new RegExp(copy));
assert.doesNotMatch(text(css), /\.status\.complete:before/);
assert.match(text(css), /\.page-head>div\{[^}]*min-width:0/);
assert.doesNotMatch(text(js), /renderModelRow/);
assert.match(text(components), /data-settings-page="\$\{key\}"/);
assert.match(text(components), /preferences-destinations/);
assert.match(text(components), /class="transcript-body"/);
assert.match(text(components), /data-start=/);
assert.match(text(components), /data-segment-id=/);
assert.match(text(components), /class="segment-copy"/);
assert.match(text(js), /segmentContextMenu/);
assert.match(text(js), /addProfileSample/);
assert.match(text(js), /data-create-segment-profile/);
assert.match(text(i18nData), /Create voiceprint/);
assert.match(text(css), /\.final-transcript\{[^}]*overflow:hidden/);
assert.match(text(css), /#prepare-view\.active\{[^}]*height:calc\(100dvh - 3rem\)/);
assert.match(text(css), /#detail-view\.active\{[^}]*height:calc\(100dvh - 3rem\)/);
assert.doesNotMatch(text(tailwind), /\.dual-track-panel|\.track-player|\.dual-track-empty/);
assert.doesNotMatch(
  text(css),
  /\.refined-transcript-empty/,
  'the unreferenced empty-state class must stay deleted',
);
assert.match(text(css), /scrollbar-gutter:stable/);
assert.match(text(css), /\.transcript-scroll\{[^}]*min-height:0[^}]*flex:1/);
assert.match(motionCss, /::-webkit-scrollbar-thumb/);
assert.match(text(css), /\.sidebar\{[^}]*position:sticky/);
assert.match(text(css), /\.input-meter/);
assert.match(text(css), /\.selection-marquee\{/);
assert.match(text(css), /\.meeting-row\.is-selected\{/);
// 纪要模态框的真实渲染产物：字段可见性、内置模型清单、凭据回填、转义和八语言标签。
const summaryAppSource = text(providerSource) + '\n' + text(app) + '\n' + text(components);
const summaryFn = (name) => {
  const start = summaryAppSource.indexOf(`function ${name}(`);
  return summaryAppSource.slice(start, summaryAppSource.indexOf('\n}\n', start) + 2);
};
{
  const updates = [];
  const context = {
    window: { brevia: { floatingCaption: { update: (value) => updates.push(value) } } },
    floatingCaptionMode: 'playback',
    floatingCaptionLocale: 'en',
    playbackCaptionSegmentId: undefined,
    playerAudio: { currentTime: 1 },
    uiData: {
      detail: {
        transcript: [
          { segmentId: 'a', startSeconds: 0, endSeconds: 2, text: 'a'.repeat(4100) },
          { segmentId: 'b', startSeconds: 2, endSeconds: 3, text: 'b' },
        ],
      },
    },
  };
  runInNewContext(
    components.slice(
      components.indexOf('function detailTranscriptEntries('),
      components.indexOf('function renderTranscriptSpeakerFilter('),
    ),
    context,
  );
  runInNewContext(summaryFn('syncPlaybackFloatingCaption'), context);
  for (const time of [1, 1, 2, 5]) {
    context.playerAudio.currentTime = time;
    context.syncPlaybackFloatingCaption();
  }
  assert.deepEqual(
    updates.map((row) => row.segmentId),
    ['a', 'b', null],
  );
  assert.equal(updates[0].text.length, 4000);
  context.playerAudio.currentTime = 1;
  context.uiData.detail.transcriptVersion = 'archive';
  context.uiData.detail.archivedTranscript = {
    entries: [{ segmentId: 'a', startSeconds: 0, endSeconds: 2, text: '历史内容' }],
  };
  context.syncPlaybackFloatingCaption();
  assert.equal(updates.at(-1).text, '历史内容');
}

// 取消嵌套确认要恢复原设置节点、滚动与焦点；轮询替换设备按钮后仍要回到对应入口。
for (const [kind, anchorState] of [
  ['storage', 'connected'],
  ['device-connection', 'connected'],
  ['device-connection', 'replaced'],
  ['device-connection', 'removed'],
]) {
  const body = { scrollTop: 0 };
  const keptNodes = [{ name: 'navigation' }, { name: 'draft', value: '未保存的内容' }, body];
  let removed = false;
  let focused;
  let cleared = false;
  let anchorMarked = true;
  const shell = { inert: true };
  const bodyClasses = new Set();
  const attributes = new Set(kind === 'device-connection' ? ['popover'] : []);
  const focusButton = (name, visible = true) => ({
    isConnected: true,
    checkVisibility: () => visible,
    focus: (options) => {
      assert.equal(options.preventScroll, true);
      focused = name;
    },
  });
  const newDeviceButton = focusButton('replaced-device');
  const connectionButtons = [focusButton('hidden-pair', false), focusButton('connect-device')];
  const page = {
    className: 'settings-page',
    childNodes: keptNodes,
    remove: () => {
      removed = true;
    },
  };
  const panel = {
    hidden: false,
    className: 'confirmation-modal library-confirmation',
    childNodes: [{ name: 'confirmation' }],
    removeAttribute: (name) => attributes.delete(name),
    hasAttribute: (name) => attributes.has(name),
    replaceChildren: (...nodes) => {
      panel.childNodes = nodes;
    },
    querySelector: (selector) => {
      if (selector === '.modal-body') return body;
      assert.equal(selector, '[data-device-id="phone-1"] .trusted-device-revoke');
      return anchorState === 'replaced' ? newDeviceButton : null;
    },
    querySelectorAll: (selector) => {
      assert.equal(
        selector,
        '#mobile-dialog [data-mobile-page-step="pair"], #mobile-dialog [data-mobile-page-step="install"]',
      );
      return connectionButtons;
    },
  };
  const context = {
    modalRequestRevision: 7,
    modelEditorSession: undefined,
    modalDismissTimer: 42,
    confirmationAction: () => assert.fail('cancel must not confirm'),
    activeModal: 'confirmation',
    stopSpeakerSamplePlayback() {},
    settingsModal: panel,
    storageConfirmationPage: {
      page,
      kind,
      scrollTop: 186,
      returnDeviceId: kind === 'device-connection' ? 'phone-1' : undefined,
      returnFocus: {
        ...focusButton('original'),
        isConnected: anchorState === 'connected',
      },
    },
    CSS: { escape: (value) => value },
    clearTimeout: (timer) => {
      cleared = timer === 42;
    },
    document: {
      body: { classList: { add: (name) => bodyClasses.add(name) } },
      querySelector: (selector) =>
        selector === '.app-shell'
          ? shell
          : selector === '.is-confirmation-anchor'
            ? {
                classList: {
                  remove: () => {
                    anchorMarked = false;
                  },
                },
              }
            : null,
    },
  };
  runInNewContext(summaryFn('closeModal'), context);
  context.closeModal();
  assert.equal(context.modalRequestRevision, 8);
  assert.equal(context.activeModal, kind);
  assert.equal(context.confirmationAction, undefined);
  assert.equal(context.storageConfirmationPage, undefined);
  assert.equal(panel.hidden, false);
  assert.equal(panel.className, 'settings-page');
  assert.equal(attributes.has('popover'), false);
  for (const [index, node] of keptNodes.entries()) assert.equal(panel.childNodes[index], node);
  assert.equal(panel.childNodes[1].value, '未保存的内容');
  assert.equal(body.scrollTop, 186);
  assert.equal(shell.inert, false);
  assert.equal(anchorMarked, false);
  assert.equal(bodyClasses.has('modal-open'), true);
  assert.equal(
    focused,
    anchorState === 'connected'
      ? 'original'
      : anchorState === 'replaced'
        ? 'replaced-device'
        : 'connect-device',
  );
  assert.ok(removed && cleared);
}
// Agent 引导只复制接入信息，旧配置一次启用；回读确认值，导航后不抢回当前页面。
{
  let settingsLocale = 'zh';
  const changes = [];
  const controls = [{ disabled: false, focus() {} }];
  const savedPayloads = [];
  let releaseSave;
  const context = {
    agentSettings: {
      enabled: true,
      permissions: { read: true, infer: true, record: false },
      status: { ready: true },
      skill_path: '/Applications/Brevia.app/skills/brevia/SKILL.md',
      cli_path: '/Applications/Brevia.app/Contents/Resources/control/brevia',
      mcp: {
        command: 'brevia',
        args: ['mcp'],
        env: { BREVIA_DATA_DIR: '/Users/example/Library/Application Support/Brevia' },
      },
      token: 'must-never-render',
    },
    agentSettingsBusy: false,
    agentSettingsError: '',
    t: (key) => localeContext.window.BreviaLocaleData.catalog[settingsLocale].labels[key] || key,
    escapeHtml: (value) =>
      String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;'),
    interfaceIcon: (name) => `<svg data-icon="${name}"></svg>`,
    activeModal: 'agent-settings',
    settingsModal: {
      hidden: false,
      querySelectorAll: () => controls,
      querySelector: () => controls[0],
    },
    renderModal: (kind) => changes.push(kind),
    userFacingError: (message) => message,
    showToast: (message) => changes.push(message),
    window: {
      brevia: {
        agent: {
          settings: {
            save: (value) => {
              savedPayloads.push(JSON.parse(JSON.stringify(value)));
              return new Promise((resolve) => {
                releaseSave = () => resolve({ ...context.agentSettings, ...value });
              });
            },
            get: async () => context.agentSettings,
          },
        },
      },
    },
  };
  runInNewContext(
    summaryFn('renderAgentSetupGuide') +
      '\n' +
      summaryFn('renderAgentSettingsPage') +
      '\n' +
      summaryFn('agentSetupGuide') +
      '\n' +
      summaryFn('renderAgentSettings') +
      '\nasync ' +
      summaryFn('enableAgentAccess'),
    context,
  );
  for (const code of ['zh', 'en', 'es', 'ja', 'ko', 'fr', 'de', 'ru']) {
    settingsLocale = code;
    const labels = localeContext.window.BreviaLocaleData.catalog[code].labels;
    const agentMarkup = context.renderAgentSettings();
    assert.doesNotMatch(agentMarkup, /data-agent-permission/);
    assert.match(agentMarkup, /aria-checked="false" data-agent-glossary/);
    assert.match(agentMarkup, /data-agent-enable/);
    assert.doesNotMatch(agentMarkup, /must-never-render/);
    assert.equal((agentMarkup.match(/data-agent-copy="prompt"/g) || []).length, 3);
    assert.match(agentMarkup, /data-agent-copy="guide"/);
    assert.doesNotMatch(agentMarkup, /agent-concepts|查看引导语/);
    assert.match(agentMarkup, /agent-guide-block/);
    assert.match(agentMarkup, /data-agent-copy="mcp"/);
    assert.match(agentMarkup, /data-agent-copy="cli"/);
    const guide = context.agentSetupGuide();
    assert.ok(guide.includes(context.agentSettings.skill_path));
    assert.ok(guide.includes(context.agentSettings.cli_path));
    assert.ok(guide.includes(context.agentSettings.mcp.env.BREVIA_DATA_DIR));
    assert.match(guide, /status --no-start/);
    assert.doesNotMatch(guide, /must-never-render/);
    for (const key of [
      'Agent 与 MCP',
      '适合 Codex、Claude Code 等能操作本机的 Agent。',
      '把以下提示词复制并发送给你的 Agent（Codex、Claude Code 等）。',
      '复制引导语',
      '请先读取下面的 Brevia Skill，再通过 CLI 检查连接。后续按 Skill 中的说明执行我的请求；仅在我明确要求时开始录音。',
      'Skill 文件',
      '用于支持 MCP 的客户端。复制配置到客户端的 MCP 设置，重新连接后即可使用。',
      '本机接入尚未启用完整能力。启用后，Agent 可查询会议、运行推理和控制录音。',
      '启用本机接入',
      'CLI 路径',
      '数据目录',
      '复制 MCP 配置',
      '复制路径',
      '试着这样提问',
      '用 Brevia 查找讨论发布计划的会议，并列出决定和待办。',
      '用 Brevia 将我提供的音频转成带时间戳的字幕，保存到我指定的文件夹。',
      '用 Brevia 查看录音设备，然后用电脑麦克风开始录音。',
    ]) {
      assert.ok(labels[key], `${code}: ${key} has a translation`);
      if (code !== 'zh') assert.notEqual(labels[key], key);
    }
  }
  assert.match(text(app), /await promptSettings.loadTemplates\(\)/);
  assert.match(text(components), /\['prompts',/);
  context.agentSettings.cli_path = '/Applications/<Brevia> "local"/brevia';
  assert.match(context.renderAgentSettings(), /&lt;Brevia> &quot;local&quot;/);
  const saving = context.enableAgentAccess();
  assert.equal(context.agentSettingsBusy, true);
  assert.ok(controls.every(({ disabled }) => disabled));
  assert.equal(
    context.agentSettings.permissions.record,
    false,
    'only confirmed settings become visible',
  );
  await context.enableAgentAccess();
  assert.deepEqual(savedPayloads, [
    { enabled: true, permissions: { read: true, infer: true, record: true } },
  ]);
  releaseSave();
  await saving;
  assert.equal(context.agentSettings.permissions.record, true);
  assert.equal(
    context.agentSettings.permissions.read,
    true,
    'enabling access preserves existing read access',
  );
  assert.equal(context.agentSettingsBusy, false);
  assert.doesNotMatch(context.renderAgentSettings(), /data-agent-enable|data-agent-permission/);
  context.agentSettings.enabled = false;
  assert.match(context.renderAgentSettings(), /data-agent-enable/);
  context.window.brevia.agent.settings.save = async () => {
    throw new Error('save failed');
  };
  context.window.brevia.agent.settings.get = async () => ({
    ...context.agentSettings,
    enabled: false,
  });
  await context.enableAgentAccess();
  assert.equal(
    context.agentSettings.enabled,
    false,
    'reload the actual settings after a failed response',
  );
  assert.equal(context.agentSettingsError, 'save failed');
  context.window.brevia.agent.settings.save = (value) =>
    new Promise((resolve) => {
      releaseSave = () => resolve({ ...context.agentSettings, ...value });
    });
  const retry = context.enableAgentAccess();
  context.activeModal = 'general';
  const renderCount = changes.length;
  releaseSave();
  await retry;
  assert.equal(context.agentSettings.enabled, true);
  assert.equal(changes.length, renderCount, 'late save does not replace the page the user opened');
}
{
  const panel = {
    parentElement: { classList: { toggle() {} } },
    set innerHTML(markup) {
      this.markup = markup;
      this.firstRow = {};
    },
  };
  const meetings = [null, 1, 4, 3, 6, 5, 2].map((day) => ({
    id: day ? String(day) : 'legacy',
    title: 'Meeting',
    createdAt: day ? `2026-11-0${day}T12:00:00Z` : undefined,
  }));
  const context = {
    document: { querySelector: () => panel },
    activeLibraryNav: 'all-meetings',
    uiData: { meetings },
    locale: 'en',
    BreviaI18n: { localeTag: () => 'en-US' },
    getWorkspaceName: () => 'Workspace',
    interfaceIcon: () => '',
    escapeHtml: String,
    t: String,
  };
  Object.assign(context, {
    minutesOnly: false,
    homeWorkspace: null,
    renderLibraryHeading() {},
    meetingDateLabel: runInNewContext(
      '(' + componentContext.meetingDateLabel.toString() + ')',
      context,
    ),
  });
  runInNewContext(summaryFn('renderHomeMeetings') + '\nrenderHomeMeetings()', context);
  assert.deepEqual(
    [...panel.markup.matchAll(/data-open-recent="([^"]+)"/g)].map((match) => match[1]),
    ['6', '5', '4', '3', '2', '1'],
    'restoring an older meeting cannot displace a recent meeting',
  );
  assert.equal(meetings[0].id, 'legacy', 'the recent list preserves sidebar indices');
  const first = panel.firstRow;
  context.renderHomeMeetings();
  assert.equal(panel.firstRow, first, 'unchanged refresh keeps the hovered row node');
  meetings.find((meeting) => meeting.id === '6').title = 'Renamed meeting';
  context.renderHomeMeetings();
  assert.match(panel.markup, /Renamed meeting/);
}
// 行菜单打开在侧栏外侧，并在底部与窄视口中保持可访问。
{
  const menu = { offsetWidth: 212, offsetHeight: 234, style: {}, classList: { toggle() {} } };
  let rect = { left: 224, right: 248, top: 250, bottom: 274 };
  let sidebarRight = 260;
  const toggle = {
    getBoundingClientRect: () => rect,
    closest: () => ({ getBoundingClientRect: () => ({ right: sidebarRight }) }),
  };
  const context = {
    window: { innerWidth: 1280, innerHeight: 800 },
    BreviaMotion: { cancel() {} },
  };
  const start = summaryAppSource.indexOf('const positionMeetingMenu =');
  runInNewContext(
    `${summaryFn('positionFloating')}\n${summaryAppSource.slice(start, summaryAppSource.indexOf('\n};', start) + 3)}\nthis.positionMenu = positionMeetingMenu;`,
    context,
  );
  context.positionMenu(menu, toggle);
  assert.equal(menu.style.left, '268px', 'sidebar menu must not cover its source row');
  assert.equal(menu.style.top, '245px');
  rect = { ...rect, top: 740, bottom: 764 };
  context.positionMenu(menu, toggle);
  assert.equal(menu.style.top, '535px', 'bottom rows open upward within the viewport');
  context.window.innerWidth = 600;
  sidebarRight = 590;
  rect = { left: 554, right: 578, top: 250, bottom: 274 };
  context.positionMenu(menu, toggle);
  assert.equal(menu.style.left, '334px', 'menus flip left when the right edge is crowded');
  context.window.innerWidth = 320;
  context.window.innerHeight = 240;
  rect = { left: 224, right: 248, top: 210, bottom: 234 };
  sidebarRight = 260;
  menu.offsetHeight = 224;
  context.positionMenu(menu, toggle);
  assert.equal(menu.style.maxHeight, '224px');
  assert.ok(Number.parseFloat(menu.style.left) >= 8);
  assert.ok(Number.parseFloat(menu.style.left) + menu.offsetWidth <= 312);
  assert.equal(menu.style.top, '8px');
}
// 从回收站经设置返回时必须刷新正常会议，且不能改变用户的侧栏折叠偏好。
{
  let homeClick;
  let returnToLibrary;
  const calls = [];
  const homeContext = {
    activeView: 'settings',
    activeLibraryNav: 'recently-deleted',
    homeWorkspace: 'previous',
    minutesOnly: false,
    meetingListState: 'ready',
    meetingOpenRequest: 0,
    pageTransition: null,
    meetingActive: false,
    document: {
      querySelector: () => ({}),
      addEventListener: (_type, handler) => {
        homeClick = handler;
      },
    },
    setLibraryVisible: () => calls.push('reveal'),
    transitionPage: async (_current, _next, swap) => {
      homeContext.activeView = 'home';
      await swap();
      return true;
    },
    refreshBackendMeetings: async (includeDeleted) => calls.push(['refresh', includeDeleted]),
    showView: (view) => calls.push(['view', view]),
    showToast: (message) => assert.fail(message),
    window: { brevia: {} },
  };
  homeContext.selectLibraryNav = (id) => {
    homeContext.activeLibraryNav = id;
  };
  runInNewContext(`async ${summaryFn('showLibraryNav')}`, homeContext);
  const libraryNavigation = homeContext.showLibraryNav;
  homeContext.showLibraryNav = (...args) => {
    returnToLibrary = libraryNavigation(...args);
    return returnToLibrary;
  };
  const homeClickStart = summaryAppSource.indexOf(
    "document.addEventListener('click', (event) => {\n  const target = event.target.closest('[data-view]');",
  );
  runInNewContext(
    summaryAppSource.slice(homeClickStart, summaryAppSource.indexOf('\n});', homeClickStart) + 4),
    homeContext,
  );
  const event = { target: { closest: () => ({ dataset: { view: 'home' } }) } };
  homeClick(event);
  await returnToLibrary;
  assert.deepEqual(calls, [['refresh', false]]);
  assert.equal(homeContext.activeLibraryNav, 'all-meetings');
  assert.equal(homeContext.activeView, 'home');
  calls.length = 0;
  homeClick(event);
  assert.deepEqual(calls, [['view', 'home']], '正常列表返回首页不增加后端读取');
  calls.length = 0;
  homeContext.renderHomeMeetings = () => calls.push(['render', homeContext.minutesOnly]);
  await libraryNavigation('all-meetings', { revealLibrary: false, minutes: true });
  assert.equal(homeContext.meetingOpenRequest, 1, '切换到纪要时取消仍在读取的会议详情');
  await libraryNavigation('all-meetings', { revealLibrary: false, minutes: true });
  await libraryNavigation('all-meetings', { revealLibrary: false });
  assert.deepEqual(calls, [
    ['render', true],
    ['render', false],
  ]);
  calls.length = 0;
  homeContext.meetingListState = 'failed';
  await libraryNavigation('all-meetings', { revealLibrary: false });
  assert.deepEqual(
    calls,
    [
      ['render', false],
      ['refresh', false],
    ],
    '读取失败可在原入口重试',
  );
}
// 两个任务入口共用真实展开状态；进度、失败和空列表均从现有任务卡读取。
{
  const classList = () => {
    const values = new Set();
    return {
      add: (value) => values.add(value),
      contains: (value) => values.has(value),
      toggle(value, force = !values.has(value)) {
        if (force) values.add(value);
        else values.delete(value);
        return force;
      },
    };
  };
  const control = () => ({
    attributes: {},
    classList: classList(),
    setAttribute(name, value) {
      this.attributes[name] = value;
    },
    removeAttribute(name) {
      delete this.attributes[name];
    },
  });
  const labels = new Map();
  const summary = {
    ...control(),
    focus() {
      this.focused = true;
    },
    querySelector(selector) {
      if (!labels.has(selector)) labels.set(selector, {});
      return labels.get(selector);
    },
  };
  const toggle = { ...control(), querySelector: () => ({}) };
  let scrolled = 0;
  const card = (title, dataset) => ({
    ...control(),
    dataset,
    style: {},
    matches: () => true,
    querySelector: (selector) =>
      selector === '.task-card-heading p' ? { textContent: title } : null,
    scrollIntoView: () => scrolled++,
  });
  const progressCard = card('Transcript', { completed: '42', total: '100' });
  const failedCard = card('Download', { completed: '0', total: '100', failed: 'true' });
  const cards = {
    children: [progressCard, failedCard],
    classList: classList(),
    querySelector: () => progressCard,
  };
  const taskContext = {
    activeModal: 'models',
    settingsModal: { classList: { contains: () => true } },
    onboardingPage: null,
    taskCards: cards,
    stackableTaskCardSelector: 'unused',
    miniMeeting: {},
    miniPlayback: {},
    syncLibraryActivity() {},
    miniTimer: { textContent: '00:00:15' },
    t: (value) => value,
    document: {
      querySelector: (selector) =>
        selector === '[data-task-summary]'
          ? summary
          : selector === '[data-toggle-task-stack]'
            ? toggle
            : null,
    },
  };
  for (const name of ['renderTaskSummary', 'syncTaskCardStack', 'toggleTaskStack'])
    runInNewContext(summaryFn(name), taskContext);
  const taskEvents = {};
  taskContext.document.addEventListener = (name, callback) => {
    taskEvents[name] = callback;
  };
  const taskEventsStart = summaryAppSource.indexOf(
    "document.addEventListener('pointerdown'",
    summaryAppSource.indexOf("document.querySelector('[data-task-summary]').addEventListener"),
  );
  runInNewContext(
    summaryAppSource.slice(
      taskEventsStart,
      summaryAppSource.indexOf('function taskCardControls', taskEventsStart),
    ),
    taskContext,
  );
  taskContext.syncTaskCardStack(progressCard);
  assert.equal(labels.get('[data-task-summary-count]').textContent, 2);
  assert.equal(labels.get('[data-task-summary-status]').textContent, '42%');
  assert.match(summary.title, /任务失败 1/);
  assert.equal(summary.attributes['aria-expanded'], 'true');
  taskContext.toggleTaskStack();
  assert.equal(summary.attributes['aria-expanded'], 'false');
  assert.equal(toggle.attributes['aria-expanded'], 'false');
  assert.equal(cards.classList.contains('is-collapsed'), true);
  taskContext.syncTaskCardStack(failedCard);
  assert.equal(labels.get('[data-task-summary-status]').textContent, '任务失败');
  assert.equal(summary.attributes['aria-expanded'], 'false', '进度更新不能重新展开任务');
  taskContext.toggleTaskStack();
  assert.equal(summary.attributes['aria-expanded'], 'true');
  assert.equal(toggle.attributes['aria-expanded'], 'true');
  assert.equal(scrolled, 1);
  taskEvents.pointerdown({ target: { closest: () => ({}) } });
  assert.equal(summary.attributes['aria-expanded'], 'true', '内部seek和按钮操作不关闭任务浮层');
  taskEvents.pointerdown({ target: { closest: () => null } });
  assert.equal(summary.attributes['aria-expanded'], 'false');
  assert.equal(summary.focused, undefined, '点击外侧不抢回焦点');
  taskContext.toggleTaskStack();
  let escaped = false;
  taskEvents.keydown({
    key: 'Escape',
    preventDefault() {
      escaped = true;
    },
    stopImmediatePropagation() {},
  });
  assert.equal(escaped, true);
  assert.equal(summary.attributes['aria-expanded'], 'false');
  assert.equal(summary.focused, true, '设置页也可关闭任务并将焦点交还状态栏入口');
  cards.children = [];
  taskContext.syncTaskCardStack();
  assert.equal(summary.hidden, true);
  assert.equal(toggle.hidden, true);
  escaped = false;
  taskEvents.keydown({
    key: 'Escape',
    preventDefault() {
      escaped = true;
    },
  });
  assert.equal(escaped, false, '没有任务时不拦截Escape');
}
// 设备入口只显示短状态；完整设备名和会话错误留在可访问标签里。
{
  const source = text(await readFile('mobile-connection.js'));
  const mobileStatus = { textContent: '' };
  const mobileEntry = {
    title: '',
    attributes: {},
    classList: { toggle() {} },
    setAttribute(name, value) {
      this.attributes[name] = value;
    },
  };
  const mobileContext = {
    t: (value) => value,
    document: { getElementById: (id) => (id === 'mobile-nav' ? mobileEntry : mobileStatus) },
  };
  for (const name of ['mobileSessionStatus', 'renderMobileSidebar']) {
    const start = source.indexOf(`  function ${name}(`);
    runInNewContext(source.slice(start, source.indexOf('\n  }\n', start) + 4), mobileContext);
  }
  const phone = { id: 'phone', name: '手机名称'.repeat(40), connected: true };
  const value = { enabled: true, devices: [phone] };
  mobileContext.renderMobileSidebar(value, undefined, [phone], '已连接');
  assert.equal(mobileStatus.textContent, '已连接');
  assert.ok(mobileEntry.title.includes(phone.name));
  assert.equal(mobileEntry.attributes['aria-label'], mobileEntry.title);
  for (const [session, connected, expected] of [
    [{ owner: 'phone' }, [phone], '手机录音中'],
    [{ owner: 'phone', state: 'paused' }, [phone], '手机已暂停'],
    [{ owner: 'phone', state: 'starting' }, [phone], '等待手机开始录音'],
    [{ owner: 'phone' }, [], '连接中断 · 等待补传'],
    [{ owner: 'phone', ended: true }, [], '电脑处理中'],
  ]) {
    mobileContext.renderMobileSidebar(value, session, connected, '已连接');
    assert.equal(mobileStatus.textContent, expected);
  }
  for (const status of ['等待设备连接', '服务已关闭']) {
    mobileContext.renderMobileSidebar({ devices: [] }, undefined, [], status);
    assert.equal(mobileStatus.textContent, status);
  }
  const panels = ['intro', 'install', 'pair', 'paired'].map((state) => ({
    dataset: { mobilePanel: state },
    hidden: false,
  }));
  const markers = ['install', 'pair'].map((step) => ({
    dataset: { mobileStepMarker: step },
    attributes: {},
    setAttribute(name, value) {
      this.attributes[name] = value;
    },
    removeAttribute(name) {
      delete this.attributes[name];
    },
  }));
  const install = {};
  const page = {
    dataset: {},
    querySelector: () => install,
    querySelectorAll: (selector) => (selector === '[data-mobile-panel]' ? panels : markers),
  };
  let pairCalls = 0;
  Object.assign(mobileContext, {
    dialog: page,
    mobilePageStep: null,
    mobilePairRevision: 0,
    hasPairedDevice: false,
    lastStatus: { devices: [] },
    run: async (action) => action(),
    pair: () => pairCalls++,
  });
  for (const name of ['renderMobilePage', 'updateMobilePage', 'changeMobilePageStep']) {
    const start = source.indexOf(
      `  ${name === 'changeMobilePageStep' ? 'async ' : ''}function ${name}(`,
    );
    runInNewContext(source.slice(start, source.indexOf('\n  }\n', start) + 4), mobileContext);
  }
  mobileContext.renderMobilePage();
  assert.equal(page.dataset.mobilePageState, 'intro', '无信任设备时显示首次连接引导');
  assert.equal(panels.at(-1).hidden, true);
  await mobileContext.changeMobilePageStep('install');
  assert.equal(page.dataset.mobilePageState, 'install');
  assert.equal(install.open, true);
  assert.equal(markers[0].attributes['aria-current'], 'step');
  await mobileContext.changeMobilePageStep('pair');
  assert.equal(page.dataset.mobilePageState, 'pair');
  assert.equal(pairCalls, 1);
  assert.equal(panels.find((panel) => panel.dataset.mobilePanel === 'pair').hidden, false);
  mobileContext.updateMobilePage({ devices: [phone] });
  assert.equal(page.dataset.mobilePageState, 'paired', '真实新增信任设备自动结束配对流程');
  assert.equal(panels.at(-1).hidden, false);
  mobileContext.lastStatus = { devices: [phone] };
  await mobileContext.changeMobilePageStep('pair');
  mobileContext.updateMobilePage({ devices: [phone] });
  assert.equal(pairCalls, 2, '在管理页添加第二台手机也打开配对窗');
  assert.equal(page.dataset.mobilePageState, 'paired');
  await mobileContext.changeMobilePageStep('back');
  assert.equal(page.dataset.mobilePageState, 'paired');
  await mobileContext.changeMobilePageStep('done');
  assert.equal(page.dataset.mobilePageState, 'paired');
  mobileContext.updateMobilePage({ devices: [] });
  assert.equal(page.dataset.mobilePageState, 'intro', '撤销最后一台设备后返回首次连接引导');
  assert.equal(panels.find((panel) => panel.dataset.mobilePanel === 'intro').hidden, false);
  assert.equal(panels.at(-1).hidden, true);
}
// 工作区对话框独立于 activeModal；搜索按钮和 CmdK 都必须留在该对话框内。
{
  let searchShortcut;
  let workspaceDialog = {};
  const searchFocusCalls = [];
  const commandContext = {
    activeModal: null,
    onboardingPage: null,
    desktopShortcutCapture: null,
    activeView: 'detail',
    document: {
      querySelector: () => workspaceDialog,
      addEventListener: (_type, callback) => (searchShortcut = callback),
    },
    setLibraryVisible: (visible) => searchFocusCalls.push(visible),
    meetingSearch: { focus: () => searchFocusCalls.push('focused') },
  };
  runInNewContext(`async ${summaryFn('focusLibrarySearch')}`, commandContext);
  const shortcutStart = summaryAppSource.indexOf(
    "document.addEventListener('keydown', (event) => {",
  );
  runInNewContext(
    summaryAppSource.slice(shortcutStart, summaryAppSource.indexOf('\n});', shortcutStart) + 4),
    commandContext,
  );
  const command = {
    metaKey: true,
    key: 'k',
    target: { closest: () => null },
    preventDefault: () => searchFocusCalls.push('prevented'),
  };
  await commandContext.focusLibrarySearch();
  searchShortcut(command);
  assert.deepEqual(searchFocusCalls, [], '独立工作区对话框打开时不能移动焦点或吞掉快捷键');
  workspaceDialog = null;
  searchShortcut(command);
  assert.deepEqual(searchFocusCalls, ['prevented', true, 'focused']);
}
// 框选只从会议树空白处启动，侧栏播放器和文件夹按钮不得被父容器抢走指针。
{
  let startSelection;
  const selectionContext = {
    meetingSelectionSurface: { addEventListener: (_type, callback) => (startSelection = callback) },
    meetingList: { contains: (target) => target.inTree },
    libraryToolbar: { getBoundingClientRect: () => ({ top: 100 }) },
    selectedMeetingKeys: new Set(),
    document: { createElement: () => ({}) },
    dragSelection: undefined,
  };
  const selectionStart = summaryAppSource.indexOf(
    "meetingSelectionSurface.addEventListener('pointerdown'",
  );
  runInNewContext(
    summaryAppSource.slice(selectionStart, summaryAppSource.indexOf('\n});', selectionStart) + 4),
    selectionContext,
  );
  const pointer = { button: 0, pointerId: 1, clientX: 50, clientY: 200 };
  startSelection({ ...pointer, target: { inTree: false, closest: () => null } });
  assert.equal(selectionContext.dragSelection, undefined, '任务进度条不能启动会议框选');
  startSelection({ ...pointer, target: { inTree: true, closest: () => ({}) } });
  assert.equal(selectionContext.dragSelection, undefined, '文件夹按钮不能启动会议框选');
  startSelection({ ...pointer, target: { inTree: true, closest: () => null } });
  assert.equal(selectionContext.dragSelection.pointerId, 1);
  assert.equal(selectionContext.dragSelection.moved, false);
}
// 同一侧栏中所有工作区保留原始会议索引；展开/选择默认归属不能替换正在编辑的文档。
{
  const entries = [
    { id: 'public', title: 'Public', workspaceId: '' },
    { id: 'hidden-example', title: 'Other locale', isExample: true, exampleLocale: 'en' },
    { id: 'alpha', title: 'Alpha meeting', workspaceId: 'alpha' },
    { id: 'beta', title: 'Beta meeting', workspaceId: 'beta' },
    {
      id: 'restored',
      title: 'Restored',
      workspaceId: 'restored',
      workspace: { name: 'Old workspace' },
    },
  ].map((meeting) => ({ meta: '', tags: [], status: {}, ...meeting }));
  const sidebarRows = entries.map((meeting, index) => ({
    dataset: { meetingIndex: String(index) },
    hidden: false,
  }));
  const sidebarGroups = ['', 'alpha', 'beta'].map((id) => {
    const toggle = {
      attributes: {},
      classList: { toggle() {} },
      setAttribute(name, value) {
        this.attributes[name] = value;
      },
    };
    const content = { hidden: false, inert: false };
    return {
      dataset: { sidebarWorkspace: id },
      toggle,
      content,
      querySelector: (selector) =>
        selector === '[data-sidebar-workspace-toggle]' ? toggle : content,
    };
  });
  const sidebarCalls = [];
  const sidebarContext = {
    activeView: 'detail',
    activeLibraryNav: 'all-meetings',
    activeWorkspaceId: 'alpha',
    currentMeetingDetail: { id: 'open-document' },
    uiData: { meetings: entries, detail: { notesEditing: true, notes: 'unsaved draft' } },
    workspaces: [
      { id: 'alpha', name: 'Alpha <&>' },
      { id: 'beta', name: 'Beta' },
      { id: 'empty', name: 'Empty' },
    ],
    collapsedSidebarWorkspaces: new Set(),
    locale: 'zh',
    t: (value) => value,
    interfaceIcon: componentContext.interfaceIcon,
    escapeHtml: runInNewContext('escapeHtml', componentContext),
    renderNavigationMeeting: componentContext.renderNavigationMeeting,
    localizeMeeting: (meeting) => meeting,
    getWorkspaceName: () => 'Unknown',
    BreviaMotion: {
      discloseWorkspace(content, expanded) {
        content.hidden = content.inert = !expanded;
      },
    },
    renderWorkspaceNav: () => sidebarCalls.push('workspace-nav'),
    updateHomeViewTitle() {},
    syncMeetingSelection: () => sidebarCalls.push('selection'),
    localStorage: { setItem: (key, value) => sidebarCalls.push([key, value]) },
    meetingList: {
      querySelectorAll: (selector) =>
        selector === '.meeting-row'
          ? sidebarRows
          : selector === '[data-sidebar-workspace]'
            ? sidebarGroups
            : [],
      querySelector: (selector) => (selector === '.meeting-row' ? sidebarRows[0] : null),
    },
    appActions: {},
  };
  for (const name of ['renderSidebarMeetingTree', 'filterMeetings', 'toggleSidebarWorkspace'])
    runInNewContext(summaryFn(name), sidebarContext);
  const switchStart = text(workspaces).indexOf('async function switchWorkspace(');
  runInNewContext(
    text(workspaces).slice(switchStart, text(workspaces).indexOf('\n}\n', switchStart) + 2),
    sidebarContext,
  );
  sidebarContext.appActions.filterMeetings = sidebarContext.filterMeetings;
  const tree = sidebarContext.renderSidebarMeetingTree();
  assert.equal((tree.match(/class="sidebar-workspace"/g) || []).length, 5);
  assert.match(tree, /Alpha &lt;&amp;&gt;/);
  assert.match(
    tree,
    /data-sidebar-workspace="beta"[\s\S]*data-meeting-index="3"[^>]*data-meeting-id="beta"/,
  );
  assert.match(tree, /data-sidebar-workspace="empty"[\s\S]*sidebar-workspace-empty/);
  assert.match(tree, /data-sidebar-workspace="restored"[\s\S]*Old workspace/);
  assert.doesNotMatch(tree, /hidden-example/);
  assert.match(tree, /data-edit-sidebar-workspace="alpha"/);
  assert.match(tree, /data-meeting-index="2"[^>]*draggable="true"/);
  sidebarContext.filterMeetings();
  assert.equal(sidebarRows[0].hidden, false);
  assert.equal(sidebarRows[3].hidden, false, '活动工作区不能过滤其他组的会议');
  sidebarContext.toggleSidebarWorkspace('beta');
  assert.equal(sidebarContext.activeWorkspaceId, 'beta');
  assert.equal(sidebarRows[2].hidden, false);
  assert.equal(sidebarGroups[2].content.inert, true);
  assert.equal(sidebarGroups[2].toggle.attributes['aria-expanded'], 'false');
  assert.equal(sidebarGroups[2].content.hidden, true);
  assert.equal(sidebarContext.activeView, 'detail');
  assert.equal(sidebarContext.currentMeetingDetail.id, 'open-document');
  assert.equal(sidebarContext.uiData.detail.notes, 'unsaved draft');
  assert.equal(sidebarContext.uiData.detail.notesEditing, true);
  sidebarContext.toggleSidebarWorkspace('beta', true);
  assert.equal(sidebarRows[3].hidden, false);
  assert.equal(sidebarGroups[2].toggle.attributes['aria-expanded'], 'true');
  sidebarContext.activeLibraryNav = 'recently-deleted';
  sidebarContext.collapsedSidebarWorkspaces.add('beta');
  sidebarContext.filterMeetings();
  assert.equal(sidebarRows[3].hidden, false, '回收站不受工作区折叠状态影响');
  const trashTree = sidebarContext.renderSidebarMeetingTree();
  assert.doesNotMatch(trashTree, /data-sidebar-workspace=/);
  assert.match(trashTree, /data-library-group="最近删除"/);
}
// 常驻会议导航不得绕过未保存文档与纠错草稿的切换保护。
const meetingNavigationCalls = [];
const navigationRows = ['current', 'another'].map((meetingId) => ({
  dataset: { meetingId },
  style: {},
  attributes: {},
  classList: { toggle() {} },
  setAttribute(name, value) {
    this.attributes[name] = value;
  },
  removeAttribute(name) {
    delete this.attributes[name];
  },
}));
const meetingNavigationContext = {
  CSS: { escape: (id) => id },
  correctionPanelState: null,
  activeLibraryNav: 'all-meetings',
  meetingTabs: {
    isRemoving: () => false,
    remember() {},
    sync() {},
    restore(mid, section) {
      meetingNavigationContext.switchDetailDocument(section || 'summary');
    },
  },
  switchDetailDocument(target) {
    assert.equal(target, 'summary');
  },
  settingsModal: { matches: () => false },
  currentMeetingDetail: { id: 'current' },
  uiData: { detail: {} },
  activeView: 'detail',
  meetingActive: false,
  meetingOpenRequest: 0,
  pageTransitionRevision: 0,
  breviaClient: { state: {} },
  t: (value) => value,
  showToast: (message) => meetingNavigationCalls.push(message),
  settleCorrectionDraft: async () => false,
  applyBackendDetail: (meeting) => {
    meetingNavigationContext.currentMeetingDetail = meeting;
    meetingNavigationCalls.push(meeting.id);
  },
  showView: (view) => {
    meetingNavigationContext.activeView = view;
    meetingNavigationCalls.push(view);
  },
  meetingList: { querySelectorAll: () => navigationRows },
  searchResultsPanel: {
    addEventListener(_type, callback) {
      meetingNavigationContext.searchClick = callback;
    },
  },
  meetingSearch: { value: '' },
  meetingSearchClear: { hidden: true },
  closeSearchPopup() {},
  window: {
    brevia: {
      meeting: {
        get: async ({ meeting_id }) => {
          meetingNavigationCalls.push('load');
          return { id: meeting_id };
        },
      },
    },
  },
};
runInNewContext(
  `${detailGuardSource}\n${summaryFn('returnToLiveMeeting')}\nasync ${summaryFn('openMeetingRow')}`,
  meetingNavigationContext,
);
runInNewContext(summaryFn('syncCurrentMeetingNavigation'), meetingNavigationContext);
const searchClickStart = summaryAppSource.indexOf("searchResultsPanel.addEventListener('click'");
runInNewContext(
  summaryAppSource.slice(searchClickStart, summaryAppSource.indexOf('\n});', searchClickStart) + 4),
  meetingNavigationContext,
);
const searchResult = { dataset: { searchResult: 'another' }, style: {} };
const searchResultEvent = { target: { closest: () => searchResult } };
const anotherMeetingRow = { dataset: { meetingId: 'another' }, style: {} };
for (const scope of ['notes', 'summary']) {
  meetingNavigationContext.uiData.detail[`${scope}Editing`] = true;
  await meetingNavigationContext.openMeetingRow(anotherMeetingRow);
  assert.deepEqual(meetingNavigationCalls.splice(0), ['请先保存或取消当前编辑']);
  await meetingNavigationContext.searchClick(searchResultEvent);
  assert.deepEqual(meetingNavigationCalls.splice(0), ['请先保存或取消当前编辑']);
  assert.equal(meetingNavigationContext.currentMeetingDetail.id, 'current');
  meetingNavigationContext.uiData.detail[`${scope}Editing`] = false;
}
await meetingNavigationContext.openMeetingRow(anotherMeetingRow);
await meetingNavigationContext.searchClick(searchResultEvent);
assert.deepEqual(meetingNavigationCalls, [], '拒绝离开纠错草稿时不能加载另一个会议');
meetingNavigationContext.settleCorrectionDraft = async () => true;
meetingNavigationContext.activeView = 'live';
meetingNavigationContext.meetingActive = true;
await meetingNavigationContext.openMeetingRow(anotherMeetingRow);
assert.deepEqual(meetingNavigationCalls, ['load', 'another', 'detail']);
assert.equal(meetingNavigationContext.breviaClient.state.selectedMeetingId, 'another');
assert.equal(navigationRows[1].attributes['aria-current'], 'page');
meetingNavigationCalls.length = 0;
meetingNavigationContext.currentMeetingDetail = { id: 'current' };
meetingNavigationContext.syncCurrentMeetingNavigation();
await meetingNavigationContext.searchClick(searchResultEvent);
assert.deepEqual(meetingNavigationCalls, ['load', 'another', 'detail']);
assert.equal(navigationRows[0].attributes['aria-current'], undefined);
assert.equal(navigationRows[1].attributes['aria-current'], 'page', '详情同页切换仍更新当前行');
{
  meetingNavigationCalls.length = 0;
  meetingNavigationContext.breviaClient.state.meeting = { id: 'current' };
  await meetingNavigationContext.openMeetingRow(navigationRows[0]);
  meetingNavigationContext.syncCurrentMeetingNavigation();
  assert.deepEqual(meetingNavigationCalls.splice(0), ['live'], '录音中不读取会后详情');
  assert.equal(navigationRows[0].attributes['aria-current'], 'page');
  assert.equal(navigationRows[1].attributes['aria-current'], undefined);
  assert.equal(meetingNavigationContext.currentMeetingDetail.id, 'another');
  meetingNavigationContext.breviaClient.state.meeting = null;
}
{
  const pending = new Map();
  meetingNavigationContext.window.brevia.meeting.get = ({ meeting_id }) =>
    new Promise((resolve, reject) => pending.set(meeting_id, { resolve, reject }));
  const open = (id) =>
    meetingNavigationContext.openMeetingRow({ dataset: { meetingId: id }, style: {} });
  const stale = open('stale-navigation');
  await new Promise(setImmediate);
  meetingNavigationContext.pageTransitionRevision++;
  meetingNavigationContext.activeView = 'live';
  pending.get('stale-navigation').resolve({ id: 'stale-navigation' });
  await stale;
  assert.equal(meetingNavigationContext.activeView, 'live');
  assert.equal(meetingNavigationContext.breviaClient.state.selectedMeetingId, 'another');
  const failed = open('failed');
  await new Promise(setImmediate);
  assert.equal(meetingNavigationContext.breviaClient.state.selectedMeetingId, 'another');
  pending.get('failed').reject(new Error('unavailable'));
  await failed;
  assert.equal(meetingNavigationContext.currentMeetingDetail.id, 'another');
  assert.equal(meetingNavigationContext.breviaClient.state.selectedMeetingId, 'another');
  const slow = open('slow');
  await new Promise(setImmediate);
  const latest = open('latest');
  await new Promise(setImmediate);
  pending.get('latest').resolve({ id: 'latest' });
  await latest;
  pending.get('slow').resolve({ id: 'slow' });
  await slow;
  assert.equal(meetingNavigationContext.currentMeetingDetail.id, 'latest');
  assert.equal(meetingNavigationContext.breviaClient.state.selectedMeetingId, 'latest');
  const loading = open('delayed');
  await new Promise(setImmediate);
  meetingNavigationContext.uiData.detail.notesEditing = true;
  pending.get('delayed').resolve({ id: 'delayed' });
  await loading;
  assert.equal(
    meetingNavigationContext.currentMeetingDetail.id,
    'latest',
    '读取中开始的笔记不能被覆盖',
  );
  assert.equal(meetingNavigationContext.breviaClient.state.selectedMeetingId, 'latest');
}
// 快速入口读取真实的上次会议设置，正常启动不经过准备页。
const quickInputs = new Map(
  [
    'meeting-language',
    'meeting-speakers',
    'meeting-workspace',
    'translation-target',
    'summary-template',
  ].map((key) => [key, { value: 'old-form-value' }]),
);
const quickError = { hidden: true, textContent: '' };
const previousMeeting = {
  language: 'zh',
  num_speakers: 3,
  target_language: 'en',
  refined_model_id: 'last-model',
  speaker_segmentation_model_id: 'last-segmentation',
  vad_model_id: 'last-vad',
  workspace_id: 'last-workspace',
  summary_template: 'interview',
};
const quickStarts = [];
let previousMeetings = [{ is_example: true, language: 'ja' }, previousMeeting];
const quickContext = {
  promptSettings: {
    defaultId: () => 'general',
    summaryChoice: (id) => ({ summary_template: id }),
    preparedChoices: () => ({ translation: { text: 'formal' }, note: { text: 'actions' } }),
  },
  meetingActive: false,
  quickRecordingBusy: false,
  desktopPreferences: { lastCaptureMode: 'both' },
  locale: 'zh',
  activeWorkspaceId: 'current-workspace',
  BreviaI18n: { defaultMeetingTitle: () => '快速会议' },
  document: { querySelectorAll: () => [], querySelector: () => ({ value: '' }) },
  window: { brevia: { meeting: { list: async () => previousMeetings } } },
  prepareForm: {
    dataset: {},
    querySelector: (selector) =>
      selector === '[data-prepare-error]'
        ? quickError
        : quickInputs.get(selector.match(/name="([^"]+)"/)[1]),
  },
  modelCatalog: [
    { id: 'last-model', stages: ['refined'], kind: 'funasr-nano', languages: ['zh'] },
    { id: 'mixed-model', stages: ['refined'], kind: 'qwen3', languages: ['zh', 'en'] },
    { id: 'translation-model', stages: ['translation'] },
  ],
  modelPaths: new Set(['last-model', 'last-vad', 'translation-model', 'mixed-model', 'silero-vad']),
  defaultRefinedModelId: () => 'mixed-model',
  modelSelection: MS,
  preferredModelsForLanguage: () => ({ segmentation: 'default-segmentation' }),
  startConfiguredRecording: async (payload, mode, agenda, choices) =>
    quickStarts.push({ payload: JSON.parse(JSON.stringify(payload)), mode, choices }),
  meetingTabs: {
    prepare: async () => {
      quickContext.view = 'prepare';
      return true;
    },
    sync() {},
  },
  renderPrepareSelects: (model) => {
    quickContext.selectedModel = model;
  },
  renderCaptureMode: (mode) => {
    quickContext.captureMode = mode;
  },
  showView: async (view) => {
    quickContext.view = view;
  },
  t: (key) => key,
};
runInNewContext(`async ${summaryFn('startQuickRecording')}`, quickContext);
await quickContext.startQuickRecording();
assert.equal(quickStarts.length, 1);
assert.deepEqual(quickStarts[0], {
  payload: { title: '快速会议', ...previousMeeting, summary_template: 'general' },
  mode: 'both',
  choices: quickContext.promptSettings.preparedChoices(),
});
assert.equal(quickContext.view, undefined, '正常快速启动不显示设置页');
assert.equal(
  quickInputs.get('meeting-language').value,
  'old-form-value',
  '快速启动不改尚未提交的设置表单',
);
quickContext.desktopPreferences.lastCaptureMode = 'system';
await quickContext.startQuickRecording();
assert.equal(quickStarts.pop().mode, 'system', '沿用最近成功采集的来源');
quickContext.desktopPreferences.lastCaptureMode = 'both';
previousMeetings = [];
await quickContext.startQuickRecording();
assert.equal(quickStarts[1].payload.language, 'auto');
assert.equal(quickStarts[1].payload.summary_template, 'general');
assert.equal(quickStarts[1].payload.workspace_id, 'current-workspace');
previousMeetings = [previousMeeting];
quickContext.modelPaths.clear();
await quickContext.startQuickRecording();
assert.equal(quickStarts.length, 2, '缺模型时不启动采集');
assert.equal(quickContext.view, 'prepare');
assert.equal(quickContext.selectedModel, 'last-model');
assert.equal(quickInputs.get('summary-template').value, 'general');
assert.equal(quickContext.captureMode, 'both');
assert.equal(quickContext.prepareForm.dataset.segmentationModel, 'last-segmentation');
assert.equal(quickError.hidden, false);
assert.equal(quickContext.quickRecordingBusy, false);
let backgroundPreparationShown = 0;
quickContext.window.brevia.desktop = { show: async () => backgroundPreparationShown++ };
await quickContext.startQuickRecording({ background: true });
assert.equal(backgroundPreparationShown, 1, '后台缺模型时显示主窗口处理准备配置');
assert.equal(quickStarts.length, 2, '显示准备页不能启动第二套采集');
quickContext.modelCatalog = quickContext.modelCatalog.filter((model) => model.id !== 'last-model');
quickContext.window.brevia.nativeAudio = {};
await quickContext.startQuickRecording({ background: true });
assert.equal(
  quickStarts.pop().payload.refined_model_id,
  'mixed-model',
  '历史会议的另一平台模型不进入快速启动',
);
quickContext.modelCatalog.push({
  id: 'last-model',
  stages: ['refined'],
  kind: 'funasr-nano',
  languages: ['zh'],
});
previousMeetings = [{ ...previousMeeting, language: 'auto' }];
await quickContext.startQuickRecording();
assert.equal(
  quickStarts.pop().payload.refined_model_id,
  'mixed-model',
  '快速启动不沿用无法混说的历史模型',
);
previousMeetings = [{ ...previousMeeting, refined_model_id: 'translation-model' }];
await quickContext.startQuickRecording();
assert.equal(
  quickStarts.pop().payload.refined_model_id,
  'mixed-model',
  '历史配置中的非识别模型不进入快速启动',
);
quickContext.modelCatalog.push({
  id: 'qwen3-asr-0.6b-mlx',
  stages: ['refined'],
  kind: 'qwen3',
  languages: ['zh'],
});
previousMeetings = [{ ...previousMeeting, refined_model_id: 'qwen3-asr-0.6b-int8' }];
await quickContext.startQuickRecording();
assert.equal(
  quickStarts.pop().payload.refined_model_id,
  'qwen3-asr-0.6b-mlx',
  '跨平台快速启动保留历史Qwen家族',
);
quickContext.window.brevia.meeting.list = async () => {
  throw new Error('database unavailable');
};
await assert.rejects(quickContext.startQuickRecording(), /database unavailable/);
assert.equal(quickContext.quickRecordingBusy, false, '读配置失败也释放快速入口');
// 组合键使用物理键位，避免 Option 输入特殊字符或不同布局造成不稳定绑定。
const shortcutContext = {};
const shortcutSource = text(components);
const shortcutStart = shortcutSource.indexOf('function desktopShortcutFromEvent(');
runInNewContext(
  shortcutSource.slice(shortcutStart, shortcutSource.indexOf('\n}\n', shortcutStart) + 2),
  shortcutContext,
);
assert.equal(
  shortcutContext.desktopShortcutFromEvent({ code: 'KeyR', altKey: true, metaKey: true }),
  'Alt+Command+R',
);
assert.equal(
  shortcutContext.desktopShortcutFromEvent({ code: 'Digit1', ctrlKey: true, shiftKey: true }),
  'Control+Shift+1',
);
assert.equal(shortcutContext.desktopShortcutFromEvent({ code: 'F24', altKey: true }), 'Alt+F24');
assert.equal(shortcutContext.desktopShortcutFromEvent({ code: 'KeyR', shiftKey: true }), '');
assert.equal(shortcutContext.desktopShortcutFromEvent({ code: 'AltLeft', altKey: true }), '');
assert.equal(shortcutContext.desktopShortcutFromEvent({ code: 'Space', ctrlKey: true }), '');
// 德语/法语键盘以实际字母提供注册值；不能写入 accelerator 的字符回退到物理键。
for (const [event, expected] of [
  [{ key: 'z', code: 'KeyY', ctrlKey: true }, 'Control+Z'],
  [{ key: 'a', code: 'KeyQ', ctrlKey: true, shiftKey: true }, 'Control+Shift+A'],
  [{ key: '®', code: 'KeyR', altKey: true }, 'Alt+R'],
  [{ key: 'Dead', code: 'KeyE', altKey: true }, 'Alt+E'],
  [{ key: 'ф', code: 'KeyA', ctrlKey: true }, 'Control+A'],
  [{ key: 'Process', code: 'KeyA', ctrlKey: true, isComposing: true }, ''],
  [{ key: '1', code: 'Numpad1', ctrlKey: true }, ''],
])
  assert.equal(shortcutContext.desktopShortcutFromEvent(event), expected);
const shortcutMarkupContext = {
  window: { brevia: { platform: 'darwin' } },
  t: (key) => key,
  escapeHtml: (value) => String(value).replaceAll('<', '&lt;'),
  interfaceIcon: () => '<svg></svg>',
};
for (const name of ['desktopShortcutLabel', 'desktopShortcutValue']) {
  const start = shortcutSource.indexOf(`function ${name}(`);
  runInNewContext(
    shortcutSource.slice(start, shortcutSource.indexOf('\n}\n', start) + 2),
    shortcutMarkupContext,
  );
}
assert.equal(shortcutMarkupContext.desktopShortcutLabel('Alt+CommandOrControl+R'), '⌥+⌘+R');
assert.equal(
  (shortcutMarkupContext.desktopShortcutValue('Alt+CommandOrControl+R').match(/<kbd>/g) || [])
    .length,
  3,
);
assert.match(shortcutMarkupContext.desktopShortcutValue(''), /未设置/);
shortcutMarkupContext.window.brevia.platform = 'win32';
assert.equal(shortcutMarkupContext.desktopShortcutLabel('Alt+CommandOrControl+R'), 'Ctrl+Alt+R');
assert.match(shortcutMarkupContext.desktopShortcutValue('Control+<'), /&lt;/);
// 手动开始与快速入口复用相同采集、模型队列及激活路径。
const recordingCalls = [];
const configuredContext = {
  captureModeInputs: (mode) => ({ mic: mode === 'both', system: mode === 'both' }),
  selectedPhoneDevice: () => null,
  selectedMicDeviceId: () => 'selected-mic',
  t: (key) => key,
  breviaClient: {
    start: async (payload, inputs, mic) => {
      recordingCalls.push({ payload, inputs, mic });
      return { id: 'new-recording' };
    },
  },
  promptSettings: { applyPrepared: (mid, choices) => recordingCalls.push({ mid, choices }) },
  activateMeeting: (meeting) => recordingCalls.push(meeting.id),
  queueModelTask: (task, payload, models, choices) => recordingCalls.push({ task, choices }),
  downloadRequiredModels: () => {},
  activateTaskCard: () => {},
  document: { querySelector: () => ({}) },
  showToast: () => {},
};
configuredContext.agendaField = { value: '  Project Mercury  ' };
runInNewContext(
  `${summaryFn('clearSubmittedContext')}
async ${summaryFn('startConfiguredRecording')}`,
  configuredContext,
);
await configuredContext.startConfiguredRecording({ language: 'zh' }, 'both');
assert.deepEqual(JSON.parse(JSON.stringify(recordingCalls[0])), {
  payload: { language: 'zh' },
  inputs: { mic: true, system: true },
  mic: 'selected-mic',
});
assert.equal(recordingCalls[1], 'new-recording');
assert.equal(configuredContext.agendaField.value, '  Project Mercury  ');
await configuredContext.startConfiguredRecording({}, 'both', configuredContext.agendaField.value);
assert.equal(recordingCalls[2].payload.meeting_context, 'Project Mercury');
assert.equal(configuredContext.agendaField.value, '');
configuredContext.agendaField.value = 'Different meeting';
await configuredContext.startConfiguredRecording({}, 'both', 'Previous draft');
assert.equal(configuredContext.agendaField.value, 'Different meeting');
await assert.rejects(configuredContext.startConfiguredRecording({}, 'phone'), /手机端未就绪/);
const prepared = { note: { id: 'actions' }, translation: 'formal' };
await configuredContext.startConfiguredRecording({}, 'both', '', prepared);
assert.deepEqual(recordingCalls.at(-2), { mid: 'new-recording', choices: prepared });
assert.equal(recordingCalls.at(-1), 'new-recording');
configuredContext.breviaClient.start = async () => ({ model_required: ['missing-model'] });
assert.equal(await configuredContext.startConfiguredRecording({}, 'both', '', prepared), null);
assert.deepEqual(
  recordingCalls.at(-1),
  { task: 'meeting.start', choices: prepared },
  '等待模型下载时保留本场提示词选择',
);
// 手机独立录音没有桌面采集源，接管显示不能覆盖上次桌面采集配置。
const activationSource = summaryFn('activateMeeting');
const rememberCaptureSource = activationSource.slice(
  activationSource.indexOf('  const inputs = breviaClient?.state.inputs;'),
  activationSource.lastIndexOf('\n}'),
);
for (const [inputs, expected] of [
  [null, null],
  [{ mic: false, system: false }, null],
  [{ mic: true, system: false }, 'mic'],
  [{ mic: false, system: true }, 'system'],
  [{ mic: true, system: true }, 'both'],
  [{ mic: false, system: false, phone: 'phone-id' }, 'phone'],
]) {
  const captured = [];
  runInNewContext(rememberCaptureSource, {
    breviaClient: { state: { inputs } },
    window: {
      brevia: {
        desktop: {
          rememberCapture: async ({ mode }) => {
            captured.push(mode);
            return { lastCaptureMode: mode };
          },
        },
      },
    },
    showToast: (message) => assert.fail(message),
  });
  assert.deepEqual(captured, expected ? [expected] : []);
}
const summaryConst = (decl) => {
  const start = summaryAppSource.indexOf(decl);
  return summaryAppSource.slice(start, summaryAppSource.indexOf(';', start) + 1);
};
const changelogContext = {
  locale: 'zh',
  whatsNewCopy: localeContext.window.BreviaLocaleData.appCopy.whatsNewCopy,
  escapeHtml: (value) =>
    String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;'),
  whatsNewLog: [
    {
      version: '1.2.2',
      date: '2026-10-02',
      current: true,
      previousVersion: '1.2.1',
      zh: { summary: '中文摘要', what: [{ text: '<新增>', commit: '4b1f51e' }] },
      en: { summary: 'English summary', what: [{ text: 'New feature', commit: '4b1f51e' }] },
      contributors: [{ login: 'Sousukes', pr: 4 }],
    },
    { version: '1.2.1', en: { fixed: ['Legacy entry'] } },
  ],
};
const refinementProgressContext = {
  refinementCard: { dataset: {}, querySelector: () => ({ textContent: '' }) },
  refinementPercent: { textContent: '' },
  renderTaskProgressLabel: componentContext.renderTaskProgressLabel,
  refinementBar: { style: {} },
  refinementMeetingTitle: '',
  refinementCardDismissed: false,
  refinementDismissTimer: null,
  clearTimeout() {},
  t: (label) => label,
  revealTaskCard() {},
  syncTaskCardStack() {},
  setTaskCardTask(card, _task, meetingId) {
    card.dataset.meetingId = meetingId;
  },
};
runInNewContext(summaryFn('showRefinementProgress'), refinementProgressContext);
refinementProgressContext.showRefinementProgress(0, 0, 'Meeting', 'one', '准备精修');
let lastRefinementRatio = 0;
for (const percent of [10, 40, 20, 95, 100]) {
  refinementProgressContext.showRefinementProgress(
    percent,
    100,
    'Meeting',
    undefined,
    '分析说话人',
  );
  const ratio = Number(refinementProgressContext.refinementCard.dataset.completed) / 100;
  assert.ok(
    ratio >= lastRefinementRatio && ratio < 1,
    'progress never goes backwards or finishes before refinement.ready',
  );
  lastRefinementRatio = ratio;
}
assert.match(refinementProgressContext.refinementPercent.innerHTML, /Meeting/);
assert.match(refinementProgressContext.refinementPercent.innerHTML, /99%/);
refinementProgressContext.showRefinementProgress(0, 0, 'Next', 'two', '准备精修');
assert.equal(
  refinementProgressContext.refinementBar.style.transform,
  'scaleX(0)',
  'a new refinement resets progress',
);
const refinementHandlers = {},
  refinementActions = [];
const refinementEventsContext = {
  currentMeetingDetail: { id: 'none' },
  promptSettings: { scenario: () => undefined },
  window: {
    brevia: {
      on: (type, handler) => {
        refinementHandlers[type] = handler;
      },
      meeting: { get: async ({ meeting_id }) => ({ id: meeting_id }) },
    },
  },
  refinementCard: { dataset: { meetingId: 'current' } },
  refinementMeetingTitle: '',
  breviaClient: { state: { selectedMeetingId: 'none' } },
  showRefinementProgress() {
    refinementActions.push('progress');
  },
  hideRefinementProgress() {
    refinementActions.push('cancel');
  },
  showRefinementComplete() {
    refinementActions.push('ready');
  },
  syncBackendMeeting() {},
  refreshBackendMeetings() {},
  async translateRefinedTranscript() {},
};
runInNewContext(
  summaryAppSource.slice(
    summaryAppSource.indexOf("  window.brevia.on('refinement.progress'"),
    summaryAppSource.indexOf("  window.brevia.on('summary.started'"),
  ),
  refinementEventsContext,
);
for (const type of ['progress', 'cancelled', 'ready'])
  await refinementHandlers[`refinement.${type}`]({ meeting_id: 'old' });
assert.deepEqual(
  refinementActions,
  [],
  'late events from another meeting cannot change the progress card',
);
for (const type of ['progress', 'cancelled', 'ready'])
  await refinementHandlers[`refinement.${type}`]({ meeting_id: 'current' });
assert.deepEqual(
  refinementActions,
  ['progress', 'cancel', 'ready'],
  'the current meeting still updates and completes',
);
runInNewContext(summaryFn('renderWhatsNewList'), changelogContext);
for (const code of ['zh', 'en']) {
  changelogContext.locale = code;
  const rendered = changelogContext.renderWhatsNewList();
  assert.ok(rendered.includes(code === 'zh' ? '中文摘要' : 'English summary'));
  assert.ok(rendered.includes(`/commit/4b1f51e`));
  assert.ok(rendered.includes('/compare/v1.2.1...v1.2.2'));
  assert.ok(rendered.includes(changelogContext.whatsNewCopy[code].contributors));
  assert.ok(rendered.includes('https://github.com/Sousukes'));
  assert.ok(rendered.includes('/pull/4'));
  assert.match(rendered, /<details class="whatsnew-entry" data-modal-detail="[^"]+"><summary>/);
  assert.ok(rendered.includes('Legacy entry'));
  assert.ok(!rendered.includes('<新增>'));
}
// 逐段保存只有真实成功后退出；失败、缺桥接和空内容保留同一份草稿。
const transcriptToasts = [],
  transcriptWrites = [];
const transcriptMeeting = {
  id: 'meeting',
  segments: [
    { id: 'one', text: 'Original' },
    { id: 'two', text: 'Other' },
  ],
};
const transcriptContext = {
  currentMeetingDetail: transcriptMeeting,
  uiData: {
    detail: {
      transcriptEditing: true,
      transcriptDraft: { one: 'Updated' },
      transcriptSaveState: 'dirty',
    },
  },
  latestTranscriptSegments: (meeting) => ({ segments: meeting.segments }),
  t: (value) => value,
  CSS: { escape: (value) => value },
  document: { querySelector: () => ({ focus() {} }) },
  renderMeetingDetail() {},
  applyBackendDetail(meeting) {
    transcriptContext.currentMeetingDetail = meeting;
  },
  showToast: (message) => transcriptToasts.push(message),
  window: {
    brevia: {
      segment: {
        saveText: async (data) => {
          transcriptWrites.push(data);
          return transcriptMeeting;
        },
      },
    },
  },
};
runInNewContext('async ' + summaryFn('saveDetailTranscriptEdits'), transcriptContext);
await transcriptContext.saveDetailTranscriptEdits();
assert.equal(transcriptContext.uiData.detail.transcriptEditing, false);
assert.equal(transcriptWrites.length, 1);
assert.equal(
  JSON.stringify(transcriptWrites[0].segments),
  JSON.stringify([{ segment_id: 'one', text: 'Updated' }]),
);
let resolveTranscript;
transcriptContext.uiData.detail = {
  transcriptEditing: true,
  transcriptDraft: { one: 'Keep me' },
  transcriptSaveState: 'dirty',
};
transcriptContext.window.brevia.segment.saveText = () =>
  new Promise((resolve) => {
    resolveTranscript = resolve;
  });
const transcriptPending = transcriptContext.saveDetailTranscriptEdits();
assert.equal(transcriptContext.uiData.detail.transcriptEditing, true);
assert.equal(transcriptContext.uiData.detail.transcriptSaveState, 'saving');
assert.equal(transcriptContext.uiData.detail.transcriptDraft.one, 'Keep me');
await transcriptContext.saveDetailTranscriptEdits();
resolveTranscript(undefined);
await transcriptPending;
assert.equal(transcriptContext.uiData.detail.transcriptSaveState, 'failed');
assert.equal(transcriptContext.uiData.detail.transcriptDraft.one, 'Keep me');
transcriptContext.window.brevia = undefined;
await transcriptContext.saveDetailTranscriptEdits();
assert.equal(transcriptContext.uiData.detail.transcriptEditing, true);
assert.equal(transcriptContext.uiData.detail.transcriptDraft.one, 'Keep me');
transcriptContext.uiData.detail.transcriptDraft.one = '   ';
await transcriptContext.saveDetailTranscriptEdits();
assert.equal(transcriptContext.uiData.detail.transcriptErrors.one, '字幕内容不能为空');
transcriptContext.uiData.detail.transcriptDraft = { stale: 'Retain stale revision text' };
await transcriptContext.saveDetailTranscriptEdits();
assert.equal(transcriptContext.uiData.detail.transcriptSaveState, 'failed');
assert.equal(transcriptContext.uiData.detail.transcriptDraft.stale, 'Retain stale revision text');
transcriptContext.uiData.detail.transcriptDraft = { one: 'Original' };
await transcriptContext.saveDetailTranscriptEdits();
assert.equal(
  transcriptContext.uiData.detail.transcriptEditing,
  false,
  'unchanged save does not require the bridge',
);
// 升级浮窗复用完整日志，只展开实际安装版本，缺少该版本时不可冒充最新版本。
runInNewContext(summaryFn('compareVersions'), changelogContext);
assert.ok(changelogContext.renderWhatsNewList('1.2.1').includes('is-current'));
assert.ok(!changelogContext.renderWhatsNewList('1.2.1').includes('v1.2.2'));
assert.ok(
  changelogContext.renderWhatsNewList('9.0.0').includes(changelogContext.whatsNewCopy.en.empty),
);
changelogContext.locale = 'fr';
assert.ok(changelogContext.renderWhatsNewList('1.2.2').includes('English summary'));
const upgradeOpens = [],
  upgradeTimers = [];
let seenVersion = null;
const upgradeContext = {
  installedAppVersion: '1.3.1',
  whatsNewRetryTimer: undefined,
  whatsNewReady: true,
  whatsNewShown: false,
  onboardingPage: undefined,
  activeModal: undefined,
  meetingActive: false,
  pageTransition: false,
  localStorage: {
    getItem: () => seenVersion,
    setItem: (_, version) => {
      seenVersion = version;
    },
  },
  document: { querySelector: () => null },
  clearTimeout() {},
  setTimeout: (action) => {
    upgradeTimers.push(action);
    return 1;
  },
  openModal: (kind) => upgradeOpens.push(kind),
};
runInNewContext(summaryFn('compareVersions'), upgradeContext);
runInNewContext(summaryFn('maybeShowWhatsNew'), upgradeContext);
runInNewContext(summaryFn('markWhatsNewSeen'), upgradeContext);
upgradeContext.maybeShowWhatsNew();
assert.equal(seenVersion, '1.3.1');
assert.equal(upgradeOpens.length, 0, 'first install only records the version');
for (const version of ['1.3.1', '2.0.0']) {
  seenVersion = version;
  upgradeContext.maybeShowWhatsNew();
  assert.equal(upgradeOpens.length, 0, 'same version and downgrade do not show a popup');
}
seenVersion = '1.2.0';
for (const blocker of [
  'whatsNewReady',
  'onboardingPage',
  'activeModal',
  'meetingActive',
  'pageTransition',
]) {
  const original = upgradeContext[blocker];
  upgradeContext[blocker] = blocker === 'whatsNewReady' ? false : true;
  upgradeContext.maybeShowWhatsNew();
  assert.equal(upgradeOpens.length, 0, 'upgrade must wait for ' + blocker);
  upgradeContext[blocker] = original;
}
upgradeContext.maybeShowWhatsNew();
upgradeContext.maybeShowWhatsNew();
for (const retry of upgradeTimers) retry();
assert.deepEqual(
  upgradeOpens,
  ['upgrade-log'],
  'one popup per session even after repeated retries',
);
upgradeContext.markWhatsNewSeen();
assert.equal(seenVersion, '1.3.1');
upgradeContext.whatsNewShown = false;
upgradeContext.maybeShowWhatsNew();
assert.equal(upgradeOpens.length, 1, 'read flag prevents reopening next session');
upgradeContext.localStorage.getItem = () => {
  throw new Error('storage unavailable');
};
upgradeContext.whatsNewShown = false;
upgradeContext.maybeShowWhatsNew();
assert.equal(upgradeContext.whatsNewShown, true, 'storage errors never loop or block startup');
// 模型库每个模型的长描述必须覆盖全部 8 种界面语言，统一从 i18n-data.js 读取，
// 缺语种会静默回退英文（es 曾长期只有 zh/en）。
const modelLibraryBackground = localeContext.window.BreviaLocaleData.appCopy.modelLibraryBackground;
const modelLibraryDescriptionIds = [
  'eres2net-base-3dspeaker-zh',
  'funasr-nano-int8',
  'hy-mt2-1.8b-q4km',
  'pyannote-segmentation-3.0',
  'qwen3-asr-0.6b-int8',
  'silero-vad',
];
assert.deepEqual(
  Object.keys(modelLibraryBackground).sort(),
  ['de', 'en', 'es', 'fr', 'ja', 'ko', 'ru', 'zh'],
  'model library descriptions must cover all eight locales',
);
for (const code of Object.keys(modelLibraryBackground)) {
  assert.deepEqual(
    Object.keys(modelLibraryBackground[code]).sort(),
    modelLibraryDescriptionIds,
    `modelLibraryBackground.${code} 与 en 的键集必须一致`,
  );
}
const summaryNodes = {
  '.modal-title h2': { textContent: '' },
  '.modal-title p': { textContent: '' },
  '.modal-body': { innerHTML: '' },
};
const summaryContext = {
  pendingModelSaves: new Set(),
  BreviaI18n: meetingLanguages.window.BreviaI18n,
  document: { addEventListener() {} },
  locale: 'zh',
  t: (value) => localeContext.window.BreviaLocaleData.catalog.zh.labels[value] || value,
  summaryModelCopy: localeContext.window.BreviaLocaleData.appCopy.summaryModelCopy,
  aiOnboardingCopy: localeContext.window.BreviaLocaleData.appCopy.aiOnboardingCopy,
  aiOnboardingDemoCopy: localeContext.window.BreviaLocaleData.appCopy.aiOnboardingDemoCopy,
  aiOnboardingSummaryDemoCopy:
    localeContext.window.BreviaLocaleData.appCopy.aiOnboardingSummaryDemoCopy,
  modelLabels: localeContext.window.BreviaLocaleData.appCopy.modelLabels,
  builtinModelIntro: { 'qwen3.5-2b-q4km': { zh: '质量与速度均衡' } },
  asrCopy: asrCopyData,
  renderModelLibraryRatings: () => '<span>质量：极高 · 速度：均衡</span>',
  formatBytes: (bytes) => `${bytes}B`,
  structuredClone,
  modelDownloads: new Map(),
  summaryConfigDraft: null,
  modelConfigSecrets: new WeakMap(),
  onboardingOnlineProvider: false,
  onboardingBuiltinProvider: false,
  chinaModelSourceToggle: () => '<input data-china-model-source />',
  settingsModal: {
    classList: { contains: () => false },
    querySelector: (selector) => summaryNodes[selector],
  },
  replaceModalBody: (_kind, markup) => (summaryNodes['.modal-body'].innerHTML = markup),
};
runInNewContext(`${text(components)}\nthis.escapeHtml = escapeHtml;`, summaryContext);
assert.equal(
  summaryContext.formatSpeakerName({ name: 'Unknown speaker', unidentified: true }),
  '说话人',
);
assert.equal(summaryContext.formatSpeakerName('spk-1'), '说话人 1');
assert.equal(summaryContext.formatSpeakerName({ id: 'spk-2', name: 'spk-9' }), 'spk-9');
assert.equal(summaryContext.formatSpeakerName({ id: 'live-abc', name: 'spk-2' }), '说话人 2');
assert.equal(summaryContext.formatSpeakerName('Unknown speaker'), 'Unknown speaker');
assert.match(
  summaryContext.renderSpeakerAvatar({ id: 'spk-1', name: 'Unknown speaker', unidentified: true }),
  /data-speaker-color="unknown"/,
);
// escapeHtml 是所有模型名/会议名/用户文本进 innerHTML 的唯一出口，它就是 XSS 边界。
// 只断言「源码里调用了 escapeHtml」不说明它真的转义。
assert.equal(
  summaryContext.escapeHtml('<img src=x onerror=alert(1)>'),
  '&lt;img src=x onerror=alert(1)&gt;',
);
assert.doesNotMatch(summaryContext.escapeHtml('<script>alert(1)</script>'), /[<>]/);
assert.equal(
  summaryContext.escapeHtml('a & b'),
  'a &amp; b',
  '& 必须先于其它字符被转义，且只转一次',
);
assert.equal(summaryContext.escapeHtml(`"quoted" 'single'`), '&quot;quoted&quot; &#39;single&#39;');
assert.equal(summaryContext.escapeHtml(null), '', 'null 渲染为空串而不是 "null"');
assert.equal(summaryContext.escapeHtml(undefined), '');
assert.equal(summaryContext.escapeHtml(0), '0', '0 不能被 ?? 吞掉');
assert.equal(summaryContext.escapeHtml(false), 'false');
// 图片地址、链接地址与行内代码只能按文本渲染，不能被下一轮 Markdown 替换改成属性。
assert.equal(
  summaryContext.renderMarkdown('![a](https://img/[x](https://evil onerror=alert))'),
  '<p><img src="https://img/[x](https://evil onerror=alert" alt="a" />)</p>',
);
assert.equal(
  summaryContext.renderMarkdown('[**a & b**](https://host/`foo`)'),
  '<p><a href="https://host/`foo`" target="_blank" rel="noopener"><strong>a &amp; b</strong></a></p>',
);
assert.equal(
  summaryContext.renderMarkdown('`[x](https://host)` *text* **strong** *'),
  '<p><code>[x](https://host)</code> <em>text</em> <strong>strong</strong> *</p>',
);
assert.equal(summaryContext.renderMarkdown('**'), '<p>**</p>');
assert.equal(
  summaryContext.renderMarkdown('[x](javascript:alert) <img src=x onerror=alert>'),
  '<p><a href="#" target="_blank" rel="noopener">x</a> &lt;img src=x onerror=alert&gt;</p>',
);
// 时间引用只在纪要正文内变成回听按钮，不吞掉普通括号、链接或代码。
{
  const rendered = summaryContext.renderSummaryDocument(
    '# 回听\n- 决定 [00:00 · 00:10]\n- 交付〔01:02 · 01:30〕\n- 长会议 [1:02:03]',
  );
  assert.deepEqual(
    [...rendered.matchAll(/data-summary-seek="(\d+)"/g)].map((match) => Number(match[1])),
    [0, 10, 62, 90, 3723],
  );
  assert.equal((rendered.match(/class="summary-time"/g) || []).length, 5);
  for (const value of [
    '[普通注释]',
    '[00:60]',
    '[1:60:00]',
    '[00:10 · 未确认]',
    '〔00:99〕',
    '`[00:10]`',
    '```\n[00:10]\n```',
    '[00:10](https://example.com)',
  ]) {
    const markup = summaryContext.renderSummaryDocument(value);
    assert.doesNotMatch(markup, /data-summary-seek=/, value);
    assert.match(markup, /普通注释|00:60|1:60:00|未确认|00:99|00:10/, value);
  }
  assert.doesNotMatch(summaryContext.renderMarkdown('[00:10]'), /data-summary-seek=/);
}
// 说话人颜色跨字符串／对象和重绘保持一致，显示文字仍需要转义。
{
  const render = summaryContext.renderSpeakerAvatar;
  const palette = new Map();
  const distinct = ['A', 'G', 'M', 'S', 'Y', 'e', 'k'].map((name) => render(name, palette));
  assert.equal(new Set(distinct).size, 7);
  assert.equal(render('A', palette), distinct[0]);
  assert.match(render(''), /data-speaker-color="unknown"/);
  const first = render('陈');
  const second = render('林');
  assert.equal(first, render({ name: '陈' }));
  assert.equal(first, render('陈'));
  assert.match(first, /data-speaker-color="[0-5]"/);
  assert.notEqual(
    first.match(/data-speaker-color="([0-5])"/)[1],
    second.match(/data-speaker-color="([0-5])"/)[1],
  );
  assert.match(render('<img src=x>'), /<svg/);
  assert.doesNotMatch(render('<img src=x>'), /<img/);
  assert.match(render('😀小陈'), /<svg/);
  assert.equal(
    render({ id: 'stable-speaker', name: '陈' }),
    render({ id: 'stable-speaker', name: '林' }),
  );
}
// 关闭搜索、修改查询和较新请求都必须使旧响应失效，旧错误也不能关闭新结果。
{
  let resolveSearch, rejectSearch;
  const panel = {
    hidden: true,
    innerHTML: '',
    open: false,
    style: {},
    offsetWidth: 460,
    offsetHeight: 480,
    replaceChildren() {
      this.innerHTML = '';
    },
    matches: () => panel.open,
    showPopover() {
      this.open = true;
    },
    hidePopover() {
      this.open = false;
    },
  };
  const searchAnchor = {
    getBoundingClientRect: () => ({ left: 66, right: 268, top: 280, bottom: 310 }),
  };
  const scheduled = new Set();
  const searchContext = {
    homeResults: { hidden: true },
    locale: 'en',
    BreviaI18n: { localeTag: () => 'en-US' },
    activeLibraryNav: 'all-meetings',
    activeView: 'detail',
    searchRequestId: 0,
    meetingSearch: { value: 'old', closest: () => searchAnchor },
    meetingSearchClear: {},
    searchResultsPanel: panel,
    searchDebounceTimer: undefined,
    BreviaMotion: { cancel() {} },
    window: {
      innerWidth: 800,
      innerHeight: 600,
      clearTimeout(fn) {
        scheduled.delete(fn);
      },
      setTimeout(fn) {
        scheduled.add(fn);
        return fn;
      },
      brevia: {
        meeting: {
          search: () =>
            new Promise((resolve, reject) => {
              resolveSearch = resolve;
              rejectSearch = reject;
            }),
        },
      },
    },
    t: (key) => key,
    escapeHtml: summaryContext.escapeHtml,
    showToast: () => assert.fail('stale errors must not show a toast'),
  };
  runInNewContext(
    [
      'scheduleMeetingSearch',
      'highlightSearchMatch',
      'updateSearchPopup',
      'closeSearchPopup',
      'positionSearchPopup',
      'positionFloating',
    ]
      .map((name) => `${name === 'updateSearchPopup' ? 'async ' : ''}${summaryFn(name)}`)
      .join('\n'),
    searchContext,
  );
  let pending = searchContext.updateSearchPopup();
  searchContext.closeSearchPopup();
  resolveSearch([]);
  await pending;
  assert.equal(panel.hidden, true);
  searchContext.closeSearchPopup();
  assert.equal(scheduled.size, 0, 'closing the popup also cancels the pending debounce');
  pending = searchContext.updateSearchPopup();
  searchContext.meetingSearch.value = 'new';
  searchContext.scheduleMeetingSearch();
  resolveSearch([]);
  await pending;
  assert.equal(panel.hidden, true);
  pending = searchContext.updateSearchPopup();
  const staleError = rejectSearch;
  const newest = searchContext.updateSearchPopup();
  resolveSearch([
    { id: 'result', title: 'New meeting', created_at: '2026-03-04T12:00:00', duration_ms: 120000 },
  ]);
  await newest;
  staleError(new Error('old search failed'));
  await pending;
  assert.equal(panel.hidden, false);
  assert.match(panel.innerHTML, /Mar 4 · 2 分钟/);
  assert.equal(panel.open, true, '搜索结果进入顶层，不能被窄导航容器裁剪');
  assert.equal(panel.style.left, '66px');
  assert.equal(panel.style.top, '112px', '空间不足时保持浮层位于视口内');
  searchContext.window.innerWidth = 500;
  searchContext.positionSearchPopup();
  assert.equal(panel.style.left, '32px', '调整窗口后重新限制浮层右边界');
  searchContext.closeSearchPopup();
  assert.equal(panel.open, false, '关闭搜索时必须同步移除顶层浮窗');
}
{
  let pop;
  const popoverContext = {
    locale: 'en',
    aiAssistCopy: localeContext.window.BreviaLocaleData.appCopy.aiAssistCopy,
    escapeHtml: summaryContext.escapeHtml,
    window: { innerWidth: 1280 },
    document: {
      querySelector: () => pop,
      createElement: () => ({
        dataset: {},
        style: {},
        addEventListener(_type, handler) {
          this.click = handler;
        },
        remove() {
          if (pop === this) pop = null;
        },
      }),
      body: {
        append: (node) => {
          pop = node;
        },
      },
      addEventListener: () => assert.fail('opening a popover must not add a global listener'),
    },
    setTimeout: (fn) => fn(),
  };
  runInNewContext(summaryFn('openAiAssistPopover'), popoverContext);
  for (let index = 0; index < 3; index++) {
    popoverContext.openAiAssistPopover({
      getBoundingClientRect: () => ({ bottom: 10, right: 100 }),
    });
    pop.click({ target: { closest: (selector) => selector === '[data-ai-assist-later]' } });
    assert.equal(pop, null);
  }
}
// 自定义纪要可以只有正文，也可以在标题前放置带依据的概述。
assert.match(summaryContext.renderSummaryDocument('没有标题的正文'), /没有标题的正文/);
assert.match(
  summaryContext.renderSummaryDocument('开头结论\n# 标题\n正文'),
  /开头结论.*<h1>标题<\/h1>/s,
);
assert.equal(summaryContext.renderSummaryDocument(null), '');
assert.match(
  summaryContext.renderSummaryDocument('~~~sh\n# 保留脚本注释\necho ok\n~~~\n## 结果'),
  /<pre><code># 保留脚本注释\necho ok<\/code><\/pre>.*<h2>结果<\/h2>/s,
);
assert.doesNotMatch(
  summaryContext.renderMeetingSummary({ generating: true }),
  /data-generate-summary/,
);
const partialSummary = summaryContext.renderMeetingSummary({
  generating: true,
  progress: {
    stage: 'summary.extracting',
    parts_done: 1,
    parts_total: 3,
    preview: ['<script>alert(1)</script>'],
  },
});
assert.doesNotMatch(partialSummary, /1\/3/);
assert.equal(
  summaryContext.summaryProgressText({
    stage: 'summary.extracting',
    parts_done: 1,
    parts_total: 3,
  }),
  '正在整理片段 · 1/3',
);
assert.match(partialSummary, /&lt;script&gt;/);
assert.doesNotMatch(partialSummary, /<script>|data-copy-summary|data-open-summary-edit/);
{
  const progress = {
    stage: 'summary.generating',
    draft_summary: {
      markdown:
        '## 摘要\n- 完整正文 [00:10]\n## 行动项\n- 复核 <script> ![图](https://example.test/)',
      language: 'ar',
      claims: [{ kind: 'cause', text: '未核对的原因' }],
    },
  };
  const preview = summaryContext.renderMeetingSummary({ generating: true, progress });
  assert.match(preview, /data-summary-in-progress lang="ar" dir="rtl"/);
  assert.match(preview, /<h2>摘要<\/h2>.*完整正文.*<h2>行动项<\/h2>.*复核 &lt;script&gt;/s);
  assert.doesNotMatch(preview, /data-summary-seek|data-evidence|未核对的原因|<img|<script>/);
  const saved = summaryContext.renderMeetingSummary({
    markdown: '旧稿 [00:08]',
    generating: true,
    progress,
  });
  assert.match(saved, /旧稿.*data-summary-seek="8"/);
  assert.doesNotMatch(saved, /data-summary-in-progress|完整正文|dir="rtl"/);
  assert.doesNotMatch(
    summaryContext.renderMeetingSummary({ progress }),
    /完整正文|data-summary-in-progress/,
  );
}
for (const markdown of ['', '# 已有纪要']) {
  detailTabbarContext.detailActiveTab = 'summary';
  detailTabbarContext.uiData.detail.summary = { markdown, generating: true };
  const generating =
    detailTabbarContext.renderDetailTabbar() +
    summaryContext.renderMeetingSummary({ markdown, generating: true });
  assert.equal((generating.match(/正在生成会议纪要/g) || []).length, 1);
  assert.equal((generating.match(/class="loading-spinner" aria-hidden="true"/g) || []).length, 1);
  assert.equal((generating.match(/disabled aria-busy="true"/g) || []).length, 1);
  assert.ok(!generating.includes(componentContext.interfaceIcon('ai')), '生成中使用共用进度环');
  detailTabbarContext.uiData.detail.summary.generating = false;
  assert.doesNotMatch(detailTabbarContext.renderDetailTabbar(), /loading-spinner|aria-busy="true"/);
}
// 三个页面只保留一套公共操作；隐藏页面的草稿不改变当前页的按钮。
for (const scope of ['notes', 'transcript', 'summary']) {
  detailTabbarContext.detailActiveTab = scope;
  const d = detailTabbarContext.uiData.detail;
  Object.assign(d, {
    hasRefined: false,
    refinedMode: 'timestamps',
    transcriptVersion: 'refined',
    notesEditing: false,
    transcriptEditing: false,
    summaryEditing: false,
    transcriptEditable: true,
    summary: { markdown: '# 纪要' },
  });
  const header = detailTabbarContext.renderDetailTabbar();
  assert.equal((header.match(/class="detail-content-toolbar"/g) || []).length, 1);
  assert.match(header, new RegExp('id="detail-tab-' + scope + '" role="tab" aria-selected="true"'));
  d[scope + 'Editing'] = true;
  const editing = detailTabbarContext.renderDetailTabbar();
  assert.doesNotMatch(editing, /data-copy-summary|data-regenerate-summary|data-refine-more/);
  assert.match(editing, /取消<\/button>/);
  assert.match(editing, /保存<\/button>/);
}
detailTabbarContext.detailActiveTab = 'summary';
detailTabbarContext.uiData.detail.notesEditing = true;
detailTabbarContext.uiData.detail.summaryEditing = false;
assert.doesNotMatch(detailTabbarContext.renderDetailTabbar(), /data-notes-save/);
detailTabbarContext.uiData.detail.summary = {};
assert.doesNotMatch(
  detailTabbarContext.renderDetailTabbar(),
  /data-save-state="saved"/,
  '尚未生成纪要时不宣称已保存',
);
assert.doesNotMatch(
  summaryContext.renderMeetingSummary({ markdown: '# 纪要' }),
  /summary-head|data-open-summary-edit|data-regenerate-summary/,
  '纪要正文不再创建重复工具行',
);
assert.match(
  summaryContext.renderMeetingSummary({ markdown: '# ملخص الاجتماع', language: 'ar' }),
  /class="summary-body[^"]*" lang="ar" dir="rtl"/,
);

runInNewContext(
  `${providerSource}\n${summaryFn('summaryProviderLabel')}${summaryFn('providerEntry')}${summaryFn('builtinModelDownloadState')}${summaryFn('builtinModelPicker')}${summaryFn('builtinModelEmptyState')}${summaryConst('const RECOMMENDED_BUILTIN_MODEL_ID = ')}${summaryFn('renderModelConfigFields')}${summaryFn('renderModelConfigForm')}${summaryFn('renderSummaryModelForm')}${summaryFn('renderAiSettingsExample')}${summaryFn('advanceAiSettingsExample')}${summaryFn('operateAiSettingsExample')}${summaryFn('renderAiSettingsTabs')}${summaryFn('currentProfile')}${summaryFn('profilePicker')}${summaryFn('renderAiServiceChoice')}${summaryFn('renderModelEditor')}${summaryFn('renderSummaryModelModal')}`,
  summaryContext,
);
// 设置预览使用固定会议数据，循环与手动采纳都只影响当前示例。
{
  const example = {
    dataset: { initialStage: 'request', stage: 'request' },
    querySelector(selector) {
      return {
        focus() {
          example.focused = selector;
        },
      };
    },
  };
  const click = (action) =>
    summaryContext.operateAiSettingsExample({
      dataset: { aiExampleAction: action },
      closest: () => example,
    });
  click('request');
  assert.equal(example.dataset.stage, 'suggested');
  click('accept');
  assert.equal(example.dataset.stage, 'written');
  assert.equal(example.focused, '[data-example-saved]');
  summaryContext.advanceAiSettingsExample(example);
  assert.equal(example.dataset.stage, 'request');
  for (const [mode, stage] of [
    ['quiet', 'request'],
    ['assist', 'suggested'],
    ['auto', 'written'],
  ]) {
    summaryContext.aiAssistConfigDraft = { proactivity: mode };
    assert.ok(
      summaryContext.renderAiSettingsExample('ai-assist').includes(`data-stage="${stage}"`),
    );
  }
  for (const code of Object.keys(localeContext.window.BreviaLocaleData.onboardingMotionCopy)) {
    summaryContext.locale = code;
    const sample = summaryContext.aiOnboardingSummaryDemoCopy[code];
    const html = summaryContext.renderAiSettingsExample('summary-model');
    assert.ok(html.includes(summaryContext.escapeHtml(sample.decision)));
    assert.ok(html.includes(summaryContext.escapeHtml(sample.actions[0])));
    assert.ok(html.includes('00:12') && html.includes('00:24'));
    assert.doesNotMatch(html, /data-ai-example-action="replay"/);
  }
  summaryContext.window = localeContext.window;
  for (const enabled of [true, false]) {
    const capsule = summaryContext.renderCapsuleExample(enabled);
    assert.ok(capsule.includes(`data-enabled="${enabled}"`));
    assert.doesNotMatch(capsule, /<button|data-action=/);
  }
  summaryContext.locale = 'zh';
}
const summaryCatalogModels = [
  { id: 'qwen3.5-2b-q4km', name: 'Qwen 3.5 2B', kind: 'llama-chat', size_bytes: 100 },
  { id: 'qwen3.5-4b-q4km', name: 'Qwen 3.5 4B', kind: 'llama-chat' },
  { id: 'whisper-large-v3', name: 'Whisper', kind: 'asr' },
];
const renderSummaryModal = (provider, { providers = {}, installed = [] } = {}) => {
  summaryContext.modelCatalog = summaryCatalogModels;
  summaryContext.modelPaths = new Map(installed.map((id) => [id, `/tmp/${id}`]));
  summaryContext.summaryConfig = { version: 2, provider, providers };
  summaryContext.summaryConfigDraft = null;
  summaryContext.selectedBuiltinModel = '';
  summaryContext.renderSummaryModelModal();
  return summaryNodes['.modal-body'].innerHTML;
};
summaryContext.onboardingBuiltinProvider = true;
let onboardingSummaryHtml = renderSummaryModal('built-in');
assert.doesNotMatch(onboardingSummaryHtml, /data-summary-enabled|data-china-model-source/);
assert.match(onboardingSummaryHtml, /name="provider" value="built-in"/);
assert.match(onboardingSummaryHtml, /class="model-editor"[^>]*popover="auto"/);
assert.match(onboardingSummaryHtml, /name="ai-service-way" value="built-in" checked/);
assert.match(onboardingSummaryHtml, /name="ai-service-way" value="online"/);
assert.equal(summaryNodes['.modal-title h2'].textContent, 'AI 会议纪要');
assert.equal(
  summaryNodes['.modal-title p'].textContent,
  '会议结束后，AI 自动把整场对话整理成会议纪要及待办事项。',
);
assert.match(onboardingSummaryHtml, /data-download-model="qwen3\.5-2b-q4km"/);
assert.match(
  onboardingSummaryHtml,
  /data-flow-select-choice="model" data-value="qwen3\.5-4b-q4km"/,
);
assert.match(onboardingSummaryHtml, /type="submit" disabled/);
summaryContext.modelDownloads.set('qwen3.5-2b-q4km', { received: 50, total: 100 });
onboardingSummaryHtml = renderSummaryModal('built-in');
assert.match(onboardingSummaryHtml, /data-config-model-download disabled/);
assert.match(onboardingSummaryHtml, /50%/);
summaryContext.modelDownloads.clear();
onboardingSummaryHtml = renderSummaryModal('built-in', { installed: ['qwen3.5-2b-q4km'] });
assert.doesNotMatch(onboardingSummaryHtml, /type="submit" disabled/);
assert.match(onboardingSummaryHtml, /data-config-model-download hidden/);
summaryContext.onboardingBuiltinProvider = false;
let summaryHtml = renderSummaryModal('built-in', { installed: ['qwen3.5-2b-q4km'] });
// 已安装模型优先选中，未安装模型仍可选择并下载。
assert.match(summaryHtml, /data-flow-select-choice="model" data-value="qwen3\.5-2b-q4km"/);
assert.match(summaryHtml, /data-flow-select-choice="model" data-value="qwen3\.5-4b-q4km"/);
assert.match(summaryHtml, /data-flow-select-choice="summary-language" data-value="ar"/);
assert.match(summaryHtml, /name="summary-strategy" value="whole"/);
assert.match(summaryHtml, /data-flow-select-choice="summary-strategy" data-value="segmented"/);
assert.doesNotMatch(
  summaryHtml,
  /data-download-summary-model/,
  'no download button inside feature settings',
);
assert.match(summaryHtml, /data-open-models-from-config/);
assert.match(summaryHtml, /质量与速度均衡/);
assert.doesNotMatch(summaryHtml, /whisper-large-v3/);
assert.match(summaryHtml, /name="model" value="qwen3\.5-2b-q4km"/);
assert.doesNotMatch(summaryHtml, /name="apiKey"|name="endpoint"/);
assert.doesNotMatch(summaryHtml, /type="submit" disabled/);
// 未安装模型时可下载或进入模型库，安装前禁用保存。
summaryHtml = renderSummaryModal('built-in');
assert.match(summaryHtml, /type="submit" disabled/);
assert.match(summaryHtml, /data-flow-select-choice="model"/);
assert.match(summaryHtml, /data-open-models-from-config/);
// 两个模型都安装时，推荐角标仍落在 2B 上。
summaryHtml = renderSummaryModal('built-in', { installed: ['qwen3.5-4b-q4km', 'qwen3.5-2b-q4km'] });
assert.match(summaryHtml, /data-flow-select-choice="model" data-value="qwen3\.5-4b-q4km"/);
assert.match(summaryHtml, /data-flow-select-choice="model" data-value="qwen3\.5-2b-q4km"/);
assert.match(
  summaryHtml,
  /data-value="qwen3\.5-2b-q4km"[^>]*><span>Qwen 3\.5 2B<\/span><em class="flow-select-badge">推荐<\/em>/,
);
assert.doesNotMatch(
  summaryHtml.match(/data-value="qwen3\.5-4b-q4km"[^>]*>[\s\S]*?<\/button>/)[0],
  /flow-select-badge/,
  'only the recommended option carries a badge',
);
assert.equal(
  summaryContext.renderModelConfigFields(summaryContext.summaryConfig, '', { required: false })
    .saveDisabled,
  false,
  'disabling AI notes must not require a downloaded model',
);
const namedProviders = [
  'claude',
  'openai',
  'gemini',
  'deepseek',
  'qwen',
  'kimi',
  'glm',
  'mistral',
  'groq',
  'openrouter',
  'opencode-go',
  'nexroute',
];
const providerIds = ['built-in', ...namedProviders, 'custom-openai', 'custom-claude'];
assert.deepEqual(Array.from(runInNewContext('summaryProviderIds', summaryContext)), providerIds);
for (const provider of namedProviders) {
  summaryHtml = renderSummaryModal(provider);
  assert.doesNotMatch(
    summaryHtml,
    /name="endpoint"/,
    `${provider} must not expose an endpoint field`,
  );
  assert.match(summaryHtml, /name="apiKey"/, `${provider} needs an api key field`);
  assert.match(summaryHtml, /name="model" value="[^"]+"/, `${provider} needs a default model`);
  assert.doesNotMatch(summaryHtml, /data-open-models-from-config|data-flow-select-choice="model"/);
}
for (const provider of ['custom-openai', 'custom-claude']) {
  assert.match(
    renderSummaryModal(provider),
    /name="endpoint"[^>]*type="url"/,
    `${provider} needs an endpoint field`,
  );
}
// 自定义服务更换地址时，纪要与笔记都必须重新提供密钥；其他服务的未保存草稿不能一同写入。
{
  const context = {
    ...summaryContext,
    crypto: { randomUUID: () => 'fresh' },
    showToast() {},
  };
  runInNewContext(
    `${providerSource}\n${summaryFn('providerEntry')}${summaryFn('saveModelConfig')}`,
    context,
  );
  for (const isNote of [false, true]) {
    const provider = 'custom-openai';
    const before = {
      model: 'before',
      endpoint: 'https://old.test/v1',
      keyReference: 'old-key',
      keyLength: 8,
    };
    const saved = { provider, providers: { [provider]: before } };
    context[isNote ? 'aiAssistConfig' : 'summaryConfig'] = saved;
    const draft = structuredClone(saved);
    const endpoint = 'https://new.test/v1';
    draft.providers[provider].endpoint = endpoint;
    draft.providers.openai = { model: '' };
    const form = { matches: () => isNote };
    const prefix = isNote ? 'ai-assist' : 'summary';
    const values = { provider, endpoint, model: 'after', 'summary-strategy': 'segmented' };
    assert.equal(await context.saveModelConfig(form, draft, prefix, values), false);
    assert.equal(
      await context.saveModelConfig(form, draft, prefix, { ...values, apiKey: 'test-only' }),
      true,
    );
    assert.equal(draft.providers[provider].keyReference, prefix + '-fresh');
    assert.equal(draft.providers[provider].strategy, isNote ? undefined : 'segmented');
    assert.equal(
      context.saveModelConfig(form, draft, prefix, { ...values, endpoint: before.endpoint }),
      false,
      '不同草稿不能借用当前配置的密钥',
    );
    const current = structuredClone(saved);
    assert.equal(
      context.saveModelConfig(form, current, prefix, { ...values, endpoint: before.endpoint }),
      true,
    );
    assert.equal(current.providers[provider].keyReference, 'old-key');
    assert.equal(current.providers[provider].keyLength, 8);
    delete before.keyLength;
    const legacy = structuredClone(saved);
    assert.equal(
      context.saveModelConfig(form, legacy, prefix, { ...values, endpoint: before.endpoint }),
      true,
      '已有密钥引用不依赖占位长度',
    );
    assert.equal(legacy.providers[provider].keyReference, 'old-key');
    assert.equal(legacy.providers[provider].keyLength, undefined);
    assert.equal(
      context.saveModelConfig(form, draft, prefix, {
        ...values,
        endpoint: before.endpoint,
        apiKey: 'rotation',
      }),
      true,
    );
    assert.equal(draft.providers[provider].keyReference, prefix + '-fresh');
    assert.deepEqual(Object.keys(draft.providers), [provider]);
    assert.equal(saved.providers[provider].keyReference, 'old-key');
  }
}
// 已存凭据只回填模型和圆点占位长度，密钥引用和明文都不进 DOM。
summaryHtml = renderSummaryModal('openai', {
  providers: {
    openai: {
      model: 'gpt-4.1-mini',
      keyReference: 'summary-1',
      keyLength: 12,
      strategy: 'segmented',
    },
  },
});
assert.match(summaryHtml, /name="summary-strategy" value="segmented"/);
assert.match(summaryHtml, /name="model" value="gpt-4\.1-mini"/);
assert.match(summaryHtml, /name="apiKey"[^>]*type="password"/);
assert.match(summaryHtml, /name="apiKey"[^>]*autocomplete="new-password"/);
assert.match(summaryHtml, /name="apiKey"[^>]*placeholder="••••••••••••"/);
assert.doesNotMatch(summaryHtml, /summary-1/);
// 输入上限必须和主进程 zod 的上限一致，否则超长值要到主进程才被拒。
assert.match(summaryHtml, /name="apiKey"[^>]*maxlength="512"/);
assert.match(summaryHtml, /name="model"[^>]*maxlength="128"/);
assert.match(text(desktopMain), /model: z\.string\(\)\.trim\(\)\.min\(1\)\.max\(128\)/);
assert.match(text(desktopMain), /keyLength: z\.number\(\)\.int\(\)\.positive\(\)\.max\(512\)/);
summaryHtml = renderSummaryModal('openai');
assert.match(summaryHtml, /name="ai-service-way" value="online" checked/);
for (const id of providerIds.filter((provider) => provider !== 'built-in')) {
  assert.match(
    summaryHtml,
    new RegExp(`data-flow-select-choice="provider" data-value="${id}"`),
    `missing provider choice ${id}`,
  );
}
for (const code of ['zh', 'en', 'es', 'ja', 'ko', 'fr', 'de', 'ru']) {
  summaryContext.locale = code;
  const copy = localeContext.window.BreviaLocaleData.appCopy.summaryModelCopy[code];
  const labels = localeContext.window.BreviaLocaleData.catalog[code].labels;
  for (const key of [
    '生成方式',
    '整场优先',
    '分段整理',
    '“整场优先”尽量一次读完逐字稿，超出模型容量时自动分段。“分段整理”先逐段核对再汇总，适合长会或上下文较小的模型。',
  ])
    assert.ok(labels[key], `${code}: ${key}`);
  summaryHtml = renderSummaryModal('custom-openai');
  assert.ok(
    summaryHtml.includes(copy.providers['custom-openai']),
    `${code} is missing the custom-openai label`,
  );
  assert.ok(summaryHtml.includes(copy.save), `${code} is missing the save label`);
  assert.equal(summaryNodes['.modal-title h2'].textContent, copy.title);
}
summaryContext.locale = 'zh';
summaryContext.modelCatalog = [
  { id: '"><img src=x onerror=alert(1)>', name: '<script>alert(1)</script>', kind: 'llama-chat' },
];
summaryContext.modelPaths = new Map();
summaryContext.summaryConfig = { version: 2, provider: 'built-in', providers: {} };
summaryContext.renderSummaryModelModal();
assert.doesNotMatch(summaryNodes['.modal-body'].innerHTML, /<img|<script>/);
assert.doesNotMatch(text(html), /管理模型与术语/);
// AI 辅助笔记（阶段 0/1）：配置 IPC、入口、设置项与八语种文案。
assert.match(text(desktopMain), /ai-assist\.config\.(get|save)/);
assert.match(
  text(preload),
  /aiAssist:\s*\{\s+config:\s+\{\s+get:\s+invoke\('ai-assist\.config\.get'\)/,
);
assert.match(
  text(app),
  /aiAssistConfig\s*=\s*\{\s+version:\s+2,\s+enabled:\s+false,\s+proactivity:\s+'assist',\s+provider:\s+'built-in',\s+providers:\s+\{\},?\s+\}/,
);
assert.match(text(app), /ai-assist-config-form/);
assert.match(text(app), /function switchAiAssistTo2B/);
assert.match(text(app), /function renderAiAssistToggle/);
assert.doesNotMatch(text(app), /AiAssistEmptyState|data-ai-empty-action/);
assert.match(
  text(app),
  /if\s+\(kind\s+===\s+'ai-assist'\)\s+\{\s+renderAiAssistModal\(\);\s+return;\s+\}/,
);
assert.match(text(html), /data-ai-assist-toggle/);
assert.doesNotMatch(text(html), /data-ai-assist-empty/);
assert.doesNotMatch(text(tailwind), /ai-assist-empty/);
assert.match(text(uiData), /modal: 'ai-features'/);
assert.match(text(tailwind), /\.ai-assist-toggle/);
assert.match(text(tailwind), /\.ai-assist-popover/);
assert.match(text(i18nData), /aiAssistCopy/);
assert.equal(Object.keys(localeContext.window.BreviaLocaleData.appCopy.aiAssistCopy).length, 8);
assert.equal(localeContext.window.BreviaLocaleData.appCopy.aiAssistCopy.zh.toggleOn, 'AI 笔记 开');
runInNewContext(await readFile('prompt-library.js', 'utf8'), localeContext);
const promptLibrary = localeContext.window.BreviaPromptLibrary;
for (const [task, ids] of Object.entries({
  summary: ['general', 'weekly', 'interview', 'review'],
  ai_note: ['general', 'actions', 'decisions'],
  translation: ['general', 'formal', 'casual'],
})) {
  assert.deepEqual(Object.keys(promptLibrary.templates[task]), ids);
  for (const id of ids) {
    const row = promptLibrary.templates[task][id];
    assert.ok(row.label);
    for (const language of ['zh', 'en', 'es', 'ja', 'ko', 'fr', 'de', 'ru']) {
      assert.ok(
        localeContext.window.BreviaLocaleData.catalog[language].labels[row.label],
        row.label + ' / ' + language,
      );
      assert.ok(row[language]?.trim(), task + '/' + id + '/' + language);
      assert.equal(promptLibrary.text(task, id, language), row[language]);
      assert.doesNotMatch(row[language], /\[\[|JSON|topic_id|speaker_id|recent_transcript/);
    }
  }
}
// AI 辅助笔记（阶段 2 无需 AI 本地规则）：加入笔记 / 信号检测。
{
  const notes = '手写\n\n## 范围\n\n- 测试\n- 验收\n\n确认。\n\n确认。\n\n已修改';
  const claims = [
    { text: '范围' },
    { text: '- 测试\n- 验收' },
    { text: '确认。' },
    { text: '已修改', detached: true },
  ];
  const html = componentContext.renderMarkdown(notes, undefined, claims);
  assert.equal((html.match(/data-ai-note/g) || []).length, 3);
  assert.match(html, /^<p>手写<\/p><h2 data-ai-note/);
  assert.match(html, /<li data-ai-note[^>]*>测试<\/li><li data-ai-note[^>]*>验收<\/li>/);
  assert.match(html, /<p>确认。<\/p><p>确认。<\/p><p>已修改<\/p>$/);
  assert.doesNotMatch(componentContext.renderMarkdown(notes), /data-ai-note/);
  assert.doesNotMatch(
    componentContext.renderMarkdown('范围\n手写\n\n- 测试\n- 暂缓', undefined, claims),
    /data-ai-note/,
    '同一段混有手写内容或多行建议不完整时，不标记为 AI',
  );
}
assert.match(text(components), /appendMarkdown\(markdown\)/);
assert.match(text(components), /\^\[-\*\]\\s\$/);
assert.match(text(components), /function detectCaptionSignals/);
assert.match(text(app), /data-add-segment-note/);
assert.doesNotMatch(text(app), /data-add-segment-time/);
assert.match(text(app), /function appendTextToActiveNotes/);
assert.match(text(tailwind), /\.caption-signals/);
// AI 辅助笔记（阶段 3 实时引擎）：IPC、事件白名单、前端启动/停止/输入信号接线。
assert.match(text(desktopMain), /ai-note\.suggestion/);
assert.match(text(desktopMain), /ai-note\.evidence/);
assert.match(text(desktopMain), /ai-note\.analyzing/);
assert.match(text(desktopMain), /handleIpc\('ai-note\.start'/);
assert.match(text(preload), /aiNote:\s+\{\s+start:\s+invoke\('ai-note\.start'\)/);
assert.match(text(preload), /request: invoke\('ai-note\.request'\)/);
assert.match(text(app), /function startAiNoteForMeeting/);
assert.match(text(app), /scenario: promptSettings\.scenario\('ai_note', meetingId\)/);
assert.match(text(app), /function signalAiNoteTyping/);
assert.match(text(app), /function requestAiSuggestion/);
assert.match(text(app), /function appendAiSuggestion\(suggestion\)/);
assert.match(text(app), /function flushAutoSuggestions\(\)/);
assert.match(
  text(app),
  /function resetAiNoteSuggestions\(\)[\s\S]*pendingAutoSuggestions\.length = 0/,
);
assert.ok((text(app).match(/resetAiNoteSuggestions\(\);/g) || []).length >= 3);
assert.match(text(app), /window\.brevia\.on\('ai-note\.suggestion'/);
assert.match(text(app), /window\.brevia\.on\('ai-note\.evidence'/);
// 同一建议事件重放、延迟写入与同文新 ID 都只落一笔，金额变化仍可新增。
{
  let markdown = '';
  const handlers = {};
  const context = {
    meetingActive: true,
    breviaClient: { state: { meeting: { id: 'live' } } },
    aiAssistConfig: { proactivity: 'auto' },
    aiNoteUserTyping: true,
    aiSuggestionQueue: [],
    latestAiSuggestion: null,
    showNextAiSuggestion() {},
    updateSuggestionCount() {},
    liveNotesRoot: { inert: false },
    currentNotesMarkdown: () => markdown,
    replaceLiveNotes(text) {
      markdown = text;
    },
    scheduleNotesSave() {},
    liveNotesSaveTimer: {},
    window: {
      brevia: {
        on: (type, fn) => {
          handlers[type] = fn;
        },
        aiNote: { dismiss: async () => {} },
      },
    },
  };
  const start = summaryAppSource.indexOf('let pendingAutoSuggestions = [];');
  const end = summaryAppSource.indexOf(
    "if (window.brevia?.on)\n  window.brevia.on('ai-note.evidence'",
    start,
  );
  runInNewContext(summaryAppSource.slice(start, end), context);
  const send = (id, type, text, evidence_complete = true) =>
    handlers['ai-note.suggestion']({
      id,
      type,
      text,
      meeting_id: 'live',
      source_tracked: true,
      evidence_complete,
    });
  send('none', 'decision', '预算已批准', false);
  send('numbered', 'decision', '1. !!!');
  send('punctuation', 'action', '！');
  send('a', 'topic', '普工培训创业项目');
  send('a', 'topic', '普工培训创业项目');
  send('b', 'topic', '普工培训创业项目。');
  context.aiNoteUserTyping = false;
  runInNewContext('flushAutoSuggestions()', context);
  send('c', 'number', '在鹤岗花5万元买房');
  send('d', 'number', '在鹤岗花5万元买房');
  send('e', 'number', '在鹤岗花5.5万元买房');
  send('f', 'action', '- 测试\n- 验收');
  send('g', 'action', '- 测试\n- 验收');
  send('missing', 'decision', '没有来源', false);
  assert.deepEqual(
    context.aiSuggestionQueue.map((s) => s.id),
    ['none', 'numbered', 'punctuation', 'missing'],
  );
  assert.equal(
    markdown,
    '普工培训创业项目\n\n在鹤岗花5万元买房\n\n在鹤岗花5.5万元买房\n\n- 测试\n- 验收',
  );
  assert.deepEqual(Array.from(runInNewContext("pendingNoteSources.get('live')", context)), [
    'a',
    'c',
    'e',
    'f',
  ]);
}
// 树的主题来自原小节，只连接该节明确标记的原因；决定、已采纳笔记和缺少原因的会议独立展示。
{
  const {
    transcriptEvidenceLinks,
    playbackMarkerPoints,
    groupPlaybackMarkers,
    renderPlaybackMarkers,
    renderPlaybackPreview,
    renderPlaybackMenu,
    renderClaimGroups,
    summaryReadingClaims,
    causeChapterGroups,
    renderDetailCauseRail,
    renderEvidenceNotebook,
  } = runInNewContext(
    (await readFile('summary-rules.js', 'utf8')) +
      '\n' +
      (await readFile('meeting-evidence.js', 'utf8')) +
      '\n({ transcriptEvidenceLinks, playbackMarkerPoints, groupPlaybackMarkers, renderPlaybackMarkers, renderPlaybackPreview, renderPlaybackMenu, renderClaimGroups, summaryReadingClaims, causeChapterGroups, renderDetailCauseRail, renderEvidenceNotebook })',
    {
      document: { addEventListener() {} },
      t: (s) => s,
      escapeHtml: (s) => String(s).replaceAll('<', '&lt;').replaceAll('>', '&gt;'),
      interfaceIcon: () => '<svg></svg>',
      formatMeetingTime: (ms) => String(ms),
      formatSpeakerName: summaryContext.formatSpeakerName,
      summaryDocumentSections: summaryContext.summaryDocumentSections,
      renderSummaryDocument: summaryContext.renderSummaryDocument,
    },
  );
  const repeated = {
    id: 'first',
    kind: 'conclusion',
    text: '相同结论',
    sources: [{ current_segment_id: 's1' }],
  };
  const backlinks = transcriptEvidenceLinks(
    [repeated, { ...repeated, id: 'second' }, { ...repeated, id: 'third', text: '不同结论' }],
    [repeated],
  );
  assert.equal((backlinks.get('s1').match(/class="evidence-backlink"/g) || []).length, 3);
  assert.match(backlinks.get('s1'), /data-evidence-back="first"/);
  assert.doesNotMatch(backlinks.get('s1'), /data-evidence-back="second"/);
  const cause = {
    id: 'cause-1',
    kind: 'cause',
    section: '延迟<复盘>',
    text: '没有采集尾部延迟',
    sources: [
      { text: '这里只看平均值。', speaker: '陈', start_ms: 46000, current_segment_id: 's-1' },
    ],
  };
  const other = { ...cause, id: 'cause-2', text: '样本集中在办公网络' };
  const points = playbackMarkerPoints(
    [
      cause,
      other,
      { ...cause, detached: true, sources: [{ start_ms: 888 }] },
      { ...cause, status: 'pending', sources: [{ start_ms: 999 }] },
    ],
    [
      {
        text: '复核样本',
        sources: [
          { start_ms: 46000 },
          { start_ms: 0 },
          { start_ms: 1250 },
          { start_ms: 2000, seekable: false },
          { start_ms: -1 },
          { start_ms: 49990 },
          { start_ms: NaN },
        ],
      },
    ],
    null,
    49980,
  );
  const markers = renderPlaybackMarkers(groupPlaybackMarkers(points, 50000, 800), 50000);
  assert.deepEqual(
    [...markers.matchAll(/data-player-marker="(\w+)" data-start-ms="(\d+)"/g)].map((m) =>
      m.slice(1),
    ),
    [
      ['notes', '0'],
      ['notes', '1250'],
      ['both', '46000'],
    ],
  );
  assert.match(markers, /没有采集尾部延迟 · 样本集中在办公网络/);
  assert.equal(markers.match(/tabindex="0"/g).length, 1);
  const preview = renderPlaybackPreview({ startMs: '46000', summary: '<报告>', notes: '复核样本' });
  assert.match(preview, /<time>46000<\/time>.*会议纪要.*&lt;报告&gt;.*AI 笔记.*复核样本/);
  assert.doesNotMatch(renderPlaybackPreview({ startMs: '0', notes: '复核样本' }), /会议纪要/);
  const legacy = { querySelectorAll: () => [{ dataset: { summarySeek: '12' } }] };
  assert.equal(playbackMarkerPoints([], [], legacy, 50000)[0].startMs, 12000);
  assert.equal(playbackMarkerPoints([], [], null, 50000).length, 0);
  assert.equal(playbackMarkerPoints([cause], [], null, 0).length, 0);
  assert.equal(groupPlaybackMarkers(points, 50000, 0).length, 0);
  const narrow = groupPlaybackMarkers(points, 50000, 500);
  assert.equal(narrow.length, 2);
  assert.equal(narrow[0].center, 625);
  assert.match(renderPlaybackMarkers(narrow, 50000), /data-marker-group="0".*left:1.25%/);
  const dense = Array.from({ length: 100 }, (_, i) => ({
    startMs: i * 100,
    ...(i % 2 ? { notes: '待确认' } : { summary: '<报告>' }),
  }));
  const grouped = groupPlaybackMarkers(dense, 10000, 200);
  assert.ok(grouped.length > 1 && grouped.length < dense.length);
  assert.ok(grouped.every((g, i) => !i || g.center - grouped[i - 1].center >= 1000));
  assert.deepEqual(Array.from(grouped.flatMap((g) => g.items)), dense);
  assert.match(renderPlaybackMarkers(grouped, 10000), /data-player-marker="both".*aria-haspopup/);
  const menu = renderPlaybackMenu(grouped[0].items);
  assert.match(menu, /data-marker-time="0".*&lt;报告&gt;.*data-marker-time="100".*待确认/);
  assert.equal(groupPlaybackMarkers(dense, 10000, 2000).length, dense.length);
  const decision = { ...cause, id: 'decision-1', kind: 'decision', text: '周五再灰度' };
  const result = renderClaimGroups([
    cause,
    other,
    decision,
    { ...cause, id: 'cause-3', section: '' },
  ]);
  const trees = [...result.matchAll(/<brevia-cause-tree>([\s\S]*?)<\/brevia-cause-tree>/g)].map(
    (m) => m[1],
  );
  assert.equal(trees.length, 1);
  assert.match(trees[0], /延迟&lt;复盘&gt;/);
  assert.doesNotMatch(trees[0], /周五再灰度/);
  assert.equal((trees[0].match(/<path\/>/g) || []).length, 3);
  assert.match(trees[0], /cause-tree-spine/);
  assert.match(trees[0], /data-evidence-id="cause-3"/);
  assert.match(
    trees[0],
    /data-evidence-id="cause-1"[\s\S]*?data-play-evidence="0"[\s\S]*?data-locate-evidence="0"[\s\S]*?这里只看平均值。/,
  );
  assert.match(result, /data-evidence-id="decision-1"/);
  assert.doesNotMatch(renderClaimGroups([decision]), /brevia-cause-tree/);
  assert.doesNotMatch(renderClaimGroups([cause], true), /brevia-cause-tree/);
  const markdown =
    '模型前言\n# 评审\n保留正文\n## 同名章节\n- 已完成设计\n### 细节\n- 等待验收\n## 同名章节\n- 资源不足\n- 重复\n- 重复';
  const linked = [
    { ...cause, id: 'later', line: '- 资源不足' },
    { ...cause, id: 'first', line: '- 已完成设计', edited: true },
    { ...cause, id: 'subheading', line: '- 等待验收' },
    { ...cause, id: 'duplicate', line: '- 重复' },
    { ...cause, id: 'removed', line: '- 已删除的结论' },
    { ...cause, id: 'detached', line: '- 已完成设计', detached: true },
  ];
  const chapters = causeChapterGroups(linked, markdown);
  assert.equal(
    causeChapterGroups([linked[0], { ...linked[0], id: 'same' }], markdown)[0].items.length,
    1,
  );
  assert.equal(chapters.length, 4);
  assert.deepEqual(
    Array.from(chapters, (group) => group.section),
    ['2', '3', '4', undefined],
  );
  assert.deepEqual(
    Array.from(chapters[0].items, (item) => item.id),
    ['first'],
  );
  assert.equal(
    chapters[0].label,
    cause.section,
    '原因问题保留原名，章节关联来自正文而不是问题标题',
  );
  assert.equal(chapters[1].chapter, '细节');
  assert.equal(chapters[2].chapter, '同名章节', '同名章节按位置区分，不误连第一节');
  assert.deepEqual(
    Array.from(chapters[3].items, (item) => item.id),
    ['duplicate', 'removed'],
  );
  assert.equal(
    causeChapterGroups([{ ...cause, line: '无标题正文' }], '无标题正文')[0].section,
    '0',
  );
  assert.equal(
    causeChapterGroups(
      [{ ...cause, line: '- 已完成设计' }],
      markdown.replace('## 同名章节', '## 新标题'),
    )[0].chapter,
    '新标题',
  );
  const question = {
    ...cause,
    id: 'question',
    kind: 'conclusion',
    section: '为什么延期？',
    line: '- 缺少测试人员',
    text: '缺少测试人员',
  };
  const discussion = '## 议题讨论\n### 为什么延期？\n- 缺少测试人员';
  const fallback = renderDetailCauseRail([question], discussion, 'm');
  assert.match(fallback, /<h3>原因分析<\/h3>/);
  assert.doesNotMatch(fallback, /data-cause-jump/);
  const topicMenu = renderDetailCauseRail(
    [cause, { ...cause, id: 'other', section: '新增议题<选项>' }],
    markdown,
    'm',
  );
  assert.match(topicMenu, /data-cause-jump/);
  assert.match(topicMenu, /2 个议题/);
  assert.match(topicMenu, /新增议题&lt;选项&gt;/);
  assert.match(fallback, /原因探讨/);
  assert.equal(renderDetailCauseRail([question], discussion, 'm', [], true), '');
  const structuredClaims = (...claims) =>
    summaryReadingClaims({ document: { format: 'structured' }, claims: [question, ...claims] });
  const reason = { ...cause, relation_id: 'first', anchor_id: question.id, certainty: 'explicit' };
  const secondReason = { ...other, relation_id: 'second', anchor_id: question.id };
  const markdownClaims = (...ids) =>
    summaryReadingClaims({
      document: { format: 'markdown', causal_relations: ids.map((id) => ({ id })) },
      claims: [question, reason, secondReason],
    });
  assert.deepEqual(Array.from(markdownClaims()), [question]);
  const single = markdownClaims('first');
  assert.deepEqual(Array.from(single), [question, reason]);
  const singleRail = renderDetailCauseRail(single, discussion, 'm', [], true);
  assert.match(singleRail, /data-summary-section-link="1"/);
  assert.match(singleRail, /data-evidence-id="cause-1"/);
  assert.doesNotMatch(singleRail, /cause-2|原因探讨/);
  const singleLinks = transcriptEvidenceLinks(single, []).get('s-1');
  assert.match(singleLinks, /data-evidence-back="cause-1"/);
  assert.doesNotMatch(singleLinks, /cause-2/);
  assert.deepEqual(Array.from(markdownClaims('first', 'second')), [question, reason, secondReason]);
  const separate = { ...secondReason, section: '另一项结果' };
  assert.equal(causeChapterGroups(structuredClaims(reason, separate), discussion).length, 2);
  for (const invalid of [
    { status: 'pending' },
    { status: 'missing' },
    { sources: [] },
    { sources: [{ text: '  ' }] },
    { section: '' },
    { text: '  ' },
    { relation_id: undefined },
    { relation_id: reason.relation_id },
    { anchor_id: 'removed' },
    { text: reason.text },
  ]) {
    const claims = structuredClaims(reason, { ...secondReason, ...invalid });
    assert.deepEqual(Array.from(claims), [question, reason]);
    assert.doesNotMatch(transcriptEvidenceLinks(claims, []).get('s-1') || '', /cause-2/);
  }
  for (const [anchor, fact_id] of [
    [question, 'another-fact'],
    [{ ...question, detached: true }, question.id],
  ]) {
    const claims = summaryReadingClaims({
      document: { format: 'structured', causal_relations: [{ id: reason.relation_id, fact_id }] },
      claims: [anchor, reason],
    });
    assert.deepEqual(Array.from(claims), [anchor]);
    assert.equal(renderDetailCauseRail(claims, discussion, 'm', [], true), '');
  }
  for (const [certainty, text] of [
    ['condition', '前提 · 联测通过'],
    ['possible', '可能 · 测试设备不足'],
    ['condition', 'After the integration test passes'],
  ]) {
    const claims = structuredClaims({ ...reason, certainty, text });
    assert.ok(
      renderDetailCauseRail(claims, discussion, 'm', [], true).includes(`<strong>${text}</strong>`),
    );
  }
  const verifiedRail = renderDetailCauseRail(
    structuredClaims(reason, secondReason),
    discussion,
    'm',
    [],
    true,
  );
  assert.match(verifiedRail, /没有采集尾部延迟/);
  assert.match(verifiedRail, /样本集中在办公网络/);
  assert.doesNotMatch(verifiedRail, /原因探讨/);
  const topic = '五百万底包为何最好先由现成模型过一遍';
  const answer = {
    ...question,
    section: topic,
    line: '- 先用现成模型测试。',
    text: '先用现成模型测试。',
  };
  const existing = renderDetailCauseRail(
    [{ ...answer, section: '核心结论', id: 'duplicate' }, answer],
    '## 核心结论\n' + answer.line + '\n## 议题讨论\n### **' + topic + '**\n' + answer.line,
    'm',
  );
  assert.match(existing, /<h3>原因分析<\/h3>/);
  assert.match(existing, /data-summary-section-link="2"/);
  assert.match(existing, /五百万底包为何最好先由现成模型过一遍/);
  assert.match(existing, /先用现成模型测试。/);
  assert.match(existing, /data-play-evidence="0"/);
  assert.doesNotMatch(existing, /data-evidence-id="duplicate"/);
  assert.match(fallback, /data-summary-section-link="1"/);
  assert.match(fallback, /data-play-evidence="0"/);
  assert.equal(question.kind, 'conclusion');
  for (const invalid of [
    { detached: true },
    { status: 'changed' },
    { sources: [] },
    { section: '另一个标题' },
    { sources: [{ text: '延期并不是因为缺少测试人员。' }] },
    { sources: [{ text: '可能因为缺少测试人员。' }] },
    { sources: [{ text: '是因为缺少测试人员吗？' }] },
  ])
    assert.equal(renderDetailCauseRail([{ ...question, ...invalid }], discussion, 'm'), '');
  const source = { track: 'mix', text: question.text, start_ms: 1200, end_ms: 4600 };
  const adjusted = { ...question, status: 'changed', sources: [source] };
  const afterRefining = (rows) => renderDetailCauseRail([adjusted], discussion, 'm', rows);
  assert.match(afterRefining([{ ...source, start_ms: 1230 }]), /原文已变化/);
  for (const rows of [
    [source, source],
    [{ ...source, track: 'mic' }],
    [{ ...source, text: '不缺测试人员' }],
    [{ ...source, start_ms: 5000, end_ms: 8500 }],
  ])
    assert.equal(afterRefining(rows), '');
  assert.equal(renderDetailCauseRail([decision], markdown, 'm'), '');
  assert.equal(renderDetailCauseRail([cause], '', 'm'), '');
  assert.equal(renderDetailCauseRail([cause], '  \n\t', 'm'), '');
  const citedBranch = {
    ...cause,
    section: '上线延期',
    text: '本周讨论测试安排。人员不足导致上线延期；后续安排另议。',
  };
  assert.match(renderDetailCauseRail([citedBranch], markdown, 'm'), /<strong>人员不足<\/strong>/);
  const sameReason = ['结果一', '结果二'].map((section, index) => ({
    ...cause,
    section,
    id: 'different-effect-' + index,
    line: '- 同一个原因',
  }));
  const byEffect = causeChapterGroups(
    sameReason,
    '### 结果一\n- 同一个原因\n### 结果二\n- 同一个原因',
  );
  assert.deepEqual(
    Array.from(byEffect, (group) => group.section),
    ['0', '1'],
  );
  const sameReasonBacklinks = [...transcriptEvidenceLinks(sameReason, []).values()].join('');
  assert.match(sameReasonBacklinks, /data-evidence-back="different-effect-0"/);
  assert.match(sameReasonBacklinks, /data-evidence-back="different-effect-1"/);
  const rail = renderDetailCauseRail(linked, markdown, 'm');
  assert.equal((rail.match(/<brevia-cause-tree>/g) || []).length, 1);
  assert.equal((rail.match(/data-summary-section-link=/g) || []).length, 3);
  assert.doesNotMatch(rail, /data-evidence-id="detached"/);
  const rendered = summaryContext.renderSummaryDocument(markdown);
  assert.equal((rendered.match(/data-summary-section=/g) || []).length, 5);
  assert.match(rendered, /保留正文/);
  assert.match(rendered, /<h3>细节<\/h3>/);
  assert.match(rendered, /模型前言/);
  const notebook = renderEvidenceNotebook(
    linked.map((claim) => ({ ...claim, kind: 'decision' })),
    markdown,
  );
  const oldCause = {
    ...cause,
    line: '- cause: 等待验收',
    prefix: '- ',
    text: 'cause: 等待验收',
    suffix: '',
  };
  const neutralCause = {
    ...oldCause,
    sources: [
      {
        speaker: 'Unknown speaker',
        version: 'live',
        track: 'mix',
        text: '原话',
        start_ms: 0,
        end_ms: 1000,
      },
    ],
  };
  for (const view of [
    renderEvidenceNotebook([{ ...neutralCause, kind: 'decision' }], oldCause.line),
    renderDetailCauseRail([neutralCause], oldCause.line, 'm'),
  ]) {
    assert.match(view, /<span>说话人<\/span>/);
    assert.doesNotMatch(view, /未识别说话人|Unknown speaker/);
  }
  assert.match(renderEvidenceNotebook([oldCause], oldCause.line), /cause:/);
  assert.match(renderDetailCauseRail([oldCause], oldCause.line, 'm'), /cause:/);
  const [body, history] = notebook.split('<details class="evidence-document">');
  assert.match(body, /<li>已完成设计<details[^>]*data-evidence-id="first"/);
  assert.match(body, /<li>等待验收<details[^>]*data-evidence-id="subheading"/);
  assert.match(body, /<li>资源不足<details[^>]*data-evidence-id="later"/);
  assert.equal((body.match(/data-evidence-id="first"/g) || []).length, 1);
  assert.doesNotMatch(body, /data-evidence-id="(?:duplicate|removed|detached)"/);
  for (const id of ['duplicate', 'removed', 'detached'])
    assert.match(history, new RegExp(`data-evidence-id="${id}"`));
  assert.match(body, /class="evidence-claim evidence-inline"/);
  // 表格里的每条待办就地展开原话，不把两行的引用合并到表格尾部。
  const rows = ['| 完成验收 [00:12] | 林 |', '| 发出报告 [00:24] | 陈 |'];
  const table = renderEvidenceNotebook(
    rows.map((line, index) => ({
      id: `table-${index}`,
      kind: 'action',
      section: '待办',
      text: index ? '发出报告' : '完成验收',
      line,
      sources: [
        {
          text: index ? '报告由我发送。' : '我负责验收。',
          start_ms: (index + 1) * 12000,
          current_segment_id: `table-source-${index}`,
        },
      ],
    })),
    '# 待办\n| 事项 | 负责人 |\n| --- | --- |\n' + rows.join('\n'),
  );
  const tableRows = [...table.matchAll(/<tbody>([\s\S]*?)<\/tbody>/g)][0][1];
  const cells = [...tableRows.matchAll(/<tr>([\s\S]*?)<\/tr>/g)].map((row) =>
    [...row[1].matchAll(/<td>([\s\S]*?)<\/td>/g)].map((cell) => cell[1]),
  );
  assert.equal(cells.length, 2);
  assert.equal(cells[0].length, 2);
  assert.equal(cells[1].length, 2);
  assert.match(cells[0][0], /data-summary-seek="12"/);
  assert.match(cells[1][0], /data-summary-seek="24"/);
  assert.match(cells[0][1], /data-evidence-id="table-0"[\s\S]*我负责验收。/);
  assert.match(cells[1][1], /data-evidence-id="table-1"[\s\S]*报告由我发送。/);
  assert.doesNotMatch(cells[0][1], /data-evidence-id="table-1"/);
  assert.doesNotMatch(cells[1][1], /data-evidence-id="table-0"/);
  assert.doesNotMatch(table.split('</table>')[1], /data-evidence-id=/);
}
// 补充引用依据时必须同时更新展示中与暂存的建议，不能因队列重赋值中断事件。
const evidenceHandlers = new Map();
const evidenceContext = {
  window: { brevia: { on: (name, handler) => evidenceHandlers.set(name, handler) } },
  meetingActive: true,
  breviaClient: { state: { meeting: { id: 'evidence-meeting' } } },
  latestAiSuggestion: { id: 'suggestion-1', text: '决定周五验收' },
  aiSuggestionQueue: [{ id: 'suggestion-1', text: '决定周五验收' }],
  renderAiSuggestion: () => {},
};
const evidenceStart = summaryAppSource.indexOf(
  "if (window.brevia?.on)\n  window.brevia.on('ai-note.evidence'",
);
const evidenceEnd = summaryAppSource.indexOf('/** 展示队列里的下一条建议', evidenceStart);
runInNewContext(
  `${summaryAppSource.match(/(?:const|let) pendingAutoSuggestions = \[\];/)[0]}\npendingAutoSuggestions.push({id:'suggestion-1',text:'决定周五验收'});\n${summaryAppSource.slice(evidenceStart, evidenceEnd)}`,
  evidenceContext,
);
const evidencePayload = {
  meeting_id: 'evidence-meeting',
  id: 'suggestion-1',
  evidence: ['00:01'],
  sources: [{ segment_id: 's1', start_ms: 1000, end_ms: 2000, track: 'mic', text: '周五验收' }],
};
evidenceHandlers.get('ai-note.evidence')(evidencePayload);
assert.equal(evidenceContext.latestAiSuggestion.evidence[0], '00:01');
assert.equal(evidenceContext.aiSuggestionQueue[0].evidence[0], '00:01');
assert.equal(runInNewContext('pendingAutoSuggestions[0].evidence[0]', evidenceContext), '00:01');
assert.equal(evidenceContext.latestAiSuggestion.sources[0].text, '周五验收');
evidenceHandlers.get('ai-note.evidence')({
  ...evidencePayload,
  meeting_id: 'other',
  evidence: ['wrong'],
});
assert.equal(evidenceContext.latestAiSuggestion.evidence[0], '00:01');
{
  const source = evidencePayload.sources[0];
  const element = { isConnected: true, querySelector: () => null };
  const segments = new Map([['s1', { ...source }]]);
  const locate = runInNewContext(
    (await readFile('meeting-evidence.js', 'utf8')) + '\nliveEvidenceSegment',
    {
      document: { addEventListener() {} },
      liveSegments: new Map([['s1', element]]),
      liveSegmentData: segments,
    },
  );
  assert.equal(locate(source), element);
  for (const changed of [
    { text: '另一句话' },
    { end_ms: 2400 },
    { start_ms: 1200 },
    { track: 'system' },
  ]) {
    segments.set('s1', { ...source, ...changed });
    assert.equal(locate(source), null);
  }
}
assert.match(text(app), /renderOnboardingAiDemo/);
for (const [language, copy] of Object.entries(
  localeContext.window.BreviaLocaleData.appCopy.aiOnboardingCopy,
)) {
  for (const key of ['during', 'after', 'serviceTitle', 'serviceHint', 'demoOff', 'replay']) {
    assert.ok(typeof copy[key] === 'string' && copy[key].trim(), `${language}: ${key}`);
  }
  const modes = copy.levels.filter(([value]) => value !== 'off');
  assert.equal(modes.length, 3, `${language}: three AI note modes`);
  assert.equal(new Set(modes.map(([, , description]) => description)).size, 3);
}
// AI 建议共用卡片，打字时收为徽标。
assert.match(text(html), /data-ai-suggestion/);
assert.match(text(html), /data-ai-request/);
assert.match(text(app), /function renderAiSuggestion/);
assert.match(text(app), /data-ai-accept/);
assert.match(text(app), /data-ai-ignore/);
assert.match(text(app), /data-ai-suggestion-badge/);
assert.match(text(tailwind), /\.ai-suggestion-card/);
assert.doesNotMatch(text(app), /ai-topic-divider|data-ai-topic|convertTopicToHeading/);
assert.match(text(tailwind), /\.ai-suggestion-badge/);
for (const copy of Object.values(localeContext.window.BreviaLocaleData.appCopy.aiAssistCopy)) {
  assert.equal(
    Object.keys(copy).some((key) => key.startsWith('empty')),
    false,
  );
}
// AI 辅助仅保留实时建议，不提供聊天式主动分析。
assert.doesNotMatch(text(desktopMain), /ai-note\.analyze/);
assert.doesNotMatch(text(preload), /analyze: invoke\('ai-note\.analyze'\)/);
assert.doesNotMatch(
  text(app),
  /function organizeNotes|function factCheckNotes|function recallWorkspace|function askMeeting/,
);
assert.doesNotMatch(text(html), /data-ai-actions|data-ai-action/);
assert.match(text(html), /class="brand-mark"[^>]*><img src="\.\/assets\/brevia-mark\.svg"/);
assert.match(text(html), /class="new-meeting-label">新建会议/);
assert.match(
  text(app),
  /const live = activeView === 'live' && meetingActive;[\s\S]*?classList\.toggle\('is-live-meeting', live\)/,
);
assert.doesNotMatch(text(tailwind), /\.app-shell\.is-live-meeting/);
assert.match(shellCss, /#desktop-statusbar \.task-summary/);
assert.doesNotMatch(text(tailwind), /task-working/);
assert.match(text(tailwind), /conic-gradient/);
assert.doesNotMatch(text(tailwind), /live-note-reference/);
assert.doesNotMatch(
  text(app),
  /bindLiveNoteReference|noteReferenceMarkdown|segmentTimestampMarkdown|data-add-segment-time/,
);
assert.doesNotMatch(text(app), /renderLiveNoteReference|liveNoteReference/);
assert.match(text(meetingDetail), /summaryGeneratingMeetingId === meeting\.id/);
assert.match(text(components), /const editing = Boolean\(d\[`\$\{scope\}Editing`\]\)/);
// AI 辅助笔记（阶段 6 Onboarding AI 配置页）。
assert.match(text(app), /function openOnboardingAi/);
assert.match(text(app), /function finishAiOnboarding/);
assert.match(text(app), /aiOnboardingCopy/);
assert.match(text(app), /data-onboarding-ai-finish/);
assert.match(text(app), /data-onboarding-ai-skip/);
assert.match(text(tailwind), /\.onboarding-ai-ways/);
assert.match(text(tailwind), /\.onboarding-ai-levels/);
// AI 辅助笔记仅保留快速建议与标记。
assert.match(text(components), /command === 'todo'/);
assert.match(text(components), /command === 'highlight'/);
// UI 修订：富文本/Markdown 切换为工具栏 SVG 图标 + Command+/；移除字幕搜索与头部模式页签。
assert.match(text(html), /<div data-live-notes-root><\/div>/);
assert.doesNotMatch(text(html), /notes-mode-tabs/);
assert.match(text(html), /class="detail-search-results"[\s\S]*data-close-transcript-search/);
assert.match(text(components), /data-open-transcript-search/);
assert.match(text(html), /data-transcript-search/);
assert.doesNotMatch(text(html), /class="icon-button cause-toggle"/);
assert.doesNotMatch(text(js), /type="date"/);
assert.match(text(components), /class="ui-date-trigger"/);
assert.match(text(app), /function filterDetailTranscript/);
assert.match(
  text(tailwind),
  /\.notes-find-pop\s+\{\s+position:\s+absolute;[^}]*top:\s+64px;[^}]*width:\s+min\(26rem/,
  'find and replace should overlay the editor content instead of taking a row',
);
assert.match(
  text(tailwind),
  /\.notes-find-pop\s+input\s+\{\s+min-width:\s+0;\s+height:\s+28px;/,
  'find and replace inputs should stay compact',
);
assert.doesNotMatch(
  text(components),
  /selection\.addRange\(range\); editor\.focus\(\);/,
  'find highlighting must not move focus from the find input',
);
assert.match(
  text(components),
  /document\.addEventListener\('pointerdown', closeFindOnOutsidePointer, \{ signal: listeners\.signal \}\)/,
  'clicking outside closes the find popover',
);
assert.match(
  text(components),
  /document\.execCommand\(event\.shiftKey \? 'outdent' : 'indent'\)/,
  'rich-text lists support nesting',
);
assert.match(text(components), /mode-toggle/);
assert.doesNotMatch(text(components), /mode-rich/);
assert.doesNotMatch(text(components), /mode-markdown/);
assert.match(text(components), /getMode\(\)\s+\{\s+return\s+mode;\s+\}/);
assert.match(text(components), /urlPop\.style\.position = 'fixed'/);
assert.match(text(components), /openUrlPop\(command, button\)/);
assert.match(
  text(components),
  /imageInput\.accept = 'image\/png,image\/jpeg,image\/gif,image\/webp'/,
);
assert.match(text(components), /file\.size > 10 \* 1024 \* 1024/);
assert.match(text(components), /file\s*\.arrayBuffer\(\)/);
assert.doesNotMatch(text(components), /readAsDataURL|data_url/);
assert.match(
  text(components),
  /meeting\.noteImage\.save\(\{\s*meeting_id:\s*meetingId,\s*mime_type:\s*file\.type,\s*bytes,?\s*\}/,
);
const noteImageAddress =
  'brevia-note://fa3b618c-ce90-4c28-8137-ac1e32865df0/e5a140ba-79e8-4ab2-9f92-f778601d0dc2.png';
const webviewImageAddress = noteImageAddress.replace(
  'brevia-note://',
  'http://brevia-note.localhost/',
);
assert.equal(componentContext.sanitizeUrl(noteImageAddress), noteImageAddress);
componentContext.__BREVIA_PLATFORM__ = 'win32';
assert.equal(componentContext.sanitizeUrl(noteImageAddress), webviewImageAddress);
assert.equal(componentContext.sanitizeUrl('javascript:alert(1)'), '#');
assert.equal(componentContext.noteImageMarkdownUrl(webviewImageAddress), noteImageAddress);
assert.equal(
  componentContext.noteImageMarkdownUrl('http://brevia-note.localhost.evil.test/a/b.png'),
  'http://brevia-note.localhost.evil.test/a/b.png',
);
assert.equal(
  componentContext.htmlToMarkdown({
    childNodes: [
      {
        nodeType: 1,
        tagName: 'P',
        childNodes: [
          {
            nodeType: 1,
            tagName: 'IMG',
            childNodes: [],
            getAttribute: (name) => (name === 'src' ? webviewImageAddress : 'photo'),
          },
        ],
      },
    ],
  }),
  `![photo](${noteImageAddress})`,
);
delete componentContext.__BREVIA_PLATFORM__;
assert.match(
  text(desktopMain),
  /function saveNoteImage\([\s\S]{0,700}Image must be 10 MB or smaller/,
);
{
  const source = text(desktopMain).match(
    /handleIpc\('meeting\.note-image\.save', (async [\s\S]*?)\n  \}\);/,
  )[1];
  const own = {},
    overlay = {},
    saved = [];
  const save = runInNewContext('(' + source + '\n})', {
    noteImage: { parse: (value) => value },
    desktop: {
      mainWindow: { webContents: own },
      capsule: { webContents: overlay },
      state: { meetingId: 'current', phase: 'recording' },
    },
    worker: {
      request: async (method, { meeting_id }) => {
        assert.equal(method, 'meeting.get');
        if (meeting_id === 'missing') throw new Error('missing');
      },
    },
    saveNoteImage: ({ meeting_id }) => saved.push(meeting_id),
    mainText: (key) => key,
  });
  await save({ sender: own }, { meeting_id: 'other' });
  await save({ sender: overlay }, { meeting_id: 'current' });
  await assert.rejects(save({ sender: overlay }, { meeting_id: 'other' }));
  await assert.rejects(save({ sender: {} }, { meeting_id: 'current' }));
  await assert.rejects(save({ sender: own }, { meeting_id: 'missing' }));
  assert.deepEqual(saved, ['other', 'current']);
}
assert.match(text(desktopMain), /protocol\.handle\('brevia-note'/);
assert.match(text(preload), /noteImage: \{ save: invoke\('meeting\.note-image\.save'\) \}/);
assert.match(text(html), /img-src 'self' data: brevia-note:/);
assert.doesNotMatch(text(components), /note-reference|syncNoteReferenceRail/);
assert.match(text(components), /\[\s*'table',\s+'插入表格'/);
assert.match(text(components), /tag === 'table'/);
assert.match(text(tailwind), /\.notes-url-pop \{[^}]*display: flex/);
// 表格可以自选行列数：默认仍是 2×2，选择器同时提供网格快选与数字精确输入。
assert.match(
  text(components),
  /const NOTE_TABLE_LIMITS = \{ columns: 20, rows: 50, gridColumns: 10, gridRows: 8 \}/,
);
assert.match(text(components), /data-notes-table-rows/, 'table picker exposes a row count field');
assert.match(
  text(components),
  /data-notes-table-columns/,
  'table picker exposes a column count field',
);
assert.match(
  text(components),
  /data-notes-table-cell="\$\{column \+ 1\}:\$\{row \+ 1\}"/,
  'table picker grid reports the hovered size',
);
assert.match(
  text(components),
  /command === 'table'\) openTablePop\(button\)/,
  'the table button opens the size picker',
);
assert.match(
  text(components),
  /document\.addEventListener\(\s*'pointerdown',\s+closeTablePopOnOutsidePointer,\s+\{\s+signal:\s+listeners\.signal,?\s*\}\)/,
  'clicking outside closes the table picker',
);
assert.match(
  text(components),
  /tablePop\.hidden = true;[\s\S]{0,80}\}/,
  'switching editor mode closes the table picker',
);
assert.match(text(tailwind), /\.notes-table-pop \{[^}]*display: grid/);
assert.match(text(tailwind), /\.notes-table-grid button\.is-on/);
assert.match(text(tailwind), /\.notes-table-fields input \{[^}]*width: 56px/);
assert.equal(componentContext.clampTableSize('7', 20), 7);
assert.equal(componentContext.clampTableSize('', 50), 1, 'an empty field falls back to one row');
assert.equal(componentContext.clampTableSize(999, 20), 20, 'column count is capped');
assert.equal(componentContext.clampTableSize(-3, 50), 1);
assert.equal(
  componentContext.noteTableHtml({ columns: 3, rows: 3 }),
  '<table><thead><tr><th>列 1</th><th>列 2</th><th>列 3</th></tr></thead><tbody><tr><td>内容</td><td>内容</td><td>内容</td></tr><tr><td>内容</td><td>内容</td><td>内容</td></tr></tbody></table><p><br></p>',
  'rich text inserts the requested number of columns and rows',
);
assert.equal(
  componentContext.noteTableMarkdown({ columns: 2, rows: 2 }),
  '| 列 1 | 列 2 |\n| --- | --- |\n| 内容 | 内容 |',
  'markdown keeps the previous 2×2 default',
);
assert.equal(
  componentContext.noteTableMarkdown({ columns: 2, rows: 4 }).split('\n').length,
  5,
  'markdown emits the header, separator and one line per body row',
);
assert.match(text(components), /Array\.from\(\s*\{\s+length:\s+NOTE_TABLE_LIMITS\.gridRows\s+\}/);
// 引用（blockquote）与标题都是可切换的块格式，再次点击回到正文。
assert.match(
  text(components),
  /if\s+\(quote\)\s+\{\s+placeCaretAtEnd\(unwrapBlockquote\(quote\)\)/,
  'quote can be turned off again',
);
assert.doesNotMatch(
  text(components),
  /command === 'quote'\) document\.execCommand/,
  'the quote button must not always re-apply the blockquote',
);
assert.match(
  text(components),
  /block\.tagName\.toLowerCase\(\)\s+===\s+command\)\s+\{\s+placeCaretAtEnd\(retagBlock\(block,\s+'p'\)\)/,
  'headings can be turned off again',
);
assert.match(
  text(components),
  /const blocks = \[\.\.\.quote\.children\]\.filter/,
  'exiting a quote preserves its inner blocks',
);
assert.match(text(components), /function syncToolbarState\(\)/);
assert.match(
  text(components),
  /document\.addEventListener\('selectionchange', syncToolbarState, \{ signal: listeners\.signal \}\)/,
  'active block formats are reflected on the toolbar',
);
assert.match(text(components), /button\.classList\.toggle\('is-active', active\)/);
assert.doesNotMatch(text(components), /class="jump"/);
assert.match(text(tailwind), /\.caption-signals\s+\{[^}]*white-space:\s+nowrap;\s+flex:\s+none/);
assert.match(text(app), /event\.key !== '\/'/);
assert.match(text(app), /editor\.setMode\(editor\.getMode\(\)/);
assert.match(text(tailwind), /notes-toolbar button\.is-active/);
// 暂停录制后界面必须显示已暂停：实时页 header、迷你控件与会议列表三处同步。
assert.match(
  text(html),
  /<span class="recording" id="live-recording-state">/,
  'the live header recording pill is addressable',
);
assert.match(text(app), /function renderRecordingState\(paused, saving = false\) \{/);
assert.match(
  text(app),
  /'#live-recording-state', '#mini-meeting \.mini-recording'/,
  'pause state reaches both live indicators',
);
assert.match(
  text(app),
  /\['#live-recording-state', '#mini-meeting \.mini-recording'\]\.forEach[\s\S]{0,320}badge\.classList\.toggle\('is-paused', paused\)/,
);
assert.match(
  text(app),
  /const label = saving \? '正在保存录音' : paused \? '已暂停' : '正在录制';/,
);
assert.match(
  text(app),
  /label: paused \? '已暂停' : '正在录制', paused/,
  're-rendering from backend data keeps a paused meeting paused',
);
assert.match(
  text(app),
  /active\.status = \{ \.\.\.active\.status, label, paused \};[\s\S]{0,80}renderMeetingList\(\)/,
  'the meeting list row follows the pause state',
);
assert.match(
  text(app),
  /button\.innerHTML = .*interfaceIcon\(paused \? 'play' : 'pause'\).*;\s*renderRecordingState\(paused\);/,
  'the pause button also refreshes the recording state',
);
for (const paused of [false, true]) {
  const row = componentContext.renderNavigationMeeting(
    {
      id: 'active-state',
      statusCode: 'recording',
      title: 'Meeting',
      meta: '',
      tags: [],
      status: { tone: 'processing', paused, label: paused ? '已暂停' : '正在录制' },
    },
    0,
  );
  assert.match(row, new RegExp(paused ? 'is-paused' : 'is-recording'));
  assert.match(
    row,
    new RegExp('aria-label="[^"]*' + (paused ? '已暂停' : '正在录制') + '[^"]*"'),
    'active recording state remains accessible in meeting navigation',
  );
  assert.match(row, /navigation-meeting-signal/);
}
// 暂停态改用警示色（令牌），不再沿用录制红——断言角色而不是字面值。
assert.match(
  text(tailwind),
  /\.recording\.is-paused\s+\{\s+@apply\s+text-\(--color-warning\)/,
  'paused stops using the recording red',
);
assert.match(text(tailwind), /\.mini-recording\.is-paused/);
assert.match(text(tailwind), /\.meeting-status \.status\.is-paused/);

assert.ok(
  modelManifest.every(
    (model) => !model.stages.some((stage) => ['streaming', 'punctuation'].includes(stage)),
  ),
);

assert.doesNotMatch(text(app), /streamingModelId/);
assert.match(text(app), /isRefined: true,\s*updateFinalized: true,\s*clearCurrentIfMatch: true/);

// 模型下架不改写或隐藏历史精修；下一次选型与稿件来源分别记录。
assert.doesNotMatch(text(meetingDetail), /ignoreRefined|modelRetired/);
assert.match(text(meetingDetail), /refinedModelApplied = meeting\.transcript_model_id/);
assert.match(text(meetingDetail), /latestTranscriptSegments\(meeting\)/);
// 判定本身已用合成输入验证（见 app-utils 的行为断言）；这里确认展示模式跟着**模型能力**
// 分流，而不是跟着数据里有没有时间戳字段走。
assert.match(text(components), /d\.refinedMode === 'fulltext'/);
{
  const refinedTranscript = [
    { speaker: { id: 'first', name: 'Chen' } },
    { speaker: { id: 'second', name: 'Chen' } },
  ];
  const originalTranscript = [{ speaker: { id: 'old', name: 'Original' } }];
  const detail = {
    hasRefined: true,
    refinedMode: 'timestamps',
    refinedTranscript,
    originalTranscript,
    transcriptSpeaker: 'second',
    transcriptEditable: true,
  };
  assert.equal(detailTabbarContext.detailTranscriptEntries(detail), refinedTranscript);
  const filter = detailTabbarContext.renderTranscriptSpeakerFilter(detail);
  assert.match(filter, /data-clear-speaker-filter/);
  assert.match(filter, /Chen/);
  assert.equal(
    detailTabbarContext.renderTranscriptSpeakerFilter({ ...detail, transcriptSpeaker: '' }),
    '',
  );
  const original = { ...detail, transcriptVersion: 'original', transcriptSpeaker: 'old' };
  assert.equal(detailTabbarContext.detailTranscriptEntries(original), originalTranscript);
  assert.match(detailTabbarContext.renderTranscriptSpeakerFilter(original), /Original/);
}
// 设置可下载模型与已安装模型共同展示；默认值优先已安装，切换服务不会丢失密钥草稿。
summaryContext.locale = 'zh';
summaryContext.settingsModal.classList.contains = (name) => name === 'settings-page';
summaryContext.modelCatalog = summaryCatalogModels;
summaryContext.modelPaths = new Map([['qwen3.5-4b-q4km', '/tmp/installed']]);
summaryContext.selectedBuiltinModel = '';
summaryContext.summaryConfigDraft = {
  version: 2,
  enabled: false,
  provider: 'built-in',
  providers: {},
};
summaryContext.renderSummaryModelModal();
assert.doesNotMatch(summaryNodes['.modal-body'].innerHTML, /class="model-editor"/);
assert.match(summaryNodes['.modal-body'].innerHTML, /data-ai-settings-tab="summary-model"/);
assert.match(summaryNodes['.modal-body'].innerHTML, /data-ai-settings-tab="ai-assist"/);
assert.match(summaryNodes['.modal-body'].innerHTML, /name="model" value="qwen3.5-4b-q4km"/);
assert.doesNotMatch(summaryNodes['.modal-body'].innerHTML, /type="submit" disabled/);
const onlineDraft = { provider: 'openai', providers: {} };
summaryContext.modelConfigSecrets.set(onlineDraft, { openai: 'draft-key' });
const onlineMarkup = summaryContext.renderModelConfigFields(onlineDraft, '').markup;
assert.match(onlineMarkup, /value="draft-key"/);
assert.match(onlineMarkup, /data-toggle-secret/);
assert.doesNotMatch(onlineMarkup, /data-value="built-in"/);
summaryContext.settingsModal.classList.contains = () => false;

// 进阶设置表单必须覆盖 settings.json 的每个字段，并把两层配置渲染成可保存的路径。
const advancedContext = {
  interfaceIcon: summaryContext.interfaceIcon,
  window: localeContext.window,
  locale: 'zh',
  escapeHtml: (value) => String(value ?? ''),
};
runInNewContext(
  `${summaryConst('const advancedSettingCopy = ')}${summaryFn('renderAdvancedSettings')}\nthis.advancedSettingCopy = advancedSettingCopy; this.renderAdvancedSettings = renderAdvancedSettings;`,
  advancedContext,
);
const advancedSettings = JSON.parse(await readFile('../backend/settings.json', 'utf8'));
const advancedMetadata = {
  vad_runtime: 'sherpa-onnx==1.13.8',
  inactive_fields: [],
  speech_cap_minimum: 1,
  speech_cap_default_seconds: 22,
  speech_window_seconds: 512 / 16000,
  speech_overlap_seconds: 0.4,
  field_constraints: {
    'audio.sample_rate': { min: 16000, max: 16000, step: 1, read_only: true },
    'audio.chunk_seconds': { min: 1, step: 1 },
    'live_asr.max_speech_seconds': { min: 0, step: 'any' },
    'live_asr.quiet_speech_recovery': { min: 0, max: 1, step: 1 },
    'live_asr.quiet_speech_max_seconds': { min: 0, exclusive_min: true, step: 'any' },
    'vad.zh.threshold': { min: 0, max: 1, step: 'any' },
  },
};
const advancedMarkup = advancedContext.renderAdvancedSettings(advancedSettings, advancedMetadata);
const mlxMetadata = {
  ...advancedMetadata,
  vad_runtime: 'mlx-audio',
  inactive_fields: [
    'quiet_speech_min_seconds',
    'quiet_speech_max_seconds',
    'quiet_speech_level_ratio',
  ],
};
const mlxAdvanced = advancedContext.renderAdvancedSettings(advancedSettings, mlxMetadata);
assert.match(mlxAdvanced, /name="live_asr.max_speech_seconds"[^>]*min="0"/);
assert.match(mlxAdvanced, /0 \/ ≥ 1 s/);
assert.doesNotMatch(mlxAdvanced, /name="live_asr.quiet_speech_min_seconds"/);
assert.match(mlxAdvanced, /name="live_asr.quiet_speech_recovery"[^>]*min="0" max="1" step="1"/);
assert.match(advancedMarkup, /name="audio.sample_rate"[^>]*readonly[^>]*value="16000"/);
assert.match(advancedMarkup, /name="vad.zh.threshold"[^>]*min="0" max="1" step="any"/);
assert.match(advancedMarkup, /name="audio.chunk_seconds"[^>]*min="1" step="1"/);
assert.ok(mlxAdvanced.includes(advancedContext.advancedSettingCopy.zh.mlxQuietHint));
assert.ok(!advancedMarkup.includes(advancedContext.advancedSettingCopy.zh.mlxQuietHint));
assert.ok(advancedMarkup.includes(advancedContext.advancedSettingCopy.zh.defaultSilenceHint));
assert.ok(
  advancedMarkup.includes(advancedContext.advancedSettingCopy.zh.hints.diarization_chunk_ms),
);
const advancedPaths = [...advancedMarkup.matchAll(/name="([^"]+)"/g)].map((match) => match[1]);
const leafPaths = (node, prefix = '') =>
  Object.entries(node).flatMap(([key, value]) =>
    value && typeof value === 'object' ? leafPaths(value, `${prefix}${key}.`) : [`${prefix}${key}`],
  );
assert.deepEqual(
  advancedPaths.sort(),
  leafPaths(advancedSettings).sort(),
  'only effective settings are rendered, preserving their original paths',
);
assert.match(
  advancedMarkup,
  /name="vad\.zh\.threshold"/,
  'nested voice detection settings keep their full path',
);
assert.match(
  advancedMarkup,
  /advanced-settings-subgroup/,
  'nested settings get their own subheading',
);
const advancedKeys = [...new Set(advancedPaths.map((path) => path.split('.').at(-1)))].sort();
for (const copy of Object.values(advancedContext.advancedSettingCopy)) {
  assert.deepEqual(Object.keys(copy.fields).sort(), advancedKeys);
  assert.deepEqual(Object.keys(copy.hints).sort(), advancedKeys);
}
for (const key of advancedKeys) {
  for (const code of ['zh', 'en', 'es', 'ja', 'ko', 'fr', 'de', 'ru']) {
    assert.ok(
      advancedContext.advancedSettingCopy[code].fields[key],
      `missing ${code} label for ${key}`,
    );
    const hint = advancedContext.advancedSettingCopy[code].hints[key];
    assert.ok(hint?.length > 10, `missing ${code} explanation for ${key}`);
    advancedContext.locale = code;
    const markup = advancedContext.renderAdvancedSettings(advancedSettings, advancedMetadata);
    assert.ok(markup.includes(hint));
    const mlxMarkup = advancedContext.renderAdvancedSettings(advancedSettings, mlxMetadata);
    assert.ok(mlxMarkup.includes(advancedContext.advancedSettingCopy[code].mlxQuietHint));
    assert.ok(mlxMarkup.includes(advancedContext.advancedSettingCopy[code].defaultSilenceHint));
  }
}
assert.doesNotMatch(
  JSON.stringify(advancedContext.advancedSettingCopy),
  /punctuation|endpoint_rule/,
  'labels for removed settings are gone',
);

assert.doesNotMatch(advancedMarkup, /用于本地运行配置|undefined/);
assert.match(mlxAdvanced, /0 使用默认 22 秒/);
advancedContext.locale = 'zh';

// 条件值与联动下限要随输入更新；原生 required / min / max / step 由 E2E 验证。
advancedContext.advancedSettings = advancedMetadata;
runInNewContext(summaryFn('validateAdvancedSettings'), advancedContext);
const makeAdvancedInput = (name, valueAsNumber) => {
  const hint = { textContent: 'range' };
  return {
    name,
    valueAsNumber,
    closest: () => ({ querySelector: () => hint }),
    setCustomValidity(message) {
      this.error = message;
    },
  };
};
const capInput = makeAdvancedInput('live_asr.max_speech_seconds', 0.5);
const speechInput = makeAdvancedInput('vad.zh.min_speech_duration', 0.3);
const durationInput = makeAdvancedInput('vad.zh.max_speech_duration', 30);
const quietMin = makeAdvancedInput('live_asr.quiet_speech_min_seconds', 1);
const quietMax = makeAdvancedInput('live_asr.quiet_speech_max_seconds', 0);
const advancedForm = {
  querySelectorAll: () => [capInput, speechInput, durationInput, quietMin, quietMax],
};
advancedContext.validateAdvancedSettings(advancedForm);
assert.ok(capInput.error, 'positive caps below the supported minimum are invalid');
assert.ok(quietMax.error, 'exclusive lower bounds reject zero');
assert.ok(quietMin.error, 'quiet speech minimum must fit in the maximum span');
capInput.valueAsNumber = 0;
quietMax.valueAsNumber = 20;
advancedContext.validateAdvancedSettings(advancedForm);
assert.equal(capInput.error, '', 'zero uses the default cap');
assert.equal(quietMax.error, '');
assert.equal(quietMin.error, '');
speechInput.valueAsNumber = 3;
capInput.valueAsNumber = 1;
advancedContext.validateAdvancedSettings(advancedForm);
assert.ok(durationInput.min > 3, 'VAD cap includes overlap and window padding');
assert.ok(capInput.error, 'live cap follows an increased minimum utterance duration');
speechInput.valueAsNumber = 0.3;
advancedContext.validateAdvancedSettings(advancedForm);
assert.equal(durationInput.min, 1);
assert.equal(capInput.error, '', 'lowering the minimum removes stale input errors');

// 首次精修与重新精修都要能改「会议语言」和「识别模型」。
summaryContext.BreviaI18n = meetingLanguages.window.BreviaI18n;
const refineModelCandidates = [
  ['funasr-nano-int8', 'FunASR Nano int8', ''],
  ['qwen3-asr-0.6b-int8', 'Qwen3-ASR 0.6B · 838MB', 'Recommended'],
];
for (const hasRefined of [false, true]) {
  const markup = summaryContext.renderRefineStatus({
    hasRefined,
    refineState: 'idle',
    language: 'zh',
    refinedModelId: 'funasr-nano-int8',
    refinedModelAppliedName: 'FunASR Nano int8',
    refinedModelOptions: refineModelCandidates,
  });
  assert.match(markup, /data-flow-select-choice="refine-language" data-value="zh"/);
  assert.match(markup, /data-flow-select-choice="refine-language" data-value="auto"/);
  assert.match(markup, /data-flow-select-choice="refine-language" data-value="es"/);
  assert.doesNotMatch(markup, /<select/);
  assert.match(markup, /data-refine-model-row/, 'both menus expose the refinement-model row');
  assert.match(
    markup,
    /name="refine-model" value="funasr-nano-int8"/,
    'the current model is pre-selected',
  );
  assert.match(
    markup,
    /data-flow-select-choice="refine-model" data-value="qwen3-asr-0.6b-int8"/,
    'other candidates are offered',
  );
  assert.match(
    markup,
    /data-flow-select-choice="refine-model" data-value="qwen3-asr-0\.6b-int8"[^>]*><span>Qwen3-ASR 0\.6B · 838MB<\/span>/,
    'uninstalled candidates carry their size',
  );
  if (hasRefined) {
    assert.doesNotMatch(markup, /data-refine-action="original"/);
    detailTabbarContext.detailActiveTab = 'transcript';
    Object.assign(detailTabbarContext.uiData.detail, {
      hasRefined,
      transcriptEditing: false,
      refinedModelAppliedName: 'FunASR Nano int8',
    });
    const toolbar = detailTabbarContext.renderDetailTabbar();
    assert.doesNotMatch(toolbar, /refine-state is-done|已精修|已润色/);
    assert.match(toolbar, /data-transcript-version="refined" title="FunASR Nano int8"/);
    const previous = detailTabbarContext.uiData.detail;
    detailTabbarContext.uiData.detail = {
      ...previous,
      transcriptVersion: 'polished',
      transcript: [{}, {}],
      polishCount: 1,
      transcriptEditable: true,
    };
    const polished = detailTabbarContext.renderDetailTabbar();
    assert.doesNotMatch(polished, /refine-state is-done|已精修|已润色|data-edit-transcript/);
    assert.match(polished, /data-transcript-version="polished" title="1\/2 · 其余显示原文"/);
    detailTabbarContext.uiData.detail.refineState = 'refining';
    assert.match(detailTabbarContext.renderDetailTabbar(), /正在精修/);
    detailTabbarContext.uiData.detail = previous;
  } else {
    assert.doesNotMatch(markup, /已精修 ·/, 'no applied-model suffix before the first refinement');
    assert.match(markup, /data-refine-action="start"/);
  }
}
// 模型清单还没加载完（没有候选）时不能渲染一个空的模型选择框。
assert.doesNotMatch(
  summaryContext.renderRefineStatus({ hasRefined: false, refineState: 'idle', language: 'zh' }),
  /data-refine-model-row/,
);
// 精修菜单的模型选择与「只在显式改过时才点名」的状态机，必须在 app.js 里接线。
assert.match(text(app), /data-flow-select-choice="refine-model"/);
assert.match(text(app), /uiData\.detail\.refinedModelPinned = true/);
assert.match(text(app), /function pinnedRefineModel\(\)/);
assert.match(text(app), /function refineWithSelectedModel\(numSpeakers\)/);
assert.match(text(app), /\.\.\.\(modelId \? \{ refined_model_id: modelId \} : \{\}\)/);
assert.match(text(app), /refineWithSelectedModel\(refineNumSpeakers\(\)\)/);
assert.match(
  text(meetingDetail),
  /refinedModelOptions = refinedModelOptions\(uiData\.detail\.language\)/,
);
assert.match(text(meetingDetail), /refinedModelAppliedName/);
assert.ok(localeContext.window.BreviaLocaleData.catalog.en.labels['识别模型']);
for (const copy of [
  '重新精修',
  '该会议已有逐句修改。重新精修可能改变分段，使这些修改不再出现在当前逐字稿中。原稿仍保存在本机历史数据中。',
  'Refinement may change segment boundaries',
]) {
  assert.ok(text(i18nData).includes(copy), `missing i18n copy: ${copy}`);
}
assert.match(
  text(css),
  /\.refine-menu-speakers input:not\(\[type=checkbox\]\):not\(\[type=range\]\):not\(\[type=radio\]\),\.refine-menu-speakers \.flow-select-toggle\{[^}]*height:32px/,
);
const viewNode = (id) => {
  const classes = new Set(['active']);
  return {
    id,
    classList: {
      contains: (name) => classes.has(name),
      add: (...names) => names.forEach((name) => classes.add(name)),
      remove: (...names) => names.forEach((name) => classes.delete(name)),
    },
  };
};
const viewA = viewNode('a-view'),
  viewB = viewNode('b-view'),
  viewC = viewNode('c-view');
let visibleView = viewA;
const navigationContext = {
  meetingTabs: { remember() {}, sync() {} },
  correctionDraft: null,
  correctionPanelState: null,
  uiData: { detail: {} },
  closeCorrectionPanel() {},
  closeSegmentProfilePanel() {},
  closeSegmentContextMenu() {},
  closeSearchPopup() {},
  closeMeetingPopovers() {},
  syncCurrentMeetingNavigation() {},
  pageTransition: null,
  pageTransitionRevision: 0,
  viewReturnFocus: new Map(),
  BreviaMotion: { cancel() {}, enter() {} },
  modalRequestRevision: 0,
  activeView: 'a',
  settingsModal: { hidden: true },
  onboardingPage: undefined,
  breviaClient: null,
  document: {
    querySelector: (selector) =>
      selector === '.view.active' ? visibleView : { classList: { toggle() {} } },
    querySelectorAll: () => [],
  },
  meetingActive: false,
  crumb: {},
  prepareView: { dataset: {} },
  t: (value) => value,
  locale: 'en',
  catalog: { en: { views: { a: 'A', b: 'B', c: 'C' } } },
  activeLibraryNav: 'all-meetings',
  selectLibraryNav() {},
  resetDetailHeaderCollapse() {},
  renderMiniPlayback() {},
  syncPhonePreview() {},
  matchMedia: () => ({ matches: false }),
  window: { scrollTo() {} },
};
runInNewContext(`async ${summaryFn('transitionPage')}`, navigationContext);
const firstNavigation = navigationContext.transitionPage(viewA, viewB, () => {
  visibleView = viewB;
});
const secondNavigation = navigationContext.transitionPage(viewA, viewC, () => {
  visibleView = viewC;
});
await firstNavigation;
await secondNavigation;
assert.equal(visibleView, viewC, 'navigation does not wait for visual animation');
assert.equal(
  navigationContext.activeView,
  'c',
  'all transition callers update the same active view state',
);
assert.ok(
  !viewA.classList.contains('active') &&
    !viewB.classList.contains('active') &&
    viewC.classList.contains('active'),
);
// 会议库直接调用 transitionPage，必须与 showView 一样释放设置页。
let settingsClosed = false;
const appShellStub = { inert: true, classList: { toggle() {} } };
navigationContext.settingsModal = viewNode('settings-modal');
navigationContext.settingsModal.hidden = false;
navigationContext.settingsModal.classList.add('settings-page');
navigationContext.closeModal = () => {
  settingsClosed = true;
};
navigationContext.clearTimeout = () => {};
navigationContext.modalDismissTimer = undefined;
navigationContext.document.body = { classList: { remove() {} } };
navigationContext.document.querySelector = (selector) =>
  selector === '.view.active' ? visibleView : appShellStub;
const libraryNavigation = navigationContext.transitionPage(viewC, viewA);
await libraryNavigation;
assert.ok(
  settingsClosed && navigationContext.settingsModal.hidden && !appShellStub.inert,
  '离开设置后会议库可交互',
);
// 慢业务清理仍串行，但尚未开始的中间意图不会排成长动画队列。
let finishNavigation;
const appliedNavigation = [];
const heldNavigation = navigationContext.transitionPage(
  viewA,
  viewB,
  () =>
    new Promise((resolve) => {
      finishNavigation = resolve;
    }),
);
const skippedNavigation = navigationContext.transitionPage(viewA, viewC, () =>
  appliedNavigation.push('stale'),
);
const latestNavigation = navigationContext.transitionPage(viewA, viewA, () =>
  appliedNavigation.push('latest'),
);
finishNavigation();
await Promise.all([heldNavigation, skippedNavigation, latestNavigation]);
assert.deepEqual(appliedNavigation, ['latest']);
{
  const cancelled = {
    ...navigationContext,
    activeView: 'live',
    meetingActive: true,
    correctionDraft: {},
    settleCorrectionDraft: async () => false,
    minimizeMeeting: () => assert.fail('取消离开时不应最小化会议'),
    setLibraryVisible: () => assert.fail('取消离开时不应改变侧栏状态'),
  };
  runInNewContext(
    `async ${summaryFn('transitionPage')}\nasync ${summaryFn('showLibraryNav')}`,
    cancelled,
  );
  await cancelled.showLibraryNav('all-meetings');
  assert.equal(cancelled.activeView, 'live');
}

const liveElement = () => ({
  classList: { add() {}, remove() {} },
  setAttribute() {},
  removeAttribute() {},
  querySelector: () => null,
  replaceWith() {},
  remove() {},
});
const liveCacheContext = {
  activeView: 'live',
  segmentSpeakerDraft: null,
  correctionDraft: null,
  correctionPanel: { hidden: true },
  liveSegments: new Map(),
  liveSegmentData: new Map(),
  maxLiveSegments: 500,
  followLiveTranscript: false,
  isAtLiveBottom: () => false,
  formatMeetingTime: () => '',
  formatSpeakerName: summaryContext.formatSpeakerName,
  t: (value) => value,
  floatingCaptionMode: null,
  latestLiveSegmentId: null,
  document: { createElement: () => ({ content: { firstElementChild: liveElement() } }) },
  renderTranscriptSegment: ({ segmentId, live }) => {
    assert.ok(live && segmentId, '实时字幕必须保留可定位的段落 ID');
    return '';
  },
  transcript: { querySelectorAll: () => [], insertBefore() {} },
};
const liveRenderStart = summaryAppSource.indexOf('  const renderLiveEvent = ');
runInNewContext(
  summaryAppSource.slice(liveRenderStart, summaryAppSource.indexOf('\n  };', liveRenderStart) + 5) +
    '\nthis.renderLiveEvent = renderLiveEvent;',
  liveCacheContext,
);
for (let index = 0; index < 505; index++)
  liveCacheContext.renderLiveEvent({
    segment_id: `s${index}`,
    revision: 1,
    speaker: 'spk-1',
    start_ms: index,
    end_ms: index + 1,
    text: 'test',
  });
liveCacheContext.segmentSpeakerDraft = { segmentId: 's504' };
liveCacheContext.isAtLiveBottom = () => true;
liveCacheContext.renderLiveEvent({
  segment_id: 's505',
  revision: 1,
  speaker: 'spk-1',
  text: 'new',
  start_ms: 505,
  end_ms: 506,
});
liveCacheContext.segmentSpeakerDraft = null;
liveCacheContext.isAtLiveBottom = () => false;
assert.equal(liveCacheContext.liveSegments.size, 500);
assert.equal(
  liveCacheContext.liveSegmentData.size,
  500,
  'deduplication revisions share the bounded segment cache',
);
liveCacheContext.renderLiveEvent({
  segment_id: 's504',
  revision: 1,
  speaker: 'spk-1',
  text: 'duplicate',
});
assert.equal(
  liveCacheContext.liveSegmentData.get('s504').text,
  'test',
  'repeated revisions cannot overwrite a retained segment',
);
liveCacheContext.renderLiveEvent({
  segment_id: 'missing-speaker',
  revision: 1,
  speaker: null,
  start_ms: 505,
  end_ms: 506,
  text: 'valid caption',
});
assert.equal(liveCacheContext.liveSegmentData.get('missing-speaker').text, 'valid caption');
assert.doesNotMatch(
  summaryAppSource,
  /liveSegmentRevisions/,
  'there is no second unbounded revision cache',
);
// 恢复手机会议后，已有字幕也必须支持加入笔记、去重和缓存淘汰。
{
  const restoredNodes = Array.from({ length: 500 }, liveElement);
  Object.assign(liveCacheContext, {
    transcriptPolish: { liveText: (segment) => segment.text },
    breviaClient: { state: { meeting: null } },
    timer: undefined,
    clearInterval() {},
    activateMeeting() {
      liveCacheContext.liveSegments.clear();
      liveCacheContext.liveSegmentData.clear();
      liveCacheContext.latestLiveSegmentId = null;
    },
    renderSegmentData: (segment) => ({ ...segment, segmentId: segment.id }),
    liveNotesEditor: { setMarkdown() {}, getMarkdown: () => 'Keep these notes' },
  });
  liveCacheContext.transcript.children = restoredNodes;
  liveCacheContext.document.querySelector = (selector) =>
    selector === '#transcript-scroll' ? liveCacheContext.transcript : {};
  runInNewContext(
    summaryFn('adoptMobileMeeting') + '\n' + summaryFn('segmentInfoFor'),
    liveCacheContext,
  );
  liveCacheContext.adoptMobileMeeting({
    id: 'restored-phone',
    tags: ['手机录音'],
    notes: 'Keep these notes',
    segments: Array.from({ length: 505 }, (_, index) => ({
      id: `restored-${index}`,
      revision: 3,
      text: 'restored text',
      start_ms: index * 1000,
      end_ms: (index + 1) * 1000,
      speaker_name: 'Pat',
    })),
  });
  assert.equal(
    liveCacheContext.segmentInfoFor('restored-phone', 'restored-504')?.text,
    'restored text',
  );
  assert.equal(liveCacheContext.latestLiveSegmentId, 'restored-504');
  assert.equal(liveCacheContext.liveSegments.size, 500);
  assert.equal(liveCacheContext.liveSegmentData.has('restored-0'), false);
  assert.equal(liveCacheContext.liveSegments.get('restored-5'), restoredNodes[0]);
  liveCacheContext.renderLiveEvent({ segment_id: 'restored-504', revision: 3, text: 'duplicate' });
  assert.equal(liveCacheContext.liveSegmentData.get('restored-504').text, 'restored text');
}

for (const code of ['zh', 'en', 'es', 'ja', 'ko', 'fr', 'de', 'ru']) {
  const data = localeContext.window.BreviaLocaleData;
  assert.ok(data.appCopy.summaryModelCopy[code].featureIntro);
  if (code !== 'en')
    for (const key of ['译文: 开', '已完成精修', '说话人', '悬浮字幕：开', '精修字稿'])
      assert.notEqual(data.catalog[code].labels[key], data.catalog.en.labels[key]);
  if (code !== 'zh') assert.ok(data.appCopy.aiOnboardingCopy[code].proactivityHint);
  for (const key of [
    'error.audio_backpressure',
    'error.worker_exited',
    'error.worker_recovery',
    'error.storage_recovery',
    'error.storage_recovery_hint',
    'error.storage_unavailable',
  ])
    assert.ok(data.catalog[code].labels[key]);
}
const editsContext = { currentMeetingDetail: { segments: [{ version: 'live', user_edited: 1 }] } };
runInNewContext(summaryFn('meetingHasUserEdits'), editsContext);
assert.equal(
  editsContext.meetingHasUserEdits(),
  true,
  'edited live segments must warn before refinement',
);
editsContext.currentMeetingDetail.segments[0].user_edited = 0;
assert.equal(editsContext.meetingHasUserEdits(), false);
const refinementCalls = [];
let confirmRefinement;
Object.assign(editsContext, {
  pinnedRefineModel: () => undefined,
  t: (key) => key,
  openConfirmation: (_title, _message, confirm) => {
    confirmRefinement = confirm;
  },
  startRefinement: (...args) => refinementCalls.push(args),
});
runInNewContext(summaryFn('refineWithSelectedModel'), editsContext);
for (const modelId of [undefined, 'same-model', 'different-model']) {
  editsContext.pinnedRefineModel = () => modelId;
  editsContext.currentMeetingDetail.segments[0].user_edited = 1;
  const before = refinementCalls.length;
  editsContext.refineWithSelectedModel(2);
  assert.equal(
    refinementCalls.length,
    before,
    'edits require confirmation even without a model change',
  );
  confirmRefinement();
  assert.deepEqual(refinementCalls.at(-1), [2, modelId]);
}
editsContext.currentMeetingDetail.segments[0].user_edited = 0;
editsContext.refineWithSelectedModel(undefined);
assert.deepEqual(refinementCalls.at(-1), [undefined, 'different-model']);

const clientStopContext = {
  window: {
    brevia: {
      meeting: {
        stop: async () => {
          throw new Error('offline');
        },
      },
    },
  },
  navigator: {},
  console,
};
runInNewContext(text(backendClient), clientStopContext);
const stoppingClient = clientStopContext.window.breviaClient;
stoppingClient.state.meeting = { id: 'retryable' };
stoppingClient.state.inputs = { mic: true };
stoppingClient.capture = { async stop() {} };
await assert.rejects(stoppingClient.stop(100), /offline/);
assert.equal(
  stoppingClient.state.meeting.id,
  'retryable',
  'backend stop failure must keep the meeting ID for retry',
);
clientStopContext.window.brevia.meeting.stop = async () => ({ id: 'retryable' });
await stoppingClient.stop(100);
assert.equal(stoppingClient.state.meeting, null);
const batchContext = {
  activeLibraryNav: 'all-meetings',
  currentMeetingDetail: null,
  desktopSavedMeeting: null,
  appActions: {
    renderMeetingList: () => batchContext.cacheMeetingList(),
    showToast: (message) => assert.fail(message),
  },
  localStorage: meetingCacheContext.localStorage,
  meetingTabs: { forgetMeetings() {} },
  finalTranscript: {},
  t: (key) => key,
  selectedMeetingKeys: new Set(),
  meetingSelectionMode: false,
  window: { brevia: { meeting: {} } },
  uiData: { meetings: [] },
  scheduleLibraryMetrics() {
    batchRefreshes++;
  },
  clearMeetingSelection() {},
  renderMeetingList() {},
};
runInNewContext(
  `${text(meetings).split('let libraryMetrics;')[0]}
  let removing;
  ${text(app).match(/async function removeData\([^]*?\n  \}/)[0]}
  meetingTabs.removeData = removeData;
  async ${summaryFn('mutateMeetings')}`,
  batchContext,
);
let runningMutations = 0;
let batchRefreshes = 0;
const deletedMeetings = [];
batchContext.window.brevia.meeting.delete = async ({ meeting_id }) => {
  assert.equal(runningMutations++, 0, 'destructive IPC requests must be sequential');
  await new Promise(setImmediate);
  runningMutations--;
  if (meeting_id === 'failed') throw new Error('disk disconnected');
  deletedMeetings.push(meeting_id);
};
const batchMeetings = Array.from({ length: 6 }, (_, id) => ({ id: String(id) }));
batchContext.uiData.meetings = [...batchMeetings];
await batchContext.mutateMeetings('delete', batchMeetings);
assert.equal(deletedMeetings.length, 6);
assert.equal(batchRefreshes, 1);
assert.equal(batchContext.uiData.meetings.length, 0);
batchContext.uiData.meetings = [{ id: 'done' }, { id: 'failed' }, { id: 'remaining' }];
await assert.rejects(
  batchContext.mutateMeetings('delete', [...batchContext.uiData.meetings]),
  /disk disconnected/,
);
assert.equal(
  batchContext.uiData.meetings.map(({ id }) => id).join(','),
  'failed',
  '继续处理后面的有效项，失败项保留供重试',
);
assert.equal([...batchContext.selectedMeetingKeys].join(','), 'failed');
assert.ok(batchContext.meetingSelectionMode);
{
  const api = batchContext.window.brevia.meeting;
  const deleted = new Set();
  api.list = async ({ include_deleted }) =>
    ['a', 'b']
      .filter((id) => deleted.has(id) === include_deleted)
      .map((id) => ({ id, deleted_at: deleted.has(id) ? 'today' : null }));
  for (const action of ['delete', 'restore']) {
    await batchContext.refreshBackendMeetings();
    let resume;
    api[action] = async ({ meeting_id: id }) => {
      if (id === 'b') await new Promise((resolve) => (resume = resolve));
      if (action === 'delete') deleted.add(id);
      else deleted.delete(id);
    };
    const mutation = batchContext.mutateMeetings(action, batchContext.uiData.meetings);
    await new Promise(setImmediate);
    batchContext.activeLibraryNav = action === 'delete' ? 'recently-deleted' : 'all-meetings';
    await batchContext.refreshBackendMeetings();
    assert.equal(batchContext.uiData.meetings.length, 1);
    const inverse = action === 'delete' ? 'restore' : 'delete';
    await assert.rejects(
      batchContext.mutateMeetings(inverse, batchContext.uiData.meetings),
      /error.tasks.running/,
      '批处理中切到目标列表不能反向操作刚处理的第一条',
    );
    resume();
    await mutation;
    assert.equal(batchContext.uiData.meetings.length, 2, '跨列表后要看到两条成功记录');
    const cache = meetingCacheStorage.get('brevia-meetings-v1');
    if (action === 'delete') assert.equal(cache, undefined);
    else assert.equal(JSON.parse(cache).meetings.length, 2);
  }
}
const captureMessages = [
  ...(await readFile('../macos/audio/BreviaAudio.swift', 'utf8')).matchAll(
    /CaptureError\((.+?)\)/g,
  ),
].flatMap(([, args]) => [...args.matchAll(/"([^"]+)"/g)].map(([, text]) => text));
for (const [code, data] of Object.entries(localeContext.window.BreviaLocaleData.catalog)) {
  for (const key of [
    '该设备仍有未完成的录音，请先结束并补传',
    '配对请求已过期',
    '电脑正在移动或清理数据，请稍后重试',
    '会议不存在',
  ]) {
    assert.ok(data.labels[key], `${code}: missing mobile error translation: ${key}`);
    if (code !== 'zh') assert.notEqual(data.labels[key], key);
  }
  const errors = { t: (key) => data.labels[key] || key, MODEL_DOWNLOAD_FAILURES: [] };
  runInNewContext(summaryFn('userFacingError'), errors);
  if (code !== 'zh') {
    for (const key of new Set(captureMessages)) {
      assert.ok(data.labels[key], code + ': ' + key);
      assert.equal(errors.userFacingError(key), data.labels[key]);
    }
  }
  for (const key of [
    'error.tasks.running',
    'error.voice_sample_owned',
    'error.voice_sample_limit',
    'error.voice_duration_limit',
    'error.worker_exited',
    'error.audio_too_long',
  ]) {
    assert.notEqual(
      errors.userFacingError(`Operation: ${key}`),
      `Operation: ${key}`,
      `${code}: prefixed errors must be translated`,
    );
    assert.equal(errors.userFacingError(`Operation: ${key}`), `Operation: ${data.labels[key]}`);
  }
  assert.equal(
    errors.userFacingError('Details: error.unknown_code'),
    'Details: error.unknown_code',
  );
}
const onboardingClasses = new Set();
let onboardingNext = 0,
  onboardingDisposed = 0,
  onboardingTimer;
const dismissal = {
  BreviaMotion: { duration: () => 180 },
  onboardingPage: {
    dataset: {},
    classList: {
      contains: (name) => onboardingClasses.has(name),
      remove: (name) => onboardingClasses.delete(name),
      add: (name) => onboardingClasses.add(name),
    },
    remove() {
      this.removed = true;
    },
  },
  onboardingAiDemoTimer: null,
  onboardingSummaryDemoTimer: null,
  onboardingMotion: {
    destroy() {
      onboardingDisposed++;
    },
  },
  clearTimeout() {},
  clearInterval() {},
  breviaClient: null,
  fitTourWindow() {},
  window: {
    removeEventListener() {},
    setTimeout(callback) {
      onboardingTimer = callback;
    },
  },
};
runInNewContext(summaryFn('dismissOnboardingPage'), dismissal);
const firstDismissal = dismissal.dismissOnboardingPage(() => onboardingNext++);
const repeatedDismissal = dismissal.dismissOnboardingPage(() => onboardingNext++);
assert.equal(firstDismissal, repeatedDismissal, 'repeated dismissal has one awaitable completion');
await firstDismissal;
assert.equal(onboardingNext, 1, 'repeated clicks must not create duplicate onboarding pages');
assert.equal(onboardingDisposed, 1, 'leaving onboarding must dispose motion exactly once');
dismissal.dismissOnboardingPage(() => onboardingNext++);
assert.equal(onboardingNext, 1);
let finishNextStep;
const retainedPage = {
  dataset: {},
  remove() {
    this.removed = true;
  },
};
dismissal.onboardingPage = retainedPage;
const slowHandoff = dismissal.dismissOnboardingPage(
  () =>
    new Promise((resolve) => {
      finishNextStep = resolve;
    }),
);
await Promise.resolve();
assert.equal(
  retainedPage.removed,
  undefined,
  'slow preparation keeps the existing onboarding page visible',
);
assert.equal(retainedPage.inert, true, 'pending step cannot be submitted twice');
finishNextStep(false);
await slowHandoff;
assert.equal(retainedPage.removed, undefined, 'failed preparation retains the old page');
assert.equal(retainedPage.inert, false, 'failed preparation can be retried');
await dismissal.dismissOnboardingPage(() => {});
assert.equal(retainedPage.removed, true);
console.log('UI structure and behavior checks passed.');

// A second meeting cannot launch or clear the first meeting's progress.
const refineRequests = [];
let finishRefinement;
const refineRequestContext = {
  refinementBusyMeetingId: null,
  currentMeetingDetail: { id: 'first' },
  meetingTabs: { releaseIfClosed() {} },
  renderMeetingDetail() {},
  resumeReadyModelTasks() {},
  t: (key) => key,
  window: {
    brevia: {
      meeting: {
        refine(payload) {
          refineRequests.push(payload.meeting_id);
          return new Promise((resolve) => {
            finishRefinement = resolve;
          });
        },
      },
    },
  },
};
runInNewContext('async ' + summaryFn('requestRefinement'), refineRequestContext);
const firstRefinement = refineRequestContext.requestRefinement({ meeting_id: 'first' });
await assert.rejects(
  refineRequestContext.requestRefinement({ meeting_id: 'second' }),
  /error.tasks.running/,
);
assert.equal(refineRequestContext.refinementBusyMeetingId, 'first');
assert.deepEqual(refineRequests, ['first']);
finishRefinement({});
await firstRefinement;
assert.equal(refineRequestContext.refinementBusyMeetingId, null);
summaryContext.refinementBusyMeetingId = 'another';
const busyRefineMarkup = summaryContext.renderRefineStatus({ refineState: 'idle', language: 'zh' });
assert.doesNotMatch(busyRefineMarkup, /data-refine-action/);
assert.ok(busyRefineMarkup.includes(summaryContext.t('error.tasks.running')));

const refinementFailureActions = [];
let rejectRefinement;
const startRefinementContext = {
  window: { brevia: { meeting: { refine() {} } } },
  currentMeetingDetail: { id: 'first' },
  breviaClient: { state: { selectedMeetingId: 'first' } },
  refinementBusyMeetingId: null,
  uiData: { detail: { language: 'zh', refineState: 'idle' } },
  refinementCard: { dataset: { meetingId: 'second' } },
  requestRefinement: () =>
    new Promise((_, reject) => {
      rejectRefinement = reject;
    }),
  renderMeetingDetail() {},
  hideRefinementProgress() {
    refinementFailureActions.push('hidden');
  },
  showToast() {},
  t: (key) => key,
};
const startRefinementSource = summaryAppSource.slice(
  summaryAppSource.indexOf('const startRefinement ='),
  summaryAppSource.indexOf('/** 用户在这次精修里'),
);
runInNewContext(startRefinementSource + '\nstartRefinement();', startRefinementContext);
startRefinementContext.breviaClient.state.selectedMeetingId = 'second';
startRefinementContext.currentMeetingDetail = { id: 'second' };
rejectRefinement(new Error('busy'));
await Promise.resolve();
assert.deepEqual(
  refinementFailureActions,
  [],
  'a rejected request cannot hide another meeting’s progress',
);
assert.equal(
  startRefinementContext.uiData.detail.refineState,
  'refining',
  'a late failure cannot reset another meeting’s state',
);
// 主动取消只带会议 ID。后台取消或切换会议不能更改当前页状态。
{
  const events = {};
  let renders = 0;
  const ctx = {
    window: { brevia: { on: (name, fn) => (events[name] = fn) } },
    uiData: { detail: { refineState: 'idle' } },
    currentMeetingDetail: { id: 'active' },
    breviaClient: { state: { selectedMeetingId: 'active' } },
    refinementCard: { dataset: { meetingId: 'active' } },
    showRefinementProgress() {},
    refinementTitle() {},
    hideRefinementProgress() {},
    refreshBackendMeetings() {},
    detailIsEditing: () => false,
    renderMeetingDetail() {
      renders++;
    },
    applyBackendDetail(meeting) {
      ctx.currentMeetingDetail = meeting;
    },
  };
  runInNewContext(
    summaryAppSource.slice(
      summaryAppSource.indexOf("window.brevia.on('refinement.started'"),
      summaryAppSource.indexOf("window.brevia.on('refinement.ready'"),
    ),
    ctx,
  );
  events['refinement.started']({ meeting_id: 'active' });
  await events['refinement.cancelled']({ meeting_id: 'other' });
  assert.equal(ctx.uiData.detail.refineState, 'refining');
  await events['refinement.cancelled']({ meeting_id: 'active' });
  assert.equal(ctx.uiData.detail.refineState, 'idle');
  assert.equal(renders, 2);
  events['refinement.started']({ meeting_id: 'active' });
  await events['refinement.cancelled']({
    meeting_id: 'active',
    meeting: { id: 'active', status: 'refined' },
  });
  assert.equal(ctx.currentMeetingDetail.status, 'refined');
  assert.equal(ctx.uiData.detail.refineState, 'idle');
}

const refinePayloads = [];
startRefinementContext.requestRefinement = async (payload) => refinePayloads.push({ ...payload });
runInNewContext(
  "startRefinement(2); startRefinement(undefined, undefined, {id: 'imported', language: 'en'});",
  startRefinementContext,
);
assert.deepEqual(
  refinePayloads,
  [
    { meeting_id: 'second', language: 'zh', num_speakers: 2 },
    { meeting_id: 'imported', language: 'en' },
  ],
  '导入后台精修必须使用导入会议 ID 和语言，不能带上当前页的翻译目标',
);

const mobileRow = componentContext.renderNavigationMeeting(
  { id: 'mobile', title: 'Phone', meta: '', tags: ['手机录音', '讨论'], status: {} },
  0,
);
assert.match(mobileRow, /<h2>Phone<span class="meeting-source">/);
assert.match(
  mobileRow,
  /aria-label="[^"]*手机录音[^"]*"/,
  'phone recording source is part of the navigation name',
);
const phoneMicRow = componentContext.renderNavigationMeeting(
  { id: 'phone-mic', title: 'Live phone', meta: '', tags: ['手机录音', '手机麦克风'], status: {} },
  0,
);
assert.match(
  phoneMicRow,
  /aria-label="[^"]*手机麦克风[^"]*"/,
  'phone microphone recording keeps its distinct source',
);
assert.doesNotMatch(mobileRow, /class="tag">手机录音/);
assert.doesNotMatch(mobileRow, /class="(?:tag|meeting-tags)"/, '会议列表不再渲染占位标签');

// 密集收尾事件必须复用草稿节点；其他会议和只覆盖前半段的 final 不得清空当前草稿。
const draftHandlers = {};
const draftClasses = new Set(['is-draft', 'is-active']);
const draftText = { textContent: 'first' };
const draftTime = { textContent: '00:00' };
let removedDrafts = 0;
const stableDraft = {
  dataset: { draftTrack: 'mic', start: '0', end: '2' },
  classList: { contains: (name) => draftClasses.has(name) },
  querySelector: (selector) => (selector === 'time' ? draftTime : draftText),
  remove() {
    removedDrafts++;
  },
};
const activeDrafts = new Map([['mic', stableDraft]]);
const draftContext = {
  correctionDraft: null,
  segmentSpeakerDraft: null,
  correctionPanel: { hidden: true },
  window: {
    brevia: {
      on: (name, handler) => {
        draftHandlers[name] = handler;
      },
    },
  },
  meetingActive: true,
  breviaClient: { state: { meeting: { id: 'phone' } } },
  draftSegments: activeDrafts,
  transcript: { lastElementChild: stableDraft, querySelectorAll: () => [] },
  followLiveTranscript: false,
  isAtLiveBottom: () => false,
  formatMeetingTime: () => '00:00',
  renderLiveEvent() {},
};
const draftStart = text(app).indexOf("  window.brevia.on('transcript.final',");
const draftEnd = text(app).indexOf("  window.brevia.on('transcript.settled',", draftStart);
runInNewContext(text(app).slice(draftStart, draftEnd), draftContext);
const draftPayload = {
  meeting_id: 'phone',
  track: 'mic',
  start_ms: 0,
  end_ms: 4000,
  text: 'first and second',
};
draftHandlers['transcript.draft'](draftPayload);
draftHandlers['transcript.draft'](draftPayload);
assert.equal(activeDrafts.get('mic'), stableDraft);
assert.equal(draftText.textContent, 'first and second');
draftHandlers['transcript.draft']({ ...draftPayload, meeting_id: 'other', text: '' });
assert.equal(removedDrafts, 0);
draftHandlers['transcript.final']({ ...draftPayload, end_ms: 2000 });
assert.equal(removedDrafts, 0);
draftHandlers['transcript.final'](draftPayload);
assert.equal(removedDrafts, 1);
assert.equal(activeDrafts.size, 0);

// 配对刷新途中关闭浮窗，返回的旧请求不能重新打开它。
const mobileConnectionSource = await readFile('mobile-connection.js', 'utf8');
{
  // WebKit 不实现 window.confirm；撤销必须经应用内确认且等待服务端成功。
  assert.doesNotMatch(mobileConnectionSource, /window\.confirm\(/);
  const revoke = {};
  const device = { id: 'trusted-phone', name: '<手机>' };
  let confirmed, rendered, finish;
  let calls = 0;
  const revokeContext = {
    revoke,
    device,
    t: (value) => value,
    openConfirmation: (title, detail, action, anchor, subject) => {
      assert.equal(title, '取消信任');
      assert.equal(subject, device.name);
      assert.ok(detail.includes('需要重新配对'));
      assert.equal(anchor, revoke);
      confirmed = action;
    },
    api: {
      revoke: ({ id }) => {
        assert.equal(id, device.id);
        calls++;
        return new Promise((resolve) => {
          finish = resolve;
        });
      },
    },
    run: (action) => action(),
    message() {},
    render: (value) => {
      rendered = value;
    },
  };
  const start = mobileConnectionSource.indexOf('        revoke.onclick =');
  runInNewContext(
    mobileConnectionSource.slice(
      start,
      mobileConnectionSource.indexOf('        // 配对记录', start),
    ),
    revokeContext,
  );
  revoke.onclick();
  assert.equal(calls, 0, '取消或关闭确认不应撤销信任');
  const pending = confirmed();
  assert.equal(revoke.disabled, true);
  assert.equal(rendered, undefined);
  finish({ devices: [] });
  await pending;
  assert.equal(calls, 1);
  assert.equal(rendered.devices.length, 0);
  assert.equal(revoke.disabled, false);
}
const mobilePairFunction = mobileConnectionSource.match(
  /  (async function pair\([\s\S]*?)(?=  async function render)/,
);
assert.ok(mobilePairFunction);
let finishPairRefresh, failPairRefresh;
let pairRefreshCalls = 0;
const refreshDisplays = [];
const pairRefreshContext = {
  pairingBusy: false,
  pairClosing: null,
  mobilePageStep: null,
  mobilePairRevision: 0,
  lastStatus: null,
  renderMobilePage() {},
  pairDialog: { open: true, querySelector: () => ({ textContent: '' }) },
  api: {
    pair: () => {
      pairRefreshCalls++;
      return new Promise((resolve, reject) => {
        finishPairRefresh = resolve;
        failPairRefresh = reject;
      });
    },
  },
  render: () => refreshDisplays.push('render'),
  showPairDialog: () => refreshDisplays.push('open'),
};
runInNewContext(mobilePairFunction[1], pairRefreshContext);
const pendingPairRefresh = pairRefreshContext.pair(true);
assert.equal(pairRefreshContext.pairingBusy, true);
pairRefreshContext.pairClosing = Promise.resolve();
finishPairRefresh({});
await pendingPairRefresh;
assert.equal(pairRefreshContext.pairingBusy, false);
assert.deepEqual(refreshDisplays, [], '关闭期间不重绘或重新打开配对浮窗');
pairRefreshContext.pairClosing = null;
pairRefreshContext.pairDialog.open = false;
await pairRefreshContext.pair(true);
assert.equal(pairRefreshCalls, 1, '关闭浮窗后不自动生成新配对码');
const changePairStepStart = mobileConnectionSource.indexOf(
  '  async function changeMobilePageStep(',
);
runInNewContext(
  mobileConnectionSource.slice(
    changePairStepStart,
    mobileConnectionSource.indexOf('\n  }\n', changePairStepStart) + 4,
  ),
  pairRefreshContext,
);
pairRefreshContext.mobilePageStep = 'pair';
const cancelledPairSuccess = pairRefreshContext.pair();
await pairRefreshContext.changeMobilePageStep('back');
finishPairRefresh({});
await cancelledPairSuccess;
assert.equal(pairRefreshContext.mobilePageStep, 'install');
assert.equal(pairRefreshContext.pairingBusy, false);
assert.deepEqual(refreshDisplays, [], '退出步骤后晚到的首次配对结果不能重开浮窗');
const cancelledPairFailure = pairRefreshContext.pair();
await pairRefreshContext.changeMobilePageStep('done');
failPairRefresh(new Error('late pairing failure'));
await cancelledPairFailure;
assert.equal(pairRefreshContext.pairingBusy, false);
assert.deepEqual(refreshDisplays, [], '退出步骤后晚到的错误也不能弹出配对窗口');

const diskUsageContext = {
  systemDiskUsage: { total: 1000, used: 700, free: 270 },
  escapeHtml: summaryContext.escapeHtml,
  t: (value) => value,
  formatBytes: (value) => `${value} B`,
};
runInNewContext(summaryFn('renderSystemDiskUsage'), diskUsageContext);
assert.match(diskUsageContext.renderSystemDiskUsage(), /aria-valuenow="70"/);
assert.match(diskUsageContext.renderSystemDiskUsage(), /700 B \/ 1000 B/);
assert.match(diskUsageContext.renderSystemDiskUsage(), /可用空间 270 B/);
diskUsageContext.systemDiskUsage = null;
assert.match(diskUsageContext.renderSystemDiskUsage(), /系统磁盘信息暂不可用/);
assert.doesNotMatch(diskUsageContext.renderSystemDiskUsage(), /progressbar/);

// 两种清空操作仅更新已有容量节点；失败时保留页面和旧用量。
const storageUsageLabels = { children: [{ textContent: '' }, { textContent: '' }] };
const storageSizeLabels = [{ textContent: '' }, { textContent: '' }];
const storageClearCalls = [];
const storagePlaybackEvents = [];
const storageClearToasts = [];
let storageClearFailure = false;
let storageFolderRefreshes = 0;
const storageClearContext = {
  uiData: { meetings: [{ id: 'cleared' }] },
  meetingTabs: {
    removeData: (_ids, operation) => operation(),
    forgetMeetings(ids) {
      assert.equal(ids, undefined);
      storagePlaybackEvents.push('forgetAll');
    },
  },
  clearMeetingSelection() {},
  renderMeetingList() {},
  meetingCacheKey: 'brevia-meetings-v1',
  localStorage: { removeItem: (key) => storagePlaybackEvents.push(`forget:${key}`) },
  playbackStarted: true,
  playerAudio: {
    pause: () => storagePlaybackEvents.push('pause'),
    removeAttribute: (name) => storagePlaybackEvents.push(`remove:${name}`),
    load: () => storagePlaybackEvents.push('load'),
  },
  floatingCaptionMode: 'playback',
  playbackCaptionSegmentId: 'last',
  renderPlaybackFloatingCaptionToggle() {},
  scheduleDesktopRecording() {},
  renderMiniPlayback: () => storagePlaybackEvents.push('mini'),
  scheduleLibraryMetrics: () => storagePlaybackEvents.push('metrics'),
  refreshBackendMeetings: async () => storagePlaybackEvents.push('refresh'),
  storageUsage: { meetings: 100, models: 200 },
  locale: 'zh',
  modalCopy: {
    zh: {
      storage: {
        items: [
          ['会议', ''],
          ['模型', ''],
        ],
      },
    },
  },
  formatBytes: (value) => `${value} B`,
  document: { querySelector: () => storageUsageLabels },
  settingsFolders: { querySelectorAll: () => storageSizeLabels },
  t: (value) => value,
  renderModal: () => assert.fail('清空不能重建存储页'),
  refreshSettingsFolderRows: () => storageFolderRefreshes++,
  showToast: (message) => storageClearToasts.push(message),
  window: {
    brevia: {
      floatingCaption: {
        close() {
          storagePlaybackEvents.push('closeCaptions');
        },
      },
      storage: {
        clear: async ({ partition }) => {
          storagePlaybackEvents.push(`clear:${partition}`);
          storageClearCalls.push(partition);
          if (storageClearFailure) throw Error('清空失败');
          return { ...storageClearContext.storageUsage, [partition]: 0 };
        },
      },
    },
  },
};
const storageClickStart = summaryAppSource.indexOf(
  "  const clearStorage = event.target.closest('[data-clear-storage]');",
);
const storageClickEnd = summaryAppSource.indexOf(
  "  if (event.target.closest('[data-cleanup-storage]'))",
  storageClickStart,
);
runInNewContext(
  `${summaryFn('closePlaybackFloatingCaption')}\n${summaryFn('releaseMeetingPlayback')}\n${summaryFn('updateStorageUsage')}\nasync function clearStorageClick(event) {${summaryAppSource.slice(storageClickStart, storageClickEnd)}}`,
  storageClearContext,
);
for (const partition of ['meetings', 'models']) {
  await storageClearContext.clearStorageClick({
    target: { closest: () => ({ dataset: { clearStorage: partition } }) },
  });
  assert.equal(storageClearContext.storageUsage[partition], 0);
}
assert.deepEqual(storageClearCalls, ['meetings', 'models']);
assert.deepEqual(storagePlaybackEvents, [
  'pause',
  'remove:src',
  'load',
  'closeCaptions',
  'mini',
  'clear:meetings',
  'metrics',
  'forgetAll',
  'forget:brevia-meetings-v1',
  'refresh',
  'clear:models',
]);
assert.equal(storageClearContext.playbackStarted, false);
assert.equal(storageClearContext.uiData.meetings.length, 0);
assert.equal(storageUsageLabels.children[0].textContent, 'Brevia · 0 B');
assert.equal(storageUsageLabels.children[1].textContent, '会议 · 0 B　模型 · 0 B');
assert.deepEqual(
  storageSizeLabels.map((label) => label.textContent),
  ['0 B', '0 B'],
);
assert.equal(storageFolderRefreshes, 2);
storageClearFailure = true;
await storageClearContext.clearStorageClick({
  target: { closest: () => ({ dataset: { clearStorage: 'models' } }) },
});
assert.equal(storageFolderRefreshes, 2, '失败不刷新或重建当前页');
assert.equal(storageClearToasts.at(-1), '清空失败');

// 导出浮窗刷新不重选用户取消的项；下一次真正打开仍按当前标签初始化。
const exportRefreshBody = { dataset: { contentKind: 'export' } };
const exportRefreshContext = {
  locale: 'en',
  activeModal: 'export',
  activeView: 'detail',
  detailActiveTab: 'summary',
  exportHubCopy: { en: { title: 'Export' } },
  exportSelection: { notes: null, transcript: 'txt' },
  exportDefaultFormat: { notes: 'md', transcript: 'srt' },
  exportContentMeta: () => [{ content: 'notes' }, { content: 'transcript' }],
  exportHubHtml: () => '',
  replaceModalBody: () => {},
  updateExportBuilderState: () => {},
  t: (value) => value,
  settingsModal: {
    hidden: false,
    querySelector: (selector) => (selector === '.modal-body' ? exportRefreshBody : {}),
  },
};
runInNewContext(summaryFn('renderExportModal'), exportRefreshContext);
exportRefreshContext.renderExportModal();
assert.equal(exportRefreshContext.exportSelection.notes, null);
assert.equal(exportRefreshContext.exportSelection.transcript, 'txt');
exportRefreshContext.settingsModal.hidden = true;
exportRefreshContext.renderExportModal();
assert.equal(exportRefreshContext.exportSelection.notes, 'md');
assert.equal(exportRefreshContext.exportSelection.transcript, null);

// 匹配按出现位置选择；英文大小写、正则字符和表情都保持字面语义。
const correctionSource = await readFile('transcript-corrections.js', 'utf8');
{
  const detail = { notesEditing: true, notesSaveState: 'dirty' };
  const calls = [];
  const context = {
    uiData: { detail },
    correctionSaving: false,
    correctionPanelState: null,
    correctionDraft: null,
    currentMeetingDetail: { id: 'a', notes: 'remote' },
    detailNotesBeforeEdit: 'base',
    detailNotesEditor: { getMarkdown: () => 'local' },
    chooseCorrectionDraft: async () => 'save',
    persistNotes: async (...args) => {
      calls.push(args);
      throw Error('conflict');
    },
    showToast: (message) => calls.push(message),
    userFacingError: (message) => message,
    document: { querySelector: () => null },
  };
  runInNewContext(
    correctionSource.slice(
      correctionSource.indexOf('async function settleCorrectionDraft('),
      correctionSource.indexOf('async function openLiveCorrection('),
    ) + summaryFn('updateDetailNotesDraft'),
    context,
  );
  context.updateDetailNotesDraft();
  assert.equal(detail.notes, 'local');
  assert.equal(await context.settleCorrectionDraft(), false);
  assert.deepEqual(calls, [['a', 'local', 'base'], 'conflict']);
  assert.equal(detail.notesEditing, true);
  assert.equal(detail.notesSaveState, 'failed');
  context.chooseCorrectionDraft = async () => {
    context.currentMeetingDetail = { id: 'b' };
    return 'save';
  };
  assert.equal(await context.settleCorrectionDraft(), false);
  assert.equal(calls.length, 2);
}
const matchFunction = correctionSource.slice(
  correctionSource.indexOf('function correctionMatches('),
  correctionSource.indexOf('function correctionMeetingId('),
);
const findMatches = runInNewContext(`${matchFunction}; correctionMatches`, {
  textMatchOffsets: utilsContext.textMatchOffsets,
  correctionPreviewLimit: 200,
});
const literalMatches = findMatches(
  [
    { id: 'a', text: '😀北威亚和北威亚' },
    { id: 'b', text: 'Brevia brevia' },
  ],
  '北威亚',
);
assert.equal(literalMatches.length, 2);
assert.equal(literalMatches[0].offset, 2);
assert.equal(literalMatches[1].occurrence, 1);
assert.equal(findMatches([{ text: 'a.a aa' }], 'a.').length, 1);
assert.equal(findMatches([{ text: 'Brevia brevia' }], 'Brevia').length, 1);
assert.equal(findMatches([{ text: 'aaaa' }], 'aa').length, 2);
assert.equal(findMatches([{ text: 'abc' }], '').length, 0);

const getTermSuggestions = runInNewContext(
  correctionSource.slice(
    correctionSource.indexOf('function suggestedTermPairs('),
    correctionSource.indexOf('function termFlagsMarkup('),
  ) + '; suggestedTermPairs',
);
const suggestions = getTermSuggestions({
  summary: {
    data: { markdown: '- 纠错：历史中单 → 历史工单\n- 错词 → 别词\n- 城北（误识为“城被”）' },
  },
  current_segments: [{ text: '请把历史中单交给城被团队。' }],
});
assert.deepEqual(JSON.parse(JSON.stringify(suggestions)), [
  { wrong: '历史中单', correct: '历史工单' },
  { wrong: '城被', correct: '城北' },
]);

const correctedTextFunction = text(components).slice(
  text(components).indexOf('function renderCorrectedTranscript('),
  text(components).indexOf('function renderTranscriptSegment('),
);
const renderCorrectionText = runInNewContext(
  `${correctedTextFunction}; renderCorrectedTranscript`,
  { escapeHtml: summaryContext.escapeHtml },
);
assert.equal(
  renderCorrectionText('Brevia and Brevia', 'Brevia'),
  '<mark class="correction-saved-word">Brevia</mark> and <mark class="correction-saved-word">Brevia</mark>',
);
assert.ok(!renderCorrectionText('<script>x</script>', '<script>').includes('<script>'));

// 保存期间锁定整张表单；成功和失败都恢复控件原有可用状态。
{
  const source = text(app);
  const start = source.indexOf("settingsModal.addEventListener('submit', async (event) => {");
  const end = source.indexOf("  if (event.target.matches('.speaker-profile-rename-form'))", start);
  const status = { outerHTML: '' };
  const fields = [{ disabled: false }, { disabled: false }, { disabled: true }];
  const form = {
    isConnected: true,
    elements: fields,
    matches: (selector) => selector === '.advanced-settings-form',
    reportValidity: () => true,
    querySelector: (selector) => (selector === '.save-state' ? status : fields[0]),
  };
  let submit, resolveSave, rejectSave;
  const context = {
    structuredClone,
    HTMLFormElement: Object,
    settingsModal: {
      classList: { contains: () => true },
      addEventListener: (_, callback) => {
        submit = callback;
      },
    },
    advancedSettings: { settings: { vad: { threshold: 0.5 } } },
    FormData: class {
      forEach(callback) {
        callback('0.6', 'vad.threshold');
      }
    },
    validateAdvancedSettings() {},
    renderSaveState: (state) => state,
    showToast() {},
    t: (key) => key,
    window: {
      brevia: {
        advancedSettings: {
          save: () =>
            new Promise((resolve, reject) => {
              resolveSave = resolve;
              rejectSave = reject;
            }),
        },
      },
    },
  };
  runInNewContext(summaryFn('completeSettingsSave') + source.slice(start, end) + '});', context);
  let pending = submit({ target: form, preventDefault() {} });
  assert.ok(fields.every((field) => field.disabled));
  resolveSave();
  await pending;
  assert.deepEqual(
    fields.map((field) => field.disabled),
    [false, false, true],
  );
  assert.equal(status.outerHTML, 'saved');
  pending = submit({ target: form, preventDefault() {} });
  rejectSave(new Error('disk error'));
  await pending;
  assert.deepEqual(
    fields.map((field) => field.disabled),
    [false, false, true],
  );
  assert.equal(status.outerHTML, 'failed');
}

// 压缩详情仍提供原始稿；当前稿不被原稿切换覆盖。
assert.ok(text(meetingDetail).includes('meeting.original_segments'));
{
  const source = text(components);
  const start = source.indexOf('  const translationLine = translation');
  const end = source.indexOf('  // 编辑框', start);
  const html = runInNewContext(source.slice(start, end) + '\ntranslationLine', {
    translation: 'outdated amount',
    translationStale: true,
    t: (key) => key,
  });
  assert.ok(html.includes('译文 · 待更新'));
  assert.ok(!html.includes('outdated amount'));
}

// 动态手机服务错误也必须在每种桌面语言中有词条。
{
  const source = String(await readFile('../desktop/mobile-server.js'));
  const data = {};
  runInNewContext(text(i18nData), { window: data });
  const labels = data.BreviaLocaleData.catalog;
  const errors = [
    ...source.matchAll(
      /(?:fail\(\d+,\s*|new Error\(|captureError:\s*|error:\s*)(['"])([^'"\n]*[\u3400-\u9fff][^'"\n]*)\1/g,
    ),
  ];
  for (const [, , key] of errors) {
    for (const code of Object.keys(labels)) assert.ok(labels[code].labels[key], `${code}: ${key}`);
  }
}

// 实时重新翻译显式携带会议；详情切换和失败不能更新另一场的界面。
{
  const calls = [],
    applied = [];
  let reads = 0;
  const live = {
    id: 'live',
    segments: [
      { id: 'line', text: 'live text' },
      { id: 'two', text: 'second' },
    ],
  };
  const context = {
    currentMeetingDetail: { id: 'previous' },
    transcriptTranslationRequests: new Set(),
    isMeetingTranslationPending: () => false,
    syncDetailTranslationPending() {},
    releaseTranscriptTranslation() {},
    latestTranscriptSegments: (meeting) => ({ segments: meeting.segments }),
    uiData: { detail: {} },
    renderMeetingDetail: () => assert.fail('实时翻译不能重建上一场详情'),
    mapWithConcurrency: async (items, _limit, fn) =>
      Promise.all(items.map(async (item) => ({ status: 'fulfilled', value: await fn(item) }))),
    promptSettings: { scenario: (task, mid) => [task, mid, ++reads].join('/') },
    generateSegmentTranslation: async (segment, target, scenario) =>
      calls.push([segment.id, target, scenario]),
    showTranslationProgress() {},
    showToast() {},
    t: (key) => key,
    applyCorrectionMeeting: (meeting) => applied.push(meeting.id),
    window: {
      brevia: { translation: {}, meeting: { get: async ({ meeting_id }) => ({ id: meeting_id }) } },
    },
  };
  runInNewContext('async ' + summaryFn('translateLatestTranscript'), context);
  await context.translateLatestTranscript('en', live);
  assert.deepEqual(calls, [
    ['line', 'en', 'translation/live/1'],
    ['two', 'en', 'translation/live/1'],
  ]);
  assert.deepEqual(applied, ['live']);
  assert.equal(context.uiData.detail.translationPending, undefined);
}

// 片段播放守住结束边界；显式暂停、拖动和换会议会清理边界，异步 play 不串段。
{
  const timers = new Map(),
    events = new Map(),
    messages = [];
  let nextTimer = 0,
    rejectPlay = false,
    pauseCalls = 0,
    playCalls = 0,
    pendingSeek = null,
    delayedSeek = false,
    time = 0;
  const playerAudio = {
    src: 'meeting-a.wav',
    duration: 60,
    get currentTime() {
      return time;
    },
    set currentTime(value) {
      if (delayedSeek) {
        this.seeking = true;
        pendingSeek = value;
      } else time = value;
    },
    seeking: false,
    readyState: 4,
    paused: true,
    playbackRate: 1,
    getAttribute: () => playerAudio.src,
    pause() {
      pauseCalls++;
      this.paused = true;
    },
    async play() {
      playCalls++;
      if (rejectPlay) throw new Error('play failed');
      this.paused = false;
    },
    addEventListener: (name, listener) => events.set(name, listener),
  };
  const context = {
    playerAudio,
    HTMLMediaElement: { HAVE_NOTHING: 0, HAVE_FUTURE_DATA: 3 },
    progress: {},
    segmentPlayback: undefined,
    segmentPlaybackTimer: undefined,
    currentMeetingDetail: {
      id: 'a',
      current_segments: [
        { id: 'first', start_ms: 1000, end_ms: 3000 },
        { id: 'second', start_ms: 5000, end_ms: 6500 },
      ],
      original_segments: [{ id: 'first', start_ms: 1200, end_ms: 2800 }],
    },
    uiData: { detail: {} },
    document: { querySelectorAll: () => [] },
    followPlaybackTranscript: false,
    renderPlayerTime() {},
    syncPlaybackTranscript() {},
    setTimeout: (fn, delay) => {
      const id = ++nextTimer;
      timers.set(id, { fn, delay });
      return id;
    },
    clearTimeout: (id) => timers.delete(id),
    showToast: (message) => messages.push(message),
    t: (key) => key,
    userFacingError: (value) => value,
  };
  const listenersStart = summaryAppSource.indexOf(
    "playerAudio.addEventListener('timeupdate', checkSegmentPlayback);",
  );
  const listenersEnd = summaryAppSource.indexOf('const segmentTranslationRequests', listenersStart);
  runInNewContext(
    [
      'displayedSegmentFor',
      'detailSegmentFor',
      'syncSegmentPlaybackButtons',
      'clearSegmentPlayback',
      'checkSegmentPlayback',
    ]
      .map(summaryFn)
      .join('\n') +
      '\nasync ' +
      summaryFn('playTranscriptSegment') +
      '\n' +
      summaryAppSource.slice(listenersStart, listenersEnd),
    context,
  );
  await context.playTranscriptSegment('a', 'first');
  assert.equal(playerAudio.currentTime, 1);
  assert.equal(playerAudio.paused, false);
  assert.equal(context.segmentPlayback.end, 3);
  assert.equal(timers.size, 1);
  playerAudio.currentTime = 3.04;
  events.get('timeupdate')();
  assert.equal(playerAudio.paused, true);
  assert.equal(playerAudio.currentTime, 3.04);
  assert.equal(context.segmentPlayback, undefined);
  assert.equal(timers.size, 0);
  await context.playTranscriptSegment('a', 'first');
  await context.playTranscriptSegment('a', 'second');
  events.get('pause')(); // 前一个片段的 pause 事件延后到达时，新片段已经在播放。
  assert.equal(context.segmentPlayback.segmentId, 'second');
  assert.equal(playerAudio.currentTime, 5);
  const beforeSwitch = [pauseCalls, playCalls];
  delayedSeek = true;
  await context.playTranscriptSegment('a', 'first');
  assert.equal(pendingSeek, 1);
  events.get('seeking')();
  events.get('timeupdate')();
  assert.equal(playerAudio.currentTime, 5);
  assert.equal(context.segmentPlayback.segmentId, 'first');
  assert.deepEqual([pauseCalls, playCalls], beforeSwitch, '切段时不暂停或重新启动已经播放的音频');
  delayedSeek = false;
  playerAudio.seeking = false;
  playerAudio.currentTime = pendingSeek;
  events.get('seeked')();
  assert.equal(timers.size, 1);
  await context.playTranscriptSegment('a', 'second');
  await context.playTranscriptSegment('a', 'second');
  assert.equal(playerAudio.paused, true);
  assert.equal(context.segmentPlayback, undefined);
  await context.playTranscriptSegment('a', 'first');
  assert.ok(context.segmentPlayback);
  playerAudio.currentTime = 10;
  events.get('seeking')();
  assert.equal(context.segmentPlayback, undefined, '手动跳转后不再按旧片段停止');
  await context.playTranscriptSegment('a', 'first');
  context.currentMeetingDetail = {
    id: 'b',
    current_segments: [{ id: 'first', start_ms: 0, end_ms: 2000 }],
  };
  playerAudio.src = 'meeting-b.wav';
  events.get('timeupdate')();
  assert.equal(context.segmentPlayback, undefined);
  assert.equal(playerAudio.paused, false, '旧片段检查不能暂停新会议播放');
  await context.playTranscriptSegment('a', 'first');
  assert.equal(context.segmentPlayback, undefined, '过期会议操作不会改动当前播放');
  playerAudio.pause();
  rejectPlay = true;
  await context.playTranscriptSegment('b', 'first');
  assert.equal(context.segmentPlayback, undefined);
  assert.equal(timers.size, 0);
  assert.deepEqual(messages, ['play failed']);
  playerAudio.src = '';
  await context.playTranscriptSegment('b', 'first');
  assert.equal(messages.at(-1), '这场会议没有可播放的录音');
}

// 单句翻译并发完成时只合并对应来源；编辑、重分段、切会议和取消均不能污染字幕。
{
  const calls = [],
    messages = [],
    renderedLines = [];
  const makeSegment = (id, text) => ({
    id,
    text,
    version: 'live',
    revision: 0,
    start_ms: 0,
    end_ms: 2000,
  });
  const first = makeSegment('first', 'first source'),
    second = makeSegment('second', 'second source');
  const detail = {
    id: 'a',
    current_segments: [first, second],
    correction: { stale_translations: ['first'] },
  };
  const rendered = detail.current_segments.map((item) => ({
    ...item,
    segmentId: item.id,
    translationStale: true,
  }));
  let visibleCopy;
  const context = {
    currentMeetingDetail: detail,
    uiData: { detail: { transcript: rendered, transcriptSearch: 'test' } },
    detailActiveTab: 'transcript',
    filterDetailTranscript() {
      context.searchRefreshes++;
    },
    searchRefreshes: 0,
    segmentTranslationRequests: new Map(),
    transcriptTranslationRequests: new Set(),
    liveTranslationRequests: new Map(),
    translationWaiters: new Map(),
    formatMeetingTime: () => '00:00',
    formatSpeakerName: (value) => value || 'A',
    CSS: { escape: (value) => value },
    document: {
      querySelectorAll: (selector) =>
        selector.endsWith('.segment-copy') && visibleCopy ? [visibleCopy] : [],
      createElement: () => ({ className: '', textContent: '' }),
    },
    window: { brevia: { translation: {} } },
    promptSettings: { scenario: () => undefined },
    generateSegmentTranslation: (snapshot, target) =>
      new Promise((resolve, reject) => calls.push({ snapshot, target, resolve, reject })),
    showToast: (message) => messages.push(message),
    t: (key) => key,
    userFacingError: (value) => value,
  };
  runInNewContext(
    [
      'detailSegmentFor',
      'isMeetingTranslationPending',
      'isSegmentTranslationPending',
      'notifyTranslationSettled',
      'syncDetailTranslationPending',
      'isHistoricalTranscript',
      'applySegmentTranslation',
    ]
      .map(summaryFn)
      .join('\n') +
      '\nasync ' +
      summaryFn('translateTranscriptSegment') +
      '\n' +
      text(meetingDetail).slice(
        text(meetingDetail).indexOf('function renderSegmentData('),
        text(meetingDetail).indexOf('\n}\n') + 2,
      ),
    context,
  );
  context.appActions = { isSegmentTranslationPending: context.isSegmentTranslationPending };
  const firstRequest = context.translateTranscriptSegment('a', 'first', 'en');
  await context.translateTranscriptSegment('a', 'first', 'en');
  const secondRequest = context.translateTranscriptSegment('a', 'second', 'en');
  assert.equal(calls.length, 2, '同一句不能重复排队，另一个句子可以独立翻译');
  assert.equal(rendered[0].translationPending, true);
  assert.equal(context.uiData.detail.translationPending, true, '单句在途时也禁用全文翻译');
  // 模拟同会议详情刷新重建段落，忙碌状态必须来自在途请求而非旧 DOM。
  rendered.splice(
    0,
    rendered.length,
    ...detail.current_segments.map((item) => context.renderSegmentData(item, new Map())),
  );
  assert.match(
    componentContext.renderTranscriptSegment(rendered[0]),
    /data-segment-tool="translate"[^>]*disabled aria-busy="true"/,
  );
  assert.equal(calls[0].snapshot.meeting_id, 'a');
  calls[1].resolve({ meeting_id: 'a', segment_id: 'second', translation: 'second translated' });
  await secondRequest;
  assert.equal(context.uiData.detail.translationPending, true, '其余单句仍在途时不能提前开放全文');
  assert.equal(first.translation, undefined);
  assert.equal(second.translation, 'second translated');
  assert.equal(context.searchRefreshes, 1, '单句翻译完成时刷新打开的搜索结果');
  context.uiData.detail.transcriptSearch = '';
  visibleCopy = {
    querySelector: (selector) =>
      selector === 'p:not(.translation)' ? { textContent: first.text } : null,
    append: (line) => renderedLines.push(line),
  };
  calls[0].resolve({ meeting_id: 'a', segment_id: 'first', translation: 'first translated' });
  await firstRequest;
  assert.equal(first.translation, 'first translated');
  assert.equal(rendered[0].translation, 'first translated');
  assert.equal(rendered[0].translationPending, false);
  assert.equal(context.uiData.detail.translationPending, false);
  assert.equal(rendered[0].translationStale, false);
  assert.equal(renderedLines[0].textContent, 'first translated');
  assert.equal(detail.correction.stale_translations.length, 0);
  const editedRequest = context.translateTranscriptSegment('a', 'first', 'en');
  first.text = 'edited source';
  first.revision++;
  calls[2].resolve({ meeting_id: 'a', segment_id: 'first', translation: 'outdated' });
  await editedRequest;
  assert.equal(first.translation, 'first translated');
  const oldVisibleRequest = context.translateTranscriptSegment('a', 'first', 'en');
  context.uiData.detail.transcriptVersion = 'polished';
  visibleCopy = {
    querySelector: (selector) =>
      selector === 'p:not(.translation)' ? { textContent: first.text } : null,
    append: () => assert.fail('切到旧稿后不能把当前稿的译文塞进旧原文'),
  };
  calls[3].resolve({ meeting_id: 'a', segment_id: 'first', translation: 'edited translation' });
  await oldVisibleRequest;
  assert.equal(first.translation, 'edited translation');
  for (const transcriptVersion of ['original', 'archive']) {
    Object.assign(context.uiData.detail, { transcriptVersion, hasRefined: true });
    context.applySegmentTranslation('a', first, {
      meeting_id: 'a',
      segment_id: 'first',
      translation: 'updated',
    });
    assert.equal(first.translation, 'updated');
  }
  context.uiData.detail.transcriptVersion = 'refined';
  const cancelRequest = context.translateTranscriptSegment('a', 'second', 'en');
  calls[4].resolve({ cancelled: true });
  await cancelRequest;
  assert.equal(second.translation, 'second translated');
  const failedRequest = context.translateTranscriptSegment('a', 'second', 'en');
  calls[5].reject(new Error('offline'));
  await failedRequest;
  assert.equal(rendered[1].translationPending, false);
  assert.deepEqual(messages, ['翻译失败: offline']);
  const navigateRequest = context.translateTranscriptSegment('a', 'second', 'en');
  context.currentMeetingDetail = {
    id: 'b',
    current_segments: [makeSegment('second', second.text)],
  };
  context.uiData.detail = { transcript: [{ segmentId: 'second', text: second.text }] };
  calls[6].resolve({ meeting_id: 'a', segment_id: 'second', translation: 'from other meeting' });
  await navigateRequest;
  assert.equal(context.currentMeetingDetail.current_segments[0].translation, undefined);
  assert.equal(context.uiData.detail.transcript[0].translation, undefined);
  assert.equal(context.segmentTranslationRequests.size, 0);
}

// 同会议的全文/单句翻译互斥，避免交错请求把会议语言写回旧目标；不同会议仍可独立处理。
{
  const calls = [],
    messages = [];
  const meeting = {
    id: 'a',
    current_segments: [
      { id: 'first', meeting_id: 'a', text: 'first', version: 'live', revision: 0 },
      { id: 'second', meeting_id: 'a', text: 'second', version: 'live', revision: 0 },
    ],
  };
  const buttons = meeting.current_segments.map((segment) => ({
    closest: () => ({ dataset: { segmentId: segment.id } }),
    setAttribute() {},
  }));
  const fullButton = {};
  const context = {
    currentMeetingDetail: meeting,
    uiData: {
      detail: {
        transcript: meeting.current_segments.map((item) => ({ ...item, segmentId: item.id })),
        translationTarget: 'ja',
      },
    },
    segmentTranslationRequests: new Map(),
    transcriptTranslationRequests: new Set(),
    liveTranslationRequests: new Map(),
    translationWaiters: new Map(),
    latestTranscriptSegments: (value) => ({ segments: value.current_segments }),
    document: {
      querySelectorAll: (selector) =>
        selector.includes('data-segment-tool')
          ? buttons
          : selector.includes('data-detail-translation')
            ? [fullButton]
            : [],
    },
    CSS: { escape: (value) => value },
    renderMeetingDetail() {},
    showTranslationProgress() {},
    promptSettings: { scenario: () => undefined },
    generateSegmentTranslation: (snapshot, target) =>
      new Promise((resolve) => calls.push({ snapshot, target, resolve })),
    applyCorrectionMeeting() {},
    window: { brevia: { translation: {}, meeting: { get: async () => meeting } } },
    showToast: (value) => messages.push(value),
    t: (key) => key,
    userFacingError: (value) => value,
  };
  runInNewContext(
    [
      'detailSegmentFor',
      'isMeetingTranslationPending',
      'isSegmentTranslationPending',
      'notifyTranslationSettled',
      'releaseTranscriptTranslation',
      'syncDetailTranslationPending',
      'isHistoricalTranscript',
      'applySegmentTranslation',
    ]
      .map(summaryFn)
      .join('\n') +
      '\n' +
      ['translateTranscriptSegment', 'translateLatestTranscript', 'mapWithConcurrency']
        .map((name) => 'async ' + summaryFn(name))
        .join('\n'),
    context,
  );
  const single = context.translateTranscriptSegment('a', 'first', 'ja');
  assert.equal(fullButton.disabled, true);
  await context.translateLatestTranscript('en');
  assert.equal(calls.length, 1, '单句日文请求未完成时不能开始全文英文请求');
  assert.equal(context.uiData.detail.translationTarget, 'ja');
  calls[0].resolve({ meeting_id: 'a', segment_id: 'first', translation: '日文' });
  await single;
  assert.equal(fullButton.disabled, false);
  const full = context.translateLatestTranscript('en');
  assert.equal(calls.length, 3);
  assert.ok(buttons.every((button) => button.disabled));
  assert.equal(context.uiData.detail.translationTarget, 'en');
  await context.translateTranscriptSegment('a', 'first', 'ja');
  await context.translateLatestTranscript('ko');
  assert.equal(calls.length, 3, '全文在途时不能插入单句或重复全文请求');
  context.currentMeetingDetail = { id: 'b', current_segments: [{ id: 'first', text: 'b source' }] };
  context.uiData.detail = { transcript: [{ segmentId: 'first', text: 'b source' }] };
  const other = context.translateTranscriptSegment('b', 'first', 'zh');
  assert.equal(calls.length, 4, '其他会议不受该会议的请求闸影响');
  context.currentMeetingDetail = meeting;
  context.uiData.detail = {
    transcript: meeting.current_segments.map((item) => ({ ...item, segmentId: item.id })),
  };
  context.syncDetailTranslationPending('a');
  assert.ok(context.uiData.detail.transcript.every((entry) => entry.translationPending));
  assert.equal(context.uiData.detail.translationPending, true, '返回会议时恢复全文忙碌状态');
  calls[1].resolve({});
  calls[2].resolve({});
  await full;
  assert.equal(context.uiData.detail.translationPending, false);
  assert.ok(buttons.every((button) => !button.disabled));
  calls[3].resolve({ meeting_id: 'b', segment_id: 'first', translation: 'other meeting' });
  await other;
  assert.equal(meeting.current_segments[0].translation, '日文');
  assert.equal(context.transcriptTranslationRequests.size, 0);
  assert.equal(context.segmentTranslationRequests.size, 0);
  // 后端刷新失败也必须解锁，允许用户重试。
  context.window.brevia.meeting.get = async () => {
    throw Error('offline');
  };
  const failed = context.translateLatestTranscript('en');
  calls[4].resolve({});
  calls[5].resolve({});
  await failed;
  assert.equal(context.uiData.detail.translationPending, false);
  assert.equal(context.transcriptTranslationRequests.size, 0);
  assert.deepEqual(messages, ['翻译失败: offline']);
}

// 精修与实时收尾翻译共用同会议请求闸；等待结束后使用新的语言和当前分段。
{
  const calls = [],
    messages = [],
    applied = [];
  const segment = (text, revision = 0) => ({
    id: 'line',
    meeting_id: 'a',
    text,
    revision,
    version: revision ? 'postprocess' : 'live',
  });
  let stored = { id: 'a', target_language: 'en', current_segments: [segment('old')] };
  let reads = 0,
    failRead = false;
  const context = {
    currentMeetingDetail: stored,
    meetingActive: false,
    breviaClient: { state: { meeting: { id: 'a' } } },
    liveConfig: { target_language: 'en' },
    uiData: { detail: { transcript: [{ segmentId: 'line' }] } },
    segmentTranslationRequests: new Map(),
    transcriptTranslationRequests: new Set(),
    liveTranslationRequests: new Map(),
    translationWaiters: new Map(),
    latestTranscriptSegments: (meeting) => ({ segments: meeting.current_segments }),
    document: { querySelectorAll: () => [] },
    CSS: { escape: (value) => value },
    renderMeetingDetail() {},
    showTranslationProgress() {},
    promptSettings: { scenario: () => undefined },
    generateSegmentTranslation: (snapshot, target, scenario) =>
      new Promise((resolve) => calls.push({ snapshot, target, scenario, resolve })),
    applyCorrectionMeeting: (meeting) => applied.push(meeting.id),
    window: {
      brevia: {
        translation: {},
        meeting: {
          get: async () => {
            reads++;
            if (failRead) throw Error('read failed');
            return stored;
          },
        },
      },
    },
    showToast: (message) => messages.push(message),
    t: (key) => key,
    userFacingError: (value) => value,
  };
  runInNewContext(
    [
      'detailSegmentFor',
      'isMeetingTranslationPending',
      'isSegmentTranslationPending',
      'notifyTranslationSettled',
      'releaseTranscriptTranslation',
      'syncDetailTranslationPending',
      'isHistoricalTranscript',
      'applySegmentTranslation',
    ]
      .map(summaryFn)
      .join('\n') +
      '\n' +
      [
        'acquireTranscriptTranslation',
        'translateTranscriptSegment',
        'translateLatestTranscript',
        'translateRefinedTranscript',
        'translateSettledTranscriptSegment',
        'mapWithConcurrency',
      ]
        .map((name) => 'async ' + summaryFn(name))
        .join('\n'),
    context,
  );
  const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
  const single = context.translateTranscriptSegment('a', 'line', 'ja');
  const refined = context.translateRefinedTranscript('a');
  await flush();
  assert.equal(reads, 0, '自动精修翻译不能在等闸前读取过期会议');
  assert.equal(calls.length, 1);
  stored = { id: 'a', target_language: 'ja', current_segments: [segment('new refined', 2)] };
  calls[0].resolve({});
  await single;
  await flush();
  assert.equal(calls[1].target, 'ja', '等待单句写回语言后再选择自动翻译目标');
  assert.equal(calls[1].snapshot.text, 'new refined');
  assert.equal(calls[1].snapshot.revision, 2, '使用等待期间更新后的精修稿');
  assert.equal(context.uiData.detail.transcript[0].translationPending, true);
  await context.translateTranscriptSegment('a', 'line', 'ko');
  await context.translateLatestTranscript('ko');
  assert.equal(calls.length, 2, '自动精修翻译在途时也禁用手动单句与全文');
  calls[1].resolve({});
  await refined;
  assert.equal(context.isMeetingTranslationPending('a'), false);
  assert.deepEqual(applied, ['a']);

  const live1 = context.translateSettledTranscriptSegment(
    { ...segment('live 1'), segment_id: 'line' },
    'en',
  );
  const live2 = context.translateSettledTranscriptSegment(
    { ...segment('live 2'), segment_id: 'line2' },
    'en',
  );
  assert.equal(calls.length, 4, '实时同语言字幕继续并行处理');
  assert.equal(context.liveTranslationRequests.get('a').count, 2);
  await context.translateLatestTranscript('ko');
  await context.translateTranscriptSegment('a', 'line', 'ko');
  assert.equal(calls.length, 4, '录音刚结束但实时翻译仍在途时，回看操作不能抢写语言');
  const afterLive = context.translateRefinedTranscript('a');
  const beforeReads = reads;
  calls[2].resolve({});
  await live1;
  await flush();
  assert.equal(reads, beforeReads, '尚有最后一条实时翻译时不能提前开放自动任务');
  stored = { id: 'a', target_language: 'en', current_segments: [segment('after live', 3)] };
  calls[3].resolve({});
  await live2;
  await flush();
  assert.equal(calls[4].snapshot.text, 'after live');
  assert.equal(calls[4].target, 'en');
  calls[4].resolve({});
  await afterLive;

  const full = context.translateLatestTranscript('en');
  context.promptSettings.scenario = () => 'Selected before waiting';
  const queuedLive = context.translateSettledTranscriptSegment(
    { ...segment('stale event'), segment_id: 'line' },
    'ja',
  );
  context.promptSettings.scenario = () => 'Changed after close';
  const removedLive = context.translateSettledTranscriptSegment(
    { ...segment('removed'), segment_id: 'removed' },
    'ja',
  );
  assert.equal(calls.length, 6);
  stored = { id: 'a', target_language: 'zh', current_segments: [segment('latest current', 4)] };
  calls[5].resolve({});
  await full;
  await flush();
  assert.equal(calls.length, 7, '排队的实时事件按当前稿串行执行');
  assert.equal(calls[6].target, 'zh', '排队的旧实时事件不能把目标语言改回日文');
  assert.equal(calls[6].snapshot.text, 'latest current');
  assert.equal(calls[6].scenario, 'Selected before waiting', '排队字幕保留触发时的模板');
  calls[6].resolve({});
  await Promise.all([queuedLive, removedLive]);
  assert.equal(calls.length, 7, '精修后不存在的旧段落不能由实时 fallback 重新创建');
  assert.equal(context.isMeetingTranslationPending('a'), false);
  assert.equal(context.translationWaiters.size, 0);
  failRead = true;
  await context.translateRefinedTranscript('a');
  assert.equal(context.isMeetingTranslationPending('a'), false, '重新读会议失败也要释放请求闸');
  assert.deepEqual(messages, ['翻译失败: read failed']);
  failRead = false;
  stored.target_language = null;
  await context.translateRefinedTranscript('a');
  assert.equal(context.isMeetingTranslationPending('a'), false);
  assert.equal(calls.length, 7);
  // 录制中切换语言时，旧批次会将数据库目标写回旧值；以最新实时选择为准。
  context.meetingActive = true;
  stored.target_language = 'en';
  const english = context.translateSettledTranscriptSegment(
    { ...segment('old language'), segment_id: 'line' },
    'en',
  );
  context.liveConfig.target_language = 'zh';
  const chinese = context.translateSettledTranscriptSegment(
    { ...segment('new language'), segment_id: 'line' },
    'zh',
  );
  calls[7].resolve({});
  await english;
  await flush();
  assert.equal(calls[8].target, 'zh', '旧批次写回 en 后仍使用用户最新选择 zh');
  assert.equal(calls[8].snapshot.text, 'latest current');
  const disabled = context.translateSettledTranscriptSegment(
    { ...segment('disabled'), segment_id: 'line' },
    'ja',
  );
  context.liveConfig.target_language = null;
  calls[8].resolve({});
  await Promise.all([chinese, disabled]);
  assert.equal(calls.length, 9, '等待期间关闭实时翻译后不能自动重新开启');
  assert.equal(context.isMeetingTranslationPending('a'), false);
  const refinedHandler = summaryAppSource.slice(
    summaryAppSource.indexOf("window.brevia.on('refinement.ready',"),
    summaryAppSource.indexOf("window.brevia.on('summary.started',"),
  );
  const settledHandler = summaryAppSource.slice(
    summaryAppSource.indexOf("window.brevia.on('transcript.settled',"),
    summaryAppSource.indexOf("window.brevia.on('translation.ready',"),
  );
  assert.ok(refinedHandler.includes('await translateRefinedTranscript(meeting_id, scenario)'));
  assert.ok(
    settledHandler.includes(
      'await translateSettledTranscriptSegment(payload, liveConfig.target_language)',
    ),
  );
}

// 段落 ID 可在不同会议重用：回看会议的译文事件不能写入正在录制的另一场字幕。
{
  let ready,
    followed = 0;
  const line = { textContent: 'unchanged' };
  const liveElement = { querySelector: () => line };
  const context = {
    window: {
      brevia: {
        on: (_event, handler) => {
          ready = handler;
        },
      },
    },
    breviaClient: { state: { meeting: { id: 'live-b' } } },
    liveSegments: new Map([['same-id', liveElement]]),
    correctionDraft: null,
    segmentSpeakerDraft: null,
    correctionPanel: { hidden: true },
    followLiveTranscript: true,
    floatingCaptionMode: null,
    scrollLiveToLatest: () => followed++,
  };
  const start = summaryAppSource.indexOf("window.brevia.on('translation.ready',");
  const end = summaryAppSource.indexOf("window.brevia.on('refinement.started',", start);
  runInNewContext(summaryAppSource.slice(start, end), context);
  ready({ meeting_id: 'review-a', segment_id: 'same-id', translation: 'wrong' });
  ready({ segment_id: 'same-id', translation: 'missing meeting' });
  assert.equal(line.textContent, 'unchanged');
  assert.equal(followed, 0);
  ready({ meeting_id: 'live-b', segment_id: 'same-id', translation: 'correct' });
  assert.equal(line.textContent, 'correct');
  assert.equal(followed, 1);
}

// 预览在匹配时停止，既不建立完整结果数组，也不默认提交超过边界的整份文档。
{
  const matches = findMatches([{ id: 'notes', text: 'a '.repeat(10000) }], 'a');
  assert.equal(matches.length, 200);
  assert.equal(matches.limited, true);
  assert.equal(findMatches([{ id: 'notes', text: 'a'.repeat(200) }], 'a').limited, undefined);
  let focused = 0,
    keyboard = false;
  const context = { document: { documentElement: { hasAttribute: () => keyboard } } };
  runInNewContext(summaryFn('focusForKeyboard'), context);
  const button = { focus: () => focused++ };
  context.focusForKeyboard(button);
  assert.equal(focused, 0);
  keyboard = true;
  context.focusForKeyboard(button);
  assert.equal(focused, 1);
}
// 编辑器查找与替换共同使用区分大小写的字面规则。
{
  const source = text(components);
  const start = source.indexOf('  function selectFindMatch(');
  const end = source.indexOf('  /** 切换富文本', start);
  const input = {
    value: 'Brevia brevia',
    selectionEnd: 0,
    focus() {},
    setSelectionRange(start, end) {
      this.selected = [start, end];
    },
  };
  const context = {
    input,
    mode: 'markdown',
    findMatchIndex: -1,
    textMatchOffsets: utilsContext.textMatchOffsets,
    clearFindRange() {},
    findInput: { value: 'brevia' },
    replaceInput: { value: 'NEW' },
    renderNotes(value) {
      context.rendered = value;
    },
    onInput: null,
  };
  runInNewContext(source.slice(start, end) + '\nselectFindMatch(); replaceAll();', context);
  assert.deepEqual(input.selected, [7, 13]);
  assert.equal(input.value, 'Brevia NEW');
  assert.equal(context.rendered, input.value);
}
// 动态警告通过错误码进入与其他错误相同的本地化路径。
{
  for (const code of Object.keys(localeContext.window.BreviaLocaleData.catalog)) {
    const labels = localeContext.window.BreviaLocaleData.appCopy.stageLabels;
    assert.ok(labels['error.transcript_rule_limit'][code]);
    assert.ok(labels['error.asr.language_mismatch'][code]);
    for (const key of [
      'error.glossary.review_context',
      'error.ai_note.failed',
      'error.ai_note.context',
    ])
      assert.ok(labels[key][code]);
  }
  let warn;
  const source = text(app);
  const start = source.indexOf("  window.brevia.on('worker.warning'");
  const end = source.indexOf("  window.brevia.on('worker.error'", start);
  const messages = [];
  runInNewContext(source.slice(start, end), {
    window: { brevia: { on: (_name, callback) => (warn = callback) } },
    t: (key) => localeContext.window.BreviaLocaleData.appCopy.stageLabels[key].en,
    showToast: (text) => messages.push(text),
  });
  warn({ code: 'error.transcript_rule_limit', message: '中文诊断' });
  assert.match(messages[0], /original transcript was kept/);
  warn({ code: 'error.asr.language_mismatch', message: '中文诊断' });
  assert.match(messages[1], /meeting language/);
}

// 胶囊与主窗口共用采纳：写入失败保留建议；重试不能向笔记重复追加。
{
  let writes = 0,
    appended = 0,
    hidden = 0;
  const context = {
    latestAiSuggestion: { id: 'suggestion', text: '保留阅读位置' },
    breviaClient: { state: { meeting: { id: 'meeting' } } },
    aiSuggestionAccepting: false,
    aiSuggestionDraftKey: null,
    aiSuggestionAutoFadeTimer: undefined,
    liveNotesSaveTimer: { current: undefined },
    document: { querySelectorAll: () => [] },
    clearTimeout() {},
    appendAiSuggestion() {
      appended++;
      return true;
    },
    currentNotesMarkdown: () => '- 保留阅读位置',
    persistNotes: async () => {
      if (++writes === 1) throw Error('disk full');
    },
    hideAiSuggestion() {
      hidden++;
    },
    showToast() {},
    t: (key) => key,
  };
  const source = text(app).match(/async function acceptAiSuggestion\(text\) \{[\s\S]*?\n\}/)?.[0];
  assert.ok(source);
  runInNewContext(source, context);
  assert.equal(await context.acceptAiSuggestion('保留阅读位置'), false);
  assert.equal(hidden, 0, '保存失败不能丢掉建议入口');
  assert.equal(await context.acceptAiSuggestion('保留阅读位置'), true);
  assert.equal(appended, 1, '失败后重试不重复写入笔记');
  assert.equal(hidden, 1);
}
// 等待本地模型期间改用云端、关闭自动生成，也只能用当初选定的本地模型续跑一次。
{
  const calls = [];
  const context = {
    pendingModelTasks: new Map(),
    resumingModelTasks: new Set(),
    modelPaths: new Set(),
    summaryConfig: {
      enabled: true,
      provider: 'built-in',
      providers: {
        'built-in': { model: 'original-local-model', strategy: 'segmented' },
        openai: { model: 'cloud-model', keyReference: 'cloud-key' },
      },
    },
    summaryGeneratingMeetingId: undefined,
    summaryGeneration: 0,
    meetingActive: false,
    currentMeetingDetail: null,
    locale: 'zh',
    window: {
      brevia: {
        summary: {
          generate: async (payload) => {
            calls.push(payload);
            return { cancelled: true };
          },
        },
      },
    },
    showSummaryConfigCard() {},
    showSummaryProgress() {},
    hideSummaryProgress() {},
    showToast() {},
  };
  const source = ['generateMeetingSummary', 'queueModelTask', 'resumeReadyModelTasks']
    .map((name) => text(app).match(new RegExp(`(?:async )?function ${name}\\([^]*?\\n\\}`))[0])
    .join('\n');
  runInNewContext(summaryConfigFunctions + '\n' + source, context);
  await context.generateMeetingSummary('meeting');
  assert.equal(context.pendingModelTasks.size, 1);
  context.summaryConfig.provider = 'openai';
  context.summaryConfig.providers['built-in'].strategy = 'whole';
  context.summaryConfig.enabled = false;
  context.modelPaths.add('original-local-model');
  context.meetingActive = true;
  await context.resumeReadyModelTasks();
  assert.equal(calls.length, 0, '录音时继续保留等待任务');
  context.meetingActive = false;
  await context.resumeReadyModelTasks();
  await context.resumeReadyModelTasks();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].meeting_id, 'meeting');
  assert.equal(calls[0].provider, 'built-in');
  assert.equal(calls[0].model, 'original-local-model');
  assert.equal(calls[0].strategy, 'segmented');
  assert.equal(calls[0].endpoint, undefined);
  assert.equal(calls[0].key_reference, undefined);
  assert.equal(context.pendingModelTasks.size, 0);
}

// 所有录音入口共用生命周期；被拒绝的启动不能停止另一场采集。
{
  const captures = [];
  let releasePrepare, releaseStop;
  const context = {
    console,
    captures,
    window: {
      brevia: {
        meeting: {
          start: async () => ({ id: 'active' }),
          stop: () =>
            new Promise((resolve) => {
              releaseStop = resolve;
            }),
        },
        mobile: {
          startCapture() {
            throw Error('unexpected phone capture');
          },
        },
      },
    },
  };
  runInNewContext(text(backendClient), context);
  runInNewContext(
    `NativeAudioCapture = class {
    constructor() { captures.push(this); this.stops = 0; }
    async prepare() { await waitPrepare(); }
    async start() {}
    async stop() { this.stops++; }
  };`,
    Object.assign(context, {
      waitPrepare: () =>
        new Promise((resolve) => {
          releasePrepare = resolve;
        }),
    }),
  );
  const client = context.window.breviaClient;
  const first = client.start({}, { mic: true });
  await Promise.resolve();
  await assert.rejects(client.start({}, { mic: true }), /error.recording.start_busy/);
  await assert.rejects(client.start({}, { phone: 'device' }), /error.recording.start_busy/);
  assert.equal(captures.length, 1);
  releasePrepare();
  await first;
  assert.equal(client.capture, captures[0]);
  assert.equal(captures[0].stops, 0);
  await assert.rejects(client.start({}, { mic: true }), /error.recording.start_busy/);
  const stopping = client.stop(1000);
  await Promise.resolve();
  client.state.meeting = null; // 结束事件先于停录响应到达。
  await assert.rejects(client.start({}, { mic: true }), /error.recording.start_busy/);
  releaseStop({ id: 'active' });
  await stopping;
  assert.equal(client.stopping, false);
  assert.equal(client.capture, null);
  context.waitPrepare = async () => {
    throw Error('permission denied');
  };
  await assert.rejects(client.start({}, { mic: true }), /permission denied/);
  assert.equal(client.starting, false);
  assert.equal(captures[1].stops, 1, '启动失败只释放本次资源');
  context.waitPrepare = async () => {};
  await client.start({}, { mic: true });
  assert.equal(client.capture, captures[2], '失败后可以正常重试');
}

// 手机尚未收到停录指令时，保存或请求失败不能伪造暂停、冻结计时。
for (const failure of ['notes', 'request', null]) {
  const pause = { dataset: { paused: 'false' }, disabled: false };
  const button = {
    dataset: {},
    innerHTML: 'stop',
    classList: { add() {}, remove() {} },
    setAttribute() {},
    removeAttribute() {},
  };
  let stopped = 0,
    cleared = 0;
  const context = {
    meetingActive: true,
    desktopSaveError: '',
    timer: 0,
    breviaClient: { state: { meeting: { id: 'phone', tags: ['手机录音'] } } },
    document: { querySelector: (selector) => (selector === '#pause' ? pause : button) },
    window: {
      brevia: {
        mobile: {
          stop: async () => {
            stopped++;
            if (failure === 'request') throw Error('connection lost');
          },
        },
      },
    },
    clearInterval() {
      cleared++;
    },
    clearTimeout() {},
    liveNotesSaveTimer: {},
    currentNotesMarkdown: () => 'notes',
    persistNotes: async () => {
      if (failure === 'notes') throw Error('disk full');
    },
    showToast() {},
    renderPauseButton() {},
    t: (key) => key,
  };
  runInNewContext(`async ${summaryFn('stopCurrentRecording')}`, context);
  const result = await context.stopCurrentRecording({ currentTarget: button });
  assert.equal(result, failure === null);
  assert.equal(stopped, failure === 'notes' ? 0 : 1);
  assert.equal(pause.dataset.paused, 'false');
  assert.equal(pause.disabled, false);
  assert.equal(cleared, 0);
  assert.equal(context.desktopSaveError, '');
  assert.equal(button.disabled, failure === null);
}

// 动作立即发布后仍能安排后续播放进度，不能留下已取消的定时器 ID。
{
  let scheduled = 0,
    published = 0;
  const context = {
    desktopPublishTimer: 7,
    desktopPublishedCaptions: null,
    clearTimeout() {},
    setTimeout() {
      scheduled++;
      return 8;
    },
    desktopRecordingSnapshot: () => ({}),
    window: {
      brevia: {
        desktop: {
          publish: async () => {
            published++;
          },
        },
      },
    },
  };
  runInNewContext(
    summaryFn('publishDesktopRecording') + '\n' + summaryFn('scheduleDesktopRecording'),
    context,
  );
  context.publishDesktopRecording();
  context.scheduleDesktopRecording();
  assert.equal(published, 1);
  assert.equal(scheduled, 1);
}

// 完整字幕只在正文或可见识别状态变化时发布，进度更新沿用已加载的正文。
{
  const sent = [];
  const snapshot = {
    meetingId: 'meeting',
    phase: 'playing',
    locale: 'zh',
    captions: [{ text: '第一段', translation: '' }],
  };
  const context = {
    desktopPublishedCaptions: null,
    desktopPublishTimer: null,
    clearTimeout() {},
    desktopRecordingSnapshot: () => ({ ...snapshot }),
    window: {
      brevia: {
        desktop: {
          publish: async (state) => {
            sent.push(state);
          },
        },
      },
    },
  };
  runInNewContext(summaryFn('publishDesktopRecording'), context);
  context.publishDesktopRecording();
  await Promise.resolve();
  context.publishDesktopRecording();
  await Promise.resolve();
  assert.equal(sent[0].captions.length, 1);
  assert.equal(sent[1].captions, undefined);
  snapshot.phase = 'playback-paused';
  context.publishDesktopRecording();
  await Promise.resolve();
  assert.equal(sent[2].captions.length, 1);
  snapshot.captions[0].translation = 'First paragraph';
  context.publishDesktopRecording();
  await Promise.resolve();
  assert.equal(sent[3].captions[0].translation, 'First paragraph');
}

// 播放胶囊读取当前稿，动作不得操作已切换的会议或正在录音的会话。
{
  const completions = [];
  let handler,
    plays = 0,
    closes = 0;
  const context = {
    meetingActive: false,
    playbackStarted: true,
    currentMeetingDetail: { id: 'playback', title: '回看' },
    playerAudio: {
      src: 'audio',
      ended: false,
      paused: false,
      currentTime: 12.9,
      pause() {
        this.paused = true;
      },
      async play() {
        this.paused = false;
        plays++;
      },
    },
    uiData: {
      detail: {
        transcript: [{ startSeconds: 10, endSeconds: 15, time: '00:10', text: '当前段落' }],
        notes: '会议笔记',
      },
    },
    desktopPreferences: {},
    breviaClient: { state: { initialized: true } },
    locale: 'zh',
    document: { documentElement: { dataset: { theme: 'light' } } },
    t: (key) => key,
    clearSegmentPlayback() {},
    publishDesktopRecording() {},
    miniPlaybackClose: {
      click() {
        closes++;
        context.playbackStarted = false;
      },
    },
    window: {
      brevia: {
        on: (_, fn) => {
          handler = fn;
        },
        desktop: { complete: async (value) => completions.push(value) },
      },
    },
  };
  const listener = text(app).match(/window\.brevia\.on\(\s*'desktop.action',[\s\S]*?\n  \);/)[0];
  context.playbackCapsuleId = 'playback';
  runInNewContext(summaryFn('desktopRecordingSnapshot') + '\n' + listener, context);
  let snapshot = context.desktopRecordingSnapshot();
  assert.equal(snapshot.playbackCapsule, true);
  assert.equal(snapshot.phase, 'playing');
  assert.equal(snapshot.elapsed, 12);
  assert.equal(snapshot.captions[0].text, '当前段落');
  assert.equal(snapshot.notes, '会议笔记');
  context.uiData.detail.transcript[0].segmentId = 'current-10';
  assert.equal(context.desktopRecordingSnapshot().activeCaptionId, 'current-10');
  assert.equal(snapshot.activeCaptionId, '10');
  context.uiData.detail.transcript.push({
    startSeconds: 16,
    endSeconds: 18,
    time: '00:16',
    text: '下一段',
  });
  assert.equal(context.desktopRecordingSnapshot().captions[1].text, '下一段');
  context.uiData.detail.transcript[0].text = '字'.repeat(20001);
  assert.equal(context.desktopRecordingSnapshot().captions[0].text.length, 20000);
  context.playerAudio.currentTime = 20;
  assert.equal(context.desktopRecordingSnapshot().captions.length, 2);
  assert.equal(context.desktopRecordingSnapshot().activeCaptionId, null);
  const beforeContext = context.uiData.detail.transcript;
  context.uiData.detail.transcript = Array.from({ length: 150 }, (_, index) => ({
    startSeconds: index * 2,
    endSeconds: index * 2 + 1.5,
    text: `段落 ${index}`,
  }));
  context.playerAudio.currentTime = 201;
  const surrounding = context.desktopRecordingSnapshot();
  assert.equal(surrounding.captions.length, 150);
  assert.equal(surrounding.activeCaptionId, '200');
  assert.equal(surrounding.captions[0].text, '段落 0');
  assert.equal(surrounding.captions.at(-1).text, '段落 149');
  context.uiData.detail.transcript = beforeContext;
  context.playerAudio.currentTime = 20;
  await handler({ action: 'playback-pause', meetingId: 'playback' });
  assert.equal(context.desktopRecordingSnapshot().phase, 'playback-paused');
  await handler({ action: 'playback-pause', meetingId: 'playback' });
  assert.equal(plays, 1);
  context.meetingActive = true;
  await handler({ action: 'playback-stop', meetingId: 'playback' });
  assert.ok(completions.at(-1).error);
  context.meetingActive = false;
  await handler({ action: 'playback-stop', meetingId: 'stale-meeting' });
  assert.ok(completions.at(-1).error);
  assert.equal(closes, 0);
  await handler({ action: 'playback-stop', meetingId: 'playback' });
  assert.equal(closes, 1);
  Object.assign(context, {
    desktopSavedMeeting: null,
    screenProbe: true,
    seconds: 90,
    liveInputLabel: () => '',
    aiAssistEnabled: () => false,
    aiAssistToggleButton: () => null,
    latestAiSuggestion: { id: 'old', text: '旧建议' },
    desktopSaveError: 'old',
  });
  context.document.querySelector = () => ({ getAttribute: () => null });
  context.document.querySelectorAll = () => assert.fail('空闲状态不读取旧字幕');
  context.currentNotesMarkdown = () => assert.fail('空闲状态不读取旧笔记');
  const idle = context.desktopRecordingSnapshot();
  assert.equal(idle.phase, 'idle');
  assert.equal(idle.captions.length, 0);
  assert.equal(idle.notes, '');
  assert.equal(idle.suggestion, null);
  assert.equal(idle.elapsed, 0);
  assert.equal(idle.error, '');
}

// 胶囊必须等待共享采纳结果；一次动作只保存一次，失败后原建议仍可重试。
{
  const completions = [];
  let writes = 0,
    appended = 0,
    handler;
  const context = {
    meetingActive: true,
    latestAiSuggestion: { id: 'suggestion', text: '保留阅读位置' },
    breviaClient: { state: { meeting: { id: 'meeting' } } },
    aiSuggestionAccepting: false,
    aiSuggestionDraftKey: null,
    aiSuggestionAutoFadeTimer: undefined,
    liveNotesSaveTimer: {},
    document: { querySelectorAll: () => [] },
    clearTimeout() {},
    appendAiSuggestion() {
      appended++;
      return true;
    },
    currentNotesMarkdown: () => '- 保留阅读位置',
    persistNotes: async () => {
      if (++writes === 1) throw Error('disk full');
    },
    hideAiSuggestion() {
      context.latestAiSuggestion = null;
    },
    showToast() {},
    t: (key) => key,
    publishDesktopRecording() {},
    window: {
      brevia: {
        on: (_, callback) => {
          handler = callback;
        },
        desktop: { complete: async (value) => completions.push(value) },
      },
    },
  };
  const listener = text(app).match(/window\.brevia\.on\(\s*'desktop.action',[\s\S]*?\n  \);/)[0];
  runInNewContext(`async ${summaryFn('acceptAiSuggestion')}\n${listener}`, context);
  await handler({
    action: 'accept',
    requestId: 'first',
    meetingId: 'meeting',
    suggestionId: 'suggestion',
  });
  assert.equal(writes, 1);
  assert.ok(completions[0].error);
  assert.ok(context.latestAiSuggestion);
  await handler({
    action: 'accept',
    requestId: 'retry',
    meetingId: 'meeting',
    suggestionId: 'suggestion',
  });
  assert.equal(writes, 2);
  assert.equal(appended, 1);
  assert.equal(completions[1].error, undefined);
  assert.equal(context.latestAiSuggestion, null);
}

// 胶囊沿用主窗的当前草稿和串行写盘路径；AI、手机和回看编辑的变更不能被陈旧草稿覆盖。
{
  let liveText = 'original';
  const writes = [];
  const ctx = {
    meetingActive: true,
    breviaClient: { state: { meeting: { id: 'live' } } },
    playbackStarted: false,
    document: { querySelector: () => ({ getAttribute: () => null }) },
    liveNotesRoot: {},
    liveNotesSaveTimer: {},
    currentNotesMarkdown: () => liveText,
    liveNotesEditor: {
      setMarkdown: (text) => {
        liveText = text;
      },
    },
    liveNotesSession: {
      id: 'live',
      base: 'saved before local edit',
      baseline: 'saved before local edit',
    },
    notesSavePending: Promise.resolve(),
    pendingNoteSources: new Map(),
    MAX_NOTES_CHARS: 10000,
    window: {
      brevia: {
        meeting: {
          update: async ({ meeting_id, expected_notes, updates }) => {
            writes.push([meeting_id, expected_notes, updates.notes]);
            return updates;
          },
        },
      },
    },
    clearTimeout() {},
    t: (key) => key,
    currentMeetingDetail: { id: 'play' },
    uiData: { detail: { notes: 'replay' } },
    activeView: 'live',
  };
  runInNewContext(
    summaryFn('replaceLiveNotes') +
      '\n' +
      summaryFn('persistNotes') +
      '\nasync ' +
      summaryFn('flushLiveNotes') +
      '\nasync ' +
      summaryFn('capsuleNotes'),
    ctx,
  );
  assert.equal(await ctx.capsuleNotes('read-notes', 'live'), 'original');
  await assert.rejects(ctx.capsuleNotes('save-notes', 'wrong', { base: 'original', text: 'new' }));
  liveText = 'AI update';
  await assert.rejects(ctx.capsuleNotes('save-notes', 'live', { base: 'original', text: 'new' }));
  await ctx.capsuleNotes('save-notes', 'live', { base: 'AI update', text: 'new' });
  ctx.replaceLiveNotes('saved on phone', true);
  await ctx.capsuleNotes('save-notes', 'live', { base: 'saved on phone', text: 'next edit' });
  ctx.playbackStarted = true;
  ctx.meetingActive = false;
  ctx.uiData.detail.notesEditing = true;
  await assert.rejects(ctx.capsuleNotes('save-notes', 'play', { base: 'replay', text: 'new' }));
  ctx.uiData.detail.notesEditing = false;
  await ctx.capsuleNotes('save-notes', 'play', { base: 'replay', text: 'changed' });
  assert.equal(ctx.currentMeetingDetail.notes, 'changed');
  assert.deepEqual(writes, [
    ['live', 'saved before local edit', 'new'],
    ['live', 'saved on phone', 'next edit'],
    ['play', 'replay', 'changed'],
  ]);
  liveText = '外部停录前最后一笔';
  const queued = ctx.persistNotes('live', '前一笔');
  const finishing = ctx.flushLiveNotes('live');
  ctx.breviaClient.state.meeting = null;
  ctx.liveNotesSession = { id: 'other', base: '另一场', baseline: '另一场' };
  await queued;
  assert.equal((await finishing).notes, liveText);
  assert.deepEqual(writes.slice(-2), [
    ['live', 'next edit', '前一笔'],
    ['live', '前一笔', liveText],
  ]);
  assert.equal(ctx.liveNotesSession.base, '另一场');
}

// 同一份词条在主进程、主窗和辅助窗中保持一致，并覆盖异常语种回退。
{
  const data = localeContext.window.BreviaLocaleData;
  const keys = [
    'error.recording.start_busy',
    'error.desktop.session_changed',
    'error.desktop.window_unavailable',
    'error.desktop.action_pending',
    'error.desktop.closed',
    'error.llm_https',
    'error.glossary_file_size',
    'error.glossary_file_format',
  ];
  for (const code of Object.keys(data.catalog)) {
    for (const retired of [
      '胶囊置顶',
      '重置胶囊位置',
      '默认录音配置',
      '使用 CLI 接入',
      '离线录音上传',
    ])
      assert.equal(data.catalog[code].labels[retired], undefined);
    for (const key of keys) {
      assert.ok(data.catalog[code].labels[key], `${code}: ${key}`);
      assert.equal(data.translate(key, code), data.catalog[code].labels[key]);
      assert.notEqual(data.translate(key, code), key);
    }
  }
  assert.equal(data.translate(keys[0], 'unknown'), data.translate(keys[0], 'en'));
  assert.equal(data.translate(keys[0], '__proto__'), data.translate(keys[0], 'en'));
  assert.equal(data.translate('unknown.key', 'en'), 'unknown.key');
  assert.equal(data.translate('新建会议', 'zh'), '新建会议', '中文源串无需重复登记为词条');
  const layout = await readFile('design-layout.css', 'utf8');
  assert.doesNotMatch(layout, /\.summary-tools\b|\.summary-reader-regenerate\b/);
}

// 结束期间，迟到的暂停成功或失败都不能重新启用按钮或重启计时。
for (const failed of [false, true]) {
  let busy = false,
    settle;
  const button = { dataset: { paused: 'false' }, disabled: false };
  const context = {
    meetingActive: true,
    timer: 0,
    clearInterval() {},
    renderPauseButton() {},
    startTimer() {
      assert.fail('停录后不应重启计时');
    },
    document: { querySelector: () => ({ hasAttribute: () => busy }) },
    breviaClient: {
      state: { meeting: { id: 'm' } },
      pause: () =>
        new Promise((resolve, reject) => {
          settle = () => (failed ? reject(new Error('late pause')) : resolve());
        }),
    },
  };
  runInNewContext(`async ${summaryFn('pauseCurrentRecording')}`, context);
  const pausing = context.pauseCurrentRecording({ currentTarget: button });
  busy = true;
  settle();
  assert.equal(await pausing, !failed);
  assert.equal(button.disabled, true);
}
// 停录响应和事件无论谁先到达，都只完成一次收尾和任务恢复。
for (const eventFirst of [false, true]) {
  let persisted = 0,
    resumed = 0,
    viewed = 0;
  let edited = '';
  const meeting = { id: 'local', tags: [] };
  const pause = { dataset: {}, disabled: false };
  const button = {
    dataset: {},
    innerHTML: 'stop',
    classList: { add() {}, remove() {} },
    setAttribute() {},
    removeAttribute() {},
  };
  const context = {
    ...completedMeetingContext,
    meetingActive: true,
    desktopSaveError: '',
    desktopSavedMeeting: null,
    renderRecordingState: () => {},
    liveNotesRoot: { inert: false },
    flushLiveNotes: async () => {},
    floatingCaptionMode: null,
    timer: 0,
    seconds: 20,
    miniMeeting: {},
    clearInterval() {},
    clearTimeout() {},
    liveNotesSaveTimer: {},
    document: { querySelector: (selector) => (selector === '#pause' ? pause : button) },
    breviaClient: {
      state: { meeting },
      capture: {
        stop: async () => {
          await Promise.resolve();
          if (eventFirst) edited = '最后一句';
        },
      },
      stop: async () => {
        assert.equal(context.liveNotesRoot.inert, true);
        if (eventFirst) await context.finishCurrentRecording(meeting);
        return meeting;
      },
    },
    window: { brevia: {} },
    currentNotesMarkdown: () => edited,
    persistNotes: async (_id, notes) => {
      assert.equal(notes, persisted ? '最后一句' : '');
      persisted++;
    },
    stopAiNoteForMeeting() {},
    transcriptPolish: { stopLive() {} },
    dismissLiveCaptionUnavailable() {},
    resetAiNoteSuggestions() {},
    applyBackendDetail() {},
    showView() {
      viewed++;
    },
    summaryRequestConfig: () => null,
    resumeReadyModelTasks() {
      resumed++;
    },
    refreshBackendMeetings: async () => {
      throw Error('refresh failed');
    },
    showToast() {},
    t: (key) => key,
    message: (key) => key,
  };
  runInNewContext(
    `let recordingFinishPending = Promise.resolve();\n${finishRecordingSource}\nasync ${summaryFn('stopCurrentRecording')}`,
    context,
  );
  assert.equal(await context.stopCurrentRecording({ currentTarget: button }), true);
  await context.finishCurrentRecording(meeting);
  assert.equal(context.meetingActive, false);
  assert.equal(context.desktopSavedMeeting.id, meeting.id);
  assert.equal(context.desktopSaveError, '');
  assert.equal(persisted, eventFirst ? 2 : 1, '清空后的笔记和收尾时的修改均须保存');
  assert.equal(context.liveNotesRoot.inert, false);
  assert.equal(resumed, 1);
  assert.equal(viewed, 1);
}

// Windows Agent 入口复用当前 renderer 的 AudioCapture 与会议收尾。
{
  const calls = [];
  let finishStart;
  const context = {
    meetingActive: false,
    breviaClient: {
      state: { meeting: null },
      start: (...args) => {
        calls.push(['start', ...args]);
        return new Promise((resolve) => {
          finishStart = resolve;
        });
      },
      pause: async (paused) => {
        calls.push(['pause', paused]);
      },
    },
    activateMeeting: (meeting) => {
      context.meetingActive = true;
      context.breviaClient.state.meeting = meeting;
      calls.push(['activate', meeting.id]);
    },
    meetingPaused: () => false,
    document: { querySelector: () => ({ dataset: {} }) },
    renderPauseButton() {},
    clearInterval() {},
    startTimer() {},
    timer: null,
    stopCurrentRecording: async () => true,
    t: (value) => value,
  };
  runInNewContext('async ' + summaryFn('controlAgentRecording'), context);
  const starting = context.controlAgentRecording({
    action: 'start',
    audio_tracks: ['system'],
    device_id: 'mic',
  });
  assert.equal(context.meetingActive, false, '真正采集就绪前不激活会议');
  assert.equal(calls[0][2].mic, false);
  assert.equal(calls[0][2].system, true);
  finishStart({ id: 'windows-recording' });
  assert.equal((await starting).confirmed, true);
  assert.equal(context.meetingActive, true);
  assert.equal((await context.controlAgentRecording({ action: 'pause' })).state, 'paused');
  context.breviaClient.pause = async () => {
    throw Error('save failed');
  };
  await assert.rejects(context.controlAgentRecording({ action: 'pause' }), /save failed/);
  assert.equal((await context.controlAgentRecording({ action: 'stop' })).state, 'stopped');
  await assert.rejects(
    context.controlAgentRecording({ action: 'stop', meeting_id: 'wrong' }),
    /操作未完成/,
  );
}

// 说话人异步补齐不能重绘正文或重新触发字幕、翻译和滚动。
const liveSpeakerHandlers = {};
const liveSpeakerLabel = { dataset: {}, textContent: '', insertAdjacentHTML() {} };
let liveSpeakerAdded = 0;
const liveSpeakerRow = {
  querySelector(selector) {
    if (selector === '.segment-speaker' && liveSpeakerAdded) return liveSpeakerLabel;
    if (selector === '.segment-meta')
      return {
        append() {
          liveSpeakerAdded++;
        },
      };
    return null;
  },
};
const liveSpeakerContext = {
  window: {
    brevia: {
      on(name, callback) {
        liveSpeakerHandlers[name] = callback;
      },
    },
  },
  meetingActive: true,
  breviaClient: { state: { meeting: { id: 'meeting' } } },
  liveSegmentData: new Map([
    ['segment', { revision: 1, text: 'Keep the text', speaker: 'local-user' }],
  ]),
  liveSegments: new Map([['segment', liveSpeakerRow]]),
  correctionDraft: null,
  document: {
    createElement() {
      return liveSpeakerLabel;
    },
  },
  formatSpeakerName: summaryContext.formatSpeakerName,
  t: (value) => value,
  liveSpeakerPalette: new Map(),
  renderSpeakerAvatar: () => '<span></span>',
};
const speakerHandlerStart = text(app).indexOf("  window.brevia.on('transcript.refined',");
runInNewContext(
  text(app).slice(
    text(app).indexOf('function updateLiveSpeaker('),
    text(app).indexOf('async function openSegmentSpeakerPicker('),
  ),
  liveSpeakerContext,
);
runInNewContext(
  text(app).slice(
    speakerHandlerStart,
    text(app).indexOf("  window.brevia.on('transcript.final',", speakerHandlerStart),
  ),
  liveSpeakerContext,
);
const speakerEvent = {
  meeting_id: 'meeting',
  segment_id: 'segment',
  revision: 2,
  speaker: 'profile-a',
  speaker_name: 'Alice',
};
liveSpeakerHandlers['transcript.refined']({ ...speakerEvent, meeting_id: 'other' });
assert.equal(liveSpeakerAdded, 0);
liveSpeakerHandlers['transcript.refined'](speakerEvent);
assert.equal(liveSpeakerLabel.textContent, 'Alice');
assert.equal(liveSpeakerLabel.dataset.segmentSpeaker, 'segment');
assert.equal(liveSpeakerContext.liveSegmentData.get('segment').text, 'Keep the text');
liveSpeakerHandlers['transcript.refined']({ ...speakerEvent, speaker_name: 'Stale' });
assert.equal(liveSpeakerLabel.textContent, 'Alice');
liveSpeakerContext.correctionDraft = { segment: { id: 'segment' } };
liveSpeakerHandlers['transcript.refined']({
  ...speakerEvent,
  revision: 3,
  speaker_name: 'Editing',
});
assert.equal(liveSpeakerAdded, 1);
assert.equal(liveSpeakerLabel.textContent, 'Editing', 'identity updates during text editing');

// 手动标注与声纹绑定复用同一身份同步，不能将显示名写成 ID。
liveSpeakerContext.correctionDraft = null;
liveSpeakerContext.updateLiveSpeaker('other', {
  id: 'segment',
  speaker: 'wrong',
  speaker_name: 'Other',
  revision: 4,
});
assert.equal(liveSpeakerLabel.textContent, 'Editing');
liveSpeakerContext.updateLiveSpeaker('meeting', {
  id: 'segment',
  speaker: 'manual-42',
  speaker_name: 'Bob',
  revision: 4,
  user_edited: true,
});
assert.equal(liveSpeakerLabel.textContent, 'Bob');
assert.equal(liveSpeakerContext.liveSegmentData.get('segment').speaker, 'manual-42');
assert.equal(liveSpeakerContext.liveSegmentData.get('segment').speaker_name, 'Bob');
assert.equal(liveSpeakerContext.liveSegmentData.get('segment').text, 'Keep the text');

// 默认术语释义随界面语言显示，保存的数据及自定义内容保持原样。
{
  const data = localeContext.window.BreviaLocaleData;
  const storeSource = await readFile('../macos/backend/store-base.cjs', 'utf8');
  const defaults = [
    ...storeSource.matchAll(/'(自动语音识别[^']+|大语言模型[^']+|检索增强生成[^']+)'/g),
  ].map((m) => m[1]);
  assert.equal(defaults.length, 3);
  for (const meaning of defaults) {
    assert.equal(data.translate(meaning, 'zh'), meaning);
    for (const code of ['en', 'es', 'ja', 'ko', 'fr', 'de', 'ru']) {
      assert.ok(data.catalog[code].labels[meaning]);
      assert.notEqual(data.translate(meaning, code), meaning);
      if (code !== 'ja') assert.doesNotMatch(data.translate(meaning, code), /\p{Script=Han}/u);
    }
  }
  const glossarySource = await readFile('glossary.js', 'utf8');
  const display = { t: (key) => data.translate(key, 'es') };
  runInNewContext(
    glossarySource.slice(
      glossarySource.indexOf('  const defaultMeanings'),
      glossarySource.indexOf('  const scopes'),
    ) + '\nthis.displayMeaning = displayMeaning;',
    display,
  );
  for (const meaning of defaults)
    assert.equal(display.displayMeaning(meaning), data.translate(meaning, 'es'));
  for (const meaning of ['用户编辑的 ASR 释义', '保存'])
    assert.equal(display.displayMeaning(meaning), meaning);
}

// 术语库沿用八语言词条；保存尚未完成时不重复提交，也不重绘已离开的表单。
{
  const source = await readFile('glossary.js', 'utf8');
  const keys = new Set([...source.matchAll(/\bt\('([^']+)'\)/g)].map((match) => match[1]));
  for (const key of ['待确认名词：{n}', '术语：{n}', '平均通话时长']) keys.add(key);
  for (const code of Object.keys(localeContext.window.BreviaLocaleData.catalog))
    for (const key of keys)
      assert.ok(localeContext.window.BreviaLocaleData.catalog[code].labels[key], `${code}: ${key}`);
  assert.doesNotMatch(source, /locale === 'zh'|\bpick\(/);
  let finish;
  let writes = 0;
  let rendered = 0;
  const submit = { disabled: false };
  const form = {
    dataset: {},
    isConnected: true,
    elements: { name: { value: 'ACD' }, meaning: { value: '平均通话时长' } },
    querySelector: () => submit,
  };
  const context = {
    activeModal: 'glossary',
    update: () => {
      writes += 1;
      return new Promise((resolve) => (finish = resolve));
    },
    render: () => rendered++,
    reportError: (error) => {
      throw error;
    },
  };
  const start = source.indexOf('  function bind(');
  const end = source.indexOf('  function render(', start);
  runInNewContext(source.slice(start, end), context);
  context.bind({ querySelector: () => form }, null, 'workspace');
  let confirmations = 0;
  form.requestSubmit = () => confirmations++;
  const enter = { key: 'Enter', target: {}, preventDefault() {} };
  form.onkeydown({ ...enter, isComposing: true });
  form.onkeydown({ ...enter, keyCode: 229 });
  form.onkeydown({ ...enter, shiftKey: true });
  form.onkeydown({ ...enter, repeat: true });
  assert.equal(confirmations, 0, '选字回车和Shift+Enter不提交');
  form.onkeydown(enter);
  assert.equal(confirmations, 1, '普通回车提交当前建议');
  const event = { preventDefault() {} };
  const pendingSave = form.onsubmit(event);
  assert.equal(submit.disabled, true);
  await form.onsubmit(event);
  assert.equal(writes, 1);
  form.isConnected = false;
  finish();
  await pendingSave;
  assert.equal(rendered, 0, '旧请求完成时不替换新分区的草稿');
  assert.equal(submit.disabled, false);
  form.isConnected = true;
  const retry = form.onsubmit(event);
  finish();
  await retry;
  assert.equal(writes, 2);
  assert.equal(rendered, 1);
}

// 切换语言保留术语确认草稿；正在保存时保留原表单的提交锁。
{
  const source = await readFile('glossary.js', 'utf8');
  let changed;
  let rebuilt = 0;
  const fields = [
    { name: 'name', value: 'ACD' },
    { name: 'meaning', value: '待保存的释义' },
  ];
  for (const field of fields) fields[field.name] = field;
  const form = { dataset: { saving: 'true' }, elements: fields };
  const context = {
    window: {
      addEventListener: (_event, callback) => {
        changed = callback;
      },
    },
    paint() {},
    active: { original: 'A C D' },
    prompt: { querySelector: () => form },
    document: { activeElement: null },
    ask: () => {
      rebuilt++;
      fields[0].value = 'A C D';
      fields[1].value = '';
    },
  };
  const start = source.indexOf("  window.addEventListener('brevia:language-changed'");
  const end = source.indexOf("  window.brevia?.on('glossary.updated'", start);
  runInNewContext(source.slice(start, end), context);
  changed();
  assert.equal(rebuilt, 0);
  delete form.dataset.saving;
  changed();
  assert.equal(rebuilt, 1);
  assert.equal(fields[0].value, 'ACD');
  assert.equal(fields[1].value, '待保存的释义');
}

// 保存与后台事件的刷新乱序时，由最终接受的新状态关闭已处理的术语浮窗。
{
  const source = await readFile('glossary.js', 'utf8');
  const responses = [];
  const mention = { meeting_id: 'meeting', original: 'A C D' };
  let closed = 0;
  const additions = [];
  const context = {
    seq: 0,
    hydrated: true,
    activeModal: '',
    state: { mentions: [mention] },
    active: mention,
    seen: new Set([JSON.stringify([mention.meeting_id, mention.original])]),
    window: {
      brevia: { glossary: { list: () => new Promise((resolve) => responses.push(resolve)) } },
    },
    paint() {},
    updateIndicators: (count) => additions.push(count),
    schedulePrompt() {},
    pending: () => context.state.mentions.filter((m) => !m.name),
    key: (m) => JSON.stringify([m.meeting_id, m.original]),
    closePrompt: () => {
      closed++;
      context.active = null;
    },
  };
  const start = source.indexOf('  async function refresh()');
  const end = source.indexOf('  async function update(', start);
  runInNewContext(source.slice(start, end), context);
  const savedRefresh = context.refresh();
  const eventRefresh = context.refresh();
  responses[0]({ mentions: [] });
  await savedRefresh;
  assert.equal(closed, 0, '旧刷新不会收尾当前浮窗');
  assert.equal(context.seen.size, 1, '旧刷新不会清除展示记录');
  responses[1]({ mentions: [{ ...mention, name: 'ACD' }] });
  await eventRefresh;
  assert.equal(closed, 1, '最新状态确认已处理后收起浮窗');
  assert.equal(context.seen.size, 0, '已处理术语释放展示记录');
  assert.deepEqual(additions, [0]);
  const nextRefresh = context.refresh();
  responses[2]({ mentions: [mention] });
  await nextRefresh;
  assert.deepEqual(additions, [0, 1], '真正新增的待处理项触发+1');
  const duplicateRefresh = context.refresh();
  responses[3]({ mentions: [mention] });
  await duplicateRefresh;
  assert.deepEqual(additions, [0, 1, 0], '重复刷新不重复显示+1');
  context.hydrated = false;
  const startup = context.refresh();
  responses[4]({ mentions: [mention, { ...mention, original: 'RY' }] });
  await startup;
  assert.equal(additions.at(-1), 0, '启动恢复历史队列不显示增量动画');
}

// 待确认队列优先当前会议，处理后继续，关闭或超时后暂停连续打扰。
{
  const source = await readFile('glossary.js', 'utf8');
  let callback, opened;
  const candidates = [
    { meeting_id: 'other', original: 'B' },
    { meeting_id: 'current', original: 'RY' },
  ];
  const context = {
    active: null,
    queuePaused: false,
    queueTimer: null,
    seen: new Set(),
    promptedMeetings: new Set(),
    state: { settings: { enabled: true } },
    currentMeetingDetail: { id: 'current' },
    document: { hidden: false, querySelector: () => ({}) },
    clearTimeout() {},
    setTimeout(fn) {
      callback = fn;
      return 1;
    },
    pending: () => candidates,
    key: (m) => m.meeting_id + m.original,
    t: (key) => key,
    ask: (m) => {
      opened = m;
      context.active = m;
      context.seen.add(context.key(m));
    },
  };
  const start = source.indexOf('  function schedulePrompt()');
  const end = source.indexOf('  const key =', start);
  runInNewContext(source.slice(start, end), context);
  context.schedulePrompt();
  callback();
  assert.equal(opened, undefined, '启动恢复历史待处理项不会自动弹窗');
  context.promptedMeetings.add('current');
  context.schedulePrompt();
  callback();
  assert.equal(opened.original, 'RY');
  context.promptedMeetings.add('other');
  context.active = null;
  context.schedulePrompt();
  callback();
  assert.equal(opened.original, 'B');
  context.active = null;
  context.queuePaused = true;
  callback = null;
  context.schedulePrompt();
  assert.equal(callback, null);
  context.queuePaused = false;
  context.document.hidden = true;
  context.schedulePrompt();
  assert.equal(callback, null);
}

// 任务目标保留独立会议ID，完成状态清理后仍能从卡片返回会议。
{
  const source = await readFile('app.js', 'utf8');
  let target;
  const header = {
    after: (node) => {
      target = node;
    },
  };
  const card = {
    dataset: {},
    querySelector: (selector) => (selector === '.task-target' ? target : header),
  };
  const context = {
    refinementTitle: (id) => (id === 'one' ? '周会' : '复盘'),
    t: (key) => key,
    document: { createElement: () => ({ tagName: 'BUTTON', dataset: {} }) },
  };
  runInNewContext(
    source.slice(
      source.indexOf('function setTaskCardTarget('),
      source.indexOf('function setTaskCardTask('),
    ),
    context,
  );
  context.setTaskCardTarget(card, 'one');
  assert.equal(card.dataset.targetMeetingId, 'one');
  assert.equal(target.textContent, '周会');
  const button = target;
  context.setTaskCardTarget(card, 'two');
  assert.equal(target, button);
  assert.equal(target.textContent, '复盘');
  assert.equal(card.dataset.targetMeetingId, 'two');
}

// 后台术语浮窗不抢走其他按钮或富文本编辑器的键盘操作。
{
  const source = await readFile('glossary.js', 'utf8');
  let keydown;
  let submitted = 0;
  let prevented = 0;
  const context = {
    document: { addEventListener: (_name, callback) => (keydown = callback) },
    active: {},
    prompt: {
      matches: () => true,
      contains: () => false,
      querySelector: () => ({ dataset: {}, requestSubmit: () => submitted++ }),
    },
  };
  const start = source.indexOf("  document.addEventListener('keydown'");
  const end = source.indexOf("  prompt.addEventListener('click'", start);
  runInNewContext(source.slice(start, end), context);
  const enter = { key: 'Enter', preventDefault: () => prevented++ };
  for (const selector of [
    'button',
    'summary',
    '[role="button"]',
    '[contenteditable="plaintext-only"]',
  ]) {
    keydown({
      ...enter,
      target: { closest: (selectors) => selectors.includes(selector.split('=')[0]) },
    });
  }
  for (const modifier of ['defaultPrevented', 'altKey', 'ctrlKey', 'metaKey'])
    keydown({ ...enter, [modifier]: true, target: { closest: () => false } });
  assert.equal(submitted, 0);
  assert.equal(prevented, 0);
  keydown({ ...enter, target: { closest: () => false } });
  assert.equal(submitted, 1, '空白工作面仍支持回车确认术语');
}

// 未识别占位与恰好同名的人工身份分别进入桌面渲染。
{
  const source = text(meetingDetail);
  const context = {
    currentMeetingDetail: null,
    formatMeetingTime: () => '00:00',
    appActions: { isSegmentTranslationPending: () => false },
  };
  runInNewContext(
    source.slice(source.indexOf('function renderSegmentData('), source.indexOf('\n}\n') + 2),
    context,
  );
  const segment = {
    id: 'unknown',
    speaker: 'spk-1',
    speaker_name: 'Unknown speaker',
    start_ms: 0,
    end_ms: 1000,
  };
  assert.equal(context.renderSegmentData(segment, new Map()).speaker.unidentified, true);
  assert.equal(
    context.renderSegmentData(segment, new Map([['spk-1', 'Unknown speaker']])).speaker
      .unidentified,
    false,
  );
  assert.equal(
    context.renderSegmentData({ ...segment, speaker: 'live-person' }, new Map()).speaker
      .unidentified,
    false,
  );
}
