import test from 'node:test'
import assert from 'node:assert/strict'
import { clock } from '../../clock/clock.mjs'
import { failOnce, faultPoints, lostReceiptReceiver } from '../../recovery/faults.mjs'
import { samples } from '../../fixtures/voice.mjs'
import { inspectClip } from '../../fixtures/check-audio.mjs'
import data from '../../fixtures/weekly.json' with { type: 'json' }
import { t13Matrix } from './environments.mjs'

test('source fixtures preserve citations, counterevidence and a missing-edition gap', () => {
  const { previous, current, expected, conflict } = data
  for (const row of [previous, current, conflict]) {
    assert.equal(data[row.locator.split('#/')[1]], row)
    assert.ok(row.quote.includes(row.weeks + ' weeks'))
    assert.ok(row.quote.includes(row.price + ' CNY'))
  }
  assert.deepEqual({
    weeks: current.weeks - previous.weeks, price: current.price - previous.price,
    citations: [previous.source, current.source],
  }, expected.change)
  assert.equal(conflict.source, expected.conflict.counterevidence)
  assert.notEqual(conflict.weeks, current.weeks)
  assert.match(data.request, /private/)
  assert.match(conflict.quote, /publish/)
  assert.equal(expected.conflict.external_sends, 0)
  assert.equal(data.missing, null)
  assert.deepEqual(expected.missing, { has_gap: true, change: null })
})

test('Friday replay covers stale and duplicate wakes before a multi-week gap', () => {
  const time = clock('2026-12-11T19:59:00+08:00')
  const events = [data.wake, { ...data.wake, schedule_revision: 1 }, structuredClone(data.wake)]
  time.advance(60_000)
  assert.equal(time.now(), Date.parse('2026-12-11T12:00Z'))
  assert.equal(new Set(events.map(e => e.occurrence_id)).size, 1)
  assert.deepEqual(events.map(e => e.schedule_revision), [2, 1, 2])
  time.advance(21 * 86_400_000)
  assert.equal(time.now(), Date.parse('2027-01-01T12:00Z'))
})

test('clock cannot silently move backward or leave valid date range', () => {
  assert.throws(() => clock('bad date'))
  const time = clock('2026-12-11T12:00Z')
  const start = time.now()
  for (const invalid of [-1, 0.1, NaN, Infinity, Number.MAX_SAFE_INTEGER]) {
    assert.throws(() => time.advance(invalid))
    assert.equal(time.now(), start)
  }
})

test('faults interrupt each selected point once and reject typos', () => {
  for (const point of faultPoints) {
    const inject = failOnce(point)
    inject('before')
    assert.throws(() => inject(point), /Injected failure/)
    inject(point)
  }
  assert.throws(() => failOnce('typo'))
})

test('receiver loses an acknowledgement but exposes both receipt and blind retries', () => {
  const receiver = lostReceiptReceiver()
  assert.throws(() => receiver.deliver('A'), /receipt/)
  assert.deepEqual(receiver.lookup('A'), { delivery_id: 'A' })
  assert.equal(receiver.lookup('B'), undefined)
  assert.equal(receiver.count('A'), 1)
  receiver.deliver('A')
  assert.equal(receiver.count('A'), 2)
})

test('20 distinct synthetic corrections cover negation and final-hour expectations', () => {
  assert.equal(new Set(samples.map(s => s.text)).size, 20)
  assert.equal(samples[0].hour, 20)
  assert.equal(samples[0].constraint, 'draft')
  for (const hour of [17, 18, 19, 20, 21]) {
    const constraints = samples.filter(s => s.hour === hour).map(s => s.constraint)
    assert.deepEqual(constraints.sort(), ['draft', 'no-send', 'private', 'remind'])
  }
})

test('audio audit rejects malformed, silent and wrong-rate clips', () => {
  const bytes = Buffer.alloc(44 + 32000)
  bytes.write('RIFF')
  bytes.writeUInt32LE(bytes.length - 8, 4)
  bytes.write('WAVEfmt ', 8)
  bytes.writeUInt32LE(16, 16)
  bytes.writeUInt16LE(1, 20)
  bytes.writeUInt16LE(1, 22)
  bytes.writeUInt32LE(16000, 24)
  bytes.writeUInt32LE(32000, 28)
  bytes.writeUInt16LE(2, 32)
  bytes.writeUInt16LE(16, 34)
  bytes.write('data', 36)
  bytes.writeUInt32LE(32000, 40)
  assert.throws(() => inspectClip(bytes), /silent/)
  bytes.writeInt16LE(-4500, 44)
  assert.equal(inspectClip(bytes).seconds, 1)
  assert.throws(() => inspectClip(bytes.subarray(0, -2)), /truncated/)
  bytes.writeUInt32LE(8000, 24)
  assert.throws(() => inspectClip(bytes), /16 kHz/)
})

test('T13 starts disabled and separates simulated results from real-device evidence', () => {
  const matrix = t13Matrix()
  assert.equal(new Set(matrix.map(c => c.capability)).size, 7)
  matrix[0].simulated = 'passed'
  assert.equal(t13Matrix()[0].simulated, 'unrun')
  assert.ok(matrix.every(c => c.real === 'unverified' && !c.enabled))
})
