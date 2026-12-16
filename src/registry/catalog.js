const { AVAILABLE_REGISTRIES, getRegistry, getRegistryData } = require('./registryIndex');
const { listBundled } = require('./bundledComponents');
const { searchDesignBlocks, searchDesignReferences } = require('./designBlocks');

const registryIds = ['codesentinel', ...AVAILABLE_REGISTRIES.filter(item => item.supported).map(item => item.id), 'react-aria'];

async function listComponents(registry, category) {
  const buildReady = searchDesignBlocks('', { registry, limit: 100 });
  let items;
  if (registry === 'codesentinel') {
    items = [...listBundled().components, ...buildReady]
      .map(entry => ({ ...entry, category: entry.category || entry.slot,
        source: entry.slot ? 'codesentinel://builder/component-catalog' : `components/codesentinel/${entry.name}.tsx` }));
  } else if (registry === 'react-aria') {
    items = searchDesignReferences('').filter(item => item.registry === registry)
      .map(entry => ({ ...entry, category: 'data-display' }));
  } else {
    const upstream = getRegistry(registry);
    if (!upstream) throw new Error('Unknown component registry.');
    const { components } = await getRegistryData(registry);
    const renderers = new Map(buildReady.map(item => [item.upstreamName, item]));
    items = components.map(({ name, category, description, classes, tags, url }) => ({
      name, category, description, tags, url: url || upstream.website, installation: 'review-upstream',
      kind: classes ? 'class-based' : 'component-based', ...renderers.get(name)
    }));
    const listed = new Set(items.map(item => item.name));
    items.push(...buildReady.filter(item => !listed.has(item.name)).map(item => ({ ...item, category: item.slot })));
  }
  const filtered = category ? items.filter(item => item.category === category) : items;
  return { registry, totalComponents: filtered.length, categories: [...new Set(items.map(item => item.category))].filter(Boolean), components: filtered };
}

async function listAllComponents(category) {
  return Object.fromEntries(await Promise.all(registryIds.map(async id => [id, await listComponents(id, category)])));
}

async function componentContext(registry, names) {
  const { components } = await listComponents(registry);
  const matches = new Map(components.flatMap(component => component.upstreamName
    ? [[component.name, component], [component.upstreamName, component]]
    : [[component.name, component]]));
  return { registry, components: names.flatMap(name => matches.has(name) ? [matches.get(name)] : []),
    unknown: names.filter(name => !matches.has(name)) };
}

module.exports = { registryIds, listComponents, listAllComponents, componentContext };
