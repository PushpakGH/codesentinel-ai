const { isolate, validateProfile, applyRepair } = require('../src/delivery/isolation');
const { prepareSource } = require('../src/delivery/sourcePlan');
const { freeWriter } = require('../src/delivery/freeKiro');
const { localWriter } = require('../src/delivery/offlineModel');
const { diagnostic, containerArgs } = require('../src/delivery/container');
const { hasSensitiveSource } = require('../src/services/sensitiveSource');

const prompt = 'Calculate total';
const requirements = ['R1'];
const bundle = { stack: 'custom', files: [{ path: 'src/main.x', content: 'one\ntwo\nthree', requirements }],
  acceptance: [{ id: 'R1', scenario: 'The executable returns the correct sum' }] };
const plan = prepareSource(prompt, bundle);
const profile = { version: 1, image: 'python:3.12-slim', editable: ['src/main.x'],
  checks: [{ path: 'test.py', content: 'assert 1' }], steps: [
    { name: 'compile', argv: ['compile','src/main.x'], requirements: [], seconds: 5 },
    { name: 'test', argv: ['python','/input/checks/test.py'], requirements, seconds: 20 }] };
const resolve = async () => ({ host: 'unix:///var/run/docker.sock', id: 'sha256:' + 'a'.repeat(64) });
const failed = { checks: [{ name: 'compile', status: 'failed' }], failure: { name: 'compile', exit: 1, diagnostic: 'bad first line' } };
const success = { checks: profile.steps.map(step => ({ ...step, status: 'passed' })) };
const patch = { edits: [{ path: 'src/main.x', start: 1, end: 1, code: 'changed' }] };
const writer = async () => ({ text: JSON.stringify(patch), model: 'test-model' });
const originalFetch = global.fetch;
afterEach(() => { global.fetch = originalFetch; });

test('fixed Docker isolation options are independent of the command', async () => {
  const args = containerArgs(await resolve(), 'test', '/temporary/path with spaces');
  for (const flag of ['--network=none','--cap-drop=ALL','--user=65534:65534','--security-opt=no-new-privileges:true',
    '--read-only','--pull=never','--memory=1536m','--pids-limit=160','--rm','--cpus=2']) expect(args).toContain(flag);
  expect(args.find(s => s.startsWith('type=bind'))).toMatch(/target=\/input,readonly$/);
  expect(args).not.toContain('--privileged');
  expect(() => containerArgs({}, 'test', '/tmp/test,other')).toThrow();
});

test('profiles cannot inject Docker flags, cover a requirement by only compiling, or change test sources', () => {
  for (const change of [{network:'host'}, { steps: profile.steps.slice(0,1) }, { checks: [{ path: '../outside', content: 'ok' }] },
    { steps: [{ ...profile.steps[1], argv: ['echo','ok'] }] }, { editable: ['other'] },
    { steps: [{ ...profile.steps[1], seconds: 5000 }] }]) expect(() => validateProfile({ ...profile, ...change }, plan)).toThrow();
  for (const path of ['tests/service.py','main.spec.ts','package.json','AppTest.java','migrations/setup.py']) {
    const target = { ...plan, files: [{ path }] };
    expect(() => validateProfile({ ...profile, editable: [path] }, target)).toThrow();
  }
});

test('applies scoped edits, reruns original checks, retains both attempts and leaves inputs intact', async () => {
  const run = jest.fn().mockResolvedValueOnce(failed).mockResolvedValueOnce(success);
  const result = await isolate(prompt, bundle, profile, { writer, run, resolve, maxRepairs: 1 });
  expect(result.status).toBe('passed');
  expect(result.report.attempts).toHaveLength(2);
  expect(result.bundle.files[0].content).toBe('changed\ntwo\nthree');
  expect(bundle.files[0].content).toBe('one\ntwo\nthree');
  expect(result.digest).not.toBe(plan.digest);
  expect(run.mock.calls[1][2]).toEqual(profile);
  expect(JSON.stringify(result.report)).not.toContain('bad first line');
});

test('stops on a repeated failure, unchanged candidate, cancellation or missing isolation', async () => {
  const run = jest.fn().mockResolvedValue(failed);
  const options = { run, writer, maxRepairs: 3, resolve };
  expect((await isolate(prompt, bundle, profile, options)).reason).toBe('Repeated failure');
  expect(run).toHaveBeenCalledTimes(2);
  const unchanged = async () => ({ text: JSON.stringify({ edits: [{ ...patch.edits[0], code: 'one' }] }) });
  expect((await isolate(prompt, bundle, profile, { ...options, writer: unchanged })).reason).toBe('No new candidate');
  await expect(isolate(prompt, bundle, profile, { ...options, signal: AbortSignal.abort() })).rejects.toThrow();
  await expect(isolate(prompt, bundle, profile, { ...options, resolve: async () => { throw Error('no Docker'); } })).rejects.toThrow('no Docker');
  expect(run).toHaveBeenCalledTimes(3);
});

