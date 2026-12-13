import test from 'node:test'
import assert from 'node:assert/strict'
import { recognize } from '../../packages/asr-core/dist/index.js'

const sample=Buffer.from('synthetic')
const decoder=(id,text,options={})=>({id,languages:['auto'],location:'host-local',cost:1,ready:()=>true,
  decode:async()=>({text}),...options})
function run(strategy,decoders,options={}) {
  return recognize({strategy,sources:decoders.map(d=>d.id)},decoders,sample,{
    signal:new AbortController().signal,current:()=>true,granted:d=>d.location==='host-local',
    deadlineMs:1000,concurrency:2,maxCalls:3,maxCost:5,online:false,language:'zh',...options,
  })
}
test('T09: fallback respects permission, price and online status',async()=>{
  const called=[]
  const down=decoder('a','',{decode:async()=>{called.push('a');throw new Error('down')}})
  const cloud=decoder('remote','',{location:'cloud',decode:async()=>{called.push('leak');return {text:'wrong'}}})
  const unknown=decoder('unknown','wrong',{cost:undefined})
  const local=decoder('b','ok')
  const out=await run('fallback',[down,cloud,unknown,local])
  assert.equal(out.selected.text,'ok')
  assert.equal(out.spent,2)
  assert.ok(out.requiresConfirmation)
  assert.deepEqual(called,['a'])
  await assert.rejects(run('fallback',[down,local],{maxCost:1}),{code:'over_budget'})
  await assert.rejects(run('fallback',[down,local],{maxCalls:1}),{code:'over_budget'})
})

test('T09: router selects an exact language without comparing confidence scales',async()=>{
  const unknown=decoder('zh','对',{languages:['zh']})
  const other=decoder('auto','错',{decode:async()=>({text:'错',confidence:0.99})})
  const out=await run('router',[other,unknown])
  assert.equal(out.selected.provider,'zh')
  assert.equal(out.selected.confidence,undefined)
})

test('T09: cascade observes edits between passes. Abort rejects a late final',async()=>{
  let editing=false
  const sources=[decoder('first','First'),decoder('final','Final')]
  await assert.rejects(run('cascade',sources,{current:()=>!editing,provisional:()=>{editing=true}}),{code:'stale'})
  const c=new AbortController()
  const late=decoder('wait','',{decode:()=>new Promise(()=>{})})
  const work=run('cascade',[sources[0],late],{signal:c.signal})
  c.abort()
  await assert.rejects(work,{code:'cancelled'})
  await assert.rejects(run('router',[late],{deadlineMs:10}),{code:'timeout'})
  const result=await run('cascade',sources)
  assert.equal(result.selected.text,'Final')
  assert.equal(result.choices.length,2)
})

test('T09: concurrent recognizers cannot overspend and disagreement needs a decision',async()=>{
  const decoders=[decoder('a','别发给小明，晚上8点'),decoder('b','发给项目组，晚上9点'),decoder('c','overspend')]
  const result=await run('parallel_ensemble',decoders,{maxCost:2,concurrency:1})
  assert.equal(result.calls,2)
  assert.equal(result.spent,2)
  assert.deepEqual(result.disputed,['negation','numbers','actions'])
  assert.equal(result.choices.length,2)
  assert.equal(result.requiresConfirmation,true)
})

test('T09: invalid graphs are rejected before audio dispatch',async()=>{
  const bad={strategy:'cascade',sources:['a']}
  bad.sources.push(bad)
  await assert.rejects(recognize(bad,[decoder('a','x')],sample,{maxCost:1,maxCalls:1,concurrency:1,deadlineMs:100}),{code:'invalid_policy'})
})
