/** 引文展示始终使用生成时的快照；只有后端确认了当前段落，才展示反向链接。 */
function transcriptEvidenceLinks(claims, accepted, historicalRows) {
  const history = historicalRows && new Map(historicalRows.map((row) => [row.segmentId, row]));
  const links = new Map();
  const seen = new Set();
  for (const [group, entries] of [
    ['summary', claims],
    ['notes', accepted],
  ]) {
    for (const claim of entries) {
      const segments = new Set();
      for (const src of claim.sources) {
        if (!history) {
          if (src.current_segment_id) segments.add(src.current_segment_id);
          continue;
        }
        const row = history.get(src.segment_id);
        if (
          row &&
          row.track === src.track &&
          row.text === src.text &&
          Math.round(row.startSeconds * 1000) === src.start_ms &&
          Math.round(row.endSeconds * 1000) === src.end_ms
        )
          segments.add(src.segment_id);
      }
      for (const id of segments) {
        const key = JSON.stringify([
          group,
          id,
          claim.kind,
          claim.kind === 'cause' ? claim.section : '',
          claim.text.normalize('NFKC').replace(/\s+/g, '').trim(),
        ]);
        if (seen.has(key)) continue;
        seen.add(key);
        const link = `<button type="button" class="evidence-backlink" data-evidence-back="${escapeHtml(claim.id)}" data-evidence-document="${group}" title="${escapeHtml(claim.text)}">${interfaceIcon('notebook')}<span>${escapeHtml(claim.text)}</span>${interfaceIcon('chevron-right')}</button>`;
        links.set(id, (links.get(id) || '') + link);
      }
    }
  }
  return links;
}
/** 同一毫秒只占一个刻度，纪要和笔记在预览中分别列出。 */
function playbackMarkerPoints(claims, accepted, summaryBody, durationMs) {
  if (!(durationMs > 0)) return [];
  const points = new Map();
  function add(kind, time, text) {
    if (!Number.isFinite(time) || time < 0 || time >= durationMs) return;
    if (!points.has(time)) points.set(time, {});
    const entries = (points.get(time)[kind] ??= new Set());
    if (text) entries.add(text);
  }
  for (const [kind, entries] of [
    ['summary', claims],
    ['notes', accepted],
  ]) {
    for (const claim of entries) {
      if (claim.detached || claim.status === 'pending') continue;
      for (const source of claim.sources || []) {
        if (source.seekable !== false) add(kind, source.start_ms, claim.text);
      }
    }
  }
  // 旧版纯 Markdown 纪要复用阅读区已经校验过的时间，预览取同一段正文。
  if (!claims.length && summaryBody) {
    for (const stamp of summaryBody.querySelectorAll('[data-summary-seek]')) {
      const line = stamp.closest?.('p,li,td,blockquote')?.cloneNode(true);
      line?.querySelectorAll('[data-summary-seek]').forEach((item) => item.remove());
      add('summary', Number(stamp.dataset.summarySeek) * 1000, line?.textContent.trim());
    }
  }
  return [...points]
    .sort(([a], [b]) => a - b)
    .map(([startMs, entries]) => {
      const point = { startMs };
      for (const [type, texts] of Object.entries(entries)) {
        const text = [...texts].join(' · ');
        point[type] = text.length > 120 ? text.slice(0, 120) + '…' : text;
      }
      return point;
    });
}

// 按实际点击区宽度与组中心比较，避免连续密集的引用把整条时间轴串成一组。
function groupPlaybackMarkers(points, maxMs, width) {
  const groups = [];
  if (!(width > 0 && maxMs > 0)) return groups;
  for (const point of points) {
    const last = groups.at(-1);
    if (!last || (point.startMs - last.center) * width >= 20 * maxMs) {
      groups.push({ center: point.startMs, items: [point] });
    } else {
      last.items.push(point);
      last.center = (last.items[0].startMs + point.startMs) / 2;
    }
  }
  return groups;
}

function renderPlaybackMarkers(groups, maxMs) {
  return groups
    .map(({ center, items }, index) => {
      const first = items[0];
      const grouped = items.length > 1;
      const types = ['summary', 'notes'].filter((type) => items.some((item) => type in item));
      const kind = types.length > 1 ? 'both' : types[0];
      const label = [formatMeetingTime(first.startMs)];
      const attributes = grouped
        ? [`data-marker-group="${index}" aria-haspopup="menu" aria-expanded="false"`]
        : ['data-tooltip'];
      if (grouped) label[0] += ` – ${formatMeetingTime(items.at(-1).startMs)}`;
      for (const type of types) {
        label.push(t(type === 'summary' ? '会议纪要' : 'AI 笔记'));
        if (grouped) continue;
        if (first[type]) label.push(first[type]);
        attributes.push(`data-${type}="${escapeHtml(first[type])}"`);
      }
      return `<button type="button" data-player-marker="${kind}" data-start-ms="${first.startMs}" ${attributes.join(' ')} aria-label="${escapeHtml(label.join(' · '))}" tabindex="${index ? -1 : 0}" style="left:${(100 * center) / maxMs}%"></button>`;
    })
    .join('');
}

function renderPlaybackPreview(
  { startMs, summary, notes },
  time = formatMeetingTime(Number(startMs)),
) {
  const section = (type, icon, label, text) =>
    text === undefined
      ? ''
      : `<section class="marker-${type}"><strong>${interfaceIcon(icon)}${escapeHtml(t(label))}</strong>${text ? `<p>${escapeHtml(text)}</p>` : ''}</section>`;
  return (
    `<time>${time}</time>` +
    section('summary', 'document', '会议纪要', summary) +
    section('notes', 'ai', 'AI 笔记', notes)
  );
}

