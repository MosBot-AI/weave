import type { SourceExcerpt } from './requests.js'
import type { DeliveryState } from './states.js'

// The host supplies this context for every call. Providers can narrow its grants only.
export interface ProviderContext {
  readonly owner: string
  readonly scope: string
  readonly deadline: number // Unix milliseconds
  readonly signal: AbortSignal
  readonly trace_id: string
  readonly destinations: readonly string[]
}

interface Provider<Capability extends string> {
  readonly id: string
  readonly version: 1
  readonly capabilities: readonly Capability[]
}

export interface MemoryEntry {
  id: string
  revision: number
  text: string
  source: string
  kind: 'preference' | 'hypothesis' | 'fact'
  confirmed: boolean
  expires_at?: string
}

export interface MemoryProvider extends Provider<'full_text' | 'vector'> {
  read(ctx: ProviderContext, id: string): Promise<MemoryEntry | null>
  query(ctx: ProviderContext, text: string): Promise<MemoryEntry[]>
  create(ctx: ProviderContext, entry: Omit<MemoryEntry, 'id' | 'revision'>): Promise<MemoryEntry>
  correct(ctx: ProviderContext, entry: MemoryEntry): Promise<MemoryEntry>
  forget(ctx: ProviderContext, id: string, expectedRevision: number): Promise<void>
  export(ctx: ProviderContext): AsyncIterable<MemoryEntry>
}

export interface SourceRef {
  source_id: string
  revision: string
}

export interface SourceRecord extends SourceRef, SourceExcerpt {
  observed_at: string
  digest: string
}

export interface SourceProvider extends Provider<'events'> {
  list(ctx: ProviderContext): AsyncIterable<SourceRef>
  read(ctx: ProviderContext, ref: SourceRef): Promise<SourceRecord>
}

export interface Notification {
  delivery_id: string
  task_id: string
  destination: string
}

export interface NotificationProvider extends Provider<'private_inbox' | 'push'> {
  deliver(ctx: ProviderContext, notification: Notification): Promise<DeliveryState>
  receipt(ctx: ProviderContext, deliveryId: string): Promise<DeliveryState>
}
