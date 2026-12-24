const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { buildProject } = require('../src/builder/buildProject');
const { proposeRepair } = require('../src/builder/buildRepair');

let root;
beforeEach(async () => { root = await fs.mkdtemp(path.join(os.tmpdir(), 'sentinel-repair-')); });
afterEach(async () => { jest.restoreAllMocks(); await fs.rm(root, { recursive: true, force: true }); });

test('repairs casing on disk before installation and records both scans and hashes', async () => {
  const copy = fs.copyFile;
  jest.spyOn(fs, 'copyFile').mockImplementation(async (src, dest) => {
    await copy(src, dest);
    if (dest.endsWith('Site.tsx')) {
      const original = await fs.readFile(dest, 'utf8');
      await fs.writeFile(dest, original.replace('./Records', './records'));
    }
  });
  const projectPath = path.join(root, 'app');
  const result = await buildProject({ projectPath, prompt: 'Build a React Vite site', install: false }, { approve: async () => true });
  expect(result.status).toBe('prepared');
  const report = JSON.parse(await fs.readFile(path.join(projectPath, result.reportPath), 'utf8'));
  expect(report.checks.filter(item => item.check === 'generated sources').map(item => item.status)).toEqual(['failed', 'passed']);
  const repair = report.checks.find(item => item.check === 'automatic repair');
  expect(repair.evidence).toMatchObject({ file: 'src/Site.tsx', kind: 'relative import path', target: 'src/Records.tsx' });
  expect(repair.evidence.before).not.toEqual(repair.evidence.after);
  expect(await fs.readFile(path.join(projectPath, 'src/Site.tsx'), 'utf8')).toContain("from './Records'");
  expect(JSON.stringify(report)).not.toContain('sentinel-repair-');
});

const failure = file => new Error(file + "(2,1): error TS2304: Cannot find name 'load'.");
const files = ['app.ts', 'lib.ts', 'other.ts'];
async function setup() {
  await fs.writeFile(path.join(root, 'app.ts'), "import { read } from './lib'; import { write } from './other';\nload();");
  await fs.writeFile(path.join(root, 'lib.ts'), 'export function load() {} export const read = 1;');
  await fs.writeFile(path.join(root, 'other.ts'), 'export const write = 1;');
}

test('does not patch stale edits, unlisted paths, arbitrary diagnostics or multiple candidates', async () => {
  await setup();
  const check = error => proposeRepair(root, files, 'typecheck', error);
  expect(await check(failure('../app.ts'))).toBeUndefined();
  expect(await check(new Error("app.ts(2,1): error TS2322: type mismatch"))).toBeUndefined();
  expect(await check(new Error([failure('app.ts').message, failure('app.ts').message].join('\n')))).toBeUndefined();
  const proposal = await check(failure('app.ts'));
  await fs.appendFile(path.join(root, 'other.ts'), '\nexport function load() {}');
  expect(await check(failure('app.ts'))).toBeUndefined();
  await fs.writeFile(path.join(root, 'app.ts'), 'const userEdit = true;');
  await expect(proposal.apply()).rejects.toThrow('changed');
  expect(await fs.readFile(path.join(root, 'app.ts'), 'utf8')).toBe('const userEdit = true;');
});

test('cancellation stops a proposed repair before writing', async () => {
  await setup();
  const proposal = await proposeRepair(root, files, 'typecheck', failure('app.ts'));
  await expect(proposal.apply(AbortSignal.abort())).rejects.toThrow();
  expect(await fs.readFile(path.join(root, 'app.ts'), 'utf8')).toContain('import { read }');
});

test('permits a project root reached through a directory link', async () => {
  await setup();
  const alias = path.join(root, 'alias');
  await fs.symlink(root, alias, process.platform === 'win32' ? 'junction' : 'dir');
  const proposal = await proposeRepair(alias, files, 'typecheck', failure('app.ts'));
  expect(proposal).toBeDefined();
  await proposal.apply();
  expect(await fs.readFile(path.join(root, 'app.ts'), 'utf8')).toContain("import { load");
});

test('failed retry is bounded and prevents handoff, with diagnostics and no model calls', async () => {
  const projectPath = path.join(root, 'failed');
  const check = jest.fn(async () => { throw new Error("apps/api/server.ts(16,24): error TS2304: Cannot find name 'handleRecords'."); });
  const result = await buildProject({ projectPath, prompt: 'Build MERN inventory' }, {
    approve: async () => true,
    verify: async (cwd, signal, progress, run) => {
      const file = path.join(cwd, 'apps/api/server.ts');
      await fs.writeFile(file, (await fs.readFile(file, 'utf8')).replace('closeDatabase, handleRecords', 'closeDatabase'));
      await run('typecheck', check);
    }
  });
  expect(result.status).toBe('failed');
  expect(result.report.plan.planning.requests).toBe(0);
  expect(check).toHaveBeenCalledTimes(2);
  expect(result.report.checks.filter(item => item.check === 'automatic repair')).toHaveLength(1);
  expect(result.report.checks.filter(item => item.check === 'typecheck').at(-1).diagnosis.codes).toEqual(['TS2304']);
  expect(await fs.readdir(root)).toEqual([]);
});

test('does not attempt to repair installation, tests or a failed production bundler', async () => {
  for (const stage of ['npm ci', 'test:contract', 'build']) {
    const action = jest.fn(async () => { throw new Error('ENOSPC simulated failure'); });
    const result = await buildProject({ projectPath: path.join(root, 'failed'), prompt: 'MERN event check-in' }, {
      approve: async () => true, verify: async (_, signal, progress, run) => run(stage, action)
    });
    expect(result.status).toBe('failed');
    expect(result.report.checks.find(item => item.check === stage).diagnosis.codes).toEqual(['ENOSPC']);
    expect(action).toHaveBeenCalledTimes(1);
    expect(await fs.readdir(root)).toEqual([]);
  }
});
