// Run this file as the extensionTestsPath for the packaged extension in an isolated test workspace.
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs/promises');
const vscode = require('vscode');

async function run() {
  const ext = vscode.extensions.getExtension('PushpakBadgujar1.codesentinel-ai');
  await ext.activate();
  const mcp = global.mcpServer;
  const brief = 'MERN travel expense approvals with requester and approver roles, immutable audit history';
  const planned = await mcp.callTool('plan_project', { prompt: brief });
  assert.equal(planned.scope.status, 'blocked');
  assert.equal(planned.status, 'needs-review');
  assert.equal(planned.planning.requests, 0);
  assert.ok(planned.markdown.includes('Requirement coverage'));
  const prompt = 'Go HTTP server with a health endpoint';
  const scoped = await mcp.callTool('scope_change', { prompt });
  assert.equal(scoped.requirements.length, 2);
  assert.equal(scoped.status, 'unverified');
  const root = vscode.workspace.workspaceFolders[0].uri.fsPath;
  const dest = path.join(root, 'custom-stack');
  const { prepareSource, publishSource } = require(path.join(ext.extensionPath, 'src/delivery/sourcePlan'));
  const bundle = { stack: 'Go', files: [{ path: 'main.go', content: 'package main\nfunc main() {}', requirements: ['R1','R2'] }],
    acceptance: scoped.requirements.map(({ id, phrase }) => ({ id, scenario: phrase })) };
  const draft = prepareSource(prompt, bundle);
  const result = await publishSource(prompt, bundle, dest, draft.digest);
  assert.equal(result.success, false);
  assert.equal(result.status, 'prepared');
  assert.ok(result.report.coverage.every(item => item.status === 'unverified'));
  await fs.access(path.join(dest, 'docs/source-plan.json'));
  const { readOperation } = require(path.join(ext.extensionPath, 'src/delivery/operations'));
  const map = await readOperation('inspect_project', {}, dest);
  assert.equal(map.extensions['.go'], 1);
  assert.ok(!JSON.stringify(map).includes('package main'));
  let message = 'Packaged MCP scope gate, zero provider requests, custom source handoff and repository map passed.';
  if (process.env.SENTINEL_AUTO_PROPOSAL) {
    const { parseBundle } = require(path.join(ext.extensionPath, 'src/delivery/sourcePlan'));
    const { recommend } = require(path.join(ext.extensionPath, 'src/delivery/toolchains'));
    const { isolate } = require(path.join(ext.extensionPath, 'src/delivery/isolation'));
    const request = parseBundle(await fs.readFile(process.env.SENTINEL_AUTO_PROPOSAL, 'utf8'));
    const candidate = prepareSource(request.prompt, request.bundle);
    const selection = await recommend(candidate);
    const isMern = request.bundle.stack.startsWith('MERN');
    assert.equal(selection.profile?.suite, isMern ? 'mern-v1' : 'python-web-v1');
    if (isMern) {
      const config = JSON.parse(selection.profile.checks.find(c => c.path === 'journey.json').content);
      assert.ok(config.steps.includes('reload-detail'));
      assert.equal(config.components.length,3);
    }
    const { runContainer } = require(path.join(ext.extensionPath, 'src/delivery/container'));
    const shots = new Map();
    const journey = selection.profile.checks.some(c => c.path === 'journey.json');
    const run = journey ? (...args) => runContainer(...args, undefined, (width, data) => shots.set(width, data)) : runContainer;
    const checked = await isolate(request.prompt, request.bundle, selection.profile, { run });
    assert.equal(checked.status, 'passed', checked.failure?.name);
    assert.equal(checked.digest, candidate.digest);
    if (journey) {
      assert.deepEqual([...shots.keys()], [390,768,1440]);
      for (const data of shots.values()) assert.ok(data.startsWith('/9j/'));
      const { previewPanel } = require(path.join(ext.extensionPath, 'src/delivery/vscodeIsolation'));
      assert.ok(previewPanel(shots));
      message += ' Captured previews at 390, 768 and 1440 px.';
    }
    const published = await publishSource(request.prompt, checked.bundle, path.join(root, 'checked-app'),
      checked.digest, undefined, checked.report);
    assert.equal(published.status, 'suite-passed');
    assert.ok(published.report.coverage.every(row => row.status === 'unverified'));
    message += ' Automatic ' + selection.profile.suite + ' checks passed for ' + candidate.digest;
  }
  if (process.env.CODESENTINEL_SMOKE_RESULT) await fs.writeFile(process.env.CODESENTINEL_SMOKE_RESULT, message);
  console.log(message);
}
module.exports = { run };
