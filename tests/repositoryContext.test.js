const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { EventEmitter } = require('node:events');
const { repositoryContext } = require('../src/builder/repositoryContext');
const { planProject } = require('../src/builder/projectSpec');

jest.mock('vscode', () => ({
  workspace: { isTrusted: true, registerTextDocumentContentProvider: jest.fn(() => ({ dispose() {} })),
    openTextDocument: jest.fn().mockResolvedValue({ version: 1 }) },
  Uri: { parse: value => ({ scheme: value.split(':')[0] }) },
  window: { showTextDocument: jest.fn(), showInformationMessage: jest.fn() }
}), { virtual: true });
jest.mock('../src/utils/logger', () => ({ logger: { info() {} } }));
const vscode = require('vscode');
let root;
const prompt = 'Build a MERN workspace for expeditions';
const write = (file, text) => fs.writeFile(path.join(root, file), text);
beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'sentinel-context-'));
  vscode.workspace.workspaceFolders = [{ uri: { scheme: 'file', fsPath: root } }];
  await write('field.ts', 'export interface Station { name: string; capacity: number }');
  await write('expedition.ts', [
    "import type { Station } from './field';",
    'export type Expedition = { id: string; name: string; stationId: string; launch: Date; active: boolean; status: "Open" | "Closed" };',
    'throw Error("Private implementation. Do not execute or send.");'
  ].join('\n'));
});
afterEach(async () => { await fs.rm(root, { recursive: true, force: true }); });

test('ranks matching exports, follows dependencies and builds local routes without a model', async () => {
  await write('other.js', 'export function unrelated() {}');
  await write('panels.tsx', "import { Tabs } from '@base-ui/react'; export function ExpeditionTabs() {}");
  const { context } = await repositoryContext(root, prompt);
  expect(context.matches.map(item => item.file)).toEqual(['expedition.ts', 'panels.tsx', 'field.ts']);
  expect(context.registries).toContain('base-ui');
  const plan = await planProject({ prompt, title: 'Research', repository: context });
  expect(plan.planning.requests).toBe(0);
  expect(plan.spec.entities.map(item => item.slug)).toEqual(['stations', 'expeditions']);
  expect(plan.spec.entities[1].fields.map(field => field.type)).toEqual(['text', 'relation', 'date', 'boolean', 'select']);
  expect(plan.spec.entities[1].fields[1].collection).toBe('stations');
  expect(plan.spec.entities[1].fields.at(-1).options).toEqual(['Open', 'Closed']);
});

test('uses framework imports for auto selection and respects explicit choices', async () => {
  await write('server.ts', "import express from 'express'; import { MongoClient } from 'mongodb';");
  const { context } = await repositoryContext(root, prompt);
  const request = { prompt: 'Build an expeditions dashboard', repository: context, title: 'Research' };
  expect((await planProject(request)).spec.stack).toBe('mern');
  expect((await planProject({ ...request, choice: 'nextjs' })).spec.stack).toBe('nextjs');
  expect((await planProject({ ...request, choice: 'vite-react' })).spec.entities).toEqual([]);
});

test('reuses metadata and invalidates edits, deletions and mutations of prior results', async () => {
  const first = await repositoryContext(root, prompt);
  first.context.entities[0].fields[0].key = 'mutated';
  first.context.matches[0].exports[0] = 'mutated';
  const next = await repositoryContext(root, prompt);
  expect(next.stats.reused).toBe(2);
  expect(JSON.stringify(next)).not.toContain('mutated');
  await write('field.ts', 'export interface Station { name: string; altitude: number }');
  const changed = await repositoryContext(root, prompt);
  expect(changed.stats.reused).toBe(1);
  expect(changed.context.entities[0].fields[1].key).toBe('altitude');
  await fs.unlink(path.join(root, 'field.ts'));
  expect((await repositoryContext(root, prompt)).context.entities).toEqual([]);
});

test('omits credentials, private code, irrelevant files and absolute paths from AI context', async () => {
  await write('credentials.ts', 'export interface ExpeditionKey { value: string }');
  await write('expeditions.ts', 'export const ExpeditionHidden = 1; const password = "' + 'x'.repeat(24) + '";');
  await write('other.ts', 'export interface Other { username: string; refreshToken: string }');
  await write('.env', 'private');
  const { context } = await repositoryContext(root, prompt);
  const propose = jest.fn(async raw => {
    const input = JSON.parse(raw);
    expect(input.repository).toEqual(context);
    expect(raw).not.toMatch(/Hidden|ExpeditionKey|Private implementation|refreshToken|sentinel-context-/);
    input.example.entities = [input.example.entities[0]];
    return JSON.stringify(input.example);
  });
  const plan = await planProject({ prompt, title: 'Research', repository: context, propose });
  expect(propose).toHaveBeenCalledTimes(1);
  expect(plan.source).toBe('template');
  expect(plan.spec.entities).toHaveLength(2);
  expect(JSON.stringify(context)).not.toMatch(/Hidden|ExpeditionKey|Private implementation|refreshToken|sentinel-context-/);
});

test('does not infer ambiguous entities, cycles, or partially supported shapes', async () => {
  await write('duplicate.ts', 'export interface Station { name: string }');
  expect((await repositoryContext(root, prompt)).context.entities).toEqual([]);
  await write('duplicate.ts', 'export type Party = { name: string; partyId: string }');
  expect((await repositoryContext(root, 'parties')).context.entities).toEqual([]);
  await write('duplicate.ts', 'export interface Survey { title: string; metadata?: object }');
  expect((await repositoryContext(root, 'surveys')).context.entities).toEqual([]);
  await expect(repositoryContext(root, prompt, AbortSignal.abort())).rejects.toThrow();
});

test('MCP requires explicit approval of the exact indexed context and rejects paths', async () => {
  const { handleToolCall } = require('../src/mcp/toolHandlers');
  const events = new EventEmitter();
  const run = args => handleToolCall('plan_project', { prompt, workspaceIndex: 0, ...args }, events);
  await expect(run({ path: '..' })).rejects.toThrow('Invalid arguments');
  await expect(run({ workspaceIndex: 2 })).rejects.toThrow('trusted');
  vscode.window.showInformationMessage.mockResolvedValueOnce('Cancel');
  await expect(run()).rejects.toThrow('not approved');
  vscode.window.showInformationMessage.mockResolvedValueOnce('Share this context');
  const data = await run();
  const preview = vscode.workspace.registerTextDocumentContentProvider.mock.calls.at(-1)[1];
  expect(data.repository).toEqual(JSON.parse(preview.provideTextDocumentContent()));
  expect(data.spec.entities).toHaveLength(2);
  expect(data.planning.requests).toBe(0);
});
