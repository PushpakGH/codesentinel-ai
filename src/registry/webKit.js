// @ts-check
const fs = require('node:fs');
const path = require('node:path');
const { hash } = require('../delivery/snapshot');

// Project-native components for a plain browser DOM. These are actual files,
// never provider-supplied replacements. Each contract fits the search excerpt.
const components = {
  'art-print': 'Illustrated print proof, art portfolio, poster preview, studio edition. <cs-art-print motif="tide" caption="Title" edition="No. 01"></cs-art-print>. Motifs tide, orbit, grove. Set width with CSS. Use a real record title.',
  'stage-track': 'Stage progress, process, order, workflow, job status, tracking, milestones. <cs-stage-track labels="Draft|Review|Done" current="0"></cs-stage-track>. Supply your own labels. Current is a zero-based index. Style --accent.',
  'filter-bar': 'Searchable filter bar, catalog filters, dashboard list, queue status, workspace tabs. <cs-filter-bar options="All|Open|Closed" value="All"></cs-filter-bar>. Read element.value on change. Set options and style --ink and --paper.'
};

function webKit(stack) {
  if (!/\b(?:html|vanilla|flask|web components?)\b/i.test(stack) ||
      /\b(?:react|next|vue|angular|svelte|native)\b/i.test(stack)) return [];
  return Object.entries(components).map(([name,description]) => ({
    origin: 'local:codesentinel/web', license: 'MIT',
    item: { name, description, type: 'registry:component', files: [{
      path: 'components/' + name + '.js',
      content: fs.readFileSync(path.join(__dirname,'web',name + '.js'), 'utf8').replace(/\r\n/g, '\n')
    }] }
  }));
}

function installedComponents(plan) {
  const installed = [];
  for (const { item } of webKit('html')) {
    const asset = item.files[0];
    const file = plan.files.find(f => f.path === asset.path);
    if (file && file.sha256 === hash(asset.content)) {
      installed.push({ tag: 'cs-' + item.name, path: '/' + asset.path, digest: file.sha256 });
    }
  }
  return installed;
}

module.exports = { webKit, installedComponents };
