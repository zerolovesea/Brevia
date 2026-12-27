// One uninterrupted hold authorizes exactly one activation of the same control.
// Keep action handlers in their own modules, including their existing busy/error states.
function installHoldActions() {
  const duration = 1200;
  const selector = 'button[data-hold]';
  const target = (event) => event.target.closest?.(selector);
  let active, activation;
  const status = document.createElement('span');
  status.className = 'sr-only';
  status.setAttribute('role', 'status');
  document.body.append(status);

  function describe(button) {
    if (!button || button.dataset.holdHint === t('按住确认，松开取消。')) return;
    const hint = t('按住确认，松开取消。');
    button.dataset.holdHint = hint;
    const description = [button.dataset.hold, hint].filter(Boolean).join(' ');
    button.setAttribute('aria-description', description);
    button.title = [button.title || button.ariaLabel || button.textContent.trim(), description]
      .filter(Boolean)
      .join(' · ');
  }
  function finish(commit = false) {
    if (!active) return;
    const { button, pointerId, frame, started } = active;
    active = undefined;
    cancelAnimationFrame(frame);
    if (pointerId != null && button.hasPointerCapture(pointerId))
      button.releasePointerCapture(pointerId);
    button.style.removeProperty('--hold-fill');
    delete button.dataset.holding;
    if (!commit) {
      if (performance.now() - started > 300) status.textContent = t('已取消');
      return;
    }
    activation = new MouseEvent('click', { bubbles: true, cancelable: true, composed: true });
    try {
      button.dispatchEvent(activation);
    } finally {
      activation = undefined;
    }
  }
  function tick() {
    const { button, started, first, identity } = active;
    if (
      !button.isConnected ||
      (active.pointerId != null &&
        !button.contains(document.elementFromPoint(active.x, active.y))) ||
      button.disabled ||
      button.firstChild !== first ||
      button.dataset.holdKey !== identity ||
      button.closest('[hidden],[inert]') ||
      button.checkVisibility?.() === false ||
      document.hidden ||
      (active.key && document.activeElement !== button)
    )
      return finish();
    const progress = Math.min(1, (performance.now() - started) / duration);
    button.style.setProperty('--hold-fill', progress);
    if (progress >= 1) return finish(true);
    active.frame = requestAnimationFrame(tick);
  }
  function start(button, source) {
    if (
      active ||
      button.disabled ||
      button.closest('[inert]') ||
      button.checkVisibility?.() === false
    )
      return;
    describe(button);
    button.focus({ preventScroll: true });
    if (source.key && document.activeElement !== button) return;
    status.textContent = button.getAttribute('aria-description');
    button.dataset.holding = '';
    active = {
      button,
      ...source,
      started: performance.now(),
      first: button.firstChild,
      identity: button.dataset.holdKey,
    };
    tick();
  }
  for (const event of ['pointerover', 'focusin'])
    document.addEventListener(event, (e) => describe(target(e)), true);
  window.addEventListener(
    'click',
    (event) => {
      const button = target(event);
      if (!button || event === activation) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      describe(button);
      if (!active) status.textContent = button.getAttribute('aria-description');
    },
    true,
  );
  window.addEventListener(
    'pointerdown',
    (event) => {
      if (active) {
        finish();
        return;
      }
      const button = target(event);
      if (!button || event.button !== 0 || !event.isPrimary) return;
      // Prevent WebKit's default mouse action from blurring a programmatically focused button.
      event.preventDefault();
      start(button, { pointerId: event.pointerId, x: event.clientX, y: event.clientY });
      if (active && event.isTrusted) button.setPointerCapture(event.pointerId);
    },
    true,
  );
  window.addEventListener(
    'pointermove',
    (event) => {
      if (!active || event.pointerId !== active.pointerId) return;
      active.x = event.clientX;
      active.y = event.clientY;
      const rect = active.button.getBoundingClientRect();
      const x = event.clientX,
        y = event.clientY;
      if (
        x < rect.left - event.width / 2 ||
        x > rect.right + event.width / 2 ||
        y < rect.top - event.height / 2 ||
        y > rect.bottom + event.height / 2
      )
        finish();
    },
    true,
  );
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture'])
    window.addEventListener(
      name,
      (event) => {
        if (active && event.pointerId === active.pointerId) finish();
      },
      true,
    );
  window.addEventListener(
    'keydown',
    (event) => {
      if (event.key === 'Tab' && active) finish();
      if (event.key === 'Escape' && active) {
        event.preventDefault();
        event.stopImmediatePropagation();
        finish();
        return;
      }
      const button = target(event);
      if (!button || !['Enter', ' '].includes(event.key)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!event.repeat && !event.isComposing) start(button, { key: event.key });
    },
    true,
  );
  window.addEventListener(
    'keyup',
    (event) => {
      if (active && event.key === active.key) finish();
    },
    true,
  );
  window.addEventListener('blur', () => finish());
  document.addEventListener(
    'focusout',
    (event) => {
      if (active?.button === event.target) finish();
    },
    true,
  );
  document.addEventListener('visibilitychange', () => finish());
  document.addEventListener(
    'scroll',
    (event) => {
      if (active?.pointerId != null && event.target.contains?.(active.button)) finish();
    },
    true,
  );
}
installHoldActions();
