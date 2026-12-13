import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ContractError, parseDraftInput, parseDraftCommit, parseIdempotencyKey,
  parseTaskStop, taskProgress,
} from '../../packages/core/dist/index.js'
import weekly from '../fixtures/weekly.json' with { type: 'json' }

const excerpt = ({ locator, quote }) => ({ locator, quote })
const request = {
  text: weekly.request,
  previous: excerpt(weekly.previous),
  current: excerpt(weekly.current),
}
const commit = { draft_id: 'd_01', expected_revision: 1, idempotency_key: 'commit:d_01:1' }
const stop = { task_id: 't_01', expected_revision: 2, idempotency_key: 'stop:t_01:2' }

test('two cited editions and incomplete inputs are valid drafts', () => {
  const draft = parseDraftInput(request)
  assert.deepEqual(draft, request)
  assert.notEqual(draft.current, request.current)
  assert.deepEqual(parseDraftInput({ text: '请对比两期交期。' }), { text: '请对比两期交期。' })
  const partial = { text: request.text, previous: request.previous }
  assert.deepEqual(parseDraftInput(partial), partial)
  const conflicting = parseDraftInput({ ...request, current: excerpt(weekly.conflict) })
  assert.equal(conflicting.text, request.text)
  assert.equal(conflicting.current.quote, weekly.conflict.quote)
})

test('reject malformed or overbroad requests without reflecting private content', () => {
  for (const raw of [
    null, true, [], 'text', {}, Object.create(request), { text: ' ' }, { text: 'a'.repeat(4097) },
    { ...request, previous: { locator: 'A', quote: 'a'.repeat(32769) } },
    { ...request, current: { quote: 'missing locator' } },
    { ...request, previous: { ...request.previous, approved: true } },
    { ...request, current: null }, { ...request, owner: 'secret@example.test' },
    { ...request, scope: '*' }, { ...request, text: 'zero\0byte' },
  ]) {
    assert.throws(() => parseDraftInput(raw), error => {
      assert.ok(error instanceof ContractError)
      assert.deepEqual({ status: error.status, code: error.code }, { status: 400, code: 'invalid_request' })
      assert.equal(error.message, 'Invalid Weave request')
      return true
    })
  }
})

test('revision commands have separate targets and require safe positive revisions and bounded keys', () => {
  assert.deepEqual(parseDraftCommit(commit), commit)
  assert.deepEqual(parseTaskStop(stop), stop)
  assert.throws(() => parseTaskStop(commit), ContractError)
  assert.throws(() => parseDraftCommit(stop), ContractError)
  for (const expected_revision of [0, -1, 0.5, '1', NaN, Infinity, 2 ** 53, undefined]) {
    assert.throws(() => parseDraftCommit({ ...commit, expected_revision }), ContractError)
    assert.throws(() => parseTaskStop({ ...stop, expected_revision }), ContractError)
  }
  for (const raw of ['', ' ', '\n', 'key,key', ['a'], 'a'.repeat(129), undefined]) {
    assert.throws(() => parseIdempotencyKey(raw), ContractError)
  }
  assert.throws(() => parseTaskStop({ ...stop, task_id: '../mismatch' }), ContractError)
  assert.throws(() => parseDraftCommit({ ...commit, state: 'completed' }), ContractError)
})

test('a progress event identifies the task and revision without publishing its snapshot', () => {
  const snapshot = {
    task_id: stop.task_id, draft_id: commit.draft_id, run_id: 'r_01', revision: 3, state: 'completed',
    text: request.text, created_at: '2026-12-11T11:00:00Z', updated_at: '2026-12-11T11:00:03Z',
    artifact: {
      summary: 'A1 lead time increased by one week.',
      changes: [{ field: 'weeks', previous: '6', current: '7' }],
      citations: [{ period: 'previous', ...request.previous }, { period: 'current', ...request.current }],
      gaps: [],
    },
  }
  assert.deepEqual(taskProgress({ ...snapshot, internal: { secret: 'sensitive' } }, 7), {
    cursor: 7, task_id: 't_01', revision: 3, state: 'completed',
  })
})
