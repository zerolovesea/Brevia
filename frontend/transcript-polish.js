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

function updateLiveTranscriptText(row, text, source, { highlight } = {}) {
  const copy = row.querySelector('.segment-copy > p:not(.translation)');
  if (!copy) return;
  const polished = source !== text ? renderPolishedTranscript(source, text) : null;
  copy.innerHTML = polished?.html ?? renderCorrectedTranscript(text, highlight);
  row.querySelector('.polish-original')?.remove();
  if (polished?.original)
    row.querySelector('.segment-meta')?.insertAdjacentHTML('beforeend', polished.original);
}

// 只测量视口内发生改动的段落。按正文的 UTF-16 偏移记录字形位置，不拆分真实文本节点。
function polishLayout(copy) {
  const box = copy.getBoundingClientRect();
  const line = parseFloat(getComputedStyle(copy).lineHeight);
  if (!box.width || !line || copy.textContent.length > 1200) return null;
  const points = [];
  const walker = document.createTreeWalker(copy, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    for (let i = 0; i < node.length; i++) {
      range.setStart(node, i);
      range.setEnd(node, i + 1);
      const rect = range.getBoundingClientRect();
      const y = Math.floor((rect.top + rect.height / 2 - box.top) / line) * line;
      points.push({ x: rect.left - box.left, y });
    }
  }
  return { width: box.width, line, points };
}

