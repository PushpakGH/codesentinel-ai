const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { randomUUID } = require('node:crypto');
const path = require('node:path');
const { repositoryContext } = require('../src/builder/repositoryContext');
const { buildProject } = require('../src/builder/buildProject');
const { verifyProject } = require('../src/builder/runNpm');
const inject = !process.argv.includes('--clean-layout');

async function studio(root) {
  const reference = path.join(root, 'contracts');
  await fs.mkdir(reference);
  await fs.writeFile(path.join(reference, 'production.ts'), [
    'export interface Client { name: string }',
    "export interface Project { name: string; clientId: string; phase: 'Brief' | 'Design' | 'Delivered'; estimate: number }",
    'export interface Milestone { name: string; projectId: string; deadline: Date; approved: boolean }',
    'export interface Proof { name: string; milestoneId: string; revision: number; published: boolean }'
  ].join('\n'));
  const prompt = 'Private MERN studio for clients, projects, milestones and proofs. Build /handoff with daisyui-stat, base-ui-accordion, daisyui-alert and base-ui-popover. Include daisyUI Steps.';
  const { context } = await repositoryContext(reference, prompt);
  assert.deepEqual(context.entities.map(entity => entity.slug), ['clients', 'projects', 'milestones', 'proofs']);
  return buildProject({ projectPath: path.join(root, 'folio'), prompt, repository: context, access: 'private' }, {
    onProgress: message => console.log('Folio: ' + message),
    approve: async ({ spec }) => {
      const draft = structuredClone(spec);
      const [home, handoff] = draft.pages;
      const nested = home.sections.find(section => section.type === 'composition');
      const guide = nested.nodes.find(node => node.kind === 'group');
      assert.equal(guide.component, 'base-ui-accordion');
      assert.deepEqual(guide.children.slice(0, 2).map(node => node.component), ['daisyui-alert', 'base-ui-popover']);
      draft.title = 'Folio Studio';
      draft.design = { ...draft.design, palette: 'cobalt', radius: 'soft', typography: 'modern' };
      Object.assign(home, { heading: 'Production desk', eyebrow: 'Folio   /   Exhibitions',
        body: 'Follow each commission from its first brief to the final signed proof.',
        action: { label: 'Open project register', route: '/projects' } });
      home.sections = [
        { ...nested, columns: 4, heading: 'Your register', nodes: nested.nodes.filter(node => node.kind === 'count') },
        home.sections.find(section => section.type === 'steps'),
        { type: 'composition', component: 'base-ui-tabs', heading: 'Production guides', nodes: [
          { kind: 'group', title: 'Brief', children: [{ kind: 'copy', component: 'daisyui-alert', title: 'Before the first review',
            body: 'Link each exhibition to a client and record its estimate.' }, { kind: 'link', route: '/clients', title: 'Client list' }] },
          { kind: 'group', title: 'Delivery', children: [{ kind: 'link', route: '/handoff', title: 'Review handoff' }] }
        ] }
      ];
      guide.title = 'Review the handoff checklist';
      guide.children[0].title = 'Before publication';
      guide.children[0].body = 'Check the milestone approval and revision number before marking a proof as published.';
      Object.assign(handoff, { heading: 'Edition handoff', body: 'Review deadlines, proof revisions and publication status.',
        action: { route: '/proofs', label: 'Check proofs' },
        sections: [{ type: 'composition', component: 'canvas-stack', heading: 'Final checks', nodes: [guide] },
          { type: 'faq', component: 'shadcn-accordion', heading: 'Common questions', items: [
            { title: 'How do I find an earlier revision?', body: 'Open the proof register and sort by revision.' }
          ] }] });
      return { spec: draft, visual: true };
    },
    verify: !inject ? verifyProject : async (directory, ...args) => {
      // Fault injection belongs to this fixture only. The real browser and repair pipeline must catch it.
      const file = path.join(directory, 'apps/web/src/site.css');
      await fs.appendFile(file, '\n@media (max-width: 500px) { .node-trigger { min-width: 40rem; } .alert.node-notice { grid-auto-flow: column; } }\n');
      return verifyProject(directory, ...args);
    }
  });
}

