const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const vscode = require('vscode');

async function run() {
  const extension = vscode.extensions.getExtension('PushpakBadgujar1.codesentinel-ai');
  assert.ok(extension, 'The packaged CodeSentinel extension was not found.');
  await extension.activate();
  const commands = await vscode.commands.getCommands(true);
  assert.ok(commands.includes('codeSentinel.generateProject'));
  assert.ok(commands.includes('codeSentinel.resumeProject'));
  const result = await global.mcpServer?.callTool('discover_components', { registry: 'codesentinel' });
  assert.equal(result?.totalComponents, 3);
  const preview = await global.mcpServer.callTool('plan_project', { prompt: 'Build a MERN studio for clients and projects' });
  assert.deepEqual(preview.spec.entities.map(entity => entity.slug), ['clients', 'projects']);
  const context = await global.mcpServer.readResource('codesentinel://builder/sdlc');
  assert.equal(JSON.parse(context.contents[0].text).version, 2);
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'codesentinel-vsix-'));
  try {
    const { buildProject } = require(path.join(extension.extensionPath, 'src/builder/buildProject'));
    const projectPath = path.join(root, 'mern-inventory');
    const build = await buildProject({ savedSpec: preview.spec, projectPath, install: false }, { approve: async () => true });
    assert.equal(build.status, 'prepared', build.error);
    assert.equal(build.database, 'mongodb');
    await fs.access(path.join(projectPath, 'package-lock.json'));
    const api = JSON.parse(await fs.readFile(path.join(projectPath, 'docs', 'openapi.json'), 'utf8'));
    assert.ok(api.paths['/api/projects']);
  } finally { await fs.rm(root, { recursive: true, force: true }); }
  const success = 'Packaged CodeSentinel activation, build/history commands, MCP registry and MERN generation passed.';
  if (process.env.CODESENTINEL_SMOKE_RESULT) await fs.writeFile(process.env.CODESENTINEL_SMOKE_RESULT, success);
  console.log(success);
}

module.exports = { run };