function renderPlaybackMenu(items) {
  const times = items.map(({ startMs }) => formatMeetingTime(startMs));
  return items
    .map((point, index) => {
      let time = times[index];
      if (time === times[index - 1] || time === times[index + 1])
        time += '.' + String(point.startMs % 1000).padStart(3, '0');
      return `<button type="button" role="menuitem" tabindex="-1" data-marker-time="${point.startMs}">${renderPlaybackPreview(point, time)}</button>`;
    })
    .join('');
}

// 分享快照用空 ID 标记占位发言，桌面旧引文只保存了音轨和显示名。
function evidenceSpeakerName(source) {
  if (
    source.speaker === 'Unknown speaker' &&
    (source.speaker_id === '' ||
      source.speaker_id === source.speaker ||
      (source.speaker_id == null &&
        source.version === 'live' &&
        ['mix', 'system'].includes(source.track)))
  )
    return t('说话人');
  return formatSpeakerName(
    source.speaker_id ? { id: source.speaker_id, name: source.speaker } : source.speaker,
  );
}

const claimKindLabels = { decision: '决定', action: '待办', cause: '原因分析', conclusion: '结论' };
function renderEvidenceClaim(claim, accepted, branch = null, inline = false, readOnly = false) {
  if (claim.status === 'pending') {
    if (inline) return '';
    return `<details class="evidence-claim" data-ink="${Number(branch?.index || 0) % 4}"><summary><span class="claim-reading"><strong>${escapeHtml(claim.text)}</strong></span></summary><small>${escapeHtml(t('正在核对引用'))}</small></details>`;
  }
  const sourceLabel = { changed: '原文已变化', thin: '依据较少', missing: '缺少原文依据' }[
    claim.status
  ];
  const id = escapeHtml(claim.id);
  const first = claim.sources.find((source) => source.seekable !== false);
  const stamps =
    branch && claim.relation_id
      ? [
          ...new Set(
            claim.sources
              .filter((s) => s.seekable !== false)
              .map((s) => formatMeetingTime(s.start_ms)),
          ),
        ]
      : [];
  const tally = t('引用 {n} 段 · {c} 字')
    .replace('{n}', claim.sources.length)
    .replace('{c}', claim.source_chars ?? 0);
  const quoteRows = claim.sources
    .map((source, index) => {
      const time =
        readOnly || source.seekable === false
          ? ''
          : `<button type="button" data-play-evidence="${index}" aria-label="${escapeHtml(t('播放此段') + ' ' + formatMeetingTime(source.start_ms))}">${interfaceIcon('play')}${formatMeetingTime(source.start_ms)}</button>`;
      const locate =
        !inline && !readOnly && source.current_segment_id
          ? `<button class="evidence-locate" type="button" data-locate-evidence="${index}">${escapeHtml(t('逐字稿'))}${interfaceIcon('chevron-right')}</button>`
          : '';
      return `<blockquote><div>${time}<span>${escapeHtml(evidenceSpeakerName(source))}</span>${locate}</div><p>${escapeHtml(source.text)}</p></blockquote>`;
    })
    .join('');
  const history =
    claim.edited && claim.original_text !== claim.text
      ? `<p class="evidence-original"><b>${escapeHtml(t('生成时的结论'))}</b>${escapeHtml(claim.original_text)}</p>`
      : '';
  const edit =
    !readOnly && !accepted && !claim.detached
      ? `<button type="button" class="edit-evidence" data-edit-evidence data-tooltip aria-label="${escapeHtml(t('编辑'))}">${interfaceIcon('edit')}${inline ? '' : escapeHtml(t('编辑'))}</button>`
      : '';
  const layout = branch
    ? ` name="cause-${escapeHtml(branch.group)}" data-ink="${branch.index % 4}"`
    : '';
  let label = claim.text;
  if (branch && claim.section && !claim.relation_id && !readOnly) {
    const index = label.indexOf(claim.section);
    if (index >= 0) {
      const before = label.slice(0, index);
      const after = label.slice(index + claim.section.length);
      const follows = after.match(
        /^[，, ]*(?:因为|原因是|缘于|because(?: of)?|due to)\s*([^。，,；;.!?]+)/iu,
      );
      const precedes = before.match(
        /([^，,。；;：:.!?]+?)[，, ]*(?:导致|造成|致使|因此|从而|所以(?:嗯)?(?:导致)?|led to|resulted in|caused)[，, ]*$/iu,
      );
      const clause = before.match(/([^，,。；;：:.!?]+?)[，,]\s*$/u);
      const reason = follows?.[1] || precedes?.[1] || clause?.[1];
      if (reason) label = readableCauseLabel(reason);
    }
  }
  const overlay =
    inline && !readOnly ? ` popover="auto" role="dialog" aria-label="${escapeHtml(tally)}"` : '';
  const quotes = `<div class="evidence-quotes"${overlay}>${inline ? edit : ''}${history}${quoteRows}${inline ? '' : edit}</div>`;
  const compact = inline && first && !readOnly;
  const repeated = compact && claim.line?.includes(formatMeetingTime(first.start_ms));
  const times =
    stamps.length > 1
      ? stamps
          .slice(0, 3)
          .map((time) => `<time>${time}</time>`)
          .join('') +
        (stamps.length > 3 ? `<span aria-hidden="true">+${stamps.length - 3}</span>` : '')
      : first
        ? `<time${repeated ? ' class="sr-only"' : ''}>${formatMeetingTime(first.start_ms)}</time>`
        : '';
  const body = inline && !readOnly ? `<template>${quotes}</template>` : quotes;
  const stem = branch || inline ? '' : '<span class="claim-stem" aria-hidden="true"></span>';
  return `<details class="evidence-claim${inline ? ' evidence-inline' : ''}"${layout} data-evidence-id="${id}"${readOnly ? ' data-evidence-readonly' : ''} data-evidence-document="${accepted ? 'notes' : 'summary'}"><summary>${stem}<span class="claim-reading">${inline ? '' : `<strong>${escapeHtml(label)}</strong>`}<small title="${escapeHtml(tally)}">${compact || (branch && first) ? interfaceIcon('waveform') : ''}${times}${sourceLabel ? `<span class="source-status">${escapeHtml(t(sourceLabel))}</span>` : ''}${claim.sources.length ? (compact || (branch && first) ? '<span class="sr-only">' + escapeHtml(tally) + '</span>' : escapeHtml(tally)) : ''}${claim.detached || claim.edited ? `<span>${escapeHtml(t(claim.detached ? '与当前笔记待核对' : '已编辑'))}</span>` : ''}</small></span>${interfaceIcon('chevron-down')}</summary>${body}</details>`;
}

