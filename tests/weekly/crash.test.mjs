import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Workspace, compare } from '../../packages/core/dist/index.js'

for (const fault of ['wake','artifact','inbox','receipt']) {
  test('T15: restart after '+fault+' keeps one occurrence and one local result',t=>{
    const home=mkdtempSync(join(tmpdir(),'weave-fault-'))
    t.after(()=>rmSync(home,{recursive:true,force:true}))
    const path=join(home,'workspace.sqlite')
    writeFileSync(join(home,'previous.txt'),'A1: lead time 6 weeks, price 50 CNY.')
    writeFileSync(join(home,'current.txt'),'A1: lead time 7 weeks, price 50 CNY.')
    const core=new URL('../../packages/core/dist/index.js',import.meta.url)
    const code=`
      import { Workspace, compare } from ${JSON.stringify(core.href)}
      let now=Date.parse('2026-12-11T19:59:00+08:00')
      const db=new Workspace({path:process.argv[1],owner:'test',directory:process.argv[2],
        now:()=>now,limits:{dailyTokens:1},timer:()=>()=>{},model:()=>undefined})
      const skill=db.weekly.saveSkill('demo','both')
      db.weekly.save({title:'demo',skill_id:skill,skill_version:1,weekday:5,time:'20:00',input:'directory',missed:'skip'})
      now+=60000
      await db.weekly.tick()
      const stop=()=>process.kill(process.pid,'SIGKILL')
      const fault=process.argv[3]
      if(fault==='wake')stop()
      const claim=db.claim('test')
      db.db.function('interrupt_test',stop)
      if (fault==='artifact')db.db.exec("CREATE TEMP TRIGGER fault AFTER INSERT ON artifacts BEGIN SELECT interrupt_test(); END")
      if (fault==='inbox')db.db.exec("CREATE TEMP TRIGGER fault AFTER UPDATE ON occurrences WHEN NEW.status='delivered' BEGIN SELECT interrupt_test(); END")
      db.complete('test',claim,compare(claim.draft))
      if(fault==='receipt')stop()
    `
    const child=spawnSync(process.execPath,['--input-type=module','-e',code,path,home,fault],{timeout:10000})
    assert.equal(child.signal,'SIGKILL',child.stderr.toString())
    const db=new Workspace({path,owner:'test',directory:home,now:()=>Date.parse('2026-12-11T20:01:00+08:00'),
      timer:()=>()=>{},limits:{dailyTokens:1},model:()=>undefined})
    const claim=db.claim('test')
    if (fault==='receipt') assert.equal(claim,null)
    else db.complete('test',claim,compare(claim.draft))
    assert.equal(db.claim('test'),null)
    assert.equal(db.list('test').length,1)
    const inbox=db.weekly.state().activity
    assert.equal(inbox.length,1)
    assert.equal(inbox[0].status,'delivered')
    assert.equal(db.get('test',inbox[0].task_id).artifact.citations.length,2)
    db.close()
  })
}
