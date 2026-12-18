// @ts-check
const { execFile } = require('node:child_process');
const { snapshot, hash } = require('./snapshot');
const path = require('node:path');
const { readSource } = require('../review/sources');

// This boundary is for an explicit local CLI invocation by the developer.
// Neither registry metadata nor the model or MCP transport supplies a command.
async function verify(directory, requirement, command, { signal = undefined, timeout = 120000 } = {}) {
  if (!/^R[1-9]\d{0,3}$/.test(requirement) || !Array.isArray(command) || !command[0] ||
      command.some(arg => typeof arg !== 'string' || arg.includes('\0'))) throw new Error('Specify a requirement ID and a test executable with arguments.');
  const before = await snapshot(directory, signal);
  if (!before.files.length || before.limited) throw new Error('Choose a smaller source folder with a non-empty, bounded snapshot.');
  const plan = before.files.find(file => file.file === 'docs/source-plan.json');
  if (plan) {
    const source = await readSource(path.join(directory, plan.file), 2 * 1024 * 1024);
    if (hash(source) !== plan.sha256) throw new Error('The source plan changed before execution.');
    const row = JSON.parse(source).coverage?.find(item => item.id === requirement);
    if (!row || !Array.isArray(row.files) || !row.files.length ||
        row.files.some(file => !before.files.some(entry => entry.file === file))) {
      throw new Error('Check the requirement ID and mapped source files before running this test.');
    }
  }
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
    /^(?:path|pathext|systemroot|windir|temp|tmp|tmpdir|lang|lc_.+|home|userprofile|appdata|localappdata|java_home|go(cache|path))$/i.test(key)));
  const start = Date.now();
  const result = await new Promise(resolve => {
    execFile(command[0], command.slice(1), { cwd: directory, shell: false, windowsHide: true, env,
      timeout, signal, maxBuffer: 512 * 1024, encoding: 'utf8' }, (error, stdout, stderr) => {
      resolve({ exit: error ? error.code ?? 'terminated' : 0, outputHash: hash(JSON.stringify([stdout, stderr])) });
    }).stdin?.end();
  });
  signal?.throwIfAborted();
  const after = await snapshot(directory, signal);
  const stale = after.digest !== before.digest || after.limited;
  return { version: 1, requirement, status: stale ? 'stale' : result.exit === 0 ? 'passed' : 'failed',
    ...result, durationMs: Date.now() - start, commandHash: hash(JSON.stringify(command)),
    digest: before.digest, afterDigest: after.digest, indexed: before.files.length, skipped: before.skipped };
}

// Local receipts describe what ran. They are never treated as signed proof or
// authority to execute another command. Only display selected metadata.
async function checkReceipt(directory, receipt) {
  if (receipt?.version !== 1 || !/^R[1-9]\d{0,3}$/.test(receipt.requirement) ||
      !['passed', 'failed', 'stale'].includes(receipt.status) ||
      ![receipt.digest, receipt.afterDigest, receipt.commandHash, receipt.outputHash].every(value => /^[a-f0-9]{64}$/.test(value))) {
    throw new Error('Expected a local verification receipt.');
  }
  const current = await snapshot(directory);
  const stale = current.limited || current.digest !== receipt.digest || receipt.afterDigest !== receipt.digest;
  return { requirement: receipt.requirement, recorded: receipt.status, current: !stale, digest: current.digest };
}

module.exports = { verify, checkReceipt };
