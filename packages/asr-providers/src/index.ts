import { acceptedRates, normalizeWave, SpeechStream, VoiceError, type AudioFormat, type StreamEvent, type BatchProvider } from '@weave/asr-core'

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
    signal.throwIfAborted()
    if (this.busy) throw new VoiceError('speech_busy')
    const audio = normalizeWave(bytes)
    const registry = this.registry()
    if (!registry || !['ready', 'standby', 'waking'].includes(this.status())) {
      throw new VoiceError('local_speech_unavailable')
    }
    this.busy = true
    try {
      const spec = registry.resolve({ providerId: this.id, audio, language: 'auto' })
      if (spec.provider.info.id !== this.id || spec.provider.info.location !== this.location) {
        throw new VoiceError('local_speech_unavailable')
      }
      const result = await registry.transcribe(spec, signal)
      signal.throwIfAborted()
      if (!result.text.trim()) throw new VoiceError('no_speech')
      return result.text.trim()
    } finally {
      this.busy = false
    }
  }
}
