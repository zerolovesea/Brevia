const evidence = require('./meeting-evidence.cjs');
const { negative, uncertain, reasonQuestion } = require('../../frontend/summary-rules.js');
const { linkedSpeech, supportedRelation } = evidence;
const { contradictedFact, meetingNumbers } = require('./summary-facts.cjs');

const key = (text) =>
  text
    .normalize('NFKC')
    .replace(/[\p{P}\s]/gu, '')
    .toLowerCase();
const question =
  /[?？؟]|是不是|是否|能否|为什么|为何|(?:^|[，,])要是|假设|假如|假若|倘若|假使|如果|若是|除非|\b(?:if|unless|whether)\b/iu;
const denied =
  /(?:并未|未曾|未能|从未|并不|没有|不能|不可能|不会|未|不)(?:直接|间接|必然|一定|完全|实际|真正|明显|最终|可能|因此|再|单独|就|曾)*(?:导致|造成|致使|引起|使得|影响|说明|源于|是因为|是由于)|并不意味着|无关|没有关系|并非由于|不一定是|未必|无从判断|不能确定|不能归因于|不代表|不意味着|\b(?:never|not|cannot|without|no evidence|unrelated|didn[’\x27]t)\b/iu;
const doubtful = /可能|或许|似乎|推测|大概|也许|\b(?:may|might|could|possibly|perhaps)\b/iu;
const speculative = (text) => uncertain.test(text) || doubtful.test(text);
const clean = (value) => value.trim().replace(/^[，,：:\s]+|[，,。！!；;.\s]+$/gu, '');
const usable = (value) => {
  const n = key(value).length;
  return (
    n >= 3 &&
    n <= 72 &&
    !/(?:[呃嗯啊嘛呀哈哦吧呢]|就是|然后|这样的话|的话|一些|那个|这个|所以说|比如说|对来说)$|^(?:呃|嗯|然后|其实我们|比如说|像对|那个|就是说|we (?:just|basically)\b|you know\b)/iu.test(
      value,
    ) &&
    !/^(?:这个问题|这个情况|这样的话|这个事情|然后就是|也就是说|我觉得|我认为|所以说|就是说|也就是|现在是|这个是|我们是|the reason)$/iu.test(
      value,
    )
  );
};

// 只识别原文明确连接的两侧。没有连接词的相邻发言、条件句、问题和反证不自动建边。
function spokenPairs(text) {
  const pairs = [];
  for (const line of text
    .replace(/\.(?=\s|$)/gu, '。')
    .replace(
      /。\s*(?=(?:因为|由于|因此|所以|because\b|therefore\b|due to\b)[^，,。！？!?]+(?:。|$))/giu,
      '，',
    )
    .match(/[^。！？!?؟；;\n]+[。！？!?؟；;]?/gu) || []) {
    if (!asserted(line)) continue;
    const clauses = clean(line)
      .split(/[，,]/u)
      .map(clean)
      .filter((part) => part && !/^(?:嗯+|呃+|啊+|就是|然后|这个|那个|对+|um+|uh+)$/iu.test(part));
    for (const [i, clause] of clauses.entries()) {
      // 只取连接词两侧的分句，避免把后面的议题拼进结果或原因。
      if (clause.length > 200) continue;
      const next = clauses[i + 1];
      const adjacent = next && next.length <= 200 ? clause + '，' + next : '';
      const match =
        adjacent.match(
          /^(?:因为|由于|受限于|because(?: of)? |due to )(?<reason>[^，]+)，(?:所以|因此|导致|造成|从而)?(?<outcome>.+)$/iu,
        ) ||
        adjacent.match(/^受(?<reason>[^，]+)影响，(?<outcome>.+)$/u) ||
        adjacent.match(
          /^(?<reason>[^，]+)，(?:所以(?:导致)?|因此|从而|这就导致|导致|造成|使得|致使|therefore\b)(?<outcome>.+)$/iu,
        ) ||
        (next &&
          !/^(?:所以|因此|从而)/u.test(clauses[i + 2] || '') &&
          adjacent.match(
            /^(?<outcome>[^，]+)，(?:主要原因是|主要是因为|原因在于|原因是|是因为|因为|是由于|受限于|源于|源自|缘于|because(?: of)? |due to )(?<reason>.+)$/iu,
          )) ||
        clause.match(/^(?<outcome>.+?)受到?(?<reason>.+?)的?(?<affected>影响)$/u) ||
        clause.match(
          /^(?<outcome>.+?)(?:主要原因是|主要是因为|原因在于|原因是|是因为|因为|是由于|受限于|源于|源自|缘于|\bbecause(?: of)?\b|\bdue to\b|\bwas caused by\b)\s*(?<reason>.+)$/iu,
        ) ||
        clause.match(
          /^(?:因为|由于)?(?<reason>.+?)(?:所以(?:导致)?|因此|从而|导致|造成|使得|致使|\bled to\b|\bcaused\b|\bresulted in\b|\btherefore\b)\s*(?<outcome>.+)$/iu,
        );
      if (!match) continue;
      const outcome = clean(match.groups.outcome) + (match.groups.affected ? '受到影响' : '');
      const reason = clean(match.groups.reason);
      const sentence = match[0];
      if (
        /^(?:因为|由于|所以|因此|导致|造成)/u.test(outcome) ||
        /(?:不|没有|未|并非|不是|不会|未曾|从未)$/u.test(outcome) ||
        (/(?:可能|或许|大概|猜测|也许|无法确认)/u.test(line) && !speculative(sentence))
      )
        continue;
      if (
        !usable(reason) ||
        !usable(outcome) ||
        key(reason) === key(outcome) ||
        /^(?:因为|由于|所以|因此|导致|造成|这就|这也|这才)/u.test(reason) ||
        /(?:不是|没有|不会|未|不|并非|不一定|不会再)$/u.test(reason)
      )
        continue;
      pairs.push({ outcome, reason, certainty: speculative(sentence) ? 'possible' : 'explicit' });
    }
  }
  return pairs;
}

