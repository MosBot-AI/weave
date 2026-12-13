import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { DatabaseSync } from 'node:sqlite'
import { TaskStore } from '../../packages/core/dist/tasks/index.js'

const owner = 'test-owner'
const input = {
  text: 'Compare two editions',
  previous: { locator: 'week-1', quote: 'A1 lead time 6 weeks' },
  current: { locator: 'week-2', quote: 'A1 lead time 7 weeks' },
}
const output = {
  summary: 'Lead time increased by one week',
  changes: [{ field: 'weeks', previous: '6', current: '7' }],
  citations: [{ period: 'previous', ...input.previous }, { period: 'current', ...input.current }],
  gaps: [],
}

function setup(t) {
  const dir = mkdtempSync(join(tmpdir(), 'weave-test-'))
  const file = join(dir, 'tasks.sqlite')
  const dbs = []
  let now = Date.parse('2026-12-11T12:00:00Z')
  t.after(() => {
    for (const db of dbs) db.close()
    rmSync(dir, { recursive: true, force: true })
  })
  function open() {
    const db = new TaskStore(file, { now: () => now, leaseMs: 1000 })
    dbs.push(db)
    return db
  }
  const store = open()
  const inspector = new DatabaseSync(file)
  dbs.push(inspector)
  return { store, file, inspector, open, tick: ms => { now += ms } }
}

function enqueue(store, key = 'create', draftInput = input) {
  const draft = store.createDraft(owner, draftInput, key)
  const command = { draft_id: draft.draft_id, expected_revision: draft.revision, idempotency_key: 'submit' }
  return { draft, command, ...store.commit(owner, command) }
}

test('replay is canonical, scoped by target, and durable across process restarts', t => {
  const { store, open } = setup(t)
  const { draft, command, task_id, run_id } = enqueue(store)
  store.close()
  const next = open()
  const reordered = { current: input.current, text: input.text, previous: input.previous }
  assert.deepEqual(next.createDraft(owner, reordered, 'create'), draft)
  assert.throws(() => next.createDraft(owner, { ...input, text: 'Changed' }, 'create'),
    { status: 409, code: 'idempotency_conflict' })
  const claim = next.claim(owner)
  const result = next.complete(owner, claim, output)
  assert.equal(result.state, 'completed')
  for (const idempotency_key of ['submit', 'second-key']) {
    assert.deepEqual(next.commit(owner, { ...command, idempotency_key }), { task_id, run_id })
  }
  assert.throws(() => next.commit(owner, { ...command, expected_revision: 2 }), { code: 'idempotency_conflict' })
  assert.throws(() => next.commit(owner, { ...command, expected_revision: 2, idempotency_key: 'other' }),
    { status: 409, revision: 1, code: 'revision_conflict' })
  assert.equal(next.list(owner).length, 1)
  assert.notEqual(enqueue(next, 'repeat').task_id, task_id)
  next.close()
  const fresh = open()
  assert.deepEqual(fresh.get(owner, task_id).artifact, output)
  assert.deepEqual(fresh.getDraft(owner, draft.draft_id), draft)
  assert.deepEqual(fresh.list(owner)[1], result)
})

test('separate owners cannot claim, observe, cancel or commit another owner’s work', t => {
  const { store } = setup(t)
  const { task_id, draft, command } = enqueue(store)
  const other = 'other'
  const stop = { task_id, expected_revision: 1, idempotency_key: 'stop' }
  assert.deepEqual(store.snapshot(other), { cursor: 0, tasks: [] })
  assert.equal(store.claim(other), null)
  assert.deepEqual(store.events(other), [])
  assert.throws(() => store.getDraft(other, draft.draft_id), { status: 404 })
  assert.throws(() => store.get(other, task_id), { status: 404 })
  assert.throws(() => store.stop(other, stop), { status: 404 })
  assert.throws(() => store.commit(other, command), { status: 404 })
  assert.throws(() => store.events(''), { status: 403 })
  const another = store.createDraft(other, input, 'create')
  assert.notEqual(another.draft_id, draft.draft_id)
  store.commit(other, { ...command, draft_id: another.draft_id })
  const task = store.claim(owner)
  assert.throws(() => store.complete(other, task, output), { status: 404 })
  assert.equal(store.cursor(other), 1)
  assert.equal(store.cursor(owner), 2)
})

