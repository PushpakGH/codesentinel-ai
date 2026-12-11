const { execFile, spawn } = require('node:child_process');
const path = require('node:path');
const { promisify } = require('node:util');

const execFileAsync = promisify(execFile);
const allowedEnvironment = /^(path|pathext|systemroot|windir|comspec|home|userprofile|homedrive|homepath|appdata|localappdata|temp|tmp|tmpdir|lang|lc_.+|npm_config_cache)$/i;

async function getNpm(signal) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => allowedEnvironment.test(key)));
  env.NEXT_TELEMETRY_DISABLED = '1';
  env.CI = 'true';
  const { stdout } = await execFileAsync('node', ['-p', "JSON.stringify([process.execPath, process.versions.node])"], { env, signal, windowsHide: true, timeout: 10000 });
  const [node, version] = JSON.parse(stdout);
  const [major, minor] = version.split('.').map(Number);
  if (major < 22 || major === 23 || (major === 22 && minor < 18)) throw new Error('Install Node.js 22.18 or newer on the 22.x line, or Node.js 24+.');
  return process.platform === 'win32'
    ? { node, file: node, prefix: [path.join(path.dirname(node), 'node_modules', 'npm', 'bin', 'npm-cli.js')], env }
    : { node, file: 'npm', prefix: [], env };
}

function runStep(npm, args, cwd, signal) {
  signal?.throwIfAborted();
  return new Promise((resolve, reject) => {
    const child = spawn(npm.file, [...npm.prefix, ...args], { cwd, env: npm.env, windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'], detached: process.platform !== 'win32' });
    let output = '';
    let aborted = false;
    const append = chunk => { output = (output + chunk).slice(-3500); };
    child.stderr.on('data', append);
    child.stdout.on('data', append);
    function terminate() {
      if (aborted || !child.pid) return;
      aborted = true;
      if (process.platform === 'win32') {
        execFile('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true }, error => { if (error) child.kill(); });
      } else {
        try { process.kill(-child.pid, 'SIGKILL'); } catch { child.kill(); }
      }
    }
    const timer = setTimeout(terminate, 240000);
    signal?.addEventListener('abort', terminate, { once: true });
    if (signal?.aborted) terminate();
    const cleanup = () => { clearTimeout(timer); signal?.removeEventListener('abort', terminate); };
    child.once('error', error => { cleanup(); reject(error); });
    child.once('close', code => {
      cleanup();
      if (signal?.aborted) reject(signal.reason);
      else if (aborted) reject(new Error(`npm ${args[0]} exceeded four minutes.`));
      else if (code !== 0) reject(new Error(`npm ${args.join(' ')} failed. ${output.trim()}`));
      else resolve();
    });
  });
}

async function verifyProject(cwd, signal, onProgress, runCheck = (_check, action) => action()) {
  const npm = await getNpm(signal);
  const steps = [
    ['npm ci', 'Installing locked dependencies', 25, ['ci', '--ignore-scripts', '--no-audit', '--no-fund', '--fetch-retries=1']],
    ['typecheck', 'Checking types', 15, ['run', 'typecheck']],
    ['test:contract', 'Testing generated contracts', 5, ['run', 'test:contract']],
    ['build', 'Building production output', 30, ['run', 'build']]
  ];
  for (const [check, label, increment, args] of steps) {
    onProgress(label, increment);
    await runCheck(check, () => runStep(npm, args, cwd, signal));
  }
}

module.exports = { verifyProject, getNpm, runStep };
