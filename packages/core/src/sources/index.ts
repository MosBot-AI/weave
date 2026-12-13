import { createHash } from 'node:crypto'
import { constants, realpathSync, statSync } from 'node:fs'
import { lstat, open } from 'node:fs/promises'
import { join } from 'node:path'
import type { ProviderContext, SourceProvider, SourceRecord, SourceRef } from '../contracts/index.js'

export interface DirectoryGrant {
  directory: string
  owner: string
  scope: string
  files: readonly string[]
}

export class SourceError extends Error {
  constructor(readonly code: 'permission_revoked' | 'source_unavailable' | 'revision_conflict'
    | 'deadline_exceeded' | 'cancelled' | 'invalid_source') {
    super(code)
  }
}

const maxBytes = 32_768 * 4

/** A fixed set of leaf names. Never join a path supplied by an untrusted document or locator. */
export class DirectorySourceProvider implements SourceProvider {
  readonly id = 'directory'
  readonly version = 1
  readonly capabilities = [] as const
  readonly #owner: string
  readonly #scope: string
  readonly #files: Set<string>
  readonly #root: string
  readonly #directoryId: string
  #revoked = false

  constructor(grant: DirectoryGrant, private readonly now: () => number = Date.now) {
    const files = new Set(grant.files)
    if (!grant.owner.trim() || !grant.scope.trim() || !files.size || [...files].some(name =>
      !name.trim() || name.length > 255 || name === '.' || name === '..' || /[\\/:\x00-\x1f]/.test(name))) {
      throw new SourceError('invalid_source')
    }
    this.#owner = grant.owner
    this.#scope = grant.scope
    this.#files = files
    try {
      this.#root = realpathSync(grant.directory)
      const info = statSync(this.#root, { bigint: true })
      if (!info.isDirectory()) throw new SourceError('invalid_source')
      this.#directoryId = info.dev + ':' + info.ino
    } catch {
      throw new SourceError('source_unavailable')
    }
  }

  revoke(): void {
    this.#revoked = true
  }

  #authorize(ctx: ProviderContext) {
    if (this.#revoked || ctx.owner !== this.#owner || ctx.scope !== this.#scope) {
      throw new SourceError('permission_revoked')
    }
    if (ctx.signal.aborted) throw new SourceError('cancelled')
    if (!Number.isFinite(ctx.deadline) || this.now() >= ctx.deadline) throw new SourceError('deadline_exceeded')
  }

  async #checkRoot() {
    const info = await lstat(this.#root, { bigint: true })
    if (!info.isDirectory() || info.dev + ':' + info.ino !== this.#directoryId) {
      throw new SourceError('permission_revoked')
    }
  }

  async #load(ctx: ProviderContext, name: string): Promise<SourceRecord> {
    this.#authorize(ctx)
    if (!this.#files.has(name)) throw new SourceError('permission_revoked')
    try {
      await this.#checkRoot()
      const path = join(this.#root, name)
      const expected = await lstat(path, { bigint: true })
      if (!expected.isFile() || expected.nlink !== 1n || expected.size > maxBytes) {
        throw new SourceError('invalid_source')
      }
      const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
      try {
        const info = await file.stat({ bigint: true })
        if (info.dev !== expected.dev || info.ino !== expected.ino || !info.isFile() || info.nlink !== 1n) {
          throw new SourceError('permission_revoked')
        }
        await this.#checkRoot()
        this.#authorize(ctx)
        const data = Buffer.alloc(maxBytes + 1)
        let size = 0
        while (size < data.length) {
          const { bytesRead } = await file.read(data, size, data.length - size)
          if (!bytesRead) break
          size += bytesRead
        }
        const latest = await file.stat({ bigint: true })
        if (latest.ctimeNs !== info.ctimeNs || latest.size !== BigInt(size)) {
          throw new SourceError('revision_conflict')
        }
        if (size > maxBytes) throw new SourceError('invalid_source')
        const bytes = data.subarray(0, size)
        const quote = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
        if (!quote.trim() || quote.includes('\0') || quote.length > 32_768) throw new SourceError('invalid_source')
        const digest = createHash('sha256').update(bytes).digest('hex')
        const revision = 'sha256:' + digest
        return {
          source_id: name, revision, digest, quote,
          locator: 'directory:' + encodeURIComponent(name) + '#' + revision,
          observed_at: new Date(this.now()).toISOString(),
        }
      } finally {
        await file.close()
      }
    } catch (error) {
      if (error instanceof SourceError) throw error
      // Never expose absolute paths or raw filesystem diagnostics to remote clients.
      throw new SourceError('source_unavailable')
    }
  }

  async *list(ctx: ProviderContext): AsyncIterable<SourceRef> {
    for (const file of this.#files) {
      const { source_id, revision } = await this.#load(ctx, file)
      this.#authorize(ctx)
      yield { source_id, revision }
    }
  }

  async read(ctx: ProviderContext, { source_id, revision }: SourceRef): Promise<SourceRecord> {
    const record = await this.#load(ctx, source_id)
    this.#authorize(ctx)
    if (record.revision !== revision) throw new SourceError('revision_conflict')
    return record
  }
}
