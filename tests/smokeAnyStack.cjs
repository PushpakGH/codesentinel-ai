// The developer-supplied bundle uses only the Python standard library and browser modules.
// Test code lives outside the proposed files and has no inference dependency.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { chromium } = require('playwright-core');
const { prepareSource, publishSource } = require('../src/delivery/sourcePlan');
const { verify } = require('../src/delivery/verify');

const server = `import sys, json, sqlite3, secrets
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

db = sys.argv[1]
with sqlite3.connect(db) as con:
    con.execute("CREATE TABLE IF NOT EXISTS claims(id INTEGER PRIMARY KEY, requester TEXT, approver TEXT, state TEXT)")
    con.execute("INSERT OR IGNORE INTO claims VALUES (1, 'Ada', 'Bea', 'submitted')")
    con.execute("CREATE TABLE IF NOT EXISTS decisions(claim INTEGER UNIQUE, actor TEXT)")
sessions = {secrets.token_urlsafe(32): name for name in ['Ada','Bea','Cam']}

class Handler(BaseHTTPRequestHandler):
    def send(self, status, body, kind='text/plain'):
        self.send_response(status)
        self.send_header('Content-Type', kind + '; charset=utf-8')
        self.end_headers()
        self.wfile.write(body.encode())

    def actor(self):
        return sessions.get(self.headers.get('Authorization','').removeprefix('Bearer '))

    def do_GET(self):
        if self.path in ['/', '/components/amount.js', '/components/decision.js']:
            file = 'index.html' if self.path == '/' else self.path[1:]
            return self.send(200, Path(file).read_text(encoding='utf8'), 'text/html' if self.path=='/' else 'text/javascript')
        actor = self.actor()
        if not actor: return self.send(401,'')
        if self.path != '/claims/1': return self.send(404,'')
        with sqlite3.connect(db) as conn:
            row = conn.execute("SELECT state FROM claims WHERE id=1 AND ? IN (requester,approver)",(actor,)).fetchone()
        self.send(200, row[0]) if row else self.send(404,'')

    def do_POST(self):
        if not self.actor(): return self.send(401,'')
        if self.path != '/claims/1/approve': return self.send(404,'')
        actor = self.actor()
        with sqlite3.connect(db) as conn:
            if not conn.execute("SELECT 1 FROM claims WHERE id=1 AND approver=? AND requester<>?",(actor,actor)).fetchone():
                return self.send(403,'')
            changed = conn.execute("UPDATE claims SET state='approved' WHERE id=1 AND state='submitted' AND approver=? AND requester<>?",(actor,actor)).rowcount
            if not changed: return self.send(409,'Already decided')
            conn.execute('INSERT INTO decisions VALUES (1,?)',(actor,))
        self.send(200, 'approved')

httpd = ThreadingHTTPServer(('127.0.0.1',0),Handler)
print(json.dumps([httpd.server_port,{name:k for k,name in sessions.items()}]),flush=True)
httpd.serve_forever()
`;

const prompt = 'Python SQLite expense review with assigned approvals and decision history';
const bundle = {
  stack: 'Python + SQLite + ES modules',
  files: [
    { path: 'server.py', content: server, requirements: ['R1','R2','R3'] },
    { path: 'index.html', requirements: ['R1','R2'], content: `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>Claims</title>
<style>body{background:#f6f5f1;color:#142f31;font:16px system-ui;margin:8vw auto;max-width:580px;padding:24px}
main{border-block:1px solid #b6c2bf;padding:24px 0}button{padding:14px 22px;background:#154a47;border:none;color:white;font:inherit}
h1{letter-spacing:-.03em}output{display:block;margin:24px 0}</style>
<p>FINANCE / REVIEW QUEUE</p><main><h1>Travel reimbursement</h1><output>Loading…</output></main>
<script type="module">import {review} from '/components/decision.js';review(document.querySelector('main'))</script></html>` }
  ],
  acceptance: [
    { id: 'R1', scenario: 'Only participants see the submitted claim.' },
    { id: 'R2', scenario: 'Only the assigned approver may decide, exactly once.' },
    { id: 'R3', scenario: 'Verify the decision and actor after restart.' }
  ],
  registry: ['decision','amount'].map(name => ({ origin: 'local:finance-kit', license: 'MIT', requirements: ['R1','R2'],
    item: { name, type: 'registry:component', registryDependencies: name === 'decision' ? ['amount'] : [],
      files: [{ path: 'components/' + name + '.js', content: name === 'amount'
        ? "export const amount = n => new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(n)"
        : `import {amount} from './amount.js'
export async function review(main) {
  const output = main.querySelector('output')
  const res = await fetch('/claims/1')
  if (!res.ok) { output.textContent='Unavailable'; return }
  const state = await res.text()
  output.textContent = amount(125) + ' · ' + state
  if (state !== 'submitted') return
  const button = document.createElement('button')
  button.textContent='Approve claim'
  button.onclick=async()=>{
    const result=await fetch('/claims/1/approve',{method:'POST'})
    output.textContent=result.ok ? 'Decision recorded' : await result.text() || 'Access denied'
    button.remove()
  }
  main.append(button)
}` }] } }))
};

