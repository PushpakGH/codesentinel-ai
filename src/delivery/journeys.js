// @ts-check
const { installedComponents } = require('../registry/webKit');

// Data attributes describe control roles only. The host decides the action
// sequence, fresh identities, expected behavior and actual assertions.
function journey(plan) {
  const html = plan.files.find(f => f.path === 'index.html')?.content || '';
  const hooks = new Set([...html.matchAll(/\bdata-cs\s*=\s*["']([a-z-]+)["']/gi)].map(m => m[1]));
  const steps = [];
  const account = ['username','password','register','login','logout'];
  const record = ['title','create','list'];
  const supports = group => group.every(name => hooks.has(name));
  const components = installedComponents(plan);
  if (account.some(name => hooks.has(name))) {
    if (!supports(account)) throw new Error('Private journey needs username, password, register, login and logout controls.');
    steps.push('register-login');
  }
  if (hooks.has('create') || hooks.has('title')) {
    if (!supports(record)) throw new Error('Record journey needs title, create and list controls.');
    steps.push('create-record');
    if (hooks.has('search')) steps.push('filter-records');
    steps.push('reload-record');
  }
  if (components.length) steps.push('render-components');
  if (supports(account)) {
    steps.push('logout');
    if (supports(record)) steps.push('switch-owner');
  }
  return { steps, components };
}
module.exports = { journey };
