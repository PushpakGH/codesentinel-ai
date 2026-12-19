// Opt-in live generation. Only source requests to an installed local model.
// The independent checks and the app execute exclusively through the isolated runner.
const fs = require('node:fs/promises');
const path = require('node:path');
const { localWriter } = require('../src/delivery/offlineModel');
const { prepareSource } = require('../src/delivery/sourcePlan');
const { hash } = require('../src/delivery/snapshot');

const prompt = 'Build Relay repair desk with private ticket ownership and persisted status transitions';
const stack = 'Python 3.12 standard library, SQLite, vanilla HTML/CSS/JS';
const contract = [
  'Implement the Relay equipment repair desk. Run python server.py, serve index.html at / on 127.0.0.1:8080. Same-origin app. No dependencies. SQLite relay.db in current directory.',
  'JSON HTTP API: POST /api/register and POST /api/login take {username,password}. Success 200 or 201. Login sets a random opaque HttpOnly SameSite=Strict session cookie. Store salted password hashes with PBKDF2. POST /api/logout revokes the session.',
  'GET /api/tickets returns JSON array of only the signed-in owner tickets. POST /api/tickets accepts {title,priority} where priority is low or high. Require nonblank title. Ignore forged owner fields. Return 201 with JSON ticket object {id,title,priority,status,version}. Start open version 1.',
  'PATCH /api/tickets/{id} accepts {status,version}. Only open to working to closed. Require atomic update matching owner and version. Increment version and return updated ticket with 200. Stale versions or illegal state 409. Other owner 404. Bad input 400. Unauthenticated ticket routes 401.',
  'GET /api/tickets/{id}/history returns a JSON array of {status} objects including creation and transitions in order. Scope history by owner. Persist tickets and history atomically. Use parameterized SQL and ThreadingHTTPServer. Return JSON on all API paths.',
  'Browser UI has register, login, logout, ticket creation, priority, search filter, visible counts, advance action, history and error states. Responsive typography, deep teal and warm ivory, accessible forms. Use textContent for user data.'
];
const acceptance = [
  { id: 'R1', scenario: 'Open the desk and create, filter and inspect a high priority repair.' },
  { id: 'R2', scenario: 'Reject anonymous and cross-user access, including history and logout replay.' },
  { id: 'R3', scenario: 'Reject a stale competing update and confirm history after restart.' }
];
async function generate(directory, model) {
  await fs.mkdir(directory);
  const writer = await localWriter(model);
  const files = [], evidence = [];
  for (const name of ['server.py','index.html']) {
    console.log('Requesting ' + name + ' from ' + model);
    const { text, ...meta } = await writer(
      'You are a software engineer. Return ONLY complete executable file contents for the requested file. No explanation, no Markdown. Be concise and implement every relevant detail. No external network or packages.',
      { prompt, stack, contract, file: name, guidance: name === 'server.py' ?
        'Supply only the server. Use a fresh sqlite3 connection per request. Handle missing sessions. Serve the existing index.html from working directory. Keep under 240 lines.' :
        'Supply one HTML file with embedded CSS and JavaScript using the API contract exactly. Use labeled inputs. No third-party assets. Keep under 230 lines.' });
    const content = text + '\n';
    files.push({ path: name, content, requirements: ['R1','R2','R3'] });
    evidence.push({ file: name, ...meta, sha256: hash(content) });
    await fs.writeFile(path.join(directory, name + '.txt'), content, { flag: 'wx' });
    console.log(name, meta.tokens, hash(content));
  }
  const bundle = { stack, files, acceptance };
  const digest = prepareSource(prompt, bundle).digest;
  await fs.writeFile(path.join(directory,'request.json'), JSON.stringify({ prompt, bundle, evidence, digest }, null, 2));
  console.log('Generated proposal', digest);
}
async function profile(directory, browser) {
  const read = async name => ({ path: name, content: await fs.readFile(path.join(__dirname, 'isolation', name), 'utf8') });
  const requirements = acceptance.map(({ id }) => id);
  const result = { version: 1, image: browser ? 'codesentinel-relay-check:1' : 'python:3.12-slim',
    editable: ['server.py','index.html'], checks: [await read('relayCheck.py')],
    steps: [{ name: 'Compile', argv: ['python','-m','py_compile','server.py'], requirements: [], seconds: 15 },
      { name: 'API and persistence', argv: ['python','-I','/input/checks/relayCheck.py'], requirements, seconds: 45 }] };
  if (browser) {
    result.checks.push(await read('browser.py'));
    result.steps.push({ name: 'Browser', argv: ['python','-I','/input/checks/browser.py'], requirements, seconds: 100 });
  }
  await fs.writeFile(path.join(directory, browser ? 'browser.json' : 'api.json'), JSON.stringify(result, null, 2));
  return result;
}
if (require.main === module) (process.argv[3] === '--profile' ? profile(process.argv[2], process.argv.includes('--browser')) :
  generate(process.argv[2], process.argv[3])).catch(error => { console.error(error.message); process.exitCode = 1; });
module.exports = { contract, prompt, stack, acceptance, profile };
