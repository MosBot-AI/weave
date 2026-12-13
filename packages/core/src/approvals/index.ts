import { createHash, randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { transaction } from '../storage/sqlite.js'
import { TaskStoreError } from '../tasks/index.js'

export interface Action {
  account:string
  action:string
  target:string
  scope:string
  body:string
  attachments:string[]
}

export interface Receiver {
  submit(effectId:string, action:Action):Promise<string>
  lookup(effectId:string):Promise<string|null>
}
function canonical(a:Action) {
  if ([a.account,a.action,a.target,a.scope,a.body].some(v=>typeof v!=='string'||!v.trim()) ||
      !Array.isArray(a.attachments) || a.attachments.some(v=>!(/^[a-f0-9]{64}$/).test(v))) {
    throw new TaskStoreError(400,'invalid_action')
  }
  return JSON.stringify({account:a.account,action:a.action,target:a.target,scope:a.scope,
    body:a.body,attachments:a.attachments})
}
const digest=(s:string)=>createHash('sha256').update(s).digest('hex')
interface Ticket {
  id:string
  revision:number
  payload:string
  digest:string
  expires:number
  state:string
  receipt:string|null
}

export class Approvals {
  constructor(private db:DatabaseSync,private owner:string,private now:()=>number) {
    db.exec(`CREATE TABLE IF NOT EXISTS approvals(
      owner TEXT NOT NULL,id TEXT NOT NULL,revision INTEGER NOT NULL,payload TEXT NOT NULL,
      digest TEXT NOT NULL,expires INTEGER NOT NULL,state TEXT NOT NULL,receipt TEXT,
      PRIMARY KEY(owner,id)
    ) STRICT`)
    db.prepare("UPDATE approvals SET state='unknown' WHERE owner=? AND state='submitting'").run(owner)
  }

  list() {
    const rows=this.db.prepare('SELECT * FROM approvals WHERE owner=? ORDER BY rowid DESC LIMIT 60')
      .all(this.owner) as unknown as Ticket[]
    return rows.map(t=>({...t,payload:JSON.parse(t.payload) as Action,
      state:t.expires<=this.now() && ['pending','approved'].includes(t.state)?'expired':t.state}))
  }

  private require(id:string) {
    const row=this.db.prepare('SELECT * FROM approvals WHERE owner=? AND id=?').get(this.owner,id)
    if (!row) throw new TaskStoreError(404,'approval_missing')
    return row as unknown as Ticket
  }

  draft(action:Action,expires:number,prior?:{id:string,revision:number}) {
    const payload=canonical(action)
    if (!Number.isSafeInteger(expires) || expires<=this.now()) throw new TaskStoreError(400,'invalid_expiry')
    if (!prior) {
      const id=randomUUID()
      this.db.prepare("INSERT INTO approvals VALUES(?,?,1,?,?,?,'pending',NULL)")
        .run(this.owner,id,payload,digest(payload),expires)
      return id
    }
    const changed=this.db.prepare(`UPDATE approvals SET revision=revision+1,payload=?,digest=?,expires=?,state='pending'
      WHERE owner=? AND id=? AND revision=? AND state IN ('pending','approved','denied')`)
      .run(payload,digest(payload),expires,this.owner,prior.id,prior.revision)
    if (!changed.changes) throw new TaskStoreError(409,'revision_conflict')
    return prior.id
  }

  // The actor comes from a trusted session, never from model text or a document.
  decide(actor:string,id:string,revision:number,hash:string,approve:boolean) {
    if (actor!==this.owner) throw new TaskStoreError(403,'approval_denied')
    const changed=this.db.prepare(`UPDATE approvals SET state=? WHERE owner=? AND id=? AND revision=?
      AND digest=? AND expires>? AND state='pending'`)
      .run(approve?'approved':'denied',this.owner,id,revision,hash,this.now())
    if (!changed.changes) throw new TaskStoreError(409,'invalid_approval')
    return id
  }

  async dispatch(id:string,revision:number,action:Action,receiver:Receiver,allowed:()=>boolean) {
    const payload=canonical(action)
    transaction(this.db,()=>{
      if (!allowed()) throw new TaskStoreError(403,'permission_revoked')
      const result=this.db.prepare(`UPDATE approvals SET state='submitting' WHERE owner=? AND id=?
        AND revision=? AND digest=? AND state='approved' AND expires>?`)
        .run(this.owner,id,revision,digest(payload),this.now())
      if (!result.changes) throw new TaskStoreError(409,'invalid_approval')
    })
    // No automatic retry even if the process stops between durable admission and the call.
    let receipt: string|null=null
    try { receipt=await receiver.submit(id,JSON.parse(payload)) } catch { /* Unknown until reconciled. */ }
    this.db.prepare("UPDATE approvals SET state=?,receipt=? WHERE owner=? AND id=? AND state='submitting'")
      .run(receipt?'delivered':'unknown',receipt,this.owner,id)
    return receipt
  }

  async reconcile(id:string,receiver:Receiver) {
    const ticket=this.require(id)
    if (ticket.state!=='unknown') return ticket.receipt
    const receipt=await receiver.lookup(id)
    if (receipt) this.db.prepare("UPDATE approvals SET state='delivered',receipt=? WHERE owner=? AND id=? AND state='unknown'")
      .run(receipt,this.owner,id)
    return receipt
  }

  invalidate() {
    this.db.prepare("UPDATE approvals SET state='revoked' WHERE owner=? AND state IN ('approved','pending')").run(this.owner)
  }
}
