import test from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as settle } from 'node:timers/promises'
import { Workspace, MODEL } from '../../packages/core/dist/index.js'

function setup(t, model, overrides = {}) {
  const db = new Workspace({owner:'test',path:':memory:',model:()=>model,limits:{
    maxConcurrentRuns:2, maxRunSeconds:4, dailyTokens:50000, ...overrides,
  }})
  t.after(()=>db.close())
  const send=(text, thread, include=false,key=crypto.randomUUID())=>db.mutate('/assistant',key,
    {text,thread,include},()=>db.send(text,thread,include,new AbortController().signal))
  return {db,send}
}

test('the owner must opt in to saved context. Corrections cut off earlier context',async t=>{
  const requests=[]
  const {db,send}=setup(t,async options=>{
    requests.push(JSON.parse(options.text))
    options.delta('Answer')
    return 25
  })
  const ctx=db.context('personal')
  const n=await db.memory.create(ctx,{text:'Short answers',kind:'preference',confirmed:true,source:'owner'})
  await db.memory.create(ctx,{text:'UNCONFIRMED',kind:'hypothesis',confirmed:false,source:'owner'})
  const a=db.chat.threads.main
  send('hello')
  await settle()
  send('with memory',a,true)
  await settle()
  send('continue',a,true)
  await settle()
  assert.equal(requests[0].preferences,'')
  assert.match(requests[1].preferences,/Short answers/)
  assert.doesNotMatch(requests[1].preferences,/UNCONFIRMED/)
  assert.equal(requests[2].history[0].user,'with memory')
  await db.memory.forget(ctx,n.id,n.revision)
  send('after forget',a,true)
  await settle()
  assert.equal(requests[3].preferences,'')
  assert.deepEqual(requests[3].history,[])
  assert.equal(db.chat.usage().used,100)
  assert.equal(db.chat.usage().route,MODEL)
  db.chat.clear(a)
  assert.deepEqual(db.chat.history(),[])
})

test('retry, concurrent admission, stop and late completion',async t=>{
  const work=[]
  const {db,send}=setup(t,options=>new Promise(resolve=>work.push({options,resolve})))
  const id=send('one',undefined,false,'key')
  assert.equal(send('one',undefined,false,'key'),id)
  assert.throws(()=>send('two',undefined,false,'key'),{code:'idempotency_conflict'})
  assert.throws(()=>send('same thread',db.chat.threads.main),{code:'thread_busy'})
  db.mutate('/assistant','side',{},()=>db.send('another',undefined,false,new AbortController().signal,{side:true}))
  assert.throws(()=>send('too many'),{code:'busy'})
  await settle()
  assert.equal(work.length,2)
  db.chat.cancel(id)
  assert.ok(work[0].options.signal.aborted)
  assert.throws(()=>work[0].options.delta('late'))
  work[0].resolve(9)
  work[1].options.delta('ok')
  work[1].resolve(5)
  await settle()
  const rows=db.chat.history()
  assert.equal(rows[0].status,'cancelled')
  assert.equal(rows[0].reply,'')
  assert.equal(rows[1].reply,'ok')
})

test('no route and insufficient daily quota never call a different provider',t=>{
  const none=setup(t,undefined)
  assert.throws(()=>none.send('first'),{code:'model_unavailable'})
  const limited=setup(t,async()=>assert.fail('over budget'),{dailyTokens:1})
  assert.throws(()=>limited.send('next'),{code:'budget_exceeded'})
  assert.equal(limited.db.chat.history().length,0)
})

test('T20: reject unknown or over-budget metered calls, retain reservations',async t=>{
  const missing=setup(t,async()=>assert.fail('unknown price'),{billing:'metered',dailyCost:3})
  assert.throws(()=>missing.send('missing price'),{code:'unknown_price'})
  const {db,send}=setup(t,async({delta})=>{delta('ok');return 42},
    {billing:'metered',maxCallCost:0.15,dailyCost:0.3,currency:'CNY'})
  send('first')
  db.mutate('/assistant','side',{},()=>db.send('second',undefined,false,new AbortController().signal,{side:true}))
  await settle()
  assert.equal(db.chat.usage().reservedCost,0.3)
  assert.throws(()=>send('excess'),{code:'cost_limit'})
})

test('T20: a provider that never settles cannot keep a turn alive past its deadline',async t=>{
  const {db,send}=setup(t,()=>new Promise(()=>{}),{maxRunSeconds:0.01})
  send('held')
  await new Promise(resolve=>setTimeout(resolve,50))
  assert.equal(db.chat.history()[0].status,'failed')
  assert.ok(db.chat.usage().used>0)
})
