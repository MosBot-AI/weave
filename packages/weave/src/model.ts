import type { Context } from '@deepseek-ai/cordis'
import type { ModelCall } from '@weave/core'

type Chunk =
  | { type: 'text-delta', text: string }
  | { type: 'usage', usage: { inputTokens: number, outputTokens: number, cacheReadTokens?: number, cacheWriteTokens?: number, totalTokens?: number } }
  | { type: 'finish', reason: { kind: string, failure?: { code?: string, status?: number } } }

interface HostLLM {
  stream(request: {
    provider: string, model: string, system: string, sessionId: string, reasoningEffort: string,
    messages: Array<{ role: 'user', content: Array<{ type: 'text', text: string }> }>,
    maxTokens: number, signal: AbortSignal,
  }): AsyncIterable<Chunk>
}

// No shell, agent tool set, inferred credentials or automatic provider fallback.
export function dshModel(ctx: Context): ModelCall | undefined {
  const llm = ctx.get('llm') as HostLLM | undefined
  if (!llm?.stream) return
  return async ({ system, text, sessionId, signal, maxTokens, delta }) => {
    let tokens: number | undefined
    let finished = false
    for await (const part of llm.stream({
      provider: 'opencode-go', model: 'deepseek-v4.1-flash', system, sessionId, reasoningEffort: 'low',
      messages: [{ role: 'user', content: [{ type: 'text', text }] }], signal, maxTokens,
    })) {
      signal.throwIfAborted()
      if (part.type === 'text-delta') delta(part.text)
      if (part.type === 'usage') {
        const u = part.usage
        tokens = u.totalTokens ?? (u.inputTokens + u.outputTokens + (u.cacheReadTokens ?? 0) + (u.cacheWriteTokens ?? 0))
      }
      if (part.type === 'finish') {
        if (part.reason.kind !== 'stop') {
          const code = part.reason.failure?.code ?? 'incomplete'
          console.warn('weave: model call failed', /^[A-Za-z_0-9]{1,35}$/.test(code) ? code : 'unknown', part.reason.failure?.status)
          throw new Error('incomplete_model_response')
        }
        finished = true
      }
    }
    if (!finished) throw new Error('missing_model_finish')
    return tokens
  }
}
