const { planProject, restoreSpec, wantsAccounts } = require('../src/builder/projectSpec');
const { describeApi, describeBlueprint } = require('../src/builder/blueprintArtifacts');
const { selectedLibraries } = require('../src/registry/designBlocks');

test.each([['React inventory with user accounts', 'mern'], ['Next.js inventory with login', 'nextjs']])(
  '%s enables isolated records even if a model drops the setting', async (prompt, stack) => {
    const { spec, source } = await planProject({ prompt, propose: async input =>
      JSON.stringify({ ...JSON.parse(input).example, access: 'local' }) });
    expect(source).toBe('ai');
    expect(spec).toMatchObject({ stack, access: 'private', entities: [{ slug: 'items' }] });
    expect(restoreSpec(spec)).toEqual(spec);
    expect(describeBlueprint(spec)).toContain('base-ui-field');
    const api = describeApi(spec, 'workspace');
    expect(api.components.securitySchemes.sessionCookie.name).toBe('workspace_session');
    expect(api.paths['/api/auth/register'].post.security).toBeUndefined();
    for (const path of ['/api/items', '/api/items/{id}']) {
      for (const [method, op] of Object.entries(api.paths[path])) {
        if (method === 'parameters') continue;
        expect(op.security).toEqual([{ sessionCookie: [] }]);
        expect(op.responses[401]).toBeDefined();
        if (method !== 'get') expect(op.parameters[0].name).toBe('X-Workspace');
      }
    }
  });

test('old local blueprints remain local and explicit access wins over inference', async () => {
  const { spec } = await planProject({ prompt: 'MERN inventory with authentication', access: 'local' });
  delete spec.access;
  const local = restoreSpec(spec);
  expect(local.access).toBe('local');
  expect(selectedLibraries(local)).toEqual([]);
  expect(describeApi(local).paths['/api/auth/register']).toBeUndefined();
  expect(wantsAccounts('Event registration without login')).toBe(false);
  expect(wantsAccounts('Event registration')).toBe(false);
  await expect(planProject({ prompt: 'React inventory', choice: 'vite-react', access: 'private' })).rejects.toThrow('MERN or Next.js');
});

test('private account routes and server ownership are reserved', async () => {
  const { spec } = await planProject({ prompt: 'Next.js inventory', access: 'private' });
  for (const route of ['/login', '/register']) {
    expect(() => restoreSpec({ ...spec, pages: [...spec.pages, { ...spec.pages[0], route }] })).toThrow('reserve');
  }
  const item = spec.entities[0];
  expect(() => restoreSpec({ ...spec, entities: [{ ...item, slug: 'auth' }] })).toThrow('reserve');
  item.fields[0].key = 'ownerId';
  expect(() => restoreSpec(spec)).toThrow('ownerId');
});
