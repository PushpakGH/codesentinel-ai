const vscode = require('vscode');
const path = require('node:path');
const { withCancellation, analyzeEntries, displayReport } = require('../review/vscodeReview');
const { reviewSummary } = require('../review/report');

async function reviewEditor(mode) {
  try {
    const editor = vscode.window.activeTextEditor;
    if (!editor) { await vscode.window.showInformationMessage('Open a file to review.'); return null; }
    if (mode === 'ai' && !vscode.workspace.isTrusted) throw new Error('Trust the workspace before requesting an AI review.');
    const { document, selection } = editor;
    const fragment = mode === 'ai' && !selection.isEmpty;
    const source = fragment ? document.getText(selection) : document.getText();
    if (!source.trim()) { await vscode.window.showInformationMessage('The source is empty.'); return null; }
    const entry = { source, language: document.languageId, file: path.basename(document.fileName), uri: document.uri.toString(),
      fragment, startLine: fragment ? selection.start.line + 1 : 1 };
    const title = mode === 'local' ? 'Local syntax review' : fragment ? 'Selection review' : 'File review';
    const report = await withCancellation(title, (_, signal) => analyzeEntries([entry], { signal, mode, title, verify: true }));
    if (!report) return null;
    global.treeDataProvider?.addResult(document.fileName, report);
    await displayReport(report);
    void vscode.window.showInformationMessage(reviewSummary(report));
    return report;
  } catch (error) { void vscode.window.showErrorMessage(error.message); return null; }
}

async function reviewCodeForChat(source, language, fileName, uri, signal) {
  if (!vscode.workspace.isTrusted) throw new Error('Trust the workspace before requesting an AI review.');
  const report = await analyzeEntries([{ source, language, file: fileName, uri: uri?.toString() }], { title: `Review of ${fileName}`, verify: true, signal });
  signal?.throwIfAborted();
  global.treeDataProvider?.addResult(uri?.fsPath || fileName, report);
  await displayReport(report);
  return report;
}

module.exports = { reviewCodeCommand: () => reviewEditor('ai'), localReviewCommand: () => reviewEditor('local'), reviewCodeForChat };
