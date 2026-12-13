import type { RunState } from './states.js'

// A locator is a citation label. No resolver may fetch or open it as an address.
export interface SourceExcerpt {
  locator: string
  quote: string
}

export interface DraftInput {
  text: string
  previous?: SourceExcerpt
  current?: SourceExcerpt
}

export interface Draft extends DraftInput {
  draft_id: string
  revision: number
}

interface RevisionCommand {
  expected_revision: number
  idempotency_key: string
}

export interface DraftCommit extends RevisionCommand {
  draft_id: string
}

export interface TaskStop extends RevisionCommand {
  task_id: string
}

export interface CommitReceipt {
  task_id: string
  run_id: string
}

export interface Citation extends SourceExcerpt {
  period: 'previous' | 'current'
}

export interface ComparisonArtifact {
  summary: string
  changes: Array<{ field: string, previous: string, current: string }>
  citations: Citation[]
  gaps: string[]
}

export interface TaskSnapshot extends CommitReceipt {
  draft_id: string
  revision: number
  state: RunState
  text: string
  created_at: string
  updated_at: string
  artifact?: ComparisonArtifact
  error_code?: string
}

export interface TaskProgress {
  cursor: number
  task_id: string
  revision: number
  state: RunState
}

// Keep the SSE projection explicit. The client fetches the authorized snapshot for content.
export function taskProgress(task: Pick<TaskSnapshot, 'task_id' | 'revision' | 'state'>, cursor: number): TaskProgress {
  return { cursor, task_id: task.task_id, revision: task.revision, state: task.state }
}

export class ContractError extends Error {
  readonly code = 'invalid_request'
  readonly status = 400

  constructor() {
    super('Invalid Weave request')
  }
}

function fields(raw: unknown, allowed: string[]): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)
    || Object.keys(raw).some(key => !allowed.includes(key))) throw new ContractError()
  // Read only own JSON fields, even if the caller supplied a prototype.
  return { ...raw }
}

function text(raw: unknown, limit: number): string {
  if (typeof raw !== 'string' || !raw.trim() || raw.length > limit || raw.includes('\0')) {
    throw new ContractError()
  }
  return raw
}

function excerpt(raw: unknown): SourceExcerpt {
  const row = fields(raw, ['locator', 'quote'])
  return { locator: text(row.locator, 512), quote: text(row.quote, 32_768) }
}

export function parseDraftInput(raw: unknown): DraftInput {
  const row = fields(raw, ['text', 'previous', 'current'])
  const draft: DraftInput = { text: text(row.text, 4_096) }
  if (Object.hasOwn(row, 'previous')) draft.previous = excerpt(row.previous)
  if (Object.hasOwn(row, 'current')) draft.current = excerpt(row.current)
  return draft
}

function id(raw: unknown): string {
  if (typeof raw !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(raw)) throw new ContractError()
  return raw
}

export function parseIdempotencyKey(raw: unknown): string {
  if (typeof raw !== 'string' || !/^[a-zA-Z0-9._:-]{1,128}$/.test(raw)) throw new ContractError()
  return raw
}

function command(row: Record<string, unknown>): RevisionCommand {
  const revision = row.expected_revision
  if (typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 1) throw new ContractError()
  return { expected_revision: revision, idempotency_key: parseIdempotencyKey(row.idempotency_key) }
}

// Transport binds the path ID and Idempotency-Key header before validation.
export function parseDraftCommit(raw: unknown): DraftCommit {
  const row = fields(raw, ['draft_id', 'expected_revision', 'idempotency_key'])
  return { draft_id: id(row.draft_id), ...command(row) }
}

export function parseTaskStop(raw: unknown): TaskStop {
  const row = fields(raw, ['task_id', 'expected_revision', 'idempotency_key'])
  return { task_id: id(row.task_id), ...command(row) }
}
