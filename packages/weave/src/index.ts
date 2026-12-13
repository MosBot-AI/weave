import type { Context } from '@deepseek-ai/cordis'
import { mkdirSync, readFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { join } from 'node:path'
import { MODEL, Workspace } from '@weave/core'
import type { Duplex } from 'node:stream'
import { AvailabilityPush, voicePath, VoiceSockets, createMobileApi, DeviceRegistry, startDeviceGateway } from '@weave/mobile-api'
import { selectRecognizer } from '@weave/asr-providers'
import { speech } from './speech.js'
import { dshModel } from './model.js'
import { assistantRoutes } from './assistant.js'
import { Config } from './config.js'
export { Config, configSchema } from './config.js'

export const name = 'weave'
type Peer = { id:string, principal: { kind: string }, signal: AbortSignal }
type Handler = (req: IncomingMessage, res: ServerResponse, peer?: Peer) => Promise<void> | void

interface HostWebServer {
  readonly host: string
  getOrigin(): string
  registerUpgrade(route: {path:string, auth:'required', handler:(req:IncomingMessage,socket:Duplex,head:Buffer,peer?:Peer)=>void}):()=>void
  register(route: { kind: 'exact' | 'prefix', path: string, auth: 'required' | 'anonymous', handler: Handler }): () => void
}

const assets = new Map([
  ['/weave/', ['home.html', 'text/html']],
  ['/weave/home.css', ['home.css', 'text/css']],
  ['/weave/home.js', ['home.js', 'text/javascript']],
  ['/weave/work.js', ['work.js','text/javascript']],
  ['/weave/live.js', ['live.js','text/javascript']],
  ['/weave/capture.js', ['capture.js','text/javascript']],
  ['/weave/voice.js', ['voice.js', 'text/javascript']],
  ['/weave/pair/', ['pair.html','text/html']],
  ['/weave/pair.js', ['pair.js','text/javascript']],
  ['/weave/session.js', ['session.js','text/javascript']],
  ['/weave/devices.js', ['devices.js','text/javascript']],
  ['/weave/weekly.js', ['weekly.js', 'text/javascript']],
  ['/weave/compare/', ['index.html', 'text/html']],
  ['/weave/compare/load.js', ['load.js', 'text/javascript']],
  ['/weave/compare/app.js', ['app.js', 'text/javascript']],
  ['/weave/compare/style.css', ['style.css', 'text/css']],
])

function page(req: IncomingMessage, res: ServerResponse, device = false) {
  const path = req.url?.split('?')[0] ?? ''
  res.setHeader('Cache-Control', 'no-store')
  if (req.method !== 'GET' && req.method !== 'HEAD') return void res.writeHead(405).end()
  if (path === '/weave' || path === '/weave/compare') return void res.writeHead(308, { Location: path + '/' }).end()
  const asset = assets.get(path)
  if (!asset || (!device && path.startsWith('/weave/pair'))) return void res.writeHead(404).end()
  const [file, mime] = asset
  const bytes = readFileSync(new URL('./task/' + file, import.meta.url))
  res.writeHead(200, {
    'Content-Type': mime + '; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'none'",
  })
  if (req.method === 'HEAD') return void res.end()
  if (device && mime === 'text/html') {
    res.end(bytes.toString('utf8').replace('<html lang=', '<html data-device="true" lang='))
  } else res.end(bytes)
}

export function apply(ctx: Context, config: Config = Config.parse({})) {
  ctx.inject(['webServer'], web => {
    const server = web.get('webServer') as HostWebServer
    // Only liveness is public. Probe-only profiles need no user storage.
    web.effect(() => server.register({
      kind: 'exact', path: '/api/v1/weave/health', auth: 'anonymous',
      handler(req, res) {
        if (req.method !== 'GET' && req.method !== 'HEAD') return void res.writeHead(405).end()
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
        res.end('{"status":"ok"}')
      },
    }))
    if (server.host !== '127.0.0.1') return
    web.inject(['connection'], async local => {
      const root = (local as Context & { dshHomePath?: (name: string) => string }).dshHomePath?.('weave')
      if (!root) throw new Error('Weave requires DSH home storage')
      const origin = server.getOrigin()
      mkdirSync(root, { recursive: true, mode: 0o700 })
      const owner = 'local-owner'
      const lifetime = new AbortController()
      const timer = local.get('timer') as { timeout(fn: () => void, ms: number): () => void } | undefined
      const directory = join(root, 'sources')
      mkdirSync(directory, { recursive: true, mode: 0o700 })
      const store: Workspace = new Workspace({
        directory, timer: timer ? (fn, ms) => timer.timeout(fn, ms) : undefined,
        onQueued: () => api.wake(),
        path: join(root, 'tasks.sqlite'), owner, limits: config.budgets,
        model: () => config.models.assistant === MODEL ? dshModel(local) : undefined,
      })
      const voice = speech(local, join(root, '..', 'speech-to-text', 'sensevoice'),config.speech)
      const sockets=new VoiceSockets((format,signal,emit,requested)=>
        selectRecognizer(voice,requested).stream(format,signal,emit,config.speech.vad.silenceMs))
      local.effect(()=>server.registerUpgrade({
        path:voicePath,auth:'required',handler(req,socket,head,peer) {
          if (!peer || peer.principal.kind!=='owner' || req.socket.remoteAddress!=='127.0.0.1') return void socket.destroy()
          sockets.upgrade(req,socket,head,origin,'owner:'+peer.id,peer.signal)
        },
      }))
      const assistant = assistantRoutes(store, voice, lifetime.signal)
      const registry = new DeviceRegistry(join(root, 'devices.sqlite'), config.mobile)
      if (store.restored) registry.revokeAll()
      const devices: { registry: DeviceRegistry, origin?: string } = { registry }
      // A brief queue window lets the owner stop an accidental submission.
      const push=config.pushEndpoint ? new AvailabilityPush(config.pushEndpoint) : undefined
      const api = createMobileApi({ store, owner, assistant, devices, origin, processDelayMs: 1800,
        onResult:push ? id=>store.notify(id,push) : undefined,
      })
      local.effect(() => () => {
        lifetime.abort()
        sockets.close()
        registry.close()
        api.close()
        store.close()
      })
      function mount(path: string, handler: Handler) {
        local.effect(() => server.register({
          kind: 'prefix', path, auth: 'required',
          handler(req, res, peer) {
            if (!peer || peer.signal.aborted || peer.principal.kind !== 'owner' ||
                req.headers.host !== new URL(origin).host || req.socket.remoteAddress !== '127.0.0.1') {
              return void res.writeHead(403).end()
            }
            return handler(req, res, peer)
          },
        }))
      }
      if (config.mobile.gateway) {
        try {
          const shutdown = await startDeviceGateway(config.mobile.gateway,registry,api.device,(req,res) => page(req,res,true),sockets)
          devices.origin = config.mobile.gateway.origin
          local.effect(() => shutdown)
        } catch {
          console.warn('weave: device HTTPS unavailable. Check the configured bind address, origin and certificate.')
        }
      }
      mount('/weave', (req,res) => page(req,res))
      mount('/api/v1/weave', (req, res, peer) => api.handle(req, res, peer?.signal))
    })
  })
}
