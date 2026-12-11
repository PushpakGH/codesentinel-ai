const fs = require('node:fs/promises');
const path = require('node:path');
const { MAX_SOURCE } = require('./reviewEngine');

const LANGUAGES = { '.js': 'javascript', '.mjs': 'javascript', '.cjs': 'javascript', '.jsx': 'javascriptreact',
  '.ts': 'typescript', '.mts': 'typescript', '.cts': 'typescript', '.tsx': 'typescriptreact', '.py': 'python',
  '.java': 'java', '.cpp': 'cpp', '.c': 'c', '.cs': 'csharp', '.go': 'go', '.rb': 'ruby', '.php': 'php',
  '.swift': 'swift', '.kt': 'kotlin', '.rs': 'rust' };
const IGNORED = new Set(['node_modules', 'dist', 'build', 'coverage', 'out', 'target', 'venv', '__pycache__']);
const MAX_BYTES = MAX_SOURCE * 4;
const MAX_FILES = 20;

function languageFor(filename) {
  const segments = filename.toLowerCase().split(/[\\/]/);
  if (segments.slice(0, -1).some(name => name.startsWith('.') || IGNORED.has(name))) return undefined;
  const name = path.basename(filename).toLowerCase();
  if (name.startsWith('.') || /(?:^|[._-])(?:credentials?|secrets?|private[-_]key)(?:[._-]|$)/.test(name)) return undefined;
  return LANGUAGES[path.extname(name)];
}

function within(root, candidate) {
  const rel = path.relative(root, candidate);
  return rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
}

async function readSource(fullPath) {
  const handle = await fs.open(fullPath, 'r');
  try {
    const file = await handle.stat();
    if (!file.isFile() || file.size > MAX_BYTES) throw new Error('File exceeds the review size limit or is unavailable.');
    const bytes = Buffer.alloc(MAX_BYTES + 1);
    let bytesRead = 0;
    while (bytesRead < bytes.length) {
      const chunk = await handle.read(bytes, bytesRead, bytes.length - bytesRead, bytesRead);
      if (!chunk.bytesRead) break;
      bytesRead += chunk.bytesRead;
    }
    if (bytesRead > MAX_BYTES) throw new Error('File exceeds the review size limit.');
    const data = bytes.subarray(0, bytesRead).toString('utf8');
    if (data.includes('\0')) throw new Error('Binary files are outside the review scope.');
    return data.replace(/^\uFEFF/, '');
  } finally { await handle.close(); }
}

async function folderSources(root, signal) {
  const sources = [];
  let visited = 0;
  let skipped = 0;
  async function walk(directory) {
    signal?.throwIfAborted();
    let items;
    try { items = await fs.readdir(directory, { withFileTypes: true }); }
    catch (error) { if (directory === root) throw error; skipped++; return; }
    items.sort((a, b) => a.name.localeCompare(b.name));
    for (const item of items) {
      if (visited >= 4000 || sources.length > MAX_FILES) return;
      visited++;
      if (item.name.startsWith('.') || IGNORED.has(item.name)) continue;
      const fullPath = path.join(directory, item.name);
      if (item.isDirectory()) await walk(fullPath);
      else if (item.isFile()) {
        const file = path.relative(root, fullPath);
        const language = languageFor(file);
        if (language) sources.push({ file, fullPath, language });
      }
    }
  }
  await walk(root);
  return { sources: sources.slice(0, MAX_FILES), skipped, limited: sources.length > MAX_FILES || visited >= 4000 };
}

module.exports = { MAX_BYTES, MAX_FILES, languageFor, within, readSource, folderSources };
