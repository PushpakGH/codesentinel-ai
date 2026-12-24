// @ts-check
const fs = require('node:fs/promises');
const path = require('node:path');
const ts = require('typescript');
const { parseSource, fingerprint } = require('../review/reviewEngine');
const { readSource, within } = require('../review/sources');
const { resolveLocal } = require('../review/workspaceReview');

const actions = {
  'generated sources': 'Check generated relative imports and syntax. Only unambiguous module paths are repaired.',
  'npm ci': 'Check the npm registry connection and lockfile. Installation scripts remain disabled.',
  typecheck: 'Check field types and imports. Only missing names with a unique local export are repaired.',
  'test:contract': 'Review the collection and route contracts. Tests are never changed by repair.',
  build: 'Review production bundling errors and dependency compatibility.',
  'server startup': 'Check the local server, port availability and generated routes.',
  'visual verification': 'Check Chrome or Edge availability, route failures and reported overflow. Only known component sizing issues qualify for a single CSS repair.',
  'MongoDB persistence': 'Check that local mongod is available and inspect the record and relationship checks.'
};

function diagnose(check, error) {
  if (!Object.hasOwn(actions, check)) return;
  const codes = [...new Set(String(error.message).match(/\b(?:TS\d{4,5}|ENOSPC|EACCES|ETIMEDOUT|ENOTFOUND|ECONNRESET|EINTEGRITY)\b/g) || [])].slice(0, 5);
  return { codes, guidance: actions[check] };
}

// The manifest is created by writeTemplate. Diagnostic text never supplies a filesystem path.
async function readGenerated(root, file) {
  const canonicalRoot = await fs.realpath(root);
  const full = path.resolve(canonicalRoot, file);
  const real = await fs.realpath(full);
  const stat = await fs.lstat(full);
  if (!within(canonicalRoot, real) || path.relative(full, real) || !stat.isFile() || stat.nlink !== 1) {
    throw new Error('Refused to repair a linked or non-regular generated file.');
  }
  const text = await readSource(full, 512 * 1024);
  const ast = parseSource(text, file.endsWith('x') ? 'typescriptreact' : 'typescript');
  if (ast.parseDiagnostics.length) throw new Error('Repair requires a valid syntax tree.');
  return { text, ast, full };
}

function localImports(ast) {
  return ast.statements.filter(node => ts.isImportDeclaration(node) && node.importClause &&
    ts.isStringLiteral(node.moduleSpecifier) && /^\.{1,2}\/[A-Za-z0-9_./-]+$/.test(node.moduleSpecifier.text));
}

function pathEdit(file, ast, issue, files) {
  const matches = localImports(ast).filter(node =>
    ast.getLineAndCharacterOfPosition(node.moduleSpecifier.getStart(ast)).line + 1 === issue.line);
  if (matches.length !== 1) return;
  const literal = matches[0].moduleSpecifier;
  const specifier = literal.text;
  const current = path.posix.normalize(path.posix.join(path.posix.dirname(file), specifier));
  if (current.startsWith('../') || resolveLocal(file, specifier, files, new Map())?.target) return;
  const ext = path.posix.extname(specifier);
  const base = value => path.posix.basename(value).replace(/\.[cm]?[jt]sx?$/i, '').toLowerCase();
  const candidates = [...files].filter(name => name !== file && base(name) === base(specifier) &&
    (!ext || name.toLowerCase().endsWith(ext.toLowerCase())) && (!file.startsWith('apps/') ||
      name.startsWith(file.split('/').slice(0, 2).join('/') + '/') || name.startsWith('packages/contracts/')));
  if (candidates.length !== 1) return;
  const target = candidates[0];
  let relative = path.posix.relative(path.posix.dirname(file), target);
  if (!relative.startsWith('.')) relative = './' + relative;
  if (!ext) relative = relative.replace(/\.[cm]?[jt]sx?$/, '');
  if (resolveLocal(file, relative, files, new Map())?.target !== target) return;
  return { start: literal.getStart(ast) + 1, end: literal.end - 1, replacement: relative, target };
}

function exported(ast, name) {
  for (const node of ast.statements) {
    if (!node.modifiers?.some(mod => mod.kind === ts.SyntaxKind.ExportKeyword) ||
        node.modifiers.some(mod => mod.kind === ts.SyntaxKind.DefaultKeyword)) continue;
    if (ts.isVariableStatement(node) && node.declarationList.declarations.some(item => item.name.getText(ast) === name)) return 'value';
    if (node.name?.text !== name) continue;
    if (ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node)) return 'value';
    if (ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node)) return 'type';
  }
}

// Only extend an existing local named import. Never add new executable modules.
async function nameEdit(root, file, ast, name, files) {
  const matches = [];
  for (const node of localImports(ast)) {
    const bindings = node.importClause.namedBindings;
    if (!bindings || !ts.isNamedImports(bindings) || !bindings.elements.length || node.importClause.isTypeOnly) continue;
    if (bindings.elements.some(item => item.name.text === name)) return;
    const target = resolveLocal(file, node.moduleSpecifier.text, files, new Map())?.target;
    if (!target || target === file) continue;
    const kind = exported((await readGenerated(root, target)).ast, name);
    if (kind) {
      const start = bindings.elements[0].getStart(ast);
      matches.push({ target, start, end: start, replacement: (kind === 'type' ? 'type ' : '') + name + ', ' });
    }
  }
  if (matches.length === 1) return matches[0];
}

async function proposeRepair(root, files, check, error) {
  const manifest = new Set(files.filter(file => /\.(?:ts|tsx)$/.test(file) && !file.startsWith('scripts/') && !file.endsWith('.config.ts')));
  let issue, name;
  if (check === 'generated sources') {
    issue = error.importIssue;
  } else if (check === 'typecheck') {
    const output = String(error.message);
    const match = /^([a-zA-Z0-9_.\/\\[\]-]+)\((\d+),\d+\): error TS2304: Cannot find name '([a-zA-Z_$][\w$]*)'\./m.exec(output);
    if (!match || output.match(/error TS\d+:/g)?.length !== 1) return;
    issue = { file: match[1].replaceAll('\\', '/'), line: Number(match[2]) };
    name = match[3];
  }
  if (!issue || !manifest.has(issue.file)) return;
  const { file, line } = issue;
  const before = await readGenerated(root, file);
  if (issue.hash && fingerprint(before.text) !== issue.hash) return;
  const edit = name ? await nameEdit(root, file, before.ast, name, manifest) : pathEdit(file, before.ast, issue, manifest);
  if (!edit) return;
  const text = before.text.slice(0, edit.start) + edit.replacement + before.text.slice(edit.end);
  return {
    evidence: { file, line, target: edit.target, kind: name ? 'missing named import' : 'relative import path',
      before: fingerprint(before.text), after: fingerprint(text) },
    async apply(signal) {
      const current = await readGenerated(root, file);
      signal?.throwIfAborted();
      if (current.text !== before.text) throw new Error('Generated source changed before repair.');
      const handle = await fs.open(current.full, 'r+');
      try {
        const stat = await handle.stat();
        if (stat.nlink !== 1 || (await handle.readFile('utf8')) !== before.text) throw new Error('Generated source changed during repair.');
        signal?.throwIfAborted();
        await handle.truncate(0);
        const data = Buffer.from(text);
        const { bytesWritten } = await handle.write(data, 0, data.length, 0);
        if (bytesWritten !== data.length) throw new Error('Incomplete generated source repair.');
      } finally { await handle.close(); }
    }
  };
}

module.exports = { proposeRepair, diagnose };
