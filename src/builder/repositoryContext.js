// @ts-check
const fs = require('node:fs/promises');
const path = require('node:path');
const ts = require('typescript');
const { readSource, folderSources, within } = require('../review/sources');
const { parseSource, fingerprint, hasSensitiveSource } = require('../review/reviewEngine');
const { importsOf, resolveLocal } = require('../review/workspaceReview');
const { blocks } = require('../registry/designBlocks');

// Cache only structural metadata. Re-read and hash saved files to catch renames,
// deletions, and same-size edits even on coarse timestamp filesystems.
const cache = new Map();
const libraries = new Map(Object.values(blocks).filter(block => block.entry).map(block => [block.dependency, block.registry]));
const sensitive = /password|credential|privatekey|apikey|secret|token|sessionid|authorization/i;
const words = value => value.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase().match(/[a-z0-9]+/g) || [];
const title = value => value.charAt(0).toUpperCase() + value.slice(1);
const plural = name => /[^aeiou]y$/.test(name) ? name.slice(0, -1) + 'ies' : name + (/(s|x|ch|sh)$/.test(name) ? 'es' : 's');

function shape(node) {
  const members = ts.isInterfaceDeclaration(node) && !node.heritageClauses ? node.members :
    ts.isTypeAliasDeclaration(node) && ts.isTypeLiteralNode(node.type) ? node.type.members : undefined;
  if (!members || node.typeParameters || members.length > 14) return;
  const fields = [];
  for (const member of members) {
    if (!ts.isPropertySignature(member) || !ts.isIdentifier(member.name) || !member.type) return;
    const key = member.name.text;
    if (['id', 'createdAt', 'updatedAt', 'deletedAt'].includes(key)) continue;
    if (member.questionToken || !/^[a-z][a-zA-Z0-9]{0,23}$/.test(key) ||
        sensitive.test(key) || ['constructor', 'prototype'].includes(key)) return;
    const type = member.type;
    const label = title(words(key).join(' '));
    if (type.kind === ts.SyntaxKind.StringKeyword) fields.push({ key, label, type: 'text' });
    else if (type.kind === ts.SyntaxKind.NumberKeyword) fields.push({ key, label, type: 'number' });
    else if (type.kind === ts.SyntaxKind.BooleanKeyword) fields.push({ key, label, type: 'boolean' });
    else if (ts.isTypeReferenceNode(type) && ts.isIdentifier(type.typeName) && type.typeName.text === 'Date') {
      fields.push({ key, label, type: 'date' });
    } else if (ts.isUnionTypeNode(type) && type.types.length >= 2 && type.types.length <= 12) {
      const options = type.types.map(item => ts.isLiteralTypeNode(item) && ts.isStringLiteral(item.literal) ? item.literal.text : '');
      if (new Set(options).size !== options.length || options.some(value =>
        !/^[A-Za-z][A-Za-z0-9 -]{0,35}$/.test(value) || value.trim() !== value || sensitive.test(value))) return;
      fields.push({ key, label, type: 'select', options });
    } else return;
  }
  if (fields.length > 10 || !fields.some(field => field.type === 'text' && !field.key.endsWith('Id'))) return;
  return fields;
}

function inspect(source, language) {
  if (hasSensitiveSource(source)) return;
  const ast = parseSource(source, language);
  if (ast.parseDiagnostics.length) return;
  const symbols = [];
  const models = [];
  for (const node of ast.statements) {
    if (!ts.canHaveModifiers(node) || !ts.getModifiers(node)?.some(item => item.kind === ts.SyntaxKind.ExportKeyword)) continue;
    const names = ts.isVariableStatement(node) ? node.declarationList.declarations.map(d => d.name) :
      ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node) || ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node) ? [node.name] : [];
    for (const name of names) {
      if (!name || !ts.isIdentifier(name) || !/^[a-zA-Z][a-zA-Z0-9]{1,39}$/.test(name.text) || sensitive.test(name.text)) continue;
      if (symbols.length < 24) symbols.push(name.text);
      const fields = shape(node);
      if (fields && models.length < 10 && /^[A-Z]/.test(name.text)) models.push({ name: name.text, fields });
    }
  }
  const imports = importsOf(ast).slice(0, 80).map(item => item.specifier).filter(s => s.length <= 180);
  return { symbols, models, imports };
}

