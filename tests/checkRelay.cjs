// Capture only the three bounded screenshots from the trusted trial profile.
// No generated code executes in the extension host or on the host filesystem.
const fs = require('node:fs/promises');
const path = require('node:path');
const { isolate } = require('../src/delivery/isolation');
const { runContainer } = require('../src/delivery/container');
const { parseBundle, prepareSource } = require('../src/delivery/sourcePlan');
const { profile } = require('./liveIsolation.cjs');

async function webChecks(prompt, bundle, impress) {
  const { profile } = await require('../src/delivery/toolchains').recommend(prepareSource(prompt, bundle));
  const trial = impress ? 'impress' : 'harbor';
  if (profile?.suite !== 'python-web-v1' || prompt !== require('./isolation/' + trial + '.cjs').prompt) {
    throw new Error('Use the matching trial proposal with the Python web toolchain.');
  }
  // Only the additional independent trial below asserts domain coverage.
  delete profile.suite;
  for (const file of ['relayCheck.py', trial + '.py']) {
    profile.checks.push({ path: file, content: await fs.readFile(path.join(__dirname, 'isolation', file), 'utf8') });
  }
  profile.steps.push({ name: impress ? 'Studio API and print workflow' : 'Booking rules and browser journeys',
    argv: ['python','-I','/input/checks/' + trial + '.py'],
    requirements: Array.from({ length: impress ? 7 : 6 }, (_,i) => 'R' + (i+1)), seconds: 100 });
  return profile;
}

async function main(input, directory, trial) {
  const { prompt, bundle } = parseBundle(await fs.readFile(input, 'utf8'));
  await fs.mkdir(directory);
  const harbor = trial === '--harbor';
  const impress = trial === '--impress';
  const checks = harbor || impress ? await webChecks(prompt, bundle, impress) : await profile(directory, true);
  const outputs = new Map();
  for (const width of [390,768,1440]) {
    const name = 'Capture ' + width;
    const file = impress ? 'impress-' + width + '.jpg' : (harbor ? 'harbor-' : 'relay-') + width + '.png';
    outputs.set(name, path.join(directory, file));
    checks.steps.push({ name, argv: ['base64','-w','0','/tmp/' + file], requirements: [], seconds: 5 });
  }
  const capture = async (name, data) => {
    if (!outputs.has(name)) return;
    const image = Buffer.from(data, 'base64');
    const magic = impress ? 'ffd8ff' : '89504e470d0a1a0a';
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
