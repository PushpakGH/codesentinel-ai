/**
 * Universal AI Client - Production-Grade
 * Handles both Gemini API and Ollama with automatic fallback
 * Supports BYOK (Bring Your Own Key) and streaming responses
 */

const { GoogleGenerativeAI } = require('@google/generative-ai');
const { Ollama } = require('ollama');
const configManager = require('./configManager');
const ErrorHandler = require('./utils/errorHandler');

class AIClient {
  constructor() {
    this.geminiClient = null;
    this.ollamaClient = null;
    this.currentProvider = null;
    this.requestCount = 0;
    this.startTime = Date.now();
  }

  /**
   * Initialize AI clients based on configuration
   * @returns {Promise<void>}
   */
  async initialize() {
    const provider = configManager.getModelProvider();
    
    try {
      if (provider === 'gemini' || provider === 'auto') {
        await this._initializeGemini();
      }
      
      if (provider === 'ollama' || provider === 'auto') {
        await this._initializeOllama();
      }

      this._log(`✅ AI Client initialized (Provider: ${provider})`, 'info');
    } catch (error) {
      this._log(`⚠️ Initialization warning: ${error.message}`, 'warn');
      throw error;
    }
  }

  /**
   * Initialize Gemini client
   * @private
   */
  async _initializeGemini() {
    const apiKey = await configManager.getApiKey();
    
    if (!apiKey) {
      this._log('No Gemini API key found, skipping Gemini initialization', 'warn');
      return;
    }

    this.geminiClient = new GoogleGenerativeAI(apiKey);
    this._log('✅ Gemini client initialized', 'info');
  }

  /**
   * Initialize Ollama client
   * @private
   */
  async _initializeOllama() {
    const { endpoint } = configManager.getOllamaConfig();
    
    this.ollamaClient = new Ollama({
      host: endpoint
    });

    // Test connection
    try {
      await this.ollamaClient.list();
      this._log('✅ Ollama client initialized and connected', 'info');
    } catch (error) {
      this._log(`⚠️ Ollama not available: ${error.message}`, 'warn');
      this.ollamaClient = null;
    }
  }

  /**
   * Generate AI response with automatic fallback
   * @param {string} prompt - The prompt to send to AI
   * @param {Object} options - Generation options
   * @param {string} options.systemPrompt - System instructions
   * @param {number} options.maxTokens - Max tokens to generate
   * @param {boolean} options.stream - Enable streaming
   * @param {Function} options.onChunk - Streaming callback
   * @returns {Promise<string>}
   */
  async generate(prompt, options = {}) {
    const startTime = Date.now();
    this.requestCount++;
    
    const {
      systemPrompt = '',
      maxTokens = configManager.getMaxTokens(),
      stream = configManager.isStreamingEnabled(),
      onChunk = null,
      temperature = 0.7,
      signal,
      timeout,
      ollamaTimeout,
      json = false,
      jsonSchema,
      quiet = false,
      allowFallback = true
    } = options;
    const provider = configManager.getModelProvider();
    const controller = new AbortController();
    const cancel = () => controller.abort(signal.reason);
    if (signal?.aborted) cancel();
    else signal?.addEventListener('abort', cancel, { once: true });
    let timer;
    let streamed = false;
    const onData = onChunk && (chunk => { streamed = true; onChunk(chunk); });
    const requestOptions = { temperature, json, jsonSchema, signal: signal || timeout || ollamaTimeout ? controller.signal : undefined };
    const run = async selected => {
      controller.signal.throwIfAborted();
      clearTimeout(timer);
      const deadline = selected === 'ollama' ? ollamaTimeout ?? timeout : timeout;
      if (deadline) timer = setTimeout(() => controller.abort(new Error('AI request timed out.')), deadline);
      const generate = selected === 'ollama' ? this._generateWithOllama : this._generateWithGemini;
      const response = await generate.call(this, prompt, systemPrompt, maxTokens, stream, onData, requestOptions);
      controller.signal.throwIfAborted();
      this.currentProvider = selected;
      if (!quiet) this._log(`Response generated in ${Date.now() - startTime}ms (${selected})`, 'info');
      return response;
    };
    try {
      const primary = provider === 'ollama' || (provider === 'auto' && !allowFallback && !await configManager.getApiKey()) ? 'ollama' : 'gemini';
      try { return await run(primary); }
      catch (error) {
        if (provider !== 'auto' || !allowFallback || primary === 'ollama' || streamed || controller.signal.aborted) throw error;
        return await run('ollama');
      }
    } catch (error) {
      if (!quiet && !controller.signal.aborted) ErrorHandler.handleApiError(error, 'AI Generation');
      throw error;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', cancel);
    }
  }

