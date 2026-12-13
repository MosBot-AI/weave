import { randomUUID } from 'node:crypto'
import type { IncomingMessage } from 'node:http'
import type { Duplex } from 'node:stream'
import { WebSocket, WebSocketServer } from 'ws'
import { type AudioFormat, type SpeechStream, type StreamEvent, StreamError, VoiceError } from '@weave/asr-core'

type Factory = (format:AudioFormat,signal:AbortSignal,emit:(event:StreamEvent)=>void,model?:unknown)=>SpeechStream
interface Recording {
  id:string
  principal:string
  stream:SpeechStream
  channel?: WebSocket
  expiry:NodeJS.Timeout
  detach:()=>void
  grace?:NodeJS.Timeout
  last?:StreamEvent
}

export const voicePath='/api/v1/weave/voice/stream'
function send(ws:WebSocket|undefined,data:unknown) {
  if (!ws || ws.readyState!==WebSocket.OPEN) return
  if (ws.bufferedAmount>128*1024) { ws.close(1013); return }
  ws.send(JSON.stringify(data))
}

// A suspended recording is bound to its original authenticated principal. The
// random ID is a locator only. Neither transcript approval nor chat send is implicit.
export class VoiceSockets {
  private readonly sockets = new WebSocketServer({noServer:true,maxPayload:48004,perMessageDeflate:false})
  private readonly recordings = new Map<string,Recording>()
  constructor(private create:Factory) {}

  private forget(rec:Recording) {
    clearTimeout(rec.grace)
    clearTimeout(rec.expiry)
    rec.stream.cancel()
    rec.detach()
    this.recordings.delete(rec.id)
  }

  upgrade(req:IncomingMessage,socket:Duplex,head:Buffer,origin:string,principal:string,signal:AbortSignal) {
    if (!principal || signal.aborted || this.sockets.clients.size>=8 || req.url!==voicePath ||
        req.headers.host!==new URL(origin).host || req.headers.origin!==origin) {
      socket.destroy()
      return
    }
    this.sockets.handleUpgrade(req,socket,head,ws=>this.attach(ws,principal,signal))
  }

  private attach(ws:WebSocket,principal:string,signal:AbortSignal) {
    let rec:Recording|undefined
    const quiet=setTimeout(()=>ws.close(1008),8000).unref()
    const terminate=()=>ws.terminate()
    signal.addEventListener('abort',terminate,{once:true})
    ws.on('error',terminate)
    ws.once('close',()=>{
      clearTimeout(quiet)
      signal.removeEventListener('abort',terminate)
      if (rec?.channel===ws && this.recordings.has(rec.id)) {
        const item=rec
        item.channel=undefined
        item.grace=setTimeout(()=>this.forget(item),10000).unref()
      }
    })
    const error=(reason:unknown)=>{
      const code=reason instanceof StreamError || reason instanceof VoiceError ? reason.code : 'invalid_message'
      send(ws,{type:'error',code})
    }
    ws.on('message',(raw,binary)=>{
      if (signal.aborted || ws.readyState!==WebSocket.OPEN) return terminate()
      try {
        if (!Buffer.isBuffer(raw)) throw new Error()
        if (binary) {
          if (!rec || raw.length<=4) throw new Error()
          const ack=rec.stream.push(raw.readUInt32BE(),raw.subarray(4))
          send(ws,{type:'ack',...ack})
          return
        }
        if (raw.length>1024) throw new Error()
        const msg=JSON.parse(raw.toString())
        if (!rec && msg.type==='start') {
          if (msg.version!==1 || msg.location!=='host-local') throw new StreamError('invalid_format')
          if (this.recordings.size>=4) throw new StreamError('backpressure')
          const id=randomUUID()
          const stream=this.create(msg.format,signal,event=>{
            const item=this.recordings.get(id)
            if (item) {
              if (event.type==='asr_final') item.last=event
              send(item.channel,event)
            }
          },msg.model)
          const expire=()=>{
            const item=this.recordings.get(id)
            if (!item) return
            this.forget(item)
            item.channel?.close(1008)
          }
          signal.addEventListener('abort',expire,{once:true})
          rec={id,principal,stream,channel:ws,expiry:setTimeout(expire,120000).unref(),
            detach:()=>signal.removeEventListener('abort',expire)}
          this.recordings.set(id,rec)
          clearTimeout(quiet)
          send(ws,{type:'started',utterance_id:id,...stream.ack()})
          return
        }
        if (!rec && msg.type==='resume') {
          const previous=this.recordings.get(msg.utterance_id)
          if (!previous || previous.channel || previous.principal!==principal) throw new StreamError('cancelled')
          rec=previous
          rec.channel=ws
          clearTimeout(rec.grace)
          clearTimeout(quiet)
          send(ws,{type:'resumed',utterance_id:rec.id,...rec.stream.ack()})
          if (rec.last) send(ws,rec.last)
          return
        }
        if (!rec) throw new Error()
        if (msg.type==='finish') {
          if (rec.last) return send(ws,rec.last)
          const current=rec
          void rec.stream.finish(msg.last).catch(reason=>{
            if (this.recordings.has(current.id)) error(reason)
          })
          return
        }
        if (msg.type==='confirm') {
          const candidate=rec.stream.confirm(msg.revision)
          send(ws,{type:'confirmed',...candidate})
        } else if (msg.type==='cancel') send(ws,{type:'cancelled'})
        else throw new Error()
        this.forget(rec)
        ws.close()
      } catch (reason) { error(reason) }
    })
  }

  close() {
    for(const rec of this.recordings.values()) this.forget(rec)
    for(const channel of this.sockets.clients)channel.terminate()
    this.sockets.close()
  }
}
