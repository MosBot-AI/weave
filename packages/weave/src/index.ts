import type { Context } from '@deepseek-ai/cordis'

export const name = 'weave'
const active = new Set<AbortController>()

export function activeInstances(): number {
  return active.size
}

interface HostWebServer {
  register(route: { kind: 'exact', path: string, resource: () => Promise<Response> }): () => void
}

export function apply(ctx: Context) {
  ctx.effect(() => {
    const lifetime = new AbortController()
    active.add(lifetime)
    return () => {
      lifetime.abort()
      active.delete(lifetime)
    }
  })

  ctx.inject(['webServer'], web => {
    const server = web.get('webServer') as HostWebServer
    web.effect(() => server.register({
      kind: 'exact',
      path: '/api/v1/weave/health',
      resource: async () => Response.json({ status: 'ok' }, { headers: { 'cache-control': 'no-store' } }),
    }))
  })
}

export { Config, configSchema } from './config.js'
