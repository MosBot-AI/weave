import type { IncomingMessage, ServerResponse } from 'node:http'
import {
  compare, ContractError, parseDraftInput, parseIdempotencyKey, TaskStoreError, type TaskStore,
} from '@weave/core'
import { type DeviceRegistry, requireGrant, projectHome } from '../auth/devices.js'
import type { DeviceSession } from '../auth/gateway.js'
import { ProgressStreams } from '../events/index.js'

function json(res: ServerResponse, status: number, value: unknown) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(value))
}

async function bytes(req: IncomingMessage, limit: number) {
  const chunks: Buffer[] = []
  let length = 0
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    length += chunk.length
    if (length > limit) {
      req.resume()
      throw new TaskStoreError(413, 'too_large')
    }
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

async function readBody(req: IncomingMessage) {
  if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new TaskStoreError(415, 'json_required')
  }
  const body = await bytes(req, 256 * 1024)
  try {
    const value: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body))
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new ContractError()
    return value as Record<string, unknown>
  } catch {
    throw new ContractError()
  }
}

export interface AssistantRoutes {
  home(): unknown
  command(path: string, body: Record<string, unknown>, key: string, signal: AbortSignal): Promise<unknown>
  transcribe(data: Uint8Array, signal: AbortSignal, strategy?:string, model?:string): Promise<unknown>
}

export interface ApiOptions {
  devices?: {registry: DeviceRegistry, origin?:string}
  assistant?: AssistantRoutes
  store: TaskStore
  owner: string
  origin: string
  processDelayMs?: number
  onResult?: (taskId:string)=>Promise<void>
}

