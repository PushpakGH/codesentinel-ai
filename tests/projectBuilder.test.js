const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { buildProject } = require('../src/builder/buildProject');
const { planProject, selectStack } = require('../src/builder/projectSpec');
const { installBundled } = require('../src/registry/bundledComponents');

let root;
beforeEach(async () => { root = await fs.mkdtemp(path.join(os.tmpdir(), 'codesentinel-unit-')); });
afterEach(async () => { await fs.rm(root, { recursive: true, force: true }); });

test.each([
  ['Build a React + Vite portfolio', 'auto', 'vite-react'],
  ['Build a MERN inventory', 'auto', 'mern'],
  ['Build Next.js with MongoDB', 'auto', 'nextjs'],
  ['Build Next.js style screens', 'vite-react', 'vite-react']
])('selects the supported stack for %s', (prompt, choice, expected) => {
  expect(selectStack(prompt, choice)).toBe(expected);
});

test('sends the actual request to the single optional planner and keeps its data-only result', async () => {
  const propose = jest.fn(async input => {
    const { request, example } = JSON.parse(input);
    expect(request).toContain('Community workshop');
    example.title = 'Community workshop';
    example.files = ['unrequested.txt'];
    return JSON.stringify(example);
  });
  const result = await planProject({ prompt: 'Build a MERN event check-in for Community workshop', title: 'fixture', propose });
  expect(propose).toHaveBeenCalledTimes(1);
  expect(result.source).toBe('ai');
  expect(result.spec).toMatchObject({ title: 'Community workshop', stack: 'mern', entity: { slug: 'attendees' } });
  expect(result.spec.files).toBeUndefined();
});

test('uses a valid local plan when the model response has conflicting routes', async () => {
  const propose = async input => {
    const { example } = JSON.parse(input);
    example.pages.push(example.pages[0]);
    return JSON.stringify(example);
  };
  const result = await planProject({ prompt: 'MERN inventory', title: 'fixture', propose });
  expect(result.source).toBe('template');
  expect(result.notice).toMatch(/unavailable or invalid/);
  expect(result.spec.pages.map(page => page.route)).toEqual(['/']);
});

test('rejects an unavailable capability and includes the reason', async () => {
  await expect(planProject({ prompt: 'MERN inventory with payments', title: 'fixture' })).rejects.toThrow('separate implementation');
});

test('prepared React output contains Vite and records that verification is pending', async () => {
  const projectPath = path.join(root, 'react-app');
  const verify = jest.fn();
  const result = await buildProject({ projectPath, prompt: 'React site with About page', install: false }, { approve: async () => true, verify });
  expect(result).toMatchObject({ status: 'prepared', success: false, projectType: 'vite-react', routes: ['/', '/about'] });
  expect(verify).not.toHaveBeenCalled();
  const manifest = JSON.parse(await fs.readFile(path.join(projectPath, 'package.json'), 'utf8'));
  expect(manifest.devDependencies.vite).toBeDefined();
  expect(manifest.dependencies.next).toBeUndefined();
});

test('keeps the approved plan after a build failure and resumes without asking the model', async () => {
  const projectPath = path.join(root, 'resumed');
  const saveCheckpoint = jest.fn(async () => {});
  const result = await buildProject({ projectPath, prompt: 'MERN inventory' }, {
    approve: async () => true, saveCheckpoint, verify: async () => { throw new Error('compiler error'); }
  });
  expect(result).toMatchObject({ status: 'failed', success: false, error: 'compiler error' });
  expect(await fs.readdir(root)).toEqual([]);
  const [status, checkpoint] = saveCheckpoint.mock.calls.at(-1);
  expect(status).toBe('failed');
  const propose = jest.fn();
  const retry = await buildProject({ projectPath, savedSpec: checkpoint.spec, install: false }, { approve: async () => true, propose });
  expect(retry).toMatchObject({ status: 'prepared', planSource: 'checkpoint', database: 'mongodb' });
  expect(retry.routes).toContain('/items');
  expect(propose).not.toHaveBeenCalled();
});

test('withdrawn approval and existing output both preserve the destination', async () => {
  const projectPath = path.join(root, 'saved');
  const cancellation = await buildProject({ projectPath, prompt: 'MERN inventory' }, { approve: async () => false });
  expect(cancellation.status).toBe('cancelled');
  expect(await fs.readdir(root)).toEqual([]);
  await fs.mkdir(projectPath);
  await fs.writeFile(path.join(projectPath, 'preserve.txt'), 'pre-existing');
  const existing = await buildProject({ projectPath, prompt: 'MERN inventory' }, { approve: async () => true });
  expect(existing.status).toBe('failed');
  expect(await fs.readFile(path.join(projectPath, 'preserve.txt'), 'utf8')).toBe('pre-existing');
});

test('failed startup blocks publication even after the build check passes', async () => {
  const projectPath = path.join(root, 'runtime');
  const result = await buildProject({ projectPath, prompt: 'Build a Next.js project' }, {
    approve: async () => true, verify: async () => {}, startup: async () => { throw new Error('startup failed'); }
  });
  expect(result).toMatchObject({ status: 'failed', success: false, error: 'startup failed' });
  expect(await fs.readdir(root)).toEqual([]);
});

test('bundled registry writes a real component, is idempotent and preserves a changed file', async () => {
  await fs.writeFile(path.join(root, 'package.json'), JSON.stringify({ dependencies: { react: '19.3.1' } }));
  const allow = async () => true;
  expect(await installBundled(root, ['button'], allow)).toMatchObject({ success: true, installed: ['button'] });
  const component = path.join(root, 'components', 'codesentinel', 'button.tsx');
  expect(await fs.readFile(component, 'utf8')).toContain('export function Button');
  expect(await installBundled(root, ['button'], allow)).toMatchObject({ success: true, installed: [], present: ['button'] });
  await fs.writeFile(component, 'custom component');
  expect(await installBundled(root, ['button'], allow)).toMatchObject({ success: false, failed: ['button'] });
  expect(await fs.readFile(component, 'utf8')).toBe('custom component');
});
