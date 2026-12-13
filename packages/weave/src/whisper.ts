import { createHash } from 'node:crypto'
import { open, stat } from 'node:fs/promises'
import { isAbsolute } from 'node:path'
import { VoiceError } from '@weave/asr-core'
import { LocalRecognizer } from '@weave/asr-providers'
import type { TranscribeModel } from 'transcribe-cpp'

type Engine = Pick<TranscribeModel, 'transcribe' | 'dispose'>
type Loader = (file:string) => Promise<Engine>
type Settings = { modelFile:string, sha256:string, language:'zh'|'auto' }

async function load(file:string) {
  // The optional native runtime is loaded only on an explicitly configured host.
  const { TranscribeModel, setLogHandler } = await import('transcribe-cpp')
  setLogHandler(null)
  const model = await TranscribeModel.load(file)
  if (!model.accepts({kind:'whisper'})) {
    model.dispose()
    throw new VoiceError('local_speech_unavailable')
  }
  return model
}

async function verifyFile(file:string, digest:string, signal:AbortSignal) {
  if (!isAbsolute(file) || !file.endsWith('.gguf') || file.includes('.partial/')) {
    throw new VoiceError('local_speech_unavailable')
  }
  const handle = await open(file,'r')
  try {
    const before = await handle.stat()
    if (!before.isFile() || before.size < 8 || before.size > 4 * 1024 ** 3) throw new Error()
    const magic = Buffer.alloc(4)
    await handle.read(magic,0,4,0)
    if (magic.toString('ascii') !== 'GGUF') throw new Error()
    const hash = createHash('sha256')
    for await (const chunk of handle.createReadStream({start:0,autoClose:false,signal})) hash.update(chunk)
    const after = await stat(file)
    if (hash.digest('hex') !== digest.toLowerCase() || before.dev !== after.dev ||
        before.ino !== after.ino || before.mtimeMs !== after.mtimeMs || before.size !== after.size) throw new Error()
  } finally { await handle.close() }
}

// A native model permits one inference at a time. A parallel second opinion
// gets its own short-lived instance; ordinary input reuses the warm model.
export class LocalWhisper extends LocalRecognizer {
  readonly id = 'whisper-large-v3-turbo'
  protected readonly language: string
  private readonly lifetime = new AbortController()
  private model?: Engine
  private occupied = false
  private phase = 'loading'
  readonly prepared: Promise<void>

  constructor(private readonly settings:Settings, private readonly loader:Loader = load) {
    super()
    this.language = settings.language
    this.prepared = this.prepare()
  }

  status() { return this.phase }

  private async prepare() {
    try {
      const signal = this.lifetime.signal
      await verifyFile(this.settings.modelFile,this.settings.sha256,signal)
      signal.throwIfAborted()
      const model = await this.loader(this.settings.modelFile)
      if (signal.aborted) return model.dispose()
      this.model = model
      this.phase = 'ready'
    } catch { this.phase = 'unavailable' }
  }

  protected async decode(wave:Buffer, caller:AbortSignal, language:string) {
    const primary = this.model
    if (!primary) throw new VoiceError('local_speech_unavailable')
    const signal = AbortSignal.any([caller, this.lifetime.signal])
    const samples = new Float32Array((wave.length-44)/2)
    let peak = 0
    for (let i=0; i<samples.length; i++) {
      const sample = wave.readInt16LE(44+2*i)
      samples[i] = sample / 32768
      peak = Math.max(peak, Math.abs(sample))
    }
    const extra = this.occupied
    if (!extra) this.occupied = true
    let other:Engine|undefined
    try {
      if (peak < 32) throw new VoiceError('no_speech')
      if (extra) {
        await verifyFile(this.settings.modelFile,this.settings.sha256,signal)
        signal.throwIfAborted()
        other = await this.loader(this.settings.modelFile)
      }
      signal.throwIfAborted()
      const chinese = language === 'zh'
      const result = await (other ?? primary).transcribe(samples, {
        signal, task:'transcribe', timestamps:'none', language:chinese?'zh':undefined,
        family:{kind:'whisper',temperature:0,seed:0,
          initialPrompt:chinese?'以下是普通话的简体中文转写。保留原话、标点和口语中的改口。':undefined},
      })
      signal.throwIfAborted()
      return result.text
    } catch (error) {
      signal.throwIfAborted()
      if (error instanceof VoiceError) throw error
      throw new VoiceError('local_speech_unavailable')
    } finally {
      samples.fill(0)
      if (!extra) this.occupied = false
      other?.dispose()
    }
  }

  close() {
    this.lifetime.abort()
    this.phase = 'unavailable'
    this.model?.dispose()
    this.model = undefined
  }
}
