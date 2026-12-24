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
  assert.ok(commands.includes('codeSentinel.localReview'));
  assert.ok(commands.includes('codeSentinel.reviewStaged'));
  const folder = vscode.workspace.workspaceFolders[0].uri.fsPath;
  const fixture = await fs.mkdtemp(path.join(folder, 'review-fixture-'));
  try {
    await fs.writeFile(path.join(fixture, 'index.ts'), "import './missing';\n");
    const local = await global.mcpServer.callTool('review_workspace', {});
    assert.ok(local.issues.some(item => item.title === 'Unresolved relative import'));
    assert.equal(local.dependencies.missingChecked, true);
    assert.ok(!JSON.stringify(local).includes('./missing'));
    await fs.writeFile(path.join(fixture, 'research.ts'), 'export interface Expedition { name: string; budget: number }');
    const { previewContext } = require(path.join(extension.extensionPath, 'src/builder/vscodeContext'));
    const context = await previewContext(vscode.workspace.workspaceFolders[0], 'MERN expeditions', 'local', undefined, async (_, action) => {
      const preview = vscode.window.activeTextEditor.document;
      assert.match(preview.uri.scheme, /^codesentinel-context-/);
      assert.equal(preview.isDirty, false);
      assert.equal(JSON.parse(preview.getText()).entities[0].slug, 'expeditions');
      return action;
    });
    assert.equal(context.entities[0].fields[1].key, 'budget');
    const { chatCommand } = require(path.join(extension.extensionPath, 'src/chat/chatController'));
    const updates = [];
    const record = event => updates.push(event);
    global.sessionManager.on('update', record);
    try {
      await global.sessionManager.send('review workspace', {
        command: chatCommand, historyLimit: 10, generate: () => assert.fail('Unexpected model request')
      });
      assert.ok(updates.some(event => event.message?.content?.includes('Unresolved relative import')));
      assert.equal(global.sessionManager.messages.length, 0);
    } finally { global.sessionManager.off('update', record); }
  } finally { await fs.rm(fixture, { recursive: true, force: true }); }
  const result = await global.mcpServer?.callTool('discover_components', { registry: 'codesentinel' });
  assert.ok(result?.components.some(component => component.name === 'canvas-grid' && component.installation === 'project-builder'));
  const preview = await global.mcpServer.callTool('plan_project', { prompt: 'Build a MERN studio for clients and projects with Base UI tabs, daisyUI Steps and FAQ using shadcn-accordion' });
  assert.deepEqual(preview.spec.entities.map(entity => entity.slug), ['clients', 'projects']);
  const tabs = await global.mcpServer.callTool('search_components', { query: 'tabs', registry: 'base-ui', builder_only: true });
  assert.equal(tabs.top_matches[0].blueprintId, 'base-ui-tabs');
  assert.equal(tabs.top_matches[0].contract.minNodes, 2);
  const fields = await global.mcpServer.callTool('get_component_context', { registry: 'base-ui', components: ['field'] });
  assert.equal(fields.components[0].example.access, 'private');
  assert.ok(preview.spec.pages[0].sections.some(section => section.component === 'base-ui-tabs'));
  const context = await global.mcpServer.readResource('codesentinel://builder/sdlc');
  assert.equal(JSON.parse(context.contents[0].text).version, 2);
  const catalog = await global.mcpServer.readResource('codesentinel://builder/component-catalog');
  assert.equal(JSON.parse(catalog.contents[0].text).blocks.poster.slot, 'hero');
  const results = await global.mcpServer.callTool('search_components', { query: 'dashboard', builder_only: true, slot: 'hero' });
  assert.equal(results.top_matches[0].name, 'command-header');
  const details = await global.mcpServer.callTool('get_component_context', { registry: 'codesentinel', components: ['canvas-grid'] });
  assert.equal(details.components[0].source, 'codesentinel://builder/component-catalog');
  if (process.env.CODESENTINEL_DESIGN_LOCAL_RESULT) {
    const planned = await global.mcpServer.callTool('plan_project', { projectType: 'vite-react', planner: 'ai', prompt:
      'Create Paper Current, a React and Vite exhibition site for print and book artists. Design a dark editorial site with a poster hero on / and a short visitor resource at /about. Use a composition section with an internal link to /about.' });
    await fs.writeFile(process.env.CODESENTINEL_DESIGN_LOCAL_RESULT, JSON.stringify(planned, null, 2));
  }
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
    assert.match(await fs.readFile(path.join(projectPath, 'apps/web/src/site.css'), 'utf8'), /--canvas: #f3f6ef/);
    const evidence = JSON.parse(await fs.readFile(path.join(projectPath, build.reportPath), 'utf8'));
    assert.equal(evidence.status, 'prepared');
    assert.equal(evidence.plan.planning.requests, 0);
    assert.ok(evidence.checks.some(step => step.check === 'generated sources' && step.evidence?.imports > 0));
    assert.ok(evidence.checks.some(check => check.check === 'MongoDB persistence' && check.status === 'skipped'));
    const components = evidence.checks.find(check => check.check === 'scaffold').evidence.components;
    assert.deepEqual(components.map(item => item.id).sort(), ['base-ui-tabs', 'daisyui-steps', 'shadcn-accordion']);
    for (const component of components) await fs.access(path.join(projectPath, component.file));
    if (process.env.CODESENTINEL_VERIFY_MONGO === '1') {
      const accounts = await global.mcpServer.callTool('plan_project', {
        prompt: 'MERN studio for clients and projects', access: 'private'
      });
      assert.equal(accounts.spec.access, 'private');
      const visual = process.env.CODESENTINEL_VERIFY_VISUAL === '1';
      const checked = await buildProject({ savedSpec: accounts.spec, projectPath: path.join(root, 'checked-studio') },
        { approve: async ({ spec }) => ({ spec, testMongo: true, visual }) });
      assert.equal(checked.status, 'verified', checked.error);
      if (visual) {
        const layout = checked.report.checks.findLast(item => item.check === 'visual verification');
        assert.equal(layout.status, 'passed');
        assert.equal(layout.evidence.captures.length, 15);
      }
      const proof = checked.report.checks.find(check => check.check === 'MongoDB persistence');
      assert.equal(proof.status, 'passed');
      assert.equal(proof.evidence.ownershipChecked, true);
      assert.equal(proof.evidence.accounts, 2);
      assert.deepEqual(proof.evidence.collections, ['clients', 'projects']);
    }

    const reviewed = await global.mcpServer.callTool('review_code', { code: 'const count = ;', language: 'javascript', mode: 'local' });
    assert.equal(reviewed.status, 'complete');
    assert.equal(reviewed.issues[0].type, 'syntax');

    const original = 'export const quantity = 1;\n';
    const filename = path.join(root, 'review-target.js');
    await fs.writeFile(filename, original);
    const document = await vscode.workspace.openTextDocument(vscode.Uri.file(filename));
    const editor = await vscode.window.showTextDocument(document, { preview: false });
    const { capture, preview: previewFix } = require(path.join(extension.extensionPath, 'src/review/vscodeFix'));
    await vscode.commands.executeCommand('codeSentinel.localReview');
    const snapshot = capture(editor);
    const proposal = { status: 'ready', replacement: 'export const quantity = 2;\n', candidate: 'export const quantity = 2;\n', syntaxChecked: true };
    const applied = await previewFix(editor, snapshot, proposal, { forcePreview: true, confirm: async () => {
      const tab = vscode.window.tabGroups.all.flatMap(group => group.tabs).find(item => item.label === 'CodeSentinel Fix Preview');
      assert.ok(tab && tab.input instanceof vscode.TabInputTextDiff, 'Fix preview did not open a VS Code diff.');
      assert.equal(tab.input.original.scheme, 'codesentinel-fix');
      assert.equal((await vscode.workspace.openTextDocument(tab.input.modified)).getText(), proposal.candidate);
      return 'Apply Fix';
    } });
    assert.equal(applied, 'applied');
    assert.equal(document.getText(), proposal.candidate);
    const stale = capture(editor);
    const later = { ...proposal, replacement: original, candidate: original };
    await assert.rejects(previewFix(editor, stale, later, { forcePreview: true, confirm: async () => {
      await editor.edit(edit => edit.insert(new vscode.Position(1, 0), '// editor changed\n'));
      return 'Apply Fix';
    } }), /document changed/);
    assert.match(document.getText(), /editor changed/);
    assert.match(document.getText(), /quantity = 2/);
    assert.equal(await document.save(), true);
    const tabs = vscode.window.tabGroups.all.flatMap(group => group.tabs).filter(tab =>
      tab.input instanceof vscode.TabInputTextDiff && tab.input.original.scheme === 'codesentinel-fix' ||
      tab.input instanceof vscode.TabInputText && tab.input.uri.toString() === document.uri.toString());
    if (tabs.length) await vscode.window.tabGroups.close(tabs);
  } finally {
    await fs.rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 250 }).catch(error => {
      if (error.code !== 'EBUSY' || !process.env.CODESENTINEL_SMOKE_RESULT) throw error;
      // The launcher removes this isolated fixture once VS Code releases it.
      return fs.writeFile(`${process.env.CODESENTINEL_SMOKE_RESULT}.fixture`, root);
    });
  }
  const success = 'Packaged activation, MCP local review, MERN generation, read-only fix preview, applying the fix, and stale edit rejection passed.';
  if (process.env.CODESENTINEL_SMOKE_RESULT) await fs.writeFile(process.env.CODESENTINEL_SMOKE_RESULT, success);
  console.log(success);
}

module.exports = { run };
