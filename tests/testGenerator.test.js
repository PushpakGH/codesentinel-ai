const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');

jest.mock('vscode', () => ({
  Uri: { file: fsPath => ({ fsPath, scheme: 'file' }) },
  ViewColumn: { Beside: 2 }, ProgressLocation: { Notification: 1 },
  workspace: { isTrusted: true, getWorkspaceFolder: jest.fn(), openTextDocument: jest.fn() },
  window: {
    withProgress: (_, run) => run({ report() {} }),
    showWarningMessage: jest.fn(), showErrorMessage: jest.fn().mockResolvedValue(),
    showInformationMessage: jest.fn().mockResolvedValue(), showTextDocument: jest.fn()
  }
}), { virtual: true });
jest.mock('../src/utils/logger', () => ({ logger: { info: jest.fn(), error: jest.fn() } }));
jest.mock('../src/services/aiClient', () => ({ generate: jest.fn() }));
const vscode = require('vscode');
const { generate } = require('../src/services/aiClient');
const { generateTestsCommand } = require('../src/commands/testGenerator');

let dir, target, document, source;
const original = 'test("existing", () => {});';
const generated = 'test("sum", () => expect(sum(1, 2)).toBe(3));';
beforeEach(async () => {
  jest.clearAllMocks();
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'sentinel-unit-'));
  target = path.join(dir, 'calc.test.js');
  const fileName = path.join(dir, 'calc.js');
  source = { uri: vscode.Uri.file(fileName), fileName, languageId: 'javascript', version: 1,
    getText: () => 'function sum(a, b) { return a + b; }' };
  await fs.writeFile(fileName, source.getText());
  vscode.window.activeTextEditor = { document: source, selection: {} };
  document = { version: 1, isDirty: false, isClosed: false };
  vscode.workspace.openTextDocument.mockResolvedValue(document);
  vscode.window.showWarningMessage.mockResolvedValue('Preview replacement');
  generate.mockResolvedValue(generated);
});
afterEach(async () => { await fs.rm(dir, { recursive: true, force: true }); });

test.each(['Cancel', undefined, 'dirty'])('preserves existing tests without a request on %s', async action => {
  await fs.writeFile(target, original);
  document.isDirty = action === 'dirty';
  vscode.window.showWarningMessage.mockResolvedValue(action);
  await generateTestsCommand();
  expect(generate).not.toHaveBeenCalled();
  expect(await fs.readFile(target, 'utf8')).toBe(original);
});

test.each(['source', 'existing', 'new'])('preserves concurrent changes to %s', async kind => {
  if (kind !== 'new') await fs.writeFile(target, original);
  generate.mockImplementationOnce(async () => {
    if (kind === 'new') await fs.writeFile(target, original);
    else if (kind === 'source') source.version++;
    else document.version++;
    return generated;
  });
  await generateTestsCommand();
  expect(generate).toHaveBeenCalledTimes(1);
  expect(vscode.window.showTextDocument).not.toHaveBeenCalled();
  expect(vscode.window.showErrorMessage).toHaveBeenCalled();
  expect(await fs.readFile(target, 'utf8')).toBe(original);
});

test('rejects invalid generated JavaScript before creating a file', async () => {
  generate.mockResolvedValueOnce('const = ;');
  await generateTestsCommand();
  expect(vscode.window.showErrorMessage).toHaveBeenCalledWith(expect.stringMatching(/syntax error/), 'View Logs');
  await expect(fs.stat(target)).rejects.toMatchObject({ code: 'ENOENT' });
});

test('writes valid new tests using a single request with fallback disabled', async () => {
  await generateTestsCommand();
  expect(generate).toHaveBeenCalledTimes(1);
  expect(generate).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ allowFallback: false }));
  expect(await fs.readFile(target, 'utf8')).toBe(generated);
});
