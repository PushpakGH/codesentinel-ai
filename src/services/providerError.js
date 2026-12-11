class ProviderError extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'ProviderError';
    this.status = status;
  }

  static fromStatus(label, status) {
    const help = {
      400: 'Check that the selected model supports the requested chat and response format.',
      401: 'Check the API key saved for this provider.',
      402: 'Check the selected model’s pricing and your project’s billing or free quota.',
      403: 'Check the key’s permissions and access to the selected model.',
      404: 'Check the selected model ID and the API Base URL.',
      429: 'Check the provider’s quota and rate limits.'
    };
    const knownStatus = Number.isInteger(status) && status >= 400 && status <= 599;
    const description = knownStatus ? ` returned HTTP ${status}.` : ' returned an error.';
    return new ProviderError(`${label}${description} ${help[status] || 'Check the provider status and try again if appropriate.'}`, knownStatus ? status : undefined);
  }
}

module.exports = ProviderError;
