const vscode = require('vscode');
const { stagedSources } = require('../review/gitReview');
const { reviewSummary } = require('../review/report');
const { withCancellation, analyzeEntries, displayReport } = require('../review/vscodeReview');

async function reviewStagedCommand() {
  try {
    if (!vscode.workspace.isTrusted) throw new Error('Trust the workspace before reviewing Git changes.');
    const folders = vscode.workspace.workspaceFolders;
    if (!folders?.length) throw new Error('Open a Git workspace first.');
    const folder = folders.length === 1 ? folders[0] : await vscode.window.showWorkspaceFolderPick({ placeHolder: 'Choose the repository folder to review' });
    if (!folder) return null;
    if (folder.uri.scheme !== 'file') throw new Error('Staged review requires a local Git workspace.');
    const selected = await vscode.window.showQuickPick([
      { label: 'Local syntax review', detail: 'Check staged JavaScript and TypeScript lines without an AI request.', mode: 'local' },
      { label: 'AI review', detail: 'Send eligible staged source snapshots to the configured provider.', mode: 'ai' }
    ], { title: 'Review Staged Changes' });
    if (!selected) return null;
    const report = await withCancellation('Reviewing staged changes', async (progress, signal) => {
      const data = await stagedSources(folder.uri.fsPath, signal);
      if (!data.sources.length && !data.skipped) return { empty: true };
      return await analyzeEntries(data.sources, { mode: selected.mode, signal, title: 'Staged Git review',
        skipped: data.skipped, limited: data.limited, folderPath: data.root,
        onFile: (entry, index) => progress.report({ message: `${index + 1}/${data.sources.length} ${entry.file}` }) });
    });
    if (!report) return null;
    if (report.empty) { void vscode.window.showInformationMessage('Stage source changes to run a review.'); return null; }
    await displayReport(report);
    void vscode.window.showInformationMessage(reviewSummary(report));
    return report;
  } catch (error) { void vscode.window.showErrorMessage(error.message); return null; }
}

module.exports = { reviewStagedCommand };
