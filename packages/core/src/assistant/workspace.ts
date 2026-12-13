import { randomUUID } from 'node:crypto'
import { closeSync, openSync, existsSync } from 'node:fs'
import { reconcileCancellations, transaction } from '../storage/sqlite.js'
import { TaskStore, TaskStoreError, type TaskClaim } from '../tasks/index.js'
import { importEdits } from '../memory/exchange.js'
import type { MemoryEntry } from '../contracts/index.js'
import { initMemory, LocalMemory } from '../memory/index.js'
import type { ProviderContext, TaskStop, ComparisonArtifact, NotificationProvider } from '../contracts/index.js'
import { Goals } from '../goals/index.js'
import { Weekly, type HostTimer } from '../routines/index.js'
import { Handoffs } from '../handoff/index.js'
import { Approvals } from '../approvals/index.js'
import type { ConversationOptions } from './threads.js'
import { Chat, type Limits, type ModelCall } from './chat.js'

export interface WorkspaceOptions {
  path: string
  owner: string
  now?: () => number
  limits: Limits
  model: () => ModelCall | undefined
  timer?: HostTimer
  directory?: string
  onQueued?: () => void
  isolatedRestore?: boolean
}

export class Workspace extends TaskStore {
  readonly restored: boolean
  readonly owner: string
  readonly memory: LocalMemory
  readonly approvals: Approvals
  readonly handoffs: Handoffs
  readonly chat: Chat
  readonly weekly: Weekly
  readonly goals: Goals
  private readonly alerts = new AbortController()
  constructor(options: WorkspaceOptions) {
    super(options.path, { now: options.now, maxRetries: options.limits.maxRetries })
    const { owner, path } = options
    this.owner = owner
    try {
      const ledger = path === ':memory:' ? path : path + '.safety'
      const existing = this.db.prepare("SELECT 1 FROM sqlite_master WHERE name='workspace_meta'").get()
      if (ledger !== ':memory:') {
        if (existing && !existsSync(ledger)) throw new Error('Missing safety journal. Keep this backup isolated.')
        closeSync(openSync(ledger, 'a', 0o600))
      }
      this.db.prepare('ATTACH DATABASE ? AS safety').run(ledger)
      this.db.exec(`
        CREATE TABLE IF NOT EXISTS workspace_meta(id TEXT PRIMARY KEY,revision INTEGER NOT NULL) STRICT;
        CREATE TABLE IF NOT EXISTS safety.identity(id TEXT PRIMARY KEY,revision INTEGER NOT NULL) STRICT;
      `)
      const identity = this.db.prepare('SELECT * FROM workspace_meta').get()
      const proof = this.db.prepare('SELECT * FROM safety.identity').get()
      if (identity && (identity.id !== proof?.id || Number(identity.revision) > Number(proof.revision))) {
        throw new Error('Safety journal mismatch. Keep this backup isolated.')
      }
      this.db.exec(`CREATE TABLE IF NOT EXISTS safety.push_receipts(
        owner TEXT NOT NULL,delivery_id TEXT NOT NULL,status TEXT NOT NULL,
        PRIMARY KEY(owner,delivery_id)
      ) STRICT`)
      this.memory = new LocalMemory(this.db, this.now)
      transaction(this.db, () => {
        if (!identity) {
          if (proof) throw new Error('Workspace missing. Retain the safety journal for recovery.')
          const id = randomUUID()
          this.db.prepare('INSERT INTO workspace_meta VALUES(?,0)').run(id)
          this.db.prepare('INSERT INTO safety.identity VALUES(?,0)').run(id)
        }
        initMemory(this.db)
        this.memory.reconcile()
      })
      this.approvals = new Approvals(this.db,owner,this.now)
      this.handoffs = new Handoffs(this.db,owner,this.now)
      this.chat = new Chat(this.db, owner, options.model, options.limits, this.now)
      this.weekly = new Weekly(this.db, this, {
        owner, timer: options.timer, directory: options.directory, now: this.now,
        context: scope => this.context(scope), onQueued: options.onQueued,
      })
      this.goals = new Goals(this.db,owner,this,this.weekly,this.chat,this.now)
      const stale = Boolean(identity && identity.revision !== proof?.revision)
      this.restored = stale || options.isolatedRestore === true
      transaction(this.db, () => {
        if (this.restored) this.quarantine(stale)
        reconcileCancellations(this.db, this.now())
      })
      this.weekly.arm()
    } catch (error) {
      super.close()
      throw error
    }
  }

