import { z } from 'zod'
import type { AssistantRoutes } from '@weave/mobile-api'
import { parseDraftInput, decodeNotes, encodeNotes, MODEL, TaskStoreError, type Workspace } from '@weave/core'
import { selectRecognizer, type LocalRecognizer } from '@weave/asr-providers'
import { VoiceError } from '@weave/asr-core'
import { suggest, type Term } from '@weave/input-corrector'

const id = z.uuid()
const revision = z.int().nonnegative()
const note = z.string().trim().min(1).max(2000)
const prompt = z.strictObject({
  text: z.string().trim().min(1).max(8000), thread: id.optional(),
  side:z.boolean().optional(),
  quote:z.strictObject({id,role:z.enum(['user','assistant'])}).optional(),
  route: z.literal(MODEL), useMemory: z.boolean(),
})
const memory = z.strictObject({
  id: id.optional(), revision, text: note,
  kind: z.enum(['preference', 'fact', 'hypothesis']), expires_at: z.iso.datetime().optional(),
})
const config = z.strictObject({ text: z.string().trim().max(2000), revision })
const remove = z.strictObject({ id, revision })

const prior = z.strictObject({ id, revision: z.int().positive() })
const skill = z.strictObject({
  name: z.string().trim().min(1).max(80), method: z.enum(['both', 'lead', 'price']),
  prior: z.strictObject({ id, version: z.int().positive() }).optional(),
})
const routine = z.strictObject({
  title: z.string().trim().min(1).max(80), skill_id: id, skill_version: z.int().positive(),
  input: z.union([id, z.literal('directory')]), weekday: z.int().min(1).max(7),
  time: z.string(), missed: z.enum(['skip','latest']), prior: prior.optional(),
})
const control = z.strictObject({ ...prior.shape, action: z.enum(['pause','resume','skip','suppress','run']) })

const title=z.string().trim().min(1).max(80)
const track=z.strictObject({
  title,instructions:note,thread:id.optional(),method:skill.shape.method,product:z.string().regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,31}$/).optional(),
  skill:z.strictObject({id,version:z.int().positive()}).optional(),
  prior:z.strictObject({id,revision,schedule_revision:revision}).optional(),
  time:routine.shape.time,weekday:routine.shape.weekday,missed:routine.shape.missed,input:routine.shape.input,
  confirmed:z.literal(true),destination:z.literal('private_inbox'),
})
const editGoal=z.strictObject({
  id,revision,action:z.enum(['pin','end','pause','resume','step','adjust']),
  instructions:note.optional(),title:title.optional(),step:id.optional(),schedule_revision:revision.optional(),
})
function glossary(text: string): Term[] {
  if (!text) return []
  const terms = text.split('\n').filter(line => line.trim()).map(line => {
    const [heard, intended, ...extra] = line.split('=').map(item => item.trim())
    if (extra.length || !heard || !intended || heard.length > 50 || intended.length > 50) {
      throw new TaskStoreError(400, 'invalid_glossary')
    }
    return { heard, intended }
  })
  if (terms.length > 60) throw new TaskStoreError(400, 'invalid_glossary')
  return terms
}

