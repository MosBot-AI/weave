// Offline disaster-recovery utility. Never open a recovered database in the live profile.
import { backup, DatabaseSync } from 'node:sqlite'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync, copyFileSync, constants } from 'node:fs'
import { join, resolve } from 'node:path'
import { Workspace } from '../packages/core/dist/index.js'

function digest(path) {
  return createHash('sha256').update(readFileSync(path)).digest('hex')
}

async function snapshot(source, target) {
  const db = new DatabaseSync(source, { readOnly: true })
  try {
    if (!db.prepare('SELECT 1 FROM workspace_meta').get()) throw new Error('Workspace is not initialized')
    await backup(db, target)
    return db.prepare('PRAGMA user_version').get().user_version
  } finally { db.close() }
}

async function run() {
  const [command, ...args] = process.argv.slice(2)
  process.umask(0o077)
  if (command === 'create' && args.length === 2) {
    const [live, folder] = args.map(p => resolve(p))
    const db = join(folder,'tasks.sqlite')
    mkdirSync(folder, { mode: 0o700 })
    const schemaVersion = await snapshot(live,db)
    const sha256 = digest(db)
    const manifest = {
      format: 1, schemaVersion, sha256,
      pluginVersion: JSON.parse(readFileSync(new URL('../packages/weave/package.json', import.meta.url),'utf8')).version,
      journal: 'tasks.sqlite.safety', createdAt: new Date().toISOString(),
    }
    writeFileSync(join(folder,'sha256'),sha256 + '\n',{ flag:'wx' })
    writeFileSync(join(folder,'manifest.json'),JSON.stringify(manifest,null,2) + '\n',{flag:'wx'})
    console.log('Snapshot complete. Protect it as private data. Keep the latest safety journal separately.')
    return
  }
  if (command === 'verify' && args.length === 3) {
    const [folder, journal, staging] = args.map(p => resolve(p))
    const source = join(folder,'tasks.sqlite')
    const sha256 = digest(source)
    if (sha256 !== readFileSync(join(folder,'sha256'),'utf8').trim()) throw new Error('Snapshot hash mismatch')
    const metadata = join(folder,'manifest.json')
    const manifest = existsSync(metadata) ? JSON.parse(readFileSync(metadata,'utf8')) : undefined
    if (manifest !== undefined && (manifest?.format !== 1 || manifest.sha256 !== sha256 ||
        manifest.journal !== 'tasks.sqlite.safety' || typeof manifest.pluginVersion !== 'string')) {
      throw new Error('Snapshot manifest mismatch')
    }
    if (!statSync(journal).isFile()) throw new Error('Current safety journal required')
    mkdirSync(staging,{mode:0o700})
    const dbPath = join(staging,'tasks.sqlite')
    copyFileSync(source, dbPath, constants.COPYFILE_EXCL)
    copyFileSync(journal, dbPath+'.safety', constants.COPYFILE_EXCL)
    if (digest(dbPath) !== sha256) throw new Error('Snapshot hash mismatch')
    const test = new DatabaseSync(dbPath, { readOnly:true })
    try {
      if (test.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok' ||
        test.prepare('PRAGMA foreign_key_check').all().length) throw new Error('Corrupt snapshot')
      if (manifest && manifest.schemaVersion !== test.prepare('PRAGMA user_version').get().user_version) {
        throw new Error('Snapshot schema mismatch')
      }
    } finally { test.close() }
    const db = new Workspace({path:dbPath, isolatedRestore:true, owner:'local-owner', model:()=>undefined, limits:{dailyTokens:0}})
    try {
      const { memory,routines } = db.getPersonal()
      if (routines.some(row=>row.enabled)) throw new Error('Routine was reactivated')
      console.log('Isolated restore verified. Active notes:',memory.length,'Paused routines:',routines.length)
    } finally { db.close() }
    return
  }
  throw new Error('Usage: node scripts/backup.mjs create DB NEW_BACKUP_DIR | verify BACKUP_DIR CURRENT_SAFETY_FILE NEW_STAGE_DIR')
}

await run()
