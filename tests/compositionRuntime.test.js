const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { planProject, restoreSpec } = require('../src/builder/projectSpec');
const { selectedLibraries, compositionNodes } = require('../src/registry/designBlocks');
const { componentContext, componentSchema } = require('../src/builder/componentContext');
const { responseSchema } = require('../src/builder/blueprintContext');
const { repairLayout, verifyRuntime } = require('../src/builder/checkVisual');
const { createBuildReport } = require('../src/builder/buildReport');
const { writeTemplate } = require('../src/builder/templateFiles');

const prompt = 'Private MERN studio for clients and projects with live counts, an expandable checklist, a callout and contextual help';
const plan = () => planProject({ prompt, access: 'private' });
const composition = spec => spec.pages[0].sections.find(item => item.type === 'composition');
let root;
beforeEach(async () => { root = await fs.mkdtemp(path.join(os.tmpdir(), 'cs-nodes-')); });
afterEach(async () => { await fs.rm(root, { recursive: true, force: true }); });

test('local intent can compose live data and nested interaction adapters without component names', async () => {
  const { spec } = await plan();
  const nodes = composition(spec).nodes;
  expect(nodes[0]).toMatchObject({ kind: 'count', component: 'daisyui-stat', collection: 'clients' });
  expect(nodes.at(-1).component).toBe('base-ui-accordion');
  expect(nodes.at(-1).children.slice(0, 2).map(node => node.component)).toEqual(['daisyui-alert', 'base-ui-popover']);
  expect(restoreSpec(spec)).toEqual(spec);
  delete nodes.at(-1).children[1].component;
  const output = await writeTemplate(root, spec, root);
  expect(output.files).not.toContain('apps/web/src/BaseHelp.tsx');
  expect(output.files).toContain('apps/web/src/DaisyStat.tsx');
  expect(output.evidence.components.map(component => component.id)).toEqual(selectedLibraries(spec).map(item => item.id));
  expect(await fs.readFile(path.join(root, 'apps/web/src/RegistrySections.ts'), 'utf8')).not.toContain('BaseHelp');
});

test.each(['daisyui-stat', 'base-ui-tabs', 'base-ui-field', 'constructor', '../code', {}])('rejects incompatible or unknown nested renderer %p', async component => {
  const { spec } = await plan();
  composition(spec).nodes.at(-1).children[0].component = component;
  expect(() => restoreSpec(spec)).toThrow('compatible component');
});

test('static schemas exclude MongoDB nodes and retain separate section and node vocabularies', async () => {
  const { spec } = await planProject({ prompt: 'React portfolio with contextual help' });
  const { designCatalog, nodeCatalog } = componentContext(spec, 'help');
  const schema = componentSchema(responseSchema, designCatalog, nodeCatalog);
  const section = schema.properties.pages.items.properties.sections.items.properties;
  expect(section.component.enum).not.toContain('base-ui-popover');
  expect(section.nodes.items.properties.component.enum).toContain('base-ui-popover');
  expect(section.nodes.items.properties.component.enum).not.toContain('daisyui-stat');
  expect(section.nodes.items.properties.children.items.properties.kind.enum).not.toContain('count');
  const node = composition(spec).nodes[0];
  Object.assign(node, { kind: 'count', component: 'daisyui-stat', collection: 'clients' });
  expect(() => restoreSpec(spec)).toThrow('approved routes');
});

test('five collections plus tabs and nested registry items stay inside the approved composition budget', async () => {
  const entities = ['clients', 'projects', 'proofs', 'milestones', 'venues'].map(slug =>
    ({ slug, label: slug, view: 'table', fields: [{ key: 'name', type: 'text', label: 'Name' }] }));
  const { spec } = await planProject({ prompt: prompt + ' with tabs', repository: { entities } });
  expect(compositionNodes(composition(spec).nodes).length).toBeLessThanOrEqual(18);
  expect(composition(spec).component).toBe('base-ui-tabs');
});

test('unapproved or stale CSS repair is refused and cannot hide overflowing content', async () => {
  const file = path.join(root, 'src/site.css');
  await fs.mkdir(path.dirname(file));
  const original = '.node-trigger { min-width: 800px; }';
  await fs.writeFile(file, original);
  const hash = createHash('sha256').update(original).digest('hex');
  const spec = { stack: 'nextjs' };
  const error = Object.assign(new Error('unsupported'), { layout: { hash, issues: [{ target: 'body' }] } });
  await expect(repairLayout(root, spec, error)).rejects.toThrow('unsupported');
  error.layout.issues[0].target = 'node-trigger';
  error.layout.hash = 'stale';
  await expect(repairLayout(root, spec, error)).rejects.toThrow('changed');
  expect(await fs.readFile(file, 'utf8')).toBe(original);
  error.layout.hash = hash;
  const { evidence } = await repairLayout(root, spec, error);
  expect(evidence.before).toBe(hash);
  const changed = await fs.readFile(file, 'utf8');
  expect(changed).toContain('max-width: 100%');
  expect(changed).not.toMatch(/overflow:\s*hidden|display:\s*none/);
  error.layout.hash = evidence.after;
  await expect(repairLayout(root, spec, error)).rejects.toThrow('unsupported');
});

test('repairs a stylesheet when the project root has a directory link', async () => {
  const file = path.join(root, 'src/site.css');
  await fs.mkdir(path.dirname(file));
  const original = '.node-trigger { min-width: 800px; }';
  await fs.writeFile(file, original);
  const alias = path.join(root, 'alias');
  await fs.symlink(root, alias, process.platform === 'win32' ? 'junction' : 'dir');
  const error = Object.assign(new Error('overflow'), { layout: {
    hash: createHash('sha256').update(original).digest('hex'), issues: [{ target: 'node-trigger' }]
  } });
  await repairLayout(alias, { stack: 'nextjs' }, error);
  expect(await fs.readFile(file, 'utf8')).toContain('max-width: 100%');
});

test('unselected browser checks are reported and selected ones cannot pass without evidence', async () => {
  const report = createBuildReport();
  const startup = jest.fn();
  const options = { spec: { entities: [] }, verified: true, report, startup };
  await verifyRuntime(options);
  expect(startup).not.toHaveBeenCalled();
  expect(report.snapshot('verified').checks[0]).toMatchObject({ check: 'visual verification', status: 'skipped' });
  await expect(verifyRuntime({ ...options, visual: true })).rejects.toThrow('No browser evidence');
});
