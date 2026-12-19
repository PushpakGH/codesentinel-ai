// Runs only in the restricted Docker profile. No provider requests.
const assert = require('node:assert/strict');
const { isolate } = require('../src/delivery/isolation');
const { resolveRuntime, runContainer } = require('../src/delivery/container');
const { prepareSource } = require('../src/delivery/sourcePlan');
const prompt = 'Calculate total';
const requirements = ['R1'];
const bundle = { stack: 'Python', files: [{ path: 'main.py', content: 'print(41)\n', requirements }],
  acceptance: [{ id: 'R1', scenario: 'Expect 42 from the entry point.' }] };
const check = String.raw`import os, socket, subprocess, pathlib
assert os.geteuid() != 0
assert not os.path.exists('/var/run/docker.sock')
assert not os.path.exists('/input/app/.env')
assert 'SENTINEL_TEST_HOST_VALUE' not in os.environ
assert not (set(os.listdir('/sys/class/net')) - {'lo'})
assert 'CapEff:\t0000000000000000' in open('/proc/self/status').read()
for target in ['/input/checks/test.py','/input/app/main.py','/root-file']:
    try:
        open(target,'a').close()
    except OSError:
        continue
    raise AssertionError('writable: ' + target)
assert not pathlib.Path('/work/previous').exists()
pathlib.Path('/work/previous').touch()
assert subprocess.check_output(['python','main.py']).strip() == b'42', "Expected main.py to print 42"
`;
const profile = { version: 1, image: 'python:3.12-slim', editable: ['main.py'],
  checks: [{ path: 'test.py', content: check }],
  steps: [{ name: 'compile', argv: ['python','-m','compileall','-q','.'], seconds: 15, requirements: [] },
    { name: 'isolation', argv: ['python','-I','/input/checks/test.py'], seconds: 10, requirements }] };

async function main() {
  process.env.SENTINEL_TEST_HOST_VALUE = 'nonsecret';
  const writer = async (_, { failure }) => {
    assert.match(failure.diagnostic, /Expected main.py to print/);
    return { text: JSON.stringify({ edits: [{ path: 'main.py', start: 1, end: 1, code: 'print(42)' }] }) };
  };
  const result = await isolate(prompt, bundle, profile, { writer, maxRepairs: 1, onProgress: console.log });
  assert.equal(result.status, 'passed', JSON.stringify(result.failure));
  assert.deepEqual(result.report.attempts.map(a => a.checks.map(c => c.status)), [['passed','failed'], ['passed','passed']]);
  const runtime = await resolveRuntime(profile.image);
  const plan = prepareSource(prompt, bundle);
  const slow = { ...profile, steps: [{ ...profile.steps[1], argv: ['python','-c','import time; time.sleep(15)'], seconds: 1 }] };
  await assert.rejects(runContainer(runtime, plan, slow), /timed out/);
  console.log('Isolation, fresh retry, complete rerun and timeout passed.');
  if (process.argv.includes('--rust')) {
    const rust = { stack: 'Rust', files: [{ path: 'main.rs', requirements,
      content: 'fn main() { println!("{}", 7 * 6); }' }], acceptance: bundle.acceptance };
    const checkRust = { version: 1, image: 'rust:1-bookworm', editable: ['main.rs'],
      checks: [{ path: 'check.sh', content: 'set -eu\nresult=$(./app)\ntest "$result" = 42\n' }],
      steps: [{ name: 'Compile', argv: ['rustc','main.rs','-o','app'], seconds: 45, requirements: [] },
        { name: 'Execute', argv: ['sh','/input/checks/check.sh'], requirements, seconds: 5 }] };
    const compiled = await isolate(prompt, rust, checkRust);
    assert.equal(compiled.status, 'passed', JSON.stringify(compiled.failure));
    console.log('Compiled Rust and checked output with an independent script.');
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
