const vscode = require('vscode');
const { buildProject } = require('./buildProject');
const { STACKS, proposeWithConfiguredProvider } = require('./projectSpec');
const { describeBlueprint } = require('./blueprintArtifacts');
const { selectedLibraries } = require('../registry/designBlocks');
const { describeScope } = require('./requirements');

async function runBuilder(request, onProgress, signal) {
  if (!vscode.workspace.isTrusted) return { status: 'failed', success: false, error: 'Trust the workspace before building a project.' };
  const settings = vscode.workspace.getConfiguration('codeSentinel');
  const install = settings.get('autoInstallDependencies', true);
  const useAI = request.planner ? ['ai', 'ai-repair'].includes(request.planner) : settings.get('projectBuilderUseAI', false);
  return vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: 'Building project', cancellable: true }, async (progress, token) => {
    const controller = new AbortController();
    const cancel = () => controller.abort(signal?.reason);
    const cancellation = token.onCancellationRequested(cancel);
    signal?.addEventListener('abort', cancel, { once: true });
    if (token.isCancellationRequested || signal?.aborted) cancel();
    try {
      let percent = 0;
      return await buildProject({ ...request, install }, {
        signal: controller.signal,
        confirmScope: async scope => {
          const action = 'Defer Listed Requirements';
          const detail = describeScope({ items: scope.items.filter(item => item.status === 'review') });
          const doc = await vscode.workspace.openTextDocument({ language: 'plaintext', content: detail });
          await vscode.window.showTextDocument(doc, { preview: true });
          return await vscode.window.showWarningMessage('Build a reduced starter? The listed requirements will remain unverified.', action) === action;
        },
        approve: async ({ spec, source, notice, scope }, destination, willInstall) => {
          if (scope.status === 'unknown') {
            const action = 'Review Saved Blueprint';
            if (await vscode.window.showWarningMessage(scope.reason, { modal: true }, action) !== action) return false;
          }
          const mongo = willInstall && spec.entities.length > 0;
          const fullCheck = 'Build and Test MongoDB';
          const browserCheck = mongo ? 'Build and Check UI + MongoDB' : 'Build and Check UI';
          const extra = [...(mongo ? [fullCheck] : []), ...(willInstall ? [browserCheck] : [])];
          const libraries = selectedLibraries(spec).map(({ block }) => block.label);
          const details = [
            destination, `${STACKS[spec.stack]} · ${source === 'ai' ? 'AI blueprint' : 'Saved or local blueprint'}`,
            request.repository && `Repository context · ${request.repository.matches.length} matched files · ${request.repository.entities.length} suggested collections`,
            spec.entities.length && (spec.access === 'private' ? 'Private accounts · Registration and sign-in with owner-only records' :
              'Local single user · No sign-in or record isolation'),
            `Design: ${spec.design.palette} palette · ${spec.design.typography} typography · ${spec.design.navigation} navigation`,
            `Pages: ${spec.pages.map(page => page.route).join(', ')}`,
            libraries.length && `Library components: ${libraries.join(', ')}`,
            spec.entities.length ? `MongoDB collections: ${spec.entities.map(entity => entity.slug).join(', ')}` : 'Scope: informational pages',
            willInstall ? 'Check sources, install locked dependencies, check types, test contracts, build, and start the app locally.' : 'Check syntax and local imports. Installation and runtime tests are disabled in settings.',
            mongo && 'Optional MongoDB test uses a temporary local mongod from PATH. It checks writes after an API restart and removes the test database. Build Project skips this test.',
            willInstall && 'Check UI uses local Chrome or Edge at three widths, saves screenshots in docs/visual and can repair sizing once. Database apps include isolated MongoDB checks.',
            notice, scope.status === 'unknown' && scope.reason,
            scope.status === 'review' && 'You must confirm omissions separately after any design changes.'
          ].filter(Boolean).join('\n');
          const choice = await vscode.window.showInformationMessage(`Build ${spec.title}?`, { modal: true, detail: details }, 'Review Design', 'Review Blueprint', 'Build Project', ...extra);
          if (choice === fullCheck && mongo) return { spec, testMongo: true };
          if (choice === browserCheck && willInstall) return { spec, visual: true };
          if (choice === 'Review Design') return require('./designReview').editDesign(spec, { signal: controller.signal, canRevise: useAI, mongo, visual: willInstall });
          if (choice !== 'Review Blueprint') return choice === 'Build Project';
          const preview = await vscode.workspace.openTextDocument({ language: 'markdown', content: describeBlueprint(spec, scope) });
          await vscode.window.showTextDocument(preview, { preview: true });
          const followUp = await vscode.window.showInformationMessage(`Use this blueprint for ${spec.title}?`, 'Build Project', 'Edit Blueprint', ...extra);
          if (followUp === fullCheck && mongo) return { spec, testMongo: true };
          if (followUp === browserCheck && willInstall) return { spec, visual: true };
          if (followUp !== 'Edit Blueprint') return followUp === 'Build Project';
          const draft = await vscode.workspace.openTextDocument({ language: 'json', content: JSON.stringify(spec, null, 2) });
          await vscode.window.showTextDocument(draft, { preview: false });
          const finish = await vscode.window.showInformationMessage('Edit the blueprint in this editor, then validate it.', 'Validate and Build', ...extra);
          if (!finish) return false;
          try { return { spec: JSON.parse(draft.getText()), testMongo: mongo && finish === fullCheck, visual: finish === browserCheck }; }
          catch { throw new Error('The edited blueprint contains invalid JSON.'); }
        },
        propose: useAI ? (context, options) => {
          progress.report({ message: 'Waiting for the configured AI provider' });
          return proposeWithConfiguredProvider(context, options);
        } : undefined,
        onProgress: (message, increment) => {
          progress.report({ message, increment });
          percent = Math.min(100, percent + increment);
          onProgress?.(message, percent);
        },
        saveCheckpoint: async (status, checkpoint) => global.projectHistoryProvider?.addBuild(status, checkpoint)
      });
    } finally {
      cancellation.dispose();
      signal?.removeEventListener('abort', cancel);
    }
  });
}