// 同一结果可以有多条解释。重复提及只合并证据，不把先后顺序或同一议题当成因果。
function continuation(segments, i) {
  if (
    !i ||
    !/^(?:因为|由于|所以|因此|从而|导致|because\b|therefore\b|due to\b)/iu.test(
      segments[i].text.trim(),
    )
  )
    return;
  const previous = segments[i - 1];
  if (linkedSpeech([previous, segments[i]], ['S' + i, 'S' + (i + 1)], segments).length <= 2) return;
  if (/[?？؟]\s*$/u.test(previous.text)) return;
  const left = clean(previous.text)
    .split(/[。！？!?]|\.\s/u)
    .at(-1);
  if (!left) return;
  return left + '，' + segments[i].text;
}

// 改写可以调整语序，但原话的两端都要能独立定位，且不能拿同一组摘录给反向结论背书。
function sharesPhrase(label, text, length = 4) {
  const normalized = key(text);
  const words =
    label.toLowerCase().match(/[\p{Script=Han}]+|(?:(?!\p{Script=Han})[\p{L}\p{N}])+/gu) || [];
  return words.some((word) => {
    if (!/\p{Script=Han}/u.test(word))
      return word.length >= length && normalized.includes(key(word));
    for (let i = 0; i + length <= word.length; i++)
      if (normalized.includes(word.slice(i, i + length))) return true;
    return false;
  });
}

// 同一个主语可能出现在两侧。改写至少要保留本侧独有的原话，复核不能颠倒明确因果。
function aligns(label, quote, opposite) {
  const own = key(quote);
  const other = key(opposite);
  if (own.includes(key(label)) && !other.includes(key(label))) return true;
  for (const m of label.matchAll(/(?=(\p{Script=Han}{3}))|[a-z]{4,}/giu)) {
    const part = key(m[1] || m[0]);
    if (own.includes(part) && !other.includes(part)) return true;
  }
  return false;
}

function quotedEvidence(link, segments) {
  const { original, ids, outcome, reason, certainty } = link;
  if (!original || !ids.length || certainty === 'condition') return;
  const locate = (label, quote, opposite) => {
    if (
      key(quote).length < 4 ||
      !aligns(label, quote, opposite) ||
      !asserted(quote) ||
      contradictedFact(label, [quote])
    )
      return;
    for (const id of ids) {
      const segment = segments[id - 1];
      if (!segment) continue;
      const sentence = (segment.original || segment.text)
        .split(/(?<=[。！？?!])/u)
        .find((line) => key(line).includes(key(quote)));
      if (sentence && asserted(sentence))
        return { id, sentence, speaker: segment.speaker, track: segment.track };
    }
  };
  const left = locate(reason, original.reason, original.outcome);
  const right = locate(outcome, original.outcome, original.reason);
  if (!left || !right) return;
  const sources = [...new Set([left.id, right.id])].sort((a, b) => a - b);
  const joined =
    left.id === right.id
      ? segments[left.id - 1].text
      : sources[1] === sources[0] + 1
        ? continuation(segments, sources[1] - 1)
        : undefined;
  const pairs = joined ? spokenPairs(joined) : [];
  if (pairs.length) {
    const at = (a, b) => key(a).includes(key(b)) || key(b).includes(key(a));
    if (
      !pairs.some(
        (pair) =>
          at(pair.reason, original.reason) &&
          at(pair.outcome, original.outcome) &&
          aligns(reason, pair.reason, pair.outcome) &&
          aligns(outcome, pair.outcome, pair.reason),
      )
    )
      return;
  } else {
    // 跨轮陈述没有显式连接词时，只接受同一发言人说明取舍依据，且理由对象同时出现在安排中。
    if (
      (sources.length > 1 &&
        (sources[1] !== sources[0] + 1 ||
          (segments[sources[0] - 1].end_ms != null &&
            !evidence.continuousSpeech(segments[sources[0] - 1], segments[sources[1] - 1])))) ||
      !left.speaker ||
      left.speaker !== right.speaker ||
      left.track !== right.track ||
      !deferred.test(right.sentence) ||
      !sharesPhrase(outcome, original.reason) ||
      !sharesPhrase(reason, original.reason)
    )
      return;
  }
  const tentative =
    speculative(left.sentence) || speculative(right.sentence) || speculative(reason + outcome);
  return { ids: sources, outcomeId: right.id, certainty: tentative ? 'possible' : certainty };
}

