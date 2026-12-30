const { randomUUID } = require('node:crypto');

// 兼容次版本号及供应商的 MMDD / YYYYMMDD 快照名，保留请求中的原始模型名。
const isDeepSeekV4 = (model) =>
  /^deepseek-v4(?:\.\d+)?-(?:pro|flash)(?:-(?:\d{4})?\d{4})?$/i.test(model);

function providerErrorText(text) {
  // 兼容纯文本及两种 API 的错误对象，不把回显的请求内容当成错误类型。
  let data;
  try {
    data = typeof text === 'string' ? JSON.parse(text) : text;
  } catch {
    return text;
  }
  const fields = [];
  const errorField =
    /^(?:errors?|inner_?error|details?|cause|code|type|message|msg|desc|reason|param|status|error_?(?:code|message|description))$/i;
  function collect(value, depth) {
    if (depth > 6 || value == null) return;
    if (typeof value === 'string') fields.push(value);
    else if (Array.isArray(value)) {
      for (const item of value) collect(item, depth + 1);
    } else if (typeof value === 'object') {
      for (const [key, item] of Object.entries(value))
        if (errorField.test(key)) collect(item, depth + 1);
    }
  }
  collect(data, 0);
  return fields.join('\n');
}

// 远端响应在剔除正文前分类，内置运行时与兼容服务按同一套错误语义恢复。
function modelFailure(error) {
  if (error.modelFailure) return error.modelFailure;
  const text = String(error.message || '');
  const reason = text.replace(/[_-]/g, ' ');
  if (error.status === 429 || error.status >= 500) return 'transport';
  if (
    error.status === 401 ||
    /\b(?:HTTP(?:\/[\d.]+)?|status(?: code)?)[:\s]+(?:401|403)\b|error code:\s*1010|API key|Authorization header|invalid_api_key|authentication/i.test(
      text,
    )
  )
    return 'authentication';
  // 只认明确的拦截码或拒绝措辞。审核服务本身不可用不能当作某一段内容被拒。
  if (
    /^(?:content filter(?:ed)?|content policy violation|data inspection failed|sensitive content|content exists risk)$|\b(?:blocked by (?:the )?content filter|violates? (?:our |the )?content policy|content has been filtered)\b|内容.{0,8}(?:审核未通过|审核不通过|涉嫌违规|不合规)|(?:包含|含有|存在|涉及)敏感(?:词|信息|内容)|(?:输入|输出)审核(?:未通过|不通过)/im.test(
      reason,
    )
  )
    return 'filtered';
  if (error.status === 403) return 'authentication';
  if (
    error.status === 413 ||
    /exceed.*context|maximum context length|context (?:window|length) (?:limit )?(?:is )?exceeded|(?:input|prompt) (?:is )?too long|(?:上下文|输入(?:文本|内容|长度|token)).{0,18}(?:超出|超过|过长)/i.test(
      reason,
    )
  )
    return 'context';
  if (
    /output[^\r\n]{0,80}limit|limit[^\r\n]{0,80}output|\bmax tokens\b.{0,48}(?:exceed|must be (?:less than|between|at most)|上限|范围)/i.test(
      reason,
    )
  )
    return 'output';
  if (
    error.name === 'TimeoutError' ||
    /^(?:LLM request failed|LLM response interrupted|Incomplete LLM (?:stream|response)|fetch failed)$|\btimed? out\b|\btimeout\b/iu.test(
      text,
    )
  )
    return 'transport';
}

