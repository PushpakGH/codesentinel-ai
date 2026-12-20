// Optional VS Code extension-host trial. Only the masked input sees a key.
// Run with a disposable profile. Never persist the key or provider responses.
const vscode = require('vscode');
const fs = require('node:fs/promises');
const path = require('node:path');
const { freeWriter, assertFree } = require('../src/delivery/freeKiro');
const { proposeSource, prepareSource } = require('../src/delivery/sourcePlan');
const { isolate } = require('../src/delivery/isolation');
const studio = process.env.SENTINEL_AUTO_TRIAL === 'impress';
const atlas = process.env.SENTINEL_AUTO_TRIAL === 'atlas';
const auto = atlas || studio || process.env.SENTINEL_AUTO_TRIAL === 'harbor';
const { prompt, stack, contract } = atlas ? require('./isolation/atlas.cjs') : studio ? require('./isolation/impress.cjs') :
  auto ? require('./isolation/harbor.cjs') : require('./liveIsolation.cjs');
const model = 'qwen/qwen3-coder-plus:free';

async function run() {
  const out = process.env.SENTINEL_TRIAL_DIR;
  const state = async (phase, details = {}) => fs.writeFile(path.join(out, 'state.json'), JSON.stringify({ model, phase, ...details }));
  let calls = 0;
  try {
    await state('catalog');
    await assertFree(model);
    await state('waiting for masked input');
    const key = (await vscode.window.showInputBox({ password: true, ignoreFocusOut: true,
      title: 'CodeSentinel · ' + (atlas ? 'Atlas' : studio ? 'Impress' : auto ? 'Harbor' : 'Relay') + ' live test · free xKiro only',
      prompt: 'Paste the xKiro key and press Enter. One build plus at most two repairs. Key stays in memory.',
      placeHolder: 'xKiro API key' }))?.trim();
    if (!key) return state('cancelled');
    const send = freeWriter(model, key);
    const writer = async (system, input) => {
      if (calls >= 3) throw new Error('Request budget reached');
      await state('contacting free model', { calls: ++calls });
      return send(system, { ...input, contract });
    };
    writer.sourceBudget = send.sourceBudget;
    const kit = atlas ? require('../src/registry/reactKit').reactKit(stack) :
      studio ? require('../src/registry/webKit').webKit(stack) : [];
    const bundle = await proposeSource(prompt, stack, async (raw, options) => {
      const generated = await writer(auto ? options.systemPrompt + ' Follow the supplied HTTP, browser and file contract precisely.' : options.systemPrompt +
        ' Use exactly server.py and index.html as runnable source, no third-party dependencies. Additional README.md and test files are allowed. ' +
        'The independent acceptance suite requires the stated HTTP contract exactly. For login, registration, logout, create ticket and state changes, use accessible English buttons. ' +
        'Use a polished compact responsive work queue, filter and ticket detail with real actions. Return the JSON bundle only.', JSON.parse(raw));
      return generated.text;
    }, undefined, kit, kit.map(entry => entry.item.name));
    const plan = prepareSource(prompt, bundle);
    await fs.writeFile(path.join(out, 'request.json'), JSON.stringify({ prompt, bundle, digest: plan.digest, model }));
    const profile = auto ? (await require('../src/delivery/toolchains').recommend(plan)).profile :
      JSON.parse(await fs.readFile(path.join(out, 'api.json'), 'utf8'));
    if (!profile || (atlas && profile.suite !== 'mern-v1')) return state('No compatible toolchain', { calls });
    await fs.writeFile(path.join(out, 'selected.json'), JSON.stringify(profile));
    await state('isolated verification', { calls, suite: profile.suite });
    const result = await isolate(prompt, bundle, profile, { writer, maxRepairs: 2 });
    await fs.writeFile(path.join(out, 'checked.json'), JSON.stringify({ prompt, bundle: result.bundle, report: result.report, digest: result.digest }));
    await state(result.status, { calls, reason: result.reason, suite: profile.suite,
      steps: result.report.attempts.map(a => a.checks.map(c => c.status)) });
  } catch (error) {
    const msg = String(error.message);
    await state('stopped', { calls, reason: /^(?:Free xKiro request|The catalog|Invalid, incomplete|Invalid source|Invalid registry|The model changed|Expected a single|Start a local Docker|Could not start the restricted|Use a separate|Use a complete|Repair unavailable|Free model verification)/.test(msg)
      ? msg.slice(0, 150) : 'Local trial failed validation or connection. No fallback.' });
  }
}
module.exports = { run };
