const vscode = require('vscode');
const { reviewBatch, makeReport } = require('./report');

function withCancellation(title, run) {
  return vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title, cancellable: true }, async (progress, token) => {
    const controller = new AbortController();
    const listener = token.onCancellationRequested(() => controller.abort());
    if (token.isCancellationRequested) controller.abort();
    try { return await run(progress, controller.signal); }
    catch (error) { if (!controller.signal.aborted) throw error; return null; }
    finally { listener.dispose(); }
  });
}

function reviewOptions(verify = false) {
  const config = vscode.workspace.getConfiguration('codeSentinel');
  return { security: config.get('enableSecurityAgent', true), verify: verify && config.get('enableValidatorAgent', true),
    threshold: config.get('confidenceThreshold', 85) };
}

async function analyzeEntries(entries, options) {
  const start = Date.now();
  const results = await reviewBatch(entries, { ...options, ...reviewOptions(options.verify) });
  return makeReport(results, { ...options, start });
}

function markdownReport(report) {
  const clean = value => String(value || '').replace(/[\\`*_{}\[\]<>#+.!|]/g, '\\$&');
  const { reviewSummary, dependencySummary } = require('./report');
  const lines = [`# ${clean(report.title)}`, '', clean(reviewSummary(report)), ''];
  if (report.dependencies) lines.push(clean(dependencySummary(report)), '');
  for (const issue of report.issues) {
    lines.push(`## ${clean(issue.title)}`, '', `${clean(issue.file)} · line ${issue.line} · ${issue.severity}`, '', clean(issue.description), '');
    if (issue.suggestion) lines.push(clean(issue.suggestion), '');
  }
  for (const source of report.sources) if (source.reason) lines.push(`- ${clean(source.file)} — ${clean(source.reason)}`);
  return lines.join('\n');
}

async function displayReport(report) {
  const view = vscode.workspace.getConfiguration('codeSentinel').get('displayMode', 'webview');
  if (view !== 'markdown' && global.extensionContext) {
    try {
      const { showReviewResults } = require('../webview/reviewPanel');
      await showReviewResults(report);
      return;
    } catch {
      // The Markdown view retains the report when a webview cannot be opened.
    }
  }
  const doc = await vscode.workspace.openTextDocument({ content: markdownReport(report), language: 'markdown' });
  await vscode.window.showTextDocument(doc, vscode.ViewColumn.Beside);
}

module.exports = { withCancellation, reviewOptions, analyzeEntries, displayReport, markdownReport };
