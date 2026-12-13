import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { samples } from './voice.mjs'

// Read RIFF chunks rather than assuming a 44-byte header. macOS say emits padding chunks.
export function inspectClip(bytes) {
  assert.equal(bytes.toString('ascii', 0, 4), 'RIFF')
  assert.equal(bytes.toString('ascii', 8, 12), 'WAVE')
  assert.equal(bytes.readUInt32LE(4) + 8, bytes.length, 'truncated WAV')
  let pcm
  let format
  for (let i = 12; i < bytes.length;) {
    assert.ok(i + 8 <= bytes.length, 'truncated chunk header')
    const kind = bytes.toString('ascii', i, i + 4)
    const n = bytes.readUInt32LE(i + 4)
    const end = i + 8 + n
    assert.ok(end + (n % 2) <= bytes.length, 'truncated chunk')
    if (kind === 'fmt ') {
      assert.ok(!format && n >= 16, 'invalid format chunk')
      format = bytes.subarray(i + 8, end)
    }
    if (kind === 'data') {
      assert.ok(!pcm, 'duplicate data chunk')
      pcm = bytes.subarray(i + 8, end)
    }
    i = end + (n % 2)
  }
  assert.ok(format && pcm, 'missing format or data')
  assert.equal(format.readUInt16LE(0), 1, 'linear PCM required')
  assert.equal(format.readUInt16LE(2), 1, 'mono required')
  assert.equal(format.readUInt32LE(4), 16000, '16 kHz required')
  assert.equal(format.readUInt32LE(8), 32000, 'incorrect byte rate')
  assert.equal(format.readUInt16LE(12), 2, 'incorrect frame size')
  assert.equal(format.readUInt16LE(14), 16, '16-bit samples required')
  assert.equal(pcm.length % 2, 0, 'partial sample')
  assert.ok(pcm.length >= 32000, 'clip shorter than a second')
  let peak = 0
  for (let i = 0; i < pcm.length; i += 2) peak = Math.max(peak, Math.abs(pcm.readInt16LE(i)))
  assert.ok(peak > 0, 'silent clip')
  return { seconds: pcm.length / 32000, digest: createHash('sha256').update(pcm).digest('hex') }
}

if (import.meta.main) {
  const clips = samples.map((_, i) => inspectClip(readFileSync(join('.weave/audio', i + '.wav'))))
  assert.equal(new Set(clips.map(c => c.digest)).size, samples.length, 'duplicate audio')
  const duration = clips.reduce((total, clip) => total + clip.seconds, 0)
  console.log(clips.length + ' distinct synthetic PCM16 mono clips at 16 kHz, ' +
    duration.toFixed(2) + ' seconds. Signal checks only. No ASR or microphone exercised.')
}
