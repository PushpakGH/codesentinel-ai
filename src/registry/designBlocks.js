const blocks = {
  'editorial-lead': { slot: 'hero', label: 'Editorial lead', description: 'Readable long-form introduction with a strong type scale and a ruled edge.', tags: ['editorial', 'publication', 'portfolio', 'museum', 'content'] },
  'split-canvas': { slot: 'hero', label: 'Split canvas', description: 'An asymmetric introduction and a layered abstract scene for a studio or launch.', tags: ['studio', 'creative', 'launch', 'brand', 'portfolio', 'art'] },
  'command-header': { slot: 'hero', label: 'Command header', description: 'Compact overview with a clear action and room for real operational data.', tags: ['workspace', 'dashboard', 'inventory', 'tasks', 'admin', 'operations'] },
  'poster': { slot: 'hero', label: 'Poster', description: 'Large display type and an offset accent panel suited to a public event or campaign.', tags: ['event', 'festival', 'launch', 'campaign', 'bold'] },
  'feature-matrix': { slot: 'features', label: 'Feature matrix', description: 'Even columns for comparing equally important features.', tags: ['features', 'products', 'workspace', 'comparison'] },
  'bento': { slot: 'features', label: 'Bento grid', description: 'A featured item spanning two columns followed by supporting cards.', tags: ['features', 'studio', 'creative', 'portfolio', 'launch', 'bento'] },
  'feature-ledger': { slot: 'features', label: 'Feature ledger', description: 'Ruled two-column rows for editorial explanations and service details.', tags: ['features', 'editorial', 'services', 'museum', 'content'] },
  'timeline': { slot: 'steps', label: 'Timeline', description: 'An ordered vertical sequence for a genuine workflow or travel itinerary.', tags: ['steps', 'workflow', 'schedule', 'process', 'timeline'] },
  'milestone-grid': { slot: 'steps', label: 'Milestone grid', description: 'Parallel numbered cards for a short sequence.', tags: ['steps', 'launch', 'studio', 'onboarding'] },
  'disclosure-stack': { slot: 'faq', label: 'Stacked FAQ', description: 'A simple keyboard-operable list of disclosures.', tags: ['faq', 'help', 'workspace', 'questions'] },
  'disclosure-index': { slot: 'faq', label: 'Indexed FAQ', description: 'A side heading and ruled disclosures for a content-heavy help area.', tags: ['faq', 'editorial', 'studio', 'questions', 'support'] },
  'metric-strip': { slot: 'metrics', label: 'Metric strip', description: 'A compact row of live counts linked to their records.', tags: ['metrics', 'workspace', 'dashboard', 'admin', 'inventory'] },
  'metric-shelf': { slot: 'metrics', label: 'Metric shelf', description: 'Individual live count cards with more space for emphasis.', tags: ['metrics', 'studio', 'data', 'dashboard'] },
  'canvas-grid': { slot: 'composition', label: 'Modular canvas', description: 'Compose content, links, disclosures, or live counts into a responsive multi-column section.', tags: ['custom', 'composition', 'modular', 'grid', 'dashboard', 'bento'] },
  'canvas-stack': { slot: 'composition', label: 'Story stack', description: 'Build a sequential section using independently styled groups and content.', tags: ['custom', 'composition', 'story', 'editorial', 'process'] },
  'daisyui-card': {
    slot: 'features', label: 'daisyUI Cards', registry: 'daisyui', upstreamName: 'card', license: 'MIT',
    url: 'https://daisyui.com/components/card/', entry: 'DaisyCards', dependency: 'daisyui',
    description: 'Group services, resources or offerings in responsive cards with individual titles and summaries.',
    tags: ['features', 'cards', 'services', 'offerings', 'resources', 'catalog', 'grid']
  },
  'daisyui-steps': {
    slot: 'steps', label: 'daisyUI Steps', registry: 'daisyui', upstreamName: 'steps', license: 'MIT',
    url: 'https://daisyui.com/components/steps/', entry: 'DaisySteps', dependency: 'daisyui',
    description: 'Show an ordered workflow with numbered, connected steps and a description for each task.',
    tags: ['steps', 'sequence', 'onboarding', 'process', 'workflow', 'guide']
  },
  'shadcn-accordion': {
    slot: 'faq', label: 'shadcn Accordion', registry: 'shadcn', upstreamName: 'accordion', license: 'MIT',
    url: 'https://ui.shadcn.com/docs/components/radix/accordion', entry: 'ShadcnAccordion', dependency: '@radix-ui/react-accordion',
    description: 'Show concise answers in a keyboard-operable accordion, with one open answer at a time.',
    tags: ['faq', 'help', 'accordion', 'disclosure', 'questions', 'support']
  },
  'base-ui-tabs': {
    slot: 'composition', label: 'Base UI Tabs', registry: 'base-ui', upstreamName: 'tabs', license: 'MIT', minNodes: 2,
    url: 'https://base-ui.com/react/components/tabs', entry: 'BaseTabs', dependency: '@base-ui/react',
    description: 'Use two or more titled groups as tabs for related tasks, links, or live data within one workspace section.',
    tags: ['composition', 'tabs', 'workspace', 'dashboard', 'navigation', 'switcher', 'grouped']
  }
};

