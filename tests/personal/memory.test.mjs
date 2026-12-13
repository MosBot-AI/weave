import test from 'node:test'
import assert from 'node:assert/strict'
import { copyFileSync, mkdtempSync, rmSync, renameSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Workspace } from '../../packages/core/dist/index.js'

const limits = { dailyTokens:50000,maxConcurrentRuns:2,maxRunSeconds:30 }
const note = {text:'Brief',kind:'preference',source:'owner',confirmed:true}
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(),'weave-memory-'))
  const path = join(dir,'tasks.sqlite')
  let now = Date.parse('2026-12-10T12:00Z')
  const open = () => new Workspace({path,owner:'local',limits,now:()=>now,model:()=>undefined})
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  return {path,open,advance:ms=>{now+=ms}}
}

test('T05: owner, scope, revision, expiry, index rebuild and forgetting survive restart',async t=>{
  const { open,advance } = fixture(t)
  const db=open()
  const ctx=db.context('personal')
  const first=await db.memory.create(ctx,note)
  assert.deepEqual(await db.memory.query(ctx,'brief'),[first])
  assert.deepEqual(await db.memory.query({...ctx,owner:'another'},''),[])
  assert.equal(await db.memory.read(db.context('persona'),first.id),null)
  const changed=await db.memory.correct(ctx,{...first,text:'Concise'})
  await assert.rejects(db.memory.correct(ctx,first),{code:'revision_conflict'})
  assert.deepEqual(await db.memory.query(ctx,'Brief'),[])
  assert.equal(changed.revision,2)
  await db.memory.create(ctx,{...note,text:'Short-lived',expires_at:'2026-12-10T12:00:01Z'})
  advance(1500)
  db.memory.reconcile()
  assert.deepEqual(db.getPersonal().memory,[changed])
  await db.memory.forget(ctx,changed.id,changed.revision)
  db.close()
  const restarted=open()
  assert.deepEqual(restarted.getPersonal().memory,[])
  restarted.close()
})

test('old backup cannot revive a corrected or deleted memory, missing journal fails closed',async t=>{
  const {path,open}=fixture(t)
  let db=open()
  const ctx=db.context('personal')
  const a=await db.memory.create(ctx,note)
  const b=await db.memory.create(ctx,{...note,text:'forget me'})
  const c=await db.memory.create(ctx,{...note,text:'keep me'})
  db.close()
  copyFileSync(path,path+'.backup')
  db=open()
  await db.memory.correct(ctx,{...a,text:'new value'})
  await db.memory.forget(ctx,b.id,b.revision)
  db.close()
  copyFileSync(path+'.backup',path)
  db=open()
  assert.deepEqual(db.getPersonal().memory,[c])
  db.close()
  renameSync(path+'.safety',path+'.missing')
  assert.throws(open,/safety journal/)
})

test('retries do not duplicate notes, concurrent writes and stale edits are rejected',t=>{
  const {open}=fixture(t)
  const db=open()
  const create=text=>db.mutate('/memory','one',{text},()=>db.memory.put(db.context('personal'),
    {...note,text,id:crypto.randomUUID(),revision:0}).id)
  assert.equal(create('first'),create('first'))
  assert.throws(()=>create('second'),{code:'idempotency_conflict'})
  assert.equal(db.getPersonal().memory.length,1)
  db.close()
})

test('backup command restores only into an unused directory with a valid checksum and independent journal',async t=>{
  const { execFileSync } = await import('node:child_process')
  const { appendFileSync } = await import('node:fs')
  const {path,open}=fixture(t)
  const db=open()
  const entry=await db.memory.create(db.context('personal'),note)
  const run=(...args)=>execFileSync(process.execPath,['scripts/backup.mjs',...args],{encoding:'utf8',stdio:'pipe'})
  run('create',path,path+'.bak')
  await db.memory.forget(db.context('personal'),entry.id,entry.revision)
  db.close()
  assert.match(run('verify',path+'.bak',path+'.safety',path+'.restore'),/Active notes: 0/)
  assert.throws(()=>run('verify',path+'.bak',path+'.safety',path+'.restore'))
  appendFileSync(join(path+'.bak','tasks.sqlite'),'broken')
  assert.throws(()=>run('verify',path+'.bak',path+'.safety',path+'.damaged'),/hash mismatch/)
})