function providerError(status, body) {
  // 响应可能回显逐字稿或密钥。只保留已识别的错误类型，供兼容重试和界面使用。
  const text = providerErrorText(body);
  const reason = text.replace(/[_-]/g, ' ');
  const category = modelFailure({ message: text, status });
  const optionalField =
    (status === 400 || status === 422) &&
    /unsupported|not (?:support|available|allowed|permitted|recognized)|unknown (?:field|parameter)|unrecognized|incompatible|extra inputs are not permitted|不支持|不兼容/i.test(
      reason,
    );
  const detail =
    {
      context: ': maximum context length exceeded',
      output: ': output token limit exceeded',
      authentication: ': authentication failed',
      filtered: ': content filtered',
    }[category] || '';
  return Object.assign(new Error(`LLM request failed (${status})${detail}`), {
    status,
    modelFailure: category,
    rejectsStream:
      (status === 400 || status === 422) &&
      /\bstream(?:ing)?\b|流式/i.test(reason) &&
      /unsupported|disabled|not (?:support|available|allowed|permitted|recognized)|unknown (?:field|parameter)|unrecognized|must be false|不支持/i.test(
        reason,
      ),
    rejectsJsonMode: optionalField && /response.format|json.object|json.mode/i.test(text),
    rejectsThinking: optionalField && /thinking/i.test(text),
    rejectsTemperature:
      (status === 400 || status === 422) &&
      /\btemperature\b/i.test(reason) &&
      /unsupported|not (?:support|available|allowed|permitted|recognized)|unknown (?:field|parameter)|unrecognized|only (?:the )?default|不支持/i.test(
        reason,
      ),
    requiresCompletionTokens:
      status === 400 && /max_tokens/.test(text) && /max_completion_tokens/.test(text),
    missingModel:
      (status === 400 || status === 404) &&
      /model.{0,80}?(?:not\s+(?:found|supported|exist)|does\s+not\s+exist|unsupported|unknown)|\bmodel_not_found\b|(?:unknown|no\s+such)\s+model\b|模型.{0,20}?(?:不存在|不支持)/i.test(
        text,
      ),
  });
}

function endpointUrl(input, base) {
  const url = URL.parse(input, base);
  if (!url || !['http:', 'https:'].includes(url.protocol) || url.username || url.password)
    throw new Error('Invalid LLM endpoint');
  // URL 已规范化 IP 地址。仅本机推理服务可以不使用 TLS。
  if (url.protocol === 'http:' && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
    throw Object.assign(new Error('error.llm_https'), { code: 'error.llm_https' });
  return url;
}

function serviceEndpoint({ endpoint, format }, list = false) {
  const anthropic = ['anthropic', 'claude'].includes((format || 'openai').toLowerCase());
  const url = endpointUrl(endpoint);
  const pathname = url.pathname.replace(/\/+$/, '');
  if (anthropic) {
    const base = pathname.replace(/\/(?:messages|models)$/, '');
    url.pathname = (base.endsWith('/v1') ? base : base + '/v1') + (list ? '/models' : '/messages');
  } else if (list) {
    const base = pathname.replace(/\/(?:chat(?:\/completions)?|messages|models)$/, '');
    url.pathname = (base || '/v1') + '/models';
  } else if (!pathname || /\/v1(?:\/chat)?$/.test(pathname)) {
    url.pathname = pathname.endsWith('/chat')
      ? pathname + '/completions'
      : (pathname || '/v1') + '/chat/completions';
  }
  return { url, anthropic };
}

function parseResponse(text) {
  try {
    return JSON.parse(text);
  } catch {
    throw new SyntaxError('LLM response is not valid JSON');
  }
}

// 对原始字节计数，包含 SSE 控制帧和未展示的思考内容。中途取消时也要唤醒等待中的读取。
async function* responseChunks(response, signal, strict = false) {
  if (!response.body) return;
  const reader = response.body.getReader();
  const cancel = () => reader.cancel().catch(() => {});
  const decoder = new TextDecoder('utf-8', { fatal: strict });
  const limit = response.ok ? 8 * 1024 * 1024 : 16 * 1024;
  let size = 0;
  signal.addEventListener('abort', cancel, { once: true });
  try {
    for (;;) {
      signal.throwIfAborted();
      const { value, done } = await reader.read().catch(() => {
        signal.throwIfAborted();
        throw new Error('LLM response interrupted');
      });
      signal.throwIfAborted();
      if (done) {
        yield decoder.decode();
        return;
      }
      size += value.byteLength;
      if (size > limit)
        throw new Error('LLM response exceeds the size limit (HTTP ' + response.status + ')');
      yield decoder.decode(value, { stream: true });
    }
  } finally {
    signal.removeEventListener('abort', cancel);
    cancel();
    reader.releaseLock();
  }
}

async function readBody(response, signal) {
  let text = '';
  for await (const chunk of responseChunks(response, signal)) text += chunk;
  return text;
}

// 云端推理只接受调用方已确认分享的文本，重定向不得跨越凭据所属来源。
async function post(endpoint, body, headers, signal, guard) {
  let url = endpoint;
  for (let redirects = 0; redirects < 6; redirects++) {
    signal.throwIfAborted();
    guard?.();
    let response;
    try {
      response = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        redirect: 'manual',
        signal,
      });
    } catch {
      signal.throwIfAborted();
      throw new Error('LLM request failed');
    }
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get('location');
      await response.body?.cancel();
      if (!location) throw new Error('LLM redirect has no location');
      const next = endpointUrl(location, url);
      if (next.origin !== url.origin) throw new Error('Cross-origin LLM redirects are not allowed');
      url = next;
      continue;
    }
    if (!response.ok) throw providerError(response.status, await readBody(response, signal));
    return response;
  }
  throw new Error('Too many LLM redirects');
}

