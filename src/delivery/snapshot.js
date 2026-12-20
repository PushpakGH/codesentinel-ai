// @ts-check
const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { readSource, within } = require('../review/sources');
const { hasSensitiveSource } = require('../services/sensitiveSource');

const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const ignored = new Set(['node_modules', 'vendor', 'target', 'dist', 'out', 'build', 'coverage', '__pycache__', 'venv', 'bin', 'obj']);
const manifests = /^(?:package\.json|pyproject\.toml|requirements.*\.txt|go\.mod|cargo\.toml|pom\.xml|build\.gradle(?:\.kts)?|.*\.csproj|composer\.json|gemfile|pubspec\.yaml|package\.swift|makefile|dockerfile|mix\.exs|deno\.json|.*\.lock|.*-lock\.(?:json|yaml))$/i;
const sensitive = /(?:^|[_.-])(?:credentials?|secrets?|tokens?|passwords?|id_rsa|private[-_]?key|api[-_]?key)(?:[_.-]|$)|\.(?:pem|key|p12|pfx|sqlite3?|db|env|jks)$/i;
const portable = /^[\p{L}\p{N}_@()[\] +.,$-]+$/u;

function safePath(file) {
  return typeof file === 'string' && file.length <= 220 && file.split('/').every(part =>
    part && !part.startsWith('.') && portable.test(part) && !/[. ]$/.test(part) &&
    !/^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i.test(part) &&
    !ignored.has(part.toLowerCase()) && !sensitive.test(part) && !hasSensitiveSource(part));
}

function category(file) {
  if (manifests.test(path.basename(file))) return 'manifest';
  if (/(?:^|[./_-])(?:tests?|specs?|e2e|__tests__)(?:[./_-]|$)/i.test(file) || /Test\.\w+$/.test(file)) return 'test';
  if (/(?:auth|policy|permissions|middleware|access|guard)/i.test(file)) return 'policy';
  if (/(?:migration|schema|database|model|repository)/i.test(file)) return 'data';
  if (/(?:routes?|controllers?|handlers?|api|server)/i.test(file)) return 'route';
  if (/(?:stories|component|styles?|theme|design)|\.css$/i.test(file)) return 'design';
  return 'source';
}

// Bound both directory traversal and bytes read. Expose paths and hashes only.
// This describes a saved source subset, never the complete machine or Git index.
async function snapshot(directory, signal = undefined, include = undefined) {
  const root = await fs.realpath(directory);
  const files = [];
  const extensions = new Map();
  let visited = 0, remaining = 24 * 1024 * 1024, skipped = 0, limited = false;
  async function walk(folder, prefix, depth) {
    signal?.throwIfAborted();
    const entries = await fs.readdir(folder, { withFileTypes: true });
    entries.sort((a, b) => Number(a.isDirectory()) - Number(b.isDirectory()) || a.name.localeCompare(b.name, 'en'));
    for (const entry of entries) {
      signal?.throwIfAborted();
      if (++visited > 6000 || files.length >= 1600) { limited = true; return; }
      const file = prefix + entry.name;
      if (!safePath(file) || (!entry.isDirectory() && include && !include(file))) { skipped++; continue; }
      if (entry.isSymbolicLink()) {
        if (include) throw new Error('Linked source cannot be verified.');
        skipped++; continue;
      }
      const candidate = path.join(folder, entry.name);
      try {
        const real = await fs.realpath(candidate);
        if (!within(root, real)) {
          if (include) throw new Error('Source outside project.');
          skipped++; continue;
        }
        if (entry.isDirectory()) {
          if (depth >= 15) limited = true;
          else await walk(real, file + '/', depth + 1);
        } else if (entry.isFile()) {
          const size = (await fs.stat(real)).size;
          if (size > remaining || size > 2 * 1024 * 1024) { limited = true; skipped++; continue; }
          remaining -= size;
          const source = await readSource(real, size);
          if (hasSensitiveSource(source)) {
            if (include) throw new Error('Restricted source.');
            skipped++; continue;
          }
          const kind = category(file);
          files.push({ file, kind, sha256: hash(source) });
          const ext = path.extname(file).toLowerCase();
          if (ext) extensions.set(ext, (extensions.get(ext) || 0) + 1);
        }
      } catch {
        signal?.throwIfAborted();
        if (include) throw new Error('Cannot safely capture the selected source subset.');
        skipped++;
      }
    }
  }
  await walk(root, '', 0);
  return { version: 1, digest: hash(JSON.stringify(files)), files, skipped, limited,
    extensions: Object.fromEntries([...extensions].sort((a, b) => b[1] - a[1]).slice(0, 24)) };
}

function inspectSnapshot(state, query = '') {
  const terms = new Set(query.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || []);
  const score = item => [...terms].reduce((n, term) => n + Number(item.file.toLowerCase().includes(term)), 0);
  const groups = {};
  for (const file of state.files) (groups[file.kind] ||= []).push(file);
  const matches = Object.fromEntries(Object.entries(groups).map(([kind, items]) => [kind,
    items.map(item => ({ item, value: score(item) })).sort((a,b) => b.value - a.value).slice(0, 8).map(hit => hit.item)]));
  return { digest: state.digest, indexed: state.files.length, skipped: state.skipped, limited: state.limited,
    extensions: state.extensions, matches, status: 'inspected', execution: 'No application or tests executed' };
}

module.exports = { hash, snapshot, inspectSnapshot, safePath };
