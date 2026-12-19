// Offline opt-in integration checks. All project bytes execute only in Docker.
const assert = require('node:assert/strict');
const { prepareSource } = require('../src/delivery/sourcePlan');
const { recommend } = require('../src/delivery/toolchains');
const { isolate } = require('../src/delivery/isolation');

async function trial(suite, sources, failure) {
  const prompt = 'Check a sample';
  const bundle = { stack: 'Untrusted hint', files: Object.entries(sources).map(([path, content]) =>
    ({ path, content, requirements: ['R1'] })), acceptance: [{ id: 'R1', scenario: 'Verify the behavior' }] };
  const selected = await recommend(prepareSource(prompt, bundle));
  assert.equal(selected.profile?.suite, suite, selected.reason);
  const result = await isolate(prompt, bundle, selected.profile, { onProgress: console.log });
  assert.deepEqual(result.report.unverified, ['R1']);
  if (failure) {
    assert.equal(result.status, 'failed');
    assert.equal(result.failure.name, failure, result.failure.diagnostic);
  } else assert.equal(result.status, 'passed', result.failure?.diagnostic);
  console.log(suite, 'correctly', result.status);
}

async function main() {
  const app = {
    'index.html': '<!doctype html><html><body><h1>Catalog</h1></body></html>',
    'app.py': 'from http.server import HTTPServer, SimpleHTTPRequestHandler\nHTTPServer(("127.0.0.1",0),SimpleHTTPRequestHandler).serve_forever()\n',
    'tests/test_health.py': 'import unittest\nclass Sample(unittest.TestCase):\n    def test_value(self): self.assertEqual(2+2,4)\n'
  };
  await trial('python-web-v1', app);
  await trial('python-web-v1', { ...app, 'index.html': '<html><body><div style="width:900px">overflow</div></body></html>' },
    'HTTP and responsive browser');
  await trial('python-v1', { 'tests/test_empty.py': 'import unittest\n' }, 'Python unit tests');
  const node = { 'package.json': '{"scripts":{"test":"exit 1"}}', 'calc.cjs': 'module.exports = 42',
    'tests/calc.test.cjs': "require('node:test')('calculate', () => require('node:assert/strict').equal(require('../calc.cjs'),42));" };
  await trial('node-v1', node);
  await trial('node-v1', { ...node, 'calc.cjs': 'module.exports = 41' }, 'Node tests');
  await trial('rust-v1', { 'main.rs': 'fn main() {} #[test] fn adds() {assert_eq!(1+1,2);}' });
  await trial('static-v1', { 'index.html': app['index.html'] });
  await trial('go-v1', { 'go.mod': 'module sample\n\ngo 1.22\n', 'fees.go': 'package sample\nfunc Fee() int {return 7}',
    'fees_test.go': 'package sample\nimport "testing"\nfunc TestFee(t *testing.T){if Fee()!=7 {t.Fatal("fee")}}' });
}
main().catch(error => { console.error(error); process.exitCode = 1; });
