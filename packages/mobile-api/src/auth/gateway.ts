import { readFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { createServer } from 'node:https'
import { isIPv4 } from 'node:net'
import { TaskStoreError } from '@weave/core'
import type { VoiceSockets } from '../transport/voice.js'
import { DeviceRegistry, type Device } from './devices.js'

export interface DeviceGatewayConfig {
  bind: string
  port: number
  origin: string
  certFile: string
  keyFile: string
}

export interface DeviceSession {
  device: Device
  signal: AbortSignal
}

export function validateEndpoint(config: DeviceGatewayConfig) {
  const url = new URL(config.origin)
  if (url.protocol !== 'https:' || url.origin !== config.origin || Number(url.port || 443) !== config.port ||
      !isIPv4(config.bind) || !/^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(config.bind)) {
    throw new Error('Use a concrete private or loopback IPv4 address and a matching HTTPS origin')
  }
  return url
}

const accessName = '__Host-weave'
const refreshName = '__Host-weave-refresh'
function cookie(req: IncomingMessage, name: string) {
  return (req.headers.cookie ?? '').split(';').map(c=>c.trim()).find(c=>c.startsWith(name+'='))?.slice(name.length+1) ?? ''
}
function issue(name: string, value: string, expires: number) {
  return `${name}=${value}; Path=/; Secure; HttpOnly; SameSite=Strict; Expires=${new Date(expires).toUTCString()}`
}

export async function startDeviceGateway(config: DeviceGatewayConfig, registry: DeviceRegistry,
    handle: (req: IncomingMessage, res: ServerResponse, session: DeviceSession) => Promise<void>,
    page: (req: IncomingMessage, res: ServerResponse) => void, voice?: VoiceSockets) {
  const endpoint = validateEndpoint(config)
  const server = createServer({
    cert: readFileSync(config.certFile), key: readFileSync(config.keyFile),
    minVersion:'TLSv1.2', requestTimeout:30000, headersTimeout:10000,
  }, async (req,res) => {
    res.setHeader('Cache-Control','no-store')
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Referrer-Policy','no-referrer')
    try {
      const method=req.method ?? ''
      const write=method!=='GET' && method!=='HEAD'
      if (req.headers.host !== endpoint.host || ((write || req.headers.origin) && req.headers.origin!==endpoint.origin) ||
          (req.headers['sec-fetch-site'] && !['none','same-origin'].includes(req.headers['sec-fetch-site']))) {
        throw new TaskStoreError(403,'origin_denied')
      }
      if (!req.url?.startsWith('/') || req.url.startsWith('//')) throw new TaskStoreError(400,'invalid_path')
      const path = new URL(req.url, endpoint).pathname
      if (path === '/weave/pair/' || path === '/weave/pair.js' || path === '/weave/session.js' || path === '/weave/home.css') {
        return page(req,res)
      }
      if (method==='POST' && (path==='/api/v1/weave/auth/pair' || path==='/api/v1/weave/auth/refresh')) {
        if (req.headers['content-type']!=='application/json') throw new TaskStoreError(415,'json_required')
        let body=''
        for await (const chunk of req.iterator({destroyOnReturn:false})) {
          if (body.length + chunk.length > 1024) {
            req.resume()
            throw new TaskStoreError(413,'too_large')
          }
          body+=chunk
        }
        let code
        try { code=JSON.parse(body)?.code } catch { throw new TaskStoreError(400,'invalid_request') }
        const result=path.endsWith('/pair') ? registry.exchange('pair',code) :
          registry.exchange('refresh',cookie(req,refreshName))
        res.setHeader('Set-Cookie',[issue(accessName,result.access,result.device.expires),issue(refreshName,result.refresh,result.until)])
        res.writeHead(200,{'Content-Type':'application/json'})
        res.end(JSON.stringify(result.device))
        return
      }
      let session: DeviceSession
      try {
        session = registry.authenticate(cookie(req,accessName))
      } catch (error) {
        if (!write && (path==='/' || path.startsWith('/weave'))) {
          res.writeHead(303,{Location:'/weave/pair/'}).end()
          return
        }
        throw error
      }
      if (path==='/api/v1/weave/auth/session' && method==='GET') {
        res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify(session.device))
        return
      }
      if (path==='/' && !write) return void res.writeHead(303,{Location:'/weave/'}).end()
      if (path.startsWith('/weave')) return page(req,res)
      if (!path.startsWith('/api/v1/weave/')) throw new TaskStoreError(404,'not_found')
      await handle(req,res,session)
    } catch (error) {
      if (res.headersSent) return void res.end()
      const failure=error instanceof TaskStoreError ? error : new TaskStoreError(500,'internal_error')
      res.writeHead(failure.status,{'Content-Type':'application/json'})
      res.end(JSON.stringify({error:{code:failure.code}}))
    }
  })
  if (voice) server.on('upgrade',(req,socket,head)=>{
    try {
      const session=registry.authenticate(cookie(req,accessName))
      if (!session.device.grants.includes('speech')) return void socket.destroy()
      voice.upgrade(req,socket,head,config.origin,'device:'+session.device.id,session.signal)
    } catch { socket.destroy() }
  })
  await new Promise<void>((resolve,reject)=>{
    server.once('error',reject)
    server.listen(config.port,config.bind,()=>{ server.removeListener('error',reject);resolve() })
  })
  return () => {
    server.close()
    server.closeAllConnections()
  }
}