function causeScrollInset(rail) {
  const header = rail.querySelector('.cause-tree-heading');
  return header ? header.offsetHeight + 12 : 16;
}
// 使用实际排版后的端点。长段落换行、展开引文和窗口缩放都可能改变相邻分支的位置。
if (typeof customElements !== 'undefined') {
  customElements.define(
    'brevia-cause-tree',
    class extends HTMLElement {
      connectedCallback() {
        this.addEventListener('change', this.jumpToTopic);
        this.observer = new ResizeObserver(() => this.drawBranches());
        this.observer.observe(this);
        this.querySelectorAll('h3, h4, details, details > summary').forEach((node) =>
          this.observer.observe(node),
        );
      }
      disconnectedCallback() {
        this.removeEventListener('change', this.jumpToTopic);
        this.observer.disconnect();
      }
      jumpToTopic({ target }) {
        if (!target.matches('[data-cause-jump]') || !target.selectedIndex) return;
        const topic = this.querySelectorAll('.cause-tree-topic')[target.selectedIndex - 1];
        target.selectedIndex = 0;
        if (!topic) return;
        const scroller = this.closest('.detail-cause-scroll');
        const top = topic.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
        scroller.scrollTop += top - causeScrollInset(scroller);
        const heading = topic.querySelector('h4 button') || topic.querySelector('h4');
        if (heading.tagName === 'H4') heading.tabIndex = -1;
        heading.focus({ preventScroll: true });
      }
      drawBranches() {
        const bounds = this.getBoundingClientRect();
        if (!bounds.width) return;
        const heading = this.querySelector('h3').getBoundingClientRect();
        const curves = this.querySelectorAll('svg.cause-tree-links > g');
        const x = 8;
        const top =
          (this.querySelector('h4')?.getBoundingClientRect().top ?? heading.bottom) -
          bounds.top +
          10;
        let bottom = top;
        // 集中读取几何信息，再更新 SVG，避免每条分支都强制重新布局。
        const positions = [];
        this.querySelectorAll('.cause-tree-topic').forEach((topic) => {
          const subject = topic.querySelector('h4').getBoundingClientRect();
          topic.querySelectorAll('.evidence-claim > summary').forEach((summary) => {
            if (summary.closest('.cause-tree-more:not([open])')) {
              positions.push(null);
              return;
            }
            const card = summary.getBoundingClientRect();
            const endX = card.left - bounds.left;
            const endY = card.top + Math.min(card.height / 2, 18) - bounds.top;
            const y = Math.max(subject.bottom - bounds.top, endY - 18);
            positions.push({ endX, endY, y });
            bottom = Math.max(bottom, endY);
          });
        });
        positions.forEach((position, index) => {
          const curve = curves[index];
          curve.style.display = position ? '' : 'none';
          if (!position) return;
          const { endX, endY, y } = position;
          const midX = (x + endX) / 2;
          curve
            .querySelector('path')
            .setAttribute('d', `M ${x} ${y} C ${x} ${y + 16}, ${midX} ${endY}, ${endX} ${endY}`);
          const dot = curve.querySelector('circle');
          dot.setAttribute('cx', endX);
          dot.setAttribute('cy', endY);
        });
        this.querySelector('.cause-tree-spine').setAttribute('d', `M ${x} ${top} V ${bottom}`);
      }
    },
  );
}

