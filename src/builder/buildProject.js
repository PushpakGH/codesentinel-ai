// @ts-check
const fs = require('node:fs/promises');
const path = require('node:path');
const { planProject, restoreSpec, validateSpec, SPEC_VERSION, accountRoutes, wantsAccounts } = require('./projectSpec');
const { assessScope, scopeSummary, unsupportedFields } = require('./requirements');
const { writeTemplate } = require('./templateFiles');
const { verifyProject } = require('./runNpm');
const { checkStartup } = require('./checkStartup');
const { checkPersistence } = require('./checkPersistence');
const { createBuildReport, reportPath } = require('./buildReport');
const { reviewWorkspace } = require('../review/workspaceReview');
const { proposeRepair } = require('./buildRepair');
const { verifyRuntime } = require('./checkVisual');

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

/** @param {string} stage @param {string[]} files @param {AbortSignal} [signal] */
async function checkGeneratedSources(stage, files, signal) {
  const { summary, issues, dependencies, sources } = await reviewWorkspace(stage, { signal });
  const blocking = issues.find(issue => issue.severity === 'high' || issue.severity === 'critical');
  if (blocking) {
    const error = new Error(`${blocking.file} line ${blocking.line} — ${blocking.title}. ${blocking.description}`);
    const importIssue = blocking.type === 'dependency'
      ? { file: blocking.file, line: blocking.line, hash: blocking.sourceHash } : undefined;
    throw Object.assign(error, { importIssue });
  }
  const checked = new Set(sources.filter(item => item.status === 'complete').map(item => item.file));
  const missing = files.find(file => /\.[cm]?[jt]sx?$/.test(file) && !checked.has(file));
  if (missing || !checked.size || summary.limited || summary.partial || summary.skipped) {
    throw new Error(`Generated source analysis was incomplete${missing ? ' for ' + missing : ''}.`);
  }
  return { evidence: { modules: dependencies.modules, imports: dependencies.imports,
    warnings: issues.map(({ file, line, title }) => ({ file, line, title })) } };
}

/**
 * @typedef {ReturnType<typeof restoreSpec>} Blueprint
 * @typedef {{spec: Blueprint, source: string, planning: {requests: number, outcome?: string}, notice?: string, unknownOutput?: boolean, scope?: ReturnType<typeof assessScope>}} Plan
 * @typedef {boolean | {spec: Blueprint, testMongo?: boolean, visual?: boolean}} Approval
 * @typedef {{projectPath: string, install?: boolean, savedSpec?: unknown, prompt?: string, access?: 'private'|'local',
 *   repository?: Awaited<ReturnType<typeof import('./repositoryContext').repositoryContext>>['context'],
 *   choice?: 'auto'|'mern'|'vite-react'|'nextjs', planner?: 'template'|'ai'|'ai-repair'}} BuildRequest
 * @param {BuildRequest} request
 * @param {{signal?: AbortSignal, onProgress?: (message:string, increment:number) => void,
 *   approve?: (plan: Plan, destination: string, willInstall: boolean) => Promise<Approval>,
 *   confirmScope?: (scope: ReturnType<typeof assessScope>) => Promise<boolean>,
 *   propose?: typeof import('./projectSpec').proposeWithConfiguredProvider,
 *   saveCheckpoint?: (status:string, checkpoint:object) => Promise<void>,
 *   verify?: typeof verifyProject, startup?: typeof checkStartup, persistence?: typeof checkPersistence}} [options]
 */
