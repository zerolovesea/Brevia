// 按词对齐，保留空格和标点。按当前稿比较，避免把此前的人工校对也算作 AI 改动。
const polishWords = Intl.Segmenter && new Intl.Segmenter('zh', { granularity: 'word' });
function polishChanges(source, text) {
  if (source === text) return [{ before: source, after: text }];
  const tokens = (s) =>
    polishWords ? Array.from(polishWords.segment(s), (item) => item.segment) : Array.from(s);
  const a = tokens(source);
  const b = tokens(text);
  const runs = [];
  function emit(before, after) {
    if (!before && !after) return;
    const last = runs.at(-1);
    if (last && (last.before === last.after) === (before === after)) {
      last.before += before;
      last.after += after;
    } else runs.push({ before, after });
  }
  function compare(i, end, j, stop) {
    while (i < end && j < stop && a[i] === b[j]) emit(a[i++], b[j++]);
    const tail = end;
    while (end > i && stop > j && a[end - 1] === b[stop - 1]) {
      end--;
      stop--;
    }
    const rows = end - i;
    const cols = stop - j;
    if (!rows || !cols) emit(a.slice(i, end).join(''), b.slice(j, stop).join(''));
    else if (rows * cols > 250000) {
      // 长篇无时间戳全文在共同短语处拆分，限制对齐矩阵的内存。
      const phrases = new Map();
      for (let k = j; k <= stop - 6; k++) phrases.set(b.slice(k, k + 6).join(''), k);
      let split = -1;
      const middle = i + Math.floor(rows / 2);
      for (let k = 0; k < rows / 3 && split < 0; k++) {
        for (const x of [middle - k, middle + k]) {
          if (x + 6 > end) continue;
          const y = phrases.get(a.slice(x, x + 6).join(''));
          if (y !== undefined && a.slice(x, x + 6).every((token, n) => token === b[y + n])) {
            split = x;
            compare(i, x, j, y);
            compare(x, end, y, stop);
            break;
          }
        }
      }
      if (split < 0) emit(a.slice(i, end).join(''), b.slice(j, stop).join(''));
    } else {
      const width = cols + 1;
      const lengths = new Uint16Array((rows + 1) * width);
      for (let x = rows - 1; x >= 0; x--) {
        for (let y = cols - 1; y >= 0; y--) {
          const p = x * width + y;
          lengths[p] =
            a[i + x] === b[j + y]
              ? lengths[p + width + 1] + 1
              : Math.max(lengths[p + width], lengths[p + 1]);
        }
      }
      let p = 0;
      while (i < end || j < stop) {
        if (i < end && j < stop && a[i] === b[j]) {
          emit(a[i++], b[j++]);
          p += width + 1;
        } else if (j === stop || (i < end && lengths[p + width] >= lengths[p + 1])) {
          emit(a[i++], '');
          p += width;
        } else {
          emit('', b[j++]);
          p++;
        }
      }
    }
    if (tail > end) {
      const suffix = a.slice(end, tail).join('');
      emit(suffix, suffix);
    }
  }
  compare(0, a.length, 0, b.length);
  return runs;
}

function renderPolishedTranscript(source, text) {
  const changes = polishChanges(source, text);
  const html = changes
    .map(({ before, after }, index) => {
      if (before === after || !after.trim()) return escapeHtml(after);
      // 纯插入没有可逐字对应的原词，提示里展示插入前的相邻原文。
      const original =
        before ||
        [
          ...Array.from(changes[index - 1]?.before || '').slice(-18),
          ...Array.from(changes[index + 1]?.before || '').slice(0, 18),
        ].join('');
      const hint = t('原文') + ' · ' + original;
      const kind = before ? 'replaced' : 'added';
      const tooltip = before ? hint : t('新增') + '  ' + hint;
      return `<mark class="polish-change" data-change="${kind}" data-before="${escapeHtml(before)}" data-tooltip="${escapeHtml(tooltip)}" tabindex="0" aria-description="${escapeHtml(tooltip)}"><span>${escapeHtml(after)}</span></mark>`;
    })
    .join('');
  // 删词不占用正文空间，同一段里的删减只在说话人信息旁提示一次。
  const original = changes.some(({ before, after }) => before.trim() && !after.trim())
    ? `<span class="polish-change polish-original" tabindex="0" role="img" aria-label="${escapeHtml(t('原文'))}" aria-description="${escapeHtml(source)}" data-tooltip="${escapeHtml(source)}">${interfaceIcon('ai')}</span>`
    : '';
  return { html, original };
}

