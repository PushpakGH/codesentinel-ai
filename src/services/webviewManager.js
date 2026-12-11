const vscode = require('vscode');
const { randomBytes } = require('node:crypto');
const { reportHtml } = require('../review/reportHtml');

class WebviewManager {
  constructor() { this.currentPanel = null; }

  getPanel() {
    if (this.currentPanel) {
      this.currentPanel.reveal(vscode.ViewColumn.Beside);
      return this.currentPanel;
    }
    const panel = vscode.window.createWebviewPanel('codesentinelReview', 'CodeSentinel Review', vscode.ViewColumn.Beside,
      { enableScripts: true, localResourceRoots: [] });
    this.currentPanel = panel;
    const listener = panel.webview.onDidReceiveMessage(message => {
      if (message?.command !== 'openSource' || message.reportId !== this.reportId || !Number.isInteger(message.index)) return;
      const issue = this.report?.issues[message.index];
      if (issue?.uri || issue?.filePath) void this.openSource(issue).catch(() => vscode.window.showWarningMessage('The reviewed source is no longer available.'));
    });
    panel.onDidDispose(() => { listener.dispose(); this.currentPanel = null; this.report = null; });
    return panel;
  }

  updateContent(report) {
    const panel = this.getPanel();
    this.report = report;
    this.reportId = randomBytes(16).toString('hex');
    panel.webview.html = reportHtml(report, randomBytes(16).toString('hex'), this.reportId);
  }

  async openSource(issue) {
    const location = issue.uri ? vscode.Uri.parse(issue.uri) : vscode.Uri.file(issue.filePath);
    const document = await vscode.workspace.openTextDocument(location);
    const line = issue.line - 1;
    if (line < 0 || line >= document.lineCount || (issue.evidence && !document.lineAt(line).text.includes(issue.evidence))) {
      await vscode.window.showTextDocument(document);
      void vscode.window.showInformationMessage('The editor differs from the reviewed source. Run a new review for current locations.');
      return;
    }
    await vscode.window.showTextDocument(document, { selection: document.lineAt(line).range });
  }

  dispose() { this.currentPanel?.dispose(); }
}

module.exports = new WebviewManager();
