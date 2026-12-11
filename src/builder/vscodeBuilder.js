const vscode = require('vscode');
const { buildProject } = require('./buildProject');
const { STACKS } = require('./projectSpec');

async function runBuilder(request, onProgress) {
  if (!vscode.workspace.isTrusted) return { status: 'failed', success: false, error: 'Trust the workspace before building a project.' };
  const settings = vscode.workspace.getConfiguration('codeSentinel');
  const install = settings.get('autoInstallDependencies', true);
  const useAI = settings.get('projectBuilderUseAI', false);
  return vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: 'Building project', cancellable: true }, async (progress, token) => {
    const controller = new AbortController();
    const cancellation = token.onCancellationRequested(() => controller.abort());
    if (token.isCancellationRequested) controller.abort();
    try {
      let percent = 0;
      return await buildProject({ ...request, install }, {
        signal: controller.signal,
        approve: async ({ spec, source, notice }, destination, willInstall) => {
          const details = [
            destination, `${STACKS[spec.stack]} · ${source === 'ai' ? 'AI plan' : 'Starter plan'}`,
            `Pages: ${spec.pages.map(page => page.route).join(', ')}`,
            spec.entity ? `Database: MongoDB · ${spec.entity.label} · ${spec.entity.fields.map(field => field.label).join(', ')}` : 'Scope: informational pages',
            willInstall ? 'Install locked dependencies, check types, build, and start the app for a local check.' : 'Write source files. Install and verification are disabled in settings.',
            notice
          ].filter(Boolean).join('\n');
          return await vscode.window.showInformationMessage(`Build ${spec.title}?`, { modal: true, detail: details }, 'Build Project') === 'Build Project';
        },
        propose: useAI ? (context, options) => require('../services/aiClient').generate(context, {
          ...options, timeout: 30000, allowFallback: false, quiet: true, json: true
        }) : undefined,
        onProgress: (message, increment) => {
          progress.report({ message, increment });
          percent = Math.min(100, percent + increment);
          onProgress?.(message, percent);
        },
        saveCheckpoint: async (status, checkpoint) => global.projectHistoryProvider?.addBuild(status, checkpoint)
      });
    } finally {
      cancellation.dispose();
    }
  });
}

function showBuildResult(result) {
  if (result.status === 'cancelled') return;
  if (result.status === 'failed') {
    const { logger } = require('../utils/logger');
    logger.error('Project build failed:', result.error);
    void vscode.window.showErrorMessage((result.error || 'Project generation failed.').slice(0, 300), 'View Logs')
      .then(action => { if (action === 'View Logs') logger.show(); });
    return;
  }
  const label = result.status === 'prepared' ? 'Project files prepared. Install dependencies and verify the build.' : 'Project built, typechecked, and started successfully.';
  const message = [label, result.database && 'Start MongoDB or configure MONGODB_URI to use the records page.', result.notice].filter(Boolean).join(' ');
  void vscode.window.showInformationMessage(message, 'Open Folder')
    .then(action => { if (action === 'Open Folder') return vscode.commands.executeCommand('vscode.openFolder', vscode.Uri.file(result.projectPath), true); });
}

module.exports = { runBuilder, showBuildResult };
