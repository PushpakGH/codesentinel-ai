const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');

jest.mock('vscode', () => ({
  ProgressLocation: { Notification: 15 }, ViewColumn: { Beside: 2 },
  Uri: { file: value => value }, Range: class {}, WorkspaceEdit: class {
    constructor() { this.edits = []; }
    replace(uri, range, content) { this.edits.push({ uri, content }); }
  },
  workspace: { isTrusted: true, openTextDocument: jest.fn(), applyEdit: jest.fn() },
  window: { showWorkspaceFolderPick: jest.fn(), showInformationMessage: jest.fn(), showTextDocument: jest.fn(), showWarningMessage: jest.fn(),
    createWebviewPanel: jest.fn(), showOpenDialog: jest.fn(), showQuickPick: jest.fn(), withProgress: jest.fn() },
  commands: { executeCommand: jest.fn() }
}), { virtual: true });
jest.mock('../src/services/configManager', () => ({ getModelProvider: () => 'auto',
  context: { globalState: { get: jest.fn(), update: jest.fn() } } }));
jest.mock('../src/delivery/container', () => ({
  resolveRuntime: async () => ({ id: 'synthetic-image' }), runContainer: jest.fn()
}));
const vscode = require('vscode');
const { reviewChange, reviewSource } = require('../src/delivery/vscodeSource');
const { hash } = require('../src/delivery/snapshot');

let root;
const prompt = 'Replace a saved function';
const original = 'print(1)';
const bundle = { stack: 'Python', files: [{ path: 'main.py', baseSha256: hash(original), content: 'print(2)', requirements: ['R1'] }],
  acceptance: [{ id: 'R1', scenario: 'Run and observe 2' }] };
beforeEach(async () => {
  jest.clearAllMocks();
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'change-'));
  await fs.writeFile(path.join(root, 'main.py'), original);
  vscode.window.showWorkspaceFolderPick.mockResolvedValue({ uri: { scheme: 'file', fsPath: root } });
  vscode.workspace.openTextDocument.mockImplementation(async uri => ({
    uri, getText: () => uri.content ?? original, positionAt: index => index, version: 1
  }));
  vscode.window.showInformationMessage.mockResolvedValue('Include');
  vscode.workspace.applyEdit.mockResolvedValue(true);
});

afterEach(async () => { await fs.rm(root, { recursive: true, force: true }); });

test('browser preview displays only bounded JPEG data with no external sources or scripts', () => {
  const panel = { webview:{} };
  vscode.window.createWebviewPanel.mockReturnValue(panel);
  require('../src/delivery/vscodeIsolation').previewPanel(new Map([
    [390,'/9j/AA=='],[768,'/9j/"><script>'],[1440,'/9j/' + 'A'.repeat(300000)]
  ]));
  expect(vscode.window.createWebviewPanel.mock.calls[0][3]).toMatchObject({ enableScripts:false,localResourceRoots:[] });
  expect(panel.webview.html).toContain('data:image/jpeg;base64,/9j/AA==');
  expect(panel.webview.html).not.toMatch(/<script|1440 px|768 px/);
});

test.each([true,false])('saved comparison requires both checks and separate consent, success %s', async passed => {
  await fs.writeFile(path.join(root,'test_main.py'),'import unittest');
  const { runContainer } = require('../src/delivery/container');
  const success = async (_,__,profile) => ({ checks:profile.steps.map(s=>({name:s.name,status:'passed'})) });
  runContainer.mockImplementationOnce(success).mockImplementationOnce(passed ? success :
    async () => ({checks:[],failure:{ name:'Python unit tests', diagnostic:'failed' }}));
  vscode.window.showWarningMessage.mockResolvedValueOnce('Verify in Docker').mockResolvedValueOnce('Run Both Versions')
    .mockResolvedValueOnce(passed ? 'Apply Unsaved Edits' : undefined);
  vscode.window.withProgress.mockImplementation((_, run) => run({ report: jest.fn() },
    { onCancellationRequested: () => ({ dispose: jest.fn() }) }));
  await reviewChange(prompt,bundle);
  expect(runContainer).toHaveBeenCalledTimes(2);
  expect(vscode.workspace.applyEdit).toHaveBeenCalledTimes(passed ? 1 : 0);
  expect(await fs.readFile(path.join(root,'main.py'),'utf8')).toBe(original);
});

test('requires a per-file diff and a final decision before applying unsaved edits', async () => {
  vscode.window.showWarningMessage.mockResolvedValueOnce(undefined).mockResolvedValueOnce('Apply Unsaved Edits');
  await reviewChange(prompt, bundle);
  expect(vscode.workspace.applyEdit).not.toHaveBeenCalled();
  await reviewChange(prompt, bundle);
  expect(vscode.commands.executeCommand.mock.calls[0][0]).toBe('vscode.diff');
  expect(vscode.workspace.applyEdit.mock.calls[0][0].edits).toEqual([{ uri: await fs.realpath(path.join(root, 'main.py')), content: 'print(2)' }]);
  expect(await fs.readFile(path.join(root, 'main.py'), 'utf8')).toBe(original);
});