test('cancellation is scoped and final, including after a stale revision and late worker', t => {
  const { store, open } = setup(t)
  const { task_id } = enqueue(store)
  const second = enqueue(store, 'other')
  const first = store.claim(owner)
  const remote = open()
  const cut = remote.snapshot(owner)
  const stop = { task_id, expected_revision: 1, idempotency_key: 'stop' }
  assert.throws(() => remote.stop(owner, stop), { status: 409, revision: 2 })
  stop.expected_revision = 2
  const cancelled = remote.stop(owner, stop)
  assert.equal(cancelled.state, 'cancelled')
  assert.deepEqual(store.stop(owner, stop), cancelled)
  assert.throws(() => store.stop(owner, { ...stop, expected_revision: 3 }), { code: 'idempotency_conflict' })
  assert.throws(() => store.complete(owner, first, output), { code: 'lease_lost' })
  assert.throws(() => store.fail(owner, first, 'failed'), { code: 'lease_lost' })
  assert.throws(() => store.renew(owner, first), { code: 'lease_lost' })
  assert.deepEqual(remote.events(owner, cut.cursor), [
    { cursor: 4, task_id, state: 'cancelled', revision: 3 },
  ])
  assert.throws(() => store.events(owner, 9), { status: 410 })
  assert.throws(() => store.events(owner, -1), { status: 400 })
  assert.equal(store.claim(owner).task_id, second.task_id)
  assert.equal(store.get(owner, task_id).artifact, undefined)
})

test('lease renewal prevents concurrent recovery, then expiration fences stale callbacks', t => {
  const { store, open, tick } = setup(t)
  const worker = open()
  enqueue(store)
  const old = store.claim(owner)
  tick(700)
  const renewed = store.renew(owner, old)
  assert.equal(renewed.lease_until, old.lease_until + 700)
  tick(300)
  assert.equal(worker.recover(owner), 0)
  assert.equal(worker.claim(owner), null)
  tick(700)
  assert.throws(() => store.complete(owner, old, output), { code: 'lease_lost' })
  const claim = worker.claim(owner)
  assert.equal(claim.run_id, old.run_id)
  assert.equal(claim.attempt, 2)
  assert.ok(claim.token > old.token)
  assert.throws(() => store.fail(owner, old, 'stale'), { code: 'lease_lost' })
  assert.throws(() => worker.fail(owner, claim, 'Error with secret text'), { code: 'invalid_error_code' })
  const failure = worker.fail(owner, claim, 'source_unavailable')
  assert.equal(failure.error_code, 'source_unavailable')
  assert.equal(failure.state, 'failed')
  assert.throws(() => worker.complete(owner, claim, output), { code: 'lease_lost' })
  assert.deepEqual(store.events(owner).map(event => event.state),
    ['queued', 'running', 'queued', 'running', 'failed'])
})

test('stored evidence must match the committed text, with explicit gaps for missing sources', t => {
  const { store } = setup(t)
  enqueue(store, 'missing', { text: 'Only one week', previous: input.previous })
  const claim = store.claim(owner)
  claim.draft.current = input.current
  assert.throws(() => store.complete(owner, claim, output), { code: 'invalid_artifact' })
  const citations = [output.citations[0]]
  assert.throws(() => store.complete(owner, claim, { ...output, citations, gaps: ['missing'] }),
    { code: 'invalid_artifact' })
  const gap = { summary: 'Unknown', citations, gaps: ['Missing current week'], changes: [] }
  assert.throws(() => store.complete(owner, claim, { ...gap, gaps: [] }), { code: 'invalid_artifact' })
  const result = store.complete(owner, claim, { ...gap, trace: 'not for client' })
  assert.deepEqual(result.artifact, gap)
})

test('transaction rolls back interrupted enqueue and partially stored results', t => {
  const { store, inspector } = setup(t)
  inspector.exec(`CREATE TRIGGER interrupt BEFORE INSERT ON task_events
    BEGIN SELECT RAISE(ABORT,'fault'); END;`)
  assert.throws(() => enqueue(store), /fault/)
  assert.deepEqual(store.snapshot(owner), { cursor: 0, tasks: [] })
  inspector.exec('DROP TRIGGER interrupt')
  const { task_id } = enqueue(store)
  const claim = store.claim(owner)
  inspector.exec(`CREATE TRIGGER interrupt BEFORE INSERT ON delivery_outbox
    BEGIN SELECT RAISE(ABORT,'fault'); END;`)
  assert.throws(() => store.complete(owner, claim, output), /fault/)
  assert.equal(store.get(owner, task_id).state, 'running')
  assert.equal(store.get(owner, task_id).artifact, undefined)
  assert.equal(store.cursor(owner), 2)
  inspector.exec('DROP TRIGGER interrupt')
  store.complete(owner, claim, output)
  const deliveries = inspector.prepare('SELECT * FROM delivery_outbox').all()
  assert.equal(deliveries.length, 1)
  assert.equal(deliveries[0].state, 'pending')
  assert.equal(deliveries[0].destination, 'private_inbox')
})

