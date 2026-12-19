// @ts-check
// Explicit local inference only. Never follow HTTP redirects, select remote
// aliases or defer the choice of server to provider/environment settings.
const { hasSensitiveSource } = require('../services/sensitiveSource');
const endpoint = 'http://127.0.0.1:11434/api/';

// Constrain local repair decoding as well as checking the completed patch.
// The runtime still enforces line ranges, overlaps and source validation.
function repairFormat(paths, files) {
  const range = files?.length === 1 ? { minimum: files[0].first, maximum: files[0].last } : { minimum: 1 };
  return { type: 'object', required: ['edits'], additionalProperties: false, properties: {
    edits: { type: 'array', minItems: 1, maxItems: 10, items: {
      type: 'object', required: ['path','start','end','code'], additionalProperties: false,
      properties: { path: { type: 'string', enum: paths }, start: { type: 'integer', ...range },
        end: { type: 'integer', ...range }, code: { type: 'string' } }
    } }
  } };
}

async function localWriter(model, signal = undefined) {
  if (typeof model !== 'string' || !/^[\w./-]+:[\w.-]+$/.test(model) || /cloud/i.test(model)) {
    throw new Error('Choose an installed local Ollama model with its explicit tag.');
  }
  const response = await fetch(endpoint + 'tags', { redirect: 'error', signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw new Error('Cannot read local Ollama models.');
  const match = (await response.json()).models.find(item => item.name === model);
  if (!match || match.remote_model || match.remote_host || !(match.size > 0) || !match.digest) {
    throw new Error('The selected local model is unavailable.');
  }
  return async function write(system, input, json = false) {
    const prompt = JSON.stringify(input);
    if (hasSensitiveSource(prompt) || prompt.length > 24000) throw new Error('Shorten or redact the local model input.');
    const timeout = AbortSignal.timeout(600000);
    const format = json && input.allowedPaths?.length ? repairFormat(input.allowedPaths, input.files) : 'json';
    const request = await fetch(endpoint + 'chat', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, redirect: 'error',
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      body: JSON.stringify({ model, stream: false, keep_alive: '2m', ...(json ? { format } : {}),
        messages: [{ role: 'system', content: system }, { role: 'user', content: prompt }],
        options: { num_ctx: 8192, num_predict: 4096, temperature: json ? 0 : 0.15 } })
    });
    if (!request.ok) throw new Error('Local inference failed with HTTP ' + request.status);
    const result = await request.json();
    if (result.model !== model || !result.done || result.done_reason === 'length' || !result.message?.content) {
      throw new Error('Incomplete or mismatched Ollama response.');
    }
    return { text: result.message.content.trim().replace(/^\x60{3}[\w-]*\s*\n|\n\x60{3}$/g, ''),
      model, digest: match.digest, tokens: result.eval_count };
  };
}

module.exports = { localWriter };