// Host authentication is mandatory before dispatch. Do not infer an owner from client data.
export function createMobileApi({ store, owner, origin, assistant, devices, onResult, processDelayMs = 0 }: ApiOptions) {
  const local = new URL(origin)
  if (local.hostname !== '127.0.0.1' || local.origin !== origin || !owner.trim()) {
    throw new Error('Only an explicit loopback owner is supported')
  }
  const streams = new ProgressStreams(store, owner)
  let closed = false
  let pending: NodeJS.Timeout | undefined
  // Only deterministic local comparisons are eligible for recovery here.
  function schedule(delay = processDelayMs) {
    if (closed || pending) return
    pending = setTimeout(() => {
      pending = undefined
      try {
        const claim = store.claim(owner)
        if (!claim) return
        streams.notify()
        try {
          store.complete(owner, claim, compare(claim.draft))
          if (onResult) void onResult(claim.task_id).catch(()=>console.warn('weave: notification unavailable'))
        } catch (error) {
          if (!(error instanceof TaskStoreError && error.code === 'lease_lost')) {
            store.fail(owner, claim, 'comparison_failed')
          }
        }
        streams.notify()
        schedule(0)
      } catch {
        // Leave the durable record intact. Recovery checks the lease before retry.
        console.error('weave: queue unavailable, retrying on the next recovery check')
      }
    }, delay).unref()
  }
  schedule()
  const recovery = setInterval(() => schedule(0), 5000).unref()

  async function handle(req: IncomingMessage, res: ServerResponse, signal?: AbortSignal, session?: DeviceSession) {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    try {
      const write = req.method === 'POST' || req.method === 'PATCH' || req.method === 'DELETE'
      if (session && !devices?.origin) throw new TaskStoreError(403, 'gateway_disabled')
      const endpoint = session ? new URL(devices!.origin!) : local
      if (req.headers.host !== endpoint.host || (write || req.headers.origin != null) && req.headers.origin !== endpoint.origin ||
        (req.headers['sec-fetch-site'] && !['same-origin','none'].includes(req.headers['sec-fetch-site']))) {
        throw new TaskStoreError(403, 'origin_denied')
      }
      if (closed || signal?.aborted) throw new TaskStoreError(403, 'inactive_session')
      if (!req.url?.startsWith('/api/v1/weave/')) throw new TaskStoreError(404, 'not_found')
      const url = new URL(req.url, origin)
      const path = url.pathname.slice('/api/v1/weave'.length)
      if (session) requireGrant(session.device,req.method!,path)
      if (!session && devices && path.startsWith('/auth/')) {
        if (path === '/auth/devices' && req.method === 'GET') {
          return json(res,200,{origin:devices.origin,devices:devices.registry.list()})
        }
        if (path === '/auth/invitations' && req.method === 'POST') {
          if (!devices.origin) throw new TaskStoreError(409,'gateway_disabled')
          const body=await readBody(req)
          if (closed || signal?.aborted) throw new TaskStoreError(403,'inactive_session')
          return json(res,201,devices.registry.invite(body.name, body.grants))
        }
        const device=/^\/auth\/devices\/([a-f0-9-]+)$/.exec(path)
        if (device && req.method === 'DELETE') {
          devices.registry.revoke(device[1])
          return json(res,200,{revoked:true})
        }
        throw new TaskStoreError(404,'not_found')
      }
      if (req.method === 'DELETE') throw new TaskStoreError(405,'method_not_allowed')
      if (req.method === 'GET') {
        if (path === '/home' && assistant) {
          const data=assistant.home() as Record<string,unknown>
          return json(res,200,session ? projectHome(data,session.device) : data)
        }
        if (path === '/snapshot') return json(res, 200, store.snapshot(owner))
        if (path === '/tasks') return json(res, 200, { tasks: store.list(owner) })
        const resource = /^\/(tasks|drafts)\/([\w-]+)$/.exec(path)
        if (resource) return json(res, 200, resource[1] === 'tasks'
          ? store.get(owner, resource[2]) : store.getDraft(owner, resource[2]))
        if (path === '/events') {
          const cursor = req.headers['last-event-id'] ?? url.searchParams.get('cursor') ?? '0'
          if (typeof cursor !== 'string' || !/^\d+$/.test(cursor) || !Number.isSafeInteger(+cursor)) {
            throw new TaskStoreError(400, 'invalid_cursor')
          }
          return streams.subscribe(res, Number(cursor), signal)
        }
      } else if (write) {
        const key = parseIdempotencyKey(req.headers['idempotency-key'])
        if (assistant && path === '/asr/transcribe' && req.method === 'POST') {
          if (req.headers['content-type'] !== 'audio/wav') throw new TaskStoreError(415, 'wav_required')
          const data = await bytes(req, 1_925_000)
          if (closed || signal?.aborted) throw new TaskStoreError(403, 'inactive_session')
          const caller = new AbortController()
          res.once('close', () => caller.abort())
          const combined = signal ? AbortSignal.any([signal, caller.signal]) : caller.signal
          const strategy=req.headers['x-weave-strategy']
          const model=req.headers['x-weave-speech-model']
          if (Array.isArray(strategy) || Array.isArray(model)) throw new ContractError()
          return json(res, 200, await assistant.transcribe(data, combined, strategy, model))
        }
        const body = await readBody(req)
        if (closed || signal?.aborted) throw new TaskStoreError(403, 'inactive_session')
        if (req.method === 'PATCH') {
          const match = /^\/drafts\/([\w-]+)$/.exec(path)
          if (!match) throw new TaskStoreError(404, 'not_found')
          const { expected_revision, ...input } = body
          if (typeof expected_revision !== 'number') throw new ContractError()
          return json(res, 200, store.updateDraft(owner, match[1], parseDraftInput(input), expected_revision, key))
        }
        if (assistant && /^\/(assistant|memory|skills|routines|inbox|persona|glossary|approvals|handoffs|goals)(\/|$)/.test(path)) {
          if (session && body.useMemory && !session.device.grants.includes('memory')) throw new TaskStoreError(403,'scope_denied')
          if (session && path.startsWith('/goals/') && body.thread && !session.device.grants.includes('chat')) {
            throw new TaskStoreError(403,'scope_denied')
          }
          const reply = await assistant.command(path, body, key, signal ?? new AbortController().signal)
          if (path==='/goals/once' || path==='/routines/control') { streams.notify();schedule() }
          return json(res, 200, reply)
        }
        if (path === '/drafts') return json(res, 201, store.createDraft(owner, parseDraftInput(body), key))
        const commit = /^\/drafts\/([\w-]+)\/commit$/.exec(path)
        const stop = /^\/tasks\/([\w-]+)\/stop$/.exec(path)
        if (commit || stop) {
          if (Object.keys(body).length !== 1 || typeof body.expected_revision !== 'number') throw new ContractError()
          const command = { expected_revision: body.expected_revision, idempotency_key: key }
          const result = commit
            ? store.commit(owner, { ...command, draft_id: commit[1] })
            : store.stop(owner, { ...command, task_id: stop![1] })
          streams.notify()
          if (commit) schedule()
          return json(res, commit ? 202 : 200, result)
        }
      } else throw new TaskStoreError(405, 'method_not_allowed')
      throw new TaskStoreError(404, 'not_found')
    } catch (error) {
      if (res.headersSent) return void res.end()
      if (error instanceof ContractError || error instanceof TaskStoreError) {
        const revision = error instanceof TaskStoreError ? error.revision : undefined
        return json(res, error.status, { error: { code: error.code, revision } })
      }
      json(res, 500, { error: { code: 'internal_error' } })
    }
  }
  return {
    handle: (req:IncomingMessage,res:ServerResponse,signal?:AbortSignal) => handle(req,res,signal),
    device: (req:IncomingMessage,res:ServerResponse,session:DeviceSession) => handle(req,res,session.signal,session),
    wake() { streams.notify(); schedule() },
    close() {
      closed = true
      clearInterval(recovery)
      clearTimeout(pending)
      streams.close()
    },
  }
}
