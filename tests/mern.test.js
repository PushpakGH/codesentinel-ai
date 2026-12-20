const { fixture } = require('./smokeMern.cjs');
const { prepareSource } = require('../src/delivery/sourcePlan');
const { detect } = require('../src/delivery/toolchains');
const { isolate } = require('../src/delivery/isolation');
const { reactKit } = require('../src/registry/reactKit');
const { supports } = require('../src/delivery/mern');
const { environment } = require('../src/delivery/environments');
const { shortlist } = require('../src/delivery/kit');

test('MERN selection honors the native driver and defers other stack layouts', () => {
  const {stack,prompt} = require('./isolation/atlas.cjs');
  expect(supports(stack)).toBe(true);
  expect(supports('MERN with Mongoose')).toBe(false);
  expect(supports('React Native MERN')).toBe(false);
  expect(reactKit('React Native')).toEqual([]);
  const choices = shortlist(reactKit(stack),prompt);
  expect(choices.flatMap(c => c.files[0].exports).sort()).toEqual(['FieldPanorama','StageProgress','StageTabs']);
});

test('detects actual React files and exact pins, fixes tests and registry in the profile',async()=>{
  const {prompt,bundle} = await fixture();
  const plan = prepareSource(prompt,bundle);
  const {profile} = detect(plan);
  expect(profile.suite).toBe('mern-v1');
  expect(profile.image).toBe('codesentinel-mern:1');
  expect(profile.editable).toEqual(['index.html','server.js','src/main.jsx']);
  const journey = JSON.parse(profile.checks.find(c=>c.path==='journey.json').content);
  expect(journey.steps).toEqual(['create-record','reload-record','open-detail','reload-detail','back-to-list','render-components']);
  expect(journey.components.map(c=>c.react)).toEqual(['stage-tabs','stage-progress','field-panorama']);
  const lock = bundle.files.find(f=>f.path==='package-lock.json');
  lock.content += ' ';
  const altered = prepareSource(prompt,bundle);
  expect(environment(altered).image).not.toEqual(profile.image);
  expect(detect(altered).profile).toBeNull();
});

test('incomplete navigation and missing persistence hooks cannot silently pass as startup checks',async()=>{
  const {prompt,bundle} = await fixture();
  const file = bundle.files.find(f=>f.path==='src/main.jsx');
  file.content = file.content.replace('data-cs="back"','');
  expect(detect(prepareSource(prompt,bundle)).reason).toMatch(/Routed records/);
  file.content = '<main>Hello</main>';
  expect(detect(prepareSource(prompt,bundle)).reason).toMatch(/record journey/);
});

test('one rejected edit can be corrected without spending an extra run or modifying checks',async()=>{
  const {prompt,bundle} = await fixture();
  const {profile} = detect(prepareSource(prompt,bundle));
  const failure = {name:profile.steps.at(-1).name,diagnostic:'Journey step open-detail failed at 390px'};
  const run = jest.fn().mockResolvedValueOnce({failure,checks:[]})
    .mockResolvedValueOnce({checks:profile.steps.map(({name})=>({name,status:'passed'}))});
  const edit = {path:'src/main.jsx', start:1,end:1,code:'import React, {useState, useEffect} from "react";'};
  const writer = jest.fn().mockResolvedValueOnce({text:JSON.stringify({edits:[{...edit,path:'package.json'}]})})
    .mockResolvedValueOnce({text:JSON.stringify({edits:[edit]})});
  const result = await isolate(prompt,bundle,profile,{writer,run,maxRepairs:2,resolve:async()=>({id:'local'})});
  expect(result.status).toEqual('passed');
  expect(result.report.requests).toEqual(2);
  expect(result.report.rejected).toHaveLength(1);
  expect(result.report.repairs).toHaveLength(1);
  expect(writer.mock.calls[1][0]).toContain('Previous patch rejected');
  expect(writer.mock.calls[1][1].expectedJourney).toContain('open-detail');
  expect(writer.mock.calls[1][1].files[0].path).toBe('src/main.jsx');
  expect(run).toHaveBeenCalledTimes(2);
  expect(run.mock.calls[0][2]).toEqual(run.mock.calls[1][2]);
});

test('a dependency mismatch never sends source to a repair provider',async()=>{
  const {prompt,bundle} = await fixture();
  const {profile} = detect(prepareSource(prompt,bundle));
  const writer = jest.fn();
  const result = await isolate(prompt,bundle,profile,{writer,maxRepairs:2,resolve:async()=>({id:'local'}),
    run:async()=>({checks:[],failure:{name:'Check dependency versions',diagnostic:'mismatch'}})});
  expect(writer).not.toHaveBeenCalled();
  expect(result.status).toBe('failed');
});

test.each([
  ["import x from 'unapproved-lib';", 'Undeclared'],
  ["const lazy = () => import('other-package');", 'Undeclared'],
  ["const x = ;", 'syntax'],
  ["import { Foo } from './mock.js';\nimport { Foo } from './mock.js';", 'duplicate']
])('preflight rejects broken repair %s',async(code,reason)=>{
  const {bundle} = await fixture();
  bundle.files.find(f=>f.path==='server.js').content = code;
  const issue = require('../src/delivery/mern').repairIssue(bundle,new Set(['server.js']));
  expect(issue).toContain(reason);
});
