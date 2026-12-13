// T09. Exercise all strategies under the same synthetic provider failures.
import assert from 'node:assert/strict'
import test from 'node:test'
import { setImmediate as nextTick } from 'node:timers/promises'
import { recognize } from '../../packages/asr-core/dist/index.js'

const strategies = ['fallback','router','cascade','parallel_ensemble']
const marker = 'WEAVE_SYNTHETIC_PRIVATE_FIELD'
const clip = Buffer.from('fixture')
const local = (id, decode) => ({id, location:'host-local', languages:['zh'], cost:0, ready:()=>true, decode})

function decode(strategy, sources, options={}) {
  return recognize({strategy,sources:sources.map(s=>s.id)}, sources, clip, {
    language:'zh', maxCalls:sources.length, concurrency:2, deadlineMs:1000,
    signal:new AbortController().signal, current:()=>true, maxCost:0,
    granted:d=>d.location==='host-local', online:false, ...options,
  })
}

for (const strategy of strategies) {
  test('T09 '+strategy+' handles stream loss without assuming confidence or disclosing nested diagnostics',async()=>{
    const dropped = local('lost',async()=>{
      throw new Error('stream lost',{cause:{detail:{private:marker}}})
    })
    const kept = local('local', async()=>({text:'只拟稿，不发给项目组。'}))
    const result = await decode(strategy,strategy==='cascade' ? [kept,dropped] : [dropped,kept])
    assert.equal(result.selected.provider,'local')
    assert.equal(result.selected.confidence,undefined)
    assert.equal(result.requiresConfirmation,true)
    assert.ok(!JSON.stringify(result).includes(marker))
    await assert.rejects(decode(strategy,[dropped,local('other',dropped.decode)]),error=>{
      assert.equal(error.code,'unavailable')
      assert.equal(error.cause,undefined)
      assert.ok(!String(error.stack).includes(marker))
      return true
    })
  })

  test('T09 '+strategy+' honours private mode, missing grants and revocation during inference',async()=>{
    let sent = 0
    const remote = {...local('cloud',async()=>{ sent++;return {text:'forbidden'} }),location:'cloud'}
    const kept = local('local',async()=>({text:'review'}))
    for(const options of [{online:true},{granted:()=>true,online:false}]) {
      const result = await decode(strategy,[kept,remote],options)
      assert.deepEqual(result.choices.map(c=>c.provider),['local'])
      await assert.rejects(decode(strategy,[remote, {...remote,id:'second'}],options))
    }
    assert.equal(sent,0)
    let granted = true
    const late = local('late',async()=>{granted=false;return {text:marker}})
    await assert.rejects(decode(strategy,[late,kept],{concurrency:1,granted:()=>granted}),err=>{
      assert.ok(['denied','unavailable'].includes(err.code))
      return true
    })
  })

  for (const reason of ['cancelled','stale','timeout']) {
    test('T09 '+strategy+' ignores late results after '+reason,async()=>{
      const c = new AbortController()
      let current = true
      const delayed = Promise.withResolvers()
      const started = Promise.withResolvers()
      const late = local('late',async(_audio,signal)=>{
        started.resolve(signal)
        return delayed.promise
      })
      const queued = local('other',async()=>({text:'another'}))
      const drafts=[]
      const result=decode(strategy,[late,queued],{signal:c.signal,current:()=>current,
        deadlineMs:reason==='timeout'?30:1000,provisional:value=>drafts.push(value)})
      const pending=assert.rejects(result,{code:reason})
      const signal=await started.promise
      if(reason==='cancelled')c.abort()
      if(reason==='stale'){
        current=false
        delayed.resolve({text:marker})
      }
      await pending
      if(reason!=='stale') assert.ok(signal.aborted)
      delayed.resolve({text:marker})
      await nextTick()
      assert.deepEqual(drafts,[])
    })
  }
}

test('T09 cascade rejects a failed readiness check without retaining provider details',async()=>{
  let called = false
  const source = local('failing',async()=>{ called=true;return {text:'unexpected'} })
  source.ready=()=>{throw new Error(marker,{cause:{transcript:marker}})}
  const next = local('next',async()=>({text:'unused'}))
  await assert.rejects(decode('cascade',[source,next]),error=>{
    assert.equal(error.code,'unavailable')
    assert.equal(error.cause,undefined)
    assert.ok(!String(error.stack).includes(marker))
    return true
  })
  assert.equal(called,false)
})

test('T09 ignores nonnumeric provider confidence metadata',async()=>{
  const bad = local('bad',async()=>({text:'draft',confidence:{token:marker}}))
  const result = await decode('fallback',[bad])
  assert.equal(result.selected.confidence,undefined)
  assert.ok(!JSON.stringify(result).includes(marker))
})

test('T09 cascade rechecks the grant between decoding and showing a provisional draft',async()=>{
  let decoded = false
  let granted = true
  const first = local('first',async()=>{ decoded=true;return {text:marker} })
  const last = local('last',async()=>({text:'unused'}))
  const shown = []
  await assert.rejects(decode('cascade',[first,last],{
    granted:()=>{
      if(decoded) queueMicrotask(()=>{ granted=false })
      return granted
    },
    provisional:text=>shown.push(text),
  }), {code:'denied'})
  assert.deepEqual(shown,[])
})