function capturePolishRows(root, results) {
  if (!root || document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const bounds = root.getBoundingClientRect();
  if (!bounds.height) return;
  const visible = new Map();
  for (const row of root.querySelectorAll('.segment[data-segment-id]')) {
    const rect = row.getBoundingClientRect();
    if (rect.top >= Math.min(innerHeight, bounds.bottom)) break;
    if (!rect.height || rect.bottom <= Math.max(0, bounds.top)) continue;
    const id = row.dataset.segmentId;
    const copy = row.querySelector('.segment-copy > p:not(.translation)');
    if (!copy) continue;
    const text = copy.textContent;
    const changed = results.has(id) && results.get(id) !== text;
    visible.set(id, {
      row,
      copy,
      top: rect.top,
      text,
      layout: changed ? polishLayout(copy) : null,
    });
  }
  return visible;
}

const polishSlide = {
  delay: 205,
  duration: 620,
  easing: 'cubic-bezier(.35,0,.18,1)',
  fill: 'backwards',
};

// 一段相同的文字可能在不同位置折行。任一侧换行时切开，避免行尾的字横穿整段。
function polishFragments(before, after) {
  const parts = [];
  let i = 0;
  let j = 0;
  function split(text, from, to, changed) {
    let start = 0;
    for (let k = 1; k <= text.length; k++) {
      if (
        k < text.length &&
        (!from || from[i + k].y === from[i + start].y) &&
        (!to || to[j + k].y === to[j + start].y)
      )
        continue;
      const value = text.slice(start, k);
      if (value.trim())
        parts.push({ value, from: from?.[i + start], to: to?.[j + start], changed });
      start = k;
    }
  }
  for (const run of polishChanges(before.text, after.text)) {
    if (run.before === run.after)
      split(run.after, before.layout.points, after.layout.points, false);
    else {
      split(run.before, before.layout.points, null, true);
      split(run.after, null, after.layout.points, true);
    }
    i += run.before.length;
    j += run.after.length;
  }
  return parts;
}

// 正文始终是可搜索、可复制的最终稿。临时图层只用伪元素绘制过渡，不参与排版。
function animatePolishText(before, after) {
  const { copy, layout } = after;
  const parts = polishFragments(before, after);
  if (parts.length > 90) return false;
  const layer = document.createElement('span');
  layer.className = 'polish-motion';
  layer.setAttribute('aria-hidden', 'true');
  const animations = [];
  function draw(value, at, changed) {
    const piece = document.createElement('span');
    piece.dataset.ink = value;
    piece.style.left = at.x + 'px';
    piece.style.top = at.y + 'px';
    if (changed) piece.className = 'polish-ink';
    layer.append(piece);
    return piece;
  }
  function ink(value, at, entering, changed) {
    const piece = draw(value, at, entering && changed);
    const clear = { opacity: 1, filter: 'blur(0px)', maskPosition: '0% 0%' };
    const washed = { opacity: 0, filter: 'blur(2.1px)', maskPosition: '100% 0%' };
    if (changed) piece.classList.add('polish-wash');
    const frames = changed ? [washed, clear] : [{ opacity: 0 }, { opacity: 1 }];
    // 换行的字等行首腾出位置再显现，避免与仍在移动的文字重叠。
    const timing = changed
      ? { duration: entering ? 610 : 400, delay: entering ? 310 : 45 }
      : { duration: entering ? 320 : 245, delay: entering ? 540 : 45 };
    animations.push(
      piece.animate(entering ? frames : frames.reverse(), {
        ...timing,
        easing: entering ? 'cubic-bezier(.24,0,.28,1)' : 'cubic-bezier(.44,0,.68,1)',
        fill: 'both',
      }),
    );
  }
  for (const { value, from, to, changed } of parts) {
    if (
      from &&
      to &&
      Math.abs(from.x - to.x) < layout.width * 0.5 &&
      Math.abs(from.y - to.y) <= layout.line
    ) {
      const piece = draw(value, to, false);
      if (Math.abs(from.x - to.x) > 0.5 || from.y !== to.y) {
        animations.push(
          piece.animate(
            [
              { transform: `translate(${from.x - to.x}px, ${from.y - to.y}px)` },
              { transform: 'translate(0,0)' },
            ],
            polishSlide,
          ),
        );
      }
    } else {
      if (from) ink(value, from, false, changed);
      if (to) ink(value, to, true, changed);
    }
  }
  copy.append(layer);
  const resize = new ResizeObserver(([entry]) => {
    if (Math.abs(entry.contentRect.width - layout.width) > 1) layer.remove();
  });
  resize.observe(copy);
  Promise.allSettled(animations.map((a) => a.finished)).then(() => {
    resize.disconnect();
    layer.remove();
  });
  return true;
}

function animatePolishChanges(root, previous) {
  if (!previous?.size) return;
  const current = capturePolishRows(
    root,
    new Map(Array.from(previous, ([id, row]) => [id, row.text])),
  );
  if (!current) return;
  for (const [id, after] of current) {
    const before = previous.get(id);
    if (!before) continue;
    const dy = before.top - after.top;
    if (dy && Math.abs(dy) < 96)
      after.row.animate(
        [{ transform: `translateY(${dy}px)` }, { transform: 'translateY(0)' }],
        polishSlide,
      );
    if (before.text === after.text) continue;
    const moved =
      before.layout &&
      after.layout &&
      Math.abs(before.layout.width - after.layout.width) < 1 &&
      animatePolishText(before, after);
    for (const mark of after.row.querySelectorAll(moved ? '.polish-original' : '.polish-change'))
      mark.animate([{ opacity: 0 }, { opacity: 1 }], {
        delay: 250,
        duration: 520,
        easing: 'ease-out',
        fill: 'backwards',
      });
  }
}

// 只翻译已知错误码。服务错误详情可能包含逐字稿或凭据，不能直接放进提示。
function polishErrorMessage(error) {
  const code = error?.code;
  if (code === 'error.transcript_conflict') return t('部分内容已变化，请更新预览');
  if (error?.message === 'configuration_required') return t('配置润色模型');
  if (['error.summary.authentication', 'error.llm_https', 'error.timeout'].includes(code))
    return t(code);
  if (typeof code === 'string' && code.startsWith('error.polish.') && t(code) !== code) {
    const status = String(error.detail || '').match(/^error\.polish\.\w+ (HTTP [45]\d{2}) /)?.[1];
    return status ? `${t(code)} (${status})` : t(code);
  }
  return t('润色失败，已保留原稿');
}

// 自动开启只影响新会议。校对和翻译继续使用识别原文。
const transcriptPolish = (() => {
  const toggle = document.querySelector('[data-live-polish]');
  const jobs = new Map();
  let live;
  let sessionRevision = 0;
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
      : `<button type="button" class="detail-icon-action" data-polish-start aria-haspopup="dialog" aria-expanded="false" data-tooltip aria-label="${t('AI 润色')}">${interfaceIcon('ai')}</button>`;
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
            show &&
            activeView === 'detail' &&
            capturePolishRows(
              finalTranscript.querySelector('.transcript-body'),
              new Map(meeting.polish?.map((row) => [row.id, row.text])),
            );
          if (show) detail.transcriptVersion = 'polished';
          applyBackendDetail(meeting);
          animatePolishChanges(finalTranscript.querySelector('.transcript-body'), previous);
        }
      }
      if (result.skipped) showToast(t('polish.skipped').replace('{count}', result.skipped));
      else if (
        activeView !== 'detail' ||
        currentMeetingDetail?.id !== mid ||
        detailActiveTab !== 'transcript'
      )
        showToast(t('整理稿已保存'), undefined, 'success');
    } catch (error) {
      if (!job.cancelled) showToast(polishErrorMessage(error), undefined, 'error');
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
    updateLiveTranscriptText(row, text, source);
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
    sessionRevision += 1;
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
    const payload = session.payload;
    for (const id of ids) session.queue.delete(id);
    try {
      const result = await window.brevia.polish.generate({
        ...payload,
        live_ids: ids,
        live_context_ids: session.history,
      });
      if (session !== live || payload !== session.payload) return;
      if (result.configuration_required) throw new Error('configuration_required');
      if (result.skipped) {
        if (!session.warned) showToast(t('polish.liveFiltered'));
        session.warned = true;
        session.history = [];
      } else {
        // 只沿用本次开启后已成功提交的段落。服务端再次核对时间和原稿。
        session.history = [
          ...new Set([...session.history, ...result.rows.map((row) => row.id)]),
        ].slice(-8);
      }
      const scroll = document.querySelector('#transcript-scroll');
      const previous = capturePolishRows(
        scroll,
        new Map(result.rows.map((row) => [row.id, row.text])),
      );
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
        scroll.scrollTop = scroll.scrollHeight;
      }
      animatePolishChanges(scroll, previous);
    } catch (error) {
      if (session === live && payload === session.payload) {
        session.busy = false;
        stopLive();
        showToast(polishErrorMessage(error), undefined, 'error');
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
  const autoKey = 'polish.live.auto';
  function autoEnabled() {
    try {
      return localStorage.getItem(autoKey) === 'true';
    } catch {
      return false;
    }
  }
  function setAutoEnabled(enabled) {
    if (autoEnabled() !== enabled) localStorage.setItem(autoKey, String(enabled));
  }
  function preferences(key) {
    return {
      glossary: localStorage.getItem('polish.glossary.' + key) || 'both',
      instructions: localStorage.getItem('polish.instructions.' + key) || '',
    };
  }
  function modelReady(config) {
    return config && (config.provider !== 'built-in' || modelPaths.has(config.model));
  }
  function polishPayload(meeting, config, { glossary, instructions }) {
    return {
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
  }
  async function startIfEnabled(meeting) {
    if (!meeting.id || !autoEnabled()) return;
    const revision = sessionRevision;
    if (
      !(await polishConfigReady) ||
      revision !== sessionRevision ||
      live ||
      !meetingActive ||
      breviaClient?.state.meeting?.id !== meeting.id ||
      !autoEnabled()
    )
      return;
    const config = requestConfig(polishConfig || summaryConfig);
    if (!modelReady(config)) return;
    const prefs = preferences('live.' + (meeting.workspace_id || 'public'));
    live = { payload: polishPayload(meeting, config, prefs), queue: new Set(), history: [] };
    renderToggle();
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
    form.className = 'polish-form';
    form.dataset.generationForm = '';
    panel.append(form);
    panel.id = id;
    panel.className = 'polish-panel ui-form-popover';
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
    const prefs = live && realtime ? live.payload : preferences(key);
    const active = realtime && live;
    form.innerHTML = `
      ${popoverHeading(realtime ? '实时润色' : '全文润色', realtime ? null : '按上下文分段校对最新逐字稿，理顺语句，保留原意和时间戳。')}
      ${
        realtime
          ? `<label class="polish-auto">${e((aiOnboardingCopy[locale] || aiOnboardingCopy.en).polish.auto)}
        <span class="preference-toggle"><input role="switch" type="checkbox" name="autoPolish"${autoEnabled() ? ' checked' : ''}><span></span></span>
      </label>`
          : ''
      }
      ${
        meeting.has_meeting_context
          ? `<label class="polish-auto">${e(t('将会前背景发送给润色模型'))}
          <span class="preference-toggle"><input role="switch" type="checkbox" name="useMeetingContext"${active && live.payload.use_meeting_context ? ' checked' : ''}><span></span></span>
        </label>`
          : ''
      }
      <label class="ui-popover-field"><span>${t('术语库')}</span>${desktopSelect('glossary', prefs.glossary, options)}</label>
      ${popoverPrompt(prefs.instructions)}
      <div class="polish-model"></div>
      <div class="ui-popover-actions">
        ${active ? `<button type="button" data-stop-polish class="secondary">${t('关闭润色')}</button>` : `<button type="button" data-dismiss class="secondary">${t('取消')}</button>`}
        <button class="modal-action" type="submit"></button>
      </div>`;
    if (realtime) {
      const auto = form.elements.autoPolish;
      auto.onchange = () => {
        try {
          setAutoEnabled(auto.checked);
        } catch (error) {
          auto.checked = autoEnabled();
          showToast(error.message, undefined, 'error');
        }
      };
    }
    const picker = mountGenerationModelPicker(form.querySelector('.polish-model'), {
      active: active && {
        provider: live.payload.provider,
        endpoint: live.payload.endpoint || '',
        model: live.payload.model,
        format: live.payload.format,
        keyReference: live.payload.key_reference,
      },
      onChange: refreshModel,
    });
    function refreshModel() {
      form.querySelector('.polish-model .save-state')?.remove();
      const submit = form.querySelector('[type=submit]');
      submit.disabled = !picker.valid;
      submit.textContent = t(
        !modelReady(picker.value)
          ? '配置润色模型'
          : active
            ? '保存'
            : realtime
              ? '开启润色'
              : meeting.polish?.length
                ? '重新生成整理稿'
                : '生成整理稿',
      );
    }
    picker.settings.addEventListener('brevia:model-saved', () => {
      picker.settings.insertAdjacentHTML('afterend', renderSaveState('saved'));
    });
    form.querySelectorAll('[data-dismiss]').forEach((button) => (button.onclick = close));
    if (active)
      form.querySelector('[data-stop-polish]').onclick = () => {
        close();
        stopLive();
      };
    form.onkeydown = (event) => {
      if (
        event.key === 'Escape' &&
        !form.querySelector('.ui-select-list:not([hidden])') &&
        !event.isComposing
      ) {
        event.preventDefault();
        event.stopPropagation();
        close();
      }
    };
    form.onsubmit = (event) => {
      event.preventDefault();
      if (!picker.valid) return;
      const config = picker.value;
      if (!modelReady(config)) return picker.configure();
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
      const payload = polishPayload(meeting, config, { glossary, instructions });
      if (data.has('useMeetingContext')) payload.use_meeting_context = true;
      if (!realtime) return void generate(payload);
      if (live) {
        live.queue.clear();
        live.history = [];
        live.warned = false;
        live.payload = payload;
      } else live = { payload, queue: new Set(), history: [] };
      renderToggle();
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
      const list = form.querySelector('.ui-select-list:not([hidden])');
      if (list)
        fitFlowSelectOptions(list, list.parentElement.querySelector('[data-flow-select-toggle]'));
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
    picker.settings.addEventListener('brevia:resume-model-picker', show);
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
  return {
    action,
    progress,
    enqueue,
    stopLive,
    liveText,
    autoEnabled,
    setAutoEnabled,
    startIfEnabled,
  };
})();
