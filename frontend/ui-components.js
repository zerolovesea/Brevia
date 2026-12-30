/** 在文本插入到组件标记之前进行转义。@param {string} value 原始文本。@returns {string} 安全的 HTML 文本。 */
const escapeHtml = (value) =>
  String(value ?? '').replace(
    /[&<>'"]/g,
    (character) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[character],
  );
/** 统一的勾选 SVG 图标（线框风格，颜色跟随 currentColor，由各状态的绿色类控制）。@type {string} */
const checkIconSvg =
  '<svg class="check-icon" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="m3 8.5 3.2 3.2L13 4.5" /></svg>';
/** 界面共用线框图标；名称固定，外部文本不参与 SVG 插值。 */
function interfaceIcon(name) {
  const paths = {
    headphones:
      '<path d="M3 14v-2a9 9 0 1 1 18 0v2M5 13h2v8H5a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2ZM19 13h-2v8h2a2 2 0 0 0 2-2v-4a2 2 0 0 0-2-2Z"/>',
    book: '<path d="M12 6C9 4 6 4 2 5v14c4-1 7-1 10 1 3-2 6-2 10-1V5c-4-1-7-1-10 1v14"/>',
    link: '<path d="m10 13 4-4M8 16l-1 1a4 4 0 0 1-6-6l4-4a4 4 0 0 1 6 0m2 1 1-1a4 4 0 0 1 6 6l-4 4a4 4 0 0 1-6 0"/>',
    branch: '<path d="M4 20 20 4M8 16h8M12 12V5M15 9h5"/>',
    github:
      '<g transform="scale(1.5)"><path fill="currentColor" stroke="none" d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82A7.65 7.65 0 0 1 8 4.73c.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0 0 16 8c0-4.42-3.58-8-8-8Z"/></g>',
    chat: '<path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5H5l-3 2 1.8-5A8.5 8.5 0 1 1 21 11.5Z"/><path d="M8 11h.01M12 11h.01M16 11h.01" stroke-width="2"/>',
    list: '<path d="M8 6h13M8 12h13M8 18h13"/><circle cx="3" cy="6" r=".8" fill="currentColor"/><circle cx="3" cy="12" r=".8" fill="currentColor"/><circle cx="3" cy="18" r=".8" fill="currentColor"/>',
    copy: '<rect x="8" y="8" width="12" height="13" rx="2"/><path d="M16 8V3H4v14h4"/>',
    laptop: '<rect x="4" y="3" width="16" height="14" rx="2"/><path d="M2 20h20"/>',
    notes: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/>',
    document:
      '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6M8 13h8M8 17h6"/>',
    file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6"/>',
    folder:
      '<path d="M3 7V5a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/>',
    microphone:
      '<rect x="9" y="2" width="6" height="13" rx="3"/><path d="M6 11a6 6 0 0 0 12 0M12 17v5M8 22h8"/>',
    apple:
      '<path d="M13 6c0-3 2-4 4-4 0 2-1 4-4 4Z"/><path d="M17 12c0-2 1-3 3-4-1-2-4-3-6-2l-2 1-2-1C5 4 2 8 3 13c1 5 3 9 5 9l4-1 4 1c2 0 4-4 5-6-3-1-4-2-4-4Z"/>',
    android:
      '<path d="m7 3 2 3m8-3-2 3M5 11V9a7 7 0 0 1 14 0v2H5ZM5 13h14v6H5zM8 19v3m8-3v3M2 13v6m20-6v6"/><path d="M9 9h.01M15 9h.01"/>',
    'cloud-upload':
      '<path d="M7 18H6a4 4 0 0 1-.8-7.9 7 7 0 0 1 13.6 0A4 4 0 0 1 18 18h-1M12 21V10m-4 4 4-4 4 4"/>',
    'device-phone':
      '<rect x="6" y="2" width="12" height="20" rx="2"/><circle cx="12" cy="18" r=".7" fill="currentColor"/>',
    phone: '<rect x="6" y="2" width="12" height="20" rx="2"/><path d="M10 18h4"/>',
    advanced:
      '<path d="M4 6h16M4 12h16M4 18h16"/><circle cx="9" cy="6" r="2"/><circle cx="16" cy="12" r="2"/><circle cx="8" cy="18" r="2"/>',
    settings:
      '<path d="m9.5 3-.5 2-2 1.2-2-.6-2.5 4.3L4 11.3v2.4l-1.5 1.4L5 19.4l2-.6 2 1.2.5 2h5l.5-2 2-1.2 2 .6 2.5-4.3-1.5-1.4v-2.4l1.5-1.4L19 5.6l-2 .6L15 5l-.5-2Z"/><circle cx="12" cy="12.5" r="3"/>',
    window: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18"/>',
    sidebar: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/>',
    pin: '<path d="m14 3 7 7-4 1-4 5-2-2-6 6 6-6-2-2 5-4z"/>',
    capsule: '<rect x="2" y="7" width="20" height="10" rx="5"/><path d="M7 12h6"/>',
    close: '<path d="m5 5 14 14M19 5 5 19"/>',
    check: '<path d="m5 12 4 4L19 6"/>',
    history: '<path d="M3 4v6h6M3.5 10a9 9 0 1 1 1.7 7M12 7v5l3 2"/>',
    'search-list': '<path d="M3 5h17M3 11h6M3 17h5M18 17l3 3"/><circle cx="15" cy="14" r="4"/>',
    calendar: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18"/>',
    refresh: '<path d="M20 4v6h-6M20 10a8 8 0 1 0-1 7"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5 19 19M5 19l1.5-1.5M17.5 6.5 19 5"/>',
    moon: '<path d="M20 14A9 9 0 0 1 10 3a9 9 0 1 0 10 11Z"/>',
    minimize: '<path d="M5 12h14"/>',
    restore: '<path d="M3 10a9 9 0 1 1 2 8M3 4v6h6"/>',
    'arrow-up': '<path d="M12 20V4m-6 6 6-6 6 6"/>',
    'arrow-down': '<path d="M12 4v16m-6-6 6 6 6-6"/>',
    model: '<path d="m12 2 9 5v10l-9 5-9-5V7zM3 7l9 5 9-5M12 12v10"/>',
    cpu: '<rect x="5" y="5" width="14" height="14" rx="2"/><path d="M9 2v3M15 2v3M9 19v3M15 19v3M2 9h3M2 15h3M19 9h3M19 15h3"/><rect x="9" y="9" width="6" height="6" rx="1"/>',
    ai: '<path d="m12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5z"/>',
    globe:
      '<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/>',
    eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
    back: '<path d="m15 18-6-6 6-6"/>',
    appearance: '<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M12 17v4M8 21h8"/>',
    storage:
      '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 4 16 4 16 0V5M4 12c0 4 16 4 16 0"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7h.01"/>',
    play: '<path d="m9 6 9 6-9 6z" fill="currentColor" stroke="none"/>',
    volume: '<path d="M3 9h4l5-4v14l-5-4H3zM16 8a6 6 0 0 1 0 8M19 5a10 10 0 0 1 0 14"/>',
    muted: '<path d="M3 9h4l5-4v14l-5-4H3zM17 9l5 6m0-6-5 6"/>',
    expand: '<path d="M8 3H3v5M16 3h5v5M21 16v5h-5M3 16v5h5"/>',
    pause: '<path d="M8 4v16M16 4v16"/>',
    stop: '<rect x="5" y="5" width="14" height="14" rx="1"/>',
    record:
      '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5" fill="currentColor" stroke="none"/>',
    recording: '<circle cx="12" cy="12" r="8" fill="currentColor" stroke="none"/>',
    'play-circle': '<circle cx="12" cy="12" r="9"/><path d="m10 8 6 4-6 4z"/>',
    plus: '<path d="M12 4v16M4 12h16"/>',
    upload: '<path d="M12 16V3m-5 5 5-5 5 5M4 14v7h16v-7"/>',
    search: '<circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/>',
    trash: '<path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7"/>',
    download: '<path d="M12 3v13m-5-5 5 5 5-5M4 16v5h16v-5"/>',
    translate:
      '<path d="M2 5h12M8 2v3M4 5c0 5 4 9 9 11M12 5c0 5-4 9-9 11M13 21l4-11 5 11M15 17h5"/>',
    music:
      '<path d="M10 18V5l10-2v13M10 8l10-2"/><ellipse cx="6" cy="18" rx="4" ry="3"/><ellipse cx="16" cy="16" rx="4" ry="3"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    captions: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 11h3m4 0h3M7 15h10"/>',
    waveform: '<path d="M4 10v4M8 5v14M12 2v20M16 6v12M20 10v4"/>',
    bookmark: '<path d="M6 3h12v18l-6-4-6 4z"/>',
    'checkbox-checked':
      '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="m8 12 3 3 5-6"/>',
    checkbox: '<rect x="4" y="4" width="16" height="16" rx="2"/>',
    more: '<path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="3"/>',
    warning: '<path d="m12 3 10 18H2zM12 9v5M12 17h.01"/>',
    'arrow-right': '<path d="M4 12h16m-6-6 6 6-6 6"/>',
    edit: '<path d="m16 3 5 5L8 21H3v-5ZM14 5l5 5"/>',
    person: '<circle cx="12" cy="7" r="4"/><path d="M4 21v-3c0-6 16-6 16 0v3"/>',
    'chevron-down': '<path d="m6 9 6 6 6-6"/>',
    'chevron-up': '<path d="m6 15 6-6 6 6"/>',
    'chevron-right': '<path d="m9 6 6 6-6 6"/>',
    'split-view': '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M13 4v16"/>',
    notebook:
      '<rect x="5" y="3" width="15" height="18" rx="2.5"/><path d="M9 3v18M3 7h4m-4 5h4m-4 5h4m5-10h5"/>',
    'skip-back':
      '<path d="M8 3 4 7l4 4M4 7h8a8 8 0 1 1-7.5 10.8"/><text x="12" y="17" text-anchor="middle" stroke="none" fill="currentColor" font-size="8" font-weight="600" font-family="system-ui, sans-serif">15</text>',
    'skip-forward':
      '<path d="m16 3 4 4-4 4m4-4h-8a8 8 0 1 0 7.5 10.8"/><text x="12" y="17" text-anchor="middle" stroke="none" fill="currentColor" font-size="8" font-weight="600" font-family="system-ui, sans-serif">15</text>',
  };
  return `<svg class="interface-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${globalThis.workspaceIcons?.[name] || paths[name] || paths.document}</svg>`;
}
/** 长任务名称可截断，真实百分比独立占位。 */
function renderTaskProgressLabel(label, percent) {
  return `<span class="task-progress-label" title="${escapeHtml(label)}">${escapeHtml(label)}</span>${percent === undefined ? '' : `<span class="task-progress-value"> · ${percent}%</span>`}`;
}
/** 引导仅表达现有步骤；内容和提交事件仍由各步骤拥有。 */
function renderOnboardingRail(kind, displayLocale = locale) {
  const translate = (key) => window.BreviaLocaleData.translate(key, displayLocale);
  const stages = ['language', 'permissions', 'setup', 'ai', 'phone'];
  const active = Math.max(0, stages.indexOf(kind));
  const motion = stages.includes(kind);
  const labels = ['语言', '权限', '模型与存储', 'AI 功能', '手机连接'];
  const details = [
    '选择界面语言',
    '授予必要权限',
    '选择 AI 模型与本地存储',
    '配置记录与总结能力',
    '可选，将手机与 Brevia 连接',
  ];
  return `<aside class="onboarding-rail${motion ? ' onboarding-motion-rail' : ''}"><div class="onboarding-brand-lockup" translate="no"><img class="onboarding-brand" src="./assets/brevia-logo.svg" alt="Brevia" /></div>${motion ? window.BreviaOnboardingMotion.render(kind, displayLocale) : `<p>${escapeHtml(translate('录制会议，转写内容，生成要点，帮助你专注于真正重要的事。'))}</p><div class="onboarding-mechanism">${['microphone', 'document', 'list'].map((icon, index) => `${index ? `<i aria-hidden="true">${interfaceIcon('arrow-right')}</i>` : ''}<span>${interfaceIcon(icon)}<b>${escapeHtml(translate(['录制会议', '转写文字', '生成笔记'][index]))}</b><small>${escapeHtml(translate(['高质量录音', '快速准确', '提炼要点'][index]))}</small></span>`).join('')}</div>`}<ol>${labels.map((label, index) => `<li${index === active ? ' aria-current="step"' : ''}><span>${motion && index < active ? interfaceIcon('check') : index + 1}</span><div>${escapeHtml(translate(label))}${motion ? '' : `<small>${escapeHtml(translate(details[index]))}</small>`}</div></li>`).join('')}</ol></aside>`;
}
/** 设置导航与内容共用原有动作键，避免产生第二套设置状态。 */
function renderSettingsNavigation(kind) {
  const groups = [
    [
      '应用设置',
      [
        ['general', '通用', 'settings'],
        ['advanced-settings', '进阶设置', 'advanced'],
        ['whats-new', '关于与更新', 'info'],
      ],
    ],
    [
      'AI 功能',
      [
        ['models', '模型库', 'model-library'],
        ['ai-features', 'AI 功能', 'ai'],
        ['prompts', '提示词', 'prompt-template'],
        ['agent-settings', 'Agent 与 MCP', 'advanced'],
        ['glossary', '术语库', 'notebook'],
        ['speaker-profiles', '声纹管理', 'microphone'],
      ],
    ],
    [
      '设备与数据',
      [
        ['device-connection', '设备连接', 'phone'],
        ['storage', '存储与隐私', 'storage'],
      ],
    ],
  ];
  const current = ['summary-model', 'ai-assist'].includes(kind) ? 'ai-features' : kind;
  return `<nav class="settings-navigation preferences-navigation" aria-label="${escapeHtml(t('设置'))}"><header class="preferences-navigation-heading" data-tauri-drag-region><button type="button" class="settings-workspace-back" data-view="home" aria-label="${escapeHtml(t('返回会议库'))}">${interfaceIcon('back')}</button><h2 data-tauri-drag-region>${escapeHtml(t('设置'))}</h2></header><div class="preferences-navigation-search"><label class="settings-search">${interfaceIcon('search')}<input type="search" data-settings-search placeholder="${escapeHtml(t('搜索设置'))}" aria-label="${escapeHtml(t('搜索设置'))}" autocomplete="off" spellcheck="false" /></label></div><div class="settings-nav-sections">${groups.map(([heading, items]) => `<section class="settings-nav-group"><h3>${escapeHtml(t(heading))}</h3><div class="preferences-navigation-items">${items.map(([key, label, icon]) => `<button type="button" data-settings-page="${key}"${key === current ? ' aria-current="page"' : ''}>${interfaceIcon(icon)}<span>${escapeHtml(t(label))}</span></button>`).join('')}</div></section>`).join('')}<p class="settings-search-empty" role="status" hidden>${escapeHtml(t('未找到设置'))}</p></div></nav>`;
}
const settingsModalMarkup = () =>
  `<section class="modal-panel ui-surface" role="dialog" aria-modal="true"><header class="modal-head ui-surface-heading"><div class="modal-title"><h2></h2><p></p></div><button class="modal-close" type="button" aria-label="关闭">${interfaceIcon('close')}</button></header><div class="modal-body"></div></section>`;
function renderAgentSetupGuide(agentSettings) {
  return [
    t(
      '请先读取下面的 Brevia Skill，再通过 CLI 检查连接。后续按 Skill 中的说明执行我的请求；仅在我明确要求时开始录音。',
    ),
    '',
    `${t('Skill 文件')}: ${agentSettings.skill_path}`,
    `${t('CLI 路径')}: ${agentSettings.cli_path}`,
    `BREVIA_DATA_DIR: ${agentSettings.mcp.env.BREVIA_DATA_DIR}`,
    '',
    'status --no-start',
  ].join('\n');
}
function renderAgentSettingsPage(value, agentSettingsBusy = false, agentSettingsError = '') {
  const needsEnable =
    !value.enabled || ['read', 'infer', 'record'].some((key) => !value.permissions[key]);
  const status = !value.enabled ? t('服务已停用') : value.status?.ready ? t('就绪') : t('准备中');
  const examples = [
    ['search', '用 Brevia 查找讨论发布计划的会议，并列出决定和待办。'],
    ['captions', '用 Brevia 将我提供的音频转成带时间戳的字幕，保存到我指定的文件夹。'],
    ['microphone', '用 Brevia 查看录音设备，然后用电脑麦克风开始录音。'],
  ];
  return `<div class="preferences-content agent-settings">
    <section class="preferences-section agent-connection">
      <header class="agent-access-heading"><span class="agent-access-icon">${interfaceIcon('laptop')}</span><h3>Skill + CLI</h3><span class="agent-status" data-state="${!value.enabled ? 'off' : value.status?.ready ? 'ready' : 'pending'}" data-agent-status role="status">${escapeHtml(status)}</span></header>
      <p class="agent-intro">${t('适合 Codex、Claude Code 等能操作本机的 Agent。')}</p>
      ${needsEnable ? `<div class="agent-enable"><p>${t('本机接入尚未启用完整能力。启用后，Agent 可查询会议、运行推理和控制录音。')}</p><button type="button" class="secondary" data-agent-enable${agentSettingsBusy ? ' disabled' : ''}>${t('启用本机接入')}</button></div>` : ''}
      <div class="agent-step-heading"><span>${t('允许 Agent 导入术语')}</span><button type="button" class="preference-toggle" role="switch" aria-label="${t('允许 Agent 导入术语')}" aria-checked="${Boolean(value.permissions.glossary)}" data-agent-glossary${agentSettingsBusy || !value.enabled ? ' disabled' : ''}><span></span></button></div>
      <ol class="agent-steps">
        <li><span class="agent-step-number" aria-hidden="true">1</span><div class="agent-step-content"><div class="agent-step-heading"><h3>${t('连接你的 Agent')}</h3></div><p>${t('把以下提示词复制并发送给你的 Agent（Codex、Claude Code 等）。')}</p><div class="agent-guide-block"><pre class="agent-guide">${escapeHtml(renderAgentSetupGuide(value))}</pre><button type="button" class="icon-button agent-guide-copy" data-agent-copy="guide" title="${t('复制引导语')}" aria-label="${t('复制引导语')}"><span data-copy-icon>${interfaceIcon('copy')}</span></button></div></div></li>
        <li><span class="agent-step-number" aria-hidden="true">2</span><div class="agent-step-content"><div class="agent-step-heading"><h3>${t('试着这样提问')}</h3></div><div class="agent-examples">${examples.map(([icon, prompt]) => `<button type="button" class="agent-example" data-agent-copy="prompt" data-agent-prompt="${escapeHtml(t(prompt))}" title="${t('复制到剪贴板')}">${interfaceIcon(icon)}<span>${escapeHtml(t(prompt))}</span><span data-copy-icon>${interfaceIcon('copy')}</span></button>`).join('')}</div></div></li>
      </ol>
    </section>
    <section class="preferences-section agent-connection"><div class="agent-step-heading"><h3>MCP</h3><button type="button" class="secondary" data-agent-copy="mcp">${interfaceIcon('copy')}${t('复制 MCP 配置')}</button></div><p class="agent-intro">${t('用于支持 MCP 的客户端。复制配置到客户端的 MCP 设置，重新连接后即可使用。')}</p><details class="agent-cli"><summary>${interfaceIcon('chevron-right')}${t('CLI 路径')}</summary><div class="agent-cli-path"><code title="${escapeHtml(value.cli_path)}">${escapeHtml(value.cli_path)}</code><button type="button" class="secondary" data-agent-copy="cli" title="${t('复制路径')}">${interfaceIcon('copy')}<span>${t('复制路径')}</span></button></div></details></section>
    <p class="settings-inline-error" data-agent-error role="status"${agentSettingsError || value.status?.error ? '' : ' hidden'}>${escapeHtml(agentSettingsError || value.status?.error || '')}</p>
  </div>`;
}
function filterSettingsNavigation(input) {
  const navigation = input.closest('.settings-navigation');
  const query = input.value.trim().toLocaleLowerCase();
  let matches = 0;
  navigation.querySelectorAll('.settings-nav-group').forEach((group) => {
    let visible = false;
    group.querySelectorAll('[data-settings-page]').forEach((button) => {
      button.hidden = !button.textContent.toLocaleLowerCase().includes(query);
      if (!button.hidden) {
        visible = true;
        matches++;
      }
    });
    group.hidden = !visible;
  });
  navigation.querySelector('.settings-search-empty').hidden = matches > 0;
}
document.addEventListener('input', (event) => {
  if (event.target.matches?.('[data-settings-search]')) filterSettingsNavigation(event.target);
});
let pageTooltip;
let tooltipAnchor;
let tooltipTimer;
let lastIconTooltip = -Infinity;
/** 将所有悬浮说明挂到 body，避免被任意视图或滚动区裁切。 */
function showPageTooltip(anchor) {
  const text = anchor.dataset.tooltip || anchor.getAttribute('aria-label');
  if (typeof document === 'undefined') return;
  pageTooltip ||= Object.assign(document.createElement('div'), {
    className: 'page-tooltip',
    role: 'tooltip',
    onpointerleave: hidePageTooltip,
  });
  if (!pageTooltip.parentNode) document.body.append(pageTooltip);
  const quick = anchor.matches('[data-quick-recording]');
  const icon = anchor.matches('button,a') && !quick;
  const marker = anchor.matches('[data-player-marker]');
  pageTooltip.classList.toggle('playback-preview', marker);
  pageTooltip.classList.toggle('icon-tooltip', icon && !marker);
  pageTooltip.classList.toggle('quick-recording-tooltip', quick);
  const polish = anchor.matches('.polish-change');
  pageTooltip.classList.toggle('polish-original-tooltip', polish);
  const original = anchor.matches('.polish-original');
  if (marker) {
    pageTooltip.innerHTML = renderPlaybackPreview(anchor.dataset);
  } else if (original) {
    const copy = anchor.closest('.segment').querySelector('.segment-copy > p:not(.translation)');
    pageTooltip.textContent = t('原文') + ' · ';
    for (const { before, after } of polishChanges(text, copy.textContent)) {
      if (before.trim() && !after.trim()) {
        const removed = document.createElement('mark');
        removed.textContent = before;
        pageTooltip.append(removed);
      } else pageTooltip.append(before);
    }
  } else pageTooltip.textContent = text || '';
  if (!pageTooltip.textContent) return;
  pageTooltip.hidden = false;
  // 日历等顶层浮窗中的图标不能被浮窗自身遮挡。
  if (anchor.closest(':popover-open')) {
    pageTooltip.popover = 'manual';
    pageTooltip.showPopover();
  }
  pageTooltip.style.visibility = 'hidden';
  pageTooltip.scrollTop = 0;
  const rect = anchor.getBoundingClientRect();
  const box = pageTooltip.getBoundingClientRect();
  // 长原文需要把鼠标从图标移进提示框内滚动，两者之间不能留空隙。
  const scrollable = polish && pageTooltip.scrollHeight > pageTooltip.clientHeight;
  pageTooltip.classList.toggle('polish-scrollable', scrollable);
  const gap = scrollable ? 0 : 8;
  const rail = icon && anchor.closest('.window-actions,.navigation-brand');
  const left = rail
    ? rect.right + gap
    : icon || original
      ? rect.left + (rect.width - box.width) / 2
      : rect.left;
  const x = Math.max(8, Math.min(left, window.innerWidth - box.width - 8));
  pageTooltip.style.left = `${x}px`;
  if (marker) pageTooltip.style.setProperty('--marker-x', `${rect.left + rect.width / 2 - x}px`);
  const above = rect.top - box.height - gap;
  const top = rail
    ? rect.top + (rect.height - box.height) / 2
    : (quick || polish || icon) && above < 40
      ? rect.bottom + gap
      : above;
  pageTooltip.style.top = `${Math.max(8, Math.min(top, window.innerHeight - box.height - 8))}px`;
  pageTooltip.style.visibility = '';
}
function hidePageTooltip() {
  if (tooltipTimer) clearTimeout(tooltipTimer);
  tooltipTimer = undefined;
  tooltipAnchor = null;
  if (!pageTooltip || pageTooltip.hidden) return;
  if (pageTooltip.matches('.icon-tooltip, .playback-preview')) lastIconTooltip = performance.now();
  if (pageTooltip.popover) {
    if (pageTooltip.matches(':popover-open')) pageTooltip.hidePopover();
    pageTooltip.removeAttribute('popover');
  }
  pageTooltip.hidden = true;
}
if (typeof document !== 'undefined') {
  // Enter 点击没有持续的 :active 状态，在业务处理前给出同样的短按压反馈。
  const keyboardButtonPresses = new WeakMap();
  document.addEventListener(
    'click',
    (event) => {
      if (!event.isTrusted || event.detail !== 0) return;
      const button = event.target.closest('button, a');
      if (
        !button ||
        button.matches(':disabled, [aria-disabled="true"]') ||
        getComputedStyle(button).getPropertyValue('--button-press-feedback').trim() !== '1' ||
        matchMedia('(prefers-reduced-motion: reduce)').matches
      )
        return;
      keyboardButtonPresses.get(button)?.cancel();
      keyboardButtonPresses.set(
        button,
        button.animate([{ scale: '1' }, { scale: '.98', offset: 80 / 260 }, { scale: '1' }], {
          duration: 260,
          easing: 'cubic-bezier(.16,1,.3,1)',
        }),
      );
    },
    true,
  );
  // 只约束最上层受保护弹窗；连续设置页仍可正常访问侧栏。
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Tab') return;
    const panels = [...document.querySelectorAll('[role="dialog"][aria-modal="true"]')].filter(
      (node) => node.getClientRects().length && !node.closest('[inert]'),
    );
    const panel = panels.find((node) => node.closest('.confirmation-modal')) || panels.at(-1);
    if (!panel) return;
    const controls = [
      ...panel.querySelectorAll(
        'button, input, select, textarea, summary, a[href], [tabindex="0"]',
      ),
    ].filter((node) => !node.disabled && node.getClientRects().length);
    if (!controls.length) return;
    const index = controls.indexOf(document.activeElement);
    if (
      index < 0 ||
      (!event.shiftKey && index === controls.length - 1) ||
      (event.shiftKey && index === 0)
    ) {
      event.preventDefault();
      controls[event.shiftKey ? controls.length - 1 : 0].focus();
    }
  });
  document.addEventListener(
    'scroll',
    (event) => {
      if (
        tooltipAnchor &&
        event.target !== pageTooltip &&
        (event.target.contains?.(tooltipAnchor) || tooltipAnchor.matches('.polish-change'))
      )
        hidePageTooltip();
    },
    true,
  );
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') hidePageTooltip();
    if (
      event.target.matches?.('.polish-change') &&
      pageTooltip?.matches('.polish-scrollable:not([hidden])') &&
      (event.key === 'ArrowDown' || event.key === 'ArrowUp')
    ) {
      event.preventDefault();
      pageTooltip.scrollBy(0, event.key === 'ArrowDown' ? 56 : -56);
    }
  });
  // 复用一个浮层。第一枚图标短暂停留后显示，横移到相邻图标时立即更新。
  function requestTooltip(anchor, keyboard) {
    if (anchor === tooltipAnchor && (!keyboard || !tooltipTimer)) return;
    hidePageTooltip();
    tooltipAnchor = anchor;
    const reveal = () => {
      tooltipTimer = undefined;
      if (anchor !== tooltipAnchor) return;
      if (!anchor.isConnected || !anchor.getClientRects().length) return hidePageTooltip();
      if (anchor.matches('[data-detail-tab]') && anchor.querySelector('span')?.offsetWidth > 1)
        return hidePageTooltip();
      showPageTooltip(anchor);
    };
    if (
      !keyboard &&
      anchor.matches('button,a') &&
      !anchor.dataset.tooltip &&
      performance.now() - lastIconTooltip > 320
    )
      tooltipTimer = setTimeout(reveal, 90);
    else reveal();
  }
  document.addEventListener('pointerover', (event) => {
    if (event.pointerType === 'touch' || event.buttons) return;
    const anchor = event.target.closest?.('[data-tooltip]');
    if (tooltipAnchor && !tooltipAnchor.isConnected) hidePageTooltip();
    if (anchor && !anchor.contains(event.relatedTarget)) requestTooltip(anchor, false);
  });
  document.addEventListener('pointerout', (event) => {
    if (
      tooltipAnchor?.contains(event.target) &&
      !tooltipAnchor.contains(event.relatedTarget) &&
      !pageTooltip?.contains(event.relatedTarget)
    )
      hidePageTooltip();
  });
  document.addEventListener('focusin', (event) => {
    const anchor = event.target.closest?.('[data-tooltip]');
    if (anchor && (anchor.matches(':focus-visible') || anchor.matches('.polish-change')))
      requestTooltip(anchor, true);
  });
  document.addEventListener('focusout', (event) => {
    if (tooltipAnchor?.contains(event.target)) hidePageTooltip();
  });
  const dismissTooltip = (event) => {
    if (tooltipAnchor && !pageTooltip?.contains(event.target)) hidePageTooltip();
  };
  document.addEventListener('pointerdown', dismissTooltip, true);
  document.addEventListener('click', dismissTooltip);
  document.addEventListener(
    'beforetoggle',
    (event) => {
      if (event.newState === 'closed' && tooltipAnchor && event.target.contains(tooltipAnchor))
        hidePageTooltip();
    },
    true,
  );
  document.addEventListener('visibilitychange', hidePageTooltip);
  document.defaultView?.addEventListener('blur', hidePageTooltip);
  document.defaultView?.addEventListener('resize', hidePageTooltip);
}
/** 格式化说话人名称，支持多语言。@param {object|string} speaker 说话人对象或名称字符串。@returns {string} 格式化的说话人名称。 */
function formatSpeakerName(speaker) {
  const name = typeof speaker === 'string' ? speaker : speaker?.name;
  if (!name) return '';
  if (speaker?.unidentified) return t('说话人');
  if (name === 'local-user' || name === 'Local user') return t('本机用户');
  const match = name.match(/^(?:(mic|system)-)?spk-(\d+)$/);
  if (match) {
    // 实时声纹的临时 ID 与自动编号不同。已登记的自定义名称保留原文。
    if (speaker?.id && speaker.id !== name && !String(speaker.id).startsWith('live-')) return name;
    const [, track, index] = match;
    const origin = track === 'mic' ? t('本机') : track === 'system' ? t('远端') : '';
    return `${origin ? `${origin} ` : ''}${t('说话人')} ${index}`;
  }
  return name;
}
// 同场会议优先分配尚未使用的颜色；改名仍沿用身份 ID。
let livePaletteMeetingId;
const liveSpeakerPalette = new Map();
function speakerColor(identity, palette) {
  let hash = 0;
  for (const letter of identity) hash = (hash * 31 + letter.codePointAt(0)) >>> 0;
  let color = hash % 6;
  if (!palette) return color;
  if (palette.has(identity)) return palette.get(identity);
  if (palette.size >= 6) color = palette.size;
  else {
    const used = new Set(palette.values());
    while (used.has(color)) color = (color + 1) % 6;
  }
  palette.set(identity, color);
  return color;
}
function renderSpeakerAvatar(speaker, palette) {
  const name = typeof speaker === 'string' ? speaker : speaker?.name || '';
  const identity = typeof speaker === 'object' ? speaker?.id || name : name;
  const color = identity && !speaker?.unidentified ? speakerColor(identity, palette) : 'unknown';
  const hue = color >= 6 ? ` style="--speaker-hue:${Math.round(color * 137.508) % 360}"` : '';
  return `<span class="speaker-avatar" data-speaker-color="${color}"${hue} aria-hidden="true">${interfaceIcon('person')}</span>`;
}
function renderLibraryMetricsItems(libraryMetrics, tag) {
  const compactNumber = new Intl.NumberFormat(tag, {
    notation: 'compact',
    maximumFractionDigits: 1,
  });
  const minutes = Math.round(libraryMetrics.meeting_duration_ms / 60000);
  const duration = new Intl.NumberFormat(tag, {
    style: 'unit',
    unit: 'minute',
    unitDisplay: 'narrow',
  });
  const items = [
    ['folder', '会议总数', libraryMetrics.meeting_count],
    ['clock', '录音总时长', minutes],
    ['waveform', '转写字数', libraryMetrics.subtitle_characters],
    ['notes', '纪要字数', libraryMetrics.summary_characters],
  ];
  return items
    .map(([icon, label, count]) => {
      const description = escapeHtml(
        t(label) + ' · ' + (icon === 'clock' ? duration.format(count) : count.toLocaleString(tag)),
      );
      const display = icon === 'clock' ? duration.format(count) : compactNumber.format(count);
      return `<span role="img" aria-label="${description}" title="${description}">${interfaceIcon(icon)}${escapeHtml(display)}</span>`;
    })
    .join('');
}
/** 判断两个视口矩形是否重叠。@param {object} first 第一个矩形。@param {object} second 第二个矩形。@returns {boolean} */
function rectanglesIntersect(first, second) {
  return (
    first.left <= second.right &&
    first.right >= second.left &&
    first.top <= second.bottom &&
    first.bottom >= second.top
  );
}
function meetingDateControl(value, label, importing = false) {
  const hint = t(importing ? '仅在日期确定时填写，用于换算录音中的相对日期。' : '确认会议日期');
  return `<span class="review-date${importing ? ' import-date' : ''}"><button type="button" class="ui-date-trigger" title="${escapeHtml(hint)}" aria-haspopup="dialog" aria-expanded="false">${interfaceIcon('calendar')}<span>${escapeHtml(label)}</span></button><input type="hidden" ${importing ? 'name="meeting-date"' : 'data-review-date'} value="${escapeHtml(value || '')}" /></span>`;
}
/** 渲染共享的自定义选择控件。
 *
 * 选项是 `[值, 文案]` 或 `[值, 文案, 角标]`。角标只在展开选项中、模型名右侧显示；
 * 选中态只保留模型名。
 * @param {string} name 提交的字段名称。@param {string} value 选中的值。@param {Array<[string, string, string?]>} options 值/标签/角标三元组。@param {boolean} activeModel 标记活动的摘要模型选择器。@returns {string} 选择框标记。 */
