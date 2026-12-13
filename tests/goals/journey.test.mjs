import {test} from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs'
import {Workspace,compare} from '../../packages/core/dist/index.js'
import {assistantRoutes} from '../../packages/weave/dist/assistant.js'
import {clock} from '../clock/clock.mjs'

function fixture(t) {
  const dir=mkdtempSync(join(tmpdir(),'weave-goal-'))
  const time=clock('2026-12-11T19:59Z')
  const options={path:join(dir,'test.sqlite'),owner:'test',directory:dir,now:time.now,
    timer:()=>()=>{},model:()=>undefined,limits:{dailyTokens:1}}
  const db=new Workspace(options)
  const lifetime=new AbortController()
  const api=assistantRoutes(db,{status:()=> 'standby'},lifetime.signal)
  const command=async(path,body,key=crypto.randomUUID())=>(await api.command(path,body,key,lifetime.signal)).id
  const state=()=>db.getPersonal()
  const thread=state().mainThread
  const plan={title:'跟踪 A1',method:'both',product:'A1',instructions:'关注交期和报价',thread,
    input:'directory',weekday:5,time:'20:00',missed:'skip',confirmed:true,destination:'private_inbox'}
  const sources=()=>{
    writeFileSync(join(dir,'previous.txt'),'A1：交期 4 周，报价 100 元。')
    writeFileSync(join(dir,'current.txt'),'A1：交期 7 周，报价 110 元。')
  }
  const complete=()=>{
    const claim=db.claim('test')
    return db.complete('test',claim,compare(claim.draft))
  }
  t.after(()=>{lifetime.abort();db.close();rmSync(dir,{recursive:true,force:true})})
  return {db,plan,sources,options,complete,command,thread,time,state}
}

test('T11: one-off with evidence and optional saved method create no schedule',async t=>{
  const {command,thread,state,complete}=fixture(t)
  const input={thread,text:'比较 A1 交期和报价',previous:{locator:'上期',quote:'A1：交期 5 周，报价 60 元。'},
    current:{locator:'本期',quote:'A1：交期 7 周，报价 90 元。'}}
  const id=await command('/goals/once',input,'key')
  assert.equal(await command('/goals/once',input,'key'),id)
  assert.equal(complete().artifact.citations.length,2)
  assert.equal(state().links.length,1)
  assert.equal(state().turns.length,1)
  assert.equal(state().turns[0].thread,thread)
  assert.equal(state().goals.length,0)
  await command('/skills',{name:'报价和交期',method:'both'})
  assert.equal(state().routines.length,0)
})

test('T11: update in place across clients. Reject missing consent, stale edits and resurrection after end',async t=>{
  const {db,command,state,plan,sources,options,complete,time}=fixture(t)
  await assert.rejects(command('/goals/track',plan),{code:'source_unavailable'})
  sources()
  await assert.rejects(command('/goals/track',{...plan,confirmed:false}),{code:'invalid_request'})
  const id=await command('/goals/track',plan)
  assert.equal(state().links[0].target,id)
  assert.equal(state().goals[0].id,id)
  const updated={...plan,method:'price',instructions:'只看报价',prior:{id,revision:1,schedule_revision:1}}
  assert.equal(await command('/goals/track',updated),id)
  await assert.rejects(command('/goals/track',updated),{code:'revision_conflict'})
  const op=action=>command('/routines/control',{id,revision:state().routines[0].revision,action})
  await op('run')
  const result=complete()
  assert.deepEqual(result.artifact.changes.map(c=>c.field),['报价'])
  assert.equal(state().activity[0].status,'delivered')
  const next=state().routines[0].next_due
  await op('skip')
  assert.equal(state().routines[0].next_due,next+604800000)
  await op('pause')
  await op('resume')
  await command('/goals/change',{id,revision:2,action:'end',schedule_revision:state().routines[0].revision})
  await assert.rejects(op('resume'),{code:'goal_ended'})
  time.advance(14*86400000)
  await db.weekly.tick()
  assert.equal(db.list('test').length,1)
  db.close()
  const restored=new Workspace(options)
  assert.equal(restored.getPersonal().goals[0].ended,1)
  assert.equal(restored.getPersonal().routines[0].enabled,0)
  assert.equal(restored.get('test',result.task_id).artifact.citations.length,2)
  restored.close()
})

test('T11: pre-upgrade plans adopt the original IDs. Editing a method alone leaves the bound version',async t=>{
  const {db,options,plan,sources}=fixture(t)
  sources()
  const skill=db.weekly.saveSkill('Existing','both')
  const id=db.weekly.save({...plan,skill_id:skill,skill_version:1})
  db.close()
  const restored=new Workspace(options)
  assert.equal(restored.getPersonal().goals[0].id,id)
  restored.weekly.saveSkill('Updated','price',{id:skill,version:1})
  assert.equal(restored.getPersonal().routines[0].skill_version,1)
  restored.close()
})

test('manual checklist is never scheduled and cannot progress while paused',async t=>{
  const {command,state,thread}=fixture(t)
  const id=await command('/goals/manual',{thread,title:'Test',instructions:'Prepare',steps:['Read','Report']})
  const step=state().goals[0].steps[0].id
  await command('/goals/change',{id,revision:1,action:'step',step})
  await command('/goals/change',{id,revision:2,action:'pause'})
  await assert.rejects(command('/goals/change',{id,revision:3,action:'step',step}),{code:'invalid_action'})
  assert.equal(state().goals[0].steps[0].done,1)
  assert.equal(state().routines.length,0)
})
