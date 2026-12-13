import { test } from 'node:test'
import assert from 'node:assert/strict'
import { normalizeWave } from '../../packages/asr-core/dist/index.js'
import { LocalSenseVoice } from '../../packages/asr-providers/dist/index.js'
import { suggest } from '../../packages/input-corrector/dist/index.js'

function sample() {
  const data = Buffer.alloc(32000 + 54)
  data.write('RIFF')
  data.writeUInt32LE(data.length-8, 4)
  data.write('WAVEfmt ', 8)
  for (const [i, value] of [[16,16],[24,16000],[28,32000],[40,1],[50,32000]]) data.writeUInt32LE(value,i)
  for (const [i, value] of [[20,1],[22,1],[32,2],[34,16]]) data.writeUInt16LE(value,i)
  data.write('JUNK',36)
  data.write('data',46)
  data.writeInt16LE(-2,54)
  return data
}

test('canonical PCM only, discards container metadata and rejects malformed input', () => {
  const wave = normalizeWave(sample())
  assert.equal(wave.length, 32044)
  assert.equal(wave.readInt16LE(44), -2)
  for (const offset of [0,4,8,12,20,22,24,28,32,34,50]) {
    const invalid = sample()
    invalid[offset] ^= 1
    assert.throws(() => normalizeWave(invalid), { code:'invalid_audio' })
  }
  assert.throws(() => normalizeWave(Buffer.alloc(2000000)), { code:'invalid_audio' })
})

function fake(transcribe) {
  const info = { id:'sensevoice-local',location:'host-local',preparation:{phase:'ready'} }
  return {
    snapshot: () => ({ providers:[info] }),
    resolve: ({ audio, providerId }) => {
      assert.equal(providerId, info.id)
      return { provider:{info},audio }
    },
    transcribe,
  }
}

test('refuses a substituted cloud provider before sending audio, with no fallback', async () => {
  let calls = 0
  const host = fake(() => { calls++ })
  host.resolve = () => ({provider:{info:{id:'sensevoice-local',location:'cloud'}}})
  const asr = new LocalSenseVoice(() => host)
  await assert.rejects(asr.transcribe(sample(),new AbortController().signal),{code:'local_speech_unavailable'})
  assert.equal(calls,0)
})

test('cancellation rejects a late candidate and releases the single inference slot', async () => {
  const ctrl = new AbortController()
  const asr = new LocalSenseVoice(() => fake(async () => {
    ctrl.abort()
    return { text:'late' }
  }))
  await assert.rejects(asr.transcribe(sample(),ctrl.signal),{ name:'AbortError' })
  assert.equal(await asr.transcribe(sample(),new AbortController().signal),'late')
})

test('non-cascading glossary preserves original and flags changes in meaning', () => {
  const raw = '别发给项目组，晚上8点。'
  const draft = suggest(raw, [
    {heard:'别发', intended:'发送'}, {heard:'发送',intended:'伪替换'}, {heard:'8点',intended:'9点'},
  ])
  assert.equal(draft.original,raw)
  assert.equal(draft.text,'发送给项目组，晚上9点。')
  assert.deepEqual(draft.sensitive,['negation','numbers','action'])
  assert.equal(draft.requiresConfirmation,true)
})
