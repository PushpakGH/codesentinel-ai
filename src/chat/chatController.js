// @ts-check
const vscode = require('vscode');
const path = require('node:path');
const { reviewSummary, dependencySummary } = require('../review/report');
const config = require('../services/configManager');

function summarize(report) {
  if (!report) return 'Review cancelled.';
  return [reviewSummary(report), dependencySummary(report),
    ...report.issues.slice(0, 3).map(issue => `${issue.file} · line ${issue.line} · ${issue.title}`),
    'Open the review report for details.'].filter(Boolean).join('\n');
}

/** @param {string} message @param {AbortSignal} [signal] */
async function chatCommand(message, signal) {
  const query = message.trim();
  if (/^(help|\?)$/i.test(query)) {
    return 'Run “review workspace” or “review folder src” for local import and syntax checks. Use “review current file” or “review File.ts” for AI review. Use “build project” to open Project Builder.';
  }
  if (/^build project$/i.test(query)) {
    await vscode.commands.executeCommand('codeSentinel.generateProject');
    return 'See Project Builder for the build status.';
  }
  const folder = /^review (?:folder|directory) (.+)$/i.exec(query);
  if (folder || /^review (?:all|workspace)$/i.test(query)) {
    const { reviewFolderCommand, reviewWorkspaceCommand } = require('../commands/reviewFolder');
    return summarize(await (folder ? reviewFolderCommand(folder[1], true) : reviewWorkspaceCommand(true)));
  }
  const file = /^review (.+\.(?:[cm]?[jt]sx?|py|java|cpp|cs|go|rb|php|rs|kt|swift|c))$/i.exec(query);
  if (!file && !/^review (?:current|this)(?: file)?$/i.test(query)) return;
  if (!vscode.workspace.isTrusted) return 'Trust the workspace before requesting an AI review.';
  let document = vscode.window.activeTextEditor?.document;
  if (file) {
    const name = file[1].replaceAll('\\', '/');
    if (/[?*{}\[\]]/.test(name) || name.split('/').some(part => part.startsWith('.'))) return 'Enter a literal workspace filename.';
    const matches = await vscode.workspace.findFiles(`**/${name}`, '**/node_modules/**', 2);
    if (!matches.length) return 'No matching workspace file.';
    if (matches.length > 1) return 'Multiple files match. Include the folder in the file path.';
    document = await vscode.workspace.openTextDocument(matches[0]);
  }
  if (!document) return 'Open a source file first.';
  const { reviewCodeForChat } = require('../commands/reviewCode');
  signal?.throwIfAborted();
  return summarize(await reviewCodeForChat(document.getText(), document.languageId, path.basename(document.fileName), document.uri, signal));
}

/** @param {import('vscode').WebviewPanel | import('vscode').WebviewView} view */
function connectChat(view) {
  /** @type {import('./sessionManager') | undefined} */
  const session = global.sessionManager;
  if (!session) throw new Error('Chat is unavailable. Reload the extension.');
  const webview = view.webview;
  webview.options = { enableScripts: true, localResourceRoots: [] };
  const post = message => void webview.postMessage(message);
  const notice = content => post({ command: 'addMessage', message: { role: 'assistant', content } });
  session.on('update', post);
  session.on('notice', notice);
  const listener = webview.onDidReceiveMessage(async message => {
    switch (message?.command) {
      case 'webviewLoaded':
        if (session.messages.length) post({ command: 'restoreHistory', messages: session.messages });
        if (session.active) post({ command: 'showTyping' });
        break;
      case 'clearChat': await session.clear(); break;
      case 'openFullPanel': await vscode.commands.executeCommand('codeSentinel.openChat'); break;
      case 'buildProject': await vscode.commands.executeCommand('codeSentinel.generateProject'); break;
      case 'sendMessage':
        await session.send(message.text, {
          command: chatCommand, historyLimit: config.getChatHistoryLimit(),
          generate: (input, options) => {
            if (!vscode.workspace.isTrusted) throw new Error('Workspace is not trusted.');
            return require('../services/aiClient').generate(input, options);
          }
        });
        break;
    }
  });
  view.onDidDispose(() => {
    listener.dispose();
    session.off('update', post);
    session.off('notice', notice);
  });
}

module.exports = { connectChat, chatCommand };
