const { AVAILABLE_REGISTRIES, getRegistry, getRegistryData } = require('./registryIndex');
const { listBundled } = require('./bundledComponents');
const { searchDesignBlocks, searchDesignReferences } = require('./designBlocks');

const registryIds = ['codesentinel', ...AVAILABLE_REGISTRIES.filter(item => item.supported).map(item => item.id), 'react-aria'];

async function listComponents(registry, category) {
  let items;
  if (registry === 'codesentinel') {
    items = [...listBundled().components, ...searchDesignBlocks('', { limit: 100 })]
      .map(entry => ({ ...entry, category: entry.category || entry.slot,
        source: entry.slot ? 'codesentinel://builder/component-catalog' : `components/codesentinel/${entry.name}.tsx` }));
  } else if (registry === 'react-aria') {
    items = searchDesignReferences('').filter(item => item.registry === registry)
      .map(entry => ({ ...entry, category: 'data-display' }));
  } else {
    const upstream = getRegistry(registry);
    if (!upstream) throw new Error('Unknown component registry.');
    const { components } = await getRegistryData(registry);
    items = components.map(({ name, category, description, classes }) => ({
      name, category, description, url: upstream.website, installation: 'review-upstream',
      kind: classes ? 'class-based' : 'component-based'
    }));
  }
  const filtered = category ? items.filter(item => item.category === category) : items;
  return { registry, totalComponents: filtered.length, categories: [...new Set(items.map(item => item.category))].filter(Boolean), components: filtered };
}

async function listAllComponents(category) {
  return Object.fromEntries(await Promise.all(registryIds.map(async id => [id, await listComponents(id, category)])));
}

async function componentContext(registry, names) {
  const { components } = await listComponents(registry);
  const matches = new Map(components.map(component => [component.name, component]));
  return { registry, components: names.flatMap(name => matches.has(name) ? [matches.get(name)] : []),
    unknown: names.filter(name => !matches.has(name)) };
}

module.exports = { registryIds, listComponents, listAllComponents, componentContext };
