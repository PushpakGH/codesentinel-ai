// @ts-check
const path = require('node:path');
const fs = require('node:fs/promises');
const { readSource } = require('../review/sources');
const { shortlist } = require('./kit');
const { readOperation, serve, scopeChange } = require('./operations');
const { parseBundle, prepareSource, publishSource, sourceLimit } = require('./sourcePlan');
const { verify, checkReceipt } = require('./verify');

/** @param {string[]} argv */
async function main(argv) {
  const [action, target, ...args] = argv;
  if (action === 'scope') return scopeChange(target);
  if (!target) throw new Error('Specify a project directory, source proposal or brief.');
  const directory = path.resolve(target);
  if (action === 'mcp') { await serve(directory); return; }
  if (action === 'search') return shortlist(JSON.parse(await readSource(directory, 8 * 1024 * 1024)), args.join(' '));
  if (action === 'inspect') return readOperation('inspect_project', { query: args.join(' ') }, directory);
  if (action === 'verify-change' && args.length === 1) {
    const { planChange, verifyChange } = require('./repository');
    const { prompt, bundle } = parseBundle(await readSource(path.resolve(args[0]), sourceLimit));
    const controller = new AbortController();
    const cancel = () => controller.abort();
    process.once('SIGINT', cancel);
    try {
      const change = await planChange(directory, prompt, bundle, controller.signal);
      const result = await verifyChange(directory, change, { signal: controller.signal,
        onProgress: msg => process.stderr.write(msg + '\n') });
      if (result.status !== 'change-passed') process.exitCode = 1;
      return result;
    } finally { process.off('SIGINT', cancel); }
  }
  if (action === 'environment') {
    const { prompt, bundle } = parseBundle(await readSource(directory, sourceLimit));
    return require('./environments').environment(prepareSource(prompt, bundle)) || { packages: {} };
  }
  if (action === 'profile') {
    if (args.length > 1) throw new Error('Use profile PROPOSAL [OUTPUT].');
    const { prompt, bundle } = parseBundle(await readSource(directory, sourceLimit));
    const selection = await require('./toolchains').recommend(prepareSource(prompt, bundle));
    if (args.length) {
      if (!selection.profile) throw new Error(selection.reason);
      await fs.writeFile(path.resolve(args[0]), JSON.stringify(selection.profile, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
    }
    return selection;
  }
  if (action === 'isolate') {
    const [profilePath, reportPath, flag, model] = args;
    if (!reportPath || !(args.length === 2 || (args.length === 4 && flag === '--repair' && model))) {
      throw new Error('Use isolate PROPOSAL auto|PROFILE RESULT [--repair LOCAL_MODEL:TAG].');
    }
    const { prompt, bundle } = parseBundle(await readSource(directory, sourceLimit));
    const controller = new AbortController();
    const cancel = () => controller.abort();
    process.once('SIGINT', cancel);
    try {
      let profile;
      if (profilePath === 'auto') {
        const selection = await require('./toolchains').recommend(prepareSource(prompt, bundle), controller.signal);
        if (!selection.profile) throw new Error(selection.reason + ' Supply a trusted JSON profile.');
        profile = selection.profile;
        process.stderr.write([profile.suite + ' · ' + profile.image, ...selection.notes,
          'Automatic checks leave individual requirements unverified.'].join('\n') + '\n');
      } else profile = parseBundle(await readSource(path.resolve(profilePath), sourceLimit));
      const writer = model ? await require('./offlineModel').localWriter(model, controller.signal) : undefined;
      const result = await require('./isolation').isolate(prompt, bundle, profile, {
        writer, signal: controller.signal, maxRepairs: writer ? 2 : 0, onProgress: msg => process.stderr.write(msg + '\n')
      });
      const { report, status, failure } = result;
      await fs.writeFile(path.resolve(reportPath), JSON.stringify({ prompt, bundle: result.bundle, report, digest: result.digest }) + '\n',
        { flag: 'wx', mode: 0o600 });
      if (status !== 'passed') process.exitCode = 1;
      return { report, failure };
    } finally {
      process.off('SIGINT', cancel);
    }
  }
  if (action === 'check' && args.length === 1) {
    const result = await checkReceipt(directory, parseBundle(await readSource(path.resolve(args[0]), sourceLimit)));
    if (!result.current || result.recorded !== 'passed') process.exitCode = 1;
    return result;
  }
  if (action === 'verify' && args[1] === '--') {
    const check = await verify(directory, args[0], args.slice(2));
    if (check.status !== 'passed') process.exitCode = 1;
    return check;
  }
  if (action === 'preview' || action === 'create') {
    const { prompt, bundle } = parseBundle(await readSource(directory, sourceLimit));
    if (action === 'preview') return prepareSource(prompt, bundle);
    if (args.length === 2) return publishSource(prompt, bundle, path.resolve(args[0]), args[1]);
  }
  throw new Error('Use inspect DIR, scope BRIEF, mcp DIR, search KIT QUERY, preview FILE, environment FILE, profile FILE [OUTPUT], isolate FILE auto|PROFILE RESULT [--repair MODEL:TAG], verify-change DIR FILE, create FILE DESTINATION DIGEST, check DIR RECEIPT or verify DIR R1 -- EXECUTABLE ARGS...');
}

if (require.main === module) {
  main(process.argv.slice(2)).then(value => {
    if (value) process.stdout.write(JSON.stringify(value, null, 2) + '\n');
  }).catch(error => { process.stderr.write(error.message + '\n'); process.exitCode = 1; });
}
module.exports = { main };
