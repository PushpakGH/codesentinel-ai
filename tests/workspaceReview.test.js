const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { reviewWorkspace } = require('../src/review/workspaceReview');
const { reportHtml } = require('../src/review/reportHtml');

jest.mock('vscode', () => ({ workspace: { isTrusted: true } }), { virtual: true });
jest.mock('../src/utils/logger', () => ({ logger: { info() {} } }));

let root;
const write = (file, source) => fs.writeFile(path.join(root, file), source);
beforeEach(async () => { root = await fs.mkdtemp(path.join(os.tmpdir(), 'local-review-')); });
afterEach(async () => { await fs.rm(root, { recursive: true, force: true }); });

test('checks large files after the AI file cap, resolves TS extensions, and locates cycles', async () => {
  for (let i = 0; i < 25; i++) await write(`file-${i}.js`, 'export const x = 1;');
  await write('z.ts', "export * from './a.js';\nimport './missing';\n" + ' '.repeat(30000));
  await write('a.ts', "import './z';\nimport './File-1.js';");
  const report = await reviewWorkspace(root);
  expect(report.summary).toMatchObject({ totalFiles: 27, reviewed: 27, limited: false, totalIssues: 3 });
  expect(report.dependencies.imports).toBe(2);
  expect(report.issues).toEqual(expect.arrayContaining([
    expect.objectContaining({ file: 'z.ts', line: 2, title: 'Unresolved relative import' }),
    expect.objectContaining({ file: 'a.ts', line: 2, title: 'Import casing differs from disk' }),
    expect.objectContaining({ title: 'Circular module initialization', description: 'a.ts → z.ts → a.ts' })
  ]));
  expect(reportHtml(report, 'nonce', 'id')).toContain('2 resolved relative imports');
});

test('excludes lazy and type-only imports from initialization cycles and does not execute files', async () => {
  await fs.mkdir(path.join(root, 'folder'));
  await write('a.js', "require('./folder'); throw Error('never run');");
  await write('folder/index.ts', "import type { A } from '../a'; export const load = () => require('../a'); import('../a');");
  await write('b.tsx', "import './app.css'; import 'external'; import '../outside'; export const b = <h1/>;");
  await write('secret.key.js', 'const bad = ;');
  const report = await reviewWorkspace(root);
  expect(report.summary.totalFiles).toBe(3);
  expect(report.issues).toEqual([]);
  expect(report.dependencies.imports).toBe(4);
});

test('checks type-only module paths without adding eager dependency edges', async () => {
  await write('a.ts', "import type { Missing } from './unknown';");
  const report = await reviewWorkspace(root);
  expect(report.issues[0]).toMatchObject({ title: 'Unresolved relative import', line: 1 });
});

test('exposes bounded MCP findings without source text, absolute paths or arbitrary file access', async () => {
  const { workspace } = require('vscode');
  const { handleToolCall } = require('../src/mcp/toolHandlers');
  workspace.workspaceFolders = [{ uri: { scheme: 'file', fsPath: root } }];
  const events = new (require('node:events').EventEmitter)();
  await write('index.js', 'const privateValue = ;');
  await write('big.ts', ' '.repeat(524289));
  const data = await handleToolCall('review_workspace', {}, events);
  expect(data.status).toBe('partial');
  expect(data.summary).toMatchObject({ skipped: 1, partial: 1 });
  expect(data.issues[0].type).toBe('syntax');
  expect(JSON.stringify(data)).not.toContain('privateValue');
  expect(data.summary.folderPath).toBeUndefined();
  await expect(handleToolCall('review_workspace', { path: '../' }, events)).rejects.toThrow('Invalid arguments');
  workspace.isTrusted = false;
  await expect(handleToolCall('review_workspace', {}, events)).rejects.toThrow('trusted');
  workspace.isTrusted = true;
});

test('cancellation interrupts a scan', async () => {
  await write('a.js', 'let a;');
  const controller = new AbortController();
  await expect(reviewWorkspace(root, { signal: controller.signal, onFile: () => controller.abort() })).rejects.toThrow();
});
