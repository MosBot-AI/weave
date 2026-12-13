import { createHash, randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import {
  canTransitionRun, parseDraftCommit, parseDraftInput, parseIdempotencyKey, parseTaskStop,
  type CommitReceipt, type ComparisonArtifact, type Draft, type DraftCommit, type DraftInput,
  type RunState, type TaskProgress, type TaskSnapshot, type TaskStop,
} from '../contracts/index.js'
import { openStore, transaction } from '../storage/sqlite.js'

export interface TaskClaim extends CommitReceipt {
  readonly attempt: number
  readonly token: number
  readonly lease_until: number
  readonly draft: Draft
}

export class TaskStoreError extends Error {
  constructor(readonly status: number, readonly code: string, readonly revision?: number) {
    super(code)
  }
}

type Row = {
  task_id: string, draft_id: string, run_id: string, revision: number, state: RunState,
  created_at: string, updated_at: string, input: string, content: string | null,
  error_code: string | null, token: number, lease_until: number | null, attempt: number
}

const projection = `
  SELECT t.task_id, t.draft_id, t.revision, t.created_at, t.updated_at, d.input,
         r.run_id, r.state, r.attempt, r.token, r.lease_until, r.error_code, a.content
    FROM tasks t JOIN runs r USING(owner,task_id) JOIN drafts d USING(owner,draft_id)
    LEFT JOIN artifacts a USING(owner,run_id)
   WHERE t.owner = ?`

function project(row: Row): TaskSnapshot {
  const { task_id, draft_id, run_id, revision, state, created_at, updated_at } = row
  const task: TaskSnapshot = {
    task_id, draft_id, run_id, revision, state, created_at, updated_at, text: JSON.parse(row.input).text,
  }
  if (row.content) task.artifact = JSON.parse(row.content)
  if (row.error_code) task.error_code = row.error_code
  return task
}

function digest(value: string) {
  return createHash('sha256').update(value).digest('hex')
}

function requireOwner(owner: string) {
  if (typeof owner !== 'string' || !owner.trim() || /[\0\ud800-\udfff]/u.test(owner)) {
    throw new TaskStoreError(403, 'invalid_owner')
  }
}

function checkRevision(actual: number, expected: number) {
  if (actual !== expected) throw new TaskStoreError(409, 'revision_conflict', actual)
}

// Commands receive the authenticated owner from the host, never the request body.
// No async callbacks or remote effects run inside these transactions.
export class TaskStore {
  protected readonly db: DatabaseSync
  protected readonly now: () => number
  private readonly leaseMs: number
  private readonly maxRetries: number

  constructor(path: string, options: { now?: () => number, leaseMs?: number, maxRetries?: number } = {}) {
    this.now = options.now ?? Date.now
    this.maxRetries = options.maxRetries ?? 2
    if (!Number.isSafeInteger(this.maxRetries) || this.maxRetries < 0) throw new RangeError('Invalid retry count')
    this.leaseMs = options.leaseMs ?? 30_000
    if (!Number.isSafeInteger(this.leaseMs) || this.leaseMs < 1) throw new RangeError('Invalid lease')
    this.db = openStore(path)
  }

  close() {
    if (this.db.isOpen) this.db.close()
  }

  protected command(owner: string, operation: string, target: string, key: string,
    payload: object, write: () => string): string {
    requireOwner(owner)
    const identity = [owner, operation, target, digest(parseIdempotencyKey(key))]
    // All payloads arrive from the contract parsers, which construct keys in fixed order.
    const hash = digest(JSON.stringify(payload))
    return transaction(this.db, () => {
      const prior = this.db.prepare(`SELECT payload_digest, result_id FROM commands
        WHERE owner=? AND operation=? AND target=? AND key_digest=?`).get(...identity)
      if (prior) {
        if (prior.payload_digest !== hash) throw new TaskStoreError(409, 'idempotency_conflict')
        return prior.result_id as string
      }
      const id = write()
      this.db.prepare('INSERT INTO commands VALUES(?,?,?,?,?,?)').run(...identity, hash, id)
      return id
    })
  }

  createDraft(owner: string, input: DraftInput, key: string): Draft {
    const draft = parseDraftInput(input)
    const id = this.command(owner, 'create_draft', '', key, draft, () => {
      const id = randomUUID()
      this.db.prepare('INSERT INTO drafts VALUES(?,?,1,?)').run(owner, id, JSON.stringify(draft))
      return id
    })
    return this.getDraft(owner, id)
  }

  getDraft(owner: string, id: string): Draft {
    requireOwner(owner)
    const row = this.db.prepare('SELECT input, revision FROM drafts WHERE owner=? AND draft_id=?').get(owner, id)
    if (!row) throw new TaskStoreError(404, 'draft_not_found')
    return { ...JSON.parse(row.input as string), draft_id: id, revision: row.revision }
  }

  updateDraft(owner: string, id: string, input: DraftInput, expectedRevision: number, key: string): Draft {
    const revision = parseDraftCommit({ draft_id: id, expected_revision: expectedRevision, idempotency_key: key })
    const draft = parseDraftInput(input)
    this.command(owner, 'update_draft', id, key, { revision, draft }, () => {
      const current = this.getDraft(owner, id)
      checkRevision(current.revision, expectedRevision)
      if (this.db.prepare('SELECT 1 FROM tasks WHERE owner=? AND draft_id=?').get(owner, id)) {
        throw new TaskStoreError(409, 'draft_committed', current.revision)
      }
      this.db.prepare('UPDATE drafts SET input=?, revision=revision+1 WHERE owner=? AND draft_id=?')
        .run(JSON.stringify(draft), owner, id)
      return id
    })
    // Even a replay must never replace a newer revision on another device.
    return this.getDraft(owner, id)
  }

  commit(owner: string, raw: DraftCommit): CommitReceipt {
    const command = parseDraftCommit(raw)
    const { draft_id, expected_revision, idempotency_key } = command
    const id = this.command(owner, 'commit', draft_id, idempotency_key, command, () => {
      checkRevision(this.getDraft(owner, draft_id).revision, expected_revision)
      const existing = this.db.prepare('SELECT task_id FROM tasks WHERE owner=? AND draft_id=?').get(owner, draft_id)
      if (existing) return existing.task_id as string
      const task = randomUUID()
      const at = new Date(this.now()).toISOString()
      this.db.prepare('INSERT INTO tasks VALUES(?,?,?,1,?,?)').run(owner, task, draft_id, at, at)
      this.db.prepare("INSERT INTO runs(owner,run_id,task_id,state) VALUES(?,?,?,'queued')")
        .run(owner, randomUUID(), task)
      this.record(owner, task, 1, 'queued', 'owner', 'draft_confirmed', at)
      return task
    })
    const { task_id, run_id } = this.row(owner, id)
    return { task_id, run_id }
  }

  private row(owner: string, id: string): Row {
    requireOwner(owner)
    const row = this.db.prepare(projection + ' AND t.task_id=?').get(owner, id)
    if (!row) throw new TaskStoreError(404, 'task_not_found')
    return row as Row
  }

  get(owner: string, taskId: string): TaskSnapshot {
    return project(this.row(owner, taskId))
  }

  list(owner: string): TaskSnapshot[] {
    requireOwner(owner)
    return (this.db.prepare(projection + ' ORDER BY t.rowid DESC').all(owner) as Row[]).map(project)
  }

  private record(owner: string, taskId: string, revision: number, state: RunState,
    actor: string, reason: string, at: string) {
    this.db.prepare('INSERT INTO task_events VALUES(?,?,?,?,?,?,?,?)')
      .run(owner, this.cursor(owner) + 1, taskId, revision, state, actor, reason, at)
  }

  cursor(owner: string): number {
    requireOwner(owner)
    return this.db.prepare('SELECT coalesce(max(cursor),0) AS n FROM task_events WHERE owner=?').get(owner)!.n as number
  }

  snapshot(owner: string): { cursor: number, tasks: TaskSnapshot[] } {
    return transaction(this.db, () => ({ cursor: this.cursor(owner), tasks: this.list(owner) }), 'read')
  }

  events(owner: string, cursor = 0): TaskProgress[] {
    if (!Number.isSafeInteger(cursor) || cursor < 0) throw new TaskStoreError(400, 'invalid_cursor')
    if (cursor > this.cursor(owner)) throw new TaskStoreError(410, 'cursor_expired')
    return this.db.prepare(`SELECT cursor, task_id, revision, state FROM task_events
      WHERE owner=? AND cursor>? ORDER BY cursor`).all(owner, cursor).map(row => ({
      cursor: row.cursor as number, task_id: row.task_id as string,
      revision: row.revision as number, state: row.state as RunState,
    }))
  }

  // Every caller holds the write lock. Expiration clears ownership before a new
  // claim. Events and task revisions are committed together with the run change.
  private transition(owner: string, row: Row, to: RunState, now: number, reason: string,
    facts?: Parameters<typeof canTransitionRun>[2]): Row {
    if (!canTransitionRun(row.state, to, facts)) throw new TaskStoreError(409, 'invalid_transition', row.revision)
    const at = new Date(now).toISOString()
    const claim = to === 'running'
    this.db.prepare(`UPDATE runs SET state=?, token=token+1, attempt=attempt+?, lease_until=?, error_code=?
      WHERE owner=? AND run_id=?`).run(to, claim ? 1 : 0, claim ? now + this.leaseMs : null,
        to === 'failed' ? reason : null, owner, row.run_id)
    this.db.prepare('UPDATE tasks SET revision=revision+1, updated_at=? WHERE owner=? AND task_id=?')
      .run(at, owner, row.task_id)
    this.record(owner, row.task_id, row.revision + 1, to, to === 'cancelled' ? 'owner' : 'worker', reason, at)
    return this.row(owner, row.task_id)
  }

  stop(owner: string, raw: TaskStop): TaskSnapshot {
    const command = parseTaskStop(raw)
    const { task_id, expected_revision, idempotency_key } = command
    const id = this.command(owner, 'stop', task_id, idempotency_key, command, () => {
      const row = this.row(owner, task_id)
      checkRevision(row.revision, expected_revision)
      this.transition(owner, row, 'cancelled', this.now(), 'user_cancelled')
      return task_id
    })
    return this.get(owner, id)
  }

  private recoverExpired(owner: string, now: number): number {
    requireOwner(owner)
    const expired = this.db.prepare(projection + " AND r.state='running' AND r.lease_until<=?").all(owner, now) as Row[]
    for (const row of expired) {
      // Only pure comparisons run in this queue. No dispatch occurs before
      // completion. A future effectful queue must reconcile receipts separately.
      if (row.attempt > this.maxRetries) {
        this.transition(owner, row, 'failed', now, 'retry_exhausted')
        continue
      }
      this.transition(owner, row, 'queued', now, 'lease_expired', {
        leaseExpired: true, fenced: true, restartable: true, effectsSettled: true,
      })
    }
    return expired.length
  }

  recover(owner: string): number {
    return transaction(this.db, () => this.recoverExpired(owner, this.now()))
  }

  claim(owner: string): TaskClaim | null {
    return transaction(this.db, () => {
      const now = this.now()
      this.recoverExpired(owner, now)
      const next = this.db.prepare(projection + " AND r.state='queued' ORDER BY t.rowid LIMIT 1").get(owner)
      if (!next) return null
      const row = this.transition(owner, next as Row, 'running', now, 'claimed')
      return {
        task_id: row.task_id, run_id: row.run_id, token: row.token, attempt: row.attempt,
        lease_until: row.lease_until!, draft: this.getDraft(owner, row.draft_id),
      }
    })
  }

  private held(owner: string, claim: TaskClaim, now: number): Row {
    const row = this.row(owner, claim.task_id)
    if (row.run_id !== claim.run_id || row.state !== 'running' || row.token !== claim.token
      || row.lease_until === null || row.lease_until <= now) throw new TaskStoreError(409, 'lease_lost')
    return row
  }

  renew(owner: string, claim: TaskClaim): TaskClaim {
    return transaction(this.db, () => {
      const now = this.now()
      const row = this.held(owner, claim, now)
      const lease_until = now + this.leaseMs
      this.db.prepare('UPDATE runs SET lease_until=? WHERE owner=? AND run_id=?')
        .run(lease_until, owner, row.run_id)
      return { ...claim, lease_until }
    })
  }

  complete(owner: string, claim: TaskClaim, artifact: ComparisonArtifact): TaskSnapshot {
    return transaction(this.db, () => {
      const now = this.now()
      const row = this.held(owner, claim, now)
      const content = checkedArtifact(JSON.parse(row.input), artifact)
      this.db.prepare('INSERT INTO artifacts VALUES(?,?,?)').run(owner, row.run_id, JSON.stringify(content))
      this.db.prepare(`INSERT INTO delivery_outbox(owner,delivery_id,run_id,destination)
        VALUES(?,?,?,'private_inbox')`).run(owner, randomUUID(), row.run_id)
      return project(this.transition(owner, row, 'completed', now, 'result_saved', {
        resultStored: true, stepsSettled: true,
      }))
    })
  }

  fail(owner: string, claim: TaskClaim, code: string): TaskSnapshot {
    if (typeof code !== 'string' || !/^[a-z][a-z0-9_]{0,63}$/.test(code)) throw new TaskStoreError(400, 'invalid_error_code')
    return transaction(this.db, () => {
      const now = this.now()
      const row = this.held(owner, claim, now)
      return project(this.transition(owner, row, 'failed', now, code))
    })
  }
}

// Only persist public comparison fields. Quotes must point back to the immutable
// input. Missing or duplicate evidence may explain a gap, never a comparison.
function checkedArtifact(draft: DraftInput, artifact: ComparisonArtifact): ComparisonArtifact {
  const invalid = () => { throw new TaskStoreError(400, 'invalid_artifact') }
  const text = (value: string) => typeof value === 'string' && value.trim() ? value : invalid()
  if (!artifact || !Array.isArray(artifact.changes) || !Array.isArray(artifact.citations)
    || !Array.isArray(artifact.gaps)) return invalid()
  const periods = new Set<string>()
  const citations = artifact.citations.map(citation => {
    const period = citation?.period
    if ((period !== 'previous' && period !== 'current') || periods.has(period)) return invalid()
    const source = draft[period]
    if (!source || source.locator !== citation.locator || source.quote !== citation.quote) return invalid()
    periods.add(period)
    return { period, ...source }
  })
  const comparable = periods.size === 2 && draft.previous?.locator !== draft.current?.locator
  if (!comparable && (artifact.changes.length || !artifact.gaps.length)) return invalid()
  return {
    summary: text(artifact.summary), gaps: artifact.gaps.map(text), citations,
    changes: artifact.changes.map(change => ({
      field: text(change?.field), previous: text(change.previous), current: text(change.current),
    })),
  }
}
