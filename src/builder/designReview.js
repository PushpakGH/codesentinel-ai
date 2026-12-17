const vscode = require('vscode');
const { randomBytes } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { renderDesignPreview } = require('./designPreview');
const { normalizeDesign } = require('./designPlan');
const { validateSpec, proposeWithConfiguredProvider } = require('./projectSpec');
const { blocks, palettes, fontChoices, spacingChoices, radiusChoices, navigationChoices,
  motionChoices, searchDesignBlocks, supportsColumns, nodeAdapters, compositionNodes } = require('../registry/designBlocks');

const { componentContext } = require('./componentContext');

const designChoices = [
  ['palette', 'Palette', Object.keys(palettes)],
  ['typography', 'Typography', fontChoices],
  ['spacing', 'Spacing and layout width', spacingChoices],
  ['radius', 'Corners', radiusChoices],
  ['navigation', 'Navigation', navigationChoices],
  ['motion', 'Motion', motionChoices]
];

async function reviseDesign(spec, feedback, signal, propose = proposeWithConfiguredProvider) {
  const { designCatalog, nodeCatalog, routeMatches } = componentContext(spec, feedback);
  const context = JSON.stringify({ feedback, design: spec.design, catalog: designCatalog, nodeCatalog, routeMatches,
    pages: spec.pages.map(({ route, heading, hero, eyebrow, sections }) => ({ route, heading, hero, eyebrow, sections })),
    collections: spec.entities.map(({ slug, label }) => ({ slug, label })) });
  const raw = await propose(context, { signal, maxTokens: 3200, stream: false, temperature: 0.35,
    systemPrompt: 'Revise only the visual design. Return a JSON object with design and pages. For any page being changed, include its existing route and only the hero, eyebrow or sections you want to change. Keep routes and data requirements intact. Choose IDs by section type from catalog. Consider routeMatches and respect minNodes and supported columns. Use only known section structures. Do not include code, file paths, or asset URLs.' });
  signal?.throwIfAborted();
  if (typeof raw !== 'string' || raw.length > 26000) throw new Error('The provider returned an invalid design update.');
  const revision = JSON.parse(raw);
  if (!revision || !Array.isArray(revision.pages) || revision.pages.length > spec.pages.length ||
      new Set(revision.pages.map(page => page?.route)).size !== revision.pages.length ||
      revision.pages.some(page => !spec.pages.some(current => current.route === page?.route))) {
    throw new Error('The design update must use the existing pages.');
  }
  const pages = spec.pages.map(page => {
    const update = revision.pages.find(item => item.route === page.route);
    return update ? { ...page, hero: update.hero ?? page.hero, eyebrow: update.eyebrow ?? page.eyebrow,
      sections: update.sections ?? page.sections } : page;
  });
  return validateSpec({ ...spec, design: { ...spec.design, ...revision.design }, pages }, spec, spec.stack);
}

