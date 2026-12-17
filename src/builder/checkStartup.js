const { spawn } = require('node:child_process');
const net = require('node:net');
const { once } = require('node:events');
const { setTimeout: delay } = require('node:timers/promises');
const { getNpm } = require('./runNpm');

async function reservePort() {
  const server = net.createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  return port;
}

async function checkStartup(cwd, spec, signal, { mongoUri, exercise } = {}) {
  const { node, env } = await getNpm(signal);
  const port = await reservePort();
  signal?.throwIfAborted();
  const args = {
    nextjs: ['node_modules/next/dist/bin/next', 'start', '--hostname', '127.0.0.1', '--port', String(port)],
    'vite-react': ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--strictPort', '--port', String(port)],
    mern: ['apps/api/server.ts']
  }[spec.stack];
  if (mongoUri) env.MONGODB_URI = mongoUri;
  const child = spawn(node, args, { cwd, env: { ...env, PORT: String(port) }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  const closed = new Promise(resolve => child.once('close', resolve));
  let output = '';
  let failure;
  child.on('error', error => { failure = error; });
  const append = chunk => { output = (output + chunk).slice(-1800); };
  child.stdout.on('data', append);
  child.stderr.on('data', append);
  const origin = `http://127.0.0.1:${port}`;
  const request = route => fetch(origin + route, { signal: AbortSignal.timeout(2000), redirect: 'error', headers: { Connection: 'close' } });
  try {
    let response;
    for (let attempt = 0; attempt < 80; attempt++) {
      signal?.throwIfAborted();
      if (failure || child.exitCode !== null || child.signalCode !== null) throw new Error(`Generated server exited. ${failure?.message || output}`);
      response = await request('/').catch(() => undefined);
      if (response?.ok) break;
      await delay(250, undefined, { signal });
    }
    if (!response?.ok) throw new Error(`Generated project did not serve its overview. ${output}`);
    const overview = await response.text();
    const asset = overview.match(/<script\b[^>]*\bsrc="(\/(?!\/)[^"]+\.js(?:\?[^"]*)?)"/i)?.[1];
    if (!asset) throw new Error('The overview did not include a built JavaScript asset.');
    const script = await request(asset);
    await script.body?.cancel();
    if (!script.ok || !/javascript|ecmascript/.test(script.headers.get('content-type') || '')) {
      throw new Error('The generated server did not serve the built JavaScript asset.');
    }
    if (spec.stack !== 'vite-react') {
      const health = await request('/api/health');
      if (!health.ok || (await health.json()).status !== 'ok') throw new Error('Generated API did not pass its health check.');
    }
    const routes = [...spec.pages.map(page => page.route), ...spec.entities.map(entity => `/${entity.slug}`)];
    if (spec.access === 'private') routes.push('/login', '/register');
    for (const route of routes.filter(route => route !== '/')) {
      signal?.throwIfAborted();
      const page = await request(route);
      await page.body?.cancel();
      if (!page.ok || !page.headers.get('content-type')?.includes('text/html')) {
        throw new Error(`Generated app did not serve ${route} directly (HTTP ${page.status}).`);
      }
    }
    for (const entity of spec.entities) {
      signal?.throwIfAborted();
      const invalidId = await request(`/api/${entity.slug}/invalid-id`);
      if (invalidId.status !== (spec.access === 'private' ? 401 : 400) || typeof (await invalidId.json()).error !== 'string') {
        throw new Error(`Generated records endpoint did not pass its startup check. ${output}`);
      }
    }
    if (exercise) await exercise(origin);
    return { evidence: { pagesServed: routes.length, builtJavaScriptServed: true, healthCheck: spec.stack !== 'vite-react',
      validatedRecordRoutes: spec.entities.length } };
  } finally {
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    await closed;
  }
}

module.exports = { checkStartup, reservePort };
