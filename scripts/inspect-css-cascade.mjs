/**
 * 在隔离测试页中找出「先声明的规则压过后声明的规则」的实际命中样本。
 * 通过 CSSOM 给候选属性附上同优先级的临时标记，让浏览器处理层、嵌套和选择器权重。
 * 仅用于诊断。状态、响应式布局和组件变体有意覆盖基础规则，不能按数量判错。
 */
export function inspectCascade() {
  const properties = new Set(
    'display visibility opacity pointer-events position z-index width height min-width min-height max-width max-height overflow-x overflow-y grid-template-columns grid-template-rows flex-direction align-items justify-content column-gap row-gap padding-left padding-top padding-bottom padding-right margin-left margin-top margin-bottom margin-right font-size line-height color background-color border-top-color border-top-width border-top-left-radius box-shadow transform scale outline-style outline-width cursor text-overflow white-space-collapse text-wrap-mode'.split(
      ' ',
    ),
  );
  const matches = new Map();
  const edits = [];
  const samples = new Map();
  let order = 0;
  function visit(group, file, parent = '', conditional = false) {
    for (const rule of group.cssRules) {
      if (rule instanceof CSSMediaRule && !matchMedia(rule.conditionText).matches) continue;
      if (rule instanceof CSSSupportsRule && !CSS.supports(rule.conditionText)) continue;
      if (!(rule instanceof CSSStyleRule)) {
        if (rule.cssRules && !(rule instanceof CSSKeyframesRule))
          visit(rule, file, parent, conditional || rule instanceof CSSContainerRule);
        continue;
      }
      const selector = parent
        ? rule.selectorText.replaceAll('&', () => ':is(' + parent + ')')
        : rule.selectorText;
      const style = rule.style;
      const id = String(++order);
      const declarations = [...style]
        .filter((p) => properties.has(p))
        .map((property) => ({
          id,
          selector,
          file,
          style,
          property,
          conditional,
          value: style.getPropertyValue(property) || style.getPropertyValue(property.split('-')[0]),
        }));
      if (declarations.length) {
        for (const element of document.querySelectorAll(selector)) {
          if (!matches.has(element)) matches.set(element, new Map());
          const byProperty = matches.get(element);
          for (const d of declarations) {
            if (!byProperty.has(d.property)) byProperty.set(d.property, []);
            byProperty.get(d.property).push(d);
          }
        }
      }
      if (rule.cssRules.length) visit(rule, file, selector, conditional);
    }
  }
  function mark(style, key, value, priority = '') {
    style.setProperty(key, value, priority);
    edits.push([style, key]);
  }
  for (const sheet of document.styleSheets) {
    if (!sheet.disabled && (!sheet.media.length || matchMedia(sheet.media.mediaText).matches))
      visit(sheet, sheet.href ? new URL(sheet.href).pathname.split('/').pop() : 'inline');
  }
  try {
    const marked = new Set();
    const conditionalRules = new Set();
    const candidates = [];
    for (const [element, byProperty] of matches) {
      for (const [prop, list] of byProperty) {
        if (list.length < 2 || element.style?.getPropertyValue(prop)) continue;
        candidates.push({ element, prop, list });
        for (const d of list) {
          if (marked.has(d)) continue;
          marked.add(d);
          mark(d.style, '--bv-trace-' + prop, d.id, d.style.getPropertyPriority(prop));
          if (d.conditional && !conditionalRules.has(d.id)) {
            conditionalRules.add(d.id);
            mark(d.style, '--bv-container-' + d.id, 'active');
          }
        }
      }
    }
    for (const { element, prop, list } of candidates) {
      const css = getComputedStyle(element);
      const winner = css.getPropertyValue('--bv-trace-' + prop).trim();
      const index = list.findIndex((d) => d.id === winner);
      if (index < 0 || index === list.length - 1) continue;
      const first = list[index];
      if (prop === 'display' && element.hidden && first.selector.startsWith('[hidden]')) continue;
      for (const later of list.slice(index + 1)) {
        if ((first.value === later.value && first.value) || first.selector === later.selector)
          continue;
        if (later.conditional && !css.getPropertyValue('--bv-container-' + later.id)) continue;
        const key = [first.id, later.id, prop].join('/');
        if (!samples.has(key))
          samples.set(key, {
            property: prop,
            winner: first.file + ' ' + first.selector,
            overridden: later.file + ' ' + later.selector,
            visible: element.checkVisibility({ opacityProperty: true, visibilityProperty: true }),
            computed: css.getPropertyValue(prop),
            element: element.localName + (element.id ? '#' + element.id : ''),
          });
      }
    }
    return [...samples.values()];
  } finally {
    for (const [style, key] of edits) style.removeProperty(key);
  }
}
