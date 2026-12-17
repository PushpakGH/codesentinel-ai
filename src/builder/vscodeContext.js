const vscode = require('vscode');
const { repositoryContext } = require('./repositoryContext');
const { randomUUID } = require('node:crypto');

// The index stays local. Only the exact previewed subset may reach a provider or MCP client.
async function previewContext(folder, prompt, audience, signal, confirm = (...args) => vscode.window.showInformationMessage(...args)) {
  const trusted = () => vscode.workspace.isTrusted && folder?.uri.scheme === 'file' &&
    vscode.workspace.workspaceFolders?.some(item => item.uri.fsPath === folder.uri.fsPath);
  if (!trusted()) {
    throw new Error('Choose a trusted local workspace folder.');
  }
  const { context, stats } = await repositoryContext(folder.uri.fsPath, prompt, signal);
  signal?.throwIfAborted();
  const uri = vscode.Uri.parse(`codesentinel-context-${randomUUID()}:/Repository-context.json`);
  const provider = vscode.workspace.registerTextDocumentContentProvider(uri.scheme, {
    provideTextDocumentContent: () => JSON.stringify(context, null, 2)
  });
  let document;
  try { document = await vscode.workspace.openTextDocument(uri); }
  finally { provider.dispose(); }
  await vscode.window.showTextDocument(document, { preview: true });
  const summary = [`${stats.indexed} files indexed`, `${stats.reused} cached`, `${stats.skipped} skipped`, stats.limited && 'scan limit reached'].filter(Boolean).join(' · ');
  const action = audience === 'local' ? 'Use locally' : 'Share this context';
  const description = audience === 'local' ? 'Use this context for the local blueprint?' : `Share the displayed context with ${audience}?`;
  const version = document.version;
  const choice = await confirm(`${description} ${summary}`, action, 'Cancel');
  signal?.throwIfAborted();
  if (choice !== action || document.isClosed || document.isDirty || document.version !== version || !trusted()) {
    throw new Error('Repository context was not approved. Planning stopped.');
  }
  return context;
}

async function chooseContext(prompt, planner) {
  const folders = (vscode.workspace.workspaceFolders || []).filter(folder => folder.uri.scheme === 'file');
  if (!vscode.workspace.isTrusted || !folders.length) return {};
  const selected = await vscode.window.showQuickPick([
    { label: 'Use project description only', detail: 'Skip repository analysis.' },
    ...folders.map(folder => ({ label: `Use context from ${folder.name}`, folder,
      detail: 'Preview matching files, exports, UI libraries and supported TypeScript data models.' }))
  ], { title: 'Project context', ignoreFocusOut: true });
  if (!selected) return;
  if (!selected.folder) return {};
  return vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: 'Preparing project context', cancellable: true },
    async (_, token) => {
      const controller = new AbortController();
      const listener = token.onCancellationRequested(() => controller.abort());
      try {
        const repository = await previewContext(selected.folder, prompt, planner === 'template' ? 'local' : 'the configured AI provider', controller.signal);
        return { repository };
      } finally { listener.dispose(); }
    });
}

module.exports = { chooseContext, previewContext };
