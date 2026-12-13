import { watch, type FSWatcher } from 'node:fs'
import { createHash, randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { DraftInput, SourceRecord, ProviderContext } from '../contracts/index.js'
import { DirectorySourceProvider } from '../sources/index.js'
import { TaskStoreError, type TaskStore } from '../tasks/index.js'
import { transaction } from '../storage/sqlite.js'

const day = 86400000
const week = day * 7
const offset = 8 * 3600000
export type HostTimer = (callback: () => void, ms: number) => () => void
export type Method = 'both' | 'price' | 'lead'
const instructions = {
  both: '比较两期的交期和报价，保留原文依据。',
  price: '只比较两期的报价，保留原文依据。',
  lead: '只比较两期的交期，保留原文依据。',
}

export interface Plan {
  title: string
  skill_id: string
  skill_version: number
  weekday: number
  time: string
  input: string // an explicitly selected comparison id or "directory"
  missed: 'skip' | 'latest'
}
interface Routine extends Plan {
  owner: string
  id: string
  revision: number
  enabled: number
  next_due: number
  slot: number
  last: string
}
type Skill = { id: string, version: number, name: string, method: Method }

// M1 accepts Asia/Shanghai wall times only. The Monday timestamp is stable
// across changes of weekday, time or revision within one logical week.
export function monday(time: number) {
  const local = new Date(time + offset)
  return Math.floor((time + offset) / day) * day - offset - ((local.getUTCDay() + 6) % 7) * day
}
export function nextSlot(now: number, rule: Pick<Plan, 'weekday' | 'time'>, minimum = 0) {
  if (!Number.isInteger(rule.weekday) || rule.weekday < 1 || rule.weekday > 7 ||
      !/^([01]\d|2[0-3]):[0-5]\d$/.test(rule.time)) throw new TaskStoreError(400, 'bad_time')
  const [h, m] = rule.time.split(':').map(Number)
  const delta = day * (rule.weekday - 1) + (h * 60 + m) * 60000
  const start = Math.max(monday(now), minimum)
  const slot = start + (start + delta <= now ? week : 0)
  return { slot, due: slot + delta }
}

export function initRoutines(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS skills (
      owner TEXT NOT NULL, id TEXT NOT NULL, version INTEGER NOT NULL, name TEXT NOT NULL, method TEXT NOT NULL,
      PRIMARY KEY(owner,id,version)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS routines (
      owner TEXT NOT NULL, id TEXT NOT NULL, revision INTEGER NOT NULL, title TEXT NOT NULL,
      skill_id TEXT NOT NULL, skill_version INTEGER NOT NULL, weekday INTEGER NOT NULL, time TEXT NOT NULL,
      input TEXT NOT NULL, missed TEXT NOT NULL, enabled INTEGER NOT NULL, next_due INTEGER NOT NULL,
      slot INTEGER NOT NULL, last TEXT NOT NULL, PRIMARY KEY(owner,id),
      FOREIGN KEY(owner,skill_id,skill_version) REFERENCES skills
    ) STRICT;
    CREATE TABLE IF NOT EXISTS event_rules (
      owner TEXT NOT NULL,routine_id TEXT NOT NULL,cursor TEXT NOT NULL,
      PRIMARY KEY(owner,routine_id),FOREIGN KEY(owner,routine_id) REFERENCES routines
    ) STRICT;
    CREATE TABLE IF NOT EXISTS source_events (
      owner TEXT NOT NULL,routine_id TEXT NOT NULL,digest TEXT NOT NULL, PRIMARY KEY(owner,routine_id,digest)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS occurrences (
      owner TEXT NOT NULL, routine_id TEXT NOT NULL, slot TEXT NOT NULL, occurrence_id TEXT NOT NULL,
      revision INTEGER NOT NULL, due INTEGER NOT NULL, status TEXT NOT NULL, task_id TEXT,
      seen INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(owner,routine_id,slot),
      UNIQUE(owner,task_id), UNIQUE(owner,occurrence_id)
    ) STRICT;
    CREATE TRIGGER IF NOT EXISTS publish_report AFTER INSERT ON delivery_outbox
      WHEN EXISTS(SELECT 1 FROM occurrences WHERE owner=NEW.owner AND task_id=(SELECT task_id FROM runs WHERE owner=NEW.owner AND run_id=NEW.run_id))
      BEGIN
        UPDATE occurrences SET status='delivered' WHERE owner=NEW.owner AND task_id=(SELECT task_id FROM runs WHERE owner=NEW.owner AND run_id=NEW.run_id) AND status='queued';
        UPDATE delivery_outbox SET state=CASE
          WHEN EXISTS(SELECT 1 FROM occurrences WHERE owner=NEW.owner AND task_id=(SELECT task_id FROM runs WHERE owner=NEW.owner AND run_id=NEW.run_id) AND status='delivered')
          THEN 'delivered' ELSE 'cancelled' END WHERE owner=NEW.owner AND delivery_id=NEW.delivery_id;
      END;
    CREATE TRIGGER IF NOT EXISTS close_report AFTER UPDATE OF state ON runs
      WHEN NEW.state IN ('failed','cancelled')
      BEGIN
        UPDATE occurrences SET status=NEW.state WHERE owner=NEW.owner AND task_id=NEW.task_id AND status='queued';
      END;
  `)
}

export class Weekly {
  private watcher?: FSWatcher
  private debounce?: NodeJS.Timeout
  private cancelTimer?: () => void
  private closed = false
  private ticking = false
  private readonly owner: string
  constructor(private db: DatabaseSync, private tasks: TaskStore, private options: {
    owner: string, now: () => number, timer?: HostTimer, directory?: string,
    context: (scope: string) => ProviderContext, onQueued?: () => void,
  }) {
    this.owner = options.owner
    initRoutines(db)
  }

  private routine(id: string) {
    const row = this.db.prepare('SELECT * FROM routines WHERE owner=? AND id=?').get(this.owner, id)
    if (!row) throw new TaskStoreError(404, 'routine_missing')
    return row as unknown as Routine
  }

  private skill(id: string, version?: number) {
    const row = this.db.prepare(`SELECT id,version,name,method FROM skills WHERE owner=? AND id=?
      AND (? IS NULL OR version=?) ORDER BY version DESC LIMIT 1`)
      .get(this.owner, id, version ?? null, version ?? null)
    if (!row) throw new TaskStoreError(404, 'skill_missing')
    return row as Skill
  }

  saveSkill(name: string, method: Method, prior?: { id: string, version: number }) {
    const id = prior?.id ?? randomUUID()
    if (prior && this.skill(id).version !== prior.version) throw new TaskStoreError(409, 'revision_conflict')
    if (!Object.hasOwn(instructions, method) || !name.trim()) throw new TaskStoreError(400, 'invalid_skill')
    this.db.prepare('INSERT INTO skills VALUES (?,?,?,?,?)')
      .run(this.owner, id, (prior?.version ?? 0) + 1, name.trim(), method)
    return id
  }

  private fromTask(input: string) {
    const task = this.tasks.get(this.owner, input)
    if (task.state !== 'completed' || !task.artifact?.changes.length) throw new TaskStoreError(409, 'invalid_source')
    const { previous, current } = this.tasks.getDraft(this.owner, task.draft_id)
    if (!previous || !current) throw new TaskStoreError(409, 'invalid_source')
    return { previous, current }
  }

  async material(input: string): Promise<Omit<DraftInput, 'text'>> {
    if (input !== 'directory') return this.fromTask(input)
    if (!this.options.directory) throw new TaskStoreError(409, 'source_unavailable')
    try {
      const ctx = this.options.context('weekly')
      const files = ['previous.txt', 'current.txt']
      const source = new DirectorySourceProvider({ directory: this.options.directory, owner: this.owner, scope: ctx.scope, files }, this.options.now)
      const records: SourceRecord[] = []
      for await (const ref of source.list(ctx)) records.push(await source.read(ctx, ref))
      const [previous, current] = records.map(({ locator, quote }) => ({ locator, quote }))
      return { previous, current }
    } catch { throw new TaskStoreError(409, 'source_unavailable') }
  }

  save(plan: Plan, prior?: { id: string, revision: number }) {
    if (!this.options.timer) throw new TaskStoreError(503, 'timer_unavailable')
    this.skill(plan.skill_id, plan.skill_version)
    if (plan.input !== 'directory') this.fromTask(plan.input)
    const existing = prior && this.routine(prior.id)
    if (existing && this.eventMode(existing.id) && plan.input!=='directory') throw new TaskStoreError(409,'change_trigger_first')
    if (prior && prior.revision !== existing?.revision) throw new TaskStoreError(409, 'revision_conflict')
    const id = prior?.id ?? randomUUID()
    const next = nextSlot(this.options.now(), plan, existing?.slot)
    const enabled = existing?.enabled ?? 1
    this.db.prepare(`INSERT INTO routines VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(owner,id) DO UPDATE SET revision=excluded.revision,title=excluded.title,
      skill_id=excluded.skill_id,skill_version=excluded.skill_version,weekday=excluded.weekday,
      time=excluded.time,input=excluded.input,missed=excluded.missed,next_due=excluded.next_due,slot=excluded.slot`)
      .run(this.owner, id, (prior?.revision ?? 0) + 1, plan.title, plan.skill_id, plan.skill_version,
        plan.weekday, plan.time, plan.input, plan.missed, enabled, next.due, next.slot, 'scheduled')
    return id
  }

  private record(r: Routine, slot: string, due: number, status: string, task: string | null = null) {
    this.db.prepare('INSERT INTO occurrences VALUES(?,?,?,?,?,?,?,?,0)')
      .run(this.owner, r.id, slot, r.id + ':' + slot, r.revision, due, status, task)
  }

  control(id: string, revision: number, op: 'pause' | 'resume' | 'skip' | 'suppress') {
    const r = this.routine(id)
    if (r.revision !== revision) throw new TaskStoreError(409, 'revision_conflict')
    if (this.eventMode(id) && op!=='pause') throw new TaskStoreError(409,'confirm_trigger')
    if (op === 'resume' && !this.options.timer) throw new TaskStoreError(503, 'timer_unavailable')
    if (Boolean(r.enabled) === (op === 'resume')) throw new TaskStoreError(409, 'invalid_transition')
    const now = this.options.now()
    let next = { slot: r.slot, due: r.next_due }
    if (op === 'skip') {
      this.record(r, String(r.slot), r.next_due, 'skipped')
      next = nextSlot(now, r, r.slot + week)
    } else if (op === 'resume') next = nextSlot(now, r, r.slot)
    else if (op === 'suppress') {
      const muted = this.db.prepare('SELECT 1 FROM occurrences WHERE owner=? AND routine_id=? AND slot=?')
        .get(this.owner, r.id, 'mute-' + r.slot)
      if (muted) throw new TaskStoreError(409, 'already_muted')
      this.record(r, 'mute-' + r.slot, r.next_due, 'muted')
    } else {
      this.db.prepare("UPDATE occurrences SET status='held' WHERE owner=? AND routine_id=? AND status='queued'")
        .run(this.owner, id)
    }
    this.db.prepare('UPDATE routines SET enabled=?,revision=revision+1,next_due=?,slot=?,last=? WHERE owner=? AND id=?')
      .run(Number(op !== 'pause'), next.due, next.slot, op, this.owner, id)
    return id
  }

  private enqueue(r: Routine, slot: string, due: number, material: Omit<DraftInput, 'text'>) {
    const method = this.skill(r.skill_id, r.skill_version).method
    const product=this.db.prepare('SELECT product FROM goals WHERE owner=? AND id=?').get(this.owner,r.id)?.product
    const text = product ? String(product)+' '+instructions[method] : instructions[method]
    const key = 'weekly:' + r.id + ':' + slot
    const draft = this.tasks.createDraft(this.owner, { text, ...material }, key)
    const result = this.tasks.commit(this.owner, {
      draft_id: draft.draft_id, expected_revision: draft.revision, idempotency_key: key,
    })
    const mute = this.db.prepare('SELECT 1 FROM occurrences WHERE owner=? AND routine_id=? AND slot=?')
      .get(this.owner, r.id, 'mute-' + slot)
    this.record(r, slot, due, mute ? 'held' : 'queued', result.task_id)
    return result.task_id
  }

  run(id: string, revision: number, input: Omit<DraftInput, 'text'>) {
    const r = this.routine(id)
    if (revision !== r.revision) throw new TaskStoreError(409, 'revision_conflict')
    return this.enqueue(r, 'manual-' + randomUUID(), this.options.now(), input)
  }

  read(id: string) {
    const found = this.db.prepare("UPDATE occurrences SET seen=1 WHERE owner=? AND occurrence_id=? AND status='delivered'")
      .run(this.owner, id)
    if (!found.changes) throw new TaskStoreError(404, 'report_missing')
    this.db.prepare(`UPDATE delivery_outbox SET state='read' WHERE owner=? AND state='delivered'
      AND run_id=(SELECT run_id FROM occurrences JOIN runs USING(owner,task_id) WHERE owner=? AND occurrence_id=?)`).run(this.owner, this.owner, id)
    return id
  }

  state() {
    const skills = this.db.prepare('SELECT id,version,name,method FROM skills WHERE owner=? ORDER BY rowid DESC').all(this.owner)
    const routines = this.db.prepare(`SELECT *,EXISTS(SELECT 1 FROM event_rules e WHERE e.owner=r.owner AND e.routine_id=r.id) AS event_mode
      FROM routines r WHERE owner=? ORDER BY rowid DESC`).all(this.owner)
    const activity = this.db.prepare(`SELECT o.occurrence_id,o.routine_id,o.due,o.task_id,o.status,o.seen,r.title
      FROM occurrences o JOIN routines r ON r.owner=o.owner AND r.id=o.routine_id
      WHERE o.owner=? ORDER BY o.rowid DESC LIMIT 100`).all(this.owner)
    return { skills, routines, activity, timerAvailable: Boolean(this.options.timer) }
  }

  // One disposable DSH timer for the earliest due slot. No prompt is sent to a model.
  arm(retryMs?: number) {
    this.cancelTimer?.()
    this.cancelTimer = undefined
    if (this.closed || !this.options.timer || this.ticking) return
    this.observeDirectory()
    const due = this.db.prepare('SELECT min(next_due) AS due FROM routines r WHERE owner=? AND enabled=1 AND NOT EXISTS(SELECT 1 FROM event_rules e WHERE e.owner=r.owner AND e.routine_id=r.id)')
      .get(this.owner)?.due
    if (typeof due !== 'number') return
    // Disposing a host timer may race with a callback already queued for dispatch.
    // Only the current registration may clear its handle or wake the queue.
    let active = true
    const cancel = this.options.timer(() => {
      if (!active || this.closed) return
      active = false
      this.cancelTimer = undefined
      this.tick().catch(() => this.arm(30000))
    }, retryMs ?? Math.max(1, Math.min(2_147_000_000, due - this.options.now())))
    this.cancelTimer = () => {
      active = false
      cancel()
    }
  }

  async tick() {
    if (this.closed || this.ticking) return
    this.ticking = true
    try {
      const now = this.options.now()
      const due = this.db.prepare('SELECT * FROM routines r WHERE owner=? AND enabled=1 AND next_due<=? AND NOT EXISTS(SELECT 1 FROM event_rules e WHERE e.owner=r.owner AND e.routine_id=r.id)')
        .all(this.owner, now) as unknown as Routine[]
      for (const r of due) {
        const missed = now - r.next_due >= 60_000
        const count = Math.floor((now - r.next_due) / week)
        const scheduled = r.next_due + count * week
        const slot = r.slot + count * week
        const skip = missed && r.missed === 'skip' && now - scheduled >= 60000
        let input: Omit<DraftInput, 'text'> | undefined
        if (!skip) {
          try { input = await this.material(r.input) } catch { /* Record the gap without invented evidence. */ }
        }
        if (this.closed) return
        const queued = transaction(this.db, () => {
          const current = this.routine(r.id)
          if (!current.enabled || current.revision !== r.revision || current.slot !== r.slot) return false
          // Only the most recent slot is eligible for catch-up.
          for (let i = 0; i < count; i++) {
            this.record(r, 'gap-' + (r.slot + i * week), r.next_due + i * week, 'missed')
          }
          if (input) this.enqueue(r, String(slot), scheduled, input)
          else this.record(r, String(slot), scheduled, skip ? 'missed' : 'source_unavailable')
          this.db.prepare(`UPDATE routines SET slot=?,next_due=?,last=?,revision=revision+1,enabled=?
            WHERE owner=? AND id=?`).run(slot + week, scheduled + week, input ? 'queued' : skip ? 'missed' : 'source_unavailable',
              Number(Boolean(input) || skip), this.owner, r.id)
          this.db.exec('UPDATE workspace_meta SET revision=revision+1; UPDATE safety.identity SET revision=revision+1;')
          return Boolean(input)
        })
        if (queued) this.options.onQueued?.()
      }
    } finally {
      this.ticking = false
      if (!this.closed) this.arm()
    }
  }

  private eventMode(id:string) {
    return Boolean(this.db.prepare('SELECT 1 FROM event_rules WHERE owner=? AND routine_id=?').get(this.owner,id))
  }

  preview(id:string) {
    const r=this.routine(id)
    const skill=this.skill(r.skill_id,r.skill_version)
    return { title:r.title, method:instructions[skill.method], version:skill.version,
      destination:'private_inbox', enabled:Boolean(r.enabled), source:r.input,
      trigger:this.eventMode(id)?'event':'weekly', next_due:this.eventMode(id)?null:r.next_due }
  }

  private digest(input:Omit<DraftInput,'text'>) {
    if (!input.previous || !input.current) throw new TaskStoreError(409,'source_unavailable')
    return createHash('sha256').update(JSON.stringify([input.previous,input.current])).digest('hex')
  }

  setTrigger(id:string,revision:number,mode:'event'|'weekly',confirmed:boolean,
    baseline?:Omit<DraftInput,'text'>) {
    const r=this.routine(id)
    if (!confirmed || r.revision!==revision) throw new TaskStoreError(409,'confirm_trigger')
    if (!this.options.timer) throw new TaskStoreError(503,'timer_unavailable')
    if (mode==='event') {
      if (!this.options.directory || r.input!=='directory' || !baseline) throw new TaskStoreError(409,'source_unavailable')
      const cursor=this.digest(baseline)
      this.db.prepare('INSERT OR REPLACE INTO event_rules VALUES(?,?,?)').run(this.owner,id,cursor)
      this.db.prepare('INSERT OR IGNORE INTO source_events VALUES(?,?,?)').run(this.owner,id,cursor)
    } else {
      this.db.prepare('DELETE FROM event_rules WHERE owner=? AND routine_id=?').run(this.owner,id)
    }
    const next=nextSlot(this.options.now(),r,r.slot)
    this.db.prepare('UPDATE routines SET enabled=1,revision=revision+1,last=?,slot=?,next_due=? WHERE owner=? AND id=?')
      .run(mode,next.slot,next.due,this.owner,id)
    return id
  }

  // The watcher is only a wake hint. Re-read the grant and validate versions on every wake.
  private observeDirectory() {
    const active = this.db.prepare(`SELECT 1 FROM event_rules e JOIN routines r ON r.owner=e.owner AND r.id=e.routine_id
      WHERE e.owner=? AND r.enabled=1 LIMIT 1`).get(this.owner)
    if (!active) {
      this.watcher?.close()
      this.watcher=undefined
      clearTimeout(this.debounce)
      return
    }
    if (!this.options.directory || this.watcher) return
    const changed=()=>{
      clearTimeout(this.debounce)
      this.debounce=setTimeout(()=>this.checkEvents().catch(()=>this.sourceLost()),400).unref()
    }
    try {
      this.watcher=watch(this.options.directory,{persistent:false},(_,file)=>{
        if (!file || file==='previous.txt' || file==='current.txt') changed()
      })
      this.watcher.on('error',()=>this.sourceLost())
      changed()
    } catch { this.sourceLost() }
  }

  private sourceLost() {
    if (this.closed) return
    this.watcher?.close()
    this.watcher=undefined
    this.db.prepare(`UPDATE routines SET enabled=0,revision=revision+1,last='source_unavailable'
      WHERE owner=? AND enabled=1 AND id IN (SELECT routine_id FROM event_rules WHERE owner=?)`).run(this.owner,this.owner)
  }

  async checkEvents() {
    if (this.closed) return
    const rows=this.db.prepare(`SELECT r.* FROM routines r JOIN event_rules e ON e.owner=r.owner AND e.routine_id=r.id
      WHERE r.owner=? AND r.enabled=1`).all(this.owner) as unknown as Routine[]
    for (const r of rows) {
      if (this.closed) return
      let input: Omit<DraftInput,'text'>|undefined
      try { input=await this.material(r.input) } catch { /* record the gap on the current revision */ }
      if (this.closed) return
      const accepted=transaction(this.db,()=>{
        const current=this.routine(r.id)
        if (!current.enabled || current.revision!==r.revision || !this.eventMode(r.id)) return false
        const now=this.options.now()
        if (!input) {
          this.record(r,'lost-'+r.revision,now,'source_unavailable')
          this.db.prepare("UPDATE routines SET enabled=0,last='source_unavailable',revision=revision+1 WHERE owner=? AND id=?")
            .run(this.owner,r.id)
        } else {
          const digest=this.digest(input)
          const prior=this.db.prepare('SELECT cursor FROM event_rules WHERE owner=? AND routine_id=?').get(this.owner,r.id)
          if (prior?.cursor===digest) return false
          const added=this.db.prepare('INSERT OR IGNORE INTO source_events VALUES(?,?,?)').run(this.owner,r.id,digest)
          this.db.prepare('UPDATE event_rules SET cursor=? WHERE owner=? AND routine_id=?').run(digest,this.owner,r.id)
          if (!added.changes) return false
          this.enqueue(r,'event-'+digest,now,input)
          this.db.prepare("UPDATE routines SET last='queued' WHERE owner=? AND id=?").run(this.owner,r.id)
        }
        this.db.exec('UPDATE workspace_meta SET revision=revision+1; UPDATE safety.identity SET revision=revision+1;')
        return !!input
      })
      if (accepted) this.options.onQueued?.()
    }
  }

  close() {
    this.closed = true
    this.watcher?.close()
    clearTimeout(this.debounce)
    this.cancelTimer?.()
    this.cancelTimer = undefined
  }
}
