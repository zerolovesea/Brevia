const {
  wordingEvidence,
  speakerRoles,
  ungroundedAssignment,
  rolesForSources,
} = require('./meeting-wording.cjs');
const { fields } = require('./speech-quantities.cjs');
const { groundedDirection, sharesPhrase, supportsDeferral } = require('./meeting-relations.cjs');
const { meetingNumbers, lostNegation } = require('./summary-facts.cjs');
const { overlapScore } = require('./statement-evidence.cjs');

const proposal =
  /比如|举例|例如|比方|假设|是否|能否|建议|提议|考虑一下|可以考虑|待确认|[？?]$|\b(?:propose[ds]?|suggest(?:ed)?|for example|whether|hypothetically)\b/iu;
const conditional =
  /如果|只有|除非|前提是|满足.{0,8}后|视.{1,12}而定|(?:等|待).{1,16}(?:再|后)|(?:时|的话|情况下)[，,\s]*(?:才|再)|\b(?:if|unless|provided that|subject to|once)\b/iu;
const change =
  /更正|纠正|改为|改成|不再|暂缓|暂不|暂停|先不|先缓|缓一缓|等一等|先放一放|推迟|取消|撤回|作废|改口|\b(?:correction|instead of|changed to|cancel(?:led|ed)?|supersede[ds]?|postpone[d]?|on hold|defer(?:red)?)\b/iu;
const qualifies =
  /建议|举例|示例|提议|待定|尚未|未定|未确认|待确认|确认.{0,12}(?:是否|能否)|考虑|可能|拟|并非|不作为|未达成|假设|有条件|取决于|再决定|仅当|暂不|暂停|延后|搁置|\b(?:example|suggested|proposed|tentative|pending|unconfirmed|undecided|conditional|consider|not yet|may|might)\b/iu;
const agreement =
  /同意|达成一致|确认按|决定|就这么定|就按|定下来|已确定|\b(?:agreed|approved|decided|confirmed)\b/iu;
const denied =
  /(?:不|尚未|未|没有|没能|不能)(?:再|明确)?(?:同意|接受|批准|决定|确认|达成一致|授权|承诺|负责)|拒绝(?:接受|批准|执行)?|\b(?:disagree[ds]?|reject(?:ed)?|(?:not|never)(?: yet)? (?:accept|agree|approv|decid|confirm|commit)\w*)\b/iu;
const reversal = (sentence) => change.test(sentence) || denied.test(sentence);
const agreed = (sentence) => agreement.test(sentence) && !denied.test(sentence);
const assertive =
  /决定|同意|确认|约定|已定|确定|敲定|承诺|负责|即将|目标是|将于|启动|开始|执行|上线|部署|交付|安排|\b(?:will|agreed|approved|decided|confirmed|committed)\b/iu;
const flat = (text) => meetingNumbers(text).toLowerCase().replace(/\s+/gu, '');

// 仅把有具体重合对象的后续更正交给复核，不用时间顺序推断谁的意见生效。
function sameSubject(row, speech) {
  const normalized = flat(speech);
  const existing = /现有|已有|旧版|原有|原版|\b(?:existing|current|legacy)\b/iu;
  const newPlan = /新增|新版|新建|全新|\bnew\b/iu;
  if (
    (existing.test(row.text) &&
      !newPlan.test(row.text) &&
      newPlan.test(speech) &&
      !existing.test(speech)) ||
    (newPlan.test(row.text) &&
      !existing.test(row.text) &&
      existing.test(speech) &&
      !newPlan.test(speech))
  )
    return false;
  if (row.topic && flat(row.topic).length >= 3 && normalized.includes(flat(row.topic))) return true;
  const han = [...row.text.matchAll(/(?=(\p{Script=Han}{4}))/gu)].map((m) => m[1]);
  if (han.some((phrase) => normalized.includes(phrase))) return true;
  const words = row.text.toLowerCase().match(/[a-z]{4,}/g) || [];
  return new Set(words.filter((word) => normalized.includes(word))).size >= 2;
}

