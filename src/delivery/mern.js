// @ts-check
const fs = require('node:fs');
const path = require('node:path');
const { hash } = require('./snapshot');
const read = name => fs.readFileSync(path.join(__dirname,'checks','mern',name),'utf8').replace(/\r\n/g,'\n');
const manifest = JSON.parse(read('packages.json'));
const lock = read('lock.json');
const image = 'codesentinel-mern:1';

// Parse import syntax without loading any candidate modules. Keep malformed
// patches and additions outside the approved dependency set out of the retry.
function repairIssue(candidate, changed) {
  const ts = require('typescript');
  const { isBuiltin } = require('node:module');
  const pkg = JSON.parse(candidate.files.find(f => f.path === 'package.json').content);
  const allowed = new Set([...Object.keys(pkg.dependencies || {}), ...Object.keys(pkg.devDependencies || {})]);
  for (const file of candidate.files) {
    if (!changed.has(file.path) || !/\.[cm]?jsx?$/.test(file.path)) continue;
    const parsed = ts.createSourceFile(file.path,file.content,ts.ScriptTarget.Latest,false);
    if (parsed['parseDiagnostics']?.length) return 'Invalid JavaScript or JSX syntax';
    let invalid = false;
    const bindings = new Set();
    for (const statement of parsed.statements) {
      if (!ts.isImportDeclaration(statement) || !statement.importClause) continue;
      const { name, namedBindings } = statement.importClause;
      const names = name ? [name.text] : [];
      if (namedBindings && ts.isNamespaceImport(namedBindings)) names.push(namedBindings.name.text);
      else if (namedBindings && ts.isNamedImports(namedBindings)) names.push(...namedBindings.elements.map(e => e.name.text));
      for (const id of names) {
        if (bindings.has(id)) return 'Remove duplicate import bindings';
        bindings.add(id);
      }
    }
    const visit = node => {
      let specifier;
      if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) specifier = node.moduleSpecifier;
      if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
          (ts.isIdentifier(node.expression) && node.expression.text === 'require'))) specifier = node.arguments[0];
      if (specifier && ts.isStringLiteralLike(specifier)) {
        const name = specifier.text;
        const root = name.split('/').slice(0,name.startsWith('@') ? 2 : 1).join('/');
        if (!isBuiltin(name) && !name.startsWith('.') && !name.startsWith('/') && !allowed.has(root)) invalid = true;
      }
      ts.forEachChild(node, visit);
    };
    visit(parsed);
    if (invalid) return 'Undeclared module import. Use only approved dependencies';
  }
}

function supports(stack) {
  return /\bmern\b/i.test(stack) && !/\b(next|typescript|ts|mongoose|react[ -]native|monorepo|workspaces?)\b/i.test(stack);
}

function matches(packages, locks) {
  return ['react','react-dom','vite','express','mongodb'].every(name => packages[name]) &&
    Object.entries(packages).every(([name, version]) => manifest.dependencies[name] === version) &&
    (!locks.length || (locks.length === 1 && locks[0] === 'package-lock.json:' + hash(lock) &&
      Object.keys(packages).length === Object.keys(manifest.dependencies).length));
}

function supplyManifest(source) {
  if (!Array.isArray(source.files) || source.files.some(f => /(?:^|\/)package(?:-lock)?\.json$/i.test(f?.path))) {
    throw new Error('The MERN profile supplies the reviewed root package manifest and lockfile.');
  }
  const scripts = { build:'vite build', start:'node server.js', test:'node --test' };
  const requirements = ['R1'];
  source.files.push({path:'package.json',content:JSON.stringify({...manifest,scripts},null,2)+'\n',requirements},
    {path:'package-lock.json',content:lock,requirements});
}

const instructions = 'For the MERN profile the host supplies package.json and package-lock.json. Never emit either file. ' +
  'Use the listed npm dependencies only, JS ESM server.js, root index.html, src/main.jsx, React Router, and node:test *.test.js without a live database. ' +
  'Use npm ci, npm run build, npm test and npm start. Import React in every JSX module. Express 5 listens on 127.0.0.1 with process.env.PORT, serves dist static and SPA fallback via app.get(/.*/, handler) after API routes. ' +
  'Use MongoClient and ObjectId as named mongodb imports, process.env.MONGODB_URI and client.db() so the URI controls the database. ' +
  'Use the included cookie-parser middleware before req.cookies. Render just one logout button per page. ' +
  'Wrap headers and navigation on phones. Check that long usernames, text, and form fields fit within 390 pixels. ' +
  'For a private collection use the shared data-cs hooks in JSX. After create remain on the collection page. Each row has data-cs="open" on a link containing its title. ' +
  'Use a separate detail URL with data-cs="detail" containing the title and data-cs="back" linking to the collection. Support direct URL reloads. ' +
  'When requested, mark the stage advance button with data-cs="advance", and the detail note input and submit button with note and save-note. Clear the note input after persistence. ' +
  'Keep logout available on protected pages. If access is denied render data-cs="denied" or return to list. ' +
  'Store the literal title in a top-level title field in the assigned database. Persist sessions across restarts. ' +
  'Use React registry named exports with the exact file paths. Never duplicate them.';

module.exports = { supports, matches, image, supplyManifest, instructions, repairIssue, dependencies:manifest.dependencies };
