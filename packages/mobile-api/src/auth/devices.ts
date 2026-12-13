import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { closeSync, openSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { TaskStoreError } from '@weave/core'

export const grants = ['tasks', 'submit', 'speech', 'reports', 'manage', 'chat', 'memory'] as const
export type Grant = typeof grants[number]
export interface Device {
  id: string
  name: string
  grants: Grant[]
  expires: number
}
interface Row extends Omit<Device,'grants'> {
  grants: string
  refresh_until: number
  revoked: number
}
export interface Expiration {
  pairingTtlSeconds: number
  accessTtlSeconds: number
  refreshTtlDays: number
}
const sha = (s: string) => createHash('sha256').update(s).digest('hex')
const token = () => randomBytes(32).toString('base64url')
const denied = () => new TaskStoreError(401, 'invalid_session')

// Separate from exportable tasks and memory. Old workspace snapshots cannot
// restore login secrets. Only an administrator on the local DSH origin can invite.
export class DeviceRegistry {
  private db: DatabaseSync
  private active = new Map<string,{controller: AbortController, timer: NodeJS.Timeout}>()
  constructor(path: string, private ttl: Expiration, private now = Date.now) {
    if (path !== ':memory:') closeSync(openSync(path,'a',0o600))
    this.db = new DatabaseSync(path, { timeout: 2000 })
    this.db.exec(`
      PRAGMA secure_delete=ON;
      CREATE TABLE IF NOT EXISTS invitations (
        hash TEXT PRIMARY KEY, name TEXT NOT NULL, grants TEXT NOT NULL, expires INTEGER NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS devices (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, grants TEXT NOT NULL, expires INTEGER NOT NULL,
        refresh_until INTEGER NOT NULL, revoked INTEGER NOT NULL, access_hash TEXT UNIQUE, refresh_hash TEXT UNIQUE
      ) STRICT;
    `)
    this.db.prepare('DELETE FROM invitations WHERE expires<=?').run(now())
  }
  invite(name: unknown, scopes: unknown) {
    if (typeof name !== 'string' || !name.trim() || name.length>60 || !Array.isArray(scopes) ||
        !scopes.length || scopes.some(s=>!grants.includes(s)) ||
        (scopes.includes('submit') && !scopes.includes('tasks')) ||
        (scopes.includes('manage') && !scopes.includes('reports')) ||
        (scopes.includes('reports') && !scopes.includes('tasks'))) {
      throw new TaskStoreError(400,'invalid_grants')
    }
    const code = randomBytes(12).toString('base64url')
    const expires = this.now() + this.ttl.pairingTtlSeconds * 1000
    this.db.prepare('DELETE FROM invitations WHERE expires<=?').run(this.now())
    this.db.prepare('INSERT INTO invitations VALUES(?,?,?,?)')
      .run(sha(code),name.trim(),JSON.stringify([...new Set(scopes)]),expires)
    return {code,expires}
  }
  private invalidate(id: string) {
    const current = this.active.get(id)
    if (current) {
      clearTimeout(current.timer)
      current.controller.abort()
      this.active.delete(id)
    }
  }
  exchange(kind: 'pair'|'refresh', secret: unknown) {
    if (typeof secret !== 'string' || !secret || secret.length>100) throw denied()
    const now = this.now()
    const access = token()
    const refresh = token()
    this.db.exec('BEGIN IMMEDIATE')
    let device
    try {
      const row = (kind === 'pair'
        ? this.db.prepare('DELETE FROM invitations WHERE hash=? AND expires>? RETURNING name,grants').get(sha(secret),now)
        : this.db.prepare('SELECT * FROM devices WHERE refresh_hash=? AND revoked=0 AND refresh_until>?').get(sha(secret),now)
      ) as Row | undefined
      if (!row) throw denied()
      const id = row.id ?? randomUUID()
      const until = row.refresh_until ?? now + this.ttl.refreshTtlDays * 86400000
      const expires = Math.min(now + this.ttl.accessTtlSeconds * 1000, until)
      this.db.prepare('INSERT OR REPLACE INTO devices VALUES(?,?,?,?,?,0,?,?)')
        .run(id,row.name,row.grants,expires,until,sha(access),sha(refresh))
      device = {id,name:row.name,grants:JSON.parse(row.grants) as Grant[],expires}
      this.db.exec('COMMIT')
      this.invalidate(id)
      return {device, access, refresh, until}
    } catch (error) {
      if (this.db.isTransaction) this.db.exec('ROLLBACK')
      throw error
    }
  }
  authenticate(access: string) {
    if (!access || access.length>100) throw denied()
    const now = this.now()
    const row = this.db.prepare('SELECT * FROM devices WHERE access_hash=? AND revoked=0 AND expires>?')
      .get(sha(access),now) as Row | undefined
    if (!row) throw denied()
    let session = this.active.get(row.id)
    if (!session) {
      const timer = setTimeout(()=>this.invalidate(row.id), Math.min(row.expires-now,2147483647)).unref()
      session = {controller:new AbortController(),timer}
      this.active.set(row.id,session)
    }
    return {
      device:{id:row.id,name:row.name,grants:JSON.parse(row.grants) as Grant[],expires:row.expires},
      signal:session.controller.signal,
    }
  }
  list() {
    const rows = this.db.prepare('SELECT id,name,grants,expires,refresh_until FROM devices WHERE revoked=0 AND refresh_until>?')
      .all(this.now()) as unknown as Row[]
    return rows.map(r=>({...r,grants:JSON.parse(r.grants) as Grant[]}))
  }
  revoke(id: string) {
    const result=this.db.prepare('UPDATE devices SET revoked=1, access_hash=NULL, refresh_hash=NULL WHERE id=?').run(id)
    if (!result.changes) throw new TaskStoreError(404, 'device_missing')
    this.invalidate(id)
  }
  revokeAll() {
    this.db.exec('BEGIN IMMEDIATE; DELETE FROM invitations; DELETE FROM devices; COMMIT;')
    for (const id of this.active.keys()) this.invalidate(id)
  }
  close() {
    for (const id of this.active.keys()) this.invalidate(id)
    if (this.db.isOpen) this.db.close()
  }
}

export function requireGrant(device: Device, method: string, path: string) {
  const has = (g: Grant) => device.grants.includes(g)
  if (method === 'GET') {
    if (path === '/home') return
    if (has('tasks') && /^\/(tasks|events|snapshot|drafts)(\/|$)/.test(path)) return
  }
  if (method === 'POST' || method === 'PATCH') {
    if (has('submit') && path==='/goals/once')return
    if (has('manage') && path.startsWith('/goals/'))return
    if (has('submit') && /^\/(tasks|drafts)(\/|$)/.test(path)) return
    if (has('manage') && /^\/(skills|routines)(\/|$)/.test(path)) return
    if (has('reports') && path === '/inbox/read') return
    if (has('speech') && path === '/asr/transcribe') return
    if (has('chat') && /^\/assistant(\/|$)/.test(path)) return
    if (has('memory') && /^\/(memory|persona|glossary)(\/|$)/.test(path)) return
  }
  throw new TaskStoreError(403,'scope_denied')
}

export function projectHome(data: Record<string, unknown>, device: Device) {
  const has = (g: Grant) => device.grants.includes(g)
  const model = has('chat') ? data.model : {available:false, used:0, limit:0, route:'未授权'}
  return {
    goals:has('reports') ? data.goals : [], hidden:has('reports') ? data.hidden : [],
    links:has('chat') && has('tasks') ? data.links : [],
    speechModels:has('speech') ? data.speechModels : [],
    device, model, mainThread:has('chat')?data.mainThread:undefined, threads:has('chat')?data.threads:[], turns: has('chat') ? data.turns : [], speech: has('speech') ? data.speech : 'unavailable',
    persona: has('memory') ? data.persona : undefined, memory: has('memory') ? data.memory : [],
    glossary: has('memory') ? data.glossary : undefined, skills: has('reports') ? data.skills : [],
    activity: has('reports') ? data.activity : [], routines: has('reports') ? data.routines : [],
    timerAvailable: has('manage') && data.timerAvailable,
  }
}
