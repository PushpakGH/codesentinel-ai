const ProviderError = require('./providerError');

async function* eventData(body) {
  const decoder = new TextDecoder();
  let buffer = '';
  let lines = [];
  for await (const chunk of body) {
    buffer += decoder.decode(chunk, { stream: true });
    let newline;
    while ((newline = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, newline).replace(/\r$/, '');
      buffer = buffer.slice(newline + 1);
      if (!line && lines.length) {
        yield lines.join('\n');
        lines = [];
      } else if (line.startsWith('data:')) {
        lines.push(line.slice(5).replace(/^ /, ''));
      }
    }
  }
  buffer += decoder.decode();
  if (buffer.startsWith('data:')) lines.push(buffer.slice(5).replace(/^ /, ''));
  if (lines.length) yield lines.join('\n');
}

function parseMessage(raw, label) {
  let message;
  try {
    message = JSON.parse(raw);
  } catch {
    throw new ProviderError(`${label} returned invalid chat data.`);
  }
  if (message?.error) throw ProviderError.fromStatus(label, Number(message.error.code));
  return message;
}

async function generateCompatible(target, key, prompt, options) {
  const { id, label, model, endpoint, keyRequired } = target;
  const { systemPrompt, maxTokens, temperature, json, stream, onChunk, signal } = options;
  if (!model) throw new ProviderError(`Set the ${label} model ID in CodeSentinel User Settings.`);
  if (!key && keyRequired) throw new ProviderError(`Save an API key for ${label} using CodeSentinel: Configure API Key (Secure).`);

  const messages = [{ role: 'user', content: prompt }];
  if (systemPrompt || json) {
    const content = [systemPrompt, json && 'Return a JSON object.'].filter(Boolean).join('\n');
    messages.unshift({ role: 'system', content });
  }

  let response;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(key ? { Authorization: `Bearer ${key}` } : {}) },
      body: JSON.stringify({
        model, messages, stream,
        max_tokens: maxTokens, temperature,
        ...(json ? { response_format: { type: 'json_object' } } : {}),
        ...(id === 'openrouter' ? { provider: { allow_fallbacks: false } } : {})
      }),
      redirect: 'error',
      signal
    });
  } catch {
    signal?.throwIfAborted();
    throw new ProviderError(`Could not connect to ${label}. Check the Base URL and network connection.`);
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    throw ProviderError.fromStatus(label, response.status);
  }

  let output = '';
  if (stream && response.body && response.headers.get('content-type')?.includes('text/event-stream')) {
    try {
      for await (const event of eventData(response.body)) {
        if (event.trim() === '[DONE]') break;
        const text = parseMessage(event, label)?.choices?.[0]?.delta?.content;
        if (typeof text === 'string' && text) {
          output += text;
          onChunk(text);
        }
      }
    } catch (error) {
      signal?.throwIfAborted();
      if (error instanceof ProviderError) throw error;
      throw new ProviderError(`The ${label} response stream was interrupted.`);
    }
  } else {
    const data = await response.text().catch(() => {
      signal?.throwIfAborted();
      throw new ProviderError(`Could not read the response from ${label}.`);
    });
    output = parseMessage(data, label)?.choices?.[0]?.message?.content;
    if (stream && typeof output === 'string' && output.trim()) onChunk(output);
  }

  if (typeof output !== 'string' || !output.trim()) throw new ProviderError(`${label} returned no text.`);
  return output;
}

module.exports = { generateCompatible };
