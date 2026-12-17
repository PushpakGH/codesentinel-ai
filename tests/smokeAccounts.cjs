const assert = require('node:assert/strict');
const { randomUUID, createHash } = require('node:crypto');
const { createRequire } = require('node:module');
const path = require('node:path');
const fs = require('node:fs/promises');
const { buildProject } = require('../src/builder/buildProject');

async function checkLayout(page, stack, screen) {
  for (const [width, height] of [[390, 844], [768, 1024], [1440, 900]]) {
    await page.setViewportSize({ width, height });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth &&
      [...document.querySelectorAll('input, button')].every(element => element.getBoundingClientRect().right <= innerWidth)));
    if (process.env.BUILDER_TEST_EVIDENCE) await page.screenshot({
      path: path.join(process.env.BUILDER_TEST_EVIDENCE, stack + '-' + screen + '-' + width + '.png'), fullPage: true
    });
  }
}

async function exercise({ browser, uri, startApp, stop, freePort }, app) {
  const stack = app.projectType;
  const database = 'isolation_' + randomUUID().replaceAll('-', '');
  const { MongoClient } = createRequire(path.join(app.projectPath, 'package.json'))('mongodb');
  const client = new MongoClient(uri);
  const port = await freePort();
  const start = () => startApp(app, uri, database, port);
  let { child, url } = await start();
  const sessions = await Promise.all([browser.newContext(), browser.newContext()]);
  const [alice, bob] = await Promise.all(sessions.map(context => context.newPage()));
  const errors = [];
  for (const page of [alice, bob]) {
    page.on('pageerror', () => errors.push('Page error'));
    page.setDefaultTimeout(12000);
  }
  const password = randomUUID();
  const otherPassword = randomUUID();
  const call = async (page, method, route, status, data, workspace = true) => {
    const response = await page.request.fetch(url + '/api/' + route, {
      method, data, headers: workspace ? { 'X-Workspace': '1' } : {}, maxRedirects: 0
    });
    assert.equal(response.status(), status, stack + ' ' + method + ' ' + route + ' expected ' + status + ', got ' + response.status());
    assert.match(response.headers()['cache-control'], /no-store/);
    const result = status === 204 ? null : await response.json();
    await response.dispose();
    return result;
  };
  const cookie = async page => (await page.context().cookies(url + '/api/auth/session')).find(item => item.name.endsWith('_session'));
  async function register(page, name, pass) {
    await page.goto(url + '/clients');
    await page.getByRole('heading', { name: 'Sign in' }).waitFor();
    if (page === alice) await checkLayout(page, stack, 'login');
    await page.getByRole('link', { name: 'Create account' }).click();
    await page.getByRole('heading', { name: 'Create account' }).waitFor();
    assert.equal(await page.locator('.account-field input').count(), 2);
    assert.equal(await page.getByLabel('Password', { exact: true }).evaluate(input =>
      input.getAttribute('aria-describedby')?.split(' ').some(id => document.getElementById(id)?.textContent.includes('15–128'))), true);
    if (page === alice) await checkLayout(page, stack, 'register');
    await page.getByLabel('Username').fill(name);
    await page.getByLabel('Password', { exact: true }).fill(pass);
    await page.getByRole('button', { name: 'Create account' }).click();
    await page.getByRole('heading', { name: 'Client records' }).waitFor();
    const session = await cookie(page);
    assert.ok(session?.httpOnly && session.sameSite === 'Strict' && session.path === '/api');
    assert.equal((await call(page, 'GET', 'auth/session', 200)).username, name);
    await page.getByLabel('Client name').fill(name + ' studio');
    await page.getByRole('button', { name: 'Add client' }).click();
    await page.getByText('Client saved.').waitFor();
    const rows = await call(page, 'GET', 'clients', 200);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].values.name, name + ' studio');
    assert.ok(!('ownerId' in rows[0]));
    return rows[0];
  }
  try {
    const db = client.db(database);
    await db.collection('clients').insertOne({ values: { name: 'legacy record' } });
    await call(alice, 'GET', 'clients', 401);
    await call(alice, 'POST', 'clients', 401, { name: 'guest' });
    await call(alice, 'POST', 'auth/register', 403, { username: 'guest', password }, false);
    await call(alice, 'POST', 'auth/register', 400, { username: 'guest', password: 'short' });
    const a = await register(alice, 'alice', password);
    const b = await register(bob, 'bob', otherPassword);
    assert.notEqual(a.id, b.id);
    await call(bob, 'POST', 'auth/register', 409, { username: 'ALICE', password: otherPassword });
    await call(bob, 'POST', 'auth/login', 401, { username: 'alice', password: otherPassword });
    const savedUsers = await db.collection('_auth_users').find().toArray();
    assert.equal(savedUsers.length, 2);
    assert.ok(savedUsers.every(item => !item.password && item.digest.length === 128));
    const records = await db.collection('clients').find({ ownerId: { $exists: true } }).toArray();
    assert.equal(new Set(records.map(item => item.ownerId)).size, 2);
    for (const [page, own, foreign] of [[alice, a, b], [bob, b, a]]) {
      const ownPath = 'clients/' + own.id;
      const foreignPath = 'clients/' + foreign.id;
      const project = { name: 'Private delivery', phase: 'Brief', client: own.id };
      await call(page, 'POST', 'clients', 403, { name: 'forbidden' }, false);
      await call(page, 'POST', 'clients', 400, { name: 'forged', ownerId: 'other' });
      assert.equal((await call(page, 'GET', 'clients?summary=1', 200)).count, 1);
      assert.deepEqual((await call(page, 'GET', 'clients', 200)).map(row => row.id), [own.id]);
      await call(page, 'GET', foreignPath, 404);
      await call(page, 'PATCH', foreignPath, 404, { name: 'changed' });
      await call(page, 'DELETE', foreignPath, 404);
      await call(page, 'PATCH', ownPath, 400, { ownerId: 'other' });
      await call(page, 'POST', 'projects', 400, { ...project, client: foreign.id });
      const created = await call(page, 'POST', 'projects', 201, project);
      await call(page, 'PATCH', 'projects/' + created.id, 400, { client: foreign.id });
      await page.goto(url + '/projects');
      await page.getByRole('cell', { name: own.values.name }).waitFor();
      assert.equal(await page.getByText(foreign.values.name, { exact: true }).count(), 0);
      assert.equal(await page.locator('select[aria-label="Client"] option').count(), 2);
      if (page === alice) await checkLayout(page, stack, 'projects');
    }
    console.log(stack + ': two browser accounts, scoped lists, counts, reads, edits, deletes, relations and ownership checks passed');
    await alice.goto(url + '/');
    await alice.getByRole('tab', { name: 'Client', exact: true }).waitFor();
    assert.equal(await alice.locator('.registry-cards .card').count(), 2);
    assert.equal(await alice.locator('.registry-steps .step').count(), 2);
    await alice.getByRole('tab', { name: 'Client', exact: true }).press('ArrowRight');
    await alice.getByRole('tab', { name: 'Project', selected: true }).waitFor();
    await alice.getByRole('tabpanel').getByRole('link', { name: 'Manage projects' }).waitFor();
    await alice.getByRole('button', { name: /Who can see my records/ }).press('Enter');
    await alice.locator('[data-slot="accordion-content"] p').waitFor();
    await alice.evaluate(() => window.scrollTo(0, 0));
    await checkLayout(alice, stack, 'overview');
    console.log(stack + ': all five library adapters rendered, tab navigation and accordion keyboard interaction passed');
    await stop(child);
    ({ child } = await start());
    for (const [page, own, foreign] of [[alice, a, b], [bob, b, a]]) {
      assert.deepEqual((await call(page, 'GET', 'clients/' + own.id, 200)).values, own.values);
      await call(page, 'GET', 'clients/' + foreign.id, 404);
      assert.equal((await call(page, 'GET', 'projects', 200))[0].values.client, own.id);
    }
    const beforeLogout = await cookie(alice);
    await alice.getByRole('button', { name: 'Sign out' }).click();
    await alice.getByRole('heading', { name: 'Sign in' }).waitFor();
    await call(alice, 'GET', 'clients', 401);
    const old = await fetch(url + '/api/clients', { headers: { cookie: beforeLogout.name + '=' + beforeLogout.value } });
    assert.equal(old.status, 401);
    await old.body?.cancel();
    await alice.getByLabel('Username').fill('alice');
    await alice.getByLabel('Password', { exact: true }).fill(password);
    await alice.getByRole('button', { name: 'Sign in' }).click();
    await alice.getByRole('button', { name: 'Sign out' }).waitFor();
    assert.equal((await call(alice, 'GET', 'clients', 200))[0].id, a.id);
    const stored = createHash('sha256').update((await cookie(bob)).value).digest('hex');
    const update = await db.collection('_auth_sessions').updateOne({ _id: stored }, { $set: { expiresAt: new Date(0) } });
    assert.equal(update.modifiedCount, 1);
    await call(bob, 'GET', 'clients', 401);
    await call(bob, 'DELETE', 'clients/' + b.id, 401);
    await bob.reload();
    await bob.getByRole('heading', { name: 'Sign in' }).waitFor();
    await call(alice, 'PATCH', 'clients/' + a.id, 200, { name: 'Updated' });
    await call(alice, 'DELETE', 'clients/' + a.id, 204);
    assert.equal((await call(alice, 'GET', 'clients?summary=1', 200)).count, 0);
    assert.deepEqual(errors, []);
    console.log(stack + ': restart isolation, session revocation, re-login, forced expiration and own edits passed');
  } finally {
    await Promise.all(sessions.map(context => context.close()));
    await stop(child);
    await client.close();
  }
}

