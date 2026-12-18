// @ts-check
const path = require('node:path');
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
  throw new Error('Use inspect DIR, scope BRIEF, mcp DIR, search KIT QUERY, preview FILE, create FILE DESTINATION DIGEST, check DIR RECEIPT or verify DIR R1 -- EXECUTABLE ARGS...');
}

if (require.main === module) {
  main(process.argv.slice(2)).then(value => {
    if (value) process.stdout.write(JSON.stringify(value, null, 2) + '\n');
  }).catch(error => { process.stderr.write(error.message + '\n'); process.exitCode = 1; });
}
module.exports = { main };
