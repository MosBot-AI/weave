// The wire format is RIFF/WAVE. Never infer a format from the filename.
export const maxSeconds = 60
export const maxWaveBytes = 44 + 32_000 * maxSeconds + 4096

export class VoiceError extends Error {
  constructor(readonly code: 'invalid_audio' | 'local_speech_unavailable' | 'no_speech' | 'speech_busy') {
    super(code)
  }
}

export interface BatchProvider {
  readonly id: string
  readonly location: 'host-local'
  transcribe(wave: Uint8Array, signal: AbortSignal): Promise<string>
}

function requireWave(ok: unknown): asserts ok {
  if (!ok) throw new VoiceError('invalid_audio')
}

// Accept padding/metadata chunks from audio editors, then discard all metadata.
// The DSH worker requires exactly 44 header bytes followed by signed PCM.
export function normalizeWave(bytes: Uint8Array): Buffer {
  requireWave(bytes.byteLength >= 46 && bytes.byteLength <= maxWaveBytes)
  const file = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  requireWave(file.toString('latin1', 0, 4) === 'RIFF' && file.toString('latin1', 8, 12) === 'WAVE')
  requireWave(file.readUInt32LE(4) === file.length - 8)
  let pcm: Buffer | undefined
  let format = false
  for (let offset = 12; offset < file.length;) {
    requireWave(offset + 8 <= file.length)
    const type = file.toString('latin1', offset, offset + 4)
    const length = file.readUInt32LE(offset + 4)
    const at = offset + 8
    offset = at + length + (length % 2)
    requireWave(offset <= file.length)
    if (type === 'fmt ') {
      requireWave(!format && length >= 16 && file.readUInt16LE(at) === 1 &&
        file.readUInt16LE(at + 2) === 1 && file.readUInt32LE(at + 4) === 16000 &&
        file.readUInt32LE(at + 8) === 32000 && file.readUInt16LE(at + 12) === 2 &&
        file.readUInt16LE(at + 14) === 16)
      format = true
    } else if (type === 'data') {
      requireWave(!pcm && length >= 3200 && length <= maxSeconds * 32000 && length % 2 === 0)
      pcm = file.subarray(at, at + length)
    }
  }
  requireWave(format && pcm)
  return pcmToWave(pcm)
}

export function pcmToWave(pcm: Buffer) {
  requireWave(pcm.length % 2 === 0 && pcm.length >= 3200 && pcm.length <= 32000 * maxSeconds)
  const wave = Buffer.alloc(44 + pcm.length)
  wave.write('RIFF', 0)
  wave.writeUInt32LE(wave.length - 8, 4)
  wave.write('WAVEfmt ', 8)
  wave.writeUInt32LE(16, 16)
  wave.writeUInt16LE(1, 20)
  wave.writeUInt16LE(1, 22)
  wave.writeUInt32LE(16000, 24)
  wave.writeUInt32LE(32000, 28)
  wave.writeUInt16LE(2, 32)
  wave.writeUInt16LE(16, 34)
  wave.write('data', 36)
  wave.writeUInt32LE(pcm.length, 40)
  pcm.copy(wave, 44)
  return wave
}

export * from './stream.js'
export * from './policy.js'
