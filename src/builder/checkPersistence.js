const { spawn } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { isDeepStrictEqual } = require('node:util');
const { checkStartup, reservePort } = require('./checkStartup');
const { getNpm } = require('./runNpm');
const { creationOrder } = require('./projectSpec');

async function checkPersistence(cwd, spec, signal, inspect = undefined) {
  const { env } = await getNpm(signal);
  const port = await reservePort();
  signal?.throwIfAborted();
  const dbpath = await fs.mkdtemp(path.join(os.tmpdir(), 'codesentinel-mongo-'));
  const mongoUri = `mongodb://127.0.0.1:${port}/?directConnection=true`;
  let db;
  let closed;
  try {
    const flags = process.platform === 'win32' ? [] : ['--nounixsocket'];
    db = spawn('mongod', ['--bind_ip', '127.0.0.1', '--port', String(port), '--dbpath', dbpath, ...flags],
      { cwd: dbpath, env, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    closed = new Promise(resolve => db.once('close', resolve));
    let ready = false;
    let failure;
    let tail = '';
    db.once('error', error => { failure = error; });
    db.stdout.on('data', chunk => {
      tail = (tail + chunk).slice(-4096);
      if (/waiting for connections/i.test(tail)) ready = true;
    });
    for (let attempt = 0; !ready && attempt < 200; attempt++) {
      if (failure || db.exitCode !== null) break;
      await delay(100, undefined, { signal });
    }
    if (!ready) throw new Error('Could not start isolated MongoDB. Install mongod on PATH or choose build checks only.');
    const records = new Map();
    const accounts = spec.access === 'private';
    let owner = '';
    let other = '';
    const api = async (origin, method, route, status, body, cookie = owner) => {
      signal?.throwIfAborted();
      if (db.exitCode !== null || db.signalCode !== null) throw new Error('Temporary MongoDB stopped unexpectedly.');
      const timeout = AbortSignal.timeout(8000);
      const response = await fetch(`${origin}/api/${route}`, {
        method, redirect: 'error', signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        headers: { 'Content-Type': 'application/json', Connection: 'close', 'X-Workspace': '1', ...(cookie ? { Cookie: cookie } : {}) }, body: JSON.stringify(body)
      });
      if (response.status !== status) throw new Error(`Persistence check failed for ${method} /api/${route.split('/')[0]} (HTTP ${response.status}, expected ${status}).`);
      if (route === 'auth/register') {
        const token = response.headers.get('set-cookie')?.split(';')[0];
        if (!token) throw new Error('Account registration did not establish a session.');
        await response.body?.cancel();
        return token;
      }
      return status === 204 ? null : response.json();
    };
    const run = exercise => checkStartup(cwd, spec, signal, { mongoUri, exercise });
    await run(async origin => {
      if (accounts) {
        const register = () => api(origin, 'POST', 'auth/register', 201, { username: randomUUID(), password: randomUUID() }, '');
        owner = await register();
        other = await register();
      }
      for (const { slug, fields } of creationOrder(spec.entities)) {
        const values = Object.fromEntries(fields.map(field => [field.key, {
          text: randomUUID(), number: 42, boolean: false, date: '2026-01-23',
          select: field.options?.[0], relation: records.get(field.collection)?.id
        }[field.type]]));
        await api(origin, 'POST', slug, 400, {});
        const created = await api(origin, 'POST', slug, 201, values);
        if (!/^[a-f\d]{24}$/.test(created.id) || !isDeepStrictEqual(created.values, values)) throw new Error(`Invalid created record for ${slug}.`);
        const key = fields.find(field => field.type === 'text').key;
        values[key] = randomUUID();
        const route = `${slug}/${created.id}`;
        await api(origin, 'PATCH', route, 200, { [key]: values[key] });
        if (accounts) {
          await api(origin, 'GET', route, 401, undefined, '');
          await api(origin, 'GET', route, 404, undefined, other);
          await api(origin, 'PATCH', route, 404, { [key]: randomUUID() }, other);
          await api(origin, 'DELETE', route, 404, undefined, other);
          const rows = await api(origin, 'GET', slug, 200, undefined, other);
          const summary = await api(origin, 'GET', slug + '?summary=1', 200, undefined, other);
          if (rows.length !== 0 || summary.count !== 0) throw new Error('A private record was visible to another user.');
          if (fields.some(field => field.type === 'relation')) await api(origin, 'POST', slug, 400, values, other);
        }
        records.set(slug, { id: created.id, route, values });
      }
    });
    await run(async origin => {
      // The browser sees only synthetic records from the restarted isolated app.
      if (inspect) await inspect(origin, owner);
      for (const [slug, { id, route, values }] of [...records].reverse()) {
        const persisted = await api(origin, 'GET', route, 200);
        if (accounts) await api(origin, 'GET', route, 404, undefined, other);
        if (persisted.id !== id || !isDeepStrictEqual(persisted.values, values)) throw new Error(`Data changed after restart for ${slug}.`);
        await api(origin, 'DELETE', route, 204);
        await api(origin, 'GET', route, 404);
        const summary = await api(origin, 'GET', `${slug}?summary=1`, 200);
        if (summary.count !== 0) throw new Error(`Archived record still counted for ${slug}.`);
      }
    });
    return { evidence: { isolated: true, collections: [...records.keys()], apiRestart: true,
      ...(accounts ? { accounts: 2, ownershipChecked: true } : {}),
      operations: ['reject invalid', 'create', 'update', 'read after restart', 'archive', 'count'] } };
  } finally {
    if (db?.pid && db.exitCode === null && db.signalCode === null) db.kill('SIGKILL');
    await closed;
    await fs.rm(dbpath, { recursive: true, force: true, maxRetries: 4 });
  }
}

module.exports = { checkPersistence };
