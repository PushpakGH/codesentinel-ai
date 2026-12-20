const vscode = require('vscode');
const path = require('node:path');
const { readSource } = require('../review/sources');
const { parseBundle, prepareSource, proposeSource, publishSource, sourceLimit } = require('./sourcePlan');
const { proposeWithConfiguredProvider } = require('../builder/projectSpec');
const { scopeChange } = require('./operations');
const { checkTargets } = require('./workspaceChange');
const { shortlist } = require('./kit');
const { planChange, verifyChange, assertCurrent } = require('./repository');

function checkSaved(root, files) {
  const included = new Set(files.map(name => path.resolve(root, name).toLowerCase()));
  if ((vscode.workspace.textDocuments || []).some(doc =>
    doc.isDirty && doc.uri.scheme === 'file' && included.has(doc.uri.fsPath.toLowerCase()))) {
    throw new Error('Save pending project edits before comparing the two versions.');
  }
}

async function reviewChange(prompt, bundle) {
  const plan = prepareSource(prompt, bundle);
  const folder = await vscode.window.showWorkspaceFolderPick({ placeHolder: 'Review changes in a trusted local project' });
  if (!folder || folder.uri.scheme !== 'file') return;
  const root = folder.uri.fsPath;
  const targets = await checkTargets(root, plan.files);
  const inputs = [];
  for (const item of targets) {
    const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(item.target));
    if (doc.isDirty || doc.getText() !== item.original) throw new Error('Save or revert pending editor changes before review.');
    const version = doc.version;
    const proposed = await vscode.workspace.openTextDocument({ language: 'plaintext', content: item.content });
    const after = proposed.getText();
    await vscode.commands.executeCommand('vscode.diff', doc.uri, proposed.uri, 'Review ' + item.path);
    if (await vscode.window.showInformationMessage('Include the proposed edit to ' + item.path + '?', 'Include') !== 'Include') return;
    inputs.push({ doc, version, item, proposed, after });
  }
  const action = 'Apply Unsaved Edits';
  const detail = plan.report.coverage.map((row, i) => row.id + ' · ' + plan.requirements[i].phrase + '\n' + row.scenario).join('\n');
  const compare = 'Verify in Docker';
  const choice = await vscode.window.showWarningMessage('Compare saved and proposed code or apply untested changes?',
    { modal: true, detail }, compare, action);
  if (!vscode.workspace.isTrusted || (choice !== action && choice !== compare)) return;
  if (choice === compare) {
    const change = await planChange(root, prompt, bundle);
    checkSaved(root, change.summary.files);
    const start = 'Run Both Versions';
    if (await vscode.window.showWarningMessage('Run the same offline checks on both versions?', {
      modal: true, detail: JSON.stringify(change.summary, null, 2) }, start) !== start || !vscode.workspace.isTrusted) return;
    const result = await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification,
      title: 'Comparing isolated project versions', cancellable: true }, async (progress, token) => {
      const controller = new AbortController();
      const listener = token.onCancellationRequested(() => controller.abort());
      try {
        return await verifyChange(root, change, { signal: controller.signal, onProgress: message => progress.report({ message }) });
      } finally { listener.dispose(); }
    });
    await vscode.window.showTextDocument(await vscode.workspace.openTextDocument({
      language: 'json', content: JSON.stringify(result, null, 2) }), { preview: false });
    if (result.status !== 'change-passed') {
      void vscode.window.showWarningMessage(result.status + ' · ' + result.failedCheck + '. No edits applied.');
      return;
    }
    if (await vscode.window.showWarningMessage('Both versions passed the displayed checks. Apply the reviewed edits?',
      { modal: true, detail }, action) !== action) return;
    await assertCurrent(root, change.digest);
    checkSaved(root, change.summary.files);
  }
  await checkTargets(root, plan.files);
  const edit = new vscode.WorkspaceEdit();
  for (const { doc, version, item, proposed, after } of inputs) {
    if (!vscode.workspace.isTrusted || doc.isClosed || doc.isDirty || version !== doc.version ||
        doc.getText() !== item.original || proposed.getText() !== after || after.replace(/\r\n/g, '\n') !== item.content.replace(/\r\n/g, '\n')) {
      throw new Error('A reviewed document changed. Preview this proposal again.');
    }
    edit.replace(doc.uri, new vscode.Range(doc.positionAt(0), doc.positionAt(item.original.length)), item.content);
  }
  if (!await vscode.workspace.applyEdit(edit)) throw new Error('Editor rejected the proposed change.');
  void vscode.window.showInformationMessage('Changes applied in the editor. Review, save and run your acceptance checks.');
}