// 型号中的数字仍需与原话核对，但不按预算、目标等定量承诺判断举例语气。
const numbers = (text) => flat(text).match(/(?<![a-z\d])\d+(?:[.,]\d+)?%?/gu) || [];
const correction = /(?:更正|纠正|改为|改成|修正|changed to|corrected to|correction)/iu;
const deferral = /暂缓|暂停|暂不|先不|先缓|缓一缓|等一等|先放一放|\b(?:on hold|defer(?:red)?)\b/iu;
const stops =
  /取消|作废|撤回|暂缓|暂不|先不|不再|暂停|推迟|\b(?:cancelled|canceled|withdrawn|deferred|on hold)\b/iu;
const clauses = (text) => text.split(/[。；;]|\.\s/u).filter(Boolean);

// 讨论对象、收件人或肯定答复以外的提问，不能证明谁做出了承诺。
const history =
  /讨论过|讨论了|探讨过|提到过|研究过|仅讨论|只讨论|曾经|此前|已完成|已经提交|提交过|收到|接收了|\b(?:discussed|considered|received|previously)\b/iu;
const undertaking =
  /(?:我们?|我方|这边)(?:到时候|一会儿?|会|将|先|负责|来|去|把)|(?:一会儿?|会后|到时候)(?:发|给|提|交|做|会)|没问题|好的|可以配合|会把|会将|负责|承诺|就先|先把|分工|改为|改成|\b(?:we|i)(?: will|'ll)\b|\b(?:responsible for|will deliver|assigned to)\b/iu;
const specificAssignment =
  /^(?:由)?(?:[\p{Script=Han}]{1,6}(?:组|团队|部门)|[\p{Script=Han}]{2,3})(?:请|要|将|会|明天|下周|周[一二三四五六日])?(?:提交|安排|交付|把|发送|提供|跟进|组织|负责|完成)/u;
const schedule =
  /(?:明天|后天|下周|周[一二三四五六日]|\d+\s*月\s*\d+\s*日).{0,24}(?:提交|安排|交付|发送|提供|跟进|组织|完成)/u;
const attributed =
  /(?:^|[，：,。；\s])(?:由)?((?:[老小]\p{Script=Han}|\p{Script=Han}{1,3}(?:老师|先生|女士|总))(?=提出|建议|表示|同意|承诺|确认|要求)|\p{Script=Han}{2,6}(?=负责|牵头|主导)|[A-Z][a-z]{1,20}(?= (?:will|proposed|agreed|said|owns)))/gu;
function unsupportedActor(row, quotes) {
  for (const match of row.text.matchAll(attributed)) {
    const name = match[1];
    if (
      /^(?:后续|仍由|将由|(?:业务|数据|客户|需求|技术|合作|服务|运营|对|双|我)方|我们|他们|团队)$/u.test(
        name,
      )
    )
      continue;
    if (!quotes.some((q) => q.includes(name))) return true;
    if (
      /^(?:[老小].|.+(?:老师|先生|女士|总))$/u.test(name) &&
      !quotes.some((q) =>
        new RegExp(name + '(?:提出|建议|表示|同意|承诺|确认|要求|负责|牵头|主导)', 'u').test(q),
      )
    )
      return true;
  }
  return false;
}

// 只在改口所在的分句匹配对象。“暂缓甲，继续乙”不能把已约定的乙一起撤掉。
function changeClauses(sentence) {
  if (!reversal(sentence)) return [];
  if (proposal.test(sentence) && !agreed(sentence)) return [];
  const phrases = sentence.split(/，|,(?!\d)/u);
  return phrases.flatMap((phrase, index) => {
    if (!reversal(phrase)) return [];
    // “原定的上线计划，先取消”需要前半句补足主语。
    const isolated =
      /^(?:先|就|现在|暂时)?(?:取消|暂缓|推迟|撤回|作废|改为|改成)(?:了|吧|执行|实施)?$/u.test(
        phrase.trim(),
      );
    // 口语中的“等一等”常与前面的对象隔开一个停顿，索引仅用于选取原段，不拼成判断。
    if (/^\s*(?:呃|嗯|先|再|就)*(?:等一等|缓一缓|先放一放)/u.test(phrase))
      return [phrases.slice(Math.max(0, index - 2), index + 1).join('，')];
    return [isolated && index ? phrases[index - 1] + phrase : phrase];
  });
}

// 原话与成稿共用分句范围。举例和假设可向后延续，明确表态和句末会结束该范围。
// 例如“确认先试五千条，如果有效再追加”中，后半句的条件不能影响先前确认的数量。
const approximate =
  /假如|示例|可能|举个例|估计|也许|预计|大约|仅供参考|个别|^有的|有时|\b(?:for instance|example|potentially|maybe|might|possibly|could|estimate[ds]?|approximately)\b/iu;
function scopedClauses(text) {
  return clauses(text).flatMap((sentence) => {
    let tentative = false;
    return sentence.split(/，|,(?!\d)/u).map((part) => {
      if (proposal.test(part) || conditional.test(part) || approximate.test(part)) tentative = true;
      else if (
        agreed(part) ||
        /(?:确认|确定|实际|本次|最终|本周|\b(?:actually|confirmed|in fact)\b)/iu.test(part)
      )
        tentative = false;
      return { part, tentative };
    });
  });
}
function exampleOrCondition(sentence, values) {
  if (!values.length)
    return conditional.test(sentence) || (proposal.test(sentence) && !agreed(sentence));
  const matches = scopedClauses(sentence).filter(({ part }) =>
    numbers(part).some((value) => values.includes(value)),
  );
  return matches.length > 0 && matches.every((row) => row.tentative);
}

function overstatedMeasure(text, quotes) {
  const facts = ({ part, tentative }) =>
    fields(part)
      .bindings.filter((b) => b.reportable)
      .map((b) => ({ value: b.quantity, tentative }));
  const definite = scopedClauses(text)
    .filter((row) => !row.tentative)
    .flatMap(facts);
  if (!definite.length) return false;
  const sources = quotes.flatMap(scopedClauses).flatMap(facts);
  return definite.some(({ value }) => {
    const relevant = sources.filter((s) => s.value === value);
    return relevant.length > 0 && relevant.every((s) => s.tentative);
  });
}

// “如果评估通过，再扩大试点”跟“评估后扩大试点”的承诺不同。只在后续动作与
// 原话具体对应时检查前提。单独确认了第一步，不代表同时确认所有后续动作。
function missingPrerequisite(text, quotes) {
  const contingent =
    /(?:如果|假如|只有|除非|若是?|仅在|\b(?:if|unless|provided)\b)([^。；？！;!?]{2,80}?)(?:再|才|届时|就会|\bthen\b)([^，。；？！,!?;]{4,})/giu;
  const hedged =
    /取决于|可能|视.+(?:而定|再)|是否|考虑|另行|暂缓|不一定|\b(?:pending|consider|depends)\b/iu;
  const clean = (s) =>
    s.replace(
      /我们|你们|他们|这个|那个|就是|的话|到时候|然后|说呃|如果|若是|\b(?:this|then|when|will|that|only)\b/giu,
      ' ',
    );
  const conditions = quotes.flatMap((q) => [...q.matchAll(contingent)]);
  if (!conditions.length) return false;
  for (const part of clauses(text)) {
    const relevant = conditions.filter(([, , action]) => sameSubject({ text: part }, action));
    if (!relevant.length) continue;
    const declared = [...part.matchAll(contingent)];
    if (!declared.length && hedged.test(part)) continue;
    const supported = (precondition) =>
      relevant.some(([, condition]) => sharesPhrase(clean(precondition), clean(condition), 2));
    if (
      declared.length
        ? declared.some(([, precondition]) => !supported(precondition))
        : !supported(part)
    )
      return true;
  }
  return false;
}

const optional =
  /(?:不|没有|不用|仅|只).{0,24}(?:也(?:是)?可(?:以)?|亦可|即可|也行|也能)|可选|并非必须|不一定要|无需|\b(?:optional|not required|not necessary)\b/iu;
// 规划和复核共用例外含义。疑问或未被接受的设想不作为明确备选项提示。
function hasAlternative(text) {
  return clauses(text).some(
    (part) =>
      optional.test(part) &&
      !/[?？]|能否|是否|可不可以|可否|\b(?:could we|can we|is it possible)\b/iu.test(part),
  );
}

// 归类和共同立场都容易从话题背景误推。引文中至少要出现所指的类别和归属对象。
function unsupportedScope(text, quotes) {
  for (const part of text.split(/[。！？；，,;!?]/u)) {
    const collective = part.match(/^双方(?:都|均|各自|刚刚?|正在|已经|认为|承认)(.{3,})/u);
    if (
      collective &&
      !quotes.some((quote) =>
        quote
          .split(/[。！？；，,;!?]/u)
          .some(
            (phrase) =>
              /双方|两边|我们都|大家都/u.test(phrase) && sharesPhrase(collective[1], phrase, 2),
          ),
      )
    )
      return 'report each side separately and do not attribute one side’s position to both';
    const identity = part.match(
      /^([\p{Script=Han}A-Za-z0-9]{2,18})(?:是|属于)(?!因为|由于|为了|否)([\p{Script=Han}A-Za-z0-9]{2,18})$/u,
    );
    if (!identity || /(?:不|但|只|还|的|就是|则|或|也|都|而|才)$/u.test(identity[1])) continue;
    const subject = flat(identity[1]).slice(-2);
    const category = flat(identity[2]).slice(-2);
    if (
      quotes.some((quote) => flat(quote).includes(subject)) &&
      !quotes.some((quote) => flat(quote).includes(category))
    )
      return 'do not equate the input with another object. State what is done with it in the cited turns';
  }
}

// 复核可以缩短引文，但不能靠删去同一讨论的限定条件，把备选项变成要求。
function overstatedBoundary(text, quotes) {
  const scope = unsupportedScope(text, quotes);
  if (scope) return scope;
  if (overstatedMeasure(text, quotes))
    return 'omit illustrative quantities or label them as examples';
  if (missingPrerequisite(text, quotes))
    return 'state the condition for the later step, or omit that step';
  // 讨论困难、时间或过去的效果不能单独证明决定暂缓。原话可以用先等、满足条件再做来表达。
  if (deferral.test(text) && supportsDeferral(text) && !quotes.some(supportsDeferral))
    return 'retain stated constraints without inferring a decision to defer';
  if (overstatedRequirement(text, quotes))
    return 'name the optional alternative explicitly and cite its source, or omit the disputed requirement';
}

function overstatedRequirement(text, quotes) {
  const mandatory =
    /(?<![不无未]|可能|或许|也许)(?:必须|需(?!求)|务必|一定要)|\b(?:must|mandatory|required to)\b/iu;
  if (!mandatory.test(text)) return;
  const parts = text.split(/[，；。！？;!?]|[.,](?!\d)/u);
  const alternatives = parts.filter((s) => optional.test(s));
  const speech = quotes.flatMap(clauses);
  const options = speech.filter((q) => optional.test(q));
  if (!options.length) return;
  for (const part of parts) {
    if (!mandatory.test(part) || optional.test(part)) continue;
    // “需要样本”只表明需要一个输入；“必须分批提供样本”还约束处理方式。
    // 当可选说法本身包含全部所需对象时，两者可以并存。
    const object = part.match(/^(?:还)?需(?:要)?([\p{Script=Han}]{2,8})$/u)?.[1];
    if (object && options.some((q) => q.includes(object))) continue;
    // 同一对象的不同操作可以有独立要求。口语中的动作和宾语可能被补充说明隔开，
    // 此时要求整项动作有据且后句明确要求该操作，不能只凭共同对象取消前一项的例外。
    const action = part.split(mandatory).at(-1).replace(/^要/u, '');
    if (
      speech.findLastIndex((s) => {
        if (flat(s).includes(flat(part.trim()))) return true;
        if (optional.test(s) || proposal.test(s)) return false;
        if (
          !mandatory.test(s) &&
          !/(?:我们|我方|这边)要(?:先|做|去|把|准备)|\bwe (?:need to|have to)\b/iu.test(s)
        )
          return false;
        const overlap = overlapScore(action, s);
        return overlap.count >= 2 && overlap.ratio >= 0.85;
      }) > speech.findLastIndex((s) => optional.test(s))
    )
      continue;
    const words = [...part.toLowerCase().matchAll(/(?=(\p{Script=Han}{2}))|[a-z]{4,}/gu)]
      .map((m) => m[1] || m[0])
      .filter((s) => !mandatory.test(s));
    if (
      options.some(
        (q) =>
          words.some((word) => q.toLowerCase().includes(word)) &&
          !alternatives.some(
            (option) =>
              sharesPhrase(option, q, 3) &&
              words.some((word) => option.toLowerCase().includes(word)),
          ),
      )
    )
      return true;
  }
  return false;
}

// 解释已给出可选路径时，“为什么必须…”会在标题里重新引入被排除的前提。
// 只转为开放的是非问句，不改动对象、动作和引文。
function questionWithAlternatives(question, points, segments) {
  const cited = points.filter((point) => hasAlternative(point.text)).flatMap((point) => point.ids);
  if (
    !cited.length ||
    !overstatedRequirement(
      question,
      cited.map((n) => segments[n - 1].text),
    )
  )
    return question;
  return question
    .replace(/^(?:为什么|为何|因何)([^，。？?]*?)(必须|需要|一定要|务必)/u, '$1是否$2')
    .replace(/^why must /iu, 'Must ');
}

function unqualified(row, quotes) {
  if (row.kind === 'open') return false;
  const han = /\p{Script=Han}/u;
  if (
    quotes.some((s) => han.test(s) === han.test(row.text)) &&
    !groundedDirection(row.text, quotes)
  )
    return true;
  if (
    unsupportedActor(row, quotes) ||
    lostNegation(row.text, quotes) ||
    overstatedBoundary(row.text, quotes)
  )
    return true;
  const commitment = ['decision', 'action'].includes(row.kind);
  if (commitment && proposal.test(row.text) && !agreed(row.text)) return true;
  const speech = quotes.flatMap(clauses);
  const basis = row.basisIds
    ? quotes.filter((_, i) => row.basisIds.includes(row.ids[i])).flatMap(clauses)
    : speech;
  const assent = (sentence) =>
    agreed(sentence) ||
    /^(?:好[的呀]?|都?可以的?|没问题|行|ok(?:ay)?|yes)[，,。.!！\s]*$/iu.test(sentence.trim());
  if (commitment && row.basisIds && lostNegation(row.text, basis)) return true;
  // 复盘里的“双方同意”也要求真正的答复，不能用发起人自己的提议或一句问题作证。
  if (
    /(?:双方|对方)(?:也|均|已|都|一致|明确|表示)*(?:同意|认可|确认|接受|答应|赞成)|\b(?:both parties|the other party) agreed\b/iu.test(
      row.text,
    ) &&
    !basis.some((s) => assent(s) || /没问题|好的[，,。!！]|可以可以|都可以|没意见|没异议/u.test(s))
  )
    return true;
  if (
    commitment ||
    /(?:已(?:经)?(?:决定|确定|同意|承诺)|双方(?:同意|决定|确认|一致)|达成一致|\b(?:agreed to|has committed|it was decided)\b)/iu.test(
      row.text,
    )
  ) {
    const affirmative = basis.some((s) => {
      if (denied.test(s)) return false;
      if (assent(s) && !proposal.test(s)) return true;
      if (history.test(s) || proposal.test(s) || conditional.test(s)) return false;
      if (stops.test(s) && !reversal(row.text)) return false;
      return (
        undertaking.test(s) ||
        specificAssignment.test(s.trim()) ||
        schedule.test(s) ||
        (commitment && flat(s).includes(flat(row.text).replace(/[。.!！]$/u, '')))
      );
    });
    if (!affirmative) return true;
  }
  if (
    commitment &&
    row.basisIds &&
    basis.every((s) => !assent(s) && (denied.test(s) || proposal.test(s) || conditional.test(s)))
  )
    return true;
  // 请求、能力说明和举例不是接受任务。承诺来源本身应包含答复或明确分工。
  if (
    commitment &&
    row.basisIds &&
    basis.some((s) =>
      /您可以|你(?:们)?可以|能否|可不可以|麻烦|建议|\b(?:could you|would you|can you|please)\b/iu.test(
        s,
      ),
    ) &&
    !basis.some(
      (s) =>
        assent(s) ||
        /我(?:们)?(?:会|将|到时候|来|负责)|没问题|好的|可以配合|\b(?:we|i)(?: will|'ll)\b/iu.test(
          s,
        ),
    )
  )
    return true;
  // “我建议……可以……”即使跨了两个话轮仍只是一项提议。引用本人的表态不能替代答复。
  if (
    commitment &&
    basis.some((s) =>
      /(?:个人|我|我们)(?:的|这边的)?建议|\b(?:I|we) (?:suggest|propose)\b/iu.test(s),
    ) &&
    !speech.some(assent)
  )
    return true;
  // 承诺引文可能正好从“不同意”的第二个字开始，先核对完整分句的语气。
  if (
    (commitment || row.kind === 'overview' || row.state === 'confirmed') &&
    !denied.test(row.text)
  ) {
    const positions = speech.flatMap((sentence) => sentence.split(/，|,(?!\d)/u));
    const last = positions.findLast(
      (part) =>
        (denied.test(part) || agreed(part)) &&
        (sameSubject(row, part) || flat(part).includes(flat(row.text).replace(/[。.!！]$/u, ''))),
    );
    if (last && denied.test(last)) return true;
  }
  // “我建议……若条件允许再试”即便保留了条件，也不能列为双方决定。明确接受可出现在另一句。
  if (
    commitment &&
    quotes.some((quote) => proposal.test(quote)) &&
    !quotes.some((quote) => agreed(quote)) &&
    speech.every((sentence) => proposal.test(sentence) || conditional.test(sentence))
  )
    return true;
  const definite =
    commitment || row.kind === 'overview' || row.state === 'confirmed' || assertive.test(row.text);
  const values = numbers(row.text);
  if (!definite && !values.length) return false;
  if (conditional.test(row.text) || qualifies.test(row.text) || reversal(row.text)) return false;
  // 取消通常不复述原金额。先检查相关的最终表态，再筛选包含数值的原话。
  const latest = speech.findLast((sentence) => sameSubject(row, sentence));
  if (latest && !proposal.test(latest)) {
    if (
      changeClauses(latest).some(
        (part) => (stops.test(part) || denied.test(part)) && sameSubject(row, part),
      )
    )
      return true;
    const replacement = correction.exec(latest);
    if (replacement && values.length) {
      const updated = numbers(latest.slice(replacement.index + replacement[0].length));
      if (updated.length) return !values.every((value) => updated.includes(value));
    }
  }
  if (values.length)
    return values.some((value) => {
      const relevant = speech.filter((sentence) => numbers(sentence).includes(value));
      return relevant.length && relevant.every((sentence) => exampleOrCondition(sentence, [value]));
    });
  if (speech.some(assent)) return false;
  if (
    commitment &&
    row.basisIds &&
    basis.some((s) => undertaking.test(s) && !exampleOrCondition(s, values) && !history.test(s))
  )
    return false;
  const relevant = speech.filter((sentence) => sameSubject(row, sentence));
  return (relevant.length ? relevant : speech).every((sentence) =>
    exampleOrCondition(sentence, []),
  );
}

// 需要保留原句供比较的疑点交给编辑复核。语气和前提已经错误时，从原话重新写该段，
// 不将误写的条件和数字当作下一次生成的模板。
function assertionRisk(row, quotes, roles) {
  const actor = ungroundedAssignment(row.text, quotes, roles);
  if (!actor && !unqualified(row, quotes)) return;
  const boundary = overstatedBoundary(row.text, quotes);
  const disputedAgreement =
    /(?:双方|对方)(?:都|均|已|也|一致|明确|表示)*(?:同意|认可|确认|答应|接受|赞成)|\bboth parties agreed\b/iu.test(
      row.text,
    );
  const reason = [
    disputedAgreement &&
      'separate proposals from commitments. Do not claim agreement without acceptance',
    actor && 'omit unverified actors and organizations. Keep only explicit recipients',
    boundary,
  ]
    .filter(Boolean)
    .join('. ');
  return {
    reason: reason || 'check direction, uncertainty and acceptance',
    redraft: Boolean(boundary || disputedAgreement),
  };
}

function reviewScope(result, segments, clarifications) {
  const roles = speakerRoles(segments);
  const scopes = new Map();
  const contested = new Set();
  const reasons = new Map();
  const changes = [];
  for (const [index, { text }] of segments.entries()) {
    if (!reversal(text)) continue;
    const sentences = clauses(text);
    for (const [n, sentence] of sentences.entries()) {
      // 同一话轮中建议的引导语可能被识别成单独一句。
      if (
        n &&
        proposal.test(sentences[n - 1]) &&
        /(?:如果|建议|比如)(?:说|是|嗯|呃|\s)*$/u.test(sentences[n - 1]) &&
        !agreed(sentence)
      )
        continue;
      for (const clause of changeClauses(sentence)) changes.push({ id: index + 1, text: clause });
    }
  }
  for (const row of result.rows) {
    const quotes = row.ids.map((id) => segments[id - 1].text);
    const later = ['action', 'decision', 'figure', 'overview'].includes(row.kind)
      ? changes.filter((change) => {
          if (change.id <= row.ids.at(-1) || !sameSubject(row, change.text)) return false;
          // 重申暂缓不是撤回。明确的更正、取消或带新数字的改期仍需核对。
          return !(
            deferral.test(row.text) &&
            deferral.test(change.text) &&
            !correction.test(change.text) &&
            !/取消|撤回|作废|cancel|withdraw/iu.test(change.text) &&
            !numbers(change.text).length
          );
        })
      : [];
    const risk = assertionRisk(row, quotes, rolesForSources(roles, row.ids, segments));
    if (
      !later.length &&
      !row.conflict &&
      !risk &&
      !wordingEvidence(row.text, row.ids, clarifications, true).length
    )
      continue;
    if (risk) reasons.set(row, risk.reason);
    const ids = new Set(row.ids);
    for (const change of later) {
      ids.add(change.id);
      // 同一人紧接着补出的条件也要送去核对，不能只截取“等一等”。
      const current = segments[change.id - 1],
        next = segments[change.id];
      if (
        deferral.test(change.text) &&
        next &&
        current.speaker &&
        next.speaker === current.speaker &&
        current.track === next.track &&
        next.start_ms >= current.end_ms &&
        next.start_ms - current.end_ms <= 2500 &&
        /^(?:等一等|等到|等我们|直到|如果|待.+后|until\b|once\b)/iu.test(next.text.trim())
      )
        ids.add(change.id + 1);
    }
    // 未解数字冲突仍以待确认为准，不能自动选取较晚值。
    scopes.set(row, [...ids]);
    if (!row.conflict) contested.add(row);
  }
  return { scopes, contested, reasons };
}

function evidencePriority(text) {
  return reversal(text) ? 0 : proposal.test(text) ? 1 : agreed(text) ? 2 : 3;
}
module.exports = {
  hasAlternative,
  questionWithAlternatives,
  unqualified,
  overstatedBoundary,
  assertionRisk,
  reviewScope,
  evidencePriority,
};