async function complete(
  payload,
  prompt,
  { signal, timeout = 120, jsonMode = false, onPartial, guard } = {},
) {
  if (typeof payload.model !== 'string' || !payload.model.trim())
    throw new Error('Model is required');
  const { url, anthropic } = serviceEndpoint(payload);
  const headers = { 'Content-Type': 'application/json', 'User-Agent': 'Brevia/1.0' };
  // OpenCode Go 按会话标识路由，同一会议的请求复用标识。
  if (payload.provider === 'opencode-go')
    headers['x-opencode-session'] = payload.meeting_id || randomUUID();
  if (payload.api_key) {
    if (typeof payload.api_key !== 'string' || /[^\x20-\x7e]/.test(payload.api_key))
      throw new Error('Invalid LLM API key');
    if (anthropic)
      Object.assign(headers, { 'anthropic-version': '2023-06-01', 'x-api-key': payload.api_key });
    else headers.Authorization = `Bearer ${payload.api_key}`;
  }
  const body = { model: payload.model, messages: [{ role: 'user', content: prompt }] };
  if (Number.isFinite(payload.temperature)) body.temperature = payload.temperature;
  if (anthropic) body.max_tokens = payload.max_tokens ?? 2048;
  else {
    body.stream = false;
    if (payload.disable_thinking) body.thinking = { type: 'disabled' };
    if (payload.max_tokens) body.max_tokens = payload.max_tokens;
    if (jsonMode) body.response_format = { type: 'json_object' };
  }
  if (typeof onPartial === 'function') body.stream = true;
  const seconds = Number(payload.timeout ?? timeout);
  const deadline = AbortSignal.timeout(
    (Number.isFinite(seconds) && seconds > 0 ? seconds : timeout) * 1000,
  );
  const combined = signal ? AbortSignal.any([signal, deadline]) : deadline;
  let response;
  // 各兼容修正最多应用一次，服务端可以按任意顺序报告字段或模型错误。
  for (;;) {
    try {
      response = await post(url, body, headers, combined, guard);
      break;
    } catch (error) {
      if (
        error.modelFailure &&
        !(error.modelFailure === 'output' && error.requiresCompletionTokens)
      )
        throw error;
      if (body.stream && error.rejectsStream) delete body.stream;
      else if (body.temperature != null && error.rejectsTemperature) delete body.temperature;
      else if (anthropic) throw error;
      else if (body.response_format && error.rejectsJsonMode) delete body.response_format;
      else if (body.thinking && error.rejectsThinking) delete body.thinking;
      else if (body.max_tokens && error.requiresCompletionTokens) {
        body.max_completion_tokens = body.max_tokens;
        delete body.max_tokens;
      } else if (error.missingModel && body.model !== body.model.toLowerCase()) {
        body.model = body.model.toLowerCase();
      } else throw error;
    }
  }
  if (typeof onPartial === 'function') return readStream(response, combined, anthropic, onPartial);
  return responseText(parseResponse(await readBody(response, combined)), payload.require_complete);
}

function textBlocks(content) {
  return content
    .filter((item) => typeof item?.text === 'string' && (!item.type || item.type === 'text'))
    .map((item) => item.text)
    .join('');
}

function invalidResponse(message) {
  return Object.assign(new Error(message), { modelFailure: 'response' });
}

