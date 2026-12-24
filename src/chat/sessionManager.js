// @ts-check
const { EventEmitter } = require('node:events');
const { hasSensitiveSource } = require('../services/sensitiveSource');

const key = 'codeSentinel.chat.v2';
const MAX_CONTEXT = 12000;
const MAX_MESSAGE = 24000;

class SessionManager extends EventEmitter {
  /** @param {Pick<import('vscode').ExtensionContext, 'workspaceState'>} context */
  constructor(context) {
    super();
    this.storage = context.workspaceState;
    /** @type {{role: 'user'|'assistant', content: string}[]} */
    this.messages = [];
    /** @type {AbortController | undefined} */
    this.active = undefined;
    this.writes = Promise.resolve();
  }

  async initialize() {
    const stored = this.storage.get(key);
    if (Array.isArray(stored)) this.messages = stored.filter(item =>
      ['user', 'assistant'].includes(item?.role) && typeof item.content === 'string' &&
      item.content.length <= MAX_MESSAGE && !hasSensitiveSource(item.content)).slice(-200);
  }

  getSessionSummary() { return { messageCount: this.messages.length }; }

  saveSession() {
    const snapshot = this.messages.slice();
    this.writes = this.writes.then(() => this.storage.update(key, snapshot))
      .catch(() => { this.emit('notice', 'Chat history could not be saved in VS Code.'); });
    return this.writes;
  }

  clear() {
    this.active?.abort();
    this.active = undefined;
    this.messages = [];
    this.emit('update', { command: 'chatCleared' });
    return this.saveSession();
  }

  /**
   * @param {string} text
   * @param {{command: (text:string, signal:AbortSignal) => Promise<string | undefined>,
   *   generate: (input:string, options:{signal: AbortSignal, timeout:number, ollamaTimeout:number,
   *     maxTokens:number, stream:false, allowFallback:false, quiet:true, systemPrompt:string}) => Promise<string>,
   *   historyLimit:number}} options
   */
  async send(text, { command, generate, historyLimit }) {
    if (typeof text !== 'string' || !text.trim()) return;
    if (this.active) return this.emit('notice', 'Wait for the current response or clear the chat to cancel.');
    if (text.length > MAX_MESSAGE || hasSensitiveSource(text)) {
      return this.emit('notice', 'Use a shorter message and remove potential credentials before sending.');
    }
    const controller = new AbortController();
    this.active = controller;
    const display = (role, content) => this.emit('update', { command: 'addMessage', message: { role, content } });
    display('user', text);
    this.emit('update', { command: 'showTyping' });
    try {
      const local = await command(text, controller.signal);
      if (controller.signal.aborted) return;
      if (local !== undefined) {
        display('assistant', local);
        return; // Command results stay out of future provider context.
      }
      const limit = Number.isFinite(historyLimit) ? Math.min(200, Math.max(0, Math.floor(historyLimit))) : 0;
      const history = [];
      let remaining = MAX_CONTEXT;
      for (let i = this.messages.length - 1; i >= 0 && history.length < limit; i--) {
        const message = this.messages[i];
        remaining -= message.content.length;
        if (remaining < 0) break;
        history.unshift(message);
      }
      const response = await generate(JSON.stringify({ history, question: text }), {
        signal: controller.signal, timeout: 60000, ollamaTimeout: 150000, maxTokens: 2000,
        stream: false, allowFallback: false, quiet: true,
        systemPrompt: 'Answer the current coding question. Use history only as conversation context. Do not claim to have inspected files or run tools.'
      });
      if (controller.signal.aborted) return;
      if (typeof response !== 'string' || !response.trim() || hasSensitiveSource(response)) {
        return this.emit('notice', 'The response was empty or contained a possible credential.');
      }
      display('assistant', response);
      this.messages.push({ role: 'user', content: text }, { role: 'assistant', content: response.slice(0, MAX_MESSAGE) });
      this.messages = limit ? this.messages.slice(-limit) : [];
      await this.saveSession();
    } catch {
      if (!controller.signal.aborted) this.emit('notice', 'Chat could not complete the request. Check the workspace and configured provider.');
    } finally {
      if (this.active === controller) {
        this.active = undefined;
        this.emit('update', { command: 'hideTyping' });
      }
    }
  }
}

module.exports = SessionManager;
