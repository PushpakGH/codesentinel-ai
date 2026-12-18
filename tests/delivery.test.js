const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { StdioClientTransport } = require('@modelcontextprotocol/sdk/client/stdio.js');
const { hash, snapshot, inspectSnapshot } = require('../src/delivery/snapshot');
const { verify, checkReceipt } = require('../src/delivery/verify');
const { prepareSource, publishSource, proposeSource } = require('../src/delivery/sourcePlan');
const { checkTargets } = require('../src/delivery/workspaceChange');
const { main } = require('../src/delivery/cli');

let root, dest;
const prompt = 'Create a Go server with a status endpoint';
const file = { path: 'main.go', content: 'package main\nfunc main() {}\n', requirements: ['R1','R2'] };
const bundle = { stack: 'Go', files: [file], acceptance: [
  { id: 'R1', scenario: 'Build using Go' }, { id: 'R2', scenario: 'Verify the endpoint response' }
] };

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'delivery-'));
  dest = path.join(root, 'site');
});
afterEach(async () => { await fs.rm(root, { recursive: true, force: true }); });

test('prepares arbitrary sources only after exact approval, without implying verification', async () => {
  const name = path.join(root, 'proposal.json');
  await fs.writeFile(name, JSON.stringify({ prompt, bundle }));
  const plan = await main(['preview', name]);
  expect(plan.report.coverage[1].status).toBe('unverified');
  await expect(publishSource(prompt, { ...bundle, files: [{ ...file, content: 'changed' }] }, dest, plan.digest)).rejects.toThrow('changed');
  expect(await fs.readdir(root)).toEqual(['proposal.json']);
  expect(await main(['create', name, dest, plan.digest])).toMatchObject({ status: 'prepared', success: false });
  expect(await fs.readFile(path.join(dest, 'main.go'), 'utf8')).toBe(file.content);
  await expect(verify(dest, 'R3', [process.execPath,'-v'])).rejects.toThrow('requirement ID');
  await expect(publishSource(prompt, bundle, dest, plan.digest)).rejects.toThrow('exists');
});

test.each(['../parent', 'a/../b', 'C:/Windows/x', 'foo\\bar', '/abs', 'x:secret', '.env', '.git/config',
  'src/CON.txt', 'src/abc.', 'private.key', 'docs/source-plan.json', 'node_modules/run.js'])('blocks unsafe path %s', target => {
  expect(() => prepareSource(prompt, { ...bundle, files: [{ ...file, path: target }] })).toThrow();
});

test('rejects hidden actions, collisions, incomplete mapping and credentials', () => {
  for (const change of [{ files: [{ ...file, requirements: ['R1'] }] }, { acceptance: bundle.acceptance.slice(1) },
    { files: [file, { ...file, path: 'MAIN.GO' }] }, { run: 'command' },
    { files: [{ ...file, content: 'password=' + 'x'.repeat(24) }] }]) {
    expect(() => prepareSource(prompt, { ...bundle, ...change })).toThrow();
  }
});

test('one bounded proposal call, no repair or alternate on provider failure', async () => {
  const propose = jest.fn().mockRejectedValueOnce(new Error('402')).mockResolvedValue(JSON.stringify(bundle));
  await expect(proposeSource(prompt,'Go',propose)).rejects.toThrow('402');
  expect(propose).toHaveBeenCalledTimes(1);
  expect(await proposeSource(prompt,'Go',propose)).toEqual(bundle);
  expect(JSON.parse(propose.mock.calls[1][0]).requirements[1].phrase).toBe('a status endpoint');
});

test('a previously unseen local kit is ranked, previewed without bodies and bound to the host source', async () => {
  const entry = name => ({ origin: 'local:team', license: 'MIT', item: { name, type: 'registry:component',
    files: [{ path: 'components/' + name + '.js', content: 'export function Panel() { return "local-only-body" }' }] } });
  const kit = [entry('status-panel'), entry('marketing-banner'), entry('icon')];
  kit[0].item.registryDependencies = ['icon'];
  const propose = jest.fn(async input => {
    expect(input).not.toContain('local-only-body');
    const { candidates } = JSON.parse(input);
    expect(candidates.map(item => item.name)).toEqual(['status-panel']);
    expect(candidates[0].files[0].exports).toEqual(['Panel']);
    return JSON.stringify({ ...bundle, useRegistry: [{ name: 'status-panel', requirements: ['R2'] }] });
  });
  const draft = await proposeSource(prompt, 'Go', propose, undefined, kit);
  const plan = prepareSource(prompt, draft);
  expect(plan.report.sources.map(s => s.name)).toEqual(['icon', 'status-panel']);
  expect(plan.files.at(-1).content).toContain('local-only-body');
  await expect(proposeSource(prompt, 'Go', async () => JSON.stringify({
    ...bundle, useRegistry: [{ name: 'marketing-banner', requirements: ['R2'] }]
  }), undefined, kit)).rejects.toThrow('Unknown');
});

