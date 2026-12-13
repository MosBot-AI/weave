import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync, copyFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { setImmediate as settle } from 'node:timers/promises'
import { Workspace, compare } from '../../packages/core/dist/index.js'
import { clock } from '../clock/clock.mjs'

const week = 7 * 86400000

function setup(t, missed='skip') {
  const dir=mkdtempSync(join(tmpdir(),'weave-week-'))
  const path=join(dir,'tasks.sqlite')
  const timer=clock('2026-12-11T19:59:00+08:00')
  const pending = new Set()
  const notices = []
  const options={
    path, directory:dir, owner:'me', now:timer.now, model:()=>undefined,
    limits:{dailyTokens:50000,maxRunSeconds:300,maxConcurrentRuns:2},
    onQueued:()=>notices.push(timer.now()),
    timer(fn, ms) {
      const job={fn,ms}
      pending.add(job)
      return ()=>pending.delete(job)
    },
  }
  const store=new Workspace(options)
  const w=store.weekly
  t.after(()=>{store.close();rmSync(dir,{recursive:true,force:true})})
  const mutate=fn=>store.mutate('/test',crypto.randomUUID(),{},fn)
  const skill=mutate(()=>w.saveSkill('Report','both'))
  const plan={title:'Friday',skill_id:skill,skill_version:1,input:'directory',weekday:5,time:'20:00',missed}
  const id=mutate(()=>w.save(plan))
  w.arm()
  const previous=join(dir,'previous.txt')
  const current=join(dir,'current.txt')
  writeFileSync(previous, 'A1: lead time 6 weeks, price 50 CNY.')
  writeFileSync(current,'A1: lead time 7 weeks, price 50 CNY.')
  function control(action) {
    const r=w.state().routines[0]
    mutate(()=>w.control(id,r.revision,action))
    w.arm()
  }
  function complete() {
    const claim=store.claim('me')
    assert.ok(claim)
    return store.complete('me',claim,compare(claim.draft))
  }
  return {store,w,mutate,timer,plan,id,skill,current,pending,options,control,complete,notices}
}

test('T14: source re-read, delivery, read receipt, skip once and pause/resume',async t=>{
  const {store,w,timer,current,pending,control,complete}=setup(t)
  assert.equal([...pending][0].ms,60000)
  writeFileSync(current,'A1: lead time 9 weeks, price 51 CNY.')
  timer.advance(60000)
  await w.tick()
  assert.equal(store.list('me').length,1)
  const task=complete()
  assert.match(task.artifact.summary,/延长 3 周/)
  const receipt=w.state().activity[0]
  assert.equal(receipt.status,'delivered')
  w.read(receipt.occurrence_id)
  assert.equal(w.state().activity[0].seen,1)
  control('skip')
  timer.advance(week)
  await w.tick()
  assert.equal(store.list('me').length,1)
  timer.advance(week)
  await w.tick()
  complete()
  assert.equal(store.list('me').length,2)
  control('pause')
  assert.equal(pending.size,0)
  timer.advance(week)
  await w.tick()
  control('resume')
  assert.equal(pending.size,1)
  assert.equal(w.state().routines[0].next_due,timer.now()+week)
  assert.equal(store.list('me').length,2)
})

test('T16: a stale callback cannot claim a moved Friday or replace its pinned skill', async t=>{
  const {w,mutate,plan,id,skill,pending,timer,store,complete}=setup(t)
  const old=[...pending][0]
  mutate(()=>w.saveSkill('Price only','price',{id:skill,version:1}))
  mutate(()=>w.save({...plan,time:'20:05'},{id,revision:1}))
  assert.throws(()=>mutate(()=>w.save(plan,{id,revision:1})),{code:'revision_conflict'})
  w.arm()
  const [replacement]=pending
  timer.advance(60000)
  old.fn()
  await settle()
  assert.deepEqual([...pending],[replacement])
  assert.equal(store.list('me').length,0)
  timer.advance(300000)
  await Promise.all([w.tick(),w.tick()])
  await w.tick()
  assert.equal(store.list('me').length,1)
  assert.equal(complete().artifact.changes.length,2)
})

test('pause or change during read prevents old work. Suppression keeps work private',async t=>{
  const {w,timer,control,store,complete,notices}=setup(t)
  timer.advance(60000)
  const loading=w.tick()
  control('pause')
  await loading
  assert.equal(notices.length,0)
  assert.equal(store.list('me').length,0)
  control('resume')
  control('suppress')
  timer.advance(week)
  await w.tick()
  complete()
  assert.equal(w.state().activity[0].status,'held')
  timer.advance(week)
  await w.tick()
  control('pause')
  complete()
  assert.equal(w.state().activity[0].status,'held')
})

test('T19: missing input pauses with a gap and no artifact',async t=>{
  const {w,timer,current,store}=setup(t)
  rmSync(current)
  timer.advance(60000)
  await w.tick()
  assert.equal(w.state().activity[0].status,'source_unavailable')
  assert.equal(w.state().routines[0].enabled,0)
  assert.equal(store.list('me').length,0)
})

