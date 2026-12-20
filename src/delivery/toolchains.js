// @ts-check
const fs = require('node:fs');
const path = require('node:path');
const { validateProfile, protectedFile } = require('./isolation');
const { resolveRuntime } = require('./container');
const { environment } = require('./environments');
const { journey } = require('./journeys');
const mern = require('./mern');

// These are extension assets. Never take a tool, image, check path or script
// from package scripts, a README, the requested stack string or a model.
const images = {
  python: 'python:3.12-slim', 'python-web': 'codesentinel-python-web:1',
  node: 'node:22-bookworm-slim', rust: 'rust:1-bookworm', go: 'golang:1.25-alpine',
  static: 'codesentinel-python-web:1'
};
const script = name => '/input/checks/' + name;
const check = name => ({ path: name, content: fs.readFileSync(path.join(__dirname, 'checks', name), 'utf8').replace(/\r\n/g, '\n') });
const step = (name, argv, seconds = 45) => ({ name, argv, seconds, requirements: [] });
const skip = reason => ({ profile: null, reason });
const js = /\.(?:c|m)?js$/;
const nodeTest = /(?:^|\/)(?:tests?\/.*|[^/]*[._-](?:test|spec)|test)\.(?:c|m)?js$/;
const pyTest = /(?:^|\/)(?:test[\w-]*|[\w-]+_test)\.py$/;
const server = /^(?:app|server|main)\.py$/;

