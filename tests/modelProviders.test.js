const mockSettings = {};
jest.mock('vscode', () => ({
  workspace: { getConfiguration: () => ({ get: (name, fallback) => mockSettings[name] ?? fallback }) }
}), { virtual: true });

const aiClient = require('../src/services/aiClient');
const configManager = require('../src/services/configManager');
const { chatEndpoint } = require('../src/services/providerConfig');
const { reviewSource } = require('../src/review/reviewEngine');
const { proposeFix } = require('../src/review/fixEngine');
const { generateTestsForCode } = require('../src/commands/testGenerator');

const fixture = '// Return the sum of a and b.\nfunction add(a, b) {\n  return a - b;\n}\n';
const correction = fixture.replace('a - b', 'a + b');
const finding = { type: 'bug', severity: 'high', line: 3, evidence: 'return a - b;',
  title: 'Subtracts the arguments', description: 'The function promises a sum.', suggestion: 'Use addition.' };
const completion = content => new Response(JSON.stringify({ choices: [{ message: { content } }] }), {
  headers: { 'Content-Type': 'application/json' }
});
let fetchMock;

beforeEach(async () => {
  for (const key of Object.keys(mockSettings)) delete mockSettings[key];
  const secrets = new Map();
  await configManager.initialize({
    secrets: { get: async id => secrets.get(id), store: async (id, key) => secrets.set(id, key), delete: async id => secrets.delete(id) }
  });
  fetchMock = jest.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Unexpected provider request'));
});

afterEach(() => jest.restoreAllMocks());

test('blocks credential-like prompts and instructions before provider selection', async () => {
  const provider = jest.spyOn(configManager, 'getModelProvider');
  const sample = 'API_KEY=' + 'x'.repeat(24);
  await expect(aiClient.generate(sample)).rejects.toThrow('credentials');
  await expect(aiClient.generate('question', { systemPrompt: sample })).rejects.toThrow('credentials');
  expect(provider).not.toHaveBeenCalled();
  expect(fetchMock).not.toHaveBeenCalled();
});

test('the reusable test-generation tool returns draft code and blocks potential credentials', async () => {
  Object.assign(mockSettings, { modelProvider: 'openai-compatible', openAICompatibleModel: 'fixture',
    openAICompatibleBaseUrl: 'http://127.0.0.1:1234/v1' });
  fetchMock.mockResolvedValueOnce(completion("```javascript\ntest('sum', () => expect(1 + 2).toBe(3));\n```"));
  await expect(generateTestsForCode(correction, 'javascript', 'auto')).resolves.toBe("test('sum', () => expect(1 + 2).toBe(3));");
  await expect(generateTestsForCode('const password = "fixture-only-long-password";', 'javascript', 'auto')).rejects.toThrow('Redact');
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(fetchMock.mock.calls[0][1].body).toContain('using jest');
});

test.each([
  ['openrouter', 'openRouterModel', 'https://openrouter.ai/api/v1/chat/completions'],
  ['xkiro', 'xKiroModel', 'https://api.xkiro.com/v1/chat/completions']
])('%s runs a staged-line review and syntax-checked fix with its selected model and key', async (provider, setting, endpoint) => {
  Object.assign(mockSettings, { modelProvider: provider, [setting]: 'vendor/fixture-model' });
  await configManager.saveApiKey('fixture-gemini-credential');
  await configManager.saveApiKey('fixture-selected-credential', configManager.getCredentialTarget());
  fetchMock.mockResolvedValueOnce(completion(JSON.stringify({ issues: [finding], confidence: 99 })));
  fetchMock.mockResolvedValueOnce(completion(JSON.stringify({ replacement: correction })));

  const result = await reviewSource({ source: fixture, focusLines: [3], language: 'javascript' });
  expect(result).toMatchObject({ status: 'complete', issues: [finding] });
  const snapshot = { source: fixture, language: 'javascript', start: 0, end: fixture.length };
  expect(await proposeFix(snapshot, { issues: result.issues })).toMatchObject({
    status: 'ready', candidate: correction, syntaxChecked: true
  });
  expect(fetchMock).toHaveBeenCalledTimes(2);
  for (const [url, request] of fetchMock.mock.calls) {
    expect(url).toBe(endpoint);
    expect(request).toMatchObject({ method: 'POST', redirect: 'error', headers: { Authorization: 'Bearer fixture-selected-credential' } });
    const body = JSON.parse(request.body);
    expect(body).toMatchObject({ model: 'vendor/fixture-model', stream: false,
      response_format: { type: 'json_object' }, messages: [{ role: 'system' }, { role: 'user' }] });
    if (provider === 'openrouter') expect(body.provider).toEqual({ allow_fallbacks: false });
    else expect(body.provider).toBeUndefined();
  }
  expect(fetchMock.mock.calls.map(([, request]) => JSON.parse(request.body).max_tokens)).toEqual([2200, 5000]);
  expect(await configManager.getApiKey()).toBe('fixture-gemini-credential');
});