// 连接词只用于核验模型给出的候选。即使逐字稿有连接词，也不从中截取展示文字。
function collectRelations(segments, candidates, { translated = false } = {}) {
  const groups = new Map();
  const proofs = new Map();
  function add(pair, ids, evidence, anchorId) {
    // 不同正文可出现相同短语。已定位到不同事实的关系不能因为字面一致而共用证据。
    const outcome = JSON.stringify([anchorId || '', key(pair.outcome)]);
    if (!groups.has(outcome)) groups.set(outcome, []);
    const group = groups.get(outcome);
    if (!proofs.has(outcome)) proofs.set(outcome, new Set());
    const seen = proofs.get(outcome);
    const repeated = evidence.some((phrase) => seen.has(phrase));
    for (const phrase of evidence) seen.add(phrase);
    const reason = key(pair.reason);
    const same = group.find((item) => key(item.reason) === reason);
    if (same) {
      same.ids = [...new Set([...same.ids, ...ids])].sort((a, b) => a - b);
      if (pair.certainty === 'possible') same.certainty = 'possible';
      return;
    }
    // 同一句的两段重叠摘录或两个译名不能重复计数。
    if (repeated) {
      // 两段相互交叠的残句都不能代表完整理由。完整短语和其缩写只保留一条。
      const i = group.findIndex((item) =>
        evidence.some(
          (phrase) =>
            phrase.includes(key(item.reason)) &&
            phrase.includes(reason) &&
            !reason.includes(key(item.reason)) &&
            !key(item.reason).includes(reason),
        ),
      );
      if (i >= 0) group.splice(i, 1);
      return;
    }
    // 短语及其带修饰语的复述不构成两个独立原因。
    if (
      group.some((item) => key(item.reason).includes(reason) || reason.includes(key(item.reason)))
    )
      return;
    group.push({
      ...pair,
      ...(anchorId ? { anchorId } : {}),
      outcome: group[0]?.outcome || pair.outcome,
      ids,
    });
  }
  for (const candidate of candidates) {
    const { outcome, reason, ids, certainty, original } = candidate;
    const assertion = outcome + ' ' + reason;
    if (
      !usable(outcome) ||
      !usable(reason) ||
      key(outcome) === key(reason) ||
      negative.test(assertion) ||
      denied.test(assertion) ||
      question.test(assertion)
    )
      continue;
    if (candidate.frame && (candidate.anchorId || candidate.standalone) && !translated) {
      add(
        {
          outcome,
          reason,
          certainty,
          tentative: candidate.tentative,
          standalone: candidate.standalone,
          frame: candidate.frame,
          source: ids[0],
        },
        ids,
        [key(candidate.frame.reason)],
        candidate.anchorId,
      );
      continue;
    }
    // 多轮解释同时需要有方向的原文摘录和复核确认。复核不能替代本地原话检查。
    if (!translated && candidate.reviewed) {
      const verified = quotedEvidence(candidate, segments);
      if (verified) {
        add(
          {
            outcome,
            reason: clean(reason),
            certainty: verified.certainty,
            outcomeId: verified.outcomeId,
          },
          verified.ids,
          [key(original.reason)],
          candidate.anchorId,
        );
        continue;
      }
    }
    // 模型给出的条件和正文明确写出的条件走相同的前提核验。
    if (certainty === 'condition') {
      const proof = translated ? original : candidate;
      const verified = proof && conditionEvidence(proof, ids, segments);
      if (verified)
        add(
          { outcome, reason, certainty, tentative: verified.tentative },
          verified.ids,
          [key(proof.reason)],
          candidate.anchorId,
        );
      continue;
    }
    // 同语言必须检查实际展示内容，不能拿另一组正确的原句替换待核实的方向。
    const proof = translated ? original : { outcome, reason };
    if (!proof || !usable(proof.reason) || !usable(proof.outcome)) continue;
    const evidence = [];
    const matches = (text) => {
      if (!text || contradictedFact(assertion, [text])) return false;
      const pairs = spokenPairs(text);
      if (pairs.length) {
        const match = pairs.find(
          (pair) =>
            key(pair.outcome).includes(key(proof.outcome)) &&
            key(pair.reason).includes(key(proof.reason)) &&
            (pair.certainty === 'explicit' || certainty === 'possible' || speculative(assertion)),
        );
        if (!match) return false;
        const component = match.reason
          .split(/、|以及|和|\band\b/iu)
          .find((part) => key(part).includes(key(proof.reason)));
        evidence.push(key(component || match.reason));
        return true;
      }
      if (
        negative.test(text) ||
        denied.test(text) ||
        question.test(text) ||
        (speculative(text) && certainty !== 'possible' && !speculative(assertion))
      )
        return false;
      const supported =
        key(text).includes(key(proof.outcome)) &&
        key(text).includes(key(proof.reason)) &&
        supportedRelation(proof.reason, proof.outcome, [{ text }], true);
      if (supported) evidence.push(key(text));
      return supported;
    };
    const verified = ids.filter((id) => matches(segments[id - 1]?.text));
    if (!verified.length) {
      for (const id of ids)
        if (ids.includes(id - 1) && matches(continuation(segments, id - 1)))
          verified.push(id - 1, id);
    }
    if (verified.length)
      add(
        { outcome, reason, certainty: speculative(assertion) ? 'possible' : certainty },
        verified,
        evidence,
        candidate.anchorId,
      );
  }
  return [...groups.values()].flat();
}

