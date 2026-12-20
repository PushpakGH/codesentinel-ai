// @ts-check
const fs = require('node:fs');
const path = require('node:path');
const { hash } = require('../delivery/snapshot');

const items = [
  ['stage-tabs', 'Filters, queue, status, stage tabs. StageTabs takes options:string[], value:string, onChange(nextString). Render above the collection. Built on Radix Tabs.', ['@radix-ui/react-tabs']],
  ['stage-progress', 'Milestones, stage progress, status, workflow. StageProgress takes labels:string[], current:number (zero-based). Show in record detail. Built on Radix Progress.', ['@radix-ui/react-progress']],
  ['field-panorama', 'Landscape, trails, trip, expedition, travel, fieldwork, mountains. FieldPanorama takes title:string and caption:string. Show in record detail. Responsive illustrated landscape keyed by title.', []]
];

function reactKit(stack) {
  if (!/\b(?:react|mern)\b/i.test(stack) || /\b(?:react[ -]native|next|vue|angular|svelte)\b/i.test(stack)) return [];
  return items.map(([name, description, deps]) => ({
    origin: 'local:codesentinel/react', license: 'MIT',
    item: { name, description, type:'registry:component', dependencies:['react', ...deps], files:[{
      path: 'src/components/' + name + '.jsx',
      content: fs.readFileSync(path.join(__dirname, 'react', name + '.jsx'), 'utf8').replace(/\r\n/g,'\n')
    }] }
  }));
}

function installedReact(plan) {
  const components = [];
  for (const { item } of reactKit('react')) {
    const asset = item.files[0];
    const file = plan.files.find(f => f.path === asset.path);
    if (file && file.sha256 === hash(asset.content)) {
      components.push({ react: item.name, path: asset.path, digest:file.sha256 });
    }
  }
  return components;
}
module.exports = { reactKit, installedReact };
