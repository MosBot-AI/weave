import { recognize, type Strategy, type Decoder, acceptedRates, normalizeWave, SpeechStream, VoiceError, type AudioFormat, type StreamEvent, type BatchProvider } from '@weave/asr-core'

interface ProviderInfo { id: string, location: string, preparation?: { phase: string } }

export interface SpeechRegistry {
  snapshot(): { providers: ProviderInfo[] }
  resolve(input: { providerId: string, audio: Uint8Array, language: string }): { provider: { info: ProviderInfo } }
  transcribe(spec: { provider: { info: ProviderInfo } }, signal: AbortSignal): Promise<{ text: string }>
}

export class LocalSenseVoice implements BatchProvider {
  readonly id = 'sensevoice-local'
  readonly location = 'host-local'
  private busy = false

  constructor(private readonly registry: () => SpeechRegistry | undefined) {}

  status() {
    const info = this.registry()?.snapshot().providers.find(p =>
      p.id === this.id && p.location === this.location)
    return info?.preparation?.phase ?? 'unavailable'
  }

  capabilities() {
    const phase=this.status()
    return {location:this.location, provider:this.id, phase, batch:['standby','ready','waking'].includes(phase),
      nativeStreaming:false, incremental:true, channels:[1,2], codec:'pcm16le', sampleRates:[...acceptedRates]}
  }

  stream(format:AudioFormat, signal:AbortSignal, emit:(event:StreamEvent)=>void, silenceMs=700) {
    if (!this.capabilities().batch) throw new VoiceError('local_speech_unavailable')
    return new SpeechStream({provider:this,format,signal,emit,silenceMs})
  }

  async transcribe(bytes: Uint8Array, signal: AbortSignal) {
    return this.local(bytes,signal,'auto')
  }

  // The two local candidates are language hints on one engine. No unrelated
  // provider is considered, including when either candidate fails.
  async candidates(bytes:Uint8Array,signal:AbortSignal,strategy:Strategy) {
    if (this.busy) throw new VoiceError('speech_busy')
    const wave=normalizeWave(bytes)
    const decoders:Decoder[]=['auto','zh'].map(language=>({
      id:this.id+'-'+language, location:this.location,languages:[language],cost:0,
      ready:()=>this.capabilities().batch,
      decode:async(audio,active)=>({text:await this.local(audio,active,language,true)}),
    }))
    this.busy=true
    try {
      return await recognize({strategy,sources:decoders.map(d=>d.id)}, decoders,wave,{
        signal,language:'zh',online:false,granted:d=>d.location==='host-local',
        current:()=>!signal.aborted,deadlineMs:90000,maxCalls:2,maxCost:0,concurrency:2,
      })
    } finally {this.busy=false}
  }

  private async local(bytes:Uint8Array,signal:AbortSignal,language:string,admitted=false) {
    signal.throwIfAborted()
    if (!admitted && this.busy) throw new VoiceError('speech_busy')
    const audio = normalizeWave(bytes)
    const registry = this.registry()
    if (!registry || !['ready', 'standby', 'waking'].includes(this.status())) {
      throw new VoiceError('local_speech_unavailable')
    }
    this.busy = true
    try {
      const spec = registry.resolve({ providerId: this.id, audio, language })
      if (spec.provider.info.id !== this.id || spec.provider.info.location !== this.location) {
        throw new VoiceError('local_speech_unavailable')
      }
      const result = await registry.transcribe(spec, signal)
      signal.throwIfAborted()
      if (!result.text.trim()) throw new VoiceError('no_speech')
      return result.text.trim()
    } finally {
      if (!admitted) this.busy = false
    }
  }
}
