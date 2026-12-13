import { createHash } from 'node:crypto'
import { maxSeconds, pcmToWave, type BatchProvider } from './index.js'

export const acceptedRates = [16000, 32000, 48000] as const
export interface AudioFormat { codec:'pcm16le', sampleRate:typeof acceptedRates[number], channels:1|2 }
export type StreamEvent =
  | { type:'pause', through:number }
  | { type:'asr_partial'|'asr_final', revision:number, text:string, through:number }
  | { type:'partial_unavailable', through:number }

export class StreamError extends Error {
  constructor(readonly code:'invalid_format'|'invalid_frame'|'conflicting_frame'|'backpressure'|
    'missing_frames'|'recording_limit'|'not_recording'|'stale_confirmation'|'cancelled'|'timed_out') {
    super(code)
  }
}

export function negotiate(input: AudioFormat): AudioFormat {
  if (!input || input.codec !== 'pcm16le' || !acceptedRates.includes(input.sampleRate) ||
      (input.channels !== 1 && input.channels !== 2)) throw new StreamError('invalid_format')
  return {codec:input.codec,sampleRate:input.sampleRate,channels:input.channels}
}

// Each frame contains 10–250 ms, aligned to a whole output sample.
// Average all channels and the source samples in each 16 kHz output interval.
export function decodeFrame(format: AudioFormat, data: Uint8Array) {
  const stride = format.channels * (format.sampleRate / 16000)
  const count = data.byteLength / (2 * stride)
  if (count < 160 || count > 4000 || !Number.isInteger(count)) throw new StreamError('invalid_frame')
  const buf = Buffer.from(data.buffer,data.byteOffset,data.byteLength)
  const pcm = Buffer.alloc(count*2)
  let sumSquares = 0
  for (let i = 0; i < count; i++) {
    let sum=0
    for (let c=0;c<stride;c++) sum+=buf.readInt16LE(2*(i*stride+c))
    const value=Math.round(sum/stride)
    pcm.writeInt16LE(value,2*i)
    sumSquares+=value*value
  }
  return {pcm, rms: Math.sqrt(sumSquares/count)}
}

type Input = {
  format: AudioFormat
  provider: BatchProvider
  signal: AbortSignal
  emit: (event:StreamEvent)=>void
  silenceMs?: number
  timeoutMs?: number
}
const windowFrames=12
const minCaptionBytes=32000
type Result = {revision:number,text:string}

// Incremental local decoding over bounded PCM windows. The final pass reads
// the complete utterance once. VAD cannot finish, confirm or submit a draft.
export class SpeechStream {
  readonly format: AudioFormat
  private readonly queue = new Map<number, ReturnType<typeof decodeFrame>>()
  private readonly digests = new Map<number,string>()
  private readonly parts: Buffer[]=[]
  private readonly stop = new AbortController()
  private readonly timeout: NodeJS.Timeout
  private total=0
  private through=0
  private voiced=false
  private quiet=0
  private lastPartial=0
  private size=0
  private revision=0
  private inFlight?: Promise<void>
  private phase: 'recording'|'finishing'|'draft'|'confirmed'|'cancelled'='recording'
  private final?: Result
  private finishing?: Promise<Result>
  private readonly revoke=()=>this.cancel()

  constructor(private input:Input) {
    this.format=negotiate(input.format)
    if (input.signal.aborted) throw new StreamError('cancelled')
    if (input.provider.location!=='host-local') throw new StreamError('invalid_format')
    this.timeout=setTimeout(()=>this.cancel('timed_out'),input.timeoutMs ?? 120000).unref()
    input.signal.addEventListener('abort',this.revoke,{once:true})
  }

  ack() {
    if (this.phase==='cancelled') throw new StreamError('cancelled')
    const highest=Math.max(this.through,...this.queue.keys())
    const missing=[]
    for (let seq=this.through+1;seq<highest;seq++) if (!this.queue.has(seq)) missing.push(seq)
    return { through:this.through,missing,available:windowFrames-this.queue.size,phase:this.phase }
  }

