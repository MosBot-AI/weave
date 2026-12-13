import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { DraftInput } from '../contracts/index.js'
import { TaskStoreError, type TaskStore } from '../tasks/index.js'
import type { Method, Plan, Weekly } from '../routines/index.js'
import type { Chat } from '../assistant/chat.js'

interface Goal {
  id:string
  title:string
  instructions:string
  revision:number
  pinned:number
  ended:number
  paused:number
  scheduled:number
}
export interface Tracking extends Omit<Plan,'skill_id'|'skill_version'> {
  instructions:string
  method:Method
  product?:string
  skill?:{id:string,version:number}
  prior?:{id:string,revision:number,schedule_revision:number}
  thread?:string
}

export class Goals {
  constructor(private db:DatabaseSync, private owner:string, private tasks:TaskStore,
      private week:Weekly, private chat:Chat, private now:()=>number) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS goals (
        owner TEXT NOT NULL, id TEXT NOT NULL, title TEXT NOT NULL, instructions TEXT NOT NULL,
        revision INTEGER NOT NULL, pinned INTEGER NOT NULL, ended INTEGER NOT NULL, paused INTEGER NOT NULL,
        scheduled INTEGER NOT NULL, product TEXT, PRIMARY KEY(owner,id)
      ) STRICT;
      CREATE TABLE IF NOT EXISTS goal_steps (
        owner TEXT NOT NULL, goal TEXT NOT NULL, id TEXT NOT NULL, label TEXT NOT NULL, done INTEGER NOT NULL,
        PRIMARY KEY(owner,id), FOREIGN KEY(owner,goal) REFERENCES goals
      ) STRICT;
      CREATE TABLE IF NOT EXISTS goal_log (
        owner TEXT NOT NULL, goal TEXT NOT NULL, action TEXT NOT NULL, ts INTEGER NOT NULL,
        FOREIGN KEY(owner,goal) REFERENCES goals
      ) STRICT;
      CREATE TABLE IF NOT EXISTS hidden_methods(owner TEXT NOT NULL, id TEXT NOT NULL, PRIMARY KEY(owner,id)) STRICT;
      CREATE TABLE IF NOT EXISTS conversation_links (
        owner TEXT NOT NULL, turn_id TEXT NOT NULL, kind TEXT NOT NULL, target TEXT NOT NULL,
        PRIMARY KEY(owner,turn_id), FOREIGN KEY(owner,turn_id) REFERENCES turns(owner,id) ON DELETE CASCADE
      ) STRICT;
    `)
    this.adopt()
  }

  // A plan keeps its original identifier, skill binding, trigger and history.
  adopt() {
    this.db.prepare(`INSERT OR IGNORE INTO goals
      SELECT owner,id,title,'',1,0,0,0,1,NULL FROM routines WHERE owner=?`).run(this.owner)
  }

  private get(id:string,revision:number,allowEnded=false) {
    const g=this.db.prepare('SELECT * FROM goals WHERE owner=? AND id=?').get(this.owner,id) as unknown as Goal
    if (!g) throw new TaskStoreError(404,'goal_missing')
    if (g.revision!==revision || (g.ended && !allowEnded)) throw new TaskStoreError(409,'revision_conflict')
    return g
  }

  private log(id:string, action:string) {
    this.db.prepare('INSERT INTO goal_log VALUES(?,?,?,?)').run(this.owner,id,action,this.now())
  }

  private link(thread:string|undefined,title:string,kind:'goal'|'task',target:string) {
    if (!thread) return
    if (thread!==this.chat.threads.main &&
        !this.db.prepare('SELECT 1 FROM turns WHERE owner=? AND thread=?').get(this.owner,thread)) {
      throw new TaskStoreError(404,'thread_not_found')
    }
    const turn=randomUUID()
    this.db.prepare("INSERT INTO turns VALUES(?,?,?,?,?,'completed',?,'local-action')")
      .run(this.owner,turn,thread,title,kind==='task'?'已提交一次本机对比。':'已记录目标。',this.now())
    this.db.prepare('INSERT INTO conversation_links VALUES(?,?,?,?)').run(this.owner,turn,kind,target)
  }

  once(input:DraftInput,key:string,thread?:string) {
    const draft=this.tasks.createDraft(this.owner,input,key)
    const result=this.tasks.commit(this.owner,{draft_id:draft.draft_id,expected_revision:draft.revision,idempotency_key:key})
    this.link(thread,input.text,'task',result.task_id)
    return result.task_id
  }

  manual(title:string,instructions:string,steps:string[],thread?:string) {
    if (!steps.length || !steps.every(step=>step.trim()))throw new TaskStoreError(400,'invalid_steps')
    const id=randomUUID()
    this.db.prepare('INSERT INTO goals VALUES(?,?,?,?,1,0,0,0,0,NULL)').run(this.owner,id,title,instructions)
    for(const text of steps) this.db.prepare('INSERT INTO goal_steps VALUES(?,?,?,?,0)').run(this.owner,id,randomUUID(),text)
    this.log(id,'created')
    this.link(thread,title,'goal',id)
    return id
  }

  track(rule:Tracking) {
    const existing=rule.prior && this.get(rule.prior.id,rule.prior.revision)
    if (existing && !existing.scheduled) throw new TaskStoreError(409,'invalid_goal')
    const prior=rule.prior && {id:rule.prior.id,revision:rule.prior.schedule_revision}
    const original=prior && this.db.prepare('SELECT skill_id,skill_version FROM routines WHERE owner=? AND id=?')
      .get(this.owner,prior.id)
    const pinned=rule.skill ?? (original && {id:String(original.skill_id),version:Number(original.skill_version)})
    const current=pinned && this.db.prepare('SELECT method FROM skills WHERE owner=? AND id=? AND version=?')
      .get(this.owner,pinned.id,pinned.version)
    if (rule.skill && current?.method!==rule.method)throw new TaskStoreError(400,'invalid_skill')
    let binding=pinned
    if (!binding || current?.method!==rule.method) {
      const reusable=this.db.prepare(`SELECT id,version FROM skills WHERE owner=? AND method=?
        ORDER BY rowid DESC LIMIT 1`).get(this.owner,rule.method)
      if (reusable) binding={id:String(reusable.id),version:Number(reusable.version)}
      else {
        binding={id:this.week.saveSkill('内置对比',rule.method),version:1}
        this.db.prepare('INSERT INTO hidden_methods VALUES(?,?)').run(this.owner,binding.id)
      }
    }
    const id=this.week.save({...rule,skill_id:binding.id,skill_version:binding.version},prior)
    this.db.prepare(`INSERT INTO goals VALUES(?,?,?,?,1,0,0,0,1,?) ON CONFLICT(owner,id)
      DO UPDATE SET revision=revision+1,title=excluded.title,instructions=excluded.instructions,product=excluded.product`)
      .run(this.owner,id,rule.title,rule.instructions,rule.product??null)
    this.log(id,existing?'adjusted':'tracking')
    this.link(rule.thread,rule.title,'goal',id)
    return id
  }

  revise(id:string,revision:number,action:'pin'|'end'|'pause'|'resume'|'adjust'|'step',
      extra:{instructions?:string,title?:string,step?:string,schedule_revision?:number}) {
    const goal=this.get(id,revision,action==='pin')
    const update=(field:'ended'|'paused'|'pinned',value:number)=>{
      this.db.prepare(`UPDATE goals SET ${field}=?,revision=revision+1 WHERE owner=? AND id=?`).run(value,this.owner,id)
    }
    if (action==='pin') update('pinned',Number(!goal.pinned))
    else if (action==='end') {
      if (goal.scheduled) {
        const r=this.db.prepare('SELECT enabled,revision FROM routines WHERE owner=? AND id=?').get(this.owner,id)
        if (r?.revision!==extra.schedule_revision) throw new TaskStoreError(409,'revision_conflict')
        if (r?.enabled) this.week.control(id,Number(r.revision),'pause')
      }
      update('ended',1)
    } else {
      if(goal.scheduled)throw new TaskStoreError(409,'invalid_goal')
      if (action==='pause' || action==='resume')update('paused',Number(action==='pause'))
      else if (action==='adjust' && extra.instructions && extra.title) {
        this.db.prepare('UPDATE goals SET revision=revision+1,title=?,instructions=? WHERE owner=? AND id=?')
          .run(extra.title,extra.instructions,this.owner,id)
      } else if (action==='step' && extra.step && !goal.paused) {
        const changed=this.db.prepare('UPDATE goal_steps SET done=1-done WHERE owner=? AND goal=? AND id=?')
          .run(this.owner,id,extra.step)
        if (!changed.changes) throw new TaskStoreError(404,'step_missing')
        update('paused',0)
      } else throw new TaskStoreError(409,'invalid_action')
    }
    this.log(id,action)
    return id
  }

  recordControl(id:string,action:string) {
    const row=this.db.prepare('SELECT ended FROM goals WHERE owner=? AND id=?').get(this.owner,id)
    if (row?.ended) throw new TaskStoreError(409,'goal_ended')
    if (row) this.log(id,action)
  }

  state() {
    const rows=this.db.prepare('SELECT * FROM goals WHERE owner=? ORDER BY pinned DESC,rowid DESC').all(this.owner)
    const steps=this.db.prepare('SELECT * FROM goal_steps WHERE owner=? ORDER BY rowid').all(this.owner)
    const records=this.db.prepare('SELECT * FROM goal_log WHERE owner=? ORDER BY rowid DESC LIMIT 300').all(this.owner)
    const links=this.db.prepare('SELECT turn_id,kind,target FROM conversation_links WHERE owner=?').all(this.owner)
    const hidden=this.db.prepare('SELECT id FROM hidden_methods WHERE owner=?').all(this.owner).map(v=>v.id)
    return {goals:rows.map(row=>({...row,steps:steps.filter(s=>s.goal===row.id),
      log:records.filter(s=>s.goal===row.id)})),links,hidden}
  }
}