test('rejects a changed target between diff and approval', async () => {
  vscode.window.showWarningMessage.mockImplementationOnce(async () => {
    await fs.writeFile(path.join(root, 'main.py'), 'print(3)');
    return 'Apply Unsaved Edits';
  });
  await expect(reviewChange(prompt, bundle)).rejects.toThrow('Stale');
  expect(vscode.workspace.applyEdit).not.toHaveBeenCalled();
});

test('a declined custom source preview creates no project', async () => {
  vscode.window.showWarningMessage.mockResolvedValueOnce(undefined);
  const proposal = { ...bundle, files: [{ path: 'main.py', content: original, requirements: ['R1'] }] };
  const output = path.join(root, 'example');
  expect((await reviewSource(prompt, proposal, output)).status).toBe('cancelled');
  expect(await fs.readdir(root)).toEqual(['main.py']);
});

test('Docker verification requires a passing check and separate approval of the final source', async () => {
  const { runContainer } = require('../src/delivery/container');
  const proposal = { ...bundle, files: [{ path: 'main.py', content: original, requirements: ['R1'] }] };
  const output = path.join(root, 'example');
  const file = path.join(root, 'check.json');
  await fs.writeFile(file, JSON.stringify({ version: 1, image: 'python:3.12-slim', editable: [],
    steps: [{ name: 'check', argv: ['python','/input/checks/check.py'], seconds: 10, requirements: ['R1'] }],
    checks: [{ path: 'check.py', content: 'assert True' }] }));
  vscode.window.showOpenDialog.mockResolvedValue([{ scheme: 'file', fsPath: file }]);
  vscode.window.showTextDocument.mockImplementation(async document => ({ document }));
  vscode.window.showWarningMessage.mockResolvedValue('Verify in Docker');
  vscode.window.showQuickPick.mockImplementation(async options => options[0]);
  vscode.window.withProgress.mockImplementation((_, run) => run({ report: jest.fn() },
    { onCancellationRequested: () => ({ dispose: jest.fn() }) }));
  runContainer.mockResolvedValueOnce({ checks: [], failure: { name: 'check', diagnostic: 'test failed' } })
    .mockResolvedValue({ checks: [{ name: 'check', status: 'passed' }] });
  vscode.window.showInformationMessage.mockResolvedValueOnce(undefined).mockResolvedValueOnce('Save Checked Files');
  expect((await reviewSource(prompt, proposal, output)).status).toBe('failed');
  expect((await reviewSource(prompt, proposal, output)).status).toBe('cancelled');
  await expect(fs.stat(output)).rejects.toMatchObject({ code: 'ENOENT' });
  const result = await reviewSource(prompt, proposal, output);
  expect(result.status).toBe('profile-passed');
  const saved = JSON.parse(await fs.readFile(path.join(output, 'docs/source-plan.json'), 'utf8'));
  expect(saved.verification.finalDigest).toBe(result.digest);
  expect(saved.coverage[0].status).toBe('profile-passed');
  const storage = require('../src/services/configManager').context.globalState;
  expect(storage.update).toHaveBeenCalledTimes(1);
  const ref = storage.update.mock.calls[0][1];
  expect(Object.keys(ref).sort()).toEqual(['digest', 'path']);
  storage.get.mockReturnValueOnce(ref);
  await fs.appendFile(file, '\n');
  await expect(reviewSource(prompt, proposal, path.join(root,'another'))).rejects.toThrow('saved profile changed');
  expect(runContainer).toHaveBeenCalledTimes(3);
});

test('accepting detected checks never opens a file picker or sends model requests', async () => {
  const { runContainer } = require('../src/delivery/container');
  const proposal = { ...bundle, files: ['main.py','test_main.py'].map(path =>
    ({ path, content: 'import unittest\n', requirements: ['R1'] })) };
  const output = path.join(root, 'example');
  vscode.window.showTextDocument.mockImplementation(async document => ({ document }));
  vscode.window.showWarningMessage.mockResolvedValue('Verify in Docker');
  vscode.window.showQuickPick.mockImplementation(async options => options[0]);
  vscode.window.withProgress.mockImplementation((_, run) => run({ report: jest.fn() },
    { onCancellationRequested: () => ({ dispose: jest.fn() }) }));
  runContainer.mockImplementation(async (_runtime, _plan, profile) => ({
    checks: profile.steps.map(s => ({ name: s.name, status: 'passed' }))
  }));
  vscode.window.showInformationMessage.mockResolvedValueOnce('Save Checked Files');
  const result = await reviewSource(prompt, proposal, output);
  expect(vscode.window.showOpenDialog).not.toHaveBeenCalled();
  expect(result.status).toBe('suite-passed');
  expect(result.report.verification.suite).toBe('python-v1');
  expect(result.report.coverage[0].status).toBe('unverified');
});