// 仅从有来源的成稿提取候选。逐字稿用于证明关系，永不拿口语片段作图上的标签。
const deferred =
  /暂缓|推迟|暂停|暂不|缓一缓|等一等|等到|等待|延期|搁置|\b(?:defer(?:red)?|postpone[ds]?|on hold|wait(?:ing)? for)\b/iu;
const rejectedDeferral =
  /(?:无需|不要|不用|不必|不再|并未|没有|建议|考虑|拟|不)(?:先)?(?:暂缓|推迟|暂停|延期|搁置|等)|等不到|不需要|暂不推迟/u;
function supportsDeferral(text) {
  return text
    .split(/[。！？!?；;]/u)
    .some(
      (sentence) =>
        !rejectedDeferral.test(sentence) &&
        (deferred.test(sentence) ||
          /先不|先缓|暂时不|先放一放|晚点|先等|等.{1,48}(?:后|再)|推后|延后|\b(?:wait until|hold off|delay\w*)\b/iu.test(
            sentence,
          )),
    );
}
function asserted(text) {
  return (
    !question.test(text) &&
    !denied.test(text) &&
    !negative.test(text) &&
    !/(?:没有|缺乏|尚无|暂无|无)(?:任何|充分|直接)?证据|未证实|无法证明|否认|(?:均|并|其实|实际)未|(?:没有|毫无|并无|无)(?:任何|直接)?关联|未发生/u.test(
      text,
    )
  );
}
function stated(text) {
  return asserted(text) && !speculative(text) && !rejectedDeferral.test(text);
}
// 必要条件和延期后的重启条件都要保留原方向。只把有具体事项的陈述作为标题。
const dependency = /(?:需要(?:先|做|进行)?|取决于|依赖于|\brequires?\b|\bdepends on\b)/iu;
function prerequisitePair(text) {
  const parts = text.split(dependency);
  if (parts.length !== 2) return;
  const [outcome, reason] = parts.map(clean);
  if (
    !usable(outcome) ||
    !usable(reason) ||
    key(outcome).length < 4 ||
    /(?:不|无|没有|并非|并不|无需|必须|未必|无需再|不再|没必要|do not|does not)$/iu.test(outcome)
  )
    return;
  return { outcome, reason };
}

// 成稿与发言使用同一套边界。等待之前的最近一个分句才是主体，停顿标点可省略。
function waitingStep(text) {
  const step = text.match(
    /(?:需等|须待|等待|待|等到|等)([^等待。！？!?；;]{4,100}?)(?:之|以)?后[，,]?\s*(?:然后)?(?:我们|我|你们|你)?(?:再|方可|才能)(.{4,})/u,
  );
  if (!step) return;
  const outcome = clean(text.slice(0, step.index)).split(/[，,]/u).at(-1).trim();
  if (
    !outcome ||
    !stated(outcome + step[0]) ||
    /(?:不用|不要|无需|不必|不再|不|建议|考虑|可能)$/u.test(outcome)
  )
    return;
  return { outcome, reason: step[1], action: clean(step[2]) };
}

const stepWords = (s) =>
  key(s)
    .replace(/[呃啊嗯]/gu, '')
    .replace(/[呗吧呢嘛啦]+$/u, '');
function stepSubject(step) {
  return stepWords(step.outcome).replace(/^(?:然后|就是)+/u, '');
}

