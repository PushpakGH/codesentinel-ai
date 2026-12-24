/* global window, document, getComputedStyle, requestAnimationFrame */
const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { getNpm, runStep } = require('./runNpm');

const viewports = [[390, 844], [768, 1024], [1440, 900]];
// Only template-owned presentation classes may be changed. Never interpolate DOM text into CSS.
const repairable = ['node-trigger', 'node-help', 'node-stat', 'node-notice', 'registry-tab', 'card-title', 'identity'];
const cssFile = spec => (spec.stack === 'mern' ? 'apps/web/' : '') + 'src/site.css';
const digest = content => createHash('sha256').update(content).digest('hex');

async function stylesheet(root, spec) {
  const file = path.join(await fs.realpath(root), cssFile(spec));
  const stat = await fs.lstat(file);
  if (!stat.isFile() || stat.nlink !== 1 || stat.size > 512 * 1024 || path.relative(file, await fs.realpath(file))) {
    throw new Error('Cannot repair a linked or unexpected stylesheet.');
  }
  const text = await fs.readFile(file, 'utf8');
  return { file, text, hash: digest(text) };
}

async function repairLayout(root, spec, error, signal) {
  const { issues, hash } = error.layout || {};
  if (!issues?.length || issues.some(issue => !repairable.includes(issue.target))) throw error;
  const sheet = await stylesheet(root, spec);
  if (hash !== sheet.hash) throw new Error('Stylesheet changed during visual verification.');
  const targets = [...new Set(issues.map(issue => issue.target))].sort();
  const selectors = targets.map(name => '.site .' + name).join(', ');
  const rule = selectors + ' { min-width: 0; max-width: 100%; white-space: normal; overflow-wrap: anywhere; }' +
    (targets.includes('node-notice') ? '\n.site .alert.node-notice { grid-auto-flow: row; grid-template-columns: minmax(0, 1fr); }' : '');
  if (sheet.text.includes(rule)) throw error;
  const text = sheet.text + '\n/* Verified responsive sizing */\n' + rule + '\n';
  signal?.throwIfAborted();
  await fs.writeFile(sheet.file, text, { signal });
  return { evidence: { file: cssFile(spec), kind: 'responsive sizing', targets, before: hash, after: digest(text) } };
}

async function rebuildStyles(root, signal) {
  await runStep(await getNpm(signal), ['run', 'build'], root, signal);
}

// Runs in the browser. Measure user-visible bounds and intrinsic text overflow without
// treating keyboard-scrollable tables as viewport defects. No content is returned.
function measureLayout(targets) {
  const width = document.documentElement.clientWidth;
  const issues = new Map();
  const elements = document.querySelectorAll('h1,h2,h3,p,button,input,select,a:not(.skip),[data-node],.alert,.stat-title,.node-notice strong');
  for (const el of elements) {
    const rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height || el.closest('.table-scroll') || getComputedStyle(el).visibility === 'hidden') continue;
    const overflow = Math.max(rect.right - width, -rect.left, el.matches('input,select') ? 0 : el.scrollWidth - el.clientWidth);
    const font = parseFloat(getComputedStyle(el).fontSize);
    const collapsed = el.matches('h1,h2,h3,p,.node-notice strong,.stat-title') && rect.width < font * 3 &&
      rect.height > font * 5 && el.textContent.trim().length > 8;
    if (overflow <= 2 && !collapsed) continue;
    const target = targets.find(name => el.closest('.' + name)) ||
      targets.find(name => el.querySelector('.' + name)?.getBoundingClientRect().right > width + 2);
    const key = target || el.tagName.toLowerCase();
    const kind = collapsed ? 'collapsed text' : 'overflow';
    const pixels = Math.ceil(collapsed ? rect.width : overflow);
    issues.set(key, { target: key, kind, pixels });
  }
  const excess = document.documentElement.scrollWidth - width;
  if (excess > 2 && !issues.size) issues.set('document', { target: 'document', kind: 'overflow', pixels: excess });
  return [...issues.values()];
}

async function launchBrowser(signal) {
  const { chromium } = require('playwright-core');
  const { env } = await getNpm(signal);
  for (const channel of ['chrome', 'msedge', undefined]) {
    signal?.throwIfAborted();
    try {
      return await chromium.launch({ channel, env, headless: true, chromiumSandbox: true, timeout: 12000 });
    } catch { /* Try another installed browser. No downloads or external service. */ }
  }
  throw new Error('Visual verification needs a local Chrome, Edge or Playwright Chromium installation.');
}

