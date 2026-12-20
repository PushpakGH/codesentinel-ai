const vscode = require('vscode');
const { readSource } = require('../review/sources');
const { parseBundle, prepareSource, publishSource, sourceLimit } = require('./sourcePlan');
const { isolate, validateProfile } = require('./isolation');
const { localWriter } = require('./offlineModel');
const { freeWriter } = require('./freeKiro');
const { recommend } = require('./toolchains');
const { runContainer } = require('./container');
const { hash } = require('./snapshot');
const recentKey = 'codeSentinel.lastCheckedProfile';

function previewPanel(shots) {
  const images = [390, 768, 1440].flatMap(width => {
    const data = shots.get(width);
    if (!data?.startsWith('/9j/') || data.length > 256 * 1024 || !/^[a-zA-Z0-9+/]+={0,2}$/.test(data)) return [];
    return ['<h2>' + width + ' px</h2><img alt="Browser preview at ' + width +
      ' pixels" width="' + width + '" src="data:image/jpeg;base64,' + data + '">'];
  });
  if (!images.length) return false;
  const panel = vscode.window.createWebviewPanel('codeSentinel.journey', 'Browser previews',
    { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true },
    { enableScripts: false, localResourceRoots: [], enableCommandUris: false });
  panel.webview.html = '<!doctype html><html><head><meta http-equiv="Content-Security-Policy" ' +
    'content="default-src \'none\'; img-src data:; style-src \'unsafe-inline\'">' +
    '<style>img{max-width:100%;height:auto}h2{font-size:14px;margin:22px 0 10px}</style></head>' +
    '<body><h1>Browser previews</h1><p>Local test data · 900 px viewport height</p>' + images.join('') + '</body></html>';
  return true;
}

async function selectProfile(plan, signal, storage) {
  const selection = await recommend(plan, signal);
  const recent = storage?.get(recentKey);
  signal?.throwIfAborted();
  const choices = [];
  if (selection.profile) choices.push({ id: 'auto', label: 'Use detected checks · ' + selection.profile.suite,
    description: selection.profile.image, detail: selection.profile.steps.map(step => step.name).join(' · ') });
  if (recent) choices.push({ id: 'recent', label: 'Reuse last successful custom profile', detail: recent.path });
  choices.push({ id: 'custom', label: 'Choose a trusted JSON profile', detail: selection.reason || 'Use your own checks and requirement mapping.' });
  const picked = await vscode.window.showQuickPick(choices, { title: 'Select verification checks', ignoreFocusOut: true });
  if (!picked || !vscode.workspace.isTrusted) return;
  if (picked.id === 'auto') return selection;
  let filePath;
  if (picked.id === 'recent') filePath = recent.path;
  else {
    const [file] = await vscode.window.showOpenDialog({ title: 'Select a trusted, independent Docker verification profile',
      filters: { JSON: ['json'] }, canSelectMany: false }) || [];
    if (!file || file.scheme !== 'file') return;
    filePath = file.fsPath;
  }
  const raw = await readSource(filePath, sourceLimit);
  const digest = hash(raw);
  if (picked.id === 'recent' && recent.digest !== digest) {
    throw new Error('The saved profile changed. Select its JSON file again to review it.');
  }
  const profile = validateProfile(parseBundle(raw), plan);
  return { profile, recent: { path: filePath, digest } };
}

