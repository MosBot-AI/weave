import { z } from 'zod'
import type { AssistantRoutes } from '@weave/mobile-api'
import { decodeNotes, encodeNotes, MODEL, TaskStoreError, type Workspace } from '@weave/core'
import type { LocalSenseVoice } from '@weave/asr-providers'
import { VoiceError } from '@weave/asr-core'
import { suggest, type Term } from '@weave/input-corrector'

const id = z.uuid()
const revision = z.int().nonnegative()
const note = z.string().trim().min(1).max(2000)
const prompt = z.strictObject({
  text: z.string().trim().min(1).max(8000), thread: id.optional(),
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

export function assistantRoutes(store: Workspace, speech: LocalSenseVoice, lifetime: AbortSignal): AssistantRoutes {
  return {
    home() {
      return { ...store.getPersonal(), speech: speech.status() }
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
        const plan = path === '/routines' ? routine.parse(body) : null
        const op = path === '/routines/control' ? control.parse(body) : null
        const selected = op?.action === 'run'
          ? store.weekly.state().routines.find(row => row.id === op.id) : null
        if (op?.action === 'run' && !selected) throw new TaskStoreError(404, 'routine_missing')
        const source = selected?.input ?? plan?.input
        const input = source ? await store.weekly.material(String(source)) : undefined
        if (signal.aborted || lifetime.aborted) throw new TaskStoreError(403, 'inactive_session')
        const result = store.mutate(path, key, body, () => {
          if (path === '/skills') {
            const value = skill.parse(body)
            return store.weekly.saveSkill(value.name, value.method, value.prior)
          }
          if (plan) return store.weekly.save(plan, plan.prior)
          if (op) {
            if (op.action === 'run') return store.weekly.run(op.id, op.revision, input!)
            return store.weekly.control(op.id, op.revision, op.action)
          }
          if (path === '/inbox/read') {
            return store.weekly.read(z.strictObject({ id: z.string().min(1).max(120) }).parse(body).id)
          }
          if (path === '/assistant') {
            const request = prompt.parse(body)
            return store.send(request.text, request.thread, request.useMemory, signal)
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
        if (plan || op) store.weekly.arm()
        return { id: result }
      } catch (error) {
        if (error instanceof z.ZodError) throw new TaskStoreError(400, 'invalid_request')
        throw error
      }
    },
    async transcribe(bytes, signal) {
      try {
        const active = AbortSignal.any([signal, lifetime, AbortSignal.timeout(90_000)])
        const original = await speech.transcribe(bytes, active)
        active.throwIfAborted()
        const terms = store.memory.list(store.context('glossary'))[0]
        return suggest(original, glossary(terms?.text ?? ''))
      } catch (error) {
        const code = error instanceof VoiceError ? error.code : 'local_speech_unavailable'
        throw new TaskStoreError(code === 'speech_busy' ? 429 : code === 'local_speech_unavailable' ? 503 : 400, code)
      }
    },
  }
}
