const invoke =
  (channel) =>
  async (payload = {}) => {
    const result = await ipcRenderer.invoke(channel, payload);
    if (result?.__brevia_error) {
      // 普通对象能完整穿过 contextBridge；Error 的额外字段会丢失。
      throw { message: result.__brevia_error.code, ...result.__brevia_error };
    }
    return result;
  };

// 单一共享分发器：一个 ipcRenderer 监听器将事件分发到每种类型的处理器集合
// 这避免了每次 window.brevia.on() 调用时累积新的 'brevia:event' 监听器
// （这会在重新渲染时触发 MaxListenersExceededWarning）
const handlersByType = new Map();
ipcRenderer.on('brevia:event', (_, event) => {
  const handlers = handlersByType.get(event.type);
  if (!handlers) return;
  for (const handler of [...handlers]) {
    // 单个处理器抛错不能中断同类型其余处理器，也不能冒泡成未捕获异常
    // （否则一个坏订阅者会让后续订阅者收不到事件）。
    try {
      handler(event.payload);
    } catch (error) {
      console.error(`brevia event handler failed for ${event.type}`, error);
    }
  }
});

contextBridge.exposeInMainWorld('brevia', {
  platform: process.platform,
  agent: { settings: { get: invoke('agent.settings.get'), save: invoke('agent.settings.save') } },
  mobile: {
    startCapture: invoke('mobile.start-capture'),
    pauseCapture: invoke('mobile.pause-capture'),
    previewCapture: invoke('mobile.preview-capture'),
    stop: invoke('mobile.stop'),
    finishReceived: invoke('mobile.finish-received'),
    approve: invoke('mobile.approve'),
    proposals: invoke('mobile.proposals'),
    resolveProposal: invoke('mobile.resolve-proposal'),
    status: invoke('mobile.status'),
    pair: invoke('mobile.pair'),
    closePairing: invoke('mobile.close-pairing'),
    disable: invoke('mobile.disable'),
    revoke: invoke('mobile.revoke'),
  },
  initialize: invoke('app.initialize'),
  maintain: invoke('app.maintain'),
  appInfo: { version: invoke('app.version') },
  prompts: {
    summarySnapshot: invoke('prompts.summary-snapshot'),
    templates: invoke('prompts.templates'),
    saveTemplates: invoke('prompts.save-templates'),
    optimize: invoke('prompts.optimize'),
  },
  desktop: {
    preferences: invoke('desktop.preferences.get'),
    editShortcuts: invoke('desktop.shortcuts.edit'),
    rememberCapture: invoke('desktop.capture.remember'),
    show: invoke('desktop.show'),
    savePreferences: invoke('desktop.preferences.save'),
    publish: invoke('desktop.publish'),
    publishLevel: invoke('desktop.level'),
    state: invoke('desktop.state'),
    meetingPrompt: invoke('desktop.meeting-prompt'),
    meetingApp: invoke('desktop.meeting-app'),
    action: invoke('desktop.action'),
    complete: invoke('desktop.complete'),
    expand: invoke('desktop.expand'),
    move: invoke('desktop.move'),
  },
  update: { check: invoke('update.check'), install: invoke('update.install') },
  permissions: {
    status: invoke('permissions.status'),
    requestMicrophone: invoke('permissions.request-microphone'),
    requestScreen: invoke('permissions.request-screen'),
    openMicrophoneSettings: invoke('permissions.open-microphone-settings'),
    openScreenSettings: invoke('permissions.open-screen-settings'),
  },
  meeting: {
    start: invoke('meeting.start'),
    selectAudio: (file, draftKey) =>
      invoke('meeting.select-audio')({
        draftKey,
        ...(file ? { path: webUtils.getPathForFile(file) } : {}),
      }),
    releaseAudio: invoke('meeting.release-audio'),
    import: invoke('meeting.import'),
    audio: invoke('meeting.audio'),
    pause: invoke('meeting.pause'),
    reconfigure: invoke('meeting.reconfigure'),
    stop: invoke('meeting.stop'),
    list: invoke('meeting.list'),
    search: invoke('meeting.search'),
    get: invoke('meeting.get'),
    transcriptHistory: invoke('meeting.transcript-history'),
    deleteTranscriptVersion: invoke('meeting.delete-transcript-version'),
    update: invoke('meeting.update'),
    delete: invoke('meeting.delete'),
    restore: invoke('meeting.restore'),
    purge: invoke('meeting.purge'),
    refine: invoke('meeting.refine'),
    markdownTarget: invoke('meeting.markdown-target'),
    syncMarkdown: invoke('meeting.sync-markdown'),
    export: invoke('meeting.export'),
    exportMany: invoke('meeting.export-many'),
    exportBundle: invoke('meeting.export-bundle'),
    share: invoke('meeting.share'),
    noteImage: { save: invoke('meeting.note-image.save') },
  },
  share: {
    cloud: invoke('share.cloud'),
    groupSummary: invoke('share.group-summary'),
    copyText: invoke('share.copy-text'),
    openExternal: invoke('share.open-external'),
    file: invoke('share.file'),
    system: invoke('share.system'),
  },
  speaker: { rename: invoke('speaker.rename') },
  glossary: {
    pickTerms: invoke('glossary.pick'),
    saveTemplate: invoke('glossary.template'),
    import: invoke('glossary.import'),
    export: invoke('glossary.export'),
    list: invoke('glossary.list'),
    source: invoke('glossary.source'),
    audio: invoke('glossary.audio'),
    review: invoke('glossary.review'),
    update: invoke('glossary.update'),
  },
  workspace: {
    list: invoke('workspace.list'),
    get: invoke('workspace.get'),
    create: invoke('workspace.create'),
    update: invoke('workspace.update'),
    delete: invoke('workspace.delete'),
    assign: invoke('workspace.assign'),
    terms: invoke('workspace.terms'),
    saveTerm: invoke('workspace.term.save'),
  },
  speakerProfile: {
    list: invoke('speaker-profile.list'),
    samples: invoke('speaker-profile.samples'),
    enroll: invoke('speaker-profile.enroll'),
    verify: invoke('speaker-profile.verify'),
    deleteSample: invoke('speaker-profile.sample-delete'),
    delete: invoke('speaker-profile.delete'),
    rename: invoke('speaker-profile.rename'),
  },
  storage: {
    clear: invoke('storage.clear'),
    cleanup: invoke('storage.cleanup'),
    open: invoke('storage.open'),
    locations: invoke('storage.locations'),
    chooseFolder: invoke('storage.choose-folder'),
    setupLocations: invoke('storage.setup-locations'),
  },
  advancedSettings: {
    get: invoke('settings.advanced.get'),
    save: invoke('settings.advanced.save'),
  },
  metrics: { record: invoke('metrics.record') },
  segment: {
    speaker: invoke('segment.speaker'),
    saveText: invoke('segment.text'),
    correction: invoke('segment.correction'),
    addProfileSample: invoke('segment.speaker-profile-sample'),
  },
  models: {
    list: invoke('models.list'),
    download: invoke('models.download'),
    pause: invoke('models.pause'),
    cancel: invoke('models.cancel'),
    delete: invoke('models.delete'),
  },
  task: {
    pause: invoke('task.pause'),
    resume: invoke('task.resume'),
    cancel: invoke('task.cancel'),
  },
  summary: {
    models: invoke('summary.models'),
    revealKey: invoke('summary.reveal-key'),
    test: invoke('summary.test'),
    generate: invoke('summary.generate'),
    save: invoke('summary.save'),
    history: invoke('summary.history'),
    restore: invoke('summary.restore'),
    config: { get: invoke('summary.config.get'), save: invoke('summary.config.save') },
  },
  aiAssist: {
    config: { get: invoke('ai-assist.config.get'), save: invoke('ai-assist.config.save') },
  },
  aiNote: {
    start: invoke('ai-note.start'),
    stop: invoke('ai-note.stop'),
    template: invoke('ai-note.template'),
    typing: invoke('ai-note.typing'),
    request: invoke('ai-note.request'),
    dismiss: invoke('ai-note.dismiss'),
    reconfigure: invoke('ai-note.reconfigure'),
  },
  polish: {
    generate: invoke('transcript.polish'),
    config: { get: invoke('polish.config.get'), save: invoke('polish.config.save') },
  },
  translation: { generate: invoke('translation.generate') },
  showItem: invoke('shell.showItem'),
  audioUrl: invoke('audio.url'),
  floatingCaption: {
    show: invoke('floating-caption.show'),
    close: invoke('floating-caption.close'),
    update: invoke('floating-caption.update'),
    move: invoke('floating-caption.move'),
    setAlwaysOnTop: invoke('floating-caption.set-always-on-top'),
  },
  closeFloatingCaption: invoke('floating-caption.close'),
  setFloatingCaptionAlwaysOnTop: invoke('floating-caption.set-always-on-top'),
  onFloatingCaptionUpdate(handler) {
    const listener = (_, data) => handler(data);
    ipcRenderer.on('floating-caption:update', listener);
    return () => ipcRenderer.removeListener('floating-caption:update', listener);
  },
  on(type, handler) {
    let handlers = handlersByType.get(type);
    if (!handlers) {
      handlers = new Set();
      handlersByType.set(type, handlers);
    }
    handlers.add(handler);
    return () => {
      const set = handlersByType.get(type);
      if (!set) return;
      set.delete(handler);
      if (set.size === 0) handlersByType.delete(type);
    };
  },
});
