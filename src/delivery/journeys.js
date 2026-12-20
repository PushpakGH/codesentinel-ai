// @ts-check
const { installedComponents } = require('../registry/webKit');
const { installedReact } = require('../registry/reactKit');

// Data attributes describe control roles only. The host decides the action
// sequence, fresh identities, expected behavior and actual assertions.
function journey(plan, react = false) {
  const html = plan.files.filter(f => f.path === 'index.html' || (react && /^src\/.*\.[jt]sx?$/.test(f.path)))
    .map(f => f.content).join('\n');
  const hooks = new Set([...html.matchAll(/\bdata-cs\s*=\s*["']([a-z-]+)["']/gi)].map(m => m[1]));
  const steps = [];
  const account = ['username','password','register','login','logout'];
  const record = ['title','create','list'];
  const supports = group => group.every(name => hooks.has(name));
  const components = react ? installedReact(plan) : installedComponents(plan);
  const routed = ['open','detail','back'].some(name => hooks.has(name));
  if (react && routed && !supports([...record,'open','detail','back'])) {
    throw new Error('Routed records require create, title, list, open, detail and back hooks.');
  }
  if (account.some(name => hooks.has(name))) {
    if (!supports(account)) throw new Error('Private journey needs username, password, register, login and logout controls.');
    steps.push('register-login');
  }
  if (hooks.has('create') || hooks.has('title')) {
    if (!supports(record)) throw new Error('Record journey needs title, create and list controls.');
    steps.push('create-record');
    if (hooks.has('search')) steps.push('filter-records');
    steps.push('reload-record');
    if (react && routed) {
      steps.push('open-detail');
      if (hooks.has('advance') && components.some(c => c.react === 'stage-progress')) steps.push('advance-stage');
      if (hooks.has('note') || hooks.has('save-note')) {
        if (!supports(['note','save-note'])) throw new Error('Use note and save-note together for persisted detail notes.');
        steps.push('save-note');
      }
      steps.push('reload-detail','back-to-list');
    }
  }
  if (components.length) steps.push('render-components');
  if (supports(account)) {
    steps.push('logout');
    if (supports(record)) steps.push('switch-owner');
  }
  return { steps, components };
}
module.exports = { journey };