// 事项名称必须在正文中完整出现。发言把类别和动作分开说时，动作还要在句尾重现。
function stepTitle(step, text) {
  const subject = stepSubject(step);
  if (subject.length >= 3 && text.includes(subject)) return subject;
  const category = subject.match(/^(.{2,})类的?$/u)?.[1];
  if (!category || !text.includes(category)) return;
  const action = stepWords(step.action);
  if (/(?:不|没|未|取消|放弃|暂停|停止)/u.test(action)) return;
  for (let n = Math.min(action.length, 12); n >= 2; n--) {
    const title = category + action.slice(-n);
    if (text.includes(title)) return title;
  }
}

function sameStep(candidate, spoken) {
  const subject = stepSubject(spoken);
  const action = stepWords(spoken.action);
  const label = stepWords(candidate.outcome);
  const next = stepWords(candidate.action);
  if (subject === label) return action === next;
  // 口语也会先点明类别，待条件满足后才说出谓语。类别和结尾动作必须能拼回同一事项。
  const category = subject.match(/^(.{2,})类的?$/u)?.[1];
  if (!category || !label.includes(category)) return false;
  const predicate = label.slice(label.lastIndexOf(category) + category.length);
  return (
    predicate.length >= 2 &&
    !/(?:不|没|未|取消|放弃|暂停|停止)/u.test(action + next) &&
    action.endsWith(predicate) &&
    next.includes(action.slice(-Math.max(4, predicate.length)))
  );
}

function prerequisites(text, ids) {
  const result = [];
  for (const sentence of text.split(/(?<=[。！？!?])|\.\s/u)) {
    if (!stated(sentence)) continue;
    // 时间前提有独立的后续动作，展示成稿中的事项，核对时保留动作以区分同名议题。
    for (const clause of sentence.split(/[；;]/u)) {
      const step = waitingStep(clause);
      if (step) result.push({ ...step, ids, certainty: 'condition' });
    }
    const clauses = sentence.split(/[，,；;]/u).map(clean);
    for (const [i, outcome] of clauses.entries()) {
      const requirement = prerequisitePair(outcome);
      if (requirement) result.push({ ...requirement, ids, certainty: 'condition' });
      if (!deferred.test(outcome)) continue;
      const conditions = clauses[i + 1]?.match(
        /^(?:待|等到|等待)(.+?)(?:之?后再|再行|再考虑)/u,
      )?.[1];
      if (!conditions) continue;
      for (const part of conditions.split(/并且|以及|并(?=完成|取得|确认|收到|提交|通过)|、/u)) {
        const reason = part.replace(/^(?:业务方|需方|供方|对方|双方|我方|我们)/u, '');
        result.push({ outcome, reason, ids, certainty: 'condition' });
      }
    }
  }
  return result;
}

// 以实际需要条件的分句为界。口语中“某事的话，可能需要…”是同一个主语，
// 其后的“也就是…”可以解释这个要求，换主语、另起一句或分号则结束。
function requirementEvidence(outcome, reason, ids, segments) {
  for (const id of ids) {
    const speech = segments[id - 1]?.text || '';
    for (const line of speech.split(/(?<=[。！？!?；;])|\.\s/u)) {
      if (
        negative.test(line) ||
        denied.test(line) ||
        question.test(line) ||
        /(?:不|没|未必|无需|不再)需要|不取决于|不依赖于|\b(?:not|never|without)\b/iu.test(line)
      )
        continue;
      const clauses = line
        .replace(/的话[，,]\s*(?=(?:也|就|还|可能|大概|先)*需要)/gu, '的话')
        .split(/[，,](?!\s*(?:也?就是说|也?就是|就(?!(?:另|其他))))/u);
      for (const clause of clauses) {
        const sides = clause.split(dependency);
        if (sides.length !== 2) continue;
        const [left, right] = sides;
        if (
          !sharesPhrase(outcome, left) ||
          !sharesPhrase(reason, right) ||
          !aligns(outcome, left, right) ||
          !aligns(reason, right, left) ||
          contradictedFact(outcome, [left]) ||
          contradictedFact(reason, [right])
        )
          continue;
        return { ids: [id], tentative: speculative(line) };
      }
    }
  }
}

