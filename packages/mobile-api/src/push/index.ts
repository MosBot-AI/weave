import type { Notification, NotificationProvider, ProviderContext } from '@weave/core'

// Single operator-configured self-hosted endpoint. It never receives a task
// ID, board link, credential, title, source, report body or user message.
export class AvailabilityPush implements NotificationProvider {
  readonly id='availability'
  readonly version=1
  readonly capabilities=['push'] as const
  private readonly endpoint:URL
  constructor(endpoint:string) {
    this.endpoint=new URL(endpoint)
    if (this.endpoint.username || this.endpoint.password || this.endpoint.search || this.endpoint.hash ||
        this.endpoint.protocol!=='https:' && !(this.endpoint.protocol==='http:' && this.endpoint.hostname==='127.0.0.1')) {
      throw new Error('Expected a private HTTPS receiver or loopback HTTP')
    }
  }
  async deliver(ctx:ProviderContext,n:Notification) {
    const remaining=ctx.deadline-Date.now()
    if (ctx.signal.aborted || !Number.isFinite(remaining) || remaining<=0 ||
        !ctx.destinations.includes(n.destination) || n.destination!==this.id) return 'cancelled' as const
    try {
      const result=await fetch(this.endpoint,{
        method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},
        body:'Weave: a private update is available.',redirect:'error',
        signal:AbortSignal.any([ctx.signal,AbortSignal.timeout(Math.min(5000,Math.ceil(remaining)))]),
      })
      await result.body?.cancel()
      return result.ok?'submitted' as const:'failed' as const
    } catch { return 'unknown' as const }
  }
  async receipt() { return 'unknown' as const }
}
