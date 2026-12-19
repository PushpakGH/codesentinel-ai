// Capture only the three bounded screenshots from the trusted Relay profile.
// No generated code executes in the extension host or on the host filesystem.
const fs = require('node:fs/promises');
const path = require('node:path');
const { isolate } = require('../src/delivery/isolation');
const { runContainer } = require('../src/delivery/container');
const { parseBundle } = require('../src/delivery/sourcePlan');
const { profile } = require('./liveIsolation.cjs');

async function main(input, directory) {
  const { prompt, bundle } = parseBundle(await fs.readFile(input, 'utf8'));
  await fs.mkdir(directory);
  const checks = await profile(directory, true);
  const outputs = new Map();
  for (const width of [390,768,1440]) {
    const name = 'Capture ' + width;
    const file = 'relay-' + width + '.png';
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
