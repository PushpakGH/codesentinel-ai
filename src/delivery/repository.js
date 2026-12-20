// @ts-check
const { snapshot, hash } = require('./snapshot');
const { checkTargets } = require('./workspaceChange');
const { prepareSource } = require('./sourcePlan');
const { recommend } = require('./toolchains');
const { isolate } = require('./isolation');
const { resolveRuntime } = require('./container');

// Saved text only. Never mount a working tree, copy its Git metadata or
// inherit a project's node_modules, virtualenv, databases or local settings.
const include = file => !/^docs\/(?:source-plan|proposal|profile|original-run)\.json$/i.test(file) &&
  /\.(?:[cm]?js|jsx?|tsx?|html|css|svg|py|go|mod|sum|rs|toml|lock|json|txt|yaml|yml|sql|java|php|rb|csproj)$/i.test(file);

async function inventory(root, signal) {
  const state = await snapshot(root, signal, include);
  if (state.limited || state.files.length > 120) throw new Error('Choose a smaller project. Incomplete snapshots cannot run.');
  return state;
}

async function assertCurrent(root, digest, signal = undefined) {
  const state = await inventory(root, signal);
  if (state.digest !== digest) throw new Error('The saved project changed during verification. Review it again.');
  await checkTargets(root, state.files.map(f => ({ path: f.file, baseSha256: f.sha256 })));
}

async function planChange(root, prompt, bundle, signal = undefined) {
  const change = prepareSource(prompt, bundle);
  const targets = await checkTargets(root, change.files);
  if (!targets.some(f => f.content !== f.original)) throw new Error('No changed source to verify.');
  const state = await inventory(root, signal);
  const originals = await checkTargets(root, state.files.map(f => ({ path: f.file, baseSha256: f.sha256 })));
  const updates = new Map(targets.map(target => [target.path, target]));
  const ids = change.requirements.map(r => r.id);
  const baseline = { stack: bundle.stack, acceptance: bundle.acceptance, files: originals.map(f => ({
    path: f.path, content: f.original, requirements: ids
  })) };
  const candidate = structuredClone(baseline);
  for (const file of candidate.files) {
    const replacement = updates.get(file.path);
    if (!replacement) continue;
    if (replacement.original !== file.content) throw new Error('Stale edit. Review the source again.');
    file.content = replacement.content;
    updates.delete(file.path);
  }
  if (updates.size) throw new Error('A change falls outside the saved source subset.');
  const before = await recommend(prepareSource(prompt, baseline), signal);
  if (!before.profile) throw new Error(before.reason);
  if (targets.some(file => !before.profile.editable.includes(file.path))) {
    throw new Error('Verification supports application edits only. Keep tests and dependencies fixed.');
  }
  const after = await recommend(prepareSource(prompt, candidate), signal);
  if (!after.profile || hash(JSON.stringify(before.profile)) !== hash(JSON.stringify(after.profile))) {
    throw new Error('The edit changes the verification suite or component contract. Review these changes separately.');
  }
  return { prompt, baseline, candidate, profile: before.profile, digest: state.digest,
    summary: { digest: state.digest, files: state.files.map(f => f.file), excluded: state.skipped,
      changes: targets.map(f => f.path), suite: before.profile.suite, image: before.profile.image,
      checks: before.profile.steps.map(s => s.name), notes: before.notes } };
}

async function verifyChange(root, change, { signal = undefined, resolve = resolveRuntime,
  run = undefined, onProgress = (_message) => {} } = {}) {
  const { digest, prompt, baseline, candidate, profile, summary } = change;
  await assertCurrent(root, digest, signal);
  const runtime = await resolve(profile.image, signal);
  const check = (bundle, title) => isolate(prompt, bundle, profile, { signal, run,
    resolve: async () => runtime, onProgress: message => onProgress(title + ' · ' + message) });
  const original = await check(baseline, 'Saved project');
  const changed = original.status === 'passed' ? await check(candidate, 'Proposed edit') : undefined;
  await assertCurrent(root, digest, signal);
  const status = !changed ? 'baseline-failed' : changed.status === 'passed' ? 'change-passed' : 'change-failed';
  return { status, summary, baseline: original.report, candidate: changed?.report,
    failedCheck: (changed ?? original).failure?.name };
}

module.exports = { planChange, verifyChange, assertCurrent };