async function verifyBeforeWrite(prompt, bundle, destination, signal) {
  const cancel = { status: 'cancelled', success: false };
  const config = require('../services/configManager');
  const storage = config.context?.globalState;
  const selection = await selectProfile(prepareSource(prompt, bundle), signal, storage);
  if (!selection) return cancel;
  const { profile } = selection;
  const shots = new Map();
  const capture = !selection.recent && profile.checks.some(f => f.path === 'journey.json');
  const run = capture ? (...args) => runContainer(...args, undefined,
    (width, data) => shots.set(width, data)) : runContainer;
  const show = async content => vscode.window.showTextDocument(await vscode.workspace.openTextDocument({
    language: 'plaintext', content }), { preview: false });
  const description = profile.suite ? ['Automatic checks leave individual requirements unverified.',
    ...(selection.notes || []), ...(selection.tests || []), ''].join('\n') + '\n' : '';
  const content = description + JSON.stringify(profile, null, 2);
  const preview = await show(content);
  const verify = 'Run checks only';
  const local = 'Allow two local Ollama repairs';
  const remote = 'Allow two free xKiro repairs';
  const target = config.getModelProvider() === 'xkiro' ? config.getCredentialTarget() : undefined;
  const options = [{ label: verify, detail: 'No model requests. The source and checks run inside the local container.' }];
  if (profile.editable.length) {
    options.push({ label: local, detail: 'Send selected source and failure details to local Ollama.' });
    if (target?.model?.endsWith(':free')) options.push({ label: remote,
      detail: 'Send selected source, scenarios and diagnostics to ' + target.model + ' after a zero-price catalog check. No fallback.' });
  }
  const choice = await vscode.window.showQuickPick(options, {
    title: 'Run the displayed profile in ' + profile.image + '? No external container network or package downloads.',
    ignoreFocusOut: true });
  if (!choice || !vscode.workspace.isTrusted) return cancel;
  if (preview.document.getText().replace(/\r\n/g, '\n') !== content.replace(/\r\n/g, '\n')) {
    throw new Error('Verification preview changed. Review the original checks again.');
  }
  const model = choice.label === local ? await vscode.window.showInputBox({ prompt: 'Exact installed local model and tag, e.g. qwen2.5:7b' }) : undefined;
  if (choice.label === local && !model) return cancel;
  const checked = await vscode.window.withProgress({ title: 'Isolated project verification',
    location: vscode.ProgressLocation.Notification, cancellable: true }, async (progress, token) => {
    const abort = new AbortController();
    const cancelRun = () => abort.abort();
    const listener = token.onCancellationRequested(cancelRun);
    signal?.addEventListener('abort', cancelRun, { once: true });
    try {
      signal?.throwIfAborted();
      let writer;
      if (model) writer = await localWriter(model, abort.signal);
      if (choice.label === remote) {
        const key = await config.getApiKey(target);
        if (!key) throw new Error('Configure the xKiro key with CodeSentinel: Configure API Key (Secure).');
        writer = freeWriter(target.model, key, abort.signal);
      }
      return await isolate(prompt, bundle, profile, { writer, run, maxRepairs: writer ? 2 : 0,
        signal: abort.signal, onProgress: message => progress.report({ message }) });
    } finally {
      listener.dispose();
      signal?.removeEventListener('abort', cancelRun);
    }
  });
  const report = JSON.stringify(checked.report, null, 2);
  if (checked.status !== 'passed') {
    await show(report + '\n\n' + checked.failure.diagnostic);
    void vscode.window.showWarningMessage('Isolated verification failed. No files were published.');
    return { status: 'failed', success: false, report: checked.report };
  }
  const plan = prepareSource(prompt, checked.bundle);
  const display = [description + report, ...plan.files.map(file => '\n===== ' + file.path + ' =====\n' + file.content)].join('\n');
  const editor = await show(display);
  if (capture && !previewPanel(shots)) {
    void vscode.window.showWarningMessage('Browser checks passed but no bounded preview was available.');
  }
  const save = 'Save Checked Files';
  const summary = profile.suite ? 'Detected checks passed. Individual requirements remain unverified.' : 'All profile checks passed.';
  if (await vscode.window.showInformationMessage(summary + ' Review the final source for ' + destination, save) !== save) return cancel;
  signal?.throwIfAborted();
  if (!vscode.workspace.isTrusted || editor.document.getText().replace(/\r\n/g, '\n') !== display.replace(/\r\n/g, '\n')) {
    throw new Error('Review the unchanged candidate before publishing.');
  }
  const result = await publishSource(prompt, checked.bundle, destination, checked.digest, signal, checked.report);
  if (selection.recent && storage) {
    try { await storage.update(recentKey, selection.recent); }
    catch { void vscode.window.showWarningMessage('Project saved. Could not remember this profile.'); }
  }
  void vscode.window.showInformationMessage(summary + ' See docs/source-plan.json for coverage and repairs.');
  return result;
}

module.exports = { verifyBeforeWrite, previewPanel };
