const { randomUUID } = require('node:crypto');
const { reasonQuestion, negative, uncertain } = require('../../frontend/summary-rules.js');
function splitLines(text) {
  const lines = text.split(/\r\n|[\n\r\v\f\x1c-\x1e\x85\u2028\u2029]/);
  if (lines.at(-1) === '') lines.pop();
  return lines;
}
const MARK = /\[\[(conclusion|decision|action|cause):([^\]\n]*)\]\]/g;
const CAUSE = /因为|原因(?:是|在于)|\bbecause\b|\bdue to\b/i;
const clock = (ms) =>
  [Math.floor(ms / 60000), Math.floor(ms / 1000) % 60]
    .map((n) => String(n).padStart(2, '0'))
    .join(':');
function confirmedDate(value) {
  if (value == null || value === '') return null;
  if (
    typeof value !== 'string' ||
    Number(value.slice(0, 4)) < 1 ||
    !/^\d{4}-\d\d-\d\d$/.test(value) ||
    !Number.isFinite(Date.parse(value)) ||
    new Date(value).toISOString().slice(0, 10) !== value
  )
    throw new Error('Invalid meeting date');
  return value;
}
function annotateDates(text, meetingDate, expansions) {
  if (!meetingDate) return text;
  const base = new Date(confirmedDate(meetingDate));
  const offsets = {
    今天: 0,
    明天: 1,
    后天: 2,
    大后天: 3,
    昨天: -1,
    前天: -2,
    大前天: -3,
    today: 0,
    tomorrow: 1,
    yesterday: -1,
    'the day after tomorrow': 2,
    'the day before yesterday': -2,
  };
  const days = 'monday tuesday wednesday thursday friday saturday sunday'.split(' ');
  const pattern =
    /(?:本|这|下下|下|上)(?:周|星期)[一二三四五六日天]|大后天|大前天|(?<![大昨明前后])(?:今天|明天|后天|昨天|前天)|\b(?:the day after tomorrow|the day before yesterday|tomorrow|today|yesterday|(?:next|this|last) (?:monday|tuesday|wednesday|thursday|friday|saturday|sunday))\b/gi;
  return text.replace(pattern, (term) => {
    let offset = offsets[term.toLowerCase()];
    const english = /^[\x00-\x7F]*$/.test(term);
    if (offset === undefined) {
      let weeks, day;
      if (english) {
        const [week, weekday] = term.toLowerCase().split(' ');
        weeks = { this: 0, last: -1, next: 1 }[week];
        day = days.indexOf(weekday);
      } else {
        weeks = term.startsWith('下下') ? 2 : { 本: 0, 这: 0, 下: 1, 上: -1 }[term[0]];
        day = '一二三四五六日'.indexOf(term.at(-1).replace('天', '日'));
      }
      offset = weeks * 7 + day - ((base.getUTCDay() + 6) % 7);
    }
    const date = new Date(base.getTime() + offset * 86400000);
    if (date.getUTCFullYear() < 1 || date.getUTCFullYear() > 9999) return term;
    const year =
      date.getUTCFullYear() === base.getUTCFullYear() ? '' : `${date.getUTCFullYear()} 年 `;
    const expanded = english
      ? `${term} (${date.toISOString().slice(0, 10)})`
      : `${term}（${year}${date.getUTCMonth() + 1} 月 ${date.getUTCDate()} 日）`;
    expansions?.set(expanded, term);
    return expanded;
  });
}
function snapshot(row, seekable = true) {
  return {
    segment_id: row.id || row.segment_id,
    text: row.text,
    speaker: row.speaker_name || row.speaker || '',
    start_ms: row.start_ms,
    end_ms: row.end_ms ?? row.start_ms,
    track: row.track || 'mic',
    version: row.version || 'live',
    revision: row.revision || 0,
    seekable,
  };
}
function claimRecord(text, kind, sources, section = '', id) {
  return {
    id: id || randomUUID(),
    kind,
    text,
    original_text: text,
    section,
    sources,
    edited: false,
  };
}
function restrictSources(markdown, allowed) {
  const set = new Set(allowed);
  return markdown.replace(
    MARK,
    (_, kind, ids) =>
      `[[${kind}:${ids
        .split(',')
        .map((s) => s.trim())
        .filter((s) => set.has(s))
        .join(',')}]]`,
  );
}
// Match reason and outcome on their respective sides of a spoken causal connection.
const causalLink =
  /导致|造成|致使|因此|从而|所以(?:嗯)?(?:导致)?|因为|(?:是)?由于|原因是|缘于|のため|によって|때문에|из-за|поэтому|привело к|\b(?:because(?: of)?|due to|led to|resulted in|therefore|caused|debido a|por eso|provocó|à cause de|entraîné|car|deshalb|wegen|verursachte)\b|(?<!\p{L})(?:بسبب|لأن|أدى إلى|نتج عنه|لذلك)(?!\p{L})/iu;