function updateLiveTranscriptText(row, text, source, { highlight, animate } = {}) {
  const copy = row.querySelector('.segment-copy > p:not(.translation)');
  if (!copy) return;
  const polished = source !== text ? renderPolishedTranscript(source, text) : null;
  const changed = copy.textContent !== text;
  copy.innerHTML = polished?.html ?? renderCorrectedTranscript(text, highlight);
  row.querySelector('.polish-original')?.remove();
  if (polished?.original)
    row.querySelector('.segment-meta')?.insertAdjacentHTML('beforeend', polished.original);
  if (animate && polished && changed) animatePolishChanges(row);
}

// 只在收到新结果时播放。切换版本、重新打开会议和普通重绘不重播。
function animatePolishChanges(root, previous, results) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches || document.hidden) return;
  const marks = [];
  const bounds = root.getBoundingClientRect();
  for (const mark of root.querySelectorAll('.polish-change')) {
    const rect = mark.getBoundingClientRect();
    if (
      rect.bottom < Math.max(0, bounds.top) ||
      rect.top > Math.min(innerHeight, bounds.bottom) ||
      !rect.height
    )
      continue;
    const id = mark.closest('[data-segment-id]')?.dataset.segmentId;
    const hadPolish = previous?.has(id);
    if (hadPolish && previous.get(id) === results.get(id)) continue;
    marks.push({ mark, hadPolish });
  }
  for (const { mark, hadPolish } of marks) {
    const enter = () => {
      mark.classList.remove('is-leaving');
      if (mark.isConnected)
        mark.animate([{ opacity: 0.12 }, { opacity: 1 }], { duration: 200, easing: 'ease-out' });
    };
    if (mark.dataset.before && !hadPolish) {
      mark.classList.add('is-leaving');
      const fade = mark.animate([{ opacity: 1 }, { opacity: 0 }], {
        duration: 100,
        easing: 'ease-in',
      });
      fade.onfinish = fade.oncancel = enter;
    } else enter();
  }
}