/** 桌面选择器与官网演示独立，保持官网原有组件契约。 */
function desktopSelect(name, value, options, activeModel = false, disabled = false) {
  const selected = options.find(([option]) => option === value) || options[0] || ['', ''];
  disabled = disabled || options.length === 0;
  return `<div class="flow-select ui-select"${activeModel ? ' data-active-summary-model' : ''}><button class="flow-select-toggle ui-select-trigger" data-flow-select-toggle type="button" aria-haspopup="listbox" aria-expanded="false"${disabled ? ' disabled' : ''}>${escapeHtml(selected[1])}<span class="select-chevron">${interfaceIcon('chevron-down')}</span></button><input type="hidden" name="${name}" value="${escapeHtml(selected[0])}" /><div class="flow-select-options ui-select-list" role="listbox" hidden>${options.map((option) => desktopSelectOption(name, selected[0], option, disabled)).join('')}</div></div>`;
}
function desktopSelectOption(name, value, option, disabled = false) {
  return `<button class="ui-select-option" type="button" role="option" data-flow-select-choice="${name}" data-value="${escapeHtml(option[0])}" data-label="${escapeHtml(option[1])}" aria-selected="${option[0] === value}"${option[0] === value ? ' aria-current="true"' : ''}${disabled ? ' disabled' : ''}><span>${escapeHtml(option[1])}</span>${option[2] ? `<em class="flow-select-badge">${escapeHtml(option[2])}</em>` : ''}<i aria-hidden="true">${interfaceIcon('check')}</i></button>`;
}
/** 桌面表单浮窗共用标题、关闭按钮和提示词展开方式。 */
function popoverHeading(key, description) {
  const help = description ? ` title="${escapeHtml(t(description))}"` : '';
  return `<header class="ui-popover-heading"><strong${help}>${escapeHtml(t(key))}</strong>
    <button type="button" class="icon-button" data-dismiss aria-label="${escapeHtml(t('关闭'))}">${interfaceIcon('close')}</button></header>`;
}
function popoverPrompt(text, summary = false, expanded = !!text) {
  const placeholder = summary ? '输入希望 AI 遵循的要求…' : '例如，保留英文缩写和说话人的语气。';
  const label = escapeHtml(t('自定义提示词'));
  return `<details class="ui-popover-prompt"${expanded ? ' open' : ''}>
    <summary>${label}${interfaceIcon('chevron-down')}</summary>
    <textarea name="instructions" maxlength="${summary ? 4000 : 1000}" aria-label="${label}" placeholder="${escapeHtml(t(placeholder))}">${escapeHtml(text)}</textarea>
  </details>`;
}
// 浮窗只修改当前请求。每个选项保留服务地址和密钥引用的配对，DOM 只放序号和显示名。
function generationModelOptions(summary, active) {
  const options = [];
  const source = summary ? summaryConfig : polishConfig || summaryConfig;
  const resolve = summary ? configuredSummaryProvider : configuredProviderConnection;
  function sameConnection(a, b) {
    return (
      a.provider === b.provider && a.endpoint === b.endpoint && a.keyReference === b.keyReference
    );
  }
  function add(service, name, origin = source) {
    if (!service) return;
    const existing = options.find(
      (item) => sameConnection(item.service, service) && item.service.model === service.model,
    );
    if (existing) return existing;
    const option = { service, name, origin };
    options.push(option);
    return option;
  }
  const current = resolve(source, builtinFallbackModel(source));
  add(current, currentProfile(source)?.name);
  for (const { id, kind, retired } of modelCatalog) {
    if (kind !== 'llama-chat' || retired || !modelPaths.has(id)) continue;
    add(
      resolve({
        provider: 'built-in',
        providers: { 'built-in': { ...source.providers['built-in'], model: id } },
      }),
    );
  }
  for (const config of source === summaryConfig ? [source] : [source, summaryConfig]) {
    for (const { provider, entry, name } of config.profiles || [])
      add(resolve({ provider, providers: { [provider]: entry } }), name, config);
    for (const provider of Object.keys(config.providers)) {
      if (provider !== 'built-in')
        add(resolve({ provider, providers: config.providers }), undefined, config);
    }
  }
  // 实时润色允许临时更换模型 ID。再次打开时沿用原连接的名称和来源。
  if (active) {
    const saved = options.find(({ service }) => sameConnection(service, active));
    const selected = add(active, saved?.name, saved?.origin);
    options.splice(options.indexOf(selected), 1);
    options.unshift(selected);
  }
  for (const item of options) {
    const { service, name, origin } = item;
    const { provider, model, endpoint } = service;
    if (provider === 'built-in') {
      item.title = t('本地模型') + ' · ' + modelDisplayName(model);
      continue;
    }
    const label = summaryProviderLabel(provider);
    // 同一供应商可能有多套连接。只展示主机，不把地址中的路径、查询参数或凭据放进菜单。
    const host =
      summaryProviderPresets[provider].needsEndpoint && URL.canParse(endpoint)
        ? new URL(endpoint).host
        : '';
    const parts = [host || label];
    if (name && name !== label && name !== host) parts.unshift(name);
    if (options.some((other) => other.origin !== origin && other.service.provider === provider))
      parts.unshift(t(origin === summaryConfig ? '纪要模型' : '润色模型'));
    item.caption = parts.join(' · ');
    item.title = item.caption + ' · ' + model;
  }
  // 未配置默认服务时，不自动改用其他在线连接。
  if (!current && !active) options.unshift({ service: null, title: t('选择模型') });
  return options;
}

