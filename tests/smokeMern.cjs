// Dependency and browser smoke test. Fixture code runs only in offline Docker.
const assert = require('node:assert/strict');
const { proposeSource, prepareSource } = require('../src/delivery/sourcePlan');
const { reactKit } = require('../src/registry/reactKit');
const { recommend } = require('../src/delivery/toolchains');
const { isolate } = require('../src/delivery/isolation');

const prompt = 'Build an expedition planner featuring landscape, stage tabs, workflow progress';
const stack = 'MERN';
const kit = reactKit(stack);
const sources = {
  'index.html': '<html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><div id="root"></div><script type="module" src="/src/main.jsx"></script></body></html>',
  'server.js': [
    "import express from 'express';",
    "import { MongoClient } from 'mongodb';",
    "const client = await new MongoClient(process.env.MONGODB_URI).connect();",
    "const trips = client.db().collection('trips');",
    'const app = express();',
    "app.use(express.json(),express.static('dist'));",
    "app.get('/trips.json',async (req,res)=>res.json(await trips.find().toArray()));",
    "app.post('/trips.json',async (req,res)=>res.json(await trips.insertOne({title:req.body.title})));",
    "app.get(/.*/,(_,res)=>res.sendFile(process.cwd()+'/dist/index.html'));",
    "app.listen(Number(process.env.PORT),'127.0.0.1');"
  ].join('\n'),
  'src/main.jsx': [
    "import React, { useState, useEffect } from 'react';",
    "import { createRoot } from 'react-dom/client';",
    "import { StageTabs } from './components/stage-tabs.jsx';",
    "import { StageProgress } from './components/stage-progress.jsx';",
    "import { FieldPanorama } from './components/field-panorama.jsx';",
    'function View() {',
    '  const [rows,setRows]=useState([]), [title,setTitle]=useState(""), [tab,setTab]=useState("All");',
    '  const refresh=()=>fetch("/trips.json").then(r=>r.json()).then(setRows);',
    '  useEffect(()=>{refresh()},[]);',
    '  const create=async()=>{ await fetch("/trips.json",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({title})});refresh() };',
    '  const trip=rows.find(r=>"/"+r._id===location.pathname);',
    '  if (trip) return <section data-cs="detail"><FieldPanorama title={trip.title} caption="Trip"/><StageProgress labels={["Active","Closed"]} current={0}/><a data-cs="back" href="/">Back</a></section>;',
    '  return <><StageTabs options={["All","Active"]} value={tab} onChange={setTab}/>',
    '    <input data-cs="title" value={title} onChange={e=>setTitle(e.target.value)}/><button data-cs="create" onClick={create}>Add</button>',
    '    <section data-cs="list">{rows.map(r=><p key={r._id}><a data-cs="open" href={"/"+r._id}>{r.title}</a></p>)}</section></>;',
    '}',
    'createRoot(document.getElementById("root")).render(<View/>);'
  ].join('\n')
};

async function fixture() {
  const requirements = ['R1'];
  const bundle = await proposeSource(prompt,stack,async raw => {
    const {requirements: ids} = JSON.parse(raw);
    return JSON.stringify({stack,files:Object.entries(sources).map(([path,content])=>({path,content,requirements:ids.map(r=>r.id)})),
      acceptance:ids.map(({id})=>({id,scenario:'Save then load a saved expedition.'})),
      useRegistry:kit.map(entry=>({name:entry.item.name,requirements}))});
  },undefined,kit,kit.map(entry=>entry.item.name));
  return {prompt,bundle};
}
async function main() {
  const {prompt,bundle} = await fixture();
  const {profile,reason} = await recommend(prepareSource(prompt,bundle));
  assert.equal(profile?.suite,'mern-v1',reason);
  const options = {onProgress:console.log};
  if (process.argv.includes('--repair')) {
    // Scripted responses isolate patch handling from model quality. The builds,
    // database restarts, failure detection and browser interactions are real.
    const server = bundle.files.find(f=>f.path==='server.js');
    server.content = server.content.replace("from 'express'", "from 'missing-module'");
    options.maxRepairs = 2;
    let requests = 0;
    options.writer = async (instructions, context) => {
      assert.ok(context.allowedPaths.includes('server.js'));
      assert.ok(context.approvedDependencies.express);
      const code = ++requests === 1 ? "import express from 'another-missing-module';" : "import express from 'express';";
      return {model:'scripted-test',text:JSON.stringify({edits:[{path:'server.js',start:1,end:1,code}]})};
    };
  }
  const checked = await isolate(prompt,bundle,profile,options);
  assert.equal(checked.status,'passed',checked.failure?.diagnostic);
  if (options.writer) {
    assert.equal(checked.report.attempts.length,2);
    assert.equal(checked.report.requests,2);
    assert.match(checked.report.rejected[0].reason,/Undeclared/);
    assert.equal(checked.report.repairs.length,1);
    console.log('Rejected unapproved import and passed a fresh run with the corrected patch');
  }
  console.log('Isolated React / MongoDB fixture passed', checked.digest);
}
if (require.main === module) main().catch(error=>{ console.error(error.message);process.exitCode=1; });
module.exports = {fixture};
