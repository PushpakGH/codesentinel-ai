// @ts-check
const fs = require('node:fs/promises');
const path = require('node:path');
const { readSource, within } = require('../review/sources');
const { hasSensitiveSource } = require('../services/sensitiveSource');
const { hash, safePath } = require('./snapshot');

// Only replace existing, saved text files. No creates, deletes or mixed
// filesystem operations in the same editor transaction.
async function checkTargets(directory, files) {
  const root = await fs.realpath(directory);
  const targets = [];
  for (const item of files) {
    if (!safePath(item.path) || !item.baseSha256) throw new Error('Each existing file needs a safe path and its original SHA-256.');
    const target = path.join(root, item.path);
    const real = await fs.realpath(target);
    const info = await fs.lstat(target);
    if (!within(root, real) || path.relative(target, real) || !info.isFile() || info.nlink !== 1) {
      throw new Error('Refusing a linked or outside-workspace target.');
    }
    const original = await readSource(real, 256 * 1024);
    if (hasSensitiveSource(original) || hash(original) !== item.baseSha256) {
      throw new Error('Stale or restricted source. Refresh the project snapshot before changing ' + item.path);
    }
    targets.push({ ...item, original, target });
  }
  return targets;
}

module.exports = { checkTargets };