module.exports = async ({ root, browser, uri, startApp, stop, freePort }) => {
  const app = await studio(root);
  assert.equal(app.status, 'verified', app.error + ' ' + JSON.stringify(app.report.checks.find(check => check.status === 'failed')?.evidence));
  assert.equal(app.report.plan.planning.requests, 0);
  const checks = name => app.report.checks.filter(check => check.check === name);
  const visual = checks('visual verification');
  assert.deepEqual(visual.map(item => item.status), inject ? ['failed', 'passed'] : ['passed']);
  assert.equal(visual.at(-1).evidence.captures.length, 24);
  if (inject) {
    assert.ok(visual[0].evidence.issues.some(issue => issue.target === 'node-trigger' && issue.route === '/handoff' && issue.width === 390));
    assert.ok(visual[0].evidence.issues.some(issue => issue.target === 'node-notice' && issue.kind === 'collapsed text'));
    assert.deepEqual(checks('visual repair').map(item => item.evidence.targets), [['node-notice', 'node-trigger']]);
    assert.equal(checks('visual repair')[0].evidence.after, visual[1].evidence.stylesheet);
  }
  assert.deepEqual(checks('build').map(item => item.status), inject ? ['passed', 'passed'] : ['passed']);
  assert.deepEqual(checks('MongoDB persistence').map(item => item.evidence.ownershipChecked), inject ? [true, true] : [true]);
  const adapters = checks('scaffold')[0].evidence.components;
  assert.deepEqual(adapters.find(item => item.id === 'daisyui-alert').routes, ['/', '/handoff']);
  assert.equal(adapters.length, 8);
  console.log('Folio: 24 route/width captures and isolated persistence passed' + (inject ? ' after one verified CSS repair' : ' on the first build'));
  const database = 'folio_' + randomUUID().replaceAll('-', '');
  const port = await freePort();
  const start = () => startApp(app, uri, database, port);
  let { child, url } = await start();
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.setDefaultTimeout(12000);
  const read = async slug => {
    const response = await page.request.get(url + '/api/' + slug);
    assert.equal(response.status(), 200);
    return response.json();
  };
  try {
    await page.goto(url + '/register');
    await page.getByLabel('Username').fill('curator');
    await page.getByLabel('Password', { exact: true }).fill(randomUUID());
    await page.getByRole('button', { name: 'Create account' }).click();
    await page.getByRole('heading', { name: 'Production desk' }).waitFor();
    for (const [slug, label, name, relation, parent] of [
      ['clients', 'Client', 'Museum of Print'],
      ['projects', 'Project', 'Night Editions', 'Client', 'Museum of Print'],
      ['milestones', 'Milestone', 'Press check', 'Project', 'Night Editions'],
      ['proofs', 'Proof', 'Exhibition catalogue', 'Milestone', 'Press check']
    ]) {
      await page.goto(url + '/' + slug);
      await page.getByLabel(label + ' name').fill(name);
      if (relation) await page.getByLabel(relation, { exact: true }).selectOption({ label: parent });
      if (slug === 'projects') {
        await page.getByLabel('Phase', { exact: true }).selectOption('Design');
        await page.getByLabel('Estimate').fill('6400');
      }
      if (slug === 'milestones') {
        await page.getByLabel('Deadline').fill('2027-05-12');
        await page.getByLabel('Approved').check();
      }
      if (slug === 'proofs') await page.getByLabel('Revision').fill('3');
      await page.getByRole('button', { name: 'Add ' + label.toLowerCase() }).click();
      await page.getByText(label + ' saved.').waitFor();
    }
    const [proof] = await read('proofs');
    assert.equal(proof.values.milestoneId, (await read('milestones'))[0].id);
    assert.equal(proof.values.revision, 3);
    await stop(child);
    ({ child } = await start());
    assert.deepEqual((await read('proofs'))[0], proof);
    await page.goto(url + '/');
    await page.waitForFunction(() => document.querySelectorAll('.node-stat .stat-value').length === 4 && [...document.querySelectorAll('.node-stat .stat-value')].every(item => item.textContent === '1'));
    assert.deepEqual(await page.locator('.node-stat .stat-value').allTextContents(), ['1', '1', '1', '1']);
    const evidence = process.env.BUILDER_TEST_EVIDENCE;
    for (const width of [390, 768, 1440]) {
      await page.setViewportSize({ width, height: 960 });
      if (evidence) await page.screenshot({ path: path.join(evidence, 'folio-' + width + '.png'), fullPage: true });
    }
    await page.getByRole('tab', { name: 'Brief' }).press('ArrowRight');
    await page.getByRole('link', { name: 'Review handoff' }).click();
    await page.getByRole('button', { name: /Review the handoff checklist/ }).press('Enter');
    await page.getByRole('note').waitFor();
    await page.getByRole('button', { name: /Who can see/ }).press('Enter');
    await page.getByRole('dialog').waitFor();
    await page.keyboard.press('Escape');
    await page.getByRole('dialog').waitFor({ state: 'hidden' });
    await page.getByRole('button', { name: /earlier revision/ }).press('Enter');
    await page.getByText('Open the proof register and sort by revision.').waitFor();
    assert.deepEqual(errors, []);
    if (evidence) {
      const folder = path.join(evidence, 'folio');
      await fs.mkdir(folder);
      for (const name of app.generatedFiles) {
        const out = path.join(folder, name);
        await fs.mkdir(path.dirname(out), { recursive: true });
        await fs.copyFile(path.join(app.projectPath, name), out, fs.constants.COPYFILE_EXCL);
      }
    }
    console.log('Folio: four linked records via Chrome, proof persisted after restart, live counts and keyboard interactions passed');
  } finally {
    await page.close();
    await stop(child);
  }
};
