const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { planProject, restoreSpec } = require('../src/builder/projectSpec');
const { buildProject } = require('../src/builder/buildProject');
const { scopeSummary } = require('../src/builder/requirements');
const prompts = fs.readFileSync(path.join(__dirname, '../docs/engineering/dynamic-builder-strategy.md'), 'utf8')
  .split(/\r?\n/).filter(line => line.startsWith('MERN '));

const cases = [
  ['planned', 'quantity'], ['review', 'draggable weekly schedule'], ['review', 'technicians'],
  ['planned', 'contextual help'], ['review', 'bulk actions'], ['blocked', 'approver roles'],
  ['review', 'dependencies'], ['review', 'combobox'], ['review', 'harvest logs'],
  ['blocked', 'team member roles'], ['review', 'kanban'], ['blocked', 'webhooks']
];

test.each(cases.map(([status, target], i) => [i + 1, status, target]))('original MERN prompt %i → %s', async (n, status, target) => {
  expect(prompts).toHaveLength(cases.length);
  const { scope, planning, notice, spec } = await planProject({ prompt: prompts[n - 1], title: 'Sample', planner: 'template' });
  expect(scope.status).toBe(status);
  expect(scope.items.find(item => item.phrase.includes(target)).status).toBe(status);
  expect(planning.requests).toBe(0);
  if (status !== 'planned') {
    expect(notice).toContain('requirement');
    expect(planning.outcome).toBe('partial');
  }
  if (n === 11) expect(spec.entities[0].view).toBe('table');
  expect(restoreSpec(spec)).toEqual(spec);
});

test.each(['role based approval', 'role-based approval', 'Google login', 'attach receipts', 'OAuth', 'Django', 'file uploads'])(
  'does not spend a request or silently downgrade %s', async text => {
    const propose = jest.fn();
    const plan = await planProject({ prompt: 'MERN expense claims with ' + text, propose });
    expect(plan.scope.status).toBe('blocked');
    expect(propose).not.toHaveBeenCalled();
  });

test('rejects hidden actions at root and nested inside a valid proposal even without provider enforcement', async () => {
  for (const edit of [s => { s.roles = ['manager']; s.workflows = []; s.audit = {}; },
    s => { s.pages[0].actions = ['publish']; }]) {
    const p = await planProject({ prompt: prompts[0], propose: async input => {
      const { example } = JSON.parse(input);
      edit(example);
      return JSON.stringify(example);
    } });
    expect(p.planning.outcome).toBe('partial');
    expect(p.scope.status).toBe('blocked');
    const spec = structuredClone(p.spec);
    edit(spec);
    expect(() => restoreSpec(spec)).toThrow('unsupported');
  }
});

test('rechecks edited plans, refuses access loss and never publishes without an explicit scope decision', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'scope-'));
  const projectPath = path.join(root, 'sample');
  try {
    const approve = jest.fn(async () => true);
    for (const request of [{ prompt: prompts[5] }, { prompt: 'MERN inventory with login', access: 'local' }]) {
      expect((await buildProject({ projectPath, ...request }, { approve })).status).toBe('needs-review');
    }
    expect(approve).not.toHaveBeenCalled();
    const request = { projectPath, prompt: prompts[0], install: false };
    const remove = async ({ spec }) => {
      spec.entities[0].fields.pop();
      return { spec };
    };
    expect((await buildProject(request, { approve: remove })).status).toBe('needs-review');
    expect(fs.readdirSync(root)).toEqual([]);
    const result = await buildProject(request, { approve: remove, confirmScope: async scope =>
      scope.items.some(item => item.status === 'review' && item.phrase === 'location') });
    expect(result.status).toBe('prepared');
    expect(result.report.plan.scope.status).toBe('deferred');
    expect(JSON.parse(fs.readFileSync(path.join(projectPath, 'docs/build-report.json'), 'utf8'))).toStrictEqual(result.report);
    expect(fs.readFileSync(path.join(projectPath, 'docs/blueprint.md'), 'utf8')).toContain('deferred');
    expect(JSON.stringify(result.report)).not.toContain(prompts[0]);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('unknown terms remain visible without persisting free text and credentials are blocked before inference', async () => {
  const plan = await planProject({ prompt: 'MERN inventory with unprecedentedoperation' });
  expect(plan.scope.status).toBe('review');
  expect(JSON.stringify(scopeSummary(plan.scope))).not.toContain('unprecedentedoperation');
  const propose = jest.fn();
  await expect(planProject({ prompt: 'Build a service using api_key=' + 'x'.repeat(32), propose })).rejects.toThrow('credentials');
  expect(propose).not.toHaveBeenCalled();
});
