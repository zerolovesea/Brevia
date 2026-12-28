const { randomUUID } = require('node:crypto');

// OpenCode Go 也使用带次版本号的模型名，例如 deepseek-v4.1-flash。
const isDeepSeekV4 = (model) => /^deepseek-v4(?:\.\d+)?-(?:pro|flash)$/i.test(model);

function providerErrorText(text) {
  // 兼容纯文本及两种 API 的错误对象，不把回显的请求内容当成错误类型。
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return text;
  }
  const fields = [];
  const errorField =
    /^(?:errors?|inner_?error|details?|cause|code|type|message|reason|param|status|error_?(?:code|message|description))$/i;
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

function providerError(status, body) {
  // 响应可能回显逐字稿或密钥。只保留已识别的错误类型，供兼容重试和界面使用。
  const text = providerErrorText(body);
  const reason = text.replace(/[_-]/g, ' ');
  const contextLimit =
    /exceed.*context|maximum context length|context (?:window|length) (?:limit )?(?:is )?exceeded|prompt (?:is )?too long/i.test(
      reason,
    );
  const outputLimit = /output[^\r\n]{0,80}limit|limit[^\r\n]{0,80}output/i.test(text);
  const auth =
    /error code:\s*1010|API key|Authorization header|invalid_api_key|authentication/i.test(text);
  const detail = contextLimit
    ? ': maximum context length exceeded'
    : outputLimit
      ? ': output token limit exceeded'
      : auth
        ? ': authentication failed'
        : '';
  return Object.assign(new Error(`LLM request failed (${status})${detail}`), {
    status,
    rejectsThinking: (status === 400 || status === 422) && /thinking/i.test(text),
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

// 云端推理只接受调用方已确认分享的文本，重定向不得跨越凭据所属来源。
async function post(endpoint, body, headers, signal) {
  let url = endpoint;
  for (let redirects = 0; redirects < 6; redirects++) {
    const response = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      redirect: 'manual',
      signal,
    });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get('location');
      await response.body?.cancel();
      if (!location) throw new Error('LLM redirect has no location');
      const next = endpointUrl(location, url);
      if (next.origin !== url.origin) throw new Error('Cross-origin LLM redirects are not allowed');
      url = next;
      continue;
    }
    const limit = response.ok ? 8 * 1024 * 1024 : 16 * 1024;
    const parts = [];
    let size = 0;
    for await (const part of response.body || []) {
      size += part.length;
      if (size > limit)
        throw new Error('LLM response exceeds the size limit (HTTP ' + response.status + ')');
      parts.push(part);
    }
    const text = Buffer.concat(parts, size).toString('utf8');
    if (!response.ok) throw providerError(response.status, text);
    try {
      return JSON.parse(text);
    } catch {
      throw new SyntaxError('LLM response is not valid JSON');
    }
  }
  throw new Error('Too many LLM redirects');
}

async function complete(payload, prompt, { signal, timeout = 120, jsonMode = false } = {}) {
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
  if (anthropic) body.max_tokens = payload.max_tokens ?? 2048;
  else {
    body.stream = false;
    if (payload.disable_thinking) body.thinking = { type: 'disabled' };
    if (payload.max_tokens) body.max_tokens = payload.max_tokens;
    if (jsonMode) body.response_format = { type: 'json_object' };
  }
  const seconds = Number(payload.timeout ?? timeout);
  const deadline = AbortSignal.timeout(
    (Number.isFinite(seconds) && seconds > 0 ? seconds : timeout) * 1000,
  );
  const combined = signal ? AbortSignal.any([signal, deadline]) : deadline;
  let data;
  // 各兼容修正最多应用一次，服务端可以按任意顺序报告字段或模型错误。
  for (;;) {
    try {
      data = await post(url, body, headers, combined);
      break;
    } catch (error) {
      if (anthropic) throw error;
      if (body.thinking && error.rejectsThinking) delete body.thinking;
      else if (body.max_tokens && error.requiresCompletionTokens) {
        body.max_completion_tokens = body.max_tokens;
        delete body.max_tokens;
      } else if (error.missingModel && body.model !== body.model.toLowerCase()) {
        body.model = body.model.toLowerCase();
      } else throw error;
    }
  }
  if (
    payload.require_complete &&
    (data?.stop_reason === 'max_tokens' || data?.choices?.[0]?.finish_reason === 'length')
  )
    throw new Error('Model response reached the output limit');
  const message = data?.message?.content != null ? data.message : data?.choices?.[0]?.message;
  const content = message?.content ?? data?.content;
  let toolCall = Array.isArray(message?.tool_calls) && message.tool_calls.length > 0;
  if (Array.isArray(content)) {
    const text = content
      .filter((item) => typeof item?.text === 'string' && (!item.type || item.type === 'text'))
      .map((item) => item.text)
      .join('');
    if (text) return text;
    toolCall ||= content.some((item) => item?.type === 'tool_use');
  } else if (typeof content === 'string' && content.trim()) return content;
  if (typeof data?.output_text === 'string' && data.output_text.trim()) return data.output_text;
  if (toolCall) throw new Error('LLM returned a tool call instead of text');
  throw new Error('LLM response does not contain text');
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
module.exports = { complete, endpointUrl, isDeepSeekV4, listModels };