function readableCauseLabel(text) {
  return (
    text
      .replace(/^(?:所以|然后|其实|目前就是)\s*/u, '')
      .replace(/可以看出来是|[嗯呃]+/gu, '')
      .replace(/是比较/gu, '较')
      .replace(/会比较/gu, '会较')
      .replace(/(\p{Script=Han}{2,4})较\1较/gu, '$1较')
      .replace(/(明显|大|小|低|高|差|好)的$/u, '$1')
      .trim() || text
  );
}
function renderCauseTree(groups, readOnly = false, navigation = false) {
  const title = t('原因分析');
  const name = `<h3>${escapeHtml(title)}</h3>`;
  let header = name;
  if (navigation && groups.length > 1) {
    const count = escapeHtml(t('{n} 个议题').replace('{n}', groups.length));
    const action = escapeHtml(t('跳转到议题'));
    const options = groups
      .map(({ label }, i) => `<option>${i + 1}. ${escapeHtml(label)}</option>`)
      .join('');
    header = `<div class="cause-tree-heading">${name}<label title="${action}">${count}${interfaceIcon('chevron-down')}<select data-cause-jump aria-label="${action}"><option disabled selected>${count}</option>${options}</select></label></div>`;
  }
  const topics = groups
    .map(({ label, items, section, chapter }, index) => {
      const branches = items.map((claim) =>
        renderEvidenceClaim(claim, false, { group: items[0].id, index }, false, readOnly),
      );
      const visible = branches.slice(0, 3).join('');
      const more =
        branches.length > 3
          ? `<details class="cause-tree-more" data-cause-more="more-${escapeHtml(items[0].id)}"><summary>${escapeHtml(t('更多'))} · ${branches.length - 3}</summary><div class="cause-tree-branches">${branches.slice(3).join('')}</div></details>`
          : '';
      const title = escapeHtml(
        items[0].relation_id || readOnly ? label : readableCauseLabel(label),
      );
      const heading =
        section === undefined
          ? title
          : `<button type="button" data-summary-section-link="${section}" title="${escapeHtml(t(items[0].kind === 'cause' ? '会议纪要' : '原因探讨') + ' · ' + chapter)}">${title}${interfaceIcon('chevron-right')}</button>`;
      return `<section class="cause-tree-topic" data-ink="${index % 4}"${section === undefined ? '' : ` data-cause-section="${section}"`}><h4>${heading}</h4><div class="cause-tree-branches">${visible}${more}</div></section>`;
    })
    .join('');
  const curves = groups
    .flatMap(({ items }, index) =>
      items.map(() => `<g data-ink="${index % 4}"><path/><circle r="2.5"/></g>`),
    )
    .join('');
  return `<section class="evidence-group evidence-cause-tree" aria-label="${escapeHtml(title)}"><brevia-cause-tree><svg class="cause-tree-links" aria-hidden="true"><path class="cause-tree-spine"/>${curves}</svg>${header}${topics}</brevia-cause-tree></section>`;
}
// 原因图与逐字稿回链共用后端核对过的关系。逐条筛选，其他分支失效不影响已有依据的原因。
function summaryReadingClaims(summary) {
  const claims = summary?.claims || [];
  if (!summary?.document) return claims;
  const relations = summary.document.causal_relations;
  const indexed = Array.isArray(relations)
    ? new Map(relations.map((link) => [link.id, link]))
    : null;
  const anchors = new Set(
    claims
      .filter((item) => item.kind !== 'cause' && item.line && !item.detached)
      .map((item) => item.id),
  );
  const seen = new Set();
  const reasons = new Set();
  return claims.filter((claim) => {
    if (claim.kind !== 'cause') return true;
    const link = indexed?.get(claim.relation_id);
    if (indexed && !link) return false;
    if (claim.detached) return true;
    if (
      !claim.relation_id ||
      (link?.fact_id && link.fact_id !== claim.anchor_id) ||
      (claim.anchor_id && !anchors.has(claim.anchor_id)) ||
      !claim.section?.trim() ||
      !claim.text?.trim() ||
      !claim.sources?.length ||
      !claim.sources.every((source) => source?.text?.trim()) ||
      claim.status === 'pending' ||
      claim.status === 'missing'
    )
      return false;
    const key = JSON.stringify([claim.anchor_id, claim.section, claim.text]);
    if (seen.has(claim.relation_id) || reasons.has(key)) return false;
    seen.add(claim.relation_id);
    reasons.add(key);
    return true;
  });
}
function causeChapterGroups(claims, markdown, preserveOrder = false) {
  const anchors = new Map(claims.filter((c) => c.line && !c.detached).map((c) => [c.id, c.line]));
  const chaptersByLine = new Map();
  const chaptersByCause = new Map();
  for (const section of summaryDocumentSections(markdown)) {
    const label = section.title.replace(/^[* ]+|[* ]+$/g, '');
    for (const line of section.lines) {
      const key = JSON.stringify([label, line]);
      chaptersByLine.set(line, chaptersByLine.has(line) ? null : section);
      chaptersByCause.set(key, chaptersByCause.has(key) ? null : section);
    }
  }
  const groups = new Map();
  for (const claim of claims.filter((item) => item.kind === 'cause' && !item.detached)) {
    // 相同原因行分属不同结果时，用结果标题定位对应小节。
    const chapter = claim.relation_id
      ? chaptersByLine.get(anchors.get(claim.anchor_id))
      : claim.line
        ? (chaptersByLine.get(claim.line) ??
          chaptersByCause.get(JSON.stringify([claim.section, claim.line])))
        : null;
    const label = claim.section || t('原因分析');
    const key = JSON.stringify([chapter?.id, label]);
    if (!groups.has(key))
      groups.set(key, { label, section: chapter?.id, chapter: chapter?.title, items: [] });
    const items = groups.get(key).items;
    if (
      !items.some(
        (item) =>
          item.text === claim.text &&
          item.line === claim.line &&
          JSON.stringify(item.sources) === JSON.stringify(claim.sources),
      )
    )
      items.push(claim);
  }
  if (preserveOrder) return [...groups.values()];
  return [...groups.values()].sort(
    (a, b) => Number(a.section ?? Infinity) - Number(b.section ?? Infinity) || 0,
  );
}
// 旧纪要可能只有“为什么”小节和带原话的普通结论。仅按原章节展示问答，
// 不篡改结论类型，也不将未核实的关系写回或导出为因果事实。
function discussionQuestions(claims, markdown, segments) {
  const { reasonQuestion, negative, uncertain } = BreviaSummaryRules;
  const sections = summaryDocumentSections(markdown).filter(({ title }) =>
    reasonQuestion.test(title.replace(/^[* ]+/, '')),
  );
  if (!sections.length) return [];
  // 精修可能只调整了时间边界。只接受同轨、文字唯一且时间重叠的原话，保留原快照与变化提示。
  let byText;
  const matchesCurrent = (source) => {
    if (!segments?.length || !source.text || !source.track) return false;
    if (source.current_segment_id) return true;
    if (!byText) {
      byText = new Map();
      for (const row of segments) {
        const key = JSON.stringify([row.track, row.text]);
        byText.set(key, byText.has(key) ? null : row);
      }
    }
    const row = byText.get(JSON.stringify([source.track, source.text]));
    return row && row.start_ms < source.end_ms && row.end_ms > source.start_ms;
  };
  const answers = new Map();
  for (const claim of claims) {
    if (
      claim.kind !== 'conclusion' ||
      claim.detached ||
      !claim.line ||
      !claim.sources?.length ||
      claim.status === 'missing' ||
      (claim.status === 'changed' && !claim.sources.every(matchesCurrent)) ||
      claim.status === 'pending'
    )
      continue;
    const qualified = uncertain.test(claim.text + claim.section);
    if (
      claim.sources.some(
        ({ text }) => negative.test(text) || (!qualified && uncertain.test(text)),
      ) ||
      claim.sources.every(({ text }) => /^[^。！？.!?؟]*[?？؟]\s*$/u.test(text))
    )
      continue;
    const key = JSON.stringify([claim.section || '', claim.line]);
    answers.set(key, answers.has(key) ? null : claim);
  }
  const groups = [];
  for (const section of sections) {
    const label = section.title.replace(/\s*〔[\d: ·]+〕$/u, '').replace(/^[* ]+|[* ]+$/g, '');
    const items = section.lines
      .slice(1)
      .map(
        (line) =>
          answers.get(JSON.stringify([label, line])) ?? answers.get(JSON.stringify(['', line])),
      )
      .filter(Boolean);
    if (items.length) groups.push({ label, section: section.id, chapter: label, items });
  }
  return groups;
}
function renderDetailCauseRail(claims, markdown, meetingId, segments, hasDocument = false) {
  if (!String(markdown || '').trim() || !claims.length) return '';
  const groups = claims.some((item) => item.kind === 'cause' && !item.detached)
    ? causeChapterGroups(claims, markdown, hasDocument?.attribution === 'issues')
    : [];
  const questions = !hasDocument
    ? discussionQuestions(claims, markdown, segments).filter(
        (question) => !groups.some((group) => group.section === question.section),
      )
    : [];
  if (!groups.length && !questions.length) return '';
  const title = t('原因分析');
  return `<aside class="detail-cause-rail" id="cause-rail" data-meeting-id="${escapeHtml(String(meetingId))}" aria-label="${escapeHtml(title)}"><div class="detail-cause-scroll">${renderCauseTree(groups.concat(questions), false, true)}</div></aside>`;
}
function syncEvidenceReading() {
  const preview = document.querySelector('#detail-view .summary-body');
  const rail = document.querySelector('#detail-view .detail-cause-scroll');
  if (!preview || !rail) return;
  let active;
  let initialized = false;
  const followChapter = (scroll) => {
    if (detailActiveTab !== 'summary' || !preview.isConnected) return;
    const top = preview.getBoundingClientRect().top;
    const sections = [...preview.querySelectorAll('[data-summary-section]')];
    const section =
      sections.findLast((item) => item.getBoundingClientRect().top <= top + 40) || sections[0];
    if (!section || active === section.dataset.summarySection) return;
    active = section.dataset.summarySection;
    rail
      .querySelectorAll('[data-cause-section]')
      .forEach((topic) =>
        topic.classList.toggle('is-reading', topic.dataset.causeSection === active),
      );
    const topic = rail.querySelector(`[data-cause-section="${active}"]`);
    if (topic && scroll)
      rail.scrollTo({
        top:
          rail.scrollTop +
          topic.getBoundingClientRect().top -
          rail.getBoundingClientRect().top -
          Math.max(causeScrollInset(rail), section.getBoundingClientRect().top - top),
      });
  };
  preview.onscroll = () => followChapter(initialized);
  // 刷新只恢复章节高亮，保留用户独立浏览原因图的位置。
  requestAnimationFrame(() => {
    followChapter(false);
    initialized = true;
  });
}
function renderClaimGroups(claims, accepted = false) {
  const groups = new Map();
  for (const claim of claims) {
    const label = accepted
      ? t('已采纳的 AI 笔记')
      : claim.section || t(claimKindLabels[claim.kind] || '结论');
    const key = (claim.kind === 'cause' ? 'cause:' : 'note:') + label;
    if (!groups.has(key)) groups.set(key, { label, causal: claim.kind === 'cause', items: [] });
    groups.get(key).items.push(claim);
  }
  const causes = accepted ? [] : [...groups.values()].filter((group) => group.causal);
  return (
    (causes.length ? renderCauseTree(causes) : '') +
    [...groups.values()]
      .filter((group) => accepted || !group.causal)
      .map(
        ({ label, items }) =>
          `<section class="evidence-group"><header>${interfaceIcon('notebook')}<h3>${escapeHtml(label)}</h3></header><div class="evidence-branches">${items.map((item) => renderEvidenceClaim(item, accepted)).join('')}</div></section>`,
      )
      .join('')
  );
}
function renderEvidenceNotebook(claims, markdown) {
  const occurrences = new Map();
  for (const { lines } of summaryDocumentSections(markdown))
    for (const line of lines) occurrences.set(line, (occurrences.get(line) || 0) + 1);
  const references = new Map();
  const history = [];
  for (const claim of claims) {
    if (claim.detached) history.push(claim);
    else if (claim.kind !== 'cause') {
      if (claim.line && occurrences.get(claim.line) === 1)
        references.set(
          claim.line,
          (references.get(claim.line) || '') + renderEvidenceClaim(claim, false, null, true),
        );
      else history.push(claim);
    }
  }
  const disclosure = (items, label) =>
    items.length
      ? `<details class="evidence-document"><summary>${interfaceIcon('notebook')}${escapeHtml(t(label))}${interfaceIcon('chevron-down')}</summary>${renderClaimGroups(items)}</details>`
      : '';
  return `<div class="evidence-notebook"><div class="summary-document">${renderSummaryDocument(
    markdown,
    references,
  )}</div>${disclosure(history, '生成时的结论')}</div>`;
}
function seekEvidence(source, play = false) {
  if (!source || source.seekable === false || !Number.isFinite(source.start_ms) || !playerAudio.src)
    return;
  const start = source.start_ms / 1000;
  if (start < 0 || (Number.isFinite(playerAudio.duration) && start > playerAudio.duration)) return;
  clearSegmentPlayback();
  playerAudio.currentTime = start;
  progress.value = start;
  renderPlayerTime();
  if (play)
    void playerAudio.play().catch((error) => {
      if (error.name !== 'AbortError') showToast(error.message, undefined, 'error');
    });
}
function editEvidenceClaim(claim, meetingId) {
  const dialog = document.createElement('dialog');
  dialog.className = 'claim-edit-dialog';
  dialog.setAttribute('aria-label', t('编辑结论'));
  dialog.innerHTML = `<form><label><strong>${escapeHtml(t('编辑结论'))}</strong><textarea required maxlength="4000" rows="4"></textarea></label><p role="alert" hidden></p><footer><button class="secondary" type="button">${escapeHtml(t('取消'))}</button><button class="primary-action" type="submit">${escapeHtml(t('保存'))}</button></footer></form>`;
  const input = dialog.querySelector('textarea');
  input.value = claim.text;
  document.body.append(dialog);
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  dialog.querySelector('button[type="button"]').onclick = () => dialog.close();
  dialog.addEventListener('cancel', (event) => {
    if (input.disabled) event.preventDefault();
  });
  dialog.querySelector('form').onsubmit = async (event) => {
    event.preventDefault();
    const text = input.value.trim().replace(/\s*[\r\n]+\s*/g, ' ');
    if (!text || input.disabled) return;
    if (text === claim.text) return dialog.close();
    const controls = [...dialog.querySelectorAll('button, textarea')];
    controls.forEach((control) => (control.disabled = true));
    try {
      await window.brevia.summary.save({
        meeting_id: meetingId,
        claim_id: claim.id,
        expected_text: claim.text,
        text,
      });
      const meeting = await window.brevia.meeting.get({ meeting_id: meetingId });
      if (currentMeetingDetail?.id === meetingId) applyBackendDetail(meeting);
      dialog.close();
    } catch (error) {
      const message = dialog.querySelector('[role="alert"]');
      message.textContent = userFacingError(error.detail || error.message);
      message.hidden = false;
      controls.forEach((control) => (control.disabled = false));
    }
  };
  dialog.showModal();
  input.focus();
}
// 纪要行内引用留在原节点下，借浏览器顶层展示，列表和表格的排版不随展开改变。
function showQuotePopover(card, quotes) {
  const trigger = card.querySelector('summary');
  const body = card.closest('.summary-body');
  if (!body || !trigger.getClientRects().length) {
    card.open = false;
    return;
  }
  const place = () => {
    if (!quotes.matches(':popover-open')) return resize.disconnect();
    const anchor = trigger.getBoundingClientRect();
    const bounds = body.getBoundingClientRect();
    if (!anchor.width || anchor.bottom <= bounds.top || anchor.top >= bounds.bottom)
      return quotes.hidePopover();
    const below = innerHeight - anchor.bottom;
    const width = Math.min(520, bounds.width - 24, innerWidth - 16);
    const left = Math.max(
      bounds.left + 12,
      Math.min(anchor.left - width / 2, bounds.right - width - 12),
    );
    quotes.style.width = width + 'px';
    quotes.style.maxHeight = Math.min(innerHeight * 0.64, Math.max(anchor.top, below) - 14) + 'px';
    positionFloating(quotes, { left, top: anchor.top - 2, bottom: anchor.bottom + 2 }, [
      'bottom-start',
      'top-start',
    ]);
  };
  const resize = new ResizeObserver(place);
  // 从逐字稿回跳时，定位章节触发的 scroll 可能晚于浮层显示。
  const initialScrollTop = body.scrollTop;
  const dismiss = () => {
    if (body.scrollTop !== initialScrollTop && quotes.matches(':popover-open'))
      quotes.hidePopover();
  };
  quotes.onbeforetoggle = (event) => {
    if (event.newState !== 'closed') return;
    resize.disconnect();
    body.removeEventListener('scroll', dismiss);
  };
  // 同一引用被再次点击时，浏览器先关闭浮层，再执行 summary 的默认切换。
  quotes.ontoggle = (event) => {
    if (event.newState === 'closed') card.open = false;
  };
  quotes.showPopover({ source: trigger });
  quotes.scrollTop = 0;
  place();
  if (!quotes.matches(':popover-open')) return;
  for (const element of [trigger, body, document.documentElement]) resize.observe(element);
  body.addEventListener('scroll', dismiss, { passive: true });
}
function mountInlineQuote(card) {
  const template = card.querySelector(':scope > template');
  if (template) template.replaceWith(template.content);
  if (!card.closest('#desktop-app #detail-view') || card.hasAttribute('data-evidence-readonly'))
    return;
  const quotes = card.querySelector('.evidence-quotes');
  if (!quotes || quotes.dataset.mounted) return;
  quotes.dataset.mounted = 'true';
  const claims =
    card.dataset.evidenceDocument === 'notes'
      ? uiData.detail.acceptedClaims
      : uiData.detail.summary?.claims;
  const claim = claims?.find((item) => item.id === card.dataset.evidenceId);
  if (!claim) return;
  quotes.insertAdjacentHTML(
    'afterbegin',
    `<button type="button" class="quote-close icon-button" aria-label="${escapeHtml(t('关闭'))}">${interfaceIcon('close')}</button>`,
  );
  quotes.firstElementChild.addEventListener('click', () => {
    if (quotes.matches(':popover-open')) quotes.hidePopover();
    card.open = false;
    card.querySelector('summary').focus({ preventScroll: true });
  });
  for (const button of quotes.querySelectorAll('[data-play-evidence]')) {
    const index = Number(button.dataset.playEvidence);
    const source = claim.sources[index];
    if (!(Number(source?.end_ms) > Number(source?.start_ms))) continue;
    const time = document.createElement('time');
    time.textContent = formatMeetingTime(source.start_ms);
    const block = button.closest('blockquote');
    button.replaceWith(time);
    const player = document.createElement('div');
    player.className = 'quote-playback';
    Object.assign(player.dataset, {
      clip: 'quote:' + claim.id + ':' + index,
      start: source.start_ms,
      end: source.end_ms,
    });
    button.innerHTML = interfaceIcon('play');
    player.append(button);
    player.insertAdjacentHTML(
      'beforeend',
      `<div class="home-wave" aria-hidden="true">${playbackWave(card.closest('brevia-cause-tree') ? 42 : 120)}</div>`,
    );
    block.append(player);
  }
}
document.addEventListener(
  'toggle',
  (event) => {
    const card = event.target;
    if (!card.matches?.('#desktop-app #detail-view .evidence-claim:not([data-evidence-readonly])'))
      return;
    if (!card.open) {
      card.querySelector('.evidence-quotes:popover-open')?.hidePopover();
      return;
    }
    mountInlineQuote(card);
    const quotes = card.querySelector('.evidence-quotes');
    if (quotes?.popover) showQuotePopover(card, quotes);
    if (quotes) BreviaMotion.enter(quotes, quotes.popover ? 'menu' : 'disclosure');
    syncQuotePlayback();
  },
  true,
);
document.addEventListener('click', (event) => {
  const disclosure = event.target.closest('#desktop-app #detail-view .evidence-claim > summary');
  if (disclosure && !disclosure.parentElement.open) mountInlineQuote(disclosure.parentElement);
  const timestamp = event.target.closest('[data-summary-seek]');
  if (timestamp)
    return seekEvidence({ start_ms: Number(timestamp.dataset.summarySeek) * 1000 }, true);
  const sectionLink = event.target.closest('[data-summary-section-link]');
  if (sectionLink) {
    if (uiData.detail.summaryEditing) return showToast(t('请先保存或取消当前编辑'));
    if (!switchDetailDocument('summary')) return;
    const section = document.querySelector(
      `[data-summary-section="${CSS.escape(sectionLink.dataset.summarySectionLink)}"]`,
    );
    section?.scrollIntoView({ block: 'start' });
    section?.focus({ preventScroll: true });
    return;
  }
  const back = event.target.closest('[data-evidence-back]');
  if (back) {
    const card = document.querySelector(
      `[data-evidence-document="${CSS.escape(back.dataset.evidenceDocument)}"][data-evidence-id="${CSS.escape(back.dataset.evidenceBack)}"]`,
    );
    if (
      !card?.closest('.detail-cause-rail') &&
      !switchDetailDocument(back.dataset.evidenceDocument)
    )
      return;
    if (card) {
      const disclosure = card.closest('.evidence-document, .cause-tree-more');
      if (disclosure) disclosure.open = true;
      card.open = true;
      card.querySelector('summary').scrollIntoView({ block: 'center' });
      card.querySelector('summary').focus({ preventScroll: true });
    }
    return;
  }
  const card = event.target.closest('[data-evidence-id]');
  if (!card || card.hasAttribute('data-evidence-readonly')) return;
  // Opening a citation is a reading action. Only playback and locate controls seek audio.
  if (!event.target.closest('[data-edit-evidence], [data-play-evidence], [data-locate-evidence]'))
    return;
  const claims =
    card.dataset.evidenceDocument === 'notes'
      ? uiData.detail.acceptedClaims
      : uiData.detail.summary?.claims;
  const claim = claims?.find((item) => item.id === card.dataset.evidenceId);
  if (!claim) return;
  if (event.target.closest('[data-edit-evidence]'))
    return editEvidenceClaim(claim, currentMeetingDetail.id);
  const locate = event.target.closest('[data-locate-evidence]');
  if (locate) {
    const source = claim.sources[Number(locate.dataset.locateEvidence)];
    if (!source?.current_segment_id) return;
    if (uiData.detail.transcriptEditing) return showToast(t('请先保存或取消当前编辑'));
    if (!switchDetailDocument('transcript')) return;
    uiData.detail.transcriptSearch = '';
    uiData.detail.transcriptSpeaker = '';
    uiData.detail.transcriptVersion = uiData.detail.hasRefined ? 'refined' : 'original';
    renderMeetingDetail();
    const segment = document.querySelector(
      `.transcript-body [data-segment-id="${CSS.escape(source.current_segment_id)}"]`,
    );
    revealTranscriptRow(segment)?.scrollIntoView({ block: 'center', behavior: 'instant' });
    segment
      ?.querySelector(
        `[data-evidence-back="${CSS.escape(claim.id)}"][data-evidence-document="${CSS.escape(card.dataset.evidenceDocument)}"]`,
      )
      ?.focus({ preventScroll: true });
    seekEvidence(source);
    return;
  }
  const play = event.target.closest('[data-play-evidence]');
  if (play) {
    const source = claim.sources[Number(play.dataset.playEvidence)];
    const clip = play.closest('.quote-playback')?.dataset.clip;
    if (clip) void playTranscriptSegment(currentMeetingDetail.id, clip, source);
    else seekEvidence(source, true);
  }
});

