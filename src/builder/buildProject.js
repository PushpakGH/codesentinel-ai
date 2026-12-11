const fs = require('node:fs/promises');
const path = require('node:path');
const { planProject, validateSpec, SPEC_VERSION, STACKS } = require('./projectSpec');
const { writeTemplate } = require('./templateFiles');
const { verifyProject } = require('./runNpm');
const { checkStartup } = require('./checkStartup');

const active = new Set();

async function reservePath(projectPath) {
  if (typeof projectPath !== 'string' || !path.isAbsolute(projectPath)) throw new Error('Select an absolute project destination.');
  const basename = path.basename(projectPath);
  if (!/^[a-z0-9][a-z0-9_-]{0,63}$/i.test(basename) || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(basename)) {
    throw new Error('Use up to 64 letters, numbers, hyphens or underscores for the new project folder.');
  }
  const parent = await fs.realpath(path.dirname(projectPath));
  const destination = path.join(parent, basename);
  await requireNewFolder(destination);
  return destination;
}

async function requireNewFolder(destination) {
  try { await fs.lstat(destination); }
  catch (error) { if (error.code === 'ENOENT') return; throw error; }
  throw new Error('Choose a new project folder. The selected path already exists.');
}

async function buildProject(request, { signal, onProgress = () => {}, approve, propose, saveCheckpoint = async () => {}, verify = verifyProject, startup = checkStartup } = {}) {
  let stage;
  let relocated;
  let destination;
  let key;
  let reserved = false;
  let plan;
  try {
    signal?.throwIfAborted();
    destination = await reservePath(request.projectPath);
    key = process.platform === 'win32' ? destination.toLowerCase() : destination;
    if (active.has(key)) throw new Error('A build is already running for this folder.');
    active.add(key);
    reserved = true;
    onProgress('Preparing project plan', 5);
    if (request.savedSpec) {
      if (request.savedSpec.version !== SPEC_VERSION || !Object.hasOwn(STACKS, request.savedSpec.stack)) throw new Error('Start a new build to use the current template version.');
      plan = { spec: validateSpec(request.savedSpec, request.savedSpec, request.savedSpec.stack), source: 'checkpoint' };
    } else {
      plan = await planProject({ ...request, title: path.basename(destination).replace(/[-_]/g, ' '), signal, propose });
    }
    signal?.throwIfAborted();
    if (!await approve?.(plan, destination, request.install !== false)) return { status: 'cancelled', success: false };
    const checkpoint = { spec: plan.spec, projectPath: destination, templateVersion: SPEC_VERSION };
    await saveCheckpoint('in-progress', checkpoint);
    signal?.throwIfAborted();
    onProgress('Staging project files', 5);
    stage = await fs.mkdtemp(path.join(path.dirname(destination), '.codesentinel-stage-'));
    const files = await writeTemplate(stage, plan.spec, destination);
    const verified = request.install !== false;
    if (verified) {
      await verify(stage, signal, onProgress);
      signal?.throwIfAborted();
      onProgress('Starting the generated app', 10);
      relocated = await fs.mkdtemp(path.join(path.dirname(destination), '.codesentinel-startup-'));
      const moved = path.join(relocated, 'project');
      await fs.rename(stage, moved);
      stage = moved;
      await startup(stage, plan.spec, signal);
    }
    signal?.throwIfAborted();
    await requireNewFolder(destination);
    await fs.rename(stage, destination);
    stage = undefined;
    onProgress('Project ready', 5);
    const status = verified ? 'verified' : 'prepared';
    await saveCheckpoint(status, checkpoint).catch(() => {});
    return { status, success: verified, projectPath: destination, projectType: plan.spec.stack, generatedFiles: files,
      routes: [...plan.spec.pages.map(page => page.route), ...(plan.spec.entity ? [`/${plan.spec.entity.slug}`] : [])],
      database: plan.spec.entity ? 'mongodb' : null, planSource: plan.source, notice: plan.notice,
      validation: { success: verified, checks: verified ? ['npm ci', 'typecheck', 'build', 'server startup'] : [] },
      nextSteps: [...(verified ? [] : ['npm ci --ignore-scripts']), ...(plan.spec.entity ? ['Start MongoDB or set MONGODB_URI in .env'] : []), 'npm run dev'] };
  } catch (error) {
    const status = signal?.aborted ? 'cancelled' : 'failed';
    if (plan && destination && reserved) await saveCheckpoint(status, { spec: plan.spec, projectPath: destination, templateVersion: SPEC_VERSION }).catch(() => {});
    return { success: false, status, error: error.message, projectPath: destination };
  } finally {
    if (stage) await fs.rm(stage, { recursive: true, force: true }).catch(() => {});
    if (relocated) await fs.rmdir(relocated).catch(() => {});
    if (reserved) active.delete(key);
  }
}

module.exports = { buildProject, reservePath };
