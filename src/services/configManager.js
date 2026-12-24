let vscode;
try {
  vscode = require('vscode');
} catch (e) {
  vscode = {
     workspace: { getConfiguration: () => ({ get: () => '' }) }
  };
}
const fs = require('fs').promises;
const path = require('path');
const { createHash } = require('node:crypto');
const { logger } = require('../utils/logger');
const { GEMINI_KEY, compatibleProviders, chatEndpoint } = require('./providerConfig');

const SECRET_KEY_API_TOKEN = 'codeSentinel.apiKey';

function secretId(target) {
  if (target.id === 'gemini') return SECRET_KEY_API_TOKEN;
  const suffix = target.id === 'openai-compatible'
    ? `.${createHash('sha256').update(target.endpoint).digest('hex')}`
    : '';
  return `${SECRET_KEY_API_TOKEN}.${target.id}${suffix}`;
}

class ConfigManager {
  constructor() {
    this.context = null;
    this.initialized = false;
  }

  /**
   * Initialize with extension context for SecretStorage access
   * @param {vscode.ExtensionContext} context 
   */
  async initialize(context) {
    this.context = context;
    this.initialized = true;
    logger.debug('ConfigManager initialized');
  }

  /**
   * Get secure API key
   */
  async getApiKey(target = GEMINI_KEY) {
    if (!this.initialized) throw new Error('ConfigManager not initialized');
    return this.context.secrets.get(secretId(target));
  }

  /**
   * Save API key securely
   */
  async saveApiKey(key, target = GEMINI_KEY) {
    if (!this.initialized) throw new Error('ConfigManager not initialized');
    await this.context.secrets.store(secretId(target), key);
  }

  /**
   * Delete stored API key
   */
  async deleteApiKey(target = GEMINI_KEY) {
    if (!this.initialized) throw new Error('ConfigManager not initialized');
    await this.context.secrets.delete(secretId(target));
  }

  /**
   * Migrate legacy settings key to SecretStorage
   */
  async migrateSettingsToSecretStorage() {
    const config = vscode.workspace.getConfiguration('codeSentinel');
    const legacyKey = config.get('apiKey');

    if (legacyKey && legacyKey.trim()) {
      await this.saveApiKey(legacyKey);
      await config.update('apiKey', undefined, vscode.ConfigurationTarget.Global);
      return true;
    }
    return false;
  }

  /**
   * Check if running in debug/demo mode
   */
  isDebugMode() {
    return vscode.workspace.getConfiguration('codeSentinel').get('debugMode', false);
  }

  /**
   * Get selected model provider (gemini, ollama, etc)
   */
  getModelProvider() {
    return vscode.workspace.getConfiguration('codeSentinel').get('modelProvider', 'gemini');
  }

  getCompatibleProvider(id) {
    if (!Object.hasOwn(compatibleProviders, id)) return;
    const { label, baseUrl, modelSetting } = compatibleProviders[id];
    const settings = vscode.workspace.getConfiguration('codeSentinel');
    const { endpoint, loopback } = chatEndpoint(baseUrl ?? settings.get('openAICompatibleBaseUrl', ''));
    const model = settings.get(modelSetting, '');
    return { id, label, endpoint, model: typeof model === 'string' ? model.trim() : '', keyRequired: Boolean(baseUrl) || !loopback };
  }

  getCredentialTarget() {
    const provider = this.getModelProvider();
    if (provider === 'auto' || provider === 'gemini') return GEMINI_KEY;
    return this.getCompatibleProvider(provider);
  }

  /**
   * Validate current configuration
   */
  async validateConfig() {
    const errors = [];
    const warnings = [];
    const provider = this.getModelProvider();

    if (provider !== 'auto' && provider !== 'ollama') {
      try {
        const target = this.getCredentialTarget();
        if (!target) {
          errors.push('Select a supported Model Provider in CodeSentinel Settings.');
        } else {
          if (target.id !== 'gemini' && !target.model) errors.push(`${target.label} model ID is missing`);
          if (target.keyRequired !== false && !await this.getApiKey(target)) errors.push(`${target.label} API key is missing`);
        }
      } catch (error) {
        errors.push(error.message);
      }
    }

    return {
      valid: errors.length === 0,
      errors,
      warnings
    };
  }

