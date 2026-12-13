import { createHash, randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { MemoryEntry, MemoryProvider, ProviderContext } from '../contracts/index.js'
import { transaction } from '../storage/sqlite.js'
import { TaskStoreError } from '../tasks/index.js'

type Row = Omit<MemoryEntry, 'confirmed' | 'expires_at'> & { confirmed: number, expires_at: string | null }
const columns = 'id,revision,text,source,kind,confirmed,expires_at'
function item(row: Row): MemoryEntry {
  const { expires_at, confirmed, ...rest } = row
  return { ...rest, confirmed: Boolean(confirmed), ...(expires_at ? { expires_at } : {}) }
}

export function initMemory(db: DatabaseSync) {
  db.exec(`
    PRAGMA secure_delete=ON;
    CREATE TABLE IF NOT EXISTS notes (
      owner TEXT NOT NULL, scope TEXT NOT NULL, id TEXT NOT NULL, revision INTEGER NOT NULL,
      text TEXT NOT NULL, source TEXT NOT NULL, kind TEXT NOT NULL, confirmed INTEGER NOT NULL,
      expires_at TEXT, PRIMARY KEY(owner,scope,id)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS note_index (
      owner TEXT NOT NULL, scope TEXT NOT NULL, id TEXT NOT NULL, searchable TEXT NOT NULL,
      PRIMARY KEY(owner,scope,id),
      FOREIGN KEY(owner,scope,id) REFERENCES notes ON DELETE CASCADE
    ) STRICT;
    CREATE VIRTUAL TABLE IF NOT EXISTS note_search USING fts5(owner UNINDEXED, scope UNINDEXED, id UNINDEXED, text, tokenize='trigram');
    CREATE TRIGGER IF NOT EXISTS erase_note_search AFTER DELETE ON notes BEGIN
      DELETE FROM note_search WHERE owner=OLD.owner AND scope=OLD.scope AND id=OLD.id;
    END;
    CREATE TABLE IF NOT EXISTS safety.versions (
      owner TEXT NOT NULL, scope TEXT NOT NULL, id TEXT NOT NULL, revision INTEGER NOT NULL,
      digest TEXT NOT NULL, PRIMARY KEY(owner,scope,id)
    ) STRICT;
  `)
}

function hash(entry: MemoryEntry) {
  return createHash('sha256').update(JSON.stringify([
    entry.text, entry.source, entry.kind, entry.confirmed, entry.expires_at ?? null,
  ])).digest('hex')
}

export class LocalMemory implements MemoryProvider {
  readonly id = 'sqlite'
  readonly version = 1
  readonly capabilities = ['full_text'] as const

  constructor(private readonly db: DatabaseSync, private readonly now: () => number) {}

  private authorize(ctx: ProviderContext) {
    ctx.signal.throwIfAborted()
    if (!ctx.owner.trim() || !ctx.scope.trim() || !Number.isFinite(ctx.deadline) || ctx.deadline <= this.now()) {
      throw new TaskStoreError(403, 'memory_unavailable')
    }
  }

  private index(owner: string, scope: string, entry: MemoryEntry) {
    this.db.prepare('DELETE FROM note_search WHERE owner=? AND scope=? AND id=?').run(owner,scope,entry.id)
    this.db.prepare('INSERT INTO note_search VALUES(?,?,?,?)').run(owner,scope,entry.id,entry.text.normalize('NFKC'))
    this.db.prepare('INSERT OR REPLACE INTO note_index VALUES(?,?,?,?)')
      .run(owner, scope, entry.id, entry.text.normalize('NFKC').toLowerCase())
  }

  // A restored note must also match the latest independent revision journal.
  // Missing proof fails closed, including old backups made before deletion.
  reconcile() {
    transaction(this.db, () => {
      this.db.exec('DELETE FROM note_index; DELETE FROM note_search')
      const rows = this.db.prepare('SELECT * FROM notes').all() as (Row & { owner: string, scope: string })[]
      for (const row of rows) {
        const { owner, scope, ...value } = row
        const ledger = this.db.prepare('SELECT revision,digest FROM safety.versions WHERE owner=? AND scope=? AND id=?')
          .get(owner, scope, value.id)
        if (!ledger || ledger.revision !== value.revision || ledger.digest !== hash(item(value))) {
          this.db.prepare('DELETE FROM notes WHERE owner=? AND scope=? AND id=?').run(owner, scope, value.id)
        } else this.index(owner, scope, item(value))
      }
    })
  }

  list(ctx: ProviderContext, query = '') {
    this.authorize(ctx)
    const normalized=query.normalize('NFKC').trim()
    if ([...normalized].length>=3) {
      const rows=this.db.prepare(`SELECT ${columns} FROM notes WHERE owner=? AND scope=? AND (expires_at IS NULL OR expires_at>?)
        AND id IN (SELECT id FROM note_search WHERE owner=? AND scope=? AND note_search MATCH ?)
        ORDER BY rowid DESC`).all(ctx.owner,ctx.scope,new Date(this.now()).toISOString(),ctx.owner,ctx.scope,
          '"'+normalized.replaceAll('"','""')+'"')
      return (rows as Row[]).map(item)
    }
    const rows = this.db.prepare(`SELECT ${columns} FROM notes JOIN note_index USING(owner,scope,id)
      WHERE owner=? AND scope=? AND (expires_at IS NULL OR expires_at>?)
      AND instr(searchable,?)>0 ORDER BY notes.rowid DESC`)
      .all(ctx.owner, ctx.scope, new Date(this.now()).toISOString(), query.normalize('NFKC').toLowerCase())
    return (rows as Row[]).map(item)
  }

  async query(ctx: ProviderContext, query: string) { return this.list(ctx, query) }
  async read(ctx: ProviderContext, id: string) { return this.list(ctx).find(row => row.id === id) ?? null }

  put(ctx: ProviderContext, entry: MemoryEntry) {
    this.authorize(ctx)
    if (typeof entry.text !== 'string' || !entry.text.trim() || entry.text.length > 2000 ||
        !['preference', 'fact', 'hypothesis'].includes(entry.kind) || !entry.source ||
        typeof entry.confirmed !== 'boolean' || !Number.isSafeInteger(entry.revision) || entry.revision < 0 ||
        (entry.expires_at !== undefined && !(Date.parse(entry.expires_at) > this.now()))) {
      throw new TaskStoreError(400, 'invalid_memory')
    }
    return transaction(this.db, () => {
      const keys = [ctx.owner, ctx.scope, entry.id] as const
      const prior = this.db.prepare('SELECT revision FROM safety.versions WHERE owner=? AND scope=? AND id=?').get(...keys)
      if ((prior?.revision ?? 0) !== entry.revision || (prior && !this.db.prepare('SELECT 1 FROM notes WHERE owner=? AND scope=? AND id=?').get(...keys))) throw new TaskStoreError(409, 'revision_conflict')
      const value: MemoryEntry = { ...entry, text: entry.text.trim(), revision: entry.revision + 1 }
      if (value.expires_at) value.expires_at = new Date(value.expires_at).toISOString()
      this.db.prepare('INSERT OR REPLACE INTO notes VALUES(?,?,?,?,?,?,?,?,?)')
        .run(...keys, value.revision, value.text, value.source, value.kind, Number(value.confirmed), value.expires_at ?? null)
      this.db.prepare('INSERT OR REPLACE INTO safety.versions VALUES(?,?,?,?,?)').run(...keys, value.revision, hash(value))
      this.index(ctx.owner, ctx.scope, value)
      return value
    })
  }

  async create(ctx: ProviderContext, entry: Omit<MemoryEntry, 'id' | 'revision'>) {
    return this.put(ctx, { ...entry, id: randomUUID(), revision: 0 })
  }

  async correct(ctx: ProviderContext, entry: MemoryEntry) {
    if (!entry.revision || !await this.read(ctx, entry.id)) throw new TaskStoreError(404, 'memory_not_found')
    return this.put(ctx, entry)
  }

  remove(ctx: ProviderContext, id: string, revision: number) {
    this.authorize(ctx)
    transaction(this.db, () => {
      const keys = [ctx.owner, ctx.scope, id] as const
      const deleted = this.db.prepare('DELETE FROM notes WHERE owner=? AND scope=? AND id=? AND revision=?')
        .run(...keys, revision)
      if (!deleted.changes) throw new TaskStoreError(409, 'revision_conflict')
      this.db.prepare("UPDATE safety.versions SET revision=revision+1, digest='' WHERE owner=? AND scope=? AND id=?")
        .run(...keys)
    })
  }

  async forget(ctx: ProviderContext, id: string, revision: number) { this.remove(ctx, id, revision) }

  async *export(ctx: ProviderContext) {
    for (const { id } of this.list(ctx)) {
      const current = await this.read(ctx, id)
      if (current) yield current
    }
  }
}
