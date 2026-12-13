import type { Context } from '@deepseek-ai/cordis'
import { realpathSync } from 'node:fs'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import type { Config } from './config.js'
import { LocalWhisper } from './whisper.js'
import { LocalSenseVoice, type SpeechRegistry } from '@weave/asr-providers'

// Prefer a host-provided local recognizer. For the stock CLI, use its own
// Cordis services in an isolated registry. Never install a cloud provider.
export function speech(ctx: Context, dataRoot: string, config: Config['speech']) {
  return config.profiles.private.providers.map(id=>{
    if (id==='sensevoice-local') return senseVoice(ctx,dataRoot)
    const provider=new LocalWhisper(config.whisper!)
    ctx.effect(()=>()=>provider.close())
    return provider
  })
}

function senseVoice(ctx: Context, dataRoot: string) {
  let registry: SpeechRegistry | undefined
  const existing = () => ctx.get('speechToText') as SpeechRegistry | undefined
  const available = () => existing()?.snapshot().providers.some(p =>
    p.id === 'sensevoice-local' && p.location === 'host-local')

  ctx.inject(['subprocess'], async child => {
    if (available()) return
    try {
      const host = createRequire(realpathSync(process.argv[1]))
      const service = await import(pathToFileURL(host.resolve('@deepseek-ai/dsh-experimental-speech-to-text')).href)
      const provider = await import(pathToFileURL(host.resolve('@deepseek-ai/dsh-experimental-speech-to-text-sensevoice')).href)
      const local = child.isolate('speechToText')
      await local.plugin(service.default, { defaultProvider: 'sensevoice-local', autoOrder: ['sensevoice-local'], language: 'auto' })
      await local.plugin(provider, { dataRoot, precision: 'int8', maxPending: 2 })
      registry = local.get('speechToText') as SpeechRegistry
      child.effect(() => () => { registry = undefined })
    } catch {
      // Non-CLI hosts may not ship the optional plugins. Keep manual input usable.
      console.warn('weave: local speech plugins unavailable')
    }
  })
  return new LocalSenseVoice(() => available() ? existing() : registry)
}
