const vscode = require('vscode');
const path = require('node:path');
const fs = require('node:fs/promises');
const { folderSources, within, MAX_FILES } = require('../review/sources');
const { reviewSummary } = require('../review/report');
const { withCancellation, analyzeEntries, displayReport } = require('../review/vscodeReview');
const { runFix } = require('../review/vscodeFix');

async function chooseFolder(requested) {
  const workspaces = (vscode.workspace.workspaceFolders || []).filter(item => item.uri.scheme === 'file');
  if (!workspaces.length) throw new Error('Open a local workspace folder.');
  const supplied = typeof requested === 'string' ? requested : requested?.scheme === 'file' ? requested.fsPath : undefined;
  if (supplied) {
    const target = await fs.realpath(path.resolve(workspaces[0].uri.fsPath, supplied));
    const roots = await Promise.all(workspaces.map(item => fs.realpath(item.uri.fsPath)));
    if (!roots.some(root => within(root, target))) throw new Error('Choose a folder inside the workspace.');
    return target;
  }
  const folders = await vscode.window.showOpenDialog({ canSelectFiles: false, canSelectFolders: true,
    canSelectMany: false, defaultUri: workspaces[0].uri, openLabel: 'Select Review Folder' });
  return folders?.[0]?.scheme === 'file' ? await fs.realpath(folders[0].fsPath) : undefined;
}

async function reviewFolderCommand(requested, fromChat = false) {
  try {
    if (!vscode.workspace.isTrusted) throw new Error('Trust the workspace before requesting an AI review.');
    const folder = await chooseFolder(requested);
    if (!folder) return null;
    const report = await withCancellation('Reviewing folder', async (progress, signal) => {
      const data = await folderSources(folder, signal);
      if (!data.sources.length) return analyzeEntries([], { title: 'Folder review', folderPath: folder, ...data });
      if (!fromChat && data.sources.length > 1) {
        const action = await vscode.window.showInformationMessage(`Review ${data.sources.length} source files?`, {
          modal: true, detail: `The configured provider receives eligible source files. The review is limited to ${MAX_FILES} files.`
        }, 'Review');
        if (action !== 'Review') return null;
      }
      return await analyzeEntries(data.sources, { title: 'Folder review', folderPath: folder, signal,
        skipped: data.skipped, limited: data.limited, onFile: (entry, index) => progress.report({ message: `${index + 1}/${data.sources.length} ${entry.file}` }) });
    });
    if (report && fromChat === false) {
      await displayReport(report);
      void vscode.window.showInformationMessage(reviewSummary(report));
    }
    return report;
  } catch (error) { if (fromChat) throw error; void vscode.window.showErrorMessage(error.message); return null; }
}

async function reviewWorkspaceCommand(fromChat = false) {
  const folders = vscode.workspace.workspaceFolders;
  if (!folders?.length) { void vscode.window.showInformationMessage('Open a workspace folder to review.'); return null; }
  const selected = folders.length === 1 || fromChat === true ? folders[0] : await vscode.window.showWorkspaceFolderPick();
  return selected ? await reviewFolderCommand(selected.uri, fromChat === true) : null;
}

async function smartFixFolderCommand(requested) {
  try {
    if (!vscode.workspace.isTrusted || !vscode.workspace.getConfiguration('codeSentinel').get('enableAutoFix', true)) {
      throw new Error('Enable AI fixes in a trusted workspace to continue.');
    }
    const report = await reviewFolderCommand(requested, 'fix');
    if (!report) return;
    if (!report.filesByRisk.length) { void vscode.window.showInformationMessage(reviewSummary(report)); return; }
    const targets = await vscode.window.showQuickPick(report.filesByRisk.map(file => ({
      label: file.file, description: `${file.issues} finding(s)`, file
    })), { canPickMany: true, title: 'Choose files to preview fixes for' });
    if (!targets?.length) return;
    let applied = 0;
    let failed = 0;
    for (const { file } of targets) {
      try {
        const actual = await fs.realpath(file.fullPath);
        if (!within(report.summary.folderPath, actual)) throw new Error('The file moved outside the reviewed folder.');
        const document = await vscode.workspace.openTextDocument(vscode.Uri.file(actual));
        const editor = await vscode.window.showTextDocument(document, { preview: false });
        const range = new vscode.Range(0, 0, document.lineCount - 1, document.lineAt(document.lineCount - 1).text.length);
        const status = await runFix(editor, { range, findings: file.findings, expectedHash: file.sourceHash, forcePreview: true });
        if (status === 'applied') applied++;
        if (status === 'cancelled') break;
      } catch (error) { failed++; void vscode.window.showWarningMessage(`${file.file} · ${error.message}`); }
    }
    void vscode.window.showInformationMessage(`Applied ${applied} of ${targets.length} selected fixes${failed ? ` · ${failed} failed` : ''}.`);
  } catch (error) { void vscode.window.showErrorMessage(error.message); }
}

module.exports = { reviewFolderCommand, reviewWorkspaceCommand, smartFixFolderCommand };
