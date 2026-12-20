// @ts-check
const { execFile } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { hash } = require('./snapshot');
const { hasSensitiveSource } = require('../services/sensitiveSource');

// Only the Docker client sees the host environment. Never use a project as
// the executable lookup directory, Docker config directory or bind source.
function client(args, signal = undefined, timeout = 30000) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) =>
    /^(path|systemroot|windir|home|userprofile|appdata|localappdata|tmp|temp|tmpdir)$/i.test(name)));
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted();
    const child = execFile('docker', args, { cwd: os.homedir(), windowsHide: true, shell: false,
      env, signal, timeout, killSignal: 'SIGKILL', maxBuffer: 256 * 1024, encoding: 'utf8' },
    (error, stdout, stderr) => {
      if (signal?.aborted) return reject(signal.reason);
      if (error && typeof error.code !== 'number') {
        const reason = error.code === 'ENOENT' ? 'Docker CLI is unavailable' :
          error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' ? 'Container output exceeded the limit' : 'Container process interrupted or timed out';
        return reject(new Error(reason + '. No host fallback.'));
      }
      resolve({ exit: error?.code ?? 0, stdout, stderr });
    });
    child.stdin?.end();
  });
}

async function required(args, message, signal = undefined) {
  const result = await client(args, signal);
  if (result.exit) throw new Error(message);
  return result.stdout.trim();
}

async function resolveRuntime(image, signal = undefined) {
  if (typeof image !== 'string' || !/^[a-z0-9][a-z0-9./_-]{0,160}(?::[\w.-]{1,128}|@sha256:[a-f0-9]{64})$/.test(image)) {
    throw new Error('Specify a locally installed image with an explicit tag or digest.');
  }
  const host = await required(['context','inspect','--format','{{.Endpoints.docker.Host}}'],
    'Cannot read the local Docker context.', signal);
  if (!/^(?:unix:\/\/\/[^\r\n]+|npipe:\/\/\/\/\.\/pipe\/[\w.-]+)$/.test(host)) throw new Error('Only a local Docker engine is supported.');
  const raw = await required(['--host', host, 'image','inspect',image],
    'Start a local Docker engine and install the selected image. Automatic pulls and host fallback are disabled.', signal);
  const [metadata] = JSON.parse(raw);
  if (!/^sha256:[a-f0-9]{64}$/.test(metadata?.Id) || metadata.Os !== 'linux' ||
      Object.keys(metadata.Config?.Volumes ?? {}).length || metadata.Config?.Healthcheck?.Test?.length) {
    throw new Error('Use a Linux toolchain image without volumes or background health checks.');
  }
  return { host, id: metadata.Id };
}

function containerArgs(runtime, name, input) {
  if (/[,\r\n"]/.test(input)) throw new Error('Choose a temporary directory without commas or quotes.');
  return ['run','--detach','--rm','--name',name,'--pull=never','--network=none','--read-only',
    '--user=65534:65534','--cap-drop=ALL','--security-opt=no-new-privileges:true',
    '--cpus=2','--pids-limit=160','--memory=1536m','--memory-swap=1536m','--ulimit=nofile=1024:1024',
    '--log-driver=none','--init','--no-healthcheck','--shm-size=128m',
    '--mount','type=bind,source=' + input + ',target=/input,readonly',
    '--tmpfs','/work:rw,nosuid,nodev,exec,size=512m,mode=1777',
    '--tmpfs','/tmp:rw,nosuid,nodev,exec,size=512m,mode=1777',
    '--env','HOME=/tmp','--env','CI=true','--workdir','/work',
    '--entrypoint','/bin/sh',runtime.id,'-c','exec sleep 540'];
}

async function stage(root, files) {
  await fs.mkdir(root, { mode: 0o755 });
  for (const file of files) {
    const output = path.join(root, file.path);
    await fs.mkdir(path.dirname(output), { recursive: true, mode: 0o755 });
    await fs.writeFile(output, file.content, { flag: 'wx', mode: 0o644 });
  }
}

function diagnostic(raw) {
  const clean = raw.replace(/\p{Cc}\[[\d;]*[a-z]/giu, '').replace(/[\p{Cc}\p{Cf}]/gu, c => c === '\n' ? c : ' ').trim();
  return hasSensitiveSource(clean) || /\b(?:authorization|cookie|set-cookie)\s*:\s*\S|\bbearer\s+[\w.-]{8,}/i.test(clean) ?
    '[Diagnostic withheld because it resembles a credential.]' : clean.slice(-3200);
}

async function removeContainer(prefix, name) {
  const result = await client([...prefix,'rm','--force',name]);
  if (result.exit && !/No such container/i.test(result.stderr)) {
    throw new Error('Docker could not confirm cleanup of ' + name + '. Check the local engine.');
  }
}

// All paths are validated by prepareSource and validateProfile before entry.
// Every attempt gets new tmpfs storage. No persistent volumes or host sockets.
async function runContainer(runtime, plan, profile, signal, progress = (_message) => {}, onOutput = undefined, onPreview = undefined) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'codesentinel-isolated-'));
  const input = path.join(dir, 'input');
  const config = path.join(dir, 'config');
  const name = 'sentinel-' + randomUUID();
  const prefix = ['--config', config, '--host', runtime.host];
  const checks = [];
  let started = false;
  try {
    await fs.mkdir(config);
    await fs.mkdir(input, { mode: 0o755 });
    await stage(path.join(input, 'app'), plan.files);
    await stage(path.join(input, 'checks'), profile.checks);
    const args = containerArgs(runtime, name, input);
    started = true;
    await required([...prefix, ...args], 'Could not start the restricted container. Check local engine permissions and the toolchain image.', signal);
    await required([...prefix, 'exec', name, 'cp','-R','/input/app/.','/work/'],
      'The image needs a POSIX shell, cp and sleep. Project files could not be staged.', signal);
    for (const step of profile.steps) {
      progress(step.name);
      const before = Date.now();
      const { exit, stdout, stderr } = await client([...prefix, 'exec', name, ...step.argv], signal, step.seconds * 1000);
      checks.push({ name: step.name, requirements: step.requirements, durationMs: Date.now() - before,
        exit, outputHash: hash(JSON.stringify([stdout,stderr])), status: exit ? 'failed' : 'passed' });
      if (exit) return { checks, failure: { name: step.name, exit, diagnostic: diagnostic(stdout + '\n' + stderr) } };
      // Optional in-process test observer. Profiles cannot enable it or supply output paths.
      if (onOutput) await onOutput(step.name, stdout);
    }
    // Optional local previews are never part of the diagnostic or provider input.
    // Read fixed files only on a passing attempt. Oversize images are skipped.
    if (onPreview) {
      for (const width of [390, 768, 1440]) {
        try {
          const shot = await client([...prefix,'exec',name,'base64','-w','0','/tmp/journey-' + width + '.jpg'], signal, 5000);
          if (!shot.exit) onPreview(width, shot.stdout);
        } catch { signal?.throwIfAborted(); }
      }
    }
    return { checks };
  } finally {
    try {
      if (started) await removeContainer(prefix, name);
    } finally { await fs.rm(dir, { recursive: true, force: true }); }
  }
}

module.exports = { resolveRuntime, containerArgs, runContainer, diagnostic };