async function reviewSource(prompt, bundle, destination, signal) {
  if (!vscode.workspace.isTrusted) throw new Error('Trust the workspace before reviewing a project change.');
  const plan = prepareSource(prompt, bundle);
  const text = [JSON.stringify({ requirements: plan.requirements, report: plan.report }, null, 2),
    ...plan.files.map(file => '\n===== ' + file.path + ' =====\n' + file.content)].join('\n');
  const preview = await vscode.workspace.openTextDocument({ language: 'plaintext', content: text });
  await vscode.window.showTextDocument(preview, { preview: false });
  const action = 'Prepare Files';
  const verify = 'Verify in Docker';
  const choice = await vscode.window.showWarningMessage('Review source for ' + destination +
    '. Detect checks automatically in Docker, select a trusted profile or prepare unverified files.', verify, action);
  signal?.throwIfAborted();
  if (choice !== action && choice !== verify) return { status: 'cancelled', success: false };
  if (!vscode.workspace.isTrusted || preview.getText().replace(/\r\n/g, '\n') !== text.replace(/\r\n/g, '\n')) {
    throw new Error('Source preview changed. Review the proposal again.');
  }
  if (choice === verify) return require('./vscodeIsolation').verifyBeforeWrite(prompt, bundle, destination, signal);
  return publishSource(prompt, bundle, destination, plan.digest, signal);
}

