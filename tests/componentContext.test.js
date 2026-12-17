const { planProject } = require('../src/builder/projectSpec');
const { responseSchema } = require('../src/builder/blueprintContext');
const { componentContext } = require('../src/builder/componentContext');
const { selectedLibraries } = require('../src/registry/designBlocks');

test('route hints explain matches, and provider enums match eligible components', async () => {
  const prompt = 'MERN clients and projects with private accounts, Base UI Tabs and shadcn Accordion on /help and /schedule';
  const propose = jest.fn(async input => JSON.stringify(JSON.parse(input).example));
  const planned = await planProject({ prompt, propose });
  expect(planned.planning).toEqual({ outcome: 'accepted', requests: 1 });
  const [input, { jsonSchema }] = propose.mock.calls[0];
  const { designCatalog, routeMatches, automatic, sections } = JSON.parse(input);
  expect(routeMatches['/help'][0]).toEqual({ id: 'shadcn-accordion', matched: expect.arrayContaining(['help']) });
  expect(routeMatches['/schedule'][0].id).toBe('timeline');
  expect(automatic).toEqual([{ id: 'base-ui-field', routes: ['/login', '/register'] }]);
  const schema = jsonSchema.properties.pages.items.properties.sections.items.properties;
  expect(schema.component.enum).toEqual(Object.entries(designCatalog).filter(([key]) => key !== 'hero')
    .flatMap(([, values]) => values.map(value => value.id)));
  expect(schema.component.enum).not.toContain('base-ui-field');
  expect(schema.component.enum).not.toContain('dashboard-01');
  expect(designCatalog.composition[0]).toMatchObject({ id: 'base-ui-tabs', package: '@base-ui/react', minNodes: 2 });
  expect(sections.find(section => section.type === 'composition').nodes).toHaveLength(2);
  expect(sections.find(section => section.type === 'metrics').collections).toEqual(['clients']);
  expect(designCatalog.hero.length).toBeLessThan(responseSchema.properties.pages.items.properties.hero.enum.length);
});

test('no database or automatic features leak into a static site and the global schema stays intact', async () => {
  const propose = jest.fn(async input => JSON.stringify(JSON.parse(input).example));
  await planProject({ prompt: 'React portfolio with dashboard and navigation', propose });
  const [input, { jsonSchema }] = propose.mock.calls[0];
  const data = JSON.parse(input);
  expect(data.designCatalog.metrics).toBeUndefined();
  expect(data.automatic).toEqual([]);
  expect(data.designReferences.length).toBeGreaterThan(0);
  expect(jsonSchema.properties.pages.items.properties.sections.items.properties.type.enum).not.toContain('metrics');
  expect(responseSchema.properties.pages.items.properties.sections.items.properties.type.enum).toContain('metrics');
});

test('shortlist retains approved choices and explicit requests, and reports missing prerequisites', async () => {
  const { spec } = await planProject({ prompt: 'MERN inventory with daisyUI Cards and poster' });
  expect(selectedLibraries(spec).map(item => item.id)).toContain('daisyui-card');
  const { designCatalog } = componentContext(spec, 'editorial-lead and split-canvas');
  expect(designCatalog.hero.map(item => item.id)).toEqual(expect.arrayContaining(['poster', 'editorial-lead', 'split-canvas']));
  const single = await planProject({ prompt: 'MERN inventory with Base UI Tabs' });
  expect(single.notice).toContain('base-ui-tabs');
  expect(selectedLibraries(single.spec)).toEqual([]);
});
