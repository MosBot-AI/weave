import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { transaction } from '../storage/sqlite.js'
import { TaskStoreError } from '../tasks/index.js'

export interface Step {
  assignee:string
  input:string
  expected:string
  returnTo:string
  deadline:number
}

type Row = Step & { step:string, workflow:string, status:string, output:string|null, revision:number }
export class Handoffs {
  constructor(private db:DatabaseSync, private owner:string, private now:()=>number) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS workflows(
        owner TEXT NOT NULL, id TEXT NOT NULL, task_id TEXT NOT NULL, state TEXT NOT NULL, result TEXT,
        PRIMARY KEY(owner,id), FOREIGN KEY(owner,task_id) REFERENCES tasks
      ) STRICT;
      CREATE TABLE IF NOT EXISTS steps(
        owner TEXT NOT NULL, workflow TEXT NOT NULL, step TEXT NOT NULL, assignee TEXT NOT NULL,
        input TEXT NOT NULL, expected TEXT NOT NULL, returnTo TEXT NOT NULL, deadline INTEGER NOT NULL,
        status TEXT NOT NULL, output TEXT, revision INTEGER NOT NULL,
        PRIMARY KEY(owner,step), FOREIGN KEY(owner,workflow) REFERENCES workflows
      ) STRICT;
    `)
  }
  start(task:string, steps:Step[]) {
    if (!steps.length || steps.length>12 || steps.some(s=>!s.input || !s.assignee || !s.expected ||
        !s.returnTo || !Number.isSafeInteger(s.deadline) || s.deadline<=this.now())) {
      throw new TaskStoreError(400,'invalid_handoff')
    }
    return transaction(this.db,()=>{
      const workflow = randomUUID()
      this.db.prepare("INSERT INTO workflows VALUES(?,?,?,'open',NULL)").run(this.owner,workflow,task)
      for(const s of steps) this.db.prepare("INSERT INTO steps VALUES(?,?,?,?,?,?,?,?,'pending',NULL,1)")
        .run(this.owner,workflow,randomUUID(),s.assignee,s.input,s.expected,s.returnTo,s.deadline)
      return workflow
    })
  }
  private steps(workflow:string) {
    return this.db.prepare('SELECT * FROM steps WHERE owner=? AND workflow=? ORDER BY rowid')
      .all(this.owner,workflow) as unknown as Row[]
  }
  list() {
    return this.db.prepare('SELECT id,task_id,state,result FROM workflows WHERE owner=? ORDER BY rowid DESC LIMIT 50')
      .all(this.owner).map(row=>({...row,steps:this.steps(String(row.id))}))
  }
  settle(step:string,actor:string,revision:number,op:'return'|'complete',output:string) {
    if (!output.trim() || output.length>4000) throw new TaskStoreError(400,'invalid_output')
    return transaction(this.db,()=>{
      const row=this.db.prepare('SELECT * FROM steps WHERE owner=? AND step=?').get(this.owner,step) as unknown as Row
      if (!row || row.assignee!==actor) throw new TaskStoreError(403,'wrong_assignee')
      if (row.revision!==revision || row.status==='done') throw new TaskStoreError(409,'revision_conflict')
      const expired=row.deadline<=this.now()
      if (op==='complete' && expired && row.status!=='returned') throw new TaskStoreError(409,'step_expired')
      if (op==='return' && row.status==='returned') throw new TaskStoreError(409,'already_returned')
      const returned=op==='return'
      this.db.prepare('UPDATE steps SET revision=revision+1,status=?,assignee=?,output=? WHERE owner=? AND step=?')
        .run(returned?'returned':'done',returned?row.returnTo:row.assignee,output,this.owner,step)
      const steps=this.steps(row.workflow)
      if (steps.every(s=>s.status==='done')) {
        this.db.prepare("UPDATE workflows SET state='complete',result=? WHERE owner=? AND id=? AND state='open'")
          .run(steps.map(s=>s.output).join('\n'),this.owner,row.workflow)
      }
      return row.workflow
    })
  }
}
