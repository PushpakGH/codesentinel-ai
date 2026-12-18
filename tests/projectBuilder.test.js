const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { buildProject } = require('../src/builder/buildProject');
const { planProject, selectStack, restoreSpec } = require('../src/builder/projectSpec');
const { describeApi } = require('../src/builder/blueprintArtifacts');
const { renderDesignPreview } = require('../src/builder/designPreview');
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
  expect(result.spec).toMatchObject({ title: 'Community workshop', stack: 'mern', entities: [{ slug: 'attendees' }] });
  expect(result.spec.files).toBeUndefined();
});

test('ranks project-specific components and writes the approved AI composition and styling', async () => {
  const projectPath = path.join(root, 'museum');
  const propose = jest.fn(async input => {
    const { example, designCatalog } = JSON.parse(input);
    expect(designCatalog.hero[0].id).toBe('split-canvas');
    expect(designCatalog.metrics).toBeUndefined();
    example.design = { ...example.design, palette: 'cobalt', accent: '#17398a', typography: 'technical' };
    example.pages[0].hero = 'split-canvas';
    example.pages[0].sections.push({ type: 'composition', heading: 'Plan a visit', columns: 3, nodes: [
      { kind: 'group', title: 'Before you arrive', treatment: 'accent', children: [
        { kind: 'disclosure', title: 'Where should I start?', body: 'See what is on view.' },
        { kind: 'link', title: 'Visit details', route: '/about' }
      ] }
    ] });
    return JSON.stringify(example);
  });
  const approve = jest.fn(async ({ spec }) => {
    expect(spec.pages[0].hero).toBe('split-canvas');
    expect(spec.pages[0].sections[0]).toMatchObject({ component: 'canvas-grid', columns: 3 });
    return { spec: { ...spec, design: { ...spec.design, navigation: 'rail' } } };
  });
  const result = await buildProject({ projectPath, prompt: 'Build a creative studio portfolio with an About page and museum exhibitions',
    choice: 'vite-react', install: false }, { propose, approve, confirmScope: async scope =>
      scope.items.some(item => item.status === 'review' && item.phrase === 'museum exhibitions') });
  expect(result).toMatchObject({ status: 'prepared', planSource: 'edited' });
  expect(propose).toHaveBeenCalledTimes(1);
  const spec = JSON.parse(await fs.readFile(path.join(projectPath, 'src/project.json'), 'utf8'));
  expect(spec.design).toMatchObject({ accent: '#17398a', typography: 'technical', navigation: 'rail' });
  expect(spec.pages[0].sections[0].nodes[0].children[1]).toMatchObject({ kind: 'link', route: '/about' });
  expect(await fs.readFile(path.join(projectPath, 'src/site.css'), 'utf8')).toContain('--accent: #17398a');
});

test('rejects incompatible components, low-contrast colors and links outside the project', async () => {
  const build = edit => planProject({ prompt: 'React Vite portfolio', title: 'Fixture', propose: async input => {
    const { example } = JSON.parse(input);
    edit(example);
    return JSON.stringify(example);
  } });
  await expect(build(spec => { spec.design.accent = '#fff9f0'; })).resolves.toMatchObject({ source: 'template' });
  await expect(build(spec => { spec.pages[0].hero = 'metric-strip'; })).resolves.toMatchObject({ source: 'template' });
  await expect(build(spec => { spec.pages[0].sections.push({ type: 'composition', heading: 'Visit', nodes: [
    { kind: 'link', title: 'External', route: 'https://example.test' }
  ] }); })).resolves.toMatchObject({ source: 'template' });
});

