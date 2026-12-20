const fs = require('node:fs');
const path = require('node:path');
const modules = '/opt/deps/node_modules';
for (const [name, version] of Object.entries(require('./pins.json'))) {
  const info = JSON.parse(fs.readFileSync(path.join(modules, name, 'package.json'), 'utf8'));
  if (info.name !== name || info.version !== version) throw new Error('Environment mismatch for ' + name);
}
fs.symlinkSync(modules, '/work/node_modules', 'dir');