// 每场录音单独开启，校对和翻译继续使用识别原文。
const transcriptPolish = (() => {
  const toggle = document.querySelector('[data-live-polish]');
  const jobs = new Map();
  let live;
  const cancel = (meeting_id) =>
    window.brevia.task.cancel({ task: 'transcript.polish', meeting_id });
  const e = escapeHtml;
  function renderToggle() {
    toggle.setAttribute('aria-pressed', String(Boolean(live)));
    toggle.title = t('实时润色');
    toggle.innerHTML =
      (live?.busy ? '<i class="loading-spinner"></i>' : interfaceIcon('ai')) +
      '<span>' +
      e(t(live ? '实时润色' : 'AI 润色')) +
      '</span>';
  }
  function action() {
    const job = jobs.get(currentMeetingDetail?.id);
    return job
      ? `<button type="button" class="detail-icon-action" data-polish-cancel ${job.cancelled ? 'disabled' : ''}><i class="loading-spinner"></i><span role="status">${job.percent}%</span>${t('取消')}</button>`
      : `<button type="button" class="detail-icon-action" data-polish-start aria-haspopup="dialog" aria-expanded="false">${interfaceIcon('ai')}${t('AI 润色')}</button>`;
  }
  function progress({ meeting_id, completed, total }) {
    const job = jobs.get(meeting_id);
    if (!job) return;
    job.percent = Math.round((completed / total) * 100);
    const label = document.querySelector('[data-polish-cancel] span');
    if (currentMeetingDetail?.id === meeting_id && label) label.textContent = job.percent + '%';
  }
  function refreshHeader(mid) {
    const header = finalTranscript.querySelector('.detail-content-header');
    if (header && currentMeetingDetail?.id === mid && detailActiveTab === 'transcript')
      header.outerHTML = renderDetailTabbar();
  }
  async function generate(payload) {
    const mid = payload.meeting_id;
    if (jobs.has(mid)) return;
    const job = { percent: 0 };
    jobs.set(mid, job);
    refreshHeader(mid);
    try {
      const result = await window.brevia.polish.generate(payload);
      if (result.configuration_required) return showToast(t('配置润色模型'), undefined, 'error');
      if (currentMeetingDetail?.id === mid) {
        const meeting = await window.brevia.meeting.get({ meeting_id: mid });
        if (currentMeetingDetail?.id === mid) {
          const detail = uiData.detail;
          const show = !detail.transcriptEditing && detailActiveTab === 'transcript';
          const previous =
            show && detail.transcriptVersion === 'polished'
              ? new Map(currentMeetingDetail.polish?.map((row) => [row.id, row.text]))
              : null;
          if (show) detail.transcriptVersion = 'polished';
          applyBackendDetail(meeting);
          const body = finalTranscript.querySelector('.transcript-body');
          if (show && body && activeView === 'detail')
            animatePolishChanges(
              body,
              previous,
              new Map(meeting.polish?.map((row) => [row.id, row.text])),
            );
        }
      }
      if (
        activeView !== 'detail' ||
        currentMeetingDetail?.id !== mid ||
        detailActiveTab !== 'transcript'
      )
        showToast(t('整理稿已保存'), undefined, 'success');
    } catch (error) {
      if (!job.cancelled)
        showToast(
          t(
            error.code === 'error.transcript_conflict'
              ? '部分内容已变化，请更新预览'
              : '润色失败，已保留原稿',
          ),
          undefined,
          'error',
        );
    } finally {
      jobs.delete(mid);
      refreshHeader(mid);
    }
  }
  function liveText(segment) {
    const row = liveSegmentData.get(segment.id)?.polish;
    return live && row?.source === segment.text ? row.text : segment.text;
  }
  function paint(id, text, source = text) {
    const row = liveSegments.get(id);
    if (!row || correctionDraft?.segment.id === id) return;
    updateLiveTranscriptText(row, text, source, { animate: true });
    if (id === latestLiveSegmentId && floatingCaptionMode === 'live' && text.length <= 4000)
      window.brevia.floatingCaption?.update({
        segmentId: id,
        text,
        isRefined: true,
        updateFinalized: true,
        locale: floatingCaptionLocale,
      });
  }
  function stopLive() {
    document.querySelector('#live-polish-panel:popover-open')?.hidePopover();
    if (live) {
      clearTimeout(live.timer);
      if (live.busy) void cancel(live.payload.meeting_id).catch(() => {});
      live = null;
      for (const [id, segment] of liveSegmentData) {
        if (segment.polish) paint(id, segment.text);
        delete segment.polish;
      }
    }
    renderToggle();
  }
  async function flush(session) {
    if (live !== session || !meetingActive || !session.queue.size) return;
    session.busy = true;
    renderToggle();
    const ids = [...session.queue].slice(0, 8);
    for (const id of ids) session.queue.delete(id);
    try {
      const result = await window.brevia.polish.generate({ ...session.payload, live_ids: ids });
      if (session !== live) return;
      if (result.configuration_required) throw new Error('configuration_required');
      for (const row of result.rows) {
        const segment = liveSegmentData.get(row.id);
        if (segment?.text !== row.source) continue;
        segment.polish = row;
        paint(row.id, row.text, row.source);
      }
      if (
        followLiveTranscript &&
        !correctionDraft &&
        !segmentSpeakerDraft &&
        correctionPanel.hidden
      ) {
        const scroll = document.querySelector('#transcript-scroll');
        scroll.scrollTop = scroll.scrollHeight;
      }
    } catch {
      if (session === live) {
        session.busy = false;
        stopLive();
        showToast(t('润色失败，已保留原稿'), undefined, 'error');
      }
    } finally {
      if (session === live) {
        session.busy = false;
        renderToggle();
        schedule(session);
      }
    }
  }
  function schedule(session) {
    if (session.busy || session.timer || !session.queue.size) return;
    session.timer = setTimeout(() => {
      session.timer = null;
      void flush(session);
    }, 450);
  }
  function enqueue({ meeting_id, segment_id }) {
    if (!live || live.payload.meeting_id !== meeting_id || !meetingActive) return;
    live.queue.add(segment_id);
    if (live.queue.size > 32) live.queue.delete(live.queue.values().next().value);
    schedule(live);
  }
  function open(realtime) {
    const meeting = realtime ? breviaClient?.state.meeting : currentMeetingDetail;
    if (!meeting) return;
    const anchor = realtime ? toggle : document.querySelector('[data-polish-start]');
    const id = realtime ? 'live-polish-panel' : 'detail-polish-panel';
    const existing = document.querySelector('#' + id + ':popover-open');
    if (existing) return existing.hidePopover();
    const panel = document.createElement('section');
    const form = document.createElement('form');
    form.className = 'polish-form ui-dialog-form';
    panel.append(form);
    panel.id = id;
    panel.className = 'polish-panel';
    panel.popover = 'auto';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', t(realtime ? '实时润色' : '全文润色'));
    const close = () => {
      panel.hidePopover();
      anchor.focus({ preventScroll: true });
    };
    const workspace = getWorkspaceName(meeting.workspace_id || '');
    const options = [
      ['both', t('全局通用') + ' + ' + workspace],
      ['workspace', workspace],
      ['global', t('全局通用')],
      ['none', t('不使用术语库')],
    ];
    const key = (realtime ? 'live.' : 'full.') + (meeting.workspace_id || 'public');
    const prefs =
      live && realtime
        ? live.payload
        : {
            glossary: localStorage.getItem('polish.glossary.' + key) || 'both',
            instructions: localStorage.getItem('polish.instructions.' + key) || '',
          };
    const active = realtime && live;
    form.innerHTML = `
      <div class="polish-description">
        <strong>${t(realtime ? '实时润色' : '全文润色')}</strong>
        <button type="button" class="icon-button" data-dismiss aria-label="${t('关闭')}">${interfaceIcon('close')}</button>
      </div>
      <p>${t(realtime ? '仅校正本场后续定稿字幕的错字、标点和术语。' : '按上下文分段校对最新逐字稿，理顺语句，保留原意和时间戳。')}</p>
      <div class="polish-options">
        <label class="polish-scope">${interfaceIcon('book')}${t('术语库')}${desktopSelect('glossary', prefs.glossary, options)}</label>
        <button type="button" class="text-button" data-polish-prompt aria-expanded="${!!prefs.instructions}" aria-controls="${id}-prompt">${t('自定义提示词')}${interfaceIcon('chevron-down')}</button>
      </div>
      <textarea id="${id}-prompt" aria-label="${t('自定义提示词')}" name="instructions" maxlength="1000" placeholder="${e(t('例如，保留英文缩写和说话人的语气。'))}"${prefs.instructions ? '' : ' hidden'}>${e(prefs.instructions)}</textarea>
      <div class="polish-model"><button class="text-button" type="button" data-configure></button></div>
      <div class="polish-footer">
        ${active ? `<button type="button" data-stop-polish class="secondary">${t('关闭润色')}</button>` : ''}
        <button class="modal-action" type="submit"></button>
      </div>`;
    const service = form.querySelector('[data-configure]');
    let config, ready;
    // 保留当前表单、选区及展开状态，只刷新模型相关的控件和提交参数。
    const refreshModel = () => {
      config = requestConfig(polishConfig || summaryConfig);
      const local = config?.provider === 'built-in';
      ready = config && (!local || modelPaths.has(config.model));
      const model = ready
        ? (local ? t('本地模型') : summaryProviderLabel(config.provider)) + ' · ' + config.model
        : t('选择模型');
      service.title = model + ' · ' + t('设置');
      service.innerHTML = `${interfaceIcon(local ? 'laptop' : 'ai')}<span>${e(model)}</span>${interfaceIcon('chevron-right')}`;
      form.querySelector('[type=submit]').textContent = t(
        !ready
          ? '配置润色模型'
          : active
            ? '保存'
            : realtime
              ? '开启润色'
              : meeting.polish?.length
                ? '重新生成整理稿'
                : '生成整理稿',
      );
    };
    panel.addEventListener('brevia:polish-model-saved', () => {
      refreshModel();
      service.insertAdjacentHTML('afterend', renderSaveState('saved'));
    });
    const configure = () => {
      form.querySelector('.save-state')?.remove();
      openModal('summary-model', service);
    };
    service.onclick = configure;
    form.querySelector('[data-dismiss]').onclick = close;
    const prompt = form.querySelector('textarea');
    form.querySelector('[data-polish-prompt]').onclick = (event) => {
      prompt.hidden = !prompt.hidden;
      event.currentTarget.setAttribute('aria-expanded', String(!prompt.hidden));
      if (!prompt.hidden) prompt.focus();
    };
    if (active)
      form.querySelector('[data-stop-polish]').onclick = () => {
        close();
        stopLive();
      };
    form.onkeydown = (event) => {
      if (
        event.key === 'Escape' &&
        form.querySelector('.ui-select-list').hidden &&
        !event.isComposing
      ) {
        event.preventDefault();
        event.stopPropagation();
        close();
      }
    };
    form.onsubmit = (event) => {
      event.preventDefault();
      if (!ready) return configure();
      close();
      if (
        meeting.id !== (realtime ? breviaClient?.state.meeting : currentMeetingDetail)?.id ||
        (realtime && !meetingActive)
      )
        return;
      const data = new FormData(form);
      const glossary = data.get('glossary');
      const instructions = data.get('instructions').trim();
      localStorage.setItem('polish.glossary.' + key, glossary);
      localStorage.setItem('polish.instructions.' + key, instructions);
      const payload = {
        meeting_id: meeting.id,
        workspace_id: meeting.workspace_id || '',
        glossary,
        instructions,
        provider: config.provider,
        model: config.model,
        format: config.format,
        key_reference: config.keyReference,
        ...(config.endpoint ? { endpoint: config.endpoint } : {}),
        consent: true,
      };
      if (!realtime) return void generate(payload);
      if (live) {
        live.queue.clear();
        live.payload = payload;
      } else live = { payload, queue: new Set() };
      renderToggle();
    };
    form.onclick = (event) => {
      const trigger = form.querySelector('[data-flow-select-toggle]');
      const list = form.querySelector('.ui-select-list');
      const choice = event.target.closest('[data-flow-select-choice]');
      if (choice) return chooseDesktopOption(choice);
      list.hidden = !event.target.closest('[data-flow-select-toggle]') || !list.hidden;
      trigger.setAttribute('aria-expanded', String(!list.hidden));
      fitFlowSelectOptions(list, trigger);
    };
    // 浮窗跟随入口和窗口尺寸变化。实时字幕自动滚动不应打断提示词输入。
    const reposition = () => {
      if (!panel.matches(':popover-open')) return resize.disconnect();
      if (!anchor.getClientRects().length) return panel.hidePopover();
      const rect = anchor.getBoundingClientRect();
      const below = innerHeight - rect.bottom;
      panel.style.maxHeight = Math.max(rect.top, below) - 12 + 'px';
      positionFloating(
        panel,
        anchor,
        below >= rect.top ? ['bottom-end', 'bottom-start'] : ['top-end', 'top-start'],
      );
      fitFlowSelectOptions(
        form.querySelector('.ui-select-list'),
        form.querySelector('[data-flow-select-toggle]'),
      );
    };
    const resize = new ResizeObserver(reposition);
    panel.onbeforetoggle = (event) => {
      if (event.newState !== 'closed') return;
      resize.disconnect();
      anchor.popoverTargetElement = null;
      anchor.setAttribute('aria-expanded', 'false');
      anchor.removeAttribute('aria-controls');
    };
    panel.ontoggle = (event) => {
      if (event.newState === 'closed') panel.remove();
    };
    const show = () => {
      if (!anchor.getClientRects().length || panel.matches(':popover-open')) return;
      refreshModel();
      document.body.append(panel);
      anchor.popoverTargetElement = panel;
      panel.showPopover({ source: anchor });
      anchor.setAttribute('aria-expanded', 'true');
      anchor.setAttribute('aria-controls', id);
      reposition();
      for (const node of [anchor, panel, document.documentElement]) resize.observe(node);
    };
    service.addEventListener('brevia:resume-polish', show);
    show();
  }
  renderToggle();
  toggle.onclick = (event) => {
    event.preventDefault();
    open(true);
  };
  window.addEventListener('brevia:language-changed', renderToggle);
  document.addEventListener('click', async (event) => {
    if (event.target.closest('[data-polish-start]')) {
      event.preventDefault();
      open(false);
    }
    if (event.target.closest('[data-polish-cancel]')) {
      const mid = currentMeetingDetail.id;
      const job = jobs.get(mid);
      if (!job) return;
      job.cancelled = true;
      refreshHeader(mid);
      try {
        await cancel(mid);
      } catch {
        job.cancelled = false;
        refreshHeader(mid);
      }
    }
  });
  return { action, progress, enqueue, stopLive, liveText };
})();