/** 纪要与润色共用同一套模型选择和自定义入口，只有纪要需要指定生成方式。 */
function mountGenerationModelPicker(root, { summary = false, active, onChange }) {
  const esc = (key) => escapeHtml(t(key));
  const settingsLabel = esc(summary ? '配置纪要模型' : '配置润色模型');
  const form = root.closest('[data-generation-form]');
  const listId = (form.parentElement.id || 'summary') + '-model-options';
  root.classList.add('generation-model-picker');
  root.innerHTML = `<div class="ui-popover-field"><span>${esc('模型')}</span><div class="ui-popover-row">
    <div class="flow-select ui-select" data-run-model>
      <input type="hidden" name="run-model" />
      <input class="ui-select-trigger" data-flow-select-toggle data-run-model-id role="combobox" aria-controls="${listId}" aria-expanded="false" aria-label="${esc(summary ? '纪要模型' : '润色模型')}" placeholder="${esc('模型 ID')}" maxlength="128" spellcheck="false" autocomplete="off" />
      <span class="select-chevron">${interfaceIcon('chevron-down')}</span>
      <div class="flow-select-options ui-select-list" role="listbox" id="${listId}" hidden></div>
    </div>
    <button type="button" class="icon-button" data-configure aria-haspopup="dialog" title="${settingsLabel}" aria-label="${settingsLabel}">${interfaceIcon('settings')}</button>
    </div></div>
    ${summary ? `<label class="ui-popover-field"><span>${esc('生成方式')}</span><div data-run-strategy></div></label>` : ''}`;
  const model = root.querySelector('[data-run-model]');
  const strategy = root.querySelector('[data-run-strategy]');
  const modelId = model.querySelector('[data-run-model-id]');
  const index = model.querySelector('[name=run-model]');
  const list = model.querySelector('.ui-select-list');
  const settings = root.querySelector('[data-configure]');
  let options, selected, committed;
  function closeList() {
    list.hidden = true;
    modelId.setAttribute('aria-expanded', 'false');
    modelId.removeAttribute('aria-activedescendant');
    list.querySelector('[data-highlighted]')?.removeAttribute('data-highlighted');
  }
  function showList(filter = '') {
    const opening = list.hidden;
    closeList();
    for (const item of list.children)
      item.hidden = !item.dataset.label.toLowerCase().includes(filter);
    if (!list.querySelector(':not([hidden])[role=option]')) return;
    list.hidden = false;
    modelId.setAttribute('aria-expanded', 'true');
    fitFlowSelectOptions(list, modelId, root.clientWidth - 80, 256, opening);
  }
  function selectModel(value) {
    closeList();
    index.value = value;
    selected = options[value];
    const { service, title } = selected;
    modelId.readOnly = !service || service.provider === 'built-in';
    modelId.setAttribute('aria-autocomplete', modelId.readOnly ? 'none' : 'list');
    committed = modelId.value = modelId.readOnly ? title : service.model;
    modelId.title = title;
    if (strategy) {
      strategy.innerHTML = desktopSelect(
        'run-strategy',
        service?.strategy || defaultSummaryStrategy,
        summaryStrategies.map((value) => [value, t(summaryStrategyLabels[value])]),
        false,
        !service,
      );
    }
  }
  function refresh(initial) {
    options = generationModelOptions(summary, initial);
    list.innerHTML = options
      .map(({ title }, i) => desktopSelectOption('run-model', '0', [String(i), title]))
      .join('');
    for (const item of list.children) {
      item.id = listId + '-' + item.dataset.value;
      item.tabIndex = -1;
    }
    selectModel('0');
  }
  // 输入仅覆盖当前连接的模型 ID。只有显式选择候选项才能切换连接。
  function updateId() {
    const id = modelId.value.trim();
    index.value = id === selected.service.model ? String(options.indexOf(selected)) : '';
    modelId.title = [selected.caption, id].filter(Boolean).join(' · ');
    onChange();
  }
  modelId.oninput = (event) => {
    updateId();
    if (!event.isComposing) showList(modelId.value.trim().toLowerCase());
  };
  // 点击候选时保持输入焦点，让屏幕阅读器和键盘操作始终停留在同一控件。
  list.onmousedown = (event) => event.preventDefault();
  function commitId() {
    closeList();
    if (!modelId.readOnly && modelId.value.trim()) committed = modelId.value = modelId.value.trim();
  }
  modelId.onblur = commitId;
  modelId.onkeydown = (event) => {
    if (event.isComposing) return;
    if (event.key === 'Escape') {
      if (list.hidden && modelId.value === committed) return;
      if (modelId.value !== committed) {
        modelId.value = committed;
        updateId();
      }
      closeList();
    } else if (event.key === 'Enter') {
      const active = list.hidden ? null : list.querySelector('[data-highlighted]');
      if (active) active.click();
      else commitId();
    } else return;
    event.preventDefault();
    event.stopPropagation();
  };
  // 表单只允许一个选择列表打开。先收起旧列表，再执行按钮动作，包含进入模型配置。
  form.addEventListener(
    'click',
    (event) => {
      const choice = event.target.closest('[data-flow-select-choice]');
      if (choice?.dataset.flowSelectChoice === 'run-model') {
        selectModel(choice.dataset.value);
        modelId.focus({ preventScroll: true });
        onChange();
        return;
      }
      if (choice) {
        const field = choice.closest('.ui-select').querySelector('input');
        chooseDesktopOption(choice);
        field.dispatchEvent(new Event('change', { bubbles: true }));
        return;
      }
      const trigger = event.target.closest('[data-flow-select-toggle]');
      const open = form.querySelector('.ui-select-list:not([hidden])');
      const list = trigger?.parentElement.querySelector('.ui-select-list');
      if (open && open.parentElement === model) closeList();
      else if (open) {
        open.hidden = true;
        open.parentElement
          .querySelector('[data-flow-select-toggle]')
          .setAttribute('aria-expanded', 'false');
      }
      if (!list || open === list) return;
      if (trigger === modelId) return showList();
      list.hidden = false;
      trigger.setAttribute('aria-expanded', 'true');
      fitFlowSelectOptions(list, trigger, trigger.closest('.ui-popover-field').clientWidth - 80);
    },
    true,
  );
  function configure() {
    root.querySelector('.save-state')?.remove();
    openModal('summary-model', settings);
  }
  settings.onclick = (event) => {
    event.preventDefault();
    event.stopPropagation();
    configure();
  };
  settings.addEventListener('brevia:model-saved', () => {
    refresh();
    onChange();
  });
  refresh(active);
  return {
    settings,
    configure,
    get valid() {
      return modelId.readOnly || !!modelId.value.trim();
    },
    get value() {
      const { service } = selected;
      if (!service) return null;
      return {
        ...service,
        ...(strategy ? { strategy: strategy.querySelector('input').value } : {}),
        ...(!modelId.readOnly ? { model: modelId.value.trim() } : {}),
      };
    },
  };
}
/** 基于本地规则检测字幕中的明显信号（数字/日期/问句），不依赖大模型。@param {string} text 字幕文本。@returns {string[]} 命中的信号键名。 */
function detectCaptionSignals(text) {
  const value = String(text || '');
  const signals = [];
  if (/\d/.test(value)) signals.push('数字');
  if (/\d{1,4}[年/.-]\d{1,2}(?:[月/.-]\d{1,2})?/.test(value) || /周[一二三四五六日天]/.test(value))
    signals.push('日期');
  if (/[?？]/.test(value) || /为什么|怎么|是否/.test(value)) signals.push('问句');
  return signals;
}
/** 渲染一条逐字稿条目，用于实时会议或已完成的会议。@param {{time: string, startSeconds?: number, endSeconds?: number, speaker: object, text: string, translation?: string, segmentId?: string, textEditable?: boolean}} entry 逐字稿数据。@returns {string} 条目标记。 */
function renderCorrectedTranscript(text, word) {
  if (!word) return escapeHtml(text);
  return String(text)
    .split(word)
    .map(escapeHtml)
    .join(`<mark class="correction-saved-word">${escapeHtml(word)}</mark>`);
}
function speakerMenuTrigger(person, palette, className) {
  const name = formatSpeakerName(person);
  const content = `${renderSpeakerAvatar(person, palette)}<span>${escapeHtml(name)}</span>`;
  if (!person?.id) return `<span class="${className}">${content}</span>`;
  return `<button type="button" class="${className}" data-speaker-menu="${escapeHtml(person.id)}" title="${escapeHtml(name)}" aria-haspopup="menu" aria-expanded="false">${content}</button>`;
}

function renderTranscriptSegment({
  time,
  startSeconds,
  endSeconds,
  speaker,
  text,
  translation,
  showSpeaker = true,
  live = false,
  palette = live ? liveSpeakerPalette : undefined,
  segmentId,
  textEditable = false,
  textModified = false,
  textSaving = false,
  textError = '',
  userEdited = false,
  translationStale = false,
  translationPending = false,
  translationAvailable = true,
  historical = false,
  replacementHighlight = '',
  polishSource,
  backlinks = '',
  deferredTools,
  placeholder = false,
  targetRow,
}) {
  const timing =
    time && Number.isFinite(startSeconds) && Number.isFinite(endSeconds)
      ? ` data-start="${startSeconds}" data-end="${endSeconds}"`
      : '';
  const identityAttrs = segmentId ? ` data-segment-id="${escapeHtml(segmentId)}"` : '';
  if (placeholder) return `<article class="segment"${identityAttrs}${timing}></article>`;
  const overlap =
    showSpeaker && speaker.overlapNames?.length
      ? `<small class="overlap-speakers">${t('重叠说话')}：${escapeHtml(speaker.overlapNames.map(formatSpeakerName).join('、'))}</small>`
      : '';
  // 人工编辑态下原文本正在被改写，依赖文本的信号徽标会立刻过期，因此只在只读态显示。
  const signalBadge =
    showSpeaker && !textEditable
      ? (() => {
          const signals = detectCaptionSignals(text);
          return signals.length
            ? `<small class="caption-signals" aria-label="${signals.map((signal) => t(signal)).join('、')}">${signals.map((signal) => t(signal)).join(' · ')}</small>`
            : '';
        })()
      : '';
  const polished =
    !textEditable && polishSource !== undefined
      ? renderPolishedTranscript(polishSource, text)
      : null;
  const translationLine = translation
    ? translationStale
      ? `<p class="translation is-stale">${t('译文 · 待更新')}</p>`
      : `<p class="translation">${textEditable ? `<span>${escapeHtml(t(textModified ? '译文（未更新）' : '翻译'))}</span> ` : ''}${escapeHtml(translation)}</p>`
    : '';
  // 编辑框与 desktop/main.js 的 segment.text schema 同界（单句 4000 字符）；
  // 保存时后端会把换行折成空格，因此这里不需要限制成单行输入。
  const copy =
    textEditable && segmentId
      ? `<div class="segment-copy${textModified ? ' is-modified' : ''}">${textModified ? `<small class="segment-modified-state">${t('已修改')}</small>` : ''}<textarea class="segment-text-input"${textSaving ? ' disabled' : ''}${textError ? ' aria-invalid="true"' : ''} data-segment-text="${escapeHtml(segmentId)}" rows="1" maxlength="4000" aria-label="${escapeHtml(t('字幕文本'))}">${escapeHtml(text)}</textarea>${textError ? `<small class="segment-edit-error" role="alert">${escapeHtml(textError)}</small>` : ''}${translationLine}</div>`
      : `<div class="segment-copy">${userEdited ? `<small class="segment-modified-state">${t('已修改')}</small>` : ''}<p>${polished?.html ?? renderCorrectedTranscript(text, replacementHighlight)}</p>${translationLine}</div>`;
  const segmentToolActions = [
    ...(!live && segmentId && timing && endSeconds > startSeconds
      ? [['play', 'play', '播放此段']]
      : []),
    ...(!live && segmentId && translationAvailable ? [['translate', 'translate', '翻译']] : []),
    ...(!historical && (live || !showSpeaker) ? [['edit', 'edit', '编辑']] : []),
    ...(!historical ? [['speaker', 'person', '标记说话人']] : []),
    ['note', 'notes', '加入笔记'],
    ...(time ? [['highlight', 'bookmark', '重点']] : []),
    ...(!historical && timing ? [['profile', 'waveform', '添加到声纹库']] : []),
  ];
  if (deferredTools && segmentId && !textEditable) deferredTools.set(segmentId, segmentToolActions);
  const tools =
    segmentId && !textEditable
      ? `<div class="segment-tools" role="group" aria-label="${escapeHtml(t('字幕'))}">${deferredTools ? '' : renderSegmentToolButtons(segmentToolActions, translationPending)}</div>`
      : '';
  const liveName = live
    ? escapeHtml(showSpeaker && speaker.name ? formatSpeakerName(speaker) : t('说话人'))
    : '';
  const identity = live
    ? `${renderSpeakerAvatar(showSpeaker ? speaker : '', palette)}${segmentId ? `<button type="button" class="segment-speaker" data-live-speaker title="${escapeHtml(t('标记说话人'))}">${liveName}</button>` : `<span class="segment-speaker">${liveName}</span>`}`
    : showSpeaker && speaker.name
      ? speaker.unidentified && !historical && segmentId
        ? `<button type="button" class="segment-speaker" data-segment-tool="speaker" aria-haspopup="dialog" title="${escapeHtml(t('标记说话人'))}">${renderSpeakerAvatar(speaker, palette)}<span>${escapeHtml(formatSpeakerName(speaker))}</span></button>`
        : speakerMenuTrigger(
            speaker.unidentified ? { ...speaker, id: null } : speaker,
            palette,
            'segment-speaker',
          )
      : '';
  const timestamp = time ? `<time>${escapeHtml(time)}</time>` : '';
  const content = `<div class="segment-meta">${timestamp}${identity}${live ? overlap : ''}${signalBadge}${polished?.original || ''}</div>${live ? '' : overlap}${copy}${backlinks}${tools}`;
  if (targetRow) {
    if (tools) {
      targetRow.setAttribute('data-segment-tools', '');
      targetRow.style.setProperty('--segment-tool-count', segmentToolActions.length + 1);
    }
    targetRow.innerHTML = content;
    return;
  }
  return `<article class="segment"${identityAttrs}${tools ? ` data-segment-tools style="--segment-tool-count:${segmentToolActions.length + 1}"` : ''}${timing}>${content}</article>`;
}
function renderSegmentToolButtons(segmentToolActions, translationPending) {
  return `${segmentToolActions
    .map(([action, icon, label]) => {
      const busy = action === 'translate' && translationPending;
      const title = escapeHtml(t(busy ? '正在翻译字幕' : label));
      return `<button type="button" data-segment-tool="${action}" title="${title}" aria-label="${title}"${action === 'speaker' ? ' aria-haspopup="dialog"' : ''}${action === 'play' ? ' aria-pressed="false"' : ''}${busy ? ' disabled aria-busy="true"' : ''}>${interfaceIcon(icon)}</button>`;
    })
    .join(
      '',
    )}<button class="segment-actions" data-segment-actions type="button" data-tooltip="${escapeHtml(t('更多'))}" aria-label="${escapeHtml(t('更多'))}" aria-haspopup="menu">${interfaceIcon('more')}</button>`;
}
function renderMeetingMenu({ title, status, deleted = false }, index) {
  const workspaceMenu =
    !deleted && typeof showWorkspaceAssignMenu === 'function'
      ? `<button data-meeting-action="workspace" data-meeting-index="${index}">${interfaceIcon('folder')}<span>${t('移至工作区')}</span>${interfaceIcon('chevron-right')}</button>`
      : '';
  const menu = deleted
    ? `<button data-meeting-action="restore" data-meeting-index="${index}">${interfaceIcon('restore')}<span>${t('恢复')}</span></button><button class="meeting-menu-danger" data-hold data-meeting-action="purge" data-meeting-index="${index}">${interfaceIcon('trash')}<span>${BreviaI18n.trashCopy(locale).purge}</span></button>`
    : `<button data-meeting-action="rename" data-meeting-index="${index}">${interfaceIcon('edit')}<span>${t('重命名')}</span></button>${workspaceMenu}<button data-meeting-action="open-folder" data-meeting-index="${index}">${interfaceIcon('folder')}<span>${t('从文件夹打开')}</span></button><button data-meeting-action="export" data-meeting-index="${index}">${interfaceIcon('upload')}<span>${t('导出')}</span></button>${status?.tone === 'processing' ? '' : `<button class="meeting-menu-danger" data-hold data-meeting-action="delete" data-meeting-index="${index}">${interfaceIcon('trash')}<span>${t('长按删除')}</span></button>`}`;
  return `<p class="ui-menu-caption">${escapeHtml(title)}</p>${menu}`;
}

function meetingDateLabel(createdAt) {
  const date = new Date(createdAt);
  if (!Number.isFinite(date.valueOf())) return '';
  const tag = BreviaI18n.localeTag(locale);
  if (meetingDateLabel.tag !== tag) {
    meetingDateLabel.formatter = new Intl.DateTimeFormat(tag, { month: 'numeric', day: 'numeric' });
    meetingDateLabel.tag = tag;
  }
  return meetingDateLabel.formatter.format(date);
}

