const GEMINI_KEY = Object.freeze({ id: 'gemini', label: 'Gemini' });

const compatibleProviders = Object.freeze({
  openrouter: { label: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', modelSetting: 'openRouterModel' },
  xkiro: { label: 'xKiro', baseUrl: 'https://api.xkiro.com/v1', modelSetting: 'xKiroModel' },
  'openai-compatible': { label: 'OpenAI-compatible provider', modelSetting: 'openAICompatibleModel' }
});

function chatEndpoint(baseUrl) {
  let url;
  try {
    url = new URL(baseUrl);
  } catch {
    throw new Error('Set a valid OpenAI-compatible Base URL in CodeSentinel User Settings.');
  }

  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if ((url.protocol !== 'https:' && !(loopback && url.protocol === 'http:')) ||
      url.username || url.password || url.search || url.hash) {
    throw new Error('Use an HTTPS Base URL without credentials, a query, or a fragment. HTTP is supported on loopback only.');
  }

  const basePath = url.pathname.replace(/\/+$/, '');
  url.pathname = basePath.endsWith('/chat/completions') ? basePath : `${basePath}/chat/completions`;
  return { endpoint: url.href, loopback };
}

module.exports = { GEMINI_KEY, compatibleProviders, chatEndpoint };