module.exports = async helpers => {
  const apps = await Promise.all(['mern', 'nextjs'].map(choice => buildProject({
    choice, projectPath: path.join(helpers.root, 'private-' + choice),
    prompt: 'Build a studio for clients and projects with private user accounts, Base UI Tabs, daisyUI Steps, daisyUI Cards and shadcn Accordion', planner: 'template'
  }, { approve: async ({ spec }) => ({ spec, testMongo: !process.env.BUILDER_TEST_MONGO }),
    onProgress: message => console.log(choice + ': ' + message) })));
  for (const app of apps) {
    assert.equal(app.status, 'verified', app.error);
    assert.equal(app.access, 'private');
    assert.equal(app.report.plan.planning.requests, 0);
    const components = app.report.checks.find(check => check.check === 'scaffold').evidence.components;
    assert.deepEqual(components.find(item => item.id === 'base-ui-field').routes, ['/login', '/register']);
    assert.deepEqual(components.find(item => item.id === 'base-ui-tabs').routes, ['/']);
    if (!process.env.BUILDER_TEST_MONGO) assert.ok(app.report.checks.some(check => check.evidence?.ownershipChecked === true));
    await exercise(helpers, app);
    if (process.env.BUILDER_TEST_EVIDENCE) {
      const copy = path.join(process.env.BUILDER_TEST_EVIDENCE, 'private-' + app.projectType);
      await fs.mkdir(copy);
      for (const name of app.generatedFiles) {
        const output = path.join(copy, name);
        await fs.mkdir(path.dirname(output), { recursive: true });
        await fs.copyFile(path.join(app.projectPath, name), output, fs.constants.COPYFILE_EXCL);
      }
    }
  }
};
