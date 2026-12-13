import { randomUUID, createHash } from 'node:crypto'
import type { MemoryEntry, MemoryProvider, ProviderContext } from '../contracts/index.js'
import { TaskStoreError } from '../tasks/index.js'
import { transaction } from '../storage/sqlite.js'
import type { DatabaseSync } from 'node:sqlite'
import type { LocalMemory } from './index.js'

export type MemoryFormat = 'jsonl'|'markdown'
const stale = () => new TaskStoreError(409,'revision_conflict')
const invalid = () => new TaskStoreError(400,'invalid_memory_file')
const conflict = () => new TaskStoreError(409,'memory_conflict')
const normalize = (s:string) => s.normalize('NFKC').toLowerCase()

function checked(raw:unknown):MemoryEntry {
  if (!raw || typeof raw!=='object' || Array.isArray(raw)) throw invalid()
  const row=raw as MemoryEntry
  if (typeof row.id!=='string' || !/^[a-z0-9-]{1,64}$/i.test(row.id) ||
      !Number.isSafeInteger(row.revision) || row.revision<1 ||
      typeof row.text!=='string' || !row.text.trim() || row.text.length>2000 || row.text.includes('\0') ||
      !['preference','hypothesis','fact'].includes(row.kind) || typeof row.confirmed!=='boolean' ||
      typeof row.source!=='string' || !row.source.trim() || row.source.length>150 ||
      (row.expires_at!==undefined && (typeof row.expires_at!=='string' || !Number.isFinite(Date.parse(row.expires_at))))) {
    throw invalid()
  }
  const {id,revision,text,source,kind,confirmed,expires_at}=row
  return {id,revision,text:text.trim(),source,kind,confirmed,...(expires_at?{expires_at:new Date(expires_at).toISOString()}:{})}
}

export function encodeNotes(notes:MemoryEntry[],format:MemoryFormat) {
  return notes.map(checked).map(entry=>{
    if (format==='jsonl') return JSON.stringify(entry)+'\n'
    const {text,...metadata}=entry
    return '## Weave '+JSON.stringify(metadata)+'\n\n'+text.split('\n').map(line=>'> '+line).join('\n')+'\n\n'
  }).join('')
}

export function decodeNotes(file:string,format:MemoryFormat) {
  if (typeof file!=='string' || file.length>2_000_000 || !['jsonl','markdown'].includes(format)) throw invalid()
  const ids=new Set<string>()
  const rows:MemoryEntry[]=[]
  function add(raw:unknown) {
    const entry=checked(raw)
    if (ids.has(entry.id) || rows.length>=1000) throw invalid()
    ids.add(entry.id)
    rows.push(entry)
  }
  try {
    const lines=file.replaceAll('\r\n','\n').split('\n')
    for (let i=0;i<lines.length;i++) {
      const line=lines[i]
      if (!line.trim()) continue
      if (format==='jsonl') { add(JSON.parse(line));continue }
      if (!line.startsWith('## Weave ') || lines[++i] !== '') throw invalid()
      const text=[]
      while (lines[i+1]?.startsWith('> ')) text.push(lines[++i].slice(2))
      add({...JSON.parse(line.slice(9)),text:text.join('\n')})
    }
    return rows
  } catch { throw invalid() }
}

// An exchange file can edit existing notes but never create a missing note,
// revive a tombstone, fabricate a confirmation, or silently delete an omitted row.
export function importEdits(db:DatabaseSync, memory:LocalMemory, ctx:ProviderContext, rows:MemoryEntry[]) {
  return transaction(db,()=>{
    const current=new Map(memory.list(ctx).map(n=>[n.id,n]))
    let changed=0
    for (const entry of rows) {
      const prior=current.get(entry.id)
      if (!prior || prior.revision!==entry.revision || prior.source!==entry.source ||
          prior.confirmed!==entry.confirmed || prior.kind!==entry.kind || prior.expires_at!==entry.expires_at) throw conflict()
      if (prior.text===entry.text) continue
      memory.put(ctx,entry)
      changed++
    }
    return changed
  })
}

// An external adapter supplies its own revision and atomic compare-and-swap.
// The connector has one fixed grant and never takes an endpoint from a note.
export interface DocumentStore {
  load(signal:AbortSignal): Promise<{revision:string,content:string}>
  save(expected:string,content:string,signal:AbortSignal): Promise<boolean>
}
export class DocumentMemory implements MemoryProvider {
  readonly id='jsonl'
  readonly version=1
  readonly capabilities=[] as const
  constructor(private target:DocumentStore,private grant:{owner:string,scope:string,destination:string}) {}
  private verify(ctx:ProviderContext) {
    ctx.signal.throwIfAborted()
    if (!Number.isFinite(ctx.deadline) || ctx.deadline<=Date.now() || ctx.owner!==this.grant.owner ||
        ctx.scope!==this.grant.scope || !ctx.destinations.includes(this.grant.destination)) {
      throw new TaskStoreError(403,'memory_unavailable')
    }
  }