test('forbids overlapping, unsafe and out-of-file replacements and incomplete checks', async () => {
  for (const edits of [[...patch.edits,...patch.edits],[{ ...patch.edits[0], end: 20 }],[{ ...patch.edits[0], path: '../test.py' }]]) {
    expect(() => applyRepair(bundle, { edits }, bundle)).toThrow();
  }
  await expect(isolate(prompt, bundle, profile, { resolve, run: async () => ({ checks: [] }) })).rejects.toThrow('Incomplete');
});

test('redacts sensitive diagnostics without mistaking DOM input access for a password', () => {
  expect(hasSensitiveSource("const password = document.getElementById('password').value")).toBe(false);
  expect(diagnostic('password=' + 'x'.repeat(32))).toMatch(/withheld/);
  expect(diagnostic('Set-Cookie: session=synthetic')).toMatch(/withheld/);
  expect(diagnostic('a'.repeat(5000))).toHaveLength(3200);
});

test('targets the compiler line in large files and rejects edits outside the visible context', async () => {
  const large = { ...bundle, files: [{ ...bundle.files[0], content: 'a very long line in my project\n'.repeat(2000) }] };
  const failure = { ...failed, failure: { ...failed.failure, diagnostic: 'src/main.x:1800:2 expected expression' } };
  const run = jest.fn().mockResolvedValue(failure);
  const limited = jest.fn(async (system, context) => {
    expect(system).toContain('src/main.x');
    expect(context.files[0].lines).toContain('1800 a very long line');
    expect(context.files[0].first).toBeGreaterThan(1);
    return writer();
  });
  const result = await isolate(prompt, large, profile, { run, resolve, writer: limited, maxRepairs: 1 });
  expect(result.reason).toMatch(/outside allowed/);
  expect(limited).toHaveBeenCalledTimes(1);
  expect(run).toHaveBeenCalledTimes(1);
});

test('withholds repair provider errors and leaves the failing candidate unchanged', async () => {
  const writer = async () => { throw new Error('provider raw body'); };
  const result = await isolate(prompt, bundle, profile, { run: async () => failed, resolve, writer, maxRepairs: 1 });
  expect(result.reason).toMatch(/provider/);
  expect(result.digest).toEqual(plan.digest);
  expect(JSON.stringify(result)).not.toContain('provider raw body');
});

test('local writer never requests a remote model', async () => {
  global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ models: [{ name: 'test:1', remote_host: 'external' }] }) });
  await expect(localWriter('test:cloud')).rejects.toThrow();
  await expect(localWriter('test:1')).rejects.toThrow();
  expect(global.fetch).toHaveBeenCalledTimes(1);
});

test('constrains local repair decoding to the current editable paths', async () => {
  const model = 'sample:1';
  global.fetch = jest.fn()
    .mockResolvedValueOnce({ ok: true, json: async () => ({ models: [{ name: model, size: 1, digest: 'installed' }] }) })
    .mockResolvedValueOnce({ ok: true, json: async () => ({ model, done: true, message: { content: JSON.stringify(patch) } }) });
  const send = await localWriter(model);
  await send('repair', { allowedPaths: ['src/main.x'] }, true);
  const body = JSON.parse(global.fetch.mock.calls[1][1].body);
  expect(body.format.properties.edits.items.properties.path.enum).toEqual(['src/main.x']);
  expect(body.options.temperature).toBe(0);
});

test('free route checks pricing each time and never switches providers after an error', async () => {
  const model = 'test/coder:free';
  const catalog = price => ({ ok: true, json: async () => ({ data: [{ id: model, access_tier: 'free', pricing: { input: price, output: 0 } }] }) });
  global.fetch = jest.fn().mockResolvedValueOnce(catalog(1)).mockResolvedValueOnce(catalog(0)).mockResolvedValueOnce({ ok: false, status: 402 });
  const send = freeWriter(model, 'sample-test-credential');
  await expect(send('task', {})).rejects.toThrow('zero');
  await expect(send('task', {})).rejects.toThrow('402');
  expect(global.fetch).toHaveBeenCalledTimes(3);
  const settings = global.fetch.mock.calls[2][1];
  expect(settings.redirect).toBe('error');
  expect(JSON.parse(settings.body).model).toBe(model);
  expect(JSON.parse(settings.body).models).toBeUndefined();
});
