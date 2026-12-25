// 三类提示词沿用现有配置。模板只填入草稿，保存当前页才改变推理行为。
const promptSettings = (() => {
  const labels = { summary: '会议纪要', ai_note: 'AI 笔记', translation: '翻译' };
  let kind = 'summary';
  let saved;
  let drafts;
  let templates;
  let saving = false;
  let optimizing;
  let preview;
  let deleting;
  let naming = false;
  let name = '';
  let error = '';

  async function load() {
    if (saved && templates) return;
    const [values, rows] = await Promise.all([
      saved || window.brevia.prompts.get(),
      window.brevia.prompts.templates().catch(() => null),
    ]);
    if (!saved) {
      saved = values;
      drafts = { ...values };
    }
    templates ??= rows;
  }

  function resetActions() {
    preview = undefined;
    deleting = undefined;
    optimizing = undefined;
    naming = false;
    name = '';
    error = '';
  }

  function updateControls() {
    const root = settingsModal.querySelector('.prompt-settings');
    if (!root) return;
    const text = drafts[kind];
    const dirty = saved[kind] !== text;
    root.querySelector('[data-prompt-action="save"]').disabled = saving || !dirty;
    root.querySelector('[data-prompt-action="optimize"]').disabled =
      saving || !!optimizing || !text.trim();
    root.querySelector('[data-prompt-action="name"]').disabled =
      saving || !templates || !text.trim();
    const add = root.querySelector('[data-prompt-action="add"]');
    if (add) add.disabled = saving || !name.trim() || !text.trim();
    root.querySelector('[data-prompt-kind="' + kind + '"]').textContent =
      t(labels[kind]) + (dirty ? ' ·' : '');
    root.querySelector('output').textContent = text.length + ' / 4000';
    const state = saving ? 'saving' : dirty ? 'dirty' : 'saved';
    const status = root.querySelector('.save-state');
    if (status.dataset.saveState !== state) status.outerHTML = renderSaveState(state);
  }

  function render() {
    const tLabel = (key) => escapeHtml(t(key));
    const action = (id, label, style = 'secondary') =>
      `<button type="button" class="${style}" data-prompt-action="${id}">${tLabel(label)}</button>`;
    const rows = (templates || [])
      .map((item, i) => {
        if (item.kind !== kind) return '';
        const title = escapeHtml(item.name);
        return `<div class="prompt-template-row">
        <button type="button" data-prompt-template="${i}" title="${escapeHtml(item.text)}">${title}</button>
        ${
          deleting === i
            ? `<span>${tLabel('此操作不可恢复。')}</span>${action('cancel', '取消')}${action('delete', '删除', 'danger')}`
            : `<button type="button" class="icon-button" data-prompt-delete="${i}" title="${tLabel('删除')}" aria-label="${tLabel('删除')} ${title}">${interfaceIcon('trash')}</button>`
        }
      </div>`;
      })
      .join('');
    const suggestion = preview
      ? `<section class="prompt-preview" aria-live="polite">
      ${
        preview.service
          ? `<p>${escapeHtml(t('只将当前提示词发送给 {model}，不发送会议内容。').replace('{model}', () => preview.service.model + ' (' + new URL(preview.service.endpoint).host + ')'))}</p>`
          : `<b>${escapeHtml(preview.title)}</b><p>${escapeHtml(preview.text)}</p>`
      }
      <div class="prompt-actions">${action('cancel', '取消')}${preview.service ? action('confirm', 'AI 优化') : action('apply', '采纳')}</div>
    </section>`
      : '';
    const hint = tLabel('最多 4000 字；补充要求不会替换应用的基础规则。');
    const tabs = Object.entries(labels)
      .map(
        ([id, label]) =>
          `<button type="button" data-prompt-kind="${id}" aria-pressed="${kind === id}">${tLabel(label)}${drafts[id] !== saved[id] ? ' ·' : ''}</button>`,
      )
      .join('');
    replaceModalBody(
      'prompts',
      `<fieldset class="prompt-settings" ${saving ? 'disabled' : ''}>
      <nav class="preferences-tabs settings-tabs" aria-label="${tLabel('提示词')}">${tabs}</nav>
      <textarea name="prompt-draft" maxlength="4000" aria-label="${tLabel(labels[kind])}" title="${hint}" placeholder="${tLabel('补充语气、结构或术语要求；留空使用默认规则。')}"></textarea>
      <div class="prompt-actions"><output title="${hint}"></output>
        ${action('optimize', optimizing ? '正在优化…' : 'AI 优化')}
        ${action('name', '另存为模板')}
      </div>
      ${naming ? `<div class="prompt-actions"><input name="template-name" aria-label="${tLabel('模板名称')}" placeholder="${tLabel('模板名称')}" maxlength="64" value="${escapeHtml(name)}" />${action('cancel', '取消')}${action('add', '保存模板')}</div>` : ''}
      ${suggestion}
      ${templates ? '' : `<p class="settings-inline-error">${tLabel('error.prompt_templates')}</p>`}
      <p role="alert" class="settings-inline-error" ${error ? '' : 'hidden'}>${escapeHtml(error)}</p>
      <div class="preferences-form-footer modal-form-actions">
        ${renderSaveState()}${action('reset', '恢复默认')}${action('save', '保存', 'modal-action')}
      </div>
      ${rows ? `<section class="prompt-templates"><h3>${tLabel('自定义模板')}</h3>${rows}</section>` : ''}
    </fieldset>`,
    );
    const editor = settingsModal.querySelector('[name=prompt-draft]');
    if (editor instanceof HTMLTextAreaElement) editor.value = drafts[kind];
    updateControls();
  }

  function input(target) {
    if (target.name === 'template-name') {
      name = target.value;
      updateControls();
      return;
    }
    if (target.name !== 'prompt-draft') return;
    drafts[kind] = target.value;
    if (preview || optimizing || error) {
      preview = undefined;
      optimizing = undefined;
      error = '';
      // 保留 textarea、输入法组合状态及光标。
      settingsModal.querySelector('.prompt-preview')?.remove();
      settingsModal.querySelector('.prompt-settings [role=alert]').hidden = true;
      settingsModal.querySelector('[data-prompt-action="optimize"]').textContent = t('AI 优化');
    }
    updateControls();
  }

  async function optimize(service) {
    const request = {
      kind,
      text: drafts[kind],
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
      else preview = { text: result.text, title: t('AI 优化') };
    } catch (cause) {
      if (optimizing === request)
        error = cause.code === 'error.tasks.running' ? t(cause.code) : t('提示词优化失败');
    } finally {
      if (optimizing === request) {
        optimizing = undefined;
        if (activeModal === 'prompts') render();
      }
    }
  }

  async function save(rows) {
    saving = true;
    render();
    try {
      if (rows) templates = await window.brevia.prompts.saveTemplates(rows);
      else saved = await window.brevia.prompts.save({ ...saved, [kind]: drafts[kind] });
      resetActions();
    } catch (cause) {
      error = userFacingError(cause.detail || cause.message);
    } finally {
      saving = false;
      if (activeModal === 'prompts') render();
    }
  }

  async function click(button) {
    if (saving) return;
    const { promptAction: action, promptKind, promptTemplate, promptDelete } = button.dataset;
    error = '';
    if (action === 'save') return save();
    if (action === 'add') {
      if (!name.trim() || !drafts[kind].trim()) return;
      if (templates.some((item) => item.kind === kind && item.name === name.trim()))
        error = t('模板名称已存在');
      else if (templates.length >= 100) error = t('最多可保存 100 个模板');
      else return save([...templates, { kind, name: name.trim(), text: drafts[kind] }]);
    } else if (action === 'delete') {
      return save(templates.filter((_, index) => index !== deleting));
    } else {
      const previous = preview;
      resetActions();
      if (promptKind) kind = promptKind;
      if (promptTemplate !== undefined) {
        const item = templates[Number(promptTemplate)];
        preview = { title: item.name, text: item.text };
      }
      if (promptDelete !== undefined) deleting = Number(promptDelete);
      if (action === 'name') naming = true;
      if (action === 'reset') drafts[kind] = '';
      if (action === 'apply') drafts[kind] = previous.text;
      if (action === 'confirm') return optimize(previous.service);
      if (action === 'optimize') {
        const service = requestConfig(summaryConfig);
        if (!service || (service.provider === 'built-in' && !modelPaths.has(service.model)))
          error = t('纪要模型需要配置');
        else if (service.provider === 'built-in') return optimize(service);
        else preview = { service };
      }
    }
    render();
    if (naming) settingsModal.querySelector('[name=template-name]').focus();
    if (preview) settingsModal.querySelector('.prompt-preview button:last-child').focus();
    if (action === 'apply' || action === 'reset')
      settingsModal.querySelector('[name=prompt-draft]').focus();
  }
  return { load, render, input, click, resetActions };
})();