test('a 402 gives a clear staged-review error and makes no retry or fallback request', async () => {
  Object.assign(mockSettings, { modelProvider: 'xkiro', xKiroModel: 'vendor/fixture-model' });
  await configManager.saveApiKey('fixture-secret', configManager.getCredentialTarget());
  fetchMock.mockResolvedValueOnce(new Response('Server echoed fixture-secret', { status: 402 }));
  const result = await reviewSource({ source: fixture, focusLines: [3], language: 'javascript' });
  expect(result).toMatchObject({ status: 'partial', ai: 'unavailable', reason: expect.stringContaining('xKiro returned HTTP 402') });
  expect(result.reason).not.toContain('fixture-secret');
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

test('Gemini reads the latest secure key and stops sending requests after deletion', async () => {
  mockSettings.modelProvider = 'gemini';
  const geminiReply = () => new Response(JSON.stringify({
    candidates: [{ content: { parts: [{ text: 'fixture reply' }] }, finishReason: 'STOP' }]
  }));
  fetchMock.mockResolvedValueOnce(geminiReply()).mockResolvedValueOnce(geminiReply());
  await configManager.saveApiKey('fixture-old-gemini');
  expect(await aiClient.generate('fixture', { quiet: true })).toBe('fixture reply');
  await configManager.saveApiKey('fixture-new-gemini');
  expect(await aiClient.generate('fixture', { quiet: true })).toBe('fixture reply');
  await configManager.deleteApiKey();
  await expect(aiClient.generate('fixture', { quiet: true })).rejects.toThrow('Save a Gemini API key');
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(fetchMock.mock.calls.map(([, request]) => request.headers.get('x-goog-api-key'))).toEqual([
    'fixture-old-gemini', 'fixture-new-gemini'
  ]);
});

test('custom credentials stay with their exact endpoint, including its path', async () => {
  Object.assign(mockSettings, { modelProvider: 'openai-compatible', openAICompatibleModel: 'fixture-model',
    openAICompatibleBaseUrl: 'https://example.test/tenant-a/v1/' });
  const original = configManager.getCredentialTarget();
  await configManager.saveApiKey('fixture-tenant-a', original);
  mockSettings.openAICompatibleBaseUrl = 'https://example.test/tenant-b/v1';
  const changed = configManager.getCredentialTarget();
  expect(await configManager.getApiKey(changed)).toBeUndefined();
  await expect(aiClient.generate('fixture', { quiet: true })).rejects.toThrow('Save an API key');
  expect(fetchMock).not.toHaveBeenCalled();
  expect(await configManager.getApiKey(original)).toBe('fixture-tenant-a');
  await configManager.deleteApiKey(original);
  expect(await configManager.getApiKey(original)).toBeUndefined();
});

test.each(['http://example.test/v1', 'https://user:pass@example.test/v1', 'https://example.test/v1?a=b', 'file:///test'])(
  'rejects unsafe custom Base URL %s', baseUrl => expect(() => chatEndpoint(baseUrl)).toThrow('HTTPS Base URL')
);

test('loopback supports keyless streaming and preserves UTF-8 across SSE chunks', async () => {
  Object.assign(mockSettings, { modelProvider: 'openai-compatible', openAICompatibleModel: 'fixture-model',
    openAICompatibleBaseUrl: 'http://127.0.0.1:1234/v1/chat/completions/' });
  const data = new TextEncoder().encode(': comment\r\n\r\ndata: {"choices":[{"delta":{"content":"Café"}}]}\r\n\r\n' +
    'data: {"choices":[{"delta":{"content":"!"}}]}\n\ndata: [DONE]\n\n');
  const body = new ReadableStream({ start(controller) {
    for (const byte of data) controller.enqueue(Uint8Array.of(byte));
    controller.close();
  } });
  fetchMock.mockResolvedValueOnce(new Response(body, { headers: { 'Content-Type': 'text/event-stream' } }));
  const onChunk = jest.fn();
  await expect(aiClient.generate('fixture', { stream: true, onChunk, quiet: true, maxTokens: 30 })).resolves.toBe('Café!');
  expect(onChunk.mock.calls).toEqual([['Café'], ['!']]);
  const [[endpoint, request]] = fetchMock.mock.calls;
  expect(endpoint).toBe('http://127.0.0.1:1234/v1/chat/completions');
  expect(request.headers.Authorization).toBeUndefined();
  expect(JSON.parse(request.body)).toMatchObject({ model: 'fixture-model', stream: true, max_tokens: 30 });
});

test('missing model and pre-aborted signals stop before a provider request', async () => {
  mockSettings.modelProvider = 'openrouter';
  await expect(aiClient.generate('fixture', { quiet: true })).rejects.toThrow('Set the OpenRouter model ID');
  const controller = new AbortController();
  controller.abort(new Error('fixture cancelled'));
  await expect(aiClient.generate('fixture', { quiet: true, signal: controller.signal })).rejects.toThrow('fixture cancelled');
  expect(fetchMock).not.toHaveBeenCalled();
});
