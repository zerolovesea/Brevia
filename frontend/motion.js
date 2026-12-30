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
    track(element, element.animate(frames, { duration, easing: curve }));
  }
  function track(element, animation) {
    running.set(element, animation);
    const clean = () => {
      if (running.get(element) === animation) running.delete(element);
    };
    animation.finished.then(clean, clean);
  }
  // 网格一次到位。居中正文只需补偿半个栏宽，标题栏和窗口按钮不参与位移。
  function shiftWorkspace(view, expand) {
    if (!view?.animate || preference.matches || document.hidden) return;
    const previous = running.get(view);
    const offset = previous ? parseFloat(getComputedStyle(view).translate) || 0 : 0;
    cancel(view);
    const from = `calc(${offset}px + var(--desktop-sidebar) * ${expand ? -0.5 : 0.5})`;
    const animation = view.animate([{ translate: from }, { translate: '0px' }], {
      duration: expand ? timing.surface : timing.exit,
      easing: easing.out,
    });
    track(view, animation);
  }
  // 仅过渡被切换的会议组。连续操作从当前高度接续，收起时立即退出键盘与多选范围。
  function discloseWorkspace(content, expanded) {
    const previous = running.get(content);
    if (previous && content.inert === !expanded) return;
    content.inert = !expanded;
    if (!previous && content.hidden === !expanded) return;
    const from = content.hidden ? 0 : content.offsetHeight;
    const opacity = previous ? getComputedStyle(content).opacity : expanded ? 0 : 1;
    cancel(content);
    content.hidden = false;
    const to = expanded ? content.scrollHeight : 0;
    if (preference.matches || document.hidden || !content.animate || from === to) {
      content.hidden = !expanded;
      content.removeAttribute('data-disclosing');
      return;
    }
    content.toggleAttribute('data-disclosing', true);
    const animation = content.animate(
      [
        { height: from + 'px', opacity },
        { height: to + 'px', opacity: expanded ? 1 : 0 },
      ],
      { duration: expanded ? timing.state : timing.exit, easing: easing.out },
    );
    running.set(content, animation);
    const finish = () => {
      if (running.get(content) !== animation) return;
      running.delete(content);
      content.hidden = !expanded;
      content.removeAttribute('data-disclosing');
    };
    animation.finished.then(finish, finish);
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
    for (let node = target; node; node = node.parentElement) {
      const animation = running.get(node);
      if (!animation) continue;
      if (node.hasAttribute?.('data-disclosing')) animation.finish();
      else cancel(node);
    }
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
      const bounds = host.getBoundingClientRect();
      const left = to.left - bounds.left + host.scrollLeft;
      const radius = getComputedStyle(next).borderRadius;
      const last = host.querySelector('.motion-selection');
      if (last) {
        cancel(last);
        last.remove();
      }
      const plate = document.createElement('span');
      plate.className = 'motion-selection';
      plate.setAttribute('aria-hidden', 'true');
      host.append(plate);
      Object.assign(plate.style, {
        left: left + 'px',
        top: to.top - bounds.top + 'px',
        width: to.width + 'px',
        height: to.height + 'px',
        borderRadius: radius,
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
  const scrollingTimers = new WeakMap();
  document.addEventListener(
    'scroll',
    (event) => {
      const scroller = event.target instanceof Element ? event.target : document.scrollingElement;
      if (!scroller) return;
      // 改动 class 会触发组件库 [class~=…] 后代选择器，长逐字稿每次滚动都会整树重算。
      scroller.toggleAttribute('data-scrolling', true);
      clearTimeout(scrollingTimers.get(scroller));
      scrollingTimers.set(
        scroller,
        setTimeout(() => scroller.removeAttribute('data-scrolling'), 550),
      );
    },
    true,
  );
  document.addEventListener('click', followSelection, true);
  document.addEventListener(
    'toggle',
    (event) => {
      if (
        event.target.open &&
        event.target.matches?.('.evidence-claim:not(.evidence-inline),.cause-tree-more')
      )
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
    shiftWorkspace,
    discloseWorkspace,
    enter,
    leave,
    cancel,
    welcome,
  };
})();