document.addEventListener('change', async (event) => {
  const input = event.target.closest('[data-review-date]');
  if (!input || !input.validity.valid || !currentMeetingDetail) return;
  const id = currentMeetingDetail.id;
  input.disabled = true;
  try {
    await window.brevia.meeting.update({
      meeting_id: id,
      updates: { meeting_date: input.value || null },
    });
    const refreshed = await window.brevia.meeting.get({ meeting_id: id });
    if (currentMeetingDetail?.id === id) applyBackendDetail(refreshed);
  } catch (error) {
    if (input.isConnected) {
      input.disabled = false;
      input.value = currentMeetingDetail?.meeting_date || '';
    }
    showToast(userFacingError(error.detail || error.message), undefined, 'error');
  }
});

function liveEvidenceSegment(source) {
  const row = liveSegmentData.get(source.segment_id);
  const element = liveSegments.get(source.segment_id);
  if (
    !element?.isConnected ||
    !row ||
    row.text !== source.text ||
    row.track !== source.track ||
    row.start_ms !== source.start_ms ||
    row.end_ms !== source.end_ms ||
    element.querySelector('.segment-text-input')
  )
    return null;
  return element;
}

// 实时页只展示推理时的快照。相同秒数可能有多条字幕，不能只按时间回查。
function openLiveNoteEvidence(claims, title) {
  const meetingId = breviaClient?.state.meeting?.id;
  if (!meetingActive || !meetingId || !claims.length) return;
  const dialog = document.createElement('dialog');
  dialog.dataset.liveNoteDialog = '';
  dialog.className = 'claim-edit-dialog';
  dialog.setAttribute('aria-label', title);
  const sources = [];
  const sections = claims.map((claim) => {
    const quotes = (claim.sources || [])
      .map((source) => {
        const index = sources.push(source) - 1;
        const stamp =
          source.seekable !== false && Number.isFinite(source.start_ms)
            ? `<time>${formatMeetingTime(source.start_ms)}</time>`
            : '';
        const locate = liveEvidenceSegment(source)
          ? `<button type="button" class="evidence-locate" data-live-locate="${index}">${escapeHtml(t('逐字稿'))}${interfaceIcon('chevron-right')}</button>`
          : '';
        return `<blockquote><div>${stamp}<span>${escapeHtml(evidenceSpeakerName(source))}</span>${locate}</div><p>${escapeHtml(source.text)}</p></blockquote>`;
      })
      .join('');
    return `<section><h3>${escapeHtml(claim.text)}</h3>${claim.detached ? `<small>${escapeHtml(t('与当前笔记待核对'))}</small>` : ''}<div class="evidence-quotes">${quotes || escapeHtml(t('缺少原文依据'))}</div></section>`;
  });
  dialog.innerHTML = `<header><h2>${escapeHtml(title)}</h2><form method="dialog"><button class="icon-button" aria-label="${escapeHtml(t('关闭'))}">${interfaceIcon('close')}</button></form></header>${sections.join('')}`;
  dialog.addEventListener('click', (event) => {
    const button = event.target.closest('[data-live-locate]');
    if (!button || breviaClient?.state.meeting?.id !== meetingId) return;
    const row = liveEvidenceSegment(sources[Number(button.dataset.liveLocate)]);
    if (!row) {
      button.replaceWith(document.createTextNode(t('原文已变化')));
      return;
    }
    dialog.close();
    followLiveTranscript = false;
    const toggle = document.querySelector('[data-live-transcript-toggle]');
    if (toggle.getAttribute('aria-expanded') === 'false') toggle.click();
    row.tabIndex = -1;
    row.focus({ preventScroll: true });
    row.scrollIntoView({ block: 'center' });
  });
  clearTimeout(aiSuggestionAutoFadeTimer);
  dialog.addEventListener(
    'close',
    () => {
      dialog.remove();
      if (latestAiSuggestion && meetingActive) scheduleAiSuggestionAutoFade();
    },
    { once: true },
  );
  document.body.append(dialog);
  dialog.showModal();
}
