import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer, request } from 'node:http'
import test from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { TaskStore } from '../../packages/core/dist/index.js'
import { createMobileApi } from '../../packages/mobile-api/dist/index.js'
import weekly from '../fixtures/weekly.json' with { type: 'json' }

const prefix = '/api/v1/weave'
const excerpt = ({ locator, quote }) => ({ locator, quote })
const input = { text: weekly.request, previous: excerpt(weekly.previous), current: excerpt(weekly.current) }
const revision = expected_revision => ({ expected_revision })

async function setup(t, processDelayMs = 5) {
  const store = new TaskStore(':memory:')
  let api
  const session = new AbortController()
  const server = createServer((req, res) => {
    api.handle(req, res, session.signal).catch(error => res.destroy(error))
  })
  const close = () => {
    api?.close()
    api = undefined
  }
  t.after(async () => {
    close()
    server.closeAllConnections()
    if (server.listening) await new Promise(resolve => server.close(resolve))
    store.close()
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const origin = 'http://127.0.0.1:' + server.address().port
  api = createMobileApi({ store, owner: 'owner', origin, processDelayMs })

  async function call(path, body, key, extra = {}, method = body === undefined ? 'GET' : 'POST') {
    const headers = new Headers({ origin })
    if (body !== undefined) headers.set('Content-Type', 'application/json')
    if (key) headers.set('Idempotency-Key', key)
    for (const [name, value] of Object.entries(extra)) {
      if (value === null) headers.delete(name)
      else headers.set(name, value)
    }
    return fetch(origin + prefix + path, {
      headers, method,
      body: typeof body === 'string' ? body : JSON.stringify(body),
      signal: AbortSignal.timeout(5000), redirect: 'error',
    })
  }
  async function json(...args) {
    const response = await call(...args)
    assert.ok(response.ok, 'unexpected HTTP ' + response.status + ' on ' + args[0])
    return response.json()
  }
  async function submit(key = 'submit') {
    const draft = await json('/drafts', input, key)
    return json('/drafts/' + draft.draft_id + '/commit', revision(draft.revision), key + '-commit')
  }
  return { origin, store, call, json, submit, close, session }
}

async function rejected(response, ...statuses) {
  const r = await response
  assert.ok(statuses.includes(r.status), 'unexpected HTTP ' + r.status)
  const result = await r.json()
  assert.equal(typeof result.error.code, 'string')
  assert.ok(!JSON.stringify(result).includes(input.text))
}

// Parse complete SSE records, including when network chunks split lines or
// contain several records. Ignore transport comments and keepalive frames.
async function* events(response) {
  assert.equal(response.status, 200)
  assert.match(response.headers.get('content-type'), /^text\/event-stream/)
  let pending = ''
  for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
    const frames = (pending + chunk).split(/\r?\n\r?\n/)
    pending = frames.pop()
    for (const frame of frames) {
      const field = name => frame.split(/\r?\n/).find(line => line.startsWith(name + ':'))?.slice(name.length + 1).trim()
      if (field('data') !== undefined) {
        yield { id: field('id'), event: field('event'), data: field('data') }
      }
    }
  }
}

test('host, origin, write headers and body shape are checked before accepting work', async t => {
  const { origin, call, json } = await setup(t)
  const foreign = 'https://other.invalid'
  await rejected(call('/snapshot', undefined, undefined, { origin: foreign }), 403)
  await rejected(call('/drafts', input, 'a', { origin: null }), 403)
  await rejected(call('/drafts', input, 'a', { origin: foreign }), 403)
  await rejected(call('/drafts', input, 'a', { 'content-type': 'text/plain' }), 400, 415)
  await rejected(call('/drafts', input), 400)
  await rejected(call('/drafts', '{', 'a'), 400)
  await rejected(call('/drafts', { text: 'x'.repeat(262144) }, 'large'), 413)
  await rejected(call('/drafts', { ...input, owner: 'other' }, 'a'), 400)
  // Node fetch owns the Host header. Use the HTTP client to supply a different authority.
  const req = request(origin + prefix + '/snapshot', { headers: { host: 'other.invalid', origin } })
  req.end()
  const [response] = await once(req, 'response')
  response.resume()
  assert.ok([403, 421].includes(response.statusCode))
  assert.deepEqual(await json('/snapshot', undefined, undefined, { origin: null }), { cursor: 0, tasks: [] })
})

test('authorized scope is supplied by the host, including on reconnect and commands', async t => {
  const { store, call, json } = await setup(t)
  const draft = store.createDraft('other', input, 'shared')
  const other = store.commit('other', {
    draft_id: draft.draft_id, expected_revision: draft.revision, idempotency_key: 'shared',
  })
  await rejected(call('/tasks/' + other.task_id), 404)
  await rejected(call('/drafts/' + draft.draft_id), 404)
  await rejected(call('/tasks/' + other.task_id + '/stop', revision(1), 'stop'), 404)
  await rejected(call('/drafts/' + draft.draft_id + '/commit', revision(1), 'shared'), 404)
  assert.deepEqual(await json('/snapshot'), { tasks: [], cursor: 0 })
  assert.deepEqual(await json('/tasks'), { tasks: [] })
  assert.equal(store.get('other', other.task_id).state, 'queued')
})

test('simultaneous retries return the same draft and commit without duplicate work', async t => {
  const { call, json } = await setup(t)
  const create = () => json('/drafts', input, 'create')
  const [a, b] = await Promise.all([create(), create()])
  assert.deepEqual(a, b)
  await rejected(call('/drafts', { ...input, text: 'edited' }, 'create'), 409)
  const path = '/drafts/' + a.draft_id + '/commit'
  await rejected(call(path, revision(a.revision)), 400)
  await rejected(call(path, revision(a.revision + 1), 'stale'), 409)
  const commit = key => json(path, revision(a.revision), key)
  const [first, retry, differentKey] = await Promise.all([commit('commit'), commit('commit'), commit('another')])
  assert.deepEqual(first, retry)
  assert.deepEqual(first, differentKey)
  await rejected(call(path, revision(a.revision + 1), 'commit'), 409)
  const { tasks } = await json('/tasks')
  assert.equal(tasks.length, 1)
  assert.equal(tasks[0].run_id, first.run_id)
  assert.equal(tasks[0].task_id, first.task_id)
})

test('SSE carries only progress and resumes from a cursor without replaying it', async t => {
  const { call, json, submit } = await setup(t)
  const { cursor } = await json('/snapshot')
  const subscription = call('/events?cursor=' + cursor)
  const { task_id } = await submit()
  const first = events(await subscription)
  const { value: initial } = await first.next()
  await first.return()
  assert.equal(initial.id, '1')
  assert.equal(initial.event, undefined)
  assert.deepEqual(JSON.parse(initial.data), { cursor: 1, task_id, revision: 1, state: 'queued' })
  const states = []
  for await (const event of events(await call('/events?cursor=1'))) {
    const next = states.length + 2
    const progress = JSON.parse(event.data)
    assert.equal(event.id, String(next))
    assert.equal(event.event, undefined)
    assert.deepEqual(progress, { cursor: next, task_id, revision: next, state: progress.state })
    states.push(progress.state)
    if (states.length === 2) break
  }
  assert.deepEqual(states, ['running', 'completed'])
  const task = await json('/tasks/' + task_id)
  assert.deepEqual(task.artifact.citations.map(c => c.quote), [input.previous.quote, input.current.quote])
  assert.deepEqual(await json('/snapshot'), { cursor: 3, tasks: [task] })
})

test('future event cursor resets the client and shutdown closes an active stream', async t => {
  const { call, close } = await setup(t)
  const future = events(await call('/events?cursor=999'))
  assert.equal((await future.next()).value.event, 'reset')
  await future.return()
  const active = events(await call('/events?cursor=0'))
  close()
  assert.equal((await active.next()).done, true)
})

test('stale stop fails, valid stop is idempotent and late work cannot publish', async t => {
  const delay = 250
  const { call, json, submit } = await setup(t, delay)
  const { task_id } = await submit()
  const path = '/tasks/' + task_id
  const before = await json(path)
  await rejected(call(path + '/stop', revision(99), 'stale'), 409)
  const stop = () => json(path + '/stop', revision(before.revision), 'stop')
  const result = await stop()
  assert.equal(result.state, 'cancelled')
  assert.deepEqual(await stop(), result)
  await wait(delay + 50)
  assert.deepEqual(await json(path), result)
  assert.equal(result.artifact, undefined)
})

test('two clients editing one revision cannot silently overwrite each other', async t => {
  const { call, json } = await setup(t)
  const draft = await json('/drafts', input, 'new')
  const path = '/drafts/' + draft.draft_id
  const update = { ...input, text: '只比较交期', expected_revision: draft.revision }
  const edit = () => json(path, update, 'edit', {}, 'PATCH')
  await rejected(call(path, update, 'edit', { origin: null }, 'PATCH'), 403)
  const current = await edit()
  assert.equal(current.revision, 2)
  assert.deepEqual(await edit(), current)
  const stale = await call(path, { ...update, text: '只比较报价' }, 'other-edit', {}, 'PATCH')
  assert.equal(stale.status, 409)
  assert.equal((await stale.json()).error.revision, current.revision)
  assert.deepEqual(await json(path), current)
  await rejected(call(path + '/commit', revision(draft.revision), 'old'), 409)
  const receipt = await json(path + '/commit', revision(current.revision), 'latest')
  assert.equal((await json('/tasks/' + receipt.task_id)).text, update.text)
})

test('reconnect honors Last-Event-ID and rejects malformed cursors', async t => {
  const { call, submit } = await setup(t)
  const { task_id } = await submit()
  await rejected(call('/events?cursor=-1'), 400)
  await rejected(call('/events?cursor=0', undefined, undefined, { 'last-event-id': 'wrong' }), 400)
  const stream = events(await call('/events?cursor=0', undefined, undefined, { 'last-event-id': '1' }))
  const { value } = await stream.next()
  await stream.return()
  assert.equal(value.id, '2')
  assert.deepEqual(JSON.parse(value.data), { task_id, cursor: 2, revision: 2, state: 'running' })
})

test('revoking the host session closes SSE and blocks further reads and writes', async t => {
  const { call, session } = await setup(t)
  const active = events(await call('/events?cursor=0'))
  session.abort()
  assert.equal((await active.next()).done, true)
  await rejected(call('/snapshot'), 403)
  await rejected(call('/events?cursor=0'), 403)
  await rejected(call('/drafts', input, 'new'), 403)
})