const palettes = {
  sage: { label: 'Sage', canvas: '#f3f6ef', panel: '#ffffff', ink: '#172d29', muted: '#4b625a', accent: '#145c4d', line: '#ccd9cf', effect: '#97c69c', error: '#922c28' },
  parchment: { label: 'Parchment', canvas: '#fbf2e3', panel: '#fff9f0', ink: '#2a221e', muted: '#6c5146', accent: '#893e20', line: '#e3cdb8', effect: '#eda869', error: '#922c28' },
  midnight: { label: 'Midnight', canvas: '#121526', panel: '#1c2238', ink: '#edf1ff', muted: '#bbc6e7', accent: '#c4c7ff', line: '#414b6a', effect: '#826dff', error: '#ffc1b8' },
  cobalt: { label: 'Cobalt', canvas: '#edf4ff', panel: '#f9fbff', ink: '#101f44', muted: '#40557f', accent: '#2548ae', line: '#bed0ed', effect: '#91b5ff', error: '#922c28' },
  graphite: { label: 'Graphite', canvas: '#151716', panel: '#222624', ink: '#f8f8f1', muted: '#c4cbc3', accent: '#e3ec8a', line: '#4d5651', effect: '#779959', error: '#ffc1b8' }
};

// Node adapters render one part of a composition. The host owns all code, data and routes.
const nodeAdapters = {
  'base-ui-accordion': {
    slot: 'node', kind: 'group', label: 'Base UI Accordion', registry: 'base-ui', upstreamName: 'accordion',
    entry: 'BaseGroup', dependency: '@base-ui/react', license: 'MIT', url: 'https://base-ui.com/react/components/accordion',
    description: 'Expand a titled group of related actions, help or record links.',
    intents: ['collapsible group', 'expandable checklist', 'expandable guide', 'collapsible panel'],
    tags: ['accordion', 'group', 'expand', 'collapsible', 'workflow']
  },
  'base-ui-popover': {
    slot: 'node', kind: 'disclosure', label: 'Base UI Popover', registry: 'base-ui', upstreamName: 'popover',
    entry: 'BaseHelp', dependency: '@base-ui/react', license: 'MIT', url: 'https://base-ui.com/react/components/popover',
    description: 'Open contextual help beside its trigger without navigating away.',
    intents: ['contextual help', 'popover', 'help popup'],
    tags: ['popover', 'help', 'definition', 'contextual', 'hint']
  },
  'daisyui-alert': {
    slot: 'node', kind: 'copy', label: 'daisyUI Alert', registry: 'daisyui', upstreamName: 'alert',
    entry: 'DaisyNotice', dependency: 'daisyui', license: 'MIT', url: 'https://daisyui.com/components/alert/',
    description: 'Highlight a short instruction or notice beside the task it applies to.',
    intents: ['callout', 'onboarding notice', 'instruction banner'],
    tags: ['notice', 'alert', 'instruction', 'callout']
  },
  'daisyui-stat': {
    slot: 'node', kind: 'count', label: 'daisyUI Stat', registry: 'daisyui', upstreamName: 'stat',
    entry: 'DaisyStat', dependency: 'daisyui', license: 'MIT', url: 'https://daisyui.com/components/stat/',
    description: 'Show the live count of an approved collection and link to the records.',
    intents: ['live stats', 'live counts', 'live statistics', 'kpi cards'],
    tags: ['stat', 'stats', 'count', 'kpi', 'dashboard', 'totals']
  }
};