function responseText(data, requireComplete) {
  if (requireComplete) {
    if (!data || data.error || data.type === 'error')
      throw Object.assign(new Error('LLM returned an error'), {
        modelFailure: modelFailure({ message: providerErrorText(data) }) || 'response',
      });
    checkStop(data.stop_reason ?? data.choices?.[0]?.finish_reason);
    if (data.choices?.[0]?.message?.refusal) checkStop('refusal');
  }
  const message = data?.message?.content != null ? data.message : data?.choices?.[0]?.message;
  const content = message?.content ?? data?.content;
  let toolCall = Array.isArray(message?.tool_calls) && message.tool_calls.length > 0;
  if (
    requireComplete &&
    (toolCall ||
      message?.function_call ||
      (Array.isArray(content) && content.some((item) => item?.type === 'tool_use')))
  )
    throw invalidResponse('LLM returned a tool call instead of text');
  if (Array.isArray(content)) {
    const text = textBlocks(content);
    if (text) return text;
    toolCall ||= content.some((item) => item?.type === 'tool_use');
  } else if (typeof content === 'string' && content.trim()) return content;
  if (typeof data?.output_text === 'string' && data.output_text.trim()) return data.output_text;
  if (toolCall) throw invalidResponse('LLM returned a tool call instead of text');
  throw invalidResponse('LLM response does not contain text');
}

// 部分代理忽略 stream 或未设置 Content-Type，以首个非空字符区分整包 JSON 和 SSE。
async function* responseEvents(response, signal) {
  let json;
  let pending = '';
  let afterCR = false;
  let event = '';
  let data = [];
  for await (let chunk of responseChunks(response, signal, true)) {
    if (!chunk) continue;
    if (json == null) {
      chunk = chunk.trimStart();
      if (!chunk) continue;
      json = chunk.startsWith('{');
    }
    if (json) {
      pending += chunk;
      continue;
    }
    // CRLF 可能跨两个网络分片。SSE 以空行结束一条事件，多行 data 用换行拼接。
    if (afterCR && chunk.startsWith('\n')) chunk = chunk.slice(1);
    afterCR = chunk.endsWith('\r');
    const lines = chunk.split(/\r\n?|\n/);
    lines[0] = pending + lines[0];
    pending = lines.pop();
    for (const line of lines) {
      if (line.startsWith('data:')) data.push(line.slice(5).trimStart());
      else if (line.startsWith('event:')) event = line.slice(6).trim();
      else if (!line) {
        if (event === 'error') throw new Error('LLM stream returned an error');
        if (data.length) yield { event, data: data.join('\n').trim() };
        event = '';
        data = [];
      } else if (!/^(?:id|retry)?:/.test(line)) throw new Error('Invalid LLM stream event');
    }
  }
  if (json) yield { json: parseResponse(pending) };
  else if (pending || data.length || event) throw new Error('Incomplete LLM stream');
}

function checkStop(reason) {
  if (reason == null) return;
  if (reason === 'content_filter' || reason === 'refusal')
    throw Object.assign(new Error('Incomplete LLM response: content filtered'), {
      modelFailure: 'filtered',
    });
  if (reason === 'length' || reason === 'max_tokens')
    throw new Error('Model response reached the output limit');
  if (reason === 'model_context_window_exceeded')
    throw new Error('Model response exceeded maximum context length');
  if (!['stop', 'end_turn', 'stop_sequence'].includes(reason))
    throw new Error('Incomplete LLM response');
}

// 有的兼容模型把 <think> 写进正文。保留分片末尾可能构成标签的部分，避免预览泄漏。
function visibleOutput(signal, onPartial) {
  let text = '';
  let pending = '';
  let thinking = false;
  return (delta, final = false) => {
    if (typeof delta !== 'string') throw new Error('Invalid LLM stream content');
    const before = text.length;
    let chunk = pending + delta;
    pending = '';
    const last = chunk.lastIndexOf('<');
    if (!final && last >= 0 && chunk.length - last < '</think>'.length) {
      const suffix = chunk.slice(last).toLowerCase();
      if (
        !suffix.endsWith('>') &&
        ('<think>'.startsWith(suffix) || '</think>'.startsWith(suffix))
      ) {
        pending = chunk.slice(last);
        chunk = chunk.slice(0, last);
      }
    }
    for (const part of chunk.split(/(<\/?think>)/i)) {
      if (/^<\/?think>$/i.test(part)) thinking = part[1] !== '/';
      else if (!thinking) text += part;
    }
    if (final && thinking) throw new Error('Incomplete LLM stream');
    if (final && !text.trim()) throw invalidResponse('LLM response does not contain text');
    if (text.length > before) onPartial(text);
    signal.throwIfAborted();
    return text;
  };
}

