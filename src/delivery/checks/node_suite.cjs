// Never invoke package scripts or dependency installers.
const { spawnSync } = require('node:child_process');
if (process.argv[2] === '--syntax') {
  for (const name of process.argv.slice(3)) {
    const check = spawnSync(process.execPath, ['--check', './' + name], { stdio: 'inherit' });
    if (check.status !== 0) throw new Error('Syntax error in ' + name);
  }
  process.exit(0);
}
for (const name of process.argv.slice(2)) {
  const run = spawnSync(process.execPath, ['--test', '--test-reporter=tap', './' + name],
    { encoding: 'utf8', maxBuffer: 128 * 1024 });
  if (run.status !== 0 || !/^# pass [1-9]\d*$/m.test(run.stdout)) {
    console.error(run.stdout, run.stderr);
    throw new Error('Expected active passing node:test cases in ' + name);
  }
}