async function main() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'sentinel-any-'));
  const project = path.join(root, 'expense');
  const db = path.join(root, 'fixture.sqlite');
  const python = process.env.BUILDER_PYTHON || 'python';
  let child, browser;
  async function start() {
    child = spawn(python, ['-B', 'server.py', db], { cwd: project, windowsHide: true, stdio: ['ignore','pipe','inherit'] });
    const [line] = await Promise.race([once(child.stdout, 'data'), once(child, 'exit').then(() => { throw Error('Failed to start test app'); })]);
    const [port, keys] = JSON.parse(String(line));
    const url = 'http://127.0.0.1:' + port;
    const headers = actor => actor ? { Authorization: 'Bearer ' + keys[actor] } : {};
    const request = (actor, write = false) => fetch(url + '/claims/1' + (write ? '/approve' : ''),
      { headers: headers(actor), method: write ? 'POST' : 'GET' });
    return { url, headers, request };
  }
  async function stop() {
    if (child && child.exitCode === null && !child.signalCode) { const exit = once(child, 'exit'); child.kill(); await exit; }
  }
  try {
    const plan = prepareSource(prompt, bundle);
    assert.deepEqual(plan.report.sources.map(s => s.name), ['amount','decision']);
    const result = await publishSource(prompt, bundle, project, plan.digest);
    assert.equal(result.status, 'prepared');
    const { url, headers, request } = await start();
    assert.equal((await request()).status, 401);
    assert.equal((await request('Cam')).status, 404);
    for (const actor of ['Cam','Ada']) assert.equal((await request(actor,true)).status, 403);
    assert.equal(await (await request('Ada')).text(), 'submitted');
    browser = await chromium.launch({ executablePath: process.env.BUILDER_CHROMIUM || undefined });
    const pages = [];
    for (const width of [390,768,1440]) {
      const page = await browser.newPage({ viewport: { width, height: 820 }, extraHTTPHeaders: headers('Bea') });
      await page.goto(url);
      await page.getByText('$125.00 · submitted', { exact: true }).waitFor();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      if (process.env.BUILDER_TEST_EVIDENCE) await page.screenshot({ path: path.join(process.env.BUILDER_TEST_EVIDENCE, 'claim-' + width + '.png') });
      pages.push(page);
    }
    const results = await Promise.all(pages.map(async page => {
      const response = page.waitForResponse(r => r.url().endsWith('/approve'));
      await page.getByRole('button', { name: 'Approve claim' }).press('Enter');
      return (await response).status();
    }));
    assert.deepEqual(results.sort(), [200,409,409]);
    await stop();
    const restarted = await start();
    assert.equal(await (await restarted.request('Ada')).text(), 'approved');
    await stop();
    const check = await verify(project, 'R3', [python, '-B', '-c',
      'import sqlite3, sys; assert sqlite3.connect(sys.argv[1]).execute("SELECT * FROM decisions").fetchall() == [(1, "Bea")]', db]);
    assert.equal(check.status, 'passed', JSON.stringify(check));
    console.log('Python + SQLite: two registry modules, three widths, access denials, one concurrent decision, restart and database actor passed');
  } finally {
    await stop();
    await browser?.close();
    await fs.rm(root, { recursive: true, force: true });
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
