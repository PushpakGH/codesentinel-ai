const vscode = require('vscode');
const path = require('path');
const { logger } = require('../utils/logger');
const { STACKS, MAX_PROMPT_LENGTH, wantsAccounts } = require('../builder/projectSpec');
const { runBuilder, showBuildResult } = require('../builder/vscodeBuilder');

/**
 * Generate Project Command  projectGenerator.js
 * Entry point for "CodeSentinel: Build Project" command
 */
async function generateProjectCommand() {
  try {
    logger.info('🚀 Generate Project command started');

    // Step 1: Get user prompt
    const userPrompt = await vscode.window.showInputBox({
      prompt: 'Describe your project (e.g., "Build a todo app with dark mode")',
      placeHolder: 'Enter your project description...',
      ignoreFocusOut: true,
      validateInput: (value) => {
        if (!value || value.trim().length < 10) {
          return 'Please provide a detailed description (at least 10 characters)';
        }
        return value.length > MAX_PROMPT_LENGTH ? `Use up to ${MAX_PROMPT_LENGTH} characters` : null;
      }
    });

    if (!userPrompt) {
      logger.info('User cancelled project description');
      return;
    }
    require('../builder/requirements').validateBrief(userPrompt);

    const stack = await vscode.window.showQuickPick([
      { label: 'Choose a supported starter from the description', id: 'auto' },
      { label: 'Any stack · custom source', id: 'custom', detail: 'Review a local source proposal or request new code. No automatic execution.' },
      ...Object.entries(STACKS).map(([id, label]) => ({ id, label }))
    ], { title: 'Project stack', ignoreFocusOut: true });
    if (!stack) return;
    if (stack.id === 'custom') return await require('../delivery/vscodeSource').customProject(userPrompt);
    const privateAccess = { label: 'Private user accounts', id: 'private', detail: 'Sign up and sign in. Each user can only see and change their own MongoDB records.' };
    const single = { label: 'Local single user', id: 'local', detail: 'No sign-in. Anyone with access to the app can see all local records.' };
    const requested = wantsAccounts(userPrompt);
    const access = stack.id === 'vite-react' && !requested ? single : await vscode.window.showQuickPick(
      requested ? [privateAccess, single] : [single, privateAccess], { title: 'Who can access records?', ignoreFocusOut: true });
    if (!access) return;
    if (access.id === 'private' && stack.id === 'vite-react') {
      vscode.window.showErrorMessage('Choose MERN for React + Vite with private accounts, or Next.js with MongoDB.');
      return;
    }

    const preferAI = vscode.workspace.getConfiguration('codeSentinel').get('projectBuilderUseAI', false);
    const ai = { label: 'AI blueprint and design', description: 'One request to the configured provider. Review or change the design before building.', id: 'ai' };
    const repair = { label: 'AI blueprint with repair', description: 'Uses a second request only if the first plan fails validation or omits requested design.', id: 'ai-repair' };
    const local = { label: 'Local blueprint', description: 'Uses the built-in patterns and spends zero API credits', id: 'template' };
    const planner = await vscode.window.showQuickPick(preferAI ? [ai, repair, local] : [local, ai, repair], { title: 'How should the project be planned?', ignoreFocusOut: true });
    if (!planner) return;

    // Step 2: Select folder location
    const folderUris = await vscode.window.showOpenDialog({
      canSelectFiles: false,
      canSelectFolders: true,
      canSelectMany: false,
      openLabel: 'Select Project Location',
      title: 'Where should we create your project?'
    });

    if (!folderUris || folderUris.length === 0) {
      logger.info('User cancelled folder selection');
      return;
    }

    const parentPath = folderUris[0].fsPath;

    // Step 3: Get project name
    const projectName = await vscode.window.showInputBox({
      prompt: 'Enter project folder name',
      placeHolder: 'my-awesome-project',
      ignoreFocusOut: true,
      validateInput: (value) => {
        if (!value || value.trim().length === 0) {
          return 'Project name cannot be empty';
        }
        if (!/^[a-z0-9][a-z0-9_-]{0,63}$/i.test(value)) {
          return 'Use up to 64 letters, numbers, hyphens and underscores. Begin with a letter or number.';
        }
        return null;
      }
    });

    if (!projectName) {
      logger.info('User cancelled project name input');
      return;
    }

    const projectPath = path.join(parentPath, projectName);

    const context = await require('../builder/vscodeContext').chooseContext(userPrompt, planner.id);
    if (!context) return;
    showBuildResult(await runBuilder({ prompt: userPrompt, projectPath, choice: stack.id, planner: planner.id, access: access.id, ...context }));

  } catch (error) {
    logger.error('Generate project command failed:', error);
    vscode.window.showErrorMessage(
      `❌ Command failed: ${error.message}`,
      'View Logs'
    ).then(action => {
      if (action === 'View Logs') {
        logger.show();
      }
    });
  }
}

module.exports = { generateProjectCommand };