test('a concurrent edit must resolve a conflict before commit; late edits never change the run', t => {
  const { store, open } = setup(t)
  const second = open()
  const { draft_id } = store.createDraft(owner, input, 'initial')
  const next = { ...input, text: 'Compare prices only' }
  const edited = second.updateDraft(owner, draft_id, next, 1, 'edit')
  assert.equal(edited.revision, 2)
  assert.throws(() => store.updateDraft(owner, draft_id, input, 1, 'other-edit'),
    { status: 409, revision: 2 })
  assert.throws(() => store.commit(owner, { draft_id, expected_revision: 1, idempotency_key: 'commit' }),
    { status: 409, revision: 2 })
  const receipt = store.commit(owner, { draft_id, expected_revision: 2, idempotency_key: 'commit' })
  assert.deepEqual(second.updateDraft(owner, draft_id, next, 1, 'edit'), edited)
  assert.throws(() => second.updateDraft(owner, draft_id, input, 2, 'late-edit'),
    { code: 'draft_committed' })
  assert.equal(second.get(owner, receipt.task_id).text, next.text)
  assert.deepEqual(store.claim(owner).draft, edited)
})

test('abrupt process exit during a claim recovers one logical run and one outbox delivery', t => {
  const { store, file, tick, inspector } = setup(t)
  const { task_id, run_id } = enqueue(store)
  const module = new URL('../../packages/core/dist/tasks/index.js', import.meta.url)
  const claimInChild = `
    import { TaskStore } from ${JSON.stringify(module.href)}
    const db = new TaskStore(process.argv[1], {
      now: () => Date.parse("2026-12-11T12:00:00Z"), leaseMs: 1000,
    })
    if (db.claim(process.argv[2])?.task_id !== process.argv[3]) process.exit(1)
    process.kill(process.pid, 'SIGKILL')
  `
  const child = spawnSync(process.execPath,
    ['--input-type=module', '-e', claimInChild, file, owner, task_id], { timeout: 5000 })
  assert.equal(child.signal, 'SIGKILL', child.stderr.toString())
  assert.equal(store.get(owner, task_id).state, 'running')
  tick(1000)
  assert.equal(store.recover(owner), 1)
  assert.equal(store.recover(owner), 0)
  const claim = store.claim(owner)
  assert.equal(claim.run_id, run_id)
  assert.equal(claim.attempt, 2)
  store.complete(owner, claim, output)
  assert.equal(inspector.prepare('SELECT * FROM delivery_outbox').all().length, 1)
  assert.equal(store.claim(owner), null)
})

test('schema migration rejects a newer database without overwriting it', t => {
  const { inspector, open } = setup(t)
  inspector.exec('PRAGMA user_version = 2')
  assert.throws(() => open(), /Unsupported Weave database version/)
  assert.equal(inspector.prepare('PRAGMA user_version').get().user_version, 2)
})

test('same-locator evidence requires an explicit gap and cannot support a claimed change', t => {
  const { store } = setup(t)
  for (const current of [input.previous, { ...input.current, locator: input.previous.locator }]) {
    enqueue(store, current.quote === input.previous.quote ? 'same' : 'ambiguous', { ...input, current })
    const claim = store.claim(owner)
    const citations = [output.citations[0], { period: 'current', ...current }]
    assert.throws(() => store.complete(owner, claim, { ...output, citations }),
      { code: 'invalid_artifact' })
    const gap = { summary: 'Unknown', citations, gaps: ['Duplicate locator'], changes: [] }
    assert.throws(() => store.complete(owner, claim, { ...gap, gaps: [] }),
      { code: 'invalid_artifact' })
    assert.throws(() => store.complete(owner, claim, { ...gap, changes: output.changes }),
      { code: 'invalid_artifact' })
    assert.deepEqual(store.complete(owner, claim, gap).artifact, gap)
  }
  enqueue(store, 'distinct')
  const claim = store.claim(owner)
  const repeated = { ...output, citations: [...output.citations, output.citations[0]] }
  assert.throws(() => store.complete(owner, claim, repeated), { code: 'invalid_artifact' })
  assert.equal(store.complete(owner, claim, output).state, 'completed')
})