for (const missed of ['skip','latest']) test('T19: restore after three weeks with policy '+missed,async t=>{
  const {store,timer,options}=setup(t,missed)
  store.close()
  timer.advance(3*week+180000)
  const db=new Workspace(options)
  t.after(()=>db.close())
  await db.weekly.tick()
  await db.weekly.tick()
  const first=Date.parse('2026-12-11T20:00:00+08:00')
  const {activity,routines}=db.weekly.state()
  assert.deepEqual(activity.map(row=>[row.due,row.status]),[3,2,1,0].map(i=>
    [first+i*week,i===3 && missed==='latest'?'queued':'missed']))
  assert.equal(db.list('me').length,missed==='skip'?0:1)
  assert.equal(routines[0].next_due,first+4*week)
})

test('T21: restoring a stale database holds all pending actions and suspends timers',async t=>{
  const {w,store,timer,options,control,pending}=setup(t)
  timer.advance(60000)
  await w.tick()
  copyFileSync(options.path,options.path+'.old')
  control('pause')
  store.close()
  copyFileSync(options.path+'.old',options.path)
  const db=new Workspace(options)
  assert.equal(pending.size,0)
  assert.equal(db.weekly.state().routines[0].enabled,0)
  assert.equal(db.claim('me'),null)
  assert.equal(db.weekly.state().activity[0].status,'cancelled')
  db.close()
})

test('T20: spending and tokens survive restart, reset at Shanghai midnight and retries are bounded',async t=>{
  const {options,store,timer}=setup(t)
  store.close()
  options.limits={...options.limits,billing:'metered',dailyCost:1,maxCallCost:1,maxRetries:1}
  options.model=()=>async ({delta})=>{delta('hello');return 14}
  const first=new Workspace(options)
  first.mutate('/assistant','ask',{},()=>first.send('hi',undefined,false,new AbortController().signal))
  await settle()
  first.close()
  const fresh=new Workspace(options)
  assert.equal(fresh.chat.usage().used,14)
  assert.equal(fresh.chat.usage().reservedCost,1)
  timer.advance(5*3600000)
  assert.equal(fresh.chat.usage().used,0)
  assert.equal(fresh.chat.usage().reservedCost,0)
  const d=fresh.createDraft('me',{text:'retry'},'create')
  const r=fresh.commit('me',{draft_id:d.draft_id,expected_revision:1,idempotency_key:'commit'})
  assert.equal(fresh.claim('me').attempt,1)
  timer.advance(31000)
  assert.equal(fresh.claim('me').attempt,2)
  timer.advance(31000)
  assert.equal(fresh.claim('me'),null)
  assert.equal(fresh.get('me',r.task_id).error_code,'retry_exhausted')
  fresh.close()
})


test('T03/T06/T16: no orphaned timer after stale, repeated or paused callbacks and shutdown', async t=>{
  const {w,pending,control,timer,mutate,plan,id,store,notices}=setup(t)
  const [beforeEdit]=pending
  mutate(()=>w.save({...plan,time:'20:05'},{id,revision:1}))
  w.arm()
  const [afterEdit]=pending
  timer.advance(60000)
  beforeEdit.fn()
  await settle()
  assert.equal(pending.size,1)
  assert.ok(pending.has(afterEdit))
  control('pause')
  afterEdit.fn()
  assert.equal(pending.size,0)
  control('resume')
  const [current]=pending
  // Model the host removing its one-shot registration before dispatch.
  pending.delete(current)
  current.fn()
  const [next]=pending
  assert.equal(next.ms,300000)
  current.fn()
  beforeEdit.fn()
  assert.deepEqual([...pending],[next])
  store.close()
  next.fn()
  assert.equal(pending.size,0)
  assert.deepEqual(notices,[])
})

test('T03/T16/T19: a skipped slot stays closed across edits and a Shanghai midnight wake', async t=>{
  const {w,pending,control,timer,mutate,plan,id,store,notices,complete}=setup(t,'latest')
  const [beforeSkip]=pending
  control('skip')
  const [beforeEdit]=pending
  mutate(()=>w.save({...plan,time:'20:05'},{id,revision:2}))
  w.arm()
  timer.advance(6*60000)
  beforeEdit.fn()
  beforeSkip.fn()
  await w.tick()
  assert.equal(w.state().routines[0].next_due,timer.now()+week)
  assert.equal(store.list('me').length,0)
  mutate(()=>w.save({...plan,weekday:1,time:'00:00'},{id,revision:3}))
  w.arm()
  const midnight=Date.parse('2026-12-14T00:00:00+08:00')
  assert.equal(w.state().routines[0].next_due,midnight)
  timer.advance(midnight-timer.now())
  await Promise.all([w.tick(),w.tick()])
  beforeEdit.fn()
  beforeSkip.fn()
  await settle()
  assert.deepEqual(notices,[midnight])
  complete()
  assert.equal(pending.size,1)
  assert.deepEqual(w.state().activity.map(a=>a.status),['delivered','skipped'])
  assert.equal(w.state().routines[0].next_due,midnight+week)
  control('pause')
  timer.advance(2*week+1)
  control('resume')
  await w.tick()
  assert.equal(w.state().routines[0].next_due,midnight+3*week)
  assert.equal(store.list('me').length,1)
})
