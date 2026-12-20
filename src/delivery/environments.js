// @ts-check
const { hash } = require('./snapshot');

// Exact direct dependencies select a local environment. Project files never
// select registry URLs, installer commands, Docker arguments or credentials.
function environment(plan) {
  const requirements = plan.files.find(f => f.path === 'requirements.txt');
  const pkg = plan.files.find(f => f.path === 'package.json');
  if (requirements && pkg) throw new Error('Mixed Python and Node dependencies require an explicit profile.');
  const pins = new Map();
  const add = (name, version) => {
    if (typeof version !== 'string' || !/^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(version) ||
        pins.has(name) || pins.size >= 48) throw new Error('Use distinct direct dependencies with exact x.y.z versions.');
    pins.set(name, version);
  };
  const kind = requirements ? 'python' : 'node';
  if (requirements) {
    for (const line of requirements.content.split(/\r?\n/)) {
      const text = line.trim();
      if (!text || text.startsWith('#')) continue;
      const pair = /^([A-Za-z0-9][A-Za-z0-9._-]{0,79})==(\S+)$/.exec(text);
      if (!pair) throw new Error('Only exact Python pins are eligible for automatic environments.');
      add(pair[1].toLowerCase().replace(/[-_.]+/g, '-'), pair[2]);
    }
  } else if (pkg) {
    const manifest = JSON.parse(pkg.content);
    if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest) || manifest.workspaces ||
        manifest.optionalDependencies || manifest.peerDependencies) throw new Error('Unsupported Node manifest. Choose a profile.');
    for (const group of [manifest.dependencies, manifest.devDependencies]) {
      if (group === undefined) continue;
      if (!group || typeof group !== 'object' || Array.isArray(group)) throw new Error('Invalid Node dependency map.');
      for (const [name, version] of Object.entries(group)) {
        if (!/^(?:@[a-z0-9][a-z0-9_-]{0,63}\/)?[a-z0-9][a-z0-9._-]{0,79}$/.test(name)) throw new Error('Invalid Node dependency name.');
        add(name, version);
      }
    }
  }
  if (!pins.size) return null;
  const packages = Object.fromEntries([...pins].sort(([a],[b]) => a < b ? -1 : a > b ? 1 : 0));
  const locks = plan.files.filter(f => /^(?:package-lock\.json|pnpm-lock\.yaml|yarn\.lock|requirements\.lock)$/.test(f.path))
    .map(f => f.path + ':' + f.sha256).sort();
  const digest = hash(JSON.stringify({ kind, packages, locks }));
  const mern = require('./mern');
  if (kind === 'node' && mern.matches(packages, locks)) {
    return { image: mern.image, kind, packages, digest, setup:'Build codesentinel-mern:1 from src/delivery/checks/mern on the Python web image.' };
  }
  const flask = kind === 'python' && !locks.length && pins.size === 1 && pins.get('flask') === '3.1.3';
  const image = flask ? 'codesentinel-flask-web:3.1.3' : 'codesentinel-' + kind + '-deps:' + digest.slice(0,24);
  return { image, kind, packages, digest, setup: flask ?
    'Build src/delivery/checks/flask.Dockerfile from stdin on codesentinel-python-web:1.' :
    kind === 'node' ? 'Prepare the trusted Linux image with Node and packages in /opt/deps/node_modules.' :
      'Prepare the trusted Python web image with these packages installed.' };
}

module.exports = { environment };
