const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const { spawn, execFile } = require('node:child_process');
const { once } = require('node:events');
const { setTimeout: delay } = require('node:timers/promises');
const { buildProject } = require('../src/builder/buildProject');
const { verifyProject } = require('../src/builder/runNpm');
const { repositoryContext } = require('../src/builder/repositoryContext');

const children = new Set();

async function freePort() {
  const server = net.createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  return port;
}

function launch(command, args, cwd, env = {}) {
  const child = spawn(command, args, { cwd, env: { ...process.env, ...env, NEXT_TELEMETRY_DISABLED: '1' }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  child.output = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', text => { child.output = (child.output + text).slice(-5000); });
  child.on('error', error => { child.output += error.message; child.startFailed = true; });
  children.add(child);
  child.once('close', () => children.delete(child));
  return child;
}

async function stop(child, tree = false) {
  if (!child || !children.has(child)) return;
  const closed = once(child, 'close').catch(() => {});
  if (tree && process.platform === 'win32') {
    execFile('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true }, error => { if (error) child.kill(); });
  } else child.kill();
  await closed;
}

async function waitFor(check, child) {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (child?.startFailed || (child && !children.has(child))) throw new Error(child.output);
    if (await check().catch(() => false)) return;
    await delay(250);
  }
  throw new Error(`Service did not become ready. ${child?.output || ''}`);
}

async function startApp(fixture, uri, database, port) {
  const cwd = fixture.projectPath;
  const args = {
    'vite-react': ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--strictPort', '--port', port],
    nextjs: ['node_modules/next/dist/bin/next', 'start', '--hostname', '127.0.0.1', '--port', port],
    mern: ['apps/api/server.ts']
  }[fixture.projectType];
  const child = launch(process.execPath, args.map(String), cwd, { PORT: String(port), MONGODB_URI: uri, MONGODB_DATABASE: database });
  const url = `http://127.0.0.1:${port}`;
  await waitFor(async () => (await fetch(fixture.projectType === 'vite-react' ? url : `${url}/api/health`)).ok, child);
  return { child, url };
}

async function assertRoute(page, url) {
  const response = await page.goto(`${url}/about`);
  assert.equal(response.status(), 200);
  await page.getByRole('heading', { name: 'About', exact: true }).waitFor();
}

async function exerciseInventory(browser, fixture, mongoUri, root) {
  const port = await freePort();
  const dbName = `smoke_${fixture.projectType}_${Date.now()}`;
  let { child, url } = await startApp(fixture, mongoUri, dbName, port);
  const page = await browser.newPage();
  const browserErrors = [];
  page.on('pageerror', error => browserErrors.push(error.message));
  try {
    await assertRoute(page, url);
    if (fixture.projectType === 'nextjs') {
      await page.goto(url);
      const question = page.getByRole('button', { name: 'What can I find here?' });
      await question.click();
      await page.locator('[data-slot="accordion-content"] p').waitFor();
      assert.equal(await question.getAttribute('aria-expanded'), 'true');
    }
    await page.goto(`${url}/items`);
    try { await page.getByText('Your saved records will appear here.').waitFor({ timeout: 10000 }); }
    catch (error) {
      const api = await fetch(`${url}/api/items`);
      const summary = (await page.locator('body').innerText()).slice(0, 550);
      throw new Error(`${fixture.projectType} records page: ${summary}\nAPI ${api.status}: ${(await api.text()).slice(0, 250)}\n${child.output}\n${browserErrors.join(', ')}`, { cause: error });
    }
    assert.equal((await fetch(`${url}/api/items`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{' })).status, 400);
    assert.equal((await fetch(`${url}/api/items/${'1'.repeat(24)}`)).status, 404);
    await page.getByLabel('Item name').fill('Test caliper');
    await page.getByLabel('Quantity').fill('7');
    await page.getByLabel('Location').fill('Shelf 3');
    await page.getByRole('button', { name: 'Add item' }).click();
    await page.getByText('Item saved.').waitFor();
    const response = await fetch(`${url}/api/items`);
    const [created] = await response.json();
    assert.equal(created.values.quantity, 7);
    await page.reload();
    await page.getByText('Test caliper').waitFor();
    await stop(child);
    ({ child, url } = await startApp(fixture, mongoUri, dbName, port));
    await page.reload();
    await page.getByText('Test caliper').waitFor();
    assert.equal((await (await fetch(`${url}/api/items`)).json())[0].id, created.id);
    await page.getByRole('button', { name: 'Edit' }).click();
    assert.equal(await page.getByLabel('Item name').evaluate(input => input === document.activeElement), true);
    await page.getByLabel('Quantity').fill('13');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await page.getByText('13', { exact: true }).waitFor();
    assert.equal((await (await fetch(`${url}/api/items/${created.id}`)).json()).values.quantity, 13);
    if (fixture.projectType === 'mern') {
      for (const [width, height] of [[390, 844], [768, 1024], [1440, 900]]) {
        await page.setViewportSize({ width, height });
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
        if (process.env.KEEP_BUILDER_FIXTURES) await page.screenshot({ path: path.join(root, `mern-${width}.png`) });
      }
    }
    await page.getByRole('button', { name: 'Delete' }).click();
    await page.getByText('Item deleted.').waitFor();
    assert.equal((await fetch(`${url}/api/items/${created.id}`)).status, 404);
    assert.deepEqual(browserErrors, []);
    console.log(`${fixture.projectType}: browser CRUD, direct navigation, validation and persistence after reload and restart passed`);
    if (fixture.projectType === 'mern') {
      await stop(child);
      ({ child, url } = await startApp(fixture, `mongodb://127.0.0.1:${await freePort()}`, dbName, port));
      const unavailable = await fetch(`${url}/api/items`);
      assert.equal(unavailable.status, 503);
      await page.reload();
      await page.getByRole('alert').getByText('MongoDB is unavailable.', { exact: false }).waitFor();
      console.log('mern: database outage returns HTTP 503 and a retryable browser error');
    }
  } finally {
    await stop(child);
    await page.close();
  }
}

async function inspectLayout(page, label, root) {
  const original = page.viewportSize();
  for (const [width, height] of [[390, 844], [768, 1024], [1440, 900]]) {
    await page.setViewportSize({ width, height });
    if (label !== 'studio') {
      await page.locator(width === 390 ? '.compact-order' : 'table').waitFor();
    }
    const violations = await page.evaluate(async () => {
      await document.fonts.ready;
      const issues = [];
      if (document.documentElement.scrollWidth > innerWidth) issues.push('page overflow');
      if (document.querySelectorAll('main h1').length !== 1) issues.push('main heading');
      for (const input of document.querySelectorAll('main input, main select, main textarea')) {
        if (!input.labels?.length && !input.getAttribute('aria-label') && !input.getAttribute('aria-labelledby')) issues.push('unlabelled input');
      }
      for (const element of document.querySelectorAll('main h1, main h2, nav a, form button, .results .actions button')) {
        const bounds = element.getBoundingClientRect();
        if (!bounds.width || !bounds.height || bounds.left < -1 || bounds.right > innerWidth + 1) issues.push(element.tagName + ' outside layout');
        const scroll = element.closest('.table-scroll');
        if (scroll && bounds.right > scroll.getBoundingClientRect().right + 1) issues.push('clipped row action');
      }
      return issues;
    });
    assert.deepEqual(violations, [], `${label} at ${width}px — ${violations.join(', ')}`);
    if (label === 'studio-projects' && width === 390) {
      const order = page.getByLabel('Sort records by');
      await order.selectOption('estimate');
      const names = () => page.locator('.record-list li dd:first-of-type').allTextContents();
      assert.equal((await names())[0], 'Winter Exhibition');
      await page.getByRole('button', { name: 'Ascending ↑' }).click();
      assert.equal((await names())[0], 'Spring Exhibition');
      await page.getByRole('button', { name: 'Edit', exact: true }).first().click();
      assert.equal(await page.getByLabel('Project name').inputValue(), 'Spring Exhibition');
      await page.getByRole('button', { name: 'Cancel edit' }).click();
      await order.selectOption('');
    }
    const output = process.env.BUILDER_TEST_EVIDENCE || (process.env.KEEP_BUILDER_FIXTURES && root);
    if (output) await page.screenshot({ path: path.join(output, `${label}-${width}.png`), fullPage: true });
  }
  await page.setViewportSize(original);
}

async function exerciseStudio(browser, fixture, mongoUri, root) {
  const port = await freePort();
  const database = `smoke_studio_${Date.now()}`;
  let { child, url } = await startApp(fixture, mongoUri, database, port);
  const page = await browser.newPage();
  const browserErrors = [];
  page.on('pageerror', error => browserErrors.push(error.message));
  try {
    await page.goto(url);
    await page.getByRole('heading', { name: 'Fieldwork Studio', exact: true }).waitFor();
    await page.getByRole('link', { name: /0 Project records/ }).waitFor();
    await page.getByRole('heading', { name: 'Studio launch desk', exact: true }).waitFor();
    await page.getByRole('link', { name: 'Open project register', exact: true }).waitFor();
    assert.equal(await page.locator('[data-component="canvas-grid"]').getAttribute('data-columns'), '3');
    await page.getByText('How do I track a project?', { exact: true }).click();
    await page.getByText('Record the work and choose a project phase.', { exact: true }).waitFor();
    assert.equal(await page.locator('.registry-steps .step').first().evaluate(el => getComputedStyle(el).display), 'grid');
    const briefs = page.getByRole('tab', { name: 'Briefs' });
    const delivery = page.getByRole('tab', { name: 'Delivery' });
    await briefs.press('ArrowRight');
    await page.getByRole('tabpanel', { name: 'Delivery' }).getByText('Check milestones').waitFor();
    assert.equal(await delivery.getAttribute('aria-selected'), 'true');
    assert.equal(await briefs.getAttribute('aria-selected'), 'false');
    await delivery.press('ArrowLeft');
    await page.getByRole('tabpanel', { name: 'Briefs' }).getByText('Read the brief').waitFor();
    await page.goto(`${url}/clients`);
    await page.getByLabel('Client name').fill('Fern Workshop');
    await page.getByRole('button', { name: 'Add client' }).click();
    await page.getByText('Client saved.').waitFor();
    const [client] = await (await fetch(`${url}/api/clients`)).json();
    await page.goto(`${url}/projects`);
    await page.getByLabel('Project name').fill('Winter Exhibition');
    await page.getByLabel('Client', { exact: true }).selectOption({ label: 'Fern Workshop' });
    await page.getByLabel('Phase', { exact: true }).selectOption('Design');
    await page.getByLabel('Estimate').fill('2');
    await page.getByRole('button', { name: 'Add project' }).click();
    await page.getByText('Project saved.').waitFor();
    assert.equal(await page.getByRole('table').count(), 1);
    const [project] = await (await fetch(`${url}/api/projects`)).json();
    assert.equal(project.values.clientId, client.id);
    assert.equal(project.values.phase, 'Design');
    await page.goto(`${url}/milestones`);
    await page.getByLabel('Milestone name').fill('Press proofs');
    await page.getByLabel('Project', { exact: true }).selectOption({ label: 'Winter Exhibition' });
    await page.getByLabel('Deadline').fill('2027-01-25');
    await page.getByLabel('Approved').check();
    await page.getByRole('button', { name: 'Add milestone' }).click();
    await page.getByText('Milestone saved.').waitFor();
    const [milestone] = await (await fetch(`${url}/api/milestones`)).json();
    assert.deepEqual(milestone.values, { name: 'Press proofs', projectId: project.id, deadline: '2027-01-25', approved: true });
    await page.goto(`${url}/projects`);
    const invalid = await fetch(`${url}/api/projects`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Invalid', clientId: '1'.repeat(24), phase: 'Design', estimate: 3 }) });
    assert.equal(invalid.status, 400);
    for (const [name, phase, estimate] of [['Spring Exhibition', 'Delivered', 10], ['Summer Exhibition', 'Brief', 5]]) {
      const added = await fetch(`${url}/api/projects`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, clientId: client.id, phase, estimate }) });
      assert.equal(added.status, 201);
    }
    await page.reload();
    await page.getByRole('cell', { name: 'Summer Exhibition' }).waitFor();
    await inspectLayout(page, 'studio-projects', root);
    const projectNames = () => page.locator('tbody tr td:first-child').allTextContents();
    const phaseHeader = page.getByRole('columnheader', { name: 'Phase' });
    const phaseSort = phaseHeader.getByRole('button');
    await phaseSort.press('Enter');
    assert.equal(await phaseHeader.getAttribute('aria-sort'), 'ascending');
    assert.deepEqual(await projectNames(), ['Summer Exhibition', 'Winter Exhibition', 'Spring Exhibition']);
    await phaseSort.press('Space');
    assert.equal(await phaseHeader.getAttribute('aria-sort'), 'descending');
    assert.deepEqual(await projectNames(), ['Spring Exhibition', 'Winter Exhibition', 'Summer Exhibition']);
    const estimateHeader = page.getByRole('columnheader', { name: 'Estimate' });
    await estimateHeader.getByRole('button').click();
    assert.equal(await phaseHeader.getAttribute('aria-sort'), null);
    assert.equal(await estimateHeader.getAttribute('aria-sort'), 'ascending');
    assert.deepEqual(await projectNames(), ['Winter Exhibition', 'Summer Exhibition', 'Spring Exhibition']);
    await page.getByRole('searchbox', { name: 'Filter records' }).fill('unmatched');
    await page.getByText('No records match your filter.').waitFor();
    await stop(child);
    ({ child, url } = await startApp(fixture, mongoUri, database, port));
    await page.reload();
    await page.getByText('Winter Exhibition', { exact: true }).waitFor();
    const saved = await (await fetch(`${url}/api/milestones/${milestone.id}`)).json();
    assert.deepEqual(saved.values, milestone.values);
    await page.goto(`${url}/milestones`);
    await page.getByRole('cell', { name: 'Press proofs' }).waitFor();
    await page.getByRole('cell', { name: 'Winter Exhibition' }).waitFor();
    await inspectLayout(page, 'studio-milestones', root);
    console.log('mern studio: repository-derived client → project → milestone persisted across API restart');
    await page.goto(`${url}/clients`);
    await page.getByRole('button', { name: 'Delete' }).click();
    await page.getByText('Client deleted.').waitFor();
    await page.goto(`${url}/projects`);
    const winterRow = page.getByRole('row').filter({ has: page.getByRole('cell', { name: 'Winter Exhibition', exact: true }) });
    await winterRow.getByRole('cell', { name: 'Unavailable record' }).waitFor();
    await winterRow.getByRole('button', { name: 'Edit' }).click();
    await page.getByLabel('Phase', { exact: true }).selectOption('Delivered');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await page.getByText('Project saved.').waitFor();
    assert.equal((await (await fetch(`${url}/api/projects/${project.id}`)).json()).values.phase, 'Delivered');
    await page.goto(url);
    await page.getByRole('link', { name: /3 Project records/ }).waitFor();
    await inspectLayout(page, 'studio', root);
    assert.deepEqual(browserErrors, []);
    console.log('mern studio blueprint: relationships, keyboard sorting, numeric order, filtering, archive, live counts, and persistence passed');
  } finally {
    await stop(child);
    await page.close();
  }
}

async function main() {
  const { chromium } = require(process.env.BUILDER_PLAYWRIGHT || 'playwright-core');
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'codesentinel-smoke-'));
  console.log(`Fixture root: ${root}`);
  let browser;
  try {
    let uri = process.env.BUILDER_TEST_MONGO;
    if (!uri) {
      const port = await freePort();
      const db = path.join(root, 'mongo');
      await fs.mkdir(db);
      const mongo = launch('mongod', ['--bind_ip', '127.0.0.1', '--port', String(port), '--dbpath', db], root);
      await waitFor(() => new Promise((resolve, reject) => {
        const client = net.connect(port, '127.0.0.1', () => { client.end(); resolve(true); });
        client.once('error', reject);
      }), mongo);
      uri = `mongodb://127.0.0.1:${port}`;
    }
    if (process.argv.includes('--composition')) {
      browser = await chromium.launch(process.env.BUILDER_CHROMIUM ? { executablePath: process.env.BUILDER_CHROMIUM } : { channel: 'chrome' });
      await require('./smokeComposition.cjs')({ root, browser, uri, startApp, stop, freePort });
      return;
    }
    if (process.argv.includes('--accounts')) {
      browser = await chromium.launch({ executablePath: process.env.BUILDER_CHROMIUM || undefined });
      await require('./smokeAccounts.cjs')({ root, browser, uri, startApp, stop, freePort });
      return;
    }
    const cases = [['vite-react', 'vite-react', 'Build a React + Vite site for a botanical festival with an About page'], ['nextjs', 'nextjs', 'Build a Next.js MongoDB inventory with an About page and FAQ'],
      ['mern', 'mern', 'Build a MERN inventory with an About page'], ['events', 'mern', 'Build a MERN event check-in app'],
      ['studio', 'mern', 'Build Fieldwork Studio for clients, projects and milestones with daisyUI Steps']];
    const reference = path.join(root, 'reference');
    await fs.mkdir(reference);
    await fs.writeFile(path.join(reference, 'contracts.ts'), [
      'export interface Client { name: string }',
      "export type Project = { name: string; clientId: string; phase: 'Brief' | 'Design' | 'Delivered'; estimate: number }",
      'export interface Milestone { name: string; projectId: string; deadline: Date; approved: boolean }'
    ].join('\n'));
    const { context } = await repositoryContext(reference, cases[4][2]);
    assert.deepEqual(context.entities.map(item => item.slug), ['clients', 'projects', 'milestones']);
    // Break a real import before npm typecheck. All subsequent checks run unmodified.
    async function verifyBrokenStudio(directory, ...args) {
      const file = path.join(directory, 'apps/api/server.ts');
      const original = await fs.readFile(file, 'utf8');
      const broken = original.replace('closeDatabase, handleRecords', 'closeDatabase');
      assert.notEqual(original, broken);
      await fs.writeFile(file, broken);
      return verifyProject(directory, ...args);
    }
    const proposals = {
      'vite-react': async input => {
        const { example } = JSON.parse(input);
        example.title = 'Glasshouse Weekend';
        example.design = { ...example.design, palette: 'parchment', typography: 'editorial', navigation: 'top', spacing: 'spacious' };
        const home = example.pages[0];
        home.heading = 'Glasshouse Weekend';
        home.hero = 'poster';
        home.body = 'Step inside the glasshouses for plant workshops, evening walks, and a closer look at the plants that thrive under glass.';
        home.sections.push({ type: 'features', component: 'daisyui-card', heading: 'Inside the glasshouse', items: [
          { title: 'Evening walks', body: 'Follow the collection through the glasshouses after the doors close.' },
          { title: 'Propagation workshop', body: 'Learn to take a cutting and care for it at home.' },
          { title: 'Plant conversations', body: 'Talk to the gardeners about growing under glass.' }
        ] }, { type: 'faq', component: 'shadcn-accordion', heading: 'Before your visit', items: [
          { title: 'What should I bring?', body: 'Bring a notebook and a pencil.' },
          { title: 'Where do we meet?', body: 'Meet at the glasshouse entrance.' }
        ] });
        return JSON.stringify(example);
      },
      studio: async input => {
        const { example, repository } = JSON.parse(input);
        assert.deepEqual(repository, context);
        example.title = 'Fieldwork Studio';
        example.pages[0].heading = 'Fieldwork Studio';
        example.pages[0].body = 'A working space for client briefs, exhibition projects, and delivery milestones.';
        example.design = { ...example.design, palette: 'cobalt', typography: 'modern', spacing: 'balanced', navigation: 'rail' };
        example.pages[0].hero = 'split-canvas';
        example.pages[0].sections.push({ type: 'faq', heading: 'Project questions', items: [
          { title: 'How do I track a project?', body: 'Record the work and choose a project phase.' }
        ] }, { type: 'composition', component: 'canvas-grid', columns: 3, heading: 'Studio launch desk', nodes: [
          { kind: 'group', treatment: 'accent', title: 'Start a brief', children: [
            { kind: 'copy', title: 'Outline the exhibition', body: 'Capture deliverables and client needs together.' },
            { kind: 'link', title: 'Open project register', route: '/projects' }
          ] },
          { kind: 'count', treatment: 'panel', collection: 'clients', title: 'Active clients' },
          { kind: 'link', treatment: 'panel', title: 'Review client list', route: '/clients' }
        ] }, { type: 'composition', component: 'base-ui-tabs', heading: 'Project guides', nodes: [
          { kind: 'group', title: 'Briefs', children: [{ kind: 'link', title: 'Read the brief', route: '/projects' }] },
          { kind: 'group', title: 'Delivery', children: [{ kind: 'link', title: 'Check milestones', route: '/milestones' }] }
        ] });
        return JSON.stringify(example);
      }
    };
    // CI may supply MongoDB as a service without a local mongod executable.
    // The browser journeys still test that database after API restarts.
    const isolated = !process.env.BUILDER_TEST_MONGO;
    const results = await Promise.all(cases.map(([name, choice, prompt]) => buildProject({ projectPath: path.join(root, name), choice, prompt,
      ...(name === 'studio' ? { repository: context } : {}) }, {
      ...(name === 'studio' ? { verify: verifyBrokenStudio } : {}),
      confirmScope: async scope => scope.items.filter(item => item.status === 'review')
        .every(item => ['Build a React + Vite site for a botanical festival', 'Build Fieldwork Studio for clients'].includes(item.phrase)),
      approve: async ({ spec }) => isolated && ['nextjs', 'studio'].includes(name) ? { spec, testMongo: true } : true,
      onProgress: message => console.log(`${name}: ${message}`), propose: proposals[name]
    })));
    for (const result of results) {
      assert.equal(result.status, ['vite-react', 'studio'].includes(path.basename(result.projectPath)) ? 'partial' : 'verified', result.error);
      const evidence = JSON.parse(await fs.readFile(path.join(result.projectPath, result.reportPath), 'utf8'));
      assert.deepEqual(evidence, result.report);
      assert.ok(evidence.checks.some(step => step.check === 'generated sources' && step.evidence?.imports > 0));
      assert.ok(evidence.checks.some(step => step.check === 'server startup' && step.evidence?.builtJavaScriptServed));
      const mongo = isolated && [results[1], results[4]].includes(result);
      assert.deepEqual(result.validation.checks, ['npm ci', 'typecheck', 'test:contract', 'build', 'server startup', ...(mongo ? ['MongoDB persistence'] : [])]);
      if (mongo) {
        const proof = evidence.checks.find(step => step.check === 'MongoDB persistence').evidence;
        assert.equal(proof.apiRestart, true);
        assert.deepEqual(proof.collections, result === results[1] ? ['items'] : ['clients', 'projects', 'milestones']);
      }
    }
    assert.equal(results[4].planSource, 'ai');
    const studioChecks = results[4].report.checks;
    assert.deepEqual(studioChecks.filter(item => item.check === 'typecheck').map(item => item.status), ['failed', 'passed']);
    assert.deepEqual(studioChecks.filter(item => item.check === 'automatic repair').map(item => item.evidence.file), ['apps/api/server.ts']);
    console.log('mern studio: actual compiler failure, deterministic import repair and successful recheck confirmed');
    browser = await chromium.launch({ executablePath: process.env.BUILDER_CHROMIUM || undefined });
    const vite = await startApp(results[0], uri, 'unused', await freePort());
    const page = await browser.newPage();
    await page.goto(vite.url);
    await page.getByRole('heading', { name: 'Glasshouse Weekend', exact: true }).waitFor();
    assert.equal(await page.locator('[data-component="poster"]').count(), 1);
    assert.equal(await page.locator('.card-body').first().evaluate(el => getComputedStyle(el).display), 'flex');
    const first = page.getByRole('button', { name: 'What should I bring?' });
    const second = page.getByRole('button', { name: 'Where do we meet?' });
    await first.press('Enter');
    await page.getByText('Bring a notebook and a pencil.').waitFor();
    await first.press('ArrowDown');
    assert.ok(await second.evaluate(el => el === document.activeElement));
    await page.keyboard.press('Space');
    await page.getByText('Meet at the glasshouse entrance.').waitFor();
    assert.equal(await first.getAttribute('aria-expanded'), 'false');
    assert.equal(await second.getAttribute('aria-expanded'), 'true');
    assert.equal(await page.locator('.skip').evaluate(el => getComputedStyle(el).clipPath), 'inset(50%)');
    for (const [width, height] of [[390, 844], [768, 1024], [1440, 900]]) {
      await page.setViewportSize({ width, height });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
      if (process.env.KEEP_BUILDER_FIXTURES) await page.screenshot({ path: path.join(root, `glasshouse-${width}.png`), fullPage: true });
    }
    await page.getByRole('link', { name: 'About' }).click();
    await page.getByRole('heading', { name: 'About', exact: true }).waitFor();
    await assertRoute(page, vite.url);
    await page.close();
    await stop(vite.child);
    console.log('vite-react: browser navigation and direct route passed');
    for (const fixture of results.slice(1, 3)) await exerciseInventory(browser, fixture, uri, root);
    const events = await startApp(results[3], uri, `smoke_events_${Date.now()}`, await freePort());
    const eventPage = await browser.newPage();
    await eventPage.goto(`${events.url}/attendees`);
    await eventPage.getByLabel('Attendee name').fill('Taylor Rivera');
    await eventPage.getByLabel('Event', { exact: true }).fill('Community workshop');
    await eventPage.getByLabel('Checked in').check();
    await eventPage.getByRole('button', { name: 'Add attendee' }).click();
    await eventPage.getByText('Attendee saved.').waitFor();
    await eventPage.reload();
    await eventPage.getByText('Taylor Rivera').waitFor();
    assert.equal((await (await fetch(`${events.url}/api/attendees`)).json())[0].values.checkedIn, true);
    await stop(events.child);
    await eventPage.close();
    console.log('mern event check-in: separate prompt, fields, route, and persisted boolean passed');
    await exerciseStudio(browser, results[4], uri, root);
    if (process.env.BUILDER_TEST_EVIDENCE) {
      const output = path.join(process.env.BUILDER_TEST_EVIDENCE, 'fieldwork-studio');
      await fs.mkdir(output);
      for (const file of results[4].generatedFiles) {
        await fs.mkdir(path.dirname(path.join(output, file)), { recursive: true });
        await fs.copyFile(path.join(results[4].projectPath, file), path.join(output, file), fs.constants.COPYFILE_EXCL);
      }
    }
    const devWeb = await freePort();
    const devApi = await freePort();
    const dev = launch(process.execPath, ['--env-file-if-exists=.env', 'scripts/dev.mjs'], results[2].projectPath, {
      PORT: String(devApi), WEB_PORT: String(devWeb), MONGODB_URI: uri
    });
    try {
      const devUrl = `http://127.0.0.1:${devWeb}`;
      await waitFor(async () => (await fetch(`${devUrl}/api/health`)).ok, dev);
      assert.deepEqual(await (await fetch(`${devUrl}/api/items`)).json(), []);
      console.log('mern development launcher: Vite serves the app and proxies API requests to Express and MongoDB');
    } finally { await stop(dev, true); }
    if (process.env.BUILDER_LIVE_BLUEPRINT) {
      const savedSpec = JSON.parse(await fs.readFile(process.env.BUILDER_LIVE_BLUEPRINT, 'utf8'));
      const live = await buildProject({ projectPath: path.join(root, 'local-model-output'), savedSpec }, { approve: async () => true });
      assert.equal(live.status, 'verified', live.error);
      const app = await startApp(live, uri, 'unused', await freePort());
      const modelPage = await browser.newPage();
      try {
        for (const route of savedSpec.pages) {
          const response = await modelPage.goto(`${app.url}${route.route}`);
          assert.equal(response.status(), 200);
          await modelPage.getByRole('heading', { name: route.heading, exact: true, level: 1 }).waitFor();
        }
        console.log(`Local model blueprint: production build and ${savedSpec.pages.length} browser routes passed`);
      } finally {
        await modelPage.close();
        await stop(app.child);
      }
    }
  } finally {
    await browser?.close();
    await Promise.all([...children].map(stop));
    if (!process.env.KEEP_BUILDER_FIXTURES) await fs.rm(root, { recursive: true, force: true });
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
