// Use the trusted Vite API, independent of app build commands and config files.
const fs = require('node:fs');
const crypto = require('node:crypto');
const { components } = require('./journey.json');
async function main() {
  const { build } = await import('/opt/deps/node_modules/vite/dist/node/index.js');
  const registered = components.filter(asset => asset.react);
  for (const asset of registered) {
    const digest = crypto.createHash('sha256').update(fs.readFileSync(asset.path)).digest('hex');
    if (asset.digest !== digest) throw Error('Registry digest mismatch: ' + asset.path);
  }
  const result = await build({ configFile:false, envFile:false, publicDir:false, logLevel:'warn' });
  const chunks = [result].flat().flatMap(output => output.output).filter(entry => entry.type === 'chunk');
  for (const { path } of registered) {
    if (!chunks.some(chunk => Object.hasOwn(chunk.modules, '/work/' + path))) {
      throw Error('Missing registry import in production bundle: ' + path);
    }
  }
}
main().catch(error => { console.error(String(error.message).slice(0,1800)); process.exitCode=1; });