function collections(models, terms) {
  const unique = new Map();
  for (const model of models) {
    const slug = plural(words(model.name).join('-'));
    if (!/^[a-z][a-z0-9-]{0,30}$/.test(slug) || slug === 'health') continue;
    const name = model.name.toLowerCase();
    unique.set(name, unique.has(name) ? null : { ...model, slug });
  }
  const selected = new Map();
  function add(model, chain) {
    if (selected.has(model.slug)) return;
    if (chain.has(model.slug) || chain.size >= 5) throw new Error('Unsupported relationship');
    const fields = model.fields.map(field => {
      if (field.key === 'name') return { ...field, label: (model.name + ' name').slice(0, 40) };
      if (field.type !== 'text' || !field.key.endsWith('Id')) return field;
      const parent = unique.get(field.key.slice(0, -2).toLowerCase());
      if (!parent) throw new Error('Unknown relationship');
      add(parent, new Set([...chain, model.slug]));
      return { key: field.key, label: parent.name, type: 'relation', collection: parent.slug };
    });
    selected.set(model.slug, { slug: model.slug, label: model.name, fields, view: 'table' });
  }
  try {
    for (const model of unique.values()) {
      if (!model) continue;
      const names = words(model.name);
      if (names.every(key => terms.has(key) || terms.has(plural(key)))) add(model, new Set());
    }
  } catch { return []; }
  return selected.size <= 5 ? [...selected.values()] : [];
}

/** @param {string} root @param {string} query @param {AbortSignal} [signal] */
async function repositoryContext(root, query, signal) {
  signal?.throwIfAborted();
  const base = await fs.realpath(root);
  const inventory = new Set();
  const scan = await folderSources(base, signal, { maxFiles: 1000, maxVisited: 20000, inventory });
  const folded = new Map([...inventory].map(file => [file.toLowerCase(), file]));
  const terms = new Set(words(query).filter(word => word.length > 2));
  const modules = new Map();
  const registries = new Set();
  const packages = new Set();
  let remaining = 16 * 1024 * 1024;
  let reused = 0;
  let skipped = scan.skipped;
  for (const entry of scan.sources) {
    signal?.throwIfAborted();
    const file = entry.file.split(path.sep).join('/');
    if (!/^(java|type)script/.test(entry.language) || !/^[\w./@()[\] -]{1,160}$/.test(file) ||
        sensitive.test(file.replace(/[-_.]/g, '')) || hasSensitiveSource(file) ||
        /(^|\/)(?:__tests__|tests?|fixtures?|vendor)\/|\.(?:d|spec|test)\.[cm]?[jt]sx?$/i.test(file)) continue;
    try {
      const real = await fs.realpath(entry.fullPath);
      if (!within(base, real)) { skipped++; continue; }
      const source = await readSource(real, Math.min(256 * 1024, remaining));
      remaining -= Buffer.byteLength(source);
      const key = entry.language + ':' + fingerprint(source);
      let meta = cache.get(key);
      if (meta) reused++;
      else {
        meta = inspect(source, entry.language);
        if (!meta) { skipped++; continue; }
        if (cache.size >= 1000) cache.delete(cache.keys().next().value);
        cache.set(key, meta);
      }
      const links = [];
      for (const specifier of meta.imports) {
        const library = libraries.get(specifier) || libraries.get(specifier.split('/').slice(0, 2).join('/'));
        if (library) registries.add(library);
        const dependency = specifier.split('/')[0];
        if (['next', 'vite', 'react', 'mongodb', 'mongoose', 'express'].includes(dependency)) packages.add(dependency);
        const resolved = resolveLocal(file, specifier, inventory, folded);
        if (resolved?.target) links.push(resolved.target);
      }
      const matches = new Set(words(file + ' ' + meta.symbols.join(' ')).filter(word => terms.has(word) || terms.has(plural(word))));
      modules.set(file, { ...meta, file, links, score: matches.size * 4 });
    } catch { skipped++; }
  }
  signal?.throwIfAborted();
  const ranked = [...modules.values()];
  for (const entry of ranked) {
    for (const link of new Set(entry.links)) {
      const target = modules.get(link);
      if (!target) continue;
      if (entry.score >= 4 && target.score < 4) target.score = 2;
      if (target.score >= 4 && entry.score < 4) entry.score = 1;
    }
  }
  ranked.sort((a,b) => b.score - a.score || a.file.localeCompare(b.file));
  const entities = collections(ranked.flatMap(item => item.models), terms);
  const matches = ranked.filter(item => item.score).slice(0, 6)
    .map(({ file, symbols }) => ({ file, exports: symbols.slice(0, 8) }));
  const context = { matches, registries: [...registries], packages: [...packages].sort(), entities };
  if (JSON.stringify(context).length > 6000) throw new Error('Repository context is too large. Narrow your project description.');
  return { context: structuredClone(context), stats: { indexed: modules.size, reused, skipped, limited: scan.limited } };
}

module.exports = { repositoryContext };