  /**
   * Generate response using Gemini
   * @private
   */
  async _generateWithGemini(prompt, systemPrompt, maxTokens, stream, onChunk, { temperature, signal, json }) {
    if (!this.geminiClient) {
      await this._initializeGemini();
    }

    if (!this.geminiClient) {
      throw new Error('Gemini client not initialized (API key missing?)');
    }

    const modelName = configManager.getGeminiModel();
    this._log(`Using Gemini model: ${modelName}`, 'info');

    const model = this.geminiClient.getGenerativeModel({
      model: modelName,
      systemInstruction: systemPrompt || 'You are an expert code reviewer assistant.'
    });

    const generationConfig = {
      maxOutputTokens: maxTokens,
      temperature,
      ...(json ? { responseMimeType: 'application/json' } : {})
    };

    if (stream && onChunk) {
      // Streaming mode
      const result = await model.generateContentStream({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig
      }, { signal });

      let fullText = '';
      for await (const chunk of result.stream) {
        const chunkText = chunk.text();
        fullText += chunkText;
        onChunk(chunkText);
      }

      return fullText;
    } else {
      // Non-streaming mode
      const result = await model.generateContent({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig
      }, { signal });

      const response = result.response;
      return response.text();
    }
  }

  /**
   * Generate response using Ollama
   * @private
   */
  async _generateWithOllama(prompt, systemPrompt, maxTokens, stream, onChunk, { temperature, signal, json, jsonSchema }) {
    let client = this.ollamaClient;
    if (signal) {
      const { endpoint } = configManager.getOllamaConfig();
      client = new Ollama({ host: endpoint, fetch: (input, init) => fetch(input, { ...init, signal }) });
    } else if (!client) {
      await this._initializeOllama();
      client = this.ollamaClient;
    }

    if (!client) {
      throw new Error('Ollama client not initialized (Is Ollama running?)');
    }

    const { model } = configManager.getOllamaConfig();
    this._log(`Using Ollama model: ${model}`, 'info');

    const fullPrompt = systemPrompt 
      ? `${systemPrompt}\n\n${prompt}`
      : prompt;

    if (stream && onChunk) {
      // Streaming mode
      const response = await client.generate({
        model: model,
        prompt: fullPrompt,
        stream: true,
        ...(json || jsonSchema ? { format: jsonSchema || 'json' } : {}),
        options: { num_predict: maxTokens, temperature }
      });

      let fullText = '';
      for await (const chunk of response) {
        const chunkText = chunk.response;
        fullText += chunkText;
        onChunk(chunkText);
      }

      return fullText;
    } else {
      // Non-streaming mode
      const response = await client.generate({
        model: model,
        prompt: fullPrompt,
        stream: false,
        ...(json || jsonSchema ? { format: jsonSchema || 'json' } : {}),
        options: { num_predict: maxTokens, temperature }
      });

      return response.response;
    }
  }

  /**
   * Get current provider being used
   * @returns {string|null}
   */
  getCurrentProvider() {
    return this.currentProvider;
  }

  /**
   * Get usage statistics
   * @returns {{requestCount: number, uptime: number}}
   */
  getStats() {
    return {
      requestCount: this.requestCount,
      uptime: Date.now() - this.startTime,
      currentProvider: this.currentProvider
    };
  }

  /**
   * Logging utility
   * @private
   */
  _log(message, level = 'info') {
    if (configManager.isDebugMode()) {
      const timestamp = new Date().toISOString();
      console.log(`[AIClient ${level.toUpperCase()}] ${timestamp}: ${message}`);
    }
  }
}

// Export singleton instance
module.exports = new AIClient();