  private checkpoint<T>(work: () => T) {
    return transaction(this.db, () => {
      const result = work()
      this.db.exec('UPDATE workspace_meta SET revision=revision+1; UPDATE safety.identity SET revision=revision+1;')
      return result
    })
  }

  override stop(owner: string, command: TaskStop) {
    return this.checkpoint(() => super.stop(owner, command))
  }

  override complete(owner: string, claim: TaskClaim, result: ComparisonArtifact) {
    return this.checkpoint(() => super.complete(owner, claim, result))
  }

  // The caller commits the hold and final progress events in one transaction.
  private quarantine(stale: boolean) {
    if (stale) this.db.exec('DELETE FROM turns')
    this.db.exec(`
      UPDATE delivery_outbox SET state='cancelled' WHERE state='pending';
      UPDATE runs SET state='cancelled',lease_until=NULL,token=token+1
        WHERE state NOT IN ('completed','failed','cancelled');
      UPDATE workspace_meta SET revision=(SELECT revision FROM safety.identity);
      UPDATE routines SET enabled=0,revision=revision+1;
    `)
    this.approvals.invalidate()
  }

  context(scope: string): ProviderContext {
    return {
      owner: this.owner, scope, trace_id: randomUUID(), destinations: [],
      signal: new AbortController().signal, deadline: this.now() + 5000,
    }
  }

  // Keep the safety watermark and user operation in a single rollback-journal commit.
  mutate(operation: string, key: string, payload: object, fn: () => string) {
    return this.command(this.owner, operation, 'personal', key, payload, () => this.checkpoint(fn))
  }

  importNotes(notes: MemoryEntry[]) {
    return importEdits(this.db,this.memory,this.context('personal'),notes)
  }

  getPersonal() {
    const memory = this.memory.list(this.context('personal'))
    const persona = this.memory.list(this.context('persona'))[0]
    const glossary = this.memory.list(this.context('glossary'))[0]
    return { ...this.goals.state(), ...this.weekly.state(), approvals:this.approvals.list(), handoffs:this.handoffs.list(), mainThread:this.chat.threads.main, threads:this.chat.threads.list(), memory, persona, glossary, turns: this.chat.history(), model: this.chat.usage() }
  }

  send(text: string, thread: string | undefined, useMemory: boolean, signal: AbortSignal, options?:ConversationOptions) {
    const notes = useMemory ? this.memory.list(this.context('personal'))
      .filter(n => n.confirmed && n.kind !== 'hypothesis').map(n => n.text) : []
    const persona = useMemory ? this.memory.list(this.context('persona'))[0]?.text : undefined
    const context = notes.length || persona ? JSON.stringify({ persona, notes }) : ''
    if (context.length > 6000) throw new TaskStoreError(413, 'memory_too_large')
    return this.chat.start(text, thread, context, signal,options)
  }

  async notify(task:string, provider:NotificationProvider) {
    const ticket=transaction(this.db,()=>{
      const row=this.db.prepare(`SELECT o.delivery_id FROM delivery_outbox o JOIN runs r USING(owner,run_id)
        WHERE r.owner=? AND r.task_id=? AND o.state='delivered'`).get(this.owner,task)
      if (!row) return
      const delivery=String(row.delivery_id)
      const added=this.db.prepare("INSERT OR IGNORE INTO safety.push_receipts VALUES(?,?,'unknown')").run(this.owner,delivery)
      return added.changes?delivery:undefined
    })
    if (!ticket) return
    const ctx={...this.context('push'),signal:this.alerts.signal,destinations:[provider.id]}
    const outcome=await provider.deliver(ctx,{task_id:task,delivery_id:ticket,destination:provider.id})
    if(!this.alerts.signal.aborted) this.db.prepare('UPDATE safety.push_receipts SET status=? WHERE owner=? AND delivery_id=?')
      .run(outcome,this.owner,ticket)
  }

  close() {
    this.alerts.abort()
    this.weekly.close()
    this.chat.close()
    super.close()
  }
}
