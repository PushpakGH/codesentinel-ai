jest.mock('vscode', () => ({
  workspace: { isTrusted: true },
  ProgressLocation: { Notification: 1 },
  window: {
    withProgress: (_, run) => run({ report() {} }, {}),
    showInformationMessage: jest.fn(), showWarningMessage: jest.fn(), showErrorMessage: jest.fn().mockResolvedValue()
  }
}), { virtual: true });
jest.mock('../src/utils/logger', () => ({ logger: { debug() {}, info() {}, error() {} } }));
jest.mock('../src/services/aiClient', () => ({ generate: jest.fn() }));
jest.mock('../src/review/gitReview', () => ({ git: jest.fn() }));
const { git } = require('../src/review/gitReview');
const { window } = require('vscode');
const { generate } = require('../src/services/aiClient');
const service = require('../src/services/gitService');
const { generateCommitMessageCommand } = require('../src/commands/gitCommitGenerator');

const diff = 'diff --git a/ui.js b/ui.js\n+export const size = 8;';
let repo;
beforeEach(() => {
  jest.clearAllMocks();
  repo = { rootUri: { fsPath: 'demo' }, inputBox: { value: '' } };
  service.gitExtension = { repositories: [repo] };
  git.mockImplementation(async (_root, args) => args.includes('--name-only') ? 'ui.js\0' : diff);
  generate.mockResolvedValue('feat: export size');
});

test('writes a single generated draft only to the same unchanged repository', async () => {
  await generateCommitMessageCommand();
  expect(repo.inputBox.value).toBe('feat: export size');
  expect(generate).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ allowFallback: false }));
  expect(git.mock.calls[0][1]).toEqual(expect.arrayContaining(['--cached', '--no-textconv', '--no-ext-diff']));
});

test.each(['edit', 'stage', 'close'])('preserves the SCM draft when the user makes a concurrent change (%s)', async change => {
  generate.mockImplementationOnce(async () => {
    if (change === 'edit') repo.inputBox.value = 'manual';
    if (change === 'stage') git.mockResolvedValueOnce('new changes');
    if (change === 'close') service.gitExtension.repositories = [];
    return 'generated';
  });
  await generateCommitMessageCommand();
  expect(repo.inputBox.value).toBe(change === 'edit' ? 'manual' : '');
  expect(window.showErrorMessage).toHaveBeenCalledWith(expect.stringMatching(/preserved/), 'View Logs');
});

test('cancelling replacement and staging an environment file both prevent generation', async () => {
  repo.inputBox.value = 'manual';
  window.showWarningMessage.mockResolvedValueOnce('Cancel');
  await generateCommitMessageCommand();
  expect(repo.inputBox.value).toBe('manual');
  expect(git).not.toHaveBeenCalled();
  repo.inputBox.value = '';
  git.mockResolvedValueOnce(diff).mockResolvedValueOnce('app/.env.local\0');
  await generateCommitMessageCommand();
  expect(generate).not.toHaveBeenCalled();
});
