const { splitSentences, timeAt, trimWordEdge, wordContent } = require('./subtitles.cjs');
const { sameFacts } = require('./polish-check.cjs');
const { sharedSpeech } = require('./speech-audio.cjs');
const normalizedText = (text) =>
  String(text || '')
    .replace(/[^\p{L}\p{N}]/gu, '')
    .toLowerCase();
const { cnDisplay, normalizeNumbers } = require('./speech-quantities.cjs');
function prefixEnd(text, length) {
  if (length <= 0) return 0;
  for (const { 0: letter, index } of text.matchAll(/[\p{L}\p{N}]/gu)) {
    length -= letter.length;
    if (length <= 0) return index + letter.length;
  }
  return text.length;
}
function trimOverlap(previous, text, limit = Infinity) {
  if (!previous || !text) return [text, false];
  const a = normalizedText(previous),
    b = normalizedText(text);
  if (!a || !b) return [text, false];
  // 高相似度不能证明是同一次发声，尤其是人名、方向和结论只相差一个字时。
  if (a === b && a.length <= limit && sameFacts(previous, text)) return ['', false];
  let best = Math.min(a.length, b.length, limit, 200);
  while (best >= 4 && !a.endsWith(b.slice(0, best))) best--;
  if (best < 4) return [text, false];
  const prior = previous.slice(prefixEnd(previous, a.length - best));
  let cut = prefixEnd(text, best);
  if (/[%％‰]/u.test(text[cut])) cut++;
  if (!sameFacts(prior, text.slice(0, cut))) return [text, false];
  return [text.slice(cut).replace(/^[ \t,.;:!?，。；：！？]+/, ''), true];
}
// 只比较同轨相邻、同人且真正共享原声的两次解码。两个上下文若只在停顿中相交，
// 即使说了完全相同的话，也属于两次独立发言。
function alignWindow(previous, current) {
  const { audioWindow: window, text, words } = current;
  const prior = previous?.audioWindow;
  const overlap =
    prior &&
    prior.turn.speaker === window.turn.speaker &&
    sharedSpeech({ ...prior, words: previous.words }, { ...window, words });
  if (!overlap) return { text, words, shared: false, continued: false };
  // 有原声词时标时，文字相似度只能在共同覆盖的词里起作用。没有时标时仍支持文本接缝。
  const wordText = (list) => normalizedText(list.map((word) => word.text).join(''));
  const limitFor = (part) => {
    const body = normalizedText(part.text);
    if (part.words.length && wordText(part.words) === body) {
      const shared = part.words.filter(
        (word) => word.end_ms > overlap.startMs && word.start_ms < overlap.endMs,
      );
      return wordText(shared).length;
    }
    // 无词时标时按实际重叠占比估计，允许局部语速达到全窗的两倍，不凭估计删除整窗。
    const duration = part.audioWindow.endMs - part.audioWindow.startMs;
    const fraction = (prior.endMs - window.startMs) / duration;
    return Math.max(0, Math.min(body.length - 1, Math.ceil(body.length * fraction * 2)));
  };
  const [trimmed, continued] = trimOverlap(
    previous.text,
    text,
    Math.min(limitFor(previous), limitFor(current)),
  );
  // 没有确认接缝时，后续段落合并也不能再按相似度替换前一句。
  if (trimmed === text) return { text, words, shared: false, continued };
  const removed = wordContent(text).length - wordContent(trimmed).length;
  const retained = trimWordEdge(words, text, removed, true) || [];
  return { text: trimmed, words: retained, shared: true, continued };
}
function isFragment(a, b) {
  a = normalizedText(a);
  b = normalizedText(b);
  if (!a || !b) return false;
  let common = 0;
  while (common < Math.min(a.length, b.length) && a[common] === b[common]) common++;
  return (
    common >= 4 &&
    a.length > common &&
    a.length - common <= Math.max(1, Math.floor(a.length / 5)) &&
    (a.length - common) / a.length <= 0.2
  );
}
function numberishCore(text) {
  const core = text
    .replace(/^[ \t。！？.!?；;，,、]+|[ \t。！？.!?；;，,、]+$/g, '')
    .replace(/[元亿元万块角毛分个点]+$/, '');
  return core && core.length <= 4 && /^[\d零〇一二两三四五六七八九十百千万亿点]+$/.test(core)
    ? core
    : null;
}
function numberRephrase(previous, current) {
  const prefix = current.match(/^[\u4e00-\u9fff]+/)?.[0] || '';
  for (let n = Math.min(prefix.length, 10); n >= 4; n--) {
    const piece = prefix.slice(0, n),
      at = previous.lastIndexOf(piece);
    if (at >= 0 && numberishCore(previous.slice(at + n)))
      return (previous.slice(0, at + n) + current.slice(n)).trim();
  }
  const match = current.match(/([\u4e00-\u9fff]{1,4})(\d+(?:\.\d+)?)/);
  if (match)
    for (let n = match[1].length; n > 0; n--) {
      const piece = match[1].slice(-n),
        at = previous.lastIndexOf(piece),
        tail = at >= 0 ? previous.slice(at + n) : '';
      if (/^[零〇一二两三四五六七八九十百千万亿点]+[。！？.!?；;]*$/.test(tail))
        return previous.slice(0, at) + current.slice(match.index);
    }
  return null;
}
function joinUtterance(a, b) {
  a = a.trim();
  b = b.trim();
  if (!a || !b) return a + b;
  return (
    a +
    (/[。！？.!?；;]$/.test(a) || (/[A-Za-z0-9]$/.test(a) && /^[A-Za-z0-9]/.test(b)) ? ' ' : '') +
    b
  );
}
function joinPair(a, b, continuation = false) {
  a = a.trim();
  b = b.trim();
  if (!a || !b) return a + b;
  if (continuation && /[。！？.!?；;]$/.test(a)) return a.replace(/[。！？.!?；; ]+$/, '') + b;
  const rephrased = numberRephrase(a, b);
  if (rephrased !== null) return rephrased;
  const prev = splitSentences(a),
    next = splitSentences(b),
    tail = prev.at(-1)?.trim(),
    head = next[0]?.trim();
  if (tail && head) {
    if (isFragment(tail, b) || isFragment(tail, head))
      return joinUtterance(prev.slice(0, -1).join(''), b);
    if (isFragment(head, a) || isFragment(head, tail))
      return joinUtterance(a, next.slice(1).join(''));
  }
  if (isFragment(a, b)) return b;
  if (isFragment(b, a)) return a;
  return joinUtterance(a, b);
}
function trimRepeats(text) {
  const result = [];
  let previous = '';
  for (const chunk of splitSentences(text)) {
    let sentence = chunk.trimStart(),
      a = normalizedText(previous),
      b = normalizedText(sentence),
      overlap = 0;
    if (a && b && a[0] !== b[0])
      for (let offset = 1; offset < Math.min(4, b.length) && !overlap; offset++)
        for (let n = Math.min(a.length, b.length - offset); n >= 4; n--)
          if (a.slice(-n) === b.slice(offset, offset + n)) {
            overlap = offset + n;
            break;
          }
    if (overlap) {
      let count = 0;
      for (let i = 0; i < sentence.length; i++)
        if (/[\p{L}\p{N}]/u.test(sentence[i]) && ++count === overlap) {
          sentence = sentence.slice(i + 1).trimStart();
          break;
        }
      previous = joinUtterance(previous.replace(/[。！？.!?；; ]+$/, ''), sentence);
      result[result.length - 1] = previous;
      continue;
    }
    const rephrased = numberRephrase(previous, sentence);
    if (rephrased !== null) {
      previous = rephrased;
      result[result.length - 1] = previous;
      continue;
    }
    if (isFragment(previous, sentence)) {
      result[result.length - 1] = sentence;
      previous = sentence;
      continue;
    }
    if (isFragment(sentence, previous)) continue;
    result.push(chunk);
    previous = sentence;
  }
  return result.join('');
}
function assembleUtterances(segments, maximumMs) {
  const result = [];
  for (const event of segments) {
    const join = (left) =>
      event.shared_audio === false
        ? joinUtterance(left, event.text)
        : joinPair(left, event.text, event.continues_previous);
    const previous = result.at(-1);
    if (
      !previous ||
      previous.track !== event.track ||
      previous.speaker !== event.speaker ||
      event.start_ms - previous.end_ms > 1500
    ) {
      result.push({ ...event, word_timestamps: [...(event.word_timestamps || [])] });
      continue;
    }
    if (event.end_ms - previous.start_ms <= maximumMs) {
      previous.text = join(previous.text);
      previous.end_ms = Math.max(previous.end_ms, event.end_ms);
      previous.word_timestamps.push(...(event.word_timestamps || []));
      continue;
    }
    const parts = splitSentences(previous.text),
      last = parts.at(-1);
    if (parts.length < 2 || !last.trim()) {
      result.push({ ...event, word_timestamps: [...(event.word_timestamps || [])] });
      continue;
    }
    const head = parts.slice(0, -1).join('').trim(),
      tail = last.trim(),
      cut = timeAt(
        previous,
        previous.text,
        [...previous.text.slice(0, previous.text.length - last.length)].length,
      ),
      words = previous.word_timestamps;
    result[result.length - 1] = {
      ...previous,
      text: head,
      end_ms: cut,
      word_timestamps: words.filter((w) => w.start_ms < cut),
    };
    result.push({
      ...event,
      text: join(tail),
      start_ms: cut,
      word_timestamps: [
        ...words.filter((w) => w.start_ms >= cut),
        ...(event.word_timestamps || []),
      ],
    });
  }
  return result;
}
module.exports = {
  alignWindow,
  cnDisplay,
  normalizeNumbers,
  normalizedText,
  trimOverlap,
  trimRepeats,
  assembleUtterances,
  joinPair,
};