function compositionNodes(nodes = []) {
  return nodes.flatMap(node => [node, ...compositionNodes(node.children)]);
}

function pageComponents(page) {
  return [page.hero, ...page.sections.flatMap(section =>
    [section.component, ...compositionNodes(section.nodes).map(node => node.component)])].filter(Boolean);
}

// Feature adapters belong to generated routes. They cannot be inserted as page sections.
const adapters = { ...blocks, ...nodeAdapters,
  'base-ui-field': {
    slot: 'account', label: 'Base UI Field', registry: 'base-ui', upstreamName: 'field', license: 'MIT',
    url: 'https://base-ui.com/react/components/field', entry: 'Account', dependency: '@base-ui/react',
    requires: { access: 'private' }, routes: ['/login', '/register'],
    description: 'Linked labels, inputs and password guidance. Automatically included with private accounts.',
    tags: ['field', 'forms', 'login', 'signup', 'registration', 'password', 'authentication']
  }
};
const slots = [...new Set(Object.values(adapters).map(item => item.slot))];

function selectedLibraries(spec) {
  return Object.entries(adapters).flatMap(([id, block]) => {
    if (!block.entry) return [];
    const routes = block.requires ? (spec.access === block.requires.access ? block.routes : []) :
      spec.pages.filter(page => pageComponents(page).includes(id)).map(page => page.route);
    return routes.length ? [{ id, block, routes }] : [];
  });
}
const defaultBlocks = { hero: 'command-header', features: 'feature-matrix', steps: 'timeline', faq: 'disclosure-stack', metrics: 'metric-strip', composition: 'canvas-grid' };
const fontChoices = ['modern', 'editorial', 'technical'];
const spacingChoices = ['compact', 'balanced', 'spacious'];
const radiusChoices = ['crisp', 'soft', 'round'];
const navigationChoices = ['top', 'rail'];
const motionChoices = ['none', 'subtle'];
const columnBlocks = ['bento', 'daisyui-card', 'feature-matrix', 'milestone-grid', 'metric-strip', 'metric-shelf', 'canvas-grid'];
const supportsColumns = id => columnBlocks.includes(id);
const references = [
  { name: 'dashboard-01', registry: 'shadcn', label: 'Dashboard block', description: 'Compose navigation and data views around the records people use most.',
    tags: ['workspace', 'dashboard', 'table', 'inventory', 'sidebar'], url: 'https://ui.shadcn.com/blocks', license: 'MIT' },
  { name: 'data-table', registry: 'react-aria', label: 'React Aria Table', description: 'Interactive tabular records with directional navigation, sorting, and selection.',
    tags: ['table', 'records', 'inventory', 'dashboard', 'sorting'], url: 'https://react-aria.adobe.com/Table', license: 'Apache-2.0' }
];

const compare = (a, b) => b.score - a.score || a.name.localeCompare(b.name);

function rank(query, entries, style) {
  const phrase = String(query || '').toLowerCase().trim();
  const words = new Set(phrase.match(/[a-z]+/g) || []);
  const nameQuery = phrase.replace(/\s+/g, '-');
  return entries.map(entry => {
    const keywords = new Set([entry.slot, entry.registry, entry.upstreamName, ...entry.tags, ...entry.label.toLowerCase().split(' ')]);
    const matched = [...words].filter(word => keywords.has(word));
    const matches = matched.length;
    const exact = nameQuery === entry.name || nameQuery === entry.upstreamName;
    const score = exact ? 1 : Math.min(.94, matches * .23 + (entry.tags.includes(style) ? .12 : 0));
    return { ...entry, matched, score: matches || exact ? score : 0 };
  }).filter(entry => !phrase || entry.score > 0).sort(compare);
}