test('resolves local registry graphs, validates pins and rejects cycles, unknowns and scripts', () => {
  const item = (name, deps = []) => ({ origin: 'local:kit', license: 'MIT', requirements: ['R2'],
    item: { name, type: 'registry:ui', files: [{ path: 'components/' + name + '.tsx', content: 'export default 1' }],
      registryDependencies: deps } });
  const registry = [item('search', ['picker']), item('picker')];
  const plan = () => prepareSource(prompt, { ...bundle, registry });
  expect(plan().report.sources.map(i => i.name)).toEqual(['picker','search']);
  registry[1].item.registryDependencies.push('search');
  expect(plan).toThrow('circular');
  registry[1].item.registryDependencies = [];
  registry[0].item.dependencies = ['unpinned'];
  expect(plan).toThrow('pinned');
  registry[0].item.scripts = ['unsafe'];
  expect(plan).toThrow('manual review');
  registry.pop();
  registry[0] = item('search',['missing']);
  expect(plan).toThrow('Missing');
});

test('cross-language metadata omits hidden files, untrusted source bodies and stale edits', async () => {
  const original = 'print("restricted text")';
  const target = path.join(root, 'policy.py');
  await fs.writeFile(target, original);
  await fs.writeFile(path.join(root, '.env'), 'private value');
  await fs.writeFile(path.join(root, 'app_test.go'), 'package app');
  await fs.writeFile(path.join(root, 'cargo.toml'), '[package]');
  const state = await snapshot(root);
  const info = inspectSnapshot(state);
  expect(Object.keys(info.matches).sort()).toEqual(['manifest','policy','test']);
  expect(JSON.stringify(info)).not.toMatch(/restricted text|private value|\.env/);
  const change = [{ path: 'policy.py', baseSha256: hash(original) }];
  expect(await checkTargets(root, change)).toHaveLength(1);
  await fs.writeFile(target, 'print("restricted edit")');
  await expect(checkTargets(root, change)).rejects.toThrow('Stale');
  expect((await snapshot(root)).digest).not.toEqual(state.digest);
});

test('local verification captures pass, failure and edits during execution without storing output', async () => {
  await fs.writeFile(path.join(root, 'main.go'), file.content);
  const run = source => verify(root, 'R1', [process.execPath, '-e', source]);
  const pass = await run("console.log('sensitive detail')");
  expect(pass.status).toBe('passed');
  expect((await checkReceipt(root, pass)).current).toBe(true);
  expect(JSON.stringify(pass)).not.toContain('sensitive detail');
  expect((await run('process.exit(8)')).status).toBe('failed');
  expect((await run("require('fs').appendFileSync('main.go','//changed')")).status).toBe('stale');
  expect((await checkReceipt(root, pass)).current).toBe(false);
});

test('a real stdio MCP client can inspect its fixed root but cannot execute or publish', async () => {
  await fs.writeFile(path.join(root, 'main.go'), file.content);
  const client = new Client({ name: 'integration', version: '1.0' });
  const transport = new StdioClientTransport({ command: process.execPath, args: [require.resolve('../src/delivery/cli'), 'mcp', root] });
  try {
    await client.connect(transport);
    expect((await client.listTools()).tools.map(t => t.name)).toEqual(['inspect_project','scope_change']);
    const result = await client.callTool({ name: 'inspect_project', arguments: { query: 'server' } });
    expect(JSON.parse(result.content[0].text).matches.source[0].file).toBe('main.go');
    await expect(client.callTool({ name: 'run', arguments: {} })).rejects.toThrow();
  } finally { await client.close(); }
}, 20000);