async function readStream(response, signal, anthropic, onPartial) {
  const append = visibleOutput(signal, onPartial);
  let finished = false;
  for await (const frame of responseEvents(response, signal)) {
    signal.throwIfAborted();
    if (!anthropic && frame.data === '[DONE]') {
      finished = true;
      break;
    }
    const data = frame.json ?? parseResponse(frame.data);
    if (!data || data.error || data.type === 'error')
      throw new Error('LLM stream returned an error');
    if (frame.json) {
      append(responseText(data, true));
      finished = true;
      break;
    }
    if (anthropic) {
      const type = data.type ?? frame.event;
      checkStop(data.stop_reason ?? data.delta?.stop_reason);
      if (type === 'message_stop') {
        finished = true;
        break;
      }
      if (type === 'content_block_start') {
        if (!data.content_block?.type || data.content_block.type === 'tool_use')
          throw new Error('Invalid LLM stream event');
        if (data.content_block.type === 'text') append(data.content_block.text ?? '');
      } else if (type === 'content_block_delta') {
        if (!data.delta?.type) throw new Error('Invalid LLM stream event');
        if (data.delta.type === 'text_delta') append(data.delta.text);
      } else if (!type) throw new Error('Invalid LLM stream event');
    } else {
      if (!Array.isArray(data.choices)) throw new Error('Invalid LLM stream event');
      const choice = data.choices.find((item) => (item?.index ?? 0) === 0);
      if (choice === undefined) continue;
      if (
        !choice ||
        (!choice.finish_reason &&
          (!choice.delta || typeof choice.delta !== 'object' || Array.isArray(choice.delta)))
      )
        throw new Error('Invalid LLM stream event');
      checkStop(choice.finish_reason);
      if (choice.delta?.refusal) checkStop('refusal');
      if (choice.delta?.tool_calls?.length || choice.delta?.function_call)
        throw invalidResponse('LLM returned a tool call instead of text');
      const content = choice.delta?.content;
      if (content != null) {
        if (finished) throw new Error('Invalid LLM stream event');
        append(Array.isArray(content) ? textBlocks(content) : content);
      }
      // 部分兼容服务仅返回明确的 stop 帧，随后关闭连接。
      if (choice.finish_reason) finished = true;
    }
  }
  signal.throwIfAborted();
  if (!finished) throw new Error('Incomplete LLM stream');
  return append('', true);
}

async function listModels(payload) {
  const { url, anthropic } = serviceEndpoint(payload, true);
  const headers = anthropic
    ? { 'anthropic-version': '2023-06-01', 'x-api-key': payload.api_key }
    : { Authorization: 'Bearer ' + payload.api_key };
  const response = await fetch(url, {
    headers,
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error('HTTP ' + response.status);
  }
  const chunks = [];
  let length = 0;
  for await (const chunk of response.body) {
    length += chunk.length;
    if (length > 8 * 1024 * 1024) throw new Error('Model list too large');
    chunks.push(chunk);
  }
  let body;
  try {
    body = JSON.parse(Buffer.concat(chunks, length).toString('utf8'));
  } catch {
    throw new SyntaxError('Model list is not valid JSON');
  }
  const data = body?.data ?? body?.models ?? body;
  if (!Array.isArray(data)) return [];
  return [
    ...new Set(
      data
        .map((row) => (typeof row === 'string' ? row : (row?.id ?? row?.name)))
        .filter((id) => typeof id === 'string' && id.trim() && id.length <= 128),
    ),
  ].sort();
}
module.exports = { modelFailure, complete, endpointUrl, isDeepSeekV4, listModels };