export function assistantRoutes(store: Workspace, engines: LocalRecognizer | LocalRecognizer[], lifetime: AbortSignal): AssistantRoutes {
  const providers = Array.isArray(engines) ? engines : [engines]
  return {
    home() {
      const models = providers.map(p=>({ id:p.id, status:p.status() }))
      return { ...store.getPersonal(), speech:models[0].status, speechModels:models }
    },
    async command(path, body, key, signal) {
      try {
        if (path === '/memory/search') {
          const { query } = z.strictObject({ query: z.string().max(200) }).parse(body)
          return { notes: store.memory.list(store.context('personal'),query) }
        }
        if (path === '/memory/export') {
          const { format } = z.strictObject({format:z.enum(['markdown','jsonl'])}).parse(body)
          return { content:encodeNotes(store.memory.list(store.context('personal')),format) }
        }
        if (path==='/routines/preview') {
          const args=z.strictObject({id}).parse(body)
          return store.weekly.preview(args.id)
        }
        const trigger=path==='/routines/trigger' ? z.strictObject({
          id,revision,mode:z.enum(['weekly','event']),confirmed:z.literal(true),
        }).parse(body) : undefined
        if (path==='/assistant/history') {
          const {thread,before}=z.strictObject({thread:id,before:id.optional()}).parse(body)
          return store.chat.threads.page(thread,before)
        }
        if (path==='/assistant/locate') {
          const {turn}=z.strictObject({turn:id}).parse(body)
          return store.chat.threads.locate(turn)
        }
        const tracking=path==='/goals/track'?track.parse(body):null
        const plan = path === '/routines' ? routine.parse(body) : null
        const op = path === '/routines/control' ? control.parse(body) : null
        const selected = op?.action === 'run'
          ? store.weekly.state().routines.find(row => row.id === op.id) : null
        if (op?.action === 'run' && !selected) throw new TaskStoreError(404, 'routine_missing')
        const source = trigger?.mode==='event' ? 'directory' : selected?.input ?? tracking?.input ?? plan?.input
        const input = source ? await store.weekly.material(String(source)) : undefined
        if (signal.aborted || lifetime.aborted) throw new TaskStoreError(403, 'inactive_session')
        const result = store.mutate(path, key, body, () => {
          if(path==='/goals/once'){
            const {thread,...input}=body
            return store.goals.once(parseDraftInput(input),key,id.optional().parse(thread))
          }
          if(path==='/goals/manual'){
            const item=z.strictObject({title,instructions:note,steps:z.array(note).min(1).max(20),thread:id.optional()}).parse(body)
            return store.goals.manual(item.title,item.instructions,item.steps,item.thread)
          }
          if(tracking)return store.goals.track(tracking)
          if(path==='/goals/change'){
            const args=editGoal.parse(body)
            return store.goals.revise(args.id,args.revision,args.action,args)
          }
          if (path === '/skills') {
            const value = skill.parse(body)
            return store.weekly.saveSkill(value.name, value.method, value.prior)
          }
          if (trigger) {
            store.goals.recordControl(trigger.id,trigger.mode)
            return store.weekly.setTrigger(trigger.id,trigger.revision,trigger.mode,true,input)
          }
          if (path==='/approvals') {
            const data=z.strictObject({body:z.string().trim().min(1).max(8000),target:note,prior:prior.optional()}).parse(body)
            return store.approvals.draft({account:'local-owner',action:'review-draft',scope:'local-only',
              target:data.target,body:data.body,attachments:[]},Date.now()+3600000,data.prior)
          }
          if (path==='/approvals/resolve') {
            const data=z.strictObject({id,revision,digest:z.string().length(64),approve:z.boolean()}).parse(body)
            return store.approvals.decide(store.owner,data.id,data.revision,data.digest,data.approve)
          }
          if (path==='/handoffs') {
            const {task_id}=z.strictObject({task_id:id}).parse(body)
            const report=store.get(store.owner,task_id).artifact
            if (!report?.citations.length || !report.changes.length) throw new TaskStoreError(409,'invalid_source')
            const deadline=Date.now()+24*3600000
            return store.handoffs.start(task_id,[
              {assignee:store.owner,input:task_id,expected:'核对两期出处',deadline,returnTo:store.owner},
              {assignee:store.owner,input:task_id,expected:'确认结论或说明缺口',deadline,returnTo:store.owner},
            ])
          }
          if (path==='/handoffs/settle') {
            const data=z.strictObject({id,revision,action:z.enum(['complete','return']),output:note}).parse(body)
            return store.handoffs.settle(data.id,store.owner,data.revision,data.action,data.output)
          }
          if (plan) {
            if(plan.prior)store.goals.recordControl(plan.prior.id,'adjusted')
            const saved=store.weekly.save(plan,plan.prior)
            store.goals.adopt()
            return saved
          }
          if (op) {
            store.goals.recordControl(op.id,op.action)
            if (op.action === 'run') return store.weekly.run(op.id, op.revision, input!)
            return store.weekly.control(op.id, op.revision, op.action)
          }
          if (path === '/inbox/read') {
            return store.weekly.read(z.strictObject({ id: z.string().min(1).max(120) }).parse(body).id)
          }
          if (path === '/assistant') {
            const request = prompt.parse(body)
            return store.send(request.text, request.thread, request.useMemory, signal, {side:request.side,quote:request.quote})
          }
          if (path === '/assistant/stop' || path === '/assistant/clear') {
            const { id: target } = z.strictObject({ id }).parse(body)
            if (path.endsWith('stop')) store.chat.cancel(target)
            else store.chat.clear(target)
            return target
          }
          if (path === '/memory/import') {
            const file = z.strictObject({content:z.string().max(240000),format:z.enum(['markdown','jsonl'])}).parse(body)
            return String(store.importNotes(decodeNotes(file.content,file.format)))
          }
          if (path === '/memory') {
            const entry = memory.parse(body)
            if (Boolean(entry.id) !== Boolean(entry.revision)) throw new TaskStoreError(400, 'invalid_memory')
            return store.memory.put(store.context('personal'), {
              ...entry, id: entry.id ?? crypto.randomUUID(), confirmed: entry.kind !== 'hypothesis', source: 'owner',
            }).id
          }
          if (path === '/memory/forget') {
            const entry = remove.parse(body)
            store.memory.remove(store.context('personal'), entry.id, entry.revision)
            return entry.id
          }
          if (path === '/persona' || path === '/glossary') {
            const { text, revision } = config.parse(body)
            if (path === '/glossary') glossary(text)
            const ctx = store.context(path.slice(1))
            const prior = store.memory.list(ctx)[0]
            if ((prior?.revision ?? 0) !== revision) throw new TaskStoreError(409, 'revision_conflict')
            if (!text) {
              if (prior) store.memory.remove(ctx, prior.id, revision)
              return 'cleared'
            }
            return store.memory.put(ctx, {
              id: prior?.id ?? crypto.randomUUID(), kind: 'preference', text, revision,
              confirmed: true, source: 'owner',
            }).id
          }
          throw new TaskStoreError(404, 'not_found')
        })
        if (plan || op || trigger || tracking || path==='/goals/change') store.weekly.arm()
        return { id: result }
      } catch (error) {
        if (error instanceof z.ZodError) throw new TaskStoreError(400, 'invalid_request')
        throw error
      }
    },
    async transcribe(bytes, signal, strategy, model) {
      const mode=z.enum(['router','fallback','cascade','parallel_ensemble']).optional().safeParse(strategy)
      if (!mode.success) throw new TaskStoreError(400,'unknown_strategy')
      try {
        const speech = selectRecognizer(providers,model)
        const active = AbortSignal.any([signal, lifetime, AbortSignal.timeout(90_000)])
        const candidates = mode.data && await speech.candidates(bytes,active,mode.data)
        const original = candidates ? candidates.selected.text : await speech.transcribe(bytes, active)
        active.throwIfAborted()
        const terms = store.memory.list(store.context('glossary'))[0]
        return {provider:speech.id,...suggest(original, glossary(terms?.text ?? '')),
          alternatives:candidates?.choices, disputed:candidates?.disputed,elapsedMs:candidates?.elapsedMs}
      } catch (error) {
        const code = error instanceof VoiceError ? error.code : 'local_speech_unavailable'
        throw new TaskStoreError(code === 'speech_busy' ? 429 : code === 'local_speech_unavailable' ? 503 : 400, code)
      }
    },
  }
}
