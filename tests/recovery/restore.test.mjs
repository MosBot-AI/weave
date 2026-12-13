import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { Workspace } from '../../packages/core/dist/index.js'

const owner = 'local-owner'

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'weave-restore-'))
  const path = join(dir, 'tasks.sqlite')
  t.after(() => rmSync(dir, {recursive:true, force:true}))
  const open = (file = path) => new Workspace({
    owner, path:file, limits:{dailyTokens:5000}, model:()=>undefined,
  })
  function queue(db, name) {
    const draft = db.createDraft(owner, {text:name}, crypto.randomUUID())
    return db.commit(owner, {draft_id:draft.draft_id, expected_revision:1, idempotency_key:crypto.randomUUID()}).task_id
  }
  return {path, open, queue}
}

function assertCancelled(db, task, revision) {
  const current = db.get(owner, task)
  assert.equal(current.state, 'cancelled')
  assert.equal(current.revision, revision)
  const last = db.events(owner).filter(e=>e.task_id===task).at(-1)
  assert.equal(last.state, current.state)
  assert.equal(last.revision, current.revision)
  assert.equal(db.claim(owner), null)
}

test('T21: restoring running and queued work appends one cancellation per task and survives a second open', t=>{
  const {path, open, queue} = fixture(t)
  let db = open()
  const running = queue(db,'in progress')
  const queued = queue(db,'queued')
  const done = queue(db,'already stopped')
  db.stop(owner, {task_id:done, expected_revision:1, idempotency_key:'stop'})
  assert.equal(db.claim(owner).task_id, running)
  const cursor = db.cursor(owner)
  db.close()
  copyFileSync(path, path+'.old')
  db = open()
  db.stop(owner, {task_id:queued, expected_revision:1, idempotency_key:'second-stop'})
  db.close()
  copyFileSync(path+'.old', path)
  for (const restored of [true, false]) {
    db = open()
    try {
      assert.equal(db.restored, restored)
      assertCancelled(db, running, 3)
      assertCancelled(db, queued, 2)
      assertCancelled(db, done, 2)
      assert.deepEqual(db.events(owner,cursor).map(e=>e.cursor), [cursor+1,cursor+2])
      assert.equal(db.snapshot(owner).cursor, cursor+2)
    } finally { db.close() }
  }
})

test('T21: an existing restore with a stale queued event is repaired without replay', t=>{
  const {path, open, queue} = fixture(t)
  const db = open()
  const task = queue(db,'older build')
  db.close()
  const old = new DatabaseSync(path)
  old.exec("UPDATE runs SET state='cancelled',token=token+1")
  old.close()
  for (let i=0; i<2; i++) {
    const fixed = open()
    try {
      assertCancelled(fixed, task, 2)
      assert.equal(fixed.cursor(owner), 2)
    } finally { fixed.close() }
  }
})

test('T21: an isolated verification cancels the staged queue only and keeps legacy snapshots readable', t=>{
  const {path, open, queue} = fixture(t)
  const db = open()
  const task = queue(db,'snapshot')
  db.close()
  const run = (...args)=>execFileSync(process.execPath,['scripts/backup.mjs',...args], {stdio:'pipe'})
  run('create', path, path+'.bak')
  const manifest = JSON.parse(readFileSync(join(path+'.bak','manifest.json'),'utf8'))
  assert.equal(manifest.schemaVersion, 1)
  assert.equal(manifest.pluginVersion, JSON.parse(readFileSync('packages/weave/package.json','utf8')).version)
  assert.equal(manifest.sha256, readFileSync(join(path+'.bak','sha256'),'utf8').trim())
  const file = join(path+'.bak','manifest.json')
  writeFileSync(file, JSON.stringify({...manifest, sha256:'0'.repeat(64)}))
  assert.throws(()=>run('verify', path+'.bak', path+'.safety', path+'.tampered'), /manifest mismatch/)
  writeFileSync(file, JSON.stringify({...manifest, schemaVersion:99}))
  assert.throws(()=>run('verify', path+'.bak', path+'.safety', path+'.unknown'), /schema mismatch/)
  writeFileSync(file, JSON.stringify(manifest))
  for (const name of ['new','legacy']) {
    if (name==='legacy') rmSync(join(path+'.bak','manifest.json'))
    run('verify', path+'.bak', path+'.safety', path+'.'+name)
    const staged = open(join(path+'.'+name, 'tasks.sqlite'))
    try { assertCancelled(staged, task, 2) } finally { staged.close() }
  }
  const live = open()
  try {
    assert.equal(live.get(owner,task).state, 'queued')
    assert.equal(live.cursor(owner), 1)
  } finally { live.close() }
})