function showBuildResult(result) {
  if (result.status === 'cancelled') return;
  if (result.status === 'needs-review') {
    void vscode.window.showWarningMessage('Build stopped. Some requirements need a custom implementation or a scope decision.', 'See Requirements')
      .then(async action => {
        if (action) await vscode.window.showTextDocument(await vscode.workspace.openTextDocument({
          language: 'plaintext', content: describeScope(result.scope) }), { preview: true });
      });
    return;
  }
  if (result.status === 'failed') {
    const { logger } = require('../utils/logger');
    logger.error('Project build failed:', result.error);
    void vscode.window.showErrorMessage((result.error || 'Project generation failed.').slice(0, 300),
      'View Logs', ...(result.report ? ['Build Report'] : [])).then(action => {
      if (action === 'View Logs') logger.show();
      if (action === 'Build Report') return showBuildReport(result.report);
    });
    return;
  }
  const label = result.status === 'prepared' ? 'Project files prepared. Install dependencies and verify the build.' : 'Project built, typechecked, and started successfully.';
  const tested = result.report?.checks.some(check => check.check === 'MongoDB persistence' && check.status === 'passed');
  const repairs = result.report?.checks.filter(check => check.check === 'automatic repair' && check.status === 'passed').length;
  const visual = result.report?.checks.find(check => check.check === 'visual verification' && check.status === 'passed');
  const resized = result.report?.checks.some(check => check.check === 'visual repair' && check.status === 'passed');
  const message = [result.scope?.status === 'deferred' && 'Reduced starter only. Check deferred requirements in the report.',
    label, repairs && `Repaired and rechecked ${repairs} generated import(s). See Build Report for details.`,
    result.database && (tested ? 'MongoDB passed the isolated restart test.' : 'MongoDB persistence was not tested.'),
    visual && `${resized ? 'Repaired sizing and rechecked' : 'Checked'} ${visual.evidence.routes} routes at three widths. Screenshots are in docs/visual.`,
    result.database && 'Start MongoDB or configure MONGODB_URI to use the records page.', result.notice].filter(Boolean).join(' ');
  void vscode.window.showInformationMessage(message, 'Open Folder', ...(result.report ? ['Build Report'] : []))
    .then(action => {
      if (action === 'Open Folder') return vscode.commands.executeCommand('vscode.openFolder', vscode.Uri.file(result.projectPath), true);
      if (action === 'Build Report') return showBuildReport(result.report);
    });
}

async function showBuildReport(report) {
  const display = await vscode.workspace.openTextDocument({ language: 'json', content: JSON.stringify(report, null, 2) });
  await vscode.window.showTextDocument(display, { preview: true });
}

module.exports = { runBuilder, showBuildResult, showBuildReport };