  private async all(ctx:ProviderContext) {
    this.verify(ctx)
    const {revision,content}=await this.target.load(ctx.signal)
    this.verify(ctx)
    return {revision,rows:decodeNotes(content,'jsonl')}
  }
  async query(ctx:ProviderContext,q:string) {
    const {rows}=await this.all(ctx)
    return rows.filter(n=>(!n.expires_at || Date.parse(n.expires_at)>Date.now()) && normalize(n.text).includes(normalize(q)))
  }
  async read(ctx:ProviderContext,id:string) {
    return (await this.query(ctx,'')).find(n=>n.id===id)??null
  }
  private async update(ctx:ProviderContext,change:(rows:MemoryEntry[])=>MemoryEntry) {
    const {revision,rows}=await this.all(ctx)
    const result=change(rows)
    this.verify(ctx)
    if (!await this.target.save(revision,encodeNotes(rows,'jsonl'),ctx.signal)) throw conflict()
    this.verify(ctx)
    return result
  }
  create(ctx:ProviderContext,input:Omit<MemoryEntry,'id'|'revision'>) {
    return this.update(ctx,rows=>{
      const row=checked({...input,id:randomUUID(),revision:1})
      rows.push(row)
      return row
    })
  }
  correct(ctx:ProviderContext,input:MemoryEntry) {
    return this.update(ctx,rows=>{
      const i=rows.findIndex(n=>n.id===input.id)
      if (i<0 || rows[i].revision!==input.revision || (rows[i].expires_at && Date.parse(rows[i].expires_at!)<=Date.now())) throw stale()
      return rows[i]=checked({...input,revision:input.revision+1})
    })
  }
  async forget(ctx:ProviderContext,id:string,expectedRevision:number) {
    await this.update(ctx,rows=>{
      const i=rows.findIndex(n=>n.id===id)
      if (i<0 || rows[i].revision!==expectedRevision) throw stale()
      return rows.splice(i,1)[0]
    })
  }
  async *export(ctx:ProviderContext) {
    for (const record of await this.query(ctx,'')) {
      const current=await this.read(ctx,record.id)
      if (current) yield current
    }
  }

  async stage(ctx:ProviderContext,entries:MemoryEntry[]) {
    const {revision,rows}=await this.all(ctx)
    if (rows.length) throw conflict()
    const content=encodeNotes(entries,'jsonl')
    decodeNotes(content,'jsonl')
    this.verify(ctx)
    if (!await this.target.save(revision,content,ctx.signal)) throw conflict()
    const verify=await this.query(ctx,'')
    if (encodeNotes(verify,'jsonl')!==content) throw conflict()
    for (const row of verify.slice(0,3)) {
      if (!(await this.query(ctx,row.text)).some(n=>n.id===row.id)) throw conflict()
    }
  }
}

// Quiesce writes for the entire migration. A failed staging destination remains
// detached and must be reviewed before reuse. No old provider is erased.
export class MemoryRoute {
  private migrating=false
  private writes=0
  constructor(private current:MemoryProvider) {}
  get providerId() {return this.current.id}
  async write<T>(apply:(provider:MemoryProvider)=>Promise<T>) {
    if(this.migrating)throw conflict()
    this.writes++
    try {return await apply(this.current)} finally {this.writes--}
  }
  async switchTo(ctx:ProviderContext,target:DocumentMemory) {
    if(this.migrating || this.writes || this.current===target)throw conflict()
    this.migrating=true
    try {
      const before=await this.current.query(ctx,'')
      await target.stage(ctx,before)
      const after=await this.current.query(ctx,'')
      if (encodeNotes(before,'jsonl')!==encodeNotes(after,'jsonl'))throw conflict()
      this.current=target
    } finally {this.migrating=false}
  }
}

function fingerprint(note:MemoryEntry) {
  return createHash('sha256').update(encodeNotes([note],'jsonl')).digest('hex')
}

// Optional local embedding function. Never return cached note text from an index.
export class VectorIndex {
  private items: {id:string,digest:string,embedding:number[]}[]=[]
  constructor(private provider:MemoryProvider, private embed:(text:string)=>number[]) {}
  private vector(text:string) {
    const data=this.embed(text)
    const norm=Math.hypot(...data)
    if (!data.length || !Number.isFinite(norm) || norm===0) throw invalid()
    return data.map(n=>n/norm)
  }
  async rebuild(ctx:ProviderContext) {
    this.items=[]
    const next=[]
    for await (const note of this.provider.export(ctx)) next.push({id:note.id,digest:fingerprint(note),embedding:this.vector(note.text)})
    this.items=next
  }
  async search(ctx:ProviderContext,text:string,limit=10) {
    const query=this.vector(text)
    const candidates=this.items.filter(n=>n.embedding.length===query.length)
      .map(n=>({...n,score:n.embedding.reduce((total,v,i)=>total+v*query[i],0)}))
      .sort((a,b)=>b.score-a.score)
    const hits=[]
    for(const row of candidates) {
      const live=await this.provider.read(ctx,row.id)
      if(live && fingerprint(live)===row.digest)hits.push({entry:live,score:row.score})
      if(hits.length>=limit)break
    }
    return hits
  }
}
