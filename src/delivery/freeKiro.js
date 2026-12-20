// @ts-check
// Model catalog and credential destinations are intentionally fixed. A missing
// price, unknown alias or different response model ends this run.
const base = 'https://api.xkiro.com/v1/';
const { hasSensitiveSource } = require('../services/sensitiveSource');

async function assertFree(model) {
  if (typeof model !== 'string' || !/^[\w.-]+\/[\w.-]+:free$/.test(model)) throw new Error('An explicit free xKiro model is required.');
  const response = await fetch(base + 'models', { redirect: 'error', signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error('Free model verification unavailable.');
  const row = (await response.json()).data?.find(item => item.id === model);
  if (row?.access_tier !== 'free' || row.pricing?.input !== 0 || row.pricing?.output !== 0) {
    throw new Error('The catalog did not confirm free access and zero input/output pricing.');
  }
}

function freeWriter(model, key, signal = undefined) {
  const send = async (system, input, json = true) => {
    const prompt = JSON.stringify(input);
    if (!key || hasSensitiveSource(prompt) || prompt.length > 40000) throw new Error('Missing key or restricted prompt.');
    signal?.throwIfAborted();
    await assertFree(model);
    const timeout = AbortSignal.timeout(240000);
    const response = await fetch(base + 'chat/completions', { method: 'POST', redirect: 'error',
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
      body: JSON.stringify({ model, stream: false, temperature: 0.2, max_tokens: 14000,
        ...(json ? { response_format: { type: 'json_object' } } : {}),
        messages: [{ role: 'system', content: system }, { role: 'user', content: prompt }] }) });
    if (!response.ok) throw new Error('Free xKiro request failed with HTTP ' + response.status);
    const result = await response.json();
    const text = result.choices?.[0]?.message?.content;
    if (result.model !== model || typeof text !== 'string' || !text.trim() ||
        result.choices[0].finish_reason === 'length' || text.includes(key) || hasSensitiveSource(text)) {
      throw new Error('Invalid, incomplete or mismatched free model response.');
    }
    return { text, model, tokens: result.usage?.total_tokens };
  };
  return Object.assign(send, { sourceBudget:26000 });
}

module.exports = { assertFree, freeWriter };