async function checkVisual(root, spec, signal, origin, cookie) {
  if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(origin) || (spec.access === 'private' && !cookie)) {
    throw new Error('Visual verification requires an isolated local app and test session.');
  }
  const { hash } = await stylesheet(root, spec);
  const routes = [...spec.pages.map(page => page.route), ...spec.entities.map(entity => '/' + entity.slug)];
  const captures = [];
  const issues = [];
  const browser = await launchBrowser(signal);
  const stop = () => { void browser.close().catch(() => {}); };
  const limit = AbortSignal.timeout(180000);
  const cancel = signal ? AbortSignal.any([limit, signal]) : limit;
  cancel.addEventListener('abort', stop, { once: true });
  try {
    cancel.throwIfAborted();
    const context = await browser.newContext({ reducedMotion: 'reduce', serviceWorkers: 'block' });
    await context.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    let failed = false;
    page.on('pageerror', () => { failed = true; });
    page.on('response', response => {
      if (response.status() >= 400 && !(response.status() === 401 && response.url() === origin + '/api/auth/session')) failed = true;
    });
    await fs.mkdir(path.join(root, 'docs', 'visual'), { recursive: true });
    const guests = spec.access === 'private' ? ['/login', '/register'] : [];
    for (const [index, route] of [...guests, ...routes].entries()) {
      cancel.throwIfAborted();
      if (cookie && index === guests.length) {
        const [name, value] = cookie.split('=');
        await context.addCookies([{ name, value, domain: '127.0.0.1', path: '/api', httpOnly: true, sameSite: 'Strict' }]);
      }
      await page.goto(origin + route, { waitUntil: 'domcontentloaded', timeout: 20000 });
      // Browser background activity isn't application readiness. Wait for the actual route,
      // its authenticated session and any mounted record/count requests.
      const guest = guests.includes(route);
      await page.locator(guest ? '.account-form form' : 'main#main h1').first().waitFor();
      for (let depth = 0; depth < 2; depth++) {
        const triggers = page.locator('.node-trigger[aria-expanded="false"]:visible');
        for (const button of (await triggers.all()).reverse()) await button.click();
      }
      await page.waitForFunction(() => !document.querySelector('main [aria-busy="true"]') &&
        [...document.querySelectorAll('main .metric strong, main .stat-value')].every(el => el.textContent !== '…'));
      await page.evaluate(() => window.scrollTo(0, 0));
      if (page.url() !== origin + route || failed || await page.locator('main .error, main [aria-busy="true"]').count()) {
        throw new Error('Visual verification found a failed route or application error on ' + route);
      }
      for (const [width, height] of viewports) {
        cancel.throwIfAborted();
        await page.setViewportSize({ width, height });
        await page.evaluate(async () => {
          await document.fonts.ready;
          await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        });
        const found = await page.evaluate(measureLayout, repairable);
        const file = 'docs/visual/' + (index + 1) + '-' + width + '.png';
        const captureHeight = Math.min(3200, await page.evaluate(() => document.documentElement.scrollHeight));
        const png = await page.screenshot({ animations: 'disabled', fullPage: true, clip: { x: 0, y: 0, width, height: captureHeight } });
        if (found.length) {
          const before = file.replace('.png', '-before.png');
          await fs.writeFile(path.join(root, before), png, { signal: cancel });
          issues.push(...found.map(item => ({ ...item, route, width, before })));
        }
        await fs.writeFile(path.join(root, file), png, { signal: cancel });
        captures.push({ route, width, height, file });
      }
    }
    if (failed) throw new Error('A generated page reported a browser error.');
    if (issues.length) {
      const first = issues[0];
      const error = new Error('Layout ' + first.kind + ' on ' + first.route + ' at ' + first.width + 'px in ' + first.target + '.');
      throw Object.assign(error, { layout: { hash, issues } });
    }
    return { evidence: { routes: routes.length + guests.length, captures, stylesheet: hash } };
  } finally {
    cancel.removeEventListener('abort', stop);
    await browser.close();
  }
}

async function verifyRuntime({ root, spec, signal, verified, testMongo, visual, report, onProgress, files, startup, persistence }) {
  const disabled = 'Install and verification were disabled.';
  if (!visual) report.skipped('visual verification', verified ? 'Browser checks were not selected.' : disabled);
  if (spec.entities.length && !testMongo) report.skipped('MongoDB persistence', verified ? 'Isolated MongoDB testing was not selected.' : disabled);
  if (!testMongo && !visual) return;
  // Check layouts while the isolated records exist. Let the DB check finish independently
  // and release its processes before modifying CSS or rebuilding the staged app.
  for (let attempt = 0; attempt < 2; attempt++) {
    let failure;
    let result;
    const inspect = visual ? async (origin, cookie = '') => {
      onProgress('Checking phone, tablet and desktop layouts', 0);
      try { result = await report.run('visual verification', () => checkVisual(root, spec, signal, origin, cookie)); }
      catch (error) { failure = error; }
    } : undefined;
    if (testMongo) {
      onProgress('Testing records across an API restart with isolated MongoDB', 0);
      await report.run('MongoDB persistence', () => persistence(root, spec, signal, inspect));
    } else {
      await report.run('browser startup', () => startup(root, spec, signal, { exercise: inspect }));
    }
    if (!visual) return;
    signal?.throwIfAborted();
    if (!failure) {
      if (!result?.evidence?.captures?.length) throw new Error('No browser evidence was collected.');
      files.push(...result.evidence.captures.map(capture => capture.file));
      return;
    }
    if (attempt || !failure.layout) throw failure;
    onProgress('Repairing responsive sizing and rebuilding', 0);
    await report.run('visual repair', () => repairLayout(root, spec, failure, signal));
    files.push(...new Set(failure.layout.issues.map(issue => issue.before)));
    await report.run('build', () => rebuildStyles(root, signal));
    await report.run('server startup', () => startup(root, spec, signal));
  }
}

module.exports = { checkVisual, repairLayout, verifyRuntime };
