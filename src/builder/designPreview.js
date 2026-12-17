const { designRules } = require('./designPlan');
const { blocks } = require('../registry/designBlocks');

const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escape = value => String(value ?? '').replace(/[&<>"']/g, character => entities[character]);

function previewNode(node) {
  const treatment = `class="layout-block" data-treatment="${escape(node.treatment)}"`;
  const title = escape(node.title);
  if (node.component === 'base-ui-accordion') return `<details ${treatment} open><summary>${title}</summary><div class="node-group">${node.children.map(previewNode).join('')}</div></details>`;
  if (node.component === 'base-ui-popover') return `<details ${treatment}><summary class="node-help">${title}</summary><p>${escape(node.body)}</p></details>`;
  if (node.component === 'daisyui-alert') return `<div ${treatment}><aside class="node-notice"><strong>${title}</strong><p>${escape(node.body)}</p></aside></div>`;
  if (node.component === 'daisyui-stat') return `<div ${treatment}><span class="node-stat"><span>${title}</span><strong>—</strong></span></div>`;
  if (node.kind === 'group') return `<div ${treatment}>${title ? `<h3>${title}</h3>` : ''}
    <div class="node-group" data-columns="${escape(node.columns)}">${node.children.map(previewNode).join('')}</div></div>`;
  if (node.kind === 'disclosure') return `<details ${treatment}><summary>${title}</summary><p>${escape(node.body)}</p></details>`;
  if (node.kind === 'link') return `<div ${treatment}><span class="button">${title}</span></div>`;
  if (node.kind === 'count') return `<div ${treatment}><span class="metric"><strong>—</strong><span>${title}</span></span></div>`;
  return `<div ${treatment}><h3>${title}</h3><p>${escape(node.body)}</p></div>`;
}

function previewSection(section, collections) {
  const items = section.items || [];
  let body;
  if (section.component === 'base-ui-tabs') {
    const tabs = section.nodes.map((node, index) => `<span class="registry-tab"${index === 0 ? ' data-active' : ''}>${escape(node.title || `Panel ${index + 1}`)}</span>`);
    const first = section.nodes[0];
    body = `<div class="registry-tab-list">${tabs.join('')}</div><div class="registry-panel">${previewNode(first.kind === 'group' && !first.component ? { ...first, title: undefined } : first)}</div>`;
  } else if (section.component === 'daisyui-card') {
    body = `<ul class="registry-cards">${items.map(item => `<li class="card panel"><h3>${escape(item.title)}</h3><p>${escape(item.body)}</p></li>`).join('')}</ul>`;
  } else if (section.component === 'daisyui-steps') {
    body = `<ol class="registry-steps">${items.map(item => `<li class="step"><div><h3>${escape(item.title)}</h3><p>${escape(item.body)}</p></div></li>`).join('')}</ol>`;
  } else if (section.component === 'shadcn-accordion') {
    body = items.map(item => `<details data-slot="accordion-item"><summary data-slot="accordion-trigger">${escape(item.title)}<span>+</span></summary><div data-slot="accordion-content"><p>${escape(item.body)}</p></div></details>`).join('');
  } else if (section.type === 'composition') body = `<div class="composition">${section.nodes.map(previewNode).join('')}</div>`;
  else if (section.type === 'metrics') {
    body = `<div class="metric-grid">${section.collections.map(slug =>
      `<span class="metric"><strong>—</strong><span>${escape(collections.find(entity => entity.slug === slug)?.label)} records</span></span>`).join('')}</div>`;
  } else if (section.type === 'faq') {
    body = `<div class="disclosures">${items.map(item => `<details><summary>${escape(item.title)}</summary><p>${escape(item.body)}</p></details>`).join('')}</div>`;
  } else {
    const [tag, className] = section.type === 'steps' ? ['ol', 'step-list'] : ['ul', 'feature-grid'];
    body = `<${tag} class="${className}">${items.map(item => `<li><h3>${escape(item.title)}</h3><p>${escape(item.body)}</p></li>`).join('')}</${tag}>`;
  }
  return `<section class="content-section section-${escape(section.type)}" data-component="${escape(section.component)}"${section.columns ? ` data-columns="${escape(section.columns)}"` : ''}>
    <h2>${escape(section.heading)}</h2>${body}</section>`;
}

function renderDesignPreview(spec, route, stylesheet, nonce) {
  const page = spec.pages.find(item => item.route === route);
  const entity = spec.entities.find(item => `/${item.slug}` === route);
  const nav = [...spec.pages, ...spec.entities.map(item => ({ route: `/${item.slug}`, label: spec.entities.length === 1 ? 'Records' : item.label }))]
    .map(item => `<a${item.route === route ? ' aria-current="page"' : ''}>${escape(item.label)}</a>`).join('');
  const firstCollection = spec.entities[0];
  const action = page?.action?.label || (route === '/' && firstCollection
    ? spec.entities.length === 1 ? 'Manage records' : `View ${firstCollection.label.toLowerCase()} records` : '');
  const intro = page ? `<section class="page-intro" data-component="${escape(page.hero)}"><div class="intro-copy">
       ${page.eyebrow ? `<p class="eyebrow">${escape(page.eyebrow)}</p>` : ''}<h1>${escape(page.heading)}</h1><p>${escape(page.body)}</p>
       ${action ? `<span class="button">${escape(action)}</span>` : ''}</div>
       ${page.hero === 'split-canvas' ? '<div class="hero-canvas" aria-hidden="true"><span></span><span></span><span></span></div>' : ''}</section>
       ${page.sections.map(section => previewSection(section, spec.entities)).join('')}` :
    `<div class="page-intro"><h1>${escape(entity.label)} records</h1></div>
      <div class="workspace"><section class="panel"><h2>Add ${escape(entity.label.toLowerCase())}</h2>
      ${entity.fields.map(field => `<p>${escape(field.label)}</p><input disabled aria-label="${escape(field.label)}">`).join('')}</section>
      <section class="panel"><h2>Saved records</h2><p>${entity.view === 'table' ? 'Table' : 'Cards'} · Live MongoDB records in the running app</p></section></div>`;
  return `<!doctype html><html lang="en"><head><meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'nonce-${nonce}'">
    <title>Project design preview</title>
    <style nonce="${nonce}">${stylesheet}\n${designRules(spec.design)}
      .registry-steps { list-style: decimal; padding-left: 2rem; border-left: 2px solid var(--line); }
      details[data-slot="accordion-item"] { background: transparent; padding: 0; border: 0; border-bottom: 1px solid var(--line); border-radius: 0; }
      details[open] [data-slot="accordion-trigger"] span { transform: rotate(45deg); }
      body { padding: 0; } .preview-note { padding: .65rem 1rem; margin: 0; color: var(--vscode-foreground);
        background: var(--vscode-editor-background); font: 13px var(--vscode-font-family); }
    </style></head><body><p class="preview-note">Design preview · ${escape(route)}
    ${page ? ` · ${escape(blocks[page.hero].label)}` : ''}${spec.design.rationale ? ` · ${escape(spec.design.rationale)}` : ''}</p>
    <div class="site" data-nav="${escape(spec.design.navigation)}" data-motion="${escape(spec.design.motion)}">
      <header class="site-header"><div class="shell header-inner"><span class="identity">${escape(spec.title)}</span><nav aria-label="Preview pages">${nav}</nav></div></header>
      <main class="shell">${intro}</main></div></body></html>`;
}

module.exports = { renderDesignPreview };
