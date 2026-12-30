// 缓存语言在应用入口校验；共用的翻译运行时不能提前读取官网演示的 locale。
if (!Object.hasOwn(catalog, locale)) locale = 'zh';

const views = [...document.querySelectorAll('.view')];
const crumb = document.querySelector('#crumb');
const toast = document.querySelector('#toast');
const themeToggle = document.querySelector('#theme-toggle');
const librarySearchShortcut = document.querySelector('#library-search-shortcut');
librarySearchShortcut.querySelector('kbd').textContent =
  window.brevia?.platform === 'darwin' ? '⌘ K' : 'Ctrl K';
/** 显式搜索命令才移动焦点，切换页面仍沿用原有草稿保存与录音后台逻辑。 */
async function focusLibrarySearch() {
  if (
    activeModal ||
    onboardingPage ||
    desktopShortcutCapture ||
    document.querySelector('.workspace-dialog')
  )
    return;
  if (activeView === 'settings') await showView('home');
  setLibraryVisible(true);
  meetingSearch.focus({ preventScroll: true });
}
// 只撤销进入实时页时的自动收起。按钮和搜索发起的操作保留原有语义。
function setLibraryVisible(visible, automatic = false) {
  if (!visible) closeSearchPopup();
  const shell = document.querySelector('.app-shell');
  shell.classList.toggle('is-library-hidden', !visible);
  shell.classList.toggle('is-library-auto-collapsed', automatic);
  const toggle = document.querySelector('#library-toggle');
  toggle.setAttribute('aria-expanded', String(visible));
  toggle.setAttribute('aria-label', t(visible ? '收起侧边栏' : '展开侧边栏'));
}
document.querySelector('#library-toggle').addEventListener('click', () => {
  const expand = document.querySelector('.app-shell').classList.contains('is-library-hidden');
  setLibraryVisible(expand);
  BreviaMotion.shiftWorkspace(document.querySelector('.view.active'), expand);
});
function syncCurrentMeetingNavigation() {
  const id =
    activeView === 'live' && meetingActive
      ? breviaClient?.state.meeting?.id
      : activeView === 'detail' && currentMeetingDetail?.id;
  const rows = id
    ? `[data-meeting-id].is-current, [data-meeting-id="${CSS.escape(id)}"]`
    : '[data-meeting-id].is-current';
  meetingList.querySelectorAll(rows).forEach((row) => {
    const current = Boolean(id) && row.dataset.meetingId === id;
    row.classList.toggle('is-current', current);
    if (current) row.setAttribute('aria-current', 'page');
    else row.removeAttribute('aria-current');
  });
}
function syncSettingsNavigation() {
  const [current, label, icon] =
    activeModal === 'device-connection'
      ? ['[data-home-device]', '设备连接', 'phone']
      : activeModal === 'glossary'
        ? ['#open-glossary', '术语库', 'book']
        : ['.window-settings', '设置', 'settings'];
  for (const selector of ['[data-home-device]', '#open-glossary', '.window-settings']) {
    const button = document.querySelector(selector);
    if (activeView === 'settings' && current === selector)
      button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }
  if (activeView === 'settings') {
    crumb.title = crumb.textContent = t(label);
    crumb.previousElementSibling.innerHTML = interfaceIcon(icon);
  }
}
librarySearchShortcut.addEventListener('click', () => void focusLibrarySearch());
document.addEventListener('keydown', (event) => {
  if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 'k') return;
  if (event.shiftKey || event.altKey || event.repeat || event.isComposing) return;
  // 富文本编辑器的链接快捷键和快捷键录入仍由原控制器处理。
  if (event.target.closest?.('input, textarea, [contenteditable="true"]')) return;
  if (
    activeModal ||
    onboardingPage ||
    desktopShortcutCapture ||
    document.querySelector('.workspace-dialog')
  )
    return;
  event.preventDefault();
  void focusLibrarySearch();
});
const miniMeeting = document.querySelector('#mini-meeting');
const miniPlayback = document.querySelector('#mini-playback');
const miniPlaybackTitle = document.querySelector('#mini-playback-title');
const miniPlaybackTime = document.querySelector('#mini-playback-time');
const miniPlaybackDuration = document.querySelector('#mini-playback-duration');
const miniPlaybackSeek = document.querySelector('#mini-playback-seek');
const miniPlaybackToggle = document.querySelector('#mini-playback-toggle');
const miniPlaybackClose = document.querySelector('#mini-playback-close');
const miniTitle = document.querySelector('#mini-title');
const miniTimer = document.querySelector('#mini-timer');
const liveReturn = document.querySelector('#return-live');
const liveReturnTime = liveReturn.querySelector('time');
const refinementCard = document.querySelector('#refinement-progress');
const refinementPercent = document.querySelector('#refinement-percent');
const refinementBar = document.querySelector('#refinement-bar');
const taskCards = document.querySelector('#task-cards');
const stackableTaskCardSelector = ':is(.processing-card, .mini-meeting):not([hidden])';
function syncTaskCardStack(active) {
  const cards = [...taskCards.children].filter((card) => card.matches(stackableTaskCardSelector));
  const toggle = document.querySelector('[data-toggle-task-stack]');
  toggle.hidden = !cards.length;
  toggle.setAttribute('aria-expanded', String(!taskCards.classList.contains('is-collapsed')));
  toggle.querySelector('[data-task-count]').textContent = `${t('任务')} · ${cards.length}`;
  active ||= cards.find((card) => !card.classList.contains('is-task-card-back')) || cards[0];
  renderTaskSummary(cards, active);
  cards.forEach((card, index) => {
    const percent = card.querySelector('.task-mini-percent');
    if (percent) {
      const value = `${Math.round((Number(card.dataset.completed || 0) / Math.max(1, Number(card.dataset.total || 100))) * 100)}%`;
      if (percent.textContent !== value) percent.textContent = value;
    }
    const pause = card.querySelector('[data-pause-task]');
    const actions = card.querySelector('.task-card-actions');
    if (pause && actions && pause.parentElement !== actions) actions.prepend(pause);
    const isBack = card !== active;
    card.classList.add('task-card-stack-item');
    card.style.zIndex = index + 1;
    card.classList.toggle('is-task-card-back', isBack);
    const bar = card.querySelector('.processing-bar');
    if (bar && bar.getAttribute('role') !== 'slider') {
      bar.setAttribute('role', 'progressbar');
      bar.setAttribute(
        'aria-label',
        card.querySelector('.task-card-heading p')?.textContent || t('任务'),
      );
      bar.setAttribute('aria-valuemin', '0');
      bar.setAttribute('aria-valuemax', '100');
      bar.setAttribute(
        'aria-valuenow',
        String(
          Math.round(
            Math.min(
              1,
              Math.max(
                0,
                Number(card.dataset.completed || 0) /
                  Math.max(1, Number(card.dataset.total || 100)),
              ),
            ) * 100,
          ),
        ),
      );
      bar.removeAttribute('aria-hidden');
    }
    if (isBack) {
      card.tabIndex = 0;
      card.setAttribute('role', 'button');
      card.setAttribute(
        'aria-label',
        card
          .querySelector('.task-card-heading p, :scope > span, :scope > strong')
          ?.textContent.trim() || 'Task',
      );
    } else {
      card.removeAttribute('tabindex');
      card.removeAttribute('role');
      card.removeAttribute('aria-label');
    }
  });
}
function toggleTaskStack() {
  const collapsed = taskCards.classList.toggle('is-collapsed');
  syncTaskCardStack();
  if (!collapsed)
    taskCards
      .querySelector('.task-card-stack-item:not(.is-task-card-back)')
      ?.scrollIntoView({ block: 'nearest' });
}
document.querySelector('[data-toggle-task-stack]').addEventListener('click', toggleTaskStack);
function activateTaskCard(card) {
  if (!card?.matches(stackableTaskCardSelector) || card.classList.contains('task-card-leave'))
    return;
  taskCards.append(card);
  syncTaskCardStack(card);
  taskCards.scrollTop = taskCards.scrollHeight;
}
new MutationObserver(() => syncTaskCardStack()).observe(taskCards, {
  childList: true,
  attributes: true,
  attributeFilter: [
    'hidden',
    'data-completed',
    'data-total',
    'data-paused',
    'data-failed',
    'data-meeting-id',
    'data-complete',
  ],
  characterData: true,
  subtree: true,
});
/** 底部摘要始终反映真实任务与展开状态，详细操作仍由原有任务节点拥有。 */
function syncLibraryActivity(cards) {
  const active = new Map();
  for (const card of cards) {
    const { meetingId, total, completed, complete } = card.dataset;
    if (meetingId && Number(total) > 0 && complete !== 'true') {
      const ratio = Math.max(
        0,
        Math.min(100, Math.round((100 * Number(completed || 0)) / Number(total))),
      );
      active.set(meetingId, { kind: 'progress', value: ratio });
    }
  }
  const meeting = meetingActive && breviaClient?.state.meeting;
  const hidden = !meeting?.id || activeView === 'live';
  if (liveReturn.hidden !== hidden) liveReturn.hidden = hidden;
  if (meeting?.id) {
    const paused = meetingPaused();
    const value = miniTimer.textContent.replace(/^00:/, '');
    active.set(meeting.id, { kind: paused ? 'pause' : 'waveform', value });
    if (!hidden) {
      const label = [t('返回会议'), meeting.title, t(paused ? '已暂停' : '正在录制')]
        .filter(Boolean)
        .join(' · ');
      if (liveReturn.getAttribute('aria-label') !== label) {
        liveReturn.setAttribute('aria-label', label);
        liveReturn.classList.toggle('is-paused', paused);
      }
      if (liveReturnTime.textContent !== value) liveReturnTime.textContent = value;
    }
  }
  for (const slot of meetingList.querySelectorAll('.library-activity')) {
    const row = slot.closest('[data-meeting-id]');
    const state = active.get(row.dataset.meetingId);
    if (!state) {
      if (slot.dataset.kind) {
        slot.replaceChildren();
        delete slot.dataset.kind;
        row.setAttribute('aria-label', slot.dataset.originalLabel);
        delete slot.dataset.originalLabel;
      }
      continue;
    }
    const { kind, value } = state;
    if (slot.dataset.kind !== kind) {
      slot.dataset.originalLabel ??= row.getAttribute('aria-label');
      slot.dataset.kind = kind;
      slot.innerHTML =
        kind === 'progress'
          ? '<i class="bv-radial-progress" aria-hidden="true"></i><number-flow></number-flow>'
          : '<time></time>';
    }
    if (kind === 'progress') {
      const flow = slot.lastElementChild;
      if (flow.value === value) continue;
      slot.firstElementChild.style.setProperty('--bv-value', value);
      flow.numberSuffix = '%';
      flow.update(value);
    } else if (slot.lastElementChild.textContent !== value)
      slot.lastElementChild.textContent = value;
    const description =
      kind === 'progress' ? value + '%' : t(kind === 'pause' ? '已暂停' : '正在录制') + ' ' + value;
    row.setAttribute('aria-label', row.querySelector('h2').textContent + ' · ' + description);
  }
}
function renderTaskSummary(cards, active) {
  syncLibraryActivity(cards);
  const summary = document.querySelector('[data-task-summary]');
  if (!summary) return;
  summary.hidden = !cards.length;
  summary.setAttribute('aria-expanded', String(!taskCards.classList.contains('is-collapsed')));
  const heading = active?.querySelector('.task-card-heading p')?.textContent || t('任务');
  const failed = cards.filter(
    (card) => card.dataset.failed === 'true' || card.querySelector('.download-error-detail'),
  ).length;
  let status = t('处理中');
  if (active?.dataset.failed === 'true' || active?.querySelector('.download-error-detail'))
    status = t('任务失败');
  else if (active?.dataset.paused === 'true') status = t('已暂停');
  else if (active === miniMeeting) status = miniTimer.textContent;
  else if (Number(active?.dataset.total) > 0)
    status =
      Math.round(
        Math.min(
          1,
          Math.max(0, Number(active.dataset.completed || 0) / Number(active.dataset.total)),
        ) * 100,
      ) + '%';
  summary.querySelector('[data-task-summary-label]').textContent = t('任务');
  const count = summary.querySelector('[data-task-summary-count]');
  const value = summary.querySelector('[data-task-summary-status]');
  count.textContent = cards.length;
  value.textContent = active === miniMeeting ? status.replace(/^00:/, '') : status;
  summary.classList.toggle('is-recording', active === miniMeeting);
  summary.classList.toggle('has-errors', failed > 0);
  const label = `${t('任务')} ${cards.length} · ${heading} · ${status}${failed ? ` · ${t('任务失败')} ${failed}` : ''}`;
  summary.title = label;
  summary.setAttribute('aria-label', label);
}
document.querySelector('[data-task-summary]').addEventListener('click', toggleTaskStack);
document.addEventListener('pointerdown', (event) => {
  if (
    !document.querySelector('[data-task-summary]').hidden &&
    !taskCards.classList.contains('is-collapsed') &&
    !event.target.closest('#task-cards, [data-task-summary], [data-toggle-task-stack]')
  )
    toggleTaskStack();
});
document.addEventListener('keydown', (event) => {
  if (
    event.key !== 'Escape' ||
    event.defaultPrevented ||
    document.querySelector('[data-task-summary]').hidden ||
    taskCards.classList.contains('is-collapsed') ||
    (activeModal && !settingsModal.classList.contains('settings-page')) ||
    (onboardingPage && onboardingPage.dataset.aiSettings !== 'true') ||
    document.querySelector('dialog[open], .workspace-dialog')
  )
    return;
  event.preventDefault();
  event.stopImmediatePropagation();
  toggleTaskStack();
  document.querySelector('[data-task-summary]').focus({ preventScroll: true });
});
function taskCardControls() {
  return `<span class="task-card-actions"><button class="task-card-close" data-minimize-task-card type="button" aria-label="${t('最小化')}">${interfaceIcon('minimize')}</button><button class="task-card-close" data-dismiss-task-card type="button" aria-label="${t('关闭')}">${interfaceIcon('close')}</button></span>`;
}
function taskPauseControl() {
  return `<button class="task-card-close task-card-pause" data-pause-task type="button" aria-label="${t('暂停')}" title="${t('暂停')}" disabled>${interfaceIcon('pause')}<span>${escapeHtml(t('暂停'))}</span></button>`;
}
function setTaskCardTarget(card, meetingId) {
  if (!meetingId) return;
  card.dataset.targetMeetingId = meetingId;
  let target = card.querySelector('.task-target');
  if (target?.tagName !== 'BUTTON') {
    target?.remove();
    target = document.createElement('button');
    target.type = 'button';
    target.className = 'task-target';
    target.dataset.openTaskMeeting = '';
    card.querySelector('.task-card-heading').after(target);
  }
  target.textContent = refinementTitle(meetingId) || t('会议');
  target.title = target.textContent;
}
function setTaskCardTask(card, task, meetingId) {
  setTaskCardTarget(card, meetingId);
  card.dataset.task = task;
  card.dataset.meetingId = meetingId;
  card.dataset.paused = 'false';
  const button = card.querySelector('[data-pause-task]');
  button.disabled = false;
  button.innerHTML = interfaceIcon('pause') + '<span>' + escapeHtml(t('暂停')) + '</span>';
  button.setAttribute('aria-label', t('暂停'));
  button.title = t('暂停');
}
function setTaskCardPaused(card, paused) {
  if (!card) return;
  card.dataset.paused = String(paused);
  const button = card.querySelector('[data-pause-task]');
  button.innerHTML =
    interfaceIcon(paused ? 'play' : 'pause') +
    '<span>' +
    escapeHtml(t(paused ? '继续' : '暂停')) +
    '</span>';
  button.setAttribute('aria-label', paused ? t('继续') : t('暂停'));
  button.title = t(paused ? '继续' : '暂停');
  card.querySelector('.task-paused-status')?.remove();
  if (paused) {
    const status = document.createElement('span');
    status.className = 'task-paused-status';
    status.setAttribute('role', 'status');
    status.textContent = t('已暂停');
    card.querySelector('.task-card-progress').before(status);
  }
}
function finishTaskCard(card) {
  delete card.dataset.task;
  delete card.dataset.meetingId;
  delete card.dataset.paused;
  card.querySelector('.task-paused-status')?.remove();
  const button = card.querySelector('[data-pause-task]');
  button.disabled = true;
}
function toggleTaskCardMinimized(card, button) {
  card.classList.add('task-card-resizing');
  card.classList.toggle('is-minimized');
  const minimized = card.classList.contains('is-minimized');
  let percent = card.querySelector('.task-mini-percent');
  if (!percent) {
    percent = document.createElement('span');
    percent.className = 'task-mini-percent';
    card
      .querySelector('.task-card-heading')
      .insertBefore(percent, card.querySelector('.task-card-actions'));
  }
  percent.textContent = `${Math.round((Number(card.dataset.completed || 0) / Math.max(1, Number(card.dataset.total || 100))) * 100)}%`;
  button.innerHTML = interfaceIcon(minimized ? 'plus' : 'minimize');
  button.setAttribute('aria-label', t(minimized ? '还原' : '最小化'));
  window.setTimeout(() => card.classList.remove('task-card-resizing'), 180);
}
function enterTaskCard(card) {
  card.classList.remove('task-card-leave');
  activateTaskCard(card);
  card.classList.add('task-card-enter');
  window.setTimeout(() => card.classList.remove('task-card-enter'), BreviaMotion.duration('task'));
}
function dismissTaskCard(card, done = () => card.remove()) {
  if (!card || card.classList.contains('task-card-leave')) return;
  card.classList.remove('task-card-enter');
  card.classList.add('task-card-leave');
  window.setTimeout(() => {
    if (card.classList.contains('task-card-leave')) done();
  }, BreviaMotion.duration('taskExit'));
}
function revealTaskCard(card) {
  const wasHidden = card.hidden;
  const wasLeaving = card.classList.contains('task-card-leave');
  card.hidden = false;
  if (wasHidden || wasLeaving) {
    taskCards.append(card);
    enterTaskCard(card);
  }
}
const {
  onboardingStorageCopy,
  storageCleanupCopy,
  exportHubCopy,
  appCopy: {
    themeLabels,
    updateLabels,
    modalCopy,
    modelLabels,
    summaryModelCopy,
    speakerProfileCopy,
    voiceFeaturesCopy,
    aiAssistCopy,
    whatsNewCopy,
  },
} = window.BreviaLocaleData;
const whatsNewLog = window.BreviaChangelog;
if (new URLSearchParams(location.search).has('resetOnboarding'))
  localStorage.removeItem('brevia-onboarding-complete');
let theme =
  localStorage.getItem('brevia-theme') ||
  (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
const appOpenedAt = Date.now();
window.addEventListener('pagehide', () => {
  void window.brevia?.metrics.record({ app_duration_ms: Date.now() - appOpenedAt });
});
const liveSegments = new Map();
// 正在攒的段落（transcript.draft）渲染出的临时行，按音轨保存：后端每轨最多只有一段在攒，
// 因此它是一条会被就地替换的行，正式段落提交后由空文本的 draft 事件撤下。
const draftSegments = new Map();
const clearDraftSegments = () => {
  draftSegments.forEach((element) => element.remove());
  draftSegments.clear();
};
// 实时字幕段落元数据（text/start_ms/speaker），供「加入笔记」等本地规则辅助读取。
let segmentSpeakerDraft;
const liveSegmentData = new Map();
const maxLiveSegments = 500;
let followLiveTranscript = true;
// 镜像当前会议的实时配置，使实时面板控件能够反映（并驱动）热切换。
let liveConfig = { language: 'auto', target_language: null, refined_model_id: null };
// —— 设备能力（弱机检测）——
let deviceReport = null;
/** 本机是否属于弱机（CPU 推理且核心少），前端据此建议更小模型或在线 API。@returns {boolean} */
function deviceIsWeak() {
  return Boolean(deviceReport?.weak);
}
// 此会议打开了哪些捕获轨道；此处不存在的轨道无法实时切换。
let translationAllowed = false;
let latestLiveSegmentId = null;
// 详情页状态：当前字幕视图（精修/原始）、激活 tab、编辑前笔记（取消时恢复）。
let detailNotesBeforeEdit = '';
const translatedNodes = [];
let floatingCaptionMode = null;
let floatingCaptionLocale = locale;
/** 解析当前语言环境的显示标签。@param {string} key 中文源标签。@returns {string} 本地化后的标签或原始键。*/
/** 解析当前语言环境的临时消息。@param {string} key 消息标识符。@returns {string} 本地化后的消息。*/
const message = (key) => catalog[locale].messages[key];
/** 当前机器的推荐设置 tag 标记。@param {boolean} show 是否显示。@returns {string} */
const recommendTag = (show) =>
  show ? `<span class="flow-select-badge">${escapeHtml(t('当前机器的推荐设置'))}</span>` : '';
const selectedMeetingKeys = new Set();
let meetingSelectionMode = false;
let meetingRenameDraft = null;
renderStaticViews();
document.querySelectorAll('[data-interface-icon]').forEach((mount) => {
  mount.innerHTML = interfaceIcon(mount.dataset.interfaceIcon);
});
const speakerProfileCard = document.createElement('section');
speakerProfileCard.className = 'preferences-destination';
speakerProfileCard.id = 'speaker-profiles-entry';
speakerProfileCard.innerHTML = `<div class="preference-copy"><h2></h2><p></p></div><button class="preferences-open" type="button">${interfaceIcon('chevron-right')}</button>`;
document.querySelector('#mobile-connection').before(speakerProfileCard);
const updateCard = document.createElement('section');
updateCard.className = 'preferences-destination preferences-update';
updateCard.id = 'app-update-entry';
updateCard.innerHTML = `<div class="preference-copy"><h2 id="settings-update-label"></h2><p></p></div><button class="preferences-open" data-open-whats-new type="button" aria-labelledby="settings-update-label">${interfaceIcon('chevron-right')}</button><span class="update-actions"><button class="update-notes" data-open-whats-new type="button"></button><button class="update-button" type="button"></button></span>`;
document.querySelector('#settings-view .preferences-destinations').append(updateCard);
const updateTitle = updateCard.querySelector('h2');
const updateDescription = updateCard.querySelector('p');
const updateButton = updateCard.querySelector('button.update-button');
const updateNotesButton = updateCard.querySelector('.update-notes');
const updateNotice = document.createElement('aside');
updateNotice.className = 'release-notice';
updateNotice.hidden = true;
updateNotice.innerHTML = `<header><strong></strong><button type="button" data-dismiss-update>${interfaceIcon('close')}</button></header><p></p><a data-release-link target="_blank" rel="noopener noreferrer"></a><progress max="100" hidden></progress><button type="button" class="release-install" data-install-app-update></button>`;
document.body.append(updateNotice);
let updateAvailable = false;
let updateVersion = '';
let updateBusy = '';
let updateDownloadProgress = null;
let updateStatus = '';
let updateRetryDelay = 3600000;
let updateCheckTimer;
let nextUpdateCheckAt = 0;
let updateReminderTimer;
const UPDATE_DAY = 86400000;
const updateDelays = [0, 1, 3, 7, 14, 30];
let updatePolicy = {};
try {
  const saved = JSON.parse(localStorage.getItem('brevia-update-policy'));
  if (saved && typeof saved === 'object') updatePolicy = saved;
} catch {
  // 存储不可用时仍允许本次会话检查、下载和关闭提醒。
}
if (!updateDelays.includes(updatePolicy.delayDays)) updatePolicy.delayDays = 0;
function persistUpdatePolicy() {
  try {
    localStorage.setItem('brevia-update-policy', JSON.stringify(updatePolicy));
  } catch {
    // 本次会话仍使用内存中的提醒偏好。
  }
}
let installedAppVersion = '—';
let speakerProfiles = [];
const modelSize = (modelId) => modelCatalog.find((model) => model.id === modelId)?.size_bytes || 0;
// 识别模型文案（8 语种）由 asr-copy.js 提供。必须在文件靠前的位置声明：
// renderPrepareSelects 在启动初始化时就会被调用，而它要读 asrCopy。
const asrCopy = window.BreviaAsrCopy || {};
// 模型选择的纯逻辑（model-selection.js）：排序、语言支持、默认模型、库分组全部在那里，
// 这里只做「把全局状态传进去」的薄包装，使同一份规则既能被 app 使用，也能被测试用合成
// 清单直接跑边界。
const modelSelection = window.BreviaModelSelection || {};
const modelLibraryMetaCopy = window.BreviaLocaleData.appCopy.modelLibraryMetaCopy;
// 内置纪要模型介绍：团队背景、会议用途与本地运行要求。
// 按模型 id 与语言环境索引，与模型库共用。
const builtinModelIntro = window.BreviaLocaleData.appCopy.builtinModelIntro;
/** 渲染一个评级维度的 3 级质量/速度刻度。@param {string} label 本地化的维度标签。@param {number} level 等级 1-3。@param {string} tierWord 本地化的等级名称。@returns {string} */
function ratingScale(label, level, tierWord) {
  return `<span class="model-library-rating"><small>${escapeHtml(label)}</small><b>${escapeHtml(tierWord)}</b><span class="rating-scale" aria-hidden="true" style="--rating-level:${level}"><i></i></span></span>`;
}
/** 渲染模型库卡片的质量/速度刻度。档位直接取清单的 speed / quality（1..3）。
 *
 * 这里曾经另有一张 ``modelRatings`` 表按 id 硬编码同样的档位，且与清单不一致
 * （例如 qwen3-asr 的 speed 在两边分别是 3 和 2）。同一张模型卡在模型库（读清单）与
 * 功能设置（读那张表）里因此可能显示不同的档位。清单已经是唯一事实来源。
 * @param {object|undefined} model 模型清单项。@returns {string} 评级刻度标记。
 */
function renderModelLibraryRatings(model) {
  if (!model || (!model.quality && !model.speed)) return '';
  const copy = modelLibraryMetaCopy[locale] || modelLibraryMetaCopy.en;
  const level = (value) => Math.max(1, Math.min(3, Number(value) || 1));
  const quality = level(model.quality);
  const speed = level(model.speed);
  return `<div class="model-library-ratings">${ratingScale(copy.quality, quality, copy.qualityTiers[quality - 1])}${ratingScale(copy.speed, speed, copy.speedTiers[speed - 1])}</div>`;
}
// 模型说明只陈述事实：谁发布、什么时候、覆盖哪些语言、体积与速度特点。不做
// 「适合作为…」「日常选择」这类推荐性判断——模型选择由用户在模型库和会议设置里
// 自己做，界面文字只负责把差异讲清楚。
const modelLibraryBackground = window.BreviaLocaleData.appCopy.modelLibraryBackground;
function modelLibraryDescription(model, fallback) {
  return (
    builtinModelIntro[model?.id]?.[locale] ||
    builtinModelIntro[model?.id]?.en ||
    modelLibraryBackground[locale]?.[model?.id] ||
    modelLibraryBackground.en[model?.id] ||
    fallback
  );
}
let expandedSpeakerProfileId = null;
let editingSpeakerProfileId = null;
const speakerSamples = new Map();
const speakerSampleAudio = new Audio();
let speakerSamplePlayback;
function stopSpeakerSamplePlayback() {
  if (!speakerSamplePlayback) return;
  speakerSamplePlayback.button.innerHTML = interfaceIcon('play');
  speakerSamplePlayback = undefined;
  speakerSampleAudio.pause();
  speakerSampleAudio.removeAttribute('src');
  speakerSampleAudio.load();
}
speakerSampleAudio.addEventListener('ended', stopSpeakerSamplePlayback);
function renderSpeakerProfileCard() {
  const copy = speakerProfileCopy[locale] || speakerProfileCopy.en;
  speakerProfileCard.querySelector('h2').textContent = t('声纹管理');
  speakerProfileCard.querySelector('p').textContent = copy.intro;
  speakerProfileCard.querySelector('button').setAttribute('aria-label', copy.title);
}
/** 根据当前语言环境和可用性状态渲染浮动更新通知。@returns {void} */
function updateCopy() {
  return (
    updateLabels[locale] || { ...updateLabels.en, title: t('软件更新'), action: t('检查更新') }
  );
}
function currentVersionLabel() {
  const labels = window.BreviaLocaleData.appCopy.currentVersionLabels;
  return labels[locale] || labels.en;
}
function availableUpdateLabel() {
  return updateVersion
    ? updateCopy().available.replace('0.2.0', updateVersion)
    : updateCopy().available;
}
function availableUpdateActionLabel() {
  return updateVersion ? updateCopy().update.replace('0.2.0', updateVersion) : updateCopy().update;
}
function updateReleaseLink(link) {
  link.textContent = (whatsNewCopy[locale] || whatsNewCopy.en).title;
  link.href = `https://github.com/zerolovesea/Brevia/releases/tag/v${encodeURIComponent(updateVersion)}`;
}
function renderUpdateNotice() {
  clearTimeout(updateReminderTimer);
  const waiting = (updatePolicy.releasedAt || 0) + updatePolicy.delayDays * UPDATE_DAY - Date.now();
  updateNotice.hidden =
    !updateAvailable || updatePolicy.dismissedVersion === updateVersion || waiting > 0;
  if (updateNotice.hidden) {
    if (updateAvailable && updatePolicy.dismissedVersion !== updateVersion && waiting > 0)
      updateReminderTimer = setTimeout(renderUpdateNotice, Math.min(waiting, UPDATE_DAY));
    return;
  }
  const copy = updateCopy();
  updateNotice.querySelector('strong').textContent = copy.title;
  updateNotice.querySelector('[data-dismiss-update]').ariaLabel = t('关闭');
  updateNotice.querySelector('p').textContent = availableUpdateLabel();
  updateReleaseLink(updateNotice.querySelector('[data-release-link]'));
  const progress = updateNotice.querySelector('progress');
  progress.hidden = !updateDownloadProgress;
  progress.value = updateDownloadProgress?.percent || 0;
  progress.setAttribute('aria-label', copy.downloading);
  const install = updateNotice.querySelector('[data-install-app-update]');
  install.title = copy.restart;
  install.textContent = updateDownloadProgress
    ? `${copy.downloading} ${Math.round(progress.value)}%`
    : updateBusy === 'install'
      ? copy.updating
      : availableUpdateActionLabel();
  install.disabled = Boolean(updateBusy);
}
function renderUpdateButton() {
  const copy = updateCopy();
  updateTitle.textContent = t('关于与更新');
  updateNotesButton.textContent = (whatsNewCopy[locale] || whatsNewCopy.en).view;
  const detail = updateDownloadProgress
    ? `${copy.downloading} ${Math.round(updateDownloadProgress.percent)}% · ${formatBytes(updateDownloadProgress.transferred)} / ${formatBytes(updateDownloadProgress.total)}`
    : updateBusy === 'install'
      ? copy.updating
      : updateStatus === 'unsupported'
        ? copy.unsupported
        : updateAvailable
          ? availableUpdateLabel()
          : updateStatus === 'current'
            ? copy.current
            : '';
  updateDescription.textContent = detail || `${currentVersionLabel()} ${installedAppVersion}`;
  updateButton.textContent = updateBusy === 'check' ? copy.checking : copy.action;
  updateButton.disabled = Boolean(updateBusy);
  const section = settingsModal.querySelector('.release-settings');
  if (!section) return;
  const check = section.querySelector('[data-check-app-update]');
  check.querySelector('span').textContent = updateButton.textContent;
  check.disabled = updateButton.disabled;
  check.setAttribute('aria-busy', String(updateBusy === 'check'));
  const install = section.querySelector('[data-install-app-update]');
  install.title = copy.restart;
  install.hidden = !updateAvailable;
  install.disabled = Boolean(updateBusy);
  install.setAttribute('aria-busy', String(updateBusy === 'install'));
  install.querySelector('span').textContent =
    updateBusy === 'install' ? copy.updating : availableUpdateActionLabel();
  const status = section.querySelector('[role="status"]');
  status.textContent = detail;
  status.hidden = !detail;
  const progress = section.querySelector('progress');
  progress.hidden = !updateDownloadProgress;
  progress.value = updateDownloadProgress?.percent || 0;
  const link = section.querySelector('[data-release-link]');
  link.hidden = !updateAvailable;
  if (updateAvailable) updateReleaseLink(link);
  else if (updateStatus === 'unsupported') {
    link.hidden = false;
    link.textContent = (whatsNewCopy[locale] || whatsNewCopy.en).title;
    link.href = 'https://github.com/zerolovesea/Brevia/releases/latest';
  }
}
function summaryProviderLabel(provider) {
  const copy = summaryModelCopy[locale] || summaryModelCopy.en;
  return (
    copy.providers?.[provider] ||
    summaryProviderPresets[provider]?.label ||
    summaryModelCopy.en.providers?.[provider] ||
    provider
  );
}
// 只有一套生效配置，但每个供应商的模型/地址/密钥引用分别留存，来回切换不会丢失已填内容。
let summaryConfig = { version: 2, enabled: true, provider: 'built-in', providers: {} };
// 配置写入版本号：loadSummaryConfig 读取期间若发生保存，旧值作废（防覆盖竞态）。
let summaryConfigRevision = 0;
let summaryConfigDraft = null;
// 首次沿用现有连接，保存润色模型后独立读取。两种入口只共用表单草稿。
let polishConfig = null;
let polishConfigReady;
let summaryFeedback = null;
// 内置供应商在表单里待选的模型。重新渲染（下载/删除/选择）时存活，切换供应商时重置。
let selectedBuiltinModel = '';
let selectedAiAssistBuiltinModel = '';
// 首启浮窗共用供应商表单；标志控制功能开关显示与本地模型下载，关闭时复位。
let onboardingOnlineProvider = false;
let onboardingBuiltinProvider = false;
function providerEntry(config, provider = config.provider) {
  return config.providers[provider] || {};
}
/** 内置供应商可用的已安装模型；未显式选择时回退到第一个已安装的 llama-chat 模型。@returns {string} */
function builtinFallbackModel(config) {
  if (config.provider !== 'built-in' || config.providers?.['built-in']?.model) return '';
  const installed = modelCatalog.filter(
    (model) => model.kind === 'llama-chat' && modelPaths.has(model.id),
  );
  return installed[0]?.id || '';
}
/** 组装一次 LLM 请求所需的连接信息；配置不完整时返回 null。@returns {object|null} */
function requestConfig(config) {
  return configuredProviderConnection(config, builtinFallbackModel(config));
}
function summaryRequestConfig({ automatic = false } = {}) {
  if (automatic && !summaryConfig.enabled) return null;
  return configuredSummaryProvider(summaryConfig, builtinFallbackModel(summaryConfig));
}
function speakerProfileName(profile) {
  return profile.name;
}
/** 返回保存在应用数据目录中的非机密纪要配置。*/
function currentSummaryConfig(config = summaryConfig) {
  return {
    version: 2,
    enabled: config.enabled,
    language: config.language,
    provider: config.provider,
    ...(config.profiles ? { profiles: config.profiles } : {}),
    providers: config.providers,
  };
}
/** 在浏览器存储之外保存纪要模型设置；密钥由本地业务端管理。*/
async function persistSummaryConfig(apiKey, config) {
  await window.brevia?.summary.config.save({
    ...currentSummaryConfig(config),
    ...(apiKey ? { apiKey } : {}),
  });
}
/** 应用已读取的配置；只认 version 2，其余一律回落到默认的内置供应商。*/
function applySummaryConfig(config) {
  summaryConfig = {
    version: 2,
    enabled: config?.enabled !== false,
    language: config?.language,
    provider: summaryProviderIds.includes(config?.provider) ? config.provider : 'built-in',
    ...(config?.profiles ? { profiles: config.profiles } : {}),
    providers: config?.providers && typeof config.providers === 'object' ? config.providers : {},
  };
  selectedBuiltinModel = '';
}
async function loadSummaryConfig() {
  // 读取期间用户可能已经保存了新配置；快照版本号，旧值晚到就直接丢弃，
  // 避免启动时的一次慢读取把刚保存的配置覆盖回旧值。
  const revision = summaryConfigRevision;
  const stored = await window.brevia?.summary.config.get();
  if (revision !== summaryConfigRevision) return;
  if (stored) applySummaryConfig(stored);
  // 1.0.8 之前的版本把整个配置（含 apiKey 明文）存在 localStorage 里，清掉。
  localStorage.removeItem('brevia-summary-config');
}
// —— AI 辅助笔记配置（开关、主动性与独立模型连接）。 ——
let aiAssistConfig = {
  version: 2,
  enabled: false,
  proactivity: 'assist',
  provider: 'built-in',
  providers: {},
};
let aiAssistConfigRevision = 0;
let aiAssistConfigDraft = null;
const modelConfigSecrets = new WeakMap();
const lastOnlineProvider = new WeakMap();
const pendingModelSaves = new Set();
let aiAssistTemporarilyDisabled = false;
/** 返回当前 AI 辅助配置的可持久化形态。@returns {object} */
function currentAiAssistConfig(config = aiAssistConfig) {
  return {
    version: 2,
    enabled: config.enabled,
    proactivity: config.proactivity,
    provider: config.provider,
    ...(config.profiles ? { profiles: config.profiles } : {}),
    providers: config.providers,
  };
}
async function persistAiAssistConfig(apiKey, config) {
  await window.brevia?.aiAssist.config.save({
    ...currentAiAssistConfig(config),
    ...(apiKey ? { apiKey } : {}),
  });
}
function applyAiAssistConfig(config) {
  aiAssistConfig = {
    version: 2,
    enabled: Boolean(config?.enabled),
    proactivity: ['quiet', 'assist', 'auto'].includes(config?.proactivity)
      ? config.proactivity
      : 'assist',
    provider: summaryProviderIds.includes(config?.provider) ? config.provider : 'built-in',
    ...(config?.profiles ? { profiles: config.profiles } : {}),
    providers: config?.providers && typeof config.providers === 'object' ? config.providers : {},
  };
  selectedAiAssistBuiltinModel = '';
}
async function loadAiAssistConfig() {
  const revision = aiAssistConfigRevision;
  const stored = await window.brevia?.aiAssist.config.get();
  if (revision !== aiAssistConfigRevision) return;
  if (stored) applyAiAssistConfig(stored);
  renderAiAssistToggle();
}
/** AI 辅助是否开启（仅当用户显式启用时才返回真）。@returns {boolean} */
function aiAssistEnabled() {
  return aiAssistConfig.enabled && !aiAssistTemporarilyDisabled;
}
const settingsModal = document.createElement('div');
settingsModal.className = 'modal-backdrop';
settingsModal.hidden = true;
settingsModal.innerHTML = settingsModalMarkup();
document.body.append(settingsModal);
const settingsFolders = document.createElement('div');
settingsFolders.className = 'settings-folder-paths';
settingsFolders.hidden = true;
document.body.append(settingsFolders);
/** 设置页与独立浮窗共用配置表单。 */
function configureSettingsPage(kind) {
  const page =
    activeView === 'settings' &&
    !onboardingPage &&
    [
      'models',
      'storage',
      'summary-model',
      'ai-assist',
      'advanced-settings',
      'speaker-profiles',
      'glossary',
      'device-connection',
      'prompts',
      'agent-settings',
      'whats-new',
    ].includes(kind);
  const editorOnly = !page && ['summary-model', 'ai-assist'].includes(kind);
  settingsModal.classList.toggle('model-editor-host', editorOnly);
  settingsModal.classList.toggle('settings-page', page);
  settingsModal.classList.toggle('confirmation-modal', kind === 'confirmation');
  settingsModal.classList.remove('library-confirmation');
  settingsModal.classList.toggle('summary-model-modal', kind === 'summary-model');
  settingsModal.classList.toggle('ai-assist-modal', kind === 'ai-assist');
  settingsModal.classList.toggle(
    'batch-modal',
    kind === 'batch-export' || kind === 'batch-results',
  );
  if (kind !== 'confirmation')
    settingsModal.classList.remove('permanent-confirmation', 'storage-confirmation');
  settingsModal.classList.toggle('storage-settings', kind === 'storage');
  settingsModal.classList.toggle('about-settings', kind === 'whats-new');
  settingsModal.classList.toggle('upgrade-log', kind === 'upgrade-log');
  settingsModal.querySelector('.upgrade-log-actions')?.remove();
  if (kind !== 'whats-new' && kind !== 'upgrade-log') updateLogReturn = undefined;
  settingsModal.classList.toggle('export-modal', kind === 'export' || kind === 'share');
  settingsModal.classList.toggle('cloud-share-modal', kind === 'share');
  const panel = settingsModal.querySelector('.modal-panel');
  panel.classList.toggle('preferences-workspace', page);
  settingsModal.querySelector('.modal-head').classList.toggle('preferences-titlebar', page);
  settingsModal.querySelector('.modal-body').classList.toggle('preferences-scroll', page);
  if (kind === 'upgrade-log') {
    settingsModal.querySelector('.modal-title h2').id = 'upgrade-log-title';
    panel.setAttribute('aria-labelledby', 'upgrade-log-title');
  } else panel.removeAttribute('aria-labelledby');
  panel.setAttribute('role', editorOnly ? 'presentation' : page ? 'region' : 'dialog');
  panel.setAttribute(
    'aria-modal',
    String(!page && !editorOnly && !settingsModal.classList.contains('export-modal')),
  );
  const navigation = settingsModal.querySelector('.settings-navigation');
  const navigationKind = ['summary-model', 'ai-assist'].includes(kind) ? 'ai-features' : kind;
  if (
    !page ||
    navigation?.dataset.page !== navigationKind ||
    navigation?.dataset.locale !== locale
  ) {
    const scrollTop = navigation?.querySelector('.settings-nav-sections')?.scrollTop || 0;
    navigation?.remove();
    if (page) {
      settingsModal.insertAdjacentHTML('afterbegin', renderSettingsNavigation(kind));
      const next = settingsModal.querySelector('.settings-navigation');
      next.dataset.page = navigationKind;
      next.dataset.locale = locale;
      next.querySelector('.settings-nav-sections').scrollTop = scrollTop;
    }
  }
  const back = settingsModal.querySelector('.modal-close');
  back.innerHTML = interfaceIcon(page ? 'back' : 'close');
  back.classList.toggle('settings-back', page);
}
let activeModal;
let whatsNewReady = false;
let whatsNewShown = false;
let whatsNewRetryTimer;
let updateLogReturn;
// 维护事件提供真实字节数；未知时不展示示例容量或假配额。
let storageUsage;
let systemDiskUsage;
let modelsReturnTo = null;
// 从功能设置跳到模型库时，还未安装的内置 AI 模型 id；其中任意一个装好后跳回一次。
let modelsReturnToPending = null;
let advancedSettings;
let permissionStatus;
let permissionPollTimer;
const permissionRequests = new Set();
const advancedSettingCopy = window.BreviaLocaleData.appCopy.advancedSettingCopy;
function renderAdvancedSettings(settings, metadata = {}) {
  const copy = advancedSettingCopy[locale] || advancedSettingCopy.en;
  // 配置里只有 vad 是分语言的两层结构（default / zh）：子分组各有一个小标题，
  // 字段名用完整路径，保存时按路径写回，避免把子对象整体当成一个输入框。
  const rows = (path, values) =>
    Object.entries(values)
      .map(([key, value]) => {
        const fieldPath = `${path}.${key}`;
        if (metadata.inactive_fields?.includes(key)) return '';
        if (value && typeof value === 'object') {
          return `<h4 class="advanced-settings-subgroup">${escapeHtml(copy.subgroups?.[key] || key)}</h4>${rows(fieldPath, value)}`;
        }
        const capMinimum = key === 'max_speech_seconds' ? metadata.speech_cap_minimum : null;
        const limits = metadata.field_constraints?.[fieldPath] || {};
        const mlxQuiet = metadata.vad_runtime === 'mlx-audio' && key === 'quiet_speech_recovery';
        const label = mlxQuiet ? copy.mlxQuietLabel : copy.fields[key] || key;
        const hint = mlxQuiet
          ? copy.mlxQuietHint
          : fieldPath === 'vad.default.min_silence_duration'
            ? copy.defaultSilenceHint
            : copy.hints[key];
        const bounds = capMinimum
          ? `0 / ≥ ${capMinimum} s`
          : limits.min === limits.max && limits.min !== undefined
            ? ''
            : [
                limits.min !== undefined ? `${limits.exclusive_min ? '>' : '≥'} ${limits.min}` : '',
                limits.max !== undefined ? `≤ ${limits.max}` : '',
                limits.step === 1 ? copy.integer : '',
              ]
                .filter(Boolean)
                .join(' · ');
        const range = [hint, bounds].filter(Boolean).join(' · ');
        const attributes = ['min', 'max', 'step']
          .filter((attribute) => limits[attribute] !== undefined)
          .map((attribute) => `${attribute}="${escapeHtml(String(limits[attribute]))}"`)
          .join(' ');
        return `<label class="preference-row preference-field" title="${escapeHtml(range)}"><span class="preference-copy"><b>${escapeHtml(label)}</b><small>${escapeHtml(range)}</small></span><span class="preference-control"><input name="${escapeHtml(fieldPath)}" type="${typeof value === 'number' ? 'number' : 'text'}" ${attributes}${limits.read_only ? ' readonly' : ' required'} value="${escapeHtml(String(value))}" /></span></label>`;
      })
      .join('');
  return Object.entries(settings)
    .map(
      ([section, values]) =>
        `<details class="preferences-disclosure advanced-settings-section"><summary class="preferences-advanced-heading">${interfaceIcon({ audio: 'microphone', asr: 'waveform', vad: 'waveform', live: 'waveform', diarization: 'person', refinement: 'document', summary: 'ai', translation: 'translate' }[section] || 'advanced')}<h3>${escapeHtml(copy.sections[section] || section)}</h3>${interfaceIcon('chevron-down')}</summary><div class="preferences-disclosure-fields advanced-fields">${rows(section, values)}</div></details>`,
    )
    .join('');
}
function validateAdvancedSettings(form) {
  const inputs = [...form.querySelectorAll('input[type="number"]')];
  const copy = advancedSettingCopy[locale] || advancedSettingCopy.en;
  const windowSeconds = advancedSettings.speech_window_seconds;
  const minimums = new Map();
  for (const input of inputs.filter((field) => /^vad\..+\.min_speech_duration$/.test(field.name))) {
    if (!Number.isFinite(input.valueAsNumber) || !windowSeconds) continue;
    const minimum = Math.max(
      1,
      Math.ceil(
        (input.valueAsNumber + advancedSettings.speech_overlap_seconds + 2 * windowSeconds) /
          windowSeconds,
      ) * windowSeconds,
    );
    minimums.set(input.name.replace('min_speech_duration', 'max_speech_duration'), minimum);
  }
  const capMinimum = minimums.size
    ? Math.max(...minimums.values())
    : advancedSettings.speech_cap_minimum || 1;
  const quietMinimum = inputs.find((field) => field.name === 'live_asr.quiet_speech_min_seconds');
  const quietMaximum = inputs.find((field) => field.name === 'live_asr.quiet_speech_max_seconds');
  for (const input of inputs) {
    const limits = advancedSettings.field_constraints?.[input.name] || {};
    const value = input.valueAsNumber;
    const hint = input.closest('label').querySelector('small');
    if (minimums.has(input.name)) {
      input.min = minimums.get(input.name);
      hint.textContent = `${copy.hints.max_speech_duration} · ≥ ${input.min}`;
    }
    const isCap = input.name === 'live_asr.max_speech_seconds';
    if (isCap) hint.textContent = `${copy.hints.max_speech_seconds} · 0 / ≥ ${capMinimum} s`;
    const invalid =
      (limits.exclusive_min && value <= limits.min) ||
      (isCap && (value || advancedSettings.speech_cap_default_seconds) < capMinimum) ||
      (input === quietMinimum && value > quietMaximum?.valueAsNumber);
    input.closest('label').title = hint.textContent;
    input.setCustomValidity(invalid ? hint.textContent : '');
  }
}
let screenProbe =
  localStorage.getItem('brevia-system-audio-confirmed') === 'true' ? true : undefined;
function systemAudioAllowed(status) {
  return (
    status.screen === 'granted' ||
    (status.screen === 'unknown' &&
      status.systemAudioCapture === 'core-audio-tap' &&
      screenProbe === true)
  );
}
function unknownScreenLabel() {
  return screenProbe === true
    ? '已检测到系统音频'
    : screenProbe === null
      ? '已发起权限申请'
      : '录音时确认';
}
function permissionSettingsPath(kind, status = permissionStatus) {
  if (window.brevia?.platform !== 'darwin') return t('请在系统设置中开启此权限');
  if (kind === 'screen' && status?.systemAudioCapture === 'core-audio-tap')
    return t('隐私与安全性 → 屏幕与系统音频录制 → 仅系统音频录制');
  return t(kind === 'screen' ? '隐私与安全性 → 屏幕与系统音频录制' : '隐私与安全性 → 麦克风');
}
async function requestPermissionAccess(kind) {
  if (kind === 'screen') screenProbe = undefined;
  const granted = await (kind === 'screen'
    ? window.brevia.permissions.requestScreen()
    : window.brevia.permissions.requestMicrophone());
  if (kind === 'screen') {
    screenProbe = granted;
    if (granted === true) localStorage.setItem('brevia-system-audio-confirmed', 'true');
    else localStorage.removeItem('brevia-system-audio-confirmed');
  }
  if (granted === false)
    throw new Error(`${t('请在系统设置中允许')} · ${permissionSettingsPath(kind)}`);
  if (granted === null) showToast(t('已发起权限申请'));
  return granted;
}
/** 构建权限部分的一行：状态标记、标签、提示和上下文操作按钮。*/
function permissionRow(
  kind,
  label,
  detail,
  granted,
  denied,
  active,
  unsupported,
  uncertain = false,
) {
  const state = `<span class="permission-badge${granted || (uncertain && screenProbe === true) ? ' is-granted' : denied ? ' is-denied' : ''}">${t(granted ? '已允许' : unsupported ? '不可用' : uncertain ? unknownScreenLabel() : '未授权')}</span>`;
  const hint = unsupported
    ? t('当前系统不支持直接录制系统音频，请仅使用麦克风')
    : denied
      ? permissionSettingsPath(kind)
      : uncertain && !granted
        ? t(
            screenProbe === undefined
              ? '录制时将请求系统音频权限；若录不到声音，请在系统设置中检查。'
              : '播放其他应用的声音后重新检测。',
          )
        : detail;
  const pending = permissionRequests.has(kind);
  // 系统音频沿用 screen 协议字段；其权限不能总由公开 API 静默查询。
  const canRequest = active || kind === 'screen';
  const action =
    granted || unsupported
      ? ''
      : `<span class="permission-actions">${canRequest ? `<button class="modal-action permission-setting-action" data-request-permission="${kind}" type="button"${uncertain ? ` title="${escapeHtml(hint)}"` : ''}${pending ? ' disabled aria-busy="true"' : ''}>${t(pending ? '正在请求权限…' : uncertain && screenProbe !== undefined ? '重新检测' : '申请权限')}</button>` : ''}<button class="secondary permission-setting-action" data-open-permission-settings="${kind}" type="button" title="${escapeHtml(permissionSettingsPath(kind))}"${pending ? ' disabled' : ''}>${t('打开系统设置')}</button></span>`;
  return `<div class="preference-row preferences-permission-row${granted ? ' is-granted' : ''}"><span class="preference-copy" title="${escapeHtml(hint)}"><b>${escapeHtml(label)}</b>${denied || unsupported || (uncertain && screenProbe === null) ? `<small>${escapeHtml(hint)}</small>` : ''}</span><span class="preference-control preferences-permission-control"><span class="preferences-permission-state">${state}</span>${action}</span></div>`;
}
/** 渲染显示在高级设置模态框顶部的系统权限部分。@returns {string} */
function renderPermissionSettings() {
  const status = permissionStatus || {};
  const micGranted = status.microphone === 'granted';
  const micActive = status.microphone === 'not-determined';
  const screenGranted = systemAudioAllowed(status);
  const screenUnsupported = status.systemAudioSupported === false;
  const rows =
    permissionRow(
      'microphone',
      t('麦克风'),
      t('录制你的发言。'),
      micGranted,
      ['denied', 'restricted'].includes(status.microphone),
      micActive,
      false,
    ) +
    permissionRow(
      'screen',
      t('系统音频'),
      t('用于录制电脑播放的声音。'),
      screenGranted && !screenUnsupported,
      status.screen === 'denied',
      false,
      screenUnsupported,
      status.screen === 'unknown',
    );
  return `<section class="preferences-section permission-settings-section" data-permission-settings><header class="preferences-section-heading preferences-advanced-heading">${interfaceIcon('laptop')}<h3>${t('系统权限')}</h3></header>${rows}</section>`;
}
const modelDownloads = new Map();
const meetingList = document.querySelector('.meeting-list');
const libraryToolbar = document.querySelector('.library-toolbar');
const meetingSearch = document.querySelector('#meeting-search');
const meetingSearchClear = document.querySelector('#meeting-search-clear');
const searchResultsPanel = document.querySelector('#search-results');
searchResultsPanel.setAttribute('popover', 'manual');
let searchDebounceTimer = 0;
let searchRequestId = 0;
const batchToolbar = document.createElement('section');
batchToolbar.className = 'batch-toolbar';
batchToolbar.hidden = true;
batchToolbar.setAttribute('aria-live', 'polite');
batchToolbar.innerHTML =
  '<label class="batch-select-all"><input id="batch-select-all" type="checkbox" /><span data-batch-all-label></span></label><strong data-batch-count></strong><div class="batch-actions"><button type="button" data-batch-move aria-expanded="false"></button><button type="button" data-batch-restore></button><button type="button" data-batch-export></button><button class="batch-delete" type="button" data-hold data-batch-delete></button><button type="button" data-batch-clear></button></div>';
document.querySelector('.navigation-library-heading').after(batchToolbar);
/** 同步选中行样式和上下文批量工具栏。@param {boolean} updateToolbar 是否重绘批量操作。@returns {void} */
function syncMeetingSelection(updateToolbar = true) {
  const rows = [...meetingList.querySelectorAll('.meeting-row')];
  const visibleRows = rows.filter(
    (row) => !row.hidden && !row.closest('.sidebar-workspace-meetings[inert]'),
  );
  const available = new Set(visibleRows.map((row) => row.dataset.selectionKey));
  [...selectedMeetingKeys]
    .filter((key) => !available.has(key))
    .forEach((key) => selectedMeetingKeys.delete(key));
  if (selectedMeetingKeys.size) meetingSelectionMode = true;
  rows.forEach((row) => {
    const selected = selectedMeetingKeys.has(row.dataset.selectionKey);
    row.classList.toggle('is-selected', selected);
    if (row.getAttribute('aria-selected') !== String(selected))
      row.setAttribute('aria-selected', String(selected));
    const checkbox = row.querySelector('[data-select-meeting]');
    if (checkbox && checkbox.checked !== selected) checkbox.checked = selected;
  });
  if (!updateToolbar) return;
  batchToolbar.hidden = !meetingSelectionMode;
  const toggle = document.querySelector('#meeting-selection-toggle');
  toggle.innerHTML = interfaceIcon('checkbox-checked');
  toggle.setAttribute('aria-pressed', String(meetingSelectionMode));
  toggle.ariaLabel = t(meetingSelectionMode ? '退出选择' : '选择会议');
  meetingList.classList.toggle('is-selecting', meetingSelectionMode);
  batchToolbar.querySelector('[data-batch-count]').textContent =
    `${selectedMeetingKeys.size} / ${visibleRows.length}`;
  batchToolbar.querySelector('[data-batch-count]').ariaLabel =
    `${t('已选择')} ${selectedMeetingKeys.size} / ${visibleRows.length}`;
  const all = batchToolbar.querySelector('#batch-select-all');
  all.checked = visibleRows.length > 0 && selectedMeetingKeys.size === visibleRows.length;
  all.indeterminate = selectedMeetingKeys.size > 0 && !all.checked;
  all.setAttribute('aria-checked', all.indeterminate ? 'mixed' : String(all.checked));
  all.setAttribute('aria-label', t(all.checked ? '取消全选' : '全选'));
  batchToolbar.querySelector('[data-batch-all-label]').textContent = t(
    all.checked ? '取消全选' : '全选',
  );
  const deleted = activeLibraryNav === 'recently-deleted';
  const moveButton = batchToolbar.querySelector('[data-batch-move]');
  moveButton.hidden = deleted;
  moveButton.innerHTML = interfaceIcon('folder') + escapeHtml(t('移至工作区'));
  const exportButton = batchToolbar.querySelector('[data-batch-export]');
  const restoreButton = batchToolbar.querySelector('[data-batch-restore]');
  exportButton.hidden = deleted;
  restoreButton.hidden = !deleted;
  restoreButton.innerHTML = `${interfaceIcon('restore')}${escapeHtml(t('恢复'))}`;
  exportButton.innerHTML = `${interfaceIcon('upload')}${escapeHtml(t('导出'))}`;
  [
    moveButton,
    restoreButton,
    exportButton,
    batchToolbar.querySelector('[data-batch-delete]'),
  ].forEach((button) => {
    button.disabled = selectedMeetingKeys.size === 0;
  });
  const erase = batchToolbar.querySelector('[data-batch-delete]');
  erase.dataset.holdKey = JSON.stringify([...selectedMeetingKeys]);
  erase.dataset.hold = meetingDeletionConsequence(selectedMeetings(), deleted);
  delete erase.dataset.holdHint;
  erase.innerHTML = `${interfaceIcon('trash')}${escapeHtml(deleted ? BreviaI18n.trashCopy(locale).purge : t('长按删除'))}`;
  batchToolbar.querySelector('[data-batch-clear]').innerHTML =
    `${interfaceIcon('close')}${escapeHtml(t('取消'))}`;
  batchToolbar.querySelectorAll('.batch-actions button').forEach((button) => {
    button.title = button.ariaLabel = button.textContent.trim();
  });
}
const selectedMeetings = () =>
  uiData.meetings.filter((meeting, index) => selectedMeetingKeys.has(meeting.id || String(index)));
let selectionAnchor;
function clearMeetingSelection() {
  selectionAnchor = undefined;
  if (workspacePicker?.hasAttribute('data-moving')) closeWorkspacePicker();
  selectedMeetingKeys.clear();
  meetingSelectionMode = false;
  syncMeetingSelection();
}
/** 工作区只折叠自己的会议；活动工作区仅决定下一场会议的默认归属。@returns {void} */
function filterMeetings() {
  meetingList.querySelectorAll('[data-sidebar-workspace]').forEach((group) => {
    const workspaceId = group.dataset.sidebarWorkspace;
    const expanded = !collapsedSidebarWorkspaces.has(workspaceId);
    const toggle = group.querySelector('[data-sidebar-workspace-toggle]');
    toggle.setAttribute('aria-expanded', String(expanded));
    toggle.setAttribute('aria-pressed', String(workspaceId === activeWorkspaceId));
    toggle.classList.toggle('active', workspaceId === activeWorkspaceId);
    const content = group.querySelector('.sidebar-workspace-meetings');
    BreviaMotion.discloseWorkspace(content, expanded);
  });
  meetingList.querySelectorAll('header.library-group').forEach((heading) => {
    const count = [...meetingList.querySelectorAll('.meeting-row')].filter(
      (row) => !row.hidden && row.dataset.libraryGroup === heading.dataset.libraryGroup,
    ).length;
    heading.hidden = count === 0;
    heading.querySelector('span').textContent = count;
  });
  meetingList.querySelector('.library-empty')?.remove();
  if (
    activeLibraryNav === 'recently-deleted' &&
    !meetingList.querySelector('.meeting-row') &&
    meetingListState === 'ready'
  ) {
    meetingList.insertAdjacentHTML(
      'beforeend',
      `<section class="library-empty">${interfaceIcon('document')}<h2>${t('没有已删除的会议')}</h2><p>${t('删除的会议会显示在这里。')}</p></section>`,
    );
  }
}
function toggleSidebarWorkspace(
  workspaceId,
  expanded = collapsedSidebarWorkspaces.has(workspaceId),
) {
  if (expanded) collapsedSidebarWorkspaces.delete(workspaceId);
  else collapsedSidebarWorkspaces.add(workspaceId);
  void switchWorkspace(workspaceId);
  syncMeetingSelection();
}
function renderSidebarMeetingTree() {
  const meetings = uiData.meetings
    .map((meeting, index) => ({ meeting, index }))
    .filter(({ meeting }) => !meeting.isExample || meeting.exampleLocale === locale);
  if (activeLibraryNav === 'recently-deleted') {
    const group = t('最近删除');
    return `<header class="library-group" data-library-group="${escapeHtml(group)}"><h2>${escapeHtml(group)}</h2><span>${meetings.length}</span></header>${meetings
      .map(({ meeting, index }) => renderNavigationMeeting(localizeMeeting(meeting), index))
      .join('')}`;
  }
  const groups = [{ id: '', name: t('公开工作区') }, ...workspaces];
  const byWorkspace = new Map(groups.map((group) => [group.id, []]));
  for (const entry of meetings) {
    const { meeting } = entry;
    const id = meeting.workspaceId || '';
    // 恢复的会议可能先于原工作区元数据到达。
    if (!byWorkspace.has(id)) {
      groups.push({ id, name: meeting.workspace?.name || getWorkspaceName(id) });
      byWorkspace.set(id, []);
    }
    byWorkspace.get(id).push(entry);
  }
  return groups
    .map((workspace, groupIndex) => {
      const items = byWorkspace.get(workspace.id);
      const expanded = !collapsedSidebarWorkspaces.has(workspace.id);
      const current = workspace.id === activeWorkspaceId;
      const contentId = `sidebar-workspace-meetings-${groupIndex}`;
      return `<section class="sidebar-workspace" data-sidebar-workspace="${escapeHtml(workspace.id)}"><header class="sidebar-workspace-header"><button type="button" class="workspace-item sidebar-workspace-toggle${current ? ' active' : ''}" data-sidebar-workspace-toggle data-workspace-id="${escapeHtml(workspace.id)}" aria-expanded="${expanded}" aria-pressed="${current}" aria-controls="${contentId}" title="${escapeHtml(workspace.name)}"><span class="workspace-folder">${interfaceIcon('folder')}${interfaceIcon('folder-open')}</span><span class="workspace-label">${escapeHtml(workspace.name)}</span></button><button type="button" class="sidebar-workspace-add" data-view="prepare" data-new-in-workspace="${escapeHtml(workspace.id)}" aria-label="${escapeHtml(t('新建会议'))} · ${escapeHtml(workspace.name)}" data-tooltip>${interfaceIcon('plus')}</button>${workspace.id ? `<button type="button" class="sidebar-workspace-edit" data-edit-sidebar-workspace="${escapeHtml(workspace.id)}" aria-label="${escapeHtml(t('编辑工作区'))} ${escapeHtml(workspace.name)}" data-tooltip>${interfaceIcon('more')}</button>` : ''}</header><div class="sidebar-workspace-meetings" id="${contentId}"${expanded ? '' : ' hidden'}>${items.length ? items.map(({ meeting, index }) => renderNavigationMeeting(localizeMeeting(meeting), index)).join('') : `<p class="sidebar-workspace-empty">${escapeHtml(t('还没有会议记录'))}</p>`}</div></section>`;
    })
    .join('');
}
/** 使用当前界面语言格式化后端会议元数据。@param {object} meeting 存储的 UI 会议。@returns {object} 显示就绪的会议。*/
function localizeMeeting(meeting) {
  if (!meeting.createdAt) return meeting;
  const paused = meetingActive && meetingPaused() && meeting.id === breviaClient?.state.meeting?.id;
  return {
    ...meeting,
    status:
      meeting.statusCode === 'recording'
        ? { tone: 'processing', label: paused ? '已暂停' : '正在录制', paused }
        : { tone: 'complete', label: '已整理' },
  };
}
// 首页复用详情播放器。切换工作区只改变展示范围，不触发音频加载。
const homePlayer = document.querySelector('.home-player');
// 手动展开仅属于本次播放，不改变最小化时自动显示的偏好。
let playbackCapsuleId;
const playbackCapsuleButtons = document.querySelectorAll('[data-playback-capsule]');
const homePlay = homePlayer.querySelector('.home-play');
const homeRange = homePlayer.querySelector('input');
const homeResults = document.querySelector('.home-results');
let homeWorkspace = null;
let minutesOnly = false;
document.querySelector('[data-home-minutes]').addEventListener('click', () => {
  void showLibraryNav('all-meetings', { revealLibrary: false, minutes: true }).catch((error) =>
    showToast(error.message, undefined, 'error'),
  );
});
function playbackWave(count) {
  return Array.from({ length: count }, (_, i) => {
    const level = Math.abs(Math.sin(i * 0.74) * Math.cos(i * 0.16) + 0.38 * Math.sin(i * 0.41));
    return `<i style="height:${Math.round(9 + level * 62)}%"></i>`;
  }).join('');
}
homeRange.insertAdjacentHTML('beforebegin', playbackWave(76));

// 原话和逐字稿共用一条音轨与片段截止计时器。展开原话只读取播放状态。
function syncQuotePlayback() {
  if (activeView !== 'detail') return;
  for (const control of document.querySelectorAll('#detail-view details[open] .quote-playback')) {
    const { start, end, clip } = control.dataset;
    const playing = segmentPlayback?.segmentId === clip && !playerAudio.paused;
    const button = control.querySelector('button');
    if (button.getAttribute('aria-pressed') !== String(playing)) {
      button.setAttribute('aria-pressed', String(playing));
      button.setAttribute(
        'aria-label',
        t(playing ? '暂停播放' : '播放此段') + ' ' + formatMeetingTime(Number(start)),
      );
      button.innerHTML = interfaceIcon(playing ? 'pause' : 'play');
    }
    const elapsed = playerAudio.currentTime * 1000 - Number(start);
    paintPlaybackWave(control.lastElementChild, Math.max(0, elapsed), Number(end) - Number(start));
  }
}
for (const event of ['timeupdate', 'play', 'pause', 'seeked', 'emptied'])
  playerAudio.addEventListener(event, syncQuotePlayback);
function syncHomePlayer() {
  if (homePlayer.hidden || activeView !== 'home') return;
  const current =
    homePlayer.dataset.meeting === currentMeetingDetail?.id && Boolean(playerAudio.src);
  const playing = current && !playerAudio.paused && !playerAudio.ended;
  const position = current && !playerAudio.ended ? playerAudio.currentTime : 0;
  const total =
    current && Number.isFinite(playerAudio.duration)
      ? playerAudio.duration
      : Number(homePlayer.dataset.duration);
  const state = playing ? 'pause' : 'play';
  if (homePlay.dataset.state !== state) {
    homePlay.dataset.state = state;
    homePlay.innerHTML = interfaceIcon(state);
  }
  const action = t(playing ? '暂停播放' : '播放录音');
  homePlay.title = action;
  homePlay.setAttribute('aria-label', action);
  homePlayer.querySelector('small').textContent = t(
    playing ? '正在播放' : position ? '继续回听' : '播放录音',
  );
  homePlayer.querySelector('time').textContent =
    `${formatMeetingTime(position * 1000)} / ${formatMeetingTime(total * 1000)}`;
  homeRange.disabled = !current || !total;
  homeRange.max = total;
  homeRange.value = position;
  homeRange.setAttribute('aria-valuetext', formatMeetingTime(position * 1000));
  paintPlaybackWave(homeRange.parentElement, position, total);
}
function paintPlaybackWave(container, position, total) {
  const bars = container.querySelectorAll('i');
  const played = total ? Math.floor((position / total) * bars.length) : 0;
  if (container.dataset.played !== String(played)) {
    container.dataset.played = played;
    bars.forEach((bar, index) => bar.classList.toggle('played', index < played));
  }
}
function renderLibraryHeading(meetings, deleted) {
  const scoped = homeWorkspace !== null && !deleted;
  const name = scoped ? getWorkspaceName(homeWorkspace) : t(minutesOnly ? '会议纪要' : '会议库');
  document.querySelector('.home-heading h1').textContent = name;
  const description = document.querySelector('.home-description');
  description.textContent = scoped
    ? workspaces.find((item) => item.id === homeWorkspace)?.description || ''
    : '';
  description.hidden = !description.textContent;
  if (activeView === 'home') crumb.textContent = deleted ? t('最近删除') : name;
  document
    .querySelector('[data-home-library]')
    .setAttribute('aria-pressed', String(!scoped && !deleted && !minutesOnly));
  document
    .querySelector('[data-home-minutes]')
    .setAttribute('aria-pressed', String(!deleted && minutesOnly));
  const playable = meetings.filter(
    (item) => item.durationMs > 0 && item.statusCode !== 'recording',
  );
  const candidate =
    playable.find((item) => item.id === currentMeetingDetail?.id && playerAudio.src) || playable[0];
  const hidePlayer = deleted || scoped || minutesOnly || !candidate;
  if (homePlayer.hidden !== hidePlayer) homePlayer.hidden = hidePlayer;
  if (hidePlayer) return;
  homePlayer.dataset.meeting = candidate.id;
  homePlayer.dataset.duration = candidate.durationMs / 1000;
  homePlayer.querySelector('strong').textContent = candidate.title;
  homePlayer.querySelector('[data-player-space]').textContent = getWorkspaceName(
    candidate.workspaceId,
  );
  syncHomePlayer();
}
homePlayer
  .querySelector('.home-player-document')
  .addEventListener('click', (event) =>
    openMeetingRow(event.currentTarget, homePlayer.dataset.meeting),
  );
homePlay.addEventListener('click', async () => {
  if (homePlay.disabled) return;
  const id = homePlayer.dataset.meeting;
  homePlay.disabled = true;
  try {
    if (currentMeetingDetail?.id === id && playerAudio.src) {
      clearSegmentPlayback();
      if (playerAudio.paused) await playerAudio.play();
      else playerAudio.pause();
    } else await openMeetingRow(homePlay, id, undefined, true);
  } catch (error) {
    showToast(error.message, undefined, 'error');
  } finally {
    homePlay.disabled = false;
    syncHomePlayer();
  }
});
homeRange.addEventListener('input', () => {
  if (homeRange.disabled || currentMeetingDetail?.id !== homePlayer.dataset.meeting) return;
  progress.value = homeRange.value;
  progress.dispatchEvent(new Event('input'));
  syncHomePlayer();
});
document
  .querySelector('[data-home-library]')
  .addEventListener('click', () => document.querySelector('#all-meetings').click());
document
  .querySelector('[data-home-device]')
  .addEventListener('click', () => document.querySelector('#mobile-nav').click());

function setHomeWorkspace(id) {
  if (activeView !== 'home' || activeLibraryNav === 'recently-deleted') return;
  meetingOpenRequest++;
  if (id !== null) minutesOnly = false;
  homeWorkspace = id;
  renderHomeMeetings();
  BreviaMotion.enter(document.querySelector('.start-workspace'), 'tab');
}
function renderHomeMeetings() {
  const panel = document.querySelector('[data-home-meetings]');
  if (panel.hidden) panel.hidden = false;
  const deleted = activeLibraryNav === 'recently-deleted';
  if (homeWorkspace && !workspaces.some((item) => item.id === homeWorkspace)) homeWorkspace = null;
  const scoped = !deleted && homeWorkspace !== null;
  const meetings = uiData.meetings.filter(
    (item) =>
      item.id &&
      (!item.isExample || item.exampleLocale === locale) &&
      Boolean(item.deleted) === deleted &&
      (deleted || !minutesOnly || item.hasSummary) &&
      (!scoped || (item.workspaceId || '') === homeWorkspace),
  );
  if (!deleted)
    meetings.sort((a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0));
  const display = deleted || scoped || minutesOnly ? meetings : meetings.slice(0, 6);
  renderLibraryHeading(meetings, deleted);
  panel.parentElement.classList.toggle('is-trash', deleted);
  const heading = deleted ? '最近删除' : scoped || minutesOnly ? '所有会议' : '最近会议';
  const markup = `<h2>${escapeHtml(t(heading))}</h2>${
    display
      .map((meeting) => {
        const key = escapeHtml(meeting.id);
        const title = escapeHtml(meeting.title);
        const date = escapeHtml(meetingDateLabel(meeting.createdAt));
        const duration =
          meeting.durationMs > 0
            ? `${Math.ceil(meeting.durationMs / 60000)} ${escapeHtml(t('分钟'))}`
            : '';
        const copy = `<span class="home-meeting-mark" aria-hidden="true">${interfaceIcon(deleted ? 'trash' : meeting.statusCode === 'recording' ? 'waveform' : 'music')}</span><strong>${title}</strong><small>${duration}</small><time>${date}</time>`;
        if (deleted)
          return `<div class="home-meeting">${copy}<button class="home-restore" data-restore-recent="${key}">${escapeHtml(t('恢复'))}</button></div>`;
        return `<div class="home-entry"><button type="button" class="home-meeting" data-open-recent="${key}" title="${title}">${copy}</button><div class="meeting-actions"><button type="button" class="icon-button" data-home-menu="${key}" aria-label="${escapeHtml(t('更多操作'))} · ${title}" aria-expanded="false">${interfaceIcon('more')}</button><div class="meeting-menu ui-menu" hidden></div></div></div>`;
      })
      .join('') ||
    (meetingListState === 'failed'
      ? `<button class="secondary" type="button" data-retry-meetings>${escapeHtml(t('重试'))}</button>`
      : `<p class="home-empty">${escapeHtml(t(meetingListState === 'loading' ? '加载中' : '还没有会议记录'))}</p>`)
  }`;
  if (panel.homeMarkup !== markup) {
    panel.innerHTML = markup;
    panel.homeMarkup = markup;
  }
}
document.querySelector('[data-home-meetings]').addEventListener('click', async (event) => {
  if (event.target.closest('[data-retry-meetings]'))
    return showLibraryNav(activeLibraryNav, { revealLibrary: false, minutes: minutesOnly }).catch(
      (error) => showToast(error.message, undefined, 'error'),
    );
  if (event.target.closest('.meeting-actions')) return handleMeetingActions(event);
  const open = event.target.closest('[data-open-recent]');
  if (open) {
    return openMeetingRow(open, open.dataset.openRecent, 'summary');
  }
  const restore = event.target.closest('[data-restore-recent]');
  const meeting =
    restore && uiData.meetings.find((item) => item.id === restore.dataset.restoreRecent);
  if (!meeting || restore.disabled) return;
  restore.disabled = true;
  try {
    await mutateMeetings('restore', [meeting]);
    showToast(t('恢复'), undefined, 'success');
  } catch (error) {
    showToast(error.message, undefined, 'error');
  } finally {
    restore.disabled = false;
  }
});
// 会议行本身保留高度、可访问名称和选择键，拖选、键盘导航与任务更新仍能访问整棵树。
let libraryRowObserver;
function observeLibraryRows() {
  libraryRowObserver?.disconnect();
  const rows = meetingList.querySelectorAll('.navigation-meeting');
  if (rows.length <= 48 || typeof IntersectionObserver !== 'function') return;
  libraryRowObserver = new IntersectionObserver(
    (entries) => {
      for (const { target, isIntersecting } of entries)
        target.classList.toggle('is-offscreen', !isIntersecting);
    },
    { root: meetingList, rootMargin: '540px 0px' },
  );
  rows.forEach((row, index) => {
    if (index >= 36) row.classList.add('is-offscreen');
    libraryRowObserver.observe(row);
  });
}
/** 仅重新渲染会议列表，保留设置模态框事件绑定。@returns {void} */
function renderMeetingList() {
  const renameForm = meetingList.querySelector('[data-rename-meeting]');
  const renameFocus = renameForm?.contains(document.activeElement) ? document.activeElement : null;
  if (meetingRenameDraft) {
    editingMeetingIndex = uiData.meetings.findIndex(
      (meeting, index) => (meeting.id || String(index)) === meetingRenameDraft.key,
    );
    if (editingMeetingIndex < 0) {
      meetingRenameDraft = null;
      editingMeetingIndex = null;
    }
  }
  renderHomeMeetings();
  meetingList.innerHTML = renderSidebarMeetingTree();
  observeLibraryRows();
  if (renameForm && meetingRenameDraft) {
    const replacement = meetingList.querySelector('[data-rename-meeting]');
    if (replacement && renameForm.dataset.renameMeeting === meetingRenameDraft.key) {
      renameForm.dataset.meetingIndex = editingMeetingIndex;
      replacement.replaceWith(renameForm);
      if (renameFocus?.isConnected) renameFocus.focus({ preventScroll: true });
    }
  }
  filterMeetings();
  syncMeetingSelection();
  cacheMeetingList();
  syncCurrentMeetingNavigation();
  syncLibraryActivity([...taskCards.children].filter((card) => !card.hidden));
}

const prepareForm = document.querySelector('#meeting-form');
let importAudioSelection = null;
const prepareView = document.getElementById('prepare-view');
const importRecording = document.querySelector('#import-recording');
const meetingTitle = document.querySelector('#meeting-title');
let meetingTitleEdited = false;
const agendaField = prepareForm.querySelector('.meeting-agenda');
// 详情编辑器在首页、设置或实时页仍然存在，不能用当前页面判断是否可以替换它。
function detailIsEditing({ settleTranscript = false } = {}) {
  const { notesEditing, summaryEditing, transcriptEditing } = uiData.detail;
  return (
    notesEditing ||
    summaryEditing ||
    (!settleTranscript && (transcriptEditing || correctionPanelState?.saving))
  );
}
function canLeaveDetail(options) {
  if (!detailIsEditing(options)) return true;
  showToast(t('请先保存或取消当前编辑'), undefined, 'error');
  return false;
}
function clearMeetingDetail() {
  currentMeetingDetail = null;
  disconnectTranscriptObservers();
  updatePlaybackMarkers([]);
  resetDetailEditing();
  detailNotesBeforeEdit = '';
  Object.assign(uiData.detail, {
    notes: '',
    summary: {},
    transcript: [],
    originalTranscript: [],
    refinedTranscript: [],
    polishedTranscript: [],
    polishCount: 0,
    transcriptHistory: null,
    acceptedClaims: [],
  });
  const heading = document.querySelector('#detail-view .detail-head h1');
  heading.title = heading.textContent = '';
  document.querySelector('#detail-meta').replaceChildren();
  document.querySelector('#detail-view .summary-participants')?.remove();
  finalTranscript.replaceChildren();
  filterDetailTranscript();
  if (playerAudio.src || playbackStarted || floatingCaptionMode === 'playback')
    releaseMeetingPlayback();
  else renderMiniPlayback();
}
function releaseMeetingPlayback() {
  playerAudio.pause();
  playerAudio.removeAttribute('src');
  playerAudio.load();
  playbackStarted = false;
  closePlaybackFloatingCaption();
  renderMiniPlayback();
  scheduleDesktopRecording();
}
// 标签只保存当前窗口的草稿和阅读位置。历史会议重新打开时从本地数据库读取最新内容。
let meetingOpenRequest = 0;
const meetingTabs = (() => {
  const bar = document.querySelector('.document-tabs');
  const active = bar.querySelector('.document-tab');
  const entries = [];
  // 删除 IPC 返回前，既不能打开即将删除的会议，也不能在原详情开始一份新编辑。
  let removing;
  function isRemoving(mid) {
    return removing === null || removing?.has(mid);
  }
  async function removeData(ids, operation, { protectEditor = false } = {}) {
    if (removing !== undefined) throw new Error(t('error.tasks.running'));
    const affectsDetail = currentMeetingDetail && (!ids || ids.has(currentMeetingDetail.id));
    const editingId = affectsDetail && detailIsEditing() ? currentMeetingDetail.id : undefined;
    if (editingId && !protectEditor) throw new Error(t('请先保存或取消当前编辑'));
    removing = ids ?? null;
    const previousInert = finalTranscript.inert;
    if (affectsDetail && !editingId) finalTranscript.inert = true;
    try {
      return await operation(editingId);
    } finally {
      removing = undefined;
      if (affectsDetail) finalTranscript.inert = previousInert;
    }
  }
  let current,
    draft,
    serial = 0;
  const scrollTargets = [
    '.summary-body',
    '.transcript-body',
    '.detail-notes-panel',
    '.detail-cause-scroll',
  ];
  function remember() {
    if (!current) return;
    if (activeView === 'prepare' && current === draft) {
      Object.assign(current, {
        mode: prepareView.dataset.mode,
        title: meetingTitle.value,
        edited: meetingTitleEdited,
        context: agendaField.value,
        file: importAudioSelection,
        phone: selectedPhoneDeviceId,
        values: Object.fromEntries(new FormData(prepareForm)),
        capture: currentCaptureMode,
        segmentation: prepareForm.dataset.segmentationModel,
        vad: prepareForm.dataset.vadModel,
      });
    } else if (activeView === 'detail' && current.mid === currentMeetingDetail?.id) {
      current.section = detailActiveTab;
      current.time = playerAudio.currentTime;
      current.summaryPosition = captureSummaryPosition(
        finalTranscript.querySelector('.summary-body'),
      );
      current.transcriptPosition = captureTranscriptPosition(
        finalTranscript.querySelector('.transcript-body'),
      );
      current.scroll = scrollTargets.map(
        (selector) => finalTranscript.querySelector(selector)?.scrollTop || 0,
      );
    }
  }
  function title(item) {
    if (item.mid) return item.title;
    const importing = item.mode === 'import';
    if (importing && item.file) return item.file.name;
    const name = importing ? t('导入录音') : item.title?.trim() || t('新建会议');
    return item.ordinal > 1 && (importing || !item.edited) ? name + ' · ' + item.ordinal : name;
  }
  function render() {
    const parts = [];
    const close = t('关闭');
    for (const item of entries) {
      if (item === current) {
        parts.push(active);
        continue;
      }
      const name = title(item);
      const tab = document.createElement('div');
      tab.className = 'document-tab background-tab';
      tab.dataset.tabKey = item.key;
      tab.innerHTML = `<button type="button" data-open-document title="${escapeHtml(name)}">${interfaceIcon(item.mid ? 'document' : item.mode === 'import' ? 'upload' : 'edit')}<span>${escapeHtml(name)}</span></button><button type="button" data-close-document data-tooltip aria-label="${escapeHtml(close + ' · ' + name)}">${interfaceIcon('close')}</button>`;
      parts.push(tab);
    }
    if (!current) parts.unshift(active);
    crumb.title = crumb.textContent;
    active.querySelector('button').dataset.closeDocument = '';
    if (activeView !== 'settings')
      active.firstElementChild.innerHTML = interfaceIcon(
        current?.mode === 'import' ? 'upload' : current?.mid ? 'document' : 'waveform',
      );
    bar.replaceChildren(...parts);
    revealActive();
  }
  // 箭头占用预留的标题栏空间，显隐不会改变标签的可用宽度。
  const scrollButtons = document.querySelectorAll('[data-tab-scroll]');
  function syncScrollButtons() {
    const max = bar.scrollWidth - bar.clientWidth;
    const left = bar.scrollLeft;
    const hidden = max <= 1;
    for (const button of scrollButtons) {
      const disabled = button.dataset.tabScroll === '-1' ? left <= 1 : left >= max - 1;
      if (button.hidden !== hidden) button.hidden = hidden;
      if (button.disabled !== disabled) button.disabled = disabled;
    }
  }
  let lastBarWidth;
  function revealActive() {
    lastBarWidth = bar.clientWidth;
    if (lastBarWidth && bar.scrollWidth > lastBarWidth)
      active.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
    syncScrollButtons();
  }
  for (const button of scrollButtons)
    button.addEventListener('click', () => {
      bar.scrollBy({
        left: Number(button.dataset.tabScroll) * Math.max(134, bar.clientWidth * 0.8),
        behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
      });
    });
  bar.addEventListener('scroll', syncScrollButtons, { passive: true });
  // 同一帧里新增标签后，延迟送达的尺寸通知不能打断用户的滚动。
  new ResizeObserver(() => {
    if (bar.clientWidth !== lastBarWidth) revealActive();
  }).observe(bar);
  function sync() {
    current = undefined;
    if (activeView === 'prepare') {
      current = draft ??= { key: String(++serial) };
      remember();
      crumb.textContent = title(current);
    } else if (activeView === 'detail' && currentMeetingDetail?.id) {
      const { id, title: name } = currentMeetingDetail;
      current = entries.find((item) => item.mid === id) || { key: String(++serial), mid: id };
      current.title = name;
      crumb.textContent = name;
    }
    if (current && !entries.includes(current)) entries.push(current);
    render();
  }
  function remapTemplate(field, before, after) {
    for (const item of entries) {
      if (item.values?.[field] === before) item.values[field] = after;
    }
  }
  function remove(item) {
    if (item.mode === 'import' && item.file)
      void window.brevia?.meeting.releaseAudio?.({ draftKey: item.key });
    const pending = pendingModelTasks.get('meeting.start:new');
    if (pending?.choices?.draftKey === item.key) pendingModelTasks.delete('meeting.start:new');
    const index = entries.indexOf(item);
    if (index >= 0) entries.splice(index, 1);
    if (draft === item) draft = undefined;
    if (current === item) current = undefined;
  }
  function submitted(key) {
    const item = entries.find((entry) => entry.key === key);
    if (!item) return;
    remove(item);
    render();
  }
  function releaseIfClosed(mid) {
    if (
      !mid ||
      entries.some((entry) => entry.mid === mid) ||
      breviaClient?.state.meeting?.id === mid ||
      refinementBusyMeetingId === mid ||
      pendingModelTasks.has(`meeting.refine:${mid}`)
    )
      return;
    promptSettings.forgetMeetings(new Set([mid]));
  }
  async function prepare(mode, workspaceId, item) {
    if (prepareForm.querySelector('.compose-submit.is-pending')) return;
    if (!canLeaveDetail({ settleTranscript: true })) return;
    if (
      (activeView === 'detail' ||
        correctionDraft ||
        uiData.detail.transcriptEditing ||
        correctionPanelState?.saving) &&
      !(await settleCorrectionDraft())
    )
      return;
    remember();
    prepareView.querySelector('.prepare-prompt-picker')?.dispatchEvent(new Event('cancel'));
    draft = item;
    if (!draft) {
      const ordinal =
        entries.reduce(
          (max, entry) =>
            entry.mode === mode && !entry.file && !entry.edited
              ? Math.max(max, entry.ordinal || 1)
              : max,
          0,
        ) + 1;
      draft = {
        key: String(++serial),
        mode,
        ordinal,
        title: BreviaI18n.defaultMeetingTitle(locale),
      };
    }
    const values = item?.values || { 'meeting-workspace': workspaceId ?? activeWorkspaceId };
    meetingTitle.value = draft.title;
    meetingTitleEdited = !!draft.edited;
    agendaField.value = draft.context || '';
    importAudioSelection = draft.file || null;
    if (draft.phone) selectedPhoneDeviceId = draft.phone;
    if (mode === 'record') renderMicDeviceOptions(values['mic-device'] ?? savedMicDeviceId());
    applyLanguageModelDefaults(values['meeting-language'] || defaultMeetingLanguage());
    if (draft.segmentation) prepareForm.dataset.segmentationModel = draft.segmentation;
    if (draft.vad) prepareForm.dataset.vadModel = draft.vad;
    setPrepareMode(mode, workspaceId, values, draft.capture);
    renderImportAudioSelection();
    if (activeView === 'prepare') {
      sync();
      BreviaMotion.enter(prepareForm, 'tab');
    } else await showView('prepare');
    return current === draft && activeView === 'prepare';
  }
  function open(item, button) {
    if (item.mid) return openMeetingRow(button, item.mid);
    return prepare(item.mode, undefined, item);
  }
  function restore(mid, section, ready) {
    const item = entries.find((entry) => entry.mid === mid);
    switchDetailDocument(section || item?.section || 'summary');
    if (section || !item?.scroll) return;
    // 回听期间即使暂停在开头，也以播放器位置为准。
    if (item.time > 0 && !playbackStarted)
      void Promise.resolve(ready).then(() => {
        if (current === item && playerAudio.src && playerAudio.paused && !playerAudio.currentTime)
          playerAudio.currentTime = item.time;
      });
    requestAnimationFrame(() => {
      if (current === item && activeView === 'detail')
        scrollTargets.forEach((selector, i) => {
          const target = finalTranscript.querySelector(selector);
          if (selector === '.summary-body' && item.summaryPosition)
            restoreSummaryPosition(target, item.summaryPosition);
          else if (selector === '.transcript-body' && item.transcriptPosition)
            restoreTranscriptPosition(target, item.transcriptPosition);
          else if (target) target.scrollTop = item.scroll[i];
        });
    });
  }
  bar.addEventListener('click', async (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    const tab = button.closest('.document-tab');
    const item =
      tab === active ? current : entries.find((entry) => entry.key === tab.dataset.tabKey);
    if (!item) {
      if (activeView !== 'home') await showView('home');
      return;
    }
    if (
      prepareForm.querySelector('.compose-submit.is-pending') ||
      resumingModelTasks.has('meeting.start:new')
    )
      return;
    if (button.hasAttribute('data-open-document')) return open(item, button);
    if (
      item.mid &&
      item.mid === currentMeetingDetail?.id &&
      !canLeaveDetail({ settleTranscript: current === item })
    )
      return;
    if (current === item) {
      const index = entries.indexOf(item);
      const next = entries[index + 1] || entries[index - 1];
      if (next) await open(next, button);
      else await showView('home');
      if (current === item) return;
    }
    remove(item);
    releaseIfClosed(item.mid);
    render();
  });
  return {
    remember,
    sync,
    prepare,
    restore,
    submitted,
    remapTemplate,
    releaseIfClosed,
    removeData,
    isRemoving,
    moved(mid, workspaceId) {
      if (desktopSavedMeeting?.id === mid) desktopSavedMeeting.workspace_id = workspaceId || null;
    },
    forgetMeetings(ids) {
      const removed = (id) => id && (!ids || ids.has(id));
      meetingOpenRequest++;
      if (!ids) pendingMeetingList = undefined;
      closeSearchPopup();
      for (const entry of [...entries]) if (removed(entry.mid)) remove(entry);
      for (const [key, task] of pendingModelTasks)
        if (removed(task.payload.meeting_id)) pendingModelTasks.delete(key);
      promptSettings.forgetMeetings(ids);
      if (removed(summaryFeedback?.meetingId)) summaryFeedback = null;
      if (!meetingActive && removed(liveNotesSession?.id)) {
        clearTimeout(liveNotesSaveTimer.current);
        pendingNoteSources.delete(liveNotesSession.id);
        liveNotesSession = null;
        liveNotesEditor.setMarkdown('');
        liveSegments.clear();
        liveSegmentData.clear();
        clearDraftSegments();
        document.querySelector('#transcript-scroll').replaceChildren();
      }
      if (removed(desktopSavedMeeting?.id)) {
        desktopSavedMeeting = null;
        scheduleDesktopRecording();
      }
      if (removed(breviaClient?.state.selectedMeetingId))
        breviaClient.state.selectedMeetingId = null;
      if (removed(currentMeetingDetail?.id)) {
        clearMeetingDetail();
        if (activeView === 'detail') void showView('home');
      }
      render();
    },
    get draftKey() {
      return draft?.key;
    },
  };
})();
function updateRouteLabels() {
  for (const [key, caption] of [
    ['mic-device', '麦克风设备'],
    ['phone-device', '手机设备'],
    ['translation-target', '译文目标'],
  ]) {
    const control = prepareForm.querySelector(`[name="${key}"]`);
    if (!control) continue;
    const toggle = control.parentElement.querySelector('.flow-select-toggle');
    toggle.title = t(caption) + ' · ' + toggle.firstChild.nodeValue;
    toggle.setAttribute('aria-label', toggle.title);
    toggle.classList.toggle('has-route', Boolean(control.value));
  }
}
function updateDocumentTitle() {
  if (activeView === 'prepare' && prepareView.dataset.mode === 'record')
    crumb.title = crumb.textContent = meetingTitle.value.trim() || t('新建会议');
  if (activeView === 'detail' && currentMeetingDetail)
    crumb.textContent = currentMeetingDetail.title;
}
meetingTitle.addEventListener('input', updateDocumentTitle);
/** 仅在用户提供自己的标题之前刷新起始标题。@returns {void} */
function renderDefaultMeetingTitle() {
  if (!meetingTitleEdited) meetingTitle.value = BreviaI18n.defaultMeetingTitle(locale);
}
meetingTitle.addEventListener('input', () => {
  meetingTitleEdited = true;
});
// 会议语言的默认值：界面语言本身就是可识别的会议语言时直接用它。
// auto 的声明默认模型（Parakeet）不覆盖 zh/ja/ko，所以这三个界面必须给出显式语言，
// 否则默认会议会被路由到不支持该语言的模型。
const defaultMeetingLanguage = () => ({ zh: 'zh', ja: 'ja', ko: 'ko' })[locale] || 'auto';
/** 入口和模型库共用图标。识别引擎用不同的声音符号，同系列的不同尺寸保持一致。 */
function renderModelSymbol(model, group) {
  const icon =
    group === 'refined'
      ? {
          qwen3: 'waveform',
          whisper: 'voice-waves',
          'nemo-transducer': 'voice-stream',
          'nemotron-asr': 'voice-signal',
          fireredasr2: 'voice-mic',
        }[model.kind] || 'voice-curve'
      : {
          vad: 'voice-activity',
          diarization: 'speakers',
          'speaker-embedding': 'voiceprint',
          summary: 'summary-text',
          translation: 'translate',
        }[group] || 'model';
  return `<span class="model-symbol" data-symbol="${icon}" aria-hidden="true">${interfaceIcon(icon)}</span>`;
}
/** 渲染准备页的识别模型控件。 */
function prepareModelControl(language, refinedModel, modelOptions) {
  if (!modelOptions.length) return '';
  const words = (asrCopy.prepare || {})[locale] || (asrCopy.prepare || {}).en || {};
  return `<label class="prepare-model-select">${escapeHtml(words.modelLabel || t('识别模型'))}${desktopSelect('refined-model', refinedModel, modelOptions)}</label>`;
}
// 选择模型和下载模型是两个独立操作，下载不改变当前会议的首选项。
function setupPrepareModels() {
  const menu = prepareForm.querySelector('.prepare-model-select .flow-select-options');
  if (!menu) return;
  menu.setAttribute('role', 'group');
  menu.setAttribute('aria-label', t('识别模型'));
  menu.parentElement.querySelector('.flow-select-toggle').removeAttribute('aria-haspopup');
  for (const choice of [...menu.children]) {
    const id = choice.dataset.value;
    const model = modelCatalog.find((item) => item.id === id);
    if (!model) continue;
    const row = document.createElement('div');
    row.className = 'prepare-model-row';
    choice.before(row);
    choice.dataset.label = model.name;
    choice.setAttribute('role', 'button');
    choice.removeAttribute('aria-selected');
    choice.querySelector('span').textContent = model.name;
    const size = document.createElement('small');
    size.textContent = formatBytes(model.size_bytes || 0);
    choice.append(size);
    choice.insertAdjacentHTML('afterbegin', renderModelSymbol(model, 'refined'));
    const action = document.createElement('button');
    action.type = 'button';
    action.dataset.prepareDownload = id;
    row.append(choice, action);
    updatePrepareDownload(action, model);
  }
}
function updatePrepareDownload(button, model) {
  const id = model.id;
  const progress = modelDownloads.get(id);
  const installed = modelPaths.has(id);
  const busy = progress && !installed && !progress.error && !progress.cancelled && !progress.paused;
  const label = t(
    installed
      ? '已安装'
      : progress?.error
        ? '重试'
        : progress?.paused
          ? '继续'
          : busy
            ? '暂停'
            : '下载',
  );
  const percent =
    busy && progress.total
      ? Math.min(100, Math.round((progress.received * 100) / progress.total)) + '%'
      : '';
  const icon = installed ? 'check' : busy ? 'pause' : progress?.paused ? 'play' : 'download';
  if (button.dataset.icon !== icon) {
    button.innerHTML = interfaceIcon(icon) + '<span></span>';
    button.dataset.icon = icon;
  }
  button.querySelector('span').textContent = percent || label;
  button.disabled = installed || !!progress?.cancelling;
  button.title =
    label + ' · ' + model.name + (progress?.error ? ' · ' + userFacingError(progress.error) : '');
  button.setAttribute('aria-label', button.title);
}
function refreshPrepareDownload(id) {
  const button = prepareForm.querySelector('[data-prepare-download="' + CSS.escape(id) + '"]');
  const model = button && modelCatalog.find((item) => item.id === id);
  if (model) updatePrepareDownload(button, model);
}
async function togglePrepareDownload(button) {
  const id = button.dataset.prepareDownload;
  const progress = modelDownloads.get(id);
  try {
    if (progress && !progress.paused && !progress.error && !progress.cancelled)
      await window.brevia.models.pause({ model_id: id });
    else await downloadRequiredModel(id);
  } catch (error) {
    showToast(userFacingError(error.message), undefined, 'error');
  }
  refreshPrepareDownload(id);
}
function renderPrepareSelects(
  refinedModelOverride,
  values = Object.fromEntries(new FormData(prepareForm)),
) {
  const workspaceOptions = [
    ['', t('公开工作区')],
    ...workspaces.map((ws) => [ws.id, ws.name]),
    ['__new_workspace__', `+ ${t('新建工作区')}`],
  ];
  const workspaceValue =
    values['meeting-workspace'] === '__new_workspace__'
      ? activeWorkspaceId
      : (values['meeting-workspace'] ?? activeWorkspaceId);
  // 已打开的准备页和后台标签都保留原归属，失效时必须明确重选，不能回落到公开工作区。
  const missingWorkspace =
    workspaceValue && !workspaceOptions.some(([id]) => id === workspaceValue);
  if (missingWorkspace) workspaceOptions.unshift([workspaceValue, t('工作区已不存在，请重新选择')]);
  const language = values['meeting-language'] || defaultMeetingLanguage();
  // 手动选择已按语言保存；不能把上一种语言的自动默认值当作当前语言的偏好。
  const modelOptions = refinedModelOptions(language);
  const refinedModel = refinedModelOverride || defaultRefinedModelId(language);
  // 模型清单要等后端 initialize 返回；在那之前不渲染这一格，避免出现空白的禁用下拉。
  const modelLabel = prepareModelControl(language, refinedModel, modelOptions);
  prepareForm.querySelector('.form-grid').innerHTML =
    `<label>${t('工作区')}${desktopSelect('meeting-workspace', workspaceValue, workspaceOptions)}</label><label>${t('会议语言')}${desktopSelect('meeting-language', language, BreviaI18n.languageOptions(locale, t, true))}</label><label>${t('译文目标')}${desktopSelect('translation-target', values['translation-target'] || '', BreviaI18n.languageOptions(locale, t))}</label><label>${t('预期说话人数')}${desktopSelect('meeting-speakers', values['meeting-speakers'] || '-1', [['-1', t('自动检测')], ...Array.from({ length: 10 }, (_, i) => [String(i + 1), String(i + 1)])])}</label>${modelLabel}`;
  if (missingWorkspace)
    prepareForm.querySelector('[data-flow-select-choice="meeting-workspace"]').disabled = true;
  // 下载模型完成时会刷新选项，保留浮窗的锚点以免清空模板草稿。
  const openTemplate = prepareForm
    .querySelector('[data-prepare-prompts][aria-expanded=true]')
    ?.closest('label');
  setupPrepareModels();
  const processing = prepareForm.querySelector('[data-prepare-processing]');
  processing.replaceChildren();
  const extraSettings = prepareForm.querySelector('[data-prepare-extra-settings]');
  extraSettings.replaceChildren();
  const translationMount = prepareForm.querySelector('.compose-translation');
  translationMount.replaceChildren();
  if (prepareView.dataset.mode === 'import') {
    prepareForm
      .querySelector('.form-grid')
      .insertAdjacentHTML(
        'beforeend',
        meetingDateControl(
          values['meeting-date'],
          values['meeting-date'] || t('会议日期（可留空）'),
          true,
        ),
      );
    updateImportDate();
    prepareForm.querySelectorAll('.form-grid label').forEach((label) => {
      if (
        label.querySelector(
          '[name="translation-target"], [name="refined-model"], [name="meeting-speakers"]',
        )
      )
        processing.append(label);
    });
  }
  if (prepareView.dataset.mode !== 'import') {
    prepareForm.querySelectorAll('.form-grid label').forEach((label) => {
      if (
        label.querySelector(
          '[name="refined-model"], [name="meeting-speakers"], [name="translation-target"]',
        )
      )
        (label.querySelector('[name="translation-target"]')
          ? translationMount
          : extraSettings
        ).append(label);
    });
  }
  const templateHost = prepareView.dataset.mode === 'import' ? processing : extraSettings;
  if (openTemplate) templateHost.append(openTemplate);
  else templateHost.insertAdjacentHTML('beforeend', promptSettings.prepareControl(values));
  prepareForm.querySelector('.prepare-processing').hidden = prepareView.dataset.mode !== 'import';
  renderCaptureMode();
  const importing = prepareView.dataset.mode === 'import';
  prepareView.querySelector('h1').textContent = t(importing ? '导入本地音频' : '新建会议');
  prepareView.querySelector('[data-prepare-description]').textContent = t(
    importing
      ? '导入会议录音，在电脑上转写和整理。'
      : '设置会议信息并选择录制来源，开始记录你的会议。',
  );
  prepareForm.querySelector('.primary-action').innerHTML = importing
    ? `${interfaceIcon('upload')}${escapeHtml(t('导入录音'))}`
    : `${interfaceIcon('record')}${escapeHtml(t('开始录制'))}`;
  importRecording.querySelector('.import-recording-label').textContent =
    locale === 'zh' ? '导入音频' : t('导入本地音频');
  importRecording.title = t('导入本地音频');
  if (activeView === 'prepare') {
    crumb.textContent = importing ? t('导入录音') : catalog[locale].views.prepare;
    updateDocumentTitle();
  }
  agendaField.placeholder = t('补充会议背景、目标或术语，帮助 AI 理解讨论内容…');
  agendaField.setAttribute('aria-label', agendaField.placeholder);
  agendaField.title = t('最多 2000 字。使用在线模型时，背景会随本场纪要或 AI 笔记请求发送。');

  const icons = {
    'meeting-workspace': 'folder',
    'meeting-language': 'globe',
    'translation-target': 'translate',
    'refined-model': 'recognition-model',
    'meeting-speakers': 'person',
    'summary-template': 'prompt-template',
  };
  for (const [key, icon] of Object.entries(icons)) {
    const field = prepareForm.querySelector('[name="' + key + '"]')?.closest('label');
    if (!field || field === openTemplate) continue;
    const button = field.querySelector('.flow-select-toggle');
    if (key !== 'translation-target' && key !== 'summary-template')
      button.title = field.firstChild.textContent.trim();
    if (key === 'refined-model') {
      button.title += ' · ' + button.firstChild.nodeValue;
      button.firstChild.nodeValue = button.firstChild.nodeValue.split(' · ')[0];
    }
    field.insertAdjacentHTML('afterbegin', interfaceIcon(icon));
  }
}
const CAPTURE_MODES = new Set(['mic', 'system', 'both', 'phone']);
let currentCaptureMode = 'both';
let selectedPhoneDeviceId = '';
let capturePhones = [];
let phonePreviewDeviceId = null;
let phonePreviewLevel = null;
let phonePreviewTimer;
let phonePreviewPolling = false;
function syncPhonePreview() {
  const deviceId =
    activeView === 'prepare' &&
    prepareView.dataset.mode !== 'import' &&
    currentCaptureMode === 'phone' &&
    selectedPhoneDevice()?.captureReady &&
    !prepareForm.querySelector('.primary-action').classList.contains('is-pending')
      ? selectedPhoneDeviceId
      : null;
  if (deviceId === phonePreviewDeviceId) return;
  phonePreviewDeviceId = deviceId;
  phonePreviewLevel = null;
  clearInterval(phonePreviewTimer);
  if (!window.brevia?.mobile?.previewCapture) return;
  if (!deviceId) {
    void window.brevia.mobile.previewCapture({ device_id: null }).catch(() => {});
    return;
  }
  const poll = async () => {
    if (phonePreviewPolling) return;
    phonePreviewPolling = true;
    try {
      const meter = await window.brevia.mobile.previewCapture({ device_id: deviceId });
      if (phonePreviewDeviceId !== deviceId) return;
      phonePreviewLevel = meter.level;
    } catch (_) {
      if (phonePreviewDeviceId === deviceId) phonePreviewLevel = null;
    } finally {
      phonePreviewPolling = false;
    }
    if (phonePreviewDeviceId === deviceId) renderPrepareAudioSources();
  };
  phonePreviewTimer = setInterval(() => void poll(), 250);
  void poll();
}
function selectedPhoneDevice() {
  return capturePhones.find((device) => device.id === selectedPhoneDeviceId);
}
function updateCapturePhones(devices) {
  const phones = devices
    .filter((device) => device.connected)
    .map(({ id, name, captureReady }) => ({ id, name, captureReady }));
  if (JSON.stringify(phones) === JSON.stringify(capturePhones)) return;
  capturePhones = phones;
  if (!selectedPhoneDeviceId)
    selectedPhoneDeviceId = (phones.find((device) => device.captureReady) || phones[0])?.id || '';
  renderCaptureMode();
}
function captureModeInputs(mode = currentCaptureMode) {
  return {
    mic: mode === 'mic' || mode === 'both',
    system: mode === 'system' || mode === 'both',
    ...(mode === 'phone' ? { phone: selectedPhoneDeviceId } : {}),
  };
}
function captureModeSelect(value) {
  const options = [
    ['mic', t('麦克风'), t('适合面对面交流、个人口述'), t('线下会议 · 口述')],
    ['system', t('系统音频'), t('适合网课、视频和电脑播放的音频'), t('网课 · 播客')],
    ['both', t('双轨'), t('适合线上会议，同时收录双方声音'), t('线上会议')],
    ['phone', t('手机麦克风'), t('适合线下会议，用手机近距离收音'), t('线下会议 · 访谈')],
  ];
  const selected = options.find(([mode]) => mode === value) || options[2];
  const icons = { phone: 'phone', system: 'monitor', mic: 'microphone', both: 'waveform' };
  return `<div class="flow-select ui-select capture-mode-select compose-source-switch">${interfaceIcon(icons[selected[0]])}<button class="flow-select-toggle ui-select-trigger" data-flow-select-toggle type="button" aria-expanded="false">${escapeHtml(selected[1])}<span class="select-chevron">${interfaceIcon('chevron-down')}</span></button><input type="hidden" name="capture-mode" value="${escapeHtml(selected[0])}" /><div class="flow-select-options ui-select-list bv-menu" hidden role="radiogroup" aria-label="${escapeHtml(t('录制来源'))}">${options.map(([mode, label, scene, tag]) => `<button type="button" class="bv-btn bv-btn-ghost" role="radio" aria-checked="${mode === selected[0]}" data-flow-select-choice="capture-mode" data-value="${mode}" data-label="${escapeHtml(label)}" title="${escapeHtml(scene)}"><span class="compose-source-label">${interfaceIcon(icons[mode])}<span>${escapeHtml(label)}</span></span><small class="compose-source-scene">${escapeHtml(tag)}</small></button>`).join('')}</div></div>`;
}
function renderPhoneDeviceOptions() {
  const mount = prepareForm.querySelector('#phone-device-mount');
  const options = capturePhones.map((device) => [
    device.id,
    device.name,
    t(device.captureReady ? '已连接' : '未就绪'),
  ]);
  if (selectedPhoneDeviceId && !selectedPhoneDevice())
    options.unshift([selectedPhoneDeviceId, t('设备已断开'), t('未就绪')]);
  if (!options.length) options.push(['', t('尚未连接设备')]);
  mount.innerHTML = desktopSelect(
    'phone-device',
    selectedPhoneDeviceId,
    options,
    false,
    !capturePhones.length,
  );
  mount.querySelectorAll('[data-flow-select-choice]').forEach((option) => {
    option.disabled = !capturePhones.find((device) => device.id === option.dataset.value)
      ?.captureReady;
  });
}
function renderCaptureMode(value = currentCaptureMode) {
  const mount = prepareForm.querySelector('#capture-mode-mount');
  if (!mount) return;
  currentCaptureMode = CAPTURE_MODES.has(value) ? value : 'both';
  mount.innerHTML = captureModeSelect(currentCaptureMode);
  prepareView.querySelector('[data-prepare-source-description]').textContent = t(
    {
      mic: '适合面对面交流、个人口述',
      system: '适合网课、视频和电脑播放的音频',
      both: '适合线上会议，同时收录双方声音',
      phone: '适合线下会议，用手机近距离收音',
    }[currentCaptureMode],
  );
  const inputs = captureModeInputs();
  const micSetting = prepareForm.querySelector('#mic-device-setting');
  if (micSetting) micSetting.hidden = !inputs.mic;
  prepareForm.querySelector('#phone-device-setting').hidden = currentCaptureMode !== 'phone';
  renderPhoneDeviceOptions();
  const phoneReady = selectedPhoneDevice()?.captureReady;
  const hint = prepareForm.querySelector('#capture-mode-hint');
  hint.hidden = currentCaptureMode !== 'phone' || phoneReady || !selectedPhoneDevice();
  hint.textContent = hint.hidden ? '' : t('手机端未就绪，请打开或更新 Brevia');
  const submit = prepareForm.querySelector('.primary-action');
  submit.disabled =
    submit.classList.contains('is-pending') ||
    (prepareView.dataset.mode !== 'import' && currentCaptureMode === 'phone' && !phoneReady);
  syncPhonePreview();
  renderPrepareAudioSources();
  // 仅在准备页内预览麦克风；启动或首页重绘不应采集声音。
  if (activeView !== 'prepare' || prepareView.dataset.mode === 'import') return;
  if (inputs.mic) void refreshPrepareAudioSources().then(previewMicrophone);
  else void breviaClient?.stopPreview();
}
function selectCurrentWorkspaceForMeeting(workspaceId = activeWorkspaceId) {
  const workspace = prepareForm.querySelector('[name="meeting-workspace"]');
  if (workspace) workspace.value = workspaceId;
  renderPrepareSelects();
}
function setPrepareMode(mode, workspaceId, values, capture = 'both') {
  currentCaptureMode = capture;
  if (activeView !== 'prepare') promptSettings.resetPrepared();
  prepareView.dataset.mode = mode;
  prepareForm.querySelector('.audio-import').hidden = mode !== 'import';
  if (mode === 'import') void breviaClient?.stopPreview();
  if (values) renderPrepareSelects(values['refined-model'], values);
  else selectCurrentWorkspaceForMeeting(workspaceId);
  const error = prepareForm.querySelector('[data-prepare-error]');
  error.hidden = true;
  error.textContent = '';
}
const DEFAULT_REFINED_MODEL_ID = 'funasr-nano-int8';
const languageModelDefaults = {
  zh: { segmentation: 'pyannote-segmentation-3.0' },
  yue: { segmentation: 'pyannote-segmentation-3.0' },
  en: { segmentation: 'pyannote-segmentation-3.0' },
  default: { segmentation: 'pyannote-segmentation-3.0' },
};
const preferredModelsForLanguage = (language) =>
  languageModelDefaults[language] || languageModelDefaults.default;
// 以下这些函数是对 model-selection.js 的薄包装：把模块级状态（清单、已安装路径、当前
// 语言环境与文案）显式传进去。规则本身不在这里，避免"同一套判断在两处各写一遍"。
const MULTILINGUAL_MODEL_KINDS = modelSelection.MULTILINGUAL_MODEL_KINDS;
const modelSupportsLanguage = (model, language) =>
  modelSelection.modelSupportsLanguage(model, language);

/** 可选的整句识别模型，按清单的 refined_priority 排序。@returns {object[]} */
function refinedModels() {
  return modelSelection.selectableRefinedModels(modelCatalog);
}
/** 该语言可用（含未安装）的整句识别模型。@param {string} language 会议语言。@returns {object[]} */
function refinedModelsForLanguage(language) {
  return modelSelection.refinedModelsForLanguage(modelCatalog, language);
}
/** 清单声明的该语言默认识别模型 id。@param {string} language 会议语言。@returns {string|undefined} */
function manifestDefaultRefinedModelId(language) {
  return modelSelection.declaredDefaultModelId(modelCatalog, language);
}
/** 该语言的首选识别模型：用户偏好 → 清单声明 → 已安装的同语言模型。
 * @param {string} language 会议语言。@returns {string} 模型 id。 */
function defaultRefinedModelId(language) {
  return modelSelection.defaultRefinedModelId({
    catalog: modelCatalog,
    language,
    installed: modelPaths,
    preferredId: preferredModelForLanguage(language),
    fallbackId: DEFAULT_REFINED_MODEL_ID,
  });
}
/** 组装识别模型下拉选项（第三项是本语言的推荐角标）。@param {string} language 会议语言。
 * @returns {Array<[string, string, string]>} */
function refinedModelOptions(language) {
  const labels = modelLabels[locale] || modelLabels.en;
  return modelSelection.refinedModelOptions({
    catalog: modelCatalog,
    language,
    installed: modelPaths,
    downloadWord: labels.download,
    recommendedWord: (asrCopy.recommended || {})[locale] || (asrCopy.recommended || {}).en || '',
    formatSize: formatBytes,
  });
}
// 用户显式改选的识别模型偏好，按会议语言分别记（跨语言的首选没有意义）。
// 只有用户在准备页主动改选时才写入；系统按语言做的回退不写——否则回退值会静默
// 覆盖偏好（设计文档 §5.1）。key 用单一映射，缺省即无偏好。
const PREFERRED_MODEL_KEY = 'brevia-preferred-refined-model';
function preferredModelMap() {
  try {
    return JSON.parse(localStorage.getItem(PREFERRED_MODEL_KEY) || '{}') || {};
  } catch {
    return {};
  }
}
function rememberPreferredModel(modelId, language) {
  if (!modelId) return;
  const map = preferredModelMap();
  // 语言未知时按当前会议语言记，保证同一语言下次开会能命中。
  const key =
    language ||
    prepareForm.querySelector('[name="meeting-language"]')?.value ||
    defaultMeetingLanguage();
  map[key] = modelId;
  try {
    localStorage.setItem(PREFERRED_MODEL_KEY, JSON.stringify(map));
  } catch {
    /* 忽略存储失败。 */
  }
}
/** 该语言下用户显式选过的模型；若它已不适用（不支持该语言或已被删除）则返回 null。 */
function preferredModelForLanguage(language) {
  const modelId = preferredModelMap()[language];
  if (!modelId) return null;
  return modelSelection.compatibleRefinedModelId(modelCatalog, modelId, language || 'auto');
}
function applyLanguageModelDefaults(language) {
  const models = preferredModelsForLanguage(language);
  Object.assign(prepareForm.dataset, {
    segmentationModel: models.segmentation,
    vadModel: 'silero-vad',
  });
}
if (breviaClient) {
  breviaClient.onCaptureError = (error) => {
    showToast(t(error.message), undefined, 'error');
    document.querySelector('#end-meeting').click();
  };
  breviaClient.onLevel = (track, level) => {
    if (meetingActive) {
      desktopLevel = Math.max(0, Math.min(1, level));
      desktopLevelAt = Date.now();
      if (window.brevia?.desktop && Date.now() - desktopLevelSentAt >= 80) {
        desktopLevelSentAt = Date.now();
        void window.brevia.desktop
          .publishLevel({ meetingId: breviaClient.state.meeting.id, level: desktopLevel })
          .catch(() => {});
      }
    }
    if (track !== 'mic') return;
    if (activeView === 'prepare' && captureModeInputs().mic) sampleInput(level);
    document.querySelectorAll('[data-onboarding-mic-level]').forEach((meter) => {
      meter.style.setProperty('--level', Math.max(0, Math.min(1, level)));
    });
  };
  // 恢复用户上次选择的麦克风设备(若有)。
  if (savedMicDeviceId()) breviaClient.setMicDevice(savedMicDeviceId());
}
// 输入事件的频率取决于采集设备。用逐帧跟随的包络传播波形，固定节点不参与重排。
const inputWave = prepareForm.querySelector('#mic-level');
const waveSamples = Array.from({ length: 13 }, () =>
  inputWave.appendChild(document.createElement('i')),
);
const waveValues = new Float32Array(waveSamples.length);
const reducedWave = matchMedia('(prefers-reduced-motion: reduce)');
let waveFrame = 0,
  waveTime = 0,
  signalTime = 0,
  inputPeak = 0;
function drawInputWave(now) {
  waveFrame = 0;
  if (
    document.hidden ||
    activeView !== 'prepare' ||
    prepareView.dataset.mode !== 'record' ||
    inputWave.hidden
  )
    return sampleInput(0, true);
  const dt = Math.min(64, Math.max(1, now - waveTime));
  waveTime = now;
  if (now - signalTime > 135) inputPeak = 0;
  let moving = false;
  for (let i = 0; i < waveSamples.length; i++) {
    const target = i === waveSamples.length - 1 ? inputPeak : waveValues[i + 1];
    const speed = i === waveSamples.length - 1 ? (target > waveValues[i] ? 27 : 70) : 34;
    const value = waveValues[i] + (target - waveValues[i]) * (1 - Math.exp(-dt / speed));
    waveValues[i] = value < 0.002 ? 0 : value;
    if (waveValues[i]) moving = true;
    waveSamples[i].style.setProperty('--sample', waveValues[i].toFixed(3));
  }
  if (moving || inputPeak) waveFrame = requestAnimationFrame(drawInputWave);
}
function sampleInput(level, reset = false) {
  const sample = reset ? 0 : Math.max(0, Math.min(1, level || 0));
  inputWave.style.setProperty('--level', sample);
  if (reset || reducedWave.matches) {
    cancelAnimationFrame(waveFrame);
    waveFrame = inputPeak = 0;
    waveValues.fill(0);
    waveSamples.forEach((bar, i) =>
      bar.style.setProperty('--sample', i < Math.sqrt(sample) * waveSamples.length ? 0.6 : 0),
    );
    return;
  }
  signalTime = performance.now();
  inputPeak = Math.sqrt(sample);
  if (!waveFrame && inputPeak) {
    waveTime = signalTime - 16;
    waveFrame = requestAnimationFrame(drawInputWave);
  }
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) sampleInput(0, true);
});
function setSourceBadge(labelEl, hintEl, { ok, text, hint }) {
  if (labelEl) {
    if (labelEl.textContent !== text) labelEl.textContent = text;
    labelEl.dataset.tone = ok ? 'ok' : 'warn';
    labelEl.closest('strong').title = text;
  }
  if (hintEl) {
    hintEl.textContent = hint || '';
    hintEl.hidden = !hint;
  }
}
/** 根据系统权限状态刷新录制前页的录音源（麦克风 / 系统音频）状态。@returns {void} */
function renderPrepareAudioSources() {
  const status = permissionStatus || {};
  const inputs = captureModeInputs();
  const micReady = status.microphone === 'granted';
  const systemReady = status.systemAudioSupported !== false && systemAudioAllowed(status);
  const phone = currentCaptureMode === 'phone';
  const sourceLabel = document.querySelector('#mic-input-state > b');
  const sourceText = t(phone ? '手机麦克风' : '麦克风');
  if (sourceLabel.textContent !== sourceText) sourceLabel.textContent = sourceText;
  document.querySelector('#mic-input-state').hidden = !inputs.mic && !phone;
  document.querySelector('#system-input-state').hidden = !inputs.system;
  prepareForm.dataset.source = currentCaptureMode;
  const meter = document.querySelector('#mic-level');
  meter.setAttribute('aria-label', `${t(phone ? '手机麦克风' : '麦克风')} ${t('音量')}`);
  const ready = phone ? phonePreviewLevel != null : micReady && inputs.mic;
  const source = phone ? selectedPhoneDeviceId : selectedMicDeviceId();
  if (meter.dataset.source !== source || !ready) sampleInput(0, true);
  meter.dataset.source = source;
  meter.dataset.ready = String(ready);
  if (phone && ready) sampleInput(phonePreviewLevel);
  setSourceBadge(document.querySelector('#mic-input-label'), null, {
    ok: phone ? phonePreviewLevel != null : micReady && inputs.mic,
    text: phone
      ? t(
          phonePreviewLevel != null
            ? '输入良好'
            : selectedPhoneDevice()?.captureReady
              ? '未检测'
              : '未就绪',
        )
      : inputs.mic
        ? micReady
          ? t('输入良好')
          : t('未就绪')
        : t('未启用'),
  });
  setSourceBadge(document.querySelector('#system-input-label'), null, {
    ok:
      inputs.system &&
      (systemReady ||
        (status.screen === 'unknown' &&
          screenProbe === true &&
          status.systemAudioSupported !== false)),
    text: inputs.system
      ? systemReady
        ? t('已连接')
        : status.screen === 'unknown' && status.systemAudioSupported !== false
          ? t(unknownScreenLabel())
          : t('未就绪')
      : t('未启用'),
  });
  const systemLabel = document.querySelector('#system-input-label');
  const micLabel = document.querySelector('#mic-input-label');
  const sourceButton = prepareForm.querySelector('.compose-source-switch .flow-select-toggle');
  if (sourceButton)
    sourceButton.title = [
      (inputs.mic || phone) && sourceText + ' · ' + micLabel.textContent,
      inputs.system && t('系统音频') + ' · ' + systemLabel.textContent,
    ]
      .filter(Boolean)
      .join(' / ');
  if (!phone) renderMicDeviceOptions();
  updateRouteLabels();
  const permission = prepareForm.querySelector('.compose-permission');
  permission.hidden =
    prepareView.dataset.mode === 'import' ||
    !inputs.mic ||
    micReady ||
    !window.brevia?.permissions ||
    !status.microphone;
  meter.hidden = !permission.hidden;
  if (!permission.hidden) {
    const denied = ['denied', 'restricted'].includes(status.microphone);
    const button = permission.querySelector('button');
    const pending = permissionRequests.has('microphone');
    const label = t(denied ? '设置' : '授权');
    const hint = t(pending ? '正在请求权限…' : denied ? '打开系统设置' : '申请权限');
    button.disabled = pending;
    button.setAttribute('aria-label', t('麦克风') + ' · ' + hint);
    button.title = denied
      ? hint + ' · ' + permissionSettingsPath('microphone')
      : t('麦克风') + ' · ' + hint;
    button.innerHTML = pending
      ? '<i class="button-spinner" aria-hidden="true"></i>'
      : interfaceIcon('mic-off') +
        (label.length <= 5 ? '<span>' + escapeHtml(label) + '</span>' : '');
    prepareForm.querySelector('#capture-mode-hint').hidden = true;
  }
}
/** 拉取最新权限状态并刷新录音前页的录音源显示。@returns {Promise<void>} */
async function refreshPrepareAudioSources() {
  if (window.brevia?.permissions?.status) {
    const status = await window.brevia.permissions.status().catch(() => permissionStatus);
    if (status) permissionStatus = status;
  }
  renderPrepareAudioSources();
  if (permissionStatus?.microphone === 'granted' && captureModeInputs().mic)
    await refreshMicDevices();
}
prepareForm.querySelector('.compose-permission button').addEventListener('click', async () => {
  if (permissionRequests.has('microphone')) return;
  permissionRequests.add('microphone');
  renderPrepareAudioSources();
  try {
    if (['denied', 'restricted'].includes(permissionStatus?.microphone))
      await window.brevia.permissions.openMicrophoneSettings();
    else await requestPermissionAccess('microphone');
  } catch (error) {
    showToast(userFacingError(error.message), undefined, 'error');
  } finally {
    permissionRequests.delete('microphone');
    await refreshPrepareAudioSources();
    void previewMicrophone();
  }
});
async function previewMicrophone() {
  if (
    !breviaClient ||
    activeView !== 'prepare' ||
    prepareView.dataset.mode === 'import' ||
    ['not-determined', 'denied', 'restricted'].includes(permissionStatus?.microphone) ||
    !captureModeInputs().mic
  )
    return;
  try {
    const fellBack = await breviaClient.previewMic();
    if (captureModeInputs().mic) prepareForm.querySelector('#capture-mode-hint').hidden = true;
    if (fellBack) {
      // 所选设备在预览时已断开(如拔出耳机),已回退到系统默认。
      // 重新枚举并同步下拉、持久化与后端采集,避免继续指向已失效的设备。
      await refreshMicDevices();
    }
  } catch (error) {
    const hint = prepareForm.querySelector('#capture-mode-hint');
    if (!captureModeInputs().mic) return;
    await refreshPrepareAudioSources();
    if (
      hint &&
      captureModeInputs().mic &&
      prepareForm.querySelector('.compose-permission').hidden
    ) {
      hint.textContent = userFacingError(error.message);
      hint.hidden = false;
    }
  }
}
const MIC_DEVICE_KEY = 'brevia-mic-device';
/** 读取用户保存的麦克风设备 id(空串表示系统默认)。@returns {string} */
function savedMicDeviceId() {
  try {
    return localStorage.getItem(MIC_DEVICE_KEY) || '';
  } catch {
    return '';
  }
}
/** 持久化所选麦克风设备 id。@param {string} deviceId 设备 id 或空串表示系统默认。@returns {void} */
function saveMicDeviceId(deviceId) {
  try {
    localStorage.setItem(MIC_DEVICE_KEY, deviceId || '');
  } catch {
    /* 忽略存储失败。 */
  }
}
/** 录制前页当前选中的麦克风设备 id(空串表示系统默认),来自自定义 flow-select 的隐藏字段。@returns {string} */
function selectedMicDeviceId() {
  return prepareForm.querySelector('[name="mic-device"]')?.value || '';
}
/** 缓存的麦克风设备列表,用于重建下拉选项。@type {Array<{deviceId:string,label:string}>} */
let cachedMicDevices;
let draftMicDevice;
let micDeviceRequest = 0;
/** 构建麦克风设备下拉的选项数组(首个为「系统默认」)。@returns {Array<[string,string]>} */
function micDeviceOptions() {
  return [
    ['', t('系统默认')],
    ...(cachedMicDevices || []).map((device) => [device.deviceId, device.label || t('麦克风设备')]),
  ];
}
/** 就地重建麦克风设备下拉:更新选项与选中标签,保留展开/收起状态;若已选设备断开则回退到系统默认。@returns {void} */
function renderMicDeviceOptions(deviceId) {
  const mount = prepareForm.querySelector('#mic-device-mount');
  if (!mount) return;
  if (deviceId !== undefined) draftMicDevice = deviceId;
  const saved = savedMicDeviceId();
  if (saved && cachedMicDevices && !cachedMicDevices.some((device) => device.deviceId === saved))
    saveMicDeviceId('');
  const options = micDeviceOptions();
  const flow = mount.querySelector('.flow-select');
  if (!flow) {
    mount.innerHTML = desktopSelect('mic-device', savedMicDeviceId(), options);
  } else {
    const previous = draftMicDevice ?? (flow.querySelector('input').value || savedMicDeviceId());
    const current = options.some(([value]) => value === previous) ? previous : options[0][0];
    const template = document.createElement('template');
    template.innerHTML = desktopSelect('mic-device', current, options);
    flow
      .querySelector('.flow-select-options')
      .replaceChildren(...template.content.querySelector('.flow-select-options').childNodes);
    const label = options.find(([value]) => value === current)?.[1] || options[0][1];
    flow.querySelector('.flow-select-toggle').firstChild.nodeValue = label;
    flow.querySelector('input').value = current;
  }
  if (cachedMicDevices) draftMicDevice = selectedMicDeviceId();
  breviaClient?.setMicDevice(draftMicDevice ?? savedMicDeviceId());
}
/** 重新枚举系统麦克风设备并重建下拉。@returns {Promise<void>} */
async function refreshMicDevices() {
  const request = ++micDeviceRequest;
  const devices = await breviaClient?.listMicrophones().catch(() => undefined);
  if (!devices || request !== micDeviceRequest) return;
  cachedMicDevices = devices;
  renderMicDeviceOptions();
  updateRouteLabels();
}
/** 用户切换麦克风设备后:持久化选择,停止旧预览并立即用新设备重测。@returns {Promise<void>} */
async function onMicDeviceChange() {
  const deviceId = selectedMicDeviceId();
  draftMicDevice = deviceId;
  saveMicDeviceId(deviceId);
  breviaClient?.setMicDevice(deviceId);
  await breviaClient?.stopPreview();
  await previewMicrophone();
}
let refinementMeetingTitle = '';
let refinementBusyMeetingId = null;
let refinementCardDismissed = false;
function refinementTitle(meetingId) {
  return currentMeetingDetail?.id === meetingId
    ? currentMeetingDetail.title
    : breviaClient?.state.meeting?.id === meetingId
      ? breviaClient.state.meeting.title
      : uiData.meetings.find((meeting) => meeting.id === meetingId)?.title || '';
}
function showRefinementProgress(
  completed = 0,
  total = 0,
  meetingTitle = refinementMeetingTitle,
  meetingId,
  stage,
) {
  clearTimeout(refinementDismissTimer);
  if (meetingId) refinementCardDismissed = false;
  if (refinementCardDismissed) return;
  refinementMeetingTitle = meetingTitle;
  const copy = { title: t('正在精修'), waiting: t(stage || '准备中') };
  const previous =
    !meetingId && refinementCard.dataset.complete !== 'true'
      ? Number(refinementCard.dataset.completed || 0) /
        Math.max(1, Number(refinementCard.dataset.total || 0))
      : 0;
  const ratio = Math.max(previous, total ? Math.min(0.99, Math.max(0, completed / total)) : 0);
  revealTaskCard(refinementCard);
  refinementCard.querySelector('p').textContent = copy.title;
  let target = refinementCard.querySelector('.task-target');
  if (!target) {
    target = document.createElement('span');
    target.className = 'task-target';
    refinementCard.querySelector('.task-card-heading').after(target);
  }
  target.textContent = refinementMeetingTitle || '';
  refinementCard.querySelector('.task-card-heading').title = refinementMeetingTitle || copy.title;
  refinementPercent.innerHTML = renderTaskProgressLabel(
    refinementMeetingTitle || copy.waiting,
    total ? Math.round(ratio * 100) : undefined,
  );
  refinementPercent.title = copy.waiting;
  refinementBar.style.transform = `scaleX(${ratio})`;
  Object.assign(refinementCard.dataset, {
    completed: ratio * 100,
    total: 100,
    stage: stage || '',
    complete: 'false',
  });
  syncTaskCardStack(refinementCard);
  if (meetingId) setTaskCardTask(refinementCard, 'meeting.refine', meetingId);
}
let refinementDismissTimer;
function showRefinementComplete() {
  clearTimeout(refinementDismissTimer);
  if (refinementCardDismissed) {
    refinementCardDismissed = false;
    return;
  }
  revealTaskCard(refinementCard);
  const title = t('会后精修已完成');
  refinementCard.querySelector('p').textContent = refinementMeetingTitle
    ? `${title} - ${refinementMeetingTitle}`
    : title;
  refinementPercent.textContent = '100%';
  refinementBar.style.transform = 'scaleX(1)';
  Object.assign(refinementCard.dataset, { completed: 100, total: 100, complete: 'true' });
  syncTaskCardStack(refinementCard);
  finishTaskCard(refinementCard);
  refinementDismissTimer = setTimeout(hideRefinementProgress, 10000);
}
function hideRefinementProgress(dismissActiveTask = false) {
  if (dismissActiveTask && refinementCard.dataset.complete !== 'true')
    refinementCardDismissed = true;
  dismissTaskCard(refinementCard, () => {
    refinementCard.hidden = true;
    refinementCard.classList.remove('task-card-leave');
  });
}
let summaryDismissTimer;
let translationDismissTimer;
function showTranslationProgress(completed, total, targetLanguage, meetingId) {
  clearTimeout(translationDismissTimer);
  let card = document.querySelector('#translation-progress');
  if (!card) {
    card = document.createElement('aside');
    card.id = 'translation-progress';
    card.className = 'processing-card';
    card.setAttribute('aria-live', 'polite');
    card.innerHTML = `<header class="task-card-heading"><span class="task-kind-icon">${interfaceIcon('translate')}</span><p></p>${taskCardControls()}</header><strong></strong><div class="task-card-progress"><div class="processing-bar" aria-hidden="true"><i></i></div></div>`;
    taskCards.append(card);
    enterTaskCard(card);
  } else if (card.classList.contains('task-card-leave')) enterTaskCard(card);
  const ratio = total ? completed / total : 0;
  card.querySelector('p').textContent = t('正在翻译字幕');
  card.querySelector('strong').innerHTML = renderTaskProgressLabel(
    BreviaI18n.languageName(locale, targetLanguage),
    Math.round(ratio * 100),
  );
  card.querySelector('i').style.transform = `scaleX(${ratio})`;
  Object.assign(card.dataset, { completed, total });
  setTaskCardTarget(card, meetingId);
  syncTaskCardStack(card);
  if (completed === total) translationDismissTimer = setTimeout(() => dismissTaskCard(card), 10000);
}
const summaryTaskCopy = window.BreviaLocaleData.appCopy.summaryTaskCopy;

function summaryTaskLabel(stage) {
  const copy = summaryTaskCopy[locale] || summaryTaskCopy.en;
  return (
    {
      'summary.prepare': copy[1],
      'summary.generating': copy[2],
      'summary.saving': copy[3],
      'summary.verifying': t('正在核对引用'),
      'summary.extracting': t('正在整理片段'),
      'summary.assembling': t('正在汇总纪要'),
      'summary.complete': copy[4],
    }[stage] ||
    stage ||
    t('准备中')
  );
}
// 部分章节在核对时会替换 DOM，保留每条内容的动画起点以免反复播放。
const summaryRevealTimes = new Map();
function revealSummaryUpdates(final = false, root = document.querySelector('#detail-view')) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  // 逐条揭示正文和分支，避免拆字、重排和高频重复标注术语。
  const now = performance.now();
  const counts = new Map();
  for (const selector of [
    '.summary-body :is(li,p,h1,h2,h3,tr)',
    '.detail-cause-rail :is(h4,.evidence-claim)',
  ]) {
    let next = now;
    const entries = root.querySelectorAll(selector);
    const interval = Math.min(72, 780 / Math.max(1, entries.length));
    for (const el of entries) {
      if (
        el.closest('[hidden],.cause-tree-more:not([open]),.summary-body details') ||
        el.matches('li p,td p,th p')
      )
        continue;
      const branch = !!el.closest('.detail-cause-rail');
      // 核对后同一行会多出时间戳和引用状态，不能把整段当作新增正文再隐藏一次。
      const content = el.querySelector('summary strong') || el;
      const text =
        final && !branch
          ? [...content.childNodes]
              .filter((node) => !node.matches?.('.summary-time, .evidence-inline'))
              .map((node) => node.textContent)
              .join('')
          : content.textContent;
      const label = el.tagName + ':' + text.trim();
      const index = counts.get(label) || 0;
      counts.set(label, index + 1);
      const key = label + ':' + index;
      const duration = branch ? 350 : 290;
      let start = summaryRevealTimes.get(key);
      if (start === undefined) {
        start = next;
        next += interval;
        summaryRevealTimes.set(key, start);
      } else if (now >= start + duration || el.getAnimations().length) continue;
      // 连接线按卡片的稳定边界计算，只移动文字，避免动画结束后错位。
      const target = branch ? el.querySelector('.claim-reading') || el : el;
      target.animate(
        [
          { opacity: 0, transform: branch ? 'translateX(-5px)' : 'translateY(5px)' },
          { opacity: 1, transform: 'none' },
        ],
        { duration, delay: start - now, fill: 'backwards', easing: 'cubic-bezier(.2,.7,.3,1)' },
      );
    }
  }
  if (final)
    for (const stamp of root.querySelectorAll(
      '.summary-body .summary-time,.detail-cause-rail .claim-reading small',
    ))
      stamp.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 280, easing: 'ease-out' });
}
// 桌面和手机共用一个后台生成任务。区分每次启动，避免迟到的 IPC 回执关闭下一次任务。
let summaryGeneration = 0;
function syncSummaryGeneration(meetingId) {
  if (!meetingId || meetingId !== currentMeetingDetail?.id) return;
  const summary = uiData.detail.summary;
  summary.generating = summaryGeneratingMeetingId === meetingId;
  summary.progress = summaryDraftProgress;
  summary.waitingModels = appActions.summaryWaitState(meetingId);
  const preview = finalTranscript.querySelector('.summary-preview');
  if (preview && !summary.markdown && !uiData.detail.summaryEditing)
    preview.outerHTML = renderMeetingSummary(summary);
  if (detailActiveTab === 'summary') {
    const header = finalTranscript.querySelector('.detail-content-header');
    if (header) header.outerHTML = renderDetailTabbar();
  }
  syncSummaryFeedback();
}
function syncSummaryPreview(previous) {
  if (currentMeetingDetail?.id !== summaryGeneratingMeetingId) return;
  uiData.detail.summary.progress = summaryDraftProgress;
  const status = finalTranscript.querySelector('[data-summary-stage]');
  const label = summaryProgressText(summaryDraftProgress);
  if (status && status.textContent !== label) status.textContent = label;
  const body = finalTranscript.querySelector('[data-summary-in-progress]');
  if (body && updateSummaryPreview(body, summaryDraftProgress, previous))
    revealSummaryUpdates(false, body);
}
function showSummaryProgress(completed = 0, total = 100, stage = 'summary.prepare', meetingId) {
  clearTimeout(summaryDismissTimer);
  if (meetingId && meetingId !== summaryGeneratingMeetingId) {
    const previous = summaryGeneratingMeetingId;
    summaryGeneration++;
    summaryDraftProgress = undefined;
    summaryRevealTimes.clear();
    summaryGeneratingMeetingId = meetingId;
    if (previous) syncSummaryGeneration(previous);
    syncSummaryGeneration(meetingId);
  }
  let card = document.querySelector('#summary-progress');
  if (!card) {
    card = document.createElement('aside');
    card.id = 'summary-progress';
    card.className = 'processing-card';
    card.setAttribute('aria-live', 'polite');
    card.innerHTML = `<header class="task-card-heading"><span class="task-kind-icon">${interfaceIcon('document')}</span><p></p>${taskCardControls()}</header><strong></strong><div class="task-card-progress"><div class="processing-bar" aria-hidden="true"><i></i></div>${taskPauseControl()}</div>`;
    taskCards.append(card);
    enterTaskCard(card);
  } else if (card.classList.contains('task-card-leave')) enterTaskCard(card);
  const ratio = total ? Math.min(1, completed / total) : 0;
  card.querySelector('p').textContent =
    stage === 'summary.complete' ? summaryTaskLabel(stage) : t('会议纪要');
  card.querySelector('strong').innerHTML = renderTaskProgressLabel(
    summaryTaskLabel(stage),
    total ? Math.round(ratio * 100) : undefined,
  );
  card.querySelector('i').style.transform = `scaleX(${ratio})`;
  Object.assign(card.dataset, { completed, total, stage });
  syncTaskCardStack(card);
  if (meetingId) setTaskCardTask(card, 'summary.generate', meetingId);
}
function hideSummaryProgress() {
  clearTimeout(summaryDismissTimer);
  const meetingId = summaryGeneratingMeetingId;
  summaryDraftProgress = undefined;
  summaryGeneratingMeetingId = undefined;
  summaryRevealTimes.clear();
  syncSummaryGeneration(meetingId);
  dismissTaskCard(document.querySelector('#summary-progress'));
}
function showSummaryComplete() {
  showSummaryProgress(100, 100, 'summary.complete');
  finishTaskCard(document.querySelector('#summary-progress'));
  summaryDismissTimer = setTimeout(hideSummaryProgress, 10000);
}
function refreshLocalizedTaskCards() {
  if (!refinementCard.hidden) {
    const title = refinementCard.dataset.complete === 'true' ? t('会后精修已完成') : t('正在精修');
    refinementCard.querySelector('p').textContent = refinementMeetingTitle
      ? `${title} - ${refinementMeetingTitle}`
      : title;
    const stage = t(refinementCard.dataset.stage || '准备中');
    refinementPercent.innerHTML = renderTaskProgressLabel(
      refinementMeetingTitle || stage,
      refinementCard.dataset.total === '0'
        ? undefined
        : Math.round(
            (Number(refinementCard.dataset.completed || 0) /
              Number(refinementCard.dataset.total || 1)) *
              100,
          ),
    );
  }
  const summary = document.querySelector('#summary-progress');
  if (summary) {
    const total = Number(summary.dataset.total || 0);
    summary.querySelector('p').textContent =
      summary.dataset.stage === 'summary.complete'
        ? summaryTaskLabel(summary.dataset.stage)
        : t('会议纪要');
    summary.querySelector('strong').innerHTML = renderTaskProgressLabel(
      summaryTaskLabel(summary.dataset.stage),
      total ? Math.round((Number(summary.dataset.completed || 0) / total) * 100) : undefined,
    );
  }
}
async function generateMeetingSummary(
  meetingId,
  config = summaryRequestConfig(),
  language = summaryConfig.language || locale,
  selection = {},
) {
  if (!meetingId) return;
  if (meetingActive) {
    showToast(t('实时会议中，结束后再生成会议纪要。'));
    return;
  }
  if (summaryGeneratingMeetingId) {
    showToast(t('已有会议纪要正在生成，请稍候。'), undefined, 'pending');
    return;
  }
  if (!config || (config.provider === 'built-in' && !modelPaths.has(config.model))) {
    if (config?.provider === 'built-in')
      queueModelTask('summary.generate', { meeting_id: meetingId, language, selection, config }, [
        config.model,
      ]);
    showSummaryConfigCard(meetingId);
    return;
  }
  const requestedConfig = summaryConfig;
  pendingModelTasks.delete(`summary.generate:${meetingId}`);
  summaryFeedback = null;
  showSummaryProgress(0, 100, 'summary.prepare', meetingId);
  const generation = summaryGeneration;
  try {
    const summary = await window.brevia.summary.generate(
      summaryGenerationRequest(config, {
        meeting_id: meetingId,
        language,
        selection,
        consent: true,
      }),
    );
    if (generation !== summaryGeneration) return;
    if (summary?.context_exceeded) {
      hideSummaryProgress();
      // 用户更换了服务后，旧请求的重试按钮不能再向原服务提交会议。
      if (requestedConfig !== summaryConfig) return;
      const title = t('会议背景或模板过长，请缩短模板或改用更大上下文的模型。');
      summaryFeedback = {
        meetingId,
        title,
        detail:
          Number.isFinite(summary.required_tokens) && Number.isFinite(summary.context_size)
            ? t('预计需要 {required} 个 token，模型上限为 {limit}。')
                .replace('{required}', summary.required_tokens)
                .replace('{limit}', summary.context_size)
            : '',
        retry:
          summary.can_skip_background && !selection.skip_background
            ? () =>
                requestedConfig === summaryConfig &&
                generateMeetingSummary(meetingId, config, language, {
                  ...selection,
                  skip_background: true,
                })
            : undefined,
      };
      syncSummaryFeedback();
      if (activeView !== 'detail' || currentMeetingDetail?.id !== meetingId)
        showToast(title, undefined, 'error');
      return;
    }
    if (summary?.configuration_required) {
      hideSummaryProgress();
      showSummaryConfigCard(meetingId);
      return;
    }
    if (summary?.cancelled) {
      hideSummaryProgress();
      return;
    }
    dismissTaskCard(document.querySelector('#summary-config-required'));
    showToast(t('会议纪要已生成'), undefined, 'success');
  } catch (error) {
    if (generation !== summaryGeneration) return;
    hideSummaryProgress();
    if (isSummaryAuthenticationError(error)) showSummaryConfigCard(meetingId, error);
    else {
      summaryFeedback = {
        meetingId,
        title: t(
          currentMeetingDetail?.id === meetingId && uiData.detail.summary.markdown
            ? '纪要生成失败，现有纪要仍保留。'
            : '纪要生成失败',
        ),
        detail: userFacingError(error.detail || error.message),
        configure: error.code === 'error.llm_https',
      };
      syncSummaryFeedback();
      if (activeView !== 'detail' || currentMeetingDetail?.id !== meetingId)
        showToast(error.message, undefined, 'error');
    }
  } finally {
    void resumeReadyModelTasks();
  }
}
const requiredModelIds = new Set();
const pendingModelTasks = new Map();
const resumingModelTasks = new Set();
let onboardingModelIds = [];
// 首启选型页是否已经满足「能出字幕」：勾了模型，或本地已经装了模型。由
// updateOnboardingSetup() 维护，供模型选择页「下一步」的守卫使用（见该函数注释）。
let onboardingModelReady = false;
let initializationPromise;
const useChinaModelSource = () =>
  locale === 'zh' && localStorage.getItem('brevia-china-model-source') === 'true';
const modelDownloadPayload = (modelId) => ({
  model_id: modelId,
  ...(useChinaModelSource() ? { source: 'china' } : {}),
});
const chinaModelSourceToggle = () =>
  locale === 'zh'
    ? `<p class="model-source-switch"><label data-tooltip="启用后优先使用 ModelScope，为中国大陆地区提供模型下载加速。"><input type="checkbox" data-china-model-source${useChinaModelSource() ? ' checked' : ''} /><span>国内下载源</span></label></p>`
    : '';
const onboardingCopy = window.BreviaLocaleData.appCopy.onboardingCopy;
const onboardingLanguageCopy = window.BreviaLocaleData.appCopy.onboardingLanguageCopy;
function queueModelTask(task, payload, models, choices) {
  if (!task || (!payload?.meeting_id && !['meeting.start'].includes(task))) return;
  pendingModelTasks.set(`${task}:${payload.meeting_id || 'new'}`, {
    task,
    payload,
    models,
    choices,
  });
  if (task === 'summary.generate' && currentMeetingDetail?.id === payload.meeting_id) {
    uiData.detail.summary.waitingModels = true;
    renderMeetingDetail();
  }
}
async function resumeReadyModelTasks() {
  for (const [key, pending] of pendingModelTasks) {
    if (resumingModelTasks.has(key) || !pending.models.every((modelId) => modelPaths.has(modelId)))
      continue;
    if (pending.task === 'meeting.refine' && refinementBusyMeetingId) continue;
    if (pending.task === 'summary.generate' && (summaryGeneratingMeetingId || meetingActive))
      continue;
    pendingModelTasks.delete(key);
    resumingModelTasks.add(key);
    try {
      if (pending.task === 'summary.generate') {
        if (currentMeetingDetail?.id === pending.payload.meeting_id)
          uiData.detail.summary.waitingModels = false;
        // 下载前用户选择了本地处理。即使等待期间切换到远程供应商，也只用该本地模型。
        await generateMeetingSummary(
          pending.payload.meeting_id,
          pending.payload.config,
          pending.payload.language,
          pending.payload.selection,
        );
      } else if (pending.task === 'meeting.refine') {
        await requestRefinement(pending.payload);
      } else if (pending.task === 'meeting.reconfigure') {
        // 仅在此会议仍是实时会议时重试；已停止的会议无法重新配置。
        if (breviaClient?.state.meeting?.id === pending.payload.meeting_id)
          await window.brevia.meeting.reconfigure(pending.payload);
      } else if (pending.task === 'meeting.start') {
        const { inputs, ...payload } = pending.payload;
        const meeting = await breviaClient.start(payload, inputs);
        if (meeting?.model_required)
          queueModelTask('meeting.start', pending.payload, meeting.model_required, pending.choices);
        else {
          if (pending.choices) promptSettings.applyPrepared(meeting.id, pending.choices);
          activateMeeting(meeting, payload);
          if (!meetingTabs.draftKey || pending.choices?.draftKey === meetingTabs.draftKey)
            clearSubmittedContext(meeting, payload.meeting_context);
        }
      }
    } catch (error) {
      if (
        pending.task === 'meeting.refine' &&
        refinementCard.dataset.meetingId === pending.payload.meeting_id
      )
        hideRefinementProgress();
      showToast(error.message, undefined, 'error');
    } finally {
      resumingModelTasks.delete(key);
    }
  }
}
/** 模型 id → 展示名。一律从清单取。
 *
 * 以前走的是一条按下标对齐的 i18n 显示表（`modelIds.indexOf(modelId)` 当下标）：模型不在
 * 那张表里时下标是 -1，取到 undefined，于是下载队列卡片把内部 id 直接摊给用户（内置 AI
 * 模型显示成 `qwen3.5-2b-q4km`）。清单本来就有 `name`，不需要第二份按下标对齐的显示名表
 * ——那份表和它依赖的 `modelIds` 数组都已删除。
 * @param {string} modelId 模型 id。@returns {string} 展示名，未知 id 原样返回。 */
function modelDisplayName(modelId) {
  return modelCatalog.find((model) => model.id === modelId)?.name || modelId;
}
let requiredModelsRenderFrame;
function scheduleRequiredModelsCardRender() {
  if (requiredModelsRenderFrame) return;
  requiredModelsRenderFrame = requestAnimationFrame(() => {
    requiredModelsRenderFrame = undefined;
    renderRequiredModelsCard();
  });
}
let modelLibraryRenderFrame;
const pendingModelProgress = new Set();
function scheduleModelLibraryRender(modelId) {
  if (activeModal !== 'models') return;
  pendingModelProgress.add(modelId);
  if (modelLibraryRenderFrame) return;
  modelLibraryRenderFrame = requestAnimationFrame(() => {
    modelLibraryRenderFrame = undefined;
    for (const id of pendingModelProgress) refreshModelCardProgress(id);
    pendingModelProgress.clear();
  });
}

/** 只有开始或结束传输才更换卡片操作。进度、暂停与继续保留原按钮和展开状态。 */
function refreshModelCardProgress(modelId) {
  refreshPrepareDownload(modelId);
  if (activeModal !== 'models') return;
  const row = settingsModal.querySelector(`[data-model-card="${CSS.escape(modelId)}"]`);
  if (!row) return;
  const progress = modelDownloads.get(modelId);
  if (row.querySelector('.model-transfer') && progress && !progress.cancelled && !progress.error)
    updateModelTransfer(row, progress);
  else renderModelLibrary();
}

function updateModelTransfer(row, progress) {
  const transfer = row.querySelector('.model-transfer');
  const bar = transfer.querySelector('progress');
  const percent = progress.total
    ? Math.min(100, Math.round((100 * progress.received) / progress.total))
    : undefined;
  if (percent === undefined) bar.removeAttribute('value');
  else bar.value = percent;
  transfer.querySelector('[data-transfer-quantity]').textContent =
    percent === undefined
      ? ''
      : `${formatBytes(progress.received)} / ${formatBytes(progress.total)} · ${percent}%`;

  const state = progress.cancelling ? 'cancelling' : progress.paused ? 'paused' : 'downloading';
  if (transfer.dataset.state === state) return;
  transfer.dataset.state = state;
  const label =
    state === 'downloading'
      ? (modelLabels[locale] || modelLabels.en).downloading
      : t(state === 'paused' ? '暂停' : '正在取消');
  bar.setAttribute('aria-label', label);
  transfer.querySelector('[data-transfer-state]').textContent = label;
  const pause = row.querySelector('[data-pause-required]');
  const cancel = row.querySelector('[data-cancel-required]');
  pause.disabled = cancel.disabled = state === 'cancelling';
  pause.title =
    t(progress.paused ? '继续' : '暂停') +
    ' · ' +
    row.querySelector('.model-library-headline').textContent;
  pause.setAttribute('aria-label', pause.title);
  pause.innerHTML = interfaceIcon(progress.paused ? 'play' : 'pause');
}
let dismissedModelDownloadIds = [];
function renderModelDownloadQueue() {
  let card = document.querySelector('#model-download-queue');
  const entries = [...modelDownloads.entries()];
  // 关闭只隐藏当前下载；纯进度更新不能重新弹出，新任务仍会展示。
  if (entries.length && entries.every(([id]) => dismissedModelDownloadIds.includes(id))) return;
  dismissedModelDownloadIds = [];
  if (!entries.length) {
    dismissTaskCard(card);
    return;
  }
  if (!card) {
    card = document.createElement('aside');
    card.id = 'model-download-queue';
    card.className = 'processing-card required-models-card';
    card.setAttribute('aria-live', 'polite');
    taskCards.append(card);
    enterTaskCard(card);
  } else if (card.classList.contains('task-card-leave')) enterTaskCard(card);
  const total = entries.reduce((sum, [id, progress]) => sum + (progress.total || modelSize(id)), 0);
  const received = entries.reduce(
    (sum, [id, progress]) =>
      sum + Math.min(progress.received || 0, progress.total || modelSize(id)),
    0,
  );
  const ratio = total ? received / total : 0;
  Object.assign(card.dataset, { completed: received, total });
  const heading = entries.some(([id]) => requiredModelIds.has(id))
    ? t('需要下载以下模型')
    : t('模型下载队列');
  // 只有条目或按钮状态变化时才重建 DOM。进度每秒刷新数十次，若每次都重建，
  // 会在 mousedown 与 mouseup 之间销毁按钮，click 永远无法触发，卡片看似点不动。
  const signature = JSON.stringify(
    entries
      .map(([id, progress]) => [
        id,
        !!progress.error,
        !!progress.cancelled,
        !!progress.cancelling,
        !!progress.paused,
      ])
      .concat([[heading]]),
  );
  if (card.dataset.signature !== signature) {
    card.dataset.signature = signature;
    const scrollTop = card.querySelector('ul')?.scrollTop || 0;
    card.innerHTML = `<header class="task-card-heading"><span class="task-kind-icon">${interfaceIcon('download')}</span><p>${heading} · ${entries.length}</p>${taskCardControls()}</header><div class="processing-bar" aria-hidden="true"><i style="transform:scaleX(${ratio})"></i></div><ul>${entries
      .map(([id, progress]) => {
        const itemRatio = progress.total ? Math.min(1, progress.received / progress.total) : 0;
        const status = progress.error
          ? `<small class="download-error">${t('下载失败')}</small><p class="download-error-detail">${escapeHtml(userFacingError(progress.error))}</p>`
          : progress.cancelled
            ? ''
            : `<small>${progress.cancelling ? t('正在取消') : progress.paused ? t('暂停') : progress.total ? `${Math.round(itemRatio * 100)}%` : t('准备中')}</small>`;
        const action =
          progress.error || progress.cancelled
            ? `<button type="button" data-download-required="${id}">${t(progress.error ? '重试' : '下载')}</button><button class="task-card-close" type="button" data-cancel-required="${id}" aria-label="${t('取消')}">${interfaceIcon('close')}</button>`
            : progress.cancelling
              ? ''
              : `<button class="task-card-close" type="button" data-pause-required="${id}" aria-label="${progress.paused ? t('继续') : t('暂停')}">${interfaceIcon(progress.paused ? 'play' : 'pause')}</button><button class="task-card-close" type="button" data-cancel-required="${id}" aria-label="${t('取消')}">${interfaceIcon('close')}</button>`;
        return `<li><span><b title="${escapeHtml(modelDisplayName(id))}">${escapeHtml(modelDisplayName(id))}</b>${status}</span><span class="model-actions">${action}</span><div class="processing-bar" aria-hidden="true"><i style="transform:scaleX(${itemRatio})"></i></div></li>`;
      })
      .join('')}</ul>`;
    card.querySelector('ul').scrollTop = scrollTop;
    syncTaskCardStack();
    return;
  }
  // 纯进度刷新：原地更新进度条与百分比，保留按钮节点，点击才能命中。
  const topBar = card.querySelector(':scope > .processing-bar > i');
  if (topBar) topBar.style.transform = `scaleX(${ratio})`;
  const items = card.querySelectorAll(':scope > ul > li');
  entries.forEach(([id, progress], index) => {
    const li = items[index];
    if (!li) return;
    const itemRatio = progress.total ? Math.min(1, progress.received / progress.total) : 0;
    const bar = li.querySelector(':scope > .processing-bar > i');
    if (bar) bar.style.transform = `scaleX(${itemRatio})`;
    if (!progress.error && !progress.cancelled && !progress.cancelling && !progress.paused) {
      const small = li.querySelector('span small');
      if (small)
        small.textContent = progress.total ? `${Math.round(itemRatio * 100)}%` : t('准备中');
    }
  });
  syncTaskCardStack();
}
function renderRequiredModelsCard() {
  [...requiredModelIds]
    .filter((id) => modelPaths.has(id))
    .forEach((id) => requiredModelIds.delete(id));
  renderModelDownloadQueue();
}
async function cancelModelDownload(modelId) {
  const progress = modelDownloads.get(modelId);
  if (!progress || progress.cancelling) return;
  modelDownloads.set(modelId, { ...progress, cancelling: true });
  renderRequiredModelsCard();
  refreshModelCardProgress(modelId);
  try {
    await window.brevia?.models.cancel({ model_id: modelId });
  } catch (error) {
    const pending = modelDownloads.get(modelId);
    if (pending?.cancelling) modelDownloads.set(modelId, { ...pending, cancelling: false });
    renderRequiredModelsCard();
    refreshModelCardProgress(modelId);
    showToast(error.message, undefined, 'error');
  }
}
async function downloadRequiredModel(modelId) {
  dismissedModelDownloadIds = [];
  if (modelPaths.has(modelId)) {
    requiredModelIds.delete(modelId);
    renderRequiredModelsCard();
    return;
  }
  if (
    modelDownloads.has(modelId) &&
    !modelDownloads.get(modelId).error &&
    !modelDownloads.get(modelId).paused &&
    !modelDownloads.get(modelId).cancelled
  )
    return;
  if (
    !modelDownloads.has(modelId) ||
    modelDownloads.get(modelId).error ||
    modelDownloads.get(modelId).cancelled
  )
    modelDownloads.set(modelId, { received: 0, total: 0 });
  renderRequiredModelsCard();
  refreshModelCardProgress(modelId);
  try {
    await window.brevia?.models.download(modelDownloadPayload(modelId));
  } catch (error) {
    modelDownloads.set(modelId, { error: error.message });
    renderRequiredModelsCard();
    refreshModelCardProgress(modelId);
  }
}
function downloadRequiredModels(models) {
  models.forEach((modelId) => requiredModelIds.add(modelId));
  void Promise.all(models.map(downloadRequiredModel));
}
function showOfflineTranscriptionReady() {
  let card = document.querySelector('#offline-transcription-ready');
  if (!card) {
    card = document.createElement('aside');
    card.id = 'offline-transcription-ready';
    card.className = 'processing-card';
    card.setAttribute('aria-live', 'polite');
    taskCards.append(card);
    enterTaskCard(card);
  }
  card.innerHTML = `<header class="task-card-heading"><span class="task-kind-icon">${interfaceIcon('document')}</span><p>${(onboardingCopy[locale] || onboardingCopy.en).ready}</p>${taskCardControls()}</header>`;
  window.setTimeout(() => dismissTaskCard(card), 10000);
}
taskCards.addEventListener('click', (event) => {
  const backCard = event.target.closest('.is-task-card-back');
  if (backCard && !event.target.closest('.task-card-actions, .model-actions')) {
    activateTaskCard(backCard);
    if (backCard.dataset.targetMeetingId)
      void openMeetingRow(
        backCard,
        backCard.dataset.targetMeetingId,
        backCard.id === 'summary-progress' ? 'summary' : 'transcript',
      );
    return;
  }
  const taskPause = event.target.closest('[data-pause-task]');
  if (taskPause) {
    const card = taskPause.closest('.processing-card');
    const task = card.dataset.task;
    const meetingId = card.dataset.meetingId;
    if (!task || !meetingId) return;
    const paused = card.dataset.paused === 'true';
    taskPause.disabled = true;
    void window.brevia.task[paused ? 'resume' : 'pause']({ task, meeting_id: meetingId })
      .catch((error) => showToast(error.message, undefined, 'error'))
      .finally(() => {
        taskPause.disabled = false;
      });
    return;
  }
  const minimize = event.target.closest('[data-minimize-task-card]');
  if (minimize) {
    const card = minimize.closest('.processing-card');
    toggleTaskCardMinimized(card, minimize);
    return;
  }
  const close = event.target.closest('[data-dismiss-task-card]');
  if (close) {
    const card = close.closest('.processing-card');
    if (card === refinementCard) {
      const { task, meetingId } = card.dataset;
      hideRefinementProgress(true);
      if (task && meetingId)
        void window.brevia.task
          .cancel({ task, meeting_id: meetingId })
          .catch((error) => showToast(error.message, undefined, 'error'));
    } else {
      if (card?.id === 'summary-progress') {
        const { task, meetingId } = card.dataset;
        const generation = summaryGeneration;
        clearTimeout(summaryDismissTimer);
        if (!task || !meetingId) {
          dismissTaskCard(card);
          return;
        }
        close.disabled = true;
        void window.brevia.task
          .cancel({ task, meeting_id: meetingId })
          .then(() => {
            if (generation === summaryGeneration && summaryGeneratingMeetingId === meetingId)
              hideSummaryProgress();
          })
          .catch((error) => showToast(error.message, undefined, 'error'))
          .finally(() => {
            close.disabled = false;
          });
        return;
      }
      if (card?.id === 'summary-config-required') clearTimeout(summaryConfigDismissTimer);
      // 关闭下载队列对于已取消/失败的模型是终结性的：删除它们，以便卡片无法
      // 重新浮现（并且库无法一直停留在"下载中"）。正在进行的下载继续运行。
      if (card?.id === 'model-download-queue') {
        for (const [modelId, progress] of modelDownloads) {
          if (progress.cancelled || progress.error) {
            modelDownloads.delete(modelId);
            requiredModelIds.delete(modelId);
          }
        }
        dismissedModelDownloadIds = [...modelDownloads.keys()];
        if (activeModal === 'models') renderModal('models');
      }
      dismissTaskCard(card);
    }
    return;
  }
  const one = event.target.closest('[data-download-required]');
  if (one) {
    void downloadRequiredModel(one.dataset.downloadRequired);
    return;
  }
  const pause = event.target.closest('[data-pause-required]');
  if (pause) {
    const modelId = pause.dataset.pauseRequired;
    const progress = modelDownloads.get(modelId);
    if (progress?.paused) void downloadRequiredModel(modelId);
    else
      void window.brevia?.models
        .pause({ model_id: modelId })
        .catch((error) => showToast(error.message, undefined, 'error'));
    return;
  }
  const cancel = event.target.closest('[data-cancel-required]');
  if (cancel) {
    void cancelModelDownload(cancel.dataset.cancelRequired);
    return;
  }
  const card = event.target.closest('[data-target-meeting-id]');
  if (
    card &&
    !event.target.closest('button:not([data-open-task-meeting]),a,input,.task-card-actions')
  )
    void openMeetingRow(
      card,
      card.dataset.targetMeetingId,
      card.id === 'summary-progress' ? 'summary' : 'transcript',
    );
});
taskCards.addEventListener('keydown', (event) => {
  const card = event.target.closest('.is-task-card-back');
  if (card && event.target === card && ['Enter', ' '].includes(event.key)) {
    event.preventDefault();
    card.click();
  }
});
/** 选择音频只更新表单；导入按钮沿用原来的导入和精修流程。 */
function updateImportDate() {
  const input = prepareForm.querySelector('[name=meeting-date]');
  if (input)
    input.previousElementSibling.querySelector('span').textContent =
      input.value || t('会议日期（可留空）');
}
prepareForm.addEventListener('change', (event) => {
  if (event.target.name === 'meeting-date') updateImportDate();
});
function renderImportAudioSelection() {
  updateImportDate();
  const row = prepareForm.querySelector('.audio-import-selection');
  prepareForm
    .querySelector('.audio-dropzone')
    .classList.toggle('has-file', Boolean(importAudioSelection));
  const error = prepareForm.querySelector('[data-prepare-error]');
  if (importAudioSelection) {
    error.hidden = true;
    error.textContent = '';
  }
  row.hidden = !importAudioSelection;
  row.querySelector('[data-import-audio-name]').textContent = importAudioSelection?.name || '';
  row.querySelector('[data-import-audio-size]').textContent = importAudioSelection
    ? formatBytes(importAudioSelection.size)
    : '';
}
async function selectImportAudio(file) {
  const button = prepareForm.querySelector('[data-select-import-audio]');
  if (button.disabled) return;
  button.disabled = true;
  try {
    const key = meetingTabs.draftKey;
    const selection = await window.brevia.meeting.selectAudio(file, key);
    if (key !== meetingTabs.draftKey || activeView !== 'prepare') {
      if (selection) void window.brevia.meeting.releaseAudio?.({ draftKey: key });
      return;
    }
    if (selection) {
      const date = prepareForm.querySelector('[name="meeting-date"]');
      if (date && importAudioSelection && importAudioSelection.path !== selection.path)
        date.value = '';
      importAudioSelection = selection;
      if (!meetingTitleEdited && selection.name)
        meetingTitle.value = selection.name.replace(/\.[^.]+$/, '').slice(0, 120) || selection.name;
      renderImportAudioSelection();
      if (activeView === 'prepare') meetingTabs.sync();
    }
  } catch (error) {
    const message = t(error.detail || error.message);
    const errorNode = prepareForm.querySelector('[data-prepare-error]');
    errorNode.textContent = message;
    errorNode.hidden = false;
    showToast(message);
  } finally {
    button.disabled = false;
  }
}
const audioDropzone = prepareForm.querySelector('.audio-dropzone');
window.brevia?.on('native.drop', ({ path }) => {
  if (activeView === 'prepare' && prepareView.dataset.mode === 'import')
    void selectImportAudio(path);
});
audioDropzone.addEventListener('keydown', (event) => {
  if (event.target === audioDropzone && ['Enter', ' '].includes(event.key)) {
    event.preventDefault();
    void selectImportAudio();
  }
});
audioDropzone.addEventListener('dragover', (event) => {
  event.preventDefault();
  audioDropzone.classList.add('is-dragging');
});
audioDropzone.addEventListener('dragleave', (event) => {
  if (!audioDropzone.contains(event.relatedTarget)) audioDropzone.classList.remove('is-dragging');
});
audioDropzone.addEventListener('drop', (event) => {
  event.preventDefault();
  audioDropzone.classList.remove('is-dragging');
  if (event.dataTransfer.files.length) void selectImportAudio(event.dataTransfer.files[0]);
});
/** 下拉使用视口坐标，避开表单滚动区裁切并在空间不足时向上展开。 */
// 按数据值提交。推荐等附加标签只在选项列表中展示。
function chooseDesktopOption(choice) {
  const select = choice.closest('.flow-select');
  const button = select.querySelector('.flow-select-toggle');
  select.querySelector('input').value = choice.dataset.value;
  button.firstChild.nodeValue = choice.dataset.label || choice.textContent;
  select.querySelector('.flow-select-options').hidden = true;
  button.setAttribute('aria-expanded', 'false');
  focusForKeyboard(button);
}
function fitFlowSelectOptions(
  options,
  toggle,
  minimumWidth = 160,
  maximumHeight = 256,
  animate = true,
) {
  if (options.hidden) return;
  const value = toggle.closest('.flow-select')?.querySelector('input[type="hidden"]')?.value;
  options.querySelectorAll('[data-value]').forEach((choice) => {
    choice.toggleAttribute('aria-current', choice.dataset.value === value);
    if (choice.closest('.prepare-model-row'))
      choice.setAttribute('aria-pressed', String(choice.dataset.value === value));
    if (choice.getAttribute('role') === 'option')
      choice.setAttribute('aria-selected', String(choice.dataset.value === value));
  });
  if (toggle.closest('.batch-export-chooser,.mobile-note-review')) {
    BreviaMotion.enter(options, 'menu');
    return;
  }
  const anchor = toggle.getBoundingClientRect();
  const available = Math.max(anchor.top - 12, innerHeight - anchor.bottom - 12);
  options.classList.add('is-floating');
  options.style.width = `${Math.min(Math.max(anchor.width, minimumWidth), innerWidth - 24)}px`;
  options.style.maxHeight = `${Math.min(maximumHeight, Math.max(80, available))}px`;
  options.style.left = `${Math.max(12, Math.min(anchor.left, innerWidth - options.offsetWidth - 12))}px`;
  const below = anchor.bottom + options.offsetHeight + 32 <= innerHeight;
  options.style.top = `${below ? anchor.bottom + 4 : Math.max(12, anchor.top - options.offsetHeight - 4)}px`;
  options.style.transformOrigin = below ? 'top left' : 'bottom left';
  if (animate) BreviaMotion.enter(options, 'menu');
}
document.addEventListener('click', (event) => {
  for (const list of document.querySelectorAll('.flow-select-options.is-floating:not([hidden])')) {
    if (!list.closest('.flow-select').contains(event.target)) {
      list.hidden = true;
      list
        .closest('.flow-select')
        .querySelector('[data-flow-select-toggle]')
        ?.setAttribute('aria-expanded', 'false');
    }
  }
});
document.addEventListener(
  'scroll',
  (event) => {
    for (const list of document.querySelectorAll(
      '.flow-select-options.is-floating:not([hidden])',
    )) {
      const select = list.closest('.flow-select');
      // 字幕自动跟随等无关滚动不移动锚点，不能关闭用户正在操作的菜单。
      if (event.target.contains?.(select)) {
        list.hidden = true;
        const trigger = select.querySelector('[data-flow-select-toggle], button');
        trigger?.setAttribute('aria-expanded', 'false');
        if (trigger?.tagName === 'INPUT') {
          trigger.removeAttribute('aria-activedescendant');
          list.querySelector('[data-highlighted]')?.removeAttribute('data-highlighted');
        }
      }
    }
  },
  true,
);
prepareForm.addEventListener('click', (event) => {
  const download = event.target.closest('[data-prepare-download]');
  if (download) return void togglePrepareDownload(download);
  const prompts = event.target.closest('[data-prepare-prompts]');
  if (prompts) {
    event.preventDefault();
    return promptSettings.preparePicker(prompts);
  }
  if (event.target.closest('[data-select-import-audio]')) {
    void selectImportAudio();
    return;
  }
  if (event.target.closest('[data-clear-import-audio]')) {
    const date = prepareForm.querySelector('[name="meeting-date"]');
    if (date) date.value = '';
    void window.brevia?.meeting.releaseAudio?.({ draftKey: meetingTabs.draftKey });
    importAudioSelection = null;
    renderDefaultMeetingTitle();
    renderImportAudioSelection();
    meetingTabs.sync();
    return;
  }
  const toggle = event.target.closest('[data-flow-select-toggle]');
  if (toggle) {
    const options = toggle.parentElement.querySelector('.flow-select-options');
    const opening = options.hidden;
    // 打开麦克风设备下拉前刷新设备列表(插拔后保持最新),就地更新不会打断展开状态。
    if (opening && toggle.closest('#mic-device-mount')) void refreshMicDevices();
    prepareForm.querySelectorAll('.flow-select-options').forEach((list) => {
      const trigger = list.closest('.flow-select').querySelector('.flow-select-toggle');
      if (trigger.hidden) return;
      list.hidden = true;
      trigger.setAttribute('aria-expanded', 'false');
    });
    options.hidden = !opening;
    const wide = toggle.closest('.compose-source-switch');
    fitFlowSelectOptions(
      options,
      toggle,
      toggle.closest('.prepare-model-select')
        ? 354
        : wide
          ? 300
          : toggle.closest('.compose-device-routes')
            ? 256
            : 200,
    );
    toggle.setAttribute('aria-expanded', String(opening));
    return;
  }
  const choice = event.target.closest('[data-flow-select-choice]');
  if (!choice || choice.disabled) return;
  const select = choice.closest('.flow-select');
  if (
    choice.dataset.flowSelectChoice === 'meeting-workspace' &&
    choice.dataset.value === '__new_workspace__'
  ) {
    select.querySelector('.flow-select-options').hidden = true;
    select.querySelector('.flow-select-toggle').setAttribute('aria-expanded', 'false');
    showNewWorkspaceDialog(
      null,
      (workspace) => {
        prepareForm.querySelector('[name="meeting-workspace"]').value = workspace.id;
        renderPrepareSelects();
      },
      select.querySelector('.flow-select-toggle'),
    );
    return;
  }
  chooseDesktopOption(choice);
  updateRouteLabels();
  if (choice.dataset.flowSelectChoice === 'meeting-language') {
    applyLanguageModelDefaults(choice.dataset.value);
    renderPrepareSelects();
  }
  if (choice.dataset.flowSelectChoice === 'refined-model') {
    // 只有用户主动改选才写入偏好；系统按语言做的回退不写（否则回退值会静默覆盖偏好，
    // 与 OpenWhispr #1288「浏览 picker 改掉了选择」同源）。见设计文档 §5.1。
    rememberPreferredModel(choice.dataset.value);
    const modelButton = select.querySelector('.flow-select-toggle');
    {
      modelButton.title = t('识别模型') + ' · ' + modelButton.firstChild.nodeValue;
      modelButton.firstChild.nodeValue = modelButton.firstChild.nodeValue.split(' · ')[0];
    }
  }
  if (choice.dataset.flowSelectChoice === 'capture-mode') {
    renderCaptureMode(choice.dataset.value);
    focusForKeyboard(prepareForm.querySelector('.compose-source-switch button'));
  }
  if (choice.dataset.flowSelectChoice === 'phone-device') {
    selectedPhoneDeviceId = choice.dataset.value;
    renderCaptureMode();
  }
  if (choice.dataset.flowSelectChoice === 'mic-device') void onMicDeviceChange();
});
/** 内置纪要模型的推荐项。与模型库、首启页一样只推荐一个，避免三处口径漂移。 */
const RECOMMENDED_BUILTIN_MODEL_ID = 'qwen3.5-2b-q4km';
function builtinModelDownloadState(id) {
  const progress = modelDownloads.get(id);
  const inFlight = Boolean(progress && !progress.error && !progress.cancelled);
  const labels = modelLabels[locale] || modelLabels.en;
  return {
    inFlight,
    label: inFlight ? labels.downloading : labels.download,
    detail:
      (progress?.error && userFacingError(progress.error)) ||
      (inFlight && progress.total
        ? `${Math.round(Math.min(1, progress.received / progress.total) * 100)}%`
        : ''),
  };
}
function builtinModelPicker(selected, models) {
  const recommendedWord =
    (asrCopy.recommended || {})[locale] || (asrCopy.recommended || {}).en || '';
  const options = models.map((model) => [
    model.id,
    model.name,
    model.id === RECOMMENDED_BUILTIN_MODEL_ID ? recommendedWord : '',
  ]);
  const { inFlight, label, detail } = builtinModelDownloadState(selected.id);
  const installed = modelPaths.has(selected.id);
  const intro =
    builtinModelIntro[selected.id]?.[locale] || builtinModelIntro[selected.id]?.en || '';
  return `<section class="preferences-model-picker">${renderPreferenceRow('本地模型', intro, desktopSelect('model', selected.id, options))}<div class="preferences-model-details"><div class="preferences-model-footer">${renderModelLibraryRatings(selected)}<button class="modal-action" type="button" data-download-model="${escapeHtml(selected.id)}" data-config-model-download${installed ? ' hidden' : ''}${inFlight ? ' disabled' : ''}>${interfaceIcon('download')}<span>${escapeHtml(label)}</span> · ${formatBytes(selected.size_bytes || 0)}</button><p class="summary-model-hint" data-config-model-progress${installed || !detail ? ' hidden' : ''}>${escapeHtml(detail)}</p>${!onboardingBuiltinProvider ? `<button class="text-button" type="button" data-open-models-from-config>${escapeHtml(t('管理模型库'))}</button>` : ''}</div></div></section>`;
}
/** 模型清单未就绪时保留模型库入口。 */
function builtinModelEmptyState() {
  const copy = summaryModelCopy[locale] || summaryModelCopy.en;
  return (
    '<input type="hidden" name="model" value="" />' +
    `<div class="preferences-model-empty"><p class="summary-model-hint">${escapeHtml(t('还没有下载内置 AI 模型。'))}</p>` +
    `<button class="modal-action" type="button" data-open-models-from-config>${escapeHtml(t('管理模型库'))}</button></div>` +
    `<p class="summary-model-hint">${escapeHtml(copy.builtinHint)}</p>`
  );
}
/** 渲染纪要模型配置表单：单选供应商 + 按供应商条件显示的字段。@returns {string} */
function renderModelConfigFields(config, selectedModel, { required = true } = {}) {
  const copy = summaryModelCopy[locale] || summaryModelCopy.en;
  const provider = config.provider;
  const preset = summaryProviderPresets[provider];
  const entry = providerEntry(config, provider);
  const isBuiltin = provider === 'built-in';
  const draftKey = modelConfigSecrets.get(config)?.[provider] || '';

  const page = settingsModal.classList.contains('settings-page');
  const providerOptions = summaryProviderIds
    .filter((id) => id !== 'built-in')
    .map((id) => [id, summaryProviderLabel(id)]);
  const providerField = isBuiltin
    ? '<input type="hidden" name="provider" value="built-in" />'
    : renderPreferenceRow(copy.provider, '', desktopSelect('provider', provider, providerOptions));
  let fields = '';
  let builtinModelList = '';
  let currentModelId = '';
  if (isBuiltin) {
    const models = modelCatalog.filter((model) => model.kind === 'llama-chat' && !model.retired);
    const selected =
      models.find((model) => model.id === selectedModel) ||
      models.find((model) => model.id === entry.model) ||
      (onboardingBuiltinProvider &&
        models.find((model) => model.id === RECOMMENDED_BUILTIN_MODEL_ID)) ||
      models.find((model) => modelPaths.has(model.id)) ||
      models[0];
    currentModelId = selected?.id || '';
    builtinModelList = selected ? builtinModelPicker(selected, models) : builtinModelEmptyState();
  } else {
    // 固定供应商的请求地址由代码派生，只有自定义供应商才让用户填写。
    const requiredAttr = required ? ' required' : '';
    const endpointField = preset.needsEndpoint
      ? `<label class="preference-row preference-field"><span class="preference-copy">${copy.endpoint}</span><span class="preference-control"><input name="endpoint" value="${escapeHtml(entry.endpoint || '')}" type="url" placeholder="${escapeHtml(copy.endpointPlaceholder)}"${requiredAttr} /></span></label>`
      : '';
    // maxlength 对齐主进程的 zod 上限（model 128、keyLength 512），否则超长值要到
    // 主进程才被拒，用户只会看到一句无从下手的「操作失败」。
    const keyField = `<label class="preference-row preference-field"><span class="preference-copy">${copy.key}</span><span class="preference-control secret-field"><input name="apiKey" type="password" autocomplete="new-password" maxlength="512" value="${escapeHtml(draftKey)}" placeholder="${entry.keyReference ? '•'.repeat(entry.keyLength || 8) : ''}"${entry.keyReference || !required ? '' : ' required'} /><button class="icon-button" type="button" data-toggle-secret aria-label="${escapeHtml(t('显示或隐藏 API Key'))}" aria-pressed="false">${interfaceIcon('eye')}</button></span></label>`;
    const modelField = `<div class="preference-row preference-field"><label for="service-model-id" class="preference-copy">${copy.model}</label>
    <div class="preference-control service-models"><div class="model-entry"><input id="service-model-id" name="model" value="${escapeHtml(entry.model ?? preset.model)}" maxlength="128" placeholder="${escapeHtml(preset.model)}"${requiredAttr} />
    <button type="button" class="secondary" data-list-models aria-haspopup="dialog" aria-expanded="false"><span>${t('获取模型')}</span>${interfaceIcon('chevron-down')}</button></div>
    <div data-model-browser popover="auto" role="dialog" aria-label="${escapeHtml(t('搜索模型'))}" hidden></div></div></div>`;
    const profileField = page
      ? `<label class="preference-row preference-field"><span class="preference-copy">${t('配置名称')}</span><span class="preference-control"><input name="profileName" value="${escapeHtml(entry.profileName ?? currentProfile(config)?.name ?? '')}" maxlength="64" placeholder="${escapeHtml(summaryProviderLabel(provider))}"></span></label>`
      : '';
    fields = `${profileField}${endpointField}${keyField}${modelField}`;
  }

  return {
    markup: `<section class="preferences-model-connection"><div class="preferences-form-fields config-fields">${providerField}${fields}</div>${builtinModelList}${isBuiltin ? `<p class="preferences-privacy-note onboarding-privacy-hint">${interfaceIcon('info')}${escapeHtml(t('本地模型在此设备上运行。'))}</p>` : ''}</section>`,
    testButton: isBuiltin
      ? ''
      : `<button class="secondary" type="button" data-test-model-connection>${t('测试连接')}</button>`,
    hasDraftKey: Boolean(draftKey),
    saveDisabled: required && isBuiltin && !modelPaths.has(currentModelId),
  };
}
function renderModelConfigForm(config, formClass, selectedModel, polish = false) {
  const copy = summaryModelCopy[locale] || summaryModelCopy.en;
  const fields = renderModelConfigFields(config, selectedModel);
  const saved = polish ? polishConfig || summaryConfig : summaryConfig;
  const state =
    !fields.hasDraftKey &&
    JSON.stringify(config) === JSON.stringify(saved) &&
    (!selectedModel || selectedModel === providerEntry(saved).model)
      ? 'saved'
      : 'dirty';
  const languages = [
    ['', t('跟随界面语言')],
    ...[...BreviaI18n.languageCodes, 'ar'].map((code) => [
      code,
      BreviaI18n.languageName(locale, code),
    ]),
  ];
  const language = polish
    ? ''
    : renderPreferenceRow(
        '纪要语言',
        '',
        desktopSelect('summary-language', config.language || '', languages),
      );
  const strategy = polish
    ? ''
    : renderPreferenceRow(
        '生成方式',
        t(
          '“整场优先”尽量一次读完逐字稿，超出模型容量时自动分段。“分段整理”先逐段核对再汇总，适合长会或上下文较小的模型。',
        ),
        desktopSelect(
          'summary-strategy',
          resolveSummaryStrategy(providerEntry(config).strategy),
          summaryStrategies.map((value) => [value, t(summaryStrategyLabels[value])]),
        ),
      );
  return `<form class="${formClass} preferences-form">${settingsModal.classList.contains('settings-page') ? '' : renderAiServiceChoice(config)}${fields.markup}${language}${strategy}<footer class="preferences-form-footer modal-form-actions">${renderSaveState(state)}${fields.testButton}<button class="secondary" type="button" data-cancel-model-config>${escapeHtml(t('取消'))}</button><button class="modal-action" type="submit"${fields.saveDisabled ? ' disabled' : ''}>${copy.save}</button></footer></form>`;
}
function renderSummaryModelForm() {
  return renderModelConfigForm(
    summaryConfigDraft || summaryConfig,
    'summary-model-form',
    selectedBuiltinModel,
  );
}
/** 示例取自本地首启演示，两种功能可在同一段会议上对照。 */
function renderAiSettingsExample(active) {
  const live = active === 'ai-assist';
  const mode = live ? aiAssistConfigDraft?.proactivity || 'assist' : 'summary';
  const copy = aiOnboardingCopy[locale] || aiOnboardingCopy.en;
  const liveSample = aiOnboardingDemoCopy[locale] || aiOnboardingDemoCopy.en;
  const summary = aiOnboardingSummaryDemoCopy[locale] || aiOnboardingSummaryDemoCopy.en;
  const title = t(live ? 'AI 笔记' : '会议纪要');
  const state = mode === 'quiet' ? 'request' : mode === 'assist' ? 'suggested' : 'written';
  const line = (time, quote) =>
    `<div class="ai-example-turn"><time>${time}</time><p>${escapeHtml(quote)}</p></div>`;
  const fact = (icon, label, content) =>
    `<div class="ai-example-fact">${interfaceIcon(icon)}<div><small>${escapeHtml(label)}</small><p>${escapeHtml(content)}</p></div></div>`;
  const takeNote = live
    ? `<div class="ai-example-note-actions">
    <button data-ai-example-action="request" type="button">${interfaceIcon('ai')}${escapeHtml(t('请求 AI 建议'))}</button>
    <button data-ai-example-action="accept" type="button">${interfaceIcon('plus')}${escapeHtml(t('加入笔记'))}</button>
    <span data-example-saved tabindex="-1">${interfaceIcon('check')}${escapeHtml(t('已加入笔记'))}</span></div>`
    : '';
  return `<section class="ai-settings-example" data-ai-example="${active}" data-stage="${state}" data-initial-stage="${state}" aria-label="${escapeHtml(title)}">
    <header><h3>${escapeHtml(live ? copy.during : copy.after)}</h3></header>
    <div class="ai-example-scene">
      <div class="ai-example-source"><h4>${interfaceIcon('waveform')}${escapeHtml(t(live ? '实时转写' : '逐字稿'))}</h4>
      ${line('00:12', liveSample.transcriptText)}${!live ? line('00:24', liveSample.scenes.quiet[1][2].replace(/^[•*-]\s*/, '')) : ''}</div>
      <span class="ai-example-flow" aria-hidden="true">${interfaceIcon('arrow-right')}</span>
      <div class="ai-example-result"><h4>${interfaceIcon(live ? 'notebook' : 'document')}${escapeHtml(title)}</h4>
      <div class="ai-example-output">${live ? `<p class="ai-example-note">${escapeHtml(liveSample.scenes.quiet[0][2].replace(/^[•*-]\s*/, ''))}</p>` : fact('check', t('决定'), summary.decision) + fact('checkbox', t('待办'), summary.actions[0])}</div>${takeNote}</div>
    </div></section>`;
}
/** 由预览自身的 CSS 循环推动阶段；换页、隐藏或减少动态效果时没有后台定时器。 */
function advanceAiSettingsExample(example) {
  const stage = example.dataset.stage;
  example.dataset.stage =
    stage === 'request'
      ? 'suggested'
      : stage === 'suggested'
        ? 'written'
        : example.dataset.initialStage;
}
settingsModal.addEventListener('animationiteration', (event) => {
  const example = event.target.closest('[data-ai-example="ai-assist"]');
  if (
    example &&
    event.target.matches('.ai-example-turn') &&
    event.animationName === 'ai-example-transcript' &&
    !example.matches(':focus-within')
  )
    advanceAiSettingsExample(example);
});
function operateAiSettingsExample(button) {
  const example = button.closest('[data-ai-example]');
  const request = button.dataset.aiExampleAction === 'request';
  example.dataset.stage = request ? 'suggested' : 'written';
  example
    .querySelector(request ? '[data-ai-example-action="accept"]' : '[data-example-saved]')
    .focus({ preventScroll: true });
}
function renderAiSettingsTabs(active, config) {
  return settingsModal.classList.contains('settings-page')
    ? `<div class="service-toolbar"><nav class="preferences-tabs settings-tabs" aria-label="${escapeHtml(t('AI 功能'))}"><button type="button" data-ai-settings-tab="summary-model" aria-selected="${active === 'summary-model'}">${t('会议纪要')}</button><button type="button" data-ai-settings-tab="ai-assist" aria-selected="${active === 'ai-assist'}">${t('AI 笔记')}</button></nav>${profilePicker(config)}</div>${renderAiSettingsExample(active)}`
    : '';
}
function currentProfile(config) {
  const entry = providerEntry(config);
  return config.profiles?.find(
    (p) =>
      p.provider === config.provider &&
      p.entry.keyReference === entry.keyReference &&
      p.entry.endpoint === entry.endpoint &&
      p.entry.model === entry.model,
  );
}
function rememberProfile(config, form) {
  if (config.provider === 'built-in') return;
  const entry = providerEntry(config);
  // 会议内的配置浮窗不显示名称，修改生成方式时也要同步当前常用配置。
  const name = form.elements.profileName
    ? form.elements.profileName.value.trim() || summaryProviderLabel(config.provider)
    : form.matches('.summary-model-form') && currentProfile(config)?.name;
  if (!name) return;
  const profile = { name, provider: config.provider, entry: { ...entry } };
  const others = (config.profiles || []).filter(
    (p) => !(p.name === name && p.provider === profile.provider && p.entry.model === entry.model),
  );
  config.profiles = [profile, ...others];
}
function profilePicker(config) {
  if (!config?.profiles?.length) return '';
  const current = currentProfile(config);
  const choices = config.profiles.map((p, i) => {
    const service = summaryProviderLabel(p.provider);
    return [
      String(i),
      [p.name, service === p.name ? '' : service, p.entry.model].filter(Boolean).join(' · '),
    ];
  });
  if (!current)
    choices.unshift([
      '',
      summaryProviderLabel(config.provider) +
        ' · ' +
        (providerEntry(config).model || t('选择模型')),
    ]);
  return renderPreferenceRow(
    '常用配置',
    '',
    desktopSelect(
      'service-profile',
      current ? String(config.profiles.indexOf(current)) : '',
      choices,
    ),
  );
}
function syncActiveAiService() {
  renderAiAssistToggle();
  const meetingId = breviaClient?.state.meeting?.id;
  if (meetingActive && meetingId) {
    if (aiAssistEnabled()) void startAiNoteForMeeting(meetingId);
    else stopAiNoteForMeeting(meetingId);
  }
}
// 自动纪要开关和模型表单分属两个区域，但写的是同一份配置。
function setModelSaving(kind, pending) {
  if (pending) pendingModelSaves.add(kind);
  else pendingModelSaves.delete(kind);
  if (activeModal !== kind) return;
  const panel = settingsModal.querySelector('.preferences-ai-panel');
  if (panel) panel.inert = pending;
  const editor = settingsModal.querySelector('.model-editor form');
  if (editor) editor.inert = pending;
  if (kind !== 'summary-model') return;
  const toggle = settingsModal.querySelector('[data-summary-enabled]');
  if (toggle) {
    toggle.disabled = pending;
    toggle.checked = summaryConfig.enabled;
  }
}
// 持久化完成时用户可能已经切页。切页只影响渲染，不能让旧草稿和新凭据配对。
function commitServiceProfile(notes, next) {
  if (notes) {
    aiAssistConfig = next;
    selectedAiAssistBuiltinModel = '';
    if (aiAssistConfigDraft) aiAssistConfigDraft = structuredClone(next);
  } else {
    summaryConfig = next;
    selectedBuiltinModel = '';
    if (summaryConfigDraft) summaryConfigDraft = structuredClone(next);
  }
}
async function setSummaryEnabled(toggle) {
  if (pendingModelSaves.has('summary-model')) {
    toggle.checked = summaryConfig.enabled;
    return;
  }
  const previous = summaryConfig.enabled;
  summaryConfig.enabled = toggle.checked;
  summaryConfigRevision += 1;
  setModelSaving('summary-model', true);
  try {
    await persistSummaryConfig();
  } catch (error) {
    summaryConfig.enabled = previous;
    showToast(error.message, undefined, 'error');
  } finally {
    setModelSaving('summary-model', false);
  }
}
async function switchServiceProfile(index) {
  const notes = activeModal === 'ai-assist';
  const config = notes ? aiAssistConfig : summaryConfig;
  const profile = config.profiles?.[index];
  if (!profile || pendingModelSaves.has(activeModal)) return;
  setModelSaving(activeModal, true);
  const next = {
    ...config,
    provider: profile.provider,
    // 连接参数相同也要记住所选名称，与保存配置时的最近使用顺序一致。
    profiles: [profile, ...config.profiles.filter((item) => item !== profile)],
    providers: { ...config.providers, [profile.provider]: profile.entry },
  };
  const kind = activeModal;
  const revision = notes ? ++aiAssistConfigRevision : ++summaryConfigRevision;
  try {
    if (notes) await persistAiAssistConfig(undefined, next);
    else await persistSummaryConfig(undefined, next);
    if (revision !== (notes ? aiAssistConfigRevision : summaryConfigRevision)) return;
    commitServiceProfile(notes, next);
    if (notes) syncActiveAiService();
    else {
      summaryFeedback = null;
      syncSummaryFeedback();
    }
    if (activeModal !== kind) return;
    renderModal(kind);
    showToast(profile.name + ' · ' + profile.entry.model);
  } catch (error) {
    if (activeModal === kind) renderModal(kind);
    showToast(error.detail || error.message, undefined, 'error');
  } finally {
    setModelSaving(kind, false);
  }
}
// 已保存的密钥只在用户点按时显示，独立的只读框不参与保存、试连或草稿同步。
let concealServiceKey;
window.addEventListener('blur', () => concealServiceKey?.());
async function toggleServiceKey(button) {
  const close = button.getAttribute('aria-pressed') === 'true';
  concealServiceKey?.();
  if (close) return;
  const form = button.form;
  const input = form.elements.apiKey;
  const notes = form.matches('.ai-assist-config-form');
  const draft = notes ? aiAssistConfigDraft : summaryConfigDraft;
  const entry = providerEntry(draft);
  if (!input.value && !entry.keyReference) {
    input.focus();
    showToast(t('请填写 API Key。'));
    return;
  }
  let display;
  const hide = () => {
    clearTimeout(timeout);
    if (display) {
      display.value = '';
      display.remove();
    }
    input.type = 'password';
    input.hidden = false;
    button.setAttribute('aria-pressed', 'false');
    concealServiceKey = undefined;
  };
  const timeout = setTimeout(hide, 15000);
  concealServiceKey = hide;
  button.setAttribute('aria-pressed', 'true');
  if (input.value) {
    input.type = 'text';
    return;
  }
  try {
    const key = await window.brevia.summary.revealKey({
      section: notes
        ? 'ai-assist'
        : form.matches('.polish-model-form') && polishConfig
          ? 'polish'
          : 'summary',
      provider: draft.provider,
      endpoint: entry.endpoint,
      key_reference: entry.keyReference,
    });
    if (concealServiceKey !== hide || !button.isConnected || input.value) return;
    display = document.createElement('input');
    display.readOnly = true;
    display.autocomplete = 'off';
    display.setAttribute('aria-label', (summaryModelCopy[locale] || summaryModelCopy.en).key);
    display.value = key;
    // 部分 WebView 不向只读框派发粘贴事件，先把快捷键交给真正的密码框。
    display.addEventListener('keydown', (event) => {
      if (
        ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'v') ||
        (event.shiftKey && event.key === 'Insert')
      ) {
        hide();
        input.focus();
      }
    });
    display.addEventListener('paste', (event) => {
      event.preventDefault();
      const value = event.clipboardData?.getData('text/plain').trim();
      if (!value || value.length > input.maxLength) return;
      hide();
      input.focus();
      input.value = value;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    input.hidden = true;
    input.after(display);
  } catch {
    if (concealServiceKey !== hide) return;
    hide();
    showToast(t('请检查 API 地址、密钥和服务商访问策略。'), undefined, 'error');
  }
}
function hideServiceModels(form) {
  const panel = form.querySelector('[data-model-browser]');
  if (!panel) return;
  if (panel.matches(':popover-open')) panel.hidePopover();
  if (!panel.hasAttribute('popover'))
    form.querySelector('[data-list-models]').setAttribute('aria-expanded', 'false');
  panel.hidden = true;
}
function showServiceModels(form, trigger, ids) {
  const panel = form.querySelector('[data-model-browser]');
  panel.innerHTML = `<input type="search" placeholder="${t('搜索模型')}" aria-label="${t('搜索模型')}"><div></div>`;
  const search = panel.querySelector('input');
  const list = panel.querySelector('div');
  const filter = () => {
    list.innerHTML =
      ids
        .filter((id) => id.toLowerCase().includes(search.value.trim().toLowerCase()))
        .map(
          (id) =>
            `<button type="button" aria-pressed="${id === form.elements.model.value}">${escapeHtml(id)}</button>`,
        )
        .join('') || `<small>${t('未找到模型')}</small>`;
  };
  search.oninput = filter;
  panel.onkeydown = (e) => {
    if (e.target === search && e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) {
      e.preventDefault();
      list.querySelector('button')?.click();
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      hideServiceModels(form);
      trigger.focus();
    }
  };
  list.onclick = (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    form.elements.model.value = btn.textContent;
    form.elements.model.dispatchEvent(new Event('input', { bubbles: true }));
    hideServiceModels(form);
    form.elements.model.focus();
  };
  filter();
  panel.hidden = false;
  // 润色浮窗里的模型搜索就地展开，选择后自动收起。
  if (form.closest('.model-editor[data-inline]')) {
    panel.removeAttribute('popover');
    panel.setAttribute('role', 'group');
    trigger.removeAttribute('aria-haspopup');
    trigger.setAttribute('aria-expanded', 'true');
    trigger.closest('.preferences-model-connection').append(panel);
    search.focus();
    return;
  }
  const entry = trigger.closest('.model-entry');
  const position = () => positionFloating(panel, entry, ['bottom-end', 'top-end']);
  const scroller = trigger.closest('.model-editor, .modal-body');
  const dismiss = () => hideServiceModels(form);
  const cleanup = () => {
    resize.disconnect();
    scroller.removeEventListener('scroll', dismiss);
    trigger.setAttribute('aria-expanded', 'false');
    trigger.popoverTargetElement = null;
  };
  const resize = new ResizeObserver(() => {
    if (panel.matches(':popover-open')) position();
    else cleanup();
  });
  panel.onbeforetoggle = (event) => {
    if (event.newState === 'closed') cleanup();
  };
  panel.showPopover({ source: trigger });
  trigger.popoverTargetElement = panel;
  trigger.setAttribute('aria-expanded', 'true');
  position();
  resize.observe(panel);
  resize.observe(document.documentElement);
  scroller.addEventListener('scroll', dismiss);
  search.focus({ preventScroll: true });
}
// 列表与测试读取所属表单的草稿。试连只发送固定测试短句，不写入密钥或配置。
async function checkModelService(trigger) {
  if (trigger.getAttribute('aria-busy') === 'true') return;
  const form = trigger.form;
  const listing = trigger.hasAttribute('data-list-models');
  if (listing && trigger.getAttribute('aria-expanded') === 'true') return hideServiceModels(form);
  const notes = form.matches('.ai-assist-config-form');
  const draft = structuredClone(notes ? aiAssistConfigDraft : summaryConfigDraft);
  const values = Object.fromEntries(new FormData(form));
  // 模型列表允许模型栏为空。保留请求发起时的原值，避免结果覆盖之后的手填内容。
  const input = listing && !values.model.trim() ? { ...values, model: 'list' } : values;
  if (!saveModelConfig(form, draft, notes ? 'ai-assist' : 'summary', input)) return;
  const config = requestConfig(draft);
  if (!config) return;
  const revision = modalRequestRevision;
  const current = () =>
    trigger.isConnected &&
    (settingsModal.classList.contains('settings-page') ||
      modelEditorSession?.editor.contains(trigger)) &&
    revision === modalRequestRevision &&
    form.dataset.savePending !== 'true' &&
    values.apiKey === form.elements.apiKey.value &&
    values.endpoint === form.elements.endpoint?.value &&
    values.model === form.elements.model.value;
  const request = {
    ...providerRequestFields(config),
    key_reference: values.apiKey ? undefined : config.keyReference,
    apiKey: values.apiKey || undefined,
  };
  trigger.setAttribute('aria-busy', 'true');
  trigger.setAttribute('aria-disabled', 'true');
  if (listing) {
    trigger.querySelector('span').textContent = t('正在获取…');
    hideServiceModels(form);
  }
  try {
    if (listing) {
      const ids = await window.brevia.summary.models(request);
      if (!ids.length) throw new Error();
      if (current()) showServiceModels(form, trigger, ids);
    } else {
      const result = await window.brevia.summary.test(request);
      if (current())
        showToast(
          `${t('连接成功')} · ${(result.elapsed_ms / 1000).toFixed(1)}s`,
          undefined,
          'success',
        );
    }
  } catch (error) {
    if (!current()) return;
    const message =
      error.code === 'error.llm_https'
        ? error.code
        : isSummaryAuthenticationError(error)
          ? '请检查 API 地址、密钥和服务商访问策略。'
          : listing
            ? '无法获取列表，请手动填写模型 ID'
            : '连接失败，请重试';
    showToast(t(message), undefined, 'error');
    if (listing) form.elements.model.focus();
  } finally {
    trigger.removeAttribute('aria-busy');
    trigger.removeAttribute('aria-disabled');
    if (listing) trigger.querySelector('span').textContent = t('刷新模型');
  }
}
function renderAiServiceChoice(config) {
  return `<fieldset class="preferences-choice-row"><legend>${t('服务方式')}</legend><div class="preference-copy" aria-hidden="true">${t('服务方式')}</div><div class="preferences-choice-options"><label><input type="radio" name="ai-service-way" value="built-in"${config.provider === 'built-in' ? ' checked' : ''} />${t('本地模型')}</label><label><input type="radio" name="ai-service-way" value="online"${config.provider !== 'built-in' ? ' checked' : ''} />${t('在线服务')}</label></div></fieldset>`;
}
/** 同页刷新保留阅读位置与展开状态；换页才复位，不能把刷新当作重新打开。 */
function replaceModalBody(kind, markup) {
  concealServiceKey?.();
  settingsModal.querySelector('.modal-title > .summary-enabled-control')?.remove();
  const body = settingsModal.querySelector('.modal-body');
  if (body.dataset.contentKind === 'speaker-profiles') stopSpeakerSamplePlayback();
  const panel = settingsModal.querySelector('.modal-panel');
  const same = !settingsModal.hidden && body.dataset.contentKind === kind;
  const scrollTop = body.scrollTop;
  const panelScrollTop = panel.scrollTop;
  const modalScrollTop = settingsModal.scrollTop;
  const scrollers = [
    '.model-library-list',
    '.speaker-directory',
    '.speaker-profile-detail',
    '.speaker-profile-list',
  ];
  const scrolls = scrollers.map((selector) => {
    const node = body.querySelector(selector);
    return [node?.scrollTop || 0, node?.scrollLeft || 0];
  });
  const details = [...body.querySelectorAll('details')].map((node, index) => [
    node.dataset.modalDetail || node.id || `${node.className}:${index}`,
    node.open,
  ]);
  const focused = body.contains(document.activeElement) ? document.activeElement : null;
  const focusAttribute =
    focused &&
    [...focused.attributes].find(
      (attribute) =>
        attribute.value &&
        (attribute.name === 'id' ||
          attribute.name === 'name' ||
          attribute.name.startsWith('data-')),
    );
  body.innerHTML = settingsModal.classList.contains('settings-page')
    ? `<div class="preferences-page-content">${markup}</div>`
    : markup;
  body.dataset.contentKind = kind;
  if (pendingModelSaves.has(kind)) setModelSaving(kind, true);
  if (!same) {
    body.scrollTop = 0;
    panel.scrollTop = 0;
    settingsModal.scrollTop = 0;
    if (settingsModal.classList.contains('settings-page')) BreviaMotion.enter(body, 'page');
    return;
  }
  const expanded = new Map(details);
  body.querySelectorAll('details').forEach((node, index) => {
    const key = node.dataset.modalDetail || node.id || `${node.className}:${index}`;
    if (expanded.has(key)) node.open = expanded.get(key);
  });
  scrollers.forEach((selector, index) => {
    const node = body.querySelector(selector);
    if (node) {
      node.scrollTop = scrolls[index][0];
      node.scrollLeft = scrolls[index][1];
    }
  });
  if (focusAttribute) {
    const matches = body.querySelectorAll(
      `[${focusAttribute.name}="${CSS.escape(focusAttribute.value)}"]`,
    );
    if (matches.length === 1 && !matches[0].disabled) matches[0].focus({ preventScroll: true });
  }
  body.scrollTop = scrollTop;
  panel.scrollTop = panelScrollTop;
  settingsModal.scrollTop = modalScrollTop;
}
// 设置页沿用原有的内嵌表单。会议与引导使用同一份表单内容，在入口旁展开。
function renderModelEditor(kind, title, form) {
  if (settingsModal.classList.contains('settings-page')) {
    const config = kind === 'ai-assist' ? aiAssistConfig : summaryConfig;
    return replaceModalBody(
      kind,
      `${renderAiSettingsTabs(kind, config)}<div class="preferences-ai-panel">${form}</div>`,
    );
  }
  const content = `<header class="model-editor-heading"><button type="button" class="icon-button" data-model-back aria-label="${escapeHtml(t('返回'))}">${interfaceIcon('back')}</button><strong id="model-editor-title">${escapeHtml(title)}</strong><button type="button" class="icon-button" data-cancel-model-config aria-label="${escapeHtml(t('关闭'))}">${interfaceIcon('close')}</button></header>${form}`;
  const current = settingsModal.querySelector(
    '.model-editor:popover-open, .model-editor[data-inline]',
  );
  if (current?.dataset.editor === kind) {
    // 切换服务商只刷新浮窗内部，保留外层浮窗、焦点和滚动位置。
    concealServiceKey?.();
    const scroll = current.scrollTop;
    const focused = current.querySelector(':focus');
    const field = focused?.name;
    current.innerHTML = content;
    if (field)
      [...current.querySelectorAll('[name]')]
        .find((input) => input.name === field && input.value === focused.value)
        ?.focus({ preventScroll: true });
    current.scrollTop = scroll;
    return;
  }
  const editor = `<section class="model-editor" id="model-editor" tabindex="-1" data-editor="${kind}" popover="auto" role="dialog" aria-labelledby="model-editor-title">${content}</section>`;
  replaceModalBody(kind, editor);
}

function clearModelSecret(editor) {
  concealServiceKey?.();
  const key = editor.querySelector('input[name="apiKey"]');
  if (key) {
    key.value = '';
    key.removeAttribute('value');
  }
}
let modelEditorSession;
function showModelEditor(anchor) {
  const editor = settingsModal.querySelector('.model-editor');
  if (!editor || editor.matches(':popover-open')) return;
  const source =
    (anchor instanceof HTMLElement && anchor !== document.body && anchor.getClientRects().length
      ? anchor
      : null) ||
    onboardingPage?.querySelector('[data-configure-ai-summary]') ||
    (activeModal === 'ai-assist'
      ? aiAssistToggleButton()
      : document.querySelector('[data-settings-modal="summary-model"]'));
  const trigger = source?.getClientRects().length ? source : null;
  const form = trigger?.closest('[data-generation-form]');
  const owner = form?.closest(':popover-open');
  if (owner) {
    // 在当前浮窗中切换表单。复用配置表单的事件委托，避免嵌套 form 或另开浮窗。
    const dismiss = (event) => {
      if (event.newState === 'closed') {
        dismissing = true;
        closeModal();
      }
    };
    let dismissing = false;
    const release = () => {
      modelEditorSession = undefined;
      owner.removeEventListener('beforetoggle', dismiss);
      clearModelSecret(editor);
      editor.remove();
      document.body.append(settingsModal);
      owner.removeAttribute('aria-labelledby');
      form.hidden = false;
      owner.scrollTop = 0;
      if (!dismissing) trigger.focus({ preventScroll: true });
    };
    modelEditorSession = { editor, trigger, owner, release };
    editor.removeAttribute('popover');
    editor.removeAttribute('role');
    editor.dataset.inline = '';
    owner.setAttribute('aria-labelledby', 'model-editor-title');
    form.hidden = true;
    owner.append(settingsModal);
    owner.scrollTop = 0;
    owner.addEventListener('beforetoggle', dismiss);
    editor.focus({ preventScroll: true });
    return;
  }
  const place = () => {
    if (!editor.matches(':popover-open')) return;
    if (trigger && !trigger.getClientRects().length) return editor.hidePopover();
    const bounds = trigger?.getBoundingClientRect() || {
      left: 8,
      top: 8,
      bottom: 8,
      right: innerWidth - 8,
    };
    const spaceBelow = innerHeight - bounds.bottom;
    const side =
      bounds.left >= editor.offsetWidth + 14
        ? 'left'
        : innerWidth - bounds.right >= editor.offsetWidth + 14
          ? 'right'
          : null;
    // 配置项高度随服务商变化，中部入口优先横向展开，避免每次切换都从上方跳到下方。
    if (side && Math.max(spaceBelow, bounds.top) < 510) {
      positionFloating(
        editor,
        {
          left: bounds.left - 6,
          right: bounds.right + 6,
          top: Math.min(bounds.top, innerHeight - editor.offsetHeight - 8),
          bottom: bounds.bottom,
        },
        [side + '-start'],
      );
    } else {
      const vertical = spaceBelow >= bounds.top ? 'bottom' : 'top';
      positionFloating(editor, bounds, [vertical + '-end', vertical + '-start']);
    }
  };
  const resize = new ResizeObserver(place);
  const scroll = (event) => {
    if (trigger && event.target.contains(trigger)) place();
  };
  const release = () => {
    modelEditorSession = undefined;
    editor.onbeforetoggle = null;
    resize.disconnect();
    document.removeEventListener('scroll', scroll, true);
    if (trigger) {
      trigger.setAttribute('aria-expanded', 'false');
      if (trigger.popoverTargetElement === editor) trigger.popoverTargetElement = null;
    }
    clearModelSecret(editor);
    const card = trigger?.closest('#summary-config-required');
    if (card) dismissTaskCard(card);
  };
  modelEditorSession = { editor, trigger, release };
  editor.onbeforetoggle = (event) => {
    if (event.newState !== 'closed') return;
    release();
    closeModal();
  };
  if (trigger) {
    trigger.setAttribute('aria-expanded', 'true');
    trigger.setAttribute('aria-haspopup', 'dialog');
    if (trigger instanceof HTMLButtonElement) trigger.popoverTargetElement = editor;
  }
  editor.showPopover(trigger ? { source: trigger } : undefined);
  place();
  for (const node of [editor, trigger, document.documentElement]) if (node) resize.observe(node);
  document.addEventListener('scroll', scroll, true);
  editor.focus({ preventScroll: true });
}

function returnToModelEditor() {
  activeModal = modelsReturnTo;
  modelsReturnTo = modelsReturnToPending = null;
  renderModal(activeModal);
  if (settingsModal.classList.contains('model-editor-host')) {
    if (modalReturnFocus?.matches('[data-configure]'))
      modalReturnFocus.dispatchEvent(new Event('brevia:resume-model-picker'));
    showSettingsModal();
  }
}

function renderSummaryModelModal() {
  if (settingsModal.classList.contains('polish-model-host')) {
    summaryConfigDraft ||= structuredClone(polishConfig || summaryConfig);
    const title = t('润色模型');
    settingsModal.querySelector('.modal-title h2').textContent = title;
    settingsModal.querySelector('.modal-title p').textContent = '';
    return renderModelEditor(
      'summary-model',
      title,
      renderModelConfigForm(
        summaryConfigDraft,
        'summary-model-form polish-model-form',
        selectedBuiltinModel,
        true,
      ),
    );
  }
  summaryConfigDraft ||= structuredClone(summaryConfig);
  const copy = summaryModelCopy[locale] || summaryModelCopy.en;
  const page = settingsModal.classList.contains('settings-page');
  settingsModal.querySelector('.modal-title h2').textContent = page ? t('AI 功能') : copy.title;
  settingsModal.querySelector('.modal-title p').textContent =
    copy.featureIntro || summaryModelCopy.en.featureIntro;
  const toggle =
    onboardingBuiltinProvider || onboardingOnlineProvider
      ? ''
      : `<label class="preference-row summary-enabled-control"><span class="preference-copy" title="${escapeHtml(copy.featureIntro || summaryModelCopy.en.featureIntro)}"><b>${t('会后自动生成纪要')}</b></span><span class="preference-control"><span class="preference-toggle"><input role="switch" type="checkbox" data-summary-enabled${pendingModelSaves.has('summary-model') ? ' disabled' : ''}${summaryConfig.enabled ? ' checked' : ''} /><span></span></span></span></label>`;
  const form =
    toggle + (page ? renderAiServiceChoice(summaryConfigDraft) : '') + renderSummaryModelForm();
  renderModelEditor(
    'summary-model',
    onboardingBuiltinProvider || onboardingOnlineProvider
      ? (aiOnboardingCopy[locale] || aiOnboardingCopy.en).serviceTitle
      : copy.title,
    form,
  );
}

/** 渲染「AI 笔记」设置浮窗：开关、主动性与独立模型连接。@returns {void} */
function renderAiAssistModal() {
  aiAssistConfigDraft ||= structuredClone(aiAssistConfig);
  const config = aiAssistConfigDraft;
  const page = settingsModal.classList.contains('settings-page');
  settingsModal.querySelector('.modal-title h2').textContent = page ? t('AI 功能') : t('AI 笔记');
  settingsModal.querySelector('.modal-title p').textContent = t(
    '让 AI 在会议中帮你发现重点、提取待办并整理笔记。',
  );
  const levels = ['quiet', 'assist', 'auto']
    .map(
      (value) =>
        `<label class="ai-assist-level${config.proactivity === value ? ' is-selected' : ''}"><input type="radio" name="proactivity" value="${value}"${config.proactivity === value ? ' checked' : ''} /><span>${t({ quiet: '手动', assist: '适度', auto: '主动' }[value])}</span></label>`,
    )
    .join('');
  const warning =
    deviceIsWeak() &&
    config.provider === 'built-in' &&
    /4b/i.test(providerEntry(config).model || '')
      ? `<p class="performance-weak-note">${interfaceIcon('warning')}${escapeHtml(t('本机性能有限，建议使用更小的内置模型（如 2B）或在线 LLM API，以获得更流畅的实时体验。'))}<button class="secondary" data-use-ai-2b type="button">${t('改用 2B AI 笔记模型')}</button></p>`
      : '';
  const fields = renderModelConfigFields(config, selectedAiAssistBuiltinModel, {
    required: config.enabled,
  });
  const state =
    !fields.hasDraftKey &&
    JSON.stringify(config) === JSON.stringify(aiAssistConfig) &&
    (!selectedAiAssistBuiltinModel ||
      selectedAiAssistBuiltinModel === providerEntry(aiAssistConfig).model)
      ? 'saved'
      : 'dirty';
  const controls = `${renderAiServiceChoice(config)}${fields.markup}<fieldset class="preferences-choice-row"><legend>${t('主动性')}</legend><div class="preference-copy" aria-hidden="true">${t('主动性')}</div><div class="preferences-choice-options">${levels}</div></fieldset>${warning}`;
  renderModelEditor(
    'ai-assist',
    t('配置 AI 笔记'),
    `<form id="ai-assist-config-form" class="ai-assist-config-form preferences-form"><label class="preference-row summary-enabled-control"><span class="preference-copy" title="${escapeHtml(t('让 AI 在会议中帮你发现重点、提取待办并整理笔记。'))}"><b>${t('AI 笔记')}</b></span><span class="preference-control"><span class="preference-toggle"><input role="switch" aria-label="${escapeHtml(t('AI 笔记'))}" type="checkbox" name="enabled" form="ai-assist-config-form" data-ai-settings-enabled${config.enabled ? ' checked' : ''} /><span></span></span></span></label>${controls}<footer class="preferences-form-footer modal-form-actions">${renderSaveState(state)}${fields.testButton}<button class="secondary" data-cancel-model-config type="button">${t('取消')}</button><button class="modal-action" type="submit"${fields.saveDisabled && config.enabled ? ' disabled' : ''}>${t('保存配置')}</button></footer></form>`,
  );
  if (!page && meetingActive)
    promptSettings.mountPicker(
      settingsModal.querySelector('.ai-assist-config-form'),
      'ai_note',
      breviaClient?.state.meeting?.id,
    );
}

async function switchAiAssistTo2B() {
  const model = 'qwen3.5-2b-q4km';
  if (!modelPaths.has(model)) {
    showToast(t('请先下载 2B AI 模型。'));
    return false;
  }
  aiAssistConfig.provider = 'built-in';
  aiAssistConfig.providers = { ...aiAssistConfig.providers, 'built-in': { model } };
  aiAssistConfigDraft = structuredClone(aiAssistConfig);
  aiAssistConfigRevision += 1;
  await persistAiAssistConfig();
  const meetingId = breviaClient?.state.meeting?.id;
  if (meetingActive && meetingId && aiAssistEnabled()) await startAiNoteForMeeting(meetingId);
  showToast(t('AI 笔记已切换为 2B 模型。'));
  return true;
}
function temporarilyDisableAiAssist() {
  aiAssistTemporarilyDisabled = true;
  const meetingId = breviaClient?.state.meeting?.id;
  if (meetingId) stopAiNoteForMeeting(meetingId);
  renderAiAssistToggle();
  showToast(t('AI 笔记已暂时停用。'));
}
let speakerProfileSearch = '';
function renderSpeakerProfileModal() {
  const copy = speakerProfileCopy[locale] || speakerProfileCopy.en;
  const voiceCopy = voiceFeaturesCopy[locale] || voiceFeaturesCopy.en;
  const limits = advancedSettings?.settings?.voice_profiles;
  settingsModal.querySelector('.modal-title h2').textContent = t('声纹管理');
  settingsModal.querySelector('.modal-title p').textContent = copy.intro;
  const profile =
    speakerProfiles.find((item) => item.id === expandedSpeakerProfileId) || speakerProfiles[0];
  if (profile) expandedSpeakerProfileId = profile.id;
  const samples = profile ? speakerSamples.get(profile.id) || [] : [];
  const name =
    profile &&
    (editingSpeakerProfileId === profile.id
      ? `<form class="speaker-profile-rename-form" data-profile-id="${escapeHtml(profile.id)}"><input name="name" value="${escapeHtml(speakerProfileName(profile))}" maxlength="32" required /><button class="modal-action" type="submit">${t('保存')}</button></form>`
      : `<h2>${escapeHtml(speakerProfileName(profile))}</h2>`);
  const list = speakerProfiles
    .map(
      (item) =>
        `<button type="button" class="speaker-person" data-toggle-speaker-samples="${escapeHtml(item.id)}" aria-pressed="${item.id === profile?.id}"${speakerProfileName(item).toLocaleLowerCase().includes(speakerProfileSearch.toLocaleLowerCase()) ? '' : ' hidden'}>${interfaceIcon('person')}<span><b>${escapeHtml(speakerProfileName(item))}</b><small>${item.sample_count} ${escapeHtml(copy.samples)}</small></span>${interfaceIcon('chevron-right')}</button>`,
    )
    .join('');
  replaceModalBody(
    'speaker-profiles',
    `<div class="preferences-speakers speaker-manager"><aside class="preferences-people speaker-directory"><header class="preferences-people-toolbar"><label class="search">${interfaceIcon('search')}<input type="search" data-speaker-search aria-label="${t('搜索')}" placeholder="${t('搜索')}" value="${escapeHtml(speakerProfileSearch)}" /></label><details class="speaker-create"><summary aria-label="${escapeHtml(copy.add)}" title="${escapeHtml(copy.add)}">${interfaceIcon('plus')}<span>${escapeHtml(copy.add)}</span></summary><form class="speaker-profile-form"><label>${copy.name}<input name="name" maxlength="32" required /></label><button class="modal-action" type="submit">${copy.add}</button></form></details></header><div class="speaker-profile-list">${list || `<p class="page-empty">${t('暂无内容')}</p>`}</div></aside><section class="preferences-person speaker-profile-detail">${profile ? `<header class="speaker-detail-header"><div>${name}<small>${profile.sample_count}${limits ? `/${limits.max_samples}` : ''} ${copy.samples} · ${formatMeetingTime(profile.duration_ms || 0)}${limits ? ` / ${formatMeetingTime(limits.max_total_seconds * 1000)}` : ''}</small></div><div class="speaker-detail-actions"><button class="secondary" data-verify-speaker-profile="${escapeHtml(profile.id)}" type="button">${voiceCopy.verify}</button><button class="secondary" data-rename-speaker-profile="${escapeHtml(profile.id)}" type="button">${t('更改名称')}</button></div></header><section class="preferences-section speaker-add"><form class="preference-row preferences-sample-add speaker-sample-form" data-speaker-profile="${escapeHtml(profile.id)}"><div class="preference-copy"><h3>${copy.addSample}</h3><p>${t('请选择一段清晰的已有录音。')}</p></div><div class="preference-control"><button class="modal-action" type="submit">${t('选择录音并添加')}</button></div></form></section><section class="preferences-section"><header class="preferences-section-heading"><h3>${t('声纹样本')}</h3></header><div class="speaker-sample-list">${samples.length ? samples.map((sample) => `<article><button class="sample-play" data-play-speaker-sample="${escapeHtml(sample.id)}" type="button" aria-label="${t('播放录音')}">${interfaceIcon('play')}</button><input type="range" data-speaker-sample-seek="${escapeHtml(sample.id)}" min="0" max="${(sample.duration_ms || 0) / 1000}" step=".1" value="0" aria-label="${t('播放进度')}" /><time>${formatMeetingTime(sample.duration_ms || 0)}</time><button class="model-delete" data-hold data-delete-speaker-sample="${escapeHtml(sample.id)}" data-profile-id="${escapeHtml(profile.id)}" type="button">${copy.remove}</button></article>`).join('') : `<p class="page-empty">${copy.empty}</p>`}</div></section><button class="model-delete" data-hold data-delete-speaker-profile="${escapeHtml(profile.id)}" type="button">${copy.remove}</button>` : `<div class="page-empty">${interfaceIcon('person')}<h2>${t('声纹管理')}</h2><p>${copy.intro}</p></div>`}</section></div>`,
  );
}
speakerSampleAudio.addEventListener('timeupdate', () => {
  const id = speakerSamplePlayback?.button.dataset.playSpeakerSample;
  if (!id) return;
  const input = [...settingsModal.querySelectorAll('[data-speaker-sample-seek]')].find(
    (item) => item.dataset.speakerSampleSeek === id,
  );
  if (input) input.value = speakerSampleAudio.currentTime;
});

// 社交平台网页分享入口。本地应用没有可公开访问的会议链接,因此只能携带一小段文本;
// 各平台按 limit 截断。仅使用有稳定 https web-intent 的平台,微信等无 API 平台走文件分享。
const shareSocialUrls = {
  weibo: {
    limit: 1800,
    url: (text) => `https://service.weibo.com/share/share.php?title=${encodeURIComponent(text)}`,
  },
  x: {
    limit: 260,
    url: (text) => `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}`,
  },
  telegram: {
    limit: 1500,
    url: (text) => `https://t.me/share/url?url=&text=${encodeURIComponent(text)}`,
  },
  whatsapp: { limit: 1500, url: (text) => `https://wa.me/?text=${encodeURIComponent(text)}` },
};
// ===== 导出与分享（统一面板）=====
// 导出内容清单：仅包含当前会议实际可用的内容。exportSelection 记录「已勾选内容 -> 所选格式」。
let exportSelection = {};
let exportMarkdownTarget = {};
const exportContentFormats = {
  notes: ['md', 'pdf', 'docx', 'txt'],
  analysis: ['md', 'pdf', 'docx', 'txt'],
  mynotes: ['md', 'pdf', 'docx', 'txt'],
  transcript: ['srt', 'md', 'txt', 'json'],
};
const exportDefaultFormat = {
  notes: 'md',
  analysis: 'md',
  mynotes: 'md',
  transcript: 'srt',
  audio: 'wav',
};
const exportTrack = { audio: 'mix' };
const exportContentLabel = {
  notes: () => t('会议纪要'),
  analysis: () => t('原因分析'),
  mynotes: () => t('我的笔记'),
  transcript: () => t('逐字稿'),
  audio: () => t('会议录音'),
};
function exportContentMeta() {
  const meeting = currentMeetingDetail || {};
  const playback = meeting?.audio?.playback || {};
  const meta = [];
  if (meeting?.summary?.data?.markdown) meta.push({ content: 'notes' });
  if (meeting.summary?.data?.claims?.some((claim) => claim.kind === 'cause'))
    meta.push({ content: 'analysis' });
  if (String(meeting?.notes || '').trim()) meta.push({ content: 'mynotes' });
  if ((uiData.detail.transcript || []).length) meta.push({ content: 'transcript' });
  if (playback.mix || playback.mic || playback.system) meta.push({ content: 'audio' });
  return meta;
}
// 把 Markdown 纪要转成便于粘贴的纯文本(去标题井号、加粗、行内代码、列表符与表格竖线)。
function markdownToPlainText(markdown) {
  return String(markdown || '')
    .replace(/\r/g, '')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^\s*[-*]\s+/gm, '• ')
    .replace(/^\s*\|(.*)\|\s*$/gm, (_, row) =>
      row
        .split('|')
        .map((cell) => cell.trim())
        .filter(Boolean)
        .join(' · '),
    )
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
function shareTranscriptText() {
  return (uiData.detail.transcript || [])
    .map((row) => `[${row.time}] ${formatSpeakerName(row.speaker)}: ${row.text}`)
    .join('\n');
}
// mailto: 正文经 URL 编码后 CJK 字符会膨胀约 9 倍;邮件客户端与主进程都对 URL 长度有上限。
// 按「编码后长度」而非字符数截断,保证最终 URL 稳定落在安全范围(远低于 8000)。整篇正文
// 应通过附件或「复制到剪贴板」传递,mailto 只带开头。
function buildMailto(subject, body, maxEncodedBody = 1600) {
  const title = makeExcerpt(subject, 120);
  const text = makeExcerpt(body, maxEncodedBody, maxEncodedBody);
  return `mailto:?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(text)}`;
}
// 按 Unicode 码点截断，并为省略号留出字符和 URL 编码预算。
function makeExcerpt(text, limit, maxEncoded = 7000) {
  if (!text) return '';
  let value = '';
  let encoded = 0;
  let ellipsisAt = 0;
  for (const point of text) {
    const character = point.replace(/[\uD800-\uDFFF]/gu, '\uFFFD');
    encoded += encodeURIComponent(character).length;
    if (value.length + character.length > limit || encoded > maxEncoded) {
      return `${value.slice(0, ellipsisAt).trimEnd()}…`;
    }
    value += character;
    if (value.length < limit && encoded <= maxEncoded - 9) ellipsisAt = value.length;
  }
  return value;
}
// 把当前勾选的内容项交给主进程导出/打包/分享。mode: save 保存对话框, reveal 在文件夹中显示, system 系统分享面板。
async function runExportBundle(mode, anchor) {
  const items = selectedExportItems();
  if (!items.length) throw new Error(t('请先选择要导出的内容'));
  const result = await window.brevia?.meeting.exportBundle({
    meeting_id: currentMeetingDetail.id,
    items,
    mode,
    ...(anchor ? { anchor } : {}),
  });
  return { ...(result || {}), count: result ? items.length : null };
}
// 格式显示名采用实际文件类型的通用名，与 D12 保持一致。
const exportFormatDisplay = {
  md: 'Markdown',
  pdf: 'PDF',
  docx: 'DOCX',
  txt: 'TXT',
  srt: 'SRT',
  json: 'JSON',
  wav: 'WAV',
};
// 分享/转发渠道的轻量内联图标。
function sharePlatformIcon(id) {
  const common =
    'viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"';
  const paths = {
    system:
      '<path d="M14 6l4 4-4 4"/><path d="M18 10H9"/><path d="M12 3H4a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h8"/>',
    copy: '<rect x="6" y="6" width="10" height="11" rx="1.5"/><path d="M13 3H5a2 2 0 0 0-2 2v9"/>',
    email: '<rect x="3" y="4.5" width="14" height="11" rx="1.5"/><path d="m3.5 6 6.5 5 6.5-5"/>',
    whatsapp:
      '<path d="M10 3a7 7 0 0 0-6 10.5L3 17l3.6-1A7 7 0 1 0 10 3Z"/><path d="M7.5 7.5c0 3 2.5 5.5 5.5 5.5l.6-1.4-1.6-.8-.6.6a4.6 4.6 0 0 1-1.8-1.8l.6-.6-.8-1.6L7.5 7.5Z"/>',
    telegram:
      '<path d="M17.5 3.5 3 9.2l4.2 1.6 1.7 5 2.5-1.7 3 2.4 3.1-12Z"/><path d="m7.2 10.8 6.8-4.3"/>',
    x: '<path d="m4 4 12 12M16 4 4 16"/>',
    weibo:
      '<path d="M8 12c1-1 3.5-2.5 4.5-1.5 1 .8-1 2-3 2-1.2 0-1.8-.3-1.5-.5Z"/><path d="M13.5 14.5c.5-.8-.8-2.4-1.5-3M7 4c-1.5 2-1.5 6 .5 8 1.6 1.7 4.6 2 6.7.8C16 12 16.5 9.5 15 8c-1-.8-2-.6-2.4-1.5"/>',
  };
  return `<svg ${common}>${paths[id] || paths.copy}</svg>`;
}
// 收集本次选择的内容项（仅限当前会议可用且已勾选的项），带各自格式与音轨。
function selectedExportItems() {
  return exportContentMeta()
    .filter(({ content }) => exportSelection[content])
    .map(({ content }) => ({
      content,
      format: exportSelection[content],
      label: exportContentLabel[content](),
      filename_prefix: `[${exportContentLabel[content]()}]`,
      ...(exportTrack[content] ? { track: exportTrack[content] } : {}),
    }));
}
// 需要文本能力（复制 / 邮件 / 社交网页分享）时，从所选内容中挑正文：纪要优先，其次我的笔记，再逐字稿。
function exportShareText() {
  if (exportSelection.notes) {
    const markdown = currentMeetingDetail?.summary?.data?.markdown;
    if (markdown) return markdownToPlainText(markdown);
  }
  if (exportSelection.analysis) {
    return currentMeetingDetail.summary.data.claims
      .filter((claim) => claim.kind === 'cause')
      .map((claim) =>
        [
          claim.section,
          claim.text,
          ...claim.sources.map((src) =>
            [src.seekable !== false && formatMeetingTime(src.start_ms), src.speaker, src.text]
              .filter(Boolean)
              .join(' · '),
          ),
        ]
          .filter(Boolean)
          .join('\n'),
      )
      .join('\n\n');
  }
  if (exportSelection.mynotes) {
    const notes = String(currentMeetingDetail?.notes || '').trim();
    if (notes) return notes;
  }
  if (exportSelection.transcript) return shareTranscriptText();
  return '';
}
function renderExportModal() {
  settingsModal.querySelector('.modal-title h2').textContent = t('导出');
  settingsModal.querySelector('.modal-title p').textContent = '';
  if (
    settingsModal.hidden ||
    settingsModal.querySelector('.modal-body').dataset.contentKind !== activeModal
  ) {
    const contents = exportContentMeta();
    const summaryOnly =
      activeView === 'detail' &&
      detailActiveTab === 'summary' &&
      contents.some(({ content }) => content === 'notes');
    exportSelection = {};
    contents.forEach(({ content }) => {
      exportSelection[content] =
        summaryOnly && !['notes', 'analysis'].includes(content)
          ? null
          : exportDefaultFormat[content];
    });
  }
  replaceModalBody(activeModal, exportHubHtml());
  updateExportBuilderState();
}
function renderCloudShareModal() {
  settingsModal.querySelector('.modal-title h2').textContent = t('分享链接');
  settingsModal.querySelector('.modal-title p').textContent = '';
  replaceModalBody(
    'share',
    `<section class="cloud-share" data-export-meeting="${escapeHtml(currentMeetingDetail?.id)}">
    <div class="cloud-share-document">${interfaceIcon('document')}<div><strong>${escapeHtml(currentMeetingDetail?.title || '')}</strong><span>${escapeHtml(t('逐字稿'))} · ${escapeHtml(t('会议纪要'))} · ${escapeHtml(t('鱼骨图'))}</span></div></div>
    <fieldset class="cloud-share-expiry"><legend>${escapeHtml(t('有效期'))}</legend><div class="cloud-share-durations">${[3, 7, 15, 30].map((days) => `<label><input type="radio" name="cloud-days" data-cloud-days value="${days}"${days === 7 ? ' checked' : ''}><span>${escapeHtml(t('{n} 天').replace('{n}', days))}</span></label>`).join('')}</div></fieldset>
    <div class="cloud-share-protection"><label for="cloud-share-protect">${escapeHtml(t('密码保护'))}</label><button id="cloud-share-protect" type="button" class="preference-toggle" data-cloud-protect role="switch" aria-checked="false" aria-label="${escapeHtml(t('密码保护'))}"><span></span></button></div>
    <input type="password" data-cloud-password maxlength="128" autocomplete="new-password" aria-label="${escapeHtml(t('分享密码'))}" placeholder="${escapeHtml(t('分享密码'))}" hidden>
    <p class="cloud-share-notice">${escapeHtml(t('通过共享链接分享转写稿、会议纪要和鱼骨图。'))}</p>
    <button type="button" class="modal-action cloud-share-create" data-cloud-share>${interfaceIcon('upload')}<span>${escapeHtml(t('生成分享链接'))}</span></button>
    <div class="cloud-share-result" hidden><div class="cloud-share-link"><input type="text" readonly data-cloud-link aria-label="${escapeHtml(t('分享链接'))}"><button type="button" data-cloud-copy title="${escapeHtml(t('复制链接'))}" aria-label="${escapeHtml(t('复制链接'))}">${interfaceIcon('copy')}</button></div></div>
    <p role="status" data-cloud-status hidden></p>
  </section>`,
  );
}
function clearCloudShareResult(section) {
  section.querySelector('[data-cloud-link]').value = '';
  section.querySelector('.cloud-share-result').hidden = true;
  section.querySelector('[data-cloud-share]').hidden = false;
  section.querySelector('[data-cloud-status]').hidden = true;
}
settingsModal.addEventListener('input', (event) => {
  if (!event.target.matches('[data-cloud-days], [data-cloud-protect], [data-cloud-password]'))
    return;
  const section = event.target.closest('section');
  clearCloudShareResult(section);
});
// 本地文件与文本导出沿用原有选择和目标。
function exportHubHtml() {
  const copy = exportHubCopy[locale] || exportHubCopy.en;
  const order = ['mynotes', 'notes', 'analysis', 'transcript', 'audio'];
  const meta = exportContentMeta().sort(
    (a, b) => order.indexOf(a.content) - order.indexOf(b.content),
  );
  meta.forEach(({ content }) => {
    if (!(content in exportSelection)) exportSelection[content] = exportDefaultFormat[content];
  });
  const txt = copy.txt;
  const rows = meta
    .map(({ content }) => {
      const label = exportContentLabel[content]();
      const desc = copy.desc[content] || '';
      const graph = content === 'analysis' ? `<small>${escapeHtml(t('文件含鱼骨图'))}</small>` : '';
      const current = exportSelection[content] || exportDefaultFormat[content];
      const currentDisplay = exportFormatDisplay[current] || txt;
      const formatOptions = (exportContentFormats[content] || [])
        .map((format) => {
          const display = exportFormatDisplay[format] || txt;
          return `<button type="button" data-flow-select-choice="export-format-${content}" data-value="${format}">${escapeHtml(display)}</button>`;
        })
        .join('');
      return `<label class="export-content-row${exportSelection[content] ? ' is-checked' : ''}">
      <input type="checkbox" data-export-item="${content}"${exportSelection[content] ? ' checked' : ''}>
      ${interfaceIcon(content === 'audio' ? 'music' : content === 'transcript' ? 'waveform' : 'document')}<span class="export-content-name"><b title="${escapeHtml(desc)}">${escapeHtml(label)}</b>${graph}</span>
      ${
        content === 'audio'
          ? '<span class="export-format-fixed">WAV</span>'
          : `<span class="export-format-wrap flow-select">
        <button class="flow-select-toggle" type="button" data-flow-select-toggle aria-expanded="false">${escapeHtml(currentDisplay)}<span class="select-chevron">${interfaceIcon('chevron-down')}</span></button>
        <input type="hidden" data-export-format="${content}" value="${current}" />
        <div class="flow-select-options" hidden>${formatOptions}</div>
      </span>`
      }
    </label>`;
    })
    .join('');
  const wf = copy.workflow;
  const hasSummary = meta.some(({ content }) => content === 'notes');
  const destination = exportMarkdownTarget.path || exportMarkdownTarget.directory || '';
  const localNote =
    hasSummary && window.brevia?.meeting?.syncMarkdown
      ? `<section class="export-markdown">
    ${interfaceIcon('notes')}<span><b>${escapeHtml(wf.local)}</b>${destination ? `<small title="${escapeHtml(destination)}">${escapeHtml(destination.split(/[\\/]/).pop())}</small>` : ''}</span>
    <button type="button" class="secondary" data-sync-note="sync">${escapeHtml(exportMarkdownTarget.path ? wf.updateNote : wf.saveNote)}</button>
    ${destination ? `<button class="export-icon-action" type="button" data-sync-note="choose" title="${escapeHtml(wf.folder)}" aria-label="${escapeHtml(wf.folder)}">${interfaceIcon('folder')}</button>` : ''}
    <p role="status" data-sync-status hidden></p>
  </section>`
      : '';
  const bot =
    hasSummary && window.brevia?.share?.groupSummary
      ? `<details class="export-group-bot"><summary>${interfaceIcon('chat')}${escapeHtml(wf.bot)}</summary>
    <div><input type="password" data-group-address maxlength="500" autocomplete="off" aria-label="Webhook URL" placeholder="Webhook URL"><button type="button" class="secondary" data-group-send>${escapeHtml(wf.send)}</button></div>
    <p role="status" data-group-status hidden></p></details>`
      : '';
  const platforms = ['email', 'whatsapp', 'telegram', 'x', 'weibo']
    .map((id) => {
      const [label, desc] = copy.platform[id];
      return `<button type="button" class="share-platform" data-share-target="${id}" data-share-kind="text" title="${escapeHtml(desc)}">${sharePlatformIcon(id)}<b>${escapeHtml(label)}</b></button>`;
    })
    .join('');
  return `<div class="export-builder" data-export-meeting="${escapeHtml(currentMeetingDetail?.id)}">
    ${localNote}
    <section class="export-builder-section">
      <h3 class="sr-only">${copy.what}</h3>
      <div class="export-content-list">${rows || `<p class="export-empty">${copy.empty}</p>`}</div>
    </section>
    <section class="export-builder-section">
      <h3 class="sr-only">${copy.files}</h3>
      <p class="export-selection-summary" data-export-summary>${copy.emptySummary}</p>
      <div class="export-actions">
        ${window.brevia?.platform === 'darwin' ? `<button type="button" class="secondary" data-share-target="system" data-share-kind="file">${interfaceIcon('upload')}${escapeHtml(copy.platform.system[0])}</button>` : ''}<button type="button" class="secondary" data-share-target="copy" data-share-kind="text">${interfaceIcon('copy')}${escapeHtml(copy.platform.copy[0])}</button><button type="button" class="modal-action" data-export-save>${copy.save}</button>
      </div>
    </section>
    <section class="export-builder-section">
      <details class="export-more-share"><summary title="${escapeHtml(copy.shareHint)}">${copy.shareTo}</summary><div class="share-platforms">${platforms}</div>${bot}</details>
    </section>
  </div>`;
}
// 勾选 / 换格式后刷新摘要与各按钮可用状态。
function updateExportBuilderState() {
  const copy = exportHubCopy[locale] || exportHubCopy.en;
  const meta = exportContentMeta();
  const selected = meta.filter(({ content }) => exportSelection[content]);
  const count = selected.length;
  const summaryEl = settingsModal.querySelector('[data-export-summary]');
  if (summaryEl)
    summaryEl.textContent =
      count === 0
        ? copy.emptySummary
        : count === 1
          ? copy.summaryOne
          : count === 2 && exportSelection.analysis && exportSelection.notes
            ? t('将分别保存两个文件')
            : copy.summaryMany;
  const hasText = selected.some(({ content }) => content !== 'audio');
  settingsModal.querySelectorAll('[data-export-save]').forEach((btn) => {
    btn.disabled = count === 0;
  });
  settingsModal.querySelectorAll('[data-share-target]').forEach((btn) => {
    const kind = btn.dataset.shareKind;
    btn.disabled = count === 0 || (kind === 'text' && !hasText);
  });
}
/** 下载事件只更新当前模型的状态，避免拆掉已展开的下拉和保存反馈。 */
function refreshModelConfigModels(modelId) {
  const button = settingsModal.querySelector('[data-config-model-download]');
  if (!button || button.dataset.downloadModel !== modelId) return;
  const form = button.form;
  if (!form || form.dataset.savePending === 'true') return;
  const installed = modelPaths.has(modelId);
  const { inFlight, label, detail } = builtinModelDownloadState(modelId);
  button.hidden = installed;
  button.disabled = inFlight;
  const caption = button.querySelector('span');
  if (caption.textContent !== label) caption.textContent = label;
  const status = form.querySelector('[data-config-model-progress]');
  status.hidden = installed || !detail;
  if (status.textContent !== detail) status.textContent = detail;
  const required = activeModal !== 'ai-assist' || aiAssistConfigDraft?.enabled;
  form.querySelector('[type="submit"]').disabled = Boolean(required && !installed);
}

/** 渲染一个设置模态框。@param {'models'|'storage'|'summary-model'} kind 请求的模态框。@returns {void} */
let mobileConnectionContent;
let agentSettings;
let agentSettingsBusy = false;
let agentSettingsError = '';
function agentSetupGuide() {
  return renderAgentSetupGuide(agentSettings);
}
function renderAgentSettings() {
  return renderAgentSettingsPage(agentSettings, agentSettingsBusy, agentSettingsError);
}
async function enableAgentAccess(toggleGlossary = false) {
  if (agentSettingsBusy) return;
  agentSettingsBusy = true;
  agentSettingsError = '';
  settingsModal.querySelectorAll('[data-agent-enable]').forEach((control) => {
    control.disabled = true;
  });
  try {
    agentSettings = await window.brevia.agent.settings.save({
      enabled: true,
      permissions: toggleGlossary
        ? { ...agentSettings.permissions, glossary: !agentSettings.permissions.glossary }
        : { ...agentSettings?.permissions, read: true, infer: true, record: true },
    });
  } catch (error) {
    // 保存响应失败时回读真实权限，避免显示过期的授权状态。
    agentSettings = await window.brevia.agent.settings.get().catch(() => agentSettings);
    agentSettingsError = userFacingError(error.detail || error.message);
  } finally {
    agentSettingsBusy = false;
    if (activeModal === 'agent-settings' && !settingsModal.hidden) {
      renderModal('agent-settings');
      settingsModal
        .querySelector('[data-agent-enable], [data-agent-copy="guide"]')
        ?.focus({ preventScroll: true });
    }
  }
}
function renderModal(kind) {
  const body = settingsModal.querySelector('.modal-body');
  const storageScrollTop =
    kind === 'storage' && !settingsModal.hidden && body.dataset.contentKind === kind
      ? body.scrollTop
      : 0;
  settingsModal.classList.remove('confirmation-modal');
  settingsFolders.hidden = true;
  document.body.append(settingsFolders);
  configureSettingsPage(kind);
  if (kind === 'prompts') {
    settingsModal.querySelector('.modal-title h2').textContent = t('提示词');
    settingsModal.querySelector('.modal-title p').textContent = '';
    promptSettings.render();
    return;
  }
  if (kind === 'agent-settings') {
    settingsModal.querySelector('.modal-title h2').textContent = t('Agent 与 MCP');
    settingsModal.querySelector('.modal-title p').textContent = '';
    replaceModalBody(kind, renderAgentSettings());
    return;
  }
  if (kind === 'device-connection') {
    mobileConnectionContent ||= document.getElementById('mobile-dialog');
    const body = settingsModal.querySelector('.modal-body');
    const same = body.contains(mobileConnectionContent);
    settingsModal.querySelector('.modal-title h2').textContent = t('设备连接');
    settingsModal.querySelector('.modal-title p').textContent = '';
    if (!same) {
      stopSpeakerSamplePlayback();
      body.replaceChildren(mobileConnectionContent);
    }
    body.dataset.contentKind = kind;
    mobileConnectionContent.hidden = false;
    return;
  }
  if (kind === 'advanced-settings') {
    settingsModal.querySelector('.modal-title h2').textContent = t('进阶设置');
    settingsModal.querySelector('.modal-title p').textContent = t(
      '为特定会议环境微调识别、端点检测、说话人分离和本地模型。',
    );
    replaceModalBody(
      kind,
      `${renderPermissionSettings()}<form class="advanced-settings-form preferences-form">${renderAdvancedSettings(advancedSettings?.settings || {}, advancedSettings || {})}<footer class="preferences-form-footer modal-form-actions">${renderSaveState('saved')}<button class="modal-action" type="submit">${t('确定')}</button><button class="secondary" data-reset-advanced-settings type="button">${t('恢复默认')}</button></footer></form>`,
    );
    validateAdvancedSettings(settingsModal.querySelector('.advanced-settings-form'));
    return;
  }
  if (kind === 'summary-model') {
    renderSummaryModelModal();
    return;
  }
  if (kind === 'ai-assist') {
    renderAiAssistModal();
    return;
  }
  if (kind === 'glossary') {
    glossaryUI.render();
    return;
  }
  if (kind === 'speaker-profiles') {
    renderSpeakerProfileModal();
    return;
  }
  if (kind === 'share') {
    renderCloudShareModal();
    return;
  }
  if (kind === 'export') {
    renderExportModal();
    return;
  }
  if (kind === 'whats-new' || kind === 'upgrade-log') {
    renderWhatsNewModal();
    return;
  }
  const copy = (modalCopy[locale] || modalCopy.en)[kind];
  if (kind === 'storage') {
    const cleanup = storageCleanupCopy[locale] || storageCleanupCopy.en;
    settingsModal.querySelector('.modal-title h2').textContent = t('存储与隐私');
    settingsModal.querySelector('.modal-title p').textContent = t(
      '查看和管理保存在此设备上的会议录音、会议纪要与模型。',
    );
    renderSettingsFolderRows();
    replaceModalBody(
      kind,
      `<section class="preferences-section storage-overview"><header class="preferences-section-heading storage-usage-heading"><h3>${t('存储使用情况')}</h3></header><div class="preferences-storage-meter" data-storage-system-disk>${renderSystemDiskUsage()}</div><div class="storage-app-usage"><span></span><span></span></div></section><section class="preferences-section preferences-storage-management"><header class="preferences-section-heading storage-data-heading"><h3>${t('数据管理')}</h3><button class="secondary" data-cleanup-storage type="button">${cleanup.button}</button></header><div class="storage-list">${copy.items.map(([name], index) => `<div class="preference-row preferences-danger-row"><div class="preference-copy"><h3>${escapeHtml(t(index ? '清空模型' : '清空会议数据'))}</h3><p>${escapeHtml(t(index ? '清空已下载的模型文件。' : '删除此设备上的会议录音、转写文本与笔记。'))}</p></div><div class="preference-control"><button class="secondary modal-danger" data-hold="${escapeHtml(t('此操作不可恢复。'))}" data-clear-storage="${['meetings', 'models'][index]}" type="button">${t(index ? '清空模型' : '清空会议数据')}</button></div></div>`).join('')}</div></section><section class="preferences-section"><header class="preferences-section-heading"><h3>${t('隐私说明')}</h3></header><div class="preferences-privacy"><p>${interfaceIcon('storage')}${t('本地模型在此设备上运行。')}</p></div></section>`,
    );
    settingsModal.querySelector('.storage-overview').after(settingsFolders);
    settingsFolders.hidden = false;
    updateStorageUsage();
    body.scrollTop = storageScrollTop;
    return;
  }
  if (kind === 'models') {
    renderModelLibrary();
    return;
  }
  const modelStageOrder = new Map();
  (copy.items || []).forEach(([stage], index) => {
    if (!modelStageOrder.has(stage)) modelStageOrder.set(stage, index);
  });
  settingsModal.querySelector('.modal-title h2').textContent = copy.title;
  settingsModal.querySelector('.modal-title p').textContent = copy.intro;
  replaceModalBody(
    kind,
    `<div class="modal-list">${copy.items
      .map((item, index) => {
        const [name, detail] = item;
        const label = `<b>${escapeHtml(name)}</b>`;
        return `<div><span>${label}<small>${escapeHtml(detail)}</small></span></div>`;
      })
      .join('')}</div>`,
  );
}

/** 模型库分组顺序与标题。键是清单里的 ``stages``；只读的随包组件单独一组。 */
const MODEL_LIBRARY_GROUPS = [
  { key: 'refined', stage: 'refined' },
  { key: 'vad', stage: 'vad' },
  { key: 'diarization', stage: 'diarization' },
  { key: 'speaker-embedding', stage: 'voiceprint' },
  { key: 'summary', stage: 'summary' },
  { key: 'translation', stage: 'translation' },
];
/** 清单里的 stage 名 → 模型库分组键。
 *
 * 不能用前缀匹配：「speaker-segmentation」会同时匹配 speaker-embedding 与
 * speaker-embedding 两组（前缀 'speaker-' 相同），把说话人分割模型归错组。
 * 映射必须显式。 */
const MODEL_LIBRARY_STAGE_GROUPS = {
  refined: 'refined',
  vad: 'vad',
  diarization: 'diarization',
  'speaker-segmentation': 'diarization',
  'speaker-embedding': 'speaker-embedding',
  summary: 'summary',
  translation: 'translation',
};
// 模型库的可见性、分组与体积摘要同样只在 model-selection.js 里实现一次，这里只传全局状态。
/** 模型库要展示的模型：退役模型一律不显示（清单保留条目只为解析历史 id）。
 * @returns {object[]} 可展示模型。 */
function visibleModels() {
  return modelSelection.visibleModels(modelCatalog, locale);
}
/** 该模型在模型库里属于哪一组。@param {object} model 清单项。@returns {string|undefined} */
function modelLibraryGroup(model) {
  return modelSelection.modelLibraryGroup(model, MODEL_LIBRARY_STAGE_GROUPS);
}
/** 模型库一行的下载大小。@param {object} model 清单项。@returns {string} */
function modelSizeSummary(model) {
  return modelSelection.modelSizeSummary(model, { download: t('下载') }, formatBytes);
}
/** 渲染模型库：完全由 modelCatalog 生成，按能力分组，随包组件为只读行。
 *
 * 不再读 i18n 里那份与清单平行的显示数组——那份数据靠下标对齐，改清单顺序就会
 * 静默错位（设计文档 §1.4 / §9.5）。分组标题与定位短句都按 model.id / asr_role 取。
 * @returns {void} */
let modelLibraryTab = 'available';
function renderModelLibrary() {
  const roleWords = (asrCopy.asrRole || {})[locale] || (asrCopy.asrRole || {}).en || {};
  const modelWords = (asrCopy.model || {})[locale] || (asrCopy.model || {}).en || {};
  const labels = modelLabels[locale] || modelLabels.en;
  const languages = new Intl.DisplayNames([BreviaI18n.localeTag(locale)], { type: 'language' });
  const catalog = visibleModels();

  settingsModal.querySelector('.modal-title h2').textContent =
    (modalCopy[locale] || modalCopy.en).models?.title || t('模型库');
  settingsModal.querySelector('.modal-title p').textContent = t(
    '下载和管理本地语音识别模型，为字幕、精修和说话人识别提供能力。',
  );

  const rows = MODEL_LIBRARY_GROUPS.map(({ key, stage }) => {
    const models = catalog.filter(
      (model) =>
        modelLibraryGroup(model) === key &&
        (modelLibraryTab === 'installed'
          ? modelPaths.has(model.id) || model.bundled
          : !modelPaths.has(model.id) && !model.bundled),
    );
    if (!models.length) return '';
    const groupHint = t(
      {
        refined: '用于实时转写与会后精修。',
        vad: '语音活动检测',
        diarization: '说话人分离',
        'speaker-embedding': '声纹识别',
        summary: '会议纪要',
        translation: '翻译',
      }[key] || key,
    );
    const heading = `<header class="preferences-section-heading model-group-heading" title="${escapeHtml(groupHint)}"><h3>${escapeHtml((modelLibraryMetaCopy[locale] || modelLibraryMetaCopy.en)[stage] || key)}</h3></header>`;
    return (
      `<section class="preferences-model-group">${heading}<div class="preferences-model-rows">` +
      models
        .map((model) => {
          const isInstalled = modelPaths.has(model.id);
          const readOnly = Boolean(model.bundled);
          const progress = readOnly || isInstalled ? undefined : modelDownloads.get(model.id);
          const inFlight = progress && !progress.error && !progress.cancelled;
          const id = escapeHtml(model.id);
          const languageNames = (model.languages || [])
            .filter((code) => code !== 'all')
            .map((code) => languages.of(code));
          const language =
            languageNames.length && languageNames.length <= 3
              ? languageNames.join(' · ')
              : roleWords[model.asr_role] || (key === 'translation' ? roleWords.multilingual : '');
          const description = modelWords[model.id]?.tagline || modelLibraryDescription(model, '');
          const meta = `<span class="model-library-details"><span title="${escapeHtml(modelSizeSummary(model))}">${formatBytes(model.size_bytes || 0)}</span>${language ? `<span title="${escapeHtml(languageNames.join(', ') || language)}">${escapeHtml(language)}</span>` : ''}</span>`;
          const identity = `${renderModelSymbol(model, key)}<span class="model-library-content"><b class="model-library-headline">${escapeHtml(model.name)}</b>${meta}</span>`;
          const intro = description
            ? `<details class="model-intro" data-modal-detail="model-${id}"><summary class="preferences-model-main" data-model-description="${id}">${identity}${interfaceIcon('chevron-down')}</summary><p class="model-library-description">${escapeHtml(description)}</p></details>`
            : `<div class="preferences-model-main">${identity}</div>`;
          const action = (attribute, icon, label) => {
            const name = escapeHtml(label + ' · ' + model.name);
            return `<button type="button" ${attribute === 'data-delete-model' ? 'data-hold' : ''} ${attribute}="${id}" aria-label="${name}" title="${name}">${interfaceIcon(icon)}</button>`;
          };
          let controls;
          if (readOnly) {
            controls = `<span class="model-library-readonly" title="${escapeHtml(t('必需'))}">${interfaceIcon('check')}${escapeHtml(t('随应用安装'))}</span>`;
          } else if (isInstalled) {
            controls =
              action('data-open-model-folder', 'folder', t('从文件夹打开')) +
              action('data-delete-model', 'trash', labels.remove);
          } else if (inFlight) {
            controls =
              action('data-pause-required', 'pause', t('暂停')) +
              action('data-cancel-required', 'close', t('取消'));
          } else {
            controls = action(
              'data-download-model',
              progress?.error ? 'refresh' : 'download',
              progress?.error ? t('重试') : labels.download,
            );
          }
          let status = '';
          if (progress?.error) {
            status = `<p class="model-transfer-error">${interfaceIcon('warning')}${escapeHtml(userFacingError(progress.error))}</p>`;
          } else if (inFlight) {
            status =
              '<div class="model-transfer"><div><span data-transfer-state></span><span data-transfer-quantity></span></div><progress max="100"></progress></div>';
          }
          return `<article class="preferences-model-row" data-model-card="${id}">${intro}<footer class="model-card-footer">${renderModelLibraryRatings(model)}<div class="preferences-model-actions">${controls}</div></footer>${status}</article>`;
        })
        .join('') +
      '</div></section>'
    );
  }).join('');

  replaceModalBody(
    'models',
    `<div class="preferences-library-toolbar model-library-toolbar"><nav class="preferences-tabs settings-tabs" aria-label="${escapeHtml(t('模型库'))}"><button type="button" data-model-library-tab="installed" aria-selected="${modelLibraryTab === 'installed'}">${t('已安装')}</button><button type="button" data-model-library-tab="available" aria-selected="${modelLibraryTab === 'available'}">${t('可下载')}</button></nav>${chinaModelSourceToggle()}</div><div class="preferences-library model-library-list">${rows || `<p class="page-empty">${t('暂无内容')}</p>`}</div>`,
  );
  for (const transfer of settingsModal.querySelectorAll('.model-transfer')) {
    const row = transfer.closest('[data-model-card]');
    updateModelTransfer(row, modelDownloads.get(row.dataset.modelCard));
  }
}

/** 渲染“更新日志”弹窗：标题 + 按版本倒序的内容列表。@returns {void} */
function renderWhatsNewModal() {
  const copy = whatsNewCopy[locale] || whatsNewCopy.en;
  if (activeModal === 'upgrade-log') {
    settingsModal.querySelector('.modal-title h2').textContent = copy.title;
    settingsModal.querySelector('.modal-title p').textContent = '';
    replaceModalBody(activeModal, renderWhatsNewList(installedAppVersion));
    if (!settingsModal.querySelector('.upgrade-log-actions'))
      settingsModal
        .querySelector('.modal-panel')
        .insertAdjacentHTML(
          'beforeend',
          `<footer class="upgrade-log-actions"><button type="button" data-update-log-about>${escapeHtml(copy.view)}${interfaceIcon('arrow-right')}</button><button class="modal-action" type="button" data-update-log-dismiss>${escapeHtml(t('开始使用'))}</button></footer>`,
        );
    return;
  }
  settingsModal.querySelector('.modal-title h2').textContent = t('关于与更新');
  settingsModal.querySelector('.modal-title p').textContent = t(
    '了解 Brevia 的版本信息、更新内容及相关资源。',
  );
  replaceModalBody(
    activeModal,
    `<section class="release-settings"><header><span class="about-brand-mark" aria-hidden="true"><img src="./assets/brevia-mark.svg" alt="" /></span><div><h3>${escapeHtml(updateCopy().title)}</h3><small>${escapeHtml(currentVersionLabel())} · v${escapeHtml(installedAppVersion || '—')}</small></div></header><div class="release-actions"><button class="secondary" data-check-app-update type="button">${interfaceIcon('refresh')}<span></span></button><button class="release-install" data-install-app-update hidden type="button">${interfaceIcon('download')}<span></span></button></div><div class="release-state"><span role="status" hidden></span><a data-release-link target="_blank" rel="noopener noreferrer" hidden></a></div><progress max="100" aria-label="${escapeHtml(updateCopy().downloading)}" hidden></progress><fieldset class="release-delay"><legend title="${escapeHtml(updateCopy().delayHint)}">${escapeHtml(updateCopy().delay)}</legend><div>${updateDelays.map((days) => `<label><input type="radio" name="release-delay" value="${days}"${days === updatePolicy.delayDays ? ' checked' : ''} /><span>${days ? new Intl.NumberFormat(BreviaI18n.localeTag(locale), { style: 'unit', unit: 'day', unitDisplay: 'short' }).format(days) : escapeHtml(updateCopy().immediate)}</span></label>`).join('')}</div></fieldset></section><a class="preferences-about-link about-repository" href="https://github.com/zerolovesea/Brevia" target="_blank" rel="noopener noreferrer">${interfaceIcon('github')}<span><b>GitHub</b><small>zerolovesea / Brevia</small></span>${interfaceIcon('chevron-right')}</a><section class="preferences-section preferences-release-notes"><header class="preferences-section-heading"><h3>${t('更新日志')}</h3></header>${renderWhatsNewList()}</section>`,
  );
  renderUpdateButton();
}
/** 当前版本展开、历史版本折叠；分类条目附提交引用与首次贡献者。 */
function renderWhatsNewList(installedVersion) {
  const copy = whatsNewCopy[locale] || whatsNewCopy.en;
  const releases = installedVersion
    ? [
        whatsNewLog?.find((entry) => entry.version === installedVersion),
        ...(whatsNewLog || []).filter(
          (entry) => compareVersions(entry.version, installedVersion) < 0,
        ),
      ].filter(Boolean)
    : whatsNewLog;
  if (
    !releases?.length ||
    (installedVersion && !releases.some((entry) => entry.version === installedVersion))
  )
    return `<p class="whatsnew-empty">${escapeHtml(copy.empty)}</p>`;
  const localized = (entry) => entry[locale] || entry.en || entry.zh || {};
  const repository = 'https://github.com/zerolovesea/Brevia';
  const link = (url, label) =>
    `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(label)}</a>`;
  return `<div class="whatsnew-list">${releases
    .map((entry) => {
      const { version, date } = entry;
      const current = installedVersion ? version === installedVersion : entry.current;
      const content = localized(entry);
      const sections = [
        ['what', copy.what],
        ['improved', copy.improved],
        ['fixed', copy.fixed],
        ['security', copy.security],
        ['changes', copy.changes],
      ]
        .map(([key, label]) => {
          const items = content[key];
          if (!items || !items.length) return '';
          return `<section><h4>${escapeHtml(label)}</h4><ul>${items
            .map((item) => {
              const text = typeof item === 'string' ? item : item.text;
              const reference = /^[a-f0-9]{7,40}$/.test(item.commit || '')
                ? ` ${link(`${repository}/commit/${item.commit}`, item.commit.slice(0, 7))}`
                : '';
              return `<li>${escapeHtml(text)}${reference}</li>`;
            })
            .join('')}</ul></section>`;
        })
        .join('');
      const contributors = entry.contributors?.length
        ? `<section><h4>${escapeHtml(copy.contributors)}</h4><ul>${entry.contributors.map(({ login, pr }) => `<li>${link(`https://github.com/${encodeURIComponent(login)}`, `@${login}`)} · ${link(`${repository}/pull/${pr}`, `#${pr}`)}</li>`).join('')}</ul></section>`
        : '';
      const footer = entry.previousVersion
        ? `<footer>${link(`${repository}/compare/v${entry.previousVersion}...v${version}`, copy.fullChangelog)}</footer>`
        : '';
      const heading = `<div class="whatsnew-heading"><h3>v${escapeHtml(version)}${current ? `<em>${escapeHtml(copy.current)}</em>` : ''}</h3>${date ? `<time datetime="${escapeHtml(date)}">${escapeHtml(date)}</time>` : ''}</div>`;
      const body = `${content.summary ? `<p class="whatsnew-summary">${escapeHtml(content.summary)}</p>` : ''}${sections}${contributors}${footer}`;
      return current
        ? `<details class="whatsnew-entry is-current" data-modal-detail="${escapeHtml(entry.version)}" open><summary>${heading}</summary>${body}</details>`
        : `<details class="whatsnew-entry" data-modal-detail="${escapeHtml(entry.version)}"><summary>${heading}</summary>${body}</details>`;
    })
    .join('')}</div>`;
}
/** 鼠标操作保留当前位置；键盘打开的新交互接续到首个可操作控件。 */
function focusForKeyboard(element) {
  if (document.documentElement.hasAttribute('data-keyboard-navigation'))
    element?.focus({ preventScroll: true });
}
/** 显示设置模态框；键盘打开时接续焦点，鼠标打开时保留当前位置。@returns {void} */
function showSettingsModal(anchor) {
  clearTimeout(modalDismissTimer);
  if (settingsModal.hidden) modalReturnFocus = anchor || document.activeElement;
  settingsModal.querySelector('.modal-title p').hidden = false;
  settingsModal
    .querySelector('.modal-close')
    .setAttribute(
      'aria-label',
      settingsModal.classList.contains('settings-page')
        ? t('返回')
        : (modalCopy[locale] || modalCopy.en).close,
    );
  settingsModal.classList.remove('modal-leave');
  settingsModal.classList.add('modal-enter');
  settingsModal.style.zIndex = '60';
  settingsModal.hidden = false;
  if (settingsModal.classList.contains('model-editor-host')) {
    settingsModal.classList.remove('modal-enter');
    document.querySelector('.app-shell').inert = false;
    if (onboardingPage) onboardingPage.inert = false;
    if (onboardingPage?.dataset.aiSettings !== 'true') document.body.classList.remove('modal-open');
    showModelEditor(anchor || modalReturnFocus);
    return;
  }
  const confirmationAnchor = activeModal === 'confirmation' ? anchor : null;
  if (settingsModal.classList.contains('export-modal') || confirmationAnchor) {
    settingsModal.setAttribute('popover', 'auto');
    const trigger =
      confirmationAnchor ||
      document.querySelector(
        activeModal === 'share' ? '[data-share-detail]' : '[data-export-detail]',
      );
    const source = trigger?.checkVisibility() ? trigger : null;
    settingsModal.showPopover(source ? { source } : undefined);
    if (source) modalReturnFocus = source;
    if (confirmationAnchor) {
      source?.classList.add('is-confirmation-anchor');
      settingsModal.querySelector('.modal-panel').setAttribute('aria-modal', 'false');
      settingsModal
        .querySelector('.modal-panel')
        .setAttribute('aria-labelledby', 'library-confirm-title');
    } else {
      settingsModal.querySelector('.modal-panel').removeAttribute('aria-describedby');
      source?.setAttribute('aria-expanded', 'true');
      settingsModal.querySelector('.modal-title h2').id = 'export-popover-title';
      settingsModal
        .querySelector('.modal-panel')
        .setAttribute('aria-labelledby', 'export-popover-title');
    }
    document.querySelector('.app-shell').inert = false;
    document.body.classList.remove('modal-open');
    focusForKeyboard(
      settingsModal.querySelector(
        '[data-cancel-confirmation], [data-cloud-days]:checked, [data-export-item]',
      ) || settingsModal.querySelector('.modal-close'),
    );
    return;
  }
  if (settingsModal.hasAttribute('popover')) {
    document.querySelector('.is-confirmation-anchor')?.classList.remove('is-confirmation-anchor');
    settingsModal.removeAttribute('popover');
    document
      .querySelectorAll('[data-export-detail], [data-share-detail]')
      .forEach((button) => button.setAttribute('aria-expanded', 'false'));
  }
  focusForKeyboard(
    settingsModal.querySelector('[data-cancel-confirmation]') ||
      settingsModal.querySelector('button:not(:disabled)'),
  );
  const protectedFocus = !settingsModal.classList.contains('settings-page');
  document.querySelector('.app-shell').inert = protectedFocus;
  if (onboardingPage) onboardingPage.inert = protectedFocus;
  document.body.classList.add('modal-open');
  const actions = settingsModal.querySelector('form .modal-form-actions');
  if (
    actions &&
    !actions.querySelector('.save-state') &&
    ['summary-model', 'ai-assist', 'advanced-settings'].includes(activeModal)
  )
    actions.insertAdjacentHTML('afterbegin', renderSaveState('saved'));
}
/** Opens and focuses a settings modal. @param {'models'|'storage'|'summary-model'} kind Requested modal. @returns {void} */
let modalDismissTimer;
let modalReturnFocus;
let modalRequestRevision = 0;
let confirmationAction;
let storageConfirmationPage;
function openConfirmation(title, detail, action, anchor, subject) {
  modalRequestRevision += 1;
  stopSpeakerSamplePlayback();
  clearTimeout(modalDismissTimer);
  closeMeetingMenus(true);
  if (
    ['storage', 'device-connection'].includes(activeModal) &&
    settingsModal.classList.contains('settings-page')
  ) {
    // 移动真实页面节点保留目录、滚动位置与操作；确认时只让背景不可交互。
    const page = document.createElement('div');
    page.className = settingsModal.className;
    page.inert = true;
    storageConfirmationPage = {
      page,
      kind: activeModal,
      returnFocus: anchor || document.activeElement,
      returnDeviceId:
        activeModal === 'device-connection'
          ? (anchor || document.activeElement)?.closest('.mobile-device')?.dataset.deviceId
          : undefined,
      scrollTop: settingsModal.querySelector('.modal-body').scrollTop,
    };
    page.append(...settingsModal.childNodes);
    settingsModal.before(page);
    page.querySelector('.modal-body').scrollTop = storageConfirmationPage.scrollTop;
    settingsModal.innerHTML = settingsModalMarkup();
  }
  configureSettingsPage('confirmation');
  settingsModal.classList.add('confirmation-modal');
  settingsModal.classList.toggle(
    'permanent-confirmation',
    title === BreviaI18n.trashCopy(locale).purge,
  );
  const libraryAnchor =
    anchor && (!storageConfirmationPage || storageConfirmationPage.kind === 'device-connection')
      ? anchor
      : null;
  settingsModal.classList.toggle(
    'storage-confirmation',
    Boolean(storageConfirmationPage && !libraryAnchor),
  );
  settingsModal.classList.toggle('library-confirmation', Boolean(libraryAnchor));
  confirmationAction = action;
  activeModal = 'confirmation';
  settingsModal.querySelector('.modal-title h2').textContent = title;
  settingsModal.querySelector('.modal-title p').textContent = '';
  settingsModal.querySelector('.modal-body').innerHTML =
    `<div class="confirmation-actions">${interfaceIcon([t('删除工作区'), t('重新精修')].includes(title) ? 'warning' : 'trash')}<h2>${escapeHtml(title)}</h2><p>${escapeHtml(detail)}</p><button class="secondary" data-cancel-confirmation type="button">${t('取消')}</button><button class="modal-action modal-danger" data-confirm-action type="button">${escapeHtml(title === t('删除工作区') ? t('确认') : title)}</button></div>`;
  if (libraryAnchor) {
    const card = settingsModal.querySelector('.confirmation-actions');
    const heading = card.querySelector('h2');
    heading.id = 'library-confirm-title';
    card.querySelector('p').id = 'library-confirm-detail';
    if (subject) {
      const name = document.createElement('strong');
      name.className = 'confirmation-subject';
      name.textContent = subject;
      name.title = subject;
      heading.append(name);
    }
    settingsModal
      .querySelector('.modal-panel')
      .setAttribute('aria-describedby', 'library-confirm-detail');
  }
  showSettingsModal(libraryAnchor);
  if (storageConfirmationPage && anchor)
    positionFloating(settingsModal.querySelector('.modal-panel'), anchor, [
      'bottom-end',
      'top-end',
    ]);
}
async function openModal(kind, anchor) {
  const revision = ++modalRequestRevision;
  const previousModal = activeModal;
  if (kind === 'ai-features') kind = 'summary-model';
  const same =
    activeModal === kind &&
    !settingsModal.hidden &&
    settingsModal.querySelector('.modal-body').dataset.contentKind === kind &&
    !settingsModal.classList.contains('modal-leave');
  if (same) {
    if (anchor && modelEditorSession?.trigger === anchor) closeModal();
    return;
  }
  if (previousModal === 'models' && kind !== 'models') {
    modelsReturnTo = null;
    modelsReturnToPending = null;
  }
  if (kind === 'agent-settings' || kind === 'prompts') {
    try {
      if (kind === 'prompts') {
        await promptSettings.loadTemplates();
        if (revision !== modalRequestRevision) return;
      } else {
        const value = await window.brevia.agent.settings.get();
        if (revision !== modalRequestRevision) return;
        agentSettings = value;
        agentSettingsError = '';
      }
    } catch (error) {
      if (revision === modalRequestRevision)
        showToast(error.detail || error.message, undefined, 'error');
      return;
    }
  }
  window.clearInterval(permissionPollTimer);
  clearTimeout(modalDismissTimer);
  if (kind === 'export') {
    const meeting_id = currentMeetingDetail?.id;
    const target =
      meeting_id && window.brevia?.meeting?.markdownTarget
        ? await window.brevia.meeting.markdownTarget({ meeting_id }).catch(() => null)
        : null;
    if (revision !== modalRequestRevision || meeting_id !== currentMeetingDetail?.id) return;
    exportMarkdownTarget = target || {};
  }
  if (kind === 'advanced-settings' || kind === 'speaker-profiles') {
    try {
      const [settings, status] = await Promise.all([
        window.brevia?.advancedSettings.get(),
        kind === 'advanced-settings'
          ? window.brevia?.permissions.status().catch(() => undefined)
          : undefined,
      ]);
      if (revision !== modalRequestRevision) return;
      advancedSettings = settings || { settings: {}, defaults: {} };
      permissionStatus = status;
    } catch (error) {
      if (revision !== modalRequestRevision) return;
      showToast(error.message, undefined, 'error');
      return;
    }
  }
  if (kind === 'speaker-profiles' && speakerProfiles.length) {
    const profile =
      speakerProfiles.find((item) => item.id === expandedSpeakerProfileId) || speakerProfiles[0];
    expandedSpeakerProfileId = profile.id;
    try {
      const samples = await window.brevia.speakerProfile.samples({ profile_id: profile.id });
      if (revision !== modalRequestRevision) return;
      speakerSamples.set(profile.id, samples);
    } catch (error) {
      if (revision !== modalRequestRevision) return;
      showToast(error.message, undefined, 'error');
    }
  }
  if (revision !== modalRequestRevision || activeModal !== previousModal) return;
  if (previousModal === 'prompts') promptSettings.resetActions();
  if (modelEditorSession) closeModal();
  settingsModal.classList.toggle(
    'polish-model-host',
    kind === 'summary-model' && Boolean(anchor?.closest('.polish-panel')),
  );
  activeModal = kind;
  renderModal(kind);
  showSettingsModal(anchor);
  if (activeView === 'settings') syncSettingsNavigation();
  settingsModal.querySelector('.modal-body').scrollTop = 0;
  settingsModal.querySelector('.modal-panel').scrollTop = 0;
  settingsModal.scrollTop = 0;
  if (kind === 'advanced-settings') startPermissionPoll();
  // 先展示已加载的术语。refresh 只更新仍在浏览的列表，保留编辑中的内容。
  if (kind === 'glossary') {
    try {
      await glossaryUI.refresh();
    } catch (error) {
      if (revision === modalRequestRevision)
        showToast(error.detail || error.message, undefined, 'error');
    }
  }
}
/** 在高级设置模态框打开时轮询系统权限状态，并仅在更改时重新渲染该部分。@returns {void} */
function startPermissionPoll() {
  window.clearInterval(permissionPollTimer);
  let refreshing = false;
  const timer = window.setInterval(async () => {
    if (activeModal !== 'advanced-settings' || settingsModal.hidden) {
      window.clearInterval(timer);
      return;
    }
    if (refreshing || permissionRequests.size) return;
    refreshing = true;
    const status = await window.brevia?.permissions.status().catch(() => undefined);
    refreshing = false;
    if (
      !status ||
      permissionPollTimer !== timer ||
      activeModal !== 'advanced-settings' ||
      settingsModal.hidden ||
      permissionRequests.size
    )
      return;
    const changed = JSON.stringify(status) !== JSON.stringify(permissionStatus);
    permissionStatus = status;
    if (changed) refreshPermissionSettings();
  }, 1000);
  permissionPollTimer = timer;
}
function refreshPermissionSettings() {
  const section = settingsModal.querySelector('[data-permission-settings]');
  if (!section) return;
  const body = settingsModal.querySelector('.modal-body');
  const scrollTop = body.scrollTop;
  const open = section.open;
  section.outerHTML = renderPermissionSettings();
  settingsModal.querySelector('[data-permission-settings]').open = open;
  body.scrollTop = scrollTop;
}
/** 关闭活动的设置模态框并恢复页面滚动。@returns {void} */
function closeModal() {
  modalRequestRevision += 1;
  if (settingsModal.hidden) return;
  if (modelEditorSession) {
    const { editor, release } = modelEditorSession;
    release();
    if (editor.matches(':popover-open')) editor.hidePopover();
  }
  stopSpeakerSamplePlayback();
  if (storageConfirmationPage) {
    clearTimeout(modalDismissTimer);
    const { page, kind, returnFocus, returnDeviceId, scrollTop } = storageConfirmationPage;
    storageConfirmationPage = undefined;
    confirmationAction = undefined;
    settingsModal.removeAttribute('popover');
    document.querySelector('.is-confirmation-anchor')?.classList.remove('is-confirmation-anchor');
    settingsModal.className = page.className;
    settingsModal.replaceChildren(...page.childNodes);
    page.remove();
    activeModal = kind;
    document.querySelector('.app-shell').inert = false;
    settingsModal.querySelector('.modal-body').scrollTop = scrollTop;
    document.body.classList.add('modal-open');
    let focusTarget = returnFocus;
    if (!focusTarget?.isConnected && kind === 'device-connection') {
      focusTarget = returnDeviceId
        ? settingsModal.querySelector(
            `[data-device-id="${CSS.escape(returnDeviceId)}"] .trusted-device-revoke`,
          )
        : null;
      focusTarget ||= [
        ...settingsModal.querySelectorAll(
          '#mobile-dialog [data-mobile-page-step="pair"], #mobile-dialog [data-mobile-page-step="install"]',
        ),
      ].find((button) => button.checkVisibility());
    }
    if (focusTarget?.isConnected) focusTarget.focus({ preventScroll: true });
    return;
  }
  if (settingsModal.hasAttribute('popover')) {
    const restoreFocus =
      settingsModal.contains(document.activeElement) || document.activeElement === document.body;
    activeModal = undefined;
    confirmationAction = undefined;
    document.querySelector('.is-confirmation-anchor')?.classList.remove('is-confirmation-anchor');
    document
      .querySelectorAll('[data-export-detail], [data-share-detail]')
      .forEach((button) => button.setAttribute('aria-expanded', 'false'));
    settingsModal.hidden = true;
    settingsModal.removeAttribute('popover');
    settingsModal.classList.remove('modal-enter');
    if (restoreFocus && modalReturnFocus?.isConnected)
      modalReturnFocus.focus({ preventScroll: true });
    return;
  }
  settingsModal
    .querySelector('.note-prompt-picker:popover-open')
    ?.dispatchEvent(new Event('cancel'));
  settingsModal.querySelector('[data-model-browser]:popover-open')?.hidePopover();
  concealServiceKey?.();
  if (activeModal === 'prompts') promptSettings.resetActions();
  if (activeModal === 'whats-new' || activeModal === 'upgrade-log') markWhatsNewSeen();
  const returnTo = activeModal === 'whats-new' ? updateLogReturn : undefined;
  updateLogReturn = undefined;
  window.clearInterval(permissionPollTimer);
  settingsModal.classList.remove('polish-model-host');
  summaryConfigDraft = null;
  aiAssistConfigDraft = null;
  selectedBuiltinModel = selectedAiAssistBuiltinModel = '';
  onboardingOnlineProvider = false;
  onboardingBuiltinProvider = false;
  // 关掉弹窗就作废「装完跳回功能设置」的意图，否则下次在模型库里随便下一个
  // llama-chat 模型会被莫名其妙地弹回纪要设置页。
  modelsReturnTo = null;
  modelsReturnToPending = null;
  activeModal = undefined;
  if (activeView === 'settings') syncSettingsNavigation();
  if (settingsModal.classList.contains('model-editor-host')) {
    settingsModal.hidden = true;
    return;
  }
  settingsModal.style.zIndex = '';
  settingsModal.classList.remove('modal-enter');
  settingsModal.classList.add('modal-leave');
  modalDismissTimer = setTimeout(
    () => {
      if (!settingsModal.classList.contains('modal-leave')) return;
      settingsModal.hidden = true;
      document.querySelector('.app-shell').inert = false;
      if (onboardingPage) onboardingPage.inert = false;
      if (returnTo) {
        void showView(returnTo.view).then(() => {
          if (returnTo.focus?.isConnected) returnTo.focus.focus({ preventScroll: true });
        });
      } else if (modalReturnFocus?.isConnected) modalReturnFocus.focus({ preventScroll: true });
      settingsModal.classList.remove('modal-leave');
      if (onboardingPage?.dataset.aiSettings !== 'true')
        document.body.classList.remove('modal-open');
    },
    settingsModal.classList.contains('settings-page') ? 0 : BreviaMotion.duration('exit'),
  );
}

let onboardingPage;
let onboardingPreviewLocale;
let onboardingSelectedLocale;
let onboardingAiDemoTimer;
let onboardingSummaryDemoTimer;
let onboardingMotion;
/** 预览按最长阶段排版，隐藏的按钮不进入键盘焦点顺序。 */
function showOnboardingDemoStage(demo, stage) {
  demo.dataset.stage = stage;
  for (const item of demo.querySelectorAll('[data-demo-stage]')) {
    item.setAttribute('aria-hidden', String(item.dataset.demoStage !== stage));
  }
}

/** 演示只更新隔离样例，模式切换/关闭立即取消旧阶段。 */
function renderOnboardingAiDemo() {
  clearTimeout(onboardingAiDemoTimer);
  const demo = onboardingPage?.querySelector('[data-onboarding-ai-demo]');
  if (!demo) return;
  const enabled = onboardingPage.querySelector('[name="onboarding-ai-enabled"]').checked;
  const selectedMode =
    onboardingPage.querySelector('[name="onboarding-ai-proactivity"]').value || 'assist';
  const mode = enabled ? selectedMode : 'off';
  onboardingPage
    .querySelectorAll('.onboarding-ai-levels .onboarding-ai-segments button')
    .forEach((button) => (button.disabled = !enabled));
  const copy = aiOnboardingCopy[locale] || aiOnboardingCopy.en;
  const sample = aiOnboardingDemoCopy[locale] || aiOnboardingDemoCopy.en;
  const modeLabel = t({ quiet: '手动', assist: '适度', auto: '主动' }[selectedMode]);
  const note = escapeHtml(sample.scenes.quiet[0][2]);
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const actions =
    mode === 'auto'
      ? `<small>${escapeHtml(t('建议已暂存，停笔后加入'))}</small>`
      : `<div class="onboarding-preview-actions"><button type="button" data-demo-add>${escapeHtml(t('加入笔记'))}</button><button type="button" data-demo-ignore>${escapeHtml(t('忽略'))}</button></div>`;
  demo.dataset.mode = mode;
  demo.innerHTML = `<div class="onboarding-preview-paper">
    <h3>${escapeHtml(t('AI 笔记'))} <small>${escapeHtml(enabled ? modeLabel : copy.demoOff)}</small></h3>
    <blockquote class="onboarding-demo-transcript">${escapeHtml(sample.transcriptText)}</blockquote>
    <div class="onboarding-demo-stack" data-demo-suggestion>
      ${mode === 'quiet' ? `<button class="secondary" type="button" data-demo-stage="idle">${interfaceIcon('ai')}${escapeHtml(t('请求 AI 建议'))}</button>` : ''}
      ${
        enabled
          ? `<p data-demo-stage="analyzing">${escapeHtml(t('正在分析…'))}</p>
        <div data-demo-stage="${mode === 'auto' ? 'queued' : 'suggestion'}"><p>${note}</p>${actions}</div>
        <div data-demo-notes data-demo-stage="written"><b>${escapeHtml(sample.notes)}</b><p>${note}</p></div>`
          : `<p>${note}</p>`
      }
    </div>
    <div class="onboarding-demo-caption"><small data-demo-status>${escapeHtml(modeLabel)}</small>${enabled ? `<button type="button" data-demo-replay>${escapeHtml(copy.replay)}</button>` : ''}</div>
  </div>`;
  showOnboardingDemoStage(demo, enabled ? 'idle' : 'off');
  if (!enabled) return;
  const status = demo.querySelector('[data-demo-status]');
  demo.querySelector('[data-demo-replay]').onclick = renderOnboardingAiDemo;
  const append = () => {
    status.textContent = t('已加入笔记');
    showOnboardingDemoStage(demo, 'written');
  };
  const propose = () => {
    status.textContent = modeLabel;
    showOnboardingDemoStage(demo, mode === 'auto' ? 'queued' : 'suggestion');
    if (mode === 'auto') {
      if (reducedMotion) append();
      else onboardingAiDemoTimer = setTimeout(append, 1200);
    }
  };
  const analyze = () => {
    status.textContent = t('正在分析…');
    showOnboardingDemoStage(demo, 'analyzing');
    if (reducedMotion) propose();
    else onboardingAiDemoTimer = setTimeout(propose, 1200);
  };
  demo.querySelector('[data-demo-add]')?.addEventListener('click', append);
  demo.querySelector('[data-demo-ignore]')?.addEventListener('click', () => {
    showOnboardingDemoStage(demo, 'ignored');
  });
  if (mode === 'quiet') demo.querySelector('[data-demo-stage="idle"]').onclick = analyze;
  else analyze();
}

/** 纪要演示先展示任务阶段，完成后才展示文档与保存状态。 */
function renderOnboardingSummaryDemo() {
  clearTimeout(onboardingSummaryDemoTimer);
  const frame = onboardingPage?.querySelector('[data-onboarding-summary-demo]');
  if (!frame) return;
  const enabled = onboardingPage.querySelector('[name="onboarding-summary-enabled"]').checked;
  const copy = aiOnboardingCopy[locale] || aiOnboardingCopy.en;
  const sample = aiOnboardingSummaryDemoCopy[locale] || aiOnboardingSummaryDemoCopy.en;
  frame.innerHTML = `<div class="onboarding-preview-paper app-demo-summary-body">
    <h3>${escapeHtml(t('会议纪要'))} <small>${escapeHtml(enabled ? copy.after : copy.demoOff)}</small></h3>
    <div class="onboarding-demo-stack">
      ${enabled ? `<aside data-demo-stage="processing" class="onboarding-demo-task">${interfaceIcon('document')}<span>${escapeHtml(t('正在生成会议纪要'))}</span><div class="processing-bar"><i style="transform:scaleX(.6)"></i></div></aside>` : ''}
      <div data-demo-stage="${enabled ? 'saved' : 'off'}" data-demo-summary-result>
        <b>${escapeHtml(t('决定'))}</b><p>${escapeHtml(sample.decision)}</p>
        <b>${escapeHtml(t('待办'))}</b><ul><li>${escapeHtml(sample.actions[0])}</li></ul>
      </div>
    </div>
    <div class="onboarding-demo-caption"><small data-demo-summary-status>${escapeHtml(copy.after)}</small>${enabled ? `<button type="button" data-summary-demo-replay>${escapeHtml(copy.replay)}</button>` : ''}</div>
  </div>`;
  if (!enabled) return showOnboardingDemoStage(frame, 'off');
  const complete = () => {
    showOnboardingDemoStage(frame, 'saved');
    frame.querySelector('[data-demo-summary-status]').textContent = t('已保存');
  };
  frame.querySelector('[data-summary-demo-replay]').onclick = renderOnboardingSummaryDemo;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) complete();
  else {
    showOnboardingDemoStage(frame, 'processing');
    onboardingSummaryDemoTimer = setTimeout(complete, 1800);
  }
}

function openOnboardingLanguage(
  initialLocale = onboardingSelectedLocale || window.BreviaOnboarding.systemLocale(),
) {
  modalRequestRevision += 1;
  activeModal = undefined;
  onboardingPreviewLocale = undefined;
  const choices = [
    ['zh', '简体中文'],
    ['en', 'English'],
    ['es', 'Español'],
    ['ja', '日本語'],
    ['ko', '한국어'],
    ['fr', 'Français'],
    ['de', 'Deutsch'],
    ['ru', 'Русский'],
  ];
  const defaultLocale = initialLocale;
  const wheelItems = choices
    .map(
      ([code, label]) =>
        `<label class="language-choice"><input type="radio" name="locale" value="${code}" data-language-wheel-value="${code}"${code === defaultLocale ? ' checked' : ''}/><span>${label}</span></label>`,
    )
    .join('');
  const page = document.createElement('main');
  page.className = 'onboarding-page onboarding-active onboarding-language-overlay';
  page.innerHTML = `<header class="onboarding-window-bar" data-tauri-drag-region><strong data-tauri-drag-region translate="no">Brevia</strong></header>${renderOnboardingRail('language', defaultLocale)}<form class="onboarding-page-content onboarding-language-page" data-onboarding-language><h1 id="onboarding-language-title"></h1><div class="language-picker" role="radiogroup" aria-labelledby="onboarding-language-title">${wheelItems}</div><div class="onboarding-actions"><button class="modal-action" type="submit"></button></div></form>`;
  revealOnboardingPage(page, 'language');
  updateOnboardingLanguageCopy(defaultLocale);
  onboardingPage.addEventListener('change', (event) => {
    if (event.target.matches('[name="locale"]')) updateOnboardingLanguageCopy(event.target.value);
  });
  onboardingPage.addEventListener('submit', (event) => {
    event.preventDefault();
    const page = onboardingPage;
    const nextLocale = page.querySelector('[name="locale"]:checked').value;
    onboardingSelectedLocale = nextLocale;
    dismissOnboardingPage(() => {
      onboardingPreviewLocale = undefined;
      applyLanguage(nextLocale, true);
      openOnboardingPermissions();
    });
  });
}

function renderSettingsFolderRows() {
  const copy = onboardingStorageCopy[locale] || onboardingStorageCopy.en;
  settingsFolders.innerHTML = ['recordings', 'models']
    .map(
      (key, index) =>
        `<section class="preference-row preferences-folder"><div class="preference-copy"><h3>${escapeHtml(key === 'models' ? copy.models : copy.recordings)}</h3><p>${escapeHtml(t(key === 'models' ? '保存已下载的本地模型文件。' : '保存此设备上的会议录音。'))}</p><small data-settings-path="${key}"></small></div><div class="preference-control preferences-folder-control"><div class="storage-path-size"><b class="storage-size">${escapeHtml(storageUsage ? formatBytes([storageUsage.meetings, storageUsage.models][index]) : '—')}</b></div><div class="storage-folder-actions"><button class="secondary" data-change-folder="${key}" type="button">${copy.choose}</button><button class="secondary" data-open-storage="${key === 'models' ? 'models' : 'meetings'}" type="button">${t('从文件夹打开')}</button></div></div></section>`,
    )
    .join('');
  void refreshSettingsFolderRows();
}

/** 维护只更新容量，保留当前页面的按钮、焦点、滚动和展开状态。 */
function updateStorageUsage() {
  const sizes = storageUsage
    ? [storageUsage.meetings, storageUsage.models].map(formatBytes)
    : ['—', '—'];
  const usage = document.querySelector('.storage-app-usage');
  if (usage) {
    const copy = (modalCopy[locale] || modalCopy.en).storage;
    usage.children[0].textContent = `Brevia · ${storageUsage ? formatBytes(storageUsage.meetings + storageUsage.models) : '—'}`;
    usage.children[1].textContent = copy.items
      .map(([name], index) => `${name} · ${sizes[index]}`)
      .join('　');
  }
  settingsFolders.querySelectorAll('.storage-size').forEach((size, index) => {
    size.textContent = sizes[index];
  });
}

let storageMovePending = false;
/** 迁移和界面更新完成前禁用背景，避免并发修改存储位置。 */
async function withStorageMigration(operation) {
  if (storageMovePending) return;
  storageMovePending = true;
  const copy = onboardingStorageCopy[locale] || onboardingStorageCopy.en;
  const dialog = document.createElement('dialog');
  dialog.className = 'modal-panel storage-migration-dialog';
  dialog.setAttribute('aria-labelledby', 'storage-migration-title');
  dialog.setAttribute('aria-describedby', 'storage-migration-description');
  dialog.innerHTML = `<h2 id="storage-migration-title">${escapeHtml(copy.moving)}</h2><p id="storage-migration-description">${escapeHtml(copy.movingHint)}</p><progress aria-label="${escapeHtml(copy.moving)}"></progress>`;
  dialog.addEventListener('cancel', (event) => event.preventDefault());
  dialog.addEventListener('keydown', (event) => event.stopPropagation());
  document.body.append(dialog);
  const protectedLayers = [document.querySelector('.app-shell'), onboardingPage, settingsModal]
    .filter(Boolean)
    .map((element) => [element, element.inert]);
  protectedLayers.forEach(([element]) => (element.inert = true));
  // 快速保存不闪出进度浮窗；真正耗时的迁移仍使用原生模态保护。
  const revealTimer = setTimeout(() => {
    dialog.showModal();
  }, 180);
  try {
    return await operation();
  } finally {
    clearTimeout(revealTimer);
    if (dialog.open) dialog.close();
    dialog.remove();
    protectedLayers.forEach(([element, inert]) => (element.inert = inert));
    storageMovePending = false;
  }
}
function storageErrorMessage(error) {
  const message = String(error.detail || error.message || error);
  if (/empty|ENOTEMPTY/.test(message)) return t('请选择空文件夹。');
  if (/Folders are/.test(message))
    return (onboardingStorageCopy[locale] || onboardingStorageCopy.en).moving;
  if (/Finish the current/.test(message)) return t('请先结束会议、精修和模型下载，再更改文件夹。');
  if (/separate|outside/.test(message))
    return t('模型和录音文件夹必须相互独立，且不能包含原数据文件夹。');
  if (/environment variable/.test(message)) return t('此文件夹由环境变量指定，无法在应用内更改。');
  return t('文件夹更改失败，请检查路径、磁盘连接和写入权限。');
}
/** 容量来自系统磁盘，Brevia 文件占用另行展示，避免把两种百分比混在一起。 */
function renderSystemDiskUsage() {
  const disk = systemDiskUsage;
  if (!disk || disk.total <= 0)
    return `<p class="storage-disk-detail">${t(disk === undefined ? '加载中' : '系统磁盘信息暂不可用')}</p>`;
  const percent = Math.round(Math.max(0, Math.min(1, disk.used / disk.total)) * 1000) / 10;
  const used = `${t('已使用')} ${formatBytes(disk.used)} / ${formatBytes(disk.total)}`;
  const free = `${t('可用空间')} ${formatBytes(disk.free)}`;
  return `<div class="storage-disk-heading"><span>${t('系统磁盘')}</span><strong>${t('已使用')} ${percent}%</strong></div><div class="storage-usage-bar" role="progressbar" aria-label="${escapeHtml(t('系统磁盘'))}" aria-valuenow="${percent}" aria-valuemin="0" aria-valuemax="100" aria-valuetext="${escapeHtml(`${used} · ${free}`)}"><i style="width:${percent}%"></i></div><div class="storage-disk-detail"><span>${escapeHtml(used)}</span><span>${escapeHtml(free)}</span></div>`;
}
let folderRefreshRevision = 0;
async function refreshSettingsFolderRows() {
  const storage = window.brevia?.storage;
  if (!storage?.locations) return;
  const revision = ++folderRefreshRevision;
  try {
    const locations = await storage.locations();
    if (revision !== folderRefreshRevision) return;
    systemDiskUsage = locations.disk ?? null;
    const overview = document.querySelector('[data-storage-system-disk]');
    if (overview) overview.innerHTML = renderSystemDiskUsage();
    for (const key of ['recordings', 'models']) {
      const path = document.querySelector(`[data-settings-path="${key}"]`);
      const button = document.querySelector(`[data-change-folder="${key}"]`);
      if (!path || !button) continue;
      path.textContent = locations[key];
      path.title = locations[key];
      button.disabled = !locations[`${key}Managed`];
    }
  } catch (error) {
    if (revision === folderRefreshRevision) showToast(error.message, undefined, 'error');
  }
}

function updateOnboardingLanguageCopy(nextLocale) {
  if (!onboardingPage || onboardingPreviewLocale === nextLocale) return;
  onboardingPreviewLocale = nextLocale;
  onboardingSelectedLocale = nextLocale;
  const [title, nextLabel] = onboardingLanguageCopy[nextLocale] || onboardingLanguageCopy.en;
  const page = onboardingPage;
  const heading = page.querySelector('#onboarding-language-title');
  onboardingMotion?.destroy();
  onboardingPage.querySelector('.onboarding-rail').outerHTML = renderOnboardingRail(
    'language',
    nextLocale,
  );
  onboardingMotion = window.BreviaOnboardingMotion.mount(
    page.querySelector('.onboarding-rail'),
    'language',
    nextLocale,
  );
  heading.textContent = title;
  onboardingPage.querySelector('[type="submit"]').innerHTML =
    `${escapeHtml(nextLabel)}${interfaceIcon('arrow-right')}`;
  onboardingPage.lang = nextLocale;
  BreviaMotion.enter(heading);
}

function revealOnboardingPage(page, kind) {
  const previous = onboardingPage;
  const steps = ['language', 'permissions', 'setup', 'ai', 'phone'];
  const back = steps.indexOf(kind) < steps.indexOf(previous?.dataset.onboardingStep);
  page.dataset.onboardingStep = kind;
  page.classList.add('onboarding-page-enter');
  onboardingPage = page;
  document.body.append(page);
  BreviaMotion.enter(page.querySelector('.onboarding-page-content'), back ? 'back' : 'forward');
  // 新页已挂载才移除旧页，异步准备期间不露出会议库或空背景。
  previous?.remove();
  focusForKeyboard(
    page.querySelector(
      '.onboarding-page-content button:not(:disabled), .onboarding-page-content input:not(:disabled)',
    ),
  );
}

function showOnboardingPage(kind, content) {
  onboardingMotion?.destroy();
  onboardingMotion = undefined;
  const page = document.createElement('main');
  page.className = `onboarding-page onboarding-active onboarding-${kind}-overlay`;
  page.innerHTML = `<header class="onboarding-window-bar" data-tauri-drag-region><strong data-tauri-drag-region translate="no">Brevia</strong></header>${renderOnboardingRail(kind)}<div class="onboarding-page-content onboarding-${kind}-content">${content}</div>`;
  revealOnboardingPage(page, kind);
  if (['language', 'permissions', 'setup', 'ai', 'phone'].includes(kind))
    onboardingMotion = window.BreviaOnboardingMotion.mount(
      onboardingPage.querySelector('.onboarding-rail'),
      kind,
      locale,
    );
}

function dismissOnboardingPage(next) {
  clearTimeout(onboardingAiDemoTimer);
  clearTimeout(onboardingSummaryDemoTimer);
  const page = onboardingPage;
  if (!page) return Promise.resolve();
  if (page.dismissPromise) return page.dismissPromise;
  if (next) {
    const motion = onboardingMotion;
    page.inert = true;
    void breviaClient?.stopPreview();
    page.dismissPromise = Promise.resolve()
      .then(next)
      .then(
        (result) => {
          if (result === false) {
            page.inert = false;
            delete page.dismissPromise;
            return;
          }
          if (onboardingMotion === motion) {
            motion?.destroy();
            onboardingMotion = undefined;
          }
          page.remove();
          if (onboardingPage === page) {
            onboardingPage = undefined;
            if (page.dataset.aiSettings === 'true' && settingsModal.hidden)
              document.body.classList.remove('modal-open');
          }
        },
        (error) => {
          page.inert = false;
          delete page.dismissPromise;
          throw error;
        },
      );
    return page.dismissPromise;
  }
  onboardingMotion?.destroy();
  onboardingMotion = undefined;
  void breviaClient?.stopPreview();
  page.inert = true;
  page.classList.remove('onboarding-page-enter');
  page.classList.add('onboarding-page-leave');
  if (page.dataset.aiSettings === 'true') {
    page.classList.remove('modal-enter');
    page.classList.add('modal-leave');
  }
  page.dismissPromise = new Promise((resolve) => {
    window.setTimeout(() => {
      page.remove();
      if (onboardingPage === page) {
        onboardingPage = undefined;
        if (page.dataset.aiSettings === 'true' && settingsModal.hidden)
          document.body.classList.remove('modal-open');
        next?.();
      }
      resolve();
    }, BreviaMotion.duration('state'));
  });
  return page.dismissPromise;
}

// 识别模型文案（8 语种）由 asr-copy.js 提供；这里只做取值与回退。
const asrText = (group, fallback = 'en') =>
  (asrCopy[group] || {})[locale] || (asrCopy[group] || {})[fallback] || {};
const onboardingVoiceprintId = 'eres2net-base-3dspeaker-zh';
/** 首启使用当前平台的识别模型清单，随应用安装的模型另行展示。 */
function onboardingAsrModels() {
  return refinedModels().filter((model) => !model.bundled);
}
/** 首启默认勾选：按界面语言推导的推荐模型。
 *
 * 用界面语言而不是让用户先选会议语言，是因为他在第 ① 步刚做过这个选择，因果关系自明。
 * @returns {string} 模型 id。 */
function onboardingRecommendedModelId() {
  return manifestDefaultRefinedModelId(locale) || DEFAULT_REFINED_MODEL_ID;
}
async function openOnboardingSetup() {
  try {
    if (initializationPromise) await initializationPromise;
  } catch (error) {
    showToast(`${t('配置或后端启动失败')}: ${userFacingError(error.message)}`, undefined, 'error');
    openOnboardingPermissions();
    return;
  }
  const copy = asrText('setup');
  const storageCopy = onboardingStorageCopy[locale] || onboardingStorageCopy.en;
  let locations;
  try {
    locations = await window.brevia.storage.locations();
  } catch (error) {
    showToast(error.message, undefined, 'error');
    return false;
  }
  const modelWords = asrText('model');
  const recommendedWords = asrCopy.recommended || {};
  const recommendedId = onboardingRecommendedModelId();
  const models = onboardingAsrModels();
  const voiceprint = modelCatalog.find((model) => model.id === onboardingVoiceprintId);
  if (voiceprint && !voiceprint.bundled) models.unshift(voiceprint);

  const cards = models
    .map((model) => {
      const installed = modelPaths.has(model.id);
      const words = modelWords[model.id] || {};
      const required = model.id === onboardingVoiceprintId;
      const isRecommended = model.id === recommendedId;
      const tagline = required ? t('声纹识别') : words.onboarding || words.tagline || '';
      const badge = required
        ? `<span class="asr-badge">${escapeHtml(t('必需'))}</span>`
        : isRecommended
          ? `<span class="asr-badge is-recommended">${escapeHtml(recommendedWords[locale] || '')}</span>`
          : '';
      return (
        `<label class="onboarding-model-card${isRecommended ? ' is-recommended' : ''}">` +
        `<input type="checkbox" name="onboarding-model" value="${escapeHtml(model.id)}"` +
        `${required ? ' checked disabled' : isRecommended ? ' checked' : ''} />` +
        `<span class="asr-card-body">` +
        `<span class="asr-card-head"><b>${escapeHtml(model.name)}</b>${badge}</span>` +
        `<small class="asr-tagline" title="${escapeHtml(tagline)}">${escapeHtml(tagline)}</small>` +
        `<i class="asr-size">${installed ? (modelLabels[locale] || modelLabels.en).installed : formatBytes(model.size_bytes || 0)}</i>` +
        `</span></label>`
      );
    })
    .join('');

  const bundled = modelCatalog.filter((model) => model.bundled);
  const bundledSize = bundled.reduce((total, model) => total + (model.size_bytes || 0), 0);
  const bundledDetail = bundled.length
    ? bundled.map((model) => model.name).join(' · ')
    : copy.bundledDetail;
  const bundledRow =
    `<div class="onboarding-bundled"><span><b>${escapeHtml(copy.bundledTitle || '')}</b>` +
    `<small>${escapeHtml(bundledDetail || '')}</small></span>` +
    `<i>${escapeHtml(formatBytes(bundledSize))}</i></div>`;

  const storageRow = (key, label, managed) =>
    `<div class="onboarding-folder-row"><span><b>${escapeHtml(label)}</b><small class="onboarding-folder-path" data-storage-path="${key}" title="${escapeHtml(locations[key])}">${escapeHtml(locations[key])}</small></span><button class="secondary" data-select-storage="${key}" type="button"${managed ? '' : ' disabled'}>${escapeHtml(storageCopy.choose)}</button></div>`;
  const storageRows = `<details class="onboarding-section onboarding-folder-section" open><summary>${escapeHtml(storageCopy.title)}${interfaceIcon('chevron-down')}</summary>${storageRow('models', storageCopy.models, locations.modelsManaged)}${storageRow('recordings', storageCopy.recordings, locations.recordingsManaged)}</details>`;

  showOnboardingPage(
    'setup',
    `<section class="onboarding-setup-page">` +
      `<header><img class="onboarding-brand" src="./assets/brevia-logo.svg" alt="Brevia" /><h1>${escapeHtml(copy.title || '')}</h1></header>` +
      `<div class="onboarding-setup-sections">` +
      storageRows +
      `<section class="onboarding-section onboarding-model-selection">` +
      `<div class="onboarding-model-heading"><h2>${t('选择模型')}</h2><div class="onboarding-model-source">${chinaModelSourceToggle()}</div></div><div class="onboarding-model-grid">${cards}</div></section>` +
      `<section class="onboarding-section onboarding-bundled-section">${bundledRow}</section>` +
      `</div>` +
      `<div class="onboarding-actions"><div class="onboarding-model-summary"><strong>${escapeHtml(copy.estimate || '')}: <span data-onboarding-estimate></span></strong><small data-onboarding-guard hidden>${escapeHtml(copy.atLeastOne || '')}</small></div><button class="secondary onboarding-previous" data-onboarding-back-language type="button">${t('上一步')}</button><button class="secondary" data-finish-onboarding type="button">${escapeHtml(copy.later || '')}</button><button class="modal-action" data-download-onboarding-models type="button">${escapeHtml(copy.download || '')}${interfaceIcon('arrow-right')}</button></div></section>`,
  );

  updateOnboardingSetup();
  onboardingPage.addEventListener('change', (event) => {
    if (event.target.matches('[name="onboarding-model"]')) updateOnboardingSetup();
    if (event.target.matches('[data-china-model-source]'))
      localStorage.setItem('brevia-china-model-source', event.target.checked);
  });
  onboardingPage.addEventListener('click', async (event) => {
    if (event.target.closest('[data-onboarding-back-language]')) {
      dismissOnboardingPage(openOnboardingPermissions);
      return;
    }
    const select = event.target.closest('[data-select-storage]');
    if (select) {
      try {
        const directory = await window.brevia.storage.chooseFolder();
        if (directory) {
          locations[select.dataset.selectStorage] = directory;
          const path = onboardingPage.querySelector(
            `[data-storage-path="${select.dataset.selectStorage}"]`,
          );
          path.textContent = directory;
          path.title = directory;
        }
      } catch (error) {
        showToast(error.message, undefined, 'error');
      }
      return;
    }
    const download = event.target.closest('[data-download-onboarding-models]');
    const later = event.target.closest('[data-finish-onboarding]');
    if (!download && !later) return;
    if (download && !onboardingModelReady) return;
    download?.setAttribute('disabled', '');
    later?.setAttribute('disabled', '');
    try {
      await withStorageMigration(async () => {
        const result = await window.brevia.storage.setupLocations({
          models: locations.models,
          recordings: locations.recordings,
        });
        if (result.data) applyInitializationResult(result.data);
        if (download) {
          // 更换存储位置后按目标模型库重算。离线字幕就绪提示只跟踪转写模型。
          onboardingModelIds = selectedOnboardingDownloads();
          window.BreviaOnboarding.beginDownloads(
            onboardingModelIds.filter((id) => id !== onboardingVoiceprintId),
          );
          downloadRequiredModels(onboardingModelIds);
        }
      });
      await dismissOnboardingPage(openOnboardingAi);
    } catch (error) {
      showToast(storageErrorMessage(error), undefined, 'error');
      if (download) download.disabled = false;
      if (later) later.disabled = false;
    }
  });
}

function selectedOnboardingDownloads() {
  return [...onboardingPage.querySelectorAll('[name="onboarding-model"]:checked')]
    .map((input) => input.value)
    .filter((id) => !modelPaths.has(id));
}

function updateOnboardingSetup() {
  onboardingModelIds = selectedOnboardingDownloads();
  const size = onboardingModelIds.reduce((total, modelId) => total + modelSize(modelId), 0);
  const estimate = onboardingPage.querySelector('[data-onboarding-estimate]');
  if (estimate) estimate.textContent = formatBytes(size);
  // 已装的转写模型即使未勾选也能生成字幕。声纹模型不能单独满足这一条件。
  const missing = !refinedModels().some(
    (model) => modelPaths.has(model.id) || onboardingModelIds.includes(model.id),
  );
  onboardingModelReady = !missing;
  const download = onboardingPage.querySelector('[data-download-onboarding-models]');
  const guard = onboardingPage.querySelector('[data-onboarding-guard]');
  if (download) download.disabled = missing;
  if (guard) guard.hidden = !missing;
}

async function finishOnboarding() {
  const firstEntry = window.BreviaOnboarding.isFirstLaunch();
  const page = onboardingPage;
  window.BreviaOnboarding.complete();
  closeModal();
  if (!firstEntry || !page?.classList.contains('onboarding-page')) return;
  document.body.classList.add('onboarding-handoff');
  try {
    await showView('home');
    page.inert = true;
    page.style.pointerEvents = 'none';
    await BreviaMotion.welcome(page, document.querySelector('.app-shell'));
  } finally {
    page.remove();
    if (onboardingPage === page) onboardingPage = undefined;
    document.body.classList.remove('onboarding-handoff');
  }
}
// Onboarding 的 AI 辅助配置页（PRD §22）：离线功能配置之后进入。
const aiOnboardingCopy = window.BreviaLocaleData.appCopy.aiOnboardingCopy;
const aiOnboardingDemoCopy = window.BreviaLocaleData.appCopy.aiOnboardingDemoCopy;
// AI 会议纪要演示：会后左下角出现任务卡片（进度条），随后显示整理好的纪要。
const aiOnboardingSummaryDemoCopy = window.BreviaLocaleData.appCopy.aiOnboardingSummaryDemoCopy;
function onboardingAiSwitch(name, label, checked) {
  return `<label class="preference-toggle">
    <input type="checkbox" role="switch" name="${name}" aria-label="${escapeHtml(label)}"${checked ? ' checked' : ''} />
    <span></span>
  </label>`;
}

/** 只对照本地示例，不读取会议内容或发起润色请求。 */
function onboardingPolishCard(copy) {
  const sample = copy.polish;
  return `<section class="onboarding-section onboarding-ai-feature onboarding-ai-row">
    <div class="onboarding-ai-copy">
      <div class="onboarding-ai-feature-head">
        <span class="onboarding-ai-icon">${interfaceIcon('ai')}</span>
        <h2>${escapeHtml(t('AI 润色'))}</h2>
        <span class="onboarding-ai-timing">${escapeHtml(copy.during)}</span>
        ${onboardingAiSwitch('onboarding-polish-enabled', t('实时润色'), transcriptPolish.autoEnabled())}
      </div>
      <p class="onboarding-ai-feature-desc">${escapeHtml(sample.description)}</p>
    </div>
    <div class="onboarding-ai-frame" data-onboarding-polish-demo>
      <div class="onboarding-preview-paper">
        <h3>${escapeHtml(t('转写原文'))}</h3>
        <blockquote class="onboarding-demo-transcript">${escapeHtml(sample.before)}</blockquote>
        <div class="onboarding-polish-output">
          <b>${escapeHtml(t('实时润色'))}</b><p>${renderPolishedTranscript(sample.before, sample.live).html}</p>
        </div>
      </div>
    </div>
  </section>`;
}

function openOnboardingAi(settingsMode = false) {
  const copy = aiOnboardingCopy[locale] || aiOnboardingCopy.en;
  // 低配设备默认「暂不开启」实时 AI 笔记（太耗资源），仅保留会后一次性的 AI 会议纪要。
  const defaultProactivity = settingsMode
    ? aiAssistConfig.proactivity
    : deviceIsWeak()
      ? 'off'
      : 'assist';
  const levels = copy.levels
    .filter(([value]) => ['quiet', 'assist', 'auto'].includes(value))
    .map(([value]) => [value, t({ quiet: '手动', assist: '适度', auto: '主动' }[value])]);
  const summaryIcon = interfaceIcon('document');
  const notesIcon = interfaceIcon('notes');
  const glossaryConfig = glossaryUI.settings();
  const content = `<section class="${settingsMode ? 'ai-features-content' : 'onboarding-setup-page'} onboarding-ai-setup-page">
    ${settingsMode ? '' : `<header><h1>${escapeHtml(copy.title)}</h1></header>`}
    <div class="onboarding-ai-sections">    ${settingsMode ? '' : `<div class="onboarding-shared-service"><span>${interfaceIcon('model')}<b>${escapeHtml(copy.serviceTitle)}</b><small>${escapeHtml(copy.serviceHint)}</small></span><button class="secondary" data-configure-ai-summary type="button">${escapeHtml(t('配置服务'))}</button></div>`}
<section class="onboarding-section onboarding-ai-feature onboarding-ai-row">
      <div class="onboarding-ai-copy">
        <div class="onboarding-ai-feature-head"><span class="onboarding-ai-icon">${notesIcon}</span><h2>${escapeHtml(t('AI 笔记'))}</h2><span class="onboarding-ai-timing">${escapeHtml(copy.during)}</span>${onboardingAiSwitch('onboarding-ai-enabled', copy.enableLiveNotes, settingsMode ? aiAssistConfig.enabled : defaultProactivity !== 'off')}</div>
        <p class="onboarding-ai-feature-desc">${escapeHtml(copy.liveNotesDesc)}</p>
        <div class="onboarding-ai-levels"><div class="flow-select onboarding-ai-segments" role="radiogroup" aria-label="${escapeHtml(copy.proactivityTitle)}"><input type="hidden" name="onboarding-ai-proactivity" value="${defaultProactivity === 'off' ? 'assist' : defaultProactivity}" /><div class="flow-select-options">${levels.map(([value, title]) => `<button type="button" role="radio" aria-checked="${value === (defaultProactivity === 'off' ? 'assist' : defaultProactivity)}" data-flow-select-choice="onboarding-ai-proactivity" data-value="${value}">${escapeHtml(title)}</button>`).join('')}</div></div></div>
        <dl class="onboarding-ai-mode-guide">${copy.levels
          .filter(([value]) => value !== 'off')
          .map(
            ([value, , description]) =>
              `<div><dt>${escapeHtml(t({ quiet: '手动', assist: '适度', auto: '主动' }[value]))}</dt><dd>${escapeHtml(description)}</dd></div>`,
          )
          .join('')}</dl>
        ${settingsMode ? `<button class="secondary" data-configure-ai-notes type="button">${escapeHtml(t('配置 AI 笔记'))}</button>` : ''}
      </div><div class="onboarding-ai-frame"><aside class="onboarding-ai-demo" data-onboarding-ai-demo></aside></div>
    </section>
    <section class="onboarding-section onboarding-ai-feature onboarding-ai-row">
      <div class="onboarding-ai-copy">
        <div class="onboarding-ai-feature-head"><span class="onboarding-ai-icon">${summaryIcon}</span><h2>${escapeHtml(copy.meetingNotesTitle)}</h2><span class="onboarding-ai-timing">${escapeHtml(copy.after)}</span>${onboardingAiSwitch('onboarding-summary-enabled', copy.meetingNotesTitle, summaryConfig.enabled)}</div>
        <p class="onboarding-ai-feature-desc">${escapeHtml(copy.meetingNotesDesc)}</p>
        ${settingsMode ? `<div class="onboarding-ai-ways"><label><input type="radio" name="onboarding-ai-way" value="built-in"${summaryConfig.provider === 'built-in' ? ' checked' : ''} /><span><b>${escapeHtml(copy.builtin)}</b><small>${escapeHtml(copy.builtinHint)}</small></span></label><label><input type="radio" name="onboarding-ai-way" value="online"${summaryConfig.provider !== 'built-in' ? ' checked' : ''} /><span><b>${escapeHtml(copy.online)}${recommendTag(deviceIsWeak())}</b><small>${escapeHtml(copy.onlineHint)}</small></span></label></div>` : ''}
        ${settingsMode ? `<button class="secondary" data-configure-ai-summary type="button">${escapeHtml(t('配置服务'))}</button>` : ''}
      </div><div class="onboarding-ai-frame" data-onboarding-summary-demo></div>
    </section>
    ${onboardingPolishCard(copy)}
    <section class="onboarding-section onboarding-ai-feature onboarding-ai-row">
      <div class="onboarding-ai-copy"><div class="onboarding-ai-feature-head"><span class="onboarding-ai-icon">${interfaceIcon('notebook')}</span><h2>${escapeHtml(t('术语库'))}</h2>${onboardingAiSwitch('onboarding-glossary-enabled', t('自动识别术语'), glossaryConfig.enabled)}</div>
      <p class="onboarding-ai-feature-desc">${t('积累已确认的术语，让后续会议纪要越来越准确。')}</p>
      <div class="flow-select onboarding-ai-segments" data-glossary-levels role="radiogroup" aria-label="${t('触发程度')}"><input type="hidden" name="onboarding-glossary-sensitivity" value="${glossaryConfig.sensitivity}"><div class="flow-select-options">${[
        ['low', '低'],
        ['balanced', '适中'],
        ['high', '高'],
      ]
        .map(
          ([value, label]) =>
            `<button type="button" role="radio" aria-checked="${value === glossaryConfig.sensitivity}" data-onboarding-glossary-level="${value}" data-value="${{ low: 'quiet', balanced: 'assist', high: 'auto' }[value]}">${t(label)}</button>`,
        )
        .join('')}</div></div>
      <dl class="onboarding-ai-mode-guide">${[
        ['低', '仅提示证据明确、影响理解的术语问题。'],
        ['适中', '同时提示较可能的误识别和含义歧义。'],
        ['高', '也提示需要人工判断的不确定术语。'],
      ]
        .map(([level, desc]) => `<div><dt>${t(level)}</dt><dd>${t(desc)}</dd></div>`)
        .join('')}</dl></div>
      <div class="onboarding-ai-frame onboarding-glossary-frame">${glossaryUI.demo()}</div>
    </section>
    </div>
    <footer class="onboarding-ai-footer"><div class="onboarding-actions">${settingsMode ? '' : `<button class="secondary onboarding-previous" data-onboarding-back-language type="button">${escapeHtml(t('上一步'))}</button>`}<button class="secondary" data-onboarding-ai-skip type="button">${escapeHtml(settingsMode ? t('取消') : copy.skip)}</button><button class="modal-action" data-onboarding-ai-finish type="button">${escapeHtml(settingsMode ? t('保存配置') : t('下一步'))}${settingsMode ? '' : interfaceIcon('arrow-right')}</button></div></footer>
  </section>`;
  if (settingsMode) {
    onboardingPage = document.createElement('div');
    onboardingPage.className = `modal-backdrop ai-features-modal${activeView === 'settings' ? ' settings-page' : ''}`;
    onboardingPage.innerHTML = `${activeView === 'settings' ? renderSettingsNavigation('ai-features') : ''}<section class="modal-panel" role="${activeView === 'settings' ? 'region' : 'dialog'}" aria-modal="${activeView !== 'settings'}" aria-labelledby="ai-features-title"><header class="modal-head"><div class="modal-title"><h2 id="ai-features-title">${escapeHtml(t('AI 功能'))}</h2></div><button class="modal-close" data-close-ai-features type="button" aria-label="${escapeHtml(t('关闭'))}">${interfaceIcon('close')}</button></header><div class="modal-body">${content}</div></section>`;
    onboardingPage.classList.add('modal-enter');
    document.body.append(onboardingPage);
    document.body.classList.add('modal-open');
  } else showOnboardingPage('ai', content);
  onboardingPage.dataset.aiSettings = String(settingsMode);
  onboardingPage.addEventListener('keydown', (event) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    const group = event.target.closest('.onboarding-ai-segments');
    if (!group) return;
    const options = [...group.querySelectorAll('[role="radio"]:not(:disabled)')];
    const selected = options.indexOf(document.activeElement);
    if (selected < 0) return;
    event.preventDefault();
    const index =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? options.length - 1
          : (selected + (event.key === 'ArrowLeft' ? -1 : 1) + options.length) % options.length;
    options[index].focus();
    options[index].click();
  });
  const glossaryLevels = onboardingPage.querySelector('[data-glossary-levels]');
  const syncGlossary = () => {
    const enabled = onboardingPage.querySelector('[name="onboarding-glossary-enabled"]').checked;
    for (const button of glossaryLevels.querySelectorAll('button')) button.disabled = !enabled;
    onboardingPage
      .querySelector('.onboarding-glossary-frame')
      .classList.toggle('is-disabled', !enabled);
  };
  onboardingPage.querySelector('[name="onboarding-glossary-enabled"]').onchange = syncGlossary;
  for (const button of glossaryLevels.querySelectorAll('button'))
    button.onclick = () => {
      glossaryLevels.querySelector('input').value = button.dataset.onboardingGlossaryLevel;
      for (const option of glossaryLevels.querySelectorAll('button'))
        option.setAttribute('aria-checked', String(option === button));
    };
  syncGlossary();
  renderOnboardingAiDemo();
  const syncSummarySwitch = () => {
    const enabled = onboardingPage.querySelector('[name="onboarding-summary-enabled"]').checked;
    onboardingPage.querySelectorAll('[name="onboarding-ai-way"]').forEach((option) => {
      option.disabled = !enabled;
    });
    onboardingPage.querySelector('[data-configure-ai-summary]').disabled = settingsMode
      ? !enabled
      : false;
    onboardingPage
      .querySelector('[data-onboarding-summary-demo]')
      .classList.toggle('is-disabled', !enabled);
    renderOnboardingSummaryDemo();
  };
  syncSummarySwitch();
  onboardingPage.addEventListener('change', (event) => {
    if (event.target.matches('[name="onboarding-summary-enabled"]')) syncSummarySwitch();
    if (
      event.target.matches('[name="onboarding-ai-proactivity"], [name="onboarding-ai-enabled"]')
    ) {
      renderOnboardingAiDemo();
    }
  });
  onboardingPage.addEventListener('click', (event) => {
    const destination = event.target.closest('[data-settings-page]');
    if (destination) {
      const kind = destination.dataset.settingsPage;
      if (kind !== 'ai-features')
        dismissOnboardingPage(() => {
          if (kind !== 'general') return openModal(kind);
        });
      return;
    }
    if (
      settingsMode &&
      (event.target === onboardingPage || event.target.closest('[data-close-ai-features]'))
    ) {
      dismissOnboardingPage();
      return;
    }
    const toggle = event.target.closest('.onboarding-ai-levels [data-flow-select-toggle]');
    if (toggle) {
      if (toggle.disabled) return;
      const options = toggle.parentElement.querySelector('.flow-select-options');
      options.hidden = !options.hidden;
      toggle.setAttribute('aria-expanded', String(!options.hidden));
      return;
    }
    const choice = event.target.closest('[data-flow-select-choice="onboarding-ai-proactivity"]');
    if (choice) {
      if (choice.disabled) return;
      const select = choice.closest('.flow-select');
      const input = select.querySelector('input');
      input.value = choice.dataset.value;
      select.querySelectorAll('[role="radio"]').forEach((option) => {
        option.setAttribute('aria-checked', String(option === choice));
      });
      input.dispatchEvent(new Event('change', { bubbles: true }));
      return;
    }
    const aiWay = event.target.closest('.onboarding-ai-ways label');
    if (aiWay || event.target.closest('[data-configure-ai-summary]')) {
      if (aiWay && !event.target.matches('input')) return;
      if (
        settingsMode &&
        !onboardingPage.querySelector('[name="onboarding-summary-enabled"]').checked
      )
        return;
      onboardingOnlineProvider =
        settingsMode &&
        (
          aiWay?.querySelector('input') ||
          onboardingPage.querySelector('[name="onboarding-ai-way"]:checked')
        ).value !== 'built-in';
      onboardingBuiltinProvider = !settingsMode || !onboardingOnlineProvider;
      summaryConfigDraft = structuredClone(summaryConfig);
      summaryConfigDraft.provider = !settingsMode
        ? summaryConfig.provider
        : onboardingOnlineProvider
          ? summaryConfig.provider === 'built-in'
            ? 'openai'
            : summaryConfig.provider
          : 'built-in';
      if (!aiWay) event.preventDefault();
      openModal('summary-model', aiWay || event.target.closest('[data-configure-ai-summary]'));
      return;
    }
    if (event.target.closest('[data-configure-ai-notes]')) {
      aiAssistConfigDraft = structuredClone(aiAssistConfig);
      aiAssistConfigDraft.enabled = onboardingPage.querySelector(
        '[name="onboarding-ai-enabled"]',
      ).checked;
      aiAssistConfigDraft.proactivity =
        onboardingPage.querySelector('[name="onboarding-ai-proactivity"]').value || 'assist';
      event.preventDefault();
      openModal('ai-assist', event.target.closest('[data-configure-ai-notes]'));
      return;
    }
    if (event.target.closest('[data-onboarding-back-language]')) {
      dismissOnboardingPage(settingsMode ? undefined : openOnboardingSetup);
      return;
    }
    if (event.target.closest('[data-onboarding-ai-finish]')) {
      void finishAiOnboarding(undefined, settingsMode);
      return;
    }
    if (event.target.closest('[data-onboarding-ai-skip]')) {
      if (settingsMode) dismissOnboardingPage();
      else void finishAiOnboarding(false);
      return;
    }
  });
}
async function finishAiOnboarding(forceEnabled, settingsMode = false) {
  const proactivity =
    onboardingPage.querySelector('[name="onboarding-ai-proactivity"]')?.value || 'assist';
  const enabled =
    typeof forceEnabled === 'boolean'
      ? forceEnabled
      : onboardingPage.querySelector('[name="onboarding-ai-enabled"]')?.checked;
  const autoPolish =
    forceEnabled !== false &&
    onboardingPage.querySelector('[name="onboarding-polish-enabled"]').checked;
  const summaryEnabled =
    forceEnabled === false
      ? false
      : Boolean(onboardingPage.querySelector('[name="onboarding-summary-enabled"]')?.checked);
  if (settingsMode) {
    const ready = (config) => {
      const connection = requestConfig(config);
      return connection && (connection.provider !== 'built-in' || modelPaths.has(connection.model));
    };
    if (summaryEnabled && !ready(summaryConfig)) {
      showToast(t('请先选择或填写纪要模型。'));
      return;
    }
    if (enabled && !ready(aiAssistConfig)) {
      showToast(t('请先选择或填写 AI 笔记模型。'));
      return;
    }
  }
  // 首启只有一个服务入口，沿用两种配置的存储结构，共用连接与密钥引用。
  if (!settingsMode) {
    aiAssistConfig.provider = summaryConfig.provider;
    aiAssistConfig.providers = sharedProviderConnections(summaryConfig.providers);
  }
  summaryConfig.enabled = summaryEnabled;
  summaryConfigRevision += 1;
  aiAssistConfig.enabled = enabled;
  aiAssistConfig.proactivity = ['quiet', 'assist', 'auto'].includes(proactivity)
    ? proactivity
    : 'assist';
  aiAssistConfigRevision += 1;
  try {
    await Promise.all([
      persistSummaryConfig(),
      persistAiAssistConfig(),
      glossaryUI.configure({
        enabled:
          forceEnabled === false
            ? false
            : Boolean(
                onboardingPage.querySelector('[name="onboarding-glossary-enabled"]')?.checked,
              ),
        sensitivity:
          onboardingPage.querySelector('[name="onboarding-glossary-sensitivity"]')?.value ||
          'balanced',
      }),
    ]);
    transcriptPolish.setAutoEnabled(autoPolish);
  } catch (error) {
    showToast(error.message, undefined, 'error');
    return;
  }
  if (settingsMode) {
    aiAssistTemporarilyDisabled = false;
    renderAiAssistToggle();
    const meetingId = breviaClient?.state.meeting?.id;
    if (meetingActive && meetingId) {
      if (aiAssistEnabled()) void startAiNoteForMeeting(meetingId);
      else stopAiNoteForMeeting(meetingId);
    }
    dismissOnboardingPage();
    showToast(t('已保存'), undefined, 'success');
  } else dismissOnboardingPage(openOnboardingMobile);
}

function openOnboardingMobile() {
  const platforms = (mobileConnectionContent || document.getElementById('mobile-dialog'))
    .querySelector('.mobile-install-platforms')
    .cloneNode(true);
  platforms.querySelectorAll('.mobile-install-platform').forEach((platform) => {
    const heading = platform.querySelector('h4');
    const android = heading.textContent.includes('Android');
    heading.querySelector('[data-interface-icon]').innerHTML = interfaceIcon('phone');
    const qr = platform.querySelector('.mobile-install-qr');
    const body = platform.querySelector(':scope > div');
    body.querySelector('p').remove();
    platform.prepend(heading, qr);
    body.insertAdjacentHTML(
      'afterbegin',
      `<b class="onboarding-install-scan">${escapeHtml(t(android ? '扫码下载 Android APK' : '扫码安装 Brevia'))}</b>`,
    );
  });
  // 原模板 iPhone 在前；引导按设计把 Android 放在左侧。
  platforms.prepend(platforms.lastElementChild);
  showOnboardingPage(
    'phone',
    `<section class="onboarding-setup-page onboarding-mobile-page">
      <header><h1>${t('连接你的手机')}</h1></header>
      <div class="onboarding-setup-sections">
        <section class="onboarding-section onboarding-mobile-downloads">${platforms.outerHTML}</section>
        <div class="onboarding-phone-mechanism"><span>${interfaceIcon('phone')}<span><b>${t('手机采集与保存')}</b><small>${t('在手机上录制会议或对话，录音保存在手机中。')}</small></span></span><i aria-hidden="true">${interfaceIcon('arrow-right')}</i><span>${interfaceIcon('laptop')}<span><b>${t('电脑转写与 AI 整理')}</b><small>${t('连接电脑后转写并整理会议内容。')}</small></span></span></div>
        <div class="onboarding-phone-pair"><b>${t('已安装手机端？')}</b><small>${t('在手机上打开 Brevia，连接新设备，开始使用。')}</small><button class="modal-action" data-onboarding-mobile-pair type="button">${t('连接新设备')}</button></div>
      </div>
      <div class="onboarding-actions"><button class="secondary onboarding-previous" data-onboarding-mobile-back type="button">${t('上一步')}</button><button class="secondary" data-onboarding-mobile-skip type="button">${t('稍后')}</button><button class="modal-action" data-onboarding-mobile-next type="button">${t('开始使用')}</button></div>
    </section>`,
  );
  onboardingPage.addEventListener('click', (event) => {
    if (event.target.closest('[data-onboarding-mobile-pair]'))
      (mobileConnectionContent || document.getElementById('mobile-dialog'))
        .querySelector('#mobile-pair')
        .click();
    else if (event.target.closest('[data-onboarding-mobile-back]'))
      dismissOnboardingPage(openOnboardingAi);
    else if (event.target.closest('[data-onboarding-mobile-skip], [data-onboarding-mobile-next]'))
      dismissOnboardingPage(finishOnboarding);
  });
}

function openOnboardingPermissions(fixtureStatus) {
  const copy = onboardingCopy[locale] || onboardingCopy.en;
  const steps = [
    ['microphone', t('麦克风')],
    ['screen', t('系统音频')],
  ];
  const placeholders = steps
    .map(
      ([permission, label]) =>
        `<div class="onboarding-permission" aria-busy="true">${interfaceIcon(permission === 'microphone' ? 'microphone' : 'appearance')}<span class="onboarding-permission-copy"><b>${label}</b></span><span class="permission-status">${t('加载中')}</span></div>`,
    )
    .join('');
  showOnboardingPage(
    'permissions',
    `<section class="onboarding-setup-page onboarding-permissions-page"><header><h1>${t('准备好记录对话')}</h1></header><section class="onboarding-section" data-onboarding-permissions>${placeholders}</section><div class="onboarding-actions"><button class="secondary onboarding-previous" data-onboarding-back-language type="button">${t('上一步')}</button><button class="secondary" data-skip-onboarding-permissions type="button">${copy.later}</button><button class="modal-action" data-finish-onboarding type="button" disabled>${t('下一步')}${interfaceIcon('arrow-right')}</button></div></section>`,
  );
  const page = onboardingPage;
  const section = onboardingPage.querySelector('[data-onboarding-permissions]');
  const continueButton = onboardingPage.querySelector('[data-finish-onboarding]');
  let microphonePreviewed = false;
  let renderedStatus;
  const render = async () => {
    // 隔离截图可传固定权限状态；正常入口始终读取操作系统。
    const status = fixtureStatus || (await window.brevia.permissions.status());
    if (onboardingPage !== page) return;
    const signature = JSON.stringify([
      status,
      unknownScreenLabel(),
      [...grantedPermissions],
      [...permissionRequests],
    ]);
    if (signature === renderedStatus) return;
    renderedStatus = signature;
    const permissionGranted = (permission) =>
      grantedPermissions.has(permission) ||
      status[permission] === 'granted' ||
      (permission === 'screen' && systemAudioAllowed(status));
    section.innerHTML = steps
      .map(([permission, label]) => {
        const unsupported = permission === 'screen' && status.systemAudioSupported === false;
        const granted = permissionGranted(permission);
        const value = granted ? 'granted' : status[permission];
        const uncertain = permission === 'screen' && value === 'unknown';
        const pending = permissionRequests.has(permission);
        const canRequest =
          !['denied', 'restricted'].includes(value) &&
          (permission === 'screen' || value === 'not-determined');
        const action = granted
          ? ''
          : unsupported
            ? `<button class="secondary onboarding-permission-action" type="button" disabled>${t('不可用')}</button>`
            : `<button class="modal-action onboarding-permission-action" data-request-onboarding-permission="${permission}"${canRequest ? '' : ' data-permission-settings'} type="button" title="${escapeHtml(!canRequest ? permissionSettingsPath(permission, status) : uncertain && screenProbe === null ? t('播放其他应用的声音后重新检测。') : label)}"${pending ? ' disabled aria-busy="true"' : ''}>${t(pending ? '正在请求权限…' : uncertain && screenProbe !== undefined ? '重新检测' : '申请权限')}</button>`;
        const meter =
          permission === 'microphone' && granted
            ? `<i class="input-meter onboarding-mic-meter" data-onboarding-mic-level aria-label="${t('麦克风')} ${t('音量')}"></i>`
            : '';
        return `<div class="onboarding-permission${granted ? ' is-granted' : ''}">${interfaceIcon(permission === 'microphone' ? 'microphone' : 'appearance')}<span class="onboarding-permission-copy"><span class="onboarding-permission-title"><b>${label}</b>${meter}</span></span><span class="permission-status${granted ? ' is-granted' : value === 'denied' ? ' is-denied' : ''}">${granted ? checkIconSvg + t('已允许') : unsupported ? '' : t(uncertain ? unknownScreenLabel() : '未授权')}</span>${action}</div>`;
      })
      .join('');
    if (permissionGranted('microphone') && !microphonePreviewed) {
      microphonePreviewed = true;
      void breviaClient?.previewMic().catch((error) => {
        microphonePreviewed = false;
        showToast(error.message, undefined, 'error');
      });
    }
    if (!permissionGranted('microphone') && microphonePreviewed) {
      microphonePreviewed = false;
      void breviaClient?.stopPreview();
    }
    continueButton.disabled = !permissionGranted('microphone');
  };
  const grantedPermissions = new Set();
  const refresh = () =>
    render().catch((error) => {
      if (onboardingPage === page) showToast(error.message, undefined, 'error');
    });
  void refresh();
  const permissionPoll = window.setInterval(() => {
    if (onboardingPage !== page) {
      window.clearInterval(permissionPoll);
      return;
    }
    void refresh();
  }, 1000);
  onboardingPage.addEventListener('click', async (event) => {
    if (event.target.closest('[data-onboarding-back-language]')) {
      dismissOnboardingPage(() => openOnboardingLanguage(onboardingSelectedLocale));
      return;
    }
    if (event.target.closest('[data-finish-onboarding]')) {
      dismissOnboardingPage(openOnboardingSetup);
      return;
    }
    if (event.target.closest('[data-skip-onboarding-permissions]')) {
      dismissOnboardingPage(openOnboardingSetup);
      return;
    }
    const button = event.target.closest('[data-request-onboarding-permission]');
    if (!button) return;
    const kind = button.dataset.requestOnboardingPermission;
    if (permissionRequests.has(kind)) return;
    permissionRequests.add(kind);
    void refresh();
    try {
      if (button.hasAttribute('data-permission-settings')) {
        await (kind === 'screen'
          ? window.brevia.permissions.openScreenSettings()
          : window.brevia.permissions.openMicrophoneSettings());
      } else if ((await requestPermissionAccess(kind)) === true && kind !== 'screen')
        grantedPermissions.add(kind);
    } catch (error) {
      showToast(error.message, undefined, 'error');
    } finally {
      permissionRequests.delete(kind);
      await refresh();
    }
  });
}

document.addEventListener('click', async (event) => {
  const button = event.target.closest('[data-settings-modal]');
  if (button) {
    event.preventDefault();
    await openModal(button.dataset.settingsModal, button);
    return;
  }
  if (!event.target.closest('#settings-view, .settings-folder-paths')) return;
  const destination = event.target.closest('[data-settings-page]');
  if (destination) {
    if (destination.dataset.settingsPage !== 'general')
      await openModal(destination.dataset.settingsPage);
    return;
  }
  const toggle = event.target.closest('[data-flow-select-toggle]');
  if (toggle) {
    const choices = toggle.parentElement.querySelector('.flow-select-options');
    choices.hidden = !choices.hidden;
    fitFlowSelectOptions(choices, toggle);
    toggle.setAttribute('aria-expanded', String(!choices.hidden));
    return;
  }
  const preference = event.target.closest('[data-flow-select-choice]');
  if (preference?.dataset.flowSelectChoice === 'interface-language') {
    applyLanguage(preference.dataset.value);
    return;
  }
  if (preference?.dataset.flowSelectChoice === 'interface-theme') {
    applyTheme(preference.dataset.value);
    return;
  }
  const folder = event.target.closest('[data-change-folder]');
  if (folder) {
    folder.disabled = true;
    try {
      const chosen = await window.brevia.storage.chooseFolder();
      if (!chosen) return;
      await withStorageMigration(async () => {
        const locations = await window.brevia.storage.locations();
        playerAudio.pause();
        playerAudio.removeAttribute('src');
        playbackStarted = false;
        renderMiniPlayback();
        const result = await window.brevia.storage.setupLocations({
          ...locations,
          [folder.dataset.changeFolder]: chosen,
        });
        if (result.data) {
          applyInitializationResult(result.data);
          if (currentMeetingDetail?.id) {
            const meeting = await window.brevia.meeting.get({
              meeting_id: currentMeetingDetail.id,
            });
            if (currentMeetingDetail?.id === meeting.id) applyBackendDetail(meeting);
          }
        }
        await refreshSettingsFolderRows();
        if (result.changed)
          showToast(
            (onboardingStorageCopy[locale] || onboardingStorageCopy.en).moved,
            undefined,
            'success',
          );
      });
    } catch (error) {
      showToast(storageErrorMessage(error), undefined, 'error');
    } finally {
      folder.disabled = false;
    }
    return;
  }
  if (event.target.closest('[data-open-whats-new]')) openModal('whats-new');
});
speakerProfileCard
  .querySelector('button')
  .addEventListener('click', () => openModal('speaker-profiles'));
// 模型是否已安装只由 modelPaths 表示（后端每次 models.list() 都会给出权威 path）。
// 这里以前还维护过一份 installedModelNames（按显示名，靠 `.replace(' 0.6B int8', '')`
// 去凑 i18n 里的名字），但它没有任何读者：installModel / deleteInstalledModel /
// isModelInstalled 三个函数只是为了喂它。整条链路已删除。
const modelPaths = new Map();
const modelPathLookups = new Map();
/** 热切换当前会议的实时配置（语言/整句识别模型）。@param {object} changes 部分配置。@returns {Promise<void>} */
async function reconfigureLive(changes) {
  const meetingId = breviaClient?.state.meeting?.id;
  if (!window.brevia || !meetingId) return false;
  // 乐观应用，以便控件感觉即时；meeting.reconfigured 事件确认它。
  const previous = { ...liveConfig };
  liveConfig = { ...liveConfig, ...changes };
  try {
    const result = await window.brevia.meeting.reconfigure({ meeting_id: meetingId, ...changes });
    if (result?.model_required) {
      // 模型没装：排队等下载完成后再切换，避免用户以为「点了没反应」。
      liveConfig = previous;
      queueModelTask(
        'meeting.reconfigure',
        { meeting_id: meetingId, ...changes },
        result.model_required,
      );
      downloadRequiredModels(result.model_required);
      activateTaskCard(document.querySelector('#model-download-queue'));
      showToast(t('正在下载模型，完成后会自动切换'), undefined, 'pending');
      return false;
    }
    return true;
  } catch (error) {
    liveConfig = previous;
    showToast(error.message, undefined, 'error');
    return false;
  }
}
settingsModal.addEventListener('toggle', (event) => {
  if (
    event.newState === 'closed' &&
    settingsModal.hasAttribute('popover') &&
    !settingsModal.matches(':popover-open')
  )
    closeModal();
});
settingsModal.addEventListener('click', async (event) => {
  const promptButton = event.target.closest('.prompt-settings button');
  if (promptButton) return promptSettings.click(promptButton);
  if (event.target.closest('[data-agent-glossary]')) return enableAgentAccess(true);
  const agentEnable = event.target.closest('[data-agent-enable]');
  if (agentEnable) {
    await enableAgentAccess();
    return;
  }
  const agentCopy = event.target.closest('[data-agent-copy]');
  if (agentCopy) {
    try {
      const text =
        agentCopy.dataset.agentCopy === 'guide'
          ? agentSetupGuide()
          : agentCopy.dataset.agentCopy === 'mcp'
            ? JSON.stringify({ mcpServers: { brevia: agentSettings.mcp } }, null, 2)
            : agentCopy.dataset.agentCopy === 'prompt'
              ? agentCopy.dataset.agentPrompt
              : agentSettings.cli_path;
      await window.brevia.share.copyText({ text });
      const icon = agentCopy.querySelector('[data-copy-icon]');
      if (icon) {
        clearTimeout(agentCopy.copyFeedbackTimer);
        icon.innerHTML = interfaceIcon('check');
        agentCopy.dataset.copyState = 'done';
        agentCopy.setAttribute('aria-label', t('已复制到剪贴板'));
        agentCopy.copyFeedbackTimer = setTimeout(() => {
          icon.innerHTML = interfaceIcon('copy');
          delete agentCopy.dataset.copyState;
          agentCopy.removeAttribute('aria-label');
          if (agentCopy.dataset.agentCopy === 'guide')
            agentCopy.setAttribute('aria-label', t('复制引导语'));
        }, 1800);
      } else showToast(t('已复制到剪贴板'), undefined, 'success');
    } catch (error) {
      showToast(error.detail || error.message, undefined, 'error');
    }
    return;
  }
  if (event.target.closest('[data-update-log-dismiss]')) {
    closeModal();
    return;
  }
  if (event.target.closest('[data-update-log-about]')) {
    const origin = { view: activeView, focus: modalReturnFocus };
    closeModal();
    await new Promise((resolve) => setTimeout(resolve, 240));
    await showView('settings');
    await openModal('whats-new');
    updateLogReturn = origin;
    return;
  }
  const serviceCheck = event.target.closest('[data-list-models], [data-test-model-connection]');
  if (serviceCheck) {
    event.preventDefault();
    return checkModelService(serviceCheck);
  }
  if (
    modelEditorSession?.owner &&
    event.target.closest('.model-editor-heading [data-cancel-model-config]')
  ) {
    modelEditorSession.owner.hidePopover();
    return;
  }
  if (event.target.closest('[data-model-back], [data-cancel-model-config]')) {
    closeModal();
    return;
  }
  if (event.target.closest('[data-check-app-update]')) {
    await checkForUpdates();
    return;
  }
  const exampleAction = event.target.closest('[data-ai-example-action]');
  if (exampleAction) {
    operateAiSettingsExample(exampleAction);
    return;
  }
  const aiTab = event.target.closest('[data-ai-settings-tab]');
  if (aiTab) {
    await openModal(aiTab.dataset.aiSettingsTab);
    return;
  }
  const secret = event.target.closest('[data-toggle-secret]');
  if (secret) {
    event.preventDefault();
    return toggleServiceKey(secret);
  }
  const modelTab = event.target.closest('[data-model-library-tab]');
  if (modelTab) {
    modelLibraryTab = modelTab.dataset.modelLibraryTab;
    renderModelLibrary();
    return;
  }
  const cancelModel = event.target.closest('[data-cancel-required]');
  if (cancelModel) {
    await cancelModelDownload(cancelModel.dataset.cancelRequired);
    return;
  }
  const pauseModel = event.target.closest('[data-pause-required]');
  if (pauseModel) {
    const id = pauseModel.dataset.pauseRequired;
    try {
      if (modelDownloads.get(id)?.paused) await downloadRequiredModel(id);
      else await window.brevia.models.pause({ model_id: id });
    } catch (error) {
      showToast(error.message, undefined, 'error');
    }
    return;
  }
  const rename = event.target.closest('button[data-rename-speaker-profile]');
  if (rename) {
    editingSpeakerProfileId = rename.dataset.renameSpeakerProfile;
    renderSpeakerProfileModal();
    return;
  }
  const page = event.target.closest('[data-settings-page]');
  if (page) {
    if (page.dataset.settingsPage === 'general') closeModal();
    else await openModal(page.dataset.settingsPage);
    return;
  }
  if (event.target.closest('.modal-close') && activeModal === 'models' && modelsReturnTo) {
    returnToModelEditor();
    return;
  }
  if (event.target === settingsModal && activeModal === 'upgrade-log') return;
  if (event.target === settingsModal || event.target.closest('.modal-close')) {
    closeModal();
    return;
  }
  if (event.target.closest('[data-cancel-confirmation]')) {
    confirmationAction = undefined;
    closeModal();
    return;
  }
  if (event.target.closest('[data-use-ai-2b]')) {
    // switchAiAssistTo2B 自带成功/失败 toast。仅当是从「AI 笔记」或「性能」设置框
    // 进入时重渲染该框；从会中瓶颈弹窗进入（activeModal 为空）则保持弹窗不跳走。
    await switchAiAssistTo2B();
    if (activeModal === 'ai-assist') renderModal(activeModal);
    return;
  }
  if (event.target.closest('[data-disable-ai-assist]')) {
    temporarilyDisableAiAssist();
    closeModal();
    return;
  }
  if (event.target.closest('[data-reset-advanced-settings]')) {
    const form = settingsModal.querySelector('.advanced-settings-form');
    // 只恢复当前可见项，保留另一引擎的参数和历史兼容字段。
    for (const input of form.querySelectorAll('input[name]')) {
      input.value = input.name
        .split('.')
        .reduce((values, key) => values[key], advancedSettings.defaults);
    }
    validateAdvancedSettings(form);
    const status = form.querySelector('.save-state');
    if (status) status.outerHTML = renderSaveState('dirty');
    return;
  }
  const openPermission = event.target.closest('[data-open-permission-settings]');
  if (openPermission) {
    try {
      await (openPermission.dataset.openPermissionSettings === 'screen'
        ? window.brevia.permissions.openScreenSettings()
        : window.brevia.permissions.openMicrophoneSettings());
    } catch (error) {
      showToast(error.message, undefined, 'error');
    }
    return;
  }
  const requestPermission = event.target.closest('[data-request-permission]');
  if (requestPermission) {
    const kind = requestPermission.dataset.requestPermission;
    if (permissionRequests.has(kind)) return;
    permissionRequests.add(kind);
    refreshPermissionSettings();
    try {
      await requestPermissionAccess(kind);
    } catch (error) {
      showToast(error.message, undefined, 'error');
    } finally {
      permissionStatus = await window.brevia?.permissions.status().catch(() => permissionStatus);
      permissionRequests.delete(kind);
      refreshPermissionSettings();
    }
    return;
  }
  if (event.target.closest('[data-confirm-action]')) {
    const action = confirmationAction;
    confirmationAction = undefined;
    closeModal();
    await action?.();
    return;
  }
  const batchExportFormat = event.target.closest('[data-batch-export-format]');
  if (batchExportFormat) {
    const content = settingsModal.querySelector('[name="batch-export-content"]').value;
    closeModal();
    void exportSelectedMeetings(batchExportFormat.dataset.batchExportFormat, content);
    return;
  }
  const openStorage = event.target.closest('[data-open-storage]');
  if (openStorage) {
    try {
      await window.brevia?.storage.open({ partition: openStorage.dataset.openStorage });
    } catch (error) {
      showToast(error.message, undefined, 'error');
    }
    return;
  }
  const clearStorage = event.target.closest('[data-clear-storage]');
  if (clearStorage) {
    const partition = clearStorage.dataset.clearStorage;
    if (clearStorage.disabled) return;
    clearStorage.disabled = true;
    try {
      const clear = () => {
        if (partition === 'meetings') releaseMeetingPlayback();
        return window.brevia?.storage.clear({ partition });
      };
      storageUsage =
        partition === 'meetings' ? await meetingTabs.removeData(undefined, clear) : await clear();
      if (partition === 'meetings') {
        scheduleLibraryMetrics();
        meetingTabs.forgetMeetings();
        clearMeetingSelection();
        uiData.meetings = [];
        renderMeetingList();
        try {
          localStorage.removeItem(meetingCacheKey);
        } catch {
          /* 浏览器存储不可用时，仍以后端列表为准。 */
        }
        await refreshBackendMeetings();
      }
      updateStorageUsage();
      void refreshSettingsFolderRows();
      showToast(t('已清空'), undefined, 'deleted');
    } catch (error) {
      showToast(error.message, undefined, 'error');
    } finally {
      clearStorage.disabled = false;
    }
    return;
  }
  if (event.target.closest('[data-cleanup-storage]')) {
    try {
      const result = await window.brevia?.storage.cleanup();
      updateStorageUsage();
      void refreshSettingsFolderRows();
      const copy = storageCleanupCopy[locale] || storageCleanupCopy.en;
      showToast(copy.done.replace('{size}', formatBytes(result.freed_bytes)), undefined, 'success');
    } catch (error) {
      showToast(error.message, undefined, 'error');
    }
    return;
  }
  const cloudProtect = event.target.closest('[data-cloud-protect]');
  if (cloudProtect) {
    const password = cloudProtect.closest('section').querySelector('[data-cloud-password]');
    const enabled = cloudProtect.getAttribute('aria-checked') !== 'true';
    cloudProtect.setAttribute('aria-checked', String(enabled));
    clearCloudShareResult(cloudProtect.closest('section'));
    password.hidden = !enabled;
    if (enabled) password.focus();
    else password.value = '';
    return;
  }
  const cloudCopy = event.target.closest('[data-cloud-copy]');
  if (cloudCopy) {
    const input = cloudCopy.closest('section').querySelector('[data-cloud-link]');
    try {
      await window.brevia.share.copyText({ text: input.value });
      showToast(t('已复制到剪贴板'), undefined, 'success');
    } catch {
      input.select();
    }
    return;
  }
  const cloudShare = event.target.closest('[data-cloud-share]');
  if (cloudShare) {
    const section = cloudShare.closest('section');
    const status = section.querySelector('[data-cloud-status]');
    const meeting_id = cloudShare.closest('[data-export-meeting]').dataset.exportMeeting;
    const protect = section.querySelector('[data-cloud-protect]');
    const password = section.querySelector('[data-cloud-password]');
    if (protect.getAttribute('aria-checked') === 'true' && !password.value) {
      password.focus();
      return;
    }
    protect.disabled = true;
    password.disabled = true;
    cloudShare.disabled = true;
    section.querySelectorAll('[data-cloud-days]').forEach((input) => (input.disabled = true));
    cloudShare.setAttribute('aria-busy', 'true');
    cloudShare.querySelector('span').textContent = t('正在上传…');
    status.hidden = false;
    section.querySelector('.cloud-share-result').hidden = true;
    status.textContent = t('正在上传…');
    try {
      const result = await window.brevia.share.cloud({
        meeting_id,
        days: Number(section.querySelector('[data-cloud-days]:checked').value),
        language: locale,
        password: protect.getAttribute('aria-checked') === 'true' ? password.value : undefined,
      });
      if (!section.isConnected || currentMeetingDetail?.id !== meeting_id) return;
      const input = section.querySelector('[data-cloud-link]');
      input.value = result.url;
      section.querySelector('.cloud-share-result').hidden = false;
      status.textContent = `${t('有效期至')} ${new Date(result.expiresAt * 1000).toLocaleString(locale)}`;
      cloudShare.hidden = true;
      section.querySelector('[data-cloud-copy]').focus();
    } catch (error) {
      if (section.isConnected) status.textContent = error.message;
    } finally {
      protect.disabled = false;
      password.disabled = false;
      cloudShare.disabled = false;
      section.querySelectorAll('[data-cloud-days]').forEach((input) => (input.disabled = false));
      cloudShare.removeAttribute('aria-busy');
      cloudShare.querySelector('span').textContent = t('生成分享链接');
    }
    return;
  }
  const sync = event.target.closest('[data-sync-note]');
  if (sync) {
    const section = sync.closest('.export-markdown');
    const meeting_id = sync.closest('[data-export-meeting]').dataset.exportMeeting;
    const wf = (exportHubCopy[locale] || exportHubCopy.en).workflow;
    const buttons = section.querySelectorAll('button');
    buttons.forEach((button) => {
      button.disabled = true;
    });
    try {
      const result = await window.brevia.meeting.syncMarkdown({
        meeting_id,
        mode: sync.dataset.syncNote,
      });
      if (
        !result ||
        !section.isConnected ||
        settingsModal.hidden ||
        currentMeetingDetail?.id !== meeting_id
      )
        return;
      if (result.status === 'conflict') {
        const status = section.querySelector('[data-sync-status]');
        status.textContent = result.recoveryPath
          ? wf.recovered.replace('{path}', () => result.recoveryPath)
          : wf.conflict;
        status.hidden = false;
        const primary = section.querySelector('[data-sync-note]');
        primary.dataset.syncNote = 'copy';
        primary.textContent = wf.copyNote;
      } else {
        exportMarkdownTarget = result;
        renderExportModal();
        settingsModal.querySelector('[data-sync-note]')?.focus();
        showToast(t('已保存'), undefined, 'success');
      }
    } catch (error) {
      showToast(error.message, undefined, 'error');
    } finally {
      buttons.forEach((button) => {
        button.disabled = false;
      });
    }
    return;
  }
  const send = event.target.closest('[data-group-send]');
  if (send) {
    const group = send.closest('.export-group-bot');
    const address = group.querySelector('[data-group-address]');
    const status = group.querySelector('[data-group-status]');
    const wf = (exportHubCopy[locale] || exportHubCopy.en).workflow;
    const meeting_id = send.closest('[data-export-meeting]').dataset.exportMeeting;
    send.disabled = true;
    try {
      const result = await window.brevia.share.groupSummary({
        meeting_id,
        address: address.value.trim(),
      });
      status.textContent =
        result === 'sent'
          ? wf.sent
          : result === 'address'
            ? wf.address
            : result === 'size'
              ? wf.size
              : wf.failed;
      if (result === 'sent') address.value = '';
      if (result === 'address') address.focus();
    } catch {
      status.textContent = wf.failed;
    } finally {
      status.hidden = false;
      send.disabled = false;
    }
    return;
  }
  const exportSave = event.target.closest('[data-export-save]');
  if (exportSave) {
    const revision = modalRequestRevision;
    const title = currentMeetingDetail?.title || '';
    exportSave.disabled = true;
    try {
      const result = await runExportBundle('save');
      if (result && result.count !== null) {
        if (revision === modalRequestRevision && exportSave.isConnected) closeModal();
        const copy = exportHubCopy[locale] || exportHubCopy.en;
        showToast(
          result.count > 1 && result.paths?.length !== 2
            ? copy.savedBundle
            : t('已导出「{title}」').replace('{title}', title),
          undefined,
          'success',
        );
      } else if (revision === modalRequestRevision && exportSave.isConnected)
        updateExportBuilderState();
    } catch (error) {
      if (revision === modalRequestRevision && exportSave.isConnected) updateExportBuilderState();
      showToast(error.message, undefined, 'error');
    }
    return;
  }
  const shareTarget = event.target.closest('[data-share-target]');
  if (shareTarget) {
    const target = shareTarget.dataset.shareTarget;
    const revision = modalRequestRevision;
    const ownsPopover = () => revision === modalRequestRevision && shareTarget.isConnected;
    shareTarget.disabled = true;
    try {
      if (target === 'system') {
        // 原生分享面板:把所选文件(多项时打包)交给系统,可转发到 AirDrop / 微信 / 邮件等任意 App。
        // 传点击坐标让弹窗锚定在按钮处;不关闭面板,否则原生弹窗会孤立浮现。
        await runExportBundle('system', {
          x: Math.round(event.clientX),
          y: Math.round(event.clientY),
        });
        if (ownsPopover()) updateExportBuilderState();
      } else {
        const text = exportShareText();
        if (!text) throw new Error(t('暂无可分享的内容'));
        if (target === 'copy') {
          await window.brevia?.share.copyText({ text });
          if (ownsPopover()) closeModal();
          showToast(t('已复制到剪贴板'), undefined, 'success');
        } else if (target === 'email') {
          const subject = currentMeetingDetail?.title || '';
          await window.brevia?.share.openExternal({ url: buildMailto(subject, text) });
          if (ownsPopover()) closeModal();
        } else {
          const spec = shareSocialUrls[target];
          const title = currentMeetingDetail?.title || '';
          const combined = title && text ? `${title}\n\n${text}` : title || text;
          const excerpt = makeExcerpt(combined, spec.limit);
          if (!excerpt) throw new Error(t('暂无可分享的内容'));
          await window.brevia?.share.openExternal({ url: spec.url(excerpt) });
          if (ownsPopover()) closeModal();
        }
      }
    } catch (error) {
      if (ownsPopover()) updateExportBuilderState();
      showToast(error.message, undefined, 'error');
    }
    return;
  }
  const selectToggle = event.target.closest('[data-flow-select-toggle]');
  if (selectToggle) {
    const options = selectToggle.parentElement.querySelector('.flow-select-options');
    const opening = options.hidden;
    settingsModal.querySelectorAll('.flow-select-options').forEach((list) => {
      list.hidden = true;
      list.previousElementSibling.previousElementSibling?.setAttribute('aria-expanded', 'false');
    });
    options.hidden = !opening;
    fitFlowSelectOptions(options, selectToggle);
    selectToggle.setAttribute('aria-expanded', String(opening));
    return;
  }
  const selectChoice = event.target.closest('[data-flow-select-choice]');
  if (selectChoice) {
    const choiceName = selectChoice.dataset.flowSelectChoice;
    const value = selectChoice.dataset.value;
    if (choiceName === 'service-profile') {
      if (value === '' || pendingModelSaves.has(activeModal)) return;
      const menu = selectChoice.closest('.flow-select');
      menu.querySelector('.flow-select-options').hidden = true;
      menu.querySelector('button').setAttribute('aria-expanded', 'false');
      await switchServiceProfile(Number(value));
      return;
    }
    chooseDesktopOption(selectChoice);
    if (choiceName === 'glossaryTarget') {
      selectChoice
        .closest('.flow-select')
        .querySelector('input')
        .dispatchEvent(new Event('change'));
      return;
    }
    if (choiceName === 'batch-export-content') {
      settingsModal.querySelector('.export-options').innerHTML = batchFormatButtons(value);
      return;
    }
    // 切换供应商只改当前选择；每个供应商已填的字段留在 providers 里，切回来仍在。
    if (choiceName === 'provider' && summaryProviderIds.includes(value)) {
      const aiForm = selectChoice.closest('.ai-assist-config-form');
      const config = aiForm ? aiAssistConfigDraft : summaryConfigDraft;
      config.provider = value;
      if (aiForm) selectedAiAssistBuiltinModel = '';
      else selectedBuiltinModel = '';
      renderModal(activeModal === 'ai-assist' ? 'ai-assist' : 'summary-model');
      return;
    }
    // 换内置模型：记进草稿并重画，让下面的说明与速度/质量刻度跟着换。
    if (choiceName === 'model') {
      const aiForm = selectChoice.closest('.ai-assist-config-form');
      if (aiForm) selectedAiAssistBuiltinModel = value;
      else selectedBuiltinModel = value;
      renderModal(activeModal === 'ai-assist' ? 'ai-assist' : 'summary-model');
      settingsModal
        .querySelector('.preferences-model-picker [data-flow-select-toggle]')
        ?.focus({ preventScroll: true });
      return;
    }
    if (choiceName === 'summary-language' || choiceName === 'summary-strategy') {
      if (choiceName === 'summary-language') summaryConfigDraft.language = value || undefined;
      else
        summaryConfigDraft.providers[summaryConfigDraft.provider] = {
          ...providerEntry(summaryConfigDraft),
          strategy: value,
        };
      renderModal('summary-model');
      settingsModal
        .querySelector(`[name="${choiceName}"]`)
        ?.previousElementSibling?.focus({ preventScroll: true });
      return;
    }
    // 导出与分享面板里的格式选择。
    if (choiceName.startsWith('export-format-')) {
      exportSelection[choiceName.slice('export-format-'.length)] = value;
      return;
    }
    return;
  }
  // 从功能设置跳到模型库：安装与删除只在那里做，这里只负责「用哪个」。
  // 草稿留在模块级变量里，所以跳过去再回来时用户已经改的配置不会丢。
  if (event.target.closest('[data-open-models-from-config]')) {
    // 只对「跳过去时还没装的内置 AI 模型」生效一次：否则用户在模型库里顺手下别的
    // llama-chat 模型（或下游览一圈再回来）也会被莫名其妙地弹回纪要设置页。
    modelsReturnTo = activeModal === 'ai-assist' ? 'ai-assist' : 'summary-model';
    modelsReturnToPending = new Set(
      modelCatalog
        .filter(
          (model) => model.kind === 'llama-chat' && !model.retired && !modelPaths.has(model.id),
        )
        .map((model) => model.id),
    );
    if (modelEditorSession) {
      const { editor, trigger, owner, release } = modelEditorSession;
      modalReturnFocus = trigger || modalReturnFocus;
      // 暂存草稿以便从模型库返回；此处不是取消编辑。
      release();
      if (owner) owner.hidePopover();
      else editor.hidePopover();
    }
    activeModal = 'models';
    renderModal('models');
    if (!settingsModal.classList.contains('settings-page')) showSettingsModal();
    return;
  }
  const toggleSpeakerSamples = event.target.closest('[data-toggle-speaker-samples]');
  if (toggleSpeakerSamples) {
    const profileId = toggleSpeakerSamples.dataset.toggleSpeakerSamples;
    if (expandedSpeakerProfileId === profileId) return;
    expandedSpeakerProfileId = profileId;
    const revision = ++modalRequestRevision;
    renderModal('speaker-profiles');
    try {
      const samples = await window.brevia.speakerProfile.samples({ profile_id: profileId });
      if (
        revision !== modalRequestRevision ||
        activeModal !== 'speaker-profiles' ||
        expandedSpeakerProfileId !== profileId
      )
        return;
      speakerSamples.set(profileId, samples);
      if (!editingSpeakerProfileId && !speakerSamplePlayback) renderModal('speaker-profiles');
    } catch (error) {
      if (revision === modalRequestRevision) showToast(error.message, undefined, 'error');
    }
    return;
  }
  const playSpeakerSample = event.target.closest('[data-play-speaker-sample]');
  if (playSpeakerSample) {
    if (speakerSamplePlayback?.button === playSpeakerSample && !speakerSampleAudio.paused) {
      speakerSamplePlayback = { button: playSpeakerSample };
      speakerSampleAudio.pause();
      playSpeakerSample.innerHTML = interfaceIcon('play');
      return;
    }
    const shownProfile = settingsModal.querySelector(
      '[data-toggle-speaker-samples][aria-pressed="true"]',
    );
    const sample = speakerSamples
      .get(shownProfile?.dataset.toggleSpeakerSamples)
      ?.find((item) => item.id === playSpeakerSample.dataset.playSpeakerSample);
    if (!sample?.audio_path) {
      showToast(t('未找到录音文件'));
      return;
    }
    const resume =
      speakerSamplePlayback?.button === playSpeakerSample && speakerSampleAudio.hasAttribute('src');
    if (!resume) stopSpeakerSamplePlayback();
    const playback = { button: playSpeakerSample };
    speakerSamplePlayback = playback;
    try {
      if (!resume) {
        const url = await window.brevia.audioUrl(sample.audio_path);
        if (speakerSamplePlayback !== playback) return;
        speakerSampleAudio.src = url;
      }
      await speakerSampleAudio.play();
      if (speakerSamplePlayback === playback) playSpeakerSample.innerHTML = interfaceIcon('pause');
    } catch (error) {
      if (speakerSamplePlayback !== playback) return;
      stopSpeakerSamplePlayback();
      showToast(error.message, undefined, 'error');
    }
    return;
  }
  const deleteSpeakerSample = event.target.closest('[data-delete-speaker-sample]');
  if (deleteSpeakerSample) {
    if (deleteSpeakerSample.disabled) return;
    deleteSpeakerSample.disabled = true;
    const profileId = deleteSpeakerSample.dataset.profileId;
    try {
      await window.brevia?.speakerProfile.deleteSample({
        profile_id: profileId,
        sample_id: deleteSpeakerSample.dataset.deleteSpeakerSample,
      });
      speakerProfiles = await window.brevia.speakerProfile.list();
      speakerSamples.set(
        profileId,
        await window.brevia.speakerProfile.samples({ profile_id: profileId }),
      );
      showToast(t('已删除'), undefined, 'deleted');
    } catch (error) {
      showToast(error.message, undefined, 'error');
    }
    if (activeModal === 'speaker-profiles' && deleteSpeakerSample.isConnected)
      renderModal('speaker-profiles');
    return;
  }
  const deleteSpeakerProfile = event.target.closest('[data-delete-speaker-profile]');
  if (deleteSpeakerProfile) {
    try {
      const profileId = deleteSpeakerProfile.dataset.deleteSpeakerProfile;
      await window.brevia?.speakerProfile.delete({ profile_id: profileId });
      speakerSamples.delete(profileId);
      speakerProfiles = await window.brevia.speakerProfile.list();
      showToast(t('已删除'), undefined, 'deleted');
    } catch (error) {
      showToast(error.message, undefined, 'error');
    }
    if (activeModal === 'speaker-profiles' && deleteSpeakerProfile.isConnected)
      renderModal('speaker-profiles');
    return;
  }
  const verifySpeakerProfile = event.target.closest('[data-verify-speaker-profile]');
  if (verifySpeakerProfile) {
    try {
      const result = await window.brevia?.speakerProfile.verify({
        profile_id: verifySpeakerProfile.dataset.verifySpeakerProfile,
      });
      if (result)
        showToast(
          `${result.name}: ${(result.score * 100).toFixed(1)}%${result.verified ? ' ✓' : ''}`,
        );
    } catch (error) {
      showToast(error.message, undefined, 'error');
    }
    return;
  }
  // 模型库的按钮一律携带 model_id，不再用数组下标——下标会随清单顺序变化而错位，
  // 曾导致「下载 A 却显示 B 的名字」。文案也按 id 从清单取，不再读 i18n 的下标数组。
  const download = event.target.closest('[data-download-model]');
  if (download) {
    const modelId = download.dataset.downloadModel;
    const model = modelCatalog.find((item) => item.id === modelId);
    if (!model || download.disabled || modelPaths.has(modelId)) return;
    dismissedModelDownloadIds = [];
    modelDownloads.set(modelId, { received: 0, total: 0 });
    const downloadModal = activeModal;
    if (download.matches('[data-config-model-download]')) refreshModelConfigModels(modelId);
    else renderModal(downloadModal);
    renderModelDownloadQueue();
    try {
      if (window.brevia) await window.brevia.models.download(modelDownloadPayload(modelId));
      else modelDownloads.delete(modelId);
    } catch (error) {
      modelDownloads.set(modelId, { error: error.message });
      showToast(error.message, undefined, 'error');
    }
    if (activeModal === downloadModal) {
      if (download.matches('[data-config-model-download]')) refreshModelConfigModels(modelId);
      else renderModal(downloadModal);
    }
    return;
  }
  const deleteModel = event.target.closest('[data-delete-model]');
  if (deleteModel) {
    const modelId = deleteModel.dataset.deleteModel;
    try {
      if (window.brevia) await window.brevia.models.delete({ model_id: modelId });
      modelPathLookups.delete(modelId);
      modelPaths.delete(modelId);
      showToast(t('已删除'), undefined, 'deleted');
    } catch (error) {
      showToast(error.message, undefined, 'error');
    }
    if (activeModal === 'models') renderModal('models');
    else refreshModelConfigModels(modelId);
    return;
  }
  const openModelFolder = event.target.closest('[data-open-model-folder]');
  if (openModelFolder) {
    const modelId = openModelFolder.dataset.openModelFolder;
    const directory = modelPaths.get(modelId);
    if (!directory) {
      showToast(t('未找到模型文件'));
      return;
    }
    try {
      await window.brevia?.showItem(`${directory}/.brevia.json`);
    } catch (error) {
      showToast(error.message, undefined, 'error');
    }
    return;
  }
});
settingsModal.addEventListener('input', (event) => {
  if (event.target.closest('.prompt-settings')) return promptSettings.input(event.target);
  const advancedForm = event.target.closest('.advanced-settings-form');
  if (advancedForm) validateAdvancedSettings(advancedForm);
  if (event.target.matches('[data-speaker-search]')) {
    speakerProfileSearch = event.target.value;
    settingsModal.querySelectorAll('.speaker-person').forEach((row) => {
      row.hidden = !row.textContent
        .toLocaleLowerCase()
        .includes(speakerProfileSearch.toLocaleLowerCase());
    });
    return;
  }
  if (event.target.matches('[data-speaker-sample-seek]')) {
    if (
      speakerSamplePlayback?.button.dataset.playSpeakerSample ===
      event.target.dataset.speakerSampleSeek
    )
      speakerSampleAudio.currentTime = Number(event.target.value);
    return;
  }
  const form = event.target.closest('.summary-model-form, .ai-assist-config-form');
  if (!form) return;
  const config = form.matches('.ai-assist-config-form') ? aiAssistConfigDraft : summaryConfigDraft;
  const name = event.target.name;
  if (name === 'endpoint') concealServiceKey?.();
  if (name === 'endpoint' || name === 'apiKey') hideServiceModels(form);
  if (name === 'profileName')
    config.providers[config.provider] = {
      ...providerEntry(config),
      profileName: event.target.value,
    };
  if (name === 'apiKey') {
    const keys = modelConfigSecrets.get(config) || {};
    keys[config.provider] = event.target.value;
    modelConfigSecrets.set(config, keys);
  } else if (name === 'model' || name === 'endpoint') {
    const entry = { ...providerEntry(config), [name]: event.target.value };
    const previousEndpoint = providerEntry(config).endpoint;
    if (name === 'endpoint' && previousEndpoint && previousEndpoint !== entry.endpoint) {
      delete entry.keyReference;
      delete entry.keyLength;
      const keys = modelConfigSecrets.get(config);
      if (keys) delete keys[config.provider];
      const field = form.elements.apiKey;
      field.value = '';
      field.placeholder = '';
      field.required = !form.matches('.ai-assist-config-form') || config.enabled;
    }
    config.providers[config.provider] = entry;
  }
});
settingsModal.addEventListener('change', async (event) => {
  if (event.target.matches('[data-ai-settings-enabled]')) {
    const { checked, form } = event.target;
    aiAssistConfigDraft.enabled = checked;
    const local = aiAssistConfigDraft.provider === 'built-in';
    form.querySelector('[type="submit"]').disabled =
      checked && local && !modelPaths.has(form.elements.model.value);
    if (!local) {
      const { apiKey, endpoint, model } = form.elements;
      if (endpoint) endpoint.required = checked;
      apiKey.required = checked && !providerEntry(aiAssistConfigDraft).keyReference;
      model.required = checked;
    }
    return;
  }
  if (event.target.matches('[name="ai-service-way"]')) {
    const config = activeModal === 'ai-assist' ? aiAssistConfigDraft : summaryConfigDraft;
    if (event.target.value === 'built-in') {
      lastOnlineProvider.set(config, config.provider);
      config.provider = 'built-in';
    } else if (config.provider === 'built-in') {
      config.provider = lastOnlineProvider.get(config) || 'openai';
    }
    renderModal(activeModal);
    return;
  }
  if (event.target.matches('[data-summary-enabled]')) return setSummaryEnabled(event.target);
  if (event.target.matches('[data-china-model-source]')) {
    localStorage.setItem('brevia-china-model-source', event.target.checked);
    return;
  }
  if (event.target.matches('.ai-assist-level input[type=radio]')) {
    aiAssistConfigDraft.proactivity = event.target.value;
    const example = settingsModal.querySelector('[data-ai-example="ai-assist"]');
    if (example) example.outerHTML = renderAiSettingsExample('ai-assist');
    settingsModal
      .querySelectorAll('.ai-assist-level')
      .forEach((level) =>
        level.classList.toggle('is-selected', level.querySelector('input[type=radio]').checked),
      );
    return;
  }
  const exportItem = event.target.closest('[data-export-item]');
  if (exportItem) {
    const content = exportItem.dataset.exportItem;
    if (exportItem.checked) {
      exportSelection[content] ||= exportDefaultFormat[content];
    } else exportSelection[content] = null;
    exportItem.closest('.export-content-row')?.classList.toggle('is-checked', exportItem.checked);
    updateExportBuilderState();
    return;
  }
});
settingsModal.addEventListener('dblclick', (event) => {
  const profile = event.target.closest('[data-rename-speaker-profile]');
  if (!profile) return;
  editingSpeakerProfileId = profile.dataset.renameSpeakerProfile;
  renderModal('speaker-profiles');
});
function saveModelConfig(form, config, keyPrefix, values = Object.fromEntries(new FormData(form))) {
  const isAiNoteForm = form.matches('.ai-assist-config-form');
  const polish = form.matches('.polish-model-form');
  const modelMissingMessage = polish
    ? t('请选择或填写润色模型。')
    : isAiNoteForm
      ? t('请先选择或填写 AI 笔记模型。')
      : t('请先选择或填写纪要模型。');
  const provider = summaryProviderIds.includes(values.provider) ? values.provider : config.provider;
  const preset = summaryProviderPresets[provider];
  const savedConfig = isAiNoteForm
    ? aiAssistConfig
    : polish
      ? polishConfig || summaryConfig
      : summaryConfig;
  const savedEntry = providerEntry(savedConfig, provider);
  const entry = { model: (values.model || '').trim() };
  if (!isAiNoteForm && !polish) entry.strategy = resolveSummaryStrategy(values['summary-strategy']);
  if (!entry.model) {
    showToast(modelMissingMessage);
    return false;
  }
  if (provider === 'built-in' && !modelPaths.has(entry.model)) {
    showToast(t('请先下载所需模型。'));
    return false;
  }
  if (preset.needsEndpoint) {
    entry.endpoint = (values.endpoint || '').trim();
    if (!entry.endpoint) {
      showToast(t('请填写请求地址。'));
      return false;
    }
  }
  if (preset.needsKey) {
    // 请求地址变化后必须重新输入密钥，且不能覆盖其他功能仍引用的旧密钥。
    const sameEndpoint = !preset.needsEndpoint || savedEntry.endpoint === entry.endpoint;
    const draftEntry = providerEntry(config, provider);
    const previous =
      sameEndpoint && draftEntry.keyReference === savedEntry.keyReference ? savedEntry : {};
    if (values.apiKey) {
      entry.keyReference = `${keyPrefix}-${crypto.randomUUID()}`;
      entry.keyLength = values.apiKey.length;
    } else if (previous.keyReference) {
      entry.keyReference = previous.keyReference;
      // 旧配置可能没有用于占位显示的长度。
      if (previous.keyLength) entry.keyLength = previous.keyLength;
    } else {
      showToast(t('请填写 API Key。'));
      return false;
    }
  }
  config.provider = provider;
  config.providers = { ...savedConfig.providers, [provider]: entry };
  return true;
}
for (const type of ['input', 'change']) {
  settingsModal.addEventListener(type, (event) => {
    if (event.target.closest('[data-model-browser]')) return;
    const form = event.target.form || event.target.closest('form');
    const status = form?.querySelector('.save-state');
    if (status) status.outerHTML = renderSaveState('dirty');
  });
}
/** 设置页保存后保留表单；会议和首次引导中的配置浮窗保存后关闭。 */
function completeSettingsSave(form) {
  if (!form.isConnected) {
    const kind = form.matches('.ai-assist-config-form') ? 'ai-assist' : 'summary-model';
    if (activeModal === kind) renderModal(kind);
    return;
  }
  if (!settingsModal.classList.contains('settings-page')) {
    const trigger = modelEditorSession?.trigger;
    closeModal();
    trigger?.dispatchEvent(new Event('brevia:model-saved'));
    return;
  }
  const field = form.elements.apiKey;
  if (field?.value) {
    field.placeholder = '•'.repeat(field.value.length);
    field.value = '';
    field.required = false;
  }
  if (form.elements.profileName) {
    renderModal(activeModal);
    return;
  }
  const status = form.querySelector('.save-state');
  if (status) status.outerHTML = renderSaveState('saved');
}
settingsModal.addEventListener('submit', async (event) => {
  if (!(event.target instanceof HTMLFormElement)) return;
  if (event.target.matches('.advanced-settings-form')) {
    event.preventDefault();
    validateAdvancedSettings(event.target);
    if (!event.target.reportValidity()) return;
    const status = event.target.querySelector('.save-state');
    const save = event.target.querySelector('[type="submit"]');
    if (!save || ('disabled' in save && save.disabled)) return;
    const values = new FormData(event.target);
    const controls = [...event.target.elements].filter((control) => 'disabled' in control);
    const previousDisabled = controls.map((control) => control.disabled);
    controls.forEach((control) => {
      control.disabled = true;
    });
    if (status) status.outerHTML = renderSaveState('saving');
    try {
      const settings = structuredClone(advancedSettings.settings);
      values.forEach((value, path) => {
        // 字段名是完整路径（如 vad.zh.threshold）：逐层下钻后再按原类型写回。
        const keys = path.split('.');
        const leaf = keys.pop();
        const parent = keys.reduce((node, key) => node[key], settings);
        parent[leaf] = typeof parent[leaf] === 'number' ? Number(value) : value;
      });
      await window.brevia?.advancedSettings.save({ settings });
      advancedSettings.settings = settings;
      completeSettingsSave(event.target);
      showToast(t('已保存'), undefined, 'success');
    } catch (error) {
      const status = event.target.querySelector('.save-state');
      if (status) status.outerHTML = renderSaveState('failed');
      showToast(error.message, undefined, 'error');
    } finally {
      controls.forEach((control, index) => {
        control.disabled = previousDisabled[index];
      });
    }
    return;
  }
  if (event.target.matches('.speaker-profile-rename-form')) {
    event.preventDefault();
    const profileId = event.target.dataset.profileId;
    const name = new FormData(event.target).get('name').trim();
    try {
      await window.brevia?.speakerProfile.rename({ profile_id: profileId, name });
      speakerProfiles = await window.brevia.speakerProfile.list();
    } catch (error) {
      showToast(error.message, undefined, 'error');
    }
    if (editingSpeakerProfileId === profileId) editingSpeakerProfileId = null;
    if (activeModal === 'speaker-profiles' && event.target.isConnected)
      renderModal('speaker-profiles');
    return;
  }
  if (event.target.matches('.ai-assist-config-form, .summary-model-form')) {
    event.preventDefault();
    const form = event.target;
    const section = form.matches('.ai-assist-config-form') ? 'ai-assist' : 'summary-model';
    if (pendingModelSaves.has(section)) return;
    concealServiceKey?.();
    setModelSaving(section, true);
    form.dataset.savePending = 'true';
    const formValues = Object.fromEntries(
      Array.from(new FormData(form), ([key, value]) => [key, String(value)]),
    );
    const controls = [...form.elements].filter((control) => 'disabled' in control);
    const previousDisabled = controls.map((button) => button.disabled);
    controls.forEach((button) => {
      button.disabled = true;
    });
    const status = form.querySelector('.save-state');
    if (status) status.outerHTML = renderSaveState('saving');
    try {
      if (event.target.matches('.ai-assist-config-form')) {
        const values = formValues;
        const draft = structuredClone(aiAssistConfigDraft);
        const enabled = values.enabled === 'on';
        const configured = Boolean(
          values.model?.trim() &&
            (draft.provider === 'built-in'
              ? modelPaths.has(values.model)
              : values.apiKey || providerEntry(draft).keyReference),
        );
        if ((enabled || configured) && !saveModelConfig(form, draft, 'ai-assist', values)) return;
        const next = { ...aiAssistConfig, enabled };
        if (configured) {
          next.provider = draft.provider;
          next.providers = draft.providers;
          rememberProfile(next, form);
        }
        if (['quiet', 'assist', 'auto'].includes(values.proactivity))
          next.proactivity = values.proactivity;
        const revision = ++aiAssistConfigRevision;
        const apiKey = configured && next.provider !== 'built-in' ? values.apiKey : undefined;
        await persistAiAssistConfig(apiKey, next);
        if (revision !== aiAssistConfigRevision) return;
        commitServiceProfile(true, next);
        aiAssistTemporarilyDisabled = false;
        completeSettingsSave(form);
        if (onboardingPage?.querySelector('[name="onboarding-ai-enabled"]')) {
          onboardingPage.querySelector('[name="onboarding-ai-enabled"]').checked =
            aiAssistConfig.enabled;
          onboardingPage.querySelector('[name="onboarding-ai-proactivity"]').value =
            aiAssistConfig.proactivity;
          const select = onboardingPage.querySelector('.onboarding-ai-levels .flow-select');
          select.querySelectorAll('[role="radio"]').forEach((option) => {
            option.setAttribute(
              'aria-checked',
              String(option.dataset.value === aiAssistConfig.proactivity),
            );
          });
          renderOnboardingAiDemo();
        }
        syncActiveAiService();
        showToast(apiKey ? t('API Key 已保存') : t('AI 笔记已保存'), undefined, 'success');
        return;
      }
      if (event.target.matches('.summary-model-form')) {
        const draft = structuredClone(summaryConfigDraft);
        if (form.matches('.polish-model-form')) {
          if (!saveModelConfig(form, draft, 'polish', formValues)) return;
          const provider = draft.provider;
          const next = {
            version: 2,
            provider,
            providers: { ...polishConfig?.providers, [provider]: draft.providers[provider] },
          };
          await window.brevia.polish.config.save({
            ...next,
            ...(provider !== 'built-in' && formValues.apiKey ? { apiKey: formValues.apiKey } : {}),
          });
          polishConfig = next;
          completeSettingsSave(form);
          return;
        }
        if (!saveModelConfig(form, draft, 'summary', formValues)) return;
        const next = {
          ...summaryConfig,
          provider: draft.provider,
          language: draft.language,
          providers: draft.providers,
        };
        rememberProfile(next, form);
        const revision = ++summaryConfigRevision;
        const assistRevision = aiAssistConfigRevision;
        const shareOnboarding = onboardingPage?.getAttribute('data-ai-settings') === 'false';
        const apiKey = next.provider !== 'built-in' ? formValues.apiKey : undefined;
        await persistSummaryConfig(apiKey, next);
        if (revision !== summaryConfigRevision) return;
        commitServiceProfile(false, next);
        if (summaryFeedback?.retry) {
          summaryFeedback = null;
          syncSummaryFeedback();
        }
        if (
          shareOnboarding &&
          assistRevision === aiAssistConfigRevision &&
          !pendingModelSaves.has('ai-assist')
        ) {
          const assist = {
            ...aiAssistConfig,
            provider: next.provider,
            providers: sharedProviderConnections(next.providers),
          };
          const update = ++aiAssistConfigRevision;
          await persistAiAssistConfig(undefined, assist);
          if (update === aiAssistConfigRevision) commitServiceProfile(true, assist);
        }
        dismissTaskCard(document.querySelector('#summary-config-required'));
        const ready = requestConfig(summaryConfig);
        if (ready && (ready.provider !== 'built-in' || modelPaths.has(ready.model))) {
          summaryFeedback = null;
          syncSummaryFeedback();
        }
        completeSettingsSave(form);
        showToast(apiKey ? t('API Key 已保存') : t('纪要模型已保存'), undefined, 'success');
        return;
      }
    } catch (error) {
      const status = form.querySelector('.save-state');
      if (status) status.outerHTML = renderSaveState('failed');
      showToast(error.message, undefined, 'error');
    } finally {
      setModelSaving(section, false);
      form.dataset.savePending = 'false';
      controls.forEach((button, index) => {
        button.disabled = previousDisabled[index];
      });
      const status = form.querySelector('[data-save-state="saving"]');
      if (status) status.outerHTML = renderSaveState('dirty');
      const model = form.querySelector('[data-config-model-download]');
      if (form.isConnected && model instanceof HTMLElement)
        refreshModelConfigModels(model.dataset.downloadModel);
    }
    return;
  }
  if (event.target.matches('.speaker-sample-form')) {
    event.preventDefault();
    const profileId = event.target.dataset.speakerProfile;
    const profile = speakerProfiles.find((item) => item.id === profileId);
    try {
      const result = await window.brevia?.speakerProfile.enroll({
        profile_id: profileId,
        name: profile.name,
      });
      if (result) {
        speakerProfiles = await window.brevia.speakerProfile.list();
        speakerSamples.set(
          profileId,
          await window.brevia.speakerProfile.samples({ profile_id: profileId }),
        );
      }
    } catch (error) {
      showToast(error.message, undefined, 'error');
    }
    if (activeModal === 'speaker-profiles' && event.target.isConnected)
      renderModal('speaker-profiles');
    return;
  }
  if (event.target.matches('.speaker-profile-form')) {
    event.preventDefault();
    try {
      const values = new FormData(event.target);
      const profile = await window.brevia?.speakerProfile.enroll({
        name: values.get('name').trim(),
      });
      if (profile) speakerProfiles = await window.brevia.speakerProfile.list();
    } catch (error) {
      showToast(error.message, undefined, 'error');
    }
    if (activeModal === 'speaker-profiles' && event.target.isConnected)
      renderModal('speaker-profiles');
    return;
  }
});
/* Locale copy lives in i18n.js; this alias keeps the renderer focused on state changes. */
const homeSlogan = document.querySelector('#home-slogan');
const homeEyebrow = document.querySelector('#home-eyebrow');
function activeWorkspaceDescription() {
  return activeWorkspaceId
    ? workspaces.find((workspace) => workspace.id === activeWorkspaceId)?.description?.trim() || ''
    : '';
}
/** 最新图册使用固定副标题，工作区描述和最近删除提示仍来自真实状态。 */
function renderSlogan() {
  homeSlogan.textContent =
    activeLibraryNav === 'recently-deleted'
      ? BreviaI18n.trashCopy(locale).slogan
      : activeWorkspaceDescription() || t('所有对话，清晰归档。');
}

/** 应用并持久化选定的颜色主题。@param {'light'|'dark'|'system'} nextTheme 要应用的主题。@returns {void} */
function applyTheme(nextTheme) {
  theme = ['light', 'dark', 'system'].includes(nextTheme) ? nextTheme : 'system';
  localStorage.setItem('brevia-theme', theme);
  const effective =
    theme === 'system'
      ? matchMedia('(prefers-color-scheme: dark)').matches
        ? 'dark'
        : 'light'
      : theme;
  document.documentElement.dataset.theme = effective;
  document.documentElement.style.colorScheme = effective;
  document
    .querySelector('meta[name="color-scheme"]')
    ?.setAttribute('content', theme === 'system' ? 'light dark' : effective);
  void window.brevia?.floatingCaption?.update?.({ theme: effective });
  themeToggle.innerHTML = interfaceIcon(effective === 'dark' ? 'moon' : 'sun');
  themeToggle.setAttribute(
    'aria-label',
    (themeLabels[locale] || themeLabels.en)[effective === 'dark' ? 'light' : 'dark'],
  );
  const selector = document.querySelector('[name="interface-theme"]');
  if (selector) {
    selector.value = theme;
    selector.parentElement
      .querySelectorAll('[data-value]')
      .forEach((choice) =>
        choice.setAttribute('aria-pressed', String(choice.dataset.value === theme)),
      );
  }
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
  if (theme === 'system') applyTheme('system');
});

/** 记录可在语言环境更改时替换的静态 DOM 文本和属性。
 *
 * 节点用 WeakRef 持有：renderMeetingList / renderSettingsView 等用 innerHTML 重建后会
 * 使旧节点游离，若用强引用会永久持有它们（内存泄漏）。WeakRef 让被替换的节点可被回收，
 * 存活的节点仍能正常更新。@returns {void} */
function collectTranslations() {
  const { stageLabels } = window.BreviaLocaleData.appCopy;
  const hasLabel = (key) =>
    Object.hasOwn(stageLabels, key) ||
    Object.hasOwn(catalog.zh.labels, key) ||
    Object.hasOwn(catalog.en.labels, key);
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let node;
  while ((node = walker.nextNode())) {
    if (node.parentElement?.closest('[translate="no"]')) continue;
    const key = node.nodeValue.trim().replace(/\s+/g, ' ');
    if (hasLabel(key))
      translatedNodes.push({
        node: new WeakRef(node),
        key,
        leading: node.nodeValue.match(/^\s*/)[0],
        trailing: node.nodeValue.match(/\s*$/)[0],
      });
  }
  document.querySelectorAll('[placeholder]').forEach((element) =>
    translatedNodes.push({
      element: new WeakRef(element),
      attribute: 'placeholder',
      key: element.placeholder,
    }),
  );
  document.querySelectorAll('[value]').forEach((element) =>
    translatedNodes.push({
      element: new WeakRef(element),
      attribute: 'value',
      key: element.value,
    }),
  );
  document.querySelectorAll('[aria-label]').forEach((element) => {
    const key = element.getAttribute('aria-label');
    if (hasLabel(key))
      translatedNodes.push({ element: new WeakRef(element), attribute: 'aria-label', key });
  });
  document.querySelectorAll('[title]').forEach((element) => {
    const key = element.getAttribute('title');
    if (hasLabel(key))
      translatedNodes.push({ element: new WeakRef(element), attribute: 'title', key });
  });
}
/** 应用语言环境、重绘依赖组件，并可选择对翻译节点进行动画处理。@param {'zh'|'en'|'es'} nextLocale 要应用的语言环境。@param {boolean} animate 是否对更改进行动画处理。@returns {void} */
function applyLanguage(nextLocale, animate = false) {
  // 确认内容含会议标题及不可逆后果，换语言时作废旧动作，由入口重新生成。
  let confirmationMeetingKey;
  if (activeModal === 'confirmation') {
    confirmationAction = undefined;
    closeModal();
    confirmationMeetingKey = document.activeElement
      ?.closest('.meeting-row')
      ?.getAttribute('data-selection-key');
  }
  closeMeetingPopovers();
  if (document.querySelector('.segment-context-menu')) closeSegmentContextMenu();
  locale = nextLocale;
  renderLibraryMetrics();
  localStorage.setItem('brevia-language', locale);
  document.documentElement.lang = locale === 'zh' ? 'zh-CN' : locale;
  document.title = t('Brevia');
  document.querySelector('#live-info-toggle span:last-child').textContent = t('会议信息');
  document.querySelector('#live-info-panel').hidden = true;
  document.querySelector('#live-info-toggle').setAttribute('aria-expanded', 'false');
  applyTheme(theme);
  const rerendered = [
    '.preferences-workspace',
    '.meeting-list',
    '#meeting-form .form-grid',
    '.final-transcript',
    '.notes',
    '#model-download-queue',
  ].map((selector) => document.querySelector(selector));
  rerendered.push(
    batchToolbar,
    updateNotice.hidden ? null : updateNotice,
    settingsModal.hidden ? null : settingsModal.querySelector('.modal-panel'),
  );
  const rerenderedRoots = rerendered.filter(Boolean);
  const nodes = [
    ...new Set([
      ...translatedNodes
        .map(({ node, element }) => node?.deref()?.parentElement || element?.deref())
        .filter(
          (element) =>
            element?.isConnected && !rerenderedRoots.some((root) => root.contains(element)),
        ),
      ...rerenderedRoots,
      ...['#floating-caption-toggle', '#translation-toggle', '#playback-floating-caption-toggle']
        .map((selector) => document.querySelector(selector))
        .filter(Boolean),
    ]),
  ];
  const updateText = () => {
    translatedNodes.forEach(({ node, element, attribute, key, leading = '', trailing = '' }) => {
      const value = t(key);
      const textNode = node?.deref();
      if (textNode) {
        textNode.nodeValue = `${leading}${value}${trailing}`;
        return;
      }
      const target = element?.deref();
      if (target) {
        if (attribute === 'aria-label') target.setAttribute(attribute, value);
        else target[attribute] = value;
      }
    });
    renderPrepareSelects();
    const sidebarToggle = document.querySelector('#library-toggle');
    sidebarToggle.setAttribute(
      'aria-label',
      t(sidebarToggle.getAttribute('aria-expanded') === 'true' ? '收起侧边栏' : '展开侧边栏'),
    );
    renderPrepareAudioSources();
    renderPauseButton();
    updatePlayerDisplayControls();
    if (!miniPlayback.hidden) renderMiniPlayback();
    document.querySelector('#end-meeting').innerHTML =
      `${interfaceIcon('stop')}<span>${escapeHtml(t('结束会议'))}</span>`;
    renderSettingsView();
    document.querySelector('#mobile-connection').before(speakerProfileCard);
    document.querySelector('#settings-view .preferences-destinations').append(updateCard);
    renderSettingsFolderRows();
    renderDefaultMeetingTitle();
    renderMeetingList();
    renderWorkspaceNav();
    if (currentMeetingDetail || activeView === 'detail') renderMeetingDetail();
    if (document.querySelector('.segment-profile-panel:not([hidden])')) renderSegmentProfilePanel();
    if (activeView === 'home') selectLibraryNav(activeLibraryNav);
    else if (activeView === 'settings') syncSettingsNavigation();
    else
      crumb.textContent =
        activeView === 'prepare' && prepareView.dataset.mode === 'import'
          ? t('导入录音')
          : catalog[locale].views[activeView];
    renderSlogan();
    renderUpdateButton();
    renderUpdateNotice();
    renderSpeakerProfileCard();
    renderRequiredModelsCard();
    refreshLocalizedTaskCards();
    if (activeModal && activeModal !== 'confirmation') renderModal(activeModal);
    if (confirmationMeetingKey && document.activeElement === document.body) {
      const row = meetingList.querySelector(
        `[data-selection-key="${CSS.escape(confirmationMeetingKey)}"] [data-meeting-menu]`,
      );
      (row || meetingSearch).focus({ preventScroll: true });
    }
    renderFloatingCaptionToggle();
    setLiveTranslationEnabled(translationAllowed);
    renderLiveModelControl();
    renderPlaybackFloatingCaptionToggle();
    document.querySelectorAll('[data-tooltip-key]').forEach((button) => {
      const label = t(button.dataset.tooltipKey);
      button.dataset.tooltip = label;
      button.setAttribute(
        button.matches('[data-quick-recording]') ? 'aria-description' : 'aria-label',
        label,
      );
    });
    document.querySelectorAll('#live-view [data-ai-note]').forEach((block) => {
      block.title = t('AI 笔记');
    });
    document.querySelectorAll('[data-note-highlight]').forEach((highlight) => {
      const seek = highlight.querySelector('[data-note-seek]');
      seek.dataset.tooltip = seek.ariaLabel = t('跳转到 {time}').replace(
        '{time}',
        seek.textContent,
      );
      const toggle = highlight.querySelector('[data-note-highlight-toggle]');
      toggle.dataset.tooltip = toggle.ariaLabel = t(
        toggle.getAttribute('aria-expanded') === 'true' ? '收起' : '展开',
      );
    });
    window.dispatchEvent(new Event('brevia:language-changed'));
    // 更新浮动字幕按钮工具提示
    document
      .querySelectorAll('#playback-floating-caption-toggle')
      .forEach((floatingCaptionToggle) => {
        floatingCaptionToggle.title = t('悬浮字幕');
        floatingCaptionToggle.setAttribute('aria-label', t('悬浮字幕'));
      });
  };
  if (!animate || matchMedia('(prefers-reduced-motion: reduce)').matches) {
    updateText();
    return;
  }
  nodes.forEach((element) => element.classList.add('locale-out'));
  window.setTimeout(() => {
    try {
      updateText();
    } finally {
      nodes.forEach((element) => {
        element.classList.remove('locale-out');
        element.classList.add('locale-in');
        window.setTimeout(() => element.classList.remove('locale-in'), 520);
      });
    }
  }, 380);
}
/** 为缺失或被拒绝的纪要提供商凭据显示共享任务卡片。*/
let summaryConfigDismissTimer;
function showSummaryConfigCard(meetingId, error) {
  clearTimeout(summaryConfigDismissTimer);
  const message = String(error?.detail || error?.message || '');
  const rejected = /LLM request failed \(403\)|error code: 1010/i.test(message);
  const authentication = Boolean(error && isSummaryAuthenticationError(error));
  const builtin = summaryConfig.provider === 'built-in';
  const retained =
    currentMeetingDetail?.id === meetingId && Boolean(uiData.detail.summary.markdown);
  const copy = {
    title: t(
      authentication
        ? rejected
          ? '纪要服务拒绝了请求'
          : '纪要服务认证失败'
        : builtin
          ? '内置纪要模型未配置'
          : '纪要模型需要配置',
    ),
    detail: t(
      authentication
        ? '请检查 API 地址、密钥和服务商访问策略。'
        : builtin
          ? retained
            ? '请先选择并下载一个内置纪要模型，再重新生成。现有纪要仍保留。'
            : '请先选择并下载一个内置纪要模型，再生成会议纪要。'
          : summaryProviderPresets[summaryConfig.provider]?.needsKey
            ? '请补全纪要服务的模型、API 地址和密钥，再重新生成。'
            : '请补全纪要服务的模型和连接配置，再重新生成。',
    ),
    action: t('配置纪要模型'),
  };
  if (activeView === 'detail' && currentMeetingDetail?.id === meetingId) {
    dismissTaskCard(document.querySelector('#summary-config-required'));
    summaryFeedback = {
      meetingId: currentMeetingDetail.id,
      ...copy,
      detail: authentication ? `${copy.detail} ${message}` : copy.detail,
      configure: true,
    };
    syncSummaryFeedback();
    return;
  }
  let card = document.querySelector('#summary-config-required');
  if (!card) {
    card = document.createElement('aside');
    card.id = 'summary-config-required';
    card.className = 'processing-card';
    card.setAttribute('aria-live', 'polite');
    taskCards.append(card);
    enterTaskCard(card);
  } else if (card.classList.contains('task-card-leave')) enterTaskCard(card);
  card.innerHTML = `<header class="task-card-heading"><span class="task-kind-icon">${interfaceIcon('settings')}</span><p>${copy.title}</p>${taskCardControls()}</header><strong>${copy.detail}</strong><button class="secondary" type="button">${copy.action}</button>`;
  card.querySelector('.secondary').onclick = (event) => {
    event.preventDefault();
    clearTimeout(summaryConfigDismissTimer);
    openModal('summary-model', card.querySelector('.secondary'));
  };
  summaryConfigDismissTimer = setTimeout(() => dismissTaskCard(card), 30000);
}
/** 就地反馈只更新状态框，避免重新创建编辑器或清空已有纪要。 */
function syncSummaryFeedback() {
  const root = document.querySelector('[data-summary-feedback]');
  if (!root) return;
  const feedback = summaryFeedback?.meetingId === currentMeetingDetail?.id ? summaryFeedback : null;
  root.hidden = !feedback;
  if (!feedback) {
    root.replaceChildren();
    return;
  }
  root.setAttribute('role', 'status');
  root.innerHTML = `${interfaceIcon('info')}<div><strong>${escapeHtml(feedback.title)}</strong><p>${escapeHtml(feedback.detail || '')}</p></div>${feedback.configure ? `<button class="secondary" data-settings-modal="summary-model" type="button">${t('配置纪要模型')}</button>` : ''}<button class="summary-feedback-close" type="button" aria-label="${escapeHtml(t('关闭'))}">${interfaceIcon('close')}</button>`;
  if (feedback.retry) {
    const retry = document.createElement('button');
    retry.type = 'button';
    retry.className = 'secondary';
    retry.textContent = t('本次跳过会议背景并重试');
    retry.onclick = () => {
      if (summaryFeedback === feedback && currentMeetingDetail?.id === feedback.meetingId)
        void feedback.retry();
    };
    root.querySelector('.summary-feedback-close').before(retry);
  }
  root.querySelector('.summary-feedback-close').onclick = () => {
    summaryFeedback = null;
    syncSummaryFeedback();
  };
}
function isSummaryAuthenticationError(error) {
  return /LLM request failed \((401|403)\)|error code: 1010|API key|Authorization header|invalid_api_key|authentication/i.test(
    String(error.detail || error.message),
  );
}
// 模型下载的失败原因分类。
//
// 后端抛的是具体类型（OSError: Insufficient disk space / ValueError: checksum mismatch /
// urllib 系的网络异常），但这些原文直接甩给用户没有可操作性——用户不知道下一步该做什么。
// 过去所有失败都被压成同一句话，于是「磁盘满了」和「网络断了」提示长得一样。
// 这里按后端实际抛出的字符串归类，并各给一句可行动的建议。
// 参考 OpenWhispr 的 "A model won't download" 帮助页：把 SSL 拦截、磁盘耗尽、
// 安装步骤失败区分为不同原因（设计文档 §6.3）。
const MODEL_DOWNLOAD_FAILURES = [
  { pattern: /Insufficient disk space/i, key: '磁盘空间不足，请先清理空间再下载。' },
  {
    pattern: /checksum mismatch|is missing required files|is missing required directory/i,
    key: '文件校验未通过，下载可能已损坏，请删除后重试。',
  },
  {
    pattern: /timed out|timeout|URLError|ConnectionError|IncompleteRead|SSL|CERTIFICATE/i,
    key: '网络中断导致下载失败，请检查网络后重试。',
  },
  { pattern: /Unknown model|not installed/i, key: '模型不可用，请刷新模型库后重试。' },
];
/** 把后端错误转成用户能行动的一句话。
 *
 * 翻译结构化错误码（包括带操作前缀的消息）；其它错误保留诊断信息。
 * @param {string} content 原始错误文本。
 * @returns {string} 可直接展示的文本。 */
function userFacingError(content) {
  const text = String(content);
  const localized = text.replace(/\berror\.[a-z_]+(?:\.[a-z_]+)*\b/g, (code) => t(code));
  if (localized !== text) return localized;
  if (/\b(?:worker request |operation )timed out\b/i.test(text)) return t('操作超时，请稍后重试');
  // 在线纪要/AI 笔记的网络失败也带 timeout/SSL/CERTIFICATE 字样，但它们不是模型下载
  // 失败，套上下载文案会把用户引到错误的方向。
  if (/LLM request failed \((401|403)\)/i.test(text))
    return t('请检查 API 地址、密钥和服务商访问策略。');
  if (/LLM request failed/i.test(text)) return content;
  for (const { pattern, key } of MODEL_DOWNLOAD_FAILURES) {
    if (pattern.test(text)) return t(key);
  }
  return t(text);
}
/** 胶囊倒计时与圆弧共用一个时钟，切换消息时旧回调不能关掉新提示。 */
let liveCaptionNotice;
let toastClock;
let toastHovered = false;
function syncToastClock(event) {
  // WebKit 和 Chromium 在进入回调里可能尚未更新 :hover。
  if (event?.type === 'pointerenter') toastHovered = true;
  if (event?.type === 'pointerleave' || event?.type === 'pointercancel') toastHovered = false;
  if (!toastClock || toastClock.playState === 'finished') return;
  if (document.hidden || toastHovered || toast.matches(':focus-within')) toastClock.pause();
  else toastClock.play();
}
for (const event of ['pointerenter', 'pointerleave', 'pointercancel', 'focusin', 'focusout']) {
  toast.addEventListener(event, syncToastClock);
}
document.addEventListener('visibilitychange', syncToastClock);
function dismissToast() {
  toastClock?.cancel();
  toastClock = undefined;
  toastHovered = false;
  if (presentCaptionNotice()) return;
  toast.classList.remove('visible');
  if (toast.matches(':popover-open')) toast.hidePopover();
}
const showToast = (content, action, tone = 'info') => {
  toastClock?.cancel();
  const message = document.createElement('span');
  message.textContent = userFacingError(content);
  const mark = document.createElement('i');
  mark.className = 'toast-status-mark';
  mark.setAttribute('aria-hidden', 'true');
  const symbol = {
    error: '<path d="M12 6.8v6.1M12 16.8v.1"/>',
    info: '<path d="M12 7v.1M12 11v6"/>',
  }[tone];
  mark.innerHTML = `<svg class="toast-clock" viewBox="0 0 24 24">
    <circle cx="12" cy="12" r="10.5" opacity=".22"/>
    <circle class="toast-remaining" cx="12" cy="12" r="10.5" transform="rotate(-90 12 12)" pathLength="100" stroke-dasharray="100 100"/>
    ${symbol || ''}
    </svg>${tone === 'success' ? interfaceIcon('check') : tone === 'deleted' ? interfaceIcon('trash') : ''}`;
  toast.dataset.tone = tone;
  toast.setAttribute('role', tone === 'error' ? 'alert' : 'status');
  toast.replaceChildren(mark, message);
  if (action) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = action.label;
    button.addEventListener(
      'click',
      () => {
        dismissToast();
        action.run();
      },
      { once: true },
    );
    toast.append(button);
  }
  toast.classList.toggle('has-action', Boolean(action));
  toast.classList.add('visible');
  if (!toast.matches(':popover-open')) toast.showPopover();
  const duration = action ? 8000 : ({ success: 2600, deleted: 2600, error: 6000 }[tone] ?? 4000);
  const clock = mark
    .querySelector('.toast-remaining')
    .animate(tone === 'pending' ? [] : { strokeDashoffset: [0, 100] }, {
      duration: Math.max(duration, Math.min(12000, message.textContent.length * 85)),
      fill: 'forwards',
    });
  toastClock = clock;
  clock.onfinish = () => {
    if (toastClock === clock) dismissToast();
  };
  syncToastClock();
};
window.addEventListener('unhandledrejection', (event) => {
  event.preventDefault();
  const message = userFacingError(event.reason?.message || 'error.operation_failed');
  showToast(`${t('操作失败')}: ${message}`, undefined, 'error');
});
window.addEventListener('error', (event) => {
  const message = event.error instanceof Error ? event.error.message : event.message;
  if (message) {
    console.error(event.error || message);
    showToast(t('error.operation_failed'), undefined, 'error');
  }
});
/** 标记活动的会议库源并更新窗口面包屑。@param {'all-meetings'|'recently-deleted'} id 导航项 ID。@returns {void} */
function selectLibraryNav(id) {
  if (id !== activeLibraryNav) {
    clearMeetingSelection();
    closeSearchPopup();
    meetingSearch.value = '';
    meetingSearchClear.hidden = true;
    // 正常列表和回收站由后端分开返回，切换时不能让旧行接受新集合的操作。
    if (window.brevia) {
      meetingListState = 'loading';
      uiData.meetings = [];
      libraryRowObserver?.disconnect();
      meetingList.replaceChildren();
    }
  }
  activeLibraryNav = id;
  document
    .querySelectorAll('.nav-item')
    .forEach((item) => item.classList.toggle('active', item.id === id));
  crumb.textContent = id === 'recently-deleted' ? t('最近删除') : catalog[locale].views.home;
  const deleted = id === 'recently-deleted';
  homeEyebrow.textContent = deleted ? t('最近删除') : t('会议库');
  homeEyebrow.disabled = true;
  homeEyebrow.className = 'eyebrow';
  document.querySelector('#trash-back').hidden = !deleted;
  document.querySelector('.navigation-sidebar').classList.toggle('showing-trash', deleted);
  meetingSearch.placeholder = deleted ? t('搜索已删除的会议') : t('搜索会议…');
  renderSlogan();
  updateHomeViewTitle();
  if (activeView === 'home') renderHomeMeetings();
}
/** 业务清理串行，视觉不阻塞导航；尚未开始的旧意图由最新导航替代。 */
async function transitionPage(current, next, swap) {
  const revision = ++pageTransitionRevision;
  const previous = pageTransition;
  const transition = (async () => {
    if (previous) await previous.catch(() => {});
    if (revision !== pageTransitionRevision) return false;
    if (
      (correctionDraft ||
        (next.id !== 'detail-view' && uiData.detail.transcriptEditing) ||
        correctionPanelState?.saving) &&
      (!(await settleCorrectionDraft()) || revision !== pageTransitionRevision)
    )
      return false;
    closeCorrectionPanel();
    closeSearchPopup();
    closeMeetingPopovers();
    if (document.querySelector('.segment-context-menu')) closeSegmentContextMenu();
    closeSegmentProfilePanel(true);
    if (typeof glossaryUI !== 'undefined') glossaryUI.stopPlayback();
    if (
      !settingsModal.hidden &&
      (settingsModal.classList.contains('model-editor-host') ||
        settingsModal.classList.contains('export-modal') ||
        settingsModal.classList.contains('library-confirmation'))
    )
      closeModal();
    // 所有导航入口共用退出逻辑，会议库切换也必须清除设置页遮罩。
    if (next.id !== 'settings-view') {
      modalRequestRevision += 1;
      if (
        !settingsModal.hidden &&
        (settingsModal.classList.contains('settings-page') ||
          settingsModal.classList.contains('modal-leave'))
      ) {
        closeModal();
        clearTimeout(modalDismissTimer);
        settingsModal.hidden = true;
        settingsModal.classList.remove('modal-leave');
        document.querySelector('.app-shell').inert = false;
        if (onboardingPage) onboardingPage.inert = false;
        document.body.classList.remove('modal-open');
      }
      if (onboardingPage?.dataset.aiSettings === 'true') dismissOnboardingPage();
    }
    current = document.querySelector('.view.active') || current;
    meetingTabs.remember();
    const previousView = activeView;
    const child = ['prepare', 'detail', 'live'];
    const forward = child.includes(next.id.slice(0, -5)) && !child.includes(previousView);
    const back = child.includes(previousView) && !child.includes(next.id.slice(0, -5));
    if (forward) viewReturnFocus.set(current.id, document.activeElement);
    if (meetingActive) {
      if (next.id === 'live-view') miniMeeting.hidden = true;
      else minimizeMeeting();
    }
    activeView = next.id.slice(0, -'-view'.length);
    syncPhonePreview();
    try {
      // 后续试听和录音会等待同一次设备释放，页面切换无需等待。
      if (previousView === 'prepare' && activeView !== 'prepare')
        void breviaClient
          ?.stopPreview()
          .catch((error) => showToast(error.message, undefined, 'error'));
      const shell = document.querySelector('.app-shell');
      const live = activeView === 'live' && meetingActive;
      if (live && previousView !== 'live' && !shell.classList.contains('is-library-hidden'))
        setLibraryVisible(false, true);
      else if (
        previousView === 'live' &&
        !live &&
        shell.classList.contains('is-library-auto-collapsed')
      )
        setLibraryVisible(true);
      shell.classList.toggle('is-live-meeting', live);
      shell.classList.toggle('is-settings-view', activeView === 'settings');
      crumb.textContent =
        activeView === 'prepare' && prepareView.dataset.mode === 'import'
          ? t('导入录音')
          : catalog[locale].views[activeView];
      if (previousView === 'settings' || activeView === 'settings') syncSettingsNavigation();
      if (activeView === 'home') {
        if (!swap) selectLibraryNav(activeLibraryNav);
      } else
        document
          .querySelectorAll('.nav-item')
          .forEach((item) => item.classList.toggle('active', item.dataset.view === activeView));
      if (activeView === 'detail') {
        if (previousView !== 'detail') switchDetailDocument('summary');
        resetDetailHeaderCollapse();
      }
      if (swap) await swap();
      if (revision === pageTransitionRevision) meetingTabs.sync();
      syncCurrentMeetingNavigation();
    } finally {
      if (current !== next) {
        BreviaMotion.cancel(current);
        current.classList.remove('active', 'leaving');
        next.classList.remove('leaving');
        next.classList.add('active');
      }
      if (current !== next && revision === pageTransitionRevision) {
        if (activeView === 'settings' && previousView !== 'settings')
          BreviaMotion.enter(next.querySelector('.settings-general-main'), 'settings');
        else BreviaMotion.enter(next, forward ? 'forward' : back ? 'back' : 'page');
        const focus = back ? viewReturnFocus.get(next.id) : null;
        if (focus?.isConnected) focus.focus({ preventScroll: true });
      }
      renderMiniPlayback();
    }
    return revision === pageTransitionRevision;
  })();
  pageTransition = transition;
  try {
    return (await transition) && revision === pageTransitionRevision;
  } finally {
    if (pageTransition === transition) pageTransition = null;
  }
}
/** 切换顶级视图。直达设置子页时，只有最后一次导航可以打开目标页。 */
const showView = async (name, settingsPage) => {
  if (name === activeView && !pageTransition) {
    if (settingsPage) await openModal(settingsPage);
    return;
  }
  const current = document.querySelector(`#${activeView}-view`);
  const next = document.querySelector(`#${name}-view`);
  const navigated = await transitionPage(current, next);
  if (!navigated) return;
  if (name !== 'live' && meetingActive && !miniMeeting.hidden)
    taskCards.scrollTop = taskCards.scrollHeight;

  if (name !== 'detail')
    finalTranscript
      .querySelector('.summary-template-workspace')
      ?.dispatchEvent(new Event('cancel'));
  if (name === 'prepare') {
    renderCaptureMode();
  }
  if (settingsPage && activeView === 'settings') await openModal(settingsPage);
};

/* ===== Sticky Auto-hide Header（会议详情页）=====
   规则：只有内容滚动到最顶部时，标题、导出操作与播放条才完整显示；
   只要离开顶部（向下滚了哪怕一点），头部就收起压扁，把空间让给内容区。
   用防抖延迟触发，避免每次 scroll 事件都启动一次布局过渡——那会抖动闪烁。 */
let detailHeaderCollapsed = false;
const detailHeaderDebounceMs = 120; // 滚动停顿 120ms 后才执行一次过渡
let detailHeaderScrollTimer = null;
/** 读取内容面板滚动位置，一次性切换详情页头部收起态。@returns {void} */
function evaluateDetailHeaderCollapse() {
  const detailView = document.querySelector('#detail-view');
  if (!detailView) return;
  const panel = detailView.querySelector('[data-detail-panel]:not([hidden])');
  const next = Boolean(
    panel &&
      (panel.scrollTop > 0 ||
        [
          ...panel.querySelectorAll('.transcript-body, .summary-body, .notes-editor, .notes-input'),
        ].some((region) => region.scrollTop > 0)),
  );
  if (next === detailHeaderCollapsed) return;
  detailHeaderCollapsed = next;
  detailView.toggleAttribute('data-header-collapsed', next);
}
/** 滚动中的节流入口：重置防抖计时器，滚动停顿后只评估一次。@returns {void} */
function updateDetailHeaderCollapse() {
  clearTimeout(detailHeaderScrollTimer);
  detailHeaderScrollTimer = setTimeout(evaluateDetailHeaderCollapse, detailHeaderDebounceMs);
}
/** 强制展开详情页头部（进入详情视图或内容面板重建时调用）。@returns {void} */
function resetDetailHeaderCollapse() {
  clearTimeout(detailHeaderScrollTimer);
  detailHeaderCollapsed = false;
  document.querySelector('#detail-view')?.removeAttribute('data-header-collapsed');
}
// scroll 事件不冒泡，但会经过捕获阶段；挂到视图根上即可覆盖动态重建的内部面板。
document
  .querySelector('#detail-view')
  ?.addEventListener('scroll', updateDetailHeaderCollapse, true);
/** 同一帧提交会议库和筛选条件。仅调用方等待列表更新，不占用下一次切换。 */
async function showLibraryNav(id, { revealLibrary = true, minutes = false } = {}) {
  const includeDeleted = id === 'recently-deleted';
  if (activeView === 'home' && id === activeLibraryNav && !pageTransition) {
    meetingOpenRequest++;
    if (revealLibrary) setLibraryVisible(true);
    const retry = meetingListState === 'failed';
    if (retry) meetingListState = 'loading';
    if (retry || (!includeDeleted && (homeWorkspace !== null || minutesOnly !== minutes))) {
      homeWorkspace = null;
      minutesOnly = minutes;
      renderHomeMeetings();
    }
    if (retry) await refreshBackendMeetings(includeDeleted);
    return;
  }
  const current = document.querySelector(`#${activeView}-view`);
  const home = document.querySelector('#home-view');
  let refresh;
  await transitionPage(current, home, () => {
    if (revealLibrary) setLibraryVisible(true);
    homeWorkspace = null;
    minutesOnly = minutes;
    selectLibraryNav(id);
    if (window.brevia) refresh = refreshBackendMeetings(includeDeleted, { skipUnchanged: true });
  });
  await refresh;
}
collectTranslations();
applyLanguage(locale);
applyLanguageModelDefaults(
  new FormData(prepareForm).get('meeting-language') || defaultMeetingLanguage(),
);
applyTheme(theme);
async function loadInstalledAppVersion() {
  try {
    const version = await window.brevia?.appInfo?.version?.();
    if (version) {
      applyInstalledVersion(version);
      return;
    }
  } catch {
    /* Fall through to the packaged manifest. */
  }
  try {
    const response = await fetch('../package.json');
    const { version } = await response.json();
    if (response.ok && version) applyInstalledVersion(version);
  } catch {
    /* Keep the unavailable marker when neither source can be read. */
  }
}
/** 记录已安装版本并触发“本次更新”弹窗判定。@param {string} version 已安装的应用版本。@returns {void} */
function applyInstalledVersion(version) {
  installedAppVersion = version;
  document.querySelector('[data-status-version]').textContent = `v${version}`;
  renderUpdateButton();
  maybeShowWhatsNew();
}
/** 按点号分段、逐段数值比较两个 semver 版本号。@param {string} a @param {string} b @returns {number} a<b → 负数，a>b → 正数。 */
function compareVersions(a, b) {
  const left = String(a)
    .split('.')
    .map((part) => parseInt(part, 10) || 0);
  const right = String(b)
    .split('.')
    .map((part) => parseInt(part, 10) || 0);
  const length = Math.max(left.length, right.length);
  for (let i = 0; i < length; i += 1) {
    const diff = (left[i] || 0) - (right[i] || 0);
    if (diff) return diff;
  }
  return 0;
}
/** 仅在升级后自动弹出一次“更新日志”；首次安装只记录版本、不弹窗。@returns {void} */
function maybeShowWhatsNew() {
  clearTimeout(whatsNewRetryTimer);
  if (!installedAppVersion || installedAppVersion === '—' || whatsNewShown) return;
  try {
    const seen = localStorage.getItem('brevia-whatsnew-seen');
    if (!seen) {
      localStorage.setItem('brevia-whatsnew-seen', installedAppVersion);
      return;
    }
    if (compareVersions(seen, installedAppVersion) >= 0) return;
  } catch {
    whatsNewShown = true;
    return;
  }
  // 等待引导、恢复/录音、现有浮窗和页面过渡完成，避免覆盖用户正在处理的内容。
  if (
    !whatsNewReady ||
    onboardingPage ||
    activeModal ||
    meetingActive ||
    pageTransition ||
    document.querySelector('dialog[open], .workspace-dialog, #startup-splash')
  ) {
    whatsNewRetryTimer = setTimeout(maybeShowWhatsNew, 500);
    return;
  }
  whatsNewShown = true;
  void openModal('upgrade-log');
}
/** 记录当前版本已查看，避免下次启动重复弹窗。@returns {void} */
function markWhatsNewSeen() {
  whatsNewShown = true;
  clearTimeout(whatsNewRetryTimer);
  if (!installedAppVersion || installedAppVersion === '—') return;
  try {
    localStorage.setItem('brevia-whatsnew-seen', installedAppVersion);
  } catch {
    /* ignore */
  }
}
void loadInstalledAppVersion();
function scheduleUpdateCheck(delay) {
  clearTimeout(updateCheckTimer);
  nextUpdateCheckAt = Date.now() + delay;
  updateCheckTimer = setTimeout(() => void checkForUpdates({ silent: true }), delay);
}
async function checkForUpdates({ silent = false } = {}) {
  if (!window.brevia?.update || updateBusy) return;
  clearTimeout(updateCheckTimer);
  nextUpdateCheckAt = 0;
  updateBusy = 'check';
  renderUpdateButton();
  renderUpdateNotice();
  try {
    const result = await window.brevia.update.check();
    updateStatus = silent && result.status === 'unsupported' ? '' : result.status;
    updateAvailable = result.status === 'available' && Boolean(result.version);
    updateVersion = updateAvailable ? result.version : '';
    if (updatePolicy.offeredVersion !== updateVersion || !updatePolicy.releasedAt) {
      updatePolicy.releasedAt = Math.min(Date.now(), Date.parse(result.releaseDate) || Date.now());
      updatePolicy.offeredVersion = updateVersion;
    }
    if (result.status !== 'unsupported') updatePolicy.lastCheck = Date.now();
    persistUpdatePolicy();
    updateRetryDelay = 3600000;
    if (result.status !== 'unsupported') scheduleUpdateCheck(UPDATE_DAY);
  } catch (error) {
    if (!silent) showToast(userFacingError(error.message), undefined, 'error');
    scheduleUpdateCheck(updateRetryDelay);
    updateRetryDelay = Math.min(6 * 3600000, updateRetryDelay * 2);
  } finally {
    updateBusy = '';
    renderUpdateButton();
    renderUpdateNotice();
  }
}
function startAutomaticUpdateChecks() {
  // 新会话重新确认曾发现的版本，安装器也需要本次检查取得下载清单。
  const remaining = updatePolicy.offeredVersion
    ? 0
    : Math.min(UPDATE_DAY, (Number(updatePolicy.lastCheck) || 0) + UPDATE_DAY - Date.now());
  scheduleUpdateCheck(Math.max(1000, remaining));
}
window.addEventListener('focus', () => {
  if (
    activeView === 'prepare' &&
    prepareView.dataset.mode === 'record' &&
    captureModeInputs().mic &&
    !permissionRequests.has('microphone')
  ) {
    void refreshPrepareAudioSources().then(previewMicrophone);
  }
  if (nextUpdateCheckAt && Date.now() >= nextUpdateCheckAt) void checkForUpdates({ silent: true });
});
async function runUpdateAction() {
  if (updateBusy || !updateAvailable) return;
  updateBusy = 'install';
  updateDownloadProgress = null;
  renderUpdateButton();
  renderUpdateNotice();
  try {
    await window.brevia.update.install();
  } catch (error) {
    showToast(
      error.code === 'error.tasks.running'
        ? t(error.code)
        : userFacingError(error.detail || error.message),
      undefined,
      'error',
    );
  } finally {
    updateBusy = '';
    updateDownloadProgress = null;
    renderUpdateButton();
    renderUpdateNotice();
    scheduleUpdateCheck(UPDATE_DAY);
  }
}
updateButton.addEventListener('click', () => void checkForUpdates());
document.addEventListener('click', (event) => {
  if (event.target.closest('[data-install-app-update]')) void runUpdateAction();
  if (event.target.closest('[data-dismiss-update]')) {
    updatePolicy.dismissedVersion = updateVersion;
    persistUpdatePolicy();
    renderUpdateNotice();
  }
});
document.addEventListener('change', (event) => {
  if (!event.target.matches('.release-delay input')) return;
  const delay = Number(event.target.value);
  if (!updateDelays.includes(delay)) return;
  updatePolicy.delayDays = delay;
  persistUpdatePolicy();
  renderUpdateNotice();
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    const list = document.querySelector('.flow-select-options.is-floating:not([hidden])');
    if (list) {
      list.hidden = true;
      const toggle = list.closest('.flow-select').querySelector('[data-flow-select-toggle]');
      toggle?.setAttribute('aria-expanded', 'false');
      toggle?.focus();
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    if (modelEditorSession) {
      if (event.isComposing || event.defaultPrevented) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const browser = modelEditorSession.editor.querySelector(
        '[data-model-browser]:not([popover], [hidden])',
      );
      if (browser) {
        const form = browser.closest('form');
        hideServiceModels(form);
        form.querySelector('[data-list-models]').focus();
      } else closeModal();
      return;
    }
    if (activeModal) {
      if (settingsModal.matches(':popover-open')) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
      closeModal();
    } else if (onboardingPage?.dataset.aiSettings === 'true') dismissOnboardingPage();
  }
});
// Command+/ 或 Ctrl+/：切换富文本 / Markdown 编辑模式。
document.addEventListener('keydown', (event) => {
  if (!(event.metaKey || event.ctrlKey) || event.key !== '/') return;
  const editor = meetingActive ? liveNotesEditor : detailNotesEditor || null;
  if (!editor) return;
  event.preventDefault();
  editor.setMode(editor.getMode() === 'rich' ? 'markdown' : 'rich');
});
/** 在录制期间导航离开时显示紧凑的实时会议控件。@returns {void} */
function minimizeMeeting() {
  miniTitle.textContent = document.querySelector('#live-name').textContent;
  miniTimer.textContent = document.querySelector('#timer').textContent;
  const wasHidden = miniMeeting.hidden;
  miniMeeting.hidden = false;
  if (wasHidden) taskCards.append(miniMeeting);
}
document.addEventListener('click', (event) => {
  const target = event.target.closest('[data-view]');
  if (!target || ['all-meetings', 'recently-deleted'].includes(target.id)) return;
  if (target.dataset.view === 'home' && activeLibraryNav !== 'all-meetings') {
    // 从回收站返回需要更换列表，同时保留用户原有的侧栏开合。
    void showLibraryNav('all-meetings', { revealLibrary: false }).catch((error) =>
      showToast(error.message, undefined, 'error'),
    );
    return;
  }
  if (target.dataset.view === 'prepare')
    return void meetingTabs.prepare(
      target.dataset.prepareMode || 'record',
      target.dataset.newInWorkspace,
    );
  if (
    target.dataset.view === 'settings' &&
    activeView === 'settings' &&
    settingsModal.classList.contains('settings-page')
  )
    closeModal();
  showView(target.dataset.view);
  if (target.dataset.view === 'settings') void refreshSettingsFolderRows();
});
homeEyebrow.addEventListener('click', async () => {
  if (activeLibraryNav !== 'recently-deleted') return;
  await showLibraryNav('all-meetings').catch((error) =>
    showToast(error.message, undefined, 'error'),
  );
});
function setLiveTranslationEnabled(enabled) {
  translationAllowed = enabled;
  const toggle = document.querySelector('#translation-toggle');
  toggle.dataset.enabled = String(enabled);
  toggle.innerHTML = interfaceIcon('translate');
  toggle.dataset.tooltip = t(enabled ? '翻译：开' : '翻译：关');
  toggle.setAttribute('aria-label', toggle.dataset.tooltip);
  document.querySelector('#translation-options').innerHTML = BreviaI18n.languageOptions(locale, t)
    .map(
      ([value, label]) =>
        `<button type="button" data-live-translation="${escapeHtml(value)}">${escapeHtml(label)}</button>`,
    )
    .join('');
  if (!enabled)
    document.querySelectorAll('#transcript-scroll .translation').forEach((line) => {
      line.hidden = true;
    });
}
/** 渲染实时页的识别模型切换器：当前版本在此会议中生效，选中新模型会热切换（未安装则先触发下载）。

只有会议语言下存在两个以上候选模型时才显示，避免给只有单一选择的用户添乱。
@returns {void} */
function renderLiveModelControl() {
  const menu = document.querySelector('#live-model-menu');
  const toggle = document.querySelector('#live-model-toggle');
  const options = document.querySelector('#live-model-options');
  if (!menu || !toggle || !options) return;
  const language = liveConfig.language || 'auto';
  const models = refinedModelsForLanguage(language);
  if (models.length < 2) {
    menu.hidden = true;
    return;
  }
  const current = liveConfig.refined_model_id || models[0].id;
  menu.hidden = false;
  const optionLabels = new Map(refinedModelOptions(language));
  toggle.innerHTML = interfaceIcon('recognition-model');
  toggle.dataset.tooltip = `${t('识别模型')}: ${optionLabels.get(current) || models[0].name}`;
  toggle.setAttribute('aria-label', toggle.dataset.tooltip);
  toggle.setAttribute('aria-expanded', String(!options.hidden));
  options.innerHTML = [...optionLabels]
    .map(
      ([id, label]) =>
        `<button type="button" data-live-model="${escapeHtml(id)}"${id === current ? ' aria-current="true"' : ''}>${escapeHtml(label)}</button>`,
    )
    .join('');
  if (!options.hidden) fitFlowSelectOptions(options, toggle, 320, 360);
}
function renderFloatingCaptionToggle() {
  const toggle = document.querySelector('#floating-caption-toggle');
  if (!toggle) return;
  toggle.dataset.enabled = String(floatingCaptionMode === 'live');
  toggle.innerHTML = interfaceIcon('captions');
  toggle.dataset.tooltip = t(floatingCaptionMode === 'live' ? '关闭悬浮字幕' : '开启悬浮字幕');
  toggle.setAttribute('aria-label', toggle.dataset.tooltip);
  toggle.setAttribute('aria-pressed', String(floatingCaptionMode === 'live'));
}
function renderPlaybackFloatingCaptionToggle() {
  const toggle = document.querySelector('#playback-floating-caption-toggle');
  if (!toggle) return;
  toggle.dataset.enabled = String(floatingCaptionMode === 'playback');
  toggle.textContent = t('字幕');
}
function nextFloatingCaptionMode(mode) {
  return floatingCaptionMode === mode ? null : mode;
}
function adoptMobileMeeting(meeting) {
  if (!breviaClient || breviaClient.state.meeting?.id === meeting.id) return;
  breviaClient.state.meeting = meeting;
  breviaClient.state.inputs = { mic: false, system: false };
  activateMeeting(meeting, meeting);
  clearInterval(timer);
  document.querySelector('#pause').disabled = !meeting.tags?.includes('手机麦克风');
  document.querySelector('#end-meeting').disabled = false;
  if (!meeting.tags?.includes('手机麦克风'))
    document.querySelector('#pause').textContent = t('在手机控制录音');
  const transcript = document.querySelector('#transcript-scroll');
  const segments = (meeting.segments || []).slice(-maxLiveSegments);
  const assignedSpeakers = new Set((meeting.speakers || []).map((person) => person.id));
  transcript.innerHTML = segments
    .map((segment) =>
      renderTranscriptSegment({
        ...renderSegmentData(segment, new Map()),
        showSpeaker:
          Boolean(segment.speaker_name) &&
          (segment.speaker_name !== segment.speaker || assignedSpeakers.has(segment.speaker)),
        live: true,
      }),
    )
    .join('');
  segments.forEach((segment, index) => {
    liveSegments.set(segment.id, transcript.children[index]);
    liveSegmentData.set(segment.id, {
      revision: Number(segment.revision) || 0,
      text: segment.text,
      start_ms: segment.start_ms,
      end_ms: segment.end_ms,
      track: segment.track,
      speaker: segment.speaker,
      speaker_name: segment.speaker_name,
    });
    latestLiveSegmentId = segment.id;
  });
}
function activateMeeting(meeting, payload) {
  if (livePaletteMeetingId !== meeting.id) {
    livePaletteMeetingId = meeting.id;
    liveSpeakerPalette.clear();
    for (const person of meeting.speakers || [])
      speakerColor(person.id || person.name, liveSpeakerPalette);
  }
  queueMicrotask(syncCorrectionControls);
  desktopSaveError = '';
  desktopSavedMeeting = null;
  document.querySelector('#pause').disabled = false;
  document.querySelector('#end-meeting').disabled = false;
  document.querySelector('#end-meeting').removeAttribute('data-awaiting-phone');
  document.querySelector('#end-meeting').removeAttribute('aria-busy');
  document.querySelector('#end-meeting').innerHTML =
    `${interfaceIcon('stop')}<span>${escapeHtml(t('结束会议'))}</span>`;
  document.querySelector('#transcript-scroll').classList.remove('is-finishing');
  const { title, language } = meeting || payload;
  // 保留本场已经收到的字幕警告。
  dismissLiveCaptionUnavailable(meeting?.id || payload?.id || breviaClient?.state.meeting?.id);
  liveConfig = {
    language: language || 'auto',
    target_language: payload.target_language || null,
    refined_model_id: meeting?.refined_model_id || payload.refined_model_id || null,
  };
  document.querySelector('#live-name').textContent = title;
  document.querySelector('#transcript-scroll').replaceChildren();
  const backToLatestButton = document.querySelector('#back-to-latest');
  if (backToLatestButton) backToLatestButton.hidden = true;
  if (liveNotesEditor) {
    clearTimeout(liveNotesSaveTimer.current);
    liveNotesEditor.setMode('rich');
    liveNotesEditor.setMarkdown(meeting.notes || '');
    liveNotesSession = {
      id: meeting.id,
      base: meeting.notes || '',
      baseline: liveNotesEditor.getMarkdown(),
    };
  }
  resetAiNoteSuggestions();
  setLiveAcceptedClaims(meeting.accepted_claims || []);
  renderAiAssistToggle();
  setLiveTranslationEnabled(Boolean(payload.target_language));
  renderLiveModelControl();
  latestLiveSegmentId = null;
  transcriptPolish.stopLive();
  liveSegments.clear();
  liveSegmentData.clear();
  clearDraftSegments();
  followLiveTranscript = true;
  meetingActive = true;
  seconds = 0;
  const pauseButton = document.querySelector('#pause');
  pauseButton.dataset.paused = 'false';
  renderPauseButton();
  presentCaptionNotice();
  syncBackendMeeting({
    ...meeting,
    created_at: meeting.created_at || new Date().toISOString(),
    tags: meeting.tags || [],
    status: 'recording',
  });
  void transcriptPolish.startIfEnabled(meeting);
  void startAiNoteForMeeting(meeting.id);
  miniMeeting.hidden = true;
  showView('live');
  startTimer();
  const inputs = breviaClient?.state.inputs;
  if (window.brevia?.desktop && (inputs?.phone || inputs?.mic || inputs?.system)) {
    const mode = inputs?.phone
      ? 'phone'
      : inputs?.mic
        ? inputs.system
          ? 'both'
          : 'mic'
        : 'system';
    void window.brevia.desktop
      .rememberCapture({ mode })
      .then((preferences) => {
        desktopPreferences = preferences;
      })
      .catch((error) => showToast(error.detail || error.message, undefined, 'error'));
  }
}
function clearSubmittedContext(meeting, background) {
  if (meeting?.id && background && agendaField.value.trim() === background) agendaField.value = '';
}
async function startConfiguredRecording(payload, captureMode, agenda = '', choices) {
  const inputs = captureModeInputs(captureMode);
  if (captureMode === 'phone' && !selectedPhoneDevice()?.captureReady)
    throw new Error(t('手机端未就绪，请打开或更新 Brevia'));
  if (agenda.trim()) payload = { ...payload, meeting_context: agenda.trim() };
  const meeting = breviaClient
    ? await breviaClient.start(payload, inputs, selectedMicDeviceId())
    : { id: null };
  if (meeting?.model_required) {
    queueModelTask('meeting.start', { ...payload, inputs }, meeting.model_required, choices);
    downloadRequiredModels(meeting.model_required);
    activateTaskCard(document.querySelector('#model-download-queue'));
    showToast(t('正在下载会议所需模型，完成后会自动开始录制'), undefined, 'pending');
    return null;
  }
  if (choices) promptSettings.applyPrepared(meeting.id, choices);
  activateMeeting(meeting, payload);
  clearSubmittedContext(meeting, payload.meeting_context);
  return meeting;
}
async function submitMeeting(event) {
  event.preventDefault();
  const submit = event.submitter || event.currentTarget.querySelector('[type=submit]');
  if (submit.disabled || meetingActive) return;
  if (!canLeaveDetail()) return;
  const form = new FormData(event.currentTarget);
  const workspaceId = form.get('meeting-workspace');
  if (workspaceId && !workspaces.some((workspace) => workspace.id === workspaceId)) {
    showToast(t('工作区已不存在，请重新选择'), undefined, 'error');
    prepareForm.querySelector('[name="meeting-workspace"]').previousElementSibling.focus();
    return;
  }
  if (prepareView.dataset.mode === 'import' && !importAudioSelection) {
    await selectImportAudio();
    return;
  }
  const submitLabel = submit.innerHTML;
  submit.disabled = true;
  submit.classList.add('is-pending');
  syncPhonePreview();
  submit.setAttribute('aria-busy', 'true');
  submit.textContent = t('准备中');
  const title = document.querySelector('#meeting-title').value.trim();
  const language = form.get('meeting-language') || defaultMeetingLanguage();
  const defaults = preferredModelsForLanguage(language);
  const refinedModelId = form.get('refined-model') || defaultRefinedModelId(language);
  const targetLanguage = form.get('translation-target') || null;
  const segmentationModelId = prepareForm.dataset.segmentationModel || defaults.segmentation;
  const captureMode = form.get('capture-mode') || currentCaptureMode;
  const payload = {
    title,
    language,
    num_speakers: Number(form.get('meeting-speakers') || -1),
    target_language: targetLanguage,
    refined_model_id: refinedModelId,
    speaker_segmentation_model_id: segmentationModelId,
    vad_model_id: prepareForm.dataset.vadModel || 'silero-vad',
    workspace_id: workspaceId || null,
  };
  try {
    const choices = promptSettings.preparedChoices(form, prepareView.dataset.mode === 'import');
    choices.draftKey = meetingTabs.draftKey;
    Object.assign(payload, promptSettings.summaryChoice(form.get('summary-template') || 'general'));
    if (prepareView.dataset.mode === 'import') {
      const meeting =
        window.brevia &&
        (await window.brevia.meeting.import({
          ...payload,
          ...(form.get('meeting-date') ? { meeting_date: form.get('meeting-date') } : {}),
          draftKey: choices.draftKey,
          path: importAudioSelection.path,
        }));
      if (!meeting) return;
      promptSettings.applyPrepared(meeting.id, choices);
      prepareForm.querySelector('[name="meeting-date"]').value = '';
      importAudioSelection = null;
      renderImportAudioSelection();
      if (activeView === 'prepare') await showCompletedMeeting(meeting);
      startRefinement(undefined, undefined, meeting);
      meetingTabs.releaseIfClosed(meeting.id);
      await refreshBackendMeetings();
      return;
    }
    await startConfiguredRecording(payload, captureMode, agendaField.value, choices);
  } catch (error) {
    const inlineError = document.querySelector('[data-prepare-error]');
    inlineError.textContent = error.detail || error.message;
    inlineError.hidden = false;
    showToast(error.message, undefined, 'error');
  } finally {
    submit.disabled =
      prepareView.dataset.mode !== 'import' &&
      currentCaptureMode === 'phone' &&
      !selectedPhoneDevice()?.captureReady;
    submit.classList.remove('is-pending');
    syncPhonePreview();
    submit.removeAttribute('aria-busy');
    submit.innerHTML = submitLabel;
  }
}
document
  .querySelector('#meeting-form')
  .addEventListener('submit', (event) => void submitMeeting(event));
/** 当前是否处于「暂停录制」状态：暂停按钮的 dataset 是唯一状态来源。@returns {boolean} 是否已暂停。 */
function meetingPaused() {
  return document.querySelector('#pause')?.dataset.paused === 'true';
}
/** 把录制 / 暂停状态同步到实时页 header、迷你控件与会议库列表，避免暂停后仍显示「正在录制」。@param {boolean} paused 是否已暂停。@returns {void} */
function renderRecordingState(paused, saving = false) {
  scheduleDesktopRecording();
  const label = saving ? '正在保存录音' : paused ? '已暂停' : '正在录制';
  ['#live-recording-state', '#mini-meeting .mini-recording'].forEach((selector) => {
    const badge = document.querySelector(selector);
    if (!badge) return;
    badge.classList.toggle('is-paused', paused);
    // 直接改写文本节点，保留语言切换时记录的翻译节点引用。
    const text = [...badge.childNodes].find((node) => node.nodeType === Node.TEXT_NODE);
    if (text) text.nodeValue = ` ${t(label)}`;
  });
  const activeId = meetingActive ? breviaClient?.state.meeting?.id : null;
  const active = activeId ? uiData.meetings.find((meeting) => meeting.id === activeId) : null;
  if (!active?.status) return;
  const changed = active.status.label !== label || Boolean(active.status.paused) !== paused;
  active.status = { ...active.status, label, paused };
  if (changed) renderMeetingList();
}
function liveInputLabel() {
  const phone = breviaClient?.state.meeting?.tags?.includes('手机录音');
  const inputs = breviaClient?.state.inputs || captureModeInputs();
  const label = phone
    ? breviaClient.state.meeting.tags.includes('手机麦克风')
      ? '手机麦克风'
      : '手机录音'
    : inputs.mic && inputs.system
      ? '麦克风 + 系统音频'
      : inputs.mic
        ? '麦克风'
        : '系统音频';
  return t(label);
}
/** 与短消息共用同一个胶囊。短消息结束后恢复本场警告和展开状态。 */
function presentCaptionNotice() {
  if (
    !liveCaptionNotice ||
    toastClock ||
    !meetingActive ||
    liveCaptionNotice.dataset.meetingId !== breviaClient?.state.meeting?.id
  )
    return false;
  toast.dataset.tone = 'warning';
  toast.setAttribute('role', 'status');
  toast.replaceChildren(liveCaptionNotice);
  toast.classList.add('has-action', 'visible');
  if (!toast.matches(':popover-open')) toast.showPopover();
  return true;
}
function showLiveCaptionUnavailable(meetingId, detail) {
  const active = breviaClient?.state.meeting?.id;
  if (meetingId && active && meetingId !== active) return;
  const card = document.createElement('div');
  card.id = 'live-transcription-unavailable';
  card.dataset.meetingId = meetingId || active || '';
  card.title = detail || '';
  card.innerHTML = `
    <span class="toast-status-mark" aria-hidden="true">${interfaceIcon('warning')}</span>
    <details>
      <summary>${escapeHtml(t('实时字幕不可用，录音仍在保存'))}${interfaceIcon('chevron-down')}</summary>
      <p class="live-transcription-unavailable-body">${escapeHtml(t('会议结束后，可在会议详情页生成完整逐字稿。'))}</p>
    </details>
    <button type="button" aria-label="${escapeHtml(t('关闭'))}">${interfaceIcon('close')}</button>`;
  card.querySelector('button').addEventListener('click', () => dismissLiveCaptionUnavailable());
  liveCaptionNotice = card;
  presentCaptionNotice();
}
// 警告可能先于 meeting.start 的响应到达，激活同一场会议时保留提示。
function dismissLiveCaptionUnavailable(meetingId) {
  const card = liveCaptionNotice;
  if (!card || (meetingId && card.dataset.meetingId === meetingId)) return;
  liveCaptionNotice = undefined;
  if (toast.contains(card)) {
    dismissToast();
    card.remove();
  }
  scheduleDesktopRecording();
}
/** 使录制控件标签与活动语言环境和状态保持同步。@returns {void} */
function renderPauseButton() {
  const button = document.querySelector('#pause');
  const paused = button.dataset.paused === 'true';
  button.innerHTML = `${interfaceIcon(paused ? 'play' : 'pause')}<span>${escapeHtml(t(paused ? '继续' : '暂停'))}</span>`;
  renderRecordingState(paused);
}
/** 启动可见的录制计时器，替换任何先前的计时器。@returns {void} */
function startTimer() {
  clearInterval(timer);
  timer = setInterval(() => {
    seconds += 1;
    const value = new Date(seconds * 1000).toISOString().slice(11, 19);
    document.querySelector('#timer').textContent = value;
    miniTimer.textContent = value;
    syncLibraryActivity([...taskCards.children].filter((card) => !card.hidden));
  }, 1000);
}
async function pauseCurrentRecording(event) {
  const button = event.currentTarget;
  if (button.disabled || !meetingActive) return false;
  const id = breviaClient?.state.meeting?.id;
  const stillActive = () =>
    meetingActive &&
    breviaClient?.state.meeting?.id === id &&
    !document.querySelector('#end-meeting').hasAttribute('aria-busy');
  const paused = button.dataset.paused === 'true';
  const nextPaused = !paused;
  button.disabled = true;
  try {
    const request = breviaClient?.pause(nextPaused);
    button.dataset.paused = String(nextPaused);
    renderPauseButton();
    if (nextPaused) clearInterval(timer);
    else startTimer();
    await request;
    return true;
  } catch (error) {
    if (!stillActive()) return false;
    button.dataset.paused = String(paused);
    renderPauseButton();
    if (paused) clearInterval(timer);
    else startTimer();
    showToast(error.message, undefined, 'error');
    return false;
  } finally {
    if (stillActive()) button.disabled = false;
  }
}
document
  .querySelector('#pause')
  .addEventListener('click', (event) => void pauseCurrentRecording(event));
document.querySelector('#mark-important').addEventListener('click', () => {
  if (!meetingActive || liveNotesRoot.inert) return;
  const segment = liveSegmentData.get(latestLiveSegmentId);
  liveNotesEditor.addHighlight(
    Math.floor(seconds * 1000),
    segment ? transcriptPolish.liveText({ ...segment, id: latestLiveSegmentId }) : t('重点'),
  );
  showToast(t('已加入笔记'), undefined, 'success');
});
// 导入和停录已落盘。切换详情是独立步骤，用户可能在等待期间开始编辑其他会议。
async function showCompletedMeeting(meeting) {
  if (meetingTabs.isRemoving(meeting.id)) return;
  if (currentMeetingDetail?.id !== meeting.id && !canLeaveDetail()) {
    breviaClient.state.selectedMeetingId = currentMeetingDetail?.id;
    if (activeView === 'live') await showView('detail');
    return;
  }
  meetingTabs.remember();
  breviaClient.state.selectedMeetingId = meeting.id;
  applyBackendDetail(meeting);
  if (activeView === 'detail') meetingTabs.sync();
  else await showView('detail');
}
// Worker 结束事件与停录响应可能先后到达，共享同一次收尾。
let recordingFinishPending = Promise.resolve();
function finishCurrentRecording(meeting) {
  if (
    !meetingActive ||
    (meeting && breviaClient?.state.meeting && meeting.id !== breviaClient.state.meeting.id)
  )
    return recordingFinishPending;
  meetingActive = false;
  transcriptPolish.stopLive();
  dismissLiveCaptionUnavailable();
  recordingFinishPending = (async () => {
    clearInterval(timer);
    if (floatingCaptionMode === 'live' && window.brevia?.floatingCaption) {
      window.brevia.floatingCaption.close();
      floatingCaptionMode = null;
      renderFloatingCaptionToggle();
    }
    const saved = await flushLiveNotes(meeting?.id);
    if (meeting && saved) {
      meeting.notes = saved.notes;
      if (saved.accepted_claims) meeting.accepted_claims = saved.accepted_claims;
    }
    desktopSavedMeeting = meeting || null;
    desktopSaveError = '';
    if (meeting?.id) stopAiNoteForMeeting(meeting.id);
    resetAiNoteSuggestions();
    await breviaClient?.capture
      ?.stop()
      .catch((error) => console.error('Audio capture cleanup failed', error));
    if (breviaClient) {
      breviaClient.capture = null;
      breviaClient.state.meeting = null;
      breviaClient.state.inputs = null;
    }
    miniMeeting.hidden = true;
    if (meeting) {
      await showCompletedMeeting(meeting);
      meetingTabs.releaseIfClosed(meeting.id);
    } else await showView('detail');
    const config = summaryRequestConfig({ automatic: true });
    if (meeting && config && (config.provider !== 'built-in' || modelPaths.has(config.model)))
      void generateMeetingSummary(meeting.id, config);
    void resumeReadyModelTasks();
    if (window.brevia)
      void refreshBackendMeetings().catch((error) => showToast(error.message, undefined, 'error'));
  })();
  return recordingFinishPending;
}
async function stopCurrentRecording(event) {
  const button = event.currentTarget;
  if (button.disabled || !meetingActive) return false;
  const buttonLabel = button.innerHTML;
  let captureStopped = false,
    notesLocked = false;
  desktopSaveError = '';
  button.disabled = true;
  button.classList.add('is-pending');
  button.setAttribute('aria-busy', 'true');
  button.textContent = t('结束中');
  try {
    if (breviaClient?.state.meeting?.tags?.includes('手机录音')) {
      const meetingId = breviaClient.state.meeting.id;
      clearTimeout(liveNotesSaveTimer.current);
      await persistNotes(meetingId, currentNotesMarkdown());
      document.querySelector('#transcript-scroll').classList.add('is-finishing');
      await window.brevia.mobile.stop({ meeting_id: meetingId });
      button.dataset.awaitingPhone = meetingId;
      showToast(t('已请求手机结束录音，等待保存与同步'), undefined, 'pending');
      return true;
    }
    clearInterval(timer);
    document.querySelector('#pause').disabled = true;
    clearTimeout(liveNotesSaveTimer.current);
    // 停止设备与写笔记并行。尾帧确认前不提交结束，编辑中的最后一次更改也要落盘。
    const capture = breviaClient?.capture
      ?.stop()
      .catch((error) => console.error('Audio capture cleanup failed', error));
    const activeMeetingId = breviaClient?.state.meeting?.id;
    const notes = currentNotesMarkdown();
    const save = activeMeetingId && persistNotes(activeMeetingId, notes);
    const [, saved] = await Promise.allSettled([capture, save]);
    captureStopped = true;
    if (saved.status === 'rejected') throw saved.reason;
    button.textContent = t('正在保存…');
    renderRecordingState(true, true);
    if (!liveNotesRoot.inert) {
      liveNotesRoot.inert = true;
      notesLocked = true;
    }
    clearTimeout(liveNotesSaveTimer.current);
    const latest = currentNotesMarkdown();
    if (activeMeetingId && latest !== notes) {
      await persistNotes(activeMeetingId, latest);
    }
    const meeting = breviaClient ? await breviaClient.stop(seconds * 1000) : null;
    await finishCurrentRecording(meeting);
    showToast(message('recordingSaved'), undefined, 'success');
    return true;
  } catch (error) {
    desktopSaveError = captureStopped ? error.detail || error.message : '';
    const meetingId = breviaClient?.state.meeting?.id;
    if (meetingId && (error.detail || error.message).includes('电脑笔记已更新')) {
      const draft = currentNotesMarkdown();
      void confirmDesktopNoteConflict(
        meetingId,
        draft,
        () => breviaClient?.state.meeting?.id === meetingId && currentNotesMarkdown() === draft,
        () => void stopCurrentRecording({ currentTarget: button }),
      ).catch((failure) => showToast(failure.message, undefined, 'error'));
    }
    showToast(error.message, undefined, 'error');
    // 只有电脑采集确实收尾后才显示暂停；手机请求失败时继续保留真实录音状态。
    if (captureStopped) {
      document.querySelector('#pause').dataset.paused = 'true';
      renderPauseButton();
      document.querySelector('#pause').disabled = true;
    }
    return false;
  } finally {
    if (notesLocked) liveNotesRoot.inert = false;
    if (button.dataset.awaitingPhone) {
      button.disabled = true;
      button.classList.remove('is-pending');
      button.innerHTML = t('结束中');
    } else {
      document.querySelector('#transcript-scroll').classList.remove('is-finishing');
      button.disabled = false;
      button.classList.remove('is-pending');
      button.removeAttribute('aria-busy');
      button.innerHTML = buttonLabel;
    }
  }
}
document
  .querySelector('#end-meeting')
  .addEventListener('click', (event) => void stopCurrentRecording(event));
// 复用正在录制的视图，保留实时字幕、笔记与暂停状态。即使已在现场，也要作废在途的回看请求。
function returnToLiveMeeting() {
  if (!meetingActive) return;
  meetingOpenRequest++;
  return showView('live');
}
miniMeeting.addEventListener('click', returnToLiveMeeting);
liveReturn.addEventListener('click', returnToLiveMeeting);
/** 交换详情页的逐字稿与会议纪要主次分区。@param {'summary'|'transcript'} mode 要展开的分区。@returns {void} */
function setDetailLayoutMode(mode) {
  const layout = document.querySelector('.detail-layout');
  if (!layout) return;
  layout.classList.toggle('is-summary-mode', mode === 'summary');
  layout.dataset.detailMode = mode;
}
document.addEventListener('click', (event) => {
  const button = event.target.closest('[data-toggle-detail-mode]');
  if (button) setDetailLayoutMode(button.dataset.toggleDetailMode);
});
document.querySelector('[data-live-transcript-toggle]').addEventListener('click', (event) => {
  const toggle = event.currentTarget;
  const expanded = toggle.getAttribute('aria-expanded') === 'false';
  if (!expanded && segmentProfileDraft?.saving) return;
  if (!expanded && segmentProfileDraft) closeSegmentProfilePanel(true);
  document.querySelector('#live-view').classList.toggle('is-transcript-collapsed', !expanded);
  document.querySelector('#live-transcript-panel').hidden = !expanded;
  toggle.setAttribute('aria-expanded', String(expanded));
  if (expanded && followLiveTranscript) {
    const transcript = document.querySelector('#transcript-scroll');
    transcript.scrollTop = transcript.scrollHeight;
  }
});
const liveNotesRoot = document.querySelector('[data-live-notes-root]');
const aiSuggestionHost = document.querySelector('[data-ai-suggestion]');
if (aiSuggestionHost) liveNotesRoot.append(aiSuggestionHost);
const liveNotesEditor = createNotesEditor(liveNotesRoot, {
  getAiClaims: () =>
    liveAiNoteDrafts.size
      ? [...liveAcceptedClaims, ...liveAiNoteDrafts.values()]
      : liveAcceptedClaims,
  onInput: (opts) => {
    scheduleNotesSave(
      liveNotesSaveTimer,
      currentNotesMarkdown,
      () => breviaClient?.state.meeting?.id,
    );
    // 程序化写入（AI 落笔/插入字幕）不算用户打字，避免触发 4 秒静默窗口。
    if (opts?.programmatic) return;
    signalAiNoteTyping(true);
    clearTimeout(aiNoteTypingTimer);
    aiNoteTypingTimer = setTimeout(() => signalAiNoteTyping(false), 4000);
  },
  getMeetingId: () => breviaClient?.state.meeting?.id,
  getHighlightTime: () => Math.floor(seconds * 1000),
});
// —— AI 辅助：header 开关与未启用 Popover ——
function aiAssistToggleButton() {
  return document.querySelector('[data-ai-assist-toggle]');
}
function aiRequestButton() {
  return document.querySelector('[data-ai-request]');
}
function renderAiAssistToggle() {
  const button = aiAssistToggleButton();
  if (!button) return;
  const copy = aiAssistCopy[locale] || aiAssistCopy.en;
  const label = button.querySelector('[data-ai-assist-toggle-label]');
  if (label) label.textContent = aiAssistEnabled() ? copy.toggleOn : copy.toggleOff;
  button.classList.toggle('is-enabled', aiAssistEnabled());
  button.setAttribute('aria-expanded', 'false');
  const request = aiRequestButton();
  if (request) {
    request.hidden = !aiAssistEnabled() || aiAssistConfig.proactivity !== 'quiet';
    request.textContent = copy.request || aiAssistCopy.en.request;
  }
}
function openAiAssistPopover(anchor) {
  document.querySelector('[data-ai-assist-popover]')?.remove();
  const copy = (aiAssistCopy[locale] || aiAssistCopy.en).popover;
  const pop = document.createElement('div');
  pop.className = 'ai-assist-popover';
  pop.dataset.aiAssistPopover = '';
  pop.innerHTML = `<strong>${escapeHtml(copy.title)}</strong><p>${escapeHtml(copy.body)}</p><div class="ai-assist-popover-actions"><button class="modal-action" data-ai-assist-configure type="button">${escapeHtml(copy.configure)}</button><button class="secondary" data-ai-assist-later type="button">${escapeHtml(copy.later)}</button></div>`;
  document.body.append(pop);
  const rect = anchor.getBoundingClientRect();
  pop.style.top = `${Math.round(rect.bottom + 8)}px`;
  pop.style.right = `${Math.max(12, Math.round(window.innerWidth - rect.right))}px`;
  pop.addEventListener('click', (event) => {
    if (event.target.closest('[data-ai-assist-configure]')) {
      pop.remove();
      openModal('ai-assist', anchor);
    } else if (event.target.closest('[data-ai-assist-later]')) {
      pop.remove();
    }
  });
}
document.querySelector('[data-ai-assist-toggle]')?.addEventListener('click', (event) => {
  event.preventDefault();
  const button = aiAssistToggleButton();
  if (!button) return;
  if (aiAssistEnabled() || modelEditorSession?.trigger === button) {
    openModal('ai-assist', button);
    return;
  }
  openAiAssistPopover(button);
});
// 点击开关与弹层之外时关闭配置提示。
document.addEventListener('click', (event) => {
  const pop = document.querySelector('[data-ai-assist-popover]');
  if (pop && !event.target.closest('[data-ai-assist-popover], [data-ai-assist-toggle]'))
    pop.remove();
});
// —— 实时 AI 辅助（阶段 3/4）：启动/停止引擎 + 输入状态信号 + 建议接收与 UI ——
let latestAiSuggestion = null;
let aiSuggestionQueue = [];
let aiNoteTypingTimer;
let aiNoteUserTyping = false;
let aiSuggestionAutoFadeTimer;
function aiSuggestionRoot() {
  return document.querySelector('[data-ai-suggestion]');
}
/** 组装 AI 辅助的独立连接信息；未配置返回 null。@returns {object|null} */
function aiNoteConnection() {
  const config = requestConfig(aiAssistConfig);
  return config && providerRequestFields(config);
}
/** AI 已启用且模型已配置时启动实时引擎。@param {string} meetingId 会议 id。@returns {Promise<void>} */
async function startAiNoteForMeeting(meetingId) {
  if (!aiAssistEnabled() || !window.brevia?.aiNote) return;
  const connection = aiNoteConnection();
  if (!connection) return;
  try {
    await window.brevia.aiNote.start({
      meeting_id: meetingId,
      ...connection,
      proactivity: aiAssistConfig.proactivity,
      language: locale,
      scenario: promptSettings.scenario('ai_note', meetingId),
    });
  } catch (error) {
    // 提醒旧配置迁移地址，录音和字幕继续运行。
    if (error.code === 'error.llm_https') showToast(t(error.code), undefined, 'error');
  }
}
function stopAiNoteForMeeting(meetingId) {
  if (window.brevia?.aiNote) window.brevia.aiNote.stop({ meeting_id: meetingId }).catch(() => {});
}
/** 向引擎上报输入状态：打字中静默，停笔后重新评估（PRD §19）。@param {boolean} typing 是否正在输入。@returns {void} */
function signalAiNoteTyping(typing) {
  const meetingId = breviaClient?.state.meeting?.id;
  aiNoteUserTyping = typing;
  if (!typing) flushAutoSuggestions();
  renderAiSuggestion();
  if (!meetingId || !aiAssistEnabled() || !window.brevia?.aiNote) return;
  window.brevia.aiNote
    .typing({
      meeting_id: meetingId,
      typing,
      ...(typing ? {} : { notes: currentNotesMarkdown().slice(-20000) }),
    })
    .catch(() => {});
}
function requestAiSuggestion() {
  const meetingId = breviaClient?.state.meeting?.id;
  if (!meetingId || !aiAssistEnabled() || aiAssistConfig.proactivity !== 'quiet') return;
  window.brevia?.aiNote
    ?.request({ meeting_id: meetingId, notes: currentNotesMarkdown().slice(-20000) })
    .catch(() => {});
}
document.querySelector('[data-ai-request]')?.addEventListener('click', requestAiSuggestion);
let liveAcceptedClaims = [];
function setLiveAcceptedClaims(claims) {
  liveAcceptedClaims = claims;
  for (const claim of claims) liveAiNoteDrafts.delete(claim.id);
  const button = document.querySelector('[data-live-accepted]');
  button.hidden = !claims.length;
  button.title = t('已采纳的 AI 笔记');
  button.setAttribute('aria-label', button.title);
}
window.addEventListener('brevia:language-changed', () => setLiveAcceptedClaims(liveAcceptedClaims));
let pendingAutoSuggestions = [];
// 建议落笔后立即显示来源。保存回执只接管已写入的建议，保留等待下一次保存的内容。
const liveAiNoteDrafts = new Map();
const seenAiSuggestions = new Set();
function resetAiNoteSuggestions() {
  clearTimeout(aiNoteTypingTimer);
  aiNoteUserTyping = false;
  liveAiNoteDrafts.clear();
  setLiveAcceptedClaims([]);
  document.querySelector('[data-live-note-dialog][open]')?.close();
  aiSuggestionDraftKey = null;
  clearPendingAiSuggestions();
}
function clearPendingAiSuggestions() {
  pendingAutoSuggestions.length = 0;
  seenAiSuggestions.clear();
  aiSuggestionQueue.length = 0;
  hideAiSuggestion();
}
const pendingNoteSources = new Map();
function noteLineKey(text) {
  const content = text.trim().replace(/^(?:#{1,6}|[-*+]|\d+[.)])\s+/, '');
  const key = content
    .normalize('NFKC')
    .replace(/\s+/g, ' ')
    .replace(/[。.!！]+$/, '')
    .trim();
  return key || content;
}
function notesContainSuggestion(text) {
  const keys = text.split('\n').map(noteLineKey).filter(Boolean);
  const lines = currentNotesMarkdown().split('\n').map(noteLineKey).filter(Boolean);
  return (
    !keys.length ||
    lines.some(
      (line, index) =>
        line === keys[0] && keys.every((key, offset) => lines[index + offset] === key),
    )
  );
}
function appendAiSuggestion(suggestion) {
  if (liveNotesRoot.inert || notesContainSuggestion(suggestion.text)) return false;
  liveAiNoteDrafts.set(suggestion.id, { text: suggestion.text });
  if (suggestion.source_tracked && suggestion.meeting_id && suggestion.id) {
    if (!pendingNoteSources.has(suggestion.meeting_id))
      pendingNoteSources.set(suggestion.meeting_id, new Set());
    pendingNoteSources.get(suggestion.meeting_id).add(suggestion.id);
  }
  const existing = currentNotesMarkdown().trimEnd();
  replaceLiveNotes(existing ? existing + '\n\n' + suggestion.text : suggestion.text);
  scheduleNotesSave(
    liveNotesSaveTimer,
    currentNotesMarkdown,
    () => breviaClient?.state.meeting?.id,
  );
  window.brevia?.aiNote
    .dismiss({ meeting_id: suggestion.meeting_id, text: suggestion.text })
    .catch(() => {});
  return true;
}
function flushAutoSuggestions() {
  if (aiAssistConfig.proactivity !== 'auto' || aiNoteUserTyping) return;
  while (pendingAutoSuggestions.length) appendAiSuggestion(pendingAutoSuggestions.shift());
}
if (window.brevia?.on)
  window.brevia.on('ai-note.suggestion', (payload) => {
    if (!meetingActive || payload.meeting_id !== breviaClient?.state.meeting?.id) return;
    if (seenAiSuggestions.has(payload.id)) return;
    seenAiSuggestions.add(payload.id);
    // 缺少可回查的原话时仍可由用户核对后采纳，不能自动写入。
    if (
      aiAssistConfig.proactivity === 'auto' &&
      payload.evidence_complete &&
      payload.text.split('\n').some((line) => /[\p{L}\p{N}]/u.test(noteLineKey(line)))
    ) {
      if (aiNoteUserTyping) pendingAutoSuggestions.push(payload);
      else appendAiSuggestion(payload);
      return;
    }
    // 一次分析可能产出多条建议：入队逐条展示，避免后面的覆盖前面的。
    aiSuggestionQueue.push(payload);
    if (!latestAiSuggestion) showNextAiSuggestion();
    else updateSuggestionCount();
  });
if (window.brevia?.on)
  window.brevia.on('ai-note.evidence', (payload) => {
    if (!meetingActive || payload.meeting_id !== breviaClient?.state.meeting?.id) return;
    const mergeEvidence = (suggestion) =>
      suggestion?.id === payload.id
        ? {
            ...suggestion,
            evidence: payload.evidence,
            sources: payload.sources ?? suggestion.sources,
          }
        : suggestion;
    latestAiSuggestion = mergeEvidence(latestAiSuggestion);
    aiSuggestionQueue = aiSuggestionQueue.map(mergeEvidence);
    pendingAutoSuggestions = pendingAutoSuggestions.map(mergeEvidence);
    // 采纳时已经冻结的引文只从保存结果恢复，后来的补充不应改写那次采纳。
    renderAiSuggestion();
  });
/** 展示队列里的下一条建议（没有则回到空状态）。@returns {void} */
function showNextAiSuggestion() {
  do {
    latestAiSuggestion = aiSuggestionQueue.shift() || null;
  } while (latestAiSuggestion && notesContainSuggestion(latestAiSuggestion.text));
  renderAiSuggestion();
}
if (window.brevia?.on)
  window.brevia.on('ai-note.analyzing', ({ meeting_id: meetingId, active }) => {
    if (meetingId !== breviaClient?.state.meeting?.id) return;
    aiAssistToggleButton()?.classList.toggle('is-analyzing', Boolean(active));
  });
/** 建议类型 → 浅色标签键。@param {string} type 后端建议类型。@returns {string} 文案键。 */
function aiSuggestionTypeKey(type) {
  return (
    {
      conclusion: '可能是一个结论',
      decision: '可能的决策',
      action: '可能的待办',
      number: '重要数字',
      date: '重要日期',
      question: '待确认事项',
      risk: '可能的风险',
      supplement: '补充',
      topic: '新话题',
    }[type] || '可能是一个结论'
  );
}
function updateSuggestionCount() {
  const counter = aiSuggestionRoot()?.querySelector('[data-suggestion-count]');
  if (!counter) return;
  const count = aiSuggestionQueue.length + 1;
  counter.textContent = count === 1 ? t('1 条建议') : t('待处理 {count}').replace('{count}', count);
  counter.hidden = count === 1 && !aiNoteUserTyping;
}
/** 渲染建议：打字中收为徽标，其余类型共用建议卡。@returns {void} */
function renderAiSuggestion() {
  const root = aiSuggestionRoot();
  if (!root) return;
  clearTimeout(aiSuggestionAutoFadeTimer);
  if (!latestAiSuggestion || !meetingActive) {
    root.hidden = true;
    root.replaceChildren();
    return;
  }
  const suggestion = latestAiSuggestion;
  const count = suggestion.sources?.length || 0;
  const evidenceLabel = count
    ? `<button class="ai-suggestion-evidence text-button" type="button" data-live-suggestion-sources aria-haspopup="dialog">${escapeHtml(t('依据 {count} 段字幕').replace('{count}', count))}</button>`
    : `<small class="ai-suggestion-evidence">${escapeHtml(t('缺少原文依据'))}</small>`;
  if (aiNoteUserTyping) {
    root.innerHTML = `<button type="button" class="ai-suggestion-badge" data-ai-suggestion-badge>${interfaceIcon('ai')} <span data-suggestion-count></span></button>`;
    updateSuggestionCount();
    root.hidden = false;
    return;
  }
  const label = t(aiSuggestionTypeKey(suggestion.type));
  const actionLabel = suggestion.type === 'supplement' ? t('补充') : t('加入笔记');
  root.innerHTML = `<div class="ai-suggestion-card"><div class="ai-suggestion-head"><span class="ai-suggestion-star">${interfaceIcon('ai')}</span> <span class="ai-suggestion-type">${escapeHtml(label)}</span><small data-suggestion-count></small>${evidenceLabel}</div><p class="ai-suggestion-text">${escapeHtml(suggestion.text)}</p><div class="ai-suggestion-actions"><button type="button" class="ai-suggestion-accept" data-ai-accept>${interfaceIcon('plus')} ${escapeHtml(actionLabel)}</button><button type="button" class="ai-suggestion-ignore" data-ai-ignore>${t('忽略')}</button></div></div>`;
  updateSuggestionCount();
  root.hidden = false;
  scheduleAiSuggestionAutoFade();
}
function scheduleAiSuggestionAutoFade() {
  clearTimeout(aiSuggestionAutoFadeTimer);
  if (
    document.querySelector('[data-live-note-dialog][open]') ||
    aiSuggestionRoot()?.matches(':focus-within, :hover')
  )
    return;
  aiSuggestionAutoFadeTimer = setTimeout(hideAiSuggestion, 15000);
}
aiSuggestionHost?.addEventListener('pointerenter', () => clearTimeout(aiSuggestionAutoFadeTimer));
aiSuggestionHost?.addEventListener('pointerleave', () => {
  if (latestAiSuggestion && !aiNoteUserTyping) scheduleAiSuggestionAutoFade();
});
aiSuggestionHost?.addEventListener('focusin', () => clearTimeout(aiSuggestionAutoFadeTimer));
aiSuggestionHost?.addEventListener('focusout', () => {
  queueMicrotask(() => {
    if (latestAiSuggestion) scheduleAiSuggestionAutoFade();
  });
});
function hideAiSuggestion() {
  clearTimeout(aiSuggestionAutoFadeTimer);
  latestAiSuggestion = null;
  // 若队列里还有建议，继续展示下一条；否则回到空状态。
  if (aiSuggestionQueue.length) {
    showNextAiSuggestion();
    return;
  }
  renderAiSuggestion();
}
/** 接受建议：把内容写入正式笔记并上报忽略（去重）。@param {string} text 建议文本。@returns {void} */
async function acceptAiSuggestion(text) {
  const suggestion = latestAiSuggestion;
  const meetingId = breviaClient?.state.meeting?.id;
  if (!suggestion || !text || !meetingId || aiSuggestionAccepting) return false;
  aiSuggestionAccepting = true;
  clearTimeout(aiSuggestionAutoFadeTimer);
  const key = `${meetingId}:${suggestion.id}`;
  document.querySelectorAll('[data-ai-accept]').forEach((button) => {
    button.disabled = true;
  });
  try {
    if (aiSuggestionDraftKey !== key) {
      if (!appendAiSuggestion(suggestion)) {
        hideAiSuggestion();
        return true;
      }
      aiSuggestionDraftKey = key;
    }
    clearTimeout(liveNotesSaveTimer.current);
    await persistNotes(meetingId, currentNotesMarkdown());
    if (latestAiSuggestion?.id === suggestion.id) hideAiSuggestion();
    aiSuggestionDraftKey = null;
    showToast(t('已加入笔记'), undefined, 'success');
    return true;
  } catch (error) {
    showToast(error.message, undefined, 'error');
    return false;
  } finally {
    aiSuggestionAccepting = false;
    document.querySelectorAll('[data-ai-accept]').forEach((button) => {
      button.disabled = false;
    });
  }
}

document.addEventListener('click', (event) => {
  if (event.target.closest('[data-live-accepted]')) {
    openLiveNoteEvidence(liveAcceptedClaims, t('已采纳的 AI 笔记'));
    return;
  }
  if (event.target.closest('[data-live-suggestion-sources]') && latestAiSuggestion) {
    openLiveNoteEvidence([latestAiSuggestion], t('引用'));
    return;
  }
  const accept = event.target.closest('[data-ai-accept]');
  if (accept) {
    const suggestion = latestAiSuggestion;
    if (suggestion) acceptAiSuggestion(suggestion.text);
    return;
  }
  if (event.target.closest('[data-ai-ignore]')) {
    const suggestion = latestAiSuggestion;
    const meetingId = breviaClient?.state.meeting?.id;
    if (suggestion && meetingId && window.brevia?.aiNote)
      window.brevia.aiNote
        .dismiss({ meeting_id: meetingId, text: suggestion.text })
        .catch(() => {});
    hideAiSuggestion();
    return;
  }
  if (event.target.closest('[data-ai-suggestion-badge]')) {
    aiNoteUserTyping = false;
    renderAiSuggestion();
    return;
  }
});
/** 返回当前笔记的 Markdown 文本（富文本或源码模式）。@returns {string} Markdown 笔记。 */
function currentNotesMarkdown() {
  return liveNotesEditor.getMarkdown();
}
/** 笔记存储上限（与后端及 IPC 校验一致，足以容纳几张内联图片）。 */
const MAX_NOTES_CHARS = 5 * 1024 * 1024;
let notesLimitNotified = false;
let notesSavePending = Promise.resolve();
// 同场排队的保存共享最新落盘基线。停录和下一场录音不能改变已排队写入的校验条件。
let liveNotesSession = null;
/** 保留不能由富文本编辑器无损往返的 Markdown。仅已落盘的版本可以更新并发校验基线。 */
function replaceLiveNotes(text, saved = false) {
  clearTimeout(liveNotesSaveTimer.current);
  liveNotesEditor.setMarkdown(text);
  if (currentNotesMarkdown() !== text) {
    liveNotesEditor.setMode('markdown');
    liveNotesEditor.setMarkdown(text);
  }
  if (saved && liveNotesSession) liveNotesSession.base = liveNotesSession.baseline = text;
}
/** 立即把笔记写入后端；超出上限时截断到存储上限并提示一次。@param {string|undefined} meetingId 会议 id。@param {string} notes Markdown 文本。@returns {Promise<void>} */
function persistNotes(meetingId, notes, expectedNotes) {
  if (!meetingId || !window.brevia?.meeting?.update) return Promise.resolve();
  let text = String(notes || '');
  if (text.length > MAX_NOTES_CHARS) {
    text = text.slice(0, MAX_NOTES_CHARS);
    if (!notesLimitNotified) {
      notesLimitNotified = true;
      showToast(t('笔记已达容量上限，超出部分未保存。'));
    }
  }
  const session = liveNotesSession?.id === meetingId ? liveNotesSession : null;
  if (!session && expectedNotes === undefined)
    return Promise.reject(new Error(t('电脑笔记已更新，请重新核对。')));
  const sources = [...(pendingNoteSources.get(meetingId) || [])];
  notesSavePending = notesSavePending
    .catch(() => {})
    .then(async () => {
      if (session && expectedNotes === undefined && text === session.baseline && !sources.length)
        return;
      const saved = await window.brevia.meeting.update({
        meeting_id: meetingId,
        expected_notes: expectedNotes ?? session.base,
        updates: { notes: text, ...(sources.length ? { accepted_suggestion_ids: sources } : {}) },
      });
      if (session) {
        session.base = saved?.notes ?? text;
        session.baseline = text;
        if (meetingActive && session === liveNotesSession && saved?.accepted_claims)
          setLiveAcceptedClaims(saved.accepted_claims);
      }
      const pending = pendingNoteSources.get(meetingId);
      if (pending) {
        for (const id of sources) pending.delete(id);
        if (!pending.size) pendingNoteSources.delete(meetingId);
      }
      return saved;
    });
  return notesSavePending;
}
async function flushLiveNotes(meetingId) {
  if (!meetingId || liveNotesSession?.id !== meetingId) return;
  clearTimeout(liveNotesSaveTimer.current);
  const session = liveNotesSession;
  const base = session.base;
  const draft = currentNotesMarkdown();
  try {
    const saved = await persistNotes(meetingId, draft);
    if (saved) return saved;
    // 最后一笔可能已在队列里，在停录事件的快照生成后才落盘。
    if (session.base !== base) return await window.brevia.meeting.get({ meeting_id: meetingId });
  } catch (error) {
    showToast(error.message, undefined, 'error');
    if ((error.detail || error.message).includes('电脑笔记已更新')) {
      void confirmDesktopNoteConflict(
        meetingId,
        draft,
        () => liveNotesSession?.id === meetingId && currentNotesMarkdown() === draft,
        () => {
          if (currentMeetingDetail?.id === meetingId && !uiData.detail.notesEditing) {
            currentMeetingDetail.notes = uiData.detail.notes = draft;
            if (activeView === 'detail') renderMeetingDetail();
          }
        },
      ).catch((failure) => showToast(failure.message, undefined, 'error'));
    }
  }
}
async function confirmDesktopNoteConflict(meetingId, draft, stillCurrent, saved) {
  const latest = await window.brevia.meeting.get({ meeting_id: meetingId });
  if (!stillCurrent()) return;
  const remote = latest.notes || '';
  openConfirmation(
    t('保留电脑笔记'),
    `${t('电脑笔记已更新，请重新核对。')}

${remote}`,
    async () => {
      if (!stillCurrent()) return;
      await persistNotes(meetingId, draft, remote);
      if (stillCurrent()) saved();
    },
  );
}
/** 防抖保存实时笔记；会议与文本在输入时共同取快照。@param {{current: number|undefined}} timer 防抖计时器。@param {() => string} getNotes 取笔记文本。@param {() => string|undefined} getMeetingId 取会议 id。@returns {void} */
function scheduleNotesSave(timer, getNotes, getMeetingId) {
  const meetingId = getMeetingId();
  if (!meetingId || !window.brevia?.meeting?.update) return;
  clearTimeout(timer.current);
  const notes = getNotes();
  const status = document.getElementById('save-state');
  if (status) status.innerHTML = renderSaveState('dirty');
  timer.current = setTimeout(() => {
    if (getMeetingId() !== meetingId || getNotes() !== notes) return;
    if (status) status.innerHTML = renderSaveState('saving');
    void persistNotes(meetingId, notes)
      .then(() => {
        if (getMeetingId() === meetingId && getNotes() === notes && status)
          status.innerHTML = renderSaveState('saved');
      })
      .catch((error) => {
        if (getMeetingId() === meetingId && getNotes() === notes && status)
          status.innerHTML = renderSaveState('failed');
        showToast(error.message, undefined, 'error');
      });
  }, 800);
}
const liveNotesSaveTimer = { current: undefined };
document.querySelector('.translation-menu').addEventListener('click', async (event) => {
  const options = document.querySelector('#translation-options');
  if (event.target.closest('#translation-toggle')) {
    if (options.hidden)
      promptSettings.mountPicker(options, 'translation', breviaClient?.state.meeting?.id);
    options.hidden = !options.hidden;
    document
      .querySelector('#translation-toggle')
      .setAttribute('aria-expanded', String(!options.hidden));
    return;
  }
  const choice = event.target.closest('[data-live-translation]');
  if (!choice) return;
  const targetLanguage = choice.dataset.liveTranslation || null;
  const changed = targetLanguage !== liveConfig.target_language;
  options.hidden = true;
  document.querySelector('#translation-toggle').setAttribute('aria-expanded', 'false');
  if ((await reconfigureLive({ target_language: targetLanguage })) && changed) {
    document.querySelectorAll('#transcript-scroll .translation').forEach((line) => {
      line.remove();
    });
  }
});
document.querySelector('.live-model-menu').addEventListener('click', async (event) => {
  const options = document.querySelector('#live-model-options');
  const toggle = document.querySelector('#live-model-toggle');
  if (event.target.closest('#live-model-toggle')) {
    options.hidden = !options.hidden;
    fitFlowSelectOptions(options, toggle, 320, 360);
    toggle.setAttribute('aria-expanded', String(!options.hidden));
    return;
  }
  const choice = event.target.closest('[data-live-model]');
  if (!choice) return;
  const modelId = choice.dataset.liveModel;
  options.hidden = true;
  toggle.setAttribute('aria-expanded', 'false');
  if (modelId === liveConfig.refined_model_id) return;
  // 未安装的模型会带回 model_required：交给既有的下载队列，下完再由用户重新切换。
  const ok = await reconfigureLive({ refined_model_id: modelId });
  if (!ok) return;
  renderLiveModelControl();
});
document.querySelector('#live-info-toggle').addEventListener('click', (event) => {
  const panel = document.querySelector('#live-info-panel');
  panel.hidden = !panel.hidden;
  event.currentTarget.setAttribute('aria-expanded', String(!panel.hidden));
  if (panel.hidden) return;
  const meeting = breviaClient?.state.meeting;
  const language =
    BreviaI18n.languageOptions(locale, t, true).find(
      ([value]) => value === (liveConfig.language || 'auto'),
    )?.[1] || liveConfig.language;
  panel.innerHTML = `<strong>${escapeHtml(document.querySelector('#live-name').textContent)}</strong><dl><dt>${escapeHtml(t('工作区'))}</dt><dd>${escapeHtml(getWorkspaceName(meeting?.workspace_id || ''))}</dd><dt>${escapeHtml(t('会议语言'))}</dt><dd>${escapeHtml(language)}</dd></dl>`;
});

document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  document.querySelector('#live-info-panel').hidden = true;
  document.querySelector('#live-info-toggle').setAttribute('aria-expanded', 'false');
  for (const [options, toggle] of [
    ['#translation-options', '#translation-toggle'],
    ['#live-model-options', '#live-model-toggle'],
  ]) {
    document.querySelector(options).hidden = true;
    document.querySelector(toggle).setAttribute('aria-expanded', 'false');
  }
});
document.addEventListener('click', (event) => {
  if (!event.target.closest('.live-info')) {
    document.querySelector('#live-info-panel').hidden = true;
    document.querySelector('#live-info-toggle').setAttribute('aria-expanded', 'false');
  }
  if (!event.target.closest('.translation-menu')) {
    document.querySelector('#translation-options').hidden = true;
    document.querySelector('#translation-toggle').setAttribute('aria-expanded', 'false');
  }
  // 实时识别模型下拉同样需要点外部收起，否则它会一直悬在页面上且 aria-expanded 停在 true。
  if (!event.target.closest('.live-model-menu')) {
    document.querySelector('#live-model-options').hidden = true;
    document.querySelector('#live-model-toggle').setAttribute('aria-expanded', 'false');
  }
});
document.querySelector('#floating-caption-toggle').addEventListener('click', async () => {
  floatingCaptionMode = nextFloatingCaptionMode('live');
  floatingCaptionLocale = locale;
  renderFloatingCaptionToggle();
  renderPlaybackFloatingCaptionToggle();

  if (floatingCaptionMode === 'live') {
    try {
      await window.brevia?.floatingCaption?.show();
      // Wait a bit for the window to be fully ready
      await new Promise((resolve) => setTimeout(resolve, 200));
      if (floatingCaptionMode !== 'live') return;
      const currentSegment = liveSegments.get(latestLiveSegmentId);
      window.brevia.floatingCaption.update({
        segmentId: latestLiveSegmentId,
        text: currentSegment?.querySelector('.segment-copy > p')?.textContent || '',
        isRefined: true,
        updateFinalized: true,
        clearCurrentIfMatch: true,
        locale: floatingCaptionLocale,
      });
      const translation = currentSegment?.querySelector('.translation')?.textContent;
      if (translationAllowed && translation) {
        window.brevia.floatingCaption.update({
          segmentId: latestLiveSegmentId,
          translation,
        });
      }
    } catch (error) {
      if (floatingCaptionMode !== 'live') return;
      showToast(error.message, undefined, 'error');
      floatingCaptionMode = null;
      renderFloatingCaptionToggle();
      renderPlaybackFloatingCaptionToggle();
    }
  } else {
    await window.brevia?.floatingCaption?.close();
  }
});
meetingSearch.addEventListener('input', () => {
  scheduleMeetingSearch();
});
meetingSearchClear.addEventListener('click', () => {
  meetingSearch.value = '';
  meetingSearchClear.hidden = true;
  meetingSearch.focus();
  updateSearchPopup();
});
meetingSearch.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    closeSearchPopup();
    meetingSearch.blur();
  }
});
document.addEventListener('pointerdown', (event) => {
  if (!event.target.closest('.library-search,.home-results')) closeSearchPopup();
});
meetingSearch.addEventListener('focus', () => {
  if (meetingSearch.value.trim()) updateSearchPopup();
});
searchResultsPanel.addEventListener('click', async (event) => {
  const result = event.target.closest('[data-search-result]');
  if (!result) return;
  const meetingId = result.dataset.searchResult;
  closeSearchPopup();
  meetingSearch.value = '';
  meetingSearchClear.hidden = true;
  if (activeLibraryNav === 'recently-deleted') {
    const restore = document.querySelector(`[data-restore-recent="${CSS.escape(meetingId)}"]`);
    if (!restore) return showToast(t('会议不存在'), undefined, 'error');
    if (activeView !== 'home') await showView('home');
    restore.scrollIntoView({ block: 'nearest' });
    restore.focus({ preventScroll: true });
    return;
  }
  if (!meetingId || !window.brevia) {
    showView('detail');
    return;
  }
  try {
    await openMeetingRow(result, meetingId);
  } catch (error) {
    showToast(error.message, undefined, 'error');
  }
});
searchResultsPanel.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  event.preventDefault();
  event.stopPropagation();
  meetingSearch.focus({ preventScroll: true });
  closeSearchPopup();
});
window.addEventListener('resize', positionSearchPopup);
/** 对搜索结果文本进行安全高亮。@param {string} text 原文。@param {string} query 关键词。@returns {string} 带 <mark> 高亮的 HTML。 */
function highlightSearchMatch(text, query) {
  const source = String(text || '');
  const needle = query.trim();
  if (!needle) return escapeHtml(source);
  const lower = source.toLowerCase();
  const q = needle.toLowerCase();
  let out = '';
  let i = 0;
  while (i < source.length) {
    const hit = lower.indexOf(q, i);
    if (hit === -1) {
      out += escapeHtml(source.slice(i));
      break;
    }
    if (hit > i) out += escapeHtml(source.slice(i, hit));
    out += `<mark>${escapeHtml(source.slice(hit, hit + q.length))}</mark>`;
    i = hit + q.length;
  }
  return out;
}
// 会议库展开同一批搜索结果。会中和文档阅读时仍使用浮层，保留正在编辑的内容。
function showHomeResults(meetings, query) {
  const titles = [],
    excerpts = [];
  for (const meeting of meetings) {
    const id = escapeHtml(meeting.id);
    const title = highlightSearchMatch(meeting.title, query);
    if (!meeting.snippets?.length || meeting.title.toLowerCase().includes(query.toLowerCase()))
      titles.push(
        `<button type="button" class="home-hit" data-home-hit="${id}">${interfaceIcon('document')}<span>${title}</span><small>${meetingDateLabel(meeting.created_at)}</small></button>`,
      );
    for (const snippet of meeting.snippets || []) {
      const start = Number(snippet.start_ms);
      const text = highlightSearchMatch(snippet.text, snippet.matched_term || query);
      excerpts.push(
        `<button type="button" class="home-hit" data-home-hit="${id}" data-home-start="${start}">${interfaceIcon('waveform')}<span>${text}<small>${title}</small></span><time>${formatMeetingTime(start)}</time></button>`,
      );
    }
  }
  const filters = [
    ['all', t('全部'), titles.length + excerpts.length],
    ['titles', t('会议'), titles.length],
    ['transcript', t('转写'), excerpts.length],
  ];
  const group = (name, label, items) =>
    items.length
      ? `<section data-result-group="${name}"><h2>${escapeHtml(label)}</h2>${items.join('')}</section>`
      : '';
  homeResults.innerHTML = `<h1>${escapeHtml(t('搜索结果'))} · ${escapeHtml(query)}</h1>${
    meetings.length
      ? `<div class="home-filters">${filters.map(([name, label, count]) => `<button type="button" data-result-filter="${name}" aria-pressed="${name === 'all'}"${count ? '' : ' disabled'}>${escapeHtml(label)} ${count}</button>`).join('')}</div>
    ${group('titles', t('会议'), titles)}${group('transcript', t('逐字稿'), excerpts)}`
      : `<p class="home-empty">${escapeHtml(t('未找到匹配的会议'))}</p>`
  }`;
  homeResults.hidden = false;
  homeResults.closest('.view').scrollTop = 0;
  BreviaMotion.enter(homeResults, 'tab');
}
homeResults.addEventListener('click', async (event) => {
  const filter = event.target.closest('[data-result-filter]');
  if (filter) {
    const value = filter.dataset.resultFilter;
    homeResults
      .querySelectorAll('[data-result-filter]')
      .forEach((item) => item.setAttribute('aria-pressed', String(item === filter)));
    homeResults.querySelectorAll('[data-result-group]').forEach((group) => {
      group.hidden = value !== 'all' && group.dataset.resultGroup !== value;
      if (!group.hidden) BreviaMotion.enter(group, 'tab');
    });
    return;
  }
  const result = event.target.closest('[data-home-hit]');
  if (!result) return;
  const start = Number(result.dataset.homeStart);
  const id = result.dataset.homeHit;
  closeSearchPopup();
  meetingSearch.value = '';
  meetingSearchClear.hidden = true;
  await openMeetingRow(result, id, Number.isFinite(start) ? 'transcript' : undefined);
  if (!Number.isFinite(start) || activeView !== 'detail' || currentMeetingDetail?.id !== id) return;
  const detail = uiData.detail;
  if (detail.transcriptSearch || detail.transcriptSpeaker || isHistoricalTranscript(detail)) {
    detail.transcriptSearch = '';
    detail.transcriptSpeaker = '';
    detail.transcriptVersion = detail.hasRefined ? 'refined' : 'original';
    renderMeetingDetail();
  }
  const match = uiData.detail.transcript.find(
    (item) => Math.round(item.startSeconds * 1000) === start,
  );
  if (!match) return;
  const row = finalTranscript.querySelector(`[data-segment-id="${CSS.escape(match.segmentId)}"]`);
  revealTranscriptRow(row)?.scrollIntoView({ block: 'center', behavior: 'instant' });
  if (row) BreviaMotion.enter(row, 'attention');
});
homeResults.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  meetingSearch.focus({ preventScroll: true });
  closeSearchPopup();
});
/** 搜索输入变化后（带防抖）刷新结果浮窗。@returns {void} */
function scheduleMeetingSearch() {
  searchRequestId++;
  const query = meetingSearch.value;
  meetingSearchClear.hidden = !query.trim();
  window.clearTimeout(searchDebounceTimer);
  searchDebounceTimer = window.setTimeout(updateSearchPopup, 160);
}
/** 渲染搜索结果浮窗。@returns {Promise<void>} */
async function updateSearchPopup() {
  const query = meetingSearch.value.trim();
  if (!query) {
    closeSearchPopup();
    return;
  }
  const requestId = ++searchRequestId;
  const deleted = activeLibraryNav === 'recently-deleted';
  let meetings;
  try {
    meetings = !window.brevia
      ? []
      : deleted
        ? await window.brevia.meeting.list({ include_deleted: true, query })
        : await window.brevia.meeting.search({ query });
  } catch (error) {
    if (requestId !== searchRequestId) return;
    closeSearchPopup();
    showToast(error.message, undefined, 'error');
    return;
  }
  if (requestId !== searchRequestId) return;
  if (activeView === 'home' && activeLibraryNav === 'all-meetings') {
    showHomeResults(meetings, query);
    return;
  }
  if (!meetings.length) {
    searchResultsPanel.innerHTML = `<div class="search-results-empty">${escapeHtml(t('未找到匹配的会议'))}</div>`;
  } else {
    searchResultsPanel.innerHTML = `<div class="search-results-head">${escapeHtml(query)}<small>${t('{count} 条结果').replace('{count}', String(meetings.length))}</small></div>${meetings
      .map((meeting) => {
        const created = meeting.created_at
          ? new Date(meeting.created_at).toLocaleDateString(BreviaI18n.localeTag(locale), {
              month: 'short',
              day: 'numeric',
            })
          : '';
        const duration = meeting.duration_ms
          ? `${Math.round(meeting.duration_ms / 60000)} ${t('分钟')}`
          : '';
        const snippet =
          meeting.snippets && meeting.snippets.length
            ? `<p class="search-snippet"><b>${highlightSearchMatch(meeting.snippets[0].speaker_name || t('说话人'), query)}</b><span>${highlightSearchMatch(meeting.snippets[0].text, meeting.snippets[0].matched_term || query)}</span></p>`
            : deleted
              ? ''
              : `<p class="search-snippet search-snippet-title"><span>${escapeHtml(t('标题匹配'))}</span></p>`;
        return `<button type="button" class="search-result" role="option" data-search-result="${escapeHtml(meeting.id)}"><strong>${highlightSearchMatch(meeting.title, query)}</strong><small>${escapeHtml([created, duration].filter(Boolean).join(' · '))}</small>${snippet}</button>`;
      })
      .join('')}`;
  }
  searchResultsPanel.hidden = false;
  if (!searchResultsPanel.matches(':popover-open')) searchResultsPanel.showPopover();
  positionSearchPopup();
}
function positionSearchPopup() {
  if (searchResultsPanel.hidden) return;
  positionFloating(searchResultsPanel, meetingSearch.closest('.search'), [
    'bottom-start',
    'top-start',
  ]);
}
function closeSearchPopup() {
  if (!homeResults.hidden) {
    homeResults.hidden = true;
    homeResults.replaceChildren();
  }
  searchRequestId++;
  window.clearTimeout(searchDebounceTimer);
  if (searchResultsPanel.matches(':popover-open')) searchResultsPanel.hidePopover();
  if (!searchResultsPanel.hidden) searchResultsPanel.hidden = true;
  if (searchResultsPanel.firstChild) searchResultsPanel.replaceChildren();
}
const meetingSelectionSurface = document.querySelector('.library-panel');
let dragSelection;
let suppressMeetingClick = false;
const toggleMeetingSelection = (row, range = false) => {
  if (batchOperationBusy) return;
  meetingSelectionMode = true;
  const key = row.dataset.selectionKey;
  if (range && selectionAnchor) {
    const visible = [
      ...meetingList.querySelectorAll('.meeting-row:not([hidden], [inert] .meeting-row)'),
    ];
    const start = visible.findIndex((item) => item.dataset.selectionKey === selectionAnchor);
    const end = visible.indexOf(row);
    if (start >= 0 && end >= 0) {
      for (const item of visible.slice(Math.min(start, end), Math.max(start, end) + 1))
        selectedMeetingKeys.add(item.dataset.selectionKey);
      syncMeetingSelection();
      return;
    }
  }
  selectionAnchor = key;
  if (selectedMeetingKeys.has(key)) selectedMeetingKeys.delete(key);
  else selectedMeetingKeys.add(key);
  syncMeetingSelection();
};
const selectVisibleMeetings = () => {
  const rows = [
    ...meetingList.querySelectorAll('.meeting-row:not([hidden], [inert] .meeting-row)'),
  ];
  const allSelected =
    rows.length > 0 && rows.every((row) => selectedMeetingKeys.has(row.dataset.selectionKey));
  meetingSelectionMode = true;
  if (allSelected) {
    selectedMeetingKeys.clear();
    syncMeetingSelection();
  } else {
    rows.forEach((row) => selectedMeetingKeys.add(row.dataset.selectionKey));
    syncMeetingSelection();
  }
};
batchToolbar.querySelector('#batch-select-all').addEventListener('change', selectVisibleMeetings);
document.querySelector('#meeting-selection-toggle').addEventListener('click', () => {
  if (meetingSelectionMode) clearMeetingSelection();
  else {
    meetingSelectionMode = true;
    closeMeetingMenus();
    syncMeetingSelection();
  }
});
meetingSelectionSurface.addEventListener('pointerdown', (event) => {
  if (
    event.button !== 0 ||
    !meetingList.contains(event.target) ||
    event.clientY < libraryToolbar.getBoundingClientRect().top ||
    event.target.closest(
      'button, input, textarea, select, a, [contenteditable="true"], .meeting-row, .meeting-actions, .batch-toolbar',
    )
  )
    return;
  dragSelection = {
    pointerId: event.pointerId,
    x: event.clientX,
    y: event.clientY,
    additive: event.shiftKey,
    initial: new Set(selectedMeetingKeys),
    moved: false,
    marquee: document.createElement('div'),
  };
  dragSelection.marquee.className = 'selection-marquee';
});
meetingSelectionSurface.addEventListener('dragstart', (event) => {
  if (!event.target.closest('.meeting-row[draggable]')) event.preventDefault();
});
meetingList.addEventListener('dragstart', (event) => {
  const row = event.target.closest('.meeting-row[draggable]');
  if (!row || event.target.closest('.meeting-actions')) return event.preventDefault();
  draggedMeetingId = row.dataset.meetingId;
  event.dataTransfer.effectAllowed = 'move';
  event.dataTransfer.setData('text/plain', draggedMeetingId);
});
meetingSelectionSurface.addEventListener('pointermove', (event) => {
  if (!dragSelection || event.pointerId !== dragSelection.pointerId) return;
  if (
    !dragSelection.moved &&
    Math.hypot(event.clientX - dragSelection.x, event.clientY - dragSelection.y) < 4
  )
    return;
  event.preventDefault();
  if (!dragSelection.moved) {
    dragSelection.moved = true;
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    window.getSelection()?.removeAllRanges();
    meetingSelectionSurface.setPointerCapture(event.pointerId);
    meetingList.classList.add('is-selecting');
    document.body.append(dragSelection.marquee);
  }
  const left = Math.min(dragSelection.x, event.clientX);
  const top = Math.min(dragSelection.y, event.clientY);
  const right = Math.max(dragSelection.x, event.clientX);
  const bottom = Math.max(dragSelection.y, event.clientY);
  dragSelection.marquee.style.cssText = `left:${left}px;top:${top}px;width:${right - left}px;height:${bottom - top}px`;
  const next = dragSelection.additive ? new Set(dragSelection.initial) : new Set();
  meetingList
    .querySelectorAll('.meeting-row:not([hidden], [inert] .meeting-row)')
    .forEach((row) => {
      const rect = row.getBoundingClientRect();
      if (rectanglesIntersect(rect, { left, right, top, bottom }))
        next.add(row.dataset.selectionKey);
    });
  selectedMeetingKeys.clear();
  next.forEach((key) => selectedMeetingKeys.add(key));
  syncMeetingSelection(false);
});
const finishDragSelection = (event) => {
  if (!dragSelection || event.pointerId !== dragSelection.pointerId) return;
  // ponytail: marquee covers visible rows; add edge auto-scroll only if long-list drag selection needs it.
  if (dragSelection.moved) {
    suppressMeetingClick = true;
    window.setTimeout(() => {
      suppressMeetingClick = false;
    }, 0);
  }
  dragSelection.marquee.remove();
  meetingList.classList.remove('is-selecting');
  if (meetingSelectionSurface.hasPointerCapture(event.pointerId))
    meetingSelectionSurface.releasePointerCapture(event.pointerId);
  dragSelection = undefined;
  syncMeetingSelection();
};
meetingSelectionSurface.addEventListener('pointerup', finishDragSelection);
meetingSelectionSurface.addEventListener('pointercancel', finishDragSelection);
meetingSelectionSurface.addEventListener(
  'click',
  (event) => {
    if (!suppressMeetingClick) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  },
  true,
);
meetingList.addEventListener('keydown', (event) => {
  if (event.target.closest('input, textarea, [data-rename-meeting]')) return;
  const workspace = event.target.closest('[data-sidebar-workspace-toggle]');
  if (workspace && ['ArrowLeft', 'ArrowRight'].includes(event.key)) {
    event.preventDefault();
    toggleSidebarWorkspace(workspace.dataset.workspaceId || '', event.key === 'ArrowRight');
    return;
  }
  const row = event.target.closest('.meeting-row');
  if (row && event.key === ' ' && !event.target.closest('button')) {
    event.preventDefault();
    toggleMeetingSelection(row, event.shiftKey);
  }
});
function batchFormatButtons(content) {
  const formats =
    content === 'transcript'
      ? ['md', 'txt', 'json', 'srt', 'docx', 'pdf']
      : content === 'audio'
        ? ['wav']
        : exportContentFormats[content];
  return formats
    .map(
      (format) =>
        `<button type="button" data-batch-export-format="${format}"><b>${exportFormatDisplay[format]}</b><strong>.${format}</strong></button>`,
    )
    .join('');
}
let batchExportSnapshot = [];
let batchOperationBusy = false;
function openBatchExport() {
  batchExportSnapshot = selectedMeetings().map((meeting) => ({ ...meeting }));
  activeModal = 'batch-export';
  configureSettingsPage(activeModal);
  settingsModal.querySelector('.modal-title h2').textContent = t('选择导出格式');
  settingsModal.querySelector('.modal-title p').textContent = BreviaI18n.selectionOverview(
    locale,
    selectedMeetings().length,
  );
  replaceModalBody(
    'batch-export',
    `<div class="batch-export-chooser"><b>${escapeHtml((exportHubCopy[locale] || exportHubCopy.en).what)}</b>
    ${desktopSelect(
      'batch-export-content',
      'transcript',
      ['transcript', 'mynotes', 'notes', 'analysis', 'audio'].map((type) => [
        type,
        exportContentLabel[type](),
      ]),
    )}</div>
    <div class="export-options">${batchFormatButtons('transcript')}</div>`,
  );
  showSettingsModal();
}
function showBatchResults(meetings, results, action, retry) {
  activeModal = 'batch-results';
  configureSettingsPage(activeModal);
  settingsModal.querySelector('.modal-title h2').textContent = t(
    action === 'export' ? '导出结果' : '处理结果',
  );
  settingsModal.querySelector('.modal-title p').textContent = '';
  const failures = meetings.filter(
    (meeting) => results.find((result) => result.meeting_id === meeting.id)?.error,
  );
  const success = results.filter((result) => result.path || result.completed).length;
  replaceModalBody(
    'batch-results',
    `<div class="batch-results">${meetings
      .map((meeting) => {
        const result = results.find((result) => result.meeting_id === meeting.id);
        return `<article>${interfaceIcon('document')}<strong>${escapeHtml(meeting.title)}</strong><div class="${result?.error ? 'batch-result-error' : ''}">${interfaceIcon(result?.error ? 'warning' : result?.path || result?.completed ? 'check' : 'info')}<span>${escapeHtml(t(result?.error ? '操作失败' : result?.path || result?.completed ? (action === 'export' ? '已导出' : '已完成') : '结果待确认'))}</span>${result?.error ? `<small>${escapeHtml(userFacingError(result.error))}</small>` : ''}</div></article>`;
      })
      .join(
        '',
      )}<footer><span>${escapeHtml(t('已完成'))} ${success} / ${meetings.length}</span>${failures.length && retry ? `<button class="secondary" data-retry-batch>${escapeHtml(t('重试失败项'))}</button>` : ''}<button class="secondary" data-close-modal>${escapeHtml(t('关闭'))}</button></footer></div>`,
  );
  const retryButton = settingsModal.querySelector('[data-retry-batch]');
  retryButton?.addEventListener('click', async () => {
    if (retryButton.disabled) return;
    retryButton.disabled = true;
    try {
      await retry(failures);
    } finally {
      retryButton.disabled = false;
    }
  });
  showSettingsModal();
}
async function exportSelectedMeetings(
  format,
  content,
  meetings = batchExportSnapshot,
  previousResults = [],
) {
  if (!meetings.length || !format || batchOperationBusy) return;
  batchOperationBusy = true;
  try {
    const result = window.brevia
      ? await window.brevia.meeting.exportMany({
          meeting_ids: meetings.map(({ id }) => id).filter(Boolean),
          format,
          content,
          filename_prefix: `[${content === 'transcript' ? t('字幕') : exportContentLabel[content]()}]`,
        })
      : null;
    if (!result) return;
    const received =
      result.results ||
      (result.paths?.length === meetings.length
        ? meetings.map((meeting, index) => ({ meeting_id: meeting.id, path: result.paths[index] }))
        : []);
    const ids = new Set(meetings.map((meeting) => meeting.id));
    const combined = [...previousResults.filter((item) => !ids.has(item.meeting_id)), ...received];
    const allMeetings = batchExportSnapshot;
    showBatchResults(allMeetings, combined, 'export', (failures) =>
      exportSelectedMeetings(format, content, failures, combined),
    );
  } catch (error) {
    showBatchResults(batchExportSnapshot, previousResults, 'export', null);
    settingsModal.querySelector('.modal-title p').textContent =
      `${t('结果待确认')} · ${userFacingError(error.message)}`;
  } finally {
    batchOperationBusy = false;
  }
}
async function moveSelectedMeetings(workspaceId) {
  const meetings = selectedMeetings().filter((meeting) => meeting.id && !meeting.deleted);
  if (!meetings.length || batchOperationBusy || activeLibraryNav === 'recently-deleted') return;
  if (workspaceId && !workspaces.some((item) => item.id === workspaceId)) {
    showToast(t('工作区已不存在，请重新选择'), undefined, 'error');
    return;
  }
  batchOperationBusy = true;
  batchToolbar.inert = true;
  const failed = new Set();
  let message;
  try {
    for (const meeting of meetings) {
      if ((meeting.workspaceId || '') === workspaceId) continue;
      try {
        await persistMeetingWorkspace(meeting.id, workspaceId);
      } catch (error) {
        failed.add(meeting.id);
        message ??= error.message;
      }
    }
    if (activeLibraryNav === 'all-meetings' && meetingSelectionMode) {
      for (const meeting of meetings)
        if (!failed.has(meeting.id)) selectedMeetingKeys.delete(meeting.id);
      if (!selectedMeetingKeys.size) clearMeetingSelection();
    }
    renderWorkspaceNav();
    renderMeetingList();
    if (failed.size) showToast(message || t('操作失败'), undefined, 'error');
    else showToast(t('已移至') + ' ' + getWorkspaceName(workspaceId), undefined, 'success');
  } finally {
    batchOperationBusy = false;
    batchToolbar.inert = false;
  }
}
batchToolbar.addEventListener('click', async (event) => {
  if (batchOperationBusy) return;
  const moveButton = event.target.closest('[data-batch-move]');
  if (moveButton) {
    toggleWorkspacePicker(moveButton);
    return;
  }
  if (event.target.closest('[data-batch-clear]')) {
    clearMeetingSelection();
    return;
  }
  const meetings = selectedMeetings().map((meeting) => ({ ...meeting }));
  if (!meetings.length) return;
  if (event.target.closest('[data-batch-restore]')) {
    try {
      if (await runBatchMutation('restore', meetings)) showToast(t('恢复'), undefined, 'success');
    } catch (error) {
      await refreshBackendMeetings();
      showToast(error.message, undefined, 'error');
    }
    return;
  }
  if (event.target.closest('[data-batch-export]')) {
    openBatchExport();
    return;
  }
  const permanently = activeLibraryNav === 'recently-deleted';
  if (event.target.closest('[data-batch-delete]')) {
    try {
      if (await runBatchMutation(permanently ? 'purge' : 'delete', meetings))
        showToast(t('已删除'), undefined, 'deleted');
    } catch (error) {
      await refreshBackendMeetings();
      showToast(error.message, undefined, 'error');
    }
  }
});
/** 示例录音直接永久删除，混合选择须分别说明两种结果。 */
function meetingDeletionConsequence(meetings, permanently = false) {
  if (permanently) return t('此操作不可恢复。');
  const outcomes = [];
  if (meetings.some((meeting) => !meeting.isExample))
    outcomes.push(t('会议将移至最近删除，可在那里恢复。'));
  if (meetings.some((meeting) => meeting.isExample))
    outcomes.push(t('示例会议及录音将永久删除，无法恢复。'));
  return outcomes.join(' ');
}
const positionMeetingMenu = (menu, toggle, opensLeft = false) => {
  const anchor = toggle.getBoundingClientRect();
  const sidebar = toggle.closest('.library-panel');
  const reference = {
    left: anchor.left - 8,
    right: (sidebar?.getBoundingClientRect().right || anchor.right) + 8,
    top: anchor.top - 5,
    bottom: anchor.bottom + 5,
  };
  menu.style.maxHeight = `${Math.max(0, window.innerHeight - 16)}px`;
  positionFloating(
    menu,
    reference,
    opensLeft
      ? ['left-start', 'left-end', 'right-start', 'right-end']
      : ['right-start', 'right-end', 'left-start', 'left-end'],
  );
  menu.classList.toggle('opens-up', Number.parseFloat(menu.style.top) < anchor.top - 5);
};
const positionOpenMeetingMenus = () => {
  document
    .querySelectorAll(
      '.meeting-actions > .meeting-menu:not([hidden]), .refine-menu:popover-open, .detail-translation-menu:not([hidden])',
    )
    .forEach((menu) => {
      const toggle =
        menu.closest('.meeting-actions')?.querySelector('[data-meeting-menu],[data-home-menu]') ||
        menu.previousElementSibling;
      if (!toggle) return;
      if (menu.classList.contains('meeting-menu'))
        positionMeetingMenu(menu, toggle, toggle.hasAttribute('data-home-menu'));
      else positionFloating(menu, toggle, ['bottom-end', 'top-end']);
    });
  document
    .querySelectorAll('.meeting-workspace-menu')
    .forEach((menu) => positionWorkspaceAssignMenu(menu));
};
const openMeetingMenu = (
  menu,
  toggle,
  opensLeft = false,
  index = Number(toggle.dataset.meetingMenu),
) => {
  BreviaMotion.cancel(menu);
  // 位移中的列表会成为 fixed 菜单的定位容器。用户提前打开菜单时先让锚点落定。
  if (opensLeft) BreviaMotion.cancel(document.querySelector('#home-view'));
  else
    for (const motion of meetingList.getAnimations()) {
      if (motion.transitionProperty === 'translate') motion.finish();
    }
  menu.innerHTML = renderMeetingMenu(localizeMeeting(uiData.meetings[index]), index);
  const erase = menu.querySelector('[data-hold]');
  if (erase) {
    erase.dataset.hold = meetingDeletionConsequence(
      [uiData.meetings[index]],
      erase.dataset.meetingAction === 'purge',
    );
    erase.dataset.holdKey = uiData.meetings[index].id;
  }
  menu.inert = false;
  menu.hidden = false;
  positionMeetingMenu(menu, toggle, opensLeft);
  focusForKeyboard(menu.querySelector('button:not(:disabled)'));
};
const closeMeetingMenus = (immediate = false) => {
  document.querySelectorAll('.meeting-workspace-menu').forEach((menu) => menu.remove());
  document.querySelectorAll('.meeting-actions > .meeting-menu:not([hidden])').forEach((menu) => {
    menu.inert = true;
    const hide = () => {
      menu.hidden = true;
      menu.inert = false;
      menu.replaceChildren();
    };
    // 保护弹窗接手时立即退掉下层菜单，避免焦点和旧层在遮罩后滞留。
    if (immediate) {
      BreviaMotion.cancel(menu);
      hide();
    } else BreviaMotion.leave(menu, hide);
  });
  document
    .querySelectorAll(
      '[data-meeting-menu][aria-expanded="true"], [data-home-menu][aria-expanded="true"]',
    )
    .forEach((toggle) => toggle.setAttribute('aria-expanded', 'false'));
};
meetingList.addEventListener('scroll', positionOpenMeetingMenus);
document.querySelector('#home-view').addEventListener('scroll', positionOpenMeetingMenus);
window.addEventListener('resize', positionOpenMeetingMenus);
/** 为行操作和批量操作运行一次会议变更。*/
async function mutateMeetings(action, meetings) {
  const completed = new Set(),
    results = [];
  const ids = new Set(meetings.map((meeting) => meeting.id).filter(Boolean));
  const submit = async () => {
    for (const meeting_id of ids) {
      try {
        if (window.brevia) await window.brevia.meeting[action]({ meeting_id });
        completed.add(meeting_id);
        results.push({ meeting_id, completed: true });
      } catch (error) {
        results.push({ meeting_id, error: String(error.message || error) });
      }
    }
  };
  // 切到目标列表后能看到已处理的单项，整批完成前不能反向恢复或删除。
  await meetingTabs.removeData(ids, submit);
  const source = action === 'delete' ? 'all-meetings' : 'recently-deleted';
  const failed = results.filter((result) => result.error);
  if (activeLibraryNav === source) {
    clearMeetingSelection();
    if (failed.length) {
      meetingSelectionMode = true;
      failed.forEach((result) => selectedMeetingKeys.add(result.meeting_id));
    }
  }
  if (completed.size) {
    if (action !== 'restore') meetingTabs.forgetMeetings(completed);
    scheduleLibraryMetrics();
    await reconcileMeetingList(completed, source);
  } else {
    renderMeetingList();
  }
  if (failed.length) {
    const error = new Error(failed.map((result) => result.error).join('; '));
    error.results = results;
    throw error;
  }
  return results;
}
async function runBatchMutation(action, meetings, previousResults = [], allMeetings = meetings) {
  if (batchOperationBusy) return false;
  batchOperationBusy = true;
  batchToolbar.querySelectorAll('button').forEach((button) => {
    button.disabled = true;
  });
  try {
    const results = await mutateMeetings(action, meetings);
    if (previousResults.length) {
      const combined = [
        ...previousResults.filter(
          (result) => !meetings.some((meeting) => meeting.id === result.meeting_id),
        ),
        ...results,
      ];
      showBatchResults(allMeetings, combined, action, null);
    }
    return true;
  } catch (error) {
    if (!error.results) {
      showToast(error.message, undefined, 'error');
      return false;
    }
    const combined = [
      ...previousResults.filter(
        (result) => !meetings.some((meeting) => meeting.id === result.meeting_id),
      ),
      ...(error.results || []),
    ];
    showBatchResults(allMeetings, combined, action, (failures) =>
      runBatchMutation(action, failures, combined, allMeetings),
    );
    return false;
  } finally {
    batchOperationBusy = false;
    syncMeetingSelection();
  }
}

async function openMeetingRow(
  row,
  meetingId = row.dataset.meetingId,
  documentTab,
  playOnHome = false,
) {
  if (meetingActive && meetingId && meetingId === breviaClient?.state.meeting?.id)
    return returnToLiveMeeting();
  if (
    (documentTab || currentMeetingDetail?.id !== meetingId) &&
    !canLeaveDetail({ settleTranscript: true })
  )
    return;
  const request = ++meetingOpenRequest;
  const navigationRevision = pageTransitionRevision;
  if (currentMeetingDetail?.id !== meetingId) {
    if (!(await settleCorrectionDraft())) return;
    if (request !== meetingOpenRequest || navigationRevision !== pageTransitionRevision) return;
    if (settingsModal.matches(':popover-open')) closeModal();
  }
  if (!window.brevia) {
    showView('detail');
    return;
  }
  const originDraft = meetingTabs.draftKey;
  row.style.opacity = '0.6';

  try {
    const meeting = await window.brevia.meeting.get({ meeting_id: meetingId });

    row.style.opacity = '';
    if (
      request !== meetingOpenRequest ||
      navigationRevision !== pageTransitionRevision ||
      originDraft !== meetingTabs.draftKey ||
      meetingTabs.isRemoving(meeting.id) ||
      ((currentMeetingDetail?.id !== meeting.id || documentTab) && !canLeaveDetail())
    )
      return;
    meetingTabs.remember();
    breviaClient.state.selectedMeetingId = meeting.id;
    const ready = applyBackendDetail(meeting);
    if (playOnHome) {
      await ready;
      if (
        request !== meetingOpenRequest ||
        navigationRevision !== pageTransitionRevision ||
        activeView !== 'home' ||
        homePlayer.hidden ||
        homePlayer.dataset.meeting !== meetingId ||
        currentMeetingDetail?.id !== meetingId
      )
        return;
      if (!playerAudio.src) return showToast(t('这场会议没有可播放的录音'));
      await playerAudio.play();
      return;
    }
    await showView('detail');
    if (
      activeView !== 'detail' ||
      currentMeetingDetail?.id !== meetingId ||
      request !== meetingOpenRequest
    )
      return;
    meetingTabs.sync();
    meetingTabs.restore(meeting.id, documentTab, ready);
    syncCurrentMeetingNavigation();
  } catch (error) {
    row.style.opacity = '';
    if (request === meetingOpenRequest && navigationRevision === pageTransitionRevision)
      showToast(error.message, undefined, 'error');
  }
}
function finishMeetingRename(restoreFocus) {
  const key = meetingRenameDraft.key;
  meetingRenameDraft = null;
  editingMeetingIndex = null;
  renderMeetingList();
  if (restoreFocus)
    meetingList
      .querySelector(`[data-selection-key="${CSS.escape(key)}"]`)
      ?.focus({ preventScroll: true });
}
meetingList.addEventListener('click', async (event) => {
  if (suppressMeetingClick) {
    event.preventDefault();
    event.stopImmediatePropagation();
    return;
  }
  if (event.target.closest('[data-rename-meeting]')) {
    event.stopPropagation();
    if (event.target.closest('[data-cancel-meeting-rename]') && !meetingRenameDraft?.saving) {
      finishMeetingRename(true);
    }
    return;
  }
  const selectionRow = event.target.closest('.meeting-row');
  if (event.target.matches('[data-select-meeting]')) {
    toggleMeetingSelection(selectionRow, event.shiftKey);
    return;
  }
  if (selectionRow && (event.metaKey || event.ctrlKey || event.shiftKey)) {
    event.preventDefault();
    event.stopPropagation();
    toggleMeetingSelection(selectionRow, event.shiftKey);
    return;
  }
  const actions = event.target.closest('.meeting-actions');
  if (!actions) {
    if (selectionRow && meetingSelectionMode) {
      toggleMeetingSelection(selectionRow, event.shiftKey);
      return;
    }
    if (selectionRow && activeLibraryNav !== 'recently-deleted') {
      try {
        await openMeetingRow(selectionRow);
      } catch (error) {
        showToast(error.message, undefined, 'error');
      }
    }
    return;
  }
  event.stopPropagation();
  return handleMeetingActions(event);
});
async function handleMeetingActions(event) {
  const actions = event.target.closest('.meeting-actions');
  const menuToggle = event.target.closest('[data-meeting-menu],[data-home-menu]');
  const homeKey = actions.querySelector('[data-home-menu]')?.dataset.homeMenu;
  const indexForHome = homeKey ? uiData.meetings.findIndex((item) => item.id === homeKey) : -1;
  if (homeKey && indexForHome < 0) return;
  if (menuToggle) {
    const menu = actions.querySelector('.meeting-menu');
    const opening = menu.hidden;
    closeMeetingMenus();
    if (opening)
      openMeetingMenu(menu, menuToggle, Boolean(homeKey), homeKey ? indexForHome : undefined);
    menuToggle.setAttribute('aria-expanded', String(opening));
    return;
  }
  const action = event.target.closest('[data-meeting-action]');
  if (action) {
    const index = homeKey ? indexForHome : Number(action.dataset.meetingIndex);
    const meeting = uiData.meetings[index];
    if (action.dataset.meetingAction === 'workspace') {
      const rect = action.getBoundingClientRect();
      document.querySelectorAll('.meeting-workspace-menu').forEach((menu) => menu.remove());
      showWorkspaceAssignMenu(index, rect);
      return;
    }
    if (action.dataset.meetingAction === 'rename') {
      if (homeKey) {
        setLibraryVisible(true);
        collapsedSidebarWorkspaces.delete(meeting.workspaceId || '');
        filterMeetings();
      }
      const pending = meetingList.querySelector('[data-rename-meeting] input');
      if (pending && (meetingRenameDraft?.saving || pending.value !== pending.defaultValue)) {
        closeMeetingMenus();
        const group = pending.closest('[data-sidebar-workspace]')?.dataset.sidebarWorkspace;
        if (collapsedSidebarWorkspaces.has(group)) toggleSidebarWorkspace(group, true);
        pending.scrollIntoView({ block: 'nearest' });
        pending.focus({ preventScroll: true });
        showToast(
          t(meetingRenameDraft?.saving ? '正在保存…' : '已修改 · 尚未保存'),
          undefined,
          meetingRenameDraft?.saving ? 'pending' : 'info',
        );
        return;
      }
      editingMeetingIndex = index;
      meetingRenameDraft = {
        key: meeting.id || String(index),
        title: meeting.title,
        saving: false,
        error: '',
      };
      closeMeetingMenus();
      renderMeetingList();
      const titleInput = meetingList.querySelector('[data-rename-meeting] input');
      titleInput?.focus({ preventScroll: true });
      titleInput?.select();
      return;
    }
    if (action.dataset.meetingAction === 'open-folder') {
      try {
        const detail = await window.brevia?.meeting.get({ meeting_id: meeting.id });
        const audio =
          detail?.audio?.playback?.mix ||
          detail?.audio?.playback?.mic ||
          detail?.audio?.playback?.system;
        if (!audio) {
          showToast(t('未找到录音文件'));
          return;
        }
        await window.brevia.showItem(audio);
      } catch (error) {
        showToast(error.message, undefined, 'error');
      }
      closeMeetingMenus();
      return;
    }
    if (action.dataset.meetingAction === 'export') {
      closeMeetingMenus();
      if (window.brevia && meeting.id)
        window.brevia.meeting
          .export({
            meeting_id: meeting.id,
            content: 'transcript',
            format: 'md',
            filename_prefix: `[${t('字幕')}]`,
          })
          .then(
            (value) =>
              value &&
              showToast(
                t('已导出「{title}」').replace('{title}', meeting.title),
                undefined,
                'success',
              ),
          )
          .catch((error) => showToast(error.message, undefined, 'error'));
      else
        showToast(t('已导出「{title}」').replace('{title}', meeting.title), undefined, 'success');
      return;
    }
    if (['delete', 'purge'].includes(action.dataset.meetingAction)) {
      if (action.dataset.holdKey !== String(meeting.id)) return;
      closeMeetingMenus(true);
      try {
        await mutateMeetings(action.dataset.meetingAction, [meeting]);
        showToast(
          action.dataset.meetingAction === 'purge'
            ? t('已删除')
            : t(meeting.isExample ? '示例会议及录音已删除' : '会议已移至最近删除'),
          undefined,
          'deleted',
        );
      } catch (error) {
        showToast(error.message, undefined, 'error');
      }
      return;
    }
    if (action.dataset.meetingAction === 'restore') {
      try {
        await mutateMeetings('restore', [meeting]);
        showToast(t('恢复'), undefined, 'success');
      } catch (error) {
        showToast(error.message, undefined, 'error');
      }
      return;
    }
  }
}
meetingList.addEventListener('input', (event) => {
  if (!event.target.matches('[data-rename-meeting] input') || !meetingRenameDraft) return;
  event.target.setCustomValidity('');
  meetingRenameDraft.title = event.target.value;
  meetingRenameDraft.error = '';
  event.target.closest('form').querySelector('.meeting-rename-state').textContent = '';
});
meetingList.addEventListener('submit', async (event) => {
  if (!event.target.matches('[data-rename-meeting]')) return;
  event.preventDefault();
  const form = event.target,
    draft = meetingRenameDraft;
  if (!draft || draft.saving || form.dataset.renameMeeting !== draft.key) return;
  const ownsFocus = () =>
    document.activeElement === document.body || form.contains(document.activeElement);
  const title = form.querySelector('input').value.trim();
  if (!title) {
    form.querySelector('input').setCustomValidity(t('会议名称不能为空'));
    form.querySelector('input').reportValidity();
    return;
  }
  const meeting = uiData.meetings.find((item, index) => (item.id || String(index)) === draft.key);
  if (!meeting) return;
  draft.title = title;
  draft.saving = true;
  form.querySelectorAll('input,button').forEach((control) => {
    control.disabled = true;
  });
  form.querySelector('.meeting-rename-state').textContent = t('正在保存…');
  try {
    if (title !== meeting.title)
      await window.brevia?.meeting.update({ meeting_id: meeting.id, updates: { title } });
    const row = uiData.meetings.find((item) => item.id === meeting.id);
    if (row) row.title = title;
    if (currentMeetingDetail?.id === meeting.id) {
      currentMeetingDetail.title = title;
      const heading = document.querySelector('#detail-view .detail-head h1');
      heading.title = title;
      heading.textContent = title;
      renderMiniPlayback();
    }
    if (meetingActive && breviaClient?.state.meeting?.id === meeting.id) {
      breviaClient.state.meeting.title = title;
      document.querySelector('#live-name').textContent = title;
      miniTitle.textContent = title;
      scheduleDesktopRecording();
    }
    if (meetingRenameDraft === draft) {
      finishMeetingRename(ownsFocus());
    } else renderMeetingList();
  } catch (error) {
    draft.saving = false;
    draft.error = userFacingError(error.message);
    form.querySelectorAll('input,button').forEach((control) => {
      control.disabled = false;
    });
    form.querySelector('.meeting-rename-state').textContent =
      `${t('重命名失败，修改仍保留')} · ${draft.error}`;
    if (form.isConnected && ownsFocus()) form.querySelector('input').focus({ preventScroll: true });
  }
});
meetingList.addEventListener('keydown', (event) => {
  if (
    event.key === 'Escape' &&
    !event.isComposing &&
    event.target.closest('[data-rename-meeting]') &&
    !meetingRenameDraft?.saving
  ) {
    event.preventDefault();
    event.stopPropagation();
    finishMeetingRename(true);
  }
});
document.addEventListener('click', (event) => {
  if (!event.target.closest('.flow-select'))
    document.querySelectorAll('.flow-select-options:not([hidden])').forEach((options) => {
      const toggle = options.closest('.flow-select')?.querySelector('.flow-select-toggle');
      if (!toggle || toggle.hidden) return;
      options.hidden = true;
      toggle.setAttribute('aria-expanded', 'false');
    });
  if (!event.target.closest('.meeting-actions, .meeting-workspace-menu')) {
    closeMeetingMenus();
    document.querySelectorAll('.meeting-workspace-menu').forEach((menu) => menu.remove());
  }

  // 工作区相关事件
  const sidebarWorkspaceEdit = event.target.closest('[data-edit-sidebar-workspace]');
  if (sidebarWorkspaceEdit) {
    showEditWorkspaceDialog(
      sidebarWorkspaceEdit.dataset.editSidebarWorkspace,
      sidebarWorkspaceEdit,
    );
    return;
  }
  const sidebarWorkspace = event.target.closest('[data-sidebar-workspace-toggle]');
  if (sidebarWorkspace) {
    toggleSidebarWorkspace(sidebarWorkspace.dataset.workspaceId || '');
    setHomeWorkspace(sidebarWorkspace.dataset.workspaceId || '');
    return;
  }
  if (event.target.closest('#workspace-selector')) {
    toggleWorkspacePicker();
    return;
  }
  const workspaceItem = event.target.closest('.workspace-item');
  if (workspaceItem?.closest('.workspace-picker[data-moving]')) {
    closeWorkspacePicker(true);
    void moveSelectedMeetings(workspaceItem.dataset.workspaceId);
    return;
  }
  if (workspaceItem) {
    const workspaceId = workspaceItem.dataset.workspaceId || '';
    closeWorkspacePicker(true);
    void switchWorkspace(workspaceId);
    setHomeWorkspace(workspaceId);
    return;
  }

  const newWorkspaceBtn = event.target.closest('[data-new-workspace]');
  if (newWorkspaceBtn) {
    showNewWorkspaceDialog(null, null, newWorkspaceBtn);
    return;
  }

  const assign = event.target.closest('[data-assign-workspace], [data-new-workspace-assign]');
  if (assign) {
    const { meetingId } = assign.closest('.meeting-workspace-menu').dataset;
    if (assign.hasAttribute('data-assign-workspace'))
      void assignMeetingToWorkspace(meetingId, assign.dataset.assignWorkspace);
    else if (canAssignMeeting(meetingId)) showNewWorkspaceDialog(meetingId, null, assign);
  }
});

// 工作区右键菜单
document.addEventListener('contextmenu', (event) => {
  const workspaceItem = event.target.closest('.workspace-item');
  if (workspaceItem) {
    const workspaceId = workspaceItem.dataset.workspaceId;
    // 只有非公开工作区才能右键编辑
    if (workspaceId) {
      event.preventDefault();
      showEditWorkspaceDialog(workspaceId, workspaceItem);
    }
  }
});

function syncPlaybackCapsuleControls() {
  const id = !meetingActive && playbackStarted && !playerAudio.ended && currentMeetingDetail?.id;
  if (!id || playbackCapsuleId !== id) playbackCapsuleId = undefined;
  for (const button of playbackCapsuleButtons) {
    button.hidden =
      !id ||
      !window.brevia?.desktop ||
      (homePlayer.contains(button) && homePlayer.dataset.meeting !== id);
    button.setAttribute('aria-pressed', String(!!playbackCapsuleId));
    button.title = t('显示会议胶囊');
    button.setAttribute('aria-label', button.title);
  }
}
for (const button of playbackCapsuleButtons) {
  button.addEventListener('click', () => {
    if (!playbackStarted || meetingActive || playerAudio.ended) return;
    playbackCapsuleId = playbackCapsuleId ? undefined : currentMeetingDetail?.id;
    syncPlaybackCapsuleControls();
    publishDesktopRecording();
  });
}
const playerTime = document.querySelector('#player-time');
const playerDuration = document.querySelector('#player-duration');
const playButton = document.querySelector('#play');
let playbackCaptionSegmentId = undefined;
function syncPlaybackFloatingCaption() {
  if (floatingCaptionMode !== 'playback' || !window.brevia?.floatingCaption) return;
  const segment = detailTranscriptEntries(uiData.detail).find(
    (item) =>
      playerAudio.currentTime >= item.startSeconds && playerAudio.currentTime < item.endSeconds,
  );
  const segmentId = segment ? String(segment.segmentId ?? segment.startSeconds) : null;
  if (segmentId === playbackCaptionSegmentId) return;
  playbackCaptionSegmentId = segmentId;
  window.brevia.floatingCaption.update({
    segmentId,
    text: segment?.text?.slice(0, 4000) || '',
    translation: segment?.translation?.slice(0, 4000) || null,
    isRefined: true,
    locale: floatingCaptionLocale,
  });
}
function renderMiniPlayback() {
  updateDocumentTitle();
  syncPlaybackCapsuleControls();
  syncHomePlayer();
  const active =
    activeView !== 'detail' && playbackStarted && Boolean(playerAudio.src) && !playerAudio.ended;
  const entering = active && miniPlayback.hidden;
  if (miniPlayback.hidden === active) miniPlayback.hidden = !active;
  if (!active) return;
  if (entering) BreviaMotion.enter(miniPlayback, 'tab');
  const title = currentMeetingDetail?.title || t('播放录音');
  if (miniPlaybackTitle.textContent !== title)
    miniPlaybackTitle.title = miniPlaybackTitle.textContent = title;
  const duration = Number.isFinite(playerAudio.duration) ? playerAudio.duration : 0;
  const position = Math.min(playerAudio.currentTime, duration);
  const time = formatMeetingTime(position * 1000);
  const total = formatMeetingTime(duration * 1000);
  if (miniPlaybackTime.textContent !== time) miniPlaybackTime.textContent = time;
  if (miniPlaybackDuration.textContent !== total) miniPlaybackDuration.textContent = total;
  miniPlaybackSeek.setAttribute('aria-valuemax', String(duration));
  miniPlaybackSeek.setAttribute('aria-valuenow', String(position));
  miniPlaybackSeek.setAttribute('aria-valuetext', [time, total].join(' / '));
  miniPlaybackSeek.style.setProperty('--played', (duration ? position / duration : 0) * 100 + '%');
  const icon = playerAudio.paused ? 'play' : 'pause';
  if (miniPlaybackToggle.dataset.icon !== icon) {
    miniPlaybackToggle.dataset.icon = icon;
    miniPlaybackToggle.innerHTML = interfaceIcon(icon);
  }
  miniPlaybackToggle.title = t(playerAudio.paused ? '继续' : '暂停播放');
  miniPlaybackToggle.setAttribute('aria-label', miniPlaybackToggle.title);
}
const updatePlayerControl = () => {
  const playing = !playerAudio.paused && !playerAudio.ended;
  playButton.classList.toggle('is-playing', playing);
  playButton.innerHTML = interfaceIcon(playing ? 'pause' : 'play');
  playButton.setAttribute('aria-label', t(playing ? '暂停录音' : '播放录音'));
  renderMiniPlayback();
  scheduleDesktopRecording();
};
/** 将音频进度控件格式化为 mm:ss 显示。@returns {void} */
const renderPlayerTime = () => {
  playerTime.textContent = formatMeetingTime(Number(progress.value) * 1000);
  playerDuration.textContent = formatMeetingTime(Number(progress.max) * 1000);
  progress.style.setProperty(
    '--played',
    `${(Number(progress.value) / Number(progress.max)) * 100}%`,
  );
};
// 每次切换会议、原稿版本或说话人都会换掉整个正文。索引随正文一起释放。
const playbackTimelines = new WeakMap();
function syncPlaybackTranscript(realign = false) {
  syncPlaybackFloatingCaption();
  const body = finalTranscript.querySelector('.transcript-body');
  if (!body) return;
  let timeline = playbackTimelines.get(body);
  if (!timeline) {
    const rows = [...body.querySelectorAll('.segment[data-start][data-end]')];
    const ranges = rows.map(({ dataset }) => ({
      start: Number(dataset.start),
      end: Number(dataset.end),
    }));
    timeline = { rows, lookup: createPlaybackLookup(ranges), active: null };
    playbackTimelines.set(body, timeline);
  }
  const active = timeline.rows[timeline.lookup(playerAudio.currentTime)] ?? null;
  const previous = timeline.active;
  if (!realign && previous === active) return;
  timeline.active = active;
  if (previous) {
    previous.classList.remove('is-active');
    previous.removeAttribute('aria-current');
  }
  if (!active) return;
  active.classList.add('is-active');
  active.setAttribute('aria-current', 'true');
  if (!followPlaybackTranscript || detailActiveTab !== 'transcript' || activeView !== 'detail')
    return;
  revealTranscriptRow(active);
  const bodyRect = body.getBoundingClientRect();
  const activeRect = active.getBoundingClientRect();
  const far = Math.abs(activeRect.top - bodyRect.top) > body.clientHeight;
  body.scrollTo({
    top:
      body.scrollTop + activeRect.top - bodyRect.top - (body.clientHeight - activeRect.height) / 2,
    behavior: far || matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
  });
}
progress.addEventListener('input', () => {
  clearSegmentPlayback();
  followPlaybackTranscript = true;
  renderPlayerTime();
  playerAudio.currentTime = Number(progress.value);
  syncPlaybackTranscript();
});
playButton.addEventListener('click', async () => {
  clearSegmentPlayback();
  if (!playerAudio.src) {
    showToast(t('这场会议没有可播放的录音'));
    return;
  }
  if (playerAudio.paused) await playerAudio.play();
  else playerAudio.pause();
  showToast(message(playerAudio.paused ? 'paused' : 'playing'));
});
playerAudio.addEventListener('play', () => {
  playbackStarted = true;
  updatePlayerControl();
});
playerAudio.addEventListener('pause', updatePlayerControl);
playerAudio.addEventListener('ended', () => {
  playbackStarted = false;
  updatePlayerControl();
});
playerAudio.addEventListener('timeupdate', () => {
  progress.value = playerAudio.currentTime;
  renderPlayerTime();
  syncPlaybackTranscript();
  renderMiniPlayback();
  scheduleDesktopRecording();
});
document.querySelector('#playback-floating-caption-toggle')?.addEventListener('click', async () => {
  floatingCaptionMode = nextFloatingCaptionMode('playback');
  renderFloatingCaptionToggle();
  renderPlaybackFloatingCaptionToggle();
  if (floatingCaptionMode !== 'playback') {
    await window.brevia?.floatingCaption?.close();
    return;
  }
  try {
    await window.brevia?.floatingCaption?.show();
    if (floatingCaptionMode !== 'playback') return;
    playbackCaptionSegmentId = undefined;
    syncPlaybackFloatingCaption();
  } catch (error) {
    if (floatingCaptionMode !== 'playback') return;
    showToast(error.message, undefined, 'error');
    floatingCaptionMode = null;
    renderFloatingCaptionToggle();
    renderPlaybackFloatingCaptionToggle();
  }
});
function seekPlayback(seconds) {
  if (!Number.isFinite(playerAudio.duration) || !Number.isFinite(seconds)) return;
  clearSegmentPlayback();
  followPlaybackTranscript = true;
  playerAudio.currentTime = Math.max(0, Math.min(playerAudio.duration, seconds));
  progress.value = playerAudio.currentTime;
  renderPlayerTime();
  syncPlaybackTranscript();
  renderMiniPlayback();
}
// 引文定位保留毫秒精度，方向键仍按整秒快进和后退。
progress.addEventListener('keydown', (event) => {
  const delta = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[event.key];
  if (!delta) return;
  event.preventDefault();
  seekPlayback(playerAudio.currentTime + delta);
});
const playerMarkers = document.querySelector('.player-markers');
const markerMenu = document.querySelector('.marker-menu');
const markerList = markerMenu.firstElementChild;
let markerPoints = [];
let markerGroups = [];
let markerAnchor;
let markerHoverTimer;

function closeMarkerMenu(restoreFocus = false) {
  clearTimeout(markerHoverTimer);
  if (!markerAnchor) return;
  if (restoreFocus) markerAnchor.focus({ preventScroll: true });
  markerAnchor.ariaExpanded = 'false';
  markerAnchor = null;
  markerMenu.hidePopover();
  markerList.replaceChildren();
}
function showMarkerMenu(marker) {
  clearTimeout(markerHoverTimer);
  if (markerAnchor === marker) return;
  closeMarkerMenu();
  if (!marker.hasAttribute('data-marker-group')) return;
  hidePageTooltip();
  markerAnchor = marker;
  marker.ariaExpanded = 'true';
  markerMenu.ariaLabel = marker.ariaLabel;
  markerList.innerHTML = renderPlaybackMenu(markerGroups[marker.dataset.markerGroup].items);
  markerMenu.showPopover();
  markerList.scrollTop = 0;
  const rect = marker.getBoundingClientRect();
  const center = rect.left + rect.width / 2;
  positionFloating(markerMenu, { left: center - markerMenu.offsetWidth / 2, top: rect.top - 4 }, [
    'top-start',
  ]);
  markerMenu.style.setProperty('--marker-x', `${center - parseFloat(markerMenu.style.left)}px`);
}
function updatePlaybackMarkers(points) {
  markerPoints = points;
  layoutPlaybackMarkers();
}
function layoutPlaybackMarkers() {
  if (!markerPoints.length && !markerGroups.length) return;
  const focused = document.activeElement;
  const time = Number(
    playerMarkers.contains(focused) ? focused.dataset.startMs : focused?.dataset.markerTime,
  );
  closeMarkerMenu();
  if (tooltipAnchor?.matches('[data-player-marker]')) hidePageTooltip();
  const maxMs = Number(progress.max) * 1000;
  const groups = groupPlaybackMarkers(markerPoints, maxMs, playerMarkers.clientWidth);
  markerGroups = groups;
  playerMarkers.innerHTML = renderPlaybackMarkers(groups, maxMs);
  if (!Number.isFinite(time)) return;
  const index = groups.findIndex(({ items }) => items.some((item) => item.startMs === time));
  if (index < 0) return;
  playerMarkers.firstElementChild.tabIndex = -1;
  playerMarkers.children[index].tabIndex = 0;
  playerMarkers.children[index].focus({ preventScroll: true });
}
new ResizeObserver(layoutPlaybackMarkers).observe(playerMarkers);

// 快速划过不展开；从刻度斜向移入列表时给指针留一点余量。
function scheduleMarkerClose() {
  clearTimeout(markerHoverTimer);
  if (!markerAnchor || markerMenu.matches(':focus-within')) return;
  markerHoverTimer = setTimeout(closeMarkerMenu, 130);
}
playerMarkers.addEventListener('pointerover', (event) => {
  if (event.pointerType === 'touch' || event.buttons) return;
  const marker = event.target;
  clearTimeout(markerHoverTimer);
  if (marker === markerAnchor) return;
  closeMarkerMenu();
  if (marker.hasAttribute('data-marker-group'))
    markerHoverTimer = setTimeout(() => showMarkerMenu(marker), 90);
});
playerMarkers.addEventListener('pointerout', scheduleMarkerClose);
markerMenu.addEventListener('pointerenter', () => clearTimeout(markerHoverTimer));
markerMenu.addEventListener('pointerleave', scheduleMarkerClose);
playerMarkers.addEventListener('focusin', (event) => {
  if (event.target.matches(':focus-visible')) showMarkerMenu(event.target);
});
for (const type of ['focusin', 'pointerdown']) {
  document.addEventListener(type, (event) => {
    if (markerAnchor && event.target !== markerAnchor && !markerMenu.contains(event.target))
      closeMarkerMenu();
  });
}
window.addEventListener('blur', () => closeMarkerMenu());
window.addEventListener('resize', () => closeMarkerMenu());
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  if (markerAnchor) event.preventDefault();
  closeMarkerMenu(markerMenu.contains(document.activeElement));
});
markerMenu.addEventListener('keydown', (event) => {
  const next = {
    ArrowUp: event.target.previousElementSibling || markerList.lastElementChild,
    ArrowDown: event.target.nextElementSibling || markerList.firstElementChild,
    Home: markerList.firstElementChild,
    End: markerList.lastElementChild,
  }[event.key];
  if (!next) return;
  event.preventDefault();
  next.focus();
});
markerMenu.addEventListener('click', (event) => {
  const item = event.target.closest('[data-marker-time]');
  if (!item) return;
  closeMarkerMenu(true);
  seekPlayback(Number(item.dataset.markerTime) / 1000);
});
// 从刻度开始也能拖动。越过点击容差后沿用进度条的输入逻辑，松手不跳回刻度。
let markerPress;
playerMarkers.addEventListener('pointerdown', (event) => {
  if (!event.isPrimary || event.button !== 0) return;
  markerPress = { x: event.clientX, dragging: false };
  event.target.setPointerCapture(event.pointerId);
});
playerMarkers.addEventListener('pointermove', (event) => {
  if (!markerPress || !event.target.hasPointerCapture(event.pointerId)) return;
  if (!markerPress.dragging && Math.abs(event.clientX - markerPress.x) < 3) return;
  if (!markerPress.dragging) closeMarkerMenu();
  markerPress.dragging = true;
  const bounds = playerMarkers.getBoundingClientRect();
  if (!bounds.width) return;
  progress.value = ((event.clientX - bounds.left) / bounds.width) * Number(progress.max);
  progress.dispatchEvent(new Event('input'));
});
playerMarkers.addEventListener('click', (event) => {
  if (event.detail && markerPress?.dragging) return;
  const marker = event.target.closest('[data-player-marker]');
  if (marker?.hasAttribute('data-marker-group')) {
    showMarkerMenu(marker);
    if (!event.detail) markerList.firstElementChild.focus();
  } else if (marker) seekPlayback(Number(marker.dataset.startMs) / 1000);
});
playerMarkers.addEventListener('keydown', (event) => {
  const marker = event.target;
  if (marker.hasAttribute('data-marker-group') && ['ArrowUp', 'ArrowDown'].includes(event.key)) {
    event.preventDefault();
    showMarkerMenu(marker);
    const item =
      event.key === 'ArrowDown' ? markerList.firstElementChild : markerList.lastElementChild;
    item.focus();
    return;
  }
  const next = {
    ArrowLeft: marker.previousElementSibling,
    ArrowRight: marker.nextElementSibling,
    Home: playerMarkers.firstElementChild,
    End: playerMarkers.lastElementChild,
  }[event.key];
  if (!next) return;
  event.preventDefault();
  marker.tabIndex = -1;
  next.tabIndex = 0;
  next.focus();
});
function seekMiniPlayback(clientX) {
  const bounds = miniPlaybackSeek.getBoundingClientRect();
  if (bounds.width) seekPlayback(((clientX - bounds.left) / bounds.width) * playerAudio.duration);
}
miniPlaybackSeek.addEventListener('pointerdown', (event) => {
  if (event.button !== 0 || !event.isPrimary) return;
  miniPlaybackSeek.setPointerCapture(event.pointerId);
  seekMiniPlayback(event.clientX);
});
miniPlaybackSeek.addEventListener('pointermove', (event) => {
  if (miniPlaybackSeek.hasPointerCapture(event.pointerId)) seekMiniPlayback(event.clientX);
});
miniPlaybackSeek.addEventListener('keydown', (event) => {
  const targets = {
    ArrowLeft: playerAudio.currentTime - 5,
    ArrowRight: playerAudio.currentTime + 5,
    Home: 0,
    End: playerAudio.duration,
  };
  if (!Object.hasOwn(targets, event.key)) return;
  event.preventDefault();
  seekPlayback(targets[event.key]);
});
miniPlaybackToggle.addEventListener('click', async () => {
  clearSegmentPlayback();
  if (playerAudio.paused) await playerAudio.play();
  else playerAudio.pause();
});
miniPlaybackClose.addEventListener('click', () => {
  playbackStarted = false;
  playerAudio.pause();
  playerAudio.currentTime = 0;
  updatePlayerControl();
  closePlaybackFloatingCaption();
});
function closePlaybackFloatingCaption() {
  if (floatingCaptionMode === 'playback') {
    playbackCaptionSegmentId = undefined;
    floatingCaptionMode = null;
    renderPlaybackFloatingCaptionToggle();
    void window.brevia?.floatingCaption?.close();
  }
}
miniPlaybackTitle.addEventListener('click', async () => {
  const id = currentMeetingDetail?.id;
  if (!id) return;
  await showView('detail');
  if (activeView === 'detail' && currentMeetingDetail?.id === id) meetingTabs.restore(id);
});
miniPlayback.querySelectorAll('[data-mini-skip]').forEach((button) => {
  button.addEventListener('click', () =>
    seekPlayback(playerAudio.currentTime + Number(button.dataset.miniSkip)),
  );
});
const playerMute = document.querySelector('#player-mute');
const playerFullscreen = document.querySelector('#player-fullscreen');
function updatePlayerDisplayControls() {
  const playerMute = document.querySelector('#player-mute');
  const playerFullscreen = document.querySelector('#player-fullscreen');
  playerMute.innerHTML = interfaceIcon(playerAudio.muted ? 'muted' : 'volume');
  playerMute.setAttribute('aria-label', t(playerAudio.muted ? '取消静音' : '静音'));
  playerMute.setAttribute('aria-pressed', String(playerAudio.muted));
  syncPlaybackCapsuleControls();
  playerFullscreen.setAttribute('aria-label', t(document.fullscreenElement ? '退出全屏' : '全屏'));
  playerFullscreen.setAttribute('aria-pressed', String(Boolean(document.fullscreenElement)));
  document.querySelectorAll('.player .skip').forEach((button, index) => {
    button.setAttribute('aria-label', t(index ? '前进 15 秒' : '后退 15 秒'));
  });
}
playerMute.addEventListener('click', () => {
  playerAudio.muted = !playerAudio.muted;
});
playerAudio.addEventListener('volumechange', updatePlayerDisplayControls);
playerFullscreen.addEventListener('click', async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.querySelector('#detail-view').requestFullscreen();
  } catch (error) {
    showToast(error.message, undefined, 'error');
  }
});
document.addEventListener('fullscreenchange', updatePlayerDisplayControls);
updatePlayerDisplayControls();
document
  .querySelectorAll('.player .skip')
  .forEach((button, index) =>
    button.addEventListener('click', () =>
      seekPlayback(playerAudio.currentTime + (index ? 15 : -15)),
    ),
  );
document.querySelector('.player-speed').addEventListener('click', (event) => {
  const toggle = event.target.closest('[data-flow-select-toggle]');
  if (toggle) {
    const options = toggle.parentElement.querySelector('.flow-select-options');
    options.hidden = !options.hidden;
    toggle.setAttribute('aria-expanded', String(!options.hidden));
    return;
  }
  const option = event.target.closest('[data-playback-rate]');
  if (!option) return;
  const speed = option.closest('.player-speed');
  speed.querySelector('input').value = option.dataset.playbackRate;
  speed.querySelector('.flow-select-toggle').firstChild.nodeValue = option.textContent;
  speed.querySelector('.flow-select-options').hidden = true;
  speed.querySelector('.flow-select-toggle').setAttribute('aria-expanded', 'false');
  playerAudio.playbackRate = Number(option.dataset.playbackRate);
});
themeToggle.addEventListener('click', () =>
  applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'),
);

const finalTranscript = document.querySelector('.final-transcript');
const segmentContextMenu = document.createElement('div');
segmentContextMenu.className = 'segment-context-menu';
segmentContextMenu.hidden = true;
segmentContextMenu.setAttribute('role', 'menu');
document.body.append(segmentContextMenu);
let segmentContextReturnFocus;
let contextSegmentId;
let contextMeetingId;
let contextSegment;
function closeSegmentContextMenu() {
  if (segmentContextMenu.hidden || segmentContextMenu.inert) return;
  segmentContextReturnFocus = undefined;
  contextSegmentId = undefined;
  contextMeetingId = undefined;
  contextSegment = undefined;
  segmentContextMenu.inert = true;
  BreviaMotion.leave(segmentContextMenu, () => {
    segmentContextMenu.hidden = true;
    segmentContextMenu.inert = false;
  });
  document
    .querySelectorAll('.has-segment-menu')
    .forEach((row) => row.classList.remove('has-segment-menu'));
}
function positionFloating(
  floating,
  reference,
  placements = ['right-start', 'left-start', 'right-end', 'left-end'],
) {
  // 固定浮层定位前结束祖先位移，键盘打开和快速切页也不会建立错误的包含块。
  for (let element = reference; element; element = element.parentElement)
    BreviaMotion.cancel(element);
  const anchor = reference.getBoundingClientRect ? reference.getBoundingClientRect() : reference;
  floating.style.left = '0px';
  floating.style.top = '0px';
  const width = floating.offsetWidth;
  const height = floating.offsetHeight;
  const positions = {
    'bottom-start': { left: anchor.left, top: anchor.bottom + 4 },
    'top-start': { left: anchor.left, top: anchor.top - height - 4 },
    'bottom-end': { left: anchor.right - width, top: anchor.bottom + 4 },
    'top-end': { left: anchor.right - width, top: anchor.top - height - 4 },
    'right-center': { left: anchor.right, top: (anchor.top + anchor.bottom - height) / 2 },
    'right-start': { left: anchor.right, top: anchor.top },
    'left-start': { left: anchor.left - width, top: anchor.top },
    'right-end': { left: anchor.right, top: anchor.bottom - height },
    'left-end': { left: anchor.left - width, top: anchor.bottom - height },
  };
  const position =
    placements
      .map((placement) => positions[placement])
      .find(
        ({ left, top }) =>
          left >= 8 &&
          top >= 8 &&
          left + width <= window.innerWidth - 8 &&
          top + height <= window.innerHeight - 8,
      ) || positions[placements[0]];
  floating.style.left = `${Math.max(8, Math.min(position.left, window.innerWidth - width - 8))}px`;
  floating.style.top = `${Math.max(8, Math.min(position.top, window.innerHeight - height - 8))}px`;
}
function openSegmentContextMenu(meetingId, segmentId, x, y, segmentInfo) {
  BreviaMotion.cancel(segmentContextMenu);
  segmentContextMenu.inert = false;
  closeMeetingPopovers();
  followLiveTranscript = false;
  followPlaybackTranscript = false;
  contextMeetingId = meetingId;
  contextSegmentId = segmentId;
  contextSegment = segmentInfo || null;
  const source = [...document.querySelectorAll('.view.active .segment[data-segment-id]')].find(
    (row) => row.dataset.segmentId === segmentId,
  );
  const person = activeView === 'detail' && source?.querySelector('[data-speaker-menu]');
  const personItem = person
    ? `<button type="button" data-context-person="${escapeHtml(person.dataset.speakerMenu)}" aria-haspopup="menu">${interfaceIcon('person')}<span>${escapeHtml(t('说话人') + ' · ' + person.title)}</span>${interfaceIcon('chevron-right')}</button>`
    : '';
  const canMark = !(activeView === 'detail' && isHistoricalTranscript(uiData.detail));
  const profileItem =
    canMark && source?.hasAttribute('data-start')
      ? `<button type="button" data-open-segment-profile-menu>${interfaceIcon('waveform')}<span>${t('添加到声纹库')}</span></button>`
      : '';
  segmentContextMenu.innerHTML = `<button type="button" data-add-segment-note>${interfaceIcon('notes')}<span>${t('加入笔记')}</span></button>${profileItem}${canMark ? `<button type="button" data-mark-segment-speaker>${interfaceIcon('person')}<span>${t('标记说话人')}</span></button>` : ''}${personItem}${canMark ? `<button type="button" data-context-correction>${interfaceIcon('search')}<span>${t('替换此词…')}</span></button>` : ''}`;
  segmentContextMenu.dataset.correctionQuery = source?.contains(window.getSelection()?.anchorNode)
    ? window.getSelection().toString()
    : '';
  segmentContextReturnFocus =
    source?.querySelector('[data-segment-actions]') || person || document.activeElement;
  source?.classList.add('has-segment-menu');
  segmentContextMenu
    .querySelectorAll('button')
    .forEach((button) => button.setAttribute('role', 'menuitem'));
  segmentContextMenu.style.visibility = 'hidden';
  segmentContextMenu.hidden = false;
  positionFloating(segmentContextMenu, { left: x, right: x, top: y, bottom: y });
  segmentContextMenu.style.visibility = '';
  focusForKeyboard(segmentContextMenu.querySelector('button'));
}
/** 把文本追加到当前活跃的笔记编辑器（live 视图或详情页编辑态）。@param {string} markdown 追加的 Markdown。@param {string} [meetingId] 目标会议 id（live 视图判定用）。@returns {void} */
function appendTextToActiveNotes(markdown, meetingId) {
  if (meetingActive && meetingId && breviaClient?.state.meeting?.id === meetingId) {
    liveNotesEditor.appendMarkdown(markdown);
    return;
  }
  if (!detailNotesEditor) {
    detailNotesBeforeEdit = uiData.detail.notes;
    uiData.detail.notesEditing = true;
    detailActiveTab = 'notes';
    renderMeetingDetail();
  }
  detailNotesEditor.appendMarkdown(markdown);
  updateDetailNotesDraft();
}
/** 重点保存字幕原文及其开始时间，不使用点击时的会议计时。 */
function addSubtitleHighlight(info, meetingId) {
  const markdown = info && noteHighlightMarkdown(info.start_ms, info.text);
  if (!markdown || !meetingId) {
    showToast(t('无法获取字幕内容'));
    return;
  }
  if (meetingActive && meetingId === breviaClient?.state.meeting?.id) {
    liveNotesEditor.addHighlight(info.start_ms, info.text);
  } else {
    if (
      (detailNotesEditor?.getMarkdown() || uiData.detail.notes || '').split('\n').includes(markdown)
    )
      return;
    appendTextToActiveNotes(markdown, meetingId);
  }
  showToast(t('已加入笔记'), undefined, 'success');
}
document.addEventListener('click', (event) => {
  const highlight = event.target.closest('[data-note-highlight]');
  if (!highlight) return;
  const toggle = event.target.closest('[data-note-highlight-toggle]');
  if (toggle) {
    const body = highlight.querySelector('.note-highlight-body');
    body.hidden = !body.hidden;
    toggle.setAttribute('aria-expanded', String(!body.hidden));
    toggle.dataset.tooltip = toggle.ariaLabel = t(body.hidden ? '展开' : '收起');
    return;
  }
  if (!event.target.closest('[data-note-seek]') && highlight.closest('[contenteditable="true"]'))
    return;
  const start = Number(highlight.dataset.noteHighlight) / 1000;
  if (!Number.isFinite(start) || start < 0) return;
  if (highlight.closest('#live-view')) {
    const transcript = document.querySelector('#transcript-scroll');
    const row = [...transcript.querySelectorAll('.segment[data-start]')].find(
      (item) => Math.abs(Number(item.dataset.start) - start) < 0.001,
    );
    if (row) {
      followLiveTranscript = false;
      row.scrollIntoView({ block: 'center', behavior: 'smooth' });
      document.querySelector('#back-to-latest')?.removeAttribute('hidden');
    }
    return;
  }
  if (!playerAudio.getAttribute('src')) {
    showToast(t('未找到录音文件'));
    return;
  }
  clearSegmentPlayback();
  followPlaybackTranscript = true;
  playerAudio.currentTime = Math.min(
    start,
    Number.isFinite(playerAudio.duration) ? playerAudio.duration : start,
  );
  progress.value = playerAudio.currentTime;
  renderPlayerTime();
  syncPlaybackTranscript();
});
/** 根据会议与段落 id 解析字幕元数据（live 视图从内存映射取，详情页从后端段落取）。@param {string} meetingId 会议 id。@param {string} segmentId 段落 id。@returns {{text:string, start_ms:number, speaker:string}|null} */
function segmentInfoFor(meetingId, segmentId) {
  if (activeView === 'live' && meetingId === breviaClient?.state.meeting?.id) {
    const segment = liveSegmentData.get(segmentId);
    return segment
      ? { ...segment, text: transcriptPolish.liveText({ ...segment, id: segmentId }) }
      : null;
  }
  const segment = displayedSegmentFor(meetingId, segmentId);
  return segment
    ? {
        text:
          uiData.detail.transcriptVersion === 'polished'
            ? (uiData.detail.polishedTranscript.find((row) => row.segmentId === segmentId)?.text ??
              segment.text)
            : segment.text,
        start_ms: segment.start_ms,
        speaker: segment.speaker,
        speaker_name: segment.speaker_name,
      }
    : null;
}
function displayedSegmentFor(meetingId, segmentId) {
  const d = uiData.detail;
  if (currentMeetingDetail?.id === meetingId && d.transcriptVersion === 'archive')
    return d.archivedTranscript.rows.find((item) => item.id === segmentId);
  return detailSegmentFor(meetingId, segmentId, d.hasRefined && d.transcriptVersion === 'original');
}
function detailSegmentFor(meetingId, segmentId, original = false) {
  if (currentMeetingDetail?.id !== meetingId) return;
  if (original) {
    const originalSegments =
      currentMeetingDetail.original_segments ||
      currentMeetingDetail.segments?.filter((item) => item.version === 'live');
    return originalSegments?.find((item) => item.id === segmentId);
  }
  return (currentMeetingDetail.current_segments || currentMeetingDetail.segments)?.find(
    (item) => item.id === segmentId,
  );
}
let segmentPlayback;
let segmentPlaybackTimer;
function syncSegmentPlaybackButtons() {
  document.querySelectorAll('[data-segment-tool="play"]').forEach((button) => {
    const playing = Boolean(
      segmentPlayback &&
        segmentPlayback.meetingId === currentMeetingDetail?.id &&
        button.closest('[data-segment-id]')?.dataset.segmentId === segmentPlayback.segmentId,
    );
    if (button.getAttribute('aria-pressed') === String(playing)) return;
    button.setAttribute('aria-pressed', String(playing));
    button.title = t(playing ? '暂停播放' : '播放此段');
    button.setAttribute('aria-label', button.title);
    button.innerHTML = interfaceIcon(playing ? 'pause' : 'play');
  });
}
function clearSegmentPlayback(pause = false) {
  clearTimeout(segmentPlaybackTimer);
  segmentPlayback = undefined;
  if (pause) playerAudio.pause();
  syncSegmentPlaybackButtons();
}
/** timeupdate 频率不足以守住短句边界；按播放速度补充定时检查。 */
function checkSegmentPlayback() {
  clearTimeout(segmentPlaybackTimer);
  const clip = segmentPlayback;
  if (!clip) return;
  if (clip.meetingId !== currentMeetingDetail?.id || clip.src !== playerAudio.src) {
    clearSegmentPlayback();
    return;
  }
  // 跳转期间 WebKit 可能仍报告上一段的播放位置。
  if (playerAudio.seeking || clip.initialSeek) return;
  if (playerAudio.currentTime >= clip.end) {
    clearSegmentPlayback(true);
    return;
  }
  if (!playerAudio.paused && playerAudio.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA) {
    const remaining = ((clip.end - playerAudio.currentTime) * 1000) / playerAudio.playbackRate;
    segmentPlaybackTimer = setTimeout(checkSegmentPlayback, Math.max(16, Math.min(120, remaining)));
  }
}
async function playTranscriptSegment(meetingId, segmentId, source) {
  if (segmentPlayback?.meetingId === meetingId && segmentPlayback.segmentId === segmentId) {
    clearSegmentPlayback(true);
    return;
  }
  const segment = source || displayedSegmentFor(meetingId, segmentId);
  if (!segment) return;
  if (!playerAudio.getAttribute('src')) {
    showToast(t('这场会议没有可播放的录音'));
    return;
  }
  const start = Math.max(0, Number(segment.start_ms) / 1000);
  const end = Math.min(
    Number(segment.end_ms) / 1000,
    Number.isFinite(playerAudio.duration) ? playerAudio.duration : Infinity,
  );
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return;
  clearSegmentPlayback();
  const clip = {
    meetingId,
    segmentId,
    start,
    end,
    src: playerAudio.src,
    initialSeek: Math.abs(playerAudio.currentTime - start) > 0.001 || playerAudio.seeking,
  };
  segmentPlayback = clip;
  try {
    if (clip.initialSeek) {
      playerAudio.currentTime = start;
      clip.initialSeek =
        playerAudio.seeking || playerAudio.readyState === HTMLMediaElement.HAVE_NOTHING;
    }
    progress.value = start;
    followPlaybackTranscript = true;
    renderPlayerTime();
    if (!clip.initialSeek) syncPlaybackTranscript();
    syncSegmentPlaybackButtons();
    if (playerAudio.paused) await playerAudio.play();
    if (segmentPlayback === clip) checkSegmentPlayback();
  } catch (error) {
    if (segmentPlayback !== clip) return;
    clearSegmentPlayback();
    showToast(userFacingError(error.message), undefined, 'error');
  }
}
playerAudio.addEventListener('timeupdate', checkSegmentPlayback);
playerAudio.addEventListener('ratechange', checkSegmentPlayback);
playerAudio.addEventListener('playing', () => {
  if (segmentPlayback && !playerAudio.seeking) segmentPlayback.initialSeek = false;
  checkSegmentPlayback();
});
playerAudio.addEventListener('pause', () => {
  if (playerAudio.paused) clearSegmentPlayback();
});
playerAudio.addEventListener('ended', () => clearSegmentPlayback());
playerAudio.addEventListener('error', () => {
  if (!segmentPlayback) return;
  clearSegmentPlayback(true);
  showToast(t('这场会议没有可播放的录音'), undefined, 'error');
});
playerAudio.addEventListener('emptied', () => {
  if (!playerAudio.getAttribute('src') || segmentPlayback?.src !== playerAudio.src)
    clearSegmentPlayback();
});
playerAudio.addEventListener('seeking', () => {
  if (!segmentPlayback?.initialSeek) clearSegmentPlayback();
});
playerAudio.addEventListener('seeked', () => {
  if (playerAudio.seeking || !segmentPlayback) return;
  segmentPlayback.initialSeek = false;
  checkSegmentPlayback();
});
const segmentTranslationRequests = new Map();
const transcriptTranslationRequests = new Set();
const liveTranslationRequests = new Map();
const translationWaiters = new Map();
function isMeetingTranslationPending(meetingId) {
  return (
    transcriptTranslationRequests.has(meetingId) ||
    liveTranslationRequests.has(meetingId) ||
    [...segmentTranslationRequests.values()].some((item) => item.meeting_id === meetingId)
  );
}
function isSegmentTranslationPending(meetingId, segmentId) {
  return (
    transcriptTranslationRequests.has(meetingId) ||
    liveTranslationRequests.has(meetingId) ||
    segmentTranslationRequests.has(JSON.stringify([meetingId, segmentId]))
  );
}
function notifyTranslationSettled(meetingId) {
  const waiters = translationWaiters.get(meetingId);
  translationWaiters.delete(meetingId);
  waiters?.forEach((resolve) => resolve());
}
/** 后台翻译等待同会议任务完成；获闸后再读取原文及目标语言。 */
async function acquireTranscriptTranslation(meetingId) {
  while (isMeetingTranslationPending(meetingId)) {
    await new Promise((resolve) => {
      const waiters = translationWaiters.get(meetingId) || [];
      waiters.push(resolve);
      translationWaiters.set(meetingId, waiters);
    });
  }
  transcriptTranslationRequests.add(meetingId);
  syncDetailTranslationPending(meetingId);
}
function releaseTranscriptTranslation(meetingId) {
  transcriptTranslationRequests.delete(meetingId);
  syncDetailTranslationPending(meetingId);
  notifyTranslationSettled(meetingId);
}
function syncDetailTranslationPending(meetingId) {
  if (currentMeetingDetail?.id !== meetingId) return;
  uiData.detail.translationPending = isMeetingTranslationPending(meetingId);
  for (const key of ['transcript', 'originalTranscript', 'refinedTranscript']) {
    uiData.detail[key]?.forEach((item) => {
      item.translationPending = isSegmentTranslationPending(meetingId, item.segmentId);
    });
  }
  document
    .querySelectorAll('.final-transcript [data-segment-tool="translate"]')
    .forEach((button) => {
      const segmentId = button.closest('[data-segment-id]')?.dataset.segmentId;
      const pending = isSegmentTranslationPending(meetingId, segmentId);
      button.disabled = pending;
      button.setAttribute('aria-busy', String(pending));
      button.title = t(pending ? '正在翻译字幕' : '翻译');
      button.setAttribute('aria-label', button.title);
    });
  document
    .querySelectorAll('[data-detail-translation-toggle], [data-detail-translation]')
    .forEach((button) => {
      button.disabled = uiData.detail.translationPending;
    });
}
/** 只合并仍匹配原文版本的译文，保留当前编辑器、滚动位置及另一场会议。 */
function applySegmentTranslation(meetingId, snapshot, result) {
  const current = detailSegmentFor(meetingId, snapshot.id);
  const sameSource = (segment) =>
    segment?.text === snapshot.text &&
    segment?.version === snapshot.version &&
    segment?.revision === snapshot.revision;
  if (
    !sameSource(current) ||
    result?.cancelled ||
    result?.meeting_id !== meetingId ||
    result?.segment_id !== snapshot.id ||
    typeof result.translation !== 'string'
  )
    return;
  for (const key of ['segments', 'current_segments', 'original_segments']) {
    currentMeetingDetail[key]
      ?.filter((item) => item.id === snapshot.id && sameSource(item))
      .forEach((item) => {
        item.translation = result.translation;
      });
  }
  if (currentMeetingDetail.correction?.stale_translations) {
    currentMeetingDetail.correction.stale_translations =
      currentMeetingDetail.correction.stale_translations.filter((id) => id !== snapshot.id);
  }
  for (const key of ['transcript', 'originalTranscript', 'refinedTranscript']) {
    uiData.detail[key]
      ?.filter((item) => item.segmentId === snapshot.id && sameSource(item))
      .forEach((item) => {
        item.translation = result.translation;
        item.translationStale = false;
      });
  }
  // 当前段的异步译文可能在切到旧稿以后才到达，不能写到同 ID 的历史行上。
  if (isHistoricalTranscript(uiData.detail)) return;
  document
    .querySelectorAll(
      `.final-transcript [data-segment-id="${CSS.escape(snapshot.id)}"] .segment-copy`,
    )
    .forEach((copy) => {
      if (
        copy.querySelector('textarea') ||
        copy.querySelector('p:not(.translation)')?.textContent !== snapshot.text
      )
        return;
      let line = copy.querySelector('.translation');
      if (!line) {
        line = document.createElement('p');
        copy.append(line);
      }
      line.className = 'translation';
      line.textContent = result.translation;
    });
  if (uiData.detail.transcriptSearch && detailActiveTab === 'transcript') filterDetailTranscript();
}
async function translateTranscriptSegment(meetingId, segmentId, targetLanguage) {
  const segment = detailSegmentFor(meetingId, segmentId);
  const key = JSON.stringify([meetingId, segmentId]);
  if (
    !segment ||
    !targetLanguage ||
    !window.brevia?.translation ||
    transcriptTranslationRequests.has(meetingId) ||
    liveTranslationRequests.has(meetingId) ||
    segmentTranslationRequests.has(key)
  )
    return;
  const snapshot = { ...segment, meeting_id: meetingId };
  segmentTranslationRequests.set(key, snapshot);
  syncDetailTranslationPending(meetingId);
  try {
    const result = await generateSegmentTranslation(snapshot, targetLanguage);
    applySegmentTranslation(meetingId, snapshot, result);
  } catch (error) {
    if (currentMeetingDetail?.id === meetingId)
      showToast(`${t('翻译失败')}: ${userFacingError(error.message)}`, undefined, 'error');
  } finally {
    segmentTranslationRequests.delete(key);
    syncDetailTranslationPending(meetingId);
    notifyTranslationSettled(meetingId);
  }
}
const segmentTranslationMenu = document.createElement('div');
let segmentTranslationAnchor;
segmentTranslationMenu.className = 'meeting-popover meeting-menu segment-translation-menu';
segmentTranslationMenu.hidden = true;
segmentTranslationMenu.setAttribute('popover', 'auto');
segmentTranslationMenu.setAttribute('role', 'menu');
document.body.append(segmentTranslationMenu);
segmentTranslationMenu.addEventListener('toggle', () => {
  if (segmentTranslationMenu.matches(':popover-open')) return;
  segmentTranslationAnchor?.closest('.segment')?.classList.remove('has-segment-menu');
  segmentTranslationAnchor = undefined;
  segmentTranslationMenu.hidden = true;
  segmentTranslationMenu.onclick = null;
  segmentTranslationMenu.onkeydown = null;
});
function openSegmentTranslation(meetingId, segmentId, anchor) {
  if (isSegmentTranslationPending(meetingId, segmentId)) return;
  closeMeetingPopovers();
  if (uiData.detail.translationTarget) {
    void translateTranscriptSegment(meetingId, segmentId, uiData.detail.translationTarget);
    return;
  }
  segmentTranslationMenu.setAttribute('aria-label', t('翻译'));
  segmentTranslationAnchor = anchor;
  segmentTranslationMenu.innerHTML = BreviaI18n.languageOptions(locale, t)
    .slice(1)
    .map(
      ([code, name]) =>
        `<button type="button" role="menuitem" data-segment-language="${escapeHtml(code)}">${escapeHtml(name)}</button>`,
    )
    .join('');
  segmentTranslationMenu.onclick = (event) => {
    const choice = event.target.closest('[data-segment-language]');
    if (
      !choice ||
      currentMeetingDetail?.id !== meetingId ||
      isSegmentTranslationPending(meetingId, segmentId)
    )
      return;
    closeMeetingPopovers();
    anchor.focus({ preventScroll: true });
    uiData.detail.translationTarget = choice.dataset.segmentLanguage;
    void translateTranscriptSegment(meetingId, segmentId, choice.dataset.segmentLanguage);
  };
  segmentTranslationMenu.onkeydown = (event) => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const buttons = [...segmentTranslationMenu.querySelectorAll('button')];
    const index = buttons.indexOf(document.activeElement);
    buttons[
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? buttons.length - 1
          : (index + (event.key === 'ArrowUp' ? -1 : 1) + buttons.length) % buttons.length
    ]?.focus();
  };
  anchor.closest('.segment')?.classList.add('has-segment-menu');
  segmentTranslationMenu.hidden = false;
  segmentTranslationMenu.showPopover();
  positionFloating(segmentTranslationMenu, anchor, ['bottom-end', 'top-end']);
  focusForKeyboard(segmentTranslationMenu.querySelector('button'));
}
segmentContextMenu.addEventListener('keydown', (event) => {
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
  event.preventDefault();
  const buttons = [...segmentContextMenu.querySelectorAll('button')];
  const index = buttons.indexOf(document.activeElement);
  buttons[
    event.key === 'Home'
      ? 0
      : event.key === 'End'
        ? buttons.length - 1
        : (index + (event.key === 'ArrowUp' ? -1 : 1) + buttons.length) % buttons.length
  ]?.focus();
});
segmentContextMenu.addEventListener('click', async (event) => {
  const personItem = event.target.closest('[data-context-person]');
  if (personItem) {
    const person =
      currentMeetingDetail?.id === contextMeetingId &&
      document.querySelector(
        `.view.active [data-segment-id="${CSS.escape(contextSegmentId)}"] [data-speaker-menu]`,
      );
    const trigger = segmentContextReturnFocus;
    closeSegmentContextMenu();
    if (person?.dataset?.speakerMenu === personItem.dataset.contextPerson)
      openSpeakerMenu(person, trigger);
    return;
  }
  if (event.target.closest('[data-mark-segment-speaker]')) {
    const meetingId = contextMeetingId,
      segmentId = contextSegmentId,
      anchor = segmentContextReturnFocus;
    closeSegmentContextMenu();
    if (anchor?.isConnected) void openSegmentSpeakerPicker(meetingId, segmentId, anchor);
    return;
  }

  if (event.target.closest('[data-add-segment-note]')) {
    const info = contextSegment;
    const meetingId = contextMeetingId;
    closeSegmentContextMenu();
    if (info) {
      appendTextToActiveNotes(info.text, meetingId);
      showToast(t('已加入笔记'), undefined, 'success');
    } else showToast(t('无法获取字幕内容'));
    return;
  }
  if (event.target.closest('[data-open-segment-profile-menu]')) {
    const meetingId = contextMeetingId,
      segmentId = contextSegmentId;
    closeSegmentContextMenu();
    void openSegmentProfilePanel(meetingId, segmentId);
  }
});
const segmentSpeakerPicker = document.createElement('div');
segmentSpeakerPicker.className = 'meeting-popover segment-speaker-picker';
segmentSpeakerPicker.setAttribute('popover', 'auto');
segmentSpeakerPicker.setAttribute('role', 'dialog');
document.body.append(segmentSpeakerPicker);
function closeMeetingPopovers() {
  segmentSpeakerDraft = undefined;
  document
    .querySelectorAll('.meeting-popover:popover-open')
    .forEach((popover) => popover.hidePopover());
  document
    .querySelectorAll('.has-segment-menu')
    .forEach((row) => row.classList.remove('has-segment-menu'));
}
function isDefaultSegmentSpeakerName(name) {
  return /^(?:spk|speaker|说话人|話者|화자|hablante|orador|locuteur|intervenant|sprecher|говорящий|спикер)\d+$/i.test(
    name.replace(/[\s_-]+/g, ''),
  );
}
// 只同步身份，保留正文选区、翻译和滚动位置。
function updateLiveSpeaker(meetingId, segment) {
  if (!segment || breviaClient?.state.meeting?.id !== meetingId) return;
  const data = liveSegmentData.get(segment.id);
  const element = liveSegments.get(segment.id);
  if (!data || !element) return;
  const name = formatSpeakerName({
    id: segment.speaker,
    name: segment.speaker_name || segment.speaker,
  });
  let label = element.querySelector('.segment-speaker');
  if (!label) {
    label = document.createElement('button');
    label.type = 'button';
    label.className = 'segment-speaker';
    element.querySelector('.segment-meta').append(label);
  }
  label.dataset.segmentSpeaker = segment.id;
  label.dataset.speaker = segment.speaker;
  label.textContent = name;
  label.title = t('标记说话人');
  label.dataset.liveSpeaker = '';
  element.querySelector('.speaker-avatar')?.remove();
  label.insertAdjacentHTML(
    'beforebegin',
    renderSpeakerAvatar({ id: segment.speaker, name }, liveSpeakerPalette),
  );
  liveSegmentData.set(segment.id, {
    ...data,
    revision: Number(segment.revision) || data.revision,
    speaker: segment.speaker,
    speaker_name: name,
  });
}
async function openSegmentSpeakerPicker(meetingId, segmentId, anchor, speakerId = null) {
  closeMeetingPopovers();
  followLiveTranscript = followPlaybackTranscript = false;
  const draft = { meetingId, segmentId, anchor, speakerId, saving: false };
  segmentSpeakerDraft = draft;
  try {
    const meeting = await window.brevia.meeting.get({ meeting_id: meetingId });
    if (segmentSpeakerDraft !== draft) return;
    if (!anchor.isConnected || !anchor.checkVisibility() || anchor.closest('[inert]')) {
      segmentSpeakerDraft = undefined;
      return;
    }
    const segment =
      (meeting.current_segments || meeting.segments).find((item) => item.id === segmentId) ||
      meeting.segments.find((item) => item.id === segmentId);
    if (!segment) throw Error(t('无法获取字幕内容'));
    const palette = meetingId === livePaletteMeetingId ? new Map(liveSpeakerPalette) : new Map();
    for (const person of meeting.speakers) speakerColor(person.id || person.name, palette);
    if (
      speakerId &&
      (speakerId !== segment.speaker ||
        !uiData.detail.transcriptEditable ||
        uiData.detail.transcriptEditing ||
        uiData.detail.refineState === 'refining')
    )
      throw Error(t('无法获取字幕内容'));
    const title = t(speakerId ? '重命名本场说话人' : '标记说话人');
    segmentSpeakerPicker.setAttribute('aria-label', title);
    draft.people = new Map(meeting.speakers.map((person) => [person.id, person.name]));
    for (const item of meeting.current_segments || meeting.segments)
      if (
        !draft.people.has(item.speaker) &&
        !(item.speaker === 'spk-1' && item.speaker_name === 'Unknown speaker')
      )
        draft.people.set(item.speaker, item.speaker_name || item.speaker);
    const people = [...draft.people].map(([id, name]) => ({
      id,
      name,
      label: formatSpeakerName({ id, name }),
    }));
    const localNames = new Set(people.map((person) => person.name));
    for (const profile of speakerProfiles) {
      if (
        !localNames.has(profile.name) &&
        profile.name.length <= 32 &&
        !isDefaultSegmentSpeakerName(profile.name)
      ) {
        people.push({ name: profile.name, label: profile.name });
        localNames.add(profile.name);
      }
    }
    const choices = speakerId
      ? `<p data-speaker-merge-hint hidden>${escapeHtml(t('合并后，本场两人的发言将归到同一人。'))}</p>`
      : `<div class="segment-speaker-options">${people
          .map((person) => {
            const ambiguous = people.some(
              (other) => other !== person && other.label === person.label,
            );
            return `<button type="button" data-segment-speaker-choice="${escapeHtml(person.label)}" data-target-id="${escapeHtml(person.id || '')}"${person.id === segment.speaker ? ' aria-current="true"' : ''}>${renderSpeakerAvatar(person, palette)}<span>${escapeHtml(person.label)}${ambiguous ? ' · ' + escapeHtml(person.id || '') : ''}</span></button>`;
          })
          .join(
            '',
          )}</div><p data-speaker-empty role="status"${people.length ? ' hidden' : ''}>${escapeHtml(t('暂无内容'))}</p><p>${escapeHtml(t('仅修改此段的说话人。'))}</p>`;
    segmentSpeakerPicker.innerHTML = `<header><h3>${escapeHtml(title)}</h3><button class="icon-button" data-close-meeting-popover type="button" aria-label="${escapeHtml(t('关闭'))}">${interfaceIcon('close')}</button></header><form><label>${escapeHtml(t('说话人名称'))}<input name="name" required value="${speakerId ? escapeHtml(formatSpeakerName(segment.speaker_name)) : ''}" maxlength="32" autocomplete="off" placeholder="${escapeHtml(t('搜索'))}" /></label>${choices}<p role="alert" hidden></p><button class="modal-action" type="submit">${escapeHtml(t('确认'))}</button></form>`;
    anchor.closest('.segment')?.classList.add('has-segment-menu');
    draft.open = true;
    segmentSpeakerPicker.showPopover();
    positionFloating(
      segmentSpeakerPicker,
      anchor,
      anchor.matches('.segment-speaker')
        ? ['right-center', 'bottom-start', 'top-start']
        : ['bottom-end', 'top-end'],
    );
    const input = segmentSpeakerPicker.querySelector('input');
    focusForKeyboard(input);
    if (speakerId) input.select();
  } catch (error) {
    if (segmentSpeakerDraft === draft) {
      segmentSpeakerDraft = undefined;
      closeMeetingPopovers();
      showToast(userFacingError(error.message), undefined, 'error');
    }
  }
}
segmentSpeakerPicker.addEventListener('input', (event) => {
  if (!event.target.matches('input[name="name"]')) return;
  event.target.setCustomValidity('');
  const name = event.target.value.trim();
  const draft = segmentSpeakerDraft;
  if (draft) draft.targetId = undefined;
  if (draft?.speakerId) {
    const matches = [...draft.people].filter(
      ([id, value]) =>
        id !== draft.speakerId &&
        (value === name || formatSpeakerName({ id, name: value }) === name),
    );
    draft.mergeTarget = matches.length === 1 ? matches[0] : null;
    segmentSpeakerPicker.querySelector('[data-speaker-merge-hint]').hidden = !draft.mergeTarget;
    segmentSpeakerPicker.querySelector('[type="submit"]').textContent = t(
      draft.mergeTarget ? '合并说话人' : '确认',
    );
    if (matches.length > 1) event.target.setCustomValidity(t('error.speaker_name_taken'));
  }
  const query = name.toLocaleLowerCase();
  const options = [...segmentSpeakerPicker.querySelectorAll('[data-segment-speaker-choice]')];
  options.forEach((option) => {
    option.hidden = !option.dataset.segmentSpeakerChoice.toLocaleLowerCase().includes(query);
  });
  const empty = segmentSpeakerPicker.querySelector('[data-speaker-empty]');
  if (empty) empty.hidden = options.some((option) => !option.hidden);
  segmentSpeakerPicker.querySelector('[role="alert"]').hidden = true;
});
segmentSpeakerPicker.addEventListener('click', (event) => {
  const choice = event.target.closest('[data-segment-speaker-choice]');
  if (!choice || segmentSpeakerDraft?.saving) return;
  segmentSpeakerDraft.targetId = choice.dataset.targetId || undefined;
  const input = segmentSpeakerPicker.querySelector('input');
  input.value = choice.dataset.segmentSpeakerChoice;
  input.setCustomValidity('');
  segmentSpeakerPicker.querySelector('form').requestSubmit();
});
function speakerPickerAnchor(draft) {
  if (!draft || draft.anchor.isConnected) return draft?.anchor;
  if (draft.anchor.closest('.summary-participants')) {
    const header = document.querySelector('.detail-head .summary-participants');
    return (
      (draft.anchor.dataset.speakerMenu &&
        header?.querySelector(`[data-speaker-menu="${CSS.escape(draft.speakerId)}"]`)) ||
      header?.querySelector('[data-summary-participants-toggle]')
    );
  }
  const row = document.querySelector(
    `.view.active [data-segment-id="${CSS.escape(draft.segmentId)}"]`,
  );
  return (
    row?.querySelector(
      draft.speakerId || draft.anchor.matches('[data-speaker-menu]')
        ? '[data-speaker-menu]'
        : '[data-live-speaker], [data-segment-tool="speaker"]',
    ) || finalTranscript.querySelector('[data-clear-speaker-filter]')
  );
}
segmentSpeakerPicker.addEventListener('submit', async (event) => {
  event.preventDefault();
  const draft = segmentSpeakerDraft;
  if (!draft || draft.saving) return;
  const input = segmentSpeakerPicker.querySelector('input');
  const name = input.value.trim();
  if (!name || (!draft.mergeTarget && !draft.targetId && isDefaultSegmentSpeakerName(name))) {
    input.setCustomValidity(t('请填写真实的说话人名称。'));
    input.reportValidity();
    return;
  }
  draft.saving = true;
  segmentSpeakerPicker.querySelectorAll('button, input').forEach((control) => {
    control.disabled = true;
  });
  try {
    const meeting = draft.speakerId
      ? await window.brevia.speaker.rename({
          meeting_id: draft.meetingId,
          speaker_id: draft.speakerId,
          name: draft.mergeTarget?.[1] ?? name,
          merge_target_id: draft.mergeTarget?.[0],
          locked: true,
          meeting_only: true,
        })
      : await window.brevia.segment.speaker({
          meeting_id: draft.meetingId,
          segment_id: draft.segmentId,
          name: draft.people.get(draft.targetId) ?? name,
          target_speaker_id: draft.targetId,
        });
    if (currentMeetingDetail?.id === meeting.id) {
      if (draft.mergeTarget && uiData.detail.transcriptSpeaker === draft.speakerId)
        uiData.detail.transcriptSpeaker = draft.mergeTarget[0];
      applyBackendDetail(meeting);
    }
    if (breviaClient?.state.meeting?.id === meeting.id) {
      breviaClient.state.meeting.speakers = meeting.speakers;
      updateLiveSpeaker(
        meeting.id,
        (meeting.current_segments || meeting.segments || []).find(
          (segment) => segment.id === draft.segmentId,
        ),
      );
    }
    if (segmentSpeakerDraft === draft) {
      closeMeetingPopovers();
      speakerPickerAnchor(draft)?.focus({ preventScroll: true });
      showToast(t('已保存'), undefined, 'success');
    }
  } catch (error) {
    if (segmentSpeakerDraft === draft) {
      const message = segmentSpeakerPicker.querySelector('[role="alert"]');
      message.textContent = userFacingError(error.message);
      message.hidden = false;
    }
  } finally {
    if (segmentSpeakerDraft === draft) {
      draft.saving = false;
      segmentSpeakerPicker.querySelectorAll('button, input').forEach((control) => {
        control.disabled = false;
      });
    }
  }
});
document.addEventListener(
  'toggle',
  (event) => {
    if (!event.target.matches('.meeting-popover')) return;
    const open = event.newState === 'open';
    event.target
      .closest('.summary-participants')
      ?.querySelector('[data-summary-participants-toggle]')
      ?.setAttribute('aria-expanded', String(open));
    if (
      event.target === segmentSpeakerPicker &&
      !open &&
      (!segmentSpeakerDraft || segmentSpeakerDraft.open)
    ) {
      segmentSpeakerDraft = undefined;
      document
        .querySelectorAll('.has-segment-menu')
        .forEach((row) => row.classList.remove('has-segment-menu'));
    }
  },
  true,
);
document.addEventListener('click', (event) => {
  if (event.target.closest('[data-close-meeting-popover]')) {
    const popover = event.target.closest('[popover]');
    const anchor =
      popover === segmentSpeakerPicker
        ? speakerPickerAnchor(segmentSpeakerDraft)
        : popover
            .closest('.summary-participants')
            ?.querySelector('[data-summary-participants-toggle]');
    popover.hidePopover();
    anchor?.focus({ preventScroll: true });
    return;
  }
  const toggle = event.target.closest('[data-summary-participants-toggle]');
  if (!toggle) return;
  const popover = toggle.closest('.summary-participants').querySelector('[popover]');
  if (popover.matches(':popover-open')) {
    popover.hidePopover();
    return;
  }
  closeMeetingPopovers();
  popover.showPopover();
  toggle.setAttribute('aria-expanded', 'true');
  positionFloating(popover, toggle, ['bottom-end', 'top-end']);
  if (event.detail === 0)
    popover.querySelector('.summary-participant-list button')?.focus({ preventScroll: true });
});
const speakerMenu = document.createElement('div');
speakerMenu.className = 'meeting-popover speaker-action-menu';
speakerMenu.setAttribute('popover', 'auto');
speakerMenu.setAttribute('role', 'menu');
let speakerMenuAnchor, speakerMenuReturnFocus;
function openSpeakerMenu(anchor, trigger = anchor) {
  if (!anchor.isConnected || !currentMeetingDetail) return;
  if (speakerMenu.matches(':popover-open')) speakerMenu.hidePopover();
  const id = anchor.dataset.speakerMenu;
  const d = uiData.detail;
  const canFilter = detailTranscriptEntries(d).some((entry) => entry.speaker?.id === id);
  const canRename =
    canFilter &&
    d.transcriptEditable &&
    !d.transcriptEditing &&
    d.refineState !== 'refining' &&
    !isHistoricalTranscript(d);
  speakerMenuAnchor = anchor;
  speakerMenuReturnFocus = trigger;
  anchor.setAttribute('aria-expanded', 'true');
  speakerMenu.setAttribute('aria-label', anchor.title);
  speakerMenu.innerHTML = `<button type="button" role="menuitem" data-filter-person${canFilter ? '' : ' disabled'}>${interfaceIcon('list')}${escapeHtml(t('只看此人发言'))}</button>${anchor.closest('[data-segment-id]') ? `<button type="button" role="menuitem" data-rename-segment${canRename ? '' : ' disabled'}>${interfaceIcon('edit')}${escapeHtml(t('修改此句说话人'))}</button>` : ''}<button type="button" role="menuitem" data-rename-person${canRename ? '' : ' disabled'}>${interfaceIcon('edit')}${escapeHtml(t('重命名本场说话人'))}</button>`;
  (anchor.closest('.summary-participants-popover') || document.body).append(speakerMenu);
  speakerMenu.showPopover();
  positionFloating(speakerMenu, trigger, ['bottom-start', 'top-start']);
  speakerMenu.querySelector('button:not(:disabled)')?.focus({ preventScroll: true });
}
for (const type of ['click', 'contextmenu']) {
  document.addEventListener(type, (event) => {
    const anchor = event.target.closest('#detail-view [data-speaker-menu]');
    if (anchor) {
      event.preventDefault();
      openSpeakerMenu(anchor);
    }
  });
}
speakerMenu.addEventListener('beforetoggle', (event) => {
  if (event.newState !== 'closed') return;
  speakerMenuAnchor?.setAttribute('aria-expanded', 'false');
  speakerMenuAnchor = speakerMenuReturnFocus = undefined;
});
speakerMenu.addEventListener('keydown', (event) => {
  const buttons = [...speakerMenu.querySelectorAll('button:not(:disabled)')];
  if (!buttons.length || !['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
  event.preventDefault();
  const i = buttons.indexOf(document.activeElement);
  buttons[
    event.key === 'Home'
      ? 0
      : event.key === 'End'
        ? buttons.length - 1
        : (i + (event.key === 'ArrowUp' ? -1 : 1) + buttons.length) % buttons.length
  ].focus();
});
speakerMenu.addEventListener('click', (event) => {
  const anchor = speakerMenuAnchor;
  if (!anchor?.isConnected || !event.target.closest('button:not(:disabled)')) return;
  const id = anchor.dataset.speakerMenu;
  const d = uiData.detail;
  if (event.target.closest('[data-rename-segment]')) {
    const row = anchor.closest('[data-segment-id]');
    if (row) void openSegmentSpeakerPicker(currentMeetingDetail.id, row.dataset.segmentId, anchor);
    return;
  }
  if (event.target.closest('[data-rename-person]')) {
    const source = anchor.closest('[data-segment-id]')?.dataset.segmentId;
    const entry = d.transcript.find(
      (item) => item.speaker?.id === id && (!source || item.segmentId === source),
    );
    const reference = anchor.closest('.summary-participants-popover')
      ? anchor.closest('.summary-participants').querySelector('[data-summary-participants-toggle]')
      : anchor;
    if (entry)
      void openSegmentSpeakerPicker(currentMeetingDetail.id, entry.segmentId, reference, id);
    return;
  }
  closeMeetingPopovers();
  if (!switchDetailDocument('transcript')) return;
  d.transcriptSpeaker = id;
  renderMeetingDetail();
  finalTranscript.querySelector('[data-clear-speaker-filter]')?.focus({ preventScroll: true });
});
window.addEventListener('resize', closeMeetingPopovers);
document.addEventListener('pointerdown', (event) => {
  if (
    segmentSpeakerDraft &&
    !segmentSpeakerDraft.open &&
    !event.target.closest('.segment-tools, .segment-context-menu')
  )
    closeMeetingPopovers();
});
document.addEventListener(
  'scroll',
  (event) => {
    if (!event.target.closest?.('.meeting-popover')) closeMeetingPopovers();
  },
  true,
);
const segmentProfilePanel = document.createElement('aside');
segmentProfilePanel.className = 'segment-profile-panel';
segmentProfilePanel.hidden = true;
segmentProfilePanel.setAttribute('aria-label', t('添加到声纹库'));
let segmentProfileDraft;
let segmentProfileReturnFocus;
const segmentProfileAudio = new Audio();
let segmentProfilePreviewTimer;
let segmentProfileMotion;
playerAudio.addEventListener('play', () => segmentProfileAudio.pause());
function closeSegmentProfilePanel(force = false) {
  if (segmentProfileDraft?.saving && !force) return;
  const { transform, opacity } =
    force || segmentProfilePanel.hidden ? {} : getComputedStyle(segmentProfilePanel);
  segmentProfileMotion?.cancel();
  clearTimeout(segmentProfilePreviewTimer);
  if (segmentProfileAudio.hasAttribute('src')) {
    segmentProfileAudio.pause();
    segmentProfileAudio.removeAttribute('src');
    segmentProfileAudio.load();
  }
  segmentProfileDraft = undefined;
  segmentProfilePanel.inert = true;
  const complete = () => {
    segmentProfilePanel.hidden = true;
    segmentProfilePanel.parentElement?.classList.remove('has-segment-profile');
    document
      .querySelectorAll('.is-profile-source')
      .forEach((e) => e.classList.remove('is-profile-source'));
    if (segmentProfileReturnFocus?.isConnected)
      segmentProfileReturnFocus.focus({ preventScroll: true });
    segmentProfileReturnFocus = undefined;
  };
  if (force || segmentProfilePanel.hidden) {
    complete();
    return;
  }
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  segmentProfileMotion = segmentProfilePanel.animate(
    [
      { transform, opacity },
      { transform: reduced ? 'none' : 'translateX(100%)', opacity: 0 },
    ],
    { duration: reduced ? 80 : 160, easing: 'ease-in' },
  );
  segmentProfileMotion.finished.then(complete, () => {});
}
function renderSegmentProfilePanel() {
  const draft = segmentProfileDraft;
  if (!draft) return;
  segmentProfilePanel.parentElement
    ?.querySelectorAll('[data-segment-id]')
    .forEach((row) =>
      row.classList.toggle('is-profile-source', row.dataset.segmentId === draft.segmentId),
    );
  const { segment, profileId, create, saving, success, error } = draft;
  const profile = speakerProfiles.find((item) => item.id === profileId);
  const name =
    success?.name || (create ? draft.name.trim() : profile && speakerProfileName(profile)) || '';
  const e = escapeHtml;
  const scope = t('本段说话人将标记为「{name}」。').replace('{name}', name);
  const limits = advancedSettings?.settings?.voice_profiles;
  const isFull = (item) =>
    item &&
    limits &&
    (item.sample_count >= limits.max_samples ||
      item.duration_ms + segment.end_ms - segment.start_ms > limits.max_total_seconds * 1000);
  const profiles = speakerProfiles
    .map((item) => {
      const full = isFull(item);
      return `<label class="segment-profile-person"${saving ? ' inert' : ''}><input type="radio" name="segment-profile" value="${e(item.id)}"${profileId === item.id ? ' checked' : ''}${full ? ' disabled' : ''} />${interfaceIcon('person')}<span><b>${e(speakerProfileName(item))}</b><small>${item.sample_count} ${e((speakerProfileCopy[locale] || speakerProfileCopy.en).samples)}${full ? ` · ${e(t('已达上限'))}` : ''}</small></span></label>`;
    })
    .join('');
  segmentProfilePanel.innerHTML = `<header><h2>${e(t('添加到声纹库'))}</h2><button class="icon-button" data-close-segment-profile type="button" aria-label="${e(t('关闭'))}"${saving ? ' disabled' : ''}>${interfaceIcon('close')}</button></header><div class="segment-profile-body">${success ? `<div class="segment-profile-success" role="status">${interfaceIcon('check')}<h3>${e(t('已添加到「{name}」').replace('{name}', name))}</h3><p>${e(scope)}</p></div>` : ''}<div class="segment-profile-source"><small>${e(draft.title)} · ${e(formatMeetingTime(segment.start_ms))} — ${e(formatMeetingTime(segment.end_ms))}</small><blockquote>${e(segment.text)}</blockquote><div class="segment-profile-audio"><button class="icon-button" data-preview-segment-profile type="button" aria-label="${e(t('播放录音'))}"${!draft.url || saving ? ' disabled' : ''}>${interfaceIcon('play')}</button><input type="range" data-segment-profile-seek min="${segment.start_ms / 1000}" max="${segment.end_ms / 1000}" step=".01" value="${segment.start_ms / 1000}" aria-label="${e(t('播放进度'))}"${!draft.url ? ' disabled' : ''}/><time>${e(formatMeetingTime(segment.end_ms - segment.start_ms))}</time></div></div>${success ? `<button class="secondary" data-view-segment-profile type="button">${e(t('查看声纹'))}</button>` : `<p class="segment-profile-hint">${e(t('请试听，确认片段中只有这位说话人。'))}</p><section class="segment-profile-choice">${create ? `<button class="text-button" data-existing-segment-profile type="button"${saving ? ' disabled' : ''}>${interfaceIcon('back')}${e(t('返回已有声纹'))}</button><h3>${e(t('新增声纹'))}</h3><form data-create-segment-profile><label>${e(t('声纹名称'))}<input name="name" maxlength="32" required autocomplete="off" value="${e(draft.name)}"${saving ? ' disabled' : ''}/></label><p>${e(t('这段录音将作为首个声音样本。'))}</p></form>` : `<h3>${e(t('添加到谁的声纹？'))}</h3><label class="search">${interfaceIcon('search')}<input type="search" data-segment-profile-search placeholder="${e(t('搜索'))}" aria-label="${e(t('搜索'))}" value="${e(draft.search)}"${saving ? ' disabled' : ''}/></label><div class="segment-profile-people">${profiles || `<p>${e(t('暂无已注册声纹'))}</p>`}</div><p data-segment-profile-empty hidden>${e(t('暂无内容'))}</p><button class="text-button" data-new-segment-profile type="button"${saving ? ' disabled' : ''}>${interfaceIcon('plus')}${e(t('新增声纹'))}</button>`}</section>`}<p class="segment-profile-error" role="alert"${error ? '' : ' hidden'}>${e(error || '')}</p></div><footer>${!success ? `<p data-segment-profile-scope>${name ? e(scope) : ''}</p>` : ''}<div>${success ? `<button class="modal-action" data-close-segment-profile type="button">${e(t('返回逐字稿'))}</button>` : `<button class="secondary" data-close-segment-profile type="button"${saving ? ' disabled' : ''}>${e(t('取消'))}</button><button class="modal-action" data-save-segment-profile type="button"${saving || !draft.url || !name || (!create && isFull(profile)) ? ' disabled' : ''}>${e(saving ? t('正在添加…') : create ? t('创建并添加') : t('添加到「{name}」').replace('{name}', name))}</button>`}</div></footer>`;
  filterSegmentProfiles();
}
function filterSegmentProfiles() {
  if (!segmentProfileDraft) return;
  const query = segmentProfileDraft.search.toLocaleLowerCase();
  const rows = [...segmentProfilePanel.querySelectorAll('.segment-profile-person')];
  rows.forEach((row) => {
    row.hidden = !row.textContent.toLocaleLowerCase().includes(query);
  });
  const empty = segmentProfilePanel.querySelector('[data-segment-profile-empty]');
  if (empty) empty.hidden = !rows.length || rows.some((row) => !row.hidden);
}
async function openSegmentProfilePanel(meetingId, segmentId, anchor) {
  if (segmentProfileDraft?.saving) return;
  closeSegmentProfilePanel(true);
  const layout = document.querySelector(activeView === 'live' ? '.live-layout' : '.detail-layout');
  const draft = { meetingId, segmentId, name: '', search: '', create: false, saving: false };
  segmentProfileDraft = draft;
  segmentProfileReturnFocus =
    anchor ||
    [...layout.querySelectorAll('[data-segment-id]')]
      .find((row) => row.dataset.segmentId === segmentId)
      ?.querySelector('[data-segment-actions]') ||
    document.activeElement;
  try {
    const [meeting, settings] = await Promise.all([
      window.brevia.meeting.get({ meeting_id: meetingId }),
      window.brevia.advancedSettings.get(),
    ]);
    if (segmentProfileDraft !== draft) return;
    advancedSettings = settings;
    const segment = meeting.segments.find((item) => item.id === segmentId);
    const path = meeting.audio?.playback?.[segment?.track] || meetingPlaybackPath(meeting);
    if (!segment || !path || !(segment.end_ms > segment.start_ms)) throw Error(t('未找到录音文件'));
    draft.segment = segment;
    draft.title = meeting.title || t('会议库');
    speakerProfiles = await window.brevia.speakerProfile.list();
    if (segmentProfileDraft !== draft) return;
    draft.profileId = segment.profile_id;
    draft.url = await window.brevia.audioUrl(path);
    if (segmentProfileDraft !== draft) return;
    playerAudio.pause();
    segmentProfileAudio.src = draft.url;
    layout.append(segmentProfilePanel);
    layout.classList.add('has-segment-profile');
    segmentProfilePanel.hidden = false;
    segmentProfilePanel.inert = false;
    layout
      .querySelectorAll('[data-segment-id]')
      .forEach((row) =>
        row.classList.toggle('is-profile-source', row.dataset.segmentId === segmentId),
      );
    renderSegmentProfilePanel();
    focusForKeyboard(
      segmentProfilePanel.querySelector('input[name=name], [data-segment-profile-search]'),
    );
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    segmentProfileMotion = segmentProfilePanel.animate(
      [
        { transform: reduced ? 'none' : 'translateX(100%)', opacity: 0 },
        { transform: 'none', opacity: 1 },
      ],
      { duration: reduced ? 80 : 240, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' },
    );
  } catch (error) {
    if (segmentProfileDraft === draft) {
      closeSegmentProfilePanel();
      showToast(userFacingError(error.message), undefined, 'error');
    }
  }
}
async function saveSegmentProfile() {
  const draft = segmentProfileDraft;
  if (!draft || draft.saving || !draft.url) return;
  const name = draft.create
    ? draft.name.trim()
    : speakerProfileName(speakerProfiles.find((p) => p.id === draft.profileId) || {});
  if (!name) return;
  if (
    draft.create &&
    speakerProfiles.some(
      (p) => speakerProfileName(p).toLocaleLowerCase() === name.toLocaleLowerCase(),
    )
  ) {
    draft.error = t('已有同名声纹，请选择已有声纹。');
    renderSegmentProfilePanel();
    return;
  }
  draft.saving = true;
  draft.error = '';
  segmentProfileAudio.pause();
  renderSegmentProfilePanel();
  try {
    const payload = { meeting_id: draft.meetingId, segment_id: draft.segmentId };
    const meeting = await (draft.create
      ? window.brevia.segment.speaker({ ...payload, name, enroll: true })
      : window.brevia.segment.addProfileSample({ ...payload, profile_id: draft.profileId }));
    const profiles = await window.brevia.speakerProfile.list();
    speakerProfiles = profiles;
    if (meeting && currentMeetingDetail?.id === meeting.id) applyBackendDetail(meeting);
    if (meeting)
      updateLiveSpeaker(
        meeting.id,
        (meeting.current_segments || meeting.segments || []).find(
          (segment) => segment.id === draft.segmentId,
        ),
      );
    if (segmentProfileDraft !== draft) return;
    draft.success = profiles.find((p) =>
      draft.create ? p.name === name : p.id === draft.profileId,
    );
    if (!draft.success?.sample_count) throw Error(t('无法提取声音样本，请选择清晰的单人语音。'));
    draft.profileId = draft.success.id;
  } catch (error) {
    draft.success = undefined;
    draft.error = t(userFacingError(error.message));
  } finally {
    if (segmentProfileDraft === draft) {
      draft.saving = false;
      renderSegmentProfilePanel();
    }
  }
}
segmentProfilePanel.addEventListener('click', (event) => {
  if (event.target.closest('[data-close-segment-profile]')) closeSegmentProfilePanel();
  if (event.target.closest('[data-new-segment-profile], [data-existing-segment-profile]')) {
    if (segmentProfileDraft.saving) return;
    segmentProfileDraft.create = Boolean(event.target.closest('[data-new-segment-profile]'));
    segmentProfileDraft.error = '';
    renderSegmentProfilePanel();
  }
  if (event.target.closest('[data-save-segment-profile]')) void saveSegmentProfile();
  if (event.target.closest('[data-view-segment-profile]')) {
    expandedSpeakerProfileId = segmentProfileDraft.profileId;
    closeSegmentProfilePanel();
    void openModal('speaker-profiles');
  }
  if (event.target.closest('[data-preview-segment-profile]')) {
    const draft = segmentProfileDraft;
    const { segment } = draft;
    if (!segmentProfileAudio.paused) segmentProfileAudio.pause();
    else {
      playerAudio.pause();
      if (
        segmentProfileAudio.currentTime < segment.start_ms / 1000 ||
        segmentProfileAudio.currentTime >= segment.end_ms / 1000
      )
        segmentProfileAudio.currentTime = segment.start_ms / 1000;
      segmentProfileAudio.play().catch((error) => {
        if (segmentProfileDraft === draft) {
          segmentProfileDraft.error = userFacingError(error.message);
          renderSegmentProfilePanel();
        }
      });
    }
  }
});
segmentProfilePanel.addEventListener('input', (event) => {
  const draft = segmentProfileDraft;
  if (!draft || draft.saving) return;
  if (event.target.matches('[data-segment-profile-search]')) {
    draft.search = event.target.value;
    filterSegmentProfiles();
  }
  if (event.target.matches('input[name=name]')) {
    draft.name = event.target.value;
    draft.error = '';
    segmentProfilePanel.querySelector('.segment-profile-error').hidden = true;
    const submit = segmentProfilePanel.querySelector('[data-save-segment-profile]');
    submit.disabled = !draft.name.trim();
    segmentProfilePanel.querySelector('[data-segment-profile-scope]').textContent =
      draft.name.trim()
        ? t('本段说话人将标记为「{name}」。').replace('{name}', draft.name.trim())
        : '';
  }
  if (event.target.matches('[data-segment-profile-seek]'))
    segmentProfileAudio.currentTime = Math.min(
      draft.segment.end_ms / 1000,
      Math.max(draft.segment.start_ms / 1000, Number(event.target.value)),
    );
});
segmentProfilePanel.addEventListener('change', (event) => {
  if (
    event.target.name === 'segment-profile' &&
    segmentProfileDraft &&
    !segmentProfileDraft.saving
  ) {
    segmentProfileDraft.profileId = event.target.value;
    renderSegmentProfilePanel();
    segmentProfilePanel.querySelector('input[name=segment-profile]:checked')?.focus();
  }
});
segmentProfilePanel.addEventListener('submit', (event) => {
  event.preventDefault();
  void saveSegmentProfile();
});
segmentProfileAudio.addEventListener('loadedmetadata', () => {
  if (segmentProfileDraft?.segment)
    segmentProfileAudio.currentTime = segmentProfileDraft.segment.start_ms / 1000;
});
function scheduleSegmentProfilePreview() {
  clearTimeout(segmentProfilePreviewTimer);
  if (!segmentProfileAudio.paused && segmentProfileDraft?.segment)
    segmentProfilePreviewTimer = setTimeout(
      () => segmentProfileAudio.pause(),
      Math.max(0, segmentProfileDraft.segment.end_ms / 1000 - segmentProfileAudio.currentTime) *
        1000,
    );
}
segmentProfileAudio.addEventListener('seeked', scheduleSegmentProfilePreview);
segmentProfileAudio.addEventListener('timeupdate', () => {
  const draft = segmentProfileDraft;
  if (!draft?.segment) return;
  if (segmentProfileAudio.currentTime >= draft.segment.end_ms / 1000) segmentProfileAudio.pause();
  const slider = segmentProfilePanel.querySelector('[data-segment-profile-seek]');
  if (slider) slider.value = Math.min(draft.segment.end_ms / 1000, segmentProfileAudio.currentTime);
});
for (const type of ['play', 'pause', 'ended'])
  segmentProfileAudio.addEventListener(type, () => {
    scheduleSegmentProfilePreview();
    const button = segmentProfilePanel.querySelector('[data-preview-segment-profile]');
    if (button) {
      button.innerHTML = interfaceIcon(segmentProfileAudio.paused ? 'play' : 'pause');
      button.setAttribute('aria-label', t(segmentProfileAudio.paused ? '播放录音' : '暂停播放'));
    }
  });
segmentProfileAudio.addEventListener('error', () => {
  if (segmentProfileDraft && segmentProfileAudio.hasAttribute('src')) {
    segmentProfileDraft.error = t('未找到录音文件');
    renderSegmentProfilePanel();
  }
});
document.addEventListener(
  'keydown',
  (event) => {
    if (
      event.key === 'Escape' &&
      (segmentSpeakerDraft || document.querySelector('.meeting-popover:popover-open'))
    ) {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (speakerMenu.matches(':popover-open')) {
        const trigger = speakerMenuReturnFocus;
        speakerMenu.hidePopover();
        trigger?.focus({ preventScroll: true });
        return;
      }
      const anchor =
        speakerPickerAnchor(segmentSpeakerDraft) ||
        (segmentTranslationMenu.matches(':popover-open') ? segmentTranslationAnchor : null) ||
        document.querySelector('[data-summary-participants-toggle][aria-expanded="true"]');
      closeMeetingPopovers();
      if (anchor?.isConnected) anchor.focus({ preventScroll: true });
      return;
    }
    if (event.key === 'Escape' && !segmentContextMenu.hidden) {
      event.preventDefault();
      event.stopImmediatePropagation();
      const trigger = segmentContextReturnFocus;
      closeSegmentContextMenu();
      if (trigger?.isConnected) trigger.focus();
      return;
    }
    if (event.key === 'Escape' && settingsModal.hidden && !segmentProfilePanel.hidden) {
      event.preventDefault();
      event.stopImmediatePropagation();
      closeSegmentProfilePanel();
    }
  },
  true,
);
document.addEventListener('click', (event) => {
  const button = event.target.closest('[data-segment-actions], [data-segment-tool]');
  if (!button) return;
  event.stopPropagation();
  hidePageTooltip();
  const row = button.closest('.segment[data-segment-id]');
  const meetingId =
    activeView === 'live' ? breviaClient?.state.meeting?.id : currentMeetingDetail?.id;
  if (!meetingId || !row) return;
  const segmentId = row.dataset.segmentId;
  const info = segmentInfoFor(meetingId, segmentId);
  if (button.dataset.segmentTool === 'play') {
    closeMeetingPopovers();
    void playTranscriptSegment(meetingId, segmentId);
  } else if (button.dataset.segmentTool === 'translate') {
    openSegmentTranslation(meetingId, segmentId, button);
  } else if (button.dataset.segmentTool === 'speaker') {
    void openSegmentSpeakerPicker(meetingId, segmentId, button);
  } else if (button.dataset.segmentTool === 'profile') {
    closeMeetingPopovers();
    void openSegmentProfilePanel(meetingId, segmentId, button);
  } else if (button.dataset.segmentTool === 'highlight') {
    addSubtitleHighlight(info, meetingId);
  } else if (button.dataset.segmentTool === 'note') {
    closeMeetingPopovers();
    if (info) {
      appendTextToActiveNotes(info.text, meetingId);
      showToast(t('已加入笔记'), undefined, 'success');
    } else showToast(t('无法获取字幕内容'));
  } else {
    closeMeetingPopovers();
    const rect = button.getBoundingClientRect();
    openSegmentContextMenu(meetingId, segmentId, rect.left, rect.bottom, info);
  }
});
finalTranscript.addEventListener('contextmenu', (event) => {
  if (event.target.closest('[data-speaker-menu]')) return;
  const segment = event.target.closest('[data-segment-id]');
  if (!segment || !currentMeetingDetail) return;
  event.preventDefault();
  openSegmentContextMenu(
    currentMeetingDetail.id,
    segment.dataset.segmentId,
    event.clientX,
    event.clientY,
    segmentInfoFor(currentMeetingDetail.id, segment.dataset.segmentId),
  );
});
document.addEventListener('mousedown', (event) => {
  if (!segmentContextMenu.hidden && !segmentContextMenu.contains(event.target))
    closeSegmentContextMenu();
});
/** 读取精修菜单中的固定说话人数；空或无效返回 undefined（自动识别）。@returns {number|undefined} */
function refineNumSpeakers() {
  const input = document.querySelector('[data-refine-num-speakers]');
  const parsed = Number(String(input?.value ?? '').trim());
  return Number.isInteger(parsed) && parsed > 0 ? parsed : undefined;
}
/** 所有 UI 精修入口共用占用状态，包括模型下载后的自动重试。 */
async function requestRefinement(payload) {
  if (refinementBusyMeetingId) throw new Error(t('error.tasks.running'));
  refinementBusyMeetingId = payload.meeting_id;
  const refresh = () => {
    if (currentMeetingDetail?.id === payload.meeting_id || !detailIsEditing())
      renderMeetingDetail();
  };
  try {
    refresh();
    return await window.brevia.meeting.refine(payload);
  } finally {
    refinementBusyMeetingId = null;
    meetingTabs.releaseIfClosed(payload.meeting_id);
    refresh();
    void resumeReadyModelTasks();
  }
}
/** 触发会后精修并同步字幕面板状态。
 * @param {number} [numSpeakers] 固定说话人数。
 * @param {string} [modelId] 只在用户于精修菜单里显式改过模型时传入。
 * @param {object} [imported] 导入和当前展示的会议可能不同。
 * @returns {void} */
const startRefinement = (numSpeakers, modelId, imported) => {
  const meetingId = imported?.id ?? currentMeetingDetail?.id;
  if (!window.brevia?.meeting?.refine || !meetingId) return;
  if (refinementBusyMeetingId) {
    showToast(t('error.tasks.running'));
    return;
  }
  if (currentMeetingDetail?.id === meetingId) uiData.detail.refineState = 'refining';
  void requestRefinement({
    meeting_id: meetingId,
    language: (imported ? imported.language : uiData.detail.language) || 'auto',
    ...(numSpeakers ? { num_speakers: numSpeakers } : {}),
    // 没点名时保留后端「模型不可用就回落到该语言默认模型」的既有行为；点了名就要用点名
    // 的那个（后端对显式点名的模型不做静默替换，缺文件时回 model_required 走下载队列）。
    ...(modelId ? { refined_model_id: modelId } : {}),
  }).catch((error) => {
    if (currentMeetingDetail?.id === meetingId) {
      uiData.detail.refineState = 'idle';
      renderMeetingDetail();
    }
    if (refinementCard.dataset.meetingId === meetingId) hideRefinementProgress();
    showToast(error.message, undefined, 'error');
  });
};
/** 用户在这次精修里显式选过的模型；没选过返回 undefined，让后端自己选。@returns {string|undefined} */
function pinnedRefineModel() {
  return uiData.detail.refinedModelPinned ? uiData.detail.refinedModelId : undefined;
}
/** 会议是否已有逐句人工修改。@returns {boolean} 有则为真。 */
function meetingHasUserEdits() {
  return Boolean(
    currentMeetingDetail?.segments?.some(
      (segment) => segment.user_edited || segment.version === 'user',
    ),
  );
}
/** 按菜单里的选择发起精修。
 *
 * 人工修改依赖段落 id；即使不换模型，VAD 或人数变化也可能重新分段。
 * @param {number} [numSpeakers] 固定说话人数。@returns {void} */
function refineWithSelectedModel(numSpeakers) {
  const modelId = pinnedRefineModel();
  if (meetingHasUserEdits()) {
    openConfirmation(
      t('重新精修'),
      t(
        '该会议已有逐句修改。重新精修可能改变分段，使这些修改不再出现在当前逐字稿中。原稿仍保存在本机历史数据中。',
      ),
      () => startRefinement(numSpeakers, modelId),
    );
    return;
  }
  startRefinement(numSpeakers, modelId);
}
/** 以受限并发映射一批任务，返回与 Promise.allSettled 同形的结果数组。
 *
 * 批量翻译 / 批量删除若一次性打出全部请求，千段会议会把本地模型与后端队列压垮。
 * 用固定并发闸把在途请求数压到 limit 以内，同时保留「逐条成功/失败」的 settle 语义。
 * @template T
 * @param {Iterable<T>} items 待处理项。
 * @param {number} limit 最大并发数。
 * @param {(item: T, index: number) => Promise<any>} worker 单项处理函数。
 * @returns {Promise<Array<{status: 'fulfilled', value: any} | {status: 'rejected', reason: any}>>} */
async function mapWithConcurrency(items, limit, worker) {
  const list = [...items];
  const results = new Array(list.length);
  let cursor = 0;
  const runner = async () => {
    while (cursor < list.length) {
      const index = cursor;
      cursor += 1;
      try {
        results[index] = { status: 'fulfilled', value: await worker(list[index], index) };
      } catch (reason) {
        results[index] = { status: 'rejected', reason };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, list.length)) }, runner));
  return results;
}
/** 调用内置模型翻译一条已确认字幕。 */
async function generateSegmentTranslation(
  payload,
  targetLanguage,
  scenario = promptSettings.scenario('translation', payload.meeting_id),
) {
  if (!targetLanguage) return;
  return window.brevia.translation.generate({
    meeting_id: payload.meeting_id,
    scenario,
    segment_id: payload.segment_id || payload.id,
    segment: {
      text: payload.text,
      start_ms: payload.start_ms,
      end_ms: payload.end_ms,
      speaker: payload.speaker,
      track: payload.track,
      revision: payload.revision || 0,
    },
    target_language: targetLanguage,
    consent: true,
  });
}
/** 将当前最新字幕翻译为指定语言；精修和手工编辑版本优先。 */
async function translateLatestTranscript(targetLanguage, meeting = currentMeetingDetail) {
  const segments = meeting && latestTranscriptSegments(meeting).segments;
  if (
    !meeting ||
    !targetLanguage ||
    !segments?.length ||
    !window.brevia?.translation ||
    isMeetingTranslationPending(meeting.id)
  )
    return;
  // 全文请求会写回会议的目标语言，不能与同会议的单句请求交错。
  transcriptTranslationRequests.add(meeting.id);
  syncDetailTranslationPending(meeting.id);
  if (meeting.id === currentMeetingDetail?.id) {
    uiData.detail.translationTarget = targetLanguage;
    uiData.detail.translationPending = true;
    renderMeetingDetail();
  }
  try {
    let completed = 0;
    showTranslationProgress(completed, segments.length, targetLanguage, meeting.id);
    const scenario = promptSettings.scenario('translation', meeting.id);
    const results = await mapWithConcurrency(segments, 4, async (segment) => {
      try {
        return await generateSegmentTranslation(segment, targetLanguage, scenario);
      } finally {
        showTranslationProgress(++completed, segments.length, targetLanguage, meeting.id);
      }
    });
    const failure = results.find((result) => result.status === 'rejected');
    if (failure) showToast(`${t('翻译失败')}: ${failure.reason.message}`, undefined, 'error');
    const refreshed = await window.brevia.meeting.get({ meeting_id: meeting.id });
    applyCorrectionMeeting(refreshed);
  } catch (error) {
    showToast(`${t('翻译失败')}: ${error.message}`, undefined, 'error');
  } finally {
    releaseTranscriptTranslation(meeting.id);
  }
}
/** 精修完成后等待旧译文落盘，再按最新目标语言翻译当前稿。 */
async function translateRefinedTranscript(
  meetingId,
  scenario = promptSettings.scenario('translation', meetingId),
) {
  await acquireTranscriptTranslation(meetingId);
  try {
    const meeting = await window.brevia.meeting.get({ meeting_id: meetingId });
    if (!meeting.target_language) return;
    const results = await mapWithConcurrency(
      latestTranscriptSegments(meeting).segments,
      4,
      (segment) =>
        generateSegmentTranslation(
          { ...segment, meeting_id: meetingId },
          meeting.target_language,
          scenario,
        ),
    );
    const failure = results.find((result) => result.status === 'rejected');
    if (failure) showToast(`${t('翻译失败')}: ${failure.reason.message}`, undefined, 'error');
    const refreshed = await window.brevia.meeting.get({ meeting_id: meetingId });
    applyCorrectionMeeting(refreshed);
  } catch (error) {
    showToast(`${t('翻译失败')}: ${error.message}`, undefined, 'error');
  } finally {
    releaseTranscriptTranslation(meetingId);
  }
}
/** 实时同语言字幕可并行；遇到回看或精修翻译则等待，并重新读取当前稿。 */
async function translateSettledTranscriptSegment(payload, targetLanguage) {
  const meetingId = payload.meeting_id;
  if (!meetingId || !targetLanguage) return;
  // 等待期间用户可能关闭标签或切换模板。保留本次指令，字幕内容和目标语言仍取最新值。
  const scenario = promptSettings.scenario('translation', meetingId);
  const active = liveTranslationRequests.get(meetingId);
  const conflicting =
    transcriptTranslationRequests.has(meetingId) ||
    [...segmentTranslationRequests.values()].some((item) => item.meeting_id === meetingId) ||
    (active && active.targetLanguage !== targetLanguage);
  if (conflicting) {
    await acquireTranscriptTranslation(meetingId);
    try {
      const meeting = await window.brevia.meeting.get({ meeting_id: meetingId });
      const segment = latestTranscriptSegments(meeting).segments.find(
        (item) => item.id === payload.segment_id,
      );
      const currentTarget =
        meetingActive && breviaClient?.state.meeting?.id === meetingId
          ? liveConfig.target_language
          : meeting.target_language;
      // 精修改写了分段时，不用旧事件的 fallback 原文重新创建过期字幕。
      if (segment && currentTarget)
        await generateSegmentTranslation(
          { ...segment, meeting_id: meetingId },
          currentTarget,
          scenario,
        );
    } finally {
      releaseTranscriptTranslation(meetingId);
    }
    return;
  }
  const batch = active || { targetLanguage, count: 0 };
  batch.count++;
  liveTranslationRequests.set(meetingId, batch);
  syncDetailTranslationPending(meetingId);
  try {
    await generateSegmentTranslation(payload, targetLanguage, scenario);
  } finally {
    if (--batch.count === 0) liveTranslationRequests.delete(meetingId);
    syncDetailTranslationPending(meetingId);
    notifyTranslationSettled(meetingId);
  }
}
/** 保存字幕编辑态下的逐句修正：只提交真正改动的段落，写入后端用户版本。@returns {Promise<void>} */
async function saveDetailTranscriptEdits() {
  const meeting = currentMeetingDetail;
  const d = uiData.detail;
  if (!meeting || !d.transcriptEditing || d.transcriptSaveState === 'saving') return;
  const original = new Map(
    (latestTranscriptSegments(meeting).segments || []).map((segment) => [
      segment.id,
      String(segment.text).trim(),
    ]),
  );
  const edits = [];
  d.transcriptErrors = {};
  for (const [segmentId, value] of Object.entries(d.transcriptDraft || {})) {
    const text = String(value).trim();
    if (!text || text.length > 4000) {
      d.transcriptErrors[segmentId] = t(!text ? '字幕内容不能为空' : '保存失败');
      renderMeetingDetail();
      document.querySelector(`[data-segment-text="${CSS.escape(segmentId)}"]`)?.focus();
      return;
    }
    if (!original.has(segmentId)) {
      d.transcriptSaveState = 'failed';
      renderMeetingDetail();
      showToast(t('保存失败，修改仍保留'), undefined, 'error');
      return;
    }
    if (text !== original.get(segmentId)) {
      const base = d.transcriptEditEntries?.find((entry) => entry.segmentId === segmentId);
      edits.push({
        segment_id: segmentId,
        text,
        ...(base
          ? { expected: { text: base.text, version: base.version, revision: base.revision } }
          : {}),
      });
    }
  }
  if (!edits.length) {
    d.transcriptEditing = false;
    d.transcriptDraft = {};
    d.transcriptSaveState = 'saved';
    renderMeetingDetail();
    return;
  }
  d.transcriptSaveState = 'saving';
  renderMeetingDetail();
  try {
    if (!window.brevia?.segment?.saveText) throw new Error(t('保存失败'));
    const updated = await window.brevia.segment.saveText({
      meeting_id: meeting.id,
      segments: edits,
    });
    if (!updated || updated.id !== meeting.id) throw new Error(t('保存失败'));
    if (currentMeetingDetail?.id !== meeting.id) return;
    d.transcriptEditing = false;
    d.transcriptDraft = {};
    d.transcriptSaveState = 'saved';
    detailActiveTab = 'transcript';
    applyBackendDetail(updated);
    showToast(t('字幕已保存'), undefined, 'success');
  } catch (error) {
    if (currentMeetingDetail?.id !== meeting.id) return;
    d.transcriptSaveState = 'failed';
    renderMeetingDetail();
    showToast(`${t('保存失败')}: ${error.message}`, undefined, 'error');
  }
}
finalTranscript.addEventListener('input', (event) => {
  const field = event.target.closest('[data-segment-text]');
  if (!field || uiData.detail.transcriptSaveState === 'saving') return;
  const d = uiData.detail;
  d.transcriptDraft ||= {};
  d.transcriptDraft[field.dataset.segmentText] = field.value;
  d.transcriptErrors = {};
  const original = new Map(
    (latestTranscriptSegments(currentMeetingDetail).segments || []).map((segment) => [
      segment.id,
      String(segment.text).trim(),
    ]),
  );
  d.transcriptSaveState = Object.entries(d.transcriptDraft).some(
    ([id, text]) => String(text).trim() !== original.get(id),
  )
    ? 'dirty'
    : 'unchanged';
  finalTranscript.querySelector('.detail-content-header').outerHTML = renderDetailTabbar();
  field
    .closest('.segment-copy')
    .classList.toggle(
      'is-modified',
      String(field.value).trim() !== original.get(field.dataset.segmentText),
    );
  const copy = field.closest('.segment-copy');
  const translationLabel = copy.querySelector('.translation > span');
  if (translationLabel)
    translationLabel.textContent = t(
      copy.classList.contains('is-modified') ? '译文（未更新）' : '翻译',
    );
  let marker = copy.querySelector('.segment-modified-state');
  if (copy.classList.contains('is-modified') && !marker) {
    marker = document.createElement('small');
    marker.className = 'segment-modified-state';
    marker.textContent = t('已修改');
    copy.prepend(marker);
  } else if (!copy.classList.contains('is-modified')) marker?.remove();
  field.removeAttribute('aria-invalid');
  finalTranscript.querySelectorAll('.segment-edit-error').forEach((element) => element.remove());
  resizeTranscriptField(field);
});
finalTranscript.addEventListener('click', async (event) => {
  // 点击字幕段的时间戳/说话人区域 → 定位播放该段。
  const segmentMeta = event.target.closest('.segment-meta');
  if (
    segmentMeta &&
    !event.target.closest(
      '[data-speaker-menu], [data-segment-tool], .segment-tools, .polish-original',
    )
  ) {
    const start = Number(segmentMeta.closest('.segment')?.dataset.start);
    if (Number.isFinite(start)) {
      clearSegmentPlayback();
      followPlaybackTranscript = true;
      playerAudio.currentTime = start;
      progress.value = start;
      renderPlayerTime();
      syncPlaybackTranscript();
      return;
    }
  }
  const editNotes = event.target.closest('[data-edit-notes]');
  if (editNotes) {
    detailNotesBeforeEdit = uiData.detail.notes;
    uiData.detail.notesEditing = true;
    renderMeetingDetail();
    return;
  }
  const notesCancel = event.target.closest('[data-notes-cancel]');
  if (notesCancel) {
    uiData.detail.notes = detailNotesBeforeEdit;
    uiData.detail.notesEditing = false;
    uiData.detail.notesSaveState = 'saved';
    // 取消后必然回到「我的笔记」只读态，编辑按钮始终可见；
    // 防止任何并发刷新把激活 tab 带到别处后编辑入口消失。
    detailActiveTab = 'notes';
    renderMeetingDetail();
    return;
  }
  const notesSave = event.target.closest('[data-notes-save]');
  if (notesSave) {
    const meetingId = currentMeetingDetail?.id;
    const notes = detailNotesEditor ? detailNotesEditor.getMarkdown() : uiData.detail.notes;
    if (uiData.detail.notesSaveState === 'saving') return;
    uiData.detail.notesSaveState = 'saving';
    document.querySelector('[data-notes-save-status]').innerHTML = renderSaveState('saving');
    const cancel = document.querySelector('[data-notes-cancel]');
    notesSave.disabled = true;
    cancel.disabled = true;
    try {
      await persistNotes(meetingId, notes, detailNotesBeforeEdit);
      if (currentMeetingDetail?.id !== meetingId) return;
      detailNotesBeforeEdit = notes;
      currentMeetingDetail.notes = notes;
      if (uiData.detail.notesEditing && detailNotesEditor?.getMarkdown() !== notes) {
        uiData.detail.notesSaveState = 'dirty';
        finalTranscript.querySelector('.detail-content-header').outerHTML = renderDetailTabbar();
        return;
      }
      uiData.detail.notes = notes;
      uiData.detail.notesEditing = false;
      uiData.detail.notesSaveState = 'saved';
      detailActiveTab = 'notes';
      renderMeetingDetail();
    } catch (error) {
      if (currentMeetingDetail?.id === meetingId && uiData.detail.notesEditing) {
        uiData.detail.notesSaveState = 'failed';
        finalTranscript.querySelector('.detail-content-header').outerHTML = renderDetailTabbar();
        notesSave.textContent = t('重试');
        notesSave.setAttribute('aria-label', t('重试'));
        notesSave.title = t('重试');
      }
      if (meetingId && (error.detail || error.message).includes('电脑笔记已更新')) {
        void confirmDesktopNoteConflict(
          meetingId,
          notes,
          () =>
            currentMeetingDetail?.id === meetingId &&
            uiData.detail.notesEditing &&
            detailNotesEditor?.getMarkdown() === notes,
          () => {
            currentMeetingDetail.notes = uiData.detail.notes = notes;
            uiData.detail.notesEditing = false;
            uiData.detail.notesSaveState = 'saved';
            renderMeetingDetail();
          },
        ).catch((failure) => showToast(failure.message, undefined, 'error'));
      }
      showToast(error.message, undefined, 'error');
    } finally {
      notesSave.disabled = false;
      cancel.disabled = false;
    }
    return;
  }
  const editTranscript = event.target.closest('[data-edit-transcript]');
  if (editTranscript) {
    const d = uiData.detail;
    d.transcriptEditEntries = (
      d.hasRefined && d.transcriptVersion !== 'original'
        ? d.refinedTranscript
        : d.originalTranscript || d.transcript
    ).map((entry) => ({ ...entry }));
    uiData.detail.transcriptEditing = true;
    uiData.detail.transcriptSaveState = 'unchanged';
    uiData.detail.transcriptErrors = {};
    uiData.detail.transcriptDraft = {};
    detailActiveTab = 'transcript';
    renderMeetingDetail();
    focusForKeyboard(finalTranscript.querySelector('[data-segment-text]'));
    return;
  }
  const transcriptCancel = event.target.closest('[data-transcript-cancel]');
  if (transcriptCancel) {
    if (uiData.detail.transcriptSaveState === 'saving') return;
    uiData.detail.transcriptSaveState = 'saved';
    uiData.detail.transcriptEditing = false;
    uiData.detail.transcriptDraft = {};
    // 与笔记编辑一致：结束编辑必然回到被编辑的面板，避免动作作用在看不见的视图上。
    detailActiveTab = 'transcript';
    renderMeetingDetail();
    return;
  }
  const transcriptSave = event.target.closest('[data-transcript-save]');
  if (transcriptSave) {
    void saveDetailTranscriptEdits();
    return;
  }
  const detailTranslationToggle = event.target.closest('[data-detail-translation-toggle]');
  if (detailTranslationToggle) {
    const options = detailTranslationToggle.nextElementSibling;
    const opening = options.hidden;
    if (opening) finalTranscript.querySelector('.refine-menu:popover-open')?.hidePopover();
    options.hidden = !opening;
    detailTranslationToggle.setAttribute('aria-expanded', String(opening));
    if (opening) {
      promptSettings.mountPicker(options, 'translation', currentMeetingDetail?.id);
      positionFloating(options, detailTranslationToggle, ['bottom-end', 'top-end']);
    }
    return;
  }
  const detailTranslation = event.target.closest('[data-detail-translation]');
  if (detailTranslation) {
    detailTranslation.closest('.detail-translation-menu').hidden = true;
    void translateLatestTranscript(detailTranslation.dataset.detailTranslation);
    return;
  }
  const refineDismiss = event.target.closest('.refine-menu [data-dismiss]');
  if (refineDismiss) {
    refineDismiss.closest('.refine-menu').hidePopover();
    return;
  }
  const refineLanguageToggle = event.target.closest('.refine-menu [data-flow-select-toggle]');
  if (refineLanguageToggle) {
    const options = refineLanguageToggle.parentElement.querySelector('.flow-select-options');
    const opening = options.hidden;
    // 精修菜单里有「会议语言」和「识别模型」两个下拉：展开一个要收起另一个。
    if (opening) {
      refineLanguageToggle
        .closest('.refine-menu')
        ?.querySelectorAll('.flow-select-options')
        .forEach((other) => {
          if (other !== options) other.hidden = true;
        });
    }
    options.hidden = !opening;
    fitFlowSelectOptions(options, refineLanguageToggle);
    refineLanguageToggle.setAttribute('aria-expanded', String(opening));
    return;
  }
  const refineLanguageChoice = event.target.closest('[data-flow-select-choice="refine-language"]');
  if (refineLanguageChoice) {
    const select = refineLanguageChoice.closest('.flow-select');
    select.querySelector('input').value = refineLanguageChoice.dataset.value;
    select.querySelector('.flow-select-toggle').firstChild.nodeValue =
      refineLanguageChoice.textContent;
    select.querySelector('.flow-select-options').hidden = true;
    select.querySelector('.flow-select-toggle').setAttribute('aria-expanded', 'false');
    // 选择写进详情状态：否则后台刷新会用会议语言把用户刚选的精修语言覆盖回去。
    uiData.detail.language = refineLanguageChoice.dataset.value;
    // 语言与识别模型是联动的：换语言后候选会变，仍支持新语言的选择保留，否则回到该语言的
    // 默认模型（与准备页同一套规则），并就地替换模型行，免得用户还要重开菜单。
    const candidates = refinedModelOptions(uiData.detail.language);
    uiData.detail.refinedModelOptions = candidates;
    if (!candidates.some(([id]) => id === uiData.detail.refinedModelId)) {
      uiData.detail.refinedModelId = defaultRefinedModelId(uiData.detail.language);
      uiData.detail.refinedModelPinned = false;
    }
    const modelRow = select.closest('.refine-menu')?.querySelector('[data-refine-model-row]');
    if (modelRow)
      modelRow.outerHTML = renderRefineModelRow(candidates, uiData.detail.refinedModelId);
    return;
  }
  const refineModelChoice = event.target.closest('[data-flow-select-choice="refine-model"]');
  if (refineModelChoice) {
    const select = refineModelChoice.closest('.flow-select');
    select.querySelector('input').value = refineModelChoice.dataset.value;
    // 用 data-label 而不是 textContent：模型选项还带「推荐」角标，textContent 会把角标
    // 也拼进按钮文案。
    select.querySelector('.flow-select-toggle').firstChild.nodeValue =
      refineModelChoice.dataset.label;
    select.querySelector('.flow-select-options').hidden = true;
    select.querySelector('.flow-select-toggle').setAttribute('aria-expanded', 'false');
    // 只记录选择；未安装的模型到点「开始/重新精修」时才下载（见 refineWithSelectedModel）。
    uiData.detail.refinedModelId = refineModelChoice.dataset.value;
    uiData.detail.refinedModelPinned = true;
    return;
  }
  const more = event.target.closest('[data-refine-more]');
  if (more) {
    event.preventDefault();
    const menu = more.parentElement.querySelector('.refine-menu');
    if (menu.matches(':popover-open')) return menu.hidePopover();
    for (const other of finalTranscript.querySelectorAll('.detail-translation-menu'))
      other.hidden = true;
    for (const toggle of finalTranscript.querySelectorAll('[data-detail-translation-toggle]'))
      toggle.setAttribute('aria-expanded', 'false');
    more.popoverTargetElement = menu;
    menu.onbeforetoggle = (event) => {
      const open = event.newState === 'open';
      more.setAttribute('aria-expanded', String(open));
      if (open) return;
      menu.querySelectorAll('.flow-select-options').forEach((list) => (list.hidden = true));
      menu
        .querySelectorAll('[data-flow-select-toggle]')
        .forEach((button) => button.setAttribute('aria-expanded', 'false'));
    };
    menu.showPopover({ source: more });
    const input = menu.querySelector('[data-refine-num-speakers]');
    const numSpeakers = currentMeetingDetail?.num_speakers;
    if (input) input.value = Number.isInteger(numSpeakers) && numSpeakers > 0 ? numSpeakers : '';
    positionFloating(menu, more, ['bottom-end', 'top-end']);
    focusForKeyboard(menu.querySelector('[data-flow-select-toggle]'));
    return;
  }
  const refineAction = event.target.closest('[data-refine-action]');
  if (refineAction) {
    const menu = refineAction.closest('.refine-menu');
    if (
      refineAction.dataset.refineAction === 'start' ||
      refineAction.dataset.refineAction === 're-refine'
    ) {
      menu?.hidePopover();
      refineWithSelectedModel(refineNumSpeakers());
      return;
    }
  }
  const tab = event.target.closest('[data-detail-tab]');
  if (!tab) return;
  switchDetailDocument(tab.dataset.detailTab);
});
// WebKit 隐藏面板时会丢失滚动位置。只恢复同一份正文，切换会议或版本后自动失效。
function switchDetailDocument(target) {
  if (correctionPanelState && correctionPanelState.scope !== target) {
    if (correctionPanelState.saving) return false;
    closeCorrectionPanel();
  }
  if (target === detailActiveTab) return true;
  finalTranscript.querySelector('.summary-template-workspace')?.dispatchEvent(new Event('cancel'));
  const transcriptBody = finalTranscript.querySelector('.transcript-body');
  const summaryBody = finalTranscript.querySelector('.summary-body');
  if (detailActiveTab === 'summary' && summaryBody && activeView === 'detail')
    summaryScrollPositions.set(summaryBody, captureSummaryPosition(summaryBody));
  if (detailActiveTab === 'transcript' && transcriptBody && activeView === 'detail')
    transcriptScrollPositions.set(transcriptBody, captureTranscriptPosition(transcriptBody));
  detailActiveTab = target;
  setDetailLayoutMode(target === 'summary' ? 'summary' : 'transcript');
  // 保留分段按钮、焦点和移动底板。编辑动作、状态与搜索工具跟随当前文档。
  const tabbar = finalTranscript.querySelector('.detail-content-header');
  if (tabbar) {
    const holder = document.createElement('div');
    holder.innerHTML = renderDetailTabbar();
    for (const tab of tabbar.querySelectorAll('[data-detail-tab]')) {
      const selected = tab.dataset.detailTab === target;
      if (tab.getAttribute('aria-selected') === String(selected)) continue;
      tab.classList.toggle('bv-tab-active', selected);
      tab.setAttribute('aria-selected', String(selected));
      tab.tabIndex = selected ? 0 : -1;
    }
    tabbar
      .querySelector('.detail-content-toolbar')
      .replaceWith(holder.querySelector('.detail-content-toolbar'));
  }
  for (const panel of finalTranscript.querySelectorAll(':scope > [data-detail-panel]')) {
    const hide = panel.dataset.detailPanel !== target;
    if (panel.hidden === hide) continue;
    BreviaMotion.cancel(panel);
    panel.hidden = hide;
  }
  updateDetailHeaderCollapse();
  if (target === 'summary') {
    restoreSummaryPosition(summaryBody, summaryScrollPositions.get(summaryBody));
    syncEvidenceReading();
  }
  if (target === 'transcript' && uiData.detail.transcriptEditing) resizeTranscriptFields();
  if (uiData.detail.transcriptSearch || !document.querySelector('.detail-search-results').hidden)
    filterDetailTranscript();
  if (target === 'transcript') {
    restoreTranscriptPosition(transcriptBody, transcriptScrollPositions.get(transcriptBody));
    if (!playerAudio.paused && followPlaybackTranscript) syncPlaybackTranscript(true);
  }
  BreviaMotion.enter(finalTranscript.querySelector(`[data-detail-panel="${target}"]`), 'tab');
  tabbar?.querySelector(`[data-detail-tab="${target}"]`)?.focus({ preventScroll: true });
  return true;
}
function filterDetailTranscript() {
  const query = String(uiData.detail.transcriptSearch || '')
    .trim()
    .toLocaleLowerCase();
  const transcript = document.querySelector('.final-transcript');
  const body = transcript.querySelector('.transcript-body');
  const matches = [];
  for (const row of body?.querySelectorAll(query ? '.segment' : '.is-search-match') || []) {
    const data = query && transcriptSearchData(row);
    const match = Boolean(data && data.text.toLocaleLowerCase().includes(query));
    row.classList.toggle('is-search-match', match);
    if (match) matches.push({ row, data });
  }
  const matched = matches.length;
  const panel = document.querySelector('.detail-search-results');
  if (!panel) return;
  const trigger = transcript.querySelector('[data-open-transcript-search]');
  panel.hidden =
    !trigger ||
    detailActiveTab !== 'transcript' ||
    (!query && trigger.getAttribute('aria-expanded') !== 'true');
  trigger?.setAttribute('aria-expanded', String(!panel.hidden));
  document.querySelector('#detail-view .notes').hidden = true;
  document.querySelectorAll('#detail-view [data-transcript-search]').forEach((input) => {
    if (input.value !== uiData.detail.transcriptSearch)
      input.value = uiData.detail.transcriptSearch || '';
  });
  panel.querySelector('[data-transcript-result-count]').textContent =
    `${t('搜索结果')} · ${matched}`;
  const list = panel.querySelector('[data-transcript-result-list]');
  if (panel.hidden) {
    list.replaceChildren();
    return;
  }
  // 连续输入时相同结果复用按钮，避免反复销毁整列节点及焦点。
  let next = list.firstElementChild;
  for (const { row, data } of matches) {
    if (!next) {
      next = document.createElement('button');
      next.setAttribute('type', 'button');
      next.className = 'transcript-search-result';
      next.append(document.createElement('span'));
      list.append(next);
    }
    const time = data.time ?? row.querySelector('time')?.textContent ?? '';
    const copy = data.copy ?? row.querySelector('.segment-copy')?.textContent ?? row.textContent;
    const stamp = next.querySelector('time');
    if (!time) stamp?.remove();
    else if (stamp?.textContent !== time) {
      const label = stamp || document.createElement('time');
      label.textContent = time;
      if (!stamp) next.prepend(label);
    }
    if (next.lastElementChild.textContent !== copy) next.lastElementChild.textContent = copy;
    transcriptResultRows.set(next, row);
    next = next.nextElementSibling;
  }
  while (next) {
    const stale = next;
    next = next.nextElementSibling;
    stale.remove();
  }
}
const transcriptResultRows = new WeakMap();
document.querySelector('[data-transcript-result-list]').addEventListener('click', (event) => {
  if (!(event.target instanceof Element)) return;
  const button = event.target.closest('.transcript-search-result');
  const row = transcriptResultRows.get(button);
  if (!row?.isConnected) return;
  revealTranscriptRow(row).scrollIntoView({ block: 'center', behavior: 'instant' });
  (row.querySelector('.segment-meta') || row).click();
});
document.querySelector('#detail-view').addEventListener('input', (event) => {
  if (!event.target.matches('[data-transcript-search]')) return;
  uiData.detail.transcriptSearch = event.target.value;
  filterDetailTranscript();
});
function closeTranscriptSearch() {
  const trigger = finalTranscript.querySelector('[data-open-transcript-search]');
  trigger?.setAttribute('aria-expanded', 'false');
  uiData.detail.transcriptSearch = '';
  filterDetailTranscript();
  trigger?.focus({ preventScroll: true });
}
document
  .querySelector('[data-close-transcript-search]')
  .addEventListener('click', closeTranscriptSearch);
document.querySelector('.detail-search-results').addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  event.preventDefault();
  event.stopPropagation();
  closeTranscriptSearch();
});
async function openSummaryHistory(trigger) {
  const menu = trigger.nextElementSibling;
  if (menu.matches(':popover-open')) return menu.hidePopover();
  const meeting = currentMeetingDetail;
  const api = window.brevia.summary;
  const rows = menu.querySelector('[data-history-rows]');
  const position = () => positionFloating(menu, trigger, ['bottom-end', 'bottom-start', 'top-end']);
  menu.onbeforetoggle = (event) =>
    trigger.setAttribute('aria-expanded', String(event.newState === 'open'));
  menu.showPopover({ source: trigger });
  position();
  BreviaMotion.enter(menu, 'menu');
  const visible = () =>
    menu.isConnected && menu.matches(':popover-open') && currentMeetingDetail === meeting;
  const request = { meeting_id: meeting.id };
  try {
    const versions = await api.history(request);
    if (!visible()) return;
    rows.replaceChildren();
    for (const { created_at, version, preview } of versions) {
      const line = preview
        .split('\n')
        .map((s) => s.trim())
        .find((s) => s && !s.startsWith('#') && s !== '—');
      const title = (line || preview)
        .replace(/^[-#* ]+/, '')
        .replace(/〔[^〕]*〕/gu, '')
        .trim();
      const row = document.createElement('div');
      row.className = 'history-entry';
      row.setAttribute('role', 'none');
      row.innerHTML = `<button type="button" role="menuitem" data-summary-version><span>${escapeHtml(title)}<time>${escapeHtml(formatTranscriptDate(new Date(created_at)))}</time></span>${interfaceIcon('chevron-right')}</button>`;
      row.firstElementChild.onclick = async () => {
        try {
          const item = await api.history({ ...request, version });
          if (!visible()) return;
          menu.hidePopover();
          const dialog = document.createElement('dialog');
          dialog.className = 'claim-edit-dialog summary-version-preview';
          const label = t('版本历史') + ' · ' + formatTranscriptDate(new Date(created_at));
          dialog.setAttribute('aria-label', label);
          dialog.innerHTML = `<strong>${escapeHtml(label)}</strong><div class="markdown-content"></div><footer><button class="secondary" type="button">${t('取消')}</button><button type="button" class="primary-action">${t('还原')}</button></footer>`;
          dialog.querySelector('.markdown-content').innerHTML = renderMarkdown(item.markdown);
          const [cancel, restore] = dialog.querySelectorAll('footer button');
          cancel.onclick = () => dialog.close();
          dialog.oncancel = (event) => {
            if (restore.disabled) event.preventDefault();
          };
          dialog.onclose = () => dialog.remove();
          restore.onclick = async () => {
            if (
              currentMeetingDetail !== meeting ||
              uiData.detail.summaryEditing ||
              summaryGeneratingMeetingId === meeting.id
            )
              return dialog.close();
            cancel.disabled = restore.disabled = true;
            try {
              const restored = await api.restore({
                ...request,
                version,
                expected_markdown: meeting.summary.data.markdown,
                document_revision: meeting.summary.data.document?.revision,
              });
              dialog.close();
              if (currentMeetingDetail?.id === meeting.id) applyBackendDetail(restored);
            } catch (error) {
              cancel.disabled = restore.disabled = false;
              showToast(userFacingError(error.detail || error.message), undefined, 'error');
            }
          };
          document.body.append(dialog);
          dialog.showModal();
        } catch (error) {
          showToast(userFacingError(error.detail || error.message), undefined, 'error');
        }
      };
      rows.append(row);
    }
    position();
    rows.querySelector('button')?.focus({ preventScroll: true });
  } catch (error) {
    if (visible()) menu.hidePopover();
    showToast(userFacingError(error.detail || error.message), undefined, 'error');
  }
}
async function openTranscriptHistory(trigger) {
  const menu = trigger.nextElementSibling;
  if (menu.matches(':popover-open')) return menu.hidePopover();
  const d = uiData.detail;
  const api = window.brevia?.meeting?.transcriptHistory;
  const meeting = currentMeetingDetail;
  const focusSelected = () => {
    const selected = menu.querySelector('[aria-checked="true"]');
    selected?.focus({ preventScroll: true });
    if (menu.scrollHeight > menu.clientHeight) selected?.scrollIntoView({ block: 'nearest' });
  };
  const position = () => positionFloating(menu, trigger, ['bottom-end', 'bottom-start', 'top-end']);
  menu.onbeforetoggle = (event) =>
    trigger.setAttribute('aria-expanded', String(event.newState === 'open'));
  menu.showPopover({ source: trigger });
  position();
  BreviaMotion.enter(menu, 'menu');
  focusSelected();
  if (!api || d.transcriptHistory || (!d.hasRefined && !d.polishCount)) return;
  try {
    const history = await api({ meeting_id: meeting.id });
    if (!menu.matches(':popover-open') || currentMeetingDetail !== meeting) return;
    const focused = menu.contains(document.activeElement)
      ? document.activeElement.dataset.transcriptVersion
      : null;
    d.transcriptHistory = history;
    menu.querySelector('[data-history-rows]').innerHTML = transcriptHistoryRows(d);
    position();
    if (focused) menu.querySelector(`[data-transcript-version="${CSS.escape(focused)}"]`)?.focus();
    else if (d.transcriptVersion === 'archive') focusSelected();
  } catch (error) {
    if (menu.matches(':popover-open'))
      showToast(userFacingError(error.detail || error.message), undefined, 'error');
  }
}
async function selectTranscriptVersion(button) {
  const d = uiData.detail;
  if (button.disabled || d.transcriptEditing) return;
  const key = button.dataset.transcriptVersion;
  const menu = button.closest('.transcript-history');
  if (menu.matches(':popover-open')) menu.hidePopover();
  const trigger = menu.previousElementSibling;
  trigger.focus({ preventScroll: true });
  if (selectedTranscriptVersion(d) === key) return;
  const meeting = currentMeetingDetail;
  let archive = null;
  if (key.startsWith('archive-')) {
    const revision = Number(key.slice(8));
    trigger.disabled = true;
    try {
      const rows = await window.brevia.meeting.transcriptHistory({
        meeting_id: meeting.id,
        revision,
      });
      if (
        !trigger.isConnected ||
        currentMeetingDetail !== meeting ||
        activeView !== 'detail' ||
        d.transcriptEditing
      )
        return;
      if (!rows.length) throw new Error(t('内容不可用'));
      const speakers = new Map(meeting.speakers.map((person) => [person.id, person.name]));
      const lookup = { current: new Map(), stale: new Set() };
      archive = {
        revision,
        rows,
        entries: rows.map((row) => {
          const entry = renderSegmentData(row, speakers, lookup);
          // 旧稿不借用当前精修模型的时间能力，仅允许有有效区间的片段回听。
          if (!(row.start_ms >= 0 && row.end_ms > row.start_ms)) entry.time = '';
          entry.replacementHighlight = '';
          entry.translationPending = false;
          return entry;
        }),
      };
    } catch (error) {
      if (trigger.isConnected)
        showToast(userFacingError(error.detail || error.message), undefined, 'error');
      return;
    } finally {
      trigger.disabled = false;
    }
  }
  if (correctionPanelState?.scope === 'transcript') {
    if (correctionPanelState.saving) return;
    closeCorrectionPanel();
  }
  showTranscriptVersion(key, archive);
}
function showTranscriptVersion(key, archive = null) {
  const d = uiData.detail;
  if (segmentPlayback) clearSegmentPlayback(true);
  d.archivedTranscript = archive;
  d.transcriptVersion = archive ? 'archive' : key;
  playbackCaptionSegmentId = undefined;
  syncPlaybackFloatingCaption();
  renderMeetingDetail();
  finalTranscript.querySelector('[data-transcript-history]')?.focus({ preventScroll: true });
}
async function deleteTranscriptVersion(button) {
  const revision = Number(button.dataset.deleteTranscriptVersion);
  const meetingId = currentMeetingDetail.id;
  const menu = button.closest('.transcript-history');
  const trigger = menu.previousElementSibling;
  if (!menu.matches(':popover-open') || trigger.disabled) return;
  menu.hidePopover();
  trigger.disabled = true;
  try {
    await window.brevia.meeting.deleteTranscriptVersion({ meeting_id: meetingId, revision });
    if (currentMeetingDetail?.id !== meetingId) return;
    const d = uiData.detail;
    if (d.transcriptHistory) {
      d.transcriptHistory.revisions = d.transcriptHistory.revisions.filter(
        (value) => value !== revision,
      );
      delete d.transcriptHistory.dates[revision];
    }
    if (d.transcriptVersion === 'archive' && d.archivedTranscript.revision === revision)
      showTranscriptVersion('refined');
    else button.closest('.history-entry').remove();
    showToast(t('已删除') + ' · ' + t('精修') + ' #' + (revision + 1));
  } catch (error) {
    showToast(userFacingError(error.detail || error.message), undefined, 'error');
  } finally {
    trigger.disabled = false;
    if (document.activeElement === document.body && trigger.isConnected) focusForKeyboard(trigger);
  }
}
finalTranscript.addEventListener('keydown', (event) => {
  const menu = event.target.closest('.transcript-history');
  if (
    !menu ||
    !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'Escape'].includes(
      event.key,
    )
  )
    return;
  event.preventDefault();
  event.stopPropagation();
  if (event.key === 'Escape') {
    menu.hidePopover();
    menu.previousElementSibling.focus({ preventScroll: true });
    return;
  }
  const row = event.target.closest('.history-entry');
  if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
    row
      ?.querySelector(
        event.key === 'ArrowRight'
          ? '[data-delete-transcript-version]'
          : '[data-transcript-version]',
      )
      ?.focus();
    return;
  }
  const options = [
    ...menu.querySelectorAll(':is([data-transcript-version],[data-summary-version]):enabled'),
  ];
  const index = options.indexOf(row?.firstElementChild);
  const next =
    event.key === 'Home'
      ? 0
      : event.key === 'End'
        ? options.length - 1
        : (index + options.length + (event.key === 'ArrowDown' ? 1 : -1)) % options.length;
  options[next]?.focus();
});
finalTranscript.addEventListener('keydown', (event) => {
  const tab = event.target.closest('[data-detail-tab]');
  if (
    !tab ||
    !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)
  )
    return;
  event.preventDefault();
  const tabs = [...finalTranscript.querySelectorAll('[role="tab"]')];
  const index =
    event.key === 'Home'
      ? 0
      : event.key === 'End'
        ? tabs.length - 1
        : (tabs.indexOf(tab) +
            (['ArrowRight', 'ArrowDown'].includes(event.key) ? 1 : -1) +
            tabs.length) %
          tabs.length;
  tabs[index].click();
});
finalTranscript.addEventListener('click', (event) => {
  if (event.target.closest('[data-clear-speaker-filter]')) {
    const id = uiData.detail.transcriptSpeaker;
    uiData.detail.transcriptSpeaker = '';
    renderMeetingDetail();
    finalTranscript
      .querySelector(`[data-speaker-menu="${CSS.escape(id)}"]`)
      ?.focus({ preventScroll: true });
    return;
  }
  const search = event.target.closest('[data-open-transcript-search]');
  if (search) {
    if (search.getAttribute('aria-expanded') === 'true') return closeTranscriptSearch();
    search.setAttribute('aria-expanded', 'true');
    filterDetailTranscript();
    document.querySelector('.detail-search-results [data-transcript-search]').focus();
    return;
  }
  const history = event.target.closest('[data-transcript-history]');
  if (history) {
    event.preventDefault();
    return void openTranscriptHistory(history);
  }
  const removeVersion = event.target.closest('[data-delete-transcript-version]');
  if (removeVersion) return void deleteTranscriptVersion(removeVersion);
  const version = event.target.closest('[data-transcript-version]');
  if (version) void selectTranscriptVersion(version);
});
document.addEventListener('click', (event) => {
  if (event.target.closest('.refine-wrap, .refine-menu, .detail-translation-action')) return;
  finalTranscript.querySelectorAll('.detail-translation-menu:not([hidden])').forEach((menu) => {
    menu.hidden = true;
  });
  finalTranscript
    .querySelectorAll('[data-detail-translation-toggle][aria-expanded="true"]')
    .forEach((button) => button.setAttribute('aria-expanded', 'false'));
});
/** 同步详情页笔记草稿；只有点击保存才提交，取消编辑不会改变数据库。 */
function updateDetailNotesDraft() {
  if (!detailNotesEditor) return;
  uiData.detail.notes = detailNotesEditor.getMarkdown(); // 即时同步，避免重建面板时丢失未保存内容
  if (uiData.detail.notesSaveState === 'saving') return;
  uiData.detail.notesSaveState = 'dirty';
  const status = document.querySelector('[data-notes-save-status]');
  if (status) status.innerHTML = renderSaveState('dirty');
}
function applyInitializationResult(result) {
  modelCatalog = result.models;
  initializeWorkspaces(result.workspaces);
  uiData.meetings = result.meetings.map(backendMeeting);
  scheduleLibraryMetrics();
  renderWorkspaceNav();
  updateHomeViewTitle();
  speakerProfiles = result.speaker_profiles || [];
  modelPaths.clear();
  result.models
    .filter((model) => model.status === 'ready' && model.path)
    .forEach((model) => modelPaths.set(model.id, model.path));
  deviceReport = result.device || null;
  modelPathLookups.clear();
  renderSpeakerProfileCard();
  renderMeetingList();
  renderPrepareSelects();
  void window.brevia.maintain();
}

if (window.brevia) {
  const dismissStartupSplash = () => {
    const splash = document.querySelector('#startup-splash');
    if (!splash) return;
    splash.classList.add('startup-splash-leave');
    const duration = parseFloat(getComputedStyle(splash).transitionDuration) * 1000;
    if (!(duration > 0)) {
      splash.remove();
      return;
    }
    splash.addEventListener('transitionend', () => splash.remove(), { once: true });
    // 减少动态效果、窗口隐藏或渲染中断时可能没有 transitionend。
    setTimeout(() => splash.remove(), duration + 32);
  };
  const revealAfterSplash = () => {
    dismissStartupSplash();
    startAutomaticUpdateChecks();
  };
  window.brevia.on('startup.ready', () => {
    const reveal = () => {
      const splash = document.querySelector('#startup-splash');
      const animations = splash?.getAnimations({ subtree: true }) || [];
      // 等真实矢量时间线结束；取消动画也必须释放启动遮罩。
      void Promise.allSettled(animations.map((animation) => animation.finished)).then(
        revealAfterSplash,
      );
    };
    reveal();
  });
  if (window.BreviaOnboarding.isFirstLaunch()) openOnboardingLanguage();
  // 自动润色要区分“没有独立模型”和“还没读到独立模型”，不让字幕误发到备用服务。
  const polishLoaded = window.brevia.polish.config.get().then((config) => {
    polishConfig ||= config;
  });
  const summaryLoaded = loadSummaryConfig();
  polishConfigReady = Promise.all([polishLoaded, summaryLoaded]).then(
    () => true,
    () => false,
  );
  void polishLoaded.catch((error) => showToast(error.message, undefined, 'error'));
  void summaryLoaded.catch((error) =>
    showToast(`${t('纪要配置加载失败')}: ${error.message}`, undefined, 'error'),
  );
  void loadAiAssistConfig().catch((error) =>
    showToast(`${t('AI 笔记配置加载失败')}: ${error.message}`, undefined, 'error'),
  );
  initializationPromise = Promise.all([
    breviaClient.initialize(),
    promptSettings.loadTemplates(),
  ]).then(([result]) => {
    applyInitializationResult(result);
    // 已完成引导时先展示编辑器，启动时不主动打开麦克风。
    if (
      !onboardingPage &&
      !window.BreviaOnboarding.isFirstLaunch() &&
      activeView === 'home' &&
      !pageTransitionRevision &&
      !meetingActive
    ) {
      setPrepareMode('record');
      void transitionPage(document.querySelector('#home-view'), prepareView);
    }
    whatsNewReady = true;
    maybeShowWhatsNew();
    scheduleDesktopRecording();
  });
  void initializationPromise.catch((error) =>
    showToast(`${t('配置或后端启动失败')}: ${userFacingError(error.message)}`, undefined, 'error'),
  );

  const transcript = document.querySelector('#transcript-scroll');
  const backToLatest = document.querySelector('#back-to-latest');
  const isAtLiveBottom = () =>
    transcript.scrollHeight - transcript.clientHeight - transcript.scrollTop <= 32;
  const scrollLiveToLatest = (segment) => {
    if (!segment) return;
    transcript.scrollTop = transcript.scrollHeight;
    followLiveTranscript = true;
    if (backToLatest) backToLatest.hidden = true;
  };
  transcript.addEventListener(
    'scroll',
    () => {
      followLiveTranscript = isAtLiveBottom();
      if (backToLatest) backToLatest.hidden = followLiveTranscript;
    },
    { passive: true },
  );
  if (backToLatest) {
    backToLatest.addEventListener('click', () => {
      followLiveTranscript = true;
      transcript.scrollTop = transcript.scrollHeight;
      backToLatest.hidden = true;
    });
  }
  transcript.addEventListener('click', (event) => {
    const button = event.target.closest('[data-live-speaker]');
    const meetingId = breviaClient.state.meeting?.id;
    if (button && meetingId)
      void openSegmentSpeakerPicker(
        meetingId,
        button.closest('.segment').dataset.segmentId,
        button,
      );
  });
  transcript.addEventListener('contextmenu', (event) => {
    const segment = event.target.closest('[data-segment-id]');
    const meetingId = breviaClient.state.meeting?.id;
    if (!segment || !meetingId) return;
    event.preventDefault();
    openSegmentContextMenu(
      meetingId,
      segment.dataset.segmentId,
      event.clientX,
      event.clientY,
      segmentInfoFor(meetingId, segment.dataset.segmentId),
    );
  });
  const renderLiveEvent = (payload, wasPreviewed = false) => {
    // 防止重复事件覆盖已经展示的字幕。
    const revision = Number(payload.revision) || 0;
    const seenRevision = liveSegmentData.get(payload.segment_id)?.revision;
    if (seenRevision !== undefined && revision <= seenRevision) return;
    const shouldFollow =
      !segmentSpeakerDraft &&
      !correctionDraft &&
      correctionPanel.hidden &&
      (followLiveTranscript || isAtLiveBottom());
    const previous = liveSegments.get(payload.segment_id);
    if (correctionDraft?.segment.id === payload.segment_id) {
      liveSegmentData.set(payload.segment_id, {
        revision,
        text: payload.text,
        start_ms: payload.start_ms,
        end_ms: payload.end_ms,
        track: payload.track,
        speaker: payload.speaker,
      });
      return;
    }
    const translation = payload.translation || previous?.querySelector('.translation')?.textContent;
    const entry = {
      time: formatMeetingTime(payload.start_ms),
      startSeconds: payload.start_ms / 1000,
      endSeconds: payload.end_ms / 1000,
      segmentId: payload.segment_id,
      speaker: {
        id: payload.speaker,
        name: payload.speaker_name || payload.speaker || t('说话人'),
      },
      text: payload.text,
      translation,
      showSpeaker: Boolean(payload.speaker_name),
      live: true,
      userEdited: Boolean(payload.user_edited),
    };
    latestLiveSegmentId = payload.segment_id;
    // 整句直接进入已确认区域，不再等待二次精修。
    if (floatingCaptionMode === 'live' && window.brevia?.floatingCaption) {
      window.brevia.floatingCaption.update({
        segmentId: payload.segment_id,
        text: payload.text,
        isRefined: true,
        updateFinalized: true,
        clearCurrentIfMatch: true,
        locale: floatingCaptionLocale,
      });
    }
    const template = document.createElement('template');
    template.innerHTML = renderTranscriptSegment(entry);
    const element = template.content.firstElementChild;
    if (previous) previous.replaceWith(element);
    else {
      const next = [...transcript.querySelectorAll('.segment')].find(
        (item) => Number(item.dataset.start) > payload.start_ms / 1000,
      );
      transcript.insertBefore(element, next || null);
      if (shouldFollow && !wasPreviewed) BreviaMotion.enter(element, 'attention');
    }
    liveSegments.set(payload.segment_id, element);
    liveSegmentData.set(payload.segment_id, {
      revision,
      text: payload.text,
      start_ms: payload.start_ms,
      end_ms: payload.end_ms,
      track: payload.track,
      speaker: payload.speaker,
      speaker_name: payload.speaker_name,
    });
    while (liveSegments.size > maxLiveSegments) {
      const [segmentId, stale] = liveSegments.entries().next().value;
      liveSegments.delete(segmentId);
      liveSegmentData.delete(segmentId);
      stale.remove();
    }
    transcript.querySelectorAll('.segment.is-active').forEach((segment) => {
      segment.classList.remove('is-active');
      segment.removeAttribute('aria-current');
    });
    element.classList.add('is-active');
    element.setAttribute('aria-current', 'true');
    if (shouldFollow) scrollLiveToLatest(element);
  };
  for (const type of [
    'meeting.started',
    'meeting.recovered',
    'meeting.imported',
    'meeting.stopped',
  ]) {
    window.brevia.on(type, ({ meeting }) => syncBackendMeeting(meeting));
  }
  window.brevia.on('meeting.started', ({ meeting }) => {
    if (meeting?.tags?.includes('手机录音') && !meeting.tags.includes('手机麦克风'))
      adoptMobileMeeting(meeting);
  });
  window.brevia.on('agent.recording', ({ meeting, target, state, inputs }) => {
    if (target !== 'computer') {
      if (state !== 'stopped') adoptMobileMeeting(meeting);
      return;
    }
    if (state === 'stopped') {
      void finishCurrentRecording(meeting).catch((error) =>
        showToast(error.message, undefined, 'error'),
      );
      return;
    }
    if (breviaClient.state.meeting?.id !== meeting.id) {
      breviaClient.adoptNativeRecording(meeting, inputs);
      activateMeeting(meeting, meeting);
    }
    const paused = state === 'paused';
    if (breviaClient.capture) breviaClient.capture.paused = paused;
    document.querySelector('#pause').dataset.paused = String(paused);
    renderPauseButton();
    if (paused) clearInterval(timer);
    else startTimer();
    publishDesktopRecording();
  });
  window.brevia.on('meeting.reconfigured', ({ meeting }) => {
    syncBackendMeeting(meeting);
    if (!meeting || meeting.id !== breviaClient?.state.meeting?.id) return;
    const targetChanged = meeting.target_language !== liveConfig.target_language;
    breviaClient.state.meeting = { ...breviaClient.state.meeting, ...meeting };
    liveConfig = {
      language: meeting.language || 'auto',
      target_language: meeting.target_language || null,
      refined_model_id: meeting.refined_model_id || null,
    };
    if (targetChanged)
      document.querySelectorAll('#transcript-scroll .translation').forEach((line) => {
        line.remove();
      });
    setLiveTranslationEnabled(Boolean(liveConfig.target_language));
    renderLiveModelControl();
  });
  window.brevia.on('meeting.stopped', ({ meeting }) => {
    return finishCurrentRecording(meeting).catch((error) =>
      showToast(error.message, undefined, 'error'),
    );
  });
  window.brevia.on('meeting.interrupted', async ({ meeting_id: meetingId }) => {
    if (!meetingActive || meetingId !== breviaClient?.state.meeting?.id) return;
    meetingActive = false;
    transcriptPolish.stopLive();
    dismissLiveCaptionUnavailable();
    clearInterval(timer);
    resetAiNoteSuggestions();
    miniMeeting.hidden = true;
    await flushLiveNotes(meetingId);
    if (!(await breviaClient.interrupt(meetingId))) return;
    meetingTabs.releaseIfClosed(meetingId);
    showView('home');
    void refreshBackendMeetings();
  });
  window.brevia.on(
    'app.maintenance',
    ({ meetings, speaker_profiles: profiles, storage, recoverable }) => {
      if (activeLibraryNav !== 'recently-deleted') uiData.meetings = meetings.map(backendMeeting);
      speakerProfiles = profiles;
      storageUsage = storage;
      const storageSizes = [storage.meetings, storage.models].map(formatBytes);
      Object.values(modalCopy).forEach((copy) =>
        copy.storage.items.forEach((item, index) => {
          item[1] = storageSizes[index];
        }),
      );
      renderSpeakerProfileCard();
      renderMeetingList();
      if (activeModal === 'storage' || storageConfirmationPage?.kind === 'storage') {
        updateStorageUsage();
        void refreshSettingsFolderRows();
      }
      if (recoverable.length) showToast(t('发现可恢复录音').replace('{count}', recoverable.length));
    },
  );
  window.brevia.on('transcript.refined', (payload) => {
    if (!meetingActive || payload.meeting_id !== breviaClient?.state.meeting?.id) return;
    const data = liveSegmentData.get(payload.segment_id);
    if (!data || !liveSegments.has(payload.segment_id) || Number(payload.revision) <= data.revision)
      return;
    updateLiveSpeaker(payload.meeting_id, { ...payload, id: payload.segment_id });
  });
  window.brevia.on('mobile.collaboration', ({ meeting_id, notes } = {}) => {
    if (!meeting_id || typeof notes !== 'string') return;
    if (meetingActive && breviaClient?.state.meeting?.id === meeting_id) {
      // 正在输入的本地草稿保持原样，保存时由版本校验阻止覆盖。
      if (currentNotesMarkdown() !== liveNotesSession?.baseline || liveNotesSession.base === notes)
        return;
      replaceLiveNotes(notes, true);
      return;
    }
    if (currentMeetingDetail?.id !== meeting_id || uiData.detail.notesEditing) return;
    currentMeetingDetail.notes = uiData.detail.notes = notes;
    if (activeView === 'detail' && detailActiveTab === 'notes') renderMeetingDetail();
  });
  window.brevia.on('transcript.final', (payload) => {
    if (!meetingActive || payload.meeting_id !== breviaClient?.state.meeting?.id) return;
    renderLiveEvent(payload, draftSegments.has(payload.track || 'mix'));
    // 只有正式段落覆盖整个草稿才移除；包含后续尾句的预览等待就地更新。
    for (const [key, draft] of draftSegments) {
      // 只让同一条音轨的正式段落撤下临时行：双轨会议里 mic 的 final 不该清掉 system
      // 仍在攒的临时行，否则它会消失又在下一个 draft 事件里重新冒出来（闪烁 + 高亮错位）。
      if (String(draft.dataset.draftTrack || 'mix') !== String(payload.track || 'mix')) continue;
      if (Number(draft.dataset.end) <= payload.end_ms / 1000) {
        draft.remove();
        draftSegments.delete(key);
      }
    }
  });
  // 同一条草稿同时承接流式识别和待提交段落，更新正文而不替换整行。
  // 完整覆盖的正式段落或清空事件到达后，才移除预览并交还高亮。
  window.brevia.on('transcript.draft', (payload) => {
    if (!meetingActive || payload.meeting_id !== breviaClient?.state.meeting?.id) return;
    const key = payload.track || 'mix';
    const existing = draftSegments.get(key);
    if (!payload.text) {
      if (!existing) return;
      existing.remove();
      draftSegments.delete(key);
      const last = [...transcript.querySelectorAll('.segment:not(.is-draft)')].pop();
      if (last) {
        last.classList.add('is-active');
        last.setAttribute('aria-current', 'true');
      }
      return;
    }
    const shouldFollow =
      !segmentSpeakerDraft &&
      !correctionDraft &&
      correctionPanel.hidden &&
      (followLiveTranscript || isAtLiveBottom());
    const entry = {
      time: formatMeetingTime(payload.start_ms),
      startSeconds: payload.start_ms / 1000,
      endSeconds: payload.end_ms / 1000,
      speaker: { id: payload.speaker, name: '' },
      text: payload.text,
      showSpeaker: false,
      live: true,
    };
    let element = existing;
    if (!element) {
      const template = document.createElement('template');
      template.innerHTML = renderTranscriptSegment(entry);
      element = template.content.firstElementChild;
      element.classList.add('is-draft');
      element.dataset.draftTrack = key;
      element.querySelector('.caption-signals')?.remove();
      draftSegments.set(key, element);
    } else {
      // 识别收尾时会密集发送草稿；保留节点、焦点和光标动画，不整行重建。
      const text = element.querySelector('.segment-copy > p');
      if (text.textContent !== payload.text) text.textContent = payload.text;
      const time = element.querySelector('time');
      if (time.textContent !== entry.time) time.textContent = entry.time;
      element.dataset.start = String(entry.startSeconds);
      element.dataset.end = String(entry.endSeconds);
    }
    if (transcript.lastElementChild !== element) transcript.appendChild(element);
    if (!element.classList.contains('is-active')) {
      transcript.querySelectorAll('.segment.is-active').forEach((segment) => {
        segment.classList.remove('is-active');
        segment.removeAttribute('aria-current');
      });
      element.classList.add('is-active');
      element.setAttribute('aria-current', 'true');
    }
    if (shouldFollow) scrollLiveToLatest(element);
  });
  window.brevia.on('transcript.settled', async (payload) => {
    transcriptPolish.enqueue(payload);
    if (!translationAllowed) return;
    if (floatingCaptionMode === 'live' && window.brevia?.floatingCaption) {
      window.brevia.floatingCaption.update({
        segmentId: payload.segment_id,
        translationPending: true,
      });
    }
    try {
      await translateSettledTranscriptSegment(payload, liveConfig.target_language);
    } catch (error) {
      showToast(`${t('翻译失败')}: ${error.message}`, undefined, 'error');
    }
  });
  window.brevia.on('translation.ready', (payload) => {
    if (!payload.meeting_id || payload.meeting_id !== breviaClient.state.meeting?.id) return;
    const element = liveSegments.get(payload.segment_id);
    if (!element) return;
    const shouldFollow =
      !segmentSpeakerDraft &&
      !correctionDraft &&
      correctionPanel.hidden &&
      (followLiveTranscript || isAtLiveBottom());
    let line = element.querySelector('.translation');
    if (!line) {
      line = document.createElement('p');
      line.className = 'translation';
      element.querySelector('.segment-copy').append(line);
    }
    line.textContent = payload.translation;
    if (floatingCaptionMode === 'live' && window.brevia?.floatingCaption) {
      window.brevia.floatingCaption.update({
        segmentId: payload.segment_id,
        translation: translationAllowed ? payload.translation : null,
      });
    }
    if (shouldFollow) scrollLiveToLatest(element);
  });
  window.brevia.on('refinement.started', ({ meeting_id, total, stage }) => {
    showRefinementProgress(0, total, refinementTitle(meeting_id), meeting_id, stage);
    if (meeting_id === breviaClient.state.selectedMeetingId) {
      uiData.detail.refineState = 'refining';
      renderMeetingDetail();
    }
  });
  window.brevia.on('refinement.progress', ({ meeting_id, completed, total, stage }) => {
    if (meeting_id !== refinementCard.dataset.meetingId) return;
    showRefinementProgress(completed, total, refinementMeetingTitle, undefined, stage);
  });
  window.brevia.on('refinement.cancelled', async ({ meeting_id, meeting }) => {
    if (meeting_id === refinementCard.dataset.meetingId) hideRefinementProgress();
    // 主动取消仅返回会议 ID，原有逐字稿可直接继续使用。
    if (meeting_id === currentMeetingDetail?.id) {
      uiData.detail.refineState = 'idle';
      if (!detailIsEditing()) {
        if (meeting?.id === meeting_id) applyBackendDetail(meeting);
        else renderMeetingDetail();
      }
    }
    void refreshBackendMeetings();
  });
  window.brevia.on('refinement.ready', async ({ meeting_id }) => {
    // 后台导入未必打开标签，精修请求收尾释放选择前先取得本次翻译快照。
    const scenario = promptSettings.scenario('translation', meeting_id);
    const meeting = await window.brevia.meeting.get({ meeting_id });
    syncBackendMeeting(meeting);
    if (meeting_id === refinementCard.dataset.meetingId) showRefinementComplete();
    if (meeting.id === currentMeetingDetail?.id) {
      uiData.detail.refineState = 'idle';
      applyBackendDetail(meeting);
    }
    await translateRefinedTranscript(meeting_id, scenario);
  });
  window.brevia.on('summary.started', (payload) => {
    const { meeting_id, completed, total, stage } = payload;
    if (!meeting_id || summaryDraftProgress) return;
    showSummaryProgress(completed, total, stage, meeting_id);
    summaryDraftProgress = payload;
    syncSummaryPreview();
  });
  window.brevia.on('polish.progress', transcriptPolish.progress);
  window.brevia.on('summary.progress', (payload) => {
    // 只有 started 可以建立任务。完成、取消后的迟到快照不能复活草稿或进度卡。
    if (!summaryDraftProgress || payload.meeting_id !== summaryGeneratingMeetingId) return;
    const previous = summaryDraftProgress;
    if (payload.completed < previous.completed) return;
    summaryDraftProgress = { ...previous, ...payload };
    // 同一撰写阶段可连续收到多个章节，避免重复刷新相同的任务卡和读屏提示。
    const { completed, total, stage } = summaryDraftProgress;
    if (completed !== previous.completed || total !== previous.total || stage !== previous.stage)
      showSummaryProgress(completed, total, stage);
    syncSummaryPreview(previous);
  });
  window.brevia.on(
    'summary.ready',
    ({ meeting_id, summary, summary_stale, summary_template_name, has_summary_history }) => {
      if (!summaryDraftProgress || summaryGeneratingMeetingId !== meeting_id) return;
      markMeetingSummaryReady(meeting_id);
      summaryDraftProgress = undefined;
      summaryGeneratingMeetingId = undefined;
      if (currentMeetingDetail?.id === meeting_id) {
        applyBackendDetail({
          ...currentMeetingDetail,
          summary: { data: summary },
          summary_template: summary.template,
          summary_template_name,
          has_summary_history,
          correction: { ...currentMeetingDetail.correction, summary_stale },
        });
        revealSummaryUpdates(true);
      }
      summaryRevealTimes.clear();
      showSummaryComplete();
    },
  );
  window.brevia.on('summary.finished', ({ meeting_id }) => {
    if (summaryDraftProgress && summaryGeneratingMeetingId === meeting_id) hideSummaryProgress();
  });
  for (const event of [
    'summary.ready',
    'refinement.ready',
    'meeting.stopped',
    'meeting.imported',
    'transcript.corrected',
    'app.maintenance',
  ]) {
    window.brevia.on(event, scheduleLibraryMetrics);
  }
  window.brevia.on('model.progress', ({ model_id, received, total }) => {
    if (!modelDownloads.has(model_id)) return;
    modelDownloads.set(model_id, {
      ...modelDownloads.get(model_id),
      received,
      total,
      paused: false,
    });
    refreshPrepareDownload(model_id);
    scheduleModelLibraryRender(model_id);
    refreshModelConfigModels(model_id);
    scheduleRequiredModelsCardRender();
  });
  window.brevia.on('model.status', ({ model_id, status, error }) => {
    if (status === 'ready') {
      const lookup = Symbol();
      modelPathLookups.set(model_id, lookup);
      window.brevia.models
        .list()
        .then((models) => {
          if (modelPathLookups.get(model_id) !== lookup) return;
          modelDownloads.delete(model_id);
          modelCatalog = models;
          const model = models.find((item) => item.id === model_id);
          const ready = model?.status === 'ready' && model.path;
          if (ready) {
            modelPaths.set(model_id, model.path);
            requiredModelIds.delete(model_id);
            if (
              onboardingModelIds.includes(model_id) &&
              window.BreviaOnboarding.modelReady(model_id)
            )
              showOfflineTranscriptionReady();
          } else modelPaths.delete(model_id);
          // 从功能设置跳来装模型的：装完直接跳回去，配置草稿还在。
          // 只认「跳过来时确实缺失」的那个模型，跳一次即作废（见 modelsReturnToPending）。
          if (
            ready &&
            activeModal === 'models' &&
            modelsReturnTo &&
            modelsReturnToPending?.has(model_id)
          ) {
            returnToModelEditor();
          } else if (activeModal === 'models') renderModal('models');
          else refreshModelConfigModels(model_id);
          renderRequiredModelsCard();
          refreshPrepareDownload(model_id);
          void resumeReadyModelTasks();
        })
        .catch(() => {
          if (modelPathLookups.get(model_id) !== lookup) return;
          modelDownloads.delete(model_id);
          refreshModelConfigModels(model_id);
          refreshPrepareDownload(model_id);
          scheduleModelLibraryRender(model_id);
          scheduleRequiredModelsCardRender();
        })
        .finally(() => {
          if (modelPathLookups.get(model_id) === lookup) modelPathLookups.delete(model_id);
        });
      return;
    }
    // 删除、重试状态先到达时，旧的模型清单响应不能覆盖新状态。
    modelPathLookups.delete(model_id);
    if (status === 'paused' && modelDownloads.has(model_id))
      modelDownloads.set(model_id, { ...modelDownloads.get(model_id), paused: true });
    else if (status === 'downloading' && modelDownloads.has(model_id))
      modelDownloads.set(model_id, { ...modelDownloads.get(model_id), paused: false });
    else if (status === 'cancelled' && modelDownloads.has(model_id)) {
      if (requiredModelIds.has(model_id)) modelDownloads.set(model_id, { cancelled: true });
      else modelDownloads.delete(model_id);
    } else if (status === 'failed' && modelDownloads.has(model_id))
      modelDownloads.set(model_id, { error });
    else if (status === 'not_installed') modelPaths.delete(model_id);
    refreshPrepareDownload(model_id);
    if (status === 'paused' || status === 'downloading') refreshModelCardProgress(model_id);
    else if (activeModal === 'models') renderModal('models');
    refreshModelConfigModels(model_id);
    renderRequiredModelsCard();
  });
  window.brevia.on('worker.warning', ({ code, message: warning, meeting_id: warningMeetingId }) => {
    // 实时识别不可用时保持胶囊可见。
    if (code === 'asr_unavailable') {
      showLiveCaptionUnavailable(warningMeetingId, warning);
      return;
    }
    showToast(code?.startsWith('error.') ? t(code) : warning);
  });
  window.brevia.on('worker.error', ({ code, message: error }) =>
    showToast(code ? `${t(code)} (${error})` : userFacingError(error), undefined, 'error'),
  );
  window.brevia.on('update.download-progress', (progress) => {
    updateDownloadProgress = progress;
    renderUpdateButton();
    renderUpdateNotice();
  });
  window.brevia.on('task.status', ({ task, meeting_id, status }) => {
    const card = [...taskCards.querySelectorAll('.processing-card')].find(
      (item) => item.dataset.task === task && item.dataset.meetingId === meeting_id,
    );
    setTaskCardPaused(card, status === 'paused');
  });
  window.brevia.on('model.required', ({ models, task, payload }) => {
    if (task === 'meeting.refine' && payload?.meeting_id === currentMeetingDetail?.id) {
      // 精修被模型缺失阻塞：复位精修状态，避免详情页停留在“正在精修”；
      // 模型下载完成后 resumeReadyModelTasks 会自动重试精修。
      uiData.detail.refineState = 'idle';
      renderMeetingDetail();
    }
    const queued = pendingModelTasks.get(`${task}:${payload?.meeting_id || 'new'}`);
    queueModelTask(
      task,
      task === 'meeting.start' && queued?.payload.inputs
        ? { ...payload, inputs: queued.payload.inputs }
        : payload,
      models,
      queued?.choices,
    );
    downloadRequiredModels(models);
  });
  window.brevia.on('speaker-profile.updated', async () => {
    speakerProfiles = await window.brevia.speakerProfile.list();
    renderSpeakerProfileCard();
  });
  window.brevia.on('speaker-profile.deleted', async () => {
    speakerProfiles = await window.brevia.speakerProfile.list();
    renderSpeakerProfileCard();
  });

  // Listen for floating caption window closed event to sync state
  window.brevia.on('floating-caption.closed', () => {
    floatingCaptionMode = null;
    document
      .querySelectorAll('#floating-caption-toggle, #playback-floating-caption-toggle')
      .forEach((toggle) => {
        toggle.dataset.enabled = 'false';
      });
    renderFloatingCaptionToggle();
  });

  document.querySelector('#recently-deleted').addEventListener('click', async () => {
    await showLibraryNav('recently-deleted').catch((error) =>
      showToast(error.message, undefined, 'error'),
    );
  });
  document.querySelector('#all-meetings').addEventListener('click', async () => {
    closeSearchPopup();
    meetingSearch.value = '';
    meetingSearchClear.hidden = true;
    await showLibraryNav('all-meetings').catch((error) =>
      showToast(error.message, undefined, 'error'),
    );
  });

  document.addEventListener('click', (event) => {
    if (event.target.closest('[data-summary-export]')) {
      document.querySelector('[data-export-detail]').click();
      return;
    }
    const history = event.target.closest('[data-summary-history]');
    if (history) return void openSummaryHistory(history);
    if (event.target.closest('[data-copy-summary]')) {
      const markdown = uiData.detail.summary?.markdown;
      if (markdown)
        void window.brevia?.share
          .copyText({ text: glossaryUI.copy(markdown) })
          .then(() => showToast(t('已复制到剪贴板'), undefined, 'success'))
          .catch((error) => showToast(error.message, undefined, 'error'));
      return;
    }
    if (event.target.closest('[data-open-summary-edit]')) {
      uiData.detail.summaryEditBase = currentMeetingDetail?.summary?.data?.markdown || '';
      uiData.detail.summaryEditing = true;
      uiData.detail.summarySaveState = 'saved';
      renderMeetingDetail();
      return;
    }
    if (event.target.closest('[data-cancel-inline-summary-edit]')) {
      uiData.detail.summaryDraft = undefined;
      uiData.detail.summaryEditing = false;
      uiData.detail.summarySaveState = 'saved';
      renderMeetingDetail();
      return;
    }
    if (event.target.closest('[data-save-inline-summary]')) {
      if (uiData.detail.summarySaveState === 'saving') return;
      const markdown = (inlineSummaryEditor?.getMarkdown() || '').trim();
      const meetingId = currentMeetingDetail?.id;
      if (!meetingId || !window.brevia?.summary?.save) return;
      if (!markdown) {
        showToast(t('纪要不能为空'));
        return;
      }
      uiData.detail.summarySaveState = 'saving';
      document.querySelector('[data-summary-save-status] .save-state').outerHTML =
        renderSaveState('saving');
      document
        .querySelectorAll('[data-cancel-inline-summary-edit], [data-save-inline-summary]')
        .forEach((button) => (button.disabled = true));
      void window.brevia.summary
        .save({ meeting_id: meetingId, markdown, expected_markdown: uiData.detail.summaryEditBase })
        .then((saved) => {
          scheduleLibraryMetrics();
          markMeetingSummaryReady(meetingId);
          if (currentMeetingDetail?.id !== meetingId) return;
          const data = saved?.markdown
            ? saved
            : { ...currentMeetingDetail.summary?.data, markdown };
          currentMeetingDetail.summary = { data };
          uiData.detail.summaryEditBase = data.markdown;
          uiData.detail.summary = {
            ...data,
            blocked: meetingActive,
            generating: false,
          };
          uiData.detail.summarySaveState =
            (inlineSummaryEditor?.getMarkdown() || '').trim() === markdown ? 'saved' : 'dirty';
          if (
            !uiData.detail.summaryEditing ||
            (inlineSummaryEditor?.getMarkdown() || '').trim() === markdown
          ) {
            uiData.detail.summaryDraft = undefined;
            uiData.detail.summaryEditing = false;
          }
          renderMeetingDetail();
          showToast(t('已保存'), undefined, 'success');
        })
        .catch((error) => {
          if (currentMeetingDetail?.id === meetingId && uiData.detail.summaryEditing) {
            uiData.detail.summarySaveState = 'failed';
            finalTranscript.querySelector('.detail-content-header').outerHTML =
              renderDetailTabbar();
          }
          showToast(error.message, undefined, 'error');
        });
      return;
    }
    if (event.target.closest('[data-generate-summary], [data-regenerate-summary]')) {
      event.preventDefault();
      promptSettings.chooseSummary(currentMeetingDetail);
    }
  });

  for (const [selector, kind] of [
    ['[data-export-detail]', 'export'],
    ['[data-share-detail]', 'share'],
  ]) {
    document.querySelector(selector).addEventListener('click', () => {
      if (!breviaClient.state.selectedMeetingId) return;
      const closing = activeModal === kind && settingsModal.matches(':popover-open');
      if (settingsModal.matches(':popover-open')) closeModal();
      if (!closing) void openModal(kind);
    });
  }
}

// 等所有动作初始化后再提供给视图。
appActions = {
  noteHighlightTime: () => Math.floor(playerAudio.currentTime * 1000),
  updateDetailNotesDraft,
  showToast,
  summaryWaitState: (meetingId) => pendingModelTasks.has(`summary.generate:${meetingId}`),
  filterMeetings,
  renderMeetingList,
  renderHomeMeetings,
  meetingMoved: meetingTabs.moved,
  isMeetingSelected: (id) => selectedMeetingKeys.has(id),
  moveSelectedMeetings,
  async deleteWorkspaceMeetings(workspaceId) {
    // 手机可在桌面列表刷新前移动会议。暂缓打开新详情，由后端按实时归属保护现有编辑。
    return meetingTabs.removeData(
      undefined,
      async (editingId) => {
        const result = await window.brevia.workspace.delete({
          workspace_id: workspaceId,
          protected_meeting_id: editingId,
        });
        const ids = new Set(result.meeting_ids);
        meetingTabs.forgetMeetings(ids);
        return ids;
      },
      { protectEditor: true },
    );
  },
  workspaceDeleted(workspaceId) {
    const pending = pendingModelTasks.get('meeting.start:new');
    if (pending?.payload.workspace_id === workspaceId)
      pendingModelTasks.delete('meeting.start:new');
    if (activeView === 'prepare')
      renderPrepareSelects(new FormData(prepareForm).get('refined-model'));
  },
  updatePlayerControl,
  syncSegmentPlaybackButtons,
  isSegmentTranslationPending,
  updatePlaybackMarkers,
  renderPlayerTime,
};

settingsModal.addEventListener('keydown', (event) => {
  if (activeModal !== 'upgrade-log' || event.key !== 'Tab') return;
  const controls = [
    ...settingsModal.querySelectorAll('button:not(:disabled), a[href], summary'),
  ].filter(
    (element) =>
      element.getClientRects().length &&
      !element.closest('details:not([open]) section, details:not([open]) footer'),
  );
  const index = controls.indexOf(document.activeElement);
  if (
    index < 0 ||
    (!event.shiftKey && index === controls.length - 1) ||
    (event.shiftKey && index === 0)
  ) {
    event.preventDefault();
    controls[event.shiftKey ? controls.length - 1 : 0]?.focus();
  }
});
if (!window.brevia) {
  whatsNewReady = true;
  maybeShowWhatsNew();
}

// 桌面入口共享实时页的操作与草稿；辅助窗口不直接调用录音 Worker。

async function startQuickRecording({ background = false } = {}) {
  if (meetingActive) return returnToLiveMeeting();
  if (quickRecordingBusy) return;
  quickRecordingBusy = true;
  const buttons = [...document.querySelectorAll('[data-quick-recording]')];
  buttons.forEach((button) => {
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    button.insertAdjacentHTML(
      'afterbegin',
      '<i class="button-spinner" data-quick-spinner aria-hidden="true"></i>',
    );
  });
  try {
    const meetings = window.brevia
      ? await window.brevia.meeting.list({ include_deleted: false })
      : [];
    const saved = meetings.find((meeting) => !meeting.is_example);
    const language = saved?.language || 'auto';
    const captureMode = desktopPreferences?.lastCaptureMode || 'both';
    const payload = {
      title: BreviaI18n.defaultMeetingTitle(locale),
      language,
      num_speakers: saved?.num_speakers ?? -1,
      target_language: saved?.target_language || null,
      refined_model_id:
        modelSelection.compatibleRefinedModelId(modelCatalog, saved?.refined_model_id, language) ||
        defaultRefinedModelId(language),
      speaker_segmentation_model_id:
        saved?.speaker_segmentation_model_id || preferredModelsForLanguage(language).segmentation,
      vad_model_id: saved?.vad_model_id || 'silero-vad',
      workspace_id: saved ? saved.workspace_id || null : activeWorkspaceId || null,
      ...promptSettings.summaryChoice(promptSettings.defaultId('summary')),
    };
    const translationModel = modelCatalog.find((model) => model.stages?.includes('translation'));
    const required = [
      payload.refined_model_id,
      payload.vad_model_id,
      ...(payload.target_language ? [translationModel?.id] : []),
    ];
    if (
      (!window.brevia?.nativeAudio || captureMode === 'phone') &&
      !required.every((id) => id && modelPaths.has(id))
    ) {
      if (!(await meetingTabs.prepare('record'))) return;
      document.querySelector('#meeting-title').value = payload.title;
      for (const [key, value] of Object.entries({
        'meeting-language': language,
        'meeting-speakers': payload.num_speakers,
        'meeting-workspace': payload.workspace_id || '',
        'translation-target': payload.target_language || '',
        'summary-template': promptSettings.defaultId('summary'),
      }))
        prepareForm.querySelector(`[name="${key}"]`).value = String(value);
      prepareForm.dataset.segmentationModel = payload.speaker_segmentation_model_id;
      prepareForm.dataset.vadModel = payload.vad_model_id;
      renderPrepareSelects(payload.refined_model_id);
      renderCaptureMode(captureMode);
      if (background) await window.brevia.desktop.show();
      meetingTabs.sync();
      const error = prepareForm.querySelector('[data-prepare-error]');
      error.textContent = t('请确认录音配置并下载所需模型后开始');
      error.hidden = false;
      return;
    }
    await startConfiguredRecording(payload, captureMode, '', promptSettings.preparedChoices());
  } finally {
    quickRecordingBusy = false;
    buttons.forEach((button) => {
      button.disabled = false;
      button.removeAttribute('aria-busy');
      button.querySelector('[data-quick-spinner]')?.remove();
    });
  }
}
function confirmQuitRecording() {
  const dialog = document.querySelector('#quit-recording-dialog');
  const title = breviaClient?.state.meeting?.title || desktopSavedMeeting?.title || 'Brevia';
  dialog.querySelector('#quit-recording-title').textContent = t('结束录音并退出 Brevia？');
  dialog.querySelector('#quit-recording-description').textContent =
    `${t(meetingPaused() ? '当前已暂停“{title}”。' : '正在录制“{title}”。').replace('{title}', title)}\n${t('退出前会结束并保存当前录音。')}`;
  dialog.querySelector('[data-quit-background]').hidden =
    desktopPreferences?.closeBehavior !== 'hide';
  dialog.querySelector('[value="cancel"]').textContent = t(
    meetingPaused() ? '返回当前会议' : '继续录音',
  );
  dialog.querySelector('[value="confirm"]').innerHTML =
    `${interfaceIcon('stop')}<span>${escapeHtml(t('结束并退出'))}</span>`;
  dialog.onkeydown = (event) => {
    if (['Escape', 'Tab'].includes(event.key)) event.stopPropagation();
  };
  dialog.returnValue = 'cancel';
  return new Promise((resolve) => {
    dialog.addEventListener('close', () => resolve(dialog.returnValue === 'confirm'), {
      once: true,
    });
    dialog.showModal();
  });
}
function desktopRecordingSnapshot() {
  const playback =
    !meetingActive &&
    playbackStarted &&
    playerAudio.src &&
    !playerAudio.ended &&
    currentMeetingDetail;
  if (playback) {
    const transcript = uiData.detail.transcript;
    const activeIndex = transcript.findIndex(
      (item) =>
        playerAudio.currentTime >= item.startSeconds && playerAudio.currentTime < item.endSeconds,
    );
    const captionId = (item) => String(item.segmentId ?? item.startSeconds);
    return {
      ready: Boolean(breviaClient?.state.initialized && desktopPreferences),
      meetingId: playback.id,
      title: playback.title,
      phase: playerAudio.paused ? 'playback-paused' : 'playing',
      playbackCapsule: playbackCapsuleId === playback.id,
      elapsed: Math.max(0, Math.floor(playerAudio.currentTime)),
      level: 0,
      input: t('播放录音'),
      canPause: true,
      locale,
      theme: document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light',
      activeCaptionId: activeIndex >= 0 ? captionId(transcript[activeIndex]) : null,
      captions: transcript.map((item) => ({
        id: captionId(item),
        time: item.time || '',
        text: (item.text || '').slice(0, 20000),
        translation: (item.translation || '').slice(0, 20000),
        draft: false,
      })),
      notes: (uiData.detail.notes || '').slice(0, 200000),
      suggestion: null,
      aiEnabled: false,
      aiBusy: false,
      error: '',
    };
  }
  const meeting = meetingActive ? breviaClient?.state.meeting : null;
  const stopping = document.querySelector('#end-meeting').getAttribute('aria-busy') === 'true';
  const phase = meetingActive
    ? stopping
      ? 'saving'
      : desktopSaveError
        ? 'failed'
        : meetingPaused()
          ? 'paused'
          : 'recording'
    : desktopSavedMeeting
      ? 'saved'
      : 'idle';
  const hasMeeting = Boolean(meeting || desktopSavedMeeting);
  const captionNodes = hasMeeting
    ? [...document.querySelectorAll('#transcript-scroll .segment')].slice(-80)
    : [];
  return {
    ready: Boolean(breviaClient?.state.initialized && desktopPreferences),
    systemAudioConfirmed: screenProbe === true || permissionStatus?.screen === 'granted',
    meetingId: meeting?.id || desktopSavedMeeting?.id || null,
    title: meeting?.title || desktopSavedMeeting?.title || '',
    phase,
    elapsed: hasMeeting ? Math.max(0, seconds) : 0,
    level: phase === 'recording' && Date.now() - desktopLevelAt < 1000 ? desktopLevel : 0,
    input: liveInputLabel(),
    canPause: !document.querySelector('#pause').disabled,
    locale,
    theme: document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light',
    captions: captionNodes.map((node, index) => ({
      id: node.dataset.segmentId || node.dataset.draftTrack || String(index),
      time: node.querySelector('time')?.textContent || '',
      text: (node.querySelector('.segment-copy > p')?.textContent || '').slice(0, 20000),
      translation: translationAllowed
        ? (node.querySelector('.translation')?.textContent || '').slice(0, 20000)
        : '',
      draft: node.classList.contains('is-draft'),
    })),
    notes: hasMeeting ? currentNotesMarkdown().slice(0, 200000) : '',
    suggestion:
      hasMeeting && latestAiSuggestion
        ? { id: String(latestAiSuggestion.id), text: latestAiSuggestion.text.slice(0, 20000) }
        : null,
    aiEnabled: aiAssistEnabled(),
    aiBusy: Boolean(aiAssistToggleButton()?.classList.contains('is-analyzing')),
    error: hasMeeting ? desktopSaveError : '',
    captionNotice:
      meeting && liveCaptionNotice?.dataset.meetingId === meeting.id
        ? [
            liveCaptionNotice.querySelector('summary').textContent,
            liveCaptionNotice.querySelector('p').textContent,
          ].join('\n')
        : '',
  };
}
let desktopPublishedCaptions = null;
function publishDesktopRecording() {
  clearTimeout(desktopPublishTimer);
  desktopPublishTimer = null;
  const state = desktopRecordingSnapshot();
  if (!window.brevia?.desktop) return;
  const captionsKey = JSON.stringify([
    state.meetingId,
    state.phase,
    state.locale,
    state.captionNotice,
    state.captions,
  ]);
  if (captionsKey === desktopPublishedCaptions) delete state.captions;
  void window.brevia.desktop
    .publish(state)
    .then(() => {
      desktopPublishedCaptions = captionsKey;
    })
    .catch((error) => {
      desktopPublishedCaptions = null;
      console.error('Desktop state update failed', error);
    });
}
function scheduleDesktopRecording() {
  if (!desktopPublishTimer)
    desktopPublishTimer = setTimeout(() => {
      desktopPublishTimer = null;
      publishDesktopRecording();
    }, 120);
}
const desktopStateObserver = new MutationObserver(scheduleDesktopRecording);
['#live-view', '[data-ai-suggestion]'].forEach((selector) => {
  const node = document.querySelector(selector);
  if (node)
    desktopStateObserver.observe(node, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['disabled', 'data-paused', 'aria-busy', 'class'],
    });
});
desktopStateObserver.observe(document.documentElement, {
  attributes: true,
  attributeFilter: ['data-theme', 'lang'],
});
document.addEventListener('click', (event) => {
  if (event.target.closest('[data-quick-recording]'))
    void startQuickRecording().catch((error) => showToast(error.message, undefined, 'error'));
  scheduleDesktopRecording();
});
async function saveDesktopPreference(key, value) {
  if (!desktopPreferences || desktopSettingsBusy) return;
  desktopSettingsBusy = true;
  const status = document.querySelector('[data-desktop-settings-status]');
  if (status) {
    status.hidden = false;
    status.textContent = t('正在保存…');
  }
  const focusedToggle = document.activeElement?.dataset.desktopToggle === key;
  const controls = document.querySelectorAll('[data-desktop-settings] button:enabled');
  controls.forEach((button) => {
    button.disabled = true;
  });
  try {
    desktopPreferences =
      key === 'meetingApps'
        ? await window.brevia.desktop.meetingApp(value ? { remove: value } : {})
        : await window.brevia.desktop.savePreferences({ [key]: value });
    renderDesktopPreferences();
  } catch (error) {
    const reason =
      error.code === 'error.meeting_app.invalid' ? t(error.code) : error.detail || error.message;
    if (status) status.textContent = `${t('保存失败')} · ${reason}`;
    showToast(reason, undefined, 'error');
  } finally {
    desktopSettingsBusy = false;
    controls.forEach((button) => {
      button.disabled = false;
    });
    if (key === 'meetingApps' && document.activeElement === document.body)
      document.querySelector('[data-add-meeting-app]')?.focus({ preventScroll: true });
    if (focusedToggle && document.activeElement === document.body) {
      const toggle = document.querySelector(`[data-desktop-toggle="${CSS.escape(key)}"]`);
      if (toggle?.checkVisibility()) toggle.focus({ preventScroll: true });
    }
  }
}
document.addEventListener('click', (event) => {
  const app = event.target.closest('[data-add-meeting-app],[data-remove-meeting-app]');
  if (app) {
    void saveDesktopPreference('meetingApps', app.dataset.removeMeetingApp);
    return;
  }
  const choice = event.target.closest('[data-flow-select-choice]');
  if (choice?.dataset.flowSelectChoice.startsWith('desktop-'))
    void saveDesktopPreference(choice.dataset.flowSelectChoice.slice(8), choice.dataset.value);
  const toggle = event.target.closest('[data-desktop-toggle]');
  if (toggle)
    void saveDesktopPreference(
      toggle.dataset.desktopToggle,
      !desktopPreferences[toggle.dataset.desktopToggle],
    );
});
async function controlAgentRecording(recording) {
  const { action, meeting_id: meetingId } = recording;
  if (action === 'start') {
    const tracks = recording.audio_tracks || ['mic'];
    const meeting = await breviaClient.start(
      { ...recording, agent_control: true },
      { mic: tracks.includes('mic'), system: tracks.includes('system') },
      recording.device_id,
    );
    if (meeting?.model_required) return meeting;
    activateMeeting(meeting, recording);
    return { meeting_id: meeting.id, state: 'recording', confirmed: true };
  }
  const activeId = breviaClient.state.meeting?.id;
  if (!meetingActive || !activeId || (meetingId && meetingId !== activeId))
    throw new Error(t('操作未完成，请在主窗口查看'));
  if (action === 'stop') {
    if (!(await stopCurrentRecording({ currentTarget: document.querySelector('#end-meeting') })))
      throw new Error(desktopSaveError || t('录音仍在保存，请稍后重试退出'));
    return { meeting_id: activeId, state: 'stopped', confirmed: true };
  }
  const paused = action === 'pause',
    wasPaused = meetingPaused();
  if (paused !== wasPaused) {
    await breviaClient.pause(paused);
    document.querySelector('#pause').dataset.paused = String(paused);
    renderPauseButton();
    if (paused) clearInterval(timer);
    else startTimer();
  }
  return { meeting_id: activeId, state: paused ? 'paused' : 'recording', confirmed: true };
}
async function capsuleNotes(action, meetingId, note) {
  const live = meetingActive && meetingId === breviaClient?.state.meeting?.id;
  const playback = !meetingActive && playbackStarted && meetingId === currentMeetingDetail?.id;
  if (
    !meetingId ||
    (!live && !playback) ||
    (live && document.querySelector('#end-meeting').getAttribute('aria-busy') === 'true')
  )
    throw new Error(t('操作未完成，请在主窗口查看'));
  if ((live && liveNotesRoot.inert) || (playback && uiData.detail.notesEditing))
    throw new Error(t('请先保存或取消电脑上的笔记编辑。'));
  const current = live ? currentNotesMarkdown() : uiData.detail.notes || '';
  if (action === 'read-notes') {
    if (live) return current;
    const meeting = await window.brevia.meeting.get({ meeting_id: meetingId });
    if (
      currentMeetingDetail?.id !== meetingId ||
      !playbackStarted ||
      uiData.detail.notesEditing ||
      (uiData.detail.notes || '') !== current
    )
      throw new Error(t('电脑笔记已更新，请重新核对。'));
    return (currentMeetingDetail.notes = uiData.detail.notes = meeting.notes || '');
  }
  if (!note || (current !== note.base && current !== note.text))
    throw new Error(t('电脑笔记已更新，请重新核对。'));
  if (live) {
    replaceLiveNotes(note.text);
    // 胶囊读取的是当前草稿，写盘时仍按主窗口串行队列的已保存版本校验。
    await persistNotes(meetingId, note.text);
  } else {
    currentMeetingDetail.notes = uiData.detail.notes = note.text;
    try {
      await persistNotes(meetingId, note.text, note.base);
    } catch (error) {
      if (
        currentMeetingDetail?.id === meetingId &&
        !uiData.detail.notesEditing &&
        uiData.detail.notes === note.text
      )
        currentMeetingDetail.notes = uiData.detail.notes = current;
      if (error.detail === '电脑笔记已更新，请重新核对。')
        throw new Error(t('电脑笔记已更新，请重新核对。'));
      throw error;
    } finally {
      if (
        currentMeetingDetail?.id === meetingId &&
        !uiData.detail.notesEditing &&
        activeView === 'detail' &&
        detailActiveTab === 'notes'
      )
        renderMeetingDetail();
    }
  }
  return true;
}
if (window.brevia?.desktop) {
  void window.brevia.desktop
    .preferences()
    .then((preferences) => {
      desktopPreferences = preferences;
      renderDesktopPreferences();
      scheduleDesktopRecording();
    })
    .catch((error) => showToast(error.message, undefined, 'error'));
  window.brevia.on(
    'desktop.action',
    async ({ action, requestId, suggestionId, tab, meetingId, background, recording, note }) => {
      let error, result;
      try {
        if (['playback-pause', 'playback-stop'].includes(action)) {
          if (meetingActive || !playbackStarted || currentMeetingDetail?.id !== meetingId)
            throw new Error(t('操作未完成，请在主窗口查看'));
          if (action === 'playback-stop') miniPlaybackClose.click();
          else {
            clearSegmentPlayback();
            if (playerAudio.paused) await playerAudio.play();
            else playerAudio.pause();
          }
        }
        if (action === 'read-notes' || action === 'save-notes')
          result = await capsuleNotes(action, meetingId, note);
        if (action === 'agent-recording') result = await controlAgentRecording(recording);
        if (action === 'agent-devices') result = await breviaClient.listMicrophones();
        if (
          ['pause', 'stop', 'mark', 'accept', 'ignore'].includes(action) &&
          (!meetingActive || meetingId !== breviaClient?.state.meeting?.id)
        )
          throw new Error(t('操作未完成，请在主窗口查看'));
        if (
          action === 'pause' &&
          !(await pauseCurrentRecording({ currentTarget: document.querySelector('#pause') }))
        )
          throw new Error(t('操作未完成，请在主窗口查看'));
        if (
          action === 'stop' &&
          !(await stopCurrentRecording({ currentTarget: document.querySelector('#end-meeting') }))
        )
          throw new Error(desktopSaveError || t('录音仍在保存，请稍后重试退出'));
        if (action === 'mark') {
          if (meetingPaused()) throw new Error(t('已暂停'));
          document.querySelector('#mark-important').click();
        }
        if (['accept', 'ignore'].includes(action)) {
          if (!latestAiSuggestion || latestAiSuggestion.id !== suggestionId)
            throw new Error(t('建议已更新，请重试'));
          if (action === 'accept') {
            if (!(await acceptAiSuggestion(latestAiSuggestion.text)))
              throw new Error(t('操作未完成，请在主窗口查看'));
          } else document.querySelector('[data-ai-ignore]')?.click();
        }
        if (action === 'confirm-quit') result = await confirmQuitRecording();
        if (action === 'quick') await startQuickRecording({ background });
        if (action === 'prepare') {
          await meetingTabs.prepare('record');
        }
        if (action === 'settings') {
          showView('settings');
        }
        if (action === 'ai-settings') openModal('ai-features');
        if (action === 'models') openModal('models');
        if (action === 'return') {
          if (meetingActive) {
            await returnToLiveMeeting();
            if (tab === 'notes') liveNotesRoot.scrollIntoView({ block: 'nearest' });
          } else if (playbackStarted && currentMeetingDetail?.id === meetingId) {
            playbackCapsuleId = undefined;
            syncPlaybackCapsuleControls();
            showView('detail');
          } else if (desktopSavedMeeting) await openMeetingRow(crumb, desktopSavedMeeting.id);
        }
        if (action === 'flush') {
          clearTimeout(liveNotesSaveTimer.current);
          if (meetingActive)
            await persistNotes(breviaClient?.state.meeting?.id, currentNotesMarkdown());
          await notesSavePending;
          if (uiData.detail.notesEditing || uiData.detail.summaryEditing || correctionDraft)
            throw new Error(t('请先保存或取消当前编辑后退出'));
        }
      } catch (failure) {
        error = String(failure.detail || failure.message).slice(0, 2000);
      } finally {
        publishDesktopRecording();
        await window.brevia.desktop.complete({
          requestId,
          ...(error ? { error } : {}),
          ...(result !== undefined ? { result } : {}),
        });
      }
    },
  );
}
scheduleDesktopRecording();

let desktopShortcutCapture = null;
async function finishDesktopShortcutCapture(value, restoreFocus = false) {
  const capture = desktopShortcutCapture;
  if (!capture) return;
  if (capture.finishing) return capture.finishing;
  clearTimeout(capture.timer);
  capture.finishing = complete();
  return capture.finishing;

  async function complete() {
    try {
      await window.brevia.desktop.editShortcuts({ editing: false });
      if (value !== undefined) await saveDesktopPreference(capture.key, value);
    } catch (error) {
      showToast(error.detail || error.message, undefined, 'error');
    } finally {
      desktopShortcutCapture = null;
      const button = document.querySelector(`[data-shortcut-control="${capture.key}"]`);
      if (button) {
        const row = button.closest('.preference-row');
        button.innerHTML = desktopShortcutValue(desktopPreferences[capture.key]);
        button.setAttribute(
          'aria-label',
          `${row.querySelector('h3').textContent} · ${desktopShortcutLabel(desktopPreferences[capture.key])}`,
        );
        button.setAttribute('aria-pressed', 'false');
        button.title = t('录制快捷键');
        if ((restoreFocus || value !== undefined) && activeView === 'settings' && !activeModal)
          button.focus();
      }
    }
  }
}
document.addEventListener('click', async (event) => {
  const action = event.target.closest(
    '[data-shortcut-control], [data-shortcut-clear], [data-shortcut-reset]',
  );
  if (!action || action.disabled || desktopSettingsBusy) return;
  if (desktopShortcutCapture) {
    const same = desktopShortcutCapture.button === action;
    await finishDesktopShortcutCapture();
    if (same || desktopShortcutCapture || !action.isConnected) return;
  }
  const button = action.closest('.desktop-shortcut').querySelector('[data-shortcut-control]');
  const key = button.dataset.shortcutControl;
  if (action !== button) {
    await saveDesktopPreference(
      key,
      action.hasAttribute('data-shortcut-reset') ? desktopShortcutDefault(key) : '',
    );
    document.querySelector(`[data-shortcut-control="${key}"]`)?.focus();
    return;
  }
  const capture = { key, button };
  desktopShortcutCapture = capture;
  button.focus();
  button.setAttribute('aria-pressed', 'true');
  button.textContent = t('请按组合键');
  button.setAttribute('aria-label', t('请按组合键，Esc 取消，退格清除'));
  button.title = t('无需切换窗口；组合键需包含 Ctrl、Alt 或 Command。Esc 取消，退格清除。');
  try {
    await window.brevia.desktop.editShortcuts({ editing: true });
    if (desktopShortcutCapture !== capture || capture.finishing) return;
    button.focus();
    capture.timer = setTimeout(() => void finishDesktopShortcutCapture(), 60000);
  } catch (error) {
    await finishDesktopShortcutCapture();
    showToast(error.detail || error.message, undefined, 'error');
  }
});
document.addEventListener(
  'keydown',
  (event) => {
    if (!desktopShortcutCapture) return;
    if (event.key === 'Tab') {
      void finishDesktopShortcutCapture();
      return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
    if (desktopShortcutCapture.finishing || event.repeat || event.isComposing) return;
    if (event.key === 'Escape') void finishDesktopShortcutCapture(undefined, true);
    else if (['Backspace', 'Delete'].includes(event.key)) void finishDesktopShortcutCapture('');
    else {
      const value = desktopShortcutFromEvent(event);
      if (value) void finishDesktopShortcutCapture(value);
    }
  },
  true,
);
document.addEventListener('focusout', (event) => {
  if (event.target === desktopShortcutCapture?.button) void finishDesktopShortcutCapture();
});
window.addEventListener('blur', () => void finishDesktopShortcutCapture());
