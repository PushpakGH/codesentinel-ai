// @ts-check
const { hash, safePath } = require('./snapshot');

// Resolve a reviewed, local subset of registry-item.json. No installation,
// script execution, URL fetching or automatic package changes during resolution.
function resolveRegistry(bundles, manifest) {
  if (!Array.isArray(bundles) || bundles.length > 24) throw new Error('Use up to 24 registry items.');
  const items = new Map();
  const files = [], sources = [], visiting = new Set(), done = new Set();
  for (const bundle of bundles) {
    const { item, license, origin } = bundle || {};
    if (typeof item?.name !== 'string' || !/^[a-z0-9][a-z0-9-]{0,79}$/.test(item.name) || items.has(item.name) ||
        !/^registry:(?:block|component|ui|lib|hook)$/.test(item.type) || typeof license !== 'string' ||
        !/^[\w .+-]{1,64}$/.test(license) || typeof origin !== 'string' || origin.length > 240 ||
        !/^(?:https:\/\/[\w./@-]+|local:[\w./-]+)$/.test(origin) ||
        !Array.isArray(item.files) || !item.files.length || !Array.isArray(bundle.requirements)) {
      throw new Error('Supply unique registry items with explicit origin, license and requirement IDs.');
    }
    items.set(item.name, bundle);
  }
  function visit(name) {
    if (done.has(name)) return;
    const bundle = items.get(name);
    if (!bundle || visiting.has(name)) throw new Error('Missing or circular local registry dependency.');
    visiting.add(name);
    const { item, origin, license, requirements } = bundle;
    const deps = item.registryDependencies ?? [];
    const packages = item.dependencies ?? [];
    if (!Array.isArray(deps) || !Array.isArray(packages) ||
        Object.keys(item).some(key => !['name','type','description','title','author','files','dependencies','registryDependencies','$schema'].includes(key))) {
      throw new Error('Registry settings, scripts, styles and unsupported fields require manual review.');
    }
    for (const dep of deps) visit(dep);
    for (const dep of packages) {
      if (typeof dep !== 'string' || !/^(@[\w-]+\/)?[\w.-]+$/.test(dep) ||
          !Object.hasOwn(manifest?.dependencies || {}, dep) ||
          !/^\d+\.\d+\.\d+$/.test(manifest.dependencies[dep])) {
        throw new Error('Declare each registry package by name with a pinned root dependency before import.');
      }
    }
    for (const file of item.files) {
      const target = file?.target ?? file?.path;
      if (!safePath(target) || !/^(?:src\/)?(?:components|hooks|lib)\/.+\.(?:[jt]sx?|css)$/.test(target)) {
        throw new Error('Review registry target paths under components, hooks or lib.');
      }
      files.push({ path: target, content: file.content, requirements, registry: name });
    }
    sources.push({ name, license, origin, sha256: hash(JSON.stringify(item)), packages, dependencies: deps });
    visiting.delete(name);
    done.add(name);
  }
  for (const key of items.keys()) visit(key);
  return { files, sources };
}

module.exports = { resolveRegistry };
