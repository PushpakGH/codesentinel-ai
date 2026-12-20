const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { prepareSource, proposeSource } = require('../src/delivery/sourcePlan');
const { environment } = require('../src/delivery/environments');
const { journey } = require('../src/delivery/journeys');
const { detect } = require('../src/delivery/toolchains');
const { webKit } = require('../src/registry/webKit');
const { shortlist } = require('../src/delivery/kit');
const { isolate } = require('../src/delivery/isolation');
const { hash } = require('../src/delivery/snapshot');
const { planChange, verifyChange } = require('../src/delivery/repository');

const prompt = 'Build a print studio';
const draft = sources => ({ stack: 'HTML', acceptance: [{ id: 'R1', scenario: 'Open the studio' }],
  files: Object.entries(sources).map(([path,content]) => ({ path,content,requirements:['R1'] })) });
const plan = sources => prepareSource(prompt,draft(sources));
const app = { 'server.py':'from flask import Flask', 'requirements.txt':'Flask==3.1.3', 'index.html':'<html>Ready</html>' };
const hooks = 'username password register login logout title create list search'.split(' ')
  .map(name => '<div data-cs="' + name + '"></div>').join('');
const resolve = async () => ({ id: 'local-test' });
const pass = profile => ({ checks: profile.steps.map(({ name }) => ({ name, status:'passed' })) });
const fail = { checks: [], failure:{ name:'Responsive browser', diagnostic:'Regression' } };

test('native registry suggestions use relevant terms and require the chosen source', async () => {
  const kit = webKit('HTML');
  expect(webKit('React + Vite')).toEqual([]);
  expect(shortlist(kit, 'Build a clinic schedule with accounts')).toEqual([]);
  expect(shortlist(kit, 'Create a job queue with filtering by status').map(i=>i.name).sort())
    .toEqual(['filter-bar','stage-track']);
  const propose = async selection => proposeSource(prompt, 'HTML', async raw => {
    expect(JSON.parse(raw).requiredComponents).toEqual(['art-print']);
    expect(raw).not.toContain('class ArtPrint');
    return JSON.stringify({ ...draft(app),useRegistry:selection });
  },undefined,kit,['art-print']);
  await expect(propose([])).rejects.toThrow('omitted');
  const bundle = await propose([{name:'art-print',requirements:['R1']}]);
  const selected = prepareSource(prompt, bundle);
  expect(journey(selected).components[0].digest).toBe(hash(kit[0].item.files[0].content));
  expect(detect(selected,true).profile.editable).not.toContain('components/art-print.js');
  const substitute = plan({ ...app,'components/art-print.js':'// replacement' });
  expect(journey(substitute).components).toHaveLength(0);
});

test('annotated controls select private journeys and never silently downgrade partial markup', () => {
  const proposed = plan({ ...app,'index.html':hooks });
  expect(journey(proposed).steps).toEqual(['register-login','create-record','filter-records','reload-record','logout','switch-owner']);
  expect(detect(proposed,false).profile).toBeNull();
  const { profile } = detect(proposed,true);
  expect(profile.image).toBe('codesentinel-flask-web:3.1.3');
  expect(profile.steps[0].name).toBe('Check dependency versions');
  expect(JSON.parse(profile.checks.find(f=>f.path==='journey.json').content)).toEqual(journey(proposed));
  expect(detect(plan({ ...app,'index.html':hooks.replace('login','missing') }),true).reason).toMatch(/needs username/);
});

test('environment identity accounts for locks, ordering and ecosystem', () => {
  const node = (deps,lock='same') => environment(plan({
    'package.json':JSON.stringify({ dependencies:deps }), 'package-lock.json':lock
  }));
  const deps = { a:'1.2.3', '@foo/bar':'3.2.1' };
  expect(node(deps)).toEqual(node({ '@foo/bar':'3.2.1',a:'1.2.3' }));
  expect(node(deps).image).not.toEqual(node(deps,'changed').image);
  expect(environment(plan({'package.json':'{"dependencies":{"flask":"3.1.3"}}'})).image).toMatch(/node-deps/);
  expect(()=>node({a:'file:../path'})).toThrow();
  expect(()=>node({'../a':'1.2.3'})).toThrow();
  expect(()=>environment(plan({'requirements.txt':'--extra-index-url example'}))).toThrow();
  expect(()=>environment(plan({'requirements.txt':'foo-Bar==1.2.3\nfoo_bar==2.0.0'}))).toThrow();
});

test('large HTML journey failures supply the visible event handler to bounded repair', async () => {
  const bundle = draft({ ...app,'index.html':hooks+'\n'+'<!-- padding -->\n'.repeat(1300)+'function logout() {}' });
  const { profile } = detect(prepareSource(prompt,bundle),true);
  const failure = { name:profile.steps.at(-1).name, diagnostic:'Journey step switch-owner failed at 390px' };
  const run = jest.fn().mockResolvedValueOnce({ checks:[], failure }).mockResolvedValueOnce(pass(profile));
  let supplied;
  const writer = async (_,context) => {
    supplied = context.files[0];
    return { text: JSON.stringify({edits:[{ path:supplied.path,start:supplied.last,end:supplied.last,
      code:'function logout() { clearPrivateState(); }' }]}) };
  };
  const result = await isolate(prompt,bundle,profile,{run,resolve,writer,maxRepairs:1});
  expect(supplied.path).toBe('index.html');
  expect(supplied.lines).toContain('function logout()');
  expect(supplied.first).toBeGreaterThan(1);
  expect(result.status).toBe('passed');
});

describe('saved source comparisons', () => {
  let dir, change;
  const baseline = '<html>before</html>';
  const proposal = content => {
    const bundle = draft({'index.html':content});
    bundle.files[0].baseSha256 = hash(baseline);
    return bundle;
  };
  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(),'sentinel-compare-'));
    await fs.writeFile(path.join(dir,'index.html'),baseline);
    await fs.writeFile(path.join(dir,'.env'),'local-only');
    await fs.writeFile(path.join(dir,'style.css'),'body{}');
    change = await planChange(dir,prompt,proposal('<html>after</html>'));
  });
  afterEach(async () => fs.rm(dir,{recursive:true,force:true}));
  test.each(['baseline-failed','change-failed','change-passed'])('%s uses a single resolved image and preserves disk',async status=>{
    const resolveOnce = jest.fn(resolve);
    const run = jest.fn().mockResolvedValueOnce(status==='baseline-failed'?fail:pass(change.profile))
      .mockResolvedValueOnce(status==='change-failed'?fail:pass(change.profile));
    expect((await verifyChange(dir,change,{resolve:resolveOnce,run})).status).toEqual(status);
    expect(run).toHaveBeenCalledTimes(status==='baseline-failed'?1:2);
    expect(resolveOnce).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(run.mock.calls)).not.toContain('local-only');
    expect(await fs.readFile(path.join(dir,'index.html'),'utf8')).toBe(baseline);
  });
  test('refuses changed checks, stale secondary files and changes to test files',async()=>{
    await expect(planChange(dir,prompt,proposal(hooks))).rejects.toThrow('suite');
    const run = async () => {
      await fs.writeFile(path.join(dir,'style.css'),'html{}');
      return pass(change.profile);
    };
    await expect(verifyChange(dir,change,{resolve,run})).rejects.toThrow('changed');
    await fs.writeFile(path.join(dir,'test_app.py'),'import unittest');
    const testEdit = draft({'test_app.py':'pass'});
    testEdit.files[0].baseSha256 = hash('import unittest');
    await expect(planChange(dir,prompt,testEdit)).rejects.toThrow('application edits');
  });
});