async function editDesign(initial, { signal, canRevise, mongo = false, visual = false }) {
  let draft = structuredClone(initial);
  let route = '/';
  const stylesheet = await fs.readFile(path.join(__dirname, 'templates', 'shared', 'site.css.template'), 'utf8');
  if (signal.aborted) return false;
  const panel = vscode.window.createWebviewPanel('codesentinel.designReview', 'Review project design', vscode.ViewColumn.One,
    { enableScripts: false, localResourceRoots: [] });
  const cancellation = new vscode.CancellationTokenSource();
  const cancel = () => cancellation.cancel();
  const close = panel.onDidDispose(cancel);
  signal.addEventListener('abort', cancel, { once: true });
  const pick = (items, title) => vscode.window.showQuickPick(items, { title, ignoreFocusOut: true }, cancellation.token);
  const chooseBlock = async (slot, current, section) => pick(searchDesignBlocks('', { slot })
    .filter(item => !item.minNodes || section?.nodes?.length >= item.minNodes)
    .map(item => ({
      label: item.label, id: item.name, description: item.name === current ? 'Selected' : '',
      detail: item.dependency ? `${item.dependency} · ${item.description}` : item.description
    })), 'Choose a project component');

  try {
    while (!cancellation.token.isCancellationRequested) {
      panel.webview.html = renderDesignPreview(draft, route, stylesheet, randomBytes(16).toString('hex'));
      const page = draft.pages.find(item => item.route === route);
      const entity = draft.entities.find(item => `/${item.slug}` === route);
      const items = [{ label: 'Build with this design', id: 'build' },
        ...(visual ? [{ label: mongo ? 'Build and Check UI + MongoDB' : 'Build and Check UI', id: 'visual',
          detail: 'Check routes in local Chrome or Edge, save screenshots and allow one sizing repair.' }] : []),
        ...(mongo ? [{ label: 'Build and Test MongoDB', id: 'testMongo', detail: 'Use a temporary local mongod and check records across an API restart.' }] : []),
        { label: 'Preview another page', id: 'page', description: route },
        ...designChoices.map(([id, label]) => ({ id, label, description: palettes[draft.design[id]]?.label || draft.design[id] })),
        { label: 'Custom accent color', id: 'accent', description: draft.design.accent || 'Palette default' },
        ...(canRevise ? [{ label: 'Ask AI to revise the design', id: 'revise', description: 'One provider request' }] : [])];
      if (page) {
        items.push({ label: 'Hero component', id: 'hero', description: blocks[page.hero].label });
        for (const [index, section] of page.sections.entries()) {
          items.push({ label: section.heading, id: 'section', index, description: blocks[section.component].label });
          for (const node of compositionNodes(section.nodes)) {
            if (!node.title || !Object.values(nodeAdapters).some(item => item.kind === node.kind)) continue;
            items.push({ label: '  ' + node.title, id: 'node', node, description: nodeAdapters[node.component]?.label || node.kind,
              detail: section.heading + ' · Change this block only' });
          }
          if (supportsColumns(section.component)) items.push({ label: `Columns for ${section.heading}`, id: 'columns', index,
            description: section.columns ? String(section.columns) : 'Automatic' });
        }
      }
      if (entity) items.push({ label: 'Records component', id: 'records', description: entity.view });
      const picked = await pick(items, 'Review and customize the project design');
      if (!picked || cancellation.token.isCancellationRequested) return false;
      if (picked.id === 'build') return JSON.stringify(draft) === JSON.stringify(initial) ? true : { spec: draft };
      if (picked.id === 'visual') return { spec: draft, visual: true };
      if (picked.id === 'testMongo') return { spec: JSON.stringify(draft) === JSON.stringify(initial) ? initial : draft, testMongo: true };

      if (picked.id === 'page') {
        const result = await pick([...draft.pages.map(entry => ({ label: entry.heading, description: entry.route })),
          ...draft.entities.map(entry => ({ label: `${entry.label} records`, description: `/${entry.slug}` }))], 'Preview a route');
        if (result) route = result.description;
      } else if (picked.id === 'hero') {
        const result = await chooseBlock('hero', page.hero);
        if (result) page.hero = result.id;
      } else if (picked.id === 'section') {
        const section = page.sections[picked.index];
        const result = await chooseBlock(section.type, section.component, section);
        if (result) {
          section.component = result.id;
          if (!supportsColumns(result.id)) delete section.columns;
        }
      } else if (picked.id === 'node') {
        const options = searchDesignBlocks('', { slot: 'node' }).filter(item => item.kind === picked.node.kind);
        const result = await pick([{ label: 'Use built-in rendering' }, ...options.map(item => ({
          label: item.label, id: item.name, detail: item.description
        }))], 'Choose a component for ' + picked.node.title);
        if (result?.id) picked.node.component = result.id;
        else if (result) delete picked.node.component;
      } else if (picked.id === 'columns') {
        const result = await pick(['Automatic', '2', '3', '4'], 'Section columns on larger screens');
        if (result === 'Automatic') delete page.sections[picked.index].columns;
        else if (result) page.sections[picked.index].columns = Number(result);
      } else if (picked.id === 'records') {
        const result = await pick(['table', 'cards'], 'Records component');
        if (result) entity.view = result;
      } else if (picked.id === 'accent') {
        const value = await vscode.window.showInputBox({
          prompt: 'Enter a six-digit hex color or leave blank to use the palette accent', value: draft.design.accent || '',
          validateInput: value => {
            try { normalizeDesign({ ...draft.design, accent: value.trim() || undefined }, draft.layout, Boolean(draft.entities.length)); }
            catch (error) { return error.message; }
          }
        }, cancellation.token);
        if (value !== undefined) {
          if (value.trim()) draft.design.accent = value.trim().toLowerCase();
          else delete draft.design.accent;
        }
      } else if (picked.id === 'revise') {
        const feedback = await vscode.window.showInputBox({ prompt: 'Describe the visual changes you want',
          validateInput: value => !value.trim() || value.length > 1000 ? 'Enter up to 1,000 characters.' : undefined }, cancellation.token);
        if (feedback) {
          try {
            draft = await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: 'Revising design' },
              () => reviseDesign(draft, feedback.trim(), signal));
          } catch {
            if (!signal.aborted) void vscode.window.showWarningMessage('The provider could not produce a valid design revision. Your current design is still available.');
          }
        }
      } else {
        const [, label, choices] = designChoices.find(([id]) => id === picked.id);
        const result = await pick(choices.map(id => ({ id, label: palettes[id]?.label || id, description: draft.design[picked.id] === id ? 'Selected' : '' })), label);
        if (result) {
          draft.design[picked.id] = result.id;
          if (picked.id === 'palette') delete draft.design.accent;
        }
      }
    }
    return false;
  } finally {
    signal.removeEventListener('abort', cancel);
    close.dispose();
    panel.dispose();
    cancellation.dispose();
  }
}

module.exports = { editDesign, reviseDesign };
