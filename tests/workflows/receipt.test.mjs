import test from 'node:test'
import assert from 'node:assert/strict'
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { Workspace } from '../../packages/core/dist/index.js'
import { lostReceiptReceiver } from '../recovery/faults.mjs'

const owner='reviewer'
const action={account:'test',target:'fixture',action:'test',scope:'in-memory',body:'synthetic',attachments:[]}

function setup(t) {
  const dir=mkdtempSync(join(tmpdir(),'weave-receipt-'))
  const path=join(dir,'tasks.sqlite')
  const open=()=>new Workspace({path,owner,model:()=>undefined,limits:{dailyTokens:100}})
  let db=open()
  t.after(()=>{db.close();rmSync(dir,{recursive:true,force:true})})
  const id=db.mutate('draft','create',{},()=>db.approvals.draft(action,Date.now()+60000))
  function approve() {
    const ticket=db.approvals.list()[0]
    db.mutate('decide','approve-'+ticket.revision,{},()=>
      db.approvals.decide(owner,id,ticket.revision,ticket.digest,true))
  }
  approve()
  db.close()
  copyFileSync(path,path+'.approved')
  db=open()
  const mock=lostReceiptReceiver()
  const receiver={
    submit:async key=>mock.deliver(key).delivery_id,
    lookup:async key=>mock.lookup(key)?.delivery_id,
  }
  function restart(restore=false) {
    db.close()
    if (restore) copyFileSync(path+'.approved',path)
    db=open()
  }
  return {get db(){return db},approve,id,restart,receiver,attempts:()=>mock.count(id)}
}

test('T08/T21: a lost receipt stays unknown across rollback, then lookup survives a second rollback',async t=>{
  const f=setup(t)
  const dispatch=()=>f.db.approvals.dispatch(f.id,1,action,f.receiver,()=>true)
  assert.equal(await dispatch(),null)
  assert.equal(f.attempts(),1)
  f.restart(true)
  assert.equal(f.db.approvals.list()[0].state,'unknown')
  await assert.rejects(dispatch(),{code:'invalid_approval'})
  assert.equal(await f.db.approvals.reconcile(f.id,f.receiver),f.id)
  f.restart(true)
  const result=f.db.approvals.list()[0]
  assert.equal(result.state,'delivered')
  assert.equal(result.receipt,f.id)
  await assert.rejects(dispatch(),{code:'invalid_approval'})
  assert.equal(f.attempts(),1)
})

test('T08: closing during submission preserves an unknown receipt for lookup only', async t=>{
  const f=setup(t)
  const accepted=Promise.withResolvers()
  const receiver={submit:()=>accepted.promise,lookup:async()=>f.id}
  const current=f.db.approvals.dispatch(f.id,1,action,receiver,()=>true)
  f.restart()
  accepted.resolve(f.id)
  assert.equal(await current,null)
  assert.equal(f.db.approvals.list()[0].state,'unknown')
  await assert.rejects(f.db.approvals.dispatch(f.id,1,action,receiver,()=>true),{code:'invalid_approval'})
  assert.equal(await f.db.approvals.reconcile(f.id,receiver),f.id)
})

test('T08/T21: restore never attributes a newer receipt to a different approved payload',async t=>{
  const f=setup(t)
  const edited={...action,body:'changed'}
  f.db.mutate('draft','edit',{},()=>f.db.approvals.draft(edited,Date.now()+60000,{id:f.id,revision:1}))
  f.approve()
  await f.db.approvals.dispatch(f.id,2,edited,f.receiver,()=>true)
  f.restart(true)
  const old=f.db.approvals.list()[0]
  assert.equal(old.state,'revoked')
  assert.equal(old.receipt,null)
  await assert.rejects(f.db.approvals.dispatch(f.id,1,action,f.receiver,()=>true),{code:'invalid_approval'})
  assert.equal(f.attempts(),1)
})

test('T08: dispatch cannot cross the receiver boundary before its reservation is committed',async t=>{
  const f=setup(t)
  let pending
  f.db.mutate('outer','key',{},()=>{
    pending=f.db.approvals.dispatch(f.id,1,action,f.receiver,()=>true)
    return 'test'
  })
  await assert.rejects(pending,{code:'invalid_transition'})
  assert.equal(f.attempts(),0)
})

test('T08: concurrent lookups preserve the first known receipt without a retry',async t=>{
  const f=setup(t)
  const a=f.db.approvals
  await a.dispatch(f.id,1,action,f.receiver,()=>true)
  const delayed=Promise.withResolvers()
  const pending=a.reconcile(f.id,{...f.receiver,lookup:()=>delayed.promise})
  assert.equal(await a.reconcile(f.id,f.receiver),f.id)
  delayed.resolve(null)
  assert.equal(await pending,f.id)
  assert.equal(a.list()[0].receipt,f.id)
  assert.equal(f.attempts(),1)
})

test('T08: failed lookup does not expose diagnostics, change state or send again',async t=>{
  const f=setup(t)
  const a=f.db.approvals
  await a.dispatch(f.id,1,action,f.receiver,()=>true)
  const result=await a.reconcile(f.id,{...f.receiver,lookup:async()=>{
    throw new Error('unavailable',{cause:{secret:'synthetic-private-field'}})
  }})
  assert.equal(result,null)
  assert.equal(a.list()[0].state,'unknown')
  assert.equal(f.attempts(),1)
})
