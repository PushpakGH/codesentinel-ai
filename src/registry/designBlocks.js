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
  'canvas-stack': { slot: 'composition', label: 'Story stack', description: 'Build a sequential section using independently styled groups and content.', tags: ['custom', 'composition', 'story', 'editorial', 'process'] }
};

const palettes = {
  sage: { label: 'Sage', canvas: '#f3f6ef', panel: '#ffffff', ink: '#172d29', muted: '#4b625a', accent: '#145c4d', line: '#ccd9cf', effect: '#97c69c', error: '#922c28' },
  parchment: { label: 'Parchment', canvas: '#fbf2e3', panel: '#fff9f0', ink: '#2a221e', muted: '#6c5146', accent: '#893e20', line: '#e3cdb8', effect: '#eda869', error: '#922c28' },
  midnight: { label: 'Midnight', canvas: '#121526', panel: '#1c2238', ink: '#edf1ff', muted: '#bbc6e7', accent: '#c4c7ff', line: '#414b6a', effect: '#826dff', error: '#ffc1b8' },
  cobalt: { label: 'Cobalt', canvas: '#edf4ff', panel: '#f9fbff', ink: '#101f44', muted: '#40557f', accent: '#2548ae', line: '#bed0ed', effect: '#91b5ff', error: '#922c28' },
  graphite: { label: 'Graphite', canvas: '#151716', panel: '#222624', ink: '#f8f8f1', muted: '#c4cbc3', accent: '#e3ec8a', line: '#4d5651', effect: '#779959', error: '#ffc1b8' }
};

const slots = ['hero', 'features', 'steps', 'faq', 'metrics', 'composition'];
const defaultBlocks = { hero: 'command-header', features: 'feature-matrix', steps: 'timeline', faq: 'disclosure-stack', metrics: 'metric-strip', composition: 'canvas-grid' };
const fontChoices = ['modern', 'editorial', 'technical'];
const spacingChoices = ['compact', 'balanced', 'spacious'];
const radiusChoices = ['crisp', 'soft', 'round'];
const navigationChoices = ['top', 'rail'];
const motionChoices = ['none', 'subtle'];
const columnBlocks = ['bento', 'feature-matrix', 'milestone-grid', 'metric-strip', 'metric-shelf', 'canvas-grid'];
const supportsColumns = id => columnBlocks.includes(id);
const references = [
  { name: 'dashboard-01', registry: 'shadcn', label: 'Dashboard block', description: 'Compose navigation and data views around the records people use most.',
    tags: ['workspace', 'dashboard', 'table', 'inventory', 'sidebar'], url: 'https://ui.shadcn.com/blocks', license: 'MIT' },
  { name: 'accordion', registry: 'shadcn', label: 'Accordion', description: 'Organize related disclosures for help and FAQs with clear keyboard interaction.',
    tags: ['faq', 'help', 'disclosure', 'questions'], url: 'https://ui.shadcn.com/docs/components/accordion', license: 'MIT' },
  { name: 'data-table', registry: 'react-aria', label: 'React Aria Table', description: 'Interactive tabular records with directional navigation, sorting, and selection.',
    tags: ['table', 'records', 'inventory', 'dashboard', 'sorting'], url: 'https://react-aria.adobe.com/Table', license: 'Apache-2.0' }
];

const compare = (a, b) => b.score - a.score || a.name.localeCompare(b.name);

function rank(query, entries, style) {
  const phrase = String(query || '').toLowerCase().trim();
  const words = new Set(phrase.match(/[a-z]+/g) || []);
  const nameQuery = phrase.replace(/\s+/g, '-');
  return entries.map(entry => {
    const keywords = new Set([entry.slot, ...entry.tags, ...entry.label.toLowerCase().split(' ')]);
    const matches = [...words].filter(word => keywords.has(word)).length;
    const score = nameQuery === entry.name ? 1 : Math.min(.94, matches * .23 + (entry.tags.includes(style) ? .12 : 0));
    return { ...entry, score: matches || nameQuery === entry.name ? score : 0 };
  }).filter(entry => !phrase || entry.score > 0).sort(compare);
}

function searchDesignBlocks(query, { slot, style, limit = 12 } = {}) {
  const entries = Object.entries(blocks)
    .filter(([, entry]) => !slot || entry.slot === slot)
    .map(([name, entry]) => ({ name, ...entry, columns: supportsColumns(name), registry: 'codesentinel', installation: 'project-builder', license: 'MIT' }));
  return rank(query, entries, style).slice(0, limit);
}

function searchDesignReferences(query, style) {
  return rank(query, references, style).map(entry => ({ ...entry, installation: 'review-upstream' }));
}

function componentFits(name, slot) {
  return typeof name === 'string' && Object.hasOwn(blocks, name) && blocks[name].slot === slot;
}

function recommendDesign(prompt, layout, hasDatabase) {
  const defaults = {
    editorial: { palette: 'parchment', typography: 'editorial', navigation: 'top', hero: 'editorial-lead' },
    studio: { palette: 'midnight', typography: 'modern', navigation: 'top', hero: 'split-canvas' },
    workspace: { palette: 'sage', typography: 'modern', navigation: 'rail', hero: 'command-header' }
  }[layout];
  const suggestions = Object.fromEntries(slots.filter(slot => slot !== 'metrics' || hasDatabase).map(slot => {
    const entries = searchDesignBlocks('', { slot, style: layout });
    const ranked = [...searchDesignBlocks(prompt, { slot, style: layout }), ...entries];
    const unique = [...new Map(ranked.map(entry => [entry.name, entry])).keys()];
    return [slot, unique.map(name => ({ id: name, use: blocks[name].description, ...(supportsColumns(name) ? { columns: true } : {}) }))];
  }));
  const palette = /\b(?:dark|terminal|mono(?:chrome)?)\b/i.test(prompt) ? 'graphite'
    : /\b(?:cobalt|blue)\b/i.test(prompt) ? 'cobalt' : defaults.palette;
  const hero = /\b(?:festival|campaign|poster)\b/i.test(prompt) && !hasDatabase ? 'poster' : defaults.hero;
  const design = { palette, typography: defaults.typography, spacing: hasDatabase ? 'compact' : 'balanced',
    radius: hasDatabase ? 'soft' : 'crisp', navigation: defaults.navigation, motion: hasDatabase ? 'none' : 'subtle' };
  return { design, hero, suggestions };
}

module.exports = { blocks, palettes, slots, defaultBlocks, fontChoices, spacingChoices, radiusChoices, navigationChoices,
  motionChoices, componentFits, recommendDesign, searchDesignBlocks, searchDesignReferences, supportsColumns };