// 原话必须同时说明暂缓的事项与等待的条件。只跨越同一人连续的两个短停顿字幕。
function conditionEvidence({ outcome, reason, action, resume }, ids, segments) {
  if (!stated(outcome + reason)) return;
  if (action) {
    // 发言必须先说等待什么，再说要做什么。要求相同语序和各侧独有的短语，避免只凭时间相邻建立关系。
    for (const id of ids) {
      const speech = segments[id - 1]?.text || '';
      for (const line of speech.split(/(?<=[。！？!?；;])/u)) {
        const step = waitingStep(line);
        if (!step) continue;
        if (resume) {
          // “确认条件后再做某事”也要与发言中明确等待的条件、事项和后续动作共同吻合。
          const normalized = (s) => stepWords(s).replace(/有一个|的/gu, '');
          if (
            stepTitle(step, outcome) !== outcome ||
            !normalized(step.reason).endsWith(normalized(reason)) ||
            !sameStep({ outcome, action }, step) ||
            /(?:不|没|未|无|非)$/u.test(
              normalized(step.reason).slice(0, -normalized(reason).length),
            ) ||
            /(?:不|没|未|放弃|暂停|取消)/u.test(action + step.action)
          )
            continue;
        } else if (!sameStep({ outcome, action }, step)) continue;
        const { reason: before, action: after } = step;
        if (
          key(before).endsWith(key(reason).slice(-2)) &&
          sharesPhrase(reason, before) &&
          sharesPhrase(action, after) &&
          aligns(reason, before, after) &&
          aligns(action, after, before) &&
          !contradictedFact(reason, [before]) &&
          !contradictedFact(action, [after])
        )
          return { ids: [id] };
      }
    }
    return;
  }
  if (!deferred.test(outcome)) return requirementEvidence(outcome, reason, ids, segments);
  const subject = outcome.replace(deferred, '');
  const normalize = (value) => key(value).replace(/[呃啊嗯]/gu, '');
  const refersToDecision = (line) =>
    deferred.test(line) && stated(line) && sharesPhrase(subject, normalize(line), 2);
  for (const id of ids) {
    const src = segments[id - 1];
    if (!src) continue;
    for (const line of src.text.split(/(?<=[。！？!?])|\.\s/u)) {
      if (
        !stated(line) ||
        !/等|待|之后|再|前提|\b(?:until|pending|waiting for|once)\b/iu.test(line) ||
        !normalize(line).includes(key(reason))
      )
        continue;
      const clauses = line.split(/[，,；;]/u);
      if (
        clauses.some(
          (part, i) =>
            refersToDecision(part) &&
            (normalize(part).includes(key(reason)) ||
              (/^\s*(?:等|待|until\b|pending\b)/iu.test(clauses[i + 1] || '') &&
                normalize(clauses[i + 1]).includes(key(reason)))),
        )
      )
        return { ids: [id] };
      if (
        !ids.includes(id - 1) ||
        !/^(?:呃|嗯|啊|[，,\s])*(?:等|待|until\b|pending\b)/iu.test(line)
      )
        continue;
      const prior = segments[id - 2];
      const gap = src.start_ms - prior.end_ms;
      if (
        src.speaker &&
        src.speaker === prior.speaker &&
        src.track === prior.track &&
        src.speaker_name !== 'Unknown speaker' &&
        prior.speaker_name !== 'Unknown speaker' &&
        gap >= 0 &&
        gap <= 3000 &&
        refersToDecision(prior.text)
      )
        return { ids: [id - 1, id] };
    }
  }
}

function anchorRank(link, claim, overview, source) {
  if (link.anchorId) return link.anchorId === claim.id ? 6 : 0;
  const outcome = key(link.outcome);
  const score = key(claim.text).includes(outcome)
    ? 4
    : key(claim.section).includes(outcome)
      ? 2
      : link.outcomeId &&
          sharesPhrase(link.outcome, claim.text) &&
          sharesPhrase(link.outcome, source.text)
        ? 1
        : 0;
  if (!score) return 0;
  return score + (overview ? 0 : 1);
}

// 时间条件也会写在动作前，事项只出现在议题标题。两者均须经同一原句核验。
function confirmedSteps(row, ids, segments) {
  const result = [];
  if (!segments || !row.topic || !stated(row.text)) return result;
  for (const clause of row.text.split(/[；;。]/u)) {
    const match = clause.match(/(?:确认|确定)([^，,]{4,48}?)(?:之后|后)[，,]?再([^，,]{4,})$/u);
    if (!match || /(?:不|未|没|无法|尚未|不能|不必|无需|建议)$/u.test(clause.slice(0, match.index)))
      continue;
    const reason = match[1].split(/并|以及|、/u)[0];
    for (const id of ids) {
      for (const line of segments[id - 1].text.split(/(?<=[。！？!?；;])/u)) {
        const step = waitingStep(line);
        const title = step && stepTitle(step, row.topic);
        if (title)
          result.push({
            outcome: title,
            reason,
            action: match[2],
            ids: [id],
            resume: true,
            certainty: 'condition',
          });
      }
    }
  }
  return result;
}

function factRelations(row, ids, segments) {
  const pairs = row.kind === 'open' ? [] : spokenPairs(row.text);
  return [
    ...pairs.map((pair) => ({ ...pair, ids })),
    ...prerequisites(row.text, ids),
    ...confirmedSteps(row, ids, segments),
  ];
}

