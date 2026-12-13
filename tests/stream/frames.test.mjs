import assert from 'node:assert/strict'
import test from 'node:test'
import { setImmediate as tick } from 'node:timers/promises'
import { SpeechStream, negotiate, decodeFrame } from '../../packages/asr-core/dist/index.js'
import { LocalSenseVoice } from '../../packages/asr-providers/dist/index.js'

const format={codec:'pcm16le',channels:1,sampleRate:16000}
const voiced=Buffer.alloc(3200,5)
const quiet=Buffer.alloc(3200)

function fixture(transcribe=async()=> 'candidate') {
  const events=[]
  const controller=new AbortController()
  const provider={id:'fake',location:'host-local',transcribe}
  const stream=new SpeechStream({format,signal:controller.signal,provider,emit:e=>events.push(e)})
  return {events,controller,stream}
}

test('only negotiated, aligned frames. Downmix and decimate 48 kHz stereo',()=>{
  for (const input of [{...format,codec:'opus'},{...format,channels:3},{...format,sampleRate:22050}]) {
    assert.throws(()=>negotiate(input),{code:'invalid_format'})
  }
  const data=Buffer.alloc(19200)
  for(let i=0;i<data.length;i+=4) { data.writeInt16LE(4000,i);data.writeInt16LE(-2000,i+2) }
  const out=decodeFrame({...format,sampleRate:48000,channels:2},data)
  assert.equal(out.pcm.length,3200)
  assert.equal(out.rms,1000)
  assert.equal(out.pcm.readInt16LE(10),1000)
  assert.throws(()=>decodeFrame(format,data.subarray(0,321)),{code:'invalid_frame'})
})

test('highest contiguous ack, gap recovery, conflicting duplicates and bounded reordering',async()=>{
  let count=0
  const {stream}=fixture(async bytes=>{count++;assert.equal(bytes.length,9644);return 'done'})
  assert.equal(stream.push(1,voiced).through,1)
  assert.equal(stream.push(1,voiced).through,1)
  assert.throws(()=>stream.push(1,quiet),{code:'conflicting_frame'})
  assert.throws(()=>stream.push(14,quiet),{code:'backpressure'})
  assert.deepEqual(stream.push(3,quiet).missing,[2])
  await assert.rejects(stream.finish(3),{code:'missing_frames'})
  assert.equal(stream.push(2,voiced).through,3)
  const [a,b]=await Promise.all([stream.finish(3),stream.finish(3)])
  assert.deepEqual(a,b)
  assert.equal(count,1)
  assert.throws(()=>stream.confirm(0),{code:'stale_confirmation'})
  assert.deepEqual(stream.confirm(a.revision),a)
  assert.throws(()=>stream.confirm(a.revision),{code:'stale_confirmation'})
})

test('silence marks a pause only. One in-flight caption, late text cannot replace final',async()=>{
  let release
  let count=0
  const {stream,events}=fixture(async()=>{
    count++
    if(count===1) return new Promise(resolve=>{release=resolve})
    return 'final'
  })
  for(let i=1;i<=55;i++)stream.push(i,i>40?quiet:voiced)
  assert.equal(count,1)
  assert.deepEqual(events.map(x=>x.type),['pause'])
  assert.equal(stream.ack().phase,'recording')
  const final=stream.finish(55)
  release('late')
  assert.equal((await final).text,'final')
  assert.deepEqual(events.map(x=>x.type),['pause','asr_final'])
  assert.equal(stream.ack().phase,'draft')
  stream.cancel()
})

test('revocation aborts late decode, rejects old audio and invalidates confirmation',async()=>{
  let release
  const {stream,events,controller}=fixture(async()=>new Promise(resolve=>{release=resolve}))
  stream.push(1,voiced)
  const final=stream.finish(1)
  await tick()
  controller.abort()
  release('late')
  await assert.rejects(final,{code:'cancelled'})
  assert.equal(events.length,0)
  assert.throws(()=>stream.ack(),{code:'cancelled'})
  assert.throws(()=>stream.push(2,voiced))
  assert.throws(()=>stream.confirm(1))
})

test('local provider reports partial and full modes separately. A minute is a hard bound',async()=>{
  const info={id:'sensevoice-local',location:'host-local',preparation:{phase:'standby'}}
  const registry={snapshot:()=>({providers:[info]}),resolve:()=>({provider:{info}}),transcribe:async()=>({text:'local'})}
  const provider=new LocalSenseVoice(()=>registry)
  assert.equal(provider.capabilities().nativeStreaming,false)
  const events=[]
  const stream=provider.stream(format,new AbortController().signal,e=>events.push(e))
  for (let i=1;i<=600;i++)stream.push(i,voiced)
  assert.throws(()=>stream.push(601,voiced),{code:'recording_limit'})
  await tick()
  assert.equal(events[0].type,'asr_partial')
  const final=await stream.finish(600)
  assert.ok(final.revision>events[0].revision)
  stream.confirm(final.revision)
})
