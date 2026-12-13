import assert from 'node:assert/strict'
import { test } from 'node:test'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { request } from 'node:https'
import { createServer } from 'node:net'
import { once } from 'node:events'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createMobileApi, DeviceRegistry, startDeviceGateway, validateEndpoint } from '../../packages/mobile-api/dist/index.js'
import { Workspace } from '../../packages/core/dist/index.js'
import { assistantRoutes } from '../../packages/weave/dist/assistant.js'
import { LocalSenseVoice } from '../../packages/asr-providers/dist/index.js'

const ttl = {pairingTtlSeconds:300,accessTtlSeconds:900,refreshTtlDays:30}
test('invite consumption, expiry, revocation across restarts and session replacement',t=>{
  const dir=mkdtempSync(join(tmpdir(),'weave-devices-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const file=join(dir,'devices.sqlite')
  let now=Date.now()
  const open=()=>new DeviceRegistry(file,ttl,()=>now)
  const registry=open()
  const code=registry.invite('test',['tasks']).code
  const expired=registry.invite('expired',['tasks']).code
  assert.throws(()=>registry.invite('bad',['manage']),{code:'invalid_grants'})
  const a=registry.exchange('pair',code)
  assert.throws(()=>registry.exchange('pair',code),{status:401})
  const live=registry.authenticate(a.access)
  const b=registry.exchange('refresh',a.refresh)
  assert.equal(live.signal.aborted,true)
  assert.throws(()=>registry.exchange('refresh',a.refresh),{status:401})
  assert.throws(()=>registry.authenticate(a.access),{status:401})
  now+=301000
  assert.throws(()=>registry.exchange('pair',expired),{status:401})
  assert.equal(registry.authenticate(b.access).device.name,'test')
  now+=601000
  assert.throws(()=>registry.authenticate(b.access),{status:401})
  registry.revoke(a.device.id)
  registry.close()
  const next=open()
  assert.throws(()=>next.exchange('refresh',b.refresh),{status:401})
  assert.deepEqual(next.list(),[])
  next.close()
  for (const raw of [a.refresh,a.access,code,b.refresh,b.access]) assert.equal(readFileSync(file).includes(raw),false)
})
test('no wildcard bind, public bind, plain HTTP or mismatched authority',()=>{
  for (const [bind,origin] of [['0.0.0.0','https://localhost'],['8.8.8.8','https://localhost'],
    ['127.0.0.1','http://localhost'],['127.0.0.1','https://localhost:7777']]) {
    assert.throws(()=>validateEndpoint({bind,origin,port:443}))
  }
})

test('T04/T18: trusted HTTPS, scoped operations, concurrent edit, rotating cookies and active SSE revocation',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'weave-tls-'))
  const keyFile=join(dir,'key.pem')
  const certFile=join(dir,'cert.pem')
  execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=127.0.0.1',
    '-addext','subjectAltName=IP:127.0.0.1','-keyout',keyFile,'-out',certFile],{stdio:'ignore'})
  const ca=readFileSync(certFile)
  const store=new Workspace({ owner:'test', path:':memory:', limits:{dailyTokens:1000,maxConcurrentRuns:1},model:()=>undefined })
  const registry=new DeviceRegistry(':memory:',ttl)
  const socket=createServer()
  socket.listen(0,'127.0.0.1')
  await once(socket,'listening')
  const port=socket.address().port
  await new Promise(resolve=>socket.close(resolve))
  const origin='https://127.0.0.1:'+port
  const api=createMobileApi({
    owner:'test',origin:'http://127.0.0.1:3080',store,devices:{origin,registry},
    assistant:assistantRoutes(store,new LocalSenseVoice(()=>undefined),new AbortController().signal),
  })
  const stop=await startDeviceGateway({bind:'127.0.0.1',port,origin,certFile,keyFile},registry,api.device,
    (req,res)=>res.end('ok'))
  t.after(()=>{stop();registry.close();api.close();store.close();rmSync(dir,{recursive:true,force:true})})
  function call(path,cookie='',body,method=body?'POST':'GET',source=origin) {
    return new Promise((resolve,reject)=>{
      const req=request(origin+'/api/v1/weave'+path,{ca,method,headers:{
        origin:source,cookie,'content-type':'application/json','idempotency-key':crypto.randomUUID(),
      },signal:AbortSignal.timeout(5000)},res=>{
        assert.ok(res.socket.authorized)
        if (path.startsWith('/events') && res.statusCode===200) return resolve(res)
        let text=''
        res.on('data',chunk=>text+=chunk)
        res.on('end',()=>resolve({status:res.statusCode,body:JSON.parse(text),
          cookie:(res.headers['set-cookie']??[]).map(c=>{assert.match(c,/Secure; HttpOnly; SameSite=Strict/)
            return c.split(';')[0]}).join('; ')}))
      })
      req.on('error',reject)
      req.end(body?JSON.stringify(body):undefined)
    })
  }
  const grant=registry.invite('readonly',['tasks'])
  assert.equal((await call('/auth/pair','',{code:grant.code},'POST','https://other.invalid')).status,403)
  const paired=await call('/auth/pair','',{code:grant.code})
  assert.equal(paired.status,200)
  assert.equal((await call('/auth/pair','',{code:grant.code})).status,401)
  assert.equal((await call('/auth/devices',paired.cookie)).status,403)
  assert.equal((await call('/auth/invitations',paired.cookie,{})).status,403)
  assert.equal((await call('/drafts',paired.cookie,{text:'denied'})).status,403)
  assert.equal((await call('/asr/transcribe',paired.cookie,{})).status,403)
  const masked=(await call('/home',paired.cookie)).body
  assert.deepEqual(masked.turns,[])
  assert.equal(masked.model.available,false)
  const rotated=await call('/auth/refresh',paired.cookie,{})
  assert.equal(rotated.status,200)
  assert.equal((await call('/auth/refresh',paired.cookie,{})).status,401)
  assert.equal((await call('/snapshot',paired.cookie)).status,401)
  const writable=await call('/auth/pair','',{code:registry.invite('writer',['tasks','submit']).code})
  const other=await call('/auth/pair','',{code:registry.invite('second',['tasks','submit']).code})
  const draft=(await call('/drafts',writable.cookie,{text:'original'})).body
  const drafts='/drafts/'+draft.draft_id
  const edits=await Promise.all([writable,other].map((device,i)=>call(drafts,device.cookie,
    {text:'version '+i,expected_revision:1},'PATCH')))
  assert.deepEqual(edits.map(e=>e.status).sort(),[200,409])
  assert.equal(edits.find(e=>e.status===409).body.error.revision,2)
  assert.equal((await call(drafts,writable.cookie)).body.revision,2)
  const stream=await call('/events?cursor=0',rotated.cookie)
  const ended=once(stream,'end')
  stream.resume()
  registry.revoke(rotated.body.id)
  await ended
  assert.equal((await call('/snapshot',rotated.cookie)).status,401)
  assert.equal((await call('/events',rotated.cookie)).status,401)
  assert.equal((await call('/auth/refresh',rotated.cookie,{})).status,401)
  assert.equal((await call('/snapshot',writable.cookie)).status,200)
})

test('T21: an older workspace cannot re-enable a revoked device',t=>{
  const dir=mkdtempSync(join(tmpdir(),'weave-recover-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const devices=join(dir,'devices.sqlite')
  const db=new DeviceRegistry(devices,ttl)
  const code=db.invite('old',['tasks']).code
  const old=db.exchange('pair',code)
  const pending=db.invite('another',['tasks'])
  const session=db.authenticate(old.access)
  db.revokeAll()
  assert.equal(session.signal.aborted,true)
  db.close()
  const recovered=new DeviceRegistry(devices,ttl)
  assert.throws(()=>recovered.authenticate(old.access),{status:401})
  assert.throws(()=>recovered.exchange('refresh',old.refresh),{status:401})
  assert.throws(()=>recovered.exchange('pair',pending.code),{status:401})
  recovered.close()
})