// 成稿引用范围内的发言按连接词拆出有方向的两侧，仅供模型归纳。分号、换句、换人都中断关联。
function explanationFrames(text, { comparison = false } = {}) {
  const frames = [];
  // 校对因果倒置时短型号和两个字的结果也有区分力。单独生成可读原因仍要求更完整的原句。
  const minimum = comparison ? 2 : 3;
  for (const sentence of text.split(/(?<=[。！？!?；;])|\.\s/u)) {
    const frame = (reason, outcome, condition = false, step) => {
      if (
        !reason ||
        !outcome ||
        /(?:你们|我们|大家|他们|现在|当前|目前|因为|一些|就是|之后|之前|所以|然后|另外|才|而且|但是|还要)$/u.test(
          key(reason),
        ) ||
        key(reason).length < minimum ||
        key(outcome).length < minimum ||
        /(?:的话|的时候|为例|例如|比如|那边|这边|之后|之前)$/u.test(key(outcome)) ||
        /^(?:包括|比如|例如|其中)/u.test(outcome)
      )
        return;
      if (
        /^(?:然后|就是|我们|但是|因为|所以|嗯|呃|啊|那个|这个|还有|的话|可能|也|的|您|对|其实|之前|我|你|现在|大家|觉得|是)+$/u.test(
          key(outcome),
        )
      )
        return;
      frames.push({
        reason: clean(reason),
        outcome: clean(outcome),
        condition,
        tentative: step ? false : speculative(sentence),
        step,
      });
    };
    const step = waitingStep(sentence);
    if (step) frame(step.reason, step.outcome + '，' + step.action, true, step);
    if (
      !asserted(sentence) ||
      /(?:无需|没必要|不需要|未必|不再需要|并未|不必|不能|不等于|举例|比如说|例如)/u.test(sentence)
    )
      continue;
    // 相邻的因果分句不能互相借用左右两端。成对的“因为…所以…”只在后一个词处划分。
    const causes =
      /所以|因此|因而|导致|造成|使得|引起|因为|由于|原因是|需要|取决于|依赖于|\b(?:because|therefore|due to|caused|led to|requires?|depends on|resulted in)\b/giu;
    const marks = [...sentence.matchAll(causes)];
    if (comparison) {
      // “让、使”也可用于请求和指使，仅用于比较两个相反的方向，不能据此认定有因果。
      marks.push(
        ...sentence.matchAll(
          /(?<![即假促致指])使(?!用|得|者|命|劲)|让(?!出|利|步|给|价)|\b(?:makes?|made|causes?)\b/giu,
        ),
      );
      marks.sort((a, b) => a.index - b.index);
    }
    const reverse = /因为|由于|原因是|because|due to/iu;
    for (const [i, m] of marks.entries()) {
      const prev = marks[i - 1],
        next = marks[i + 1];
      const left = clean(sentence.slice(prev ? prev.index + prev[0].length : 0, m.index));
      const right = clean(sentence.slice(m.index + m[0].length, next?.index));
      if (dependency.test(m[0])) {
        if (!/只$/u.test(left))
          frame(right.split(/(?:[，,](?:然后)?(?:再加上|另外|此外|但是))/u)[0], left, true);
      } else if (reverse.test(m[0])) {
        if (next && !dependency.test(next[0])) continue;
        if (key(left).length >= (comparison ? 2 : 4))
          frame(right.split(/[，,]/u)[0], left.split(/[，,]/u).at(-1));
        else {
          if (!left || /^(?:嗯|呃|啊|对)+$/u.test(left)) {
            const [cause, effect] = right.split(/[，,]/u);
            frame(cause, effect);
          }
        }
      } else {
        const reason = left.split(/[，,]/u).at(-1);
        let effect = right;
        if (next && /[，,]/u.test(effect)) effect = effect.split(/[，,]/u)[0];
        if (
          next &&
          !dependency.test(next[0]) &&
          /^(?:可能|也|就|会|还|这|有|所)*$/u.test(key(right))
        ) {
          effect = sentence.slice(next.index + next[0].length, marks[i + 2]?.index);
        }
        frame(reason, effect);
      }
    }
  }
  return frames;
}

// 交付方向也是有向关系。只在原句明确指明接收者、却没有该主体负责交付的证据时拒绝。
// 不从说话人标签推断职务，也不把单纯提到某人当成分工。
function transferRoles(text) {
  const source = text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/的|[ \t]/gu, '');
  const recipients = [],
    senders = [];
  const direct =
    /(?:发给|发送给|交给|交至|提供给|提交给|提交至|转给|寄给|递交给|交付给|分发给|发送至|转至|转交给|发至|发到|送到|提供至|接收方为)([\p{Script=Han}a-z0-9]{2,18})/gu;
  const indirect =
    /(?:向|给)([\p{Script=Han}a-z0-9]{2,10}?)(?=发送|提交|转交|提供|交付|寄送|分发)/gu;
  const afterObject =
    /(?:提供|发送|提交|转交|交付|寄送|分发)[\p{Script=Han}a-z0-9]{1,24}?(?:给|至)([\p{Script=Han}a-z0-9]{2,18})/gu;
  const actor =
    /(?:由|^|[，,。；;])(?:会后|随后|再由|先由|由)?([\p{Script=Han}a-z0-9]{2,12}?)(?:来|再|先|会后|将|会|负责|需|承诺|已|要){0,4}(?:(?:向|给)[\p{Script=Han}a-z0-9]{2,10}?|(?:把|将)(?!由)[\p{Script=Han}a-z0-9]{1,24}?)?(?:发送|发给|提交|转交|提供|交付|寄给|分发)/gu;
  for (const re of [direct, indirect, afterObject])
    for (const [, name] of source.matchAll(re)) recipients.push(name);
  for (const [, name] of source.matchAll(actor)) {
    const sender = name.split('由').at(-1);
    if (sender.length >= 2 && !/^(?:我们?|对方|双方|大家|会议|后续|然后|团队|向|给)/u.test(sender))
      senders.push(sender);
  }
  return { recipients, senders };
}

