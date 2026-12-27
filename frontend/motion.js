(() => {
  const preference = matchMedia('(prefers-reduced-motion: reduce)');
  const running = new Map();
  let welcomeAnimations = [];
  const timing = Object.freeze({
    press: 80,
    feedback: 120,
    state: 180,
    surface: 220,
    spatial: 280,
    exit: 140,
    menu: 160,
    menuExit: 100,
    task: 160,
    taskExit: 120,
  });
  const easing = Object.freeze({
    out: 'cubic-bezier(0.16, 1, 0.3, 1)',
    in: 'cubic-bezier(0.4, 0, 1, 1)',
    inOut: 'cubic-bezier(0.4, 0, 0.2, 1)',
    step: 'cubic-bezier(0.32, 0.72, 0.24, 1)',
  });
  function cancel(element) {
    running.get(element)?.cancel();
    running.delete(element);
  }
  function enter(element, kind = 'content') {
    if (!element) return;
    cancel(element);
    // 同级切换由选中态表达，不把已经可读的整页重新淡成空白。
    if (kind === 'sibling') return;
    if (preference.matches || document.hidden || !element.animate) return;
    const isStep = kind === 'step-forward' || kind === 'step-back';
    const offset = isStep
      ? kind === 'step-back'
        ? -40
        : 40
      : kind === 'forward'
        ? 24
        : kind === 'back'
          ? -24
          : 0;
    const reveal = kind === 'disclosure' || kind === 'menu';
    // 仅正文轻微提亮，避免给含固定定位控件的页面创建新的定位容器。
    const frames =
      kind === 'page'
        ? [{ opacity: 0.86 }, { opacity: 1 }]
        : reveal
          ? kind === 'menu'
            ? [
                {
                  opacity: 0,
                  translate: element.style.transformOrigin.startsWith('bottom')
                    ? '0 3px'
                    : '0 -3px',
                },
                { opacity: 1, translate: '0 0' },
              ]
            : [
                { opacity: 0, translate: '0 -4px' },
                { opacity: 1, translate: '0 0' },
              ]
          : kind === 'settings'
            ? [
                { opacity: 0.86, transform: 'translateY(6px)' },
                { opacity: 1, transform: 'translateY(0)' },
              ]
            : isStep
              ? [
                  { opacity: 0, transform: `translateX(${offset}px)` },
                  { opacity: 1, transform: 'translateX(0)' },
                ]
              : kind === 'attention'
                ? [
                    { backgroundColor: 'var(--color-selected)', offset: 0 },
                    { backgroundColor: 'var(--color-selected)', offset: 0.22 },
                    { backgroundColor: 'transparent' },
                  ]
                : kind === 'tab'
                  ? [
                      { opacity: 1, transform: 'translateY(6px)' },
                      { opacity: 1, transform: 'translateY(0)' },
                    ]
                  : kind === 'press'
                    ? [{ scale: 0.98 }, { scale: 1.004, offset: 0.65 }, { scale: 1 }]
                    : offset
                      ? [
                          { opacity: 1, transform: `translateX(${offset}px)` },
                          { opacity: 1, transform: 'translateX(0)' },
                        ]
                      : [{ opacity: 0.72 }, { opacity: 1 }];
    const duration = reveal
      ? kind === 'menu'
        ? timing.menu
        : timing.surface
      : kind === 'settings'
        ? timing.state
        : isStep
          ? timing.spatial
          : kind === 'attention'
            ? 1120
            : offset
              ? kind === 'back'
                ? timing.state
                : timing.spatial
              : kind === 'press' || kind === 'tab'
                ? timing.state
                : timing.feedback;
    const curve = isStep ? easing.step : easing.out;
    const animation = element.animate(frames, { duration, easing: curve });
    running.set(element, animation);
    const clean = () => {
      if (running.get(element) === animation) running.delete(element);
    };
    animation.finished.then(clean, clean);
  }
  function settle() {
    // 偏好变化或窗口隐藏时直接落到真实 DOM 终态，不能停在半透明的中间帧。
    [...running.values()].forEach((animation) => animation.finish());
  }
  function welcome(page, shell) {
    if (preference.matches || document.hidden || !page?.animate) return Promise.resolve();
    const targets = [
      [
        page,
        [
          { opacity: 1, transform: 'translateY(0) scale(1)' },
          { opacity: 0, transform: 'translateY(-12px) scale(.99)' },
        ],
        260,
      ],
      [
        shell.querySelector('#home-view'),
        [
          { opacity: 1, transform: 'translateY(16px)' },
          { opacity: 1, transform: 'translateY(0)' },
        ],
        520,
      ],
      [
        shell.querySelector('.sidebar'),
        [
          { opacity: 0.65, transform: 'translateX(-12px)' },
          { opacity: 1, transform: 'translateX(0)' },
        ],
        420,
      ],
    ];
    const animations = [];
    for (const [element, frames, duration] of targets) {
      if (!element) continue;
      cancel(element);
      const animation = element.animate(frames, {
        duration,
        easing: easing.out,
        fill: element === page ? 'forwards' : 'none',
      });
      running.set(element, animation);
      animations.push(animation);
      const clean = () => {
        if (running.get(element) === animation) running.delete(element);
      };
      animation.finished.then(clean, clean);
    }
    welcomeAnimations = animations;
    Promise.all(animations.map((animation) => animation.finished.catch(() => {}))).then(() => {
      if (welcomeAnimations === animations) welcomeAnimations = [];
    });
    return animations[0].finished.catch(() => {});
  }
  function leave(element, complete) {
    if (!element) return;
    cancel(element);
    if (preference.matches || document.hidden || !element.animate) {
      complete();
      return;
    }
    const animation = element.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: timing.menuExit,
      easing: easing.in,
      fill: 'forwards',
    });
    running.set(element, animation);
    animation.finished.then(
      () => {
        if (running.get(element) !== animation) return;
        running.delete(element);
        complete();
        animation.cancel();
      },
      () => {},
    );
  }
  preference.addEventListener('change', settle);
  document.addEventListener('visibilitychange', () => {
    document.documentElement.toggleAttribute('data-motion-paused', document.hidden);
    if (document.hidden) settle();
  });
  window.addEventListener('pagehide', settle);
  function cancelInteractionMotion(target) {
    for (let node = target; node; node = node.parentElement) if (running.has(node)) cancel(node);
  }
  document.addEventListener('keydown', (event) => {
    if (
      !event.metaKey &&
      !event.ctrlKey &&
      !event.altKey &&
      ['Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)
    )
      document.documentElement.toggleAttribute('data-keyboard-navigation', true);
    if (welcomeAnimations.length) welcomeAnimations.forEach((animation) => animation.finish());
    cancelInteractionMotion(event.target);
  });
  document.addEventListener('pointerdown', (event) => {
    document.documentElement.toggleAttribute('data-keyboard-navigation', false);
    if (welcomeAnimations.length) welcomeAnimations.forEach((animation) => animation.finish());
    // 菜单锚点先回到稳定位置，鼠标和键盘使用同一规则。
    cancelInteractionMotion(event.target);
  });
  // 弹性只用于离散控件的释放；行、卡片、拖动手柄与文字链接不回弹。
  document.addEventListener('pointerup', (event) => {
    const control = event.target.closest?.(
      '.ui-button, .primary-action, .modal-action, .secondary, .icon-button, .pause-button, .mark-button, .end-button',
    );
    if (
      control &&
      event.button === 0 &&
      !control.matches(':disabled, [aria-disabled="true"], [aria-busy="true"]')
    )
      enter(control, 'press');
  });
  // 只移动选中底板。标签文字、键盘焦点和菜单锚点始终留在最终位置。
  const groups = [
    '.prompt-tabs',
    '.prepare-prompt-tasks',
    '.tabbar-tabs',
    '.preferences-tabs.settings-tabs',
    '.glossary-sensitivity .flow-select-options',
  ];
  const selected =
    ':scope > button:is([aria-pressed=true],[aria-selected=true],[aria-checked=true])';
  function followSelection(event) {
    if (preference.matches || document.hidden) return;
    const button = event.target.closest?.('button');
    const group = button?.parentElement;
    const selector = group && groups.find((s) => group.matches(s));
    if (!selector) return;
    const previous = group.querySelector(selected);
    if (!previous || previous === button) return;
    const old = group.querySelector('.motion-selection') || previous;
    const from = old.getBoundingClientRect();
    requestAnimationFrame(() => {
      if (preference.matches || document.hidden) return;
      const host = group.isConnected
        ? group
        : [...document.querySelectorAll(selector)].find((el) => el.getClientRects().length);
      const next = host?.querySelector(selected);
      if (!next?.animate) return;
      const to = next.getBoundingClientRect();
      if (!to.width || Math.abs(to.top - from.top) > 4 || Math.abs(to.left - from.left) < 1) return;
      const last = host.querySelector('.motion-selection');
      if (last) {
        cancel(last);
        last.remove();
      }
      const plate = document.createElement('span');
      plate.className = 'motion-selection';
      plate.setAttribute('aria-hidden', 'true');
      host.append(plate);
      const bounds = host.getBoundingClientRect();
      Object.assign(plate.style, {
        left: to.left - bounds.left + host.scrollLeft + 'px',
        top: to.top - bounds.top + 'px',
        width: to.width + 'px',
        height: to.height + 'px',
        borderRadius: getComputedStyle(next).borderRadius,
      });
      const animation = plate.animate(
        [
          { transform: `translateX(${from.left - to.left}px) scaleX(${from.width / to.width})` },
          { transform: 'none' },
        ],
        { duration: timing.surface, easing: easing.out },
      );
      running.set(plate, animation);
      const clear = () => {
        plate.remove();
        running.delete(plate);
      };
      animation.finished.then(clear, clear);
    });
  }
  document.addEventListener('click', followSelection, true);
  document.addEventListener(
    'toggle',
    (event) => {
      if (event.target.open && event.target.matches?.('.evidence-claim,.cause-tree-more'))
        enter(
          event.target.querySelector(':scope > .evidence-quotes,:scope > .cause-tree-branches'),
          'disclosure',
        );
    },
    true,
  );
  window.BreviaMotion = {
    timing,
    easing,
    duration: (name) => (preference.matches ? 0 : timing[name]),
    enter,
    leave,
    cancel,
    welcome,
  };
})();
