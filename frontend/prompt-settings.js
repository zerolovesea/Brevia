const promptSettings = (() => {
  const labels = { summary: '会议纪要', ai_note: 'AI 笔记', translation: '翻译' };
  const libraryData = window.BreviaPromptLibrary;
  let kind = 'summary';
  let templates, loading;
  let saving = false;
  let optimizing, preview;
  let error = '';
  const esc = (key) => escapeHtml(t(key));
  const customId = (name) => 'custom:' + name;
  const prefKey = (task) => 'brevia-template-' + task;
  const rows = (task) => [
    ...Object.entries(libraryData.templates[task]).map(([id, { label }]) => {
      const override = templates?.find((item) => item.kind === task && item.builtin === id);
      const defaultText = libraryData.text(task, id, locale);
      return {
        id,
        kind: task,
        name: t(label),
        text: override?.text ?? defaultText,
        defaultText,
        modified: !!override,
      };
    }),
    ...(templates || []).flatMap((item) =>
      item.kind === task && !item.builtin ? [{ ...item, id: customId(item.name) }] : [],
    ),
  ];
  function defaultId(task) {
    const id = localStorage.getItem(prefKey(task));
    return rows(task).some((row) => row.id === id) ? id : 'general';
  }
  const summaryRow = (id) => rows('summary').find((row) => row.id === id);
  function summaryChoice(id) {
    const row = summaryRow(id);
    if (!row) throw new Error(t('error.prompt_templates'));
    return summarySelection(row);
  }
  function summarySelection(row) {
    return {
      summary_template: row.defaultText ? row.id : 'general',
      summary_snapshot: { name: row.name, text: row.text },
    };
  }
  async function loadTemplates() {
    if (templates || !window.brevia?.prompts) return;
    loading ??= window.brevia.prompts
      .templates()
      .then((value) => {
        templates = value;
      })
      .catch(() => {
        templates = null;
      })
      .finally(() => {
        loading = undefined;
      });
    await loading;
  }
  function resetActions() {
    preview = optimizing = undefined;
    error = '';
  }
  let filter = 'summary',
    query = '',
    editor;
  const action = (id, label, style = 'secondary') =>
    `<button type="button" class="${style}" data-prompt-action="${id}">${id === 'new' ? interfaceIcon('plus') : id === 'optimize' ? interfaceIcon('ai') : ''}<span>${esc(label)}</span></button>`;
  function copyButton(saveAs = false) {
    const label = esc(saveAs ? '另存为新模板' : '复制模板');
    return `<button type="button" class="prompt-copy" data-prompt-action="${saveAs ? 'saveAs' : 'copy'}" aria-label="${label}" title="${label}">${interfaceIcon('copy')}<span>${label}</span></button>`;
  }
  // 只复制可编辑的内容。副本没有原模板标识，保存时也不会继承默认选择。
  function copyDraft(task, { name, text }) {
    const names = new Set(rows(task).map((row) => row.name));
    const stem = Array.from(name?.trim() || t(labels[task]));
    const pattern = t('{name} 副本');
    for (let index = 1; ; index++) {
      const suffix = index === 1 ? '' : ' ' + index;
      const limit = 64 - pattern.replace('{name}', '').length - suffix.length;
      while (stem.join('').length > limit) stem.pop();
      const candidate = pattern.replace('{name}', () => stem.join('').trimEnd()) + suffix;
      if (!names.has(candidate)) return { copy: true, name: candidate, text };
    }
  }
  const tasks = Object.keys(labels);
  const icons = { summary: 'document', ai_note: 'notebook', translation: 'translate' };
  let selection;
  function taskButtons(mode, current) {
    const choices = mode === 'filter' ? ['', ...tasks] : tasks;
    return `<div class="prompt-tabs bv-tabs bv-tabs-box" role="group" aria-label="${esc('AI 功能')}">
      ${choices.map((task) => `<button type="button" class="bv-tab ${current === task ? 'bv-tab-active' : ''}" data-prompt-${mode}="${task}" aria-pressed="${current === task}">${task ? interfaceIcon(icons[task]) : ''}${esc(labels[task] || '全部功能')}</button>`).join('')}
      </div>`;
  }
  function tag(row) {
    const type = row.id === 'saved' ? 'saved' : row.defaultText ? 'builtin' : 'custom';
    const label = { saved: '本场已保存', custom: '自定义', builtin: '内置' }[type];
    return `<small class="template-tag" data-origin="${type}">${esc(label)}</small>`;
  }
  function results() {
    const search = query.trim().toLocaleLowerCase();
    const matches = tasks.flatMap((task) =>
      filter && filter !== task
        ? []
        : rows(task)
            .map((row, i) => ({ ...row, task, i }))
            .filter((row) =>
              [row.name, row.text, t(labels[task])].some((value) =>
                value.toLocaleLowerCase().includes(search),
              ),
            ),
    );
    if (!matches.length)
      return `<p class="prompt-empty" role="status">${interfaceIcon('search')}${esc('未找到匹配的模板')}</p>`;
    return `<div class="prompt-index">${tasks
      .map((task) => {
        const group = matches.filter((row) => row.task === task);
        if (!group.length) return '';
        const preferred = defaultId(task);
        return `<section data-category="${task}">${filter ? '' : `<header><h4>${interfaceIcon(icons[task])}${esc(labels[task])}</h4></header>`}
        ${group
          .map((row) => {
            const open = selection?.task === task && selection.id === row.id;
            const isDefault = row.id === preferred;
            return `<article class="prompt-row">
            <button type="button" data-template-op="view" data-task="${task}" data-template-row="${row.i}" aria-expanded="${open}" title="${escapeHtml(row.name)}">
              <b>${escapeHtml(row.name)}</b>${tag(row)}
              <span>${open ? '' : escapeHtml(row.text)}</span>${isDefault ? `<small class="template-default">${interfaceIcon('check')}${esc('默认')}</small>` : ''}
              ${interfaceIcon('chevron-down')}
            </button>
            ${open ? details(row, isDefault) : ''}
          </article>`;
          })
          .join('')}
      </section>`;
      })
      .join('')}</div>`;
  }
  function details(row, isDefault) {
    const button = (op, label, icon) =>
      `<button type="button" class="secondary" data-template-op="${op}">${interfaceIcon(icon)}${esc(label)}</button>`;
    return `<div class="prompt-sheet"><p class="prompt-text">${escapeHtml(row.text)}</p>
      <div class="prompt-actions">
        ${templates ? button('edit', '编辑', 'edit') + button('copy', '复制模板', 'copy') : ''}
        ${isDefault ? '' : button('default', '设为默认', 'check')}
        ${!row.defaultText ? `<button type="button" data-hold="${esc('此操作不可恢复。')}" data-hold-key="${escapeHtml(row.id)}" data-template-op="delete">${interfaceIcon('trash')}${esc('长按删除')}</button>` : ''}
      </div></div>`;
  }
  function library() {
    return `<section class="prompt-library">
      <div class="prompt-tools">
        <label>${interfaceIcon('search')}<input type="text" name="prompt-search" aria-label="${esc('搜索模板名称或内容')}" placeholder="${esc('搜索模板名称或内容')}" value="${escapeHtml(query)}" />
          <button type="button" data-prompt-action="clear" aria-label="${esc('清空搜索')}" ${query ? '' : 'hidden'}>${interfaceIcon('close')}</button></label>
        ${templates ? action('new', '新建模板', 'modal-action') : ''}
      </div>
      ${!templates ? `<p class="settings-inline-error">${esc('error.prompt_templates')}</p>` : ''}
      <div class="prompt-filters">${taskButtons('filter', filter)}</div>
      <div data-prompt-results>${results()}</div>
    </section>`;
  }
  function showResults(animate = false) {
    const root = settingsModal.querySelector('[data-prompt-results]');
    root.innerHTML = results();
    if (!animate) return;
    const expanded = root.querySelector('[aria-expanded=true]');
    if (!expanded) return;
    expanded.focus({ preventScroll: true });
    expanded.closest('article').scrollIntoView({ block: 'nearest' });
    BreviaMotion.enter(root.querySelector('.prompt-sheet'), 'disclosure');
  }
  function updateControls() {
    const root = settingsModal.querySelector('.prompt-settings');
    if (!root || !editor) return;
    root.querySelector('[data-prompt-action=save]').disabled =
      saving || !editor.name.trim() || !editor.text.trim();
    root.querySelector('[data-prompt-action=optimize]').disabled =
      saving || !!optimizing || !editor.text.trim();
    const saveAs = root.querySelector('[data-prompt-action=saveAs]');
    if (saveAs) saveAs.disabled = saving || !editor.text.trim();
    root.querySelector('output').textContent = editor.text.length + ' / 4000';
  }
  function editorMarkup() {
    const suggestion = preview
      ? `<section class="prompt-preview" aria-live="polite">
      ${
        preview.service
          ? `<p>${escapeHtml(t('只将当前提示词发送给 {model}，不发送会议内容。').replace('{model}', () => preview.service.model + ' (' + new URL(preview.service.endpoint).host + ')'))}</p>`
          : `<b>${esc('AI 优化')}</b><p>${escapeHtml(preview.text)}</p>`
      }
      <div class="prompt-actions">${action('dismiss', '取消')}${preview.service ? action('confirm', 'AI 优化') : action('apply', '采纳')}</div>
    </section>`
      : '';
    const title = esc(editor.copy ? '另存为新模板' : editor.original ? '编辑模板' : '新建模板');
    return `<section class="prompt-editor">
      <header><button type="button" data-prompt-action="cancel" class="icon-button" aria-label="${esc('返回')}">${interfaceIcon('back')}</button><h3>${title}</h3>
        ${editor.original ? copyButton(true) : ''}
      </header>
      ${
        editor.original?.defaultText
          ? `<div class="prompt-actions"><b>${esc(labels[kind])} · ${escapeHtml(editor.name)}</b>${action('restore', '恢复默认')}</div>`
          : `${taskButtons('task', kind)}
      <input name="template-name" maxlength="64" aria-label="${esc('模板名称')}" placeholder="${esc('模板名称')}" value="${escapeHtml(editor.name)}" />`
      }
      <div class="prompt-compose">
      <textarea name="prompt-draft" aria-label="${esc('内容')}" maxlength="4000" placeholder="${esc('输入希望 AI 遵循的要求…')}"></textarea>
      <div class="prompt-actions">
        ${action('optimize', optimizing ? '正在优化…' : 'AI 优化')}
        <output></output>
      </div></div>
      ${suggestion}
      <footer class="prompt-actions">
        <label class="prompt-check"><input type="checkbox" name="template-default" ${editor.asDefault ? 'checked' : ''} />${esc('设为默认')} · ${esc(labels[kind])}</label>
        <div class="prompt-actions">${action('cancel', '取消')}${action('save', saving ? '正在保存…' : '保存模板', 'modal-action')}</div>
      </footer>
    </section>`;
  }
  function render() {
    replaceModalBody(
      'prompts',
      `<fieldset class="prompt-settings" ${saving ? 'disabled' : ''}>
      ${editor ? editorMarkup() : library()}
      <p role="alert" class="settings-inline-error" ${error ? '' : 'hidden'}>${escapeHtml(error)}</p></fieldset>`,
    );
    if (editor) {
      settingsModal.querySelector('[name=prompt-draft]').value = editor.text;
      updateControls();
    }
    if (!editor)
      settingsModal
        .querySelector('.prompt-index [aria-expanded=true]')
        ?.closest('article')
        ?.scrollIntoView({ block: 'nearest' });
    if (error)
      settingsModal
        .querySelector('.prompt-settings .settings-inline-error[role=alert]')
        .scrollIntoView({ block: 'nearest' });
  }
  function input(target) {
    if (target.name === 'prompt-search') {
      query = target.value;
      settingsModal.querySelector('[data-prompt-action=clear]').hidden = !query;
      showResults();
      return;
    }
    if (!editor) return;
    if (target.name === 'template-name') editor.name = target.value;
    if (target.name === 'template-default') editor.asDefault = target.checked;
    if (target.name === 'prompt-draft') {
      editor.text = target.value;
      resetActions();
      settingsModal.querySelector('.prompt-preview')?.remove();
      settingsModal.querySelector('[data-prompt-action=optimize] span').textContent = t('AI 优化');
    }
    settingsModal.querySelector('.prompt-settings .settings-inline-error[role=alert]').hidden =
      true;
    updateControls();
  }
  async function optimize(service) {
    const request = {
      kind,
      text: editor.text,
      provider: service.provider,
      model: service.model,
      endpoint: service.endpoint || undefined,
      consent: true,
    };
    optimizing = request;
    render();
    try {
      const result = await window.brevia.prompts.optimize(request);
      if (optimizing !== request) return;
      if (result.configuration_required) error = t('纪要模型需要配置');
      else preview = { text: result.text };
    } catch (cause) {
      if (optimizing === request)
        error = cause.code === 'error.tasks.running' ? t(cause.code) : t('提示词优化失败');
    } finally {
      if (optimizing === request) {
        optimizing = undefined;
        if (activeModal === 'prompts') {
          render();
          settingsModal.querySelector('.prompt-preview')?.scrollIntoView({ block: 'nearest' });
        }
      }
    }
  }

  async function writeTemplates(next) {
    const result = await window.brevia.prompts.saveTemplates({ expected: templates, rows: next });
    templates = result.conflict ? result.current : result;
    return !result.conflict;
  }
  async function commitBuiltin(original, item, asDefault) {
    const index = templates.findIndex(
      (row) => row.kind === item.kind && row.builtin === original.id,
    );
    if (templates[index]?.text !== (original.modified ? original.text : undefined)) return false;
    const next = templates.slice();
    if (item.text === original.defaultText) {
      if (index >= 0) next.splice(index, 1);
    } else {
      next[index < 0 ? next.length : index] = {
        kind: item.kind,
        builtin: original.id,
        text: item.text,
      };
    }
    if (!(await writeTemplates(next))) return false;
    if (asDefault) localStorage.setItem(prefKey(item.kind), original.id);
    else if (asDefault === false && defaultId(item.kind) === original.id)
      localStorage.removeItem(prefKey(item.kind));
    return true;
  }
  // 两个编辑入口均按打开时的原文核对，数组下标会随删除和排序变化。
  async function commitTemplate(original, item, asDefault) {
    if (original?.defaultText) return commitBuiltin(original, item, asDefault);
    const index = original
      ? templates.findIndex(
          (row) =>
            row.kind === original.kind && row.name === original.name && row.text === original.text,
        )
      : -1;
    if (original && index < 0) return false;
    const next = templates.slice();
    if (!item) next.splice(index, 1);
    else {
      if (next.some((row, i) => i !== index && row.kind === item.kind && row.name === item.name))
        throw new Error(t('模板名称已存在'));
      if (index < 0 && next.filter((row) => !row.builtin).length >= 100)
        throw new Error(t('最多可保存 100 个模板'));
      next[index < 0 ? next.length : index] = item;
    }
    const wasDefault = original && defaultId(original.kind) === customId(original.name);
    if (!(await writeTemplates(next))) return false;
    if (original && original.kind === item?.kind)
      meetingTabs.remapTemplate(fieldName(item.kind), customId(original.name), customId(item.name));
    if (wasDefault) localStorage.removeItem(prefKey(original.kind));
    if (item && (asDefault ?? wasDefault))
      localStorage.setItem(prefKey(item.kind), customId(item.name));
    return true;
  }
  async function save(remove) {
    saving = true;
    render();
    try {
      const item = remove ? null : { kind, name: editor.name.trim(), text: editor.text };
      if (item && (!item.name || !item.text.trim())) return;
      if (!(await commitTemplate(remove || editor.original, item, editor?.asDefault))) {
        selection = undefined;
        if (editor) {
          if (editor.original) editor = { name: editor.name, text: editor.text, asDefault: false };
          error = t('模板已变化，草稿已保留。请另存为新模板。');
        } else error = t('内容已变化，请重新打开后再编辑。');
        return;
      }
      refreshPrepare();
      selection = item
        ? {
            task: kind,
            id: editor.original?.defaultText ? editor.original.id : customId(item.name),
          }
        : undefined;
      if (item) {
        query = '';
        if (filter) filter = kind;
      }
      editor = undefined;
      resetActions();
      if (remove) showToast(t('已删除'), undefined, 'deleted');
      else showToast(t('已保存'), undefined, 'success');
    } catch (cause) {
      error = userFacingError(cause.detail || cause.message);
    } finally {
      saving = false;
      if (activeModal === 'prompts') render();
    }
  }
  async function click(button) {
    if (saving) return;
    const { promptAction: action, templateOp: op } = button.dataset;
    error = '';
    if (action === 'save') return save();
    const previous = preview;
    resetActions();
    if (action === 'restore') editor.text = editor.original.defaultText;
    if (action === 'clear') {
      query = '';
      render();
      settingsModal.querySelector('[name=prompt-search]').focus();
      return;
    }
    if (button.dataset.promptFilter != null) {
      filter = button.dataset.promptFilter;
      selection = undefined;
      render();
      settingsModal.querySelector('[data-prompt-filter][aria-pressed=true]').focus();
      BreviaMotion.enter(settingsModal.querySelector('[data-prompt-results]'), 'tab');
      return;
    }
    if (button.dataset.promptTask) {
      kind = button.dataset.promptTask;
      editor.asDefault = editor.originalKind === kind && editor.wasDefault;
      render();
      settingsModal.querySelector('[data-prompt-task][aria-pressed=true]').focus();
      return;
    }
    if (op) {
      if (op === 'view') {
        const { task, templateRow } = button.dataset;
        if (button.getAttribute('aria-expanded') === 'true') {
          selection = undefined;
          showResults();
          settingsModal
            .querySelector(`[data-task="${task}"][data-template-row="${templateRow}"]`)
            ?.focus({ preventScroll: true });
          return;
        }
        selection = { task, id: rows(task)[Number(templateRow)].id };
        showResults(true);
        return;
      }
      kind = selection.task;
      const row = rows(kind).find((item) => item.id === selection.id);
      if (op === 'default') {
        localStorage.setItem(prefKey(kind), row.id);
        refreshPrepare();
        showResults(true);
        return;
      }
      if (op === 'delete' && !row.defaultText) return save(row);
      if (op === 'copy') editor = copyDraft(kind, row);
      if (op === 'edit') {
        const wasDefault = defaultId(kind) === row.id;
        editor = {
          original: row,
          name: row.name,
          text: row.text,
          originalKind: kind,
          wasDefault,
          asDefault: wasDefault,
        };
      }
    }
    if (action === 'new') {
      kind = filter || selection?.task || 'summary';
      editor = { name: '', text: '' };
    }
    if (action === 'saveAs') {
      editor = { ...copyDraft(kind, editor), back: editor, originalKind: kind };
    }
    if (action === 'cancel') {
      if (editor.back) kind = editor.originalKind;
      editor = editor.back;
    }
    if (action === 'apply') editor.text = previous.text;
    if (action === 'confirm') return optimize(previous.service);
    if (action === 'optimize') {
      const service = requestConfig(summaryConfig);
      if (!service || (service.provider === 'built-in' && !modelPaths.has(service.model)))
        error = t('纪要模型需要配置');
      else if (service.provider === 'built-in') return optimize(service);
      else preview = { service };
    }
    render();
    if (op === 'edit' || op === 'copy' || ['new', 'saveAs', 'cancel'].includes(action))
      BreviaMotion.enter(
        settingsModal.querySelector('.prompt-settings > section'),
        action === 'cancel' ? 'back' : 'forward',
      );
    if (preview) settingsModal.querySelector('.prompt-preview button:last-child').focus();
    else if (editor) {
      const field = settingsModal.querySelector(
        editor.original?.defaultText || action === 'apply'
          ? '[name=prompt-draft]'
          : '[name=template-name]',
      );
      field.focus();
      if (op === 'copy' || action === 'saveAs') field.select();
    } else if (action === 'cancel') {
      settingsModal.querySelector('.prompt-index [aria-expanded=true]')?.focus();
    }
  }
  function refreshPrepare() {
    const input = prepareForm.querySelector('[name=summary-template]');
    if (!input) return;
    if (activeView !== 'prepare') resetPrepared();
    renderPrepareSelects();
  }
  // 准备页与纪要页在原浮窗内共用同一份编辑与校验逻辑。
  function quickEditor(inspect, footer, task, draft) {
    inspect.toggleAttribute('data-save-copy', !!draft?.copy);
    const title = draft?.copy ? '另存为新模板' : draft ? '编辑模板' : '新建模板';
    const heading = inspect.closest('.ui-form-popover')
      ? popoverHeading(title)
      : `<header>${interfaceIcon('edit')}${esc(title)} · ${esc(labels[task])}${draft && !draft.copy ? copyButton(true) : ''}</header>`;
    inspect.innerHTML = `${heading}
        <input name="template-name" maxlength="64" aria-label="${esc('模板名称')}" placeholder="${esc('模板名称')}" />
        <textarea name="prompt-draft" maxlength="4000" aria-label="${esc('内容')}" placeholder="${esc('输入希望 AI 遵循的要求…')}"></textarea><span role="alert" hidden></span>`;
    footer.innerHTML =
      (draft?.defaultText ? action('restore', '恢复默认') : '') +
      action('back', '取消') +
      action('save', '保存模板', 'modal-action');
    const [name, text] = inspect.querySelectorAll('input,textarea');
    if (draft) {
      name.value = draft.name;
      name.readOnly = !!draft.defaultText;
      text.value = draft.text;
    }
    const submit = footer.lastElementChild;
    const saveAs = inspect.querySelector('[data-prompt-action=saveAs]');
    const update = () => {
      submit.disabled = !name.value.trim() || !text.value.trim();
      if (saveAs) saveAs.disabled = !text.value.trim();
    };
    update();
    name.oninput = text.oninput = update;
    BreviaMotion.enter(inspect, 'forward');
    (draft && !draft.copy ? text : name).focus({ preventScroll: true });
    if (draft?.copy) name.select();
  }
  async function saveQuick(panel, inspect, task, onSaved, source) {
    if (saving) return;
    const [name, text] = inspect.querySelectorAll('input,textarea');
    const item = { kind: task, name: name.value.trim(), text: text.value };
    if (!item.name || !item.text.trim()) return;
    const message = inspect.querySelector('[role=alert]');
    saving = true;
    panel.inert = true;
    try {
      const original = inspect.hasAttribute('data-save-copy') ? null : source;
      if (!(await commitTemplate(original, item))) {
        inspect.setAttribute('data-save-copy', '');
        name.readOnly = false;
        message.hidden = false;
        message.textContent = t('模板已变化，草稿已保留。请另存为新模板。');
        return;
      }
      if (!panel.isConnected) return;
      panel.inert = false;
      const id = original?.defaultText ? original.id : customId(item.name);
      onSaved(rows(task).find((row) => row.id === id));
    } catch (cause) {
      message.hidden = false;
      message.textContent = userFacingError(cause.detail || cause.message);
    } finally {
      saving = false;
      panel.inert = false;
      if (panel.isConnected && message.isConnected) name.focus({ preventScroll: true });
    }
  }
  function summaryPicker(meeting, snapshot) {
    const replace = !!meeting.summary?.data?.markdown;
    const preferred = defaultId('summary');
    const list = rows('summary').sort(
      (a, b) => Number(b.id === preferred) - Number(a.id === preferred),
    );
    const matching =
      snapshot && list.find((row) => row.name === snapshot.name && row.text === snapshot.text);
    if (snapshot && !matching) list.unshift({ ...snapshot, id: 'saved' });
    const initial = snapshot
      ? matching?.id || 'saved'
      : meeting.summary_template || meeting.summary?.data?.template || 'general';
    const panel = document.createElement('section');
    const title = replace ? '重新生成纪要' : '生成会议纪要';
    panel.className = 'summary-template-workspace ui-form-popover';
    panel.setAttribute('aria-label', t(title));
    panel.popover = 'auto';
    panel.setAttribute('role', 'dialog');
    panel.innerHTML = `<div data-generation-form>
      <div class="template-inspect"></div>
      <div class="summary-run-options"></div>
      <footer class="ui-popover-actions"></footer></div>`;
    const form = panel.querySelector('[data-generation-form]');
    const inspect = panel.querySelector('.template-inspect');
    const footer = panel.querySelector('footer');
    const controls = panel.querySelector('.summary-run-options');
    const picker = mountGenerationModelPicker(controls, { summary: true, onChange: updateAction });
    const drafts = new Map();
    let selected;
    function updateAction() {
      const use = footer.querySelector('[data-prompt-action=use]');
      if (!use) return;
      const text = inspect.querySelector('textarea').value;
      inspect.querySelector('[data-prompt-action=reset]').hidden = text === selected.text;
      use.disabled = !text.trim() || !picker.valid;
      use.querySelector('span').textContent = picker.value
        ? t(replace ? '重新生成' : '生成纪要')
        : t('配置纪要模型');
    }
    function show(row) {
      selected = row;
      controls.hidden = false;
      const button = (op, key, icon) =>
        `<button type="button" class="icon-button" data-prompt-action="${op}" aria-label="${esc(key)}" title="${esc(key)}">${interfaceIcon(icon)}</button>`;
      const choices = list.map((item) => {
        const origin = item.id === 'saved' ? '本场已保存' : item.defaultText ? '内置' : '自定义';
        const name = item.id === 'saved' ? item.name + ' · ' + t(origin) : item.name;
        return [item.id, name, item.id === 'saved' ? '' : t(origin)];
      });
      inspect.innerHTML = `${popoverHeading(title)}
        <div class="ui-popover-field"><span>${esc('整理模板')}</span>
          <div class="ui-popover-row">
            ${desktopSelect('run-template', row.id, choices)}
            ${button('reset', '还原', 'restore')}${templates ? button('copy', '复制模板', 'copy') + button('new', '新建模板', 'plus') : ''}
          </div>
        </div>
        ${popoverPrompt(drafts.get(row.id) ?? row.text, true, true)}`;
      const select = inspect.querySelector('[name=run-template]');
      select.onchange = () => show(list.find((item) => item.id === select.value));
      const prompt = inspect.querySelector('textarea');
      prompt.oninput = () => {
        drafts.set(row.id, prompt.value);
        updateAction();
      };
      footer.innerHTML = `${replace ? `<small>${esc('生成成功后会替换本场纪要。')}</small>` : ''}${action('cancel', '取消')}${action('use', replace ? '重新生成' : '生成纪要', 'modal-action')}`;
      updateAction();
      const trigger = inspect.querySelector('[data-flow-select-toggle]');
      trigger.setAttribute('aria-label', t('整理模板') + ' · ' + row.name);
      if (panel.isConnected) trigger.focus({ preventScroll: true });
    }
    show(list.find((row) => row.id === initial) || list[0]);
    form.addEventListener('click', (event) => {
      event.stopPropagation();
      const button = event.target.closest('button');
      if (!button) return;
      const op = button.dataset.promptAction;
      if (button.hasAttribute('data-dismiss')) return panel.dispatchEvent(new Event('cancel'));
      if (op === 'reset') {
        const prompt = inspect.querySelector('textarea');
        drafts.delete(selected.id);
        prompt.value = selected.text;
        updateAction();
        prompt.closest('details').open = true;
        prompt.focus();
      }
      if (op === 'new' || op === 'copy') controls.hidden = true;
      if (op === 'new') quickEditor(inspect, footer, 'summary');
      if (op === 'copy')
        quickEditor(
          inspect,
          footer,
          'summary',
          copyDraft('summary', {
            name: selected.name,
            text: inspect.querySelector('textarea').value,
          }),
        );
      if (op === 'back') show(selected);
      if (op === 'save')
        void saveQuick(panel, inspect, 'summary', (added) => {
          refreshPrepare();
          list.push(added);
          show(added);
        });
      if (op === 'cancel') panel.dispatchEvent(new Event('cancel'));
      if (op !== 'use' || currentMeetingDetail?.id !== meeting.id) return;
      const config = picker.value;
      if (!config) return picker.configure();
      const text = inspect.querySelector('textarea').value;
      const selection = summarySelection({ ...selected, text });
      if (selected.id === 'saved')
        selection.summary_template =
          meeting.summary_template || meeting.summary?.data?.template || 'general';
      panel.dispatchEvent(new Event('cancel'));
      void generateMeetingSummary(
        meeting.id,
        config,
        undefined,
        selected.id === 'saved' && text === selected.text ? {} : selection,
      );
    });
    panel.onkeydown = (event) => {
      if (!form.hidden && !form.querySelector('.ui-select-list:not([hidden])')) cancelPicker(event);
    };
    return panel;
  }
  function cancelPicker(event) {
    if (event.key !== 'Escape' || event.isComposing) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.dispatchEvent(new Event('cancel'));
  }

  function picker(task, id, { retained, inspectable } = {}) {
    const list = rows(task);
    if (retained) {
      list.unshift({ ...retained, id: 'saved' });
      id = 'saved';
    }
    const preferred = defaultId(task);
    const selected = list.find((row) => row.id === id) || list[0];
    const panel = document.createElement('section');
    panel.className = 'prompt-picker';
    panel.dataset.category = task;
    panel.setAttribute('aria-label', t(task === 'ai_note' ? '笔记模板' : '翻译模板'));
    panel.innerHTML = `
      <div class="prompt-choices">${list
        .map((row) => {
          const choice = `<button type="button" data-choice="${escapeHtml(row.id)}" aria-pressed="${row === selected}">
          <b>${escapeHtml(row.name)}${row.id === preferred ? ' · ' + esc('默认') : ''}</b>${tag(row)}${interfaceIcon('check')}
          <span>${escapeHtml(row.text)}</span></button>`;
          if (!inspectable) return choice;
          const caption = esc('预览') + ' · ' + escapeHtml(row.name);
          return `<div class="prepare-prompt-choice">${choice}<button type="button" data-inspect="${escapeHtml(row.id)}" aria-label="${caption}" title="${caption}">${interfaceIcon('eye')}</button></div>`;
        })
        .join('')}</div>
      `;
    panel.onkeydown = cancelPicker;
    return panel;
  }
  function revealPicker(panel) {
    const selected = panel.querySelector(
      '[data-generation-form] [data-flow-select-toggle], [data-choice][aria-pressed=true]',
    );
    selected.focus({ preventScroll: true });
    selected.scrollIntoView({ block: 'nearest' });
    BreviaMotion.enter(panel, 'disclosure');
  }
  async function chooseSummary(meeting) {
    const host = finalTranscript.querySelector('.summary-preview');
    if (!meeting || !host) return;
    const opened = finalTranscript.querySelector('.summary-template-workspace');
    if (opened) return opened.dispatchEvent(new Event('cancel'));
    const trigger =
      host.querySelector('[data-generate-summary]') ||
      finalTranscript.querySelector('[data-regenerate-summary],[data-generate-summary]');
    if (!trigger) return;
    let snapshot;
    if (meeting.summary_template_name) {
      try {
        snapshot = await window.brevia.prompts.summarySnapshot({ meeting_id: meeting.id });
        if (!snapshot) throw new Error(t('error.prompt_templates'));
      } catch {
        if (currentMeetingDetail?.id === meeting.id)
          showToast(t('error.prompt_templates'), undefined, 'error');
        return;
      }
      if (
        !trigger.isConnected ||
        currentMeetingDetail?.id !== meeting.id ||
        finalTranscript.querySelector('.summary-template-workspace')
      )
        return;
    }
    openPicker(finalTranscript, trigger, summaryPicker(meeting, snapshot));
  }
  function openPicker(host, trigger, panel, onClose) {
    const resize = new ResizeObserver(() => {
      if (!panel.isConnected || !trigger.isConnected || !trigger.getClientRects().length)
        return close(false);
      positionFloating(panel, trigger, ['bottom-end', 'top-end']);
    });
    const close = (restore) => {
      if (trigger.popoverTargetElement === panel) trigger.popoverTargetElement = null;
      if (panel.matches(':popover-open')) panel.hidePopover();
      panel.remove();
      resize.disconnect();
      trigger.setAttribute('aria-expanded', 'false');
      onClose?.();
      if (restore) trigger.focus({ preventScroll: true });
    };
    panel.addEventListener('cancel', () => close(true));
    panel.addEventListener('toggle', () => {
      if (panel.isConnected && !panel.matches(':popover-open')) close(false);
    });
    function show() {
      if (!trigger.isConnected) return;
      trigger.setAttribute('aria-expanded', 'true');
      host.append(panel);
      trigger.popoverTargetElement = panel;
      panel.showPopover({ source: trigger });
      positionFloating(panel, trigger, ['bottom-end', 'top-end']);
      resize.observe(host);
      resize.observe(trigger);
      resize.observe(panel);
      revealPicker(panel);
    }
    panel.querySelector('[data-configure]')?.addEventListener('brevia:resume-model-picker', show);
    show();
  }
  // 三类模板各自保留本场选择，只有纪要模板随会议写入后端。
  const fieldName = (task) => task + '-template';
  function resetPrepared() {
    for (const task of tasks) {
      const input = prepareForm.elements.namedItem(fieldName(task));
      if (input) input.value = defaultId(task);
    }
  }
  function preparedRow(task, id) {
    const list = rows(task);
    return list.find((row) => row.id === id) || list.find((row) => row.id === defaultId(task));
  }
  const prepareTasks = (importing) => tasks.filter((task) => !importing || task !== 'ai_note');
  function prepareControl(values) {
    const fields = tasks
      .map((task) => {
        const name = fieldName(task);
        const row = preparedRow(task, values[name]);
        return `<input type="hidden" name="${name}" value="${escapeHtml(row.id)}" />`;
      })
      .join('');
    const importing = prepareView.dataset.mode === 'import';
    const names = prepareTasks(importing).map(
      (task) => t(labels[task]) + ' · ' + preparedRow(task, values[fieldName(task)]).name,
    );
    return `<label>${esc('提示词模板')}<div class="flow-select ui-select"><button class="flow-select-toggle ui-select-trigger" type="button" data-prepare-prompts aria-haspopup="dialog" aria-expanded="false" title="${escapeHtml(names.join('\n'))}">${esc('提示词模板')}<span class="select-chevron">${interfaceIcon('chevron-down')}</span></button>${fields}</div></label>`;
  }
  function preparePicker(trigger) {
    const opened = prepareView.querySelector('.prepare-prompt-picker');
    if (opened) return opened.dispatchEvent(new Event('cancel'));
    const importing = prepareView.dataset.mode === 'import';
    const available = prepareTasks(importing);
    const input = (task) => trigger.parentElement.querySelector('[name="' + fieldName(task) + '"]');
    const current = (task) => preparedRow(task, input(task).value);
    const panel = document.createElement('section');
    panel.popover = 'auto';
    panel.className = 'prompt-picker prepare-prompt-picker';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', t('提示词模板'));
    panel.onkeydown = cancelPicker;
    let task = 'summary';
    let source, returnDraft;
    function show() {
      source = undefined;
      returnDraft = undefined;
      panel.innerHTML = `<div class="prepare-prompt-tasks" role="group" aria-label="${esc('AI 功能')}">${available
        .map((key) => {
          const name = escapeHtml(current(key).name);
          return `<button type="button" data-task="${key}" aria-pressed="${task === key}" title="${esc(labels[key])} · ${name}">${interfaceIcon(icons[key])}${esc(labels[key])}<span>${name}</span></button>`;
        })
        .join('')}</div>
      <div class="template-inspect"></div>
      <footer class="prompt-actions">${templates ? action('new', '新建模板', '') : '<span role="alert">' + esc('error.prompt_templates') + '</span>'}${action('done', '完成')}</footer>`;
      const list = picker(task, current(task).id, { inspectable: true }).querySelector(
        '.prompt-choices',
      );
      panel.querySelector('.template-inspect').append(list);
      if (panel.isConnected) {
        const selected = list.querySelector('[aria-pressed=true]');
        selected.focus({ preventScroll: true });
        selected.scrollIntoView({ block: 'nearest' });
        BreviaMotion.enter(list, 'tab');
      }
    }
    function select(id) {
      input(task).value = id;
      trigger.title = available.map((key) => t(labels[key]) + ' · ' + current(key).name).join('\n');
      show();
    }
    function previewRow(row) {
      panel.querySelector('.prepare-prompt-tasks').hidden = true;
      const inspect = panel.querySelector('.template-inspect');
      source = row;
      inspect.innerHTML = `<header>${interfaceIcon(icons[task])}<b>${escapeHtml(row.name)}</b>${tag(row)}${templates ? copyButton() : ''}</header>
        <div class="prompt-full-text" tabindex="0"><p>${escapeHtml(row.text)}</p></div>`;
      const full = inspect.querySelector('.prompt-full-text');
      panel.querySelector('footer').innerHTML =
        action('back', '返回') + (templates ? action('edit', '编辑', 'modal-action') : '');
      full.focus({ preventScroll: true });
      BreviaMotion.enter(inspect, 'forward');
    }
    panel.onclick = (event) => {
      const button = event.target.closest('button');
      if (!button) return;
      const { task: next, choice, inspect: inspectId, promptAction: op } = button.dataset;
      if (next && next !== task) {
        task = next;
        show();
      }
      if (choice) return select(choice);
      if (inspectId) return previewRow(preparedRow(task, inspectId));
      if (op === 'done') return panel.dispatchEvent(new Event('cancel'));
      const inspect = panel.querySelector('.template-inspect');
      const footer = panel.querySelector('footer');
      if (op === 'restore') {
        const draft = inspect.querySelector('textarea');
        draft.value = source.defaultText;
        draft.dispatchEvent(new Event('input'));
        draft.focus();
      }
      if (op === 'new' || op === 'edit') {
        if (op === 'new') source = undefined;
        panel.querySelector('.prepare-prompt-tasks').hidden = true;
        quickEditor(inspect, footer, task, source);
      }
      if (op === 'copy' || op === 'saveAs') {
        if (op === 'saveAs')
          returnDraft = {
            ...source,
            name: inspect.querySelector('input').value,
            text: inspect.querySelector('textarea').value,
          };
        quickEditor(inspect, footer, task, copyDraft(task, returnDraft || source));
      }
      if (op === 'back') {
        if (returnDraft) {
          quickEditor(inspect, footer, task, returnDraft);
          returnDraft = undefined;
          return;
        }
        if (source && inspect.querySelector('textarea')) return previewRow(source);
        const previous = source;
        show();
        if (previous)
          panel.querySelector('[data-inspect="' + CSS.escape(previous.id) + '"]')?.focus();
      }
      if (op === 'save') void saveQuick(panel, inspect, task, (added) => select(added.id), source);
    };
    show();
    openPicker(prepareView, trigger, panel);
  }
  function preparedChoices(form, importing = false) {
    return {
      note: importing ? null : preparedRow('ai_note', form?.get(fieldName('ai_note'))),
      translation: preparedRow('translation', form?.get(fieldName('translation'))),
    };
  }
  function applyPrepared(mid, choices) {
    if (!mid) return;
    if (choices.draftKey) meetingTabs.submitted(choices.draftKey);
    if (choices.note) activeNote = { mid, row: choices.note };
    if (choices.translation) translationOverrides.set(mid, choices.translation);
  }
  // 会议期间使用选择时的内容，改名或复用旧名称不改变已选模板。
  let activeNote;
  const translationOverrides = new Map();
  function selectedRow(task, mid) {
    if (task === 'ai_note' && activeNote?.mid === mid) return activeNote.row;
    if (task === 'translation' && translationOverrides.has(mid))
      return translationOverrides.get(mid);
    return preparedRow(task);
  }
  function forgetMeetings(ids) {
    if (!ids || ids.has(activeNote?.mid)) activeNote = undefined;
    if (!ids) translationOverrides.clear();
    else for (const id of ids) translationOverrides.delete(id);
  }
  function scenario(task, mid) {
    const row = selectedRow(task, mid);
    if (task === 'ai_note') activeNote = { mid, row };
    return row.text;
  }
  function mountPicker(container, task, mid) {
    if (!container || !mid) return;
    container.querySelector('.scenario-picker')?.remove();
    container.querySelector('.prompt-picker')?.remove();
    const notes = task === 'ai_note';
    const title = notes ? '笔记模板' : '翻译模板';
    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = 'scenario-picker';
    if (notes) trigger.setAttribute('aria-haspopup', 'dialog');
    let panel;
    const update = () => {
      const row = selectedRow(task, mid);
      trigger.innerHTML = `${esc(title)}<span>${escapeHtml(row.name)}</span>${interfaceIcon(panel ? 'chevron-up' : 'chevron-down')}`;
      trigger.setAttribute('aria-expanded', String(!!panel));
      trigger.title = row.text;
      if (container.matches('.detail-translation-menu') && !container.hidden)
        positionFloating(container, container.previousElementSibling, ['bottom-end', 'top-end']);
    };
    const reset = () => {
      panel = undefined;
      update();
    };
    const close = () => panel?.dispatchEvent(new Event('cancel'));
    trigger.onclick = (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (panel) return close();
      const row = selectedRow(task, mid);
      const current = rows(task).find((item) => item.id === row.id);
      panel = picker(task, row.id, { retained: current?.text !== row.text ? row : null });
      panel.onclick = async (event) => {
        event.stopPropagation();
        const id = event.target.closest('[data-choice]')?.dataset.choice;
        if (!id || trigger.disabled) return;
        if (id === 'saved') return close();
        const choice = rows(task).find((row) => row.id === id);
        if (!choice) return;
        if (notes && aiAssistEnabled() && aiNoteConnection()) {
          trigger.disabled = true;
          try {
            const result = await window.brevia.aiNote.template({
              meeting_id: mid,
              scenario: choice.text,
            });
            if (!result.ok) throw new Error(t('请先选择或填写 AI 笔记模型。'));
          } catch (cause) {
            showToast(userFacingError(cause.message), undefined, 'error');
            return;
          } finally {
            trigger.disabled = false;
          }
        }
        if (notes && breviaClient?.state.meeting?.id !== mid) return;
        if (notes) {
          if (row.text !== choice.text) clearPendingAiSuggestions();
          activeNote = { mid, row: choice };
        } else translationOverrides.set(mid, choice);
        if (trigger.isConnected) {
          if (panel) close();
          else update();
        }
      };
      if (notes) {
        update();
        panel.popover = 'auto';
        panel.classList.add('note-prompt-picker');
        panel.setAttribute('role', 'dialog');
        openPicker(container, trigger, panel, reset);
      } else {
        panel.addEventListener('cancel', () => {
          panel.remove();
          reset();
          trigger.focus({ preventScroll: true });
        });
        trigger.after(panel);
        update();
        revealPicker(panel);
      }
    };
    container.prepend(trigger);
    update();
  }
  return {
    loadTemplates,
    render,
    input,
    click,
    resetActions,
    summaryName: (id) => summaryRow(id)?.name,
    defaultId,
    summaryChoice,
    prepareControl,
    preparePicker,
    resetPrepared,
    preparedChoices,
    applyPrepared,
    forgetMeetings,
    chooseSummary,
    scenario,
    mountPicker,
  };
})();
