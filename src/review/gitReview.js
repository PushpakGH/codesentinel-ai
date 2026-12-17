const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const path = require('node:path');
const { MAX_BYTES, MAX_FILES, languageFor, within } = require('./sources');

const execute = promisify(execFile);

async function git(cwd, args, signal, maxBuffer = 1024 * 1024) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) =>
    !/^GIT_(?:DIR|WORK_TREE|INDEX_FILE|EXTERNAL_DIFF|CONFIG_COUNT|CONFIG_PARAMETERS|CONFIG_(?:KEY|VALUE)_\d+)$/i.test(name)));
  env.GIT_OPTIONAL_LOCKS = '0';
  env.GIT_TERMINAL_PROMPT = '0';
  const { stdout } = await execute('git', ['--literal-pathspecs', ...args], { cwd, encoding: 'utf8', maxBuffer, timeout: 10000, signal, windowsHide: true, env });
  return stdout;
}

function addedLines(patch) {
  const additions = new Map();
  let line = 0;
  for (const entry of patch.split(/\r?\n/)) {
    if (entry.startsWith('@@ ')) {
      line = Number(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(entry)?.[1] || 0);
    } else if (line && (entry[0] === '+' || entry[0] === ' ')) {
      if (entry[0] === '+') additions.set(line, entry.slice(1));
      line++;
    }
  }
  return additions;
}

async function stagedSources(cwd, signal) {
  const root = (await git(cwd, ['rev-parse', '--show-toplevel'], signal)).trimEnd();
  const opts = ['diff', '--cached', '--no-ext-diff', '--no-textconv', '--no-renames', '--diff-filter=AMT'];
  const names = (await git(root, [...opts, '--name-only', '-z', '--'], signal)).split('\0').filter(Boolean);
  const candidates = names.filter(languageFor);
  const sources = [];
  let skipped = names.length - candidates.length;
  for (const file of candidates.slice(0, MAX_FILES)) {
    signal?.throwIfAborted();
    const fullPath = path.resolve(root, file);
    if (!within(root, fullPath)) { skipped++; continue; }
    try {
      const indexEntry = await git(root, ['ls-files', '--stage', '-z', '--', file], signal);
      const blob = /^100(?:644|755) ([a-f\d]{40,64}) 0\t/.exec(indexEntry)?.[1];
      if (!blob) { skipped++; continue; }
      const patch = await git(root, [...opts, '--unified=0', '--', file], signal);
      const focus = addedLines(patch);
      if (!focus.size) { skipped++; continue; }
      const source = (await git(root, ['cat-file', 'blob', blob], signal, MAX_BYTES)).replace(/^\uFEFF/, '');
      const lines = source.split(/\r\n|\r|\n/);
      if (source.includes('\0') || [...focus].some(([line, value]) => lines[line - 1] !== value.replace(/^\uFEFF/, ''))) { skipped++; continue; }
      sources.push({ file, fullPath, source, language: languageFor(file), focusLines: [...focus.keys()] });
    } catch {
      signal?.throwIfAborted();
      skipped++;
    }
  }
  return { sources, skipped, limited: candidates.length > MAX_FILES, root };
}

module.exports = { git, stagedSources, addedLines };
