const { EventEmitter } = require('node:events');

jest.mock('vscode', () => ({ workspace: { isTrusted: true } }), { virtual: true });
jest.mock('../src/builder/vscodeBuilder', () => ({ runBuilder: jest.fn() }));

const { runBuilder } = require('../src/builder/vscodeBuilder');
const { handleToolCall } = require('../src/mcp/toolHandlers');
const { handleResourceRead } = require('../src/mcp/resourceHandlers');

test('MCP forwards the selected stack and returns the actual builder status', async () => {
  const events = new EventEmitter();
  const progress = jest.fn();
  events.on('tool_progress', progress);
  runBuilder.mockImplementation(async (_request, onProgress) => {
    onProgress('Checking build', 70);
    return { status: 'prepared', success: false, projectType: 'mern' };
  });
  const result = await handleToolCall('generate_project', { prompt: 'Build inventory', projectType: 'mern', projectPath: '/new/inventory' }, events);
  expect(runBuilder.mock.calls[0][0]).toEqual({ prompt: 'Build inventory', choice: 'mern', projectPath: '/new/inventory' });
  expect(progress).toHaveBeenCalledWith({ tool: 'generate_project', phase: 'Checking build', percent: 70 });
  expect(result).toEqual({ status: 'prepared', success: false, projectType: 'mern' });
});

test('MCP registry search awaits results and prioritizes exact bundled components', async () => {
  const result = await handleToolCall('search_components', { query: 'button' }, new EventEmitter());
  expect(result.top_matches[0]).toMatchObject({ name: 'button', registry: 'codesentinel', installation: 'bundled' });
  expect(result.top_matches.length).toBeGreaterThan(1);
});

test('MCP publishes blueprint resources and can build the exact reviewed version', async () => {
  const events = new EventEmitter();
  const concepts = await handleResourceRead('codesentinel://builder/design-patterns');
  const guide = JSON.parse(concepts.contents[0].text);
  expect(guide.layouts.studio).toBeDefined();
  expect(guide.sections.metrics).toBeDefined();
  const preview = await handleToolCall('plan_project', { prompt: 'MERN clients and projects' }, events);
  expect(preview.spec.entities.map(entity => entity.slug)).toEqual(['clients', 'projects']);
  expect(preview.markdown).toContain('/api/projects');
  runBuilder.mockClear();
  await handleToolCall('generate_project', { blueprint: preview.spec, projectPath: '/new/studio' }, events);
  expect(runBuilder.mock.calls[0][0].savedSpec).toEqual(preview.spec);
});

test('MCP can search only components that render in Project Builder', async () => {
  const result = await handleToolCall('search_components', { query: 'dashboard', builder_only: true, slot: 'hero' }, new EventEmitter());
  expect(result.top_matches).toEqual([expect.objectContaining({
    name: 'command-header', slot: 'hero', registry: 'codesentinel', installation: 'project-builder'
  })]);
  const resource = await handleResourceRead('codesentinel://builder/component-catalog');
  const catalog = JSON.parse(resource.contents[0].text);
  expect(catalog.blocks['command-header'].slot).toBe('hero');
  expect(catalog.blocks['canvas-grid'].slot).toBe('composition');
  expect(catalog.palettes.cobalt.label).toBe('Cobalt');
});