async function buildProject(request, { signal, onProgress = () => {}, approve, confirmScope, propose, saveCheckpoint = async () => {},
  verify = verifyProject, startup = checkStartup, persistence = checkPersistence } = {}) {
  const report = createBuildReport();
  let stage;
  let relocated;
  let destination;
  let key;
  let reserved = false;
  /** @type {Plan} */
  let plan;
  let checkpoint;
  const save = (status, evidence = report.snapshot(status)) => saveCheckpoint(status, { ...checkpoint, report: evidence });
  const persistProgress = () => save('in-progress').catch(() => {});
  try {
    signal?.throwIfAborted();
    destination = await reservePath(request.projectPath);
    key = process.platform === 'win32' ? destination.toLowerCase() : destination;
    if (active.has(key)) throw new Error('A build is already running for this folder.');
    active.add(key);
    reserved = true;
    onProgress('Preparing project plan', 5);
    plan = await report.run('blueprint validation', () => request.savedSpec
      ? { spec: restoreSpec(request.savedSpec), source: 'checkpoint', planning: { requests: 0 } }
      : planProject({ prompt: request.prompt, choice: request.choice, planner: request.planner, repository: request.repository, access: request.access,
        title: path.basename(destination).replace(/[-_]/g, ' '), signal, propose }));
    signal?.throwIfAborted();
    if (request.access !== undefined && request.access !== plan.spec.access) throw new Error('The blueprint and requested access mode disagree.');
    const scopeFor = spec => assessScope(request.prompt, spec, wantsAccounts(request.prompt || ''), plan.unknownOutput);
    plan.scope = scopeFor(plan.spec);
    const stop = scope => ({ status: 'needs-review', success: false, scope,
      error: 'Required behavior is missing. Review scope before generating this project.', report: report.snapshot('needs-review') });
    if (plan.scope.status === 'blocked') return stop(plan.scope);
    const approval = await approve?.(structuredClone(plan), destination, request.install !== false);
    if (!approval) return { status: 'cancelled', success: false, report: report.snapshot('cancelled') };
    if (typeof approval === 'object') {
      if (approval.spec?.stack !== plan.spec.stack) throw new Error('Select a different stack at the start of a new build.');
      if (approval.spec.access !== plan.spec.access) throw new Error('Select access at the start of a new build.');
      if (unsupportedFields(approval.spec)) throw new Error('The edited blueprint contains unsupported fields.');
      const source = JSON.stringify(approval.spec) === JSON.stringify(plan.spec) ? plan.source : 'edited';
      plan = { ...plan, spec: validateSpec(approval.spec, plan.spec, plan.spec.stack), source };
    }
    const scope = scopeFor(plan.spec);
    if (scope.status === 'blocked') return stop(scope);
    const deferred = scope.status === 'review';
    if (deferred && !await confirmScope?.(structuredClone(scope))) return stop(scope);
    signal?.throwIfAborted();
    const coverage = scopeSummary(scope, deferred);
    const visual = request.install !== false && typeof approval === 'object' && approval.visual === true;
    const testMongo = Boolean(plan.spec.entities.length && request.install !== false && typeof approval === 'object' && (approval.testMongo === true || visual));
    report.approved(plan.spec, plan.source, plan.planning, testMongo, request.savedSpec ? undefined : request.repository, visual, coverage);
    checkpoint = { spec: plan.spec, projectPath: destination, templateVersion: SPEC_VERSION };
    await save('in-progress');
    signal?.throwIfAborted();
    onProgress('Staging project files', 5);
    stage = await fs.mkdtemp(path.join(path.dirname(destination), '.codesentinel-stage-'));
    const { files } = await report.run('scaffold', () => writeTemplate(stage, plan.spec, destination, coverage));
    const scan = () => checkGeneratedSources(stage, files, signal);
    // One retry per supported stage. A retry cannot recursively schedule another repair.
    const checked = async (check, action) => {
      try { await report.run(check, action); }
      catch (error) {
        signal?.throwIfAborted();
        if (!['generated sources', 'typecheck'].includes(check)) throw error;
        const repair = await proposeRepair(stage, files, check, error);
        if (!repair) throw error;
        onProgress(`Repairing ${repair.evidence.kind} in ${repair.evidence.file}`, 0);
        await report.run('automatic repair', async () => {
          await repair.apply(signal);
          return { evidence: repair.evidence };
        });
        signal?.throwIfAborted();
        if (check === 'typecheck') await report.run('generated sources', scan);
        await report.run(check, action);
      }
      await persistProgress();
    };
    onProgress('Checking generated syntax and local imports', 0);
    await checked('generated sources', scan);
    const verified = request.install !== false;
    if (verified) {
      await report.run('project verification', () => verify(stage, signal, onProgress, checked));
      signal?.throwIfAborted();
      onProgress('Starting the generated app', 10);
      relocated = await fs.mkdtemp(path.join(path.dirname(destination), '.codesentinel-startup-'));
      const moved = path.join(relocated, 'project');
      await fs.rename(stage, moved);
      stage = moved;
      await report.run('server startup', () => startup(stage, plan.spec, signal));
    } else {
      for (const check of ['npm ci', 'typecheck', 'test:contract', 'build', 'server startup']) {
        report.skipped(check, 'Install and verification were disabled.');
      }
    }
    await verifyRuntime({ root: stage, spec: plan.spec, signal, verified, testMongo, visual, report,
      onProgress, files, startup, persistence });
    signal?.throwIfAborted();
    const status = verified ? (deferred ? 'partial' : 'verified') : 'prepared';
    const evidence = report.snapshot(status);
    await fs.writeFile(path.join(stage, reportPath), JSON.stringify(evidence, null, 2) + '\n');
    files.push(reportPath);
    await requireNewFolder(destination);
    signal?.throwIfAborted();
    await fs.rename(stage, destination);
    stage = undefined;
    onProgress('Project ready', 5);
    await save(status, evidence).catch(() => {});
    return { status, success: status === 'verified', projectPath: destination, projectType: plan.spec.stack, generatedFiles: files,
      access: plan.spec.access, scope: coverage,
      routes: [...plan.spec.pages.map(page => page.route), ...plan.spec.entities.map(entity => `/${entity.slug}`),
        ...(plan.spec.access === 'private' ? accountRoutes : [])],
      database: plan.spec.entities.length ? 'mongodb' : null, planSource: plan.source, notice: plan.notice,
      report: evidence, reportPath,
      validation: { success: verified, checks: evidence.checks.filter(step => step.status === 'passed' &&
        ['npm ci', 'typecheck', 'test:contract', 'build', 'server startup', 'MongoDB persistence', 'visual verification'].includes(step.check)).map(step => step.check) },
      nextSteps: [...(verified ? [] : ['npm ci --ignore-scripts']), ...(plan.spec.entities.length ? ['Start MongoDB or set MONGODB_URI in .env'] : []), 'npm run dev'] };
  } catch (error) {
    const status = signal?.aborted ? 'cancelled' : 'failed';
    if (checkpoint && reserved) await save(status).catch(() => {});
    return { success: false, status, error: error.message, projectPath: destination, report: report.snapshot(status) };
  } finally {
    if (stage) await fs.rm(stage, { recursive: true, force: true }).catch(() => {});
    if (relocated) await fs.rmdir(relocated).catch(() => {});
    if (reserved) active.delete(key);
  }
}

module.exports = { buildProject, reservePath };
