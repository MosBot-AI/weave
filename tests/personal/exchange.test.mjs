import test from 'node:test'
import assert from 'node:assert/strict'
import { DocumentMemory, MemoryRoute, VectorIndex, Workspace, decodeNotes, encodeNotes } from '../../packages/core/dist/index.js'

function fixture(t) {
  const db = new Workspace({path:':memory:',owner:'owner',model:()=>undefined,limits:{dailyTokens:1}})
  t.after(()=>db.close())
  const doc = {
    content:'', revision:0, offline:false,
    async load() {
      if (this.offline) throw new Error('offline')
      return {revision:String(this.revision),content:this.content}
    },
    async save(expected,content) {
      if (this.offline) throw new Error('offline')
      if (expected!==String(this.revision)) return false
      this.revision++
      this.content=content
      return true
    },
  }
  const grant={owner:'owner',scope:'personal',destination:'local-mirror'}
  const ctx={...db.context(grant.scope),destinations:[grant.destination]}
  return {db,doc,ctx,sqlite:db.memory,jsonl:new DocumentMemory(doc,grant)}
}

const entry = {kind:'preference',confirmed:true,text:'偏好中文简短回复\n> notes\n## Weave not metadata',source:'owner'}
for (const provider of ['sqlite','jsonl']) test('T12 '+provider+': scoped edits, full-text search, stale index rejection and deletion',async t=>{
  const f=fixture(t)
  const store=f[provider],ctx=f.ctx
  const a=await store.create(ctx,entry)
  assert.deepEqual(await store.query(ctx,'中文简短'),[a])
  assert.deepEqual(await store.query(ctx,'中文'),[a])
  assert.deepEqual(await store.query(ctx,'NOTES'),[a])
  const index=new VectorIndex(store,text=>[text.includes('中文')?1:0,1])
  await index.rebuild(ctx)
  assert.equal((await index.search(ctx,'中文'))[0].entry.id,a.id)
  const changed=await store.correct(ctx,{...a,text:'新版英文'})
  await assert.rejects(store.correct(ctx,a),{code:'revision_conflict'})
  assert.deepEqual(await index.search(ctx,'中文'),[])
  assert.deepEqual(await store.query(ctx,'中文简短'),[])
  await index.rebuild(ctx)
  assert.equal((await index.search(ctx,'英文'))[0].entry.text,'新版英文')
  const denied={...ctx,signal:AbortSignal.abort()}
  await assert.rejects(index.search(denied,'中文'))
  await store.forget(ctx,changed.id,changed.revision)
  assert.deepEqual(await index.search(ctx,'英文'),[])
  assert.equal(await store.read(ctx,a.id),null)
})

for(const format of ['markdown','jsonl']) test(format+': round trip, atomic conflict and no resurrection',async t=>{
  const {db,ctx,sqlite}=fixture(t)
  const a=await sqlite.create(ctx,entry)
  const b=await sqlite.create(ctx,{...entry,text:'other'})
  const file=encodeNotes([a,b],format)
  assert.deepEqual(decodeNotes(file,format),[a,b])
  assert.throws(()=>decodeNotes(file+file,format),{code:'invalid_memory_file'})
  const edits=decodeNotes(file.replace('偏好','倾向'),format)
  await sqlite.forget(ctx,b.id,b.revision)
  assert.throws(()=>db.importNotes(edits),{code:'memory_conflict'})
  assert.deepEqual(await sqlite.read(ctx,a.id),a)
  assert.equal(db.importNotes([edits[0]]),1)
  assert.throws(()=>db.importNotes([a]),{code:'memory_conflict'})
  assert.equal((await sqlite.read(ctx,a.id)).revision,2)
})

test('T12: switch only after validation. Outage, revocation and competing saves fail closed',async t=>{
  const {db,doc,ctx,jsonl}=fixture(t)
  const route=new MemoryRoute(db.memory)
  const a=await route.write(p=>p.create(ctx,entry))
  doc.offline=true
  await assert.rejects(route.switchTo(ctx,jsonl),/offline/)
  assert.equal(route.providerId,'sqlite')
  doc.offline=false
  const migrating=route.switchTo(ctx,jsonl)
  await assert.rejects(route.write(p=>p.forget(ctx,a.id,1)),{code:'memory_conflict'})
  await migrating
  assert.equal(route.providerId,'jsonl')
  assert.deepEqual(await jsonl.read(ctx,a.id),a)
  await assert.rejects(jsonl.query({...ctx,destinations:[]},''),{code:'memory_unavailable'})
  const results=await Promise.allSettled(['first','second'].map(text=>route.write(p=>p.correct(ctx,{...a,text}))))
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1)
  const current=await jsonl.read(ctx,a.id)
  assert.equal(current.revision,2)
  assert.equal((await db.memory.read(ctx,a.id)).revision,1)
  doc.offline=true
  await assert.rejects(jsonl.forget(ctx,a.id,current.revision),/offline/)
  doc.offline=false
  assert.deepEqual(await jsonl.read(ctx,a.id),current)
})