test('renders a script-free design preview using escaped content and selected components', async () => {
  const { spec } = await planProject({ prompt: 'Build a React Vite creative studio', title: 'Example' });
  spec.pages[0].heading = '<iframe src="https://example.test">';
  const preview = renderDesignPreview(spec, '/', '', 'fixture-nonce');
  expect(preview).toContain("default-src 'none'; style-src 'nonce-fixture-nonce'");
  expect(preview).toContain('data-component="split-canvas"');
  expect(preview).toContain('&lt;iframe src=&quot;https://example.test&quot;&gt;');
  expect(preview).not.toContain('<iframe');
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

test('opt-in blueprint repair retries one validated deficiency using bounded feedback', async () => {
  const propose = jest.fn(async input => {
    const { example, correction } = JSON.parse(input);
    if (!correction) return '{"pages":';
    expect(correction).toBe('Return parseable JSON that matches the blueprint example.');
    example.pages[0].sections.push({ type: 'composition', heading: 'Visit', nodes: [
      { kind: 'copy', title: 'Start here', body: 'Read the details before walking the route.' }
    ] });
    return JSON.stringify(example);
  });
  const result = await planProject({ prompt: 'Build a React Vite visitor site with a custom composition', title: 'Fixture',
    planner: 'ai-repair', propose });
  expect(propose).toHaveBeenCalledTimes(2);
  expect(result).toMatchObject({ source: 'ai', planning: { requests: 2, outcome: 'repaired' } });
});

test('repair avoids retrying a provider failure and preserves a valid first plan if repair fails', async () => {
  const propose = jest.fn().mockRejectedValue(new Error('Provider unavailable'));
  const request = { prompt: 'Build a React Vite site with a composition section', title: 'Fixture', planner: 'ai-repair' };
  const offline = await planProject({ ...request, propose });
  expect(offline.planning).toEqual({ requests: 1, outcome: 'fallback' });
  expect(propose).toHaveBeenCalledTimes(1);
  propose.mockClear().mockImplementationOnce(async input => JSON.stringify(JSON.parse(input).example));
  const partial = await planProject({ ...request, propose });
  expect(partial).toMatchObject({ source: 'ai', planning: { requests: 2, outcome: 'partial' } });
  expect(partial.notice).toContain('custom composition');
});

test('repairs a MERN composition with a live count that omits its optional display title', async () => {
  const propose = jest.fn(async input => {
    const { example, correction } = JSON.parse(input);
    if (correction) {
      example.pages[0].sections.push({
        type: 'composition', component: 'canvas-grid', heading: 'Studio workflow',
        nodes: [{ kind: 'group', children: [{ kind: 'count', collection: 'projects' }] }]
      });
    }
    return JSON.stringify(example);
  });
  const result = await planProject({ prompt: 'Build a MERN studio with clients, projects, and a custom composition.',
    title: 'Fixture', planner: 'ai-repair', propose });
  expect(result.planning).toEqual({ requests: 2, outcome: 'repaired' });
  expect(result.spec.pages[0].sections.at(-1).nodes[0].children[0]).toMatchObject({
    kind: 'count', collection: 'projects', title: 'Project count'
  });
});

test('rejects an unavailable capability and includes the reason', async () => {
  const plan = await planProject({ prompt: 'MERN inventory with payments', title: 'fixture' });
  expect(plan.scope.status).toBe('blocked');
  expect(plan.scope.items.at(-1).reason).toMatch(/separate integration/);
});

test('checks route and explicit registry requirements before accepting a model plan', async () => {
  const propose = jest.fn(async input => {
    const { example, requestedRoutes, correction } = JSON.parse(input);
    expect(requestedRoutes).toEqual(['/visit']);
    if (correction) {
      expect(correction).toContain('/visit');
      expect(correction).toContain('shadcn-accordion');
    } else {
      example.pages.pop();
      example.pages[0].sections = [];
    }
    return JSON.stringify(example);
  });
  const plan = await planProject({ prompt: 'React Vite visitor site with /visit and FAQ using shadcn-accordion',
    title: 'Visitor guide', planner: 'ai-repair', propose });
  expect(plan.planning).toEqual({ outcome: 'repaired', requests: 2 });
  expect(plan.spec.pages[1].sections[0].component).toBe('shadcn-accordion');
});

test('the approved library choice controls emitted modules, package pins and evidence', async () => {
  const projectPath = path.join(root, 'workspace');
  const result = await buildProject({ projectPath, prompt: 'MERN clients and projects with tabs and a FAQ', install: false }, {
    confirmScope: async scope => scope.items.some(item => item.status === 'review' && item.phrase === 'tabs'),
    approve: async ({ spec }) => {
      const draft = structuredClone(spec);
      const tabs = draft.pages[0].sections.find(section => section.type === 'composition');
      expect(tabs.component).toBe('base-ui-tabs');
      tabs.component = 'canvas-stack';
      draft.entities.reverse();
      return { spec: draft };
    }
  });
  expect(result.status).toBe('prepared');
  const read = file => fs.readFile(path.join(projectPath, file), 'utf8');
  const { dependencies } = JSON.parse(await read('apps/web/package.json'));
  expect(dependencies['@base-ui/react']).toBeUndefined();
  expect(dependencies['@radix-ui/react-accordion']).toBe('1.3.4');
  expect(JSON.parse(await read('package-lock.json')).packages['apps/web'].dependencies).toEqual(dependencies);
  expect(result.generatedFiles).not.toContain('apps/web/src/BaseTabs.tsx');
  expect(await read('apps/web/src/RegistrySections.ts')).toContain('ShadcnAccordion');
  const evidence = result.report.checks.find(check => check.check === 'scaffold').evidence;
  const analysis = result.report.checks.find(check => check.check === 'generated sources');
  expect(analysis.status).toBe('passed');
  expect(analysis.evidence.modules).toBeGreaterThan(5);
  expect(analysis.evidence.imports).toBeGreaterThan(0);
  expect(evidence.components).toContainEqual(expect.objectContaining({ id: 'shadcn-accordion', version: '1.3.4',
    dependency: '@radix-ui/react-accordion', file: 'apps/web/src/ShadcnAccordion.tsx' }));
  const blueprint = await read('docs/blueprint.md');
  expect(blueprint).toContain('1. Create a record at `/clients`');
  expect(blueprint).toContain('2. Create a record at `/projects` using records from /clients');
});

test.each([true, false])('a broken scaffold blocks handoff before installing dependencies (install %s)', async install => {
  const projectPath = path.join(root, 'broken');
  const verify = jest.fn();
  const copyFile = fs.copyFile;
  const copy = jest.spyOn(fs, 'copyFile').mockImplementation(async (source, destination) => {
    await copyFile(source, destination);
    if (destination.endsWith('.tsx')) await fs.appendFile(destination, "\nimport './absent-component';\n");
  });
  try {
    const result = await buildProject({ projectPath, prompt: 'React Vite portfolio', install },
      { approve: async () => true, verify });
    expect(result.status).toBe('failed');
    expect(result.error).toContain('absent-component');
    expect(result.report.checks.at(-1)).toMatchObject({ check: 'generated sources', status: 'failed' });
    expect(verify).not.toHaveBeenCalled();
    expect(await fs.readdir(root)).toEqual([]);
  } finally { copy.mockRestore(); }
});

test('only the approval can select isolated persistence and a failed check blocks handoff', async () => {
  const projectPath = path.join(root, 'db');
  const persistence = jest.fn(async () => { throw new Error('Data changed after restart'); });
  const options = { verify: async () => {}, startup: async () => {}, persistence };
  const result = await buildProject({ projectPath, prompt: 'MERN inventory' }, {
    ...options, approve: async ({ spec }) => ({ spec, testMongo: true })
  });
  expect(result.status).toBe('failed');
  expect(result.report.checks.at(-1)).toMatchObject({ check: 'MongoDB persistence', status: 'failed' });
  expect(await fs.readdir(root)).toEqual([]);
  const skipped = await buildProject({ projectPath, prompt: 'MERN inventory', testMongo: true }, { ...options, approve: async () => true });
  expect(skipped.report.checks.at(-1)).toMatchObject({ check: 'MongoDB persistence', status: 'skipped' });
  expect(persistence).toHaveBeenCalledTimes(1);
});

test('builds a related client and project blueprint with a table, selection field, and live metric', async () => {
  const { spec } = await planProject({ prompt: 'MERN studio with clients and projects', title: 'Fixture' });
  expect(spec).toMatchObject({ version: 2, layout: 'workspace', entities: [{ slug: 'clients' }, { slug: 'projects', view: 'table', fields: [
    { key: 'name' }, { key: 'client', type: 'relation', collection: 'clients' }, { key: 'phase', type: 'select', options: ['Brief', 'Design', 'Delivered'] }
  ] }] });
  expect(spec.pages[0].sections[0]).toMatchObject({ type: 'metrics', collections: ['projects'] });
  const api = describeApi(spec);
  expect(api.paths['/api/projects'].post.requestBody.content['application/json'].schema.properties.phase.enum).toEqual(['Brief', 'Design', 'Delivered']);
  expect(api.paths['/api/clients/{id}'].delete.responses[204].description).toBe('Archived');
});

test('rejects circular required relationships and external page actions in model output', async () => {
  const prompt = 'MERN studio with clients and projects';
  const cycle = await planProject({ prompt, title: 'Fixture', propose: async input => {
    const { example } = JSON.parse(input);
    example.entities[0].fields.push({ key: 'parent', label: 'Project', type: 'relation', collection: 'projects' });
    return JSON.stringify(example);
  } });
  expect(cycle.source).toBe('template');
  const injection = await planProject({ prompt, title: 'Fixture', propose: async input => {
    const { example } = JSON.parse(input);
    example.pages[0].action = { label: 'Visit', route: 'https://example.com' };
    return JSON.stringify(example);
  } });
  expect(injection.source).toBe('template');
});

test('migrates an existing single-collection checkpoint', () => {
  const spec = restoreSpec({ version: 1, title: 'Tasks', description: 'Track pending tasks.', stack: 'mern', pages: [
    { route: '/', label: 'Overview', heading: 'Tasks', body: 'Review what to do next.' }
  ], entity: { slug: 'tasks', label: 'Task', fields: [{ key: 'name', label: 'Name', type: 'text' }] } });
  expect(spec).toMatchObject({ version: 2, entities: [{ slug: 'tasks', view: 'cards' }] });
});

test('accepts edits to the approved blueprint without a model call and revalidates the stack', async () => {
  const projectPath = path.join(root, 'editorial');
  const result = await buildProject({ projectPath, prompt: 'React site', install: false }, {
    approve: async ({ spec }) => ({ spec: { ...spec, title: 'Edited project', layout: 'editorial' } })
  });
  expect(result).toMatchObject({ status: 'prepared', planSource: 'edited', projectType: 'vite-react' });
  const document = await fs.readFile(path.join(projectPath, 'docs', 'blueprint.md'), 'utf8');
  expect(document).toContain('Edited project');
  expect(document).toContain('React + Vite');
  const conflicting = await buildProject({ projectPath: path.join(root, 'conflict'), prompt: 'React site', install: false }, {
    approve: async ({ spec }) => ({ spec: { ...spec, stack: 'mern' } })
  });
  expect(conflicting).toMatchObject({ status: 'failed', error: 'Select a different stack at the start of a new build.' });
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
  const evidence = JSON.parse(await fs.readFile(path.join(projectPath, 'docs/build-report.json'), 'utf8'));
  expect(evidence).toEqual(result.report);
  expect(evidence.plan).toMatchObject({ source: 'template', blueprintSha256: expect.stringMatching(/^[a-f0-9]{64}$/) });
  expect(evidence.checks.find(step => step.check === 'build')).toMatchObject({ status: 'skipped' });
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
  expect(checkpoint.report.checks.at(-1)).toMatchObject({ check: 'project verification', status: 'failed' });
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
