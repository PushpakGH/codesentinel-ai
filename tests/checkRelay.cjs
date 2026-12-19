// Capture only the three bounded screenshots from the trusted trial profile.
// No generated code executes in the extension host or on the host filesystem.
const fs = require('node:fs/promises');
const path = require('node:path');
const { isolate } = require('../src/delivery/isolation');
const { runContainer } = require('../src/delivery/container');
const { parseBundle, prepareSource } = require('../src/delivery/sourcePlan');
const { profile } = require('./liveIsolation.cjs');

async function harborChecks(prompt, bundle) {
  const { profile } = await require('../src/delivery/toolchains').recommend(prepareSource(prompt, bundle));
  if (profile?.suite !== 'python-web-v1' || prompt !== require('./isolation/harbor.cjs').prompt) {
    throw new Error('Use the Harbor trial proposal with the Python web toolchain.');
  }
  // Only the additional independent trial below asserts domain coverage.
  delete profile.suite;
  for (const file of ['relayCheck.py', 'harbor.py']) {
    profile.checks.push({ path: file, content: await fs.readFile(path.join(__dirname, 'isolation', file), 'utf8') });
  }
  profile.steps.push({ name: 'Booking rules and browser journeys', argv: ['python','-I','/input/checks/harbor.py'],
    requirements: ['R1','R2','R3','R4','R5','R6'], seconds: 100 });
  return profile;
}

async function main(input, directory, trial) {
  const { prompt, bundle } = parseBundle(await fs.readFile(input, 'utf8'));
  await fs.mkdir(directory);
  const harbor = trial === '--harbor';
  const checks = harbor ? await harborChecks(prompt, bundle) : await profile(directory, true);
  const outputs = new Map();
  for (const width of [390,768,1440]) {
    const name = 'Capture ' + width;
    const file = (harbor ? 'harbor-' : 'relay-') + width + '.png';
    outputs.set(name, path.join(directory, file));
    checks.steps.push({ name, argv: ['base64','-w','0','/tmp/' + file], requirements: [], seconds: 5 });
  }
  const capture = async (name, data) => {
    if (!outputs.has(name)) return;
    const png = Buffer.from(data, 'base64');
    if (png.subarray(0,8).toString('hex') !== '89504e470d0a1a0a') throw new Error('Expected PNG');
    await fs.writeFile(outputs.get(name), png, { flag: 'wx' });
  };
  const result = await isolate(prompt, bundle, checks, {
    run: (...args) => runContainer(...args, capture), onProgress: console.log
  });
  await fs.writeFile(path.join(directory,'profile.json'), JSON.stringify(checks));
  const { report, digest } = result;
  await fs.writeFile(path.join(directory,'result.json'), JSON.stringify({ prompt, bundle, report, digest }));
  if (result.status !== 'passed') throw new Error(result.failure.diagnostic);
  console.log('Passed', digest);
}
main(...process.argv.slice(2)).catch(error => { console.error(error.message); process.exitCode = 1; });
