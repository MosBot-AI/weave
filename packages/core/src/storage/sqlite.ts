import { closeSync, openSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'

// The run row is also the durable queue item. A task projects its state by joining
// the current run. The private delivery is independent of the completed result.
const initialSchema = `
  CREATE TABLE drafts (
    owner TEXT NOT NULL, draft_id TEXT NOT NULL, revision INTEGER NOT NULL,
    input TEXT NOT NULL, PRIMARY KEY(owner, draft_id)
  ) STRICT;

  CREATE TABLE tasks (
    owner TEXT NOT NULL, task_id TEXT NOT NULL, draft_id TEXT NOT NULL,
    revision INTEGER NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
    PRIMARY KEY(owner, task_id), UNIQUE(owner, draft_id),
    FOREIGN KEY(owner, draft_id) REFERENCES drafts
  ) STRICT;

  CREATE TABLE runs (
    owner TEXT NOT NULL, run_id TEXT NOT NULL, task_id TEXT NOT NULL,
    state TEXT NOT NULL, attempt INTEGER NOT NULL DEFAULT 0, token INTEGER NOT NULL DEFAULT 0,
    lease_until INTEGER, error_code TEXT,
    PRIMARY KEY(owner, run_id), UNIQUE(owner, task_id),
    CHECK((state = 'running') = (lease_until IS NOT NULL)),
    FOREIGN KEY(owner, task_id) REFERENCES tasks
  ) STRICT;
  CREATE INDEX runnable ON runs(owner, state, lease_until);

  CREATE TABLE artifacts (
    owner TEXT NOT NULL, run_id TEXT NOT NULL, content TEXT NOT NULL,
    PRIMARY KEY(owner, run_id), FOREIGN KEY(owner, run_id) REFERENCES runs
  ) STRICT;

  CREATE TABLE delivery_outbox (
    owner TEXT NOT NULL, delivery_id TEXT NOT NULL, run_id TEXT NOT NULL,
    destination TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'pending',
    PRIMARY KEY(owner, delivery_id), UNIQUE(owner, run_id, destination),
    FOREIGN KEY(owner, run_id) REFERENCES artifacts
  ) STRICT;

  CREATE TABLE task_events (
    owner TEXT NOT NULL, cursor INTEGER NOT NULL, task_id TEXT NOT NULL,
    revision INTEGER NOT NULL, state TEXT NOT NULL, actor TEXT NOT NULL,
    reason TEXT NOT NULL, changed_at TEXT NOT NULL,
    PRIMARY KEY(owner, cursor), UNIQUE(owner, task_id, revision),
    FOREIGN KEY(owner, task_id) REFERENCES tasks
  ) STRICT;

  CREATE TABLE commands (
    owner TEXT NOT NULL, operation TEXT NOT NULL, target TEXT NOT NULL,
    key_digest TEXT NOT NULL, payload_digest TEXT NOT NULL, result_id TEXT NOT NULL,
    PRIMARY KEY(owner, operation, target, key_digest)
  ) STRICT;

  PRAGMA user_version = 1;
`

export function transaction<T>(db: DatabaseSync, work: () => T, mode: 'write' | 'read' = 'write'): T {
  // Compound workspace commands join the outer synchronous write transaction.
  if (db.isTransaction) return work()
  db.exec(mode === 'write' ? 'BEGIN IMMEDIATE' : 'BEGIN')
  try {
    const result = work()
    db.exec('COMMIT')
    return result
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK')
    throw error
  }
}

// Older restores only fenced runs. Repair the missing task revision and cursor
// once, including on an ordinary restart of a previously restored workspace.
export function reconcileCancellations(db: DatabaseSync, now: number) {
  const stale = db.prepare(`SELECT t.owner,t.task_id,t.revision
    FROM runs r JOIN tasks t USING(owner,task_id)
    JOIN task_events e ON e.owner=t.owner AND e.task_id=t.task_id AND e.revision=t.revision
    WHERE r.state='cancelled' AND e.state NOT IN ('completed','failed','cancelled')
    ORDER BY t.rowid`).all()
  if (!stale.length) return
  const at = new Date(now).toISOString()
  const update = db.prepare('UPDATE tasks SET revision=revision+1,updated_at=? WHERE owner=? AND task_id=?')
  const record = db.prepare(`INSERT INTO task_events(owner,cursor,task_id,revision,state,actor,reason,changed_at)
    SELECT ?,coalesce(max(cursor),0)+1,?,?,'cancelled','system','restore_quarantine',?
    FROM task_events WHERE owner=?`)
  for (const { owner, task_id, revision } of stale) {
    update.run(at, owner, task_id)
    record.run(owner, task_id, Number(revision)+1, at, owner)
  }
}

export function openStore(path: string): DatabaseSync {
  // SQLite creates sidecars using the database file's permissions.
  if (path !== ':memory:') closeSync(openSync(path, 'a', 0o600))
  const db = new DatabaseSync(path, { timeout: 2_000, enableForeignKeyConstraints: true })
  try {
    db.exec('PRAGMA synchronous = FULL')
    transaction(db, () => {
      const version = db.prepare('PRAGMA user_version').get()?.user_version
      if (version === 0) db.exec(initialSchema)
      else if (version !== 1) throw new Error('Unsupported Weave database version')
    })
    return db
  } catch (error) {
    db.close()
    throw error
  }
}