/** 桌面会议导航只展示标题，录音状态保留在标记与可访问名称中。 */
function renderNavigationMeeting(
  { id, title, tags, status, statusCode, createdAt, deleted = false },
  index,
) {
  const draft =
    typeof meetingRenameDraft !== 'undefined' && meetingRenameDraft?.key === (id || String(index))
      ? meetingRenameDraft
      : null;
  const heading =
    editingMeetingIndex === index
      ? `<form class="meeting-title-rename" data-rename-meeting="${escapeHtml(id || String(index))}" data-meeting-index="${index}">
          <div class="meeting-rename-controls">
            <input name="title" value="${escapeHtml(draft?.title ?? title)}" maxlength="120" required aria-label="${t('重命名')}" title="${t('Enter 保存 · Esc 取消')}"${draft?.saving ? ' disabled' : ''} />
            <button type="submit" aria-label="${t('保存')}" title="${t('保存')}"${draft?.saving ? ' disabled' : ''}>${interfaceIcon('check')}</button>
            <button type="button" data-cancel-meeting-rename aria-label="${t('取消')}" title="${t('取消')}"${draft?.saving ? ' disabled' : ''}>${interfaceIcon('close')}</button>
          </div>
          <span class="meeting-rename-state" role="status">${draft?.error ? escapeHtml(t('重命名失败，修改仍保留') + ' · ' + draft.error) : draft?.saving ? escapeHtml(t('正在保存…')) : ''}</span>
        </form>`
      : `<h2>${escapeHtml(title)}${tags.includes('手机录音') ? `<span class="meeting-source">${interfaceIcon('phone')}${escapeHtml(t(tags.includes('手机麦克风') ? '手机麦克风' : '手机录音'))}</span>` : ''}</h2>`;
  const paused = Boolean(status?.paused);
  const active = paused || statusCode === 'recording' || status?.tone === 'processing';
  const stateLabel = t(status?.label || '');
  const sourceLabel = tags.includes('手机录音')
    ? t(tags.includes('手机麦克风') ? '手机麦克风' : '手机录音')
    : '';
  const accessibleLabel = [title, sourceLabel, stateLabel].filter(Boolean).join(' · ');
  const stateClass = paused ? ' is-paused' : statusCode === 'recording' ? ' is-recording' : '';
  const signal =
    active && editingMeetingIndex !== index
      ? `<span class="navigation-meeting-signal${stateClass}" aria-hidden="true"></span>`
      : '';
  return `<article class="meeting-row navigation-meeting${stateClass}" aria-label="${escapeHtml(accessibleLabel)}" data-meeting-index="${index}" data-selection-key="${escapeHtml(id || String(index))}" tabindex="0" aria-selected="false"${id ? ` data-meeting-id="${escapeHtml(id)}"` : ''}${!deleted && id && editingMeetingIndex !== index ? ' draggable="true"' : ''}><input class="meeting-row-checkbox" type="checkbox" data-select-meeting aria-label="${escapeHtml(t('选择'))} ${escapeHtml(title)}" /><div class="meeting-main"><span class="library-file">${interfaceIcon('file')}</span>${signal}${heading}</div><div class="meeting-actions"><span class="library-activity"></span>${!active && createdAt ? `<time class="library-date">${escapeHtml(meetingDateLabel(createdAt))}</time>` : ''}<button class="more" data-meeting-menu="${index}" aria-label="${t('更多操作')}" aria-expanded="false">${interfaceIcon('more')}</button><div class="meeting-menu ui-menu" hidden></div></div></article>`;
}
/** 设置入口使用整行导航；数据与操作键继续由现有控制器管理。 */
function renderSettingsCard({ title, description, action, modal }) {
  return `<section class="preferences-destination" id="${modal}"><div class="preference-copy"><h2>${escapeHtml(t(title))}</h2><p>${escapeHtml(t(description))}</p></div><button type="button" class="preferences-open" data-settings-modal="${modal}" aria-label="${escapeHtml(t(action))}">${interfaceIcon('chevron-right')}</button></section>`;
}
/** 每项设置拥有独立标签、说明和控制区，长译文不会挤压右侧控件。 */
function renderPreferenceRow(label, description, control) {
  return `<div class="preference-row"${description ? ` title="${escapeHtml(description)}"` : ''}><div class="preference-copy"><h3>${escapeHtml(t(label))}</h3></div><div class="preference-control">${control}</div></div>`;
}
function renderThemeChoices(current) {
  const labels = { light: '浅色', dark: '深色', system: '跟随系统' };
  return `<div class="theme-choices" role="group" aria-label="${escapeHtml(t('外观'))}">
    <input type="hidden" name="interface-theme" value="${escapeHtml(current)}">
    ${Object.entries(labels)
      .map(
        ([
          mode,
          label,
        ]) => `<button type="button" data-flow-select-choice="interface-theme" data-value="${mode}" aria-pressed="${mode === current}">
      <span class="theme-window" aria-hidden="true"><i></i><i></i></span>
      ${escapeHtml(t(label))}
    </button>`,
      )
      .join('')}
  </div>`;
}
/** 重建通用设置工作面；保留持有实时状态与事件的设备、更新节点。 */
function renderSettingsView() {
  const settingsView = document.getElementById('settings-view');
  const destinations = ['speaker-profiles-entry', 'mobile-connection', 'app-update-entry']
    .map((id) => document.getElementById(id))
    .filter(Boolean);
  const previousScroll = settingsView.querySelector('.preferences-scroll')?.scrollTop || 0;
  settingsView.innerHTML = `${renderSettingsNavigation('general')}<main class="settings-general-main preferences-workspace"><header class="preferences-titlebar"><div><h1>${escapeHtml(t('通用'))}</h1></div><span class="desktop-settings-status" data-desktop-settings-status hidden aria-live="polite" role="status"></span></header><div class="preferences-scroll"><div class="preferences-content"><section class="preferences-section" id="preferences-basics" aria-labelledby="preferences-basics-title"><header class="preferences-section-heading"><h2 id="preferences-basics-title">${escapeHtml(t('基本'))}</h2></header>${renderPreferenceRow(
    '界面语言',
    t('切换语言'),
    desktopSelect('interface-language', locale, [
      ['zh', '简体中文'],
      ['en', 'English'],
      ['es', 'Español'],
      ['ja', '日本語'],
      ['ko', '한국어'],
      ['fr', 'Français'],
      ['de', 'Deutsch'],
      ['ru', 'Русский'],
    ]),
  )}${renderPreferenceRow(
    '外观',
    t('切换主题'),
    renderThemeChoices(typeof theme !== 'undefined' ? theme : 'system'),
  )}</section><div data-desktop-settings-mount></div><section class="preferences-section preferences-destinations" hidden aria-labelledby="preferences-destinations-title"><header class="preferences-section-heading"><h2 id="preferences-destinations-title">${escapeHtml(t('设备与数据'))}</h2></header>${uiData.settings.cards
    .filter((card) => card.modal === 'storage')
    .map(renderSettingsCard)
    .join('')}</section></div></div></main>`;
  const destinationList = settingsView.querySelector('.preferences-destinations');
  destinations.forEach((node) => destinationList.append(node));
  renderDesktopPreferences();
  settingsView.querySelector('.preferences-scroll').scrollTop = previousScroll;
}
function desktopShortcutFromEvent(event) {
  if (
    event.isComposing ||
    event.code?.startsWith('Numpad') ||
    !(event.ctrlKey || event.altKey || event.metaKey)
  )
    return '';
  // 字母按当前键盘布局注册；Option、死键或非拉丁字符无法表示为 accelerator 时按物理键回退。
  let key = event.key || '';
  if (/^[a-z0-9]$/i.test(key)) key = key.toUpperCase();
  else if (/^(?:Key[A-Z]|Digit[0-9]|F(?:[1-9]|1[0-9]|2[0-4]))$/.test(event.code))
    key = event.code.replace(/^(Key|Digit)/, '');
  else return '';
  return [
    event.ctrlKey && 'Control',
    event.altKey && 'Alt',
    event.shiftKey && 'Shift',
    event.metaKey && 'Command',
    key,
  ]
    .filter(Boolean)
    .join('+');
}
function desktopShortcutLabel(value) {
  if (!value) return t('未设置');
  const mac = window.brevia.platform === 'darwin';
  const names = mac
    ? { Control: '⌃', Alt: '⌥', Shift: '⇧', Command: '⌘' }
    : { Control: 'Ctrl', Alt: 'Alt', Shift: 'Shift', Command: 'Win' };
  const keys = value.replace('CommandOrControl', mac ? 'Command' : 'Control').split('+');
  const modifiers = Object.keys(names).filter((key) => keys.includes(key));
  return [
    ...modifiers.map((key) => names[key]),
    ...keys.filter((key) => !modifiers.includes(key)),
  ].join('+');
}
function desktopShortcutDefault(key) {
  return key === 'recordingShortcut' ? 'Alt+CommandOrControl+R' : '';
}
function desktopShortcutValue(value) {
  const label = desktopShortcutLabel(value);
  if (!value) return `<span class="desktop-shortcut-empty">${escapeHtml(label)}</span>`;
  return `<span class="desktop-shortcut-keys" aria-hidden="true">${label
    .split('+')
    .map((key) => `<kbd>${escapeHtml(key)}</kbd>`)
    .join('')}</span>`;
}
/** 仅模拟悬浮胶囊外观，不挂载录音桥接或真实控制按钮。 */
function renderCapsuleExample(enabled) {
  const title = window.BreviaLocaleData.onboardingMotionCopy[locale]?.meeting || t('会议');
  return `<span class="pref-capsule" data-enabled="${enabled}" role="img" aria-label="${escapeHtml(t('桌面录音胶囊') + ' · ' + t('演示'))}">
    <i class="pref-capsule-grip"></i><span class="pref-capsule-wave"><i></i><i></i><i></i><i></i><i></i></span>
    <span class="pref-capsule-readout"><span><b>02:<span>36</span></b><small>${escapeHtml(t('录音中'))}</small></span><strong>${escapeHtml(title)}</strong></span>
    ${interfaceIcon('captions')}<i class="pref-capsule-pause">${interfaceIcon('pause')}</i><i class="pref-capsule-stop">${interfaceIcon('stop')}</i></span>`;
}
function renderDesktopPreferences() {
  const mount = document.querySelector('[data-desktop-settings-mount]');
  if (!mount) return;
  const supported = Boolean(desktopPreferences && window.brevia?.desktop);
  if (!supported) {
    mount.replaceChildren();
    return;
  }
  const status = document.querySelector('[data-desktop-settings-status]');
  if (status) {
    status.hidden = true;
    status.textContent = '';
  }
  const tray = t(window.brevia.platform === 'darwin' ? '菜单栏' : '托盘');
  const toggle = (key, label) =>
    `<button type="button" class="preference-toggle" data-desktop-toggle="${key}" role="switch" aria-checked="${desktopPreferences[key]}" aria-label="${escapeHtml(t(label))}"><span></span></button>`;
  const shortcut = (key, label) => {
    const value = desktopPreferences[key];
    const name = escapeHtml(t(label));
    const action = (operation, text, icon, disabled) =>
      `<button type="button" class="shortcut-action" data-shortcut-${operation}="${key}" aria-label="${name} · ${escapeHtml(t(text))}" title="${escapeHtml(t(text))}"${disabled ? ' disabled' : ''}>${interfaceIcon(icon)}</button>`;
    return `<div class="desktop-shortcut" role="group" aria-label="${name}"><button type="button" class="shortcut-recorder" data-shortcut-control="${key}" aria-pressed="false" aria-label="${name} · ${escapeHtml(desktopShortcutLabel(value))}" title="${escapeHtml(t('录制快捷键'))}">${desktopShortcutValue(value)}</button>${action('clear', '清除快捷键', 'close', !value)}${action('reset', '恢复默认', 'restore', desktopShortcutLabel(value) === desktopShortcutLabel(desktopShortcutDefault(key)))}</div>`;
  };
  const meetingApps = (desktopPreferences.meetingApps || [])
    .map(
      ({ id, name }) =>
        `<span class="desktop-meeting-app" title="${escapeHtml(id)}"><span>${escapeHtml(name)}</span><button type="button" class="shortcut-action" data-remove-meeting-app="${escapeHtml(id)}" aria-label="${escapeHtml(t('移除应用') + ' · ' + name)}" title="${escapeHtml(t('移除应用'))}">${interfaceIcon('close')}</button></span>`,
    )
    .join('');
  const appList = `<div class="desktop-meeting-apps">${meetingApps}<button class="secondary" type="button" data-add-meeting-app>${escapeHtml(t('添加会议应用'))}</button></div>`;
  const meetingPromptRows =
    window.brevia.platform === 'linux'
      ? ''
      : `${renderPreferenceRow('会议录音提醒', t('后台检测到会议应用发声时提示开始录音'), toggle('meetingPrompts', '会议录音提醒'))}${renderPreferenceRow('自定义会议应用', '', appList)}`;
  mount.innerHTML = `<div data-desktop-settings><section class="preferences-section" id="preferences-window" aria-labelledby="preferences-window-title"><header class="preferences-section-heading"><h2 id="preferences-window-title">${escapeHtml(t('窗口与后台'))}</h2></header>${renderPreferenceRow(
    '关闭主窗口时',
    desktopPreferences.closeBehavior === 'hide'
      ? t('关闭窗口不会结束录音，可从菜单栏或托盘重新打开')
      : t('录音中退出前会结束并保存当前录音'),
    desktopSelect('desktop-closeBehavior', desktopPreferences.closeBehavior, [
      ['hide', `${t('隐藏到')}${tray}`],
      ['quit', t('退出应用')],
    ]),
  )}${renderPreferenceRow(
    window.brevia.platform === 'darwin' ? '菜单栏图标' : '托盘图标',
    t('隐藏窗口时始终保留入口'),
    desktopSelect('desktop-trayVisibility', desktopPreferences.trayVisibility, [
      ['always', t('始终显示')],
      ['background', t('仅窗口隐藏时')],
    ]),
  )}${renderPreferenceRow('自动显示会议胶囊', t('录音或回放时，最小化主窗口即可显示'), `<span class="pref-capsule-setting">${renderCapsuleExample(desktopPreferences.autoCapsule)}${toggle('autoCapsule', '自动显示会议胶囊')}</span>`)}${meetingPromptRows}</section><section class="preferences-section" id="preferences-shortcuts" aria-labelledby="preferences-shortcuts-title"><header class="preferences-section-heading"><h2 id="preferences-shortcuts-title">${escapeHtml(t('全局快捷键'))}</h2></header>${renderPreferenceRow('开始／结束录音', t('沿用最近配置，再次按下结束并保存'), shortcut('recordingShortcut', '开始／结束录音'))}${renderPreferenceRow('暂停／继续录音', t('仅在当前录音支持暂停时生效'), shortcut('pauseShortcut', '暂停／继续录音'))}</section></div>`;
}
/** 仅允许安全协议的链接/图片地址，阻止 javascript: 等注入。@param {string} url 原始地址。@returns {string} 安全地址。 */
function sanitizeUrl(url = '') {
  const value = noteImageMarkdownUrl(url.trim());
  if (globalThis.__BREVIA_PLATFORM__ === 'win32' && /^brevia-note:\/\//i.test(value))
    return value.replace(/^brevia-note:\/\//i, 'http://brevia-note.localhost/');
  return /^(https?:|mailto:|data:image\/|brevia-note:\/\/)/i.test(value) ? value : '#';
}
// WebView2 的本地图片地址只用于显示；保存后仍可由 macOS、手机和导出读取。
function noteImageMarkdownUrl(url = '') {
  return url.replace(
    /^http:\/\/brevia-note\.localhost\/([0-9a-f-]{36})\/([0-9a-f-]{36}\.(?:png|jpe?g|gif|webp))$/i,
    'brevia-note://$1/$2',
  );
}
/** 时间锚点沿用笔记 Markdown，导出后仍能读到时间与原文。 */
function noteHighlightMarkdown(startMs, text) {
  if (!Number.isSafeInteger(startMs) || startMs < 0 || !String(text || '').trim()) return '';
  return `> [${formatMeetingTime(startMs)}](#brevia-highlight-${startMs}) ${String(text)
    .replace(/[\r\n]+/g, ' ')
    .trim()}`;
}
function renderNoteHighlight(startMs, text) {
  const time = formatMeetingTime(startMs);
  return `<div class="note-highlight" data-note-highlight="${startMs}" contenteditable="false"><div class="note-highlight-line">${interfaceIcon('bookmark')}<button type="button" data-note-seek="${startMs}" data-tooltip="${escapeHtml(t('跳转到 {time}').replace('{time}', time))}" aria-label="${escapeHtml(t('跳转到 {time}').replace('{time}', time))}">${time}</button><span class="note-highlight-preview">${escapeHtml(text)}</span><button type="button" data-note-highlight-toggle aria-expanded="false" data-tooltip="${escapeHtml(t('展开'))}" aria-label="${escapeHtml(t('展开'))}">${interfaceIcon('chevron-down')}</button></div><p class="note-highlight-body" hidden>${escapeHtml(text)}</p></div>`;
}
/** 把富文本编辑器的 DOM 子树转换为 Markdown（支持粗体/斜体/代码/链接/图片/标题/列表/引用/表格）。@param {Node} root 根节点。@returns {string} Markdown 文本。 */
function htmlToMarkdown(root) {
  const lines = [];
  const inlineNodes = (children) => {
    let out = '';
    for (const child of children) {
      if (child.nodeType === Node.TEXT_NODE) {
        out += child.textContent;
        continue;
      }
      if (child.nodeType !== Node.ELEMENT_NODE) continue;
      if (child.matches?.('[data-note-highlight]')) {
        out += `\n\n${noteHighlightMarkdown(Number(child.dataset.noteHighlight), child.querySelector('.note-highlight-body')?.textContent)}\n\n`;
        continue;
      }
      const tag = child.tagName.toLowerCase();
      if (tag === 'br') {
        out += '\n';
        continue;
      }
      if (tag === 'ul' || tag === 'ol') continue;
      const inner = inlineNodes(child.childNodes);
      if (tag === 'b' || tag === 'strong') out += `**${inner}**`;
      else if (tag === 'i' || tag === 'em') out += `*${inner}*`;
      else if (tag === 'code') out += `\`${inner}\``;
      else if (tag === 'a')
        out += `[${inner}](${noteImageMarkdownUrl(child.getAttribute('href') || '')})`;
      else if (tag === 'img')
        out += `![${child.getAttribute('alt') || ''}](${noteImageMarkdownUrl(child.getAttribute('src') || '')})`;
      else out += inner;
    }
    return out;
  };
  const inline = (node) => inlineNodes(node.childNodes);
  const list = (node, depth = 0) => {
    let index = 1;
    for (const child of node.children) {
      const tag = child.tagName.toLowerCase();
      if (tag === 'li') {
        lines.push(
          `${'  '.repeat(depth)}${node.tagName.toLowerCase() === 'ol' ? `${index}.` : '-'} ${inlineNodes(child.childNodes)}`,
        );
        [...child.children]
          .filter((nested) => /^(ul|ol)$/i.test(nested.tagName))
          .forEach((nested) => list(nested, depth + 1));
        index += 1;
      } else if (tag === 'ul' || tag === 'ol') {
        // Chromium 在 Tab 缩进时会把嵌套列表放在前一个 <li> 的同级。
        list(child, depth + 1);
      }
    }
  };
  const walk = (node) => {
    for (const child of node.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) {
        if (child.textContent.trim()) lines.push(child.textContent);
        continue;
      }
      if (child.nodeType !== Node.ELEMENT_NODE) continue;
      const tag = child.tagName.toLowerCase();
      if (child.matches?.('[data-note-highlight]')) {
        lines.push(
          noteHighlightMarkdown(
            Number(child.dataset.noteHighlight),
            child.querySelector('.note-highlight-body')?.textContent,
          ),
          '',
        );
      } else if (tag === 'p' || tag === 'div') {
        lines.push(inline(child));
        lines.push('');
      } else if (/^h[1-6]$/.test(tag)) {
        lines.push(`${'#'.repeat(Number(tag[1]))} ${inline(child)}`);
        lines.push('');
      } else if (tag === 'ul' || tag === 'ol') {
        list(child);
        lines.push('');
      } else if (tag === 'blockquote') {
        lines.push(`> ${inline(child)}`);
        lines.push('');
      } else if (tag === 'hr') {
        lines.push('---');
        lines.push('');
      } else if (tag === 'table') {
        const rows = [...child.rows].map((row) =>
          [...row.cells].map((cell) => inline(cell).replace(/\|/g, ' ').trim()),
        );
        if (rows.length) {
          lines.push(`| ${rows[0].join(' | ')} |`);
          lines.push(`| ${rows[0].map(() => '---').join(' | ')} |`);
          rows.slice(1).forEach((row) => lines.push(`| ${row.join(' | ')} |`));
          lines.push('');
        }
      } else lines.push(inline(child));
    }
  };
  walk(root);
  return lines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
/** 用 <code> 包裹编辑器中当前选区；无选区时插入占位代码片段。@param {HTMLElement} editor contenteditable 区域。@returns {void} */
function wrapInlineCode(editor) {
  const selection = window.getSelection();
  if (!selection.rangeCount) return;
  const range = selection.getRangeAt(0);
  const text = range.toString();
  if (!text) {
    document.execCommand('insertText', false, '`代码`');
    return;
  }
  const code = document.createElement('code');
  code.textContent = text;
  range.deleteContents();
  range.insertNode(code);
  range.selectNodeContents(code);
  selection.removeAllRanges();
  selection.addRange(range);
}
/** 笔记表格允许的行列上限，以及「插入表格」选择器的网格尺寸。 */
const NOTE_TABLE_LIMITS = { columns: 20, rows: 50, gridColumns: 10, gridRows: 8 };
/** 把任意来源的行列数收敛到合法区间，非法输入按 1 处理。@param {*} value 目标行列数。@param {number} max 该维度的上限。@returns {number} 合法行列数。 */
function clampTableSize(value, max) {
  const number = Math.round(Number(value));
  return Number.isFinite(number) ? Math.min(max, Math.max(1, number)) : 1;
}
/** 第 N 列的表头占位文案（8 语种模板）。@param {number} index 从 1 开始的列序号。@returns {string} 本地化表头。 */
function tableColumnLabel(index) {
  return t('列 {n}').replace('{n}', String(index));
}
/** 生成富文本编辑器插入的表格标记。@param {{columns: number, rows: number}} size 列数与总行数（含表头行）。@returns {string} 表格标记，末尾补一个空段落便于继续输入。 */
function noteTableHtml({ columns, rows }) {
  const cols = clampTableSize(columns, NOTE_TABLE_LIMITS.columns);
  const total = clampTableSize(rows, NOTE_TABLE_LIMITS.rows);
  const head = Array.from(
    { length: cols },
    (_, index) => `<th>${escapeHtml(tableColumnLabel(index + 1))}</th>`,
  ).join('');
  const body = Array.from(
    { length: total - 1 },
    () =>
      `<tr>${Array.from({ length: cols }, () => `<td>${escapeHtml(t('内容'))}</td>`).join('')}</tr>`,
  ).join('');
  return `<table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table><p><br></p>`;
}
/** 生成 Markdown 模式的表格文本。@param {{columns: number, rows: number}} size 列数与总行数（含表头行）。@returns {string} Markdown 表格。 */
function noteTableMarkdown({ columns, rows }) {
  const cols = clampTableSize(columns, NOTE_TABLE_LIMITS.columns);
  const total = clampTableSize(rows, NOTE_TABLE_LIMITS.rows);
  const head = Array.from({ length: cols }, (_, index) => tableColumnLabel(index + 1));
  const line = (cells) => `| ${cells.join(' | ')} |`;
  return [
    line(head),
    line(head.map(() => '---')),
    ...Array.from({ length: total - 1 }, () => line(Array.from({ length: cols }, () => t('内容')))),
  ].join('\n');
}
/** 选区所在的块级元素，用于判断引用、标题等块格式的开关状态。@param {HTMLElement} editor contenteditable 区域。@returns {HTMLElement|null} 块级元素。 */
function selectionBlock(editor) {
  const anchor = window.getSelection()?.anchorNode;
  const element = anchor?.nodeType === Node.ELEMENT_NODE ? anchor : anchor?.parentElement;
  if (!element || !editor.contains(element)) return null;
  return element.closest('p, li, h1, h2, h3, h4, h5, h6, blockquote') || null;
}
/** 当前选区生效的块格式命令，用于把工具栏按钮标记为按下状态。@param {HTMLElement} editor contenteditable 区域。@returns {string|null} 命令名。 */
function activeBlockCommand(editor) {
  const block = selectionBlock(editor);
  if (!block) return null;
  if (block.closest('blockquote')) return 'quote';
  const tag = block.tagName.toLowerCase();
  if (/^h[1-6]$/.test(tag)) return tag;
  const list = block.closest('ul, ol');
  return list ? list.tagName.toLowerCase() : null;
}
/** 把块元素换成另一种标签，保留内部内容。@param {HTMLElement} block 原块元素。@param {string} tagName 目标标签。@returns {HTMLElement} 新块元素。 */
function retagBlock(block, tagName) {
  const replacement = document.createElement(tagName);
  while (block.firstChild) replacement.append(block.firstChild);
  if (!replacement.firstChild) replacement.append(document.createElement('br'));
  block.replaceWith(replacement);
  return replacement;
}
/** 退出引用块：把引用内容还原成普通段落，拆开引用里的块级子元素，空引用不会留下空壳。@param {HTMLElement} quote 要退出的 blockquote。@returns {HTMLElement} 还原后的块元素。 */
function unwrapBlockquote(quote) {
  const blocks = [...quote.children].filter((child) =>
    /^(p|div|h[1-6]|ul|ol|blockquote)$/.test(child.tagName.toLowerCase()),
  );
  if (blocks.length) {
    quote.replaceWith(...blocks);
    return blocks[0];
  }
  return retagBlock(quote, 'p');
}
/** 把光标放到元素末尾，让退出引用/标题后可以继续输入。@param {HTMLElement} element 目标元素。@returns {void} */
function placeCaretAtEnd(element) {
  if (!element) return;
  const range = document.createRange();
  range.selectNodeContents(element);
  range.collapse(false);
  const selection = window.getSelection();
  selection.removeAllRanges();
  selection.addRange(range);
}
/** 创建所见即所得 Markdown 笔记编辑器（富文本默认，可切 Markdown 源码），live 视图与详情页共用。
 * @param {HTMLElement} root 容器，编辑器 DOM 将追加到其中。
 * @param {{onInput?: Function, ariaLabel?: string, getMeetingId?: Function, getHighlightTime?: Function, getAiClaims?: Function}} options 输入回调、编辑器标签、图片归属会议与 AI 笔记来源。
 */
function createNotesEditor(root, options = {}) {
  const listeners = new AbortController();
  const {
    onInput = null,
    ariaLabel = t('我的笔记'),
    getMeetingId = () => null,
    getHighlightTime = null,
    getAiClaims,
  } = options;
  const toolbarButtons = [
    ['bold', '加粗', '<b>B</b>'],
    ['italic', '斜体', '<i>I</i>'],
    ['h1', '标题 1', 'H1'],
    ['h2', '标题 2', 'H2'],
    ['h3', '标题 3', 'H3'],
    [
      'ul',
      '列表',
      '<svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><circle cx="3" cy="4" r="1.1" fill="currentColor" stroke="none"/><circle cx="3" cy="8" r="1.1" fill="currentColor" stroke="none"/><circle cx="3" cy="12" r="1.1" fill="currentColor" stroke="none"/><path d="M7 4h6M7 8h6M7 12h6"/></svg>',
    ],
    [
      'ol',
      '编号列表',
      '<svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><text x="1.5" y="5" font-size="6.5" fill="currentColor" stroke="none">1</text><text x="1.5" y="9.5" font-size="6.5" fill="currentColor" stroke="none">2</text><text x="1.5" y="14" font-size="6.5" fill="currentColor" stroke="none">3</text><path d="M7 4h6M7 8.5h6M7 13h6"/></svg>',
    ],
    ['quote', '引用', '❝'],
    [
      'link',
      '插入链接',
      '<svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="m6.2 9.8 3.6-3.6" /><path d="M7.2 11.4 5.6 13a2.6 2.6 0 0 1-3.6-3.6l1.6-1.6a2.6 2.6 0 0 1 3.6 0" /><path d="M8.8 4.6l1.6-1.6a2.6 2.6 0 0 1 3.6 3.6l-1.6 1.6a2.6 2.6 0 0 1-3.6 0" /></svg>',
    ],
    [
      'image',
      '插入图片',
      '<svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="1.5" y="2.5" width="13" height="11" rx="1" /><circle cx="5.5" cy="6.2" r="1.4" /><path d="m1.5 11 3.6-3.6L11 12.8" /></svg>',
    ],
    [
      'table',
      '插入表格',
      '<svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.25"><rect x="2" y="2" width="12" height="12"/><path d="M2 6h12M2 10h12M6 2v12M10 2v12"/></svg>',
    ],
    ['code', '行内代码', '&lt;/&gt;'],
    ['todo', '待办', interfaceIcon('checkbox')],
    ['highlight', '重点', interfaceIcon('bookmark')],
    [
      'mode-toggle',
      '富文本',
      '<svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M3.5 3h9M8 3v10"/></svg>',
    ],
  ];
  const toolbar = document.createElement('div');
  toolbar.className = 'notes-toolbar';
  toolbar.innerHTML = toolbarButtons
    .map(
      ([command, key, html]) =>
        `<button type="button" data-notes-command="${command}" data-tooltip-key="${key}" data-tooltip="${t(key)}" aria-label="${t(key)}">${html}</button>`,
    )
    .join('');
  const urlPop = document.createElement('div');
  urlPop.className = 'notes-url-pop';
  urlPop.hidden = true;
  urlPop.innerHTML = `<input type="text" placeholder="https://…" spellcheck="false" /><button class="notes-url-ok" data-notes-url-ok type="button">${t('确定')}</button><button class="text-button" data-notes-url-cancel type="button">${t('取消')}</button>`;
  const findPop = document.createElement('div');
  findPop.className = 'notes-find-pop';
  findPop.hidden = true;
  findPop.innerHTML = `<input data-notes-find placeholder="${t('查找')}" /><input data-notes-replace placeholder="${t('替换为')}" /><button type="button" data-notes-find-prev aria-label="${t('上一个')}">${interfaceIcon('arrow-up')}</button><button type="button" data-notes-find-next aria-label="${t('下一个')}">${interfaceIcon('arrow-down')}</button><button type="button" data-notes-replace-all>${t('全部替换')}</button><button type="button" data-notes-find-close aria-label="${t('关闭')}">${interfaceIcon('close')}</button>`;
  const tablePop = document.createElement('div');
  tablePop.className = 'notes-table-pop';
  tablePop.hidden = true;
  const tableGrid = Array.from(
    { length: NOTE_TABLE_LIMITS.gridRows },
    (_, row) =>
      `<div class="notes-table-row">${Array.from({ length: NOTE_TABLE_LIMITS.gridColumns }, (_, column) => `<button type="button" data-notes-table-cell="${column + 1}:${row + 1}" aria-label="${column + 1} × ${row + 1}"></button>`).join('')}</div>`,
  ).join('');
  tablePop.innerHTML = `<div class="notes-table-grid" role="group" aria-label="${t('选择行列数')}">${tableGrid}</div><p class="notes-table-size" data-notes-table-size></p><div class="notes-table-fields"><label>${t('行数')}<input type="number" inputmode="numeric" min="1" max="${NOTE_TABLE_LIMITS.rows}" value="2" data-notes-table-rows /></label><label>${t('列数')}<input type="number" inputmode="numeric" min="1" max="${NOTE_TABLE_LIMITS.columns}" value="2" data-notes-table-columns /></label><button type="button" data-notes-table-insert>${t('插入')}</button></div>`;
  const editor = document.createElement('div');
  editor.className = 'notes-editor';
  editor.setAttribute('contenteditable', 'true');
  editor.setAttribute('role', 'textbox');
  editor.setAttribute('aria-multiline', 'true');
  editor.setAttribute('aria-label', ariaLabel);
  editor.spellcheck = false;
  // 回车时浏览器会复制段落属性。只核对编辑处的块，不在每次输入时重新解析整篇笔记。
  const aiBlocks = new WeakMap();
  function renderNotes(text) {
    const claims = getAiClaims?.();
    editor.innerHTML = renderMarkdown(text, undefined, claims);
    if (claims?.length)
      for (const block of editor.querySelectorAll('[data-ai-note]'))
        aiBlocks.set(block, block.textContent);
  }
  function clearChangedOrigin(block) {
    if (!block?.hasAttribute('data-ai-note') || aiBlocks.get(block) === block.textContent) return;
    block.removeAttribute('data-ai-note');
    block.removeAttribute('title');
  }
  const input = document.createElement('textarea');
  input.className = 'notes-input';
  input.setAttribute('aria-label', ariaLabel);
  input.hidden = true;
  input.placeholder = '';
  input.spellcheck = false;
  const imageInput = document.createElement('input');
  imageInput.type = 'file';
  imageInput.accept = 'image/png,image/jpeg,image/gif,image/webp';
  imageInput.hidden = true;
  const suggestion = root.querySelector('[data-ai-suggestion]');
  root.append(
    toolbar,
    urlPop,
    findPop,
    tablePop,
    ...(suggestion ? [suggestion] : []),
    editor,
    input,
    imageInput,
  );
  // 回车产生 <p>，让富文本编辑器的 DOM 结构规范、便于转回 Markdown。
  document.execCommand('defaultParagraphSeparator', false, 'p');
  let urlTarget = null;
  let mode = 'rich';
  let findMatchIndex = -1;
  let tableSize = { columns: 2, rows: 2 };
  let savedRange = null;
  const urlInput = urlPop.querySelector('input');
  const findInput = /** @type {HTMLInputElement} */ (findPop.querySelector('[data-notes-find]'));
  const replaceInput = /** @type {HTMLInputElement} */ (
    findPop.querySelector('[data-notes-replace]')
  );
  const tableSizeLabel = tablePop.querySelector('[data-notes-table-size]');
  const tableRowsInput = tablePop.querySelector('[data-notes-table-rows]');
  const tableColumnsInput = tablePop.querySelector('[data-notes-table-columns]');
  function insertText(text) {
    if (mode === 'markdown') {
      const start = input.selectionStart ?? input.value.length;
      input.value =
        input.value.slice(0, start) + text + input.value.slice(input.selectionEnd ?? start);
      input.focus();
      if (onInput) onInput();
    } else {
      editor.focus();
      document.execCommand('insertText', false, text);
      if (onInput) onInput();
    }
  }
  function openUrlPop(target, anchor) {
    urlTarget = target;
    urlInput.value = '';
    urlPop.hidden = false;
    const rect = anchor.getBoundingClientRect();
    urlPop.style.position = 'fixed';
    urlPop.style.top = `${Math.max(12, Math.min(rect.bottom + 6, window.innerHeight - urlPop.offsetHeight - 12))}px`;
    urlPop.style.left = `${Math.max(12, Math.min(rect.left, window.innerWidth - urlPop.offsetWidth - 12))}px`;
  }
  function closeUrlPop() {
    urlPop.hidden = true;
    urlTarget = null;
  }
  function openFind() {
    findPop.hidden = false;
    findInput.focus();
    findInput.select();
  }
  // 编辑区和查找框不能共用浏览器选区，否则后续按键会写回正文。
  let findRange = null;
  function clearFindRange() {
    if (findRange && CSS.highlights?.get('notes-find')?.has(findRange))
      CSS.highlights.delete('notes-find');
    findRange = null;
  }
  function closeFind(restoreFocus = false) {
    findPop.hidden = true;
    if (restoreFocus) {
      (mode === 'markdown' ? input : editor).focus({ preventScroll: true });
      if (mode === 'rich' && findRange && editor.contains(findRange.startContainer)) {
        const selection = window.getSelection();
        selection.removeAllRanges();
        selection.addRange(findRange);
      }
    }
    clearFindRange();
  }
  /** 把选择器里的行列数同步到网格高亮、计数文案与输入框。@param {{columns: *, rows: *}} next 目标行列数。@param {boolean} syncFields 是否回写数字输入框（用户正在输入时保持原样）。@returns {void} */
  function applyTableSize(next, syncFields = true) {
    tableSize = {
      columns: clampTableSize(next.columns, NOTE_TABLE_LIMITS.columns),
      rows: clampTableSize(next.rows, NOTE_TABLE_LIMITS.rows),
    };
    if (syncFields) {
      tableColumnsInput.value = String(tableSize.columns);
      tableRowsInput.value = String(tableSize.rows);
    }
    tableSizeLabel.textContent = `${tableSize.columns} × ${tableSize.rows}`;
    tablePop.querySelectorAll('[data-notes-table-cell]').forEach((cell) => {
      const [column, row] = cell.dataset.notesTableCell.split(':').map(Number);
      cell.classList.toggle('is-on', column <= tableSize.columns && row <= tableSize.rows);
    });
  }
  // 打开选择器时记住光标位置：点数字输入框会让编辑器失焦，插入前需要还原。
  function openTablePop(anchor) {
    const selection = window.getSelection();
    savedRange =
      selection?.rangeCount && editor.contains(selection.anchorNode)
        ? selection.getRangeAt(0).cloneRange()
        : null;
    applyTableSize({ columns: 2, rows: 2 });
    tablePop.hidden = false;
    const rect = anchor.getBoundingClientRect();
    tablePop.style.position = 'fixed';
    tablePop.style.top = `${Math.max(12, Math.min(rect.bottom + 6, window.innerHeight - tablePop.offsetHeight - 12))}px`;
    tablePop.style.left = `${Math.max(12, Math.min(rect.left, window.innerWidth - tablePop.offsetWidth - 12))}px`;
  }
  function closeTablePop() {
    tablePop.hidden = true;
  }
  /** 按当前行列数插入表格（富文本插入 HTML，Markdown 模式插入源码），随后关闭选择器。@param {{columns: *, rows: *}} size 目标行列数。@returns {void} */
  function insertTable(size) {
    closeTablePop();
    if (mode === 'markdown') {
      insertText(`${noteTableMarkdown(size)}\n`);
      return;
    }
    if (savedRange && editor.contains(savedRange.startContainer)) {
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(savedRange);
    }
    editor.focus();
    document.execCommand('insertHTML', false, noteTableHtml(size));
    if (onInput) onInput();
  }
  function richMatches(query) {
    const nodes = [];
    const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
    let text = '';
    let node;
    while ((node = walker.nextNode())) {
      nodes.push({ node, start: text.length });
      text += node.textContent;
    }
    const matches = [];
    for (const index of textMatchOffsets(text, query))
      matches.push({ start: index, end: index + query.length });
    return { nodes, matches };
  }
  function selectFindMatch(step = 1) {
    clearFindRange();
    const query = findInput.value;
    if (!query) return;
    if (mode === 'markdown') {
      const offsets = [...textMatchOffsets(input.value, query)];
      if (!offsets.length) return;
      findMatchIndex = (findMatchIndex + step + offsets.length) % offsets.length;
      const index = offsets[findMatchIndex];
      const end = index + query.length;
      input.setSelectionRange(index, end);
      // 未聚焦的 textarea 不会自动滚到选区，用同宽副本测量折行后的命中位置。
      if (input.scrollHeight > input.clientHeight) {
        const mirror = /** @type {HTMLTextAreaElement} */ (input.cloneNode());
        mirror.value = input.value.slice(0, end);
        mirror.style.cssText = `visibility:hidden;position:absolute;pointer-events:none;height:0;min-height:0;width:${input.offsetWidth}px`;
        input.after(mirror);
        const top = mirror.scrollHeight;
        mirror.remove();
        if (top < input.scrollTop || top > input.scrollTop + input.clientHeight)
          input.scrollTop = top - input.clientHeight / 2;
      }
      return;
    }
    const { nodes, matches } = richMatches(query);
    if (!matches.length) return;
    findMatchIndex = (findMatchIndex + step + matches.length) % matches.length;
    const match = matches[findMatchIndex];
    const locate = (position) =>
      nodes.find(
        (item) => position >= item.start && position <= item.start + item.node.textContent.length,
      );
    const start = locate(match.start);
    const end = locate(match.end);
    if (!start || !end) return;
    const range = document.createRange();
    range.setStart(start.node, match.start - start.start);
    range.setEnd(end.node, match.end - end.start);
    findRange = range;
    if (CSS.highlights) CSS.highlights.set('notes-find', new Highlight(range));
    else {
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      findInput.focus({ preventScroll: true });
    }
    const bounds = range.getBoundingClientRect();
    const viewport = editor.getBoundingClientRect();
    if (bounds.top < viewport.top || bounds.bottom > viewport.bottom)
      editor.scrollTop += bounds.top - viewport.top - viewport.height / 2;
  }
  function replaceAll() {
    const query = findInput.value;
    if (!query) return;
    const source = mode === 'rich' ? htmlToMarkdown(editor) : input.value;
    const next = source.split(query).join(replaceInput.value);
    if (next === source) return;
    clearFindRange();
    input.value = next;
    renderNotes(next);
    findMatchIndex = -1;
    if (onInput) onInput({ programmatic: true });
  }
  /** 切换富文本 / Markdown 模式：工具栏始终可见，Markdown 模式下仅禁用依赖 execCommand 的格式按钮。 */
  function setMode(nextMode) {
    mode = nextMode === 'markdown' ? 'markdown' : 'rich';
    const richOnlyCommands = new Set([
      'bold',
      'italic',
      'h1',
      'h2',
      'h3',
      'ul',
      'ol',
      'quote',
      'code',
      'link',
    ]);
    toolbar.querySelectorAll('[data-notes-command]').forEach((button) => {
      const command = button.dataset.notesCommand;
      if (command === 'mode-toggle') {
        const showingMarkdown = mode === 'markdown';
        button.classList.toggle('is-active', showingMarkdown);
        button.dataset.tooltip = showingMarkdown ? t('切换到富文本') : t('切换到 Markdown');
        button.setAttribute('aria-label', button.dataset.tooltip);
        button.innerHTML = showingMarkdown
          ? '<svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="m5.5 4.5-3.5 3.5 3.5 3.5"/><path d="m10.5 4.5 3.5 3.5-3.5 3.5"/></svg>'
          : '<svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M3.5 3h9M8 3v10"/></svg>';
        button.disabled = false;
      } else {
        button.disabled = mode === 'markdown' && richOnlyCommands.has(command);
      }
    });
    if (mode === 'markdown') {
      // Markdown 源码模式没有块格式，清掉富文本遗留的高亮，只保留模式切换按钮。
      toolbar.querySelectorAll('[data-notes-command].is-active').forEach((button) => {
        if (button.dataset.notesCommand !== 'mode-toggle') button.classList.remove('is-active');
      });
      input.value = htmlToMarkdown(editor);
      editor.hidden = true;
      input.hidden = false;
      urlPop.hidden = true;
      tablePop.hidden = true;
    } else {
      renderNotes(input.value);
      editor.hidden = false;
      input.hidden = true;
    }
  }
  /** 把当前选区的块格式标到工具栏上，让「引用」「标题」等开关状态可见（可再次点击关闭）。@returns {void} */
  function syncToolbarState() {
    if (!toolbar.isConnected) {
      document.removeEventListener('selectionchange', syncToolbarState);
      return;
    }
    const anchor = window.getSelection()?.anchorNode;
    if (!anchor || !editor.contains(anchor)) return;
    const block = mode === 'rich' ? activeBlockCommand(editor) : null;
    const pressed = (command) => {
      try {
        return document.queryCommandState(command);
      } catch {
        return false;
      }
    };
    toolbar.querySelectorAll('[data-notes-command]').forEach((button) => {
      const command = button.dataset.notesCommand;
      if (command === 'mode-toggle') return;
      const active =
        command === 'bold' || command === 'italic'
          ? mode === 'rich' && pressed(command)
          : command === block;
      button.classList.toggle('is-active', active);
      if (active) button.setAttribute('aria-pressed', 'true');
      else button.removeAttribute('aria-pressed');
    });
  }
  document.addEventListener('selectionchange', syncToolbarState, { signal: listeners.signal });
  toolbar.addEventListener('mousedown', (event) => event.preventDefault());
  toolbar.addEventListener('click', (event) => {
    const button = event.target.closest('[data-notes-command]');
    if (!button) return;
    const command = button.dataset.notesCommand;
    if (command === 'mode-toggle') {
      setMode(mode === 'rich' ? 'markdown' : 'rich');
      return;
    }
    if (command === 'highlight' && getHighlightTime) {
      const selection = window.getSelection();
      const selected =
        mode === 'markdown'
          ? input.value.slice(input.selectionStart, input.selectionEnd)
          : selection?.rangeCount &&
              editor.contains(selection.getRangeAt(0).commonAncestorContainer)
            ? selection.toString()
            : '';
      const startMs = getHighlightTime();
      const markdown = noteHighlightMarkdown(startMs, selected);
      if (!markdown) {
        appActions.showToast(t('请先选择笔记内容'));
        return;
      }
      if (mode === 'markdown') insertText(`\n\n${markdown}\n\n`);
      else {
        const range = selection.getRangeAt(0).cloneRange();
        editor.focus();
        selection.removeAllRanges();
        selection.addRange(range);
        document.execCommand(
          'insertHTML',
          false,
          `${renderNoteHighlight(startMs, selected.replace(/[\r\n]+/g, ' ').trim())}<br>`,
        );
        onInput?.();
      }
      return;
    }
    editor.focus();
    if (command === 'bold') document.execCommand('bold');
    else if (command === 'italic') document.execCommand('italic');
    else if (command === 'h1' || command === 'h2' || command === 'h3') {
      // 再点一次同一个标题级别就退回正文，避免用户被标题格式困住。
      const block = selectionBlock(editor);
      if (block && block.tagName.toLowerCase() === command) {
        placeCaretAtEnd(retagBlock(block, 'p'));
        if (onInput) onInput();
      } else document.execCommand('formatBlock', false, command.toUpperCase());
    } else if (command === 'ul') document.execCommand('insertUnorderedList');
    else if (command === 'ol') document.execCommand('insertOrderedList');
    else if (command === 'quote') {
      // 引用是可切换的块格式：已在引用中时把它还原成普通段落。
      const quote = selectionBlock(editor)?.closest('blockquote');
      if (quote) {
        placeCaretAtEnd(unwrapBlockquote(quote));
        if (onInput) onInput();
      } else document.execCommand('formatBlock', false, 'BLOCKQUOTE');
    } else if (command === 'code') wrapInlineCode(editor);
    else if (command === 'table') openTablePop(button);
    else if (command === 'todo') insertText(mode === 'markdown' ? '- [ ] ' : '☐ ');
    else if (command === 'highlight') {
      const prefix = t('重点：');
      if (mode === 'markdown') insertText(`**${prefix}** `);
      else {
        document.execCommand('bold');
        document.execCommand('insertText', false, prefix);
        document.execCommand('bold');
        if (onInput) onInput();
      }
    } else if (command === 'link') openUrlPop(command, button);
    else if (command === 'image') imageInput.click();
    syncToolbarState();
  });
  imageInput.addEventListener('change', () => {
    const [file] = imageInput.files;
    imageInput.value = '';
    if (!file) return;
    if (
      !['image/png', 'image/jpeg', 'image/gif', 'image/webp'].includes(file.type) ||
      file.size > 10 * 1024 * 1024
    ) {
      appActions.showToast(t('图片必须是 PNG、JPEG、GIF 或 WebP，且不超过 10 MB。'));
      return;
    }
    const meetingId = getMeetingId();
    if (!meetingId || !window.brevia?.meeting?.noteImage?.save) return;
    file
      .arrayBuffer()
      .then((bytes) =>
        window.brevia.meeting.noteImage.save({
          meeting_id: meetingId,
          mime_type: file.type,
          bytes,
        }),
      )
      .then(({ url }) => {
        if (mode === 'markdown') insertText(`![](${url})`);
        else {
          editor.focus();
          document.execCommand('insertImage', false, sanitizeUrl(url));
          if (onInput) onInput();
        }
      })
      .catch((error) => appActions.showToast(error.message, undefined, 'error'));
  });
  urlPop.querySelector('[data-notes-url-ok]').addEventListener('click', () => {
    const url = urlInput.value.trim();
    if (url && urlTarget) {
      editor.focus();
      if (urlTarget === 'link') document.execCommand('createLink', false, url);
      else document.execCommand('insertImage', false, sanitizeUrl(url));
    }
    closeUrlPop();
  });
  urlPop.querySelector('[data-notes-url-cancel]').addEventListener('click', closeUrlPop);
  urlInput.addEventListener('keydown', (event) => {
    if (event.isComposing || event.keyCode === 229) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      urlPop.querySelector('[data-notes-url-ok]').click();
    }
    if (event.key === 'Escape') closeUrlPop();
  });
  // 除数字输入框外不改焦点，否则富文本里的插入位置会在点选行列时丢失。
  tablePop.addEventListener('mousedown', (event) => {
    if (!event.target.closest('input')) event.preventDefault();
  });
  tablePop.addEventListener('mouseover', (event) => {
    const cell = event.target.closest('[data-notes-table-cell]');
    if (!cell) return;
    const [column, row] = cell.dataset.notesTableCell.split(':').map(Number);
    applyTableSize({ columns: column, rows: row });
  });
  tablePop.addEventListener('click', (event) => {
    const cell = event.target.closest('[data-notes-table-cell]');
    if (cell) {
      const [column, row] = cell.dataset.notesTableCell.split(':').map(Number);
      insertTable({ columns: column, rows: row });
      return;
    }
    if (event.target.closest('[data-notes-table-insert]')) insertTable(tableSize);
  });
  [tableRowsInput, tableColumnsInput].forEach((field) => {
    field.addEventListener('input', () =>
      applyTableSize({ columns: tableColumnsInput.value, rows: tableRowsInput.value }, false),
    );
    field.addEventListener('blur', () => applyTableSize(tableSize));
  });
  tablePop.addEventListener('keydown', (event) => {
    if (event.isComposing || event.keyCode === 229) return;
    if (event.key === 'Enter' && event.target.closest('input')) {
      event.preventDefault();
      insertTable(tableSize);
    }
    if (event.key === 'Escape') closeTablePop();
  });
  findPop.addEventListener('click', (event) => {
    if (event.target.closest('[data-notes-find-prev]')) selectFindMatch(-1);
    if (event.target.closest('[data-notes-find-next]')) selectFindMatch(1);
    if (event.target.closest('[data-notes-replace-all]')) replaceAll();
    if (event.target.closest('[data-notes-find-close]')) closeFind(true);
  });
  findPop.addEventListener('mousedown', (event) => {
    if (event.target.closest('button')) event.preventDefault();
  });
  function updateFind() {
    findMatchIndex = -1;
    selectFindMatch(1);
  }
  findInput.addEventListener('input', (event) => {
    if (!(event instanceof InputEvent && event.isComposing)) updateFind();
  });
  findInput.addEventListener('compositionend', updateFind);
  findPop.addEventListener('keydown', (event) => {
    if (event.isComposing || event.keyCode === 229) return;
    if (event.key === 'Enter' && event.target === findInput) {
      event.preventDefault();
      selectFindMatch(event.shiftKey ? -1 : 1);
    }
    if (event.key === 'Escape') closeFind(true);
  });
  const closeFindOnOutsidePointer = (event) => {
    if (!findPop.hidden && !findPop.contains(event.target)) closeFind();
  };
  document.addEventListener('pointerdown', closeFindOnOutsidePointer, { signal: listeners.signal });
  // 点击工具栏以外的任何位置都收起行列选择器，避免弹窗停留在编辑器上。
  const closeTablePopOnOutsidePointer = (event) => {
    if (!tablePop.hidden && !tablePop.contains(event.target) && !toolbar.contains(event.target))
      closeTablePop();
  };
  document.addEventListener('pointerdown', closeTablePopOnOutsidePointer, {
    signal: listeners.signal,
  });
  [editor, input].forEach((surface) =>
    surface.addEventListener('keydown', (event) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'f') {
        event.preventDefault();
        openFind();
      }
      // 光标仍留在编辑器里时，Esc 也要能收起行列选择器。
      if (event.key === 'Escape' && !tablePop.hidden) {
        closeTablePop();
        return;
      }
      if (event.key !== 'Tab') return;
      const listItem = (window.getSelection()?.anchorNode?.parentElement || editor).closest('li');
      if (mode === 'rich' && listItem) {
        event.preventDefault();
        document.execCommand(event.shiftKey ? 'outdent' : 'indent');
        if (onInput) onInput();
        return;
      }
      if (mode !== 'markdown') return;
      const start = input.selectionStart;
      const lineStart = input.value.lastIndexOf('\n', start - 1) + 1;
      const indent = input.value.slice(lineStart).match(/^(\s*)(?=(?:[-*]|\d+\.)\s+)/)?.[1];
      if (indent === undefined) return;
      event.preventDefault();
      if (event.shiftKey)
        input.setRangeText(
          indent.slice(0, Math.max(0, indent.length - 2)),
          lineStart,
          lineStart + indent.length,
          'preserve',
        );
      else input.setRangeText('  ', lineStart, lineStart, 'preserve');
      if (onInput) onInput();
    }),
  );
  editor.addEventListener('input', (event) => {
    const anchor = window.getSelection()?.anchorNode;
    let block = (anchor?.nodeType === Node.ELEMENT_NODE ? anchor : anchor?.parentElement)?.closest(
      'p, li, h1, h2, h3, h4, h5, h6, blockquote, [data-ai-note]',
    );
    if (getAiClaims && block && editor.contains(block)) {
      clearChangedOrigin(block);
      if (event.inputType === 'insertParagraph') {
        clearChangedOrigin(block.previousElementSibling);
        clearChangedOrigin(block.nextElementSibling);
      }
    }
    const ordered = /^\d+\.\s$/.test(block?.textContent || '');
    if (ordered || /^[-*]\s$/.test(block?.textContent || '')) {
      const list = document.createElement(ordered ? 'ol' : 'ul');
      const item = document.createElement('li');
      list.append(item);
      if (block === editor) editor.replaceChildren(list);
      else block.replaceWith(list);
      block = item;
      const range = document.createRange();
      range.selectNodeContents(item);
      range.collapse(true);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
    }
    if (onInput) onInput({ block });
  });
  input.addEventListener('input', () => {
    if (onInput) onInput();
  });
  return {
    destroy() {
      clearFindRange();
      listeners.abort();
    },
    setMarkdown(markdown) {
      clearFindRange();
      const text = String(markdown || '');
      input.value = text;
      renderNotes(text);
    },
    appendMarkdown(markdown) {
      const existing = this.getMarkdown();
      const next =
        existing && existing.trim()
          ? `${existing.replace(/\n+$/, '')}\n\n${markdown}`
          : String(markdown || '');
      this.setMarkdown(next);
      // 程序化写入（AI 落笔/插入字幕等）与用户打字区分开，调用方据此决定是否
      // 触发「正在输入」信号，避免 AI 刚写完自己就被当成用户在打字。
      if (onInput) onInput({ programmatic: true });
    },
    addHighlight(startMs, text) {
      const markdown = noteHighlightMarkdown(startMs, text);
      if (!markdown) return false;
      if (this.getMarkdown().split('\n').includes(markdown)) return false;
      if (mode === 'rich') {
        editor.insertAdjacentHTML(
          'beforeend',
          `${renderNoteHighlight(
            startMs,
            String(text)
              .replace(/[\r\n]+/g, ' ')
              .trim(),
          )}<p><br></p>`,
        );
        onInput?.({ programmatic: true });
      } else this.appendMarkdown(markdown);
      return true;
    },
    getMarkdown() {
      return mode === 'rich' ? htmlToMarkdown(editor) : input.value;
    },
    getMode() {
      return mode;
    },
    setMode,
    focus() {
      (mode === 'rich' ? editor : input).focus();
    },
  };
}
/** 与已采纳笔记的来源核对规则一致。多行建议须完整且唯一地命中，避免误标同文手记。 */
function aiNoteLines(lines, claims) {
  const plain = (line) => line.replace(/^\s*(?:[-*+]|#{1,6})\s+/, '').trim();
  const positions = new Map();
  const notes = [];
  lines.forEach((line, index) => {
    const text = plain(line);
    if (!text) return;
    if (!positions.has(text)) positions.set(text, []);
    positions.get(text).push(notes.length);
    notes.push({ text, index });
  });
  const marked = new Set();
  for (const claim of claims) {
    if (claim.detached || !claim.text) continue;
    const parts = claim.text.split('\n').map(plain).filter(Boolean);
    const matches = (positions.get(parts[0]) || []).filter((start) =>
      parts.every((part, offset) => notes[start + offset]?.text === part),
    );
    if (matches.length === 1)
      parts.forEach((_, offset) => marked.add(notes[matches[0] + offset].index));
  }
  return marked;
}
/** 渲染会议纪要和笔记的 Markdown 子集，已对模型输出进行转义。 */
function renderMarkdown(markdown, summarySources, aiClaims) {
  const citation = (line) => summarySources?.get(line) || '';
  const timestamps = (text) =>
    text
      .split(/(\[[\d:·,，–—\s-]+\]|〔[\d:·,，–—\s-]+〕)/g)
      .map((part, index) => {
        if (index % 2 === 0) return escapeHtml(part);
        const times = part
          .slice(1, -1)
          .trim()
          .split(/\s*[·,，–—-]\s*/);
        const values = times.map((time) => {
          if (!/^(?:\d{1,3}:)?\d{1,3}:\d{2}$/.test(time)) return null;
          const units = time.split(':').map(Number);
          if (units.at(-1) >= 60 || (units.length === 3 && units[1] >= 60)) return null;
          return units.reduce((seconds, unit) => seconds * 60 + unit, 0);
        });
        if (values.some((value) => value === null)) return escapeHtml(part);
        return times
          .map(
            (time, index) =>
              `<button type="button" class="summary-time" data-summary-seek="${values[index]}" title="${escapeHtml(t('播放此段'))}">${interfaceIcon('play')}<time>${escapeHtml(time)}</time></button>`,
          )
          .join(' ');
      })
      .join('');
  const inline = (value, allowTimestamps = Boolean(summarySources)) =>
    String(value)
      // 只解析原始文本，后续标记不能再次改写生成的 HTML 属性。
      .split(/(!?\[[^\]\n]*\]\([^)\n]+\)|`[^`\n]+`|\*\*[^*\n]+\*\*|\*[^*\n]+\*)/g)
      .map((part) => {
        const link = part.match(/^(!?)\[([^\]]*)\]\(([^)]+)\)$/);
        if (link) {
          // 预览阶段只显示文字，不能从模型内容发起外部图片请求或跳转。
          if (summarySources === null) return escapeHtml(link[2]);
          const url = escapeHtml(sanitizeUrl(link[3]));
          return link[1]
            ? `<img src="${url}" alt="${escapeHtml(link[2])}" />`
            : `<a href="${url}" target="_blank" rel="noopener">${inline(link[2], false)}</a>`;
        }
        if (part.length > 2 && part.startsWith('`') && part.endsWith('`'))
          return `<code>${escapeHtml(part.slice(1, -1))}</code>`;
        if (part.length > 4 && part.startsWith('**') && part.endsWith('**'))
          return `<strong>${inline(part.slice(2, -2), allowTimestamps)}</strong>`;
        if (part.length > 2 && part.startsWith('*') && part.endsWith('*'))
          return `<em>${inline(part.slice(1, -1), allowTimestamps)}</em>`;
        return allowTimestamps ? timestamps(part) : escapeHtml(part);
      })
      .join('');
  const lines = String(markdown || '')
    .replace(/\r/g, '')
    .split('\n');
  const aiLines = aiClaims?.length ? aiNoteLines(lines, aiClaims) : null;
  const aiMark = aiLines?.size ? ` data-ai-note title="${escapeHtml(t('AI 笔记'))}"` : '';
  const noteAttrs = (start, end = start + 1) => {
    if (!aiLines) return '';
    for (let i = start; i < end; i++) if (!aiLines.has(i)) return '';
    return aiMark;
  };
  const html = [];
  const listLine = (value) => value.match(/^(\s*)([-*]|\d+\.)\s+(.+)$/);
  const renderList = (start) => {
    const first = listLine(lines[start]);
    const indent = first[1].length;
    const ordered = /\d+\.$/.test(first[2]);
    const tag = ordered ? 'ol' : 'ul';
    const items = [];
    let index = start;
    while (index < lines.length) {
      const raw = lines[index];
      const item = listLine(raw);
      if (!item || item[1].length !== indent || /\d+\.$/.test(item[2]) !== ordered) break;
      const attrs = noteAttrs(index);
      index += 1;
      let nested = '';
      while (index < lines.length) {
        const child = listLine(lines[index]);
        if (!child || child[1].length <= indent) break;
        const rendered = renderList(index);
        nested += rendered.html;
        index = rendered.index;
      }
      items.push(`<li${attrs}>${inline(item[3])}${citation(raw)}${nested}</li>`);
    }
    return { html: `<${tag}>${items.join('')}</${tag}>`, index };
  };
  for (let index = 0; index < lines.length; ) {
    const line = lines[index];
    if (!line.trim()) {
      index += 1;
      continue;
    }
    const fence = line.match(/^\s*(`{3,}|~{3,})[^`~]*$/);
    if (fence) {
      const code = [];
      index += 1;
      while (
        index < lines.length &&
        !new RegExp(`^\\s*${fence[1][0]}{${fence[1].length},}\\s*$`).test(lines[index])
      )
        code.push(lines[index++]);
      if (index < lines.length) index += 1;
      html.push(`<pre><code>${escapeHtml(code.join('\n'))}</code></pre>`);
      continue;
    }
    const highlight = line.match(/^> \[[^\]\n]+\]\(#brevia-highlight-(\d+)\) (.+)$/);
    if (highlight && Number.isSafeInteger(Number(highlight[1]))) {
      html.push(renderNoteHighlight(Number(highlight[1]), highlight[2]));
      index += 1;
      continue;
    }
    const heading = line.match(/^(#{1,6})\s+(.+)$/);
    if (heading) {
      const level = heading[1].length;
      html.push(`<h${level}${noteAttrs(index)}>${inline(heading[2])}</h${level}>${citation(line)}`);
      index += 1;
      continue;
    }
    if (/^\|/.test(line)) {
      const rows = [];
      while (index < lines.length && /^\|/.test(lines[index])) {
        const raw = lines[index++];
        rows.push({
          cells: raw
            .split('|')
            .slice(1, -1)
            .map((cell) => cell.trim()),
          source: citation(raw),
        });
      }
      const body = rows.filter((row) => !row.cells.every((cell) => /^:?-{3,}:?$/.test(cell)));
      if (body.length)
        html.push(
          `<table><thead><tr>${body[0].cells.map((cell, column) => `<th>${inline(cell)}${column === body[0].cells.length - 1 ? body[0].source : ''}</th>`).join('')}</tr></thead><tbody>${body
            .slice(1)
            .map(
              (row) =>
                `<tr>${row.cells.map((cell, column) => `<td>${inline(cell)}${column === row.cells.length - 1 ? row.source : ''}</td>`).join('')}</tr>`,
            )
            .join('')}</tbody></table>`,
        );
      continue;
    }
    if (/^(---|\*\*\*|___)\s*$/.test(line)) {
      html.push('<hr />');
      index += 1;
      continue;
    }
    if (/^>\s?/.test(line)) {
      const quoteStart = index;
      const items = [];
      while (index < lines.length && /^>\s?/.test(lines[index]))
        items.push(inline(lines[index++].replace(/^>\s?/, '')));
      html.push(
        `<blockquote${noteAttrs(quoteStart, index)}>${items.join('<br />')}</blockquote>${lines.slice(quoteStart, index).map(citation).join('')}`,
      );
      continue;
    }
    if (/^[-*]\s*\[[ xX]\]\s*/.test(line)) {
      const items = [];
      while (index < lines.length && /^[-*]\s*\[[ xX]\]\s*/.test(lines[index])) {
        const raw = lines[index++];
        const task = raw.match(/^[-*]\s*\[([ xX])\]\s*(.*)$/);
        items.push(
          `<li class="task-item"${noteAttrs(index - 1)}><span class="markdown-task-mark" role="checkbox" aria-checked="${task[1].toLowerCase() === 'x'}" aria-disabled="true">${task[1].toLowerCase() === 'x' ? interfaceIcon('check') : ''}</span><span class="markdown-task-text">${inline(task[2])}${citation(raw)}</span></li>`,
        );
      }
      html.push(`<ul>${items.join('')}</ul>`);
      continue;
    }
    if (listLine(line)) {
      const rendered = renderList(index);
      html.push(rendered.html);
      index = rendered.index;
      continue;
    }
    const paragraph = [lines[index++]];
    while (
      index < lines.length &&
      lines[index].trim() &&
      !/^\s*(`{3,}|~{3,})/.test(lines[index]) &&
      !/^(#{1,6}\s+|\||[-*]\s*(?:\[[ xX]\]\s*|\s)|\d+\.\s+|>\s?)/.test(lines[index]) &&
      !/^(---|\*\*\*|___)\s*$/.test(lines[index])
    )
      paragraph.push(lines[index++]);
    html.push(
      `<p${noteAttrs(index - paragraph.length, index)}>${inline(paragraph.join(' '))}</p>${paragraph.map(citation).join('')}`,
    );
  }
  return html.join('');
}
/** 保存提示只反映当前内容的写入结果，不把 AI 输出等同于人工核对。 */
function renderSaveState(state = 'saved') {
  const label = {
    saved: '已保存',
    dirty: '已修改 · 尚未保存',
    saving: '正在保存…',
    failed: '保存失败，修改仍保留',
  }[state];
  const mark = state === 'saved' ? interfaceIcon('check') : state === 'failed' ? '!' : '';
  return `<span class="save-state" data-save-state="${state}" role="status"><i class="save-state-mark" aria-hidden="true">${mark}</i>${escapeHtml(t(label || '已保存'))}</span>`;
}
function summaryDocumentSections(markdown) {
  const source = String(markdown || '').trim();
  if (!source) return [];
  const sections = [];
  let fence;
  for (const line of source.split(/\r?\n/)) {
    if (fence) {
      if (fence.test(line)) fence = null;
    } else {
      const delimiter = line.match(/^\s*(`{3,}|~{3,})[^`~]*$/)?.[1];
      if (delimiter) fence = new RegExp(`^\\s*${delimiter[0]}{${delimiter.length},}\\s*$`);
    }
    const heading = !fence && line.match(/^(#{1,3})\s+(.+)$/);
    if (heading || !sections.length)
      sections.push({
        id: String(sections.length),
        title: heading?.[2] || t('会议纪要'),
        lines: [],
      });
    sections.at(-1).lines.push(line);
  }
  return sections;
}
function renderSummarySection({ id, lines }, summarySources) {
  return `<section class="summary-reading-section" data-summary-section="${id}" tabindex="-1">${renderMarkdown(lines.join('\n'), summarySources)}</section>`;
}
function renderSummaryDocument(markdown, summarySources = new Map()) {
  return summaryDocumentSections(markdown)
    .map((section) => renderSummarySection(section, summarySources))
    .join('');
}
function summaryProgressText(progress) {
  const labels = {
    'summary.verifying': '正在核对引用',
    'summary.saving': '正在保存…',
    'summary.assembling': '正在汇总纪要',
    'summary.extracting': '正在整理片段',
    'summary.prepare': '准备中',
  };
  const stage = progress?.stage;
  const count =
    stage === 'summary.extracting' && progress.parts_total
      ? ` · ${progress.parts_done}/${progress.parts_total}`
      : '';
  return t(labels[stage] || '正在生成会议纪要') + count;
}
function renderSummaryProgressBody(progress) {
  // null 禁用正式纪要才有的时间戳，预览不消费 claims 或任何原话入口。
  if (progress?.draft_summary?.markdown)
    return renderSummaryDocument(progress.draft_summary.markdown, null);
  return progress?.preview?.length && progress.stage !== 'summary.verifying'
    ? `<section class="summary-in-progress"><h3>${escapeHtml(t('阶段要点'))}</h3><ul>${progress.preview.map((text) => `<li>${escapeHtml(text)}</li>`).join('')}</ul></section>`
    : '';
}
function hideRepeatedSummaryTitle(body) {
  const heading = body?.querySelector('.summary-reading-section:first-child > h1:first-child');
  if (heading && heading.textContent.trim() === currentMeetingDetail?.title?.trim())
    heading.hidden = true;
}
// 核对后可能新增时间戳和原因栏，文字会重新换行。按当前章节中的阅读位置恢复。
const summaryScrollPositions = new WeakMap();
function captureSummaryPosition(body) {
  if (!body?.clientHeight) return summaryScrollPositions.get(body);
  const top = body.scrollTop;
  if (!top) return { top };
  const edge = body.getBoundingClientRect().top;
  for (const section of body.querySelectorAll('[data-summary-section]')) {
    if (section.getBoundingClientRect().bottom <= edge) continue;
    const rows = [...section.querySelectorAll('h1,h2,h3,li,p,tr')];
    const index = rows.findIndex((row) => row.getBoundingClientRect().bottom > edge);
    if (index < 0) continue;
    return {
      top,
      id: section.dataset.summarySection,
      index,
      offset: rows[index].getBoundingClientRect().top - edge,
    };
  }
  return { top };
}
function restoreSummaryPosition(body, position) {
  if (!body || !position) return;
  summaryScrollPositions.set(body, position);
  if (!body.clientHeight) return;
  const row = position.id
    ? body
        .querySelector(`[data-summary-section="${position.id}"]`)
        ?.querySelectorAll('h1,h2,h3,li,p,tr')[position.index]
    : null;
  const top = row
    ? body.scrollTop +
      row.getBoundingClientRect().top -
      body.getBoundingClientRect().top -
      position.offset
    : position.top;
  body.scrollTo({ top, behavior: 'instant' });
}
// 后到的决定、行动项可能排在已读的议题前。保留未变章节的节点、选区和术语标注。
function updateSummaryPreview(body, progress, previous) {
  const draft = progress.draft_summary;
  const markdown = draft?.markdown;
  if (!markdown) {
    const markup = renderSummaryProgressBody(progress);
    if (markup === renderSummaryProgressBody(previous)) return false;
    body.innerHTML = markup;
    return Boolean(markup);
  }
  if (markdown === previous?.draft_summary?.markdown) return false;
  if (draft.language === 'ar' && body.dir !== 'rtl') {
    body.lang = 'ar';
    body.dir = 'rtl';
  }
  const key = ({ lines }) => lines.join('\n').trimEnd();
  const before = summaryDocumentSections(previous?.draft_summary?.markdown).map(key);
  const nodes = [...body.children];
  const sections = summaryDocumentSections(markdown);
  const position = captureSummaryPosition(body);
  const anchor = nodes[position?.id];
  let cursor = 0;
  let added = false;
  for (const section of sections) {
    const match = before.indexOf(key(section), cursor);
    if (match >= 0 && nodes[match]) {
      while (cursor < match) nodes[cursor++].remove();
      const kept = nodes[cursor++];
      if (kept.dataset.summarySection !== section.id) kept.dataset.summarySection = section.id;
      continue;
    }
    const next = nodes[cursor];
    const html = renderSummarySection(section, null);
    if (next) next.insertAdjacentHTML('beforebegin', html);
    else body.insertAdjacentHTML('beforeend', html);
    glossaryUI.paint(next ? next.previousElementSibling : body.lastElementChild);
    added = true;
  }
  while (cursor < nodes.length) nodes[cursor++].remove();
  hideRepeatedSummaryTitle(body);
  if (anchor?.isConnected) position.id = anchor.dataset.summarySection;
  if (position?.top) restoreSummaryPosition(body, position);
  return added;
}
/** 纪要面板只渲染正文；操作与状态由三个标签共用的页头提供。 */
function renderMeetingSummary({
  markdown = '',
  language = '',
  claims = [],
  waitingModels = false,
  blocked = false,
  generating = false,
  progress = null,
  editing = false,
  participants = [],
  palette,
}) {
  const preview = generating && !markdown && !editing;
  const direction =
    (preview ? progress?.draft_summary?.language || language : language) === 'ar'
      ? ' lang="ar" dir="rtl"'
      : '';
  const people = participants.length
    ? `<section class="summary-participants"><button type="button" data-summary-participants-toggle aria-haspopup="dialog" aria-controls="summary-participants-popover" aria-expanded="false">${interfaceIcon('person')}<span class="summary-participant-count">${escapeHtml(t('参与者'))} ${participants.length}</span>${interfaceIcon('chevron-down')}</button><div id="summary-participants-popover" class="meeting-popover summary-participants-popover" popover role="dialog" aria-label="${escapeHtml(t('参与者'))}"><header><h3>${escapeHtml(t('参与者'))} (${participants.length})</h3><button class="icon-button" data-close-meeting-popover type="button" aria-label="${escapeHtml(t('关闭'))}">${interfaceIcon('close')}</button></header><div class="summary-participant-list">${participants.map((person) => speakerMenuTrigger(person, palette, 'summary-participant-person')).join('')}</div></div></section>`
    : '';
  let content;
  if (editing)
    content = `<div class="summary-inline-edit"><div data-inline-summary-editor${direction}></div></div>`;
  else if (markdown)
    content = `<div class="summary-body markdown-content${claims.length ? '' : ' summary-document'}"${direction}>${claims.length ? renderEvidenceNotebook(claims, markdown) : renderSummaryDocument(markdown)}</div>`;
  else if (preview)
    content = `<div class="summary-body markdown-content summary-document" data-summary-in-progress${direction}>${renderSummaryProgressBody(progress)}</div>`;
  else if (waitingModels)
    content = `<section class="summary-waiting"><span>${interfaceIcon('check')}${escapeHtml(t('录音已保存'))}</span><div>${interfaceIcon('document')}<h2>${escapeHtml(t('录音已保存'))}</h2><p>${escapeHtml(t('纪要等待所需模型，就绪后会自动继续。'))}</p><div><button class="secondary" data-settings-modal="models" type="button">${interfaceIcon('download')}${escapeHtml(t('模型库'))}</button><button class="secondary" data-detail-tab="transcript" type="button">${interfaceIcon('document')}${escapeHtml(t('逐字稿'))}</button></div></div></section>`;
  else
    content = `<div class="summary-empty"><span class="summary-empty-mark">${interfaceIcon('ai')}</span><h2>${escapeHtml(t('尚未生成会议纪要'))}</h2>${!blocked ? `<button class="primary-action" data-generate-summary type="button">${escapeHtml(t('生成纪要'))}${interfaceIcon('arrow-right')}</button>` : ''}</div>`;
  return `<div class="summary-preview"><div class="summary-feedback" data-summary-feedback hidden></div>${people}${content}</div>`;
}
/** 在页面外壳可用后填充所有数据驱动的静态区域。@returns {void} */
function renderStaticViews() {
  document.querySelector('.meeting-list').innerHTML = uiData.meetings
    .map(renderNavigationMeeting)
    .join('');
  renderSettingsView();
}
/** 渲染精修菜单里的「识别模型」行。
 *
 * 候选由调用方传入（app.js 用准备页同一个 `refinedModelOptions`：按 `refined_priority`
 * 排序、排除退役模型、过滤掉不支持当前语言的模型，未安装的带体积和下载字样）。
 * **这里只负责改选中项**，未安装的模型要到点「开始精修 / 重新精修」时才真正走下载队列。
 * 没有候选（模型清单还没加载完）时返回空串。
 * @param {Array<[string, string, string?]>} options 值/标签/角标三元组。@param {string} [selectedId] 当前选中的模型 id。
 * @returns {string} 标记。
 */
function renderRefineModelRow(options, selectedId) {
  if (!Array.isArray(options) || !options.length) return '';
  return `<label class="refine-menu-speakers ui-popover-field" data-refine-model-row><span>${escapeHtml(t('识别模型'))}</span>${desktopSelect('refine-model', selectedId, options)}</label>`;
}
/** 逐字稿专属操作；精修状态显示在当前文档的工具栏。 */
function renderRefineStatus(d) {
  if (d.refineState === 'refining' || d.transcriptVersion === 'archive') return '';
  const languageSelect = `<label class="refine-menu-speakers ui-popover-field"><span>${t('会议语言')}</span>${desktopSelect('refine-language', d.language || 'auto', BreviaI18n.languageOptions(locale, t, true))}</label>`;
  const translationMenu = `<span class="detail-translation-action"><button class="detail-icon-action" data-detail-translation-toggle type="button" aria-label="${t('翻译')}" data-tooltip aria-expanded="false"${d.translationPending ? ' disabled' : ''}>${interfaceIcon('translate')}</button><div class="detail-translation-menu" hidden>${BreviaI18n.languageOptions(
    locale,
    t,
  )
    .slice(1)
    .map(
      ([code, name]) =>
        `<button type="button" data-detail-translation="${escapeHtml(code)}"${d.translationPending ? ' disabled' : ''}>${escapeHtml(name)}</button>`,
    )
    .join('')}</div></span>`;
  const refineLabel = t(d.hasRefined ? '重新精修' : '开始精修');
  const refineMenu =
    typeof refinementBusyMeetingId !== 'undefined' && refinementBusyMeetingId
      ? `<span class="refine-state" role="status">${t('error.tasks.running')}</span>`
      : `<span class="refine-wrap"><button class="detail-icon-action" data-refine-more type="button" aria-haspopup="dialog" aria-label="${refineLabel}" data-tooltip aria-expanded="false">${interfaceIcon('refresh')}</button><div class="refine-menu ui-form-popover" role="dialog" aria-label="${escapeHtml(t('会后精修'))}" popover="auto">${popoverHeading('会后精修')}${languageSelect}${renderRefineModelRow(d.refinedModelOptions, d.refinedModelId)}<label class="refine-menu-speakers ui-popover-field"><span>${t('会议人数')}</span><input type="number" min="1" step="1" inputmode="numeric" data-refine-num-speakers placeholder="${t('留空自动识别')}" /></label><footer class="ui-popover-actions"><button class="secondary" type="button" data-dismiss>${t('取消')}</button><button class="modal-action" type="button" data-refine-action="${d.hasRefined ? 're-refine' : 'start'}">${refineLabel}</button></footer></div></span>`;
  const polish =
    d.transcriptEditable && typeof transcriptPolish !== 'undefined'
      ? transcriptPolish.action()
      : '';
  return `${d.transcriptVersion === 'polished' ? '' : translationMenu}${refineMenu}${polish}`;
}
function isHistoricalTranscript(d) {
  return (
    ['polished', 'archive'].includes(d.transcriptVersion) ||
    (d.hasRefined && d.transcriptVersion === 'original')
  );
}
function detailTranscriptEntries(d) {
  if (d.transcriptEditing && d.transcriptEditEntries) return d.transcriptEditEntries;
  if (d.transcriptVersion === 'archive') return d.archivedTranscript.entries;
  if (d.transcriptVersion === 'polished') return d.polishedTranscript;
  if (d.hasRefined && d.refinedTranscript?.length && d.transcriptVersion !== 'original')
    return d.refinedTranscript;
  return (d.transcriptVersion === 'original' ? d.originalTranscript : null) || d.transcript || [];
}

function renderTranscriptSpeakerFilter(d) {
  const entry =
    d.transcriptSpeaker &&
    detailTranscriptEntries(d).find((item) => item.speaker?.id === d.transcriptSpeaker);
  if (!entry) return '';
  const name = formatSpeakerName(entry.speaker);
  return `<button class="transcript-speaker-filter" type="button" data-clear-speaker-filter title="${escapeHtml(t('清除说话人筛选'))}" aria-label="${escapeHtml(t('清除说话人筛选') + ' · ' + name)}">${interfaceIcon('person')}${escapeHtml(name)}${interfaceIcon('close')}</button>`;
}
function formatTranscriptDate(date) {
  const tag = BreviaI18n.localeTag(locale);
  if (formatTranscriptDate.tag !== tag) {
    formatTranscriptDate.formatter = new Intl.DateTimeFormat(tag, {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
    formatTranscriptDate.tag = tag;
  }
  return formatTranscriptDate.formatter.format(date);
}
function transcriptHistoryRows(d) {
  const { revisions = [], dates = {} } = d.transcriptHistory || {};
  const rows = [];
  if (d.polishCount) {
    const coverage =
      d.polishCount < d.transcript.length
        ? d.polishCount + '/' + d.transcript.length + ' · ' + t('其余显示原文')
        : '';
    rows.push(['polished', t('整理稿'), dates.polished, coverage]);
  }
  if (d.hasRefined) {
    const number = d.refinedRevision > 0 ? ' #' + (d.refinedRevision + 1) : '';
    rows.push(['refined', t('精修') + number, dates[d.refinedRevision], d.refinedModelAppliedName]);
    for (const revision of revisions)
      if (revision < d.refinedRevision)
        rows.push(['archive-' + revision, t('精修') + ' #' + (revision + 1), dates[revision]]);
  }
  rows.push(['original', t('原始'), d.originalCreatedAt, '', d.hasOriginalTranscript === false]);
  const selected = selectedTranscriptVersion(d);
  return rows
    .map(([key, label, timestamp, info, unavailable]) => {
      // 旧版没有记下精修或润色时间，不用会议日期填充。
      const date = !unavailable && timestamp && new Date(timestamp);
      const time =
        date && Number.isFinite(date.getTime())
          ? `<time datetime="${escapeHtml(timestamp)}">${escapeHtml(formatTranscriptDate(date))}</time>`
          : '';
      const removeLabel = escapeHtml(t('长按删除') + ' · ' + label);
      const remove =
        key.startsWith('archive-') && d.refineState !== 'refining'
          ? `<button type="button" role="menuitem" data-hold="${escapeHtml(t('此操作不可恢复。'))}" data-delete-transcript-version="${key.slice(8)}" aria-label="${removeLabel}" title="${removeLabel}">${interfaceIcon('trash')}</button>`
          : '';
      return `<div class="history-entry" role="none"><button type="button" role="menuitemradio" data-transcript-version="${key}"${info ? ' title="' + escapeHtml(info) + '"' : ''} aria-checked="${selected === key}"${unavailable ? ' disabled' : ''}><span>${escapeHtml(label)}${time}${remove ? `<small class="history-hold-hint">${t('长按删除')} · ${t('此操作不可恢复。')}</small>` : ''}</span>${selected === key ? interfaceIcon('check') : ''}</button>${remove}</div>`;
    })
    .join('');
}
function selectedTranscriptVersion(d) {
  if (d.transcriptVersion === 'archive') return 'archive-' + d.archivedTranscript.revision;
  if (d.transcriptVersion === 'polished') return 'polished';
  return d.hasRefined && d.transcriptVersion !== 'original' ? 'refined' : 'original';
}
function transcriptHistoryControl(d) {
  if (!d.hasRefined && !d.polishCount && !d.transcript?.length) return '';
  const key = selectedTranscriptVersion(d);
  const label =
    key === 'polished'
      ? t('整理稿')
      : key === 'original'
        ? t('原始')
        : t('精修') +
          (d.refinedRevision > 0
            ? ' #' + ((key === 'refined' ? d.refinedRevision : d.archivedTranscript.revision) + 1)
            : '');
  const name = escapeHtml(t('版本历史') + ' · ' + label);
  return `<button type="button" data-transcript-history${key.startsWith('archive-') || (key === 'original' && d.hasRefined) ? ' data-historical' : ''} class="detail-icon-action" data-tooltip aria-label="${name}" aria-haspopup="menu" aria-expanded="false" aria-controls="transcript-history" popovertarget="transcript-history">${interfaceIcon('history')}</button><div id="transcript-history" class="transcript-history" role="menu" aria-label="${t('版本历史')}" popover="auto"><header>${t('版本历史')}</header><div data-history-rows>${transcriptHistoryRows(d)}</div></div>`;
}
function renderTemplateLabel() {
  const meeting = typeof currentMeetingDetail === 'undefined' ? null : currentMeetingDetail;
  const id = meeting?.summary_template || meeting?.summary?.data?.template || 'general';
  const name =
    meeting?.summary_template_name ||
    (typeof promptSettings !== 'undefined' && promptSettings.summaryName(id));
  return t('整理模板') + (name ? ' · ' + name : '');
}
/** 文档导航与操作栏共用更新入口，切换文档时保留编辑器和草稿。 */
function renderDetailTabbar() {
  const d = uiData.detail;
  const scope = detailActiveTab;
  const title = t(scope === 'notes' ? '笔记' : scope === 'summary' ? '会议纪要' : '逐字稿');
  const summary = d.summary || {};
  const editing = Boolean(d[`${scope}Editing`]);
  const saveState = d[`${scope}SaveState`] || 'saved';
  const busy = saveState === 'saving';
  let actions = '',
    readOnlySearch = '',
    context = '',
    status = '';
  if (scope === 'notes') {
    status = `<span data-notes-save-status>${renderSaveState(saveState)}</span>`;
    actions = editing
      ? `<button class="tabbar-action" data-notes-cancel type="button"${busy ? ' disabled' : ''} aria-label="${t('取消')}">${interfaceIcon('close')}${t('取消')}</button><button class="tabbar-action is-save" data-notes-save type="button"${busy ? ' disabled' : ''} aria-label="${t(saveState === 'failed' ? '重试' : '保存')}">${interfaceIcon('check')}${t(saveState === 'failed' ? '重试' : '保存')}</button>`
      : `<button class="tabbar-action" data-edit-notes type="button" aria-label="${t('编辑')}" data-tooltip>${interfaceIcon('edit')}</button>`;
  } else if (scope === 'summary') {
    status = `<span data-summary-save-status>${summary.waitingModels ? `<span class="refine-state">${escapeHtml(t('等待模型'))}</span>` : !summary.generating && (summary.markdown || editing) ? renderSaveState(saveState) : ''}</span>`;
    const generateLabel = t(summary.markdown ? '重新生成' : '生成会议纪要');
    const generationHint = summary.blocked
      ? t('实时会议中，结束后再生成会议纪要。')
      : generateLabel + ' · ' + renderTemplateLabel();
    const disabled = summary.blocked || summary.generating ? ' disabled' : '';
    const generationIcon = summary.generating
      ? `<span class="loading-spinner" aria-hidden="true"></span>`
      : interfaceIcon(summary.markdown ? 'refresh' : 'prompt-template');
    actions = editing
      ? `<button class="tabbar-action" data-cancel-inline-summary-edit type="button"${busy ? ' disabled' : ''} aria-label="${t('取消')}">${interfaceIcon('close')}${t('取消')}</button><button class="tabbar-action is-save" data-save-inline-summary type="button"${busy ? ' disabled' : ''} aria-label="${t(saveState === 'failed' ? '重试' : '保存')}">${interfaceIcon('check')}${t(saveState === 'failed' ? '重试' : '保存')}</button>`
      : `<button class="tabbar-action" data-open-summary-edit type="button"${!summary.markdown || summary.generating ? ' disabled' : ''} aria-label="${t('编辑')}" data-tooltip>${interfaceIcon('edit')}</button>`;
    if (
      !editing &&
      (summary.markdown || summary.generating || summary.blocked || summary.waitingModels)
    )
      context = `${summary.markdown ? `<button class="tabbar-action" data-copy-summary type="button" aria-label="${t('复制会议纪要')}" data-tooltip>${interfaceIcon('copy')}</button>` : ''}<button class="tabbar-action" ${summary.markdown ? 'data-regenerate-summary' : 'data-generate-summary'} type="button" data-tooltip="${escapeHtml(generationHint)}" aria-label="${escapeHtml(generateLabel)}"${disabled}${summary.generating ? ' aria-busy="true"' : ''}>${generationIcon}${summary.generating ? `<span data-summary-stage role="status">${escapeHtml(summaryProgressText(summary.progress))}</span>` : ''}</button>`;
    if (
      !editing &&
      !summary.generating &&
      typeof currentMeetingDetail !== 'undefined' &&
      currentMeetingDetail?.has_summary_history &&
      window.brevia?.summary?.history
    ) {
      const label = escapeHtml(t('会议纪要') + ' · ' + t('版本历史'));
      context += `<button type="button" class="detail-icon-action" data-summary-history aria-haspopup="menu" aria-controls="summary-history" aria-expanded="false" aria-label="${label}" data-tooltip>${interfaceIcon('history')}</button><div id="summary-history" class="transcript-history" role="menu" popover="auto" aria-label="${label}"><header>${t('版本历史')}</header><div data-history-rows></div></div>`;
    }
  } else {
    status = editing
      ? `<span data-transcript-save-status>${saveState === 'unchanged' ? escapeHtml(t('未修改')) : renderSaveState(saveState)}</span>`
      : d.refineState === 'refining'
        ? `<span class="refine-state" role="status"><i class="loading-spinner" aria-hidden="true"></i><span>${t('正在精修')}</span></span>`
        : '';
    if (editing)
      actions = `<button class="tabbar-action" data-transcript-cancel type="button"${busy ? ' disabled' : ''} aria-label="${t('取消')}">${interfaceIcon('close')}${t('取消')}</button><button class="tabbar-action is-save" data-transcript-save type="button"${busy ? ' disabled' : ''} aria-label="${t(saveState === 'failed' ? '重试' : '保存')}">${interfaceIcon('check')}${t(saveState === 'failed' ? '重试' : '保存')}</button>`;
    // 整理稿、历史原始稿和无时间戳全文保持只读。
    else if (
      detailActiveTab === 'transcript' &&
      d.transcriptEditable &&
      d.refinedMode !== 'fulltext' &&
      d.refineState !== 'refining' &&
      !isHistoricalTranscript(d)
    )
      actions = `<button class="tabbar-action" data-edit-transcript type="button" aria-label="${t('编辑')}" data-tooltip>${interfaceIcon('edit')}</button>`;
    if (!editing) {
      const search = `<button type="button" data-open-transcript-search class="detail-icon-action" aria-expanded="${Boolean(d.transcriptSearch)}" aria-label="${t('搜索逐字稿')}" data-tooltip>${interfaceIcon(actions ? 'search-list' : 'search')}</button>`;
      context = (actions ? search : '') + renderRefineStatus(d) + transcriptHistoryControl(d);
      if (!actions) readOnlySearch = search;
    }
  }
  const find =
    !editing && (scope !== 'transcript' || actions) && typeof correctionControls === 'function'
      ? correctionControls(currentMeetingDetail, scope)
      : '';
  const tabs = [
    ['summary', '会议纪要', 'document'],
    ['notes', '笔记', 'notebook'],
    ['transcript', '逐字稿', 'waveform'],
  ]
    .map(([key, label, icon]) => {
      const active = scope === key;
      return `<button type="button" class="tab bv-tab${active ? ' bv-tab-active' : ''}" data-tooltip aria-label="${t(label)}" data-detail-tab="${key}" id="detail-tab-${key}" role="tab" aria-selected="${active}" aria-controls="detail-panel-${key}" tabindex="${active ? '0' : '-1'}">${interfaceIcon(icon)}<span>${t(label)}</span></button>`;
    })
    .join('');
  return `<div class="detail-content-header"><nav class="tabbar detail-document-navigation" aria-label="${t('内容')}"><div class="tabbar-tabs bv-tabs bv-tabs-border" role="tablist" aria-orientation="horizontal" aria-label="${t('内容')}">${tabs}</div><div class="detail-content-toolbar" role="toolbar" aria-label="${title}"><div class="detail-content-actions">${find}${readOnlySearch}${actions}</div><div class="detail-content-status">${status}</div><div class="detail-content-context">${context}</div></div></nav></div>`;
}

function resizeTranscriptField(field) {
  field.style.height = 'auto';
  field.style.height = Math.max(40, field.scrollHeight + 2) + 'px';
}
function resizeTranscriptFields() {
  // 先集中读布局，再统一写入，避免逐行触发同步排版。
  const fields = [...document.querySelectorAll('[data-segment-text]')].filter(
    (field) => field instanceof HTMLTextAreaElement,
  );
  fields.forEach((field) => (field.style.height = 'auto'));
  const heights = fields.map((field) => Math.max(40, field.scrollHeight + 2));
  fields.forEach((field, i) => (field.style.height = heights[i] + 'px'));
  return fields;
}
// 只读长稿保留轻量的逐句时间索引，按组补齐视口附近的内容。编辑时始终保留全部输入框。
const transcriptBlockSize = 12;
const pendingTranscriptBlocks = new WeakMap();
let transcriptBlockObserver;
let transcriptToolObserver;
function disconnectTranscriptObservers() {
  transcriptBlockObserver?.disconnect();
  transcriptToolObserver?.disconnect();
  transcriptBlockObserver = null;
  transcriptToolObserver = null;
}
function transcriptBlocks(entries, render) {
  const blocks = [];
  for (let i = 0; i < entries.length; i += transcriptBlockSize) {
    const group = entries.slice(i, i + transcriptBlockSize);
    const rows = group.map((entry) => render(entry, i > 0)).join('');
    blocks.push(
      `<div class="transcript-block${i ? ' is-offscreen' : ''}" style="--block-height:${group.length * 82}px"><div>${rows}</div></div>`,
    );
  }
  return blocks.join('');
}

function fillTranscriptBlock(block) {
  const fill = pendingTranscriptBlocks.get(block);
  if (!fill) return;
  fill();
  pendingTranscriptBlocks.delete(block);
}

function revealTranscriptRow(row) {
  const block = row?.closest('.transcript-block');
  if (block) {
    // 目标接近组首、组尾时，先得到上下相邻组的真实高度再计算居中位置。
    for (const neighbor of [block.previousElementSibling, block, block.nextElementSibling]) {
      if (!neighbor?.classList.contains('is-offscreen')) continue;
      fillTranscriptBlock(neighbor);
      neighbor.classList.remove('is-offscreen');
      // 跳转时预热的邻组可能始终处在视口外，重新观察才能收到首次回收通知。
      transcriptBlockObserver.unobserve(neighbor);
      transcriptBlockObserver.observe(neighbor);
    }
  }
  return row;
}

// 屏外高度是估值。重建正文和切回会议时，以首个可见段为锚，像素位置只作回退。
const transcriptScrollPositions = new WeakMap();
function captureTranscriptPosition(body) {
  if (!body?.clientHeight) return transcriptScrollPositions.get(body);
  const top = body.scrollTop;
  if (!top || !body.querySelector('.transcript-block')) return { top };
  const edge = body.getBoundingClientRect().top;
  for (const row of body.querySelectorAll(
    '.transcript-block:not(.is-offscreen) .segment[data-segment-id]',
  )) {
    const bounds = row.getBoundingClientRect();
    if (bounds.top >= edge + body.clientHeight) break;
    if (bounds.bottom > edge) return { top, id: row.dataset.segmentId, offset: bounds.top - edge };
  }
  return { top };
}

function restoreTranscriptPosition(body, position) {
  if (!body || !position) return;
  transcriptScrollPositions.set(body, position);
  if (!body.clientHeight) return;
  let top = position.top;
  if (position.id) {
    const row = revealTranscriptRow(
      body.querySelector(`[data-segment-id="${CSS.escape(position.id)}"]`),
    );
    if (row)
      top =
        body.scrollTop +
        row.getBoundingClientRect().top -
        body.getBoundingClientRect().top -
        position.offset;
  }
  body.scrollTo({ top, behavior: 'instant' });
}

// 未排版的段落也参与全文检索，保留时间、说话人、标签、反向链接和译文的查找范围。
const transcriptSearchSources = new WeakMap();
function transcriptSearchData(row) {
  const source = transcriptSearchSources.get(row);
  if (!source) return { text: row.textContent };
  const { entry, time, backlinks } = source;
  const speaker = entry.speaker;
  const overlap = speaker?.overlapNames?.length
    ? t('重叠说话') + '：' + speaker.overlapNames.map(formatSpeakerName).join('、')
    : '';
  const signals = detectCaptionSignals(entry.text)
    .map((signal) => t(signal))
    .join(' · ');
  const translation =
    entry.translationStale && entry.translation ? t('译文 · 待更新') : entry.translation || '';
  const copy = (entry.userEdited ? t('已修改') : '') + entry.text + translation;
  const text =
    time + (speaker?.name ? formatSpeakerName(speaker) : '') + signals + overlap + copy + backlinks;
  return { time, copy, text };
}

function observeTranscriptBlocks(body, entries, render, fulltextMode, evidenceLinks) {
  const blocks = body.querySelectorAll('.transcript-block');
  if (!blocks.length) return;
  const linkText = document.createElement('div');
  body.querySelectorAll('.segment').forEach((row, i) => {
    const entry = entries[i];
    const links = evidenceLinks.get(entry.segmentId);
    if (links) linkText.innerHTML = links;
    transcriptSearchSources.set(row, {
      entry,
      time: fulltextMode ? '' : entry.time || '',
      backlinks: links ? linkText.textContent : '',
    });
  });
  // 跨屏复制时只临时展开实际选中的组，交给浏览器生成原生富文本和纯文本。
  body.addEventListener('copy', () => {
    const selection = document.getSelection();
    if (selection.isCollapsed) return;
    const selected = [...body.querySelectorAll('.transcript-block.is-offscreen')].filter((block) =>
      selection.containsNode(block, true),
    );
    if (!selected.length) return;
    const top = body.scrollTop;
    for (const block of selected) {
      fillTranscriptBlock(block);
      block.classList.remove('is-offscreen');
    }
    requestAnimationFrame(() => {
      if (!body.isConnected) return;
      for (const block of selected) block.classList.add('is-offscreen');
      body.scrollTo({ top, behavior: 'instant' });
    });
  });
  const observer = new IntersectionObserver(
    (changes) => {
      if (!body.isConnected || !body.clientHeight || observer !== transcriptBlockObserver) return;
      const selection = document.getSelection();
      const above = [];
      const top = body.getBoundingClientRect().top;
      for (const { target, isIntersecting, boundingClientRect: rect } of changes) {
        if (isIntersecting) {
          if (!target.classList.contains('is-offscreen')) continue;
          if (rect.bottom <= top) above.push([target, rect.height]);
          fillTranscriptBlock(target);
          target.classList.remove('is-offscreen');
        } else if (rect.height && !target.classList.contains('is-offscreen')) {
          if (
            target.contains(document.activeElement) ||
            target.querySelector('.has-segment-menu, .is-profile-source') ||
            (!selection.isCollapsed && selection.containsNode(target, true))
          )
            continue;
          target.style.setProperty('--block-height', rect.height + 'px');
          target.classList.add('is-offscreen');
        }
      }
      // 向上滚动时在一次布局中修正上方占位高度，保持已读位置。
      if (above.length) {
        const delta = above.reduce(
          (sum, [block, height]) => sum + block.getBoundingClientRect().height - height,
          0,
        );
        if (delta) body.scrollTo({ top: body.scrollTop + delta, behavior: 'instant' });
      }
    },
    { root: body, rootMargin: '800px 0px' },
  );
  blocks.forEach((block, index) => {
    if (index)
      pendingTranscriptBlocks.set(block, () => {
        block.querySelectorAll('.segment').forEach((row, offset) => {
          render(entries[index * transcriptBlockSize + offset], false, row);
          if (row.hasAttribute('data-segment-tools')) transcriptToolObserver?.observe(row);
        });
      });
    observer.observe(block);
  });
  transcriptBlockObserver = observer;
}

// 工具栏绝对定位，预留宽度不变，只在视口附近创建按钮和图标。
function observeTranscriptTools(body, actions) {
  if (!actions?.size) return;
  transcriptToolObserver = new IntersectionObserver(
    (entries) => {
      if (!body.isConnected) return;
      let added = false;
      for (const { target: row, isIntersecting } of entries) {
        const bar = row.querySelector('.segment-tools');
        if (!isIntersecting) {
          if (
            bar.firstChild &&
            !row.matches(':focus-within, .has-segment-menu, .is-profile-source')
          )
            bar.replaceChildren();
          continue;
        }
        if (bar.firstChild) continue;
        const id = row.dataset.segmentId;
        bar.innerHTML = renderSegmentToolButtons(
          actions.get(id),
          appActions.isSegmentTranslationPending(currentMeetingDetail?.id, id),
        );
        added = true;
      }
      if (added) appActions.syncSegmentPlaybackButtons();
    },
    { root: body, rootMargin: '400px 0px' },
  );
  body
    .querySelectorAll('.segment-tools')
    .forEach((bar) => transcriptToolObserver.observe(bar.parentElement));
}

/** 刷新选定会议的逐字稿、笔记和摘要面板。@returns {void} */
function renderMeetingDetail() {
  disconnectTranscriptObservers();
  document.querySelector('.speaker-action-menu:popover-open')?.hidePopover();
  const d = uiData.detail;
  const actions = document.querySelector('#detail-view .detail-actions');
  if (actions && actions !== actions.parentElement.lastElementChild)
    actions.parentElement.append(actions);
  document.querySelector('#detail-view .detail-head .summary-participants')?.remove();
  const notesHadFocus = Boolean(document.activeElement?.closest('[data-detail-notes-root]'));
  const summaryHadFocus = Boolean(document.activeElement?.closest('[data-inline-summary-editor]'));
  const notesMode = detailNotesEditor?.getMode();
  const summaryMode = inlineSummaryEditor?.getMode();
  detailNotesEditor?.destroy();
  inlineSummaryEditor?.destroy();
  detailNotesEditor = inlineSummaryEditor = null;
  const notesPanel = d.notesEditing
    ? `<div class="detail-notes-edit"><div data-detail-notes-root></div></div>`
    : `<div class="detail-notes-view">${typeof correctionFeedback === 'function' ? correctionFeedback(currentMeetingDetail, 'notes') : ''}${d.notes && String(d.notes).trim() ? `<div class="detail-notes-content markdown-content">${renderMarkdown(d.notes, undefined, d.acceptedClaims)}</div>` : `<p class="detail-notes-empty">${t('会议中没有记录笔记。')}</p>`}</div>`;
  const hasRefined = Boolean(d.hasRefined && d.refinedTranscript.length);
  const fulltextMode =
    hasRefined &&
    !['original', 'archive'].includes(d.transcriptVersion) &&
    d.refinedMode === 'fulltext';
  const claims = summaryReadingClaims(d.summary);
  const evidenceLinks =
    d.transcriptVersion === 'archive'
      ? new Map()
      : transcriptEvidenceLinks(
          claims,
          d.acceptedClaims || [],
          hasRefined && d.transcriptVersion === 'original' ? d.originalTranscript : null,
        );
  const palette =
    currentMeetingDetail?.id === livePaletteMeetingId ? liveSpeakerPalette : new Map();
  const entries = detailTranscriptEntries(d);
  const participants = new Map();
  for (const { speaker } of entries) {
    if (speaker?.id && !speaker.unidentified && !participants.has(speaker.id))
      participants.set(speaker.id, speaker);
  }
  for (const id of participants.keys()) speakerColor(id, palette);
  if (!participants.has(d.transcriptSpeaker)) d.transcriptSpeaker = '';
  const visibleEntries = d.transcriptSpeaker
    ? entries.filter((entry) => entry.speaker?.id === d.transcriptSpeaker)
    : entries;
  // 编辑态下用草稿覆盖后端文本，使并发刷新不会吞掉尚未保存的输入。
  const draft = d.transcriptEditing ? d.transcriptDraft || {} : {};
  const deferredTools =
    !d.transcriptEditing && visibleEntries.length > 32 && typeof IntersectionObserver === 'function'
      ? new Map()
      : null;
  const renderRow = (entry, placeholder = false, targetRow) =>
    renderTranscriptSegment({
      placeholder,
      targetRow,
      ...entry,
      palette,
      deferredTools,
      // 无时间戳的模型也复用分段排版，不把后端的占位时间当作可定位的字幕。
      time: fulltextMode ? '' : entry.time,
      text: draft[entry.segmentId] ?? entry.text,
      backlinks: d.transcriptEditing ? '' : evidenceLinks.get(entry.segmentId) || '',
      textEditable: Boolean(d.transcriptEditing),
      historical: isHistoricalTranscript(d),
      textModified: Boolean(
        d.transcriptEditing &&
          draft[entry.segmentId] !== undefined &&
          String(draft[entry.segmentId]).trim() !== String(entry.text).trim(),
      ),
      textSaving: d.transcriptSaveState === 'saving',
      textError: d.transcriptErrors?.[entry.segmentId] || '',
    });
  const transcriptBody =
    deferredTools && visibleEntries.length > 96
      ? transcriptBlocks(visibleEntries, renderRow)
      : visibleEntries.map((entry) => renderRow(entry)).join('');
  const focusedField = document.activeElement?.closest?.('[data-segment-text]');
  const focusState =
    d.transcriptEditing && focusedField
      ? {
          id: focusedField.dataset.segmentText,
          start: focusedField.selectionStart,
          end: focusedField.selectionEnd,
        }
      : null;
  const reading = document.querySelector('.final-transcript');
  reading.querySelector('.summary-template-workspace:popover-open')?.hidePopover();
  const summaryPosition =
    reading.dataset.readingMeeting === currentMeetingDetail?.id
      ? captureSummaryPosition(reading.querySelector('.summary-body'))
      : null;
  reading.dataset.readingMeeting = currentMeetingDetail?.id || '';
  const oldRail = reading.querySelector('.detail-cause-rail');
  const railState =
    oldRail?.dataset.meetingId === String(currentMeetingDetail?.id)
      ? {
          scroll: oldRail.querySelector('.detail-cause-scroll').scrollTop,
          open: [...oldRail.querySelectorAll('details[open]')].map(
            (card) => card.dataset.causeMore ?? card.dataset.evidenceId,
          ),
        }
      : null;
  const causeRail = renderDetailCauseRail(
    claims,
    d.summary?.markdown || '',
    currentMeetingDetail?.id,
    currentMeetingDetail?.current_segments || currentMeetingDetail?.segments,
    d.summary?.document,
  );
  reading.classList.toggle('has-cause-rail', Boolean(causeRail));
  reading.innerHTML = `${renderDetailTabbar()}<div class="detail-notes-panel" data-detail-panel="notes" id="detail-panel-notes" role="tabpanel" aria-labelledby="detail-tab-notes"${detailActiveTab !== 'notes' ? ' hidden' : ''}>${notesPanel}${!d.notesEditing && d.acceptedClaims?.length ? renderClaimGroups(d.acceptedClaims, true) : ''}</div><div class="detail-summary-panel" data-detail-panel="summary" id="detail-panel-summary" role="tabpanel" aria-labelledby="detail-tab-summary"${detailActiveTab !== 'summary' ? ' hidden' : ''}></div><div class="transcript-panel" data-detail-panel="transcript" id="detail-panel-transcript" role="tabpanel" aria-labelledby="detail-tab-transcript"${detailActiveTab !== 'transcript' ? ' hidden' : ''}><div class="transcript-body">${renderTranscriptSpeakerFilter(d)}${!['polished', 'archive'].includes(d.transcriptVersion) && typeof correctionFeedback === 'function' ? correctionFeedback(currentMeetingDetail) : ''}${transcriptBody}</div></div>`;
  const body = reading.querySelector('.transcript-body');
  observeTranscriptBlocks(body, visibleEntries, renderRow, fulltextMode, evidenceLinks);
  observeTranscriptTools(body, deferredTools);
  reading.insertAdjacentHTML('beforeend', causeRail);
  if (railState) {
    reading.querySelectorAll('.detail-cause-rail details').forEach((card) => {
      card.open = railState.open.includes(card.dataset.causeMore ?? card.dataset.evidenceId);
    });
    reading.querySelector('.detail-cause-scroll')?.scrollTo({ top: railState.scroll });
  }
  const fields =
    detailActiveTab === 'transcript' && d.transcriptEditing ? resizeTranscriptFields() : [];
  if (focusState) {
    const restored = fields.find((field) => field.dataset.segmentText === focusState.id);
    if (restored) {
      restored.focus();
      restored.setSelectionRange(focusState.start, focusState.end);
    }
  }
  if (d.notesEditing) {
    const root = document.querySelector('[data-detail-notes-root]');
    if (root) {
      detailNotesEditor = createNotesEditor(root, {
        getAiClaims: () => d.acceptedClaims,
        onInput: (...args) => appActions.updateDetailNotesDraft(...args),
        getMeetingId: () => currentMeetingDetail?.id,
        getHighlightTime: () => appActions.noteHighlightTime(),
      });
      if (notesMode) detailNotesEditor.setMode(notesMode);
      detailNotesEditor.setMarkdown(d.notes);
      if (notesHadFocus) detailNotesEditor.focus();
    }
  }
  document.querySelector('.notes').innerHTML = renderMeetingSummary({
    ...d.summary,
    claims,
    editing: d.summaryEditing,
    participants: [...participants.values()],
    palette,
  });
  syncDetailSummaryPanel();
  if (typeof glossaryUI !== 'undefined') glossaryUI.paint();
  const summaryBody = reading.querySelector('.summary-body');
  appActions.updatePlaybackMarkers(
    meetingPlaybackPath(currentMeetingDetail)
      ? playbackMarkerPoints(
          d.summary.markdown ? claims : [],
          d.acceptedClaims || [],
          summaryBody,
          currentMeetingDetail.duration_ms,
        )
      : [],
  );
  hideRepeatedSummaryTitle(summaryBody);
  restoreSummaryPosition(summaryBody, summaryPosition);
  const summaryPreview = document.querySelector('#detail-view .summary-preview');
  if (summaryPreview && typeof correctionFeedback === 'function')
    summaryPreview.insertAdjacentHTML(
      'afterbegin',
      correctionFeedback(currentMeetingDetail, 'summary'),
    );
  filterDetailTranscript();
  appActions.syncSegmentPlaybackButtons?.();
  syncSummaryFeedback();
  if (d.summaryEditing) {
    const root = document.querySelector('[data-inline-summary-editor]');
    if (root) {
      inlineSummaryEditor = createNotesEditor(root, {
        ariaLabel: t('会议纪要'),
        getMeetingId: () => currentMeetingDetail?.id,
        onInput: () => {
          d.summaryDraft = inlineSummaryEditor.getMarkdown();
          d.summarySaveState = 'dirty';
          const status = document.querySelector('[data-summary-save-status] .save-state');
          if (status) status.outerHTML = renderSaveState('dirty');
        },
      });
      if (summaryMode) inlineSummaryEditor.setMode(summaryMode);
      inlineSummaryEditor.setMarkdown(d.summaryDraft ?? d.summary.markdown);
      if (summaryHadFocus) inlineSummaryEditor.focus();
    }
  }
}

/** 三个标签共用阅读区；参会者留在固定页头，纪要编辑器不随切换重建。 */
function syncDetailSummaryPanel() {
  const root = document.querySelector('#detail-view');
  const main = root?.querySelector('[data-detail-panel="summary"]');
  const aside = root?.querySelector('.notes');
  const preview = root?.querySelector('.summary-preview');
  if (!main || !aside || !preview) return;
  const body = preview.querySelector('.summary-body');
  if (body && !body.querySelector('.summary-reading-section')) {
    let content;
    for (const node of [...body.children]) {
      if (node.tagName === 'H2') {
        const section = document.createElement('section');
        section.className = 'summary-reading-section';
        content = document.createElement('div');
        body.insertBefore(section, node);
        section.append(node, content);
      } else if (node.tagName === 'H1') content = null;
      else if (content) content.append(node);
    }
  }
  const people = preview.querySelector('.summary-participants');
  if (people) root.querySelector('.detail-title').append(people);
  if (!aside.hidden) aside.hidden = true;
  if (preview.parentElement !== main) main.append(preview);
  // 切换标签或重建正文不会触发 scroll，按新面板的位置复评标题。
  if (typeof updateDetailHeaderCollapse === 'function') updateDetailHeaderCollapse();
  if (typeof syncEvidenceReading === 'function') syncEvidenceReading();
}