  /**
   * Add image domains to next.config.ts/mjs/js
   * (NEW FEATURE)
   */
  async addImageDomains(projectPath, domains = ['images.unsplash.com', 'assets.aceternity.com', 'aceternity.com', 'pbs.twimg.com', 'media.licdn.com']) {
    logger.info('🔧 ConfigManager: Updating image domains...');
    
    // 1. Detect Config File
    const configFiles = ['next.config.ts', 'next.config.mjs', 'next.config.js'];
    let configFile = null;
    
    for (const f of configFiles) {
        try {
            await fs.access(path.join(projectPath, f));
            configFile = f;
            break;
        } catch {}
    }
    
    if (!configFile) {
        logger.warn('ConfigManager: No next.config file found.');
        return;
    }
    
    const configPath = path.join(projectPath, configFile);
    let content = await fs.readFile(configPath, 'utf-8');
    
    // 2. Prepare Remote Patterns
    const patterns = domains.map(d => `      { protocol: 'https', hostname: '${d}' }`).join(',\n');
    
    // 3. Inject into Config
    // Regex matches: const nextConfig = { ... } or const nextConfig: NextConfig = { ... }
    const configRegex = /(const nextConfig.*=.*{)/s;
    
    if (content.includes('remotePatterns')) {
        logger.info('ConfigManager: remotePatterns already exists, skipping auto-injection.');
        return;
    }
    
    if (content.match(configRegex)) {
        const insertion = `
  images: {
    remotePatterns: [
${patterns}
    ],
  },`;
        content = content.replace(configRegex, `$1${insertion}`);
        await fs.writeFile(configPath, content);
        logger.info(`✅ Updated ${configFile} with image domains.`);
    } else {
        logger.warn(`ConfigManager: Could not parse ${configFile} structure.`);
    }
  }

  // --- AI Configuration Methods (Restored) ---

  getGeminiModel() {
    return vscode.workspace.getConfiguration('codeSentinel').get('geminiModel', 'gemini-3.5-flash-lite');
  }

  isStreamingEnabled() {
    return vscode.workspace.getConfiguration('codeSentinel').get('enableStreaming', true);
  }

  getMaxTokens() {
    return vscode.workspace.getConfiguration('codeSentinel').get('maxTokens', 8192);
  }

  getOllamaConfig() {
     const config = vscode.workspace.getConfiguration('codeSentinel');
    const baseUrl = config.inspect('ollamaBaseUrl');
    const configured = baseUrl?.workspaceFolderValue ?? baseUrl?.workspaceValue ?? baseUrl?.globalValue;
     return {
        endpoint: configured ?? config.get('ollamaEndpoint') ?? config.get('ollamaBaseUrl', 'http://127.0.0.1:11434'),
        model: config.get('ollamaModel', 'llama3')
     };
  }

  // --- Missing Config Methods ---

  getChatHistoryLimit() {
    return vscode.workspace.getConfiguration('codeSentinel').get('chatHistoryLimit', 50);
  }

  getConfidenceThreshold() {
    return vscode.workspace.getConfiguration('codeSentinel').get('confidenceThreshold', 85);
  }

  isValidatorAgentEnabled() {
    return vscode.workspace.getConfiguration('codeSentinel').get('enableValidatorAgent', true);
  }

  isSecurityAgentEnabled() {
    return vscode.workspace.getConfiguration('codeSentinel').get('enableSecurityAgent', true);
  }

  isAutoFixEnabled() {
    return vscode.workspace.getConfiguration('codeSentinel').get('enableAutoFix', true);
  }

  applyFixesDirectly() {
    return vscode.workspace.getConfiguration('codeSentinel').get('applyFixesDirectly', false);
  }
}

// Export Singleton Instance
module.exports = new ConfigManager();
