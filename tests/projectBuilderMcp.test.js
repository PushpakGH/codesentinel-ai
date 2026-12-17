const { EventEmitter } = require('node:events');

jest.mock('vscode', () => ({ workspace: { isTrusted: true } }), { virtual: true });
jest.mock('../src/builder/vscodeBuilder', () => ({ runBuilder: jest.fn() }));

const { runBuilder } = require('../src/builder/vscodeBuilder');
const { handleToolCall } = require('../src/mcp/toolHandlers');
const { handleResourceRead } = require('../src/mcp/resourceHandlers');
const MCPServer = require('../src/mcp/server');
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { InMemoryTransport } = require('@modelcontextprotocol/sdk/inMemory.js');

test('MCP distinguishes automatic account fields, selectable panels and reference-only controls', async () => {
  const events = new EventEmitter();
  const search = await handleToolCall('search_components', { query: 'login', builder_only: true, slot: 'account' }, events);
  expect(search.top_matches[0].blueprintId).toBeUndefined();
  const info = await handleToolCall('get_component_context', { registry: 'base-ui', components: ['field', 'tabs', 'combobox'] }, events);
  expect(info.components[0]).toMatchObject({ contract: { automatic: true }, example: { access: 'private' } });
  expect(info.components[1].example.nodes).toHaveLength(info.components[1].contract.minNodes);
  expect(info.components[2].example).toBeUndefined();
  const preview = await handleToolCall('plan_project', { prompt: 'Next.js inventory', access: 'private' }, events);
  expect(preview.markdown).toContain('base-ui-field');
  await expect(handleToolCall('generate_project', { projectPath: '/new/studio', blueprint: preview.spec, access: 'local' }, events))
    .rejects.toThrow('disagree');
});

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

test('MCP gives nested components their own target and data constraints', async () => {
  const events = new EventEmitter();
  const search = await handleToolCall('search_components', { query: 'stat', slot: 'node', builder_only: true }, events);
  expect(search.top_matches[0]).toMatchObject({ blueprintId: 'daisyui-stat',
    contract: { target: 'node.component', kind: 'count', requires: { database: true } } });
  const details = await handleToolCall('get_component_context', { registry: 'base-ui', components: ['accordion', 'popover'] }, events);
  expect(details.components[0].example.children[0].kind).toBe('link');
  expect(details.components[1].example).toMatchObject({ component: 'base-ui-popover', kind: 'disclosure' });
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

test('MCP resolves upstream names to their build-ready blueprint IDs', async () => {
  const events = new EventEmitter();
  const search = await handleToolCall('search_components',
    { query: 'tabs', registry: 'base-ui', slot: 'composition', builder_only: true }, events);
  expect(search.top_matches).toEqual([expect.objectContaining({
    name: 'base-ui-tabs', blueprintId: 'base-ui-tabs', registry: 'base-ui', upstreamName: 'tabs',
    dependency: '@base-ui/react', installation: 'project-builder'
  })]);
  const context = await handleToolCall('get_component_context',
    { registry: 'shadcn', components: ['accordion', 'shadcn-accordion'] }, events);
  expect(context.unknown).toEqual([]);
  expect(context.components).toHaveLength(2);
  expect(context.components.every(item => item.name === 'shadcn-accordion' && item.installation === 'project-builder')).toBe(true);
  const discovery = await handleToolCall('discover_components', { registry: 'base-ui' }, events);
  expect(discovery.components).toEqual(expect.arrayContaining([
    expect.objectContaining({ name: 'base-ui-tabs', installation: 'project-builder' }),
    expect.objectContaining({ name: 'combobox', installation: 'review-upstream' })
  ]));
});

test('all snapshot counts, categories and upstream aliases match the catalog', async () => {
  const { AVAILABLE_REGISTRIES, listRegistryComponents } = require('../src/registry/registryIndex');
  const { listComponents } = require('../src/registry/catalog');
  for (const registry of AVAILABLE_REGISTRIES) {
    const snapshot = await listRegistryComponents(registry.id);
    expect(snapshot).toHaveLength(registry.totalComponents);
    expect(new Set(snapshot.map(item => item.category))).toEqual(new Set(registry.categories));
    const catalog = await listComponents(registry.id);
    expect(catalog.totalComponents).toBe(snapshot.length);
    expect(new Set(catalog.components.map(item => item.upstreamName || item.name))).toEqual(new Set(snapshot.map(item => item.name)));
  }
});

test('MCP wire protocol returns structured results, progress and prompt messages', async () => {
  const server = new MCPServer({});
  const client = new Client({ name: 'fixture', version: '1.0.0' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  try {
    expect(await server.initialize()).toBe(true);
    await server.server.connect(serverTransport);
    await client.connect(clientTransport);
    const discovery = await client.listTools();
    expect(discovery.tools.map(tool => tool.name)).toContain('get_component_context');
    expect(discovery.tools.map(tool => tool.name)).toContain('review_workspace');
    const resources = await client.listResources();
    for (const id of require('../src/registry/catalog').registryIds) {
      const uri = `codesentinel://registry/${id}`;
      expect(resources.resources.map(item => item.uri)).toContain(uri);
      const result = await client.readResource({ uri });
      expect(JSON.parse(result.contents[0].text).registry).toBe(id);
    }
    const progress = jest.fn();
    const planned = await client.callTool({ name: 'plan_project', arguments: { prompt: 'Plan a MERN inventory' } },
      undefined, { onprogress: progress });
    expect(planned.isError).toBe(false);
    expect(planned.structuredContent).toMatchObject({ status: 'planned', source: 'template', planning: { requests: 0 } });
    expect(JSON.parse(planned.content[0].text)).toEqual(planned.structuredContent);
    expect(progress.mock.calls.map(([item]) => item.progress)).toEqual([10, 100]);
    const component = await client.callTool({ name: 'get_component_context', arguments: {
      registry: 'codesentinel', components: ['canvas-grid', 'no-match']
    } });
    expect(component.structuredContent).toMatchObject({ components: [{ name: 'canvas-grid', installation: 'project-builder' }], unknown: ['no-match'] });
    const prompts = await client.listPrompts();
    expect(prompts.prompts.map(prompt => prompt.name)).toEqual(['create_dashboard', 'create_landing_page', 'create_blog']);
    const prompt = await client.getPrompt({ name: 'create_landing_page', arguments: { productName: 'Community Garden' } });
    expect(prompt.messages[0]).toMatchObject({ role: 'user', content: { type: 'text', text: expect.stringContaining('Community Garden') } });
  } finally {
    await client.close();
    await server.server?.close();
  }
});

test('MCP validates tool inputs before handlers run and rejects pre-cancelled calls', async () => {
  const events = new EventEmitter();
  runBuilder.mockClear();
  await expect(handleToolCall('generate_project', { projectPath: '/new', prompt: 'Build inventory', planner: 'extra' }, events))
    .rejects.toThrow('Invalid arguments');
  expect(runBuilder).not.toHaveBeenCalled();
  await expect(handleToolCall('get_component_context', { registry: '../private', components: ['button'] }, events))
    .rejects.toThrow('Invalid arguments');
  await expect(handleToolCall('plan_project', { prompt: 'Vite site' }, events, { signal: AbortSignal.abort() }))
    .rejects.toThrow();
});
