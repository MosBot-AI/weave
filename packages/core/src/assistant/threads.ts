import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { transaction } from '../storage/sqlite.js'
import { TaskStoreError } from '../tasks/index.js'

export type Reference = { id:string, role:'user'|'assistant' }
export type ConversationOptions = { side?:boolean, quote?:Reference }
type Turn = {
  id:string, thread:string, prompt:string, reply:string, created:number, status:string,
  context:string, quoteId:string|null, quoteRole:Reference['role']|null, sourceThread:string|null,
  quoteText:string|null
}
const projection = `SELECT t.id,t.thread,t.prompt,t.reply,t.status,t.created,t.context,
  q.source_id quoteId,q.role quoteRole,s.thread sourceThread,
  CASE WHEN q.role='user' THEN s.prompt ELSE s.reply END quoteText
  FROM turns t LEFT JOIN turn_quotes q ON q.owner=t.owner AND q.turn_id=t.id
  LEFT JOIN turns s ON s.owner=t.owner AND s.id=q.source_id
  WHERE t.owner=?`

// The primary identity has an independent lifetime from any one turn.
// Old builds gave every thread the first turn's ID. Never merge such histories.
export class Threads {
  readonly main:string
  constructor(private db:DatabaseSync, private owner:string, private partial:(id:string)=>string|undefined) {
    this.main=transaction(db,()=>{
      db.exec(`
        CREATE TABLE IF NOT EXISTS primary_threads(owner TEXT PRIMARY KEY,id TEXT UNIQUE NOT NULL) STRICT;
        CREATE TABLE IF NOT EXISTS turn_quotes(
          owner TEXT NOT NULL,turn_id TEXT NOT NULL,source_id TEXT NOT NULL,
          role TEXT NOT NULL CHECK(role IN ('user','assistant')), PRIMARY KEY(owner,turn_id),
          FOREIGN KEY(owner,turn_id) REFERENCES turns(owner,id) ON DELETE CASCADE
        ) STRICT;
        CREATE INDEX IF NOT EXISTS turns_by_thread ON turns(owner,thread,created);
      `)
      db.prepare('INSERT OR IGNORE INTO primary_threads VALUES(?,?)').run(owner,randomUUID())
      return db.prepare('SELECT id FROM primary_threads WHERE owner=?').get(owner)!.id as string
    })
  }

  list() {
    return this.db.prepare(`SELECT t.thread id,substr(t.prompt,1,80) title,x.count,x.updated
      FROM turns t JOIN (
        SELECT min(rowid) first, max(rowid) updated, count(*) count
        FROM turns WHERE owner=? GROUP BY thread
      ) x ON t.rowid=x.first ORDER BY x.updated DESC`).all(this.owner)
  }

  private project(row: Turn) {
    const {context,quoteId,quoteRole,quoteText,sourceThread,...turn}=row
    return {...turn,sharedMemory:Boolean(context && context!=='local-action'),reply:this.partial(row.id)??turn.reply,
      quote:quoteId?{id:quoteId,role:quoteRole,thread:sourceThread,excerpt:quoteText?.slice(0,180)??null}:undefined}
  }

  recent() {
    // Other threads cannot push the main timeline out of the home snapshot.
    const rows=this.db.prepare(projection+` AND t.rowid IN (
      SELECT rowid FROM (SELECT rowid FROM turns WHERE owner=? ORDER BY rowid DESC LIMIT 60)
      UNION SELECT rowid FROM (SELECT rowid FROM turns WHERE owner=? AND thread=? ORDER BY rowid DESC LIMIT 40)
      UNION SELECT rowid FROM turns WHERE owner=? AND status='running'
    ) ORDER BY t.rowid`).all(this.owner,this.owner,this.owner,this.main,this.owner) as unknown as Turn[]
    return rows.map(row=>this.project(row))
  }

  page(thread:string,before?:string) {
    if (thread!==this.main && !this.db.prepare('SELECT 1 FROM turns WHERE owner=? AND thread=?').get(this.owner,thread)) {
      throw new TaskStoreError(404,'thread_not_found')
    }
    let boundary=Number.MAX_SAFE_INTEGER
    if (before) {
      const cursor=this.db.prepare('SELECT rowid AS seq FROM turns WHERE owner=? AND thread=? AND id=?')
        .get(this.owner,thread,before)
      if (!cursor) throw new TaskStoreError(404,'turn_not_found')
      boundary=Number(cursor.seq)
    }
    const rows=this.db.prepare(projection+' AND t.thread=? AND t.rowid<? ORDER BY t.rowid DESC LIMIT 41')
      .all(this.owner,thread,boundary) as unknown as Turn[]
    return {older:rows.length>40,turns:rows.slice(0,40).reverse().map(row=>this.project(row))}
  }

  locate(id:string) {
    const row=this.db.prepare(projection+' AND t.id=?').get(this.owner,id) as unknown as Turn|undefined
    if (!row) throw new TaskStoreError(404,'turn_not_found')
    return this.project(row)
  }

  resolve(ref:Reference) {
    const source=this.locate(ref.id)
    if (ref.role!=='user' && ref.role!=='assistant' || ref.role==='assistant' && source.status!=='completed') {
      throw new TaskStoreError(409,'quote_unavailable')
    }
    const text=ref.role==='user'?source.prompt:source.reply
    if (text.length>8000) throw new TaskStoreError(413,'quote_too_long')
    return {role:ref.role,text}
  }

  link(turn:string,ref:Reference) {
    this.db.prepare('INSERT INTO turn_quotes VALUES(?,?,?,?)').run(this.owner,turn,ref.id,ref.role)
  }
}