function swappedRecipient(text, quotes) {
  const { senders } = transferRoles(text);
  if (!senders.length) return false;
  const spoken = quotes.map(transferRoles);
  return senders.some(
    (who) =>
      spoken.some((row) => row.recipients.some((name) => name.startsWith(who))) &&
      !spoken.some((row) => row.senders.includes(who)),
  );
}

// 改写允许跨段归纳，但不能反转已经说清的因果、把明确否定或猜测改成事实。
function inverted(text, quotes) {
  if (swappedRecipient(text, quotes)) return true;
  const stated = explanationFrames(text, { comparison: true });
  if (!stated.length) return false;
  const spoken = quotes.flatMap((q) => explanationFrames(q, { comparison: true }));
  // 一次发言可连续讨论多件事。「不是因为」不能否决另一句中独立的因果或依赖。
  const deniedClauses = quotes
    .flatMap((q) => q.split(/[。！？!?；;]|\.\s/u))
    .filter((s) => negative.test(s));
  for (const pair of stated) {
    const aligns = (a, b) =>
      key(a) === key(b) || sharesPhrase(a, b, Math.min(3, a.length, b.length));
    for (const source of spoken) {
      if (
        aligns(source.reason, pair.outcome) &&
        aligns(source.outcome, pair.reason) &&
        !(aligns(source.reason, pair.reason) && aligns(source.outcome, pair.outcome))
      )
        return true;
    }
    if (
      !negative.test(text) &&
      deniedClauses.some((q) => aligns(pair.reason, q) && aligns(pair.outcome, q))
    )
      return true;
  }
  return false;
}

// 题目和归因两端分别核对。数字、代词、语气和连接词不能单独证明一个事实。
const focus = (text) =>
  meetingNumbers(text)
    .replace(reasonQuestion, '')
    .replace(
      /(?:这个|那个|目前|现在|双方|可以|我们|他们|已经|因此|因为|由于|导致|可能|需要|所以|不能|没有|如何|什么|怎样|哪些|是否)|\b(?:these?|the|that|could|would|have|from|this|with|they|because|should|will|what|which|their|when|there|were|does|why|only|after|before|into|must|some)\b/giu,
      ' ',
    );
function supportedPremise(text, quotes) {
  const label = focus(text);
  const words = label
    .replace(/项目|方案|原因|问题|业务|情况|工作|公司|计划/gu, ' ')
    .match(/[\p{Script=Han}]{2,}|[\p{L}][\p{L}\d]{1,}/gu);
  if (!words) return false;
  const sources = quotes.map((s) => meetingNumbers(s));
  // “暂缓的直接原因是…”的主句只复述了状态。口语常用“等…后再…”表达同一前提。
  if (
    /^(?:暂缓|推迟|暂停|延期|延后)(?:的)?(?:直接|主要|根本|首要)?$/u.test(label.trim()) &&
    sources.some(supportsDeferral)
  )
    return true;
  return words.some((word) =>
    sources.some((source) =>
      sharesPhrase(word, source, /\p{Script=Han}/u.test(word) || /[A-Z\d]/.test(word) ? 2 : 3),
    ),
  );
}
function groundedDirection(text, quotes) {
  if (inverted(text, quotes)) return false;
  const assertion = text.replace(reasonQuestion, '').replace(/[？?]$/u, '。');
  for (const frame of explanationFrames(assertion)) {
    if (frame.condition || frame.step) continue;
    // “量很小，即使精准，也可能导致……”中连接词左侧只有语气词，并非一个新原因。
    if (/^(?:也|就|还|会|有|可能|从而|这|进而|直接|甚至|往往|容易|因此)+$/u.test(frame.reason))
      continue;
    if (!supportedPremise(frame.reason, quotes) || !supportedPremise(frame.outcome, quotes))
      return false;
  }
  return true;
}

module.exports = {
  groundedDirection,
  supportsDeferral,
  supportedPremise,
  inverted,
  asserted,
  quotedEvidence,
  collectRelations,
  factRelations,
  anchorRank,
  explanationFrames,
  stepTitle,
  stepSubject,
  sharesPhrase,
};
