// 成稿核对与旧纪要的问答展示共用判断，疑问标题本身不能证明存在因果关系。
(() => {
  const reasonQuestion =
    /(?:为什么|为何|因何|是什么导致|出于什么原因|原因是什么|なぜ|^(?:why\b|¿?por qué(?!\p{L})|pourquoi\b|warum\b|почему(?!\p{L})|왜|لماذا))\s*/iu;
  const negative =
    /不是(?:因为|由于)|(?:因为|由于)\s*(?:不是|并非)|并非|并不是|不是.{0,16}(?:导致|造成)|不会导致|未导致|没有导致|not (?:because|due to)|did not cause|ليس بسبب|لم يؤد/iu;
  const uncertain =
    /可能|怀疑|猜测|是不是|是否|并非|并不是|不一定|未必|might|perhaps|possibly|not because|did not cause|ربما|من المحتمل|قد يكون/iu;
  const rules = { reasonQuestion, negative, uncertain };
  if (typeof module === 'object' && module.exports) module.exports = rules;
  else globalThis.BreviaSummaryRules = rules;
})();