  push(seq:number,data:Uint8Array) {
    if (this.phase!=='recording') throw new StreamError('not_recording')
    if (!Number.isSafeInteger(seq) || seq<1 || !(data instanceof Uint8Array) || data.byteLength>48000) {
      throw new StreamError('invalid_frame')
    }
    if (seq>this.through+windowFrames) throw new StreamError('backpressure')
    const digest=createHash('sha256').update(data).digest('hex')
    if (this.digests.has(seq)) {
      if (this.digests.get(seq)!==digest) throw new StreamError('conflicting_frame')
      return this.ack()
    }
    const frame=decodeFrame(this.format,data)
    if (this.total+frame.pcm.length>maxSeconds*32000) throw new StreamError('recording_limit')
    this.total+=frame.pcm.length
    this.queue.set(seq,frame)
    this.digests.set(seq,digest)
    while (this.queue.has(this.through+1)) {
      const {pcm,rms}=this.queue.get(++this.through)!
      this.queue.delete(this.through)
      this.parts.push(pcm)
      this.size+=pcm.length
      if (rms>=350) { this.voiced=true; this.quiet=0 }
      else this.quiet+=pcm.length/32
      const pause=this.voiced && this.quiet>=(this.input.silenceMs??700)
      if (pause) {
        this.voiced=false
        this.input.emit({type:'pause',through:this.through})
      }
      if (!this.inFlight && this.size>=minCaptionBytes &&
          (pause || (this.voiced && this.size-this.lastPartial>=2*minCaptionBytes))) this.partial()
    }
    return this.ack()
  }

  private partial() {
    const through=this.through
    this.lastPartial=this.size
    const window=Buffer.concat(this.parts).subarray(-12*32000)
    this.inFlight=this.input.provider.transcribe(pcmToWave(window),this.stop.signal).then(text=>{
      if (this.phase==='recording') this.input.emit({type:'asr_partial',revision:++this.revision,text,through})
    },()=>{
      if (this.phase==='recording') this.input.emit({type:'partial_unavailable',through})
    }).finally(()=>{this.inFlight=undefined})
  }

  finish(last:number): Promise<Result> {
    if (this.phase==='cancelled') return Promise.reject(new StreamError('cancelled'))
    if (!last || last!==this.through || this.queue.size) return Promise.reject(new StreamError('missing_frames'))
    if (this.finishing) return this.finishing
    this.phase='finishing'
    this.finishing=this.finalize()
    return this.finishing
  }

  private async finalize() {
    try {
      await this.inFlight
      this.stop.signal.throwIfAborted()
      const text=await this.input.provider.transcribe(pcmToWave(Buffer.concat(this.parts)),this.stop.signal)
      this.stop.signal.throwIfAborted()
      this.final={text,revision:++this.revision}
      this.phase='draft'
      this.input.emit({type:'asr_final',through:this.through,...this.final})
      return this.final
    } catch(error) {
      this.cancel()
      throw error
    } finally { this.erase() }
  }

  confirm(revision:number) {
    if (!this.final || this.phase!=='draft' || this.final.revision!==revision) throw new StreamError('stale_confirmation')
    this.phase='confirmed'
    this.release()
    return this.final
  }

  private erase() {
    for (const part of this.parts) part.fill(0)
    for (const frame of this.queue.values()) frame.pcm.fill(0)
    this.parts.length=0
    this.queue.clear()
    this.digests.clear()
  }
  private release() {
    clearTimeout(this.timeout)
    this.input.signal.removeEventListener('abort',this.revoke)
  }
  cancel(reason:'cancelled'|'timed_out'='cancelled') {
    this.phase='cancelled'
    this.stop.abort(new StreamError(reason))
    this.final=undefined
    this.finishing=undefined
    this.erase()
    this.release()
  }
}
