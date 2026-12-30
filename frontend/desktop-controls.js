/** 新选择器保留字段提交，键盘操作只管理可见选项，不写入未确认的值。 */
document.addEventListener('keydown', (event) => {
  const select = event.target.closest?.('.ui-select');
  if (!select || !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
  const trigger = select.querySelector('[data-flow-select-toggle]');
  const list = select.querySelector('.ui-select-list');
  if (!trigger || trigger.disabled || !list || event.isComposing) return;
  const combo = trigger.tagName === 'INPUT';
  const active = combo ? list.querySelector('[data-highlighted]') : document.activeElement;
  // 输入框始终保留焦点。开始用方向键浏览候选前，Home / End 仍用于移动光标。
  if (combo && !active && (event.key === 'Home' || event.key === 'End')) return;
  event.preventDefault();
  event.stopPropagation();
  if (list.hidden) trigger.click();
  if (list.hidden) return;
  const options = [...list.querySelectorAll('[data-flow-select-choice]:not(:disabled, [hidden])')];
  if (!options.length) return;
  const current = options.indexOf(active);
  const next =
    event.key === 'Home'
      ? 0
      : event.key === 'End'
        ? options.length - 1
        : current < 0
          ? Math.max(
              0,
              options.findIndex((option) => option.hasAttribute('aria-current')),
            )
          : (current + (event.key === 'ArrowUp' ? -1 : 1) + options.length) % options.length;
  if (combo) {
    active?.removeAttribute('data-highlighted');
    options[next].setAttribute('data-highlighted', '');
    trigger.setAttribute('aria-activedescendant', options[next].id);
  } else options[next].focus({ preventScroll: true });
  options[next].scrollIntoView({ block: 'nearest' });
});

// 会议日期是本地日历日，导入和回看沿用同一 ISO 字段与提交事件。
function openMeetingCalendar(trigger) {
  const active = trigger.parentElement.querySelector('.ui-calendar:popover-open');
  if (active) return active.hidePopover();
  const field = trigger.nextElementSibling;
  if (field.disabled) return;
  const localeTag = BreviaI18n.localeTag(locale);
  const dateKey = (date) =>
    [
      date.getFullYear().toString().padStart(4, '0'),
      String(date.getMonth() + 1).padStart(2, '0'),
      String(date.getDate()).padStart(2, '0'),
    ].join('-');
  const today = dateKey(new Date());
  const selected = field.value;
  let cursor = new Date((selected || today) + 'T12:00:00');
  const region = new Intl.Locale(localeTag);
  const firstDay = (region.getWeekInfo?.() || region.weekInfo)?.firstDay % 7;
  const weekStart = Number.isFinite(firstDay) ? firstDay : 1;
  const weekday = new Intl.DateTimeFormat(localeTag, { weekday: 'short' });
  const monthLabel = new Intl.DateTimeFormat(localeTag, { year: 'numeric', month: 'long' });
  const full = new Intl.DateTimeFormat(localeTag, { dateStyle: 'full' });
  const offset = (date) => (date.getDay() - weekStart + 7) % 7;
  const panel = document.createElement('div');
  panel.className = 'ui-calendar';
  panel.popover = 'auto';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', t('确认会议日期'));
  const week = Array.from(
    { length: 7 },
    (_, i) => `<span>${weekday.format(new Date(2024, 0, 7 + weekStart + i))}</span>`,
  ).join('');
  panel.innerHTML = `<header><button type="button" data-tooltip data-month="-1" aria-label="${t('上个月')}">${interfaceIcon('back')}</button><strong aria-live="polite"></strong><button type="button" data-tooltip data-month="1" aria-label="${t('下个月')}">${interfaceIcon('chevron-right')}</button></header><div class="ui-week" aria-hidden="true">${week}</div><div class="ui-days"></div><footer><button type="button" data-date=""${selected ? '' : ' disabled'}>${t('清空')}</button><button type="button" data-date="${today}">${t('今天')}</button></footer>`;
  const grid = panel.querySelector('.ui-days');
  function render(focusDay = true) {
    panel.querySelector('strong').textContent = monthLabel.format(cursor);
    const date = new Date(cursor);
    date.setDate(1);
    date.setDate(1 - offset(date));
    const cells = [];
    for (let i = 0; i < 42; i++) {
      const key = dateKey(date);
      cells.push(
        `<button type="button" data-date="${key}" aria-label="${full.format(date)}" tabindex="${key === dateKey(cursor) ? 0 : -1}" aria-pressed="${key === selected}"${key === today ? ' aria-current="date"' : ''}${date.getMonth() !== cursor.getMonth() ? ' data-adjacent' : ''}${date.getFullYear() < 1 || date.getFullYear() > 9999 ? ' disabled' : ''}>${date.getDate()}</button>`,
      );
      date.setDate(date.getDate() + 1);
    }
    grid.innerHTML = cells.join('');
    if (focusDay) grid.querySelector('[tabindex="0"]').focus({ preventScroll: true });
  }
  function move(months, days, focusDay = true) {
    const next = new Date(cursor);
    if (months) {
      const day = next.getDate();
      next.setMonth(next.getMonth() + months + 1, 0);
      next.setDate(Math.min(day, next.getDate()));
    } else next.setDate(next.getDate() + days);
    if (next.getFullYear() < 1 || next.getFullYear() > 9999) return;
    cursor = next;
    render(focusDay);
  }
  panel.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      panel.hidePopover();
      trigger.focus({ preventScroll: true });
      return;
    }
    if (!grid.contains(event.target)) return;
    const days = {
      ArrowLeft: -1,
      ArrowRight: 1,
      ArrowUp: -7,
      ArrowDown: 7,
      Home: -offset(cursor),
      End: 6 - offset(cursor),
    };
    const months = { PageUp: -1, PageDown: 1 };
    if (!Object.hasOwn(days, event.key) && !Object.hasOwn(months, event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    move((months[event.key] || 0) * (event.shiftKey ? 12 : 1), days[event.key] || 0);
  });
  panel.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button || button.disabled) return;
    if (button.dataset.month) return move(Number(button.dataset.month), 0, false);
    panel.hidePopover();
    trigger.focus({ preventScroll: true });
    if (!field.isConnected || selected === button.dataset.date) return;
    field.value = button.dataset.date;
    field.dispatchEvent(new Event('change', { bubbles: true }));
  });
  panel.addEventListener('beforetoggle', (event) => {
    trigger.setAttribute('aria-expanded', String(event.newState === 'open'));
  });
  panel.addEventListener('toggle', () => {
    if (!panel.matches(':popover-open')) panel.remove();
  });
  trigger.parentElement.append(panel);
  trigger.popoverTargetElement = panel;
  panel.showPopover({ source: trigger });
  render();
  positionFloating(panel, trigger, ['bottom-start', 'top-start', 'bottom-end', 'top-end']);
  BreviaMotion.enter(panel, 'menu');
}
document.addEventListener('click', (event) => {
  const trigger = event.target.closest?.('.ui-date-trigger');
  if (trigger) {
    event.preventDefault();
    openMeetingCalendar(trigger);
  }
});
