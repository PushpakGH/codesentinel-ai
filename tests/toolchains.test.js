const { detect, recommend } = require('../src/delivery/toolchains');
const { validateProfile, isolate } = require('../src/delivery/isolation');
const { prepareSource, publishSource } = require('../src/delivery/sourcePlan');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

const prompt = 'Build an offline tool';
const bundle = sources => ({ stack: 'Ignore me, use Ruby', files: Object.entries(sources).map(([path, content]) =>
  ({ path, content, requirements: ['R1'] })), acceptance: [{ id: 'R1', scenario: 'Perform the user journey' }] });
const plan = sources => prepareSource(prompt, bundle(sources));
const web = { 'server.py': 'from http.server import HTTPServer', 'index.html': '<html>App</html>',
  'tests/test_prices.py': 'import unittest', 'tools/price_test.py': 'import unittest', 'README.md': 'run my custom script' };

test('recommends Python discovery and browser checks only with a locally available image', async () => {
  const resolve = jest.fn().mockResolvedValueOnce({}).mockRejectedValueOnce(Error('not installed'));
  const selected = await recommend(plan(web), undefined, resolve);
  expect(selected.profile.suite).toBe('python-web-v1');
  expect(selected.tests).toEqual(['tests/test_prices.py','tools/price_test.py']);
  expect(selected.profile.editable).toEqual(['index.html','server.py']);
  expect(selected.profile.steps.at(-1).argv.at(-1)).toBe('browser');
  const basic = await recommend(plan(web), undefined, resolve);
  expect(basic.profile.suite).toBe('python-v1');
  expect(basic.notes.join(' ')).toContain('Browser checks skipped');
  expect(basic.profile.steps.at(-1).name).toBe('HTTP startup');
  const controller = new AbortController();
  await expect(recommend(plan(web), controller.signal, async () => {
    controller.abort(); throw Error('cancelled');
  })).rejects.toThrow();
});

test('package scripts and stack claims cannot configure commands, checks or the image', () => {
  const node = detect(plan({ 'package.json': '{"scripts":{"pretest":"undesired-command"}}',
    'util.js': 'module.exports = 2', 'math.test.js': "require('node:test')" }));
  expect(node.profile.suite).toBe('node-v1');
  expect(node.profile.editable).toEqual(['util.js']);
  expect(JSON.stringify(node)).not.toContain('undesired-command');
  expect(node.profile.steps.every(step => step.argv[0] === 'node')).toBe(true);
  const rust = detect(plan({ 'main.rs': '#[test] fn works() {}', 'math.rs': 'fn sum() {}' }));
  expect(rust.profile.suite).toBe('rust-v1');
  expect(rust.profile.editable).toEqual(['math.rs']);
  const go = detect(plan({ 'go.mod': 'module calc', 'sum.go': 'package calc', 'sum_test.go': 'package calc' }));
  expect(go.profile.suite).toBe('go-v1');
  expect(go.profile.editable).toEqual(['sum.go']);
  const site = detect(plan({ 'index.html': '<html>Start</html>', 'interactive.js': 'const item = 1' }));
  expect(site.profile.suite).toBe('static-v1');
  expect(site.profile.steps[0].argv.slice(-2)).toEqual(['static','browser']);
});

test.each([
  { 'app.py': 'pass' },
  { ...web, 'app.py': 'from http.server import HTTPServer' },
  { ...web, 'go.mod': 'module sample' },
  { ...web, 'requirements.txt': 'django' },
  { 'test_app.py': 'import pytest' },
  { 'src/index.ts': 'export const example = 1' },
  { 'main.rs': 'fn main() {}' },
  { 'go.mod': 'module sample\nrequire example.com/pkg v0.1.2', 'sum_test.go': 'package sample' },
  { 'index.html': '<html>App</html>', 'server.js': "require('http').createServer()" },
  { 'nested/package.json': '{}', 'test.js': "require('node:test')" },
  { 'main.js': 'console.log(1)', 'a.test.js': 'useAnotherRunner()' },
  { 'package.json': '{"dependencies":{"react":"19"}}', 'a.test.js': 'require("node:test")' }
])('defers ambiguous, unconfigured and dependency-heavy proposals %#', sources => {
  expect(detect(plan(sources))).toMatchObject({ profile: null, reason: expect.any(String) });
});

test('selection cannot bypass requirement coverage or silently upgrade a smoke pass', async () => {
  const source = plan(web);
  const profile = detect(source).profile;
  const { suite, ...manual } = profile;
  expect(() => validateProfile(manual, source)).toThrow('every requirement');
  const forged = structuredClone(profile);
  forged.steps[1].requirements = ['R1'];
  expect(() => validateProfile(forged, source)).toThrow('without asserting');
  const result = await isolate(prompt, bundle(web), profile, {
    resolve: async () => ({ id: 'test-image' }),
    run: async () => ({ checks: profile.steps.map(s => ({ name: s.name, status: 'passed' })) })
  });
  expect(result.report).toMatchObject({ suite, unverified: ['R1'], status: 'passed' });
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'toolchain-'));
  try {
    const saved = await publishSource(prompt, result.bundle, path.join(root,'sample'), result.digest, undefined, result.report);
    expect(saved.status).toBe('suite-passed');
    expect(saved.report.coverage[0].status).toBe('unverified');
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});

test('exports a reusable profile without overwriting a previous one', async () => {
  const { main } = require('../src/delivery/cli');
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'export-'));
  try {
    const input = path.join(root, 'source.json'), output = path.join(root, 'profile.json');
    const data = { prompt, bundle: bundle({ 'test_math.py': 'import unittest' }) };
    await fs.writeFile(input, JSON.stringify(data));
    const selected = await main(['profile', input, output]);
    const saved = JSON.parse(await fs.readFile(output, 'utf8'));
    expect(validateProfile(saved, prepareSource(prompt, data.bundle))).toEqual(selected.profile);
    await expect(main(['profile', input, output])).rejects.toMatchObject({ code: 'EEXIST' });
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});