const reverseLink =
  /因为|(?:是)?由于|原因是|缘于|because|due to|debido a|à cause de|car|wegen|из-за|بسبب|لأن/iu;
// 同一发言的因果连接词可能落在下一条字幕开头。只合并相邻、同轨且间隔很短的已引原话。
function continuousSpeech(previous, current) {
  const gap = current.start_ms - previous.end_ms;
  return (
    gap >= 0 &&
    gap <= 1500 &&
    Boolean(previous.speaker) &&
    previous.speaker === current.speaker &&
    current.track === previous.track &&
    current.speaker_name !== 'Unknown speaker' &&
    previous.speaker_name !== 'Unknown speaker'
  );
}

function linkedSpeech(sources, references, segments) {
  const linked = [];
  for (let i = 1; i < references.length; i++) {
    const index = Number(references[i].slice(1)) - 1;
    if (references[i - 1] !== 'S' + index) continue;
    const previous = segments[index - 1],
      current = segments[index];
    if (
      !continuousSpeech(previous, current) ||
      !/^(?:因为|由于|所以|因此|从而|导致|这就导致|because\b|therefore\b|due to\b)/iu.test(
        current.text.trim(),
      )
    )
      continue;
    linked.push({ text: previous.text.trim() + ' ' + current.text.trim() });
  }
  return linked.length ? sources.concat(linked) : sources;
}
function supportedRelation(statement, heading, sources, marked) {
  const split = (text) => {
    const pairs = [];
    for (const link of text.matchAll(new RegExp(causalLink, 'giu'))) {
      const left = text
        .slice(0, link.index)
        .replace(/[，,،\s]+$/gu, '')
        .split(/[：:。，,،；;؛！？.!?؟]/u)
        .at(-1)
        .trim();
      const right = text
        .slice(link.index + link[0].length)
        .split(/[。，,،；;؛！？.!?؟]/u)[0]
        .trim();
      if (!left || !right || /(?:一开始|当时|之前|之后|的时候)$/u.test(left)) continue;
      const outcome = left
        .replace(/^.{1,12}(?:指出|表示|提到|认为)[，：:]?/u, '')
        .replace(/的?(?:主要|直接|根本)$/u, '');
      if (reverseLink.test(link[0])) {
        if (outcome) pairs.push([right, outcome]);
      } else {
        pairs.push([left, right]);
      }
    }
    return pairs;
  };
  const outcomeHeading = heading.replace(reasonQuestion, '');
  const pairs = split(statement);
  const useHeading = marked && !pairs.length;
  if (useHeading) {
    const clauses = statement.replace(/[。.!\s]+$/gu, '').split(/[，,；;]/u);
    if (
      clauses.length > 1 &&
      clauses.length <= 3 &&
      sources.some((source) => /导致|造成|致使|led to|resulted in|caused/iu.test(source.text))
    )
      pairs.push(clauses.slice(-2));
    pairs.push([statement, heading]);
  }
  if (!pairs.length) return;
  const normalize = (value) =>
    value
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, '');
  const anchored = (phrase, speech) => {
    const target = normalize(speech);
    const tokens =
      phrase.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]+|[\p{L}\p{N}]+/gu) || [];
    const anchors = tokens.flatMap((word) =>
      /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(word)
        ? Array.from(word.matchAll(/(?=(..))/gu), (m) => m[1])
        : word.length >= 3 && !/^(the|and|for|that|was|with|this|are)$/i.test(word)
          ? [word]
          : [],
    );
    return (
      anchors.length &&
      anchors.filter((word) => target.includes(normalize(word))).length >=
        Math.min(3, Math.max(1, Math.floor(anchors.length * 0.6)))
    );
  };
  if (useHeading) {
    const attributed = statement.match(/^(?:因为|由于)([^，,。]{2,})[，,]/u)?.[1];
    if (attributed) {
      const predicate = (value) => normalize(value).replace(/比较|相对|较为|较/gu, '');
      if (
        predicate(attributed).length >= 4 &&
        (predicate(heading).endsWith(predicate(attributed)) ||
          (predicate(heading).slice(-3) === predicate(attributed).slice(-3) &&
            anchored(attributed, heading) &&
            anchored(heading, attributed)))
      )
        return;
      const subject = attributed.match(
        /^([\p{L}]{2,6})(?:太|过于|非常|特别|十分)[\p{L}]{1,2}$/u,
      )?.[1];
      if (
        sources.every((source) => !anchored(attributed, source.text)) ||
        (subject && sources.every((source) => !normalize(source.text).includes(normalize(subject))))
      )
        return;
    }
  }
  // A speaker can finish the outcome, pause, then explain it with “因为…”.
  if (useHeading) {
    for (const source of sources) {
      const sentences = source.text.match(/[^。！？.!?؟]+[。！？.!?؟]?/gu) || [];
      for (let i = 0; i < sentences.length; i++) {
        const sentence = sentences[i];
        const previous = sentences[i - 1];
        for (const connector of sentence.matchAll(new RegExp(causalLink, 'giu'))) {
          const prefix = sentence.slice(0, connector.index);
          const before = /[\p{L}\p{N}]/u.test(prefix.replace(/可能|也许|[嗯呃啊哦]/gu, ''))
            ? prefix
            : previous;
          if (!before || /[？?؟]/u.test(before + sentence)) continue;
          const after = sentence.slice(connector.index + connector[0].length);
          const near = (value, end) => {
            const clauses = value
              .split(/[，,،；;؛]/u)
              .map((item) => item.trim())
              .filter(Boolean);
            return (end ? clauses.slice(-2) : clauses.slice(0, 2)).join(' ');
          };
          const [reason, outcome] = reverseLink.test(connector[0])
            ? [near(after, false), near(before, true)]
            : [near(before, true), near(after, false)];
          if (
            negative.test(before + sentence) ||
            (uncertain.test(before + sentence) && !uncertain.test(statement + heading))
          )
            continue;
          const ownPair = pairs.filter((pair) => pair[0] !== statement || pair[1] !== heading);
          if (
            ownPair.length &&
            ownPair.every((pair) => !anchored(heading, pair[1]) || !anchored(pair[1], outcome))
          )
            continue;
          if (
            anchored(statement.replace(causalLink, ''), reason) &&
            anchored(outcomeHeading.replace(causalLink, ''), outcome) &&
            !(anchored(statement, outcome) && anchored(outcomeHeading, reason))
          )
            return heading.replace(/^(?:导致|造成|致使|因为)\s*/u, '') || heading;
        }
      }
    }
  }
  for (const source of sources) {
    for (const match of source.text.matchAll(/[^。！？.!?؟]+[。！？.!?؟]?/gu)) {
      const sentence = match[0];
      if (/[？?؟]$/.test(sentence) || negative.test(sentence) || negative.test(statement)) continue;
      const quoted = statement.trim() === source.text.trim();
      if (quoted && /我在想|是否|是不是|怀疑|不知道/u.test(sentence)) continue;
      const evidence = split(sentence);
      if (quoted) {
        const verified = [
          ...sentence.matchAll(
            /([^，,。！？.!?；;]{4,})[，,]?\s*(?:所以)?(?:嗯)?(?:导致|造成|致使)([^，,。！？.!?；;]{3,})/gu,
          ),
        ].find(
          (m) =>
            !/^(?:一个|这个|一些)?(?:问题|情况)[。！]?$/u.test(m[2].trim()) &&
            m[1].replace(/[嗯啊呃，,\s]/gu, '').length >= 4,
        );
        if (verified) return verified[2].trim();
        if (/\p{Script=Han}/u.test(sentence)) continue;
      }
      const pair = pairs.find((item) =>
        evidence.some((sides) => item.every((side, i) => anchored(side, sides[i]))),
      );
      if (!pair) continue;
      if (
        evidence.some(
          (sides) =>
            uncertain.test(sides.join(' ')) && pair.every((side, i) => anchored(side, sides[i])),
        ) &&
        !uncertain.test(pair.join(' '))
      )
        continue;
      if (pair[0] === pair[1]) continue;
      return pair[1].replace(/^[\s，,:：]+|[。.,，\s]+$/gu, '');
    }
  }
}
function parseClaims(markdown, segments, seekable = true, { verifyRelations = false } = {}) {
  const output = [],
    claims = [],
    byLabel = new Map(segments.map((s, i) => ['S' + (i + 1), s]));
  let section = '',
    fence = '';
  const lines = splitLines(markdown);
  for (const [index, original] of lines.entries()) {
    const stripped = original.trim(),
      delimiter = stripped.match(/^(`{3,}|~{3,})/);
    if (fence) {
      if (stripped.startsWith(fence) && [...stripped].every((c) => c === fence[0])) fence = '';
      output.push(original);
      continue;
    }
    if (delimiter) {
      fence = delimiter[1];
      output.push(original);
      continue;
    }
    const heading = /^#{1,6}\s+/.exec(stripped);
    if (heading) {
      section = stripped
        .replace(MARK, '')
        .slice(heading[0].length)
        .trim()
        .replace(/^[* ]+|[* ]+$/g, '');
      if (!original.match(MARK)) {
        output.push(original);
        continue;
      }
    }
    const table = stripped.startsWith('|'),
      next = (lines[index + 1] || '').trim();
    if (
      !/[\p{L}\p{N}]/u.test(stripped) ||
      (table && next.startsWith('|') && /^[| :\-]+$/.test(next)) ||
      ['（分段纪要过长，已截断）', '(partial summaries truncated)'].includes(stripped) ||
      /^(<!--|!\[|\[\^)/.test(stripped)
    ) {
      output.push(original.match(MARK) ? original.replace(MARK, '').trimEnd() : original);
      continue;
    }
    const marks = [...original.matchAll(MARK)];
    let cleaned = original.replace(MARK, '').trimEnd();
    let prefix = (cleaned.match(/^\s*(?:#{1,6}\s+|[-*+]\s+|\d+[.)]\s+)/) || [''])[0],
      text = cleaned.slice(prefix.length).trim(),
      tableEnd = '';
    if (table && text.endsWith('|')) {
      prefix = cleaned.slice(0, cleaned.indexOf('|') + 1);
      text = text.replace(/^\|+|\|+$/g, '').trim();
      tableEnd = ' |';
      cleaned = prefix + ' ' + text;
      prefix += ' ';
    }
    if (!text) continue;
    const references = [
      ...new Set(
        marks.flatMap((m) => m[2].split(',').map((s) => s.trim())).filter((s) => byLabel.has(s)),
      ),
    ];
    const sources = references.map((s) => snapshot(byLabel.get(s), seekable));
    const stamps = [...new Set(sources.filter((s) => s.seekable).map((s) => clock(s.start_ms)))];
    const suffix = (stamps.length ? ' 〔' + stamps.join(' · ') + '〕' : '') + tableEnd;
    let kind = marks[0]?.[1] || (table ? 'action' : 'conclusion'),
      problem = section;
    const cause = text.match(CAUSE);
    if (
      !verifyRelations &&
      kind === 'conclusion' &&
      cause &&
      sources.some((s) => CAUSE.test(s.text))
    ) {
      kind = 'cause';
      problem =
        text
          .slice(0, cause.index)
          .split('：')
          .at(-1)
          .replace(/^[ ：:，,。.]+|[ ：:，,。.]+$/g, '') || section;
    }
    if (verifyRelations && ['cause', 'conclusion'].includes(kind)) {
      const marked = Boolean(section) && (kind === 'cause' || reasonQuestion.test(section));
      const result = supportedRelation(
        text,
        section,
        linkedSpeech(sources, references, segments),
        marked,
      );
      if (result) {
        kind = 'cause';
        problem = result.split(/[,，；;]\s*(?:并且|并按|同时|另有|also\b)/iu)[0];
        const contrasted = problem.match(/[,，]\s*(?:但|但是|然而)(.{3,})$/u);
        if (
          contrasted &&
          sources.some((source) => source.text.includes(contrasted[1].replace(/了$/, '')))
        )
          problem = contrasted[1];
      } else {
        kind = 'conclusion';
      }
    }
    const line = cleaned + suffix;
    claims.push({ ...claimRecord(text, kind, sources, problem), line, prefix, suffix });
    output.push(line);
  }
  return [output.join('\n'), claims];
}
function claimLineIndex(lines, claim, claims) {
  const first = lines.indexOf(claim.line);
  if (first < 0) return -1;
  const sharedSection =
    claim.section &&
    claims.some((other) => other.section !== claim.section && other.line === claim.line);
  if (!sharedSection && first === lines.lastIndexOf(claim.line)) return first;
  if (!claim.section) return -1;

  // 同一行可能同时出现在结论与议题中。只在原小节内有唯一命中时定位。
  let section = '';
  let fence = '';
  let match = -1;
  for (const [index, line] of lines.entries()) {
    const trimmed = line.trim();
    const delimiter = trimmed.match(/^(`{3,}|~{3,})/);
    if (fence) {
      if (trimmed.startsWith(fence) && [...trimmed].every((ch) => ch === fence[0])) fence = '';
      continue;
    }
    if (delimiter) {
      fence = delimiter[1];
      continue;
    }
    if (/^#{1,6}\s/.test(trimmed))
      section = trimmed.replace(/^[# ]+/, '').replace(/^[* ]+|[* ]+$/g, '');
    if (section !== claim.section || line !== claim.line) continue;
    if (match >= 0) return -1;
    match = index;
  }
  return match;
}
function syncDocumentEdits(data) {
  if (data?.document?.version !== 1) return;
  data.document.revision = randomUUID();
  const claims = new Map(data.claims.map((claim) => [claim.id, claim]));
  for (const row of data.document.facts) {
    const claim = claims.get(row.id);
    if (claim) row.text = claim.text;
  }
  for (const link of data.document.causal_relations) {
    const claim = claims.get(link.id);
    if (claim) link.reason = claim.text;
  }
}
function alignReplacement(claims, before, after) {
  const old = splitLines(before),
    next = splitLines(after);
  if (old.length !== next.length) return;
  for (const claim of claims) {
    const i = claimLineIndex(old, claim, claims);
    if (i < 0 || old[i] === next[i]) continue;
    const line = next[i];
    if (!line.startsWith(claim.prefix) || !line.endsWith(claim.suffix)) continue;
    const text = line
      .slice(claim.prefix.length, claim.suffix.length ? -claim.suffix.length : undefined)
      .trim();
    if (text) Object.assign(claim, { text, line, edited: text !== claim.original_text });
  }
}
function resolveClaims(claims, segments, markdown, accepted = false) {
  const key = (row) =>
    JSON.stringify([row.track || 'mic', row.start_ms, row.end_ms ?? row.start_ms, row.text]);
  const indexed = new Map();
  for (const row of segments) {
    const k = key(row);
    indexed.set(k, indexed.has(k) ? null : row.id);
  }
  const lines = markdown.split(/\r?\n/);
  const plainLines = (text) =>
    text
      .split(/\r?\n/)
      .map((line) => line.replace(/^\s*(?:[-*+]|#{1,6})\s+/, '').trim())
      .filter(Boolean);
  const notes = accepted ? plainLines(markdown) : [];
  for (const claim of claims || []) {
    if (accepted) {
      const parts = plainLines(claim.text);
      const matches = notes.filter(
        (line, index) =>
          line === parts[0] && parts.every((part, offset) => notes[index + offset] === part),
      );
      claim.detached = matches.length !== 1;
    } else claim.detached = !claim.relation_id && claimLineIndex(lines, claim, claims) < 0;
    for (const src of claim.sources) src.current_segment_id = indexed.get(key(src)) || null;
    const chars = claim.sources.reduce((n, s) => n + [...s.text.trim()].length, 0);
    claim.source_chars = chars;
    claim.status = !claim.sources.length
      ? 'missing'
      : claim.sources.some((s) => !s.current_segment_id)
        ? 'changed'
        : chars < 20
          ? 'thin'
          : 'supported';
  }
  // 原因文本可以独立修订。正文锚点发生变化时，阅读、分享、导出都需要知道原关联待核对。
  if (!accepted && claims?.some((claim) => claim.anchor_id)) {
    const anchors = new Map(
      claims.filter((claim) => !claim.relation_id).map((claim) => [claim.id, claim]),
    );
    for (const claim of claims) {
      if (!claim.anchor_id) continue;
      const anchor = anchors.get(claim.anchor_id);
      claim.detached = !anchor || Boolean(anchor.detached || anchor.edited);
    }
  }
  return claims;
}
function normalizeSummaryMarkdown(markdown) {
  const text = String(markdown || '');
  const protectedPattern =
    /^(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^\1[ \t]*(?=\n|$)|(?![\s\S]))|(`+)[^`]*?\2|!?\[[^\]\n]*\]\([^\)\n]*\)/gm;
  const pieces = [];
  let offset = 0;
  for (const match of text.matchAll(protectedPattern)) {
    pieces.push([false, text.slice(offset, match.index)], [true, match[0]]);
    offset = match.index + match[0].length;
  }
  pieces.push([false, text.slice(offset)]);
  const heading = /(?<=[^\s#\\])([ \t]*)(#{1,6}[ \t]+\*\*[^\n*]+\*\*)/g;
  if (!pieces.some(([keep, part]) => !keep && new RegExp(heading).test(part))) return text;
  return pieces
    .map(([keep, part]) =>
      keep
        ? part
        : part
            .replace(heading, '\n\n$2')
            .split('\n')
            .map((line) =>
              /^[ \t]*[-*][ \t]+/.test(line)
                ? line.replace(/(?<=[。！？；.!?;])[ \t]*([-*][ \t]+)(?=\S)/g, '\n$1')
                : line,
            )
            .join('\n'),
    )
    .join('');
}
// 自动识别的会议没有确定的源语言。只对具有明显中英文特征的原话开启同语种提取。
function transcriptLanguage(meeting) {
  if (meeting.language && meeting.language !== 'auto') return meeting.language.split('-')[0];
  const sample = meeting.segments
    .slice(0, 32)
    .map((s) => s.text.slice(0, 256))
    .join(' ');
  if (/[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(sample)) return;
  const han = sample.match(/\p{Script=Han}/gu)?.length || 0;
  if (han >= 4 && han * 4 >= sample.replace(/\s/g, '').length) return 'zh';
  if (
    !han &&
    /\b(the|we|our|they|because|caused|due to|led to|will|this|was|with|have|has)\b/i.test(sample)
  )
    return 'en';
}

module.exports = {
  transcriptLanguage,
  continuousSpeech,
  linkedSpeech,
  supportedRelation,
  clock,
  confirmedDate,
  annotateDates,
  snapshot,
  claimRecord,
  restrictSources,
  parseClaims,
  claimLineIndex,
  alignReplacement,
  syncDocumentEdits,
  resolveClaims,
  normalizeSummaryMarkdown,
};
