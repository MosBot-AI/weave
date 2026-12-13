import type { ServerResponse } from 'node:http'
import { TaskStoreError, type TaskStore } from '@weave/core'

// One cursor per owner, one subscription per response. Avoid buffering slow peers indefinitely.
export class ProgressStreams {
  private readonly observers = new Map<ServerResponse, () => void>()

  constructor(private readonly store: TaskStore, private readonly owner: string) {}

  subscribe(res: ServerResponse, cursor: number, signal?: AbortSignal) {
    if (this.observers.size >= 16) throw new TaskStoreError(429, 'too_many_streams')
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'X-Accel-Buffering': 'no' })
    res.write(': connected\n\n')
    const stop = () => res.end()
    const send = () => {
      if (signal?.aborted || res.writableEnded || res.destroyed) return stop()
      try {
        for (const event of this.store.events(this.owner, cursor)) {
          cursor = event.cursor
          if (!res.write(`id: ${cursor}\ndata: ${JSON.stringify(event)}\n\n`)) return stop()
        }
      } catch {
        res.end('event: reset\ndata: {}\n\n')
      }
    }
    const heartbeat = setInterval(() => {
      if (!res.write(': heartbeat\n\n')) return stop()
      send()
    }, 15_000).unref()
    signal?.addEventListener('abort', stop, { once: true })
    res.once('close', () => {
      clearInterval(heartbeat)
      this.observers.delete(res)
      signal?.removeEventListener('abort', stop)
    })
    this.observers.set(res, send)
    send()
  }

  notify() {
    for (const send of this.observers.values()) send()
  }

  close() {
    for (const res of this.observers.keys()) res.end()
    this.observers.clear()
  }
}