function detect(plan, browser = false) {
  const files = plan.files;
  const names = files.map(file => file.path).sort();
  if (files.some(file => file.baseSha256)) return skip('Existing-file changes need a complete project.');
  const python = names.some(name => name.endsWith('.py'));
  const rust = names.some(name => name.endsWith('.rs'));
  const go = names.some(name => name.endsWith('.go') || name === 'go.mod');
  const site = names.includes('index.html') && files.every(file =>
    /\.(?:html|css|js|mjs|svg|md|txt)$/i.test(file.path) && !nodeTest.test(file.path) &&
    !(js.test(file.path) && /\b(?:require\s*\(|node:|createServer\b)/.test(file.content)));
  const node = names.some(name => /(?:^|\/)package\.json$/.test(name) || nodeTest.test(name)) ||
    (!python && !rust && !go && !site && names.some(name => js.test(name)));
  if ([python,rust,go,site,node].filter(Boolean).length !== 1 ||
      names.some(name => /(?:^|\/)(?:pom\.xml|build\.gradle|Cargo\.toml|.+\.(?:java|rb|php|tsx?|csproj))$/i.test(name))) {
    return skip('Mixed or unsupported toolchains need a trusted profile.');
  }
  let env;
  try { env = environment(plan); }
  catch (error) { return skip(error.message); }
  if (names.some(name => /\.jsx$/i.test(name)) && env?.image !== mern.image) {
    return skip('JSX requires the prepared MERN profile or a trusted custom profile.');
  }
  if (env && !(python && env.kind === 'python' || node && env.kind === 'node')) {
    return skip('Dependency manifest does not match the detected toolchain.');
  }
  const build = (id, tests, checks, steps, editable, notes = []) => {
    if (steps.some(s => s.argv.length > 64)) return skip('Too many files for the built-in suite.');
    const profile = { version: 1, suite: id + '-v1', image: images[id], checks: checks.map(check), steps,
      editable: files.filter(f => !f.registry && !protectedFile.test(f.path) && !tests.includes(f.path) &&
        editable.test(f.path)).map(f => f.path).sort() };
    if (env) {
      profile.image = env.image;
      const pythonDeps = env.kind === 'python';
      const verifier = pythonDeps ? 'packages.py' : 'packages.cjs';
      profile.checks.push(check(verifier), { path: 'pins.json', content: JSON.stringify(env.packages) });
      profile.steps.unshift(step('Check dependency versions', pythonDeps ?
        ['python','-I',script(verifier)] : ['node',script(verifier)], 15));
      notes.push('Prepared environment ' + env.image + ' · ' + env.setup);
    }
    if (id === 'static' || id === 'python-web' || id === 'mern') {
      let actions;
      try { actions = journey(plan, id === 'mern'); } catch (error) { return skip(error.message); }
      if (id === 'mern' && !actions.steps.includes('reload-record')) return skip('MERN checks need a record journey to prove MongoDB persistence.');
      if (actions.steps.length) {
        profile.checks.push(check('journey.py'), { path: 'journey.json', content: JSON.stringify(actions) });
        const last = profile.steps[profile.steps.length - 1];
        last.name = id === 'mern' ? 'MongoDB persistence and React journeys' : 'Browser journeys and responsive layout';
        last.seconds = id === 'mern' ? 180 : 150;
        notes.push('Journey · ' + actions.steps.join(' → '));
      } else notes.push('Initial page only. No supported journey controls or native components detected.');
    }
    return { profile: validateProfile(profile, plan), tests, notes };
  };
  if (node && env?.image === mern.image) {
    if (names.some(name => name.endsWith('/package.json')) || !['index.html','server.js','src/main.jsx'].every(name => names.includes(name))) {
      return skip('The MERN profile requires one package, server.js, index.html and src/main.jsx.');
    }
    const tests = names.filter(name => nodeTest.test(name));
    if (files.some(f => tests.includes(f.path) && !f.content.includes('node:test'))) return skip('Use node:test for the MERN profile.');
    const checks = ['react-build.cjs','mongo-web.py','mongo-check.cjs'];
    const steps = [step('Check Express entry', ['node','--check','server.js'], 15),
      step('Build React and check registry imports', ['node',script('react-build.cjs')], 75)];
    if (tests.length) {
      checks.push('node_suite.cjs');
      steps.push(step('Node tests', ['node',script('node_suite.cjs'), ...tests], 60));
    }
    steps.push(step('React browser', ['python','-I',script('mongo-web.py')], 180));
    return build('mern', tests, checks, steps, /\.(?:[cm]?js|jsx|css|html)$/,
      ['Temporary MongoDB on container loopback. Verify records after a database and server restart.',
        ...(tests.length ? [] : ['No node:test suites detected.'])]);
  }
  if (site) return build('static', [], ['web.py'], [
    step('Responsive browser', ['python','-I',script('web.py'),'static','browser'], 60)
  ], /\.(?:html|css|m?js)$/, ['Serve the document root locally inside Chromium. No independent API tests.']);
  if (go) {
    const tests = names.filter(name => name.endsWith('_test.go'));
    const module = files.find(file => file.path === 'go.mod');
    if (!module || !tests.length || /^\s*(?:require|replace)\b/m.test(module.content) ||
        names.some(name => /(?:^|\/)go\.work$|\/go\.mod$/.test(name))) {
      return skip('Go needs a standalone offline module with tests and no external dependencies.');
    }
    return build('go', tests, ['go_suite.sh'], [
      step('Build and test Go', ['sh',script('go_suite.sh')], 150)
    ], /\.go$/, ['Offline module build and package tests. No browser checks.']);
  }
  if (python) {
    if (names.some(name => name !== 'requirements.txt' && /(?:^|\/)(?:requirements.*\.txt|pyproject\.toml|setup\.py|Pipfile|pytest\.ini|conftest\.py)$/.test(name)) ||
        files.some(file => file.path.endsWith('.py') && /^(?:from|import)\s+pytest\b/m.test(file.content))) {
      return skip('Python dependency or pytest configuration requires a prepared profile.');
    }
    const tests = names.filter(name => pyTest.test(name));
    const entries = files.filter(file => server.test(file.path) && /\b(?:http\.server|HTTPServer|ThreadingHTTPServer|Flask)\b/.test(file.content));
    if (entries.length > 1) return skip('Multiple Python web entry points require an explicit profile.');
    const web = entries.length === 1 && names.includes('index.html');
    if (!web && !tests.length) return skip('No Python unittest files or supported HTML service found.');
    const checks = [], notes = [];
    const steps = [step('Compile Python', ['python','-I','-m','compileall','-q','.'])];
    if (tests.length) {
      checks.push('python_suite.py');
      steps.push(step('Python unit tests', ['python','-I',script('python_suite.py'), ...tests], 90));
    } else notes.push('No unittest files detected.');
    if (web) {
      checks.push('web.py');
      steps.push(step(browser ? 'HTTP and responsive browser' : 'HTTP startup',
        ['python','-I',script('web.py'),entries[0].path, ...(browser ? ['browser'] : [])], 60));
      if (!browser) notes.push('Browser checks skipped. Install the optional Python web image for Chromium.');
    } else notes.push('No supported Python HTML service detected. HTTP and browser checks skipped.');
    if (web && !browser && (env || plan.files.some(f => f.registry || /data-cs\s*=/.test(f.content)))) {
      return skip('The proposed web application requires its local browser image. No reduced verification.');
    }
    return build(web && browser ? 'python-web' : 'python', tests, checks, steps, /\.(?:py|js|html|css)$/, notes);
  }
  if (node) {
    if (names.some(name => name.endsWith('/package.json'))) return skip('Nested Node packages require an explicit profile.');
    const sources = names.filter(name => js.test(name));
    const tests = sources.filter(name => nodeTest.test(name));
    if (!tests.length || files.some(file => nodeTest.test(file.path) && !file.content.includes('node:test'))) {
      return skip('No unambiguous built-in node:test suite found.');
    }
    return build('node', tests, ['node_suite.cjs'], [
      step('Check JavaScript', ['node',script('node_suite.cjs'),'--syntax', ...sources]),
      step('Node tests', ['node',script('node_suite.cjs'), ...tests], 90)
    ], js, ['Package scripts are ignored. No browser checks.']);
  }
  const roots = names.filter(name => /^(?:src\/)?(?:main|lib)\.rs$/.test(name));
  const tests = files.filter(f => f.path.endsWith('.rs') && /#\s*\[\s*test\s*\]/.test(f.content)).map(f => f.path);
  if (roots.length !== 1 || !tests.length) return skip('Rust needs one standalone main.rs or lib.rs with tests.');
  const root = roots[0];
  return build('rust', tests, ['rust_suite.sh'], [
    step('Compile Rust', ['rustc','--edition=2021',root,...(root.endsWith('lib.rs') ? ['--crate-type=lib'] : [])]),
    step('Compile Rust tests', ['rustc','--edition=2021','--test',root,'-o','sentinel-tests']),
    step('Rust tests', ['sh',script('rust_suite.sh')])
  ], /\.rs$/, ['Test-bearing modules are excluded from repair.']);
}

// Only probe a fixed local tag. Never download an image or silently substitute
// a lighter suite following a failed run.
async function recommend(plan, signal = undefined, resolve = resolveRuntime) {
  const choice = detect(plan, true);
  if (choice.profile?.suite !== 'python-web-v1') return choice;
  if (choice.profile.image !== images['python-web'] ||
      choice.profile.checks.some(file => file.path === 'journey.json')) return choice;
  try {
    await resolve(choice.profile.image, signal);
    return choice;
  } catch {
    signal?.throwIfAborted();
    return detect(plan, false);
  }
}

module.exports = { detect, recommend };
