type WaitState = 'waiting_user' | 'waiting_approval' | 'retry_wait'
export type RunState = 'queued' | 'running' | WaitState | 'paused' | 'completed' | 'cancelled' | 'failed'
export type TaskState = 'draft' | 'confirmed' | RunState
export type DeliveryState = 'pending' | 'submitted' | 'unknown' | 'delivered'
  | 'read' | 'failed' | 'cancelled'

// The worker supplies facts from its transaction. Never deserialize these from a client.
interface TransitionEvidence {
  resultStored?: boolean
  stepsSettled?: boolean
  leaseExpired?: boolean
  fenced?: boolean
  restartable?: boolean
  effectsSettled?: boolean
  inputVerified?: boolean
  decision?: 'approved' | 'denied' | 'expired'
  retryDue?: boolean
  resume?: { authorized: boolean, budgetAvailable: boolean, unresolvedWait: WaitState | null }
}

export function canTransitionRun(from: RunState, to: RunState, facts: TransitionEvidence = {}): boolean {
  switch (from) {
    case 'completed':
    case 'cancelled':
    case 'failed':
      return false
    case 'paused':
      if (to === 'cancelled' || to === 'failed') return true
      if (!facts.resume?.authorized || !facts.resume.budgetAvailable) return false
      if (to === 'queued') return facts.resume.unresolvedWait === null
      return (to === 'waiting_user' || to === 'waiting_approval' || to === 'retry_wait')
        && to === facts.resume.unresolvedWait
    case 'queued':
    case 'waiting_user':
    case 'waiting_approval':
    case 'retry_wait':
    case 'running':
      if (to === 'paused' || to === 'cancelled' || to === 'failed') return true
      break
    default:
      return false
  }

  switch (from) {
    case 'queued': return to === 'running'
    case 'waiting_user': return to === 'queued' && facts.inputVerified === true
    case 'waiting_approval':
      return (to === 'queued' && facts.decision === 'approved')
        || (to === 'waiting_user' && (facts.decision === 'denied' || facts.decision === 'expired'))
    case 'retry_wait': return to === 'queued' && facts.retryDue === true
    case 'running':
      if (to === 'completed') return facts.resultStored === true && facts.stepsSettled === true
      if (to === 'queued') {
        return facts.leaseExpired === true && facts.fenced === true
          && facts.restartable === true && facts.effectsSettled === true
      }
      return to === 'waiting_user' || to === 'waiting_approval' || to === 'retry_wait'
  }
}

export function canTransitionTask(from: TaskState, to: TaskState, facts?: TransitionEvidence): boolean {
  if (from === 'draft') return to === 'confirmed' || to === 'cancelled'
  if (from === 'confirmed') return to === 'queued'
  return to !== 'draft' && to !== 'confirmed' && canTransitionRun(from, to, facts)
}

type DeliveryEvidence = 'inbox_inserted' | 'receipt' | 'refusal' | 'read_ack'

export function canTransitionDelivery(from: DeliveryState, to: DeliveryState, evidence?: DeliveryEvidence): boolean {
  switch (from) {
    case 'pending':
      return to === 'submitted' || to === 'cancelled' || (to === 'delivered' && evidence === 'inbox_inserted')
    case 'submitted':
    case 'unknown':
      return (from === 'submitted' && to === 'unknown')
        || (to === 'delivered' && evidence === 'receipt')
        || (to === 'failed' && evidence === 'refusal')
    case 'delivered': return to === 'read' && evidence === 'read_ack'
    default: return false
  }
}
