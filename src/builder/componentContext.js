const { blocks, pageComponents, requestedBlocks, searchDesignBlocks, searchDesignReferences, selectedLibraries } = require('../registry/designBlocks');

// Shortlist per slot, retaining already approved IDs and explicit requests.
// Only checked-in renderers are eligible. Upstream examples stay outside the ID space.
function componentContext(spec, prompt, registries = []) {
  const database = spec.entities.length > 0;
  const eligible = item => !item.contract.automatic && (database || !item.contract.requires?.database);
  const entries = searchDesignBlocks('', { limit: Infinity }).filter(eligible);
  const requested = requestedBlocks(prompt);
  const current = new Set(spec.pages.flatMap(pageComponents));
  const score = new Map(searchDesignBlocks(prompt, { style: spec.layout, limit: Infinity }).map(item => [item.name, item.score]));
  const routeMatches = {};
  const localScore = new Map();
  for (const page of spec.pages) {
    const text = [page.route, page.label, page.heading, ...page.sections.map(section => section.heading)].join(' ');
    const matches = searchDesignBlocks(text, { style: spec.layout, limit: Infinity }).filter(item => !item.kind && eligible(item));
    const priority = item => (requested.has(item.name) ? 2 : 0) + item.score +
      (page.sections.some(section => section.component === item.name) ? .4 : 0);
    matches.sort((a, b) => priority(b) - priority(a));
    const seen = new Set();
    const picks = [];
    for (const item of matches) {
      if (seen.has(item.slot)) continue;
      const sections = page.sections.filter(section => section.type === item.slot);
      if (!sections.length && item.slot !== 'hero' && item.matched.every(word => word === spec.layout)) continue;
      if (sections.length && !sections.some(section => (!section.columns || item.columns) &&
          (!item.minNodes || section.nodes?.length >= item.minNodes))) continue;
      seen.add(item.slot);
      localScore.set(item.name, Math.max(localScore.get(item.name) || 0, item.score));
      picks.push({ id: item.name, matched: item.matched.slice(0, 3) });
      if (picks.length === 3) break;
    }
    routeMatches[page.route] = picks;
  }

  function relevance(item) {
    return (requested.has(item.name) ? 2 : 0) + (score.get(item.name) || 0) + (localScore.get(item.name) || 0) * .3 +
      (registries.includes(item.registry) ? .12 : 0) + (item.tags.includes(spec.layout) ? .08 : 0) + (item.entry ? .05 : 0);
  }
  const designCatalog = {};
  const nodeCatalog = [];
  const included = new Set();
  for (const item of entries.sort((a, b) => relevance(b) - relevance(a))) {
    if (item.kind) {
      if (!nodeCatalog.some(choice => choice.kind === item.kind) || current.has(item.name) || requested.has(item.name)) {
        nodeCatalog.push({ id: item.name, kind: item.kind, use: item.description });
      }
      continue;
    }
    const list = designCatalog[item.slot] ??= [];
    if (list.length >= 2 && !current.has(item.name) && !requested.has(item.name)) continue;
    included.add(item.name);
    const { minNodes, columns } = item.contract;
    list.push({ id: item.name, use: item.description, minNodes, columns,
      ...(item.entry ? { library: item.registry, package: item.dependency } : {}) });
  }
  for (const route of Object.keys(routeMatches)) {
    routeMatches[route] = routeMatches[route].filter(item => included.has(item.id));
  }
  const automatic = selectedLibraries(spec).filter(({ block }) => block.requires).map(({ id, routes }) => ({ id, routes }));
  const designReferences = searchDesignReferences(prompt, spec.layout).slice(0, 3)
    .map(({ label, description }) => ({ name: label, idea: description }));
  return { designCatalog, nodeCatalog, routeMatches, automatic, designReferences };
}

// Keep provider-side enums consistent with the same shortlist without mutating shared schemas.
function componentSchema(schema, catalog, nodeCatalog) {
  const result = structuredClone(schema);
  const page = result.properties.pages.items.properties;
  page.hero.enum = catalog.hero.map(item => item.id);
  const section = page.sections.items.properties;
  for (let node = section.nodes.items; node; node = node.properties.children?.items) {
    node.properties.component.enum = nodeCatalog.filter(item => node.properties.kind.enum.includes(item.kind)).map(item => item.id);
    if (!catalog.metrics) node.properties.kind.enum = node.properties.kind.enum.filter(kind => kind !== 'count');
  }
  section.type.enum = Object.keys(catalog).filter(slot => slot !== 'hero');
  section.component.enum = Object.values(catalog).flat().map(item => item.id).filter(id => blocks[id].slot !== 'hero');
  return result;
}

module.exports = { componentContext, componentSchema };
