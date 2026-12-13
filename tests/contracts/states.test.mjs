import test from 'node:test'
import assert from 'node:assert/strict'
import {
  canTransitionTask as task, canTransitionRun as run, canTransitionDelivery as delivery,
} from '../../packages/core/dist/index.js'

test('only tasks have intake states and completed work requires durable output', () => {
  assert.ok(task('draft', 'confirmed') && task('confirmed', 'queued'))
  assert.ok(task('draft', 'cancelled'))
  assert.ok(!task('draft', 'running') && !task('draft', 'queued'))
  assert.ok(!run('draft', 'confirmed') && !run('confirmed', 'queued'))
  for (const transition of [run, task]) {
    assert.ok(transition('queued', 'running'))
    assert.ok(!transition('queued', 'completed'))
    assert.ok(!transition('running', 'completed', { resultStored: true }))
    assert.ok(transition('running', 'completed', { resultStored: true, stepsSettled: true }))
    for (const end of ['cancelled', 'completed', 'failed']) {
      for (const target of ['running', 'queued', 'cancelled', 'paused', 'failed', 'completed']) {
        assert.ok(!transition(end, target))
      }
    }
  }
})

test('expired ownership alone cannot authorize repeating a step', () => {
  const proof = { leaseExpired: true, fenced: true, restartable: true, effectsSettled: true }
  for (const flag of Object.keys(proof)) {
    assert.ok(!run('running', 'queued', { ...proof, [flag]: false }))
  }
  assert.ok(run('running', 'queued', proof))
  assert.ok(run('running', 'waiting_user'))
})

test('unresolved waits survive pause and require distinct evidence before execution', () => {
  for (const [state, facts] of [
    ['waiting_user', { inputVerified: true }],
    ['waiting_approval', { decision: 'approved' }],
    ['retry_wait', { retryDue: true }],
  ]) {
    assert.ok(run('running', state) && run(state, 'paused'))
    assert.ok(!run(state, 'queued') && run(state, 'queued', facts))
    const resume = { authorized: true, budgetAvailable: true, unresolvedWait: state }
    assert.ok(!run('paused', 'queued', { resume }))
    assert.ok(run('paused', state, { resume }))
    assert.ok(!run('paused', state, { resume: { ...resume, authorized: false } }))
    assert.ok(!run('paused', state, { resume: { ...resume, budgetAvailable: false } }))
    assert.ok(run('paused', 'queued', { resume: { ...resume, unresolvedWait: null } }))
  }
  for (const decision of ['expired', 'denied']) {
    assert.ok(run('waiting_approval', 'waiting_user', { decision }))
    assert.ok(!run('waiting_approval', 'queued', { decision }))
  }
})

test('delivery requires evidence and uncertain actions cannot be dispatched twice', () => {
  assert.ok(delivery('pending', 'cancelled'))
  assert.ok(!delivery('pending', 'delivered'))
  assert.ok(delivery('pending', 'delivered', 'inbox_inserted'))
  assert.ok(delivery('pending', 'submitted') && delivery('submitted', 'unknown'))
  for (const state of ['submitted', 'unknown']) {
    assert.ok(!delivery(state, 'cancelled') && !delivery(state, 'submitted'))
    assert.ok(!delivery(state, 'delivered') && !delivery(state, 'failed'))
    assert.ok(delivery(state, 'delivered', 'receipt'))
    assert.ok(delivery(state, 'failed', 'refusal'))
  }
  assert.ok(!delivery('delivered', 'read'))
  assert.ok(delivery('delivered', 'read', 'read_ack'))
  for (const state of ['read', 'failed', 'cancelled']) {
    assert.ok(!delivery(state, 'submitted'))
  }
})
