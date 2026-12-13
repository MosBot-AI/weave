import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync,rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setImmediate as settle } from 'node:timers/promises'
import { DatabaseSync } from 'node:sqlite'
import { Workspace } from '../../packages/core/dist/index.js'

function fixture(t) {
  const dir=mkdtempSync(join(tmpdir(),'weave-threads-'))
  t.after(()=>rmSync(dir,{force:true,recursive:true}))
  const path=join(dir,'tasks.sqlite')
  const requests=[]
  function open(owner='owner') {
    const w=new Workspace({owner,path,limits:{dailyTokens:2000000,maxConcurrentRuns:2,maxRunSeconds:30},
      model:()=>async({text,sessionId,delta})=>{
        const request=JSON.parse(text)
        requests.push({request,sessionId})
        delta('Answer to '+request.currentRequest)
        return 20
      }})
    const send=async(text,thread,opts={})=>{
      const id=w.mutate('/assistant',crypto.randomUUID(),{text},()=>w.send(text,thread,false,new AbortController().signal,opts))
      await settle()
      return id
    }
    return {w,send,main:w.chat.threads.main}
  }
  return {open,requests,path}
}

test('T24: one primary thread survives clear, restart and legacy migration without importing another topic',async t=>{
  const {open,requests,path}=fixture(t)
  let {w,send,main}=open()
  await send('legacy')
  w.close()
  const original=new DatabaseSync(path)
  original.exec('DROP TABLE primary_threads')
  original.close()
  const next=open()
  assert.notEqual(next.main,main)
  assert.equal(next.w.chat.threads.page(main).turns[0].prompt,'legacy')
  assert.deepEqual(next.w.chat.threads.page(next.main).turns,[])
  await next.send('first')
  assert.equal(requests.at(-1).sessionId,next.main)
  assert.deepEqual(requests.at(-1).request.history,[])
  next.w.close()
  const after=open()
  assert.equal(after.main,next.main)
  await after.send('second')
  assert.deepEqual(requests.at(-1).request.history,[{user:'first',assistant:'Answer to first'}])
  after.w.chat.clear(after.main)
  await after.send('third')
  assert.equal(requests.at(-1).sessionId,next.main)
  assert.deepEqual(requests.at(-1).request.history,[])
  assert.equal(after.w.chat.threads.list().length,2)
  after.w.close()
})

test('T24: quoted side context only, explicit return, owner scoping and invalidation on delete',async t=>{
  const {open,requests}=fixture(t)
  const {w,main,send}=open()
  await send('private main history')
  const topic=await send('start a report')
  const side=await send('explain',undefined,{side:true,quote:{id:topic,role:'user'}})
  assert.notEqual(side,main)
  assert.deepEqual(requests.at(-1).request.quotedMessage,{role:'user',text:'start a report'})
  assert.deepEqual(requests.at(-1).request.history,[])
  await send('side-only note',side)
  await send('continue main')
  assert.equal(requests.at(-1).sessionId,main)
  assert.doesNotMatch(JSON.stringify(requests.at(-1)),/side-only|explain/)
  const back=await send('adopt',main,{quote:{id:side,role:'assistant'}})
  assert.equal(requests.at(-1).request.quotedMessage.text,'Answer to explain')
  assert.doesNotMatch(JSON.stringify(requests.at(-1)),/side-only/)
  assert.equal(w.chat.threads.locate(back).quote.thread,side)
  w.chat.clear(side)
  assert.equal(w.chat.threads.locate(back).quote.excerpt,null)
  await assert.rejects(send('stale',main,{quote:{id:side,role:'assistant'}}),{code:'turn_not_found'})
  w.close()
  const other=open('someone-else')
  assert.notEqual(other.main,main)
  await assert.rejects(other.send('unknown',main),{code:'thread_not_found'})
  await assert.rejects(other.send('private',undefined,{quote:{id:topic,role:'user'}}),{code:'turn_not_found'})
  other.w.close()
})

test('T24: long histories are paged and side traffic cannot evict the main conversation',async t=>{
  const {open,requests}=fixture(t)
  const {w,main,send}=open()
  for(let i=0;i<53;i++)await send('report-'+i)
  const side=await send('notes',undefined,{side:true})
  for(let i=0;i<125;i++)await send('side-'+i,side)
  const recent=w.getPersonal()
  assert.equal(recent.mainThread,main)
  assert.equal(recent.turns.filter(r=>r.thread===main).length,40)
  const a=w.chat.threads.page(main)
  assert.ok(a.older)
  const b=w.chat.threads.page(main,a.turns[0].id)
  assert.equal(b.older,false)
  assert.equal(b.turns.length,13)
  const first=b.turns[0]
  await send('recall',main,{quote:{id:first.id,role:'user'}})
  assert.equal(requests.at(-1).request.history.length,24)
  assert.equal(requests.at(-1).request.quotedMessage.text,'report-0')
  assert.equal(w.chat.threads.page(main).turns.length,40)
  w.close()
})
