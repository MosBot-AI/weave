import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pcmToWave } from '../../packages/asr-core/dist/index.js'
import { LocalSenseVoice, selectRecognizer } from '../../packages/asr-providers/dist/index.js'
import { Config } from '../../packages/weave/dist/config.js'
import { LocalWhisper } from '../../packages/weave/dist/whisper.js'
import { projectHome } from '../../packages/mobile-api/dist/auth/devices.js'

const id = 'whisper-large-v3-turbo'
function fixture(t) {
  const dir=mkdtempSync(join(tmpdir(),'weave-gguf-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const modelFile=join(dir,'local.gguf')
  const bytes=Buffer.from('GGUFtestfixture')
  writeFileSync(modelFile,bytes)
  const sha256=createHash('sha256').update(bytes).digest('hex')
  const audio=Buffer.alloc(32000)
  audio.writeInt16LE(-16384,0)
  audio.writeInt16LE(8192,2)
  return {settings:{modelFile,sha256,language:'zh'},wave:pcmToWave(audio)}
}

test('Whisper is explicit, local, versioned by digest and never selected by a path from a client',t=>{
  const {settings}=fixture(t)
  const config=(providers,whisper)=>Config.safeParse({speech:{profiles:{private:{providers}},whisper}})
  assert.deepEqual(Config.parse({}).speech.profiles.private.providers,['sensevoice-local'])
  assert.equal(config([id],settings).success,true)
  assert.equal(config([id,'sensevoice-local'],settings).success,true)
  for(const invalid of [undefined,{...settings,modelFile:'relative.gguf'},{...settings,sha256:'bad'},
    {...settings,modelFile:'https://test.invalid/model.gguf'}]) assert.equal(config([id],invalid).success,false)
  for(const bad of [[],[id,id],['proxy'],[settings.modelFile]]) assert.equal(config(bad,settings).success,false)
  const sense = new LocalSenseVoice(()=>undefined)
  assert.equal(selectRecognizer([sense]),sense)
  for(const value of [id,null,{},settings.modelFile]) {
    assert.throws(()=>selectRecognizer([sense],value),{code:'local_speech_unavailable'})
  }
  const home = {speech:'ready',speechModels:[{id,status:'ready'}]}
  assert.deepEqual(projectHome(home,{grants:[]}).speechModels,[])
  assert.deepEqual(projectHome(home,{grants:['speech']}).speechModels,home.speechModels)
})

test('Missing, partial, altered or incompatible Whisper weights never reach inference',async t=>{
  const {settings,wave} = fixture(t)
  let loads = 0
  for (const option of [{modelFile:settings.modelFile+'.missing.gguf'}, {sha256:'0'.repeat(64)},
    {modelFile:settings.modelFile+'.partial/model.gguf'}]) {
    const voice = new LocalWhisper({...settings,...option},async()=>{loads++})
    await voice.prepared
    assert.equal(voice.status(),'unavailable')
    await assert.rejects(voice.transcribe(wave,new AbortController().signal),{code:'local_speech_unavailable'})
    voice.close()
  }
  assert.equal(loads,0)
  const broken = new LocalWhisper(settings,async()=>{throw new Error('private path')})
  await broken.prepared
  assert.equal(broken.status(),'unavailable')
  broken.close()
})

test('Whisper uses mono float PCM, rejects silence, reuses a warm model and clears samples',async t=>{
  const {settings,wave} = fixture(t)
  let loads=0,disposals=0
  const received=[]
  const voice=new LocalWhisper(settings,async file=>{
    assert.equal(file,settings.modelFile)
    loads++
    return {dispose(){disposals++},async transcribe(pcm,opts) {
      assert.equal(pcm.length,16000)
      assert.equal(pcm[0],-0.5)
      assert.equal(pcm[1],0.25)
      assert.equal(opts.task,'transcribe')
      received.push([pcm,opts.language])
      return {text:' 晚上八点。 '}
    }}
  })
  await voice.prepared
  const signal=new AbortController().signal
  assert.equal(voice.status(),'ready')
  assert.equal(await voice.transcribe(wave,signal),'晚上八点。')
  await assert.rejects(voice.transcribe(pcmToWave(Buffer.alloc(32000)),signal),{code:'no_speech'})
  const result=await voice.candidates(wave,signal,'cascade')
  assert.equal(result.choices.length,2)
  assert.deepEqual(received.map(r=>r[1]),['zh',undefined,'zh'])
  assert.ok(received.every(([pcm])=>pcm.every(x=>x===0)))
  assert.equal(loads,1)
  voice.close()
  voice.close()
  assert.equal(disposals,1)
  await assert.rejects(voice.transcribe(wave,signal),{code:'local_speech_unavailable'})
})

test('Closing during Whisper load or decoding rejects late output and releases resources',async t=>{
  const {settings,wave} = fixture(t)
  const started=Promise.withResolvers(), loaded=Promise.withResolvers()
  let disposals=0
  const voice=new LocalWhisper(settings,async()=>{started.resolve();return loaded.promise})
  await started.promise
  voice.close()
  loaded.resolve({dispose(){disposals++}})
  await voice.prepared
  assert.equal(disposals,1)
  assert.equal(voice.status(),'unavailable')
  const delayed=Promise.withResolvers()
  const live=new LocalWhisper(settings,async()=>({dispose(){disposals++},transcribe:()=>delayed.promise}))
  await live.prepared
  const call=live.transcribe(wave,new AbortController().signal)
  await assert.rejects(live.transcribe(wave,new AbortController().signal),{code:'speech_busy'})
  live.close()
  delayed.resolve({text:'late'})
  await assert.rejects(call,{name:'AbortError'})
  assert.equal(disposals,2)
})
