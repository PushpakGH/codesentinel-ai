const vscode = require('vscode');
const { randomUUID } = require('node:crypto');
const { proposeFix, assertCurrent } = require('./fixEngine');
const { fingerprint } = require('./reviewEngine');
const { analyzeEntries, withCancellation } = require('./vscodeReview');

const snapshots = new Map();
let provider;

async function showDiff(snapshot, proposal) {
  if (!provider) {
    provider = vscode.workspace.registerTextDocumentContentProvider('codesentinel-fix', {
      provideTextDocumentContent: uri => snapshots.get(uri.path) || ''
    });
    global.extensionContext?.subscriptions.push(provider);
  }
  const id = randomUUID();
  const before = vscode.Uri.parse(`codesentinel-fix:/${id}/original`);
  const after = vscode.Uri.parse(`codesentinel-fix:/${id}/proposed`);
  snapshots.set(before.path, snapshot.source);
  snapshots.set(after.path, proposal.candidate);
  try {
    for (const uri of [before, after]) {
      const document = await vscode.workspace.openTextDocument(uri);
      await vscode.languages.setTextDocumentLanguage(document, snapshot.language);
    }
    await vscode.commands.executeCommand('vscode.diff', before, after, 'CodeSentinel Fix Preview');
  } finally {
    snapshots.delete(before.path);
    snapshots.delete(after.path);
  }
}

function capture(editor, range) {
  const doc = editor.document;
  const effective = range || (!editor.selection.isEmpty ? editor.selection : new vscode.Range(0, 0, doc.lineCount - 1, doc.lineAt(doc.lineCount - 1).text.length));
  return { range: effective, source: doc.getText(), version: doc.version, uri: doc.uri.toString(), language: doc.languageId,
    start: doc.offsetAt(effective.start), end: doc.offsetAt(effective.end) };
}

async function preview(editor, snapshot, proposal, { forcePreview = false,
  confirm = message => vscode.window.showInformationMessage(message, 'Apply Fix', 'Cancel') } = {}) {
  if (proposal.status !== 'ready') return proposal.status;
  assertCurrent(snapshot, editor.document);
  const config = vscode.workspace.getConfiguration('codeSentinel');
  if (forcePreview || !config.get('applyFixesDirectly', false)) {
    await showDiff(snapshot, proposal);
    const note = proposal.syntaxChecked ? 'The proposed file passed the syntax regression check.' : 'Review the changes before applying.';
    if (await confirm(note) !== 'Apply Fix') return 'cancelled';
  }
  assertCurrent(snapshot, editor.document);
  const didApply = await editor.edit(edit => edit.replace(snapshot.range, proposal.replacement));
  if (!didApply) throw new Error('VS Code declined the edit. Generate a new preview.');
  return 'applied';
}

async function runFix(editor, { range, findings, expectedHash, smart = false, forcePreview = false } = {}) {
  if (!vscode.workspace.isTrusted || !vscode.workspace.getConfiguration('codeSentinel').get('enableAutoFix', true)) {
    throw new Error('Enable AI fixes in a trusted workspace to continue.');
  }
  const snapshot = capture(editor, range);
  if (expectedHash && fingerprint(snapshot.source) !== expectedHash) throw new Error('The file changed since review. Run a new review first.');
  const proposal = await withCancellation('Preparing a fix', async (progress, signal) => {
    let issues = findings;
    if (smart && !issues) {
      progress.report({ message: 'Reviewing the selected source' });
      const selected = snapshot.source.slice(snapshot.start, snapshot.end);
      const report = await analyzeEntries([{ source: selected, language: snapshot.language,
        fragment: snapshot.start !== 0 || snapshot.end !== snapshot.source.length }], { signal });
      if (!report.issues.length) return { status: report.summary.partial || report.summary.skipped ? 'incomplete' : 'no-findings' };
      issues = report.issues;
    }
    progress.report({ message: 'Generating and checking the replacement' });
    return await proposeFix(snapshot, { issues, signal });
  });
  if (!proposal) return 'cancelled';
  return await preview(editor, snapshot, proposal, { forcePreview });
}

async function runEditorFix(smart) {
  const editor = vscode.window.activeTextEditor;
  if (!editor) { await vscode.window.showInformationMessage('Open the file you want to fix.'); return; }
  try {
    const status = await runFix(editor, { smart, forcePreview: smart });
    const messages = { applied: 'Fix applied.', unchanged: 'The provider proposed the original code.',
      incomplete: 'Review was incomplete. Review the source or try again before applying a fix.',
      'no-findings': 'The review returned no findings to fix.' };
    if (messages[status]) void vscode.window.showInformationMessage(messages[status]);
    return status;
  } catch (error) { void vscode.window.showErrorMessage(error.message); return 'failed'; }
}

module.exports = { capture, preview, runFix, runEditorFix };
