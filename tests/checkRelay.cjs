// Capture only bounded screenshots from the trusted trial profile.
// No generated code executes in the extension host or on the host filesystem.
const fs = require('node:fs/promises');
const path = require('node:path');
const { isolate } = require('../src/delivery/isolation');
const { runContainer } = require('../src/delivery/container');
const { parseBundle, prepareSource } = require('../src/delivery/sourcePlan');
const { profile } = require('./liveIsolation.cjs');

async function webChecks(prompt, bundle, impress, atlas) {
  const { profile } = await require('../src/delivery/toolchains').recommend(prepareSource(prompt, bundle));
  const trial = atlas ? 'atlas' : impress ? 'impress' : 'harbor';
  if (profile?.suite !== (atlas ? 'mern-v1' : 'python-web-v1') || prompt !== require('./isolation/' + trial + '.cjs').prompt) {
    throw new Error('Use the matching trial proposal and toolchain.');
  }
  // Only the additional independent trial below asserts domain coverage.
  delete profile.suite;
  for (const file of ['relayCheck.py', trial + '.py']) {
    profile.checks.push({ path: file, content: await fs.readFile(path.join(__dirname, 'isolation', file), 'utf8') });
  }
  if (atlas) profile.steps.find(s => s.name.startsWith('Build React')).seconds = 45;
  profile.steps.push({ name: atlas ? 'Expedition access and revisions' : impress ? 'Studio API and print workflow' : 'Booking rules and browser journeys',
    argv: ['python','-I','/input/checks/' + trial + '.py'],
    requirements: Array.from({ length: atlas ? 9 : impress ? 7 : 6 }, (_,i) => 'R' + (i+1)), seconds: atlas ? 75 : 100 });
  return profile;
}

async function main(input, directory, trial) {
  const { prompt, bundle } = parseBundle(await fs.readFile(input, 'utf8'));
  await fs.mkdir(directory);
  const harbor = trial === '--harbor';
  const impress = trial === '--impress';
  const atlas = trial === '--atlas';
  const checks = harbor || impress || atlas ? await webChecks(prompt, bundle, impress, atlas) : await profile(directory, true);
  const outputs = new Map();
  for (const view of atlas ? ['list-', 'detail-'] : ['']) for (const width of [390,768,1440]) {
    const name = 'Capture ' + view + width;
    const file = atlas ? 'atlas-' + view + width + '.jpg' : impress ? 'impress-' + width + '.jpg' : (harbor ? 'harbor-' : 'relay-') + width + '.png';
    outputs.set(name, path.join(directory, file));
    checks.steps.push({ name, argv: ['base64','-w','0','/tmp/' + file], requirements: [], seconds: 5 });
  }
  const capture = async (name, data) => {
    if (!outputs.has(name)) return;
    const image = Buffer.from(data, 'base64');
    const magic = impress || atlas ? 'ffd8ff' : '89504e470d0a1a0a';
    if (image.subarray(0,magic.length / 2).toString('hex') !== magic) throw new Error('Expected screenshot');
    await fs.writeFile(outputs.get(name), image, { flag: 'wx' });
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
