// @ts-check
const fs = require('node:fs/promises');
const path = require('node:path');
const ts = require('typescript');
const { folderSources, readSource, within } = require('./sources');
const { parseSource, syntaxFindings, fingerprint } = require('./reviewEngine');
const { makeReport } = require('./report');

const MAX_FILES = 1000;
const MAX_FILE_BYTES = 512 * 1024;
const MAX_TOTAL_BYTES = 16 * 1024 * 1024;
const normalize = name => name.split(path.sep).join('/');

// Resolve from the scanned inventory only. Never run project code or read a path supplied by an import.
function resolveLocal(file, specifier, inventory, folded) {
  if (!/^\.{1,2}\//.test(specifier) || /[?#\\]/.test(specifier)) return;
  const target = path.posix.join(path.posix.dirname(file), specifier);
  if (target.startsWith('../') || target.split('/').some(part => part.startsWith('.') || part === 'node_modules')) return;
  const ext = path.posix.extname(target);
  if (ext && !/^\.(?:[cm]?[jt]sx?|json)$/i.test(ext)) return;
  const candidates = [target];
  if (!ext) {
    for (const base of [target, target + '/index']) {
      for (const suffix of ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.mts', '.cts', '.json', '.d.ts']) candidates.push(base + suffix);
    }
    if (inventory.has(target + '/package.json')) return;
  } else if (/^\.[mc]?jsx?$/.test(ext)) {
    candidates.push(target.slice(0, -ext.length) + ext.replace('j', 't'));
    if (ext === '.js') candidates.push(target.slice(0, -3) + '.tsx');
  }
  const exact = candidates.find(name => inventory.has(name));
  if (exact) return { target: exact };
  const mismatch = candidates.find(name => folded.has(name.toLowerCase()));
  return mismatch ? { mismatch: folded.get(mismatch.toLowerCase()) } : { missing: true };
}

function importsOf(ast) {
  const result = [];
  function visit(node, deferred) {
    let literal;
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      const clause = ts.isImportDeclaration(node) ? node.importClause : undefined;
      const names = ts.isExportDeclaration(node) ? node.exportClause : clause?.namedBindings;
      // Type-only dependencies still need a matching file, but don't execute during initialization.
      if ((ts.isExportDeclaration(node) && node.isTypeOnly) || clause?.isTypeOnly ||
          (!clause?.name && names && 'elements' in names && names.elements.length && names.elements.every(item => item.isTypeOnly))) deferred = true;
      literal = node.moduleSpecifier;
    } else if (ts.isCallExpression(node)) {
      const dynamic = node.expression.kind === ts.SyntaxKind.ImportKeyword;
      if (dynamic || (ts.isIdentifier(node.expression) && node.expression.text === 'require')) {
        literal = node.arguments[0];
        deferred ||= dynamic;
      }
    }
    if (literal && ts.isStringLiteralLike(literal)) {
      result.push({ specifier: literal.text, line: ast.getLineAndCharacterOfPosition(literal.getStart(ast)).line + 1, deferred });
    }
    ts.forEachChild(node, child => visit(child, deferred || ts.isFunctionLike(node)));
  }
  visit(ast, false);
  return result;
}

function dependencyIssue(line, title, description, suggestion, severity = 'high') {
  return { line, title, description, suggestion, severity, type: 'dependency', source: 'local' };
}

// A back edge provides a concrete import chain. Report one example per closing module.
function findCycles(modules) {
  const visited = new Set();
  const active = new Map();
  function visit(file) {
    visited.add(file);
    active.set(file, active.size);
    const entry = modules.get(file);
    let reported = false;
    for (const [target, line] of entry.edges) {
      if (!modules.has(target)) continue;
      if (active.has(target) && !reported) {
        const cycle = [...active.keys()].slice(active.get(target)).concat(target);
        const chain = cycle.length <= 10 ? cycle : [...cycle.slice(0, 4), '…', ...cycle.slice(-4)];
        entry.issues.push(dependencyIssue(line, 'Circular module initialization', chain.join(' → '),
          'Check for values read before initialization. Move shared contracts into a module that neither side needs to initialize.', 'medium'));
        reported = true;
      }
      if (!visited.has(target)) visit(target);
    }
    active.delete(file);
  }
  for (const file of modules.keys()) if (!visited.has(file)) visit(file);
}

/**
 * @param {string} root
 * @param {{ signal?: AbortSignal, onFile?: (entry: {file: string}, index: number, total: number) => void }} [options]
 */
async function reviewWorkspace(root, { signal, onFile = () => {} } = {}) {
  const start = Date.now();
  signal?.throwIfAborted();
  const folderPath = await fs.realpath(root);
  const inventory = new Set();
  const { sources, limited, skipped } = await folderSources(folderPath, signal, { maxFiles: MAX_FILES, maxVisited: 20000, inventory });
  const folded = new Map([...inventory].map(name => [name.toLowerCase(), name]));
  const modules = new Map();
  const consumers = new Map();
  const results = [];
  let remaining = MAX_TOTAL_BYTES;
  let edges = 0;
  for (const entry of sources) {
    signal?.throwIfAborted();
    onFile(entry, results.length, sources.length);
    const file = normalize(entry.file);
    const result = { file, fullPath: entry.fullPath, issues: [], status: 'skipped' };
    results.push(result);
    if (!/^(java|type)script(react)?$/.test(entry.language)) {
      result.reason = 'Local project analysis supports JavaScript and TypeScript.';
      continue;
    }
    let source;
    try {
      const real = await fs.realpath(entry.fullPath);
      if (!within(folderPath, real)) throw new Error('Outside workspace');
      source = await readSource(real, Math.min(MAX_FILE_BYTES, remaining));
    } catch {
      result.reason = 'File unavailable, binary, or outside the local size budget.';
      continue;
    }
    remaining -= Buffer.byteLength(source);
    result.sourceHash = fingerprint(source);
    result.linesOfCode = source.split(/\r\n|\r|\n/).length;
    const ast = parseSource(source, entry.language);
    result.issues = syntaxFindings(source, entry.language, 30, ast);
    result.status = 'complete';
    if (ast.parseDiagnostics.length) {
      result.status = 'partial';
      result.reason = 'Fix syntax errors before checking imports.';
      continue;
    }
    const outgoing = new Map();
    modules.set(file, { edges: outgoing, issues: result.issues });
    for (const { specifier, line, deferred } of importsOf(ast)) {
      const resolved = resolveLocal(file, specifier, inventory, folded);
      if (!resolved) continue;
      if (resolved.target) {
        if (!consumers.has(resolved.target)) consumers.set(resolved.target, new Set());
        consumers.get(resolved.target).add(file);
        if (!deferred) outgoing.set(resolved.target, line);
        edges++;
      } else if (resolved.mismatch) {
        result.issues.push(dependencyIssue(line, 'Import casing differs from disk', `The matching file is ${resolved.mismatch}.`,
          'Match the filename exactly so the import also works on case-sensitive systems.'));
      } else if (!limited && !skipped) {
        result.issues.push(dependencyIssue(line, 'Unresolved relative import', `No local module matched ${specifier.slice(0, 180)}.`,
          'Check the relative path, generated files and bundler configuration.'));
      }
      if (result.issues.length >= 30) {
        result.status = 'partial';
        result.reason = 'Stopped after 30 findings for this file.';
        break;
      }
    }
  }
  signal?.throwIfAborted();
  findCycles(modules);
  const report = makeReport(results, { title: 'Local workspace review', mode: 'local', start, folderPath, limited, skipped });
  report.dependencies = { modules: modules.size, imports: edges, missingChecked: !limited && !skipped,
    mostImported: [...consumers].map(([file, refs]) => ({ file, consumers: refs.size }))
      .sort((a, b) => b.consumers - a.consumers || a.file.localeCompare(b.file)).slice(0, 5) };
  return report;
}

module.exports = { reviewWorkspace, importsOf, resolveLocal };
