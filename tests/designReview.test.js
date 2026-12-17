jest.mock('vscode', () => ({
  ViewColumn: { One: 1 },
  CancellationTokenSource: class {
    token = { isCancellationRequested: false };
    cancel() { this.token.isCancellationRequested = true; }
    dispose() {}
  },
  window: { createWebviewPanel: jest.fn(), showQuickPick: jest.fn() }
}), { virtual: true });

const { window } = require('vscode');
const { editDesign, reviseDesign } = require('../src/builder/designReview');
const { planProject } = require('../src/builder/projectSpec');

const getPlan = async () => (await planProject({ title: 'Test studio', prompt: 'Build a Vite creative studio with an About page' })).spec;

test('approves the edited component and theme, leaving the original blueprint intact', async () => {
  const spec = await getPlan();
  const panel = { webview: { html: '' }, onDidDispose: jest.fn(() => ({ dispose() {} })), dispose: jest.fn() };
  window.createWebviewPanel.mockReturnValueOnce(panel);
  for (const id of ['palette', 'cobalt', 'hero', 'poster', 'build']) {
    window.showQuickPick.mockImplementationOnce(async items => items.find(item => item.id === id));
  }
  const selected = await editDesign(spec, { signal: new AbortController().signal, canRevise: false });
  expect(selected.spec).toMatchObject({ design: { palette: 'cobalt' }, pages: [{ hero: 'poster' }, {}] });
  expect(spec.design.palette).toBe('midnight');
  expect(spec.pages[0].hero).toBe('split-canvas');
  expect(panel.webview.html).toContain('data-component="poster"');
  expect(panel.dispose).toHaveBeenCalledTimes(1);
});

test('switches a grid to Base UI Tabs before approving a full-stack test', async () => {
  const { spec } = await planProject({ title: 'Knowledge', prompt: 'MERN clients and projects with tabs' });
  const section = spec.pages[0].sections.find(item => item.type === 'composition');
  section.component = 'canvas-grid';
  section.columns = 3;
  const panel = { webview: {}, onDidDispose: () => ({ dispose() {} }), dispose() {} };
  window.createWebviewPanel.mockReturnValueOnce(panel);
  for (const id of ['palette', 'midnight', 'Quick access', 'base-ui-tabs', 'testMongo']) {
    window.showQuickPick.mockImplementationOnce(async items => items.find(item => item.id === id || item.label === id));
  }
  const selected = await editDesign(spec, { signal: new AbortController().signal, canRevise: false, mongo: true });
  expect(selected.testMongo).toBe(true);
  expect(selected.spec.design.palette).toBe('midnight');
  const approved = selected.spec.pages[0].sections.find(item => item.type === 'composition');
  expect(approved.component).toBe('base-ui-tabs');
  expect(approved.columns).toBeUndefined();
  expect(section.component).toBe('canvas-grid');
  expect(panel.webview.html).toContain('class="registry-tab-list"');
});

test('changes only a nested renderer before approving a visual check', async () => {
  const { spec } = await planProject({ prompt: 'MERN clients and projects with an expandable checklist and contextual help' });
  const group = draft => draft.pages[0].sections.find(item => item.type === 'composition').nodes[0];
  const panel = { webview: {}, onDidDispose: () => ({ dispose() {} }), dispose() {} };
  window.createWebviewPanel.mockReturnValueOnce(panel);
  window.showQuickPick.mockImplementationOnce(async items => items.find(item => item.node?.kind === 'disclosure'));
  window.showQuickPick.mockImplementationOnce(async items => items.find(item => item.label === 'Use built-in rendering'));
  window.showQuickPick.mockImplementationOnce(async items => items.find(item => item.id === 'visual'));
  const chosen = await editDesign(spec, { signal: new AbortController().signal, mongo: true, visual: true });
  expect(chosen.visual).toBe(true);
  expect(group(chosen.spec).component).toBe('base-ui-accordion');
  expect(group(chosen.spec).children[0].component).toBeUndefined();
  expect(group(spec).children[0].component).toBe('base-ui-popover');
});

test('AI design revision can change components and colors while keeping pages and records fixed', async () => {
  const spec = await getPlan();
  const proposal = jest.fn(async input => {
    expect(JSON.parse(input).catalog.hero.some(item => item.id === 'poster')).toBe(true);
    return JSON.stringify({ design: { palette: 'cobalt' }, pages: [
      { route: '/', hero: 'poster', heading: 'Ignored' }
    ], entities: [{ slug: 'undesired' }] });
  });
  const revised = await reviseDesign(spec, 'Use a poster with blue accents', new AbortController().signal, proposal);
  expect(proposal).toHaveBeenCalledTimes(1);
  expect(revised.pages[0]).toMatchObject({ hero: 'poster', heading: spec.pages[0].heading });
  expect(revised.entities).toEqual(spec.entities);
  await expect(reviseDesign(spec, 'Edit navigation', new AbortController().signal,
    async () => '{"pages":[{"route":"/unplanned","hero":"poster"}]}')).rejects.toThrow('existing pages');
});