async function customProject(prompt) {
  if (!vscode.workspace.isTrusted) throw new Error('Trust the workspace before creating source files.');
  const pick = await vscode.window.showQuickPick([
    { label: 'Review local JSON bundle', detail: 'Prepared by you or another agent. No model calls.', id: 'local' },
    { label: 'Export requirements for another agent', detail: 'Open a portable source request. No model calls.', id: 'export' },
    { label: 'Use a local component registry', detail: 'Review matching metadata before one request to your configured provider. Charges may apply.', id: 'kit' },
    { label: 'Request source from configured provider', detail: 'One request. Your provider may charge. No fallback.', id: 'ai' }
  ], { title: 'Any stack · source review' });
  if (!pick) return;
  let bundle;
  if (pick.id === 'local') {
    const [file] = await vscode.window.showOpenDialog({ filters: { JSON: ['json'] }, canSelectMany: false }) || [];
    if (!file) return;
    if (file.scheme !== 'file') throw new Error('Choose a local JSON proposal.');
    const loaded = parseBundle(await readSource(file.fsPath, sourceLimit));
    if (loaded.prompt !== undefined && loaded.prompt !== prompt) throw new Error('The proposal brief does not match your request.');
    bundle = loaded.bundle ?? loaded;
    if (Array.isArray(bundle?.files) && bundle.files.some(item => item?.baseSha256)) return reviewChange(prompt, bundle);
  } else {
    const stack = await vscode.window.showInputBox({ prompt: 'Specify language, framework and storage', ignoreFocusOut: true });
    if (!stack?.trim()) return;
    if (pick.id === 'export') {
      const content = JSON.stringify({ prompt, ...scopeChange(prompt), bundle: { stack,
        files: [{ path: 'README.md', content: '', requirements: ['R1'] }],
        acceptance: scopeChange(prompt).requirements.map(({ id }) => ({ id, scenario: '' })) } }, null, 2);
      return vscode.window.showTextDocument(await vscode.workspace.openTextDocument({ language: 'json', content }));
    }
    const config = require('../services/configManager');
    const provider = config.getModelProvider();
    const target = provider === 'xkiro' ? config.getCredentialTarget() : undefined;
    const free = target?.model?.endsWith(':free');
    if (provider === 'auto') throw new Error('Choose a specific provider before requesting custom source.');
    let kit = [], required = [];
    if (pick.id === 'kit') {
      const [file] = await vscode.window.showOpenDialog({ filters: { JSON: ['json'] }, canSelectMany: false }) || [];
      if (!file || file.scheme !== 'file') return;
      kit = JSON.parse(await readSource(file.fsPath, 8 * 1024 * 1024));
      const candidates = shortlist(kit, prompt);
      if (!candidates.length) throw new Error('No registry matches. Refine the description or choose another registry.');
      const preview = await vscode.workspace.openTextDocument({ language: 'json', content: JSON.stringify(candidates, null, 2) });
      await vscode.window.showTextDocument(preview, { preview: true });
      const selected = await vscode.window.showQuickPick(candidates.map(item => ({
        label: item.name, detail: item.description
      })), { canPickMany: true, title: 'Require selected items · leave empty to let the model choose from the shortlist',
        ignoreFocusOut: true });
      if (!selected) return;
      required = selected.map(item => item.label);
    } else {
      const catalog = [...require('../registry/webKit').webKit(stack), ...require('../registry/reactKit').reactKit(stack)];
      const matches = shortlist(catalog, prompt);
      if (matches.length) {
        const selected = await vscode.window.showQuickPick(matches.map(item => ({
          label: item.name, detail: item.description, picked: true
        })), { canPickMany: true, title: 'Require these registry components · clear selections for custom markup',
          ignoreFocusOut: true });
        if (!selected) return;
        required = selected.map(item => item.label);
        kit = catalog.filter(entry => required.includes(entry.item.name));
      }
    }
    const send = 'Send Once';
    const data = kit.length ? 'brief, stack and displayed registry metadata' : 'brief and stack';
    const pricing = free ? ' using ' + target.model + '? Only after a zero-price catalog check. No fallback.' :
      '? Pricing depends on the configured provider.';
    if (await vscode.window.showWarningMessage('Send the ' + data + ' to ' + provider + pricing, send) !== send) return;
    if (config.getModelProvider() !== provider || (target && config.getCredentialTarget()?.model !== target.model)) {
      throw new Error('Provider or model changed. Review again.');
    }
    bundle = await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: 'Requesting source', cancellable: true },
      async (_, token) => {
        const controller = new AbortController();
        const listener = token.onCancellationRequested(() => controller.abort());
        try {
          let propose = proposeWithConfiguredProvider;
          if (free) {
            const key = await config.getApiKey(target);
            if (!key) throw new Error('Configure the xKiro key with CodeSentinel: Configure API Key (Secure).');
            const write = require('./freeKiro').freeWriter(target.model, key, controller.signal);
            propose = async (raw, options) => (await write(options.systemPrompt, JSON.parse(raw))).text;
          }
          return await proposeSource(prompt, stack, propose, controller.signal, kit, required);
        }
        finally { listener.dispose(); }
      });
  }
  const [parent] = await vscode.window.showOpenDialog({ canSelectFolders: true, canSelectFiles: false, canSelectMany: false }) || [];
  if (!parent || parent.scheme !== 'file') return;
  const name = await vscode.window.showInputBox({ prompt: 'New project folder name',
    validateInput: value => /^[a-z0-9][a-z0-9_-]{0,63}$/i.test(value) ? null : 'Use a simple folder name.' });
  if (!name) return;
  const result = await reviewSource(prompt, bundle, path.join(parent.fsPath, name));
  if (result.status === 'prepared') void vscode.window.showInformationMessage('Files prepared. Review docs/source-plan.json. Application behavior is unverified.');
}
module.exports = { reviewSource, reviewChange, customProject };
