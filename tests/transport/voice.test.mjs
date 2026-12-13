import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer,request} from 'node:https'
import {createServer as http} from 'node:http'
import {createRequire} from 'node:module'
import {mkdtempSync, readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {once} from 'node:events'
import {execFileSync} from 'node:child_process'
import {SpeechStream} from '../../packages/asr-core/dist/index.js'
import {AvailabilityPush, DeviceRegistry, VoiceSockets, startDeviceGateway,voicePath} from '../../packages/mobile-api/dist/index.js'
import {Workspace,compare} from '../../packages/core/dist/index.js'
const WebSocket=createRequire(new URL('../../packages/mobile-api/package.json',import.meta.url))('ws')

test('T10: WSS honors origin, scopes, gaps, disconnects, resume, confirmation and revocation',{timeout:20000},async t=>{
  const dir=mkdtempSync(join(tmpdir(),'weave-wss-'))
  const keyFile=join(dir,'key.pem')
  const certFile=join(dir,'cert.pem')
  execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=127.0.0.1',
    '-addext','subjectAltName=IP:127.0.0.1','-keyout',keyFile,'-out',certFile],{stdio:'ignore'})
  const ca=readFileSync(certFile)
  const temporary=createServer()
  temporary.listen(0,'127.0.0.1')
  await once(temporary,'listening')
  const port=temporary.address().port
  await new Promise(done=>temporary.close(done))
  const origin='https://127.0.0.1:'+port
  const registry=new DeviceRegistry(':memory:',{accessTtlSeconds:60,refreshTtlDays:1,pairingTtlSeconds:30})
  const provider={id:'controlled',location:'host-local',transcribe:async audio=>String(audio.length)}
  const sockets=new VoiceSockets((format,signal,emit)=>new SpeechStream({format,signal,emit,provider}))
  const shutdown=await startDeviceGateway({origin,port,bind:'127.0.0.1',keyFile,certFile},registry,
    async(_req,res)=>res.end(),(_req,res)=>res.end(),sockets)
  t.after(()=>{sockets.close();registry.close();shutdown();rmSync(dir,{recursive:true,force:true})})
  function issue(grants) {return registry.exchange('pair',registry.invite('client',grants).code)}
  const main=issue(['speech']),other=issue(['speech'])
  async function connect(token,source=origin) {
    const socket=new WebSocket(origin.replace('https:','wss:')+voicePath,
      {origin:source,ca,headers:{Cookie:'__Host-weave='+token.access}})
    socket.on('error',()=>{})
    await once(socket,'open')
    return socket
  }
  await assert.rejects(connect(issue(['tasks'])))
  await assert.rejects(connect(main,'https://unauthorized.invalid'))
  async function next(socket,message) {
    const pending=once(socket,'message')
    socket.send(Buffer.isBuffer(message)?message:JSON.stringify(message))
    return JSON.parse((await pending)[0])
  }
  const start={type:'start',version:1,location:'host-local',format:{codec:'pcm16le',channels:1,sampleRate:16000}}
  const frame=n=>{const f=Buffer.alloc(3204);f.writeUInt32BE(n);return f}
  const a=await connect(main)
  const {utterance_id}=await next(a,start)
  assert.equal((await next(a,frame(1))).through,1)
  assert.deepEqual((await next(a,frame(3))).missing,[2])
  assert.equal((await next(a,{type:'finish',last:3})).code,'missing_frames')
  a.close()
  await once(a,'close')
  const resume={type:'resume',utterance_id}
  const b=await connect(other)
  assert.equal((await next(b,resume)).code,'cancelled')
  b.close()
  const c=await connect(main)
  assert.equal((await next(c,resume)).through,1)
  assert.equal((await next(c,frame(2))).through,3)
  const final=await next(c,{type:'finish',last:3})
  assert.equal(final.type,'asr_final')
  assert.equal(final.text,'9644')
  assert.equal((await next(c,{type:'confirm',revision:0})).code,'stale_confirmation')
  assert.equal((await next(c,{type:'confirm',revision:final.revision})).type,'confirmed')
  const d=await connect(main)
  await next(d,start)
  const ended=once(d,'close')
  registry.revoke(main.device.id)
  await ended
  await assert.rejects(connect(main))
})

test('T10: self-hosted push is generic and deduplicated. No automatic outbound default',async t=>{
  const bodies=[]
  const server=http(async(req,res)=>{
    let body=''
    for await (const chunk of req)body+=chunk
    bodies.push(body)
    res.end('accepted')
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const db=new Workspace({path:':memory:',owner:'me',limits:{dailyTokens:1},model:()=>undefined,timer:()=>()=>{}})
  t.after(()=>{db.close();server.close()})
  const provider=new AvailabilityPush('http://127.0.0.1:'+server.address().port+'/weave')
  const input={text:'比较 A1 价格',previous:{locator:'private',quote:'A1: price 10 CNY.'},current:{locator:'secret',quote:'A1: price 20 CNY.'}}
  const draft=db.createDraft('me',input,'create')
  const receipt=db.commit('me',{draft_id:draft.draft_id,expected_revision:1,idempotency_key:'commit'})
  const claim=db.claim('me')
  db.complete('me',claim,compare(claim.draft))
  const skill=db.weekly.saveSkill('never disclose','price')
  const r=db.weekly.save({title:'confidential',skill_id:skill,skill_version:1,weekday:5,time:'20:00',input:receipt.task_id,missed:'skip'})
  const task=db.weekly.run(r,1,await db.weekly.material(receipt.task_id))
  const weekly=db.claim('me')
  db.complete('me',weekly,compare(weekly.draft))
  await Promise.all([db.notify(receipt.task_id,provider),db.notify(task,provider),db.notify(task,provider)])
  assert.deepEqual(bodies,['Weave: a private update is available.'])
})
