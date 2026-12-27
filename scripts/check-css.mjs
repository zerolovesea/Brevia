// 按页面检查实际共载的源码。不同窗口、媒体条件、层和状态可以有不同取值。
import { readdirSync, readFileSync } from 'node:fs';
import { posix, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import postcss from 'postcss';

process.chdir(fileURLToPath(new URL('..', import.meta.url)));
const sources = new Map();
const diagnostics = new Set();
const read = (file) => readFileSync(file, 'utf8');
function stylesheet(file) {
  if (file === 'frontend/styles.css') file = 'frontend/tailwind.css';
  if (!sources.has(file)) sources.set(file, postcss.parse(read(file), { from: file }));
  return sources.get(file);
}

function entry(file) {
  const html = read(file);
  const sheets = [];
  for (const match of html.matchAll(/<link\b[^>]*>|<style\b[^>]*>([\s\S]*?)<\/style>/gi)) {
    if (match[1] !== undefined) {
      const offset = html.slice(0, match.index).split('\n').length - 1;
      sheets.push(postcss.parse('\n'.repeat(offset) + match[1], { from: file }));
      continue;
    }
    const href = match[0].match(/\bhref=["']([^"'?#]+)/i)?.[1];
    if (!href?.endsWith('.css') || !match[0].includes('stylesheet')) continue;
    let path = posix.join(posix.dirname(file), href);
    if (href.startsWith('/frontend/')) path = href.slice(1);
    if (file === 'cloudflare/share/index.html' && href !== '/viewer.css') path = 'frontend' + href;
    sheets.push(stylesheet(path));
  }
  return sheets;
}

function conditions(node) {
  const path = [];
  for (let p = node.parent; p.type !== 'root'; p = p.parent) {
    if (p.type === 'atrule') path.unshift('@' + p.name + ' ' + p.params);
  }
  return path;
}

function selectorsFor(decl) {
  let selectors = ['&'];
  for (let node = decl.parent; node.type !== 'root'; node = node.parent) {
    if (node.type === 'atrule' && /keyframes$/.test(node.name)) return [];
    if (node.type === 'rule') {
      const parents = node.selectors;
      // 嵌套列表的 & 具有整个父列表的最高优先级。
      const parent = parents.length === 1 ? parents[0] : ':is(' + parents.join(', ') + ')';
      selectors = selectors.flatMap((s) =>
        s === '&'
          ? parents
          : [s.includes('&') ? s.replaceAll('&', () => parent) : parent + ' ' + s],
      );
    }
  }
  if (selectors[0] === '&') return [];
  return selectors.map((s) => s.trim().replace(/\s+/g, ' '));
}

function check(page, sheets) {
  const declarations = new Map();
  const animations = new Map();
  function remember(map, key, where) {
    if (map.has(key)) diagnostics.add(page + '  ' + key + '  ' + map.get(key) + ' → ' + where);
    map.set(key, where);
  }
  for (const sheet of sheets) {
    const file = relative(process.cwd(), sheet.source.input.from).replaceAll('\\', '/');
    const location = (node) => file + ':' + node.source.start.line;
    sheet.walkAtRules(/keyframes$/, (node) => {
      const key = [...conditions(node), node.name, node.params].join('  ');
      remember(animations, key, location(node));
    });
    sheet.walkDecls((decl) => {
      for (const selector of selectorsFor(decl)) {
        const key = [...conditions(decl), selector, decl.prop].join('  ');
        remember(declarations, key, location(decl));
        // 跨选择器的可见性还由桌面端到端测试逐个检查。
        if (page === 'frontend/index.html' && /\.window-actions\b/.test(selector)) {
          if (file !== 'frontend/desktop-shell.css') {
            diagnostics.add(location(decl) + ' 工具栏规则应归入 desktop-shell.css');
          }
          if (
            ['display:none', 'visibility:hidden', 'opacity:0', 'pointer-events:none'].includes(
              decl.prop + ':' + decl.value,
            )
          ) {
            diagnostics.add(location(decl) + ' 不允许隐藏窗口工具 ' + selector);
          }
        }
      }
    });
  }
}
const directories = ['frontend', 'frontend/assets', 'website', 'cloudflare/share', 'scripts/film'];
const files = directories.flatMap((dir) => readdirSync(dir).map((name) => dir + '/' + name));
const pages = files.filter((name) => name.endsWith('.html'));
const desktop = entry('frontend/index.html');
for (const page of pages) {
  const sheets = entry(page);
  if (page === 'website/app-motion.html') sheets.push(...desktop);
  if (page === 'website/product-motion.html') sheets.push(...entry('website/capsule-motion.js'));
  check(page, sheets);
}
for (const file of ['scripts/render-readme-demos.mjs', 'macos/backend/worker-exports.cjs'])
  check(file, entry(file));
for (const file of files) {
  if (file.endsWith('.css') && file !== 'frontend/styles.css' && !sources.has(file))
    diagnostics.add('样式表缺少检查入口 ' + file);
}
if (diagnostics.size) {
  console.error([...diagnostics].join('\n'));
  process.exitCode = 1;
} else
  console.log(
    'CSS 检查通过，覆盖 ' + sources.size + ' 份样式表和 ' + pages.length + ' 个 HTML 入口。',
  );