function componentContract(id) {
  const block = adapters[id];
  if (block.kind) return { target: 'node.component', kind: block.kind, type: 'composition',
    ...(block.kind === 'count' ? { requires: { database: true } } : {}) };
  if (block.requires) return { automatic: true, requires: block.requires, routes: block.routes };
  if (block.slot === 'hero') return { target: 'page.hero' };
  const type = block.slot;
  const content = type === 'composition' ? 'nodes' : type === 'metrics' ? 'collections' : 'items';
  return { target: 'section.component', type, content,
    ...(type === 'metrics' ? { requires: { database: true } } : {}),
    ...(block.minNodes ? { minNodes: block.minNodes } : {}),
    ...(supportsColumns(id) ? { columns: [2, 3, 4] } : {}) };
}

function searchDesignBlocks(query, { slot, style, registry, limit = 12 } = {}) {
  const entries = Object.entries(adapters)
    .filter(([, entry]) => !slot || entry.slot === slot)
    .map(([name, entry]) => ({ name, registry: 'codesentinel', license: 'MIT', ...entry,
      contract: componentContract(name), columns: supportsColumns(name), installation: 'project-builder' }));
  return rank(query, registry ? entries.filter(entry => entry.registry === registry) : entries, style).slice(0, limit);
}

function searchDesignReferences(query, style) {
  return rank(query, references, style).map(entry => ({ ...entry, installation: 'review-upstream' }));
}

function componentFits(name, slot) {
  return typeof name === 'string' && Object.hasOwn(blocks, name) && blocks[name].slot === slot;
}

function requestedBlocks(prompt) {
  const normalize = text => ' ' + text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() + ' ';
  const phrase = normalize(prompt);
  return new Set(Object.entries({ ...blocks, ...nodeAdapters }).filter(([id, item]) =>
    phrase.includes(normalize(id)) || (item.registry && phrase.includes(normalize(item.label)))).map(([id]) => id));
}

// Respect explicit choices. Fill open slots from the same compatible set used by Design Review.
function suggestSection(section, prompt) {
  const slot = section.type;
  const matches = searchDesignBlocks(`${prompt} ${section.heading} ${slot}`, { slot })
    .filter(item => (!section.columns || item.columns) && (!item.minNodes || section.nodes?.length >= item.minNodes));
  const requested = requestedBlocks(prompt);
  const explicit = matches.find(item => requested.has(item.name));
  if (explicit) return explicit.name;
  if (slot === 'composition' && !/\b(?:tabs?|tabbed|switcher)\b/i.test(`${prompt} ${section.heading}`)) return defaultBlocks.composition;
  matches.sort((a, b) => b.score - a.score || Number(!!b.entry) - Number(!!a.entry));
  return matches[0]?.name ?? defaultBlocks[slot];
}

function recommendDesign(prompt, layout, hasDatabase) {
  const defaults = {
    editorial: { palette: 'parchment', typography: 'editorial', navigation: 'top', hero: 'editorial-lead' },
    studio: { palette: 'midnight', typography: 'modern', navigation: 'top', hero: 'split-canvas' },
    workspace: { palette: 'sage', typography: 'modern', navigation: 'rail', hero: 'command-header' }
  }[layout];
  const palette = /\b(?:dark|terminal|mono(?:chrome)?)\b/i.test(prompt) ? 'graphite'
    : /\b(?:cobalt|blue)\b/i.test(prompt) ? 'cobalt' : defaults.palette;
  const hero = /\b(?:festival|campaign|poster)\b/i.test(prompt) && !hasDatabase ? 'poster' : defaults.hero;
  const design = { palette, typography: defaults.typography, spacing: hasDatabase ? 'compact' : 'balanced',
    radius: hasDatabase ? 'soft' : 'crisp', navigation: defaults.navigation, motion: hasDatabase ? 'none' : 'subtle' };
  return { design, hero };
}

module.exports = { blocks, adapters, nodeAdapters, compositionNodes, pageComponents, selectedLibraries, requestedBlocks, palettes, slots, defaultBlocks, fontChoices, spacingChoices, radiusChoices, navigationChoices,
  motionChoices, componentFits, recommendDesign, searchDesignBlocks, searchDesignReferences, suggestSection, supportsColumns };
